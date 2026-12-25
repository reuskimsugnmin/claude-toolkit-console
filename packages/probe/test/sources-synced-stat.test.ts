import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HomeContext } from "../src/home.js";

/**
 * synced 경로의 디렉터리 확인(`statSync`)이 실패할 때 ENOENT만 "없음"이고 그 밖의 오류는 코드를 실은 거부다(안전 원칙 7).
 * 경계 검사(existsSync·realpath)를 통과한 뒤의 stat 실패는 자연스럽게 만들 수 없어(경합 축) 이음매로 태운다 —
 * `statSync`만 바꾸고 나머지 fs는 실물이다. 바꾸는 대상은 표식 경로 하나뿐이다.
 */
const injected = vi.hoisted(() => ({ target: "", code: "" }));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    statSync: ((p: Parameters<typeof actual.statSync>[0], ...rest: unknown[]) => {
      if (injected.target !== "" && String(p) === injected.target) {
        throw Object.assign(new Error(`synthetic ${injected.code}`), { code: injected.code });
      }
      return (actual.statSync as (...a: unknown[]) => unknown)(p, ...rest);
    }) as typeof actual.statSync,
  };
});

const { findPluginInstallPath } = await import("../src/sources/plugins.js");

describe("probe/sources/plugins — synced 디렉터리 확인의 stat 실패를 없음과 거부로 가른다", () => {
  const roots: string[] = [];
  afterEach(() => {
    injected.target = "";
    for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  });

  function homeWithSynced(): { home: HomeContext; pluginDir: string } {
    const ctkHome = mkdtempSync(path.join(tmpdir(), "ctk-probe-synced-stat-"));
    roots.push(ctkHome);
    const home: HomeContext = { ctkHome, ctkConfigDir: path.join(ctkHome, ".claude"), configDirExplicit: false };
    const accountDir = path.join(home.ctkConfigDir, "plugins", "synced", "acct-synthetic");
    const pluginDir = path.join(accountDir, "demo~g2");
    mkdirSync(pluginDir, { recursive: true });
    const plugins = [{ name: "demo", generation: 2, marketplaceKind: "anthropic_catalog" }];
    writeFileSync(
      path.join(accountDir, "manifest.json"),
      JSON.stringify({ checkedIds: [], idsOnSharedSecrets: [], lastUpdated: 1, plugins, appliedListIds: [] }),
      "utf8",
    );
    return { home, pluginDir };
  }

  it("EACCES는 '디스크에 없다'가 아니라 오류 코드를 실은 거부다", () => {
    const { home, pluginDir } = homeWithSynced();
    injected.target = pluginDir;
    injected.code = "EACCES";
    expect(findPluginInstallPath(home, "demo@synced")).toMatchObject({
      ok: false,
      state: "install_path_rejected",
      reason: "synced 플러그인 디렉터리를 확인하지 못했다(EACCES)",
    });
  });

  it("ENOENT는 계속 없음(install_path_missing)이다", () => {
    const { home, pluginDir } = homeWithSynced();
    injected.target = pluginDir;
    injected.code = "ENOENT";
    expect(findPluginInstallPath(home, "demo@synced")).toMatchObject({ ok: false, state: "install_path_missing" });
  });

  it("반대 축 — 주입이 없으면 디렉터리를 설치 경로로 받는다", () => {
    const { home, pluginDir } = homeWithSynced();
    expect(findPluginInstallPath(home, "demo@synced")).toEqual({ ok: true, absPath: pluginDir });
  });
});
