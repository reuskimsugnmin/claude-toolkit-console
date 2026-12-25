import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildPatterns } from "../hygiene-check.mjs";
import { checkMessage } from "../check-commit-msg.mjs";
import { countLines, MAX_LINES } from "../gate-claude-md-lines.mjs";

// 금지 패턴 리터럴을 이 파일에 적으면 위생 게이트가 이 파일에 반응한다 — 런타임에 조립한다.
const FORBIDDEN_HOME = ["", "Us" + "ers", "synthuser", "proj"].join("/");

describe("check-commit-msg — hygiene-check 패턴 재사용", () => {
  it("양성 대조: 조립한 값이 hygiene 패턴에 실제로 걸린다", () => {
    const hits = checkMessage("msg", `fix: ${FORBIDDEN_HOME} 에서 재현`, buildPatterns());
    expect(hits.map((h) => h.pattern)).toContain("macos_home_path");
  });
  it("반대 축: 정상 메시지는 통과한다", () => {
    expect(checkMessage("msg", "fix(core): 스키마 드리프트를 고친다\n\n왜냐하면 ...", buildPatterns())).toEqual([]);
  });
});

describe("gate-claude-md-lines", () => {
  it("200줄은 통과 201줄은 실패 경계", () => {
    expect(countLines("a\n".repeat(MAX_LINES))).toBe(MAX_LINES);
    expect(countLines("a\n".repeat(MAX_LINES + 1))).toBe(MAX_LINES + 1);
    expect(countLines("a\nb")).toBe(2);
    expect(countLines("")).toBe(0);
  });
  it("CLI는 201줄 파일에서 종료 코드 1", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ctk-lines-"));
    try {
      const bad = path.join(dir, "CLAUDE.md");
      writeFileSync(bad, "x\n".repeat(MAX_LINES + 1));
      const script = path.resolve(__dirname, "../gate-claude-md-lines.mjs");
      expect(spawnSync("node", [script, bad]).status).toBe(1);
      writeFileSync(bad, "x\n".repeat(MAX_LINES));
      expect(spawnSync("node", [script, bad]).status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("setup-hooks — 네 경우", () => {
  const script = path.resolve(__dirname, "../setup-hooks.mjs");
  it("git 저장소가 아니면 건너뜀(종료 0)", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ctk-nogit-"));
    try {
      const r = spawnSync("node", [script], { env: { ...process.env, CTK_HOOKS_ROOT: dir, GIT_CEILING_DIRECTORIES: path.dirname(dir) }, encoding: "utf8" });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("건너뜀");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("이미 다른 core.hooksPath가 있으면 덮어쓰지 않는다", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ctk-keep-"));
    try {
      spawnSync("git", ["init", "-q", dir]);
      spawnSync("git", ["config", "core.hooksPath", "other-hooks"], { cwd: dir });
      const r = spawnSync("node", [script], { env: { ...process.env, CTK_HOOKS_ROOT: dir }, encoding: "utf8" });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("덮어쓰지 않음");
      expect(spawnSync("git", ["config", "core.hooksPath"], { cwd: dir, encoding: "utf8" }).stdout.trim()).toBe("other-hooks");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("설정 실패는 경고만 내고 종료 0", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ctk-fail-"));
    try {
      mkdirSync(path.join(dir, ".git"));
      // git 대역: rev-parse는 성공, config는 실패.
      const fake = path.join(dir, "fakegit.sh");
      writeFileSync(fake, '#!/bin/sh\n[ "$1" = "rev-parse" ] && { echo true; exit 0; }\necho boom >&2\nexit 1\n', { mode: 0o755 });
      const r = spawnSync("node", [script], { env: { ...process.env, CTK_HOOKS_ROOT: dir, CTK_HOOKS_GIT: fake }, encoding: "utf8" });
      expect(r.status).toBe(0);
      expect(r.stderr).toContain("경고");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
