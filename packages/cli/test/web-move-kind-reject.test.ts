import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MCP_MOVE_REJECTED_MESSAGE } from "@ctk/actuator";
import { parseCatalogIndex } from "@ctk/sync";
import { createActionHandlers } from "../src/commands/web-actions.js";

/**
 * 웹 `move` — `runMove`가 kind 판정(`assertMovableAssetKind`)에서 던지는 거부는 사용자가 고칠 수 있는 요청 오류다.
 * `toActionError` 표에 없으면 500(`action_failed`)으로 나가 "서버가 고장났다"로 읽힌다. kind마다 400과,
 * 사용자 환경(설정 디렉터리·`.claude.json`·백업 루트) 쓰기 0건을 단언한다. 락·run-log는 카탈로그 안이라 대상 밖이다.
 */
const CASES = [
  { kind: "mcp", id: "demo-server", message: MCP_MOVE_REJECTED_MESSAGE },
  { kind: "cli", id: "demo-cli", message: "CLI 도구는 PATH 기반이라 이관 개념이 없습니다" },
  { kind: "agent", id: "demo-agent", message: "agent는 부모 플러그인에 종속된 번들 자식" },
  { kind: "command", id: "demo-command", message: "command는 부모 플러그인에 종속된 번들 자식" },
] as const;

function treeState(root: string, skip: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, d.name);
      if (skip.has(abs)) continue;
      const st = statSync(abs);
      out.push(`${path.relative(root, abs)} ${d.isDirectory() ? "dir" : st.size} ${st.mtimeMs}`);
      if (d.isDirectory()) walk(abs);
    }
  };
  walk(root);
  return out.sort();
}

describe("web 액션 — move가 옮길 수 없는 kind를 요청 오류(400)로 거부한다", () => {
  const homes: string[] = [];
  const saved = { CTK_HOME: process.env.CTK_HOME, CTK_CONFIG_DIR: process.env.CTK_CONFIG_DIR };
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
  });

  function useHome(): { home: string; catalog: string } {
    const home = mkdtempSync(path.join(tmpdir(), "ctk-web-move-kind-"));
    homes.push(home);
    const catalog = path.join(home, "catalog");
    mkdirSync(path.join(catalog, "catalog"), { recursive: true });
    // 실제 파서를 통과한 인덱스만 쓴다 — 번들 자식은 부모 id를 갖는다.
    const index = parseCatalogIndex({
      schema_version: 1,
      assets: [
        ...CASES.map((c) =>
          c.kind === "agent" || c.kind === "command"
            ? { id: c.id, kind: c.kind, name: c.id, parent_asset_id: "demo-plugin@synthetic-mkt" }
            : { id: c.id, kind: c.kind, name: c.id },
        ),
        { id: "demo-plugin@synthetic-mkt", kind: "plugin", name: "demo-plugin" },
      ],
    });
    writeFileSync(path.join(catalog, "catalog", "index.json"), JSON.stringify(index), "utf8");
    mkdirSync(path.join(home, ".config", "ctk"), { recursive: true });
    writeFileSync(path.join(home, ".config", "ctk", "config.json"), JSON.stringify({ schema_version: 1, catalog_path: catalog }), "utf8");
    mkdirSync(path.join(home, ".claude"), { recursive: true });
    writeFileSync(path.join(home, ".claude", "settings.json"), JSON.stringify({ enabledPlugins: {} }), "utf8");
    writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ projects: {} }), "utf8");
    process.env.CTK_HOME = home;
    delete process.env.CTK_CONFIG_DIR;
    return { home, catalog };
  }

  it.each(CASES)("kind=$kind — bad_request(400) · kind별 처방 · 사용자 환경 쓰기 0건", async ({ id, message }) => {
    const { home, catalog } = useHome();
    // 카탈로그(락·run-log)와 ctk 로컬 설정(machine id)은 ctk 자신의 상태라 뺀다. 나머지(설정 디렉터리·`.claude.json`·백업 루트)는 전부 본다.
    const skip = new Set([catalog, path.join(home, ".config")]);
    const before = treeState(home, skip);
    const err = (await createActionHandlers()
      .move({ action: "move", asset_id: id, to: "user" })
      .catch((e: unknown) => e)) as { code?: string; message: string };
    expect(err.code).toBe("bad_request");
    expect(err.message).toContain(message);
    expect(treeState(home, skip)).toEqual(before);
  });

  it("반대 축 — 옮길 수 있는 kind(plugin)는 kind 판정을 지나 다음 관문에서 멈춘다(kind 거부 문구가 아니다)", async () => {
    useHome();
    const err = (await createActionHandlers()
      .move({ action: "move", asset_id: "demo-plugin@synthetic-mkt", to: "project", to_project_index: 0, to_project_hash_prefix: "abcdef" })
      .catch((e: unknown) => e)) as { code?: string; message: string };
    // 알려진 프로젝트가 없으므로 인덱스 관문에서 멈춘다 — kind 거부가 아니라는 것이 핵심이다.
    expect(err.code).toBe("project_index_out_of_range");
    expect(err.message).not.toContain("v1 미지원");
  });
});
