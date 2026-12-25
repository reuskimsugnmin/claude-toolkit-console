import { describe, expect, it } from "vitest";
import {
  BuiltinPluginListEntrySchema,
  isBuiltinPluginListEntry,
  parsePluginList,
  partitionPluginListItems,
  PluginListEntrySchema,
  PluginListSchema,
  parseTranscriptRow,
  type PluginListEntry,
} from "../src/index.js";
import { readFixtureJson, readFixtureJsonl } from "./support/fixtures.js";

describe("plugin-list.schema — 착수 조건 C1 (AC-0.3 정정 스키마)", () => {
  it("합성 픽스처(68/66 중복 패턴 재현 + CLI 2.1.353 builtin 2건)가 전부 parse를 통과한다", () => {
    const raw = readFixtureJson("harness/plugin-list.sample.json");
    const parsed = parsePluginList(raw);
    expect(parsed).toHaveLength(6);
    expect(parsed.filter(isBuiltinPluginListEntry).map((e) => e.id)).toEqual(["demo-builtin@builtin", "demo-builtin-off@builtin"]);
    // id 기준 "중복" 2건은 실제로는 프로젝트별 local-scope 설치다 (P1-13, AC-0.3 실측과 동일한 형)
    const installed = parsed.filter((e): e is PluginListEntry => !isBuiltinPluginListEntry(e));
    const localDupes = installed.filter((e) => e.id === "demo-local@demo-marketplace");
    expect(localDupes).toHaveLength(2);
    expect(new Set(localDupes.map((e) => e.projectPath))).toEqual(
      new Set(["/synthetic/projects/alpha", "/synthetic/projects/beta"]),
    );
  });

  it("mcpServers 없는 엔트리도 통과한다 (선택 필드)", () => {
    const raw = readFixtureJson("harness/plugin-list.sample.json") as unknown[];
    const bare = raw.find((e) => (e as { id: string }).id === "demo-bare@demo-marketplace");
    expect(() => PluginListEntrySchema.parse(bare)).not.toThrow();
  });

  it(
    "mcpServers는 서버 이름을 키로 하는 객체다 (Step 2 실제 환경 검증 — R13 재정정, " +
      "AC-0.3 스파이크는 빈 배열만 관측해 array로 잘못 고정했었다)",
    () => {
      const raw = readFixtureJson("harness/plugin-list.sample.json") as unknown[];
      const withMcp = raw.find((e) => (e as { id: string }).id === "demo-plugin@demo-marketplace");
      const parsed = PluginListEntrySchema.parse(withMcp);
      expect(parsed.mcpServers).toEqual({
        "demo-server": { type: "http", url: "https://mcp.example.com/mcp" },
      });
    },
  );

  it("mcpServers에 빈 배열을 주면 이제는(재정정 후) 거부된다 — 객체여야 한다", () => {
    const raw = readFixtureJson("harness/plugin-list.sample.json") as Record<string, unknown>[];
    const invalid = { ...raw[0], mcpServers: [] };
    expect(PluginListEntrySchema.safeParse(invalid).success).toBe(false);
  });

  it("C1 — scope:'local'인데 projectPath가 없으면 superRefine이 실패한다", () => {
    const invalid = {
      id: "demo-local@demo-marketplace",
      version: "2.0.0",
      scope: "local",
      enabled: true,
      installPath: "/synthetic/plugins/cache/demo-marketplace/demo-local/2.0.0",
      installedAt: "2026-08-02T00:00:00.000Z",
      lastUpdated: "2026-08-02T00:00:00.000Z",
      // projectPath 누락 — 단순 optional이면 조용히 통과한다. superRefine이 이를 막아야 한다.
    };
    const result = PluginListEntrySchema.safeParse(invalid);
    expect(result.success).toBe(false);
  });

  it("C1 — scope:'user'/'project'는 projectPath 없이도 통과한다 (조건부 필수일 뿐)", () => {
    const valid = {
      id: "demo-plugin@demo-marketplace",
      version: "1.0.0",
      scope: "user",
      enabled: true,
      installPath: "/synthetic/plugins/cache/demo-marketplace/demo-plugin/1.0.0",
      installedAt: "2026-08-01T00:00:00.000Z",
      lastUpdated: "2026-08-01T00:00:00.000Z",
    };
    expect(PluginListEntrySchema.safeParse(valid).success).toBe(true);
  });

  it("scope:'synced'(claude.ai 계정 동기화, CLI 2.1.284 실측)는 installedAt·lastUpdated 없이 통과한다", () => {
    const synced = { id: "demo-synced@synced", version: "1.0.0", scope: "synced", enabled: true, installPath: "/synthetic/plugins/synced/acct" };
    expect(PluginListEntrySchema.safeParse(synced).success).toBe(true);
  });

  it("synced 외 스코프에서 installedAt·lastUpdated 누락은 여전히 거부된다(날짜 optional이 드리프트 검출을 지우지 않는다)", () => {
    for (const key of ["installedAt", "lastUpdated"] as const) {
      const entry: Record<string, unknown> = {
        id: "demo-plugin@demo-marketplace",
        version: "1.0.0",
        scope: "user",
        enabled: true,
        installPath: "/synthetic/x",
        installedAt: "2026-08-01T00:00:00.000Z",
        lastUpdated: "2026-08-01T00:00:00.000Z",
      };
      delete entry[key];
      expect(PluginListEntrySchema.safeParse(entry).success).toBe(false);
    }
  });

  it("CLI 2.1.284~296의 projectEnabled·notes·noteDetails·hasUserConfig·readFromFolder·folderVersion을 받아들인다(실측 형태)", () => {
    const entry = {
      id: "demo-plugin@demo-marketplace",
      version: "1.0.0",
      scope: "user",
      enabled: true,
      installPath: "/synthetic/x",
      installedAt: "2026-08-01T00:00:00.000Z",
      lastUpdated: "2026-08-01T00:00:00.000Z",
      notes: ["Disabled in user settings but still loads — project settings enable it"],
      noteDetails: [{ type: "ineffective-disable" }, { type: "dependencies-not-installed", plugin: "dep-plugin@demo-marketplace" }], // plugin: CLI 2.1.287
      projectEnabled: true,
      hasUserConfig: true, // CLI 2.1.286
      readFromFolder: "/synthetic/src/x", // CLI 2.1.296
      folderVersion: "0.0.1", // CLI 2.1.296
    };
    expect(PluginListEntrySchema.safeParse(entry).success).toBe(true);
    expect(PluginListEntrySchema.safeParse({ ...entry, hasUserConfig: "yes" }).success).toBe(false);
    expect(PluginListEntrySchema.safeParse({ ...entry, folderVersion: 1 }).success).toBe(false);
    expect(PluginListEntrySchema.safeParse({ ...entry, readFromFolder: true }).success).toBe(false);
    expect(PluginListEntrySchema.safeParse({ ...entry, noteDetails: [{ type: "x", extra: 1 }] }).success).toBe(false);
    expect(PluginListEntrySchema.safeParse({ ...entry, noteDetails: [{ type: "x", plugin: 1 }] }).success).toBe(false);
  });

  it("id가 name@marketplace 형식이 아니면 실패한다", () => {
    const invalid = {
      id: "no-at-sign",
      version: "1.0.0",
      scope: "user",
      enabled: true,
      installPath: "/synthetic/x",
      installedAt: "2026-08-01T00:00:00.000Z",
      lastUpdated: "2026-08-01T00:00:00.000Z",
    };
    expect(PluginListEntrySchema.safeParse(invalid).success).toBe(false);
  });

  it("미지의 키가 있으면 strict 스키마가 실패한다 (R13)", () => {
    const raw = readFixtureJson("harness/plugin-list.sample.json") as Record<string, unknown>[];
    const withDrift = { ...raw[0], future_unexpected_field: true };
    expect(PluginListEntrySchema.safeParse(withDrift).success).toBe(false);
  });
});

describe("plugin-list.schema — CLI 2.1.353 드리프트(builtin 항목 · mcpServerNamespace)", () => {
  const installed = {
    id: "demo-plugin@demo-marketplace",
    version: "1.0.0",
    scope: "user",
    enabled: true,
    installPath: "/synthetic/x",
    installedAt: "2026-08-01T00:00:00.000Z",
    lastUpdated: "2026-08-01T00:00:00.000Z",
  };
  const builtin = {
    id: "demo-builtin@builtin",
    version: "unknown",
    scope: "user",
    enabled: true,
    displayName: "Demo Builtin",
    summary: "Synthetic",
    category: "demo-category",
    defaultEnabled: true,
  };
  /** 실패 메시지 목록 — 거부가 어느 항목 형태로 판정됐는지까지 단언하려고 꺼낸다. */
  function issueMessages(data: unknown): string[] {
    const result = PluginListSchema.safeParse(data);
    expect(result.success).toBe(false);
    return result.success ? [] : result.error.issues.map((i) => i.message);
  }

  it("mcpServerNamespace(문자열)를 설치형 항목에서 받는다 — 문자열이 아니면 거부", () => {
    const entry = { ...installed, mcpServers: {}, mcpServerNamespace: "demo-ns" };
    expect(PluginListEntrySchema.safeParse(entry).success).toBe(true);
    expect(PluginListEntrySchema.safeParse({ ...entry, mcpServerNamespace: 1 }).success).toBe(false);
  });

  it("mcpServerNamespace는 한 방향만 강제한다 — namespace만 있으면 거부, mcpServers만 있으면(이전 CLI 형태) 통과", () => {
    const nsOnly = PluginListEntrySchema.safeParse({ ...installed, mcpServerNamespace: "demo-ns" });
    expect(nsOnly.success).toBe(false);
    expect(nsOnly.success ? [] : nsOnly.error.issues.map((i) => i.message)).toContain("mcpServerNamespace requires mcpServers");
    expect(PluginListEntrySchema.safeParse({ ...installed, mcpServers: { s: {} } }).success).toBe(true);
  });

  it("partitionPluginListItems — 설치형 목록에 builtin이 하나도 없고, 뺀 건수를 정확히 센다", () => {
    const items = parsePluginList([installed, builtin, { ...builtin, id: "demo-builtin-b@builtin" }]);
    const { installed: kept, builtinExcluded } = partitionPluginListItems(items);
    expect(kept.map((e) => e.id)).toEqual(["demo-plugin@demo-marketplace"]);
    expect(kept.some((e) => e.id.endsWith("@builtin"))).toBe(false);
    expect(builtinExcluded).toBe(2);
    // 반대 축 — builtin이 없으면 전부 남고 0건이다
    expect(partitionPluginListItems(parsePluginList([installed]))).toEqual({ installed: [installed], builtinExcluded: 0 });
  });

  it("noteDetails의 새 type `dependencies-refused`({type, plugin})를 받는다", () => {
    const entry = { ...installed, notes: ["x"], noteDetails: [{ type: "dependencies-refused", plugin: "dep@demo-marketplace" }] };
    expect(PluginListEntrySchema.safeParse(entry).success).toBe(true);
  });

  it("builtin 항목은 installPath·installedAt·lastUpdated 없이 통과하고 hasUserConfig는 선택이다", () => {
    const parsed = parsePluginList([builtin, { ...builtin, id: "demo-builtin-b@builtin", hasUserConfig: true }]);
    expect(parsed).toHaveLength(2);
    expect(parsed.every(isBuiltinPluginListEntry)).toBe(true);
  });

  it("builtin 전용 키는 타입이 틀리거나 빠지면 거부된다(관측한 builtin 전부에 있었다)", () => {
    for (const key of ["displayName", "summary", "category", "defaultEnabled"] as const) {
      const missing: Record<string, unknown> = { ...builtin };
      delete missing[key];
      expect(BuiltinPluginListEntrySchema.safeParse(missing).success).toBe(false);
    }
    expect(BuiltinPluginListEntrySchema.safeParse({ ...builtin, defaultEnabled: "true" }).success).toBe(false);
    expect(BuiltinPluginListEntrySchema.safeParse({ ...builtin, category: 1 }).success).toBe(false);
    expect(BuiltinPluginListEntrySchema.safeParse({ ...builtin, scope: "project" }).success).toBe(false);
  });

  it("fail-closed — `@builtin` id인데 installPath가 있으면 거부하고, 메시지가 builtin 형태로 판정했음을 알린다", () => {
    const messages = issueMessages([{ ...builtin, installPath: "/synthetic/x" }]);
    expect(messages.some((m) => m.startsWith("[builtin 항목 형태(id가 @builtin)]") && m.includes("installPath"))).toBe(true);
  });

  it("fail-closed — 사용자 마켓플레이스 이름이 builtin인 설치형 항목(installPath·날짜 보유)도 builtin 형태로 판정돼 거부된다(미측정 경우)", () => {
    const messages = issueMessages([{ ...installed, id: "demo-plugin@builtin" }]);
    expect(messages.every((m) => m.startsWith("[builtin 항목 형태(id가 @builtin)]"))).toBe(true);
  });

  it("설치형 항목에서 installPath가 빠지면 여전히 거부된다 — 부재를 허용하는 것은 @builtin뿐이다", () => {
    const missing: Record<string, unknown> = { ...installed };
    delete missing.installPath;
    const messages = issueMessages([missing]);
    expect(messages.some((m) => m.startsWith("[설치형 항목 형태]"))).toBe(true);
  });

  it("builtin 전용 키가 설치형 항목에 붙으면 strict가 거부한다", () => {
    for (const key of ["displayName", "summary", "category", "defaultEnabled"] as const) {
      expect(PluginListEntrySchema.safeParse({ ...installed, [key]: builtin[key] }).success).toBe(false);
    }
  });

  it("이슈 경로에 항목 인덱스가 붙는다 — 여러 항목 중 어느 것인지 진단할 수 있다", () => {
    const result = PluginListSchema.safeParse([installed, { ...builtin, installPath: "/synthetic/x" }]);
    expect(result.success).toBe(false);
    expect(result.success ? [] : result.error.issues.map((i) => i.path[0])).toContain(1);
  });
});

describe("transcript-row.schema — AC-0.6b 실측 형에 대한 합성 픽스처 정합성 (F2)", () => {
  it("attribution-present.jsonl 행이 전부 parse된다", () => {
    const rows = readFixtureJsonl("transcripts/attribution-present.jsonl");
    for (const row of rows) {
      expect(() => parseTranscriptRow(row)).not.toThrow();
    }
  });

  it("message.content가 배열이 아니라 평문 문자열이어도 parse된다 (Step 3 실측 정정 — 사람이 직접 입력한 프롬프트의 표준 단축형)", () => {
    const row = { type: "user", isSidechain: false, message: { content: "그냥 텍스트" } };
    expect(() => parseTranscriptRow(row)).not.toThrow();
    expect(parseTranscriptRow(row).message?.content).toBe("그냥 텍스트");
  });

  it("type:'agent-name' 행이 parse된다 (Step 3 실측 추가 — 17번째 관측 타입, 세션 표시 이름 메타데이터)", () => {
    const row = { type: "agent-name", agentName: "some-session-name", sessionId: "sess-1" };
    expect(() => parseTranscriptRow(row)).not.toThrow();
  });

  it("CLI 2.1.284의 메타데이터 행 cost-state·custom-title·continued-in이 parse된다(실측 키 전부)", () => {
    const costState = {
      type: "cost-state",
      sessionId: "sess-1",
      startTime: 1,
      totalCostUSD: 0.12,
      hasUnknownModelCost: false,
      modelUsage: { "synthetic-model": { inputTokens: 1 } },
      totalAPIDuration: 10,
      totalAPIDurationWithoutRetries: 9,
      totalDuration: 20,
      totalLinesAdded: 3,
      totalLinesRemoved: 1,
      totalToolDuration: 5,
    };
    expect(() => parseTranscriptRow(costState)).not.toThrow();
    expect(() => parseTranscriptRow({ type: "custom-title", customTitle: "synthetic title", sessionId: "sess-1" })).not.toThrow();
    expect(() =>
      parseTranscriptRow({ type: "continued-in", timestamp: "2026-10-01T00:00:00.000Z", sessionId: "sess-1", continuedInSessionId: "sess-2" }),
    ).not.toThrow();
  });

  it("tool_result는 type:'user' 행에서 관측된다 (AC-0.6b ⓐ)", () => {
    const rows = readFixtureJsonl("transcripts/attribution-present.jsonl") as {
      type: string;
      message?: { content?: { type: string }[] };
    }[];
    const toolResultRow = rows.find((r) =>
      r.message?.content?.some((c) => c.type === "tool_result"),
    );
    expect(toolResultRow?.type).toBe("user");
  });

  it("Skill tool_use의 input.skill 형태 — plugin:skill과 bare-name 양쪽을 파싱할 수 있다 (AC-0.6b ⓓ)", () => {
    const rows = readFixtureJsonl("transcripts/attribution-present.jsonl") as {
      message?: { content?: { type: string; name?: string; input?: { skill?: string } }[] };
    }[];
    const skillUse = rows
      .flatMap((r) => r.message?.content ?? [])
      .find((c) => c.type === "tool_use" && c.name === "Skill");
    expect(skillUse?.input?.skill).toBe("demo-plugin:demo-skill");
  });

  it("스폰 도구명 Agent가 파싱된다 (AC-0.6b ⓒ — Task는 이 버전엔 없다)", () => {
    const rows = readFixtureJsonl("transcripts/attribution-present.jsonl") as {
      message?: { content?: { type: string; name?: string }[] };
    }[];
    const agentUse = rows.flatMap((r) => r.message?.content ?? []).find((c) => c.name === "Agent");
    expect(agentUse).toBeDefined();
  });
});
