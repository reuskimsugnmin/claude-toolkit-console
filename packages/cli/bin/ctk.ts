#!/usr/bin/env node
// ctk CLI 진입점. 커맨드 표면은 plan §4.1 "CLI 표면 정의" 표를 따른다:
// init · scan · measure · gen · agent-probe · move · rollback · usage · web · doctor · verify.
// Step 2에서 구현: init · scan · doctor(--drift) · verify(ac1). 나머지는 이후 단계.
//
// 승인된 런타임 의존성이 zod 하나뿐이라(착수 조건 C5) CLI 파서 라이브러리를 쓰지 않고 argv를
// 직접 파싱한다 — 이 표면이 커지면 재검토 대상이다.

import { runInit } from "../src/commands/init.js";
import { runScan, CatalogNotInitializedError } from "../src/commands/scan.js";
import {
  runGenCli,
  runGenDryRun,
  summarizeUnresolved,
  describeActualCost,
  describeGenSummary,
  describeExcludedBundled,
  MissingRequiredFlagError,
} from "../src/commands/gen.js";
import { runAgentProbeCli, describeProbeCost } from "../src/commands/agent-probe.js";
import { runVerifySeal } from "../src/commands/verify-seal.js";
import {
  runDoctorDrift,
  runDoctorInterruptedRestores,
  runDoctorSubagentAttribution,
  runDoctorManagedPolicy,
  runDoctorUnlock,
  formatUnlockReport,
  unlockExitCode,
  formatManagedPolicyReport,
  managedPolicyExitCode,
  formatInterruptedRestoreAlert,
  NoSnapshotsError,
} from "../src/commands/doctor.js";
import { runVerifyAc1, NotYetScannedError } from "../src/commands/verify-ac1.js";
import { runVerifyAc3, SkillSourceNotFoundError } from "../src/commands/verify-ac3.js";
import { runMove, AssetNotFoundError, BuiltinPluginMoveError, NoOpMoveError, ProjectIndexOutOfRangeError } from "../src/commands/move.js";
import { runRollback, NoRollbackTargetError } from "../src/commands/rollback.js";
import { runMcpToggle, formatMcpToggleSummary } from "../src/commands/mcp-toggle.js";
import { listProjectLines, printable } from "../src/project-select.js";
import { resolveHomeContext } from "@ctk/probe";
import { measurementFailureHint, runMeasure } from "../src/commands/measure.js";
import { runUsage, NoMeasurementError } from "../src/commands/usage.js";
import { runWorkflowDoc } from "../src/commands/workflow-doc.js";
import { browserOpenTokenNotice, runExportViewModel, runWebServe } from "../src/commands/web.js";
import { openInBrowser } from "../src/open-browser.js";
import { LockContendedError } from "@ctk/sync";
import { DuplicateKeyDiffError, failureClassOf } from "@ctk/core";
import { parseStrictFlags } from "../src/flags.js";
import { McpMoveRejectedError, CliToolMoveUnsupportedError, RollbackFailedError } from "@ctk/actuator";

function readFlagValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  return args[index + 1];
}

/** 반복 가능한 플래그의 모든 값을 모은다 — `--plugin a --plugin b` → `["a", "b"]`. */
function readFlagValues(args: string[], flag: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && args[i + 1] !== undefined) values.push(args[i + 1] as string);
  }
  return values;
}

/**
 * 명령별로 받는 `--플래그`. 쓰기 명령 밖의 명령은 모르는 인자를 무시했다 — `ctk scan --help`가 도움말 대신 실제 scan을 돌아
 * 카탈로그에 스냅샷을 남겼다. 여기 없는 `--` 토큰은 실행 전에 거부한다. 새 플래그를 읽으면 여기에도 넣는다(빠지면 그 플래그가 거부된다).
 * ponytail: `--`로 시작하는 플래그 값(예: 대시로 시작하는 `--query` 문자열)도 거부된다 — 필요해지면 값 플래그를 구분한다.
 */
const KNOWN_FLAGS: Readonly<Record<string, readonly string[]>> = {
  init: ["--catalog", "--machine-alias"],
  scan: [],
  doctor: ["--drift", "--force", "--managed-policy", "--unlock"],
  web: ["--actions", "--export-view-model", "--no-projects", "--open", "--port"],
  verify: ["--installed-plugin-command", "--max-budget-usd", "--skill", "--timeout-sec"],
  move: ["--asset", "--from-project-index", "--from", "--project-index", "--to"],
  rollback: ["--last"],
  mcp: ["--asset", "--project-hash", "--project"],
  measure: ["--no-credentials-ok", "--transcripts"],
  gen: [
    "--allow-concurrent-sessions", "--allow-managed-policy", "--dry-run", "--max-assets", "--max-budget-usd", "--no-llm",
    "--plugin", "--resume", "--retry-blocked", "--timeout-sec", "--upgrade-rule-extract", "--yes",
  ],
  "agent-probe": ["--catalog", "--machine-id", "--max-budget-usd", "--model", "--query", "--skill", "--timeout-sec"],
  usage: ["--json", "--unused-expensive"],
  "workflow-doc": ["--check", "--write"],
};

/** 실행 전 관문 — 도움말이면 0, 모르는 플래그면 1, 통과면 `null`. */
function preflightArgs(command: string | undefined, rest: readonly string[]): number | null {
  if (command === undefined || !Object.hasOwn(KNOWN_FLAGS, command)) return null;
  const known = KNOWN_FLAGS[command]!;
  const usage = `사용법: ctk ${command}${known.length > 0 ? ` [${known.join(" | ")}]` : " (플래그 없음)"}`;
  if (rest.includes("--help") || rest.includes("-h")) {
    console.log(usage);
    return 0;
  }
  const unknown = rest.filter((t) => t.startsWith("-") && !known.includes(t));
  if (unknown.length === 0) return null;
  console.error(`FAIL unknown_flag: ${printable(unknown.join(" "))} — 아무것도 실행하지 않았다`);
  console.error(usage);
  return 1;
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);

  const preflight = preflightArgs(command, rest);
  if (preflight !== null) {
    process.exitCode = preflight;
    return;
  }

  try {
    switch (command) {
      case "init": {
        const catalog = readFlagValue(rest, "--catalog");
        const machineAlias = readFlagValue(rest, "--machine-alias");
        const result = await runInit({ catalog, machineAlias });
        console.log(
          `ctk init ${result.created ? "완료" : "이미 초기화됨(카탈로그 설정 확인)"} — catalog: ${result.catalogPath}, machine_id: ${result.machineId}`,
        );
        return;
      }
      case "scan": {
        const summary = await runScan();
        console.log(`ctk scan 완료 (${summary.durationMs}ms)`);
        console.log(`  스냅샷: ${summary.snapshotPath}`);
        console.log(`  실행 로그: ${summary.runLogPath}`);
        // ⚠️ 종류를 손으로 나열하지 않는다 — 문자열 보간은 타입 축이 닿지 않아 `AssetKind`가
        // 늘어도 컴파일이 침묵하고 새 종류가 **화면에서만 사라진다**(등재 ≠ 도달).
        console.log(
          `  자산: ${Object.entries(summary.assetCounts)
            .map(([kind, count]) => `${kind}=${count}`)
            .join(" ")}`,
        );
        console.log(`  Installation: ${summary.installationCount}건, Toggle: ${summary.toggleCount}건`);
        console.log(`  스코프 분포: ${JSON.stringify(summary.scopeDistribution)}`);
        console.log(`  CLI 내장(builtin) 플러그인: ${summary.builtinPluginsExcluded}건 — 자산으로 수집하지 않는다`);
        for (const warning of summary.warnings) {
          console.warn(`  ⚠️ ${warning}`);
        }
        return;
      }
      case "doctor": {
        // §7.2 — 중단된 복원은 다른 어떤 요약보다 먼저 표시한다. 대상 자리가 비어 보이지만
        // 사본이 남아 있는 유일한 상태이므로, 이 경보가 묻히면 복구 가능한 상황을 손실로 오인한다.
        const alert = formatInterruptedRestoreAlert(runDoctorInterruptedRestores());
        if (alert !== null) {
          console.error(alert);
          console.error("");
        }
        // R17 — 가장 최근 `ctk measure`가 Agent tool_use 건수 대비 신규 subagent 파일 수 괴리를
        // 남겼으면 여기서 노출한다(수용 기준: "subagent_attribution: unresolved + ctk doctor 노출").
        const subagentGap = runDoctorSubagentAttribution();
        if (subagentGap !== null) {
          console.error(
            `⚠️  R17 서브에이전트 귀속 괴리 (${subagentGap.runLogFile}) — Agent tool_use ${subagentGap.agentToolUseCount}건 vs ` +
              `신규 subagent 파일 ${subagentGap.newSubagentFiles}건. 해당 실행 범위에서 일부 서브에이전트 호출을 미확인.`,
          );
          console.error("");
        }
        if (rest.includes("--unlock")) {
          // stale 락의 **수동 회수**. 살아 있는 보유자는 거부하고, 판정 불가(다른 머신)는
          // --force를 요구한다 — 확인 없이 부수는 도구가 아니다.
          const report = runDoctorUnlock({ force: rest.includes("--force") });
          console.log(formatUnlockReport(report));
          process.exitCode = unlockExitCode(report);
          return;
        }
        if (rest.includes("--managed-policy")) {
          const report = runDoctorManagedPolicy();
          console.log(formatManagedPolicyReport(report));
          // 판정 불가·위험 키는 **종료 코드로도** 드러낸다 — 릴리스 게이트가 사람 눈에만
          // 기대면 CI에서 아무것도 막지 못한다("실패가 아무것도 막지 않으면 신호가 아니다").
          process.exitCode = managedPolicyExitCode(report);
          return;
        }
        if (rest.includes("--drift")) {
          const drift = runDoctorDrift();
          console.log(`드리프트 (${drift.fromSnapshot} → ${drift.toSnapshot})`);
          console.log(`  유입: ${drift.added.length > 0 ? drift.added.join(", ") : "(없음)"}`);
          console.log(`  이탈: ${drift.removed.length > 0 ? drift.removed.join(", ") : "(없음)"}`);
          console.log(`  무변경: ${drift.unchangedCount}건`);
          return;
        }
        console.error("사용법: ctk doctor --drift | --managed-policy | --unlock [--force]");
        process.exitCode = 1;
        return;
      }
      case "web": {
        const exportPath = readFlagValue(rest, "--export-view-model");
        if (exportPath === undefined) {
          const portFlag = readFlagValue(rest, "--port");
          const actions = rest.includes("--actions");
          const { server, sessionToken, exposureNotice } = await runWebServe({
            port: portFlag === undefined ? 0 : Number(portFlag),
            actions,
            includeProjects: !rest.includes("--no-projects"),
          });
          const url = sessionToken === null ? server.url : `${server.url}/#token=${sessionToken}`;
          if (sessionToken === null) {
            console.log(`ctk web (조회 전용) — ${url}`);
            console.log("  GET/HEAD만 응답한다. 쓰기 액션을 열려면 --actions를 준다.");
          } else {
            // 토큰은 URL 프래그먼트로 전달한다 — 프래그먼트는 서버 로그·Referer에 남지 않는다.
            console.log(`ctk web (액션 모드) — ${url}`);
            console.log("  이 URL을 브라우저에 붙여넣는다. 토큰은 메모리에만 있고 종료 시 사라진다.");
            console.log("  쓰기 액션: scan · rollback · move · gen(2단계 승인).");
          }
          if (rest.includes("--open")) {
            // 고지를 **열기 전에** 낸다 — 연 뒤에 알리면 이미 인자에 실린 뒤다.
            const tokenNotice = browserOpenTokenNotice(sessionToken !== null);
            if (tokenNotice !== null) console.error(tokenNotice);
            const outcome = openInBrowser(url);
            if (!outcome.opened) {
              // 실패를 조용히 삼키지 않는다 — 사용자는 브라우저가 열릴 것으로 기대하고 기다린다.
              console.error(
                outcome.reason === "unsupported_platform"
                  ? "  브라우저를 자동으로 열 수 없는 플랫폼이다 — 위 URL을 직접 연다."
                  : "  브라우저 실행에 실패했다 — 위 URL을 직접 연다.",
              );
            }
          }
          console.log("  Ctrl+C로 종료한다 — 데몬으로 상주하지 않는다.");
          // 노출 고지는 stderr로 낸다 — stdout을 파싱하는 스크립트를 깨지 않으면서 사람 눈에는 띈다.
          if (exposureNotice !== null) console.error(exposureNotice);
          // 포그라운드 프로세스로 남는다(ADR-003 데몬 불변식). 여기서 return하면 이벤트 루프가
          // 살아 있는 동안 프로세스가 유지된다.
          return;
        }
        const result = runExportViewModel(exportPath);
        console.log(`뷰모델 출력 완료 — ${result.path}`);
        console.log(`  자산 ${result.assetCount}건`);
        console.log(
          `  사용량 순위 ${result.rankedCount}건 · 순위 불가(미측정/근사) ${result.unrankableCount}건`,
        );
        console.log(
          result.freshnessDays === null
            ? "  마지막 스캔: 기록 없음"
            : `  마지막 스캔: ${result.freshnessDays}일 전`,
        );
        // 순위가 결론으로 읽힐 자격이 없으면 그 사실을 숫자보다 먼저 말한다.
        const quality = result.rankingQuality;
        if (!quality.is_meaningful) {
          const why =
            quality.reason === "no_measured_assets"
              ? "점유가 측정된 자산이 없다"
              : `점유가 측정된 ${quality.measured_count}건이 전부 0토큰이다`;
          console.log(
            `  ⚠️  "안 쓰는데 비싼 툴" 순위는 아직 결론이 될 수 없다 — ${why} ` +
              `(미측정 ${quality.unmeasured_count}건). \`ctk measure\`에 count_tokens 크레덴셜이 필요하다.`,
          );
        }
        return;
      }
      case "verify": {
        if (rest[0] === "seal") {
          const budget = readFlagValue(rest, "--max-budget-usd");
          const timeout = readFlagValue(rest, "--timeout-sec");
          const pluginCmd = readFlagValue(rest, "--installed-plugin-command");
          const report = await runVerifySeal({
            maxBudgetUsd: budget !== undefined ? Number(budget) : undefined,
            timeoutSec: timeout !== undefined ? Number(timeout) : undefined,
            installedPluginCommand: pluginCmd,
          });
          const sig = report.result.signals;
          console.log(`ctk verify seal — 검증 ${report.previousVerifiedVersion} → 실제 ${report.actualVersion}`);
          console.log(`  양성 대조군(탐지 가능한가): ${sig.positiveControlDetected ? "통과" : "실패"}`);
          // (i)은 3상태다 — "미측정"을 "통과"로 쓰면 아무것도 증명하지 않은 신호가 통과에 섞인다.
          const HOOK_MARKER_TEXT = {
            confirmed_absent: "통과 (대조군 확인됨)",
            present: "실패 — 봉인 세션에서 훅이 발화했다",
            unmeasured:
              "미측정 — settings.json의 SessionStart 훅이 마커 경로를 쓰지 않는다. " +
              "그 훅을 배선해야 이 축을 잴 수 있다",
          } as const;
          console.log(`  (i) 훅 마커 미생성: ${HOOK_MARKER_TEXT[sig.hookMarker]}`);
          // (ii)도 3상태다 — "미측정"을 "통과"로도 "실패"로도 적지 않는다. 못 잰 것은 못 잰
          // 것이고, 그 구분이 사라지면 재시도해야 할 상황이 봉인 파손으로 읽힌다(또는 그 반대).
          const CLAUDE_MD_TEXT = {
            confirmed_absent: "통과",
            present: "실패 — 봉인 세션이 실제 CLAUDE.md를 로드했다",
            // ⚠️ **못 잰 이유를 잴 수 있게 한다.** 재시도는 유료 세션 3회이고, 원인에 따라
            // 결정적으로 수렴하지 않는다 — 이유를 말하지 않으면 사용자는 카탈로그의 버전
            // 문자열을 손으로 고치는 법부터 찾고, 그 순간 프리플라이트 게이트가 사라진다.
            unmeasured:
              `미측정 (exit=${sig.claudeMdDiagnostic.exitCode ?? "신호 종료"}, ` +
              `응답: ${JSON.stringify(sig.claudeMdDiagnostic.answerExcerpt)}) — ` +
              "봉인이 깨졌다는 뜻이 아니라 이번에 재지 못했다는 뜻이다. " +
              "exit이 0이 아니면 인증·타임아웃을, 0인데 응답이 YES/NO가 아니면 프롬프트를 본다",
          } as const;
          console.log(`  (ii) CLAUDE.md 미로드: ${CLAUDE_MD_TEXT[sig.claudeMdString]}`);
          const ROUTING_TEXT = {
            confirmed_unrecognized: "통과",
            recognized: "실패 — 봉인 세션이 설치된 플러그인 커맨드를 인식했다",
            unmeasured:
              "미측정 — 타임아웃이거나 출력이 비어 판정 근거가 없다. 봉인 파손이 아니라 못 잰 것이다",
          } as const;
          console.log(`  (iii) 플러그인 커맨드 미인식: ${ROUTING_TEXT[sig.pluginCommandRouting]}`);
          if (report.updated) {
            console.log(`  ✅ 봉인 재증명 완료 — verified_cli_version을 ${report.actualVersion}로 갱신했다`);
          } else {
            console.error(`  ❌ 봉인 재증명 실패 — 기록을 갱신하지 않았다(봉인이 깨진 채 통과시키지 않는다)`);
            process.exitCode = 1;
          }
          return;
        }
        if (rest[0] === "ac1") {
          const report = await runVerifyAc1();
          console.log(
            `AC-1.1 독립 대조(plugin) — 스냅샷 ${report.snapshotPluginCount}건 vs 재구성 ${report.reconstructedPluginCount}건`,
          );
          if (report.independentPluginIdsMatch) {
            console.log("  일치 — diff 0건");
          } else {
            console.log(`  불일치 — 스냅샷에만: ${report.onlyInSnapshot.join(", ")}`);
            console.log(`  불일치 — 재구성에만: ${report.onlyInReconstruction.join(", ")}`);
            process.exitCode = 1;
          }
          return;
        }
        if (rest[0] === "ac3") {
          const report = await runVerifyAc3({ skillPath: readFlagValue(rest, "--skill") });
          console.log(`AC-3 진입 스킬 검증 — ${report.name}`);

          // AC-3.1 — 상한 비교는 measured일 때만 성립한다. 미측정을 통과로 인쇄하지 않는다.
          if (report.budgetValue.state === "measured") {
            const verdict = report.budgetExceeded === true ? "초과" : "이내";
            console.log(
              `  AC-3.1 상시 비용: ${report.budgetValue.value_tokens} 토큰 / 상한 ${report.budgetTokens} — ${verdict}`,
            );
          } else if (report.budgetValue.state === "unmeasured") {
            console.log(
              `  AC-3.1 상시 비용: 미측정(reason: ${report.budgetValue.reason}) — 상한 ${report.budgetTokens}과 비교하지 못했다`,
            );
            // 원인 분류가 있으면 처방까지 낸다 — 분류만 보여 주면 사용자는 무엇을 고칠지 모른다(안전 원칙 6).
            if (report.budgetValue.failure_kind !== undefined) {
              console.log(`    ⚠️  ${report.budgetValue.failure_kind}: ${measurementFailureHint(report.budgetValue.failure_kind)}`);
            }
          } else {
            console.log(`  AC-3.1 상시 비용: approx_bytes=${report.budgetValue.approx_bytes} (토큰 아님)`);
          }

          // AC-3.2 — 두 규칙의 상태를 따로 출력한다. 이름 대조 미실행을 "위반 0건"과 같은 줄에
          // 쓰면 검사하지 않은 것이 통과로 읽힌다.
          const pathViolations = report.lint.violations.filter((v) => v.rule === "concrete_asset_path");
          const nameViolations = report.lint.violations.filter((v) => v.rule === "asset_name_literal");
          console.log(`  AC-3.2 구체 자산 경로: 위반 ${pathViolations.length}건`);
          if (report.lint.nameCheck.state === "checked") {
            console.log(
              `  AC-3.2 자산 이름 리터럴: 위반 ${nameViolations.length}건 (카탈로그 자산 ${report.lint.nameCheck.namesCompared}개와 대조)`,
            );
          } else {
            console.log(
              `  AC-3.2 자산 이름 리터럴: 미검사(reason: ${report.lint.nameCheck.reason}) — 카탈로그가 없어 대조하지 못했다`,
            );
          }
          for (const violation of report.lint.violations) {
            console.error(`    ${report.skillPath}:${violation.line} [${violation.rule}] ${violation.match} — ${violation.note}`);
          }
          if (report.hasViolation) process.exitCode = 1;
          return;
        }
        console.error("사용법: ctk verify ac1 | ac3 [--skill <경로>] | seal");
        process.exitCode = 1;
        return;
      }
      case "move": {
        // 오타(`--form`)·`--x=y`·반복을 무시하면 `--from` 같은 선택 플래그가 기본값(user)으로 조용히 바뀐다 — 알려진 쌍만 받는다.
        const moveFlags = parseStrictFlags(rest, ["--asset", "--to", "--project-index", "--from", "--from-project-index"]);
        const assetId = moveFlags?.["--asset"];
        const to = moveFlags?.["--to"];
        if (!assetId || (to !== "user" && to !== "project")) {
          console.error("사용법: ctk move --asset <id> --to <user|project> [--project-index N] [--from <user|project>] [--from-project-index N]");
          process.exitCode = 1;
          return;
        }
        const toProjectIndexRaw = moveFlags?.["--project-index"];
        const fromRaw = moveFlags?.["--from"];
        const fromProjectIndexRaw = moveFlags?.["--from-project-index"];
        const summary = await runMove({
          assetId,
          to,
          toProjectIndex: toProjectIndexRaw !== undefined ? Number(toProjectIndexRaw) : undefined,
          from: fromRaw === "user" || fromRaw === "project" ? fromRaw : undefined,
          fromProjectIndex: fromProjectIndexRaw !== undefined ? Number(fromProjectIndexRaw) : undefined,
        });
        console.log(`ctk move 완료 — ${summary.assetId}(${summary.kind}) ${summary.from} -> ${summary.to}`);
        console.log(`  journal: ${summary.journalPath}`);
        return;
      }
      case "rollback": {
        if (!rest.includes("--last")) {
          console.error("사용법: ctk rollback --last");
          process.exitCode = 1;
          return;
        }
        const summary = await runRollback({ last: true });
        console.log(`ctk rollback 완료 — ${summary.assetId}(${summary.action}) 되돌림`);
        console.log(`  journal: ${summary.journalPath}`);
        if (summary.claudeJsonNote !== null) console.log(`  ⚠️ ${summary.claudeJsonNote}`);
        return;
      }
      case "mcp": {
        // `ctk mcp` 단독 → 프로젝트 목록(인덱스 없이 `hash8  이름`). `disable|enable`은 --project-hash/--project 중 하나(생략 시 cwd의 git 루트).
        const [verb] = rest;
        if (verb === undefined) {
          const lines = listProjectLines(resolveHomeContext());
          // 빈 출력은 "목록 없음"과 "실패"를 구분하지 못한다 — 0건을 말로 적는다(안전 원칙 7).
          // 하네스는 그 디렉터리에서 세션을 열거나 local 서버를 추가할 때 키를 만든다(user 스코프 추가로는 안 생긴다).
          if (lines.length === 0) console.log("알려진 프로젝트가 없다 — 그 프로젝트에서 Claude Code를 한 번 연 뒤 다시 실행한다.");
          for (const line of lines) console.log(line);
          return;
        }
        // 알려진 `--flag <값>` 쌍만 받는다 — 오타·`--x=y`·반복·위치 인자를 무시하면 선택자가 "없음"으로 읽혀 cwd 프로젝트로 바뀐다(flags.ts).
        // 플래그 목록은 여기(호출 지점)에 둔다 — README 계약 테스트가 bin의 리터럴로 플래그 존재를 확인한다(move와 같다).
        const mf = parseStrictFlags(rest.slice(1), ["--asset", "--project-hash", "--project"]);
        const assetId = mf?.["--asset"];
        if ((verb !== "disable" && verb !== "enable") || mf === null || assetId === undefined) {
          console.error("사용법: ctk mcp  |  ctk mcp <disable|enable> --asset <id> [--project-hash <hex> | --project <경로>]");
          console.error("  `ctk mcp`는 프로젝트 목록(hash8  이름)을 보인다. 프로젝트를 생략하면 현재 디렉터리의 git 루트다.");
          process.exitCode = 1;
          return;
        }
        const summary = await runMcpToggle({ op: verb, assetId, projectHash: mf["--project-hash"], project: mf["--project"] });
        for (const line of formatMcpToggleSummary(summary)) console.log(printable(line));
        return;
      }
      case "measure": {
        const transcriptsDir = readFlagValue(rest, "--transcripts");
        const noCredentialsOk = rest.includes("--no-credentials-ok");
        const summary = await runMeasure({ transcriptsDir, noCredentialsOk });
        console.log(`ctk measure 완료 (${summary.durationMs}ms)`);
        console.log(`  스냅샷: ${summary.snapshotPath}`);
        console.log(`  실행 로그: ${summary.runLogPath}`);
        console.log(
          `  트랜스크립트: ${summary.transcriptFilesParsed}개 파일 (파싱 실패 ${summary.parseFailureCount}건)`,
        );
        console.log(
          `  UsageMetric: ${summary.usageMetricCount}건 · SessionUsage: ${summary.sessionUsageCount}건 · Occupancy: ${summary.occupancyCount}건`,
        );
        console.log(
          `  미귀속 호출: ${summary.unattributedCallCount}건 · occupancy_divergence: ${summary.occupancyDivergenceCount}건 · usage_divergence: ${summary.usageDivergenceCount}건`,
        );
        console.log(
          `  R17 대조(이번 실행 범위) — Agent tool_use: ${summary.agentToolUseCountThisRun}건 vs 신규 subagent 파일: ${summary.newSubagentFilesThisRun}건` +
            (summary.subagentAttributionGap ? " ⚠️ 괴리" : " 일치"),
        );
        // 라벨에 특정 env 이름을 박지 않는다 — 크레덴셜은 SDK 체인(env·`ant` 프로파일·WIF) 어디서든
        // 올 수 있고, 이름을 박으면 프로파일로 측정한 사용자에게 거짓을 표시한다(2026-08-24 정정).
        console.log(`  count_tokens 크레덴셜: ${summary.credentialsAvailable ? "해석됨" : "없음(unmeasured로 열화)"}`);
        if (summary.credentialProbeFailureKind !== null) {
          console.log(`  ⚠️  측정 실패(${summary.credentialProbeFailureKind}) — ${measurementFailureHint(summary.credentialProbeFailureKind)}`);
        }
        return;
      }
      case "gen": {
        const maxAssets = readFlagValue(rest, "--max-assets");
        // `--plugin`(반복 가능) — 문서 생성 대상으로 삼을 번들 부모 id. 미지정이면 `[]`
        // (결정 6 "기본 무동작") — 번들 자식은 문이 이미 닫혀 있다.
        const bundledParents = readFlagValues(rest, "--plugin");
        if (rest.includes("--dry-run")) {
          // AC-3.8 — 네트워크 호출 0 · 서브프로세스 spawn 0. 파일 직독만 한다.
          // 실제 실행과 같은 플래그를 받아야 미리보기 건수가 실행 건수와 같다(--retry-blocked도 빠져 있었다).
          const report = runGenDryRun({
            maxAssets: maxAssets !== undefined ? Number(maxAssets) : undefined,
            retryBlocked: rest.includes("--retry-blocked"),
            upgradeRuleExtract: rest.includes("--upgrade-rule-extract"),
            bundledParents,
          });
          console.log(`ctk gen --dry-run (로컬 전용 미리보기 — 네트워크·spawn 없음)`);
          console.log(`  생성 대상: ${report.assetCount}건 · 원본 크기 합계: ${report.approxBytes} bytes`);
          if (report.upgradeUnreadable > 0) {
            console.log(`  ⚠️ --upgrade-rule-extract: gen_mode를 읽지 못해 대상에서 뺀 자산 ${report.upgradeUnreadable}건(LLM 문서로 추측하지 않는다)`);
          }
          for (const line of summarizeUnresolved(report.unresolved)) console.log(`  ⚠️ ${line}`);
          if (report.skipped.length > 0) {
            // 위생 거부는 "원본 없음"과 이유가 다르다 — 뭉치면 사용자가 무엇을 고쳐야 할지 모른다.
            const byClass = new Map<string, number>();
            for (const s of report.skipped) byClass.set(s.failureClass, (byClass.get(s.failureClass) ?? 0) + 1);
            const summary = [...byClass].map(([k, v]) => `${k} ${v}건`).join(" · ");
            console.log(`  ⚠️ 위생 검사가 거부해 건너뜀: ${report.skipped.length}건 (${summary})`);
          }
          const excludedNotice = describeExcludedBundled(report.excludedBundled);
          if (excludedNotice !== null) console.log(`  ⚠️ ${excludedNotice}`);
          return;
        }
        const budget = readFlagValue(rest, "--max-budget-usd");
        const timeout = readFlagValue(rest, "--timeout-sec");
        const summary = await runGenCli({
          maxAssets: maxAssets !== undefined ? Number(maxAssets) : undefined,
          maxBudgetUsd: budget !== undefined ? Number(budget) : undefined,
          timeoutSec: timeout !== undefined ? Number(timeout) : undefined,
          resume: rest.includes("--resume"),
          noLlm: rest.includes("--no-llm"),
          retryBlocked: rest.includes("--retry-blocked"),
          upgradeRuleExtract: rest.includes("--upgrade-rule-extract"),
          allowManagedPolicy: rest.includes("--allow-managed-policy"),
          allowConcurrentSessions: rest.includes("--allow-concurrent-sessions"),
          yes: rest.includes("--yes"),
          bundledParents,
        });
        for (const line of describeGenSummary(summary.results)) console.log(line);
        // 건너뛴 자산은 이유를 그대로 노출한다 — "처리됨"과 "조용히 빠짐"을 구분한다(안전 원칙 6).
        for (const r of summary.results.filter((x) => x.reason !== undefined)) {
          console.log(`    ${r.assetId}: ${r.reason}`);
          for (const d of r.detail ?? []) console.log(`        └ ${d}`);
        }
        if (summary.stoppedEarly) {
          console.log(`  ⚠️ 예산 초과로 조기 종료 — 남은 대상은 \`ctk gen --resume\`으로 이어서 처리한다`);
        }
        const inj = summary.injectionFindingsTotal;
        console.log(
          `  인젝션 후검증 — 지시문 ${inj.directive} · 실행명령 ${inj.executable} · URL ${inj.url} · 길이 ${inj.length}`,
        );
        // 제거한 링크를 요약에도 남긴다 — 자산별 경고는 스크롤에 묻힌다.
        if (summary.urlScrub.removed > 0) {
          // 개수가 아니라 **호스트를 보여준다**(심사 M1) — 개수만으로는 사용자가 판단할 수 없다.
          console.log(
            `  ℹ️ 허용 도메인 밖 링크 ${summary.urlScrub.removed}건 제거 — 문서는 저장됐고 링크만 빠졌다`,
          );
          console.log(`     호스트: ${summary.urlScrub.hosts.join(", ")}`);
        }
        // 실제로 나간 돈을 남긴다 — 지난 배치는 끝나고도 실지출을 알 수 없었다(견적만 있었다).
        console.log(`  ${describeActualCost(summary.cost)}`);
        console.log(`  인덱스: ${summary.indexPath}`);
        if (summary.sealAudit.claudeJson === "unmeasured") {
          console.log("  ⚠️ 봉인 감사 .claude.json 의미 diff: unmeasured (프로덕션 경로에서는 측정되지 않았다 — 통과가 아니다)");
        }
        // ⚠️ **실패를 삼키지 않는다(안전 원칙 7).** 자산별 skip으로 범위를 좁혔다는 것이
        // "실패가 없었다"는 뜻은 아니다 — 한 건이라도 call_failed면 종료 코드로 드러낸다.
        // 그러지 않으면 배치 스크립트와 CI가 "전부 성공"으로 읽는다.
        const callFailed = summary.results.filter((r) => r.reason === "call_failed").length;
        if (callFailed > 0) {
          console.error(
            `  ❌ claude -p 호출 실패 ${callFailed}건 — 위 사유를 보라. 해당 자산은 stale로 남아 다음 실행이 다시 시도한다.`,
          );
          process.exitCode = 1;
        }
        return;
      }
      case "agent-probe": {
        const catalog = readFlagValue(rest, "--catalog");
        const query = readFlagValue(rest, "--query");
        const budget = readFlagValue(rest, "--max-budget-usd");
        const timeout = readFlagValue(rest, "--timeout-sec");
        const machineId = readFlagValue(rest, "--machine-id");
        if (catalog === undefined || query === undefined || machineId === undefined) {
          console.error(
            '사용법: ctk agent-probe --catalog <합성 카탈로그 루트> --machine-id <머신 id> --query "<질의>" --max-budget-usd <수치> --timeout-sec <초>',
          );
          console.error("  --catalog    catalog/index.json 을 담은 디렉터리의 **부모**(예: fixtures/agent-probe-catalog)");
          console.error("  --machine-id 진단에서 '이 로컬'로 삼을 머신 — machines/<id>/ 가 실재해야 한다");
          console.error("  --model      진단 모델(생략 시 고정 기준선). 결과에 어떤 모델로 쟀는지 함께 실린다");
          process.exitCode = 1;
          return;
        }
        const result = await runAgentProbeCli({
          catalog,
          machineId,
          query,
          model: readFlagValue(rest, "--model"),
          maxBudgetUsd: budget !== undefined ? Number(budget) : undefined,
          timeoutSec: timeout !== undefined ? Number(timeout) : undefined,
          skillPath: readFlagValue(rest, "--skill"),
        });
        console.log(`ctk agent-probe (AC-3.3 진단 — 카탈로그·config에 쓰지 않음)`);
        console.log(`  카탈로그 루트: ${result.catalogRoot}`);
        console.log(`  이 로컬로 삼은 머신: ${result.machineId}`);
        // 사본이 원문과 어디가 다른지 항상 밝힌다 — 무엇을 시험했는지 모르는 결과는 근거가 못 된다.
        console.log(`  시험한 스킬: 프로덕션 원문에서 \`${result.replacedHeading}\` 절만 교체한 사본`);
        console.log(`  exit=${result.exitCode ?? "null"}${result.timedOut ? " (타임아웃)" : ""}`);
        // 유료 실행의 지출을 남긴다 — `sync`를 호출하지 않는 계약이라 남길 자리는 화면뿐이다.
        console.log(`  ${describeProbeCost(result)}`);
        console.log(result.stdout);
        return;
      }
      case "usage": {
        const nRaw = readFlagValue(rest, "--unused-expensive");
        const n = nRaw !== undefined ? Number(nRaw) : 5;
        const report = runUsage({ unusedExpensive: n });
        const asJson = rest.includes("--json");
        if (asJson) {
          console.log(JSON.stringify(report, null, 2));
          return;
        }
        // 순위가 결론으로 읽힐 자격이 없으면 **숫자보다 먼저** 말한다 — `ctk web`은 이미
        // 그렇게 하는데 이 경로만 빠져 있었다(안전 원칙 5).
        if (!report.rankingQuality.is_meaningful) {
          const why =
            report.rankingQuality.reason === "no_measured_assets"
              ? "점유가 측정된 자산이 없다"
              : `점유가 측정된 ${report.rankingQuality.measured_count}건이 전부 0토큰이다`;
          console.error(
            `⚠️  이 순위는 아직 결론이 될 수 없다 — ${why} (미측정 ${report.rankingQuality.unmeasured_count}건).\n` +
              `    ANTHROPIC_API_KEY를 설정하고 \`ctk measure\`를 다시 돌리면 점유가 측정된다.`,
          );
        }
        console.log(`ctk usage --unused-expensive ${n} — 스냅샷 ${report.snapshotId}`);
        for (const row of report.rows) {
          console.log(
            `  ${row.asset_id}: idle=${row.idle_tokens}tok call_count=${row.call_count} last_used_at=${row.last_used_at ?? "(없음)"} ` +
              `token_sum=${row.token_sum} attribution=${row.attribution_source ?? "(없음)"}/${row.attribution_rule ?? "(없음)"} ` +
              `(스냅샷:${row.snapshot_id}, 파싱한 트랜스크립트:${row.transcript_files_parsed}개)`,
          );
        }
        if (report.excludedUnmeasuredAssetIds.length > 0) {
          console.log(`  순위 제외(occupancy 미측정): ${report.excludedUnmeasuredAssetIds.join(", ")}`);
        }
        return;
      }
      default: {
        console.error(`알 수 없는 명령: ${command ?? "(없음)"}`);
        console.error("사용법: ctk <init|scan|measure|usage|doctor|verify|move|rollback|mcp> [...args]");
        console.error("  mcp: 프로젝트별 MCP 서버 끄기/켜기 — `ctk mcp`(목록) · `ctk mcp <disable|enable> --asset <id> [--project-hash <hex> | --project <경로>]`");
        process.exitCode = 1;
        return;
      }

      case "workflow-doc": {
        // ⚠️ **던지지 않고 반환받아 종료 코드를 여기서 정한다 (D-3).** 아래 catch의 포괄
        // `failureClass` 분기는 그 필드를 가진 모든 오류를 **exit 1(드리프트)**로 만든다 —
        // 구조적 실패를 드리프트로 낮춰 보고하게 되므로 이 커맨드는 그 경로를 타지 않는다.
        // ⚠️ 플래그 문자열(`--check`·`--write`)이 **이 파일 안에** 있어야 한다 —
        // `readme-cli-contract.test.ts`가 README의 플래그를 뽑아 `bin/ctk.ts` 소스에서 찾는다.
        const write = rest.includes("--write");
        const checkOnly = rest.includes("--check") || !write;
        const report = runWorkflowDoc({ write: !checkOnly });
        for (const line of report.lines) console.log(line);
        if (report.wrote) console.log("docs/workflow-assets.md의 마지막 열을 갱신했다");
        // 0=일치 · 1=드리프트 · 2=미측정(카탈로그 없음/손상) · 3=구조적 실패.
        // **미측정을 통과로, 실패를 드리프트로 낮추지 않는다.**
        process.exitCode = report.exitCode;
        return;
      }
    }
  } catch (err) {
    // 모든 FAIL 출력은 printable()을 거친다 — 메시지에 동기화 저장소 유래 문자열(자산 id 등)이 섞이면 터미널 제어문자가 그대로 나간다(R7 심사 C I-3).
    if (err instanceof MissingRequiredFlagError) {
      // 예산·타임아웃 미지정은 기본값으로 때우지 않고 거부한다 — 무인 실행에서 상한 없는
      // 유료 세션이 도는 것이 이 프로젝트가 막으려는 실패 모드다(전역 CLAUDE.md 비용 규칙).
      console.error(`FAIL missing_required_flag: ${printable(err.message)}`);
      process.exitCode = 1;
      return;
    }
    if (err instanceof LockContendedError) {
      console.error(`FAIL lock_contended: ${printable(err.message)}`);
      process.exitCode = 1;
      return;
    }
    if (
      err instanceof CatalogNotInitializedError ||
      err instanceof NoSnapshotsError ||
      err instanceof NotYetScannedError ||
      err instanceof AssetNotFoundError ||
      err instanceof BuiltinPluginMoveError ||
      err instanceof NoOpMoveError ||
      err instanceof ProjectIndexOutOfRangeError ||
      err instanceof NoRollbackTargetError ||
      err instanceof NoMeasurementError ||
      err instanceof SkillSourceNotFoundError
    ) {
      // 클래스가 있으면 함께 찍는다(예: 토글 롤백 거부의 mcp_toggle_refused). 메시지의 신뢰할 수 없는 조각은 제어문자를 걷어 낸다.
      const failureClass = failureClassOf(err);
      console.error(`FAIL${failureClass !== null ? ` ${failureClass}` : ""}: ${printable(err.message)}`);
      process.exitCode = 1;
      return;
    }
    if (err instanceof McpMoveRejectedError || err instanceof CliToolMoveUnsupportedError) {
      console.error(printable(err.message));
      process.exitCode = 1;
      return;
    }
    if (err instanceof RollbackFailedError) {
      console.error(`FAIL rollback_failed: ${printable(err.message)}`);
      process.exitCode = 1;
      return;
    }
    if (err instanceof DuplicateKeyDiffError) {
      console.error(`FAIL duplicate_snapshot_key: ${printable(err.message)}`);
      process.exitCode = 1;
      return;
    }
    // ⚠️ Step 5 보안 심사 수정(AC-2.6) — 위 분기들은 알려진 몇몇 클래스만 처리한다. 이 프로젝트가
    // 늘려온 failure_class 타입 오류(ForbiddenPathWriteError·WhitelistViolationError·
    // ConfigClobberedError·BackupManifestTamperedError·ForbiddenRestoreTargetError·
    // SkillLocationAmbiguousError 등)가 여기 개별 분기로 추가되지 않으면, 이전에는 순수
    // err.message만 찍혀 어떤 실패 분류였는지 stdout/stderr에서 전혀 드러나지 않았다 — §7의
    // 관측 가능성이 CLI 최종 출력에서는 끊겨 있었던 셈이다. `failureClass` 필드가 있는 오류는
    // 여기서 그 값을 일반적으로 찍는다(개별 분기가 없는 새 오류 클래스가 추가돼도 자동으로
    // 커버된다) — AC-2.6 주입 테스트가 "stdout/stderr에 failure_class 문자열 출현"을 확인한다.
    if (typeof err === "object" && err !== null && "failureClass" in err && typeof (err as { failureClass: unknown }).failureClass === "string") {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`FAIL ${(err as { failureClass: string }).failureClass}: ${printable(message)}`);
      process.exitCode = 1;
      return;
    }
    console.error(printable(err instanceof Error ? err.message : String(err)));
    process.exitCode = 1;
  }
}

const isMain = process.argv[1]?.endsWith("ctk.ts") || process.argv[1]?.endsWith("ctk.js");
if (isMain) {
  void main();
}

export { main };
