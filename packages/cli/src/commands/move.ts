import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  assertMovableAssetKind,
  auditFailureError,
  auditPassed,
  auditRoot,
  backupFile,
  backupDirectory,
  beginBackupRun,
  buildPluginEnablementJournalEntry,
  buildSkillDirJournalEntry,
  captureRootSnapshot,
  movePluginEnablement,
  moveSkillDir as applyMoveSkillDir,
  readClaudeJsonRawOrNull,
  CLAUDE_JSON_BACKUP_KEY,
  ConfigClobberedError,
  isSymlink,
  describePath,
  RestoreTargetSymlinkError,
  RollbackFailedError,
  describeClaudeJsonLeftover,
  restoreFromBackup,
  type RestoreReport,
  verifyPluginEnablementMove,
  verifySkillDirMove,
  writeBeforeSnapshot,
  writeManifest,
  pruneBackupRuns,
  type BeforeSnapshotRoot,
} from "@ctk/actuator";
import { claudeJsonPath, findSkillDirsById, listKnownProjectPaths, resolveHomeContext, type HomeContext } from "@ctk/probe";
import {
  extractFailureClass,
  isBuiltinPluginId,
  TIER1_INTENTIONAL_WRITES,
  normalizePath,
  parseInstalledPluginsFile,
  snapshotIdFsSafe,
  type AssetKind,
  type InstalledPluginEntry,
  type InstallScope,
  type JournalResult,
  matchHashPrefix,
} from "@ctk/core";
import { acquireLock, parseCatalogIndex, writeJournalEntry, commitAll } from "@ctk/sync";
import { writeRunLogSafely } from "../run-log-safe.js";
import { readLocalConfig, readOrCreateMachineIdentity } from "../local-config.js";
import { CatalogNotInitializedError } from "./scan.js";

/**
 * cli/src/commands/move.ts — `ctk move` 오케스트레이션. actuator의 building block(backup·apply·
 * audit·verify·rollback·journal)을 배선한다 — 순서는 절대 규칙이다: **백업 → 수정 → 검증(재스캔
 * 실측) → 실패 시 롤백**. journal 레코드는 actuator가 반환만 하고, 카탈로그 저장소 append는
 * 여기서 `@ctk/sync`로 한다(P1-5 — actuator에 카탈로그 쓰기 루트를 두지 않는다).
 *
 * ⚠️ **Step 5 보안 심사 수정(H3)** — 이전에는 검증(AC-2.1/2.2) 통과 후에만 journal을 썼다.
 * 그래서 apply는 됐는데 감사·검증이 실패해 자기-롤백한 시도는 **기록이 전혀 없었다**
 * (`JournalResult`의 `"failure"`/`"rolled_back"`이 스키마에만 있고 코드가 한 번도 안 씀).
 * 결과적으로 `ctk rollback --last`가 실패한 시도를 건너뛰고 그 이전 성공을 되돌려 **두 조치
 * 이전 상태로 덮어쓰는** 사고 경로가 있었다. 지금은 **성공·실패·롤백 3종단 모두** journal 1건
 * + run-log 1건을 남긴다 — `findLastEntry`(cli/rollback.ts)가 항상 최신 시도를 정확히 보게 된다.
 */

export { CatalogNotInitializedError };

export class AssetNotFoundError extends Error {
  constructor(assetId: string) {
    super(`카탈로그 index.json에서 asset_id를 찾지 못했다: ${assetId} — 먼저 \`ctk scan\`을 실행했는지 확인하라.`);
    this.name = "AssetNotFoundError";
  }
}

/**
 * CLI 내장(`<name>@builtin`) 플러그인은 설치가 아니라 CLI에 딸린 것이다(CLI 2.1.353 실측 — `installPath`·레지스트리·
 * `enabledPlugins` 어디에도 없다). `scan`이 자산으로 수집하지 않으므로 그대로 두면 "자산 없음 — scan을 돌려라"라는
 * 엉뚱한 처방이 나간다(안전 원칙 6·7). 조회·락·머신 id보다 앞에서 거부한다 — 쓰기 0건.
 */
export class BuiltinPluginMoveError extends Error {
  constructor(assetId: string) {
    super(`${assetId}는 CLI 내장 플러그인이라 ctk 조치 대상이 아니다 — 설치 스코프가 없어 이동할 수 없다. 켜고 끄기는 /plugin으로 하라.`);
    this.name = "BuiltinPluginMoveError";
  }
}

export class NoOpMoveError extends Error {
  constructor() {
    super("출발지와 목적지 스코프가 같다 — 이동할 것이 없다.");
    this.name = "NoOpMoveError";
  }
}

export class ProjectIndexOutOfRangeError extends Error {
  constructor(index: number, known: number) {
    super(`--project-index ${index}가 범위를 벗어났다 — 알려진 프로젝트 ${known}개(0..${known - 1}).`);
    this.name = "ProjectIndexOutOfRangeError";
  }
}

/** H6 — 스킬 자산 id(frontmatter name)에 대응하는 실제 디렉터리가 0개 또는 2개 이상이라 판정 불가. */
export class SkillLocationAmbiguousError extends Error {
  readonly failureClass = "skill_location_ambiguous" as const;
  constructor(assetId: string, count: number) {
    super(
      count === 0
        ? `스킬 자산 id '${assetId}'에 대응하는 실제 디렉터리를 찾지 못했다 — 카탈로그가 드리프트됐을 수 있다(\`ctk scan\`을 다시 실행하라).`
        : `스킬 자산 id '${assetId}'에 대응하는 실제 디렉터리가 ${count}개다 — 어느 것이 진짜인지 판정할 수 없어 거부한다(추정으로 채우지 않는다).`,
    );
    this.name = "SkillLocationAmbiguousError";
  }
}

export interface MoveOptions {
  assetId: string;
  to: "user" | "project";
  toProjectIndex?: number;
  /** 화면이 그 인덱스에서 본 프로젝트의 해시 접두. 주어지면 실행 직전 실측과 대조한다(재심 M1). */
  toProjectHashPrefix?: string;
  from?: "user" | "project";
  fromProjectIndex?: number;
  timeoutSec?: number;
}

export interface MoveSummary {
  assetId: string;
  kind: AssetKind;
  from: string;
  to: string;
  journalPath: string;
}

function readCatalogAssetKind(catalogPath: string, assetId: string): AssetKind {
  const indexAbsPath = path.join(catalogPath, "catalog", "index.json");
  if (!existsSync(indexAbsPath)) throw new AssetNotFoundError(assetId);
  // AC-7 — 캐스팅이 아니라 실제 파서를 통과시킨다(CatalogIndexSchema, packages/sync/src/asset-store.ts).
  const index = parseCatalogIndex(JSON.parse(readFileSync(indexAbsPath, "utf8")));
  const entry = index.assets.find((a) => a.id === assetId);
  if (!entry) throw new AssetNotFoundError(assetId);
  return entry.kind;
}

/**
 * 선택 시점과 실행 시점의 프로젝트 목록이 어긋났다. 조용히 다른 프로젝트를 고치지 않는다 —
 * "판정할 수 없으면 진행하지 않는다"(안전 원칙 7)이고, 거부에는 복구 경로를 함께 준다(원칙 6).
 */
export class ProjectListChangedError extends Error {
  readonly failureClass = "project_list_changed" as const;
  constructor() {
    super(
      "고른 뒤 프로젝트 목록이 바뀌었다 — 화면을 새로고침해 다시 고른다. ctk는 아무것도 바꾸지 않았다.",
    );
    this.name = "ProjectListChangedError";
  }
}

/**
 * 인덱스를 실제 경로로 바꾼다.
 *
 * ⚠️ **`expectedHashPrefix`가 주어지면 반드시 대조한다.** 뷰모델을 만들 때와 여기서
 * `listKnownProjectPaths`를 **각각 따로** 읽으므로, 그 사이 `~/.claude.json`의 projects가
 * 바뀌면 인덱스가 앞으로 밀려 **다른 프로젝트의 설정이 바뀐다**(재심 M1). 백업·감사·롤백은
 * "우리가 쓴 곳이 맞는가"를 보지 "사용자가 고른 곳이 맞는가"는 못 본다 — 그래서 이 대조가
 * 없으면 그 실패는 어떤 게이트에도 걸리지 않고 성공으로 끝난다.
 */
function resolveProjectPath(home: HomeContext, index: number | undefined, expectedHashPrefix?: string): string {
  if (index === undefined) {
    throw new Error("project 스코프에는 --project-index가 필요하다.");
  }
  const known = listKnownProjectPaths(home);
  const projectPath = known[index];
  if (projectPath === undefined) throw new ProjectIndexOutOfRangeError(index, known.length);
  if (expectedHashPrefix !== undefined && matchHashPrefix([projectPath], expectedHashPrefix).kind !== "one") {
    throw new ProjectListChangedError();
  }
  return projectPath;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** M8 — "조치 직후 우리가 남긴 sha256"을 계산한다. 대상이 없으면 undefined(검사 생략 대상). */
function sha256FileOrUndefined(absPath: string): string | undefined {
  if (!existsSync(absPath)) return undefined;
  return createHash("sha256").update(readFileSync(absPath)).digest("hex");
}

/**
 * L7 재현 — `assetId`는 `--asset` 플래그를 통한 사용자 입력이다. `plugins[assetId]`를
 * `Object.hasOwn` 없이 그대로 색인하면, `assetId`가 문자 그대로 `"__proto__"`일 때 파일 내용과
 * 무관하게 `plugins["__proto__"]`가 그 객체의 프로토타입을 반환한다(일반 객체라면 항상) —
 * 배열이 아니므로 이어지는 `.find()` 호출이 TypeError로 죽는다(재현:
 * `({})["__proto__"]?.find` → "not a function"). `Object.hasOwn`으로 실제 소유 프로퍼티인지
 * 먼저 확인해 프로토타입 체인 접근을 막는다. 같은 id가 여러 스코프로 설치돼 있을 수 있으나
 * (P1-13), 이 액션이 옮기는 enablement의 등록 스코프로 fromScope와 일치하는 첫 엔트리를
 * 채택한다.
 */
export function resolveRegistryScope(
  plugins: Record<string, InstalledPluginEntry[]>,
  assetId: string,
  fromScope: InstallScope,
): InstallScope | null {
  const entries = Object.hasOwn(plugins, assetId) ? plugins[assetId] : undefined;
  return entries?.find((e) => e.scope === fromScope)?.scope ?? entries?.[0]?.scope ?? null;
}

export class UnregisteredPluginMoveError extends Error {
  constructor(assetId: string) {
    super(
      `v1 미지원 — ${assetId}는 installed_plugins.json에 없는 플러그인(claude.ai 계정 동기화 등)이라 이관하지 않습니다. ` +
        `켜고 끄기는 /plugin으로 하세요.`,
    );
    this.name = "UnregisteredPluginMoveError";
  }
}

/**
 * 백업할 설정 파일이 심볼릭 링크다. 실측(CLI 2.1.310): `claude plugin`은 user 설정 링크는 따라 쓰고 project·local 설정 링크는
 * `SymlinkWriteRefusedError`로 거부한다. 어느 쪽이든 복원기는 링크를 거부하므로, 진행하면 이동이 반만 적용된 채 되돌릴 수 없다.
 * 한계: 검사와 `claude` 실행 사이에 링크로 바뀌면(같은 사용자의 동시 쓰기) 막지 못한다 — 그때는 롤백의 `RestoreTargetSymlinkError` 처방이 받는다.
 */
export class SettingsSymlinkMoveError extends Error {
  readonly failureClass = "settings_symlink" as const;
  constructor(targetAbs: string) {
    super(
      `${describePath(targetAbs)}이(가) 심볼릭 링크라 이관하지 않습니다 — ctk는 링크를 복원할 수 없어 실패 시 되돌리지 못합니다. ` +
        `아무것도 쓰지 않았습니다. 켜고 끄기는 /plugin으로 하세요.`,
    );
    this.name = "SettingsSymlinkMoveError";
  }
}

/**
 * 이동이 쓰게 될 설정 파일(settings·`.claude.json`)이 하드링크(nlink > 1)다. 실측(CLI 2.1.310): `claude plugin disable|enable`은
 * settings를, `enable`은 `.claude.json`(`pluginUsage`)을 임시 파일 → rename으로 써서 링크를 끊는다 — 이동은 성공하지만 dotfiles
 * 쪽 사본은 옛 값에 남아 조용히 갈라진다. 롤백도 rename으로 쓰므로 되돌려도 다시 묶이지 않는다.
 */
export class ConfigHardlinkMoveError extends Error {
  readonly failureClass = "config_hardlink" as const;
  constructor(targetAbs: string) {
    super(
      `${describePath(targetAbs)}이(가) 하드링크라 이관하지 않습니다 — claude가 이 파일을 다시 쓰면 링크가 끊겨 다른 쪽 사본이 ` +
        `옛 값에 남습니다. 아무것도 쓰지 않았습니다. 켜고 끄기는 /plugin으로 하세요.`,
    );
    this.name = "ConfigHardlinkMoveError";
  }
}

/**
 * H3 — apply 이후 단계에서 실패하면 self-rollback을 시도하고, **그 결과와 무관하게** journal
 * 레코드를 남긴다(`rolled_back`이면 복원 성공, `failure`면 복원 자체도 실패 — `RollbackFailedError`
 * 원문이 그대로 cause 체인에 남는다. H3: "원래 실패 원인이 소실"되지 않게 한다).
 */
interface RollbackOutcomeForRunLog {
  claude_json: string;
  claude_json_mcp_forbidden: boolean;
  restored_keys: readonly string[];
  unrestored_keys: readonly string[];
}

function attachRollbackOutcome(err: unknown, outcome: RollbackOutcomeForRunLog): void {
  if (typeof err !== "object" || err === null) return;
  // 동결된 오류면 defineProperty가 던진다 — 그 TypeError가 원래 오류와 저널 기록을 가리면 안 된다(재심 L-B).
  // 부착 실패는 run-log에서 outcome이 빠질 뿐이다(`rollbackOutcomeOf`가 null을 낸다).
  try {
    Object.defineProperty(err, "rollbackOutcome", { value: outcome, enumerable: false });
  } catch {
    /* 부착 실패를 삼킨다 — 위 주석 */
  }
}

function rollbackOutcomeOf(err: unknown): RollbackOutcomeForRunLog | null {
  if (typeof err !== "object" || err === null) return null;
  const v = (err as { rollbackOutcome?: RollbackOutcomeForRunLog }).rollbackOutcome;
  return v ?? null;
}

function rollbackAndRecord(options: {
  cause: unknown;
  backupRoot: string;
  manifestSha256: string;
  home: HomeContext;
  catalogPath: string;
  assetId: string;
  buildEntry: (result: JournalResult) => Parameters<typeof writeJournalEntry>[1];
  commitMessage: (result: JournalResult) => string;
  /** M8 — manifest 키 → "조치 직후 우리가 남긴 sha256". restoreFromBackup이 복원 직전 이 값과
   * 실측을 대조해, 백업~롤백 사이 다른 세션이 파일을 바꿨으면 조용히 덮어쓰지 않고 중단한다. */
  expectedCurrentShas?: Readonly<Record<string, string | undefined>>;
  /** 플러그인 이동의 대상 id — `.claude.json` 점검에서 그 `pluginUsage` enable 흔적을 허용하는 데 쓴다. */
  enabledPluginId?: string;
}): never {
  let result: JournalResult;
  let rollbackCause: unknown = null;
  let report: RestoreReport | null = null;
  try {
    report = restoreFromBackup(options.backupRoot, options.home, undefined, options.expectedCurrentShas, {
      enabledPluginId: options.enabledPluginId ?? null,
    });
    result = "rolled_back";
  } catch (rbErr) {
    result = "failure";
    rollbackCause = rbErr;
  }

  // 롤백이 실제로 어떻게 끝났는지는 여기서만 안다 — 안내문은 이 결과에 맞춰 붙인다(감사 쪽에서 미리 단정하지 않는다).
  const cause = options.cause as { claudeJsonSemanticViolation?: unknown; claudeJsonMcpForbidden?: unknown } | null;
  const semanticViolation = options.cause instanceof Error && cause?.claudeJsonSemanticViolation === true;
  const mcpForbidden = semanticViolation && cause?.claudeJsonMcpForbidden === true;
  const backupRef = `~/${path.relative(options.home.ctkHome, options.backupRoot)}`;
  const concurrentHint = semanticViolation
    ? " 다른 Claude Code 세션도 .claude.json을 씁니다 — 다른 세션을 닫거나 잠시 기다린 뒤 다시 시도하세요."
    : "";
  // 플러그인 이동은 복원 보고에서, 스킬 이동(manifest에 .claude.json 없음)은 감사 오류의 표지에서 .claude.json 문장을 얻는다(N5).
  const claudeJsonNote =
    (report !== null ? describeClaudeJsonLeftover(report, backupRef) : null) ??
    (semanticViolation
      ? ".claude.json의 의미 위반은 ctk가 의도한 변경이 아닙니다(이 이동은 그 파일을 쓰지 않습니다 — ctk가 띄운 claude CLI 하위 프로세스 또는 다른 세션이 쓴 것) — 되돌리지 않고 그대로 두었습니다." +
        (mcpForbidden ? " ⚠ MCP 서브트리 변경이 관측되었습니다 — 반드시 직접 확인하세요." : " 필요하면 직접 확인하세요.")
      : null);
  if (rollbackCause === null && options.cause instanceof Error && claudeJsonNote !== null) {
    options.cause.message += `\n[롤백 완료] ctk가 백업한 설정 파일은 이동 전 상태로 되돌렸습니다. ${claudeJsonNote}${concurrentHint}`;
  }
  if (rollbackCause instanceof ConfigClobberedError) {
    rollbackCause.message +=
      `\n[롤백 미실행] 복원은 한 파일도 하지 않았습니다 — 이동은 적용된 상태로 남아 있습니다. ` +
      `\`ctk scan\`으로 현재 상태를 확인하고, 다른 Claude Code 세션을 닫은 뒤 반대 방향으로 \`ctk move\`를 실행해 되돌리세요 ` +
      `(마지막 기록이 failure라 \`ctk rollback --last\`는 거부됩니다). 백업: ${backupRef}` +
      concurrentHint;
  } else if (rollbackCause instanceof RestoreTargetSymlinkError) {
    // 사전 패스가 쓰기 전에 거부했다(복원 0건) — 원인은 다른 세션이 아니라 대상이 링크라는 것이므로 처방이 다르다.
    rollbackCause.message +=
      `\n[롤백 미실행] 복원은 한 파일도 하지 않았습니다 — 이동은 적용된 상태로 남아 있습니다. ` +
      `복원 대상이 심볼릭 링크라 ctk가 그 링크를 일반 파일로 바꾸지 않았습니다. 링크를 의도한 것인지 확인한 뒤, ` +
      `${backupRef} 의 백업 사본으로 링크 대상 파일을 직접 되돌리거나 반대 방향으로 \`ctk move\`를 실행하세요.`;
  } else if (rollbackCause instanceof RollbackFailedError && rollbackCause.restoredKeys.length > 0) {
    rollbackCause.message +=
      `\n[롤백 부분 실행] 복원됨: ${rollbackCause.restoredKeys.join(", ")} / 미복원: ${rollbackCause.unrestoredKeys.join(", ")} — ` +
      `현재 상태는 이동이 일부만 되돌려진 것입니다(복원된 파일은 이동 전, 미복원 파일은 이동 후 내용). ` +
      `\`ctk scan\`으로 현재 상태를 확인하고, 다른 Claude Code 세션을 닫은 뒤 미복원 항목을 ${backupRef} 의 백업 사본으로 직접 되돌리거나 ` +
      `반대 방향으로 \`ctk move\`를 실행하세요(\`ctk rollback --last\`는 마지막 기록이 failure라 거부됩니다).` +
      concurrentHint;
  }

  // 지속 기록(run-log)이 읽을 수 있게 롤백 결과를 던질 오류에 붙인다 — journal은 스키마가 엄격해 이 신호를 못 싣는다.
  attachRollbackOutcome(rollbackCause ?? options.cause, {
    claude_json: report?.claudeJson?.status ?? (report !== null ? "absent" : "not_inspected"),
    claude_json_mcp_forbidden: report?.claudeJson?.mcpForbidden ?? mcpForbidden,
    restored_keys: report?.restoredKeys ?? (rollbackCause instanceof RollbackFailedError ? rollbackCause.restoredKeys : []),
    unrestored_keys: rollbackCause instanceof RollbackFailedError ? rollbackCause.unrestoredKeys : [],
  });

  try {
    const entry = options.buildEntry(result);
    writeJournalEntry(options.catalogPath, entry);
    commitAll(options.catalogPath, options.commitMessage(result));
  } catch {
    // journal 기록 자체가 실패해도 원래 오류를 삼키지 않는다(아래에서 그대로 재throw).
  }

  if (rollbackCause !== null) {
    if (rollbackCause instanceof Error && options.cause instanceof Error) {
      rollbackCause.cause = options.cause;
    }
    throw rollbackCause;
  }
  throw options.cause;
}

async function movePluginAsset(
  home: HomeContext,
  machineId: string,
  catalogPath: string,
  options: MoveOptions,
): Promise<MoveSummary> {
  const timeoutSec = options.timeoutSec ?? 30;
  const fromScope: InstallScope = options.from ?? "user";
  const toScope: InstallScope = options.to;
  const fromProjectPath = fromScope === "project" ? resolveProjectPath(home, options.fromProjectIndex) : null;
  const toProjectPath =
    toScope === "project" ? resolveProjectPath(home, options.toProjectIndex, options.toProjectHashPrefix) : null;
  if (fromScope === toScope && fromProjectPath === toProjectPath) throw new NoOpMoveError();

  const tmpCwd = mkdtempSync(path.join(tmpdir(), "ctk-move-"));
  const fromCwd = fromScope === "user" ? tmpCwd : fromProjectPath!;
  const toCwd = toScope === "user" ? tmpCwd : toProjectPath!;

  const configRoot = home.ctkConfigDir;
  const involvedProjectPaths = [...new Set([fromProjectPath, toProjectPath].filter((p): p is string => p !== null))];

  try {
    // ---- 1. before 스냅샷(백업·감사·저널 전부의 기준선) ----
    const configBefore = captureRootSnapshot(configRoot);
    const claudeJsonBeforeRaw = readClaudeJsonRawOrNull(claudeJsonPath(home));
    const projectBefores = new Map(involvedProjectPaths.map((p) => [p, captureRootSnapshot(path.join(p, ".claude"))]));

    const installedPluginsAbsPath = path.join(configRoot, "plugins", "installed_plugins.json");
    const installedPluginsShaBefore =
      configBefore.entries.find((e) => e.path === "plugins/installed_plugins.json")?.sha256 ?? null;
    const installedPluginsBefore = existsSync(installedPluginsAbsPath)
      ? parseInstalledPluginsFile(JSON.parse(readFileSync(installedPluginsAbsPath, "utf8")) as unknown)
      : { plugins: {} };
    // install_scope는 레지스트리(installed_plugins.json) 유래이며 move가 절대 바꾸지 않는다
    // (AC-2.1ⓑ) — journal에는 실측된 실제 값을 담는다(가정하지 않는다). L7 방어는
    // resolveRegistryScope() 안에 있다(아래 정의).
    const registryScope = resolveRegistryScope(installedPluginsBefore.plugins, options.assetId, fromScope);
    // 레지스트리에 없는 플러그인(synced 등)은 `claude plugin enable -s <scope>`의 동작이 실측되지
    // 않았다 — 백업 전에 거부한다(쓰기 0).
    if (registryScope === null) throw new UnregisteredPluginMoveError(options.assetId);

    // ---- 2. 백업(H4 — .claude.json도 함께 백업하고, before 스냅샷을 함께 저장한다) ----
    const fromSettingsAbs =
      fromScope === "user" ? path.join(configRoot, "settings.json") : path.join(fromProjectPath!, ".claude", "settings.json");
    const toSettingsAbs =
      toScope === "user" ? path.join(configRoot, "settings.json") : path.join(toProjectPath!, ".claude", "settings.json");
    // 복원기와 같은 판정으로 쓰기 전에 거부한다. .claude.json은 복원 대상이 아니라(rollback이 제외) 링크여도 막지 않는다.
    for (const abs of [fromSettingsAbs, toSettingsAbs]) {
      if (isSymlink(abs)) throw new SettingsSymlinkMoveError(abs);
    }
    // 하드링크는 `.claude.json`도 본다 — 링크(심볼릭)와 달리 복원 여부가 아니라 claude의 rename 쓰기가 문제다. 디렉터리는 nlink가
    // 원래 2 이상이라 파일만 본다(파일이 아닌 대상은 backupFile이 따로 거부한다).
    for (const abs of [fromSettingsAbs, toSettingsAbs, claudeJsonPath(home)]) {
      const st = statSync(abs, { throwIfNoEntry: false });
      if (st?.isFile() === true && st.nlink > 1) throw new ConfigHardlinkMoveError(abs);
    }
    const runId = snapshotIdFsSafe();
    const { backupRoot } = beginBackupRun(home.ctkHome, runId);
    const backupEntries: Record<string, ReturnType<typeof backupFile>> = {
      from_settings: backupFile(backupRoot, "from_settings", fromSettingsAbs),
      // H4 — `claude plugin disable/enable`이 실제로 건드리는 config_claude_json도 백업 대상에
      // 포함한다(AC-0.8 실측 — 읽기 명령만으로도 갱신된다. 롤백이 이걸 복원 못 하면 AC-2.3/2.5가
      // 구조적으로 성립하지 않는다).
      [CLAUDE_JSON_BACKUP_KEY]: backupFile(backupRoot, CLAUDE_JSON_BACKUP_KEY, claudeJsonPath(home)),
    };
    if (toSettingsAbs !== fromSettingsAbs) {
      backupEntries.to_settings = backupFile(backupRoot, "to_settings", toSettingsAbs);
    }
    const { manifestSha256 } = writeManifest(backupRoot, runId, backupEntries);
    const beforeRoots: BeforeSnapshotRoot[] = [
      { rootAbs: configRoot, entries: configBefore.entries },
      ...involvedProjectPaths.map((p) => ({ rootAbs: path.join(p, ".claude"), entries: projectBefores.get(p)!.entries })),
    ];
    writeBeforeSnapshot(backupRoot, { roots: beforeRoots });

    const buildFailureEntry = (result: JournalResult) =>
      buildPluginEnablementJournalEntry({
        assetId: options.assetId,
        machineId,
        homeDir: home.ctkHome,
        before: { install_scope: registryScope, enabled_at: fromScope },
        after: { install_scope: registryScope, enabled_at: result === "rolled_back" ? fromScope : toScope },
        backupRootAbs: backupRoot,
        manifestSha256,
        result,
      });
    // M8 — "조치 직후 우리가 남긴 값". apply(3단계) 성공 직후에만 채워진다 — 그 전에
    // rollbackAndThrow가 호출되면(apply 자체 실패) 아직 우리가 무엇을 썼는지 확정할 수 없으므로
    // undefined로 두고 검사를 생략한다. 박스(객체) 자체는 const로 두고 `.value`만 나중에 채운다 —
    // rollbackAndThrow 클로저가 항상 호출 시점의 최신 값을 읽어야 하므로 `let` 재할당 대신
    // 프로퍼티 갱신을 쓴다.
    const expectedCurrentShasBox: { value: Record<string, string | undefined> | undefined } = { value: undefined };
    const rollbackAndThrow = (cause: unknown): never =>
      rollbackAndRecord({
        cause,
        backupRoot,
        manifestSha256,
        home,
        catalogPath,
        assetId: options.assetId,
        buildEntry: buildFailureEntry,
        commitMessage: (result) => `ctk move (${result}): ${options.assetId} ${fromScope} -> ${toScope}`,
        expectedCurrentShas: expectedCurrentShasBox.value,
        enabledPluginId: options.assetId,
      });

    // ---- 3. 적용 ----
    try {
      await movePluginEnablement({
        assetId: options.assetId,
        fromScope,
        toScope,
        home,
        fromCwd,
        toCwd,
        timeoutSec,
      });
    } catch (err) {
      rollbackAndThrow(err);
    }
    expectedCurrentShasBox.value = {
      from_settings: sha256FileOrUndefined(fromSettingsAbs),
      ...(toSettingsAbs !== fromSettingsAbs ? { to_settings: sha256FileOrUndefined(toSettingsAbs) } : {}),
    };

    // ---- 4. 감사(AC-2.7) ----
    // M2/M5 — auditRoot는 .claude.json이 손상돼 있으면(파싱 실패) 이제 throw한다(조용히 {}로
    // 뭉개 감사를 통과시키지 않는다). 그 throw도 감사 위반과 동일하게 self-rollback을 트리거해야
    // 하므로 이 블록 전체를 try/catch로 감싼다. 감사 위반 자체도 M5 수정으로 평문 Error가 아니라
    // ForbiddenPathWriteError/WhitelistViolationError를 던진다(failure_class가 실제로 채워진다).
    try {
      // M10 — before의 캐시를 넘겨 안 바뀐 파일은 재해시를 건너뛴다.
      const configAfter = captureRootSnapshot(configRoot, configBefore.cache);
      const configAudit = auditRoot(
        { rootAbs: configRoot, tier1: TIER1_INTENTIONAL_WRITES, allowTier2Churn: true, claudeJsonAbs: claudeJsonPath(home), enabledPluginId: options.assetId },
        configBefore,
        configAfter,
        claudeJsonBeforeRaw,
      );
      if (!auditPassed(configAudit)) {
        throw auditFailureError(configAudit, "config 트리 감사 위반");
      }
      for (const projectPath of involvedProjectPaths) {
        const before = projectBefores.get(projectPath)!;
        const after = captureRootSnapshot(path.join(projectPath, ".claude"), before.cache);
        const projectAudit = auditRoot(
          { rootAbs: path.join(projectPath, ".claude"), tier1: TIER1_INTENTIONAL_WRITES, allowTier2Churn: false },
          before,
          after,
          null,
        );
        if (!auditPassed(projectAudit)) {
          throw auditFailureError(projectAudit, `project 트리 감사 위반(#${normalizePath(projectPath, home.ctkHome).path_hash.slice(0, 8)})`);
        }
      }
    } catch (err) {
      rollbackAndThrow(err);
    }

    // ---- 5. 검증(재스캔 실측, AC-2.1/2.6) ----
    try {
      await verifyPluginEnablementMove({
        assetId: options.assetId,
        fromScope,
        toScope,
        fromProjectPathHash: fromProjectPath !== null ? normalizePath(fromProjectPath, home.ctkHome).path_hash : null,
        toProjectPathHash: toProjectPath !== null ? normalizePath(toProjectPath, home.ctkHome).path_hash : null,
        installedPluginsAbsPath,
        installedPluginsShaBefore,
        home,
        machineId,
        cwd: tmpCwd,
        timeoutSec,
      });
    } catch (err) {
      rollbackAndThrow(err);
    }

    // ---- 6. journal(성공) ----
    const entry = buildPluginEnablementJournalEntry({
      assetId: options.assetId,
      machineId,
      homeDir: home.ctkHome,
      before: { install_scope: registryScope, enabled_at: fromScope },
      after: { install_scope: registryScope, enabled_at: toScope },
      backupRootAbs: backupRoot,
      manifestSha256,
      result: "success",
    });
    const { path: journalPath } = writeJournalEntry(catalogPath, entry);
    commitAll(catalogPath, `ctk move: ${options.assetId} ${fromScope} -> ${toScope}`);
    // 조치가 성공적으로 기록된 뒤에만 오래된 백업을 정리한다 — 중단된 복원이 있는 런과
    // 최근 keep개는 보호되므로 `ctk rollback --last`의 대상은 남는다(M1 후속).
    pruneBackupRuns(path.join(home.ctkHome, ".ctk-backups"));

    return {
      assetId: options.assetId,
      kind: "plugin",
      from: fromProjectPath ? `project:${fromScope}` : fromScope,
      to: toProjectPath ? `project:${toScope}` : toScope,
      journalPath,
    };
  } finally {
    rmSync(tmpCwd, { recursive: true, force: true });
  }
}

async function moveSkillAsset(
  home: HomeContext,
  machineId: string,
  catalogPath: string,
  options: MoveOptions,
): Promise<MoveSummary> {
  const fromScope: "user" | "project" = options.from ?? "user";
  const toScope: "user" | "project" = options.to;
  const fromProjectPath = fromScope === "project" ? resolveProjectPath(home, options.fromProjectIndex) : null;
  const toProjectPath =
    toScope === "project" ? resolveProjectPath(home, options.toProjectIndex, options.toProjectHashPrefix) : null;
  if (fromScope === toScope && fromProjectPath === toProjectPath) throw new NoOpMoveError();

  // H6 — assetId(frontmatter name)로 경로를 지어내지 않는다. probe로 실제 디렉터리를 되찾고,
  // 정확히 스코프가 일치하는 항목이 하나여야만 진행한다(0건/2건 이상은 판정 불가로 거부).
  const matches = findSkillDirsById(home, options.assetId).filter(
    (d) => d.scope === fromScope && (fromScope === "user" ? d.projectPath === null : d.projectPath === fromProjectPath),
  );
  if (matches.length !== 1) {
    throw new SkillLocationAmbiguousError(options.assetId, matches.length);
  }
  const sourceMatch = matches[0]!;
  const sourceAbs = sourceMatch.absPath;
  const dirName = sourceMatch.dirName;
  const destAbs =
    toScope === "user" ? path.join(home.ctkConfigDir, "skills", dirName) : path.join(toProjectPath!, ".claude", "skills", dirName);

  const configRoot = home.ctkConfigDir;
  const involvedProjectPaths = [...new Set([fromProjectPath, toProjectPath].filter((p): p is string => p !== null))];

  // ---- 1. before 스냅샷 ----
  const configBefore = captureRootSnapshot(configRoot);
  // 액션 **전에** 캡처한다(예전엔 감사 호출 시점에 읽어 before==after가 됐다).
  const claudeJsonBeforeRaw = readClaudeJsonRawOrNull(claudeJsonPath(home));
  const projectBefores = new Map(involvedProjectPaths.map((p) => [p, captureRootSnapshot(path.join(p, ".claude"))]));

  // ---- 2. 백업(이동 대상 스킬 디렉터리 자체 + 목적지 자리, H4: before 스냅샷도 저장) ----
  const runId = snapshotIdFsSafe();
  const { backupRoot } = beginBackupRun(home.ctkHome, runId);
  const backupEntries = {
    skill_dir: backupDirectory(backupRoot, "skill_dir", sourceAbs),
    // 목적지는 이동 전에는 존재하지 않는다(existed:false로 기록됨) — `ctk rollback --last`가
    // 나중에(이 함수 호출이 끝난 뒤에도) manifest만으로 "이동이 새로 만든 디렉터리를 지운다"를
    // 재현하려면 목적지 자리도 백업 항목으로 남아있어야 한다.
    skill_dir_dest: backupDirectory(backupRoot, "skill_dir_dest", destAbs),
  };
  const { manifestSha256 } = writeManifest(backupRoot, runId, backupEntries);
  const beforeRoots: BeforeSnapshotRoot[] = [
    { rootAbs: configRoot, entries: configBefore.entries },
    ...involvedProjectPaths.map((p) => ({ rootAbs: path.join(p, ".claude"), entries: projectBefores.get(p)!.entries })),
  ];
  writeBeforeSnapshot(backupRoot, { roots: beforeRoots });

  const buildFailureEntry = (result: JournalResult) =>
    buildSkillDirJournalEntry({
      assetId: options.assetId,
      machineId,
      homeDir: home.ctkHome,
      before: { location: fromScope, project_path_hash: fromProjectPath !== null ? normalizePath(fromProjectPath, home.ctkHome).path_hash : null },
      after: {
        location: result === "rolled_back" ? fromScope : toScope,
        project_path_hash:
          (result === "rolled_back" ? fromProjectPath : toProjectPath) !== null
            ? normalizePath((result === "rolled_back" ? fromProjectPath : toProjectPath)!, home.ctkHome).path_hash
            : null,
      },
      backupRootAbs: backupRoot,
      manifestSha256,
      result,
    });
  const rollbackAndThrow = (cause: unknown): never =>
    rollbackAndRecord({
      cause,
      backupRoot,
      manifestSha256,
      home,
      catalogPath,
      assetId: options.assetId,
      buildEntry: buildFailureEntry,
      commitMessage: (result) => `ctk move (${result}): ${options.assetId} (skill) ${fromScope} -> ${toScope}`,
    });

  // ---- 3. 적용 ----
  try {
    applyMoveSkillDir(sourceAbs, destAbs);
  } catch (err) {
    rollbackAndThrow(err);
  }

  // ---- 4. 감사 ----
  // M2/M5 — auditRoot 호출 자체가 던질 수 있으므로(손상된 .claude.json) 이 블록도 try/catch로
  // 감싸 self-rollback을 트리거한다. 감사 위반은 타입 오류(auditFailureError)로 던진다.
  const skillTier1 = [{ pattern: new RegExp(`^skills/${escapeRegExp(dirName)}(/|$)`), note: "Tier-1 대상 스킬" }];
  try {
    // M10 — before의 캐시를 넘겨 안 바뀐 파일은 재해시를 건너뛴다.
    const configAfter = captureRootSnapshot(configRoot, configBefore.cache);
    const configAudit = auditRoot({ rootAbs: configRoot, tier1: skillTier1, allowTier2Churn: true, claudeJsonAbs: claudeJsonPath(home) }, configBefore, configAfter, claudeJsonBeforeRaw);
    if (!auditPassed(configAudit)) {
      throw auditFailureError(configAudit, "config 트리 감사 위반");
    }
    for (const projectPath of involvedProjectPaths) {
      const before = projectBefores.get(projectPath)!;
      const after = captureRootSnapshot(path.join(projectPath, ".claude"), before.cache);
      const projectAudit = auditRoot({ rootAbs: path.join(projectPath, ".claude"), tier1: skillTier1, allowTier2Churn: false }, before, after, null);
      if (!auditPassed(projectAudit)) {
        throw auditFailureError(projectAudit, `project 트리 감사 위반(#${normalizePath(projectPath, home.ctkHome).path_hash.slice(0, 8)})`);
      }
    }
  } catch (err) {
    rollbackAndThrow(err);
  }

  // ---- 5. 검증 ----
  try {
    verifySkillDirMove({
      assetId: options.assetId,
      fromLocation: fromScope,
      toLocation: toScope,
      fromProjectPathHash: fromProjectPath !== null ? normalizePath(fromProjectPath, home.ctkHome).path_hash : null,
      toProjectPathHash: toProjectPath !== null ? normalizePath(toProjectPath, home.ctkHome).path_hash : null,
      destAbs,
      home,
      machineId,
    });
  } catch (err) {
    rollbackAndThrow(err);
  }

  // ---- 6. journal(성공) ----
  const entry = buildSkillDirJournalEntry({
    assetId: options.assetId,
    machineId,
    homeDir: home.ctkHome,
    before: { location: fromScope, project_path_hash: fromProjectPath !== null ? normalizePath(fromProjectPath, home.ctkHome).path_hash : null },
    after: { location: toScope, project_path_hash: toProjectPath !== null ? normalizePath(toProjectPath, home.ctkHome).path_hash : null },
    backupRootAbs: backupRoot,
    manifestSha256,
    result: "success",
  });
  const { path: journalPath } = writeJournalEntry(catalogPath, entry);
  commitAll(catalogPath, `ctk move: ${options.assetId} (skill) ${fromScope} -> ${toScope}`);

  return {
    assetId: options.assetId,
    kind: "skill",
    from: fromProjectPath ? `project:${fromScope}` : fromScope,
    to: toProjectPath ? `project:${toScope}` : toScope,
    journalPath,
  };
}

export async function runMove(options: MoveOptions): Promise<MoveSummary> {
  if (isBuiltinPluginId(options.assetId)) throw new BuiltinPluginMoveError(options.assetId);
  const startedAt = new Date();
  const home = resolveHomeContext();
  const localConfig = readLocalConfig(home);
  if (localConfig === null) throw new CatalogNotInitializedError();
  const catalogPath = localConfig.catalog_path;
  const machine = readOrCreateMachineIdentity(home, "local-machine");

  const lock = acquireLock(catalogPath, {
    command: "move",
    origin: "cli",
    started_at: startedAt.toISOString(),
    machine_id: machine.machine_id,
  });

  try {
    const kind = readCatalogAssetKind(catalogPath, options.assetId);
    assertMovableAssetKind(kind);
    const summary = kind === "plugin" ? await movePluginAsset(home, machine.machine_id, catalogPath, options) : await moveSkillAsset(home, machine.machine_id, catalogPath, options);

    writeRunLogSafely(catalogPath, {
      schema_version: 1,
      _scope: "machine_dependent",
      command: "move",
      args: { asset_id: options.assetId, to: options.to },
      machine_id: machine.machine_id,
      started_at: startedAt.toISOString(),
      finished_at: new Date().toISOString(),
      exit_code: 0,
      failure_class: null,
    });
    return summary;
  } catch (err) {
    // H3 — 실패(자기-롤백 성공/실패 포함)도 run-log를 남긴다(AC-5.1). journal은 각 단계에서
    // `rollbackAndRecord`가 이미 남겼다 — 여기서는 §7 관측 가능성의 마지막 관문(run-log)만 채운다.
    writeRunLogSafely(catalogPath, {
      schema_version: 1,
      _scope: "machine_dependent",
      command: "move",
      // 자기 롤백이 있었으면 그 결과(.claude.json 점검 상태·복원된/안 된 키)를 지속 기록에 남긴다 — 화면 메시지는 사라진다.
      args: { asset_id: options.assetId, to: options.to, ...(rollbackOutcomeOf(err) ?? {}) },
      machine_id: machine.machine_id,
      started_at: startedAt.toISOString(),
      finished_at: new Date().toISOString(),
      exit_code: 1,
      failure_class: extractFailureClass(err),
    });
    throw err;
  } finally {
    lock.release();
  }
}

