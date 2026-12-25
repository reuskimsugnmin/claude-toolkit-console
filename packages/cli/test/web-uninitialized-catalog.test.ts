import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveHomeContext, type HomeContext } from "@ctk/probe";
import { buildViewModelFromCatalog, runWebServe } from "../src/commands/web.js";
import { CatalogNotInitializedError } from "../src/commands/scan.js";

/**
 * 로컬 설정(`~/.config/ctk/config.json`)은 있는데 카탈로그 설정(`<catalog>/ctk.config.json`)이 없으면
 * 뷰모델을 만들 수 없다. 이 상태를 **시작 시점에** 알려야 한다 — 서버가 뜬 뒤 조회마다 500이 나면 사용자는
 * 처방(`ctk init`)을 볼 자리가 없다. 판정은 쓰기가 일어나는 호출(machine id 생성)보다 앞이어야 한다.
 */
describe("ctk web — 카탈로그 설정이 없으면 시작 전에 거부한다", () => {
  const homes: string[] = [];
  afterEach(() => {
    for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
  });

  function homeWithoutCatalogConfig(): { home: HomeContext; machineJson: string; catalog: string } {
    const root = mkdtempSync(path.join(tmpdir(), "ctk-web-uninit-"));
    homes.push(root);
    const catalog = path.join(root, "catalog");
    mkdirSync(catalog, { recursive: true });
    const localDir = path.join(root, ".config", "ctk");
    mkdirSync(localDir, { recursive: true });
    writeFileSync(path.join(localDir, "config.json"), JSON.stringify({ schema_version: 1, catalog_path: catalog }), "utf8");
    mkdirSync(path.join(root, ".claude"), { recursive: true });
    const home = resolveHomeContext({ CTK_HOME: root });
    return { home, machineJson: path.join(localDir, "machine.json"), catalog };
  }

  it("runWebServe는 서버를 띄우지 않고 CatalogNotInitializedError(ctk init 처방)로 끝나며 machine.json을 만들지 않는다", async () => {
    const { home, machineJson } = homeWithoutCatalogConfig();
    const err = await runWebServe({ home, port: 0 }).then(
      (r) => {
        void r.server.close();
        return null;
      },
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(CatalogNotInitializedError);
    expect((err as Error).message).toContain("ctk init");
    expect(existsSync(machineJson)).toBe(false);
  });

  it("조회 함수(buildViewModelFromCatalog)도 쓰기 전에 같은 오류로 끝난다", () => {
    const { home, machineJson } = homeWithoutCatalogConfig();
    expect(() => buildViewModelFromCatalog({ home })).toThrow(CatalogNotInitializedError);
    expect(existsSync(machineJson)).toBe(false);
  });

  it("반대 축 — 카탈로그 설정이 있으면 뷰모델을 만든다", () => {
    const { home, catalog } = homeWithoutCatalogConfig();
    writeFileSync(
      path.join(catalog, "ctk.config.json"),
      JSON.stringify({ schema_version: 1, verified_cli_version: "0.0.0-synthetic", offset_cache_location: "catalog" }),
      "utf8",
    );
    const vm = buildViewModelFromCatalog({ home, includeProjects: false });
    expect(vm.assets).toEqual([]);
  });
});
