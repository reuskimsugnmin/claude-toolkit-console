---
paths:
  - "packages/actuator/**"
  - "packages/core/src/guard/**"
  - "packages/core/src/mcp-toggle.ts"
  - "packages/cli/src/commands/move.ts"
  - "packages/cli/src/commands/rollback.ts"
  - "packages/cli/src/commands/mcp-toggle.ts"
  - "packages/cli/src/commands/workflow-doc.ts"
  - "packages/cli/src/commands/web-actions.ts"
  - "packages/web/server/routes/**"
---

# actuator 쓰기 — `CLAUDE.md` 「안전 원칙」 1~4와 「도메인 지식」의 세부화

이 경로의 코드는 사용자의 실제 Claude Code 설정을 쓴다. 쓰기가 틀리면 사용자 환경이 망가지고 되돌리기 어렵다.
그래서 읽기(`probe`)와 쓰기(`actuator`)를 한 모듈에 섞지 않는다.

## 쓰기 순서 (원칙 1)

- 모든 쓰기는 백업 → 수정 → 검증 → (실패 시) 롤백 순서를 지킨다. 예외로 빠지는 경로, 신호로 중단되는 경로,
  락이 남는 경로에서도 이 순서가 깨지지 않아야 한다.
- 백업은 원래 경로를 보존해 저장한다. 롤백이 "어디로 되돌리는가"를 백업에서 복원할 수 있어야 한다.

## 되돌릴 수 있는 조치 먼저 (원칙 2)

- 삭제처럼 되돌릴 수 없는 조치보다 비활성·이동처럼 되돌릴 수 있는 조치를 먼저 제안한다.

## 전후 상태 기록 (원칙 3)

- 조치 결과에는 실행 전 상태와 실행 후 상태를 함께 기록한다. 후 상태만 남기면 무엇이 바뀌었는지 롤백이 알 수 없다.

## 보안 검토 (원칙 4)

- 이 경로를 바꾸면 커밋·PR 전에 `ctk-security-reviewer`를 부른다. 상세 범위는 `.claude/rules/safety-principles.md` 원칙 4.

## 자산 유형마다 다루는 법이 다르다

- 자산 유형(플러그인, 스킬, MCP, CLI 등)을 하나로 추상화하지 않는다. 유형마다 스코프 위치와 끄는 방법이 다르다.
  정본은 `docs/harness-facts.md` 「자산 유형별 스코프·토글」이다.
- 설치 스코프와 활성 여부는 다른 축이다. `enabledPlugins`를 고쳐도 설치 스코프는 바뀌지 않는다. 스코프 이동은
  `uninstall` 후 `install`이다.

## 판정의 입력과 쓰기의 입력은 출처가 같아야 한다

- 쓰기 전에 판정(이 대상이 맞는가, 이 키가 존재하는가)을 하면, 판정에 쓴 값과 쓰기에 쓴 값이 같은 출처에서 와야 한다.
  MCP 프로젝트별 토글에서 판정은 로컬 probe 결과로 하고 쓸 이름은 동기화 인덱스에서 가져오자, X를 판정하고 Y를 쓴
  결함이 났다.
- 프로젝트 키처럼 틀려도 에러 없이 조용한 no-op이 되는 값은 쓰기 후 검증으로 실제 반영을 확인한다.

## 표시 상태는 실행 축이 아니다

- 사용자에게 보이는 상태(예: 승인 대기 `Pending`)가 실제 실행 여부를 말해 주지 않는다. 승인 대기로 표시된 MCP
  서버가 실제로는 떠 있던 사례가 있다. 쓰기 결과는 표시 문구가 아니라 실행 상태를 직접 관측해 판정한다.
