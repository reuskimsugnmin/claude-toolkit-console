import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * `docs/harness-facts.md`는 색인이고 본문은 `docs/facts/*.md`에 있다. 코드·규칙·스킬 주석은 지금도
 * `docs/harness-facts.md` 「절 제목」으로 인용하므로, **색인이 썩으면 인용이 조용히 허공을 가리킨다.**
 * 이 파일은 두 축을 본다:
 *
 * 1. 색인 ↔ 주제 파일 — 주제 파일의 `##`/`###` 제목 전부가 색인의 **그 파일 묶음**에 원문 그대로
 *    있고, 색인에만 있는 제목이 없다(양방향).
 * 2. 인용 → 제목 — 추적 파일에서 `harness-facts` 경로 바로 뒤에 붙은 「…」·"…" 인용이 어떤 절 제목으로
 *    풀린다(제목이 인용과 같거나 인용으로 시작한다 — 인용은 제목을 줄여 쓰는 관습이 있다).
 *
 * ⚠️ 주제 파일 목록은 `git ls-files`가 아니라 디렉터리에서 읽는다 — 추적 전 새 파일이 색인 대조에서
 * 빠지면 그 파일의 제목은 영영 검사되지 않는다.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const INDEX_REL = "docs/harness-facts.md";
const FACTS_REL = "docs/facts";
const SELF_REL = "scripts/test/harness-facts-index.test.ts";

interface Heading {
  readonly level: 2 | 3;
  readonly title: string;
}

/** 마크다운의 `##`/`###` 제목을 순서대로 뽑는다. 코드 펜스 안은 제목이 아니다. */
function parseHeadings(text: string): Heading[] {
  const out: Heading[] = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^ *```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    if (line.startsWith("### ")) out.push({ level: 3, title: line.slice(4) });
    else if (line.startsWith("## ")) out.push({ level: 2, title: line.slice(3) });
  }
  return out;
}

/**
 * 색인의 「절 제목 → 파일」 절을 파일별 제목 목록으로 읽는다.
 * 묶음 머리는 `### \`docs/facts/<파일>\` — <주제>`, 항목은 `- <h2 제목>` · `  - <h3 제목>`.
 */
function parseIndex(text: string): Map<string, Heading[]> {
  const byFile = new Map<string, Heading[]>();
  const lines = text.split("\n");
  const start = lines.indexOf("## 절 제목 → 파일");
  if (start < 0) throw new Error("색인에 「절 제목 → 파일」 절이 없다");
  let current: Heading[] | null = null;
  for (const line of lines.slice(start + 1)) {
    const group = /^### `docs\/facts\/([^`]+)` — /.exec(line);
    if (group?.[1] !== undefined) {
      if (byFile.has(group[1])) throw new Error(`색인에 파일 묶음이 두 번 나온다: ${group[1]}`);
      current = [];
      byFile.set(group[1], current);
      continue;
    }
    if (line.startsWith("## ")) break;
    if (current === null) continue;
    if (line.startsWith("  - ")) current.push({ level: 3, title: line.slice(4) });
    else if (line.startsWith("- ")) current.push({ level: 2, title: line.slice(2) });
  }
  return byFile;
}

/** 색인과 주제 파일을 대조해 어긋남을 문장으로 돌려준다(빈 배열 = 일치). */
function compareIndex(index: Map<string, Heading[]>, facts: Map<string, Heading[]>): string[] {
  const problems: string[] = [];
  const key = (h: Heading): string => `${h.level} ${h.title}`;
  for (const file of facts.keys()) {
    if (!index.has(file)) problems.push(`색인에 파일 묶음이 없다: ${file}`);
  }
  for (const [file, listed] of index) {
    const actual = facts.get(file);
    if (actual === undefined) {
      problems.push(`색인이 없는 파일을 가리킨다: ${file}`);
      continue;
    }
    const want = actual.map(key);
    const got = listed.map(key);
    for (const k of want) if (!got.includes(k)) problems.push(`${file}의 절이 색인에 없다: ${k}`);
    for (const k of got) if (!want.includes(k)) problems.push(`색인의 절이 ${file}에 없다: ${k}`);
    if (problems.length === 0 && want.join("\n") !== got.join("\n")) {
      problems.push(`${file}의 절 순서가 색인과 다르다`);
    }
  }
  return problems;
}

/** 제목 비교용 정규화 — 인용은 백틱·굵게 표시를 떼고 쓰는 경우가 있다. */
function normalize(s: string): string {
  return s.replace(/[`*]/g, "").trim();
}

/**
 * `harness-facts` 경로 바로 뒤의 「…」·"…" 인용을 뽑는다. 줄바꿈으로 끊긴 인용을 잡으려고 다음 줄을
 * 이어 붙여 본다(`.claude/rules/safety-principles.md`가 그렇게 쓴다).
 *
 * 「…」는 이 저장소의 절 인용 표기라 `…의 「…」`도 받는다. "…"는 본문 문구 인용에도 쓰이므로
 * (`…harness-facts.md의 "같은 트랜스크립트 파일 안에" 서술` — 절이 아니라 문장이다) 경로 **바로 뒤**에
 * 붙은 것만 절 인용으로 본다.
 */
function extractCitations(text: string): string[] {
  const lines = text.split("\n");
  const found: string[] = [];
  const re = /harness-facts(?:\.md)?`?(?:(?:의)?\s*「([^」\n]+)」|\s*"([^"\n]+)")/g;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("harness-facts")) continue;
    const joined = `${line}\n${(lines[i + 1] ?? "").trimStart()}`;
    for (const m of joined.matchAll(re)) {
      // 다음 줄은 이 줄에서 시작한 인용의 꼬리를 잡을 때만 쓴다 — 다음 줄 자신의 인용은 그 줄 차례에 센다.
      if (m.index >= line.length) continue;
      const cited = m[1] ?? m[2];
      if (cited !== undefined) found.push(cited);
    }
  }
  return found;
}

function resolves(citation: string, titles: readonly string[]): boolean {
  const c = normalize(citation);
  return titles.some((t) => {
    const n = normalize(t);
    return n === c || n.startsWith(c);
  });
}

function readFacts(): Map<string, Heading[]> {
  const dir = path.join(repoRoot, FACTS_REL);
  const files = readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
  return new Map(files.map((f) => [f, parseHeadings(readFileSync(path.join(dir, f), "utf8"))]));
}

const FACTS = readFacts();
const INDEX_TEXT = readFileSync(path.join(repoRoot, INDEX_REL), "utf8");
const ALL_TITLES = [...FACTS.values()].flat().map((h) => h.title);

describe("harness-facts 색인 ↔ docs/facts 주제 파일", () => {
  it("주제 파일과 제목을 실제로 읽었다 — 비면 아래 대조가 통째로 공허하다", () => {
    expect(FACTS.size).toBeGreaterThanOrEqual(2);
    expect(ALL_TITLES.length).toBeGreaterThan(50);
  });

  it("색인과 주제 파일의 절 제목이 양방향으로 일치한다", () => {
    expect(compareIndex(parseIndex(INDEX_TEXT), FACTS)).toEqual([]);
  });

  it("색인 자신에는 본문 절(##·### 제목)이 「절 제목 → 파일」과 묶음 머리 말고는 없다", () => {
    const own = parseHeadings(INDEX_TEXT).filter(
      (h) => !(h.level === 2 && h.title === "절 제목 → 파일") && !(h.level === 3 && h.title.startsWith("`docs/facts/")),
    );
    expect(own).toEqual([]);
  });
});

describe("harness-facts 인용 → 절 제목", () => {
  const tracked = execFileSync("git", ["ls-files"], { cwd: repoRoot, encoding: "utf8" })
    .split("\n")
    .filter((f) => f.length > 0)
    .filter((f) => f !== INDEX_REL && f !== SELF_REL && !f.startsWith(`${FACTS_REL}/`));
  const citations: { file: string; cited: string }[] = [];
  for (const file of tracked) {
    let text: string;
    try {
      text = readFileSync(path.join(repoRoot, file), "utf8");
    } catch {
      continue;
    }
    if (!text.includes("harness-facts")) continue;
    for (const cited of extractCitations(text)) citations.push({ file, cited });
  }

  it("인용을 실제로 뽑았다 — 정규식이 빈손이면 이 검사는 공허하다", () => {
    expect(citations.length).toBeGreaterThanOrEqual(5);
  });

  it("모든 인용이 어떤 절 제목으로 풀린다", () => {
    const broken = citations.filter((c) => !resolves(c.cited, ALL_TITLES)).map((c) => `${c.file}: ${c.cited}`);
    expect(broken).toEqual([]);
  });
});

describe("양성 대조군 — 검사가 실제로 막는다", () => {
  const facts = new Map<string, Heading[]>([
    ["a.md", [{ level: 2, title: "첫 절" }, { level: 3, title: "하위" }]],
    ["b.md", [{ level: 2, title: "둘째 절" }]],
  ]);
  const goodIndex = [
    "## 절 제목 → 파일",
    "",
    "### `docs/facts/a.md` — A",
    "",
    "- 첫 절",
    "  - 하위",
    "",
    "### `docs/facts/b.md` — B",
    "",
    "- 둘째 절",
  ].join("\n");

  it("정상 색인은 통과한다", () => {
    expect(compareIndex(parseIndex(goodIndex), facts)).toEqual([]);
  });

  it("제목 하나를 빼면 걸린다", () => {
    const missing = goodIndex.replace("  - 하위\n", "");
    expect(compareIndex(parseIndex(missing), facts)).toEqual(["a.md의 절이 색인에 없다: 3 하위"]);
  });

  it("제목을 다른 파일 묶음에 두면 양쪽에서 걸린다", () => {
    const moved = goodIndex.replace("- 첫 절\n", "").replace("- 둘째 절", "- 둘째 절\n- 첫 절");
    expect(compareIndex(parseIndex(moved), facts).length).toBe(2);
  });

  it("파일 묶음이 빠지면 걸린다", () => {
    const noB = goodIndex.slice(0, goodIndex.indexOf("### `docs/facts/b.md`"));
    expect(compareIndex(parseIndex(noB), facts)).toEqual(["색인에 파일 묶음이 없다: b.md"]);
  });

  it("풀리지 않는 인용은 걸리고, 줄인 인용과 백틱 없는 인용은 풀린다", () => {
    const titles = ["`claude` CLI가 올라가면 봉인이 멈춘다 — 복구 (2026-08-25)", "클록 넷"];
    const text = [
      "a `docs/harness-facts.md` 「`claude` CLI가 올라가면 봉인이 멈춘다」",
      "b docs/harness-facts.md \"claude CLI가 올라가면\"",
      "c `docs/harness-facts.md`의 「클록 넷」",
      "d `docs/harness-facts.md`",
      "  「없는 절」",
      "e harness-facts.md의 \"본문 문장 인용\"은 절 인용이 아니다",
    ].join("\n");
    const cited = extractCitations(text);
    expect(cited).toEqual(["`claude` CLI가 올라가면 봉인이 멈춘다", "claude CLI가 올라가면", "클록 넷", "없는 절"]);
    expect(cited.filter((c) => !resolves(c, titles))).toEqual(["없는 절"]);
  });
});
