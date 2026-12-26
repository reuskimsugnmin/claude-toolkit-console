# 하네스 실측 사실 — CLI 동작·인증·토큰

`docs/harness-facts.md`(색인)에서 나눈 주제 파일이다. 절 제목·본문은 분할 전 그대로이며, 본문의
"이 문서·이 파일·위·아래"는 분할 전 단일 파일 기준이다 — 절 제목으로 색인에서 찾는다.

## CLI 동작

- `claude`에 `--config-dir` 플래그는 **없다.** 설정 격리는 `CLAUDE_CONFIG_DIR` 환경변수로 한다.
- `claude plugin list --json`을 한 번만 실행해도 대상 config 디렉터리에 `.claude.json`과
  `backups/`, `.claude.json.tmp.<pid>.<rand>`가 **생성된다** — "읽기" 명령이 쓴다.
  단 `plugin enable`/`disable`은 `installed_plugins.json`을 **바이트 단위로 변경하지 않는다**(실측 5회).
- `claude mcp list`는 조회가 아니라 **전 서버 health-check다.** 실측 24초, 회차마다 결과가
  다르고, 실패 행에 서버가 반환한 HTML 원문이 개행째로 섞이며 `--json`이 없다.
  **스냅샷의 입력으로 쓰지 않는다** — MCP는 설정 파일 직독으로 읽는다.
- `claude mcp`에 enable/disable 서브명령은 없다(add·remove·get·list·login·logout뿐).
- `--bare`는 훅·CLAUDE.md 자동 탐색만 끄는 게 아니라 **attribution 기록과 OAuth·키체인 인증까지**
  끈다. 즉 `--bare` 경로는 `ANTHROPIC_API_KEY`(또는 `apiKeyHelper`)를 요구한다. 도움말은
  "Skills still resolve via `/skill-name`"이라 적지만 **실측은 플러그인 커맨드·스킬 모두 무력화**다.
- `--safe-mode`는 커스터마이즈를 전면 차단하면서 **인증은 정상 동작한다**("Auth ... work
  normally"). 실측으로 훅 미발화·user CLAUDE.md 미로드·설치 플러그인 미로드를 확인했다.
  단 **admin/managed 정책은 여전히 적용된다.**
- `--safe-mode`는 `plugin enable <id> -s <scope>` / `plugin disable <id> -s <scope>`도 깨지
  않는다(Step 5 M6 수정 검증, 실제 `claude` 2.1.238 바이너리로 `ctk move`의 플러그인 왕복 e2e를
  `sealed-live` 프로파일로 실행해 확인 — exit 0, enablement가 정확히 전이됨). `plugin list --json`
  실측(위)과 같은 부류(구조적 서브커맨드)라 예상된 결과지만, 사용자 환경을 실제로 바꾸는 유일한
  특권 쓰기 경로이므로 별도로 실측했다.
- `--settings`는 "load **additional** settings" — **병합이지 대체가 아니다.** 빈 설정을 줘도
  user `settings.json`의 훅은 살아 있다. `--plugin-dir`도 **추가지 제한이 아니다.**
- `--strict-mcp-config`는 `plugin list` 같은 서브커맨드를 깨뜨린다(`unknown option`).
  모델 세션(`-p`)에만 붙인다.
- 인증은 파일이 아니라 **macOS 키체인**에 있고, 항목명이 `Claude Code-credentials-<hex>`로
  **config dir별로 분리**된다. 따라서 `CLAUDE_CONFIG_DIR`를 격리하면 인증이 불가능하다.
- 슬래시 커맨드 라우팅은 **인증 이전에** 결정된다 — 커맨드 존재 여부 판정은 모델 호출 없이 $0에 가능하다.
- `claude plugin details <id>`(`--json` 없음, 텍스트 출력)의 첫 줄은 `<name>[ <version>]` 형태다.
  **버전이 항상 붙지는 않는다** — 실측(2026-08-21, 공개 마켓플레이스 플러그인 3건 직접 실행):
  `"oh-my-claudecode 4.15.7"`처럼 붙는 경우도, `"context7"`처럼 전혀 안 붙는 경우도 있었다.
  "Component inventory" 절의 각 줄은 `<Kind> (<n>)`이고 `n>0`이면 뒤에 콤마 구분 목록과(MCP·
  Hooks는) 괄호 안 하네시 판정 문구가 따라붙는다. "Projected token cost" 절의
  `Always-on:   ~<n> tok   added to every session`에서 `<n>`은 1,000단위 콤마가 섞일 수 있다
  (`~3,169 tok`).
- MCP tool_use 이름(`mcp__<server>__<tool>` 또는 `mcp__plugin_<plugin>_<server>__<tool>`)은
  **이중 밑줄("__")로 정확히 3부분(mcp / 서버-또는-플러그인 세그먼트 / 도구명)이 갈린다** — 두
  번째 세그먼트 내부의 단일 밑줄·하이픈은 이 분리에 영향을 주지 않는다(실측 재확인: 이 세션
  자신이 호출하는 도구명들 — `mcp__notebooklm__add_notebook`,
  `mcp__plugin_oh-my-claudecode_t__ast_grep_search`,
  `mcp__plugin_chrome-devtools-mcp_chrome-devtools__click` 등). 단 `plugin_<plugin>_<server>`
  세그먼트 자체를 `<plugin>`과 `<server>`로 다시 쪼개는 일반 규칙은 없다 — 둘 다 하이픈을 포함할
  수 있어 정규식으로 경계를 확정할 수 없다(예: `plugin_chrome-devtools-mcp_chrome-devtools`).

## `claude auth status` — 0원 인증 가용성 신호 (Step 4 실측, 2026-08-21)

- `claude auth status --json`(그리고 `claude --safe-mode auth status --json`도 동일하게)은
  **구조적 서브커맨드**이고 모델을 호출하지 않는다(실측: 2026-08-21, claude 2.1.238, 1초 이내
  응답) — `gen/src/estimate.ts`의 "sealed-live 기준 인증 가용성" 선검사에 정확히 맞는 0원 신호다.
  `--safe-mode`를 붙여도 깨지지 않는다(`plugin list --json`과 같은 부류).
- 출력에 `loggedIn`(boolean) 외에 **`email`·`orgId`·`orgName` 같은 개인식별정보가 포함된다** —
  이 프로젝트는 공개 저장소이므로(CLAUDE.md) 이 출력을 그대로 로그·run-log·에러 메시지에 남기지
  않는다. `core/harness/auth-status.schema.ts`는 `loggedIn`만 강제 검증하고 나머지는
  `.passthrough()`로 받되, 호출부는 `loggedIn` 외 필드를 읽지 않는다.

## Anthropic SDK (`@anthropic-ai/sdk`)

- **`ANTHROPIC_API_KEY` 미설정이 "크레덴셜 없음"을 뜻하지 않는다.** SDK는 네 단계로 해석한다 —
  `ANTHROPIC_API_KEY` → `ANTHROPIC_AUTH_TOKEN` → `ant auth login` 프로파일 → Workload Identity
  Federation. 인자 없는 생성자가 이 체인을 밟으므로, env 하나만 보고 포기하면 프로파일 사용자가
  측정 가능한데도 미측정으로 떨어진다.
- 크레덴셜을 하나도 해석하지 못하면 **생성자가 아니라 첫 호출**에서 실패하고, 던지는 것은
  `AuthenticationError`도 `AnthropicError`도 아닌 **평범한 `Error`**다(실측). 메시지가
  `"Could not resolve authentication method. Expected one of apiKey, authToken, ..."`이며
  **타입으로 구분할 방법이 없다** — 문자열 매칭이 유일한 신호이고 SDK 버전에 취약하다.
  401 응답은 `AuthenticationError`로 오므로 그쪽은 타입으로 잡힌다.
- 토큰 실측은 `client.messages.countTokens({model, messages})` (비-beta). **tiktoken 계열은
  Claude 토큰을 과소 집계하므로 쓰지 않는다.**

## 그 밖에

- 일부 설치 스크립트는 `CLAUDE.md`까지 수정한다. 설치 로그의 **마지막 줄까지** 읽고,
  설치 전 백업 → 사후 diff로 확인한다.
- `.gitignore`는 **미추적 파일에만** 작용한다. 이미 추적 중인 파일은 막지 못한다.
  반대로 **무앵커 패턴**(`snapshots/`)은 의도한 신규 파일까지 조용히 삼킨다 — 루트 앵커(`/snapshots/`)로 좁힌다.
- 플러그인 자동 갱신이 **비활성 상태를 되돌릴 수 있다.** "껐다"는 기록만으로 현재 상태를
  단정하지 않는다. 상태는 항상 실측한다.
- 토큰 수치는 실측만 쓴다. 무엇을 재는지를 먼저 확정한다 — frontmatter 전체와
  `name`+`description`은 2배 이상 차이가 난다. `input_tokens`는 유저 턴 토큰일 뿐이라
  점유 비용의 대리값이 될 수 없다(`cache_creation_input_tokens`를 본다).
- 자동 스캐너는 **부정문을 오독한다.** 판정을 결론으로 쓰지 말고 원문을 확인한다.
- **`CLAUDE_CONFIG_DIR`을 명시하면 `.claude.json`이 `$HOME` 루트가 아니라 그 디렉터리
  안(`$CLAUDE_CONFIG_DIR/.claude.json`)에 생기고, `$HOME` 루트에 이미 있는 `.claude.json`은
  완전히 무시된다.** (Step 5 실측, claude 2.1.238: `CLAUDE_CONFIG_DIR`를 빈 디렉터리로 설정해
  `claude plugin list --json`을 돌리면 `.claude.json`이 그 디렉터리 안에 생성됨을 확인했고,
  `$HOME`에 마커 값을 심은 `.claude.json`을 미리 둔 채 같은 명령을 돌려도 그 파일은 손대지
  않고 `$CLAUDE_CONFIG_DIR` 안에 별도의 새 `.claude.json`을 만드는 것으로 재확인했다.)
  `test-isolated` 프로파일은 `HOME`·`CLAUDE_CONFIG_DIR` 둘 다 항상 명시적으로 주입하므로
  (probe/harness/seal-profiles.ts), 이 프로파일로 뜬 `claude` 서브프로세스가 다루는
  `.claude.json`은 **항상 `CLAUDE_CONFIG_DIR` 안의 것**이다 — AC-0.8의 Tier-2 허용목록
  `.claude.json` 항목이 실은 이 위치를 잰 것과 일치한다(따로 정정할 필요 없음). 다만
  `probe/src/home.ts`의 `claudeJsonPath()`는 `$HOME` 루트를 가정하며 이는 **합성 픽스처를
  손으로 만들 때**(둘 다 테스트가 직접 배치하므로 자기 일관적)만 맞고, **실제 `claude`
  바이너리를 격리 홈에 대해 스폰해 결과를 그 경로로 읽으려 하면 항상 빈 값을 얻는다** —
  `probe/src/sources/known-projects.ts`(→ plugins/skills/mcp 세 소스가 공유하는 프로젝트
  레지스트리)가 이 경로에 의존한다. actuator의 격리 홈 e2e 테스트(cli/test/move-rollback.test.ts)는
  이 함정을 알고 `~/.claude.json`의 `projects` 키를 테스트가 직접 시딩해 우회한다. Step 2 범위
  밖이라 `home.ts` 자체는 고치지 않았다 — Step 2/AC-1 재검토 시 반영 대상으로 남긴다.

## `CLAUDE_CONFIG_DIR`을 설정하면 OAuth 인증이 깨진다 — 기본값과 같은 값이어도 (Step 4 실측, 2026-08-22)

**관측 방법.** `claude auth status`(0원 신호)를 `env`를 정확히 통제한 채 네 조합으로 실행했다
(파이썬 `subprocess`로 env 딕셔너리를 직접 구성 — 셸 인용 오류를 배제하기 위함).

| env | `loggedIn` |
|---|---|
| `HOME`+`PATH`+`USER` (`CLAUDE_CONFIG_DIR` **미설정**) | `true` (`claude.ai`) |
| 위 + `TERM=dumb` | `true` |
| 위 + `CLAUDE_CONFIG_DIR=$HOME/.claude` (**기본값과 동일한 값**) | `false` (`none`) |
| 위 + `CLAUDE_CONFIG_DIR=$HOME/.claude/` (후행 슬래시) | `false` |

즉 키체인 항목은 **"env가 설정됐는가" 자체로 갈린다** — 값이 기본 경로와 문자열까지 같아도
미설정일 때와 다른 항목을 본다. 기존 사실("항목명이 `Claude Code-credentials-<hex>`로 config
dir별로 분리된다")의 강한 형태다.

**델타 디버깅으로 얻은 최소 인증 env는 `HOME`·`PATH`·`USER` 3개다.** 전체 env에서 하나씩
빼며 `loggedIn`이 `true`로 남는지 확인했다. `USER`가 빠지면 인증이 실패한다 —
`ENV_WHITELIST_COMMON`에 이미 있으므로 현행 봉인은 이 조건을 만족한다.

**파급 ①** `seal-profiles.ts`의 H5 수정(프로덕션에서 `CLAUDE_CONFIG_DIR`를 자식 env에 **넣지
않는다**)은 결과적으로 인증을 살린 조치였다. 넣었다면 `sealed-live`(=`ctk gen`의 본경로)가
전부 미인증으로 떨어졌을 것이다. 이 사실을 모른 채 "기본값이니 명시해도 같다"고 되돌리면
`gen`이 통째로 죽는다 — **되돌리지 말 것.**

**파급 ② AC-3.3의 모순과 해소 (2026-08-23 해소됨).** 두 요구가 동시에 성립하지 않았다:
- 합성 카탈로그를 보게 하려면 자식 `HOME`을 합성 홈으로 덮어써야 한다
  (스킬이 `~/.config/ctk/config.json`에서 카탈로그 경로를 읽으므로).
- 인증이 살려면 `CLAUDE_CONFIG_DIR`를 설정하지 **않아야** 하고, 그러면 config dir은
  `$HOME/.claude`가 된다 — 위에서 덮어쓴 합성 홈 아래이므로 인증 정보가 없다.

두 조건을 만족하는 env 조합은 없다. **env를 건드리지 않고 해소했다**(사용자 결정 "안 B") —
진단용 **스킬 사본**을 임시 플러그인 디렉터리에 넣고 `--plugin-dir`로 주입한다. 사본은
프로덕션 원문과 **정확히 한 절**(`## 카탈로그 위치`)만 다르고, 그 계약을 `core`의 순수 변환이
반환값으로 내놓아 테스트가 바이트 단위로 대조한다. 봉인 화이트리스트는 그대로이므로
`security-reviewer` 재심 대상이 아니다.

전용 env를 추가하는 안(A)은 프로덕션 스킬 본문을 그대로 시험할 수 있어 더 정확하지만 봉인
변경이다. 안 B가 남긴 미검증 범위는 "스킬이 `config.json`/`machine.json`을 실제로 읽는가"
한 절뿐이다.

**안 A는 하지 않기로 닫았다(2026-10-25).** 진단 에이전트는 Read/Grep으로 일하는데 env 값은 Bash로만 읽힌다.
안 A를 하면 진단 봉인에 Bash를 열어야 하고, 프로덕션 스킬도 매번 Bash 권한을 묻게 된다. 위 한 절은 **미측정**으로 남는다.

## count_tokens 크레덴셜은 `ANTHROPIC_API_KEY`가 아니다 (2026-08-24 실측)

`@anthropic-ai/sdk`는 크레덴셜을 **네 단계로 해석**한다 — `ANTHROPIC_API_KEY` →
`ANTHROPIC_AUTH_TOKEN` → `ant auth login` 프로파일 → Workload Identity Federation.
따라서 **env 하나만 보고 "크레덴셜 없음"으로 판정하면 틀린다.**

`claude` CLI의 구독(claude.ai) OAuth와는 **별개 표면이다.** 실측 확인:

| | 인증 주체 | 표면 |
|---|---|---|
| `ctk measure` (Node SDK) | env · `ant` 프로파일 · WIF | `platform.claude.com` (Console API) |
| `ctk gen` (`claude -p`) | macOS 키체인 OAuth | `claude.ai` 구독 |

### `ant auth login`은 `claude`의 인증을 빼앗지 않았다

공식 문서는 "Claude Code may warn about an auth conflict"라고 경고하지만, **이 조합에서는
재현되지 않았다.** `ant auth login --profile <name>`이 활성 프로파일로 승격된 뒤에도
`claude auth status --json`은 4개 필드가 전부 그대로였다(`loggedIn` · `authMethod:"claude.ai"` ·
`apiProvider:"firstParty"` · `subscriptionType`), org id도 구독 조직 그대로였다.

**관측 방법**: 로그인 **전에** `claude auth status --json`으로 베이스라인을 뜨고 로그인 직후
대조한다. 대조군 없이는 "바뀌지 않았다"를 말할 수 없다.

### 커밋 없이 계정을 탐침하는 법

`ant auth login --no-browser`는 authorize URL을 출력하고 코드를 기다린다. **코드를 되돌려주기
전까지 로컬에 아무것도 쓰지 않는다** — 실측으로 `~/.config/anthropic`에 파일 0건을 확인했다.
"Creating profile" 메시지가 떠도 영속되지 않는다. 계정에 API 조직이 있는지만 확인하고 싶을 때
쓸 수 있다.

⚠️ `ant auth status`는 **로그인 전에는 계정을 볼 수 없다** — Organization이 "Derived from
credential (server-side)"로 나온다. 로컬 프로파일 설정 상태만 보고하므로 "이 계정에 API 접근이
있나"의 판정 근거가 되지 못한다(**가드와 그 가드가 검사할 값이 다른 축이었던 사례**).

### macOS 설치 함정

`brew install anthropics/tap/ant` 직후 실행하면 Gatekeeper 격리로 **SIGKILL(exit 137)** 이
나고 stdout·stderr 모두 비어 있다. `xattr -d com.apple.quarantine <caskroom 실경로>`가 필요하다
(공식 설치 절차에 포함). **출력이 전혀 없으면 종료 코드부터 본다** — 137은 "명령이 조용히
실패"가 아니라 "커널이 죽였다"다.
단 **머신마다 다르다**(2026-10-02, `ant` 1.38.0): 다른 머신에서는 격리 속성이 붙어 있는데도 정상 실행됐다
(EXIT=0). 속성 제거는 실행이 실제로 죽을 때만 한다 — 필요 없는 변경을 미리 하지 않는다.

## TLS 가로채기 회선에서 Node SDK가 실패한다 (2026-08-24 실측)

기업 네트워크의 TLS 가로채기 프록시가 있는 회선에서 `@anthropic-ai/sdk` 호출이
`APIConnectionError: Connection error.`로 실패한다. 원인은 `SELF_SIGNED_CERT_IN_CHAIN`이다 —
프록시의 루트 CA는 **macOS 키체인에 있지만 Node의 번들 CA 저장소에는 없다.**

**Go로 작성된 `ant` CLI는 같은 회선에서 정상 동작한다**(시스템 신뢰 저장소를 쓴다).
따라서 "`ant`는 되는데 `ctk measure`는 안 된다"가 크레덴셜 문제로 오독되기 쉽다.

- **판별**: `openssl s_client -connect api.anthropic.com:443` 의 발급자(`i:`)가 공인 CA가
  아니면 가로채기 회선이다. `curl`도 exit 60으로 함께 실패한다
- **해결**: 루트 CA를 PEM으로 내보내 `NODE_EXTRA_CA_CERTS`로 지정한다.
  **`NODE_TLS_REJECT_UNAUTHORIZED=0`을 쓰지 않는다** — 검증을 끄는 것과 신뢰 CA를 하나
  추가하는 것은 다르다
- **오류 형태**: 원인 코드는 `err.cause.code`가 아니라 **두 겹 아래**에 있다 —
  `APIConnectionError("Connection error.")` → `TypeError("fetch failed")` → `{code}`.
  한 겹만 보는 분류기는 이 케이스를 조용히 놓친다

## `tokenizer_model` 기본값 변경 — 옛 기본값이 은퇴했다 (2026-12-25, 문서 근거 · 호출 0건)

- 근거(공식 문서, 기억 아님): `https://platform.claude.com/docs/en/about-claude/model-deprecations` — `claude-sonnet-4-5-20250929`는
  Retired(폐기 공지 2026-09-30, 은퇴 2026-11-30), 날짜 없는 `claude-sonnet-4-5`도 포함, 권장 대체 `claude-sonnet-5-6`. 릴리스 노트:
  은퇴 모델로의 요청은 "will now return an error". `.../build-with-claude/token-counting` — "All active models support token counting"
  (무료, RPM 제한), "Claude 4.7 and later … newer tokenizer … approximately 30 percent more tokens". `.../models/overview` — "Every
  Claude model ID is a pinned snapshot, including the dateless IDs" — 4.6 세대부터 별칭을 해석해도 얻는 것이 없다.
- 결정: 기본값을 `claude-sonnet-5-6`으로 바꿨다. **기존 카탈로그는 바뀌지 않는다**(`init`은 있는 `ctk.config.json`을 두고, 기본값은
  필드가 없을 때만 닿는다 — `init-scan` 테스트가 고정). 옛 값으로 핀된 카탈로그의 `measure`는 은퇴 모델 오류를 받는다 — SDK 오류
  타입상 404·400 어느 쪽이든 `api_error`이고, 그 안내가 `tokenizer_model` 처방에 닿지 않아 고쳤다(`measurementFailureHint`).
- 실제 응답 형태는 **미측정**: 승인된 count_tokens 호출(합성 텍스트, 최대 2회)은 1회째가 `ant` 프로파일 크레덴셜 만료
  (`WorkloadIdentityError` → `credential_expired`, 21ms — 요청이 나가지 않았다)로 끝나 재시도하지 않았다. 새 기본값의 성공과 은퇴
  id의 상태 코드 둘 다 아직 잰 적이 없다.
- 섞임 경로(코드): `measure`는 자산마다 바로 `occupancy.json`을 upsert하고(`cli/commands/measure.ts`) `listAllOccupancy`는 시점·모델과
  무관하게 전수로 읽는다 — 설정을 바꾼 뒤 측정이 끊기거나 다른 머신이 옛 설정으로 재면 두 모델의 값이 한 목록에 섞인다. 차이가 약
  30%라 순위가 실제로 뒤집힌다. 판정 `idleRankability`(core/usage/rank.ts) 하나를 순위·뷰모델·`usage`가 쓰고, 다른 모델 값은
  `tokenizer_mismatch`로 건수와 함께 따로 보인다(0·조용한 제외 아님).
- ⚠️ **AC-3.1의 60토큰 예산(`skill_description_budget_tokens`)은 옛 토크나이저로 정한 값이다.** 새 토크나이저 기준으로는 미측정이고
  초과일 수 있다(같은 텍스트가 약 30% 커진다). 후속 후보 — 이번에는 예산을 바꾸지 않았다.

## 한국어 텍스트의 토큰 단가 (2026-08-24 실측, `claude-sonnet-4-5-20250929`)

| 텍스트 | 문자 | 토큰 | 문자당 |
|---|---|---|---|
| 한국어 설명문 | 84자 | 89 | 1.06 |
| 같은 뜻의 영어 | 105자 | 36 | 0.34 |

**한국어가 문자당 약 3배의 토큰을 쓴다.** 상시 로드되는 텍스트(스킬 `description`,
에이전트 지시문)에 토큰 상한이 걸려 있으면 **언어 선택이 곧 예산 문제**가 된다 —
`toolkit-search`의 AC-3.1(상한 60)이 한국어로는 물리적으로 빠듯했고 영어로 바꾸자
89 → 36으로 떨어지면서 정보량은 오히려 늘었다.

**본문에는 해당하지 않는다** — 상시 로드되지 않는 텍스트는 이 제약을 받지 않는다.


