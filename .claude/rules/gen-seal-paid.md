---
paths:
  - "packages/gen/**"
  - "packages/probe/src/harness/**"
  - "packages/cli/src/commands/gen.ts"
  - "packages/cli/src/commands/verify-seal.ts"
  - "packages/cli/src/commands/agent-probe.ts"
  - "packages/cli/src/commands/verify-ac3.ts"
  - "packages/cli/src/sealed-cwd.ts"
---

# gen·봉인·유료 실행 — `CLAUDE.md` 「계층 경계」의 `gen` 행, 안전 원칙 4·6, 「상속」의 세부화

`gen`은 헤드리스 `claude` 세션(자식 프로세스)을 띄워 카탈로그 문서를 만든다. 자식의 쓰기 범위는 actuator
화이트리스트보다 넓으므로 봉인(cwd 가드, 환경변수 화이트리스트, 금지 argv, 모델 고정, 트리 diff 감사)이 필수다.
봉인이 실패하면 위험도가 높음으로 올라간다.

## 봉인

- `gen`은 카탈로그를 직접 쓰지 않는다. 산출물은 `sync` 계층을 거쳐서만 저장소에 들어간다.
- 봉인을 바꾸는 변경은 `ctk-security-reviewer` 재심 대상이다. 이전에 통과한 봉인이라도 바꾸면 다시 심사한다.
- 봉인 세션은 사용자의 실제 설정 디렉터리에 churn(자동 갱신 파일 쓰기)을 일으킨다. 무엇이 정상 churn이고 무엇이
  위반인지의 판정 기준은 `docs/harness-facts.md`에 있다. 계층이 다르면 같은 신호의 의미도 다르므로, 한 계층의
  fail-closed 기준을 다른 계층에 그대로 옮기지 않는다.
- 봉인 판정은 출력 문구가 아니라 구조 신호로 한다. 거부 문구가 없다는 사실을 봉인됨으로 읽지 않는다(안전 원칙 6).
- 격리 환경도 스텁이다. `CLAUDE_CONFIG_DIR`를 명시하자 두 설정 경로가 합쳐져 프로덕션 경로의 감사가 한 번도 돌지
  않았고, 빈 격리 디렉터리를 줘도 자식은 디렉터리 밖의 API 과금 자격 증명을 잡았다. 격리가 실제로 격리하는지 관측한다.
- `claude` CLI가 올라가면 봉인이 스스로 멈추는 것이 정상이다. 복구는 스킬 `ctk-cli-drift-check`를 따른다.

## 유료 실행

- 유료 실행(`ctk gen`, `ctk verify seal`, `pnpm release:*`, `claude -p`)은 전역 규칙대로 비용을 먼저 고지하고 승인을
  받는다. 절차는 스킬 `ctk-paid-run`이다.
- 고지하는 숫자는 코드에서 확인한다. `--max-budget-usd`를 배치 총액으로 고지했으나 CLI 경로에서는 호출당 상한이었다.
  배치 총액을 호출 수로 나누는 로직은 웹 승인 화면에만 있다.
- 상한은 예상 지출이 아니다. 고지에는 상한과 예상 지출을 따로 적는다.
- 비용은 자산 크기보다 자식이 쓰는 모델과 그 머신의 상시 컨텍스트(세션 시작 때 실리는 설정·플러그인)가 지배한다.
  자식 호출에는 모델을 고정한다(`--model`).
- 비용 견적의 집계식은 한 곳에만 두고 모집단을 함께 싣는다(안전 원칙 8). 중앙값 투사로 총액을 낮게 말한 적이 있다.
- 한 자리를 고쳤으면 같은 형태의 다른 자리를 세고, 그것이 자리 하나의 문제가 아니라 축 전체의 문제인지 본다.
