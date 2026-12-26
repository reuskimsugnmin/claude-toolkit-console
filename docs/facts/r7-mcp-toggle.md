# 하네스 실측 사실 — R7 — MCP 프로젝트별 토글

`docs/harness-facts.md`(색인)에서 나눈 주제 파일이다. 절 제목·본문은 분할 전 그대로이며, 본문의
"이 문서·이 파일·위·아래"는 분할 전 단일 파일 기준이다 — 절 제목으로 색인에서 찾는다.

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
