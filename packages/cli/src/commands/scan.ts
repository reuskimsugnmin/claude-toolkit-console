import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  collectBundled,
  collectCliTools,
  collectMcp,
  collectPlugins,
  collectSkills,
  resolveHomeContext,
  type HomeContext,
} from "@ctk/probe";
import {
  acquireLock,
  commitAll,
  ensureGitRepo,
  ensureMachine,
  migrateCatalogPaths,
  rebuildCatalogIndex,
  upsertAsset,
  writeRunLog,
  writeSnapshot,
} from "@ctk/sync";
import { extractFailureClass, type Asset, type AssetKind, type Installation, type RunLogEntry, type Toggle } from "@ctk/core";
import { readLocalConfig, readOrCreateMachineIdentity } from "../local-config.js";

export class CatalogNotInitializedError extends Error {
  constructor() {
    super("카탈로그가 초기화되지 않았다 — 먼저 `ctk init`을 실행해야 한다.");
    this.name = "CatalogNotInitializedError";
  }
}

export interface ScanSummary {
  catalogPath: string;
  snapshotPath: string;
  runLogPath: string;
  assetCounts: Record<AssetKind, number>;
  installationCount: number;
  toggleCount: number;
  scopeDistribution: Record<string, number>;
  /** `claude plugin list`에 나왔지만 자산으로 수집하지 않은 CLI 내장(`@builtin`) 플러그인 수 — `collectPlugins`의 신호를 읽는 자리. */
  builtinPluginsExcluded: number;
  durationMs: number;
  /**
   * 스캔은 성공했지만 사용자가 알아야 하는 열화 — 손상된 인덱스, 파싱 못 한 자산 파일 등.
   * **빈 배열이 "없음"이다.** 이 통로가 없으면 `rebuildCatalogIndex`가 돌려주는 열화 사실을
   * 받을 자리가 없어 조용히 버려진다(안전 원칙 5 — 만든 것과 배선한 것은 다르다).
   */
  warnings: string[];
}

/**
 * `mergeAssets()`가 동일 id를 2회 이상 받았다 — AC-2. 이전 구현은 `Map`으로 모으며 first-wins로
 * 조용히 흡수했다(`core/snapshot/diff.ts`의 `DuplicateKeyDiffError`와 같은 결함 모양, P2 —
 * 판정 불가는 추정으로 채우지 않는다). `ctk scan`은 이 오류를 `failure_class: "duplicate_asset_id"`로
 * run-log에 기록한다(`extractFailureClass`가 `.failureClass`를 읽는다).
 */
export class DuplicateAssetIdError extends Error {
  readonly failureClass = "duplicate_asset_id" as const;
  readonly duplicateIds: readonly string[];

  constructor(duplicateIds: readonly string[]) {
    super(
      `mergeAssets()는 중복 id 입력을 판정 불가로 거부한다 (failure_class: duplicate_asset_id): ` +
        duplicateIds.join(", "),
    );
    this.name = "DuplicateAssetIdError";
    this.duplicateIds = duplicateIds;
  }
}

export function mergeAssets(...groups: Asset[][]): Asset[] {
  const byId = new Map<string, Asset>();
  const duplicates: string[] = [];
  for (const group of groups) {
    for (const asset of group) {
      if (byId.has(asset.id)) {
        duplicates.push(asset.id);
      } else {
        byId.set(asset.id, asset);
      }
    }
  }
  if (duplicates.length > 0) throw new DuplicateAssetIdError(duplicates);
  return [...byId.values()];
}

function countAssetKinds(assets: Asset[]): Record<AssetKind, number> {
  const counts: Record<AssetKind, number> = { plugin: 0, skill: 0, mcp: 0, cli: 0, agent: 0, command: 0 };
  for (const asset of assets) counts[asset.kind]++;
  return counts;
}

function countScopes(installations: Installation[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const inst of installations) {
    const key = inst.install_scope ?? "(none)";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

async function collectAll(
  home: HomeContext,
  machineId: string,
  cwd: string,
  spawnFn: Parameters<typeof collectPlugins>[0]["spawnFn"],
) {
  const plugins = await collectPlugins({ home, machineId, cwd, timeoutSec: 30, spawnFn });
  const skills = collectSkills({ home, machineId });
  const cliTools = collectCliTools({ home, machineId });
  const installedPluginNames = new Set(plugins.assets.map((a) => a.name));
  const mcp = collectMcp({ home, machineId, installedPluginNames });
  // B1 Step 5 — 플러그인이 번들한 스킬·커맨드·에이전트. `pluginIds`는 collectPlugins가 이미
  // 정체성을 확정한 id만 넘긴다(installed_plugins.json에만 있는 고아 id는 대상이 아니다).
  const bundled = collectBundled({ home, pluginIds: plugins.assets.map((a) => a.id) });
  return { plugins, skills, cliTools, mcp, bundled };
}

export interface RunScanOptions {
  /** 테스트 주입용 — 실제 `claude` 바이너리 없이 `ctk scan`을 왕복 검증하기 위해 열어둔다. */
  spawnFn?: Parameters<typeof collectPlugins>[0]["spawnFn"];
}

export async function runScan(options: RunScanOptions = {}): Promise<ScanSummary> {
  const warnings: string[] = [];
  const startedAt = new Date();
  const home = resolveHomeContext();
  const localConfig = readLocalConfig(home);
  if (localConfig === null) {
    throw new CatalogNotInitializedError();
  }
  const catalogPath = localConfig.catalog_path;
  const machine = readOrCreateMachineIdentity(home, "local-machine");

  const lock = acquireLock(catalogPath, {
    command: "scan",
    origin: "cli",
    started_at: startedAt.toISOString(),
    machine_id: machine.machine_id,
  });

  let failureClass: RunLogEntry["failure_class"] = null;
  let exitCode = 0;

  try {
    ensureGitRepo(catalogPath);
    ensureMachine(catalogPath, {
      schema_version: 1,
      _scope: "machine_dependent",
      id: machine.machine_id,
      alias: machine.alias,
      first_seen_at: startedAt.toISOString(),
    });

    const tmpCwd = mkdtempSync(path.join(tmpdir(), "ctk-scan-"));
    let collected: Awaited<ReturnType<typeof collectAll>>;
    try {
      collected = await collectAll(home, machine.machine_id, tmpCwd, options.spawnFn);
    } finally {
      rmSync(tmpCwd, { recursive: true, force: true });
    }

    // 플러그인 매니페스트의 원문 description을 플러그인 자산에 싣는다 — 경로 검증을 지난 번들 수집기가 읽은 값만 쓴다.
    const pluginAssets = collected.plugins.assets.map((a) => {
      const description = collected.bundled.parentDescriptions.get(a.id);
      return description === undefined ? a : { ...a, description };
    });
    const assets = mergeAssets(
      pluginAssets,
      collected.skills.assets,
      collected.mcp.assets,
      collected.cliTools.assets,
      collected.bundled.assets,
    );
    // ⚠️ AC-4 — `collected.bundled`는 `installations` 필드가 아예 없다(반환 타입이 그것을
    // 증명한다). 번들 하위 툴은 Installation을 만들지 않는다(D6) — 여기에 무언가를 더하려는
    // 시도 자체가 컴파일 에러가 난다.
    const installations: Installation[] = [
      ...collected.plugins.installations,
      ...collected.skills.installations,
      ...collected.mcp.installations,
      ...collected.cliTools.installations,
    ];
    const toggles: Toggle[] = [...collected.mcp.toggles];

    // ⚠️ B1 Step 1 — 구 레이아웃(`catalog/assets/<kind>/<name>/`) 잔존 디렉터리를 새 경로
    // (`<kind>/<name>__<id 해시8>/`)로 옮긴다. **반드시 upsertAsset·rebuildCatalogIndex보다
    // 먼저** 돈다 — 먼저 upsertAsset이 새 경로에 asset.json을 써버리면 이전기가 구 경로를
    // 새 경로로 옮기려 할 때 대상이 이미 존재해 충돌한다.
    // 결과를 버리지 않는다 — 이전기가 무엇을 옮기거나 지웠는지 사용자가 알아야 한다(신호에는 읽는 자리가 필요하다).
    const migration = migrateCatalogPaths(catalogPath);
    const legacyCliRenamed = migration.moved.filter((m) => m.rewriteId !== undefined).length;
    const layoutMoved = migration.moved.length - legacyCliRenamed;
    if (layoutMoved > 0) warnings.push(`카탈로그 경로 이전 — 구 레이아웃 디렉터리 ${layoutMoved}건을 id 파생 경로로 옮겼다`);
    if (legacyCliRenamed > 0) warnings.push(`옛 bare-id CLI 자산 ${legacyCliRenamed}건을 cli: id로 고쳐 옮겼다(#44 후속)`);
    if (migration.removed.length > 0) {
      warnings.push(`옛 bare-id CLI 자산 ${migration.removed.length}건은 새 cli: id와 중복이라 지웠다 — 카탈로그 git 이력으로 되돌릴 수 있다`);
    }

    for (const asset of assets) {
      upsertAsset(catalogPath, asset);
    }
    // ⚠️ 반환값을 버리지 않는다. 열화 사실을 만들어 놓고 아무도 읽지 않으면 손상 인덱스가
    // 조용히 삼켜지고 `gen_state` 이월이 끊겨 **다음 `ctk gen`이 이미 만든 문서를 유료로 다시
    // 만든다**(안전 원칙 5 — 방어를 만든 것과 배선한 것은 다르다).
    const rebuilt = rebuildCatalogIndex(catalogPath);
    if (rebuilt.priorIndexCorrupted) {
      warnings.push(
        "이전 카탈로그 인덱스가 손상돼 gen 상태 이월이 끊겼다 — 다음 `ctk gen`이 이미 만든 문서를 다시 만들 수 있다(비용).",
      );
    }
    if (rebuilt.unparseableAssetFiles.length > 0) {
      warnings.push(
        `자산 파일 ${rebuilt.unparseableAssetFiles.length}건이 파싱되지 않아 인덱스에서 빠졌다: ${rebuilt.unparseableAssetFiles.join(", ")}`,
      );
    }

    // 3차 심사 L-A·L-B — **독립 스킬 축에도 읽는 자리를 만든다.** 번들 축은 아래에서 이미
    // 건수를 경고로 옮기고 있었는데 독립 스킬은 그 신호를 만들지도 읽지도 않았다(모집단은 더
    // 크다). frontmatter가 스캔 상한 안에서 닫히지 않으면 자칭 name/description을 쓰지 않고
    // 디렉터리 이름으로 떨어뜨리므로(fail-closed), 사용자는 **왜 이름이 그렇게 됐는지** 알아야 한다.
    if (collected.skills.frontmatterUnmeasured > 0) {
      warnings.push(
        `스킬 ${collected.skills.frontmatterUnmeasured}건은 SKILL.md의 frontmatter가 스캔 상한 안에서 닫히지 않아 판정할 수 없었다 — ` +
          `자칭 name/description 대신 디렉터리 이름을 썼다. 해당 SKILL.md의 \`---\` 블록이 제대로 닫혀 있는지 확인한다.`,
      );
    }

    // 보안 재심 M-2 — 독립 MCP의 이름 기각도 조용히 버리지 않는다. 이 축은 **저장소에 담겨
    // 배포되는 프로젝트 `.mcp.json`**에서 오므로 기각은 공격 시도일 수 있다.
    if (collected.mcp.unsafeNamesSkipped > 0) {
      warnings.push(
        `MCP 서버 ${collected.mcp.unsafeNamesSkipped}건은 이름이 안전한 자산 id 세그먼트가 아니어서 건너뛰었다 — ` +
          `\`:\`·제어문자·과길이·경로 구분자는 카탈로그 경로와 id 정체를 깨뜨린다.`,
      );
    }

    // `.mcp.json`이 있는데 못 읽은 프로젝트 — "파일 없음"과 같은 화면이면 서버가 조용히 사라진다. 경로는 싣지 않고 해시 접두만 싣는다.
    if (collected.mcp.unreadableMcpJsonProjectHashes.length > 0) {
      warnings.push(
        `프로젝트 .mcp.json ${collected.mcp.unreadableMcpJsonProjectHashes.length}건을 읽거나 파싱하지 못했다(프로젝트 #${collected.mcp.unreadableMcpJsonProjectHashes.map((h) => h.slice(0, 8)).join(", #")}) — ` +
          `그 파일의 서버는 이번 스냅샷에 없다. 파일이 유효한 JSON인지·읽을 수 있는 일반 파일인지 확인한다.`,
      );
    }

    // 보안 재심 L-3 — **막는 것과 보이는 것은 다른 축이다.** M-1 방어가 FIFO를 막고 있었지만
    // 그 사실은 어디에도 드러나지 않아 "SKILL.md 없음"(정상)과 같은 화면이었다.
    if (collected.skills.notRegularFileSkipped > 0) {
      warnings.push(
        `스킬 ${collected.skills.notRegularFileSkipped}건은 SKILL.md가 일반 파일이 아니어서(FIFO·소켓·디바이스) 열지 않았다 — ` +
          `열었다면 읽기가 영구 블록됐다. 해당 경로에 실제 파일이 있는지 확인한다.`,
      );
    }
    // 보안 재심 L-4 — id 참칭 시도를 조용히 버리지 않는다. 예전에는 그 스킬이 스캔 **전체**를
    // `DuplicateAssetIdError`로 죽였다(빠져나갈 길 없는 fail-closed).
    if (collected.skills.unsafeIdSkipped > 0) {
      warnings.push(
        `스킬 ${collected.skills.unsafeIdSkipped}건은 자산 id 후보에 \`:\`가 있어 건너뛰었다 — ` +
          `\`:\`는 번들 하위 툴 id의 구분자라 정체가 겹친다. 디렉터리 이름이나 frontmatter name에서 \`:\`를 없앤다.`,
      );
    }

    // B1 Step 5 — 번들 편입 실패·거부·미측정 사실을 조용히 버리지 않는다(안전 원칙 5).
    // state가 "ok"가 아니면 그 부모의 하위 툴은 0건이 아니라 "읽지 못했다"(perParent가 null로
    // 이미 구분한다) — 여기서는 사용자가 볼 수 있는 문장으로만 옮긴다.
    for (const report of collected.bundled.perParent) {
      if (report.state === "install_path_missing") {
        warnings.push(`번들 편입 실패 — ${report.parentId}: installPath를 읽지 못했다(${report.reasons.join("; ")})`);
      } else if (report.state === "install_path_rejected") {
        warnings.push(`번들 편입 거부 — ${report.parentId}: installPath가 안전하지 않다(${report.reasons.join("; ")})`);
      } else if (report.reasons.length > 0) {
        warnings.push(`번들 편입 참고 — ${report.parentId}: ${report.reasons.join("; ")}`);
      }
      // B4-a-1 — **미측정을 0건으로 삼키지 않는다.** `null`은 "그 플러그인은 MCP/훅을 번들하지
      // 않는다"가 아니라 "읽지 못했다"이고, 사용자가 할 일이 다르다(안전 원칙 7).
      if (report.state === "ok" && report.mcpServers === null) {
        warnings.push(`번들 MCP 미측정 — ${report.parentId}: .mcp.json을 읽지 못했다(0건이 아니다)`);
      }
      if (report.state === "ok" && report.hooks === null) {
        warnings.push(`번들 훅 미측정 — ${report.parentId}: hooks/를 읽지 못했다(0건이 아니다)`);
      }
    }

    const snapshot = writeSnapshot(catalogPath, machine.machine_id, startedAt.toISOString(), [
      ...installations,
      ...toggles,
    ]);

    const finishedAt = new Date();
    const runLogEntry: RunLogEntry = {
      schema_version: 1,
      _scope: "machine_dependent",
      command: "scan",
      args: {
        counts: {
          assets_scanned: assets.length,
          installations: installations.length,
          toggles: toggles.length,
        },
      },
      machine_id: machine.machine_id,
      started_at: startedAt.toISOString(),
      finished_at: finishedAt.toISOString(),
      exit_code: 0,
      failure_class: null,
    };
    const runLog = writeRunLog(catalogPath, runLogEntry);

    commitAll(catalogPath, `ctk scan: ${startedAt.toISOString()}`);

    return {
      catalogPath,
      snapshotPath: snapshot.path,
      runLogPath: runLog.path,
      assetCounts: countAssetKinds(assets),
      installationCount: installations.length,
      toggleCount: toggles.length,
      scopeDistribution: countScopes(installations),
      builtinPluginsExcluded: collected.plugins.builtinExcluded,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      warnings,
    };
  } catch (err) {
    exitCode = 1;
    // 회귀 수정(Step 2, test-engineer 실측 발견) — 이전 구현은 실제로 던져진 오류가 어떤
    // failure_class(예: parse_schema_mismatch·duplicate_snapshot_key)를 실어 나르는지 보지 않고
    // 무조건 "unclassified"로 로그를 남겼다. 이 오류 taxonomy(core/failure/classes.ts)를 만든
    // 목적 자체가 "무슨 일이 있었는지 run-log만 보고 구분한다"인데, 그 정보를 여기서 버리고
    // 있었다 — 조용한 실패는 아니지만 조용한 강등(diagnostic downgrade)이었다.
    failureClass = extractFailureClass(err);
    const finishedAt = new Date();
    try {
      writeRunLog(catalogPath, {
        schema_version: 1,
        _scope: "machine_dependent",
        command: "scan",
        args: {},
        machine_id: machine.machine_id,
        started_at: startedAt.toISOString(),
        finished_at: finishedAt.toISOString(),
        exit_code: exitCode,
        failure_class: failureClass,
      });
    } catch {
      // 실패 로그 기록 자체가 실패해도 원본 오류를 삼키지 않는다 — 아래에서 재throw.
    }
    throw err;
  } finally {
    lock.release();
  }
}
