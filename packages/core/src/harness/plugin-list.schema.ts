import { z } from "zod";

/**
 * `claude plugin list --json` 출력 스키마 — AC-0.3 실측(2026-08-20, CLI 2.1.237)으로 정정된 버전,
 * **Step 2 실제 환경 검증에서 `mcpServers` 형태를 재정정**(2026-08-20). 착수 조건 C1.
 * 원문 근거: spikes/results/AC-0.3.md + Step 2 실행 중 실제 66개 플러그인 스캔 결과.
 *
 * plan의 최초 가정(8키 고정 셋)은 실측과 달랐다 — 계획의 가정이 틀린 것이지 하네스가 틀린 게 아니다
 * (§11 판정 표기 규칙). 실측 68/68 전부 이 스키마로 strict parse를 통과했다.
 *
 * - `mcpServers`는 선택 필드다 — MCP 서버가 없는 플러그인(예: bmad-*@bmad-method)엔 아예 없다.
 *   **⚠️ 형태 재정정 (Step 2, R13 실제 드리프트 발견):** AC-0.3 스파이크의 합성 픽스처는
 *   `mcpServers: []`(빈 배열)만 관측해 `z.array(z.unknown())`로 고정했으나, 실제 환경에서
 *   MCP 서버를 가진 플러그인(예: `github@claude-plugins-official`)을 스캔하면 **서버 이름을
 *   키로 하는 객체**(`Record<string, McpServerDef>`, 예: `{"github": {"type":"http","url":...}}`)로
 *   나온다 — 배열이 아니다. 빈 배열로 관측된 것은 "MCP 서버 0개"가 우연히 빈 배열로도 빈 객체로도
 *   표현 가능했을 뿐, 실제 값 있는 케이스의 참값은 객체다. **틀린 것은 계획의 가정이 아니라
 *   이번엔 스파이크의 표본 부족이었다** — 합성 픽스처가 MCP 보유 플러그인을 담지 않았다.
 * - `projectPath`는 `scope==="local"`일 때만 존재하는 조건부 필드다. id 기준 "중복"으로 보이는
 *   엔트리는 실은 중복이 아니라 프로젝트별 local-scope 설치다(P1-13) — `projectPath`가 그 구분자다.
 * - **`scope: "synced"`** (CLI 2.1.284 실측, 2026-09-29) — claude.ai 계정에서 동기화된 플러그인.
 *   id가 `<name>@synced`이고 `installedAt`·`lastUpdated`가 **없다.** 두 날짜는 synced일 때만
 *   생략을 허용한다 — 전부 optional로 풀면 기존 스코프의 필드 누락 드리프트를 못 잡는다.
 */
export const PluginListEntrySchema = z
  .object({
    id: z.string().regex(/^[^@]+@[^@]+$/, "id는 name@marketplace 형식이어야 한다"),
    version: z.string(),
    scope: z.enum(["user", "project", "local", "synced"]),
    enabled: z.boolean(),
    installPath: z.string(),
    installedAt: z.string().optional(), // ISO 8601 — synced 외에는 superRefine이 강제
    lastUpdated: z.string().optional(), // ISO 8601 — 동일
    mcpServers: z.record(z.string(), z.unknown()).optional(),
    // CLI 2.1.353 실측(2026-12-25) — 문자열이다. 읽지 않는다. 2.1.353에서는 `mcpServers`와 양방향으로 동반한다고
    // 관측했지만(있으면 함께 있고 없으면 함께 없다) **이전 버전 호환을 위해 한 방향만 강제한다**(아래 superRefine):
    // namespace가 있으면 `mcpServers`도 있어야 한다. 이전 CLI의 다른 머신은 namespace 없이 `mcpServers`만 낸다.
    mcpServerNamespace: z.string().optional(),
    projectPath: z.string().optional(),
    // CLI 2.1.284 실측 — 프로젝트 설정이 이 플러그인을 언급하면 `projectEnabled`가, user에서 껐는데
    // 프로젝트가 켜면 `notes`·`noteDetails`(`{type:"ineffective-disable"}`)가 붙는다. 활성 여부는
    // settings.json류 직독이 정본이라(P0-3) probe는 이 값들을 읽지 않는다 — 받아들이기만 한다.
    projectEnabled: z.boolean().optional(),
    notes: z.array(z.string()).optional(),
    // CLI 2.1.287 실측(2026-10-02) — `type:"dependencies-not-installed"`는 빠진 의존 플러그인 id를 `plugin`에 싣는다.
    // CLI 2.1.353 실측(2026-12-25) — 새 type `dependencies-refused`도 같은 `{type, plugin}` 형태다. `type`은 열거가 아니라 문자열이라 그대로 받는다.
    noteDetails: z.array(z.object({ type: z.string(), plugin: z.string().optional() }).strict()).optional(),
    // CLI 2.1.286 실측(2026-10-02) — 사용자 설정을 받는 플러그인에만 `hasUserConfig: true`가 붙는다(일부 플러그인만). 읽지 않는다.
    hasUserConfig: z.boolean().optional(),
    // CLI 2.1.296 실측(2026-10-12) — 로컬 디렉터리 마켓플레이스에서 설치한 플러그인에만 붙는다. `readFromFolder`는 소스 폴더의 **절대경로**라 카탈로그로 흘리면 AC-1.7 위반이다 — 읽지 않는다.
    readFromFolder: z.string().optional(),
    folderVersion: z.string().optional(),
  })
  .strict()
  .superRefine((entry, ctx) => {
    if (entry.scope !== "synced") {
      for (const key of ["installedAt", "lastUpdated"] as const) {
        if (entry[key] == null) ctx.addIssue({ code: "custom", message: `scope=${entry.scope} requires ${key}`, path: [key] });
      }
    }
    if (entry.mcpServerNamespace != null && entry.mcpServers == null) {
      ctx.addIssue({ code: "custom", message: "mcpServerNamespace requires mcpServers", path: ["mcpServerNamespace"] });
    }
    // 착수 조건 C1 — 단순 optional은 "local인데 경로 없음"을 조용히 통과시킨다. superRefine으로 강제.
    if (entry.scope === "local" && entry.projectPath == null) {
      ctx.addIssue({
        code: "custom",
        message: "scope=local requires projectPath",
        path: ["projectPath"],
      });
    }
  });

export type PluginListEntry = z.infer<typeof PluginListEntrySchema>;

export const BUILTIN_PLUGIN_ID_SUFFIX = "@builtin";

/**
 * **CLI에 내장된 플러그인** — CLI 2.1.353 실측(2026-12-25). id가 `<name>@builtin`인 항목은 위 설치형과
 * 형태가 다르다(관측한 `@builtin` 전부, 반대로 `installPath`가 없는 항목도 전부 `@builtin`이었다):
 * - `installPath`·`installedAt`·`lastUpdated`가 **없다.** `installed_plugins.json`·`enabledPlugins`·마켓플레이스
 *   디렉터리 어디에도 없고, 빈 격리 config 디렉터리에서도 나온다 — 설치가 아니다.
 * - `displayName`·`summary`·`category`(문자열)·`defaultEnabled`(boolean)가 **이 항목에만** 붙는다.
 *   `enabled`는 관측한 전부에서 `defaultEnabled`와 같았다. `hasUserConfig`는 일부에만 붙는다.
 * - `scope`는 전부 `"user"`, `version`은 전부 `"unknown"`이었다(값은 고정하지 않는다 — 타입만 잰다).
 *
 * 설치형 스키마의 `installPath`를 optional로 넓히지 않고 **따로 둔다** — 넓히면 설치형 항목의 경로 누락
 * 드리프트를 못 잡고, `installPath`를 읽는 자리가 전부 "경로가 없을 수도 있다"를 다시 판정해야 한다.
 * 이 스키마도 strict다 — `@builtin` 항목에 `installPath`가 붙으면 거부한다(id 접미사 판별의 fail-closed 축.
 * 사용자 마켓플레이스 이름이 `builtin`인 경우는 미측정이다 — 그 설치형 항목은 여기서 멈춘다).
 * 이 필드들은 아직 아무도 읽지 않는다 — probe는 builtin을 자산으로 수집하지 않고 건수만 센다.
 */
export const BuiltinPluginListEntrySchema = z
  .object({
    id: z.string().regex(/^[^@]+@builtin$/, "builtin 항목의 id는 <name>@builtin 형식이어야 한다"),
    version: z.string(),
    scope: z.literal("user"),
    enabled: z.boolean(),
    defaultEnabled: z.boolean(),
    displayName: z.string(),
    summary: z.string(),
    category: z.string(),
    hasUserConfig: z.boolean().optional(),
  })
  .strict();

export type BuiltinPluginListEntry = z.infer<typeof BuiltinPluginListEntrySchema>;

export type PluginListItem = PluginListEntry | BuiltinPluginListEntry;

/**
 * builtin 판정의 단일 관문 — 스키마 선택·소비처의 분기·`ctk move`의 사전 거부가 모두 이 규칙(id 접미사)을 쓴다.
 * 목록 항목이 아닌 id 문자열(사용자 입력)에도 쓸 수 있게 문자열을 받는다.
 */
export function isBuiltinPluginId(id: string): boolean {
  return id.endsWith(BUILTIN_PLUGIN_ID_SUFFIX);
}

export function isBuiltinPluginListEntry(item: PluginListItem): item is BuiltinPluginListEntry {
  return isBuiltinPluginId(item.id);
}

/**
 * 파싱 결과를 설치형 목록과 builtin 개수로 나누는 순수 함수 — `collectPlugins`가 이것만 지난다.
 * 제외 규칙을 여기 한 곳에 두고 테스트가 이 함수의 `installed`에 builtin이 없음을 직접 단언한다.
 */
export function partitionPluginListItems(items: readonly PluginListItem[]): { installed: PluginListEntry[]; builtinExcluded: number } {
  const installed: PluginListEntry[] = [];
  let builtinExcluded = 0;
  for (const item of items) {
    if (isBuiltinPluginListEntry(item)) {
      builtinExcluded++;
      continue;
    }
    installed.push(item);
  }
  return { installed, builtinExcluded };
}

function isBuiltinId(raw: unknown): boolean {
  if (typeof raw !== "object" || raw === null) return false;
  const id = (raw as { id?: unknown }).id;
  return typeof id === "string" && isBuiltinPluginId(id);
}

/**
 * 항목마다 id 접미사로 스키마를 **하나만** 고른다. `z.union`은 실패 시 두 형태의 이슈를 모두 쏟아내
 * 진단이 흐려진다 — 어느 형태로 판정했는지를 이슈 메시지 앞에 붙여 둔다(안전 원칙 6: 진단).
 */
export const PluginListSchema = z.array(z.unknown()).transform((items, ctx): PluginListItem[] => {
  const parsed: PluginListItem[] = [];
  items.forEach((item, index) => {
    const builtin = isBuiltinId(item);
    const result = builtin ? BuiltinPluginListEntrySchema.safeParse(item) : PluginListEntrySchema.safeParse(item);
    if (result.success) {
      parsed.push(result.data);
      return;
    }
    const shape = builtin ? "builtin 항목 형태(id가 @builtin)" : "설치형 항목 형태";
    for (const issue of result.error.issues) {
      ctx.addIssue({ code: "custom", message: `[${shape}] ${issue.message}`, path: [index, ...issue.path] });
    }
  });
  return parsed;
});

export function parsePluginList(data: unknown): PluginListItem[] {
  return PluginListSchema.parse(data);
}
