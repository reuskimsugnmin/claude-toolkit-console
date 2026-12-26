# 워크플로우 자산 — 상황별 참고 표

작업 단계별로 쓸 만한 자산을 모은 **참고 표**다. 의무가 아니다 — 워크플로우는 사용자 전역 규칙을 따르고,
이 표의 자산 대신 다른 도구를 써도 된다. 표의 omc(oh-my-claudecode) 자산은 이 프로젝트가 2026-12-25까지
omc 전용 워크플로우를 쓰던 때 정리한 목록이다.

**의무 검토자는 프로젝트 에이전트 `ctk-security-reviewer`이고 표는 참고용이다.** 사용자 환경을 바꾸는 코드
(actuator 쓰기·봉인·guard·웹 액션 등)를 바꾸면 표의 「보안 검토」 행과 상관없이 `ctk-security-reviewer`의
검토를 받는다(`CLAUDE.md` 안전 원칙 4). 표의 「커밋」 행도 참고일 뿐 커밋 수단을 정하지 않는다.

<!-- ctk:generated:workflow-assets:start -->
<!-- 이 구간의 마지막 열은 `ctk workflow-doc`이 카탈로그에서 채운다(B4-c). 1·2열은 손으로
     고친다 — 생성기는 각 행의 마지막 두 `|` 사이만 치환하고 그 앞 바이트는 다시 쓰지 않는다. -->
| 단계 | 스폰할 것 | 설명 |
|---|---|---|
| 요구사항 분석 | `Skill(oh-my-claudecode:deep-interview)` 또는 `Agent(oh-my-claudecode:analyst)` | Socratic deep interview with mathematical ambiguity gating before explicit execution approval · Pre-planning consultant for requirements analysis (Opus) |
| 설계·구조 결정 | `Agent(oh-my-claudecode:architect)` — READ-ONLY | Strategic Architecture &amp; Debugging Advisor (Opus, READ-ONLY) |
| 계획 수립 | `Skill(oh-my-claudecode:plan)` 또는 `Agent(oh-my-claudecode:planner)` | Strategic planning with optional interview workflow · Strategic planning consultant with interview workflow (Opus) |
| 계획 검토 | `Agent(oh-my-claudecode:critic)` | Work plan and code review expert — thorough, structured, multi-perspective (Opus) |
| 코드 탐색 | `Agent(oh-my-claudecode:explore)` | Codebase search specialist for finding files and code patterns |
| 구현 | `Agent(oh-my-claudecode:executor)` | Focused task executor for implementation work (Sonnet) |
| 테스트 설계·작성 | `Agent(oh-my-claudecode:test-engineer)` | Test strategy, integration/e2e coverage, flaky test hardening, TDD workflows |
| 디버깅 | `Skill(oh-my-claudecode:debug)` · `Agent(oh-my-claudecode:debugger)` · `Agent(oh-my-claudecode:tracer)` | Diagnose the current OMC session or repo state using logs, traces, state, and focused reproduction · Root-cause analysis, regression isolation, stack trace analysis, build/compilation error resolution · Evidence-driven causal tracing with competing hypotheses, evidence for/against, uncertainty tracking, and next-probe recommendations |
| 코드 리뷰 | `Agent(oh-my-claudecode:code-reviewer)` | Expert code review specialist with severity-rated feedback, logic defect detection, SOLID principle checks, style, performance, and quality strategy |
| 단순화 | `Agent(oh-my-claudecode:code-simplifier)` | Simplifies and refines code for clarity, consistency, and maintainability while preserving all functionality. Focuses on recently modified code unless instructed otherwise. |
| 보안 검토 | `Agent(oh-my-claudecode:security-reviewer)` | Security vulnerability detection specialist (OWASP Top 10, secrets, unsafe patterns) |
| 완료 검증 | `Skill(oh-my-claudecode:verify)` 또는 `Agent(oh-my-claudecode:verifier)` | Verify that a change really works before you claim completion · Verification strategy, evidence-based completion checks, test adequacy |
| 커밋 | `Agent(oh-my-claudecode:git-master)` | Git expert for atomic commits, rebasing, and history management with style detection |
| 문서 작성 | `Agent(oh-my-claudecode:writer)` | Technical documentation writer for README, API docs, and comments (Haiku) |
| UI 설계 | `Agent(oh-my-claudecode:designer)` | UI/UX Designer-Developer for stunning interfaces (Sonnet) |
| PR 전 회고 | `Skill(claude-md-management:revise-claude-md)` | Update CLAUDE.md with learnings from this session |
<!-- ctk:generated:workflow-assets:end -->

## 세션 간 컨텍스트

결정과 진척은 `ROADMAP.md`(정본)와 그 아래 상세 계획서에 남긴다. 세션을 넘어 이어 갈 작업 메모는 Claude Code
자동 메모리에 남긴다. 실측 사실은 `docs/facts/` 주제 파일에 적고 색인 `docs/harness-facts.md`에 절 제목을 올린다.

## 워크플로우 플러그인 — 제약 없음

워크플로우·프로세스 플러그인의 금지 목록은 없다. 2026-12-25까지는 omc 성능 검증을 위해 다른 워크플로우 플러그인과의
병행을 금지했으나 그 제약을 끝냈다. 어떤 플러그인을 쓰든 보안 검토 의무(`ctk-security-reviewer`)와
`CLAUDE.md`의 안전 원칙·검증 원칙은 그대로 적용된다.

## 서브에이전트 운용 실측

- 긴 작업(수백 tool use)은 **세션 한도로 중단될 수 있다.** 중단 전까지의 커밋과 마지막 한 줄이
  유일한 산출물이 되므로, 에이전트에게 **단위마다 커밋**하도록 지시한다.
- 중단된 에이전트를 재스폰하기 전에 **이미 커밋된 것을 먼저 확인**한다(`git log main..HEAD`).
  중단 보고만 보고 작업이 없었다고 단정하면 같은 일을 두 번 시킨다.
