# 하네스 실측 사실 — 설정·상태 파일과 플러그인 구조

`docs/harness-facts.md`(색인)에서 나눈 주제 파일이다. 절 제목·본문은 분할 전 그대로이며, 본문의
"이 문서·이 파일·위·아래"는 분할 전 단일 파일 기준이다 — 절 제목으로 색인에서 찾는다.

## 설정·상태 파일

- 플러그인 **설치 스코프**는 `~/.claude/plugins/installed_plugins.json`에 있다.
  `settings.json`의 `enabledPlugins`는 `{id: boolean}`뿐이라 스코프를 담지 않는다.
- `claude plugin list --json`의 엔트리 스키마: `{id, version, scope, enabled, installPath,
  installedAt, lastUpdated, mcpServers, projectPath}`(이후 버전이 더한 키와 `@builtin` 항목은 아래). `id`는 `name@marketplace` 형태이므로
  **고유 집계 키는 이름이 아니라 `name@marketplace`다** — 이름만 쓰면 타 마켓플레이스의
  동명 플러그인을 잘못 병합한다. `projectPath`는 `scope === "local"`일 때만 존재한다.
- `claude plugin list`의 중복 출력(실측 68행/고유 66)은 버그가 아니라 **프로젝트별 local 설치**다.
- **`scope: "synced"`** (CLI 2.1.284, 2026-09-29) — claude.ai 계정에서 동기화된 플러그인. id는
  `<name>@synced`이고 `installedAt`·`lastUpdated`가 **없다.** `installed_plugins.json`에 **없고**
  파일은 `~/.claude/plugins/synced/<계정>/`(목록은 그 안 `manifest.json`의 `plugins[].name`)에 있다.
  활성은 user `settings.json`의 `enabledPlugins`인데 **끈 것만 `false`로 기록되고 켜진 것은 키가
  없다**(3/3, `plugin list`의 `enabled`와 일치). 관측: 다른 로컬(이전 CLI)에서 통과하던 `ctk scan`이
  이 머신에서 zod strict 실패. 파급: 스키마가 synced에만 날짜 생략을 허용하고, `enabled_at`을
  `=== true`가 아니라 `!== false`로 읽으며, 레지스트리에 없으므로 `move`는 거부한다.
- **CLI 2.1.353(2026-12-25) — synced manifest 항목은 `marketplaceKind`에 따라 `generation`이 있거나 없다.** 관측: 실제
  `plugins/synced/<계정>/manifest.json`의 최상위·`plugins[]` 키 집합과 타입, 계정 디렉터리의 하위 디렉터리 이름 형태(접미사만),
  `plugin list --json`(ctk가 넘기는 env로 재현)의 synced `installPath`를 manifest에서 계산한 경로와 대조(값은 보지 않음). 결과:
  - `generation`(정수)이 있는 항목은 전부 `marketplaceKind: "anthropic_catalog"`이고 디렉터리가 `<name>~g<N>`이다. **키가 아예 없는**
    항목은 전부 `"account_uploads"`(계정에 직접 올린 플러그인)이고 디렉터리가 접미사 없는 `<name>`이다. 두 형태 모두 디렉터리 옆에
    `<디렉터리>.meta.json` 사이드카가 있다. 최상위 키는 `checkedIds`·`idsOnSharedSecrets`·`appliedListIds`(배열)·`lastUpdated`(수)·`plugins`.
  - `plugin list`의 synced `installPath`는 이제 **플러그인 디렉터리**이고 manifest 계산값과 전부 일치했다(2.1.284는 계정 디렉터리).
  - 파급: `scan`이 `account_uploads` 항목을 "generation이 음이 아닌 정수가 아니다"로 번들 편입 거부했다 — CLI 형식 변경이 아니라
    이 머신에 처음 생긴 설치 형태였고, 부재를 값 오류와 같은 분기로 뭉갠 것이 결함이었다(안전 원칙 7). `generation`이 없고 kind가
    `account_uploads`일 때만 `<name>`을 쓰고, 그 밖의 부재 조합은 조합을 적어 거부한다(`probe/sources/plugins.ts` `syncedDirSegment`).
    수정 뒤 실제 `scan`에서 synced 거부 경고는 전부 해소됐다(참고 경고는 그대로).
  - 코드의 통과 조건(관찰된 조합만): `generation` 없음은 kind가 정확히 `account_uploads`일 때만 `<name>`, `generation` 있음은 kind
    키가 아예 없거나(이전 CLI의 `{name, generation}`) 정확히 `anthropic_catalog`일 때만 `<name>~g<N>`. 그 밖(다른 문자열·문자열이
    아닌 값, 예: `generation` 있는 `account_uploads`)은 관찰된 적 없는 조합이라 조합을 적어 거부한다(미측정).
    조립한 경로가 디렉터리가 아니면(같은 이름의 파일) 받지 않고, 확인(`stat`) 실패는 ENOENT만 "없음"이고 그 밖은 오류 코드를 실은 거부다.
  - 후속 후보: **synced 자산의 `source_ref`(머신 독립 필드)가 CLI 버전·세대마다 흔들린다.** `probe`가 `plugin list`의 `installPath`로
    `source_ref`를 만들므로 2.1.284 머신은 계정 디렉터리, 2.1.353 머신은 `<name>~g<N>`을 내고 세대가 오를 때마다 바뀐다 — 같은
    자산의 머신 독립 값이 머신·세대마다 달라진다. 이번에는 고치지 않았다.
- **`claude plugin enable`이 `.claude.json`의 `pluginUsage`를 쓴다** (CLI 2.1.284, 2026-10-02). 그 id 항목
  하나만 바꾼다 — `usageCount` 보존, `lastUsedAt`=현재 시각, `lastUsedNumStartups`=0, 없으면 `usageCount: 0`으로
  생성. `disable`은 쓰지 않고 다른 항목은 바이트 그대로다. 관측: 격리 홈에서 install→disable→`enable -s project`
  →왕복하며 매 단계 `.claude.json`을 덤프(기존 항목·타 항목을 미리 심어 대조). 파급: 2026-08 실측("의미 변경
  0건")에 기댄 감사가 모든 플러그인 `move`를 롤백시켰다 — `move`만 그 id·그 두 필드를 churn으로 허용한다.
- 같은 버전의 `plugin list --json`은 프로젝트 설정이 그 플러그인을 언급하면 `projectEnabled`(boolean)를,
  user에서 껐는데 프로젝트가 켜면 `notes`(string[])·`noteDetails`(`[{type:"ineffective-disable"}]`)를 붙인다.
  CLI 2.1.286(2026-10-02)은 사용자 설정을 받는 플러그인에 `hasUserConfig: true`를 더 붙인다 — 세션 사이 자동 업데이트
  직후 `scan`이 다시 strict 실패로 멈춰 드러났다(**CLI 업데이트마다 첫 `scan`이 드리프트 탐지기다**).
  CLI 2.1.287(같은 날 자동 업데이트)은 의존 플러그인이 빠진 항목에 `noteDetails` `{type:"dependencies-not-installed",
  plugin:"<의존 id>"}`를 붙인다 — `plugin`은 **그 항목 자신이 아닌** 의존 대상이다. 관측: 실제 출력의 `noteDetails` 키·타입
  형태를 집계하고 `plugin`을 항목 id와 대조. 같은 방식으로 `scan`이 멈춰 드러났다.
  CLI 2.1.296(2026-10-12)은 **로컬 디렉터리 마켓플레이스**(`marketplace add <dir>`)에서 설치한 플러그인에만 `readFromFolder`
  (소스 폴더의 **절대경로** 문자열)와 `folderVersion`(문자열)을 붙인다. 관측: 격리 홈에서 합성 디렉터리 마켓플레이스를
  add→install한 뒤 `plugin list --json` 덤프 — 실제 머신의 마켓플레이스 설치분에는 0건. 파급: `scan`이 strict 실패로 멈춘다
  (실제 머신은 해당 플러그인이 없어 통과했고 `ac26-injection` 테스트가 먼저 잡았다). `installPath` 캐시는 여전히 채워져
  번들 탐색에는 영향이 없다. 경로 값이라 읽지 않는다 — `probe`는 엔트리를 필드 단위로만 꺼내 카탈로그로 흘리지 않는다.
- **CLI 2.1.353(2026-12-25) — CLI 내장 플러그인(`<name>@builtin`)이 목록에 섞이고 `installPath`가 없다.**
  관측: `claude plugin list --json` 출력을 키별 타입·등장 건수, 그리고 `installPath` 유무 × scope·`enabled`·`notes`·
  `version`·id 접미사·날짜 필드·키 집합으로 교차 집계(값은 보지 않음). `installed_plugins.json`의 id 집합·user
  `enabledPlugins`·`plugins/marketplaces/` 디렉터리와 대조. 결과:
  - `installPath`가 없는 항목은 **정확히 id가 `@builtin`인 항목**이다(양방향 전부 일치). 이들은 scope가 전부 `user`,
    `version`이 전부 `"unknown"`, `installedAt`·`lastUpdated`가 없고, `installed_plugins.json`·`enabledPlugins`·마켓플레이스
    디렉터리 어디에도 없다. **빈 격리 config 디렉터리에서도 7건이 나온다** — 설치가 아니라 CLI에 딸린 것이다.
  - 새 키 `displayName`·`summary`·`category`(문자열)·`defaultEnabled`(boolean)는 **builtin에만** 붙는다(설치형 0건).
    `enabled`는 관측한 전부에서 `defaultEnabled`와 같았다. `hasUserConfig`는 builtin 일부에도 붙는다.
  - 새 키 `mcpServerNamespace`(문자열)는 **`mcpServers`가 있는 항목에만, 그 전부에** 붙는다. 값에 `/`가 없다.
  - `noteDetails`에 새 type `dependencies-refused`가 나왔다 — 형태는 `{type, plugin}`으로 기존과 같고, 스키마의 `type`은
    열거가 아닌 문자열이라 걸리지 않는다.
  - 파급: strict 스키마가 builtin 항목의 `installPath` 누락·미지 키로 거부해 `scan`과, 실제 CLI를 격리 홈에서 부르는
    `ac26-injection`·`move-rollback` 테스트가 멈췄다. 설치형 스키마의 `installPath`를 optional로 넓히지 않고 **id 접미사로
    고르는 별도 strict 스키마**로 받는다(`@builtin`인데 `installPath`가 있으면 거부 — 판별의 fail-closed 축). `probe`는 builtin을
    **자산으로 수집하지 않고 건수만 센다**(`scan` 요약 표시) — 자산에 넣으면 번들 수집이 "installPath를 읽지 못했다" 경고를,
    `gen`이 `source_missing`(드리프트 조사)을 내 "경로 없음"을 엉뚱한 처방으로 바꾼다. 새 키는 모두 읽지 않는다.
  - **env에 따라 목록이 달라진다 — 관측 도구의 env가 결과를 바꾼다.** ⓐ **ctk가 넘기는 env**(`ENV_WHITELIST_COMMON`과 같은
    키로 재현): synced·builtin(계정 의존분 포함)이 나오고 session 스코프는 없다. ⓑ ctk가 넘기지 않는 env: `USER`를 빼면 synced
    전부와 builtin 1건(`defaultEnabled:false`)이 **사라지고**(그 1건은 `USER`가 있어도 빈 격리 config에서는 나오지 않았다 —
  원인은 미측정), `CLAUDE_CODE_PLUGIN_DIRS`(Claude Code 세션 안에서
    상속됨)가 있으면 `scope:"session"`·id `@inline` 항목이 **생긴다**(`installPath` 있음, 날짜 없음). ctk의 화이트리스트가 이 변수를
    지우므로 스키마는 `session`을 받지 않는다 — 나타나면 strict가 멈추고 다시 잰다. 세션 안에서 맨 `claude plugin list`로
    잰 건수는 ctk가 보는 건수와 다르다.
  - 미측정: 사용자 마켓플레이스 이름이 `builtin`인 설치형 플러그인(그런 항목은 builtin 스키마가 `installPath`·날짜를 미지 키로
    거부해 `scan`이 멈춘다 — 테스트로만 고정). builtin을 사용자가 끄거나 켰을 때 설정에 어떻게 기록되는지.
  - 후속 후보: **builtin을 자산으로 포함할지**(포함하면 Installation 스코프 신설과 번들 수집·`gen` 처방 분기가 필요하다).
  - 후속 후보: run-log의 영속 `counts`에 builtin 제외 건수를 남길지(지금은 `scan` 요약에만 있어 실행 기록에서는 안 보인다).
  - **`enabledPlugins`에 `@builtin` 키가 없었다(2026-12-25, 수동 관찰).** 관측: user `settings.json`·`settings.local.json`과
    `~/.claude.json`의 프로젝트마다 `.claude/settings*.json`을 읽어 키 접미사만 셌다. `defaultEnabled:false`인 builtin이 꺼진 채로도
    설정에는 아무것도 없었다 — 기본 상태는 기록되지 않는다(사용자가 켜고 끈 뒤의 기록은 여전히 미측정). 코드 축: `enabledPlugins`와
    `pluginUsage`는 자산 id로 **조회만** 하고 키 집합을 자산과 대조하는 자리가 없어(`verify ac1`은 레지스트리·manifest 대조) 키가
    생겨도 고아로 보이지 않는다. 단 `~/.claude.json`의 `pluginUsage`에는 **`plugin list`에 없는 `@builtin` 키도 있다** — 목록 밖에서
    쓰인 내장 플러그인의 흔적이다(아래).
  - **CLI 내장 플러그인이 `plugin list` 밖에서 MCP 서버를 제공한다(2026-12-25, 관찰).** 관측: 이 머신의 Claude Code 세션 도구 목록에
    내장 플러그인이 등록한 MCP 서버가 있었는데, 그 플러그인은 `plugin list --json`(ctk env·세션 env 모두)에 없고 `pluginUsage`에만
    `@builtin` 키로 있었다. 목록 안의 builtin에는 `mcpServers`가 없었다. 파급: ctk의 MCP 출처 넷(user·local·`.mcp.json`·플러그인 번들)
    어디에도 잡히지 않아 그 서버의 상시 비용은 ctk에서 보이지 않는다. 후속 후보(이름은 적지 않는다 — 계정·세션에 따라 다르다).
  - 미측정: 사용자 마켓플레이스 이름이 `builtin`인 경우는 여전히 관찰 불가(위 항목).
  - `mcpServerNamespace`는 2.1.353에서 `mcpServers`와 양방향으로 동반했지만, 스키마는 "namespace가 있으면 `mcpServers`도
    있다" 한 방향만 강제한다 — 이전 CLI의 다른 머신은 namespace 없이 `mcpServers`만 낸다.
- `mcpServers`는 서버명을 키로 하는 **객체**다(배열 아님). 스파이크가 빈 배열만 관측해
  배열로 오판한 전례가 있다 — **빈 값은 타입을 알려주지 않는다.**
- MCP 서버의 출처는 넷이다: `~/.claude.json` 루트 `mcpServers`(user) · 프로젝트 엔트리
  `mcpServers`(local) · `.mcp.json`(project) · 플러그인 번들.
- `~/.claude.json`의 프로젝트 엔트리에 `enabledMcpServers`/`disabledMcpServers`가 있고
  **실사용 중이다.** 단 MCP 전용이 아니라 claude.ai 커넥터·`computer-use` 같은 내장 기능까지
  담는 범용 토글 목록이다 — 이름 패턴이 아니라 **로컬에 정의가 있는가**로 자산 여부를 판정한다.
  **⚠️ 의미 정정(2026-10-12, CLI 2.1.296 — 번들 정독 + 격리 홈 실측, 무료).** 두 키는 대칭이 아니다:
  `enabledMcpServers`는 내장 `computer-use`에만 쓰이고, 그 밖의 서버는 `disabledMcpServers`에 이름이
  있을 때만 꺼진다(양쪽에 있으면 Disabled — 우선순위 질문은 성립하지 않는다). 플러그인 서버는
  `plugin:<p>:<s>`로만 매칭된다. `.mcp.json` 승인(`*McpjsonServers`·`enableAllProjectMcpServers`)은 settings
  파일의 **별개 축**이고, 읽기 명령 `claude mcp list`가 그 키를 이관·백업하며 **쓴다.**
  파급: probe가 enabled-only 이름을 `enabled`로 표시하던 해석을 고쳤다(`probe/sources/mcp.ts`).
- `~/.claude.json`에 `skillUsage`·`pluginUsage`(`{usageCount, lastUsedAt}`, `lastUsedAt`은
  **epoch ms** — ISO 문자열이 아니다)가 이미 있다. `pluginUsage`의 키는 `name@marketplace`
  (Asset.id와 동형) · `skillUsage`의 키는 스킬 이름 베어 형태다(실측, 2026-08-21, 실제
  `~/.claude.json`).
- 세션 트랜스크립트에 `attributionSkill`·`attributionPlugin`·`attributionMcpServer` 필드가
  **이미 있다.** 귀속을 접두어 매칭으로 재발명하기 전에 이 필드를 먼저 본다. 단 모든 세션에
  있지는 않으므로, 부재의 **원인**(구버전인가 `--bare`인가)을 확인하기 전에는 단정하지 않는다.
- `tool_result` 블록은 `user` 행에만 있다(`tool_use`는 `assistant` 행). 서브에이전트 스폰
  도구명은 `Agent`다.
- **⚠️ 정정(Step 3, 2026-08-21 재실측) — 서브에이전트 기록은 메인 트랜스크립트 파일 "안"에
  `isSidechain: true` 행으로 인라인되지 않는다.** 이전 판(위 문단, Step 0 근거)이 "같은 파일
  안에 들어간다"고 적었던 것은 **틀렸다** — 실측(2026-08-21, `~/.claude/projects` 666개 `.jsonl`
  전수 재확인)에서 `isSidechain:true`를 포함하는 파일 326개 중 **325개가
  `<project>/<session-uuid>/subagents/agent-<hash>.jsonl`이라는 별도 파일**이었다(나머지 1개는
  `tool-results/*.txt` 안의 우연한 문자열 일치로 애초에 트랜스크립트 행이 아니었다). 메인 세션
  파일(`<project>/<session-uuid>.jsonl`) 자체에서 `isSidechain:true`가 나온 사례는 **0건**이었다.
  즉 세션 디렉터리 구조는 `<project>/<session-uuid>.jsonl`(메인) + `<project>/<session-uuid>/`
  (같은 이름의 디렉터리) 하위에 `subagents/agent-<hash>.jsonl`(서브에이전트별 트랜스크립트) +
  `subagents/agent-<hash>.meta.json`(사이드카, 아래) + `tool-results/*.txt`(아래)가 함께 있다.
  파서는 **두 위치를 모두** 훑어야 서브에이전트 사용량을 놓치지 않는다.
- `subagents/agent-<hash>.meta.json` 사이드카에 `{"agentType":"general-purpose",
  "description":"...","toolUseId":"toolu_...","spawnDepth":1,"model":"sonnet"}`가 실린다.
  `toolUseId`가 **부모 세션 파일의 `Agent` tool_use 블록 `id`와 정확히 일치**해 역추적이
  가능하다(실측 재현: 22건 Agent tool_use ↔ 22개 subagent 메타파일 1:1 대응 사례 확인).
- 서브에이전트 파일의 행은 사용량 귀속에 필요한 것을 전부 갖는다: `assistant` 행에 `usage`가
  실리고, **`attributionAgent`** 필드가 스폰된 에이전트를 지목하며(값은 `general-purpose` 또는
  `oh-my-claudecode:critic`처럼 **자산 id와 그대로 대응**), `agentId`로 같은 실행을 묶을 수 있다.
  `sessionId` 필드는 **부모 세션과 동일한 값**을 갖는다(서브에이전트도 부모 세션의 일부로 집계
  가능). 즉 귀속 필드는 넷이다 —
  `attributionSkill`·`attributionPlugin`·`attributionMcpServer`·`attributionAgent`.
- **CLI 2.1.284는 트랜스크립트에 메타데이터 행 3종을 더 쓴다** (2026-10-02) — `cost-state`(세션 누적
  `totalCostUSD`·`modelUsage`·`totalAPIDuration` 등), `custom-title`(`customTitle`), `continued-in`
  (`continuedInSessionId`). 셋 다 `message`가 없다. 관측: 실제 트랜스크립트 전수를 파서에
  태워 실패 행의 `type`과 키 집합을 셌다 — 이 셋이 실패의 전부였다. 파급: 행 타입 enum에 추가(실패 수가
  부풀면 진짜 드리프트를 가린다). `cost-state`는 세션 실지출의 1차 출처가 될 수 있다(미사용).
- **대형 tool_result 페이로드는 트랜스크립트에 전문이 남지 않는다.** 하네스가 본문을 잘라
  `<persisted-output>\nOutput too large (36.6KB). Full output saved to: <홈 절대경로>\n\nPreview
  (first 2KB):\n...`로 치환하고, 실제 페이로드는 `<session-dir>/tool-results/<id>.txt`에 별도
  저장한다(실측). 이 절대경로 자체가 AC-1.7이 금지하는 홈 절대경로 원문이므로, 카탈로그로 가는
  어떤 필드에도 이 경로를 그대로 옮기면 안 된다.
- `message.content`는 배열(tool_use/tool_result 블록)뿐 아니라 **평문 문자열**일 수도 있다 —
  사람이 직접 입력한 프롬프트의 표준 단축형이며, 실측상 오히려 이 형태가 `type:"user"` 행의
  다수를 차지한다(합성 픽스처만 보고 배열만 있다고 가정하면 실제 트랜스크립트의 상당수 행이
  parse 실패로 떨어진다 — Step 3에서 실제 환경 562행 표본 중 5건으로 처음 재현).
- 트랜스크립트 행 `type` 값은 AC-0.6b가 확인한 16종 외에 **`agent-name`**(세션 표시 이름 메타
  데이터, `{"type":"agent-name","agentName":"...","sessionId":"..."}`)도 존재한다(Step 3,
  84MB/24,698행 표본에서 재현) — usage 파싱과는 무관하지만 미지의 `type`을 만나면 parse가
  실패하므로(R13 의도된 동작) 열거값에 반영해둔다. 16종 표본은 표본 크기의 한계였을 뿐이다.

## 자산 유형별 스코프·토글 (CLAUDE.md에서 이관)

| 자산 유형 | 스코프가 사는 곳 | 끄는 방법 |
|---|---|---|
| 플러그인 | **설치 스코프**는 `~/.claude/plugins/installed_plugins.json` · **활성 여부**는 `settings.json`의 `enabledPlugins`(값은 boolean뿐) | `claude plugin disable -s user\|project\|local` |
| MCP 서버 | `~/.claude.json` 루트 `mcpServers`(user) · 프로젝트 엔트리 `mcpServers`(local) · `.mcp.json`(project) · 플러그인 번들 | **CLI 명령 없음.** 끄는 상태는 프로젝트별 `disabledMcpServers` 하나(`enabledMcpServers`는 `computer-use` 전용) — `/mcp` UI로 토글 |
| 전역 스킬 | `~/.claude/skills/<name>/` 존재 여부 | **명령 없음** — 디렉터리 이동 |
| CLI 도구 | PATH | 해당 없음 (상시 토큰 0) |

## 저장소 링크의 유일한 출처는 `known_marketplaces.json`이다 (Step 6a 실측, 2026-08-22)

요구사항 6("GitHub 링크")의 데이터 소스. `installed_plugins.json`에도 `plugin list --json`에도
저장소 URL이 **없다** — 플러그인 id의 `@marketplace` 부분을 `<config>/plugins/known_marketplaces.json`
에서 찾아야 출처가 나온다.

형태: `{ "<marketplace>": { source, installLocation, lastUpdated, autoUpdate? } }`.
엔트리 16건 전수에서 `source.source`는 세 값만 관측됐다.

| `source.source` | 함께 오는 필드 | 링크 |
|---|---|---|
| `github` (12건) | `repo` = `owner/name` 슬러그 | `https://github.com/<repo>` |
| `git` (3건) | `url` (실측값에 `.git` 접미사 있음) | `.git`만 떼어 그대로 사용 — **호스트를 가정하지 않는다** |
| `directory` (1건) | `path` = **개인 절대경로** | **없음** |

⚠️ **`directory` 출처의 `path`를 카탈로그에 넣으면 AC-1.7(경로 원문 금지) 위반이다.**
`toRepoLink()`는 이 경우 `url: null`을 반환하고 경로를 밖으로 내보내지 않는다. Asset에는
`repo_url`과 `repo_source`를 **함께** 두어 "링크 없음(로컬 출처)"과 "아직 수집 안 됨"을 구분한다 —
빈 문자열로 메우면 화면이 클릭 가능한 죽은 링크를 렌더한다.

실제 스캔 결과(플러그인 66개): `github` 56 · `git` 9 · `directory` 1. 65개에 링크가 붙는다.

## `~/.claude.json`은 소유자 전용이고 `projects`가 자동으로 늘어난다 (Step 6b 실측, 2026-08-22)

권한은 `-rw-------`(실측) — **소유자만 읽을 수 있다.** 그리고 `projects` 키는 사용자가 새
디렉터리에서 `claude`를 한 번 띄우기만 해도 자동으로 추가된다.

**파급**: `ctk web`의 조회 응답에 프로젝트 이름을 실으면 접근 통제가 **파일 권한(소유자 전용)
에서 "루프백에 닿을 수 있는가"로 느슨해진다.** 개인 머신에서는 같은 주체라 실질 차이가 없지만
다중 사용자 호스트에서는 다른 계정이 읽을 수 있다 — `ctk web --no-projects`가 그 탈출구다.

**자동 증가가 더 중요한 사실이다.** "지금 목록에 민감한 이름이 없다"를 한 번 확인해도 그것은
**시점 표본**이며, 목록은 사용자가 의식하지 않는 사이 늘어난다. 그래서 `ctk web`은 기동할
때마다 실제 건수를 고지한다 — 부재를 한 번 확인하고 영구히 믿지 않기 위함이다.

## `subagent_type`은 두 형태뿐이다 (B4-b 실측, 2026-08-28)

`Agent` tool_use의 `input.subagent_type` 값은 **`bare_name`과 `plugin_qualified` 둘뿐**이다.

| 형태 | 건수 | 비율 |
|---|---|---|
| `bare_name`(콜론 0) | 213 | 64.7% |
| `plugin_qualified`(콜론 1 · 세그먼트 정확히 2) | 116 | 35.3% |
| 콜론 2개 이상 | **0** | — |

- **관측 방법**: 이 머신의 트랜스크립트 810개 파일을 전수 순회해 `type: "tool_use"` · `name: "Agent"`
  블록의 `input.subagent_type`을 세었다(표본 329건 · 고유값 19개). 공백·`/`·`@`를 담은 값은 0건이다.
- **`Skill` 도구 입력과 같은 축이다** — `classifySkillInput`(plugin_qualified 22 / bare_name 15)이
  이미 같은 두 형태를 상수로 박아 두었다. 같은 이름·같은 구분자(`:`)를 쓴다.
- ⚠️ **`plugin_qualified`의 앞 세그먼트는 플러그인 *이름*이지 자산 id가 아니다.** 카탈로그의 번들
  에이전트 id는 `<이름>@<마켓플레이스>:agent:<이름>`(B1 D2)이므로 **두 값은 형태가 달라 절대
  일치하지 않는다.** 이것이 `subagent_attribution`의 `"resolved"`가 한 번도 생산된 적 없던 이유다.
- **파급**: 이름으로 되짚으므로 **같은 이름의 플러그인이 두 마켓플레이스에 있으면 후보가 둘이 된다.**
  "플러그인 이름은 유일하다"는 **미측정 전제**이므로 리졸버는 그것에 기대지 않고 후보가 정확히
  하나일 때만 잇는다(`core/usage/subagent-resolve.ts`). `bare_name` 64.7%는 대부분 하네스 내장
  에이전트라 후보 0건으로 남는다 — **그것이 정상이고 결함이 아니다.**
- ⚠️ **콜론 2개 이상이 0건이라고 첫 콜론으로 가르지 않는다.** 그러면 예상 밖 형태가 조용히
  매칭 실패로 삼켜진다. 세그먼트가 정확히 둘일 때만 취급한다(미측정 전제에 기대지 않는다).

## 플러그인 `.mcp.json`은 두 형태가 공존한다 (B1 인터뷰 실측, 2026-08-26)

`.mcp.json`을 가진 플러그인 중 **약 30%가 `mcpServers` 래퍼 없이 서버명을 최상위 키로 둔다**
(`{ "<서버명>": { "command": ..., ... } }`). 나머지 약 70%는 `{ "mcpServers": {...} }`다.

- ⚠️ **원래 적혀 있던 관측 방법이 틀렸다**(2026-08-28 정정). "최상위 키가 `mcpServers`
  하나뿐인지 센다"는 **래퍼형인데 추가 최상위 키를 가진 파일을 평면형으로 오분류한다.**
  올바른 판별은 **`mcpServers` 키가 있고 그 값이 객체인가**이고, 나머지 최상위 키는 서버가 아니다.
- **재측정(2026-08-28, B4-a 착수 전 · 설치 플러그인 66개 전수)**

  | 관측 | 값 |
  |---|---|
  | `.mcp.json` 보유 파일 | **17** |
  | └ 래퍼형(`mcpServers` 키 보유) | **14** — 그중 **3건은 추가 최상위 키를 함께 갖는다**(실측: `recommendedCategories`) |
  | └ 평면형(`mcpServers` 없음) | **3** |
  | 평면형이 `mcpServers` 키를 가진 경우 | **0건** — 판별 규칙이 이 머신에서 애매해지지 않는다 |
  | 최상위 값이 객체가 아닌 항목 · 파싱 실패 | **0건** |
  | **총 서버 정의 수** | **23** (파일 수 17과 다르다 — 한 파일이 여러 서버를 담는다) |
  | 같은 순회의 `hooks/` 보유 플러그인 | **16** (B4-a-2 판단 재료) |

- ⚠️ **파급이 바뀌었다.** 예전 서술은 "`mcpServers` 키만 읽는 파서는 그 30%에서 조용히 0건을
  낸다"였다. 실제 위험은 그 반대쪽이 더 크다 — **틀린 판별 규칙을 쓰면 래퍼형 3건에서
  `mcpServers`·`recommendedCategories`를 *서버 이름으로 읽어* 쓰레기 자산을 만든다.**
  "0건"(누락)뿐 아니라 "허위 건수"(과잉)도 같은 규칙에서 나온다.
- **관측이 도구를 의심하게 만든 사례다** — 정본에 적힌 방법을 그대로 쓴 첫 측정이
  "래퍼 11 / 평면 6"을 냈고, 판별을 고쳐 다시 재자 "래퍼 14 / 평면 3"이었다. **코드를 짜기 전에
  쟀기 때문에 파서가 아니라 문서에서 잡혔다.**
- **파급**: **`mcpServers` 키만 읽는 파서는 그 30%에서 조용히 0건을 낸다.** "없음"과 "실패"가
  같아진다(안전 원칙 7). 파서를 만들 때는 **두 형태를 가르고, 어느 쪽도 아니면 에러를 던진다.**
- 현재 ctk는 번들 MCP를 Asset으로 만들지 않으므로(「결정 7」) 아직 이 파서가 없다. **B4 대상.**

## 플러그인 번들 구성물은 5종이다 (B1 인터뷰 실측, 2026-08-26)

`skills/` · `commands/` · `agents/` · `hooks/` · `.mcp.json`.

- **관측 방법**: 활성 플러그인의 `installPath` 최상위를 전수 열거한다.
- **구조가 서로 다르다** — 스킬은 `skills/<이름>/SKILL.md`(디렉터리), 커맨드는 `commands/*.md`
  (평면), 에이전트는 `agents/*.md`. **하나의 워커로 추상화하면 건수가 어긋난다.**
- **커맨드의 중첩 디렉터리 이름 규약은 `unmeasured`다.** 중첩 사례가 존재하지만 그 항목이
  어떤 이름을 갖는지는 재지 않았다. **미측정은 통과가 아니다** — 편입 건수 판정에서 "아직
  실패일 수 있음"으로 센다.
- **파급**: ROADMAP은 오랫동안 3종(스킬·MCP·커맨드)만 적고 있었다. 에이전트와 훅이 빠져
  있었고, 그중 에이전트는 사람이 명시적으로 스폰하는 것이라 제품 문제 1의 정면 대상이다.

## `installed_plugins.json`의 `installPath`를 조립으로 대체하면 고아를 센다 (2026-08-26 실측)

| 관측 | 값 |
|---|---|
| `installPath`가 디스크에 실재 | **100%** |
| 마지막 세그먼트가 선언 `version`과 일치 | **100%** |
| 캐시에 버전 디렉터리가 둘 이상인 플러그인 | 약 15% |
| 버전 이름이 semver가 아닌 경우(해시·문자 그대로 `unknown`) | 약 20% |
| 그중 `installed_plugins.json`이 참조하는 것 | **0건 — 전부 고아** |

- **관측 방법**: 선언된 `installPath` 전량을 `existsSync`로 확인하고, 캐시 트리를 따로 훑어
  선언에서 참조되지 않는 버전 디렉터리를 센다.
- **파급**: `<cache>/<마켓>/<이름>/<버전>`을 **조립하면** ⓐ 문법 없는 세그먼트를 추측해야 하고
  ⓑ **고아를 설치된 것처럼 세어 편입 건수를 과대 계상한다.** 경로는 선언값을 그대로 읽는다.
- ⚠️ **그 대신 선언값은 검증 없이 들어온다** — 스키마가 `z.string()` + `.passthrough()`라
  절대경로인지도 `..`를 담는지도 보지 않는다. 그 값이 `readdirSync`의 루트가 되는 순간
  신뢰가 승격되므로 **`isAbsolute` + `realpath` 소속 확인을 순회 전에** 한다.

## 중첩 커맨드(`commands/<subdir>/*.md`)는 실재하지만 호출 이름은 미측정이다 (2026-08-27 실측)

플러그인 번들 `commands/` 아래 하위 디렉터리를 가진 사례가 **실재한다** — `scanFlatMdKind`는
그 디렉터리를 순회는 하되(`nestedUnmeasured` 카운터로만 존재를 센다), **하위 툴로 편입하지
않는다.** 실측 범위 밖으로 명시하고 미측정으로 남겼다(B1 계획서 §「범위 밖」).

- **관측 방법**: `commands/`의 top-level `Dirent.isDirectory()` 사례를 전수 세고, 이 머신의
  세션 기록(`session_search`)에서 그 중첩 경로가 어떤 이름으로 스폰됐는지 조회한다.
- **결과**: 평면 커맨드(`commands/*.md`)는 **`/plugin:command` 형태로 호출 기록에 남는 것을
  확인했다.** 중첩 커맨드(`commands/<subdir>/*.md`)가 `/plugin:subdir:command`인지,
  `/plugin:command`(하위 디렉터리 생략)인지, 아니면 다른 규약인지는 **이 머신 세션 기록에
  호출 흔적이 0건이라 확정할 수 없었다.**
- **파급**: 편입 건수·파서 설계가 이 규약에 의존한다 — 잘못 추측하면 두 커맨드가 같은 id로
  충돌하거나 계층 부모가 잘못 배정될 수 있다. **추측으로 넣지 않고 `unmeasured`로 남긴다**
  (CLAUDE.md: "추측이나 도움말 인용만으로는 넣지 않는다"). B4 이전 그 규약을 다루는 사람은
  더 넓은 세션 표본에서 먼저 재측정해야 한다.

