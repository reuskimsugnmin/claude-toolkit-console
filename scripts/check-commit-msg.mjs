#!/usr/bin/env node
// scripts/check-commit-msg.mjs — 커밋 메시지 위생 검사. 패턴은 hygiene-check.mjs의 것을 그대로 쓴다
// (복사본을 두면 원본을 고쳐도 사본에 닿지 않는다).
//
// 사용:
//   node scripts/check-commit-msg.mjs <메시지 파일>        (commit-msg 훅)
//   node scripts/check-commit-msg.mjs --range <a>..<b>     (CI: 범위 안 커밋 메시지 전부)

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildPatterns, scanFileContent } from "./hygiene-check.mjs";

/** 메시지 텍스트 하나를 판정한다. 위반 목록을 돌려준다(빈 배열 = 통과). */
export function checkMessage(label, text, patterns = buildPatterns()) {
  return scanFileContent(label, text, patterns);
}

function report(violations) {
  for (const v of violations) {
    console.error(`commit-msg 위생 위반 [${v.pattern}] ${v.file}: ${v.match}`);
  }
  console.error("개인 환경 데이터(홈 경로·머신명)를 커밋 메시지에서 빼고 다시 시도하세요. (public 저장소)");
}

function main(argv) {
  const patterns = buildPatterns();
  const violations = [];
  if (argv[0] === "--range") {
    const range = argv[1];
    if (!range) throw new Error("--range 에는 <a>..<b> 인자가 필요하다");
    const shas = execFileSync("git", ["rev-list", range], { encoding: "utf8" }).split("\n").filter(Boolean);
    for (const sha of shas) {
      const msg = execFileSync("git", ["log", "-1", "--format=%B", sha], { encoding: "utf8" });
      violations.push(...checkMessage(`commit ${sha.slice(0, 10)}`, msg, patterns));
    }
    console.log(`commit-msg hygiene: ${shas.length}개 커밋 검사, 위반 ${violations.length}건`);
  } else if (argv[0]) {
    violations.push(...checkMessage("COMMIT_EDITMSG", readFileSync(argv[0], "utf8"), patterns));
  } else {
    throw new Error("사용법: check-commit-msg.mjs <메시지 파일> | --range <a>..<b>");
  }
  if (violations.length > 0) {
    report(violations);
    return 1;
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(String(e instanceof Error ? e.message : e));
    process.exitCode = 2;
  }
}
