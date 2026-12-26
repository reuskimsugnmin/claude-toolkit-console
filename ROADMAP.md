# ROADMAP

`claude-toolkit-console`(ctk)의 **남은 작업과 현재 진척**만 담는다. 완료된 작업 단위(E0~E10, R1~R13, D1~D6, B1~B4)의
경위는 이력 [`docs/history/roadmap-2026-08-21-to-2026-12-26.md`](docs/history/roadmap-2026-08-21-to-2026-12-26.md)에
있다 — 코드 주석의 "ROADMAP D2" 같은 완료 번호도 거기서 찾는다(아래 "이력 N행"은 그 파일의 행 번호다).

> 왜 그렇게 결정했는지는 `CLAUDE.md`(판단 기준)와 `docs/harness-facts.md`(실측 사실 색인 → `docs/facts/`)를 본다.
> 상세 계획서는 운영 저장소(private)에 있다 — 이 저장소를 클론해서는 따라오지 않는다.

## 현재 상태

| | |
|---|---|
| **현재 버전** | v1 완료 · B1·B3·B4·R7·R13 완료 — 날짜와 경위는 이력 |
| **머지된 PR** | 67건 — `gh pr list --state merged --limit 500 --json number -q length` |
| **작업 단위** | 완료 130 (이력에서 셈, 고정) · 미착수 17 (이 파일에서 셈) — 집계식은 아래 |
| **테스트** | 2057 passed + 5 skipped(유료 게이트) · 테스트 파일 174개 — `pnpm verify` 로그의 vitest 요약 줄 (2026-12-26) |
| **알려진 로컬 실패** | 이번 `pnpm verify`(2026-12-26, EXIT=0)에서 재현된 것 없음. 이전 기록의 `move-rollback.test.ts`(살아 있는 세션이 `.claude.json`을 갱신해 걸린다 — 이력 18행)는 이번에 재현되지 않아 **미확인** |
| **표준 검증** | `pnpm verify` — 게이트 8개(`typecheck`·`lint`·`test`·`hygiene:check`·`deps:check`·`gate:managed-policy`·`gate:asset-kind`·`gate:claude-md-lines`). `&&` 체인이라 앞 실패가 뒤 게이트를 막는다 |

범례: `[x]` 완료 · `[ ]` 미착수 · 체크박스 없는 항목은 **관측 대기**(재발·신호가 있을 때만 착수, 집계하지 않는다).

> **집계 기준**(안전 원칙 8 — 이 두 줄이 유일한 집계식이다). 미착수: `grep -cE '^ *- \[ \]' ROADMAP.md`.
> 완료: `grep -cE '^ *- \[x\]' docs/history/roadmap-2026-08-21-to-2026-12-26.md` + `grep -cE '^ *- \[x\]' ROADMAP.md`.
> **이력 파일의 `- [ ]`(B5·R8·R9 원문 3건)는 세지 않는다** — 당시 상태이고 같은 항목이 이 파일에 다시 올라 있다.
> 여기서 끝낸 항목은 `[x]`로 바꿔 두었다가 다음 이력 이관 때 옮긴다.

---

## 남은 작업

### 신호 대기 — 신호가 관측될 때만 착수

- [ ] **B5. `Tag` 신설 — 「스키마의 척추」를 코드와 일치시킨다** (B4-c 갈래 (a) · 원문 이력 802행)
  - `CLAUDE.md`가 머신 독립 엔티티로 적은 `Tag`가 코드에 없다(`packages/core/src/schema/tag.ts` 부재). B4-c는 갈래 (c)
    부분 생성으로 닫혔고, 아래 넷 중 **하나라도** 관측되면 (a)로 올린다. 2026-10-25 측정은 0/4였다.
    1. 표기 예외 맵이 4건을 넘는다 — 맵을 키우지 말고 축을 만든다(`DOC_REF_EXCEPTIONS.length`, 테스트가 상한 4를 못박는다)
    2. `(kind, plugin, name)`으로도 갈리지 않는 동명이 나온다 — `workflow-doc --check`가 `판정불가`를 1건이라도 낸다
    3. 같은 자산이 둘 이상의 단계에 나온다(단계↔자산이 N:M)
    4. `docs/workflow-assets.md`의 손유지 열 수정 빈도가 자동 열 갱신 빈도를 넘는다 — 측정 창은 생성기 도입(#40) 뒤부터다
  - 부수 신호 `no_description` 증가는 `Tag`가 아니라 `Annotation` 축(갈래 (b), 유료)의 신호다. 둘을 섞지 않는다
- frontmatter 판정 불가의 웹 표시 — 모집단 0이라 보류. 신호가 관측되면 계획서 Steps 3–4로 재개한다(이력 790행)
- `WorkflowDocReport.rows[].current`가 `gated()` 밖 — 소비자가 0이라 닫혀 있고, 소비자가 생기면 그때 연다(이력 703행)

### R7 후속 — 미룬 것 (원문 이력 847~852·861행)

- [ ] 승인 축(`*McpjsonServers`) 토글 — 계획 D5
- [ ] 웹 콘솔에 MCP 토글 노출
- [ ] 승인 상태 판정(probe) — 끄기에는 필요 없고 켜기에서만 거부가 의미가 있다. 대화형 세션 동작과 교차 조합을 재야 판정표를 만든다
- [ ] 동기화(synced) 플러그인의 `plugin:<n>:<s>` 실측 — 구독 계정 로그인이 필요하다(격리 dir은 API 과금 자격 증명을 잡았다)
- [ ] gen 봉인 감사의 `.claude.json` 축 측정 — 지금은 `unmeasured`로 드러낼 뿐이다. 실제 파일의 봉인 churn 실측과 봉인 재심(`ctk-security-reviewer`)이 필요하다
- [ ] `move`가 FIFO 신호를 보지 않는다(보안 재심 L-a) — 일반 사본과 같은 id의 FIFO가 있으면 `gen`은 막고 `move`는 일반 사본을 옮긴다.
  여는 것이 없어 위험은 없고, 맞추려면 actuator 변경이라 별도 심사다(이력 792행)

### 2026-12 후속 후보

- [ ] **builtin 플러그인(`@builtin`) 후속** — 실측 `docs/harness-facts.md` 「설정·상태 파일」(CLI 2.1.353 항목)
  - builtin을 자산으로 포함할지(지금은 자산으로 수집하지 않고 건수만 센다)
  - 내장 플러그인이 띄우는, 목록 밖 MCP의 상시 비용
  - run-log `counts`에 builtin 개수가 없다
  - synced 자산의 `source_ref`(머신 독립 필드)가 CLI 버전·세대마다 흔들린다 — 같은 절의 「후속 후보」와 같은 항목이다
- [ ] **stat·realpath 실패를 "없음"으로 뭉갠다**(안전 원칙 7) — `packages/probe/src/sources/install-path.ts` 101·115행,
  `packages/probe/src/sources/plugins.ts` 55행. EACCES·ELOOP가 부재와 같은 분기로 간다
- [ ] **웹·CLI 오류 분류**
  - `packages/web/server/ui-page.ts` `FAILURE_TEXT.bad_request` 문구가 넓어진 400 분류와 맞지 않는다
  - `RestoreTargetSymlinkError`는 `move`에서 "이동은 적용됐고 롤백 미실행"인데 400으로 분류된다 — 전용 코드 후보
  - `SkillDirMoveError`(목적지 이름 충돌)가 500으로 나가 처방이 숨겨진다
- [ ] **카탈로그 설정 확인 순서** — `scan`·`move`·`rollback`·`mcp-toggle`·`doctor`가 카탈로그 설정 확인 전에 machine id·락을 쓴다.
  확인 로직의 사본이 `gen.ts`·`verify-seal.ts`·`doctor.ts`에 있다(단일 관문으로 모을 후보 — 안전 원칙 5)
- [ ] **웹 "전역(user)으로 되돌리기" 버튼** — `{to:"user"}`만 보내 항상 NoOp일 가능성. **미확인**(코드 판독만, 실행하지 않았다)
- [ ] **고부하에서 5초 시간 초과로 흔들리는 테스트** — `packages/core/test/layer-lint.test.ts` 등
- [ ] **`pnpm release:seal`에 `--installed-plugin-command`가 없다** — 그대로는 실패한다.
  실측 `docs/harness-facts.md` 「`claude` CLI가 올라가면 봉인이 스스로 멈춘다」
- [ ] **새 토크나이저 기본값 미측정** — `claude-sonnet-5-6`의 실제 API 동작과, 옛 토크나이저로 정한 AC-3.1 60토큰 예산은
  새 기준으로 재지 않았다. 실측 `docs/harness-facts.md` 「`tokenizer_model` 기본값 변경」

### 관측 대기 — 재발하면 원인부터 잰다

- R10 잔여: 봉인 트리 감사에서 `hooks/logs/notifications.log`가 새 위반으로 드러났고(등재 안 됨) 같은 부류가 더 있을 수 있다. 동시 세션 churn은
  열거 불가 부류로 판정돼 있고 처방은 순수 터미널이다(이력 392·402행)
- CI 간헐 실패(2026-10-13, 1회): `mcp-toggle-production-shape` 정리 단계에서 카탈로그 `.git`이 `ENOTEMPTY`. 출처 미확인(이력 863행)
- R7 남은 한계: 검사~`claude` 실행 사이 TOCTOU · 이동 뒤 새로 건 하드링크는 롤백의 rename이 끊는다 · 깨진 링크 `.claude.json`은
  `unjudgeable`(이력 859행)

### v2 후보

- [ ] **R8. 카탈로그 원격 저장소**
  - **무엇**: `ctk init --catalog <url>` + 가시성 검사 + push/pull. v1은 **로컬 전용**이다
  - **승계**: `sync`가 어댑터 경계로 이미 분리돼 있다. 원문이 지목한 클라우드 어댑터(이력 869행)를 추가하면 클라우드로 이행한다
  - **주의**: 동기화 저장소는 **반드시 private**. 스냅샷에 설치 목록과 사용량이 들어간다

- [ ] **R9. 멀티 로컬 동기화 UI**
  - **현재**: 스키마는 대비돼 있다(머신 종속/독립 분리). UI와 push/pull 흐름이 없다
  - **주의**: 조치는 **현재 로컬에서만** 실행한다는 원칙을 깨지 않아야 한다.
    타 머신 값은 그 머신이 마지막으로 push한 시점의 것이다

---

## 비범위

명시적으로 **하지 않기로** 한 것. 다시 논의하려면 그 근거부터 본다.

| 항목 | 이유 |
|---|---|
| 플러그인 **진짜 install scope 이동** | `uninstall` + `install`이며 되돌리기 어렵다. v1은 되돌릴 수 있는 enablement 전이만 |
| CLI 도구 이관 | 이관 개념이 없다 |
| 클라우드 백엔드 | v1은 로컬 우선. `sync` 어댑터로 경로만 열어 둠 |
| 훅·cron 자동 스캔/생성 | **수동 트리거만.** 사용자가 모르는 사이 유료 세션이 뜨면 안 된다 |
| 에이전트용 MCP 서버 | 상시 컨텍스트 비용이 든다. 스킬 `description` 한 줄로 대체 |
| 수동 문서 작성 워크플로우 | 카탈로그 문서는 **전부 자동 생성**한다 |
| **R6 「앞 확인을 취소하고 새로 열기」** | 깨어난 앞 프레임이 새 패널을 지우지 않게 세대 토큰과 유료 견적 토큰 반환을 함께 다뤄야 하고, 그 무대가 여러 번 깨진 템플릿 문자열 UI다. 지금 동작(막고 이유 표시 · 취소 버튼 유지)이 안전하다. 2026-10-25 |
| **R4 안 A**(봉인 전용 env) | 에이전트는 env를 Bash로만 읽는다 — 진단 봉인에 Bash를 열고 프로덕션 스킬이 매번 권한을 묻게 된다. 얻는 것은 미검증 한 절(미측정 유지). 2026-10-25 |
| `ctk`가 스킬을 대신 설치 | 사용자 실제 설정 디렉터리에 쓰는 코드는 백업·롤백·심사가 필요하다. 한 번 하는 일에 그 표면을 만들 이유가 없다 |

---

## 이어받는 사람에게

1. **`pnpm verify`가 표준 검증 하나다.** 게이트를 새로 만들면 **그 자리에서** 여기 등록한다 —
   계획서에만 있고 명령에 없던 게이트가 이번 v1에서 셋이나 한 번도 실행되지 않았다.
2. **유료 실행은 소요 시간으로 검산한다.** 유료 5회가 초 단위로 끝나면 모델은 돌지 않은 것이다.
3. **"통과"를 "검증됨"으로 읽지 않는다.** 이 프로젝트에서 찾은 결함은 대부분 *통과하고 있던*
   것들이었다.
4. 판단 기준은 `CLAUDE.md`, 실측 사실은 `docs/harness-facts.md`(색인)와 `docs/facts/`, 완료 이력은 `docs/history/`,
   상세 계획서는 운영 저장소(private).
