import { describe, expect, it } from "vitest";
import { idleRankability, rankUnusedExpensive } from "../src/usage/rank.js";
import type { Occupancy } from "../src/schema/occupancy.js";
import type { UsageMetric } from "../src/schema/usage.js";

const MODEL = "claude-demo";

function occ(assetId: string, idleTokens: number | null, tokenizerModel = MODEL): Occupancy {
  return {
    schema_version: 1,
    _scope: "machine_independent",
    asset_id: assetId,
    idle:
      idleTokens === null
        ? { state: "unmeasured", value_tokens: null, reason: "credential_missing" }
        : { state: "measured", value_tokens: idleTokens, tokenizer_model: tokenizerModel, measured_at: "2026-08-01T00:00:00.000Z" },
    loaded: { state: "unmeasured", value_tokens: null, reason: "credential_missing" },
    idle_definition: "harness-parity",
    harness_alwayson: { state: "unmeasured", value_tokens: null, reason: "not_a_plugin" },
    occupancy_divergence: false,
    occupancy_divergence_ratio: null,
  };
}

function usage(assetId: string, callCount: number, tokenSum: number): UsageMetric {
  return {
    schema_version: 1,
    _scope: "machine_dependent",
    asset_id: assetId,
    machine_id: "machine-alpha",
    project_path_hash: null,
    call_count: callCount,
    token_sum: tokenSum,
    token_sum_definition: "tool_result_payload_count_tokens_v1",
    last_used_at: null,
    attribution_source: "prefix_rule",
    attribution_rule: "prefix_rule:skill_tool_input",
    subagent_attribution: "not_applicable",
    harness_usage_count: null,
    harness_last_used_at: null,
    usage_divergence: false,
  };
}

describe("usage/rank — ctk usage --unused-expensive N (AC-4.6)", () => {
  it("idle 토큰 내림차순으로 정렬하고, 동률이면 call_count 오름차순(안 쓸수록 위)이다", () => {
    const { ranked } = rankUnusedExpensive({
      usage: [usage("a", 10, 100), usage("b", 0, 0), usage("c", 5, 50)],
      occupancy: [occ("a", 500), occ("b", 500), occ("c", 1000)],
      limit: 5,
      tokenizerModel: MODEL,
    });
    expect(ranked.map((r) => r.asset_id)).toEqual(["c", "b", "a"]);
  });

  it("idle이 unmeasured인 자산은 순위에서 제외되고 별도로 노출된다(R8 — 추정치로 순위를 뒤집지 않는다)", () => {
    const { ranked, excludedUnmeasuredAssetIds } = rankUnusedExpensive({
      usage: [usage("a", 1, 1)],
      occupancy: [occ("a", 100), occ("unmeasured-asset", null)],
      limit: 5,
      tokenizerModel: MODEL,
    });
    expect(ranked.map((r) => r.asset_id)).toEqual(["a"]);
    expect(excludedUnmeasuredAssetIds).toEqual(["unmeasured-asset"]);
  });

  it("limit으로 상위 N개만 반환한다", () => {
    const { ranked } = rankUnusedExpensive({
      usage: [],
      occupancy: [occ("a", 300), occ("b", 200), occ("c", 100)],
      limit: 2,
      tokenizerModel: MODEL,
    });
    expect(ranked).toHaveLength(2);
    expect(ranked.map((r) => r.asset_id)).toEqual(["a", "b"]);
  });

  it("UsageMetric이 없는 자산(호출 0건)도 call_count=0으로 순위에 포함된다", () => {
    const { ranked } = rankUnusedExpensive({ usage: [], occupancy: [occ("never-called", 999)], limit: 5, tokenizerModel: MODEL });
    expect(ranked[0]).toMatchObject({ asset_id: "never-called", call_count: 0, attribution_source: null });
  });
  it("다른 tokenizer_model로 잰 값은 순위에 넣지 않고 비교 불가로 따로 센다 — 섞인 입력에서 순위는 현재 모델 값만으로 정해진다", () => {
    // 옛 모델 값이 더 커서, 섞이면 1위를 차지한다 — 섞임 방어가 없으면 순위가 뒤집힌다.
    const { ranked, excludedUnmeasuredAssetIds, excludedTokenizerMismatchAssetIds } = rankUnusedExpensive({
      usage: [],
      occupancy: [occ("old-a", 9000, "claude-legacy"), occ("new-b", 300), occ("new-c", 100), occ("old-d", 50, "claude-legacy"), occ("u", null)],
      limit: 5,
      tokenizerModel: MODEL,
    });
    expect(ranked.map((r) => r.asset_id)).toEqual(["new-b", "new-c"]);
    expect(excludedTokenizerMismatchAssetIds).toEqual(["old-a", "old-d"]);
    expect(excludedUnmeasuredAssetIds).toEqual(["u"]); // 미측정과 섞지 않는다 — 처방이 다르다
  });

  it("판정은 상태 셋을 모두 낸다(반대 축 포함)", () => {
    expect(idleRankability(occ("a", 1).idle, MODEL)).toBe("comparable");
    expect(idleRankability(occ("a", 1, "other").idle, MODEL)).toBe("tokenizer_mismatch");
    expect(idleRankability(occ("a", null).idle, MODEL)).toBe("unmeasured");
  });
});
