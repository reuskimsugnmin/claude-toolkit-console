#!/usr/bin/env node
// scripts/gate-claude-md-lines.mjs — CLAUDE.md 줄 상한 게이트. 넘으면 실패한다.
// 상한은 CLAUDE.md 자신이 선언한 200줄이다(지시문으로만 있으면 아무것도 막지 않는다).
// 줄 수는 `wc -l`과 같게 센다: 개행 문자 수 + (끝 개행 없는 마지막 줄).

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_LINES = 200;

export function countLines(text) {
  if (text.length === 0) return 0;
  const newlines = text.split("\n").length - 1;
  return text.endsWith("\n") ? newlines : newlines + 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const file = process.argv[2] ?? path.join(root, "CLAUDE.md");
  const n = countLines(readFileSync(file, "utf8"));
  if (n > MAX_LINES) {
    console.error(`claude-md-lines: FAIL ${n}줄 > 상한 ${MAX_LINES}줄. 판단 기준만 남기고 참조 자료를 docs/로 이관하라.`);
    process.exitCode = 1;
  } else {
    console.log(`claude-md-lines: OK ${n}/${MAX_LINES}줄`);
  }
}
