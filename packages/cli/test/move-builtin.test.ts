import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createActionHandlers } from "../src/commands/web-actions.js";

/**
 * `ctk move --asset <name>@builtin` — CLI 내장 플러그인은 `scan`이 자산으로 수집하지 않으므로 예전에는 "자산 없음 — scan을
 * 돌려라"라는 엉뚱한 처방이 나갔다. 판정·종료 코드·`FAIL` 출력이 `main`에 걸려 있으므로 **빌드된 바이너리를 실행해** 본다.
 * 쓰기 0건은 홈 트리 전체(경로·크기·mtime)의 전후 비교로 단언한다 — 락·머신 id·run-log도 쓰기다.
 */
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const DIST_BIN = path.join(repoRoot, "packages/cli/dist/bin/ctk.js");

function treeState(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, d.name);
      const st = statSync(abs);
      out.push(`${path.relative(root, abs)} ${d.isDirectory() ? "dir" : st.size} ${st.mtimeMs}`);
      if (d.isDirectory()) walk(abs);
    }
  };
  walk(root);
  return out.sort();
}

describe.skipIf(!existsSync(DIST_BIN))("cli — ctk move가 CLI 내장 플러그인을 자산 조회보다 앞에서 거부한다", () => {
  const homes: string[] = [];
  afterEach(() => {
    for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
  });

  /** 초기화된 카탈로그(빈 저장소)와 설정 디렉터리가 있는 합성 홈 — 조회 단계까지 실제로 도달할 수 있는 상태다. */
  function makeHome(): string {
    const home = mkdtempSync(path.join(tmpdir(), "ctk-move-builtin-"));
    homes.push(home);
    const catalog = path.join(home, "catalog");
    mkdirSync(catalog, { recursive: true });
    mkdirSync(path.join(home, ".config", "ctk"), { recursive: true });
    writeFileSync(path.join(home, ".config", "ctk", "config.json"), JSON.stringify({ schema_version: 1, catalog_path: catalog }), "utf8");
    mkdirSync(path.join(home, ".claude"), { recursive: true });
    writeFileSync(path.join(home, ".claude", "settings.json"), JSON.stringify({ enabledPlugins: {} }), "utf8");
    return home;
  }

  function run(home: string, assetId: string): { status: number; out: string } {
    try {
      const out = execFileSync("node", [DIST_BIN, "move", "--asset", assetId, "--to", "project"], {
        env: { ...process.env, CTK_HOME: home, CTK_CONFIG_DIR: "" },
        encoding: "utf8",
        stdio: "pipe",
      });
      return { status: 0, out };
    } catch (err) {
      const e = err as { status?: number; stdout?: string; stderr?: string };
      return { status: e.status ?? -1, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
    }
  }

  it("`<name>@builtin`은 exit 1 · CLI 내장 진단 · 홈 트리 변경 0건", () => {
    const home = makeHome();
    const before = treeState(home);
    const settingsBefore = readFileSync(path.join(home, ".claude", "settings.json"), "utf8");
    const r = run(home, "demo@builtin");
    expect(r.status).toBe(1);
    expect(r.out).toContain("CLI 내장 플러그인이라 ctk 조치 대상이 아니다");
    expect(r.out).not.toContain("asset_id를 찾지 못했다");
    expect(treeState(home)).toEqual(before);
    expect(readFileSync(path.join(home, ".claude", "settings.json"), "utf8")).toBe(settingsBefore);
    // 빌드된 바이너리를 자식 프로세스로 띄운다 — 전체 실행의 부하에서 기본 5초를 넘긴 적이 있다.
  }, 20_000);

  it("반대 축 — 같은 홈에서 builtin이 아닌 id는 거부되지 않고 자산 조회까지 간다(자산 없음)", () => {
    const home = makeHome();
    const r = run(home, "demo@synthetic-mkt");
    expect(r.status).toBe(1);
    expect(r.out).toContain("asset_id를 찾지 못했다");
    expect(r.out).not.toContain("CLI 내장 플러그인");
  }, 20_000);
});

/**
 * 웹 경로 — `runMove`의 다른 호출 지점(`web-actions.ts`)은 오류를 `toActionError` 표로 분류한다. 표에 없으면 500
 * (`action_failed`)이 된다. builtin 거부는 사용자가 고칠 수 있는 요청 오류(`bad_request` → 400)여야 하고 쓰기 0건이다.
 */
describe("web 액션 — move가 CLI 내장 플러그인을 요청 오류로 거부한다", () => {
  const homes: string[] = [];
  const saved = { CTK_HOME: process.env.CTK_HOME, CTK_CONFIG_DIR: process.env.CTK_CONFIG_DIR };
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
  });

  function useHome(): string {
    const home = mkdtempSync(path.join(tmpdir(), "ctk-web-move-builtin-"));
    homes.push(home);
    const catalog = path.join(home, "catalog");
    mkdirSync(catalog, { recursive: true });
    mkdirSync(path.join(home, ".config", "ctk"), { recursive: true });
    writeFileSync(path.join(home, ".config", "ctk", "config.json"), JSON.stringify({ schema_version: 1, catalog_path: catalog }), "utf8");
    mkdirSync(path.join(home, ".claude"), { recursive: true });
    process.env.CTK_HOME = home;
    delete process.env.CTK_CONFIG_DIR;
    return home;
  }

  async function moveError(assetId: string): Promise<{ code?: string; message: string }> {
    return (await createActionHandlers()
      .move({ action: "move", asset_id: assetId, to: "user" })
      .catch((e: unknown) => e)) as { code?: string; message: string };
  }

  it("`<name>@builtin`은 bad_request(400) · CLI 내장 진단 · 홈 트리 변경 0건", async () => {
    const home = useHome();
    const before = treeState(home);
    const err = await moveError("demo@builtin");
    expect(err.code).toBe("bad_request");
    expect(err.message).toContain("CLI 내장 플러그인이라 ctk 조치 대상이 아니다");
    expect(treeState(home)).toEqual(before);
  });

  it("반대 축 — 일반 id는 기존대로 자산 조회까지 가서 자산 없음(bad_request)이다", async () => {
    useHome();
    const err = await moveError("demo@synthetic-mkt");
    expect(err.code).toBe("bad_request");
    expect(err.message).toContain("asset_id를 찾지 못했다");
  });
});
