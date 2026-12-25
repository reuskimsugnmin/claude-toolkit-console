#!/usr/bin/env node
// scripts/setup-hooks.mjs — `prepare`에서 git 훅 경로를 .githooks로 맞춘다.
// 세 경우를 각각 한 줄로 알린다(조용히 삼키면 훅이 걸린 것과 안 걸린 것을 구분할 수 없다):
//   설정함 / git 저장소가 아니라 건너뜀 / 설정 실패(경고만 내고 설치는 계속, 종료 코드 0) /
// 이미 다른 값이 설정돼 있어 덮어쓰지 않음(네 번째 경우 — 사용자·다른 도구의 설정을 존중한다).

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.CTK_HOOKS_ROOT ?? path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const git = process.env.CTK_HOOKS_GIT ?? "git";

const inside = spawnSync(git, ["rev-parse", "--is-inside-work-tree"], { cwd: root, encoding: "utf8" });
if (inside.error || inside.status !== 0 || inside.stdout.trim() !== "true") {
  console.log("setup-hooks: git 저장소가 아니거나 git이 없어 건너뜀");
} else {
  const cur = spawnSync(git, ["config", "--get", "core.hooksPath"], { cwd: root, encoding: "utf8" });
  const curVal = cur.status === 0 ? cur.stdout.trim() : "";
  if (curVal !== "" && curVal !== ".githooks") {
    console.log(`setup-hooks: core.hooksPath가 이미 '${curVal}'로 설정돼 있어 덮어쓰지 않음 (.githooks를 쓰려면 직접 설정)`);
    process.exit(0);
  }
  const set = spawnSync(git, ["config", "core.hooksPath", ".githooks"], { cwd: root, encoding: "utf8" });
  if (set.error || set.status !== 0) {
    console.warn(`setup-hooks: 경고 — core.hooksPath 설정 실패, 훅이 걸리지 않았다 (${set.error?.message ?? set.stderr.trim()})`);
  } else {
    console.log("setup-hooks: core.hooksPath=.githooks 설정함");
  }
}
