// Native cost computation for the usage engine.
//
// Every price is API-equivalent cost: what the same tokens would cost on an
// API key, for both Providers (ADR-0151 §1). An event is priced from its own
// Provider's part of the snapshot alone (`PricedAs`).
//
// CLAUDE. `computeCost` reproduces the golden oracle to the cent. The load-bearing detail: all
// cache-creation tokens are priced at the *flat* `cache_creation_input_token_cost`
// rate. LiteLLM also publishes a time-tiered `cache_creation_input_token_cost_above_1hr`,
// but ccusage never applies it — and the E1 spike confirmed that the flat rate
// matches ccusage ($0.3418065) while the tiered rate does not ($0.4921740).
// The vendored snapshot keeps the `_above_1hr` field for a possible future
// tiered mode, but `computeCostBreakdownInto`, which prices every cost here,
// deliberately ignores it. A Claude price is flat: no Service tier, and no
// long-context premium, which LiteLLM carries for no current Claude model.
//
// CODEX (ADR-0151 §3–§5). A Codex response is priced at the Service tier its
// thread requested, from the model's own fields for that tier, and above
// 272,000 input tokens every one of its tokens is priced at the model's
// long-context rates for that tier. Its four token counts map as §3 says:
// input is `input_tokens − cached_input_tokens − cache_write_input_tokens`,
// cache read `cached_input_tokens`, cache creation `cache_write_input_tokens`
// (at the flat 30-minute write rate, never the 12-hour one), and output
// `output_tokens`, reasoning included.

import type { CostMode } from "../cost-mode";
import { OPENAI_PROVIDER } from "../provider";
import { resolveModelKey, activePricingSnapshot } from "./resolve";
import {
  LONG_CONTEXT_SUFFIX,
  SERVICE_TIER_SUFFIX,
  type CodexServiceTier,
  type ModelPricing,
  type OpenAIModelPricing,
  type OpenAIPriceBase,
  type ServiceTierSuffix,
} from "./snapshot";

// The four token counts a cost is computed from — a structural subset of the
// parser's `UsageRecord`, so an aggregator holding `UsageRecord`s can pass one
// straight through. The folds do exactly that with each stored event, rather
// than copying its four counts into a literal per event (#416).
//
export type CostTokenCounts = {
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
};

// How an event is priced: the Provider whose part of the snapshot its model
// resolves in, and for a Codex response the Service tier its thread last
// requested before it (`thread_settings_applied.thread_settings.service_tier`),
// `null` when the thread recorded none (ADR-0151 §4). The Codex reader states
// both; a caller that names neither prices a Claude event.
export type PricedAs =
  | { provider: "anthropic" }
  | { provider: "openai"; serviceTier: CodexServiceTier | null };

export const PRICED_AS_CLAUDE: PricedAs = { provider: "anthropic" };

// How a stored row is priced (ADR-0151 §4, ADR-0155 §4): a Codex row
// (`provider: "openai"`) at the Service tier its thread requested, `null` when
// none was recorded; every other row, a Claude row carrying no `provider`, in
// the Claude part, through the one shared value so the hot fold allocates
// nothing for it.
export function pricedAsOf(row: {
  provider?: typeof OPENAI_PROVIDER | undefined;
  serviceTier?: CodexServiceTier | undefined;
}): PricedAs {
  return row.provider === OPENAI_PROVIDER
    ? { provider: OPENAI_PROVIDER, serviceTier: row.serviceTier ?? null }
    : PRICED_AS_CLAUDE;
}

// A response whose input, cached input and cache writes included, is greater
// than this many tokens is long-context: OpenAI charges the long-context rates
// "for the full request" (ADR-0151 §5).
export const LONG_CONTEXT_INPUT_TOKENS = 272_000;

// The Service tier Codex requests for a model when the thread records none:
// its catalog's `default_service_tier`, taken from `openai/codex`'s
// `codex-rs/models-manager/models.json` at afe555b9 (2026-11-27), where
// `gpt-6-sol` (L874) and `gpt-6-luna` (L1045) default to Fast and every other
// model has no default, which is Standard. With no tier configured the TUI
// requests that default (`tui/src/service_tier_resolution.rs`), so on these two
// models a missing tier is not evidence of Standard (ADR-0151 §4). Keyed by
// the model's key in the snapshot's Codex part.
export const CODEX_DEFAULT_SERVICE_TIERS: Readonly<Record<string, CodexServiceTier>> = {
  "gpt-6-sol": "priority",
  "gpt-6-luna": "priority",
};

// Resolve the billed total for a cost mode from the stored cost and the
// computed component sum. The `??` is load-bearing: a stored cost of 0 is a
// real value in `display`/`auto`, distinct from absent.
function resolveTotal(
  mode: CostMode,
  storedCostUSD: number | undefined,
  computedTotal: number,
): number {
  switch (mode) {
    case "display":
      return storedCostUSD ?? 0;
    case "calculate":
      return computedTotal;
    case "auto":
      return storedCostUSD ?? computedTotal;
  }
}

// Resolve a USD cost for one model's token counts under the given cost mode:
//
//   - `display`   → the pre-stored `costUSD` verbatim (≈0 on current Claude
//                   Code data, which omits the field) — never recomputed.
//   - `calculate` → always `tokens × unit prices`, ignoring any stored cost.
//   - `auto`      → the stored cost when present, else the computed cost.
//
// An unresolved model's computed cost is 0; auto/display still honor stored costs.
//
// It is the total `computeCostBreakdownInto` writes for the same event, so the
// two structurally cannot drift. Nothing allocates: the breakdown is
// `computeCost`'s own, and only its total leaves.
//
// `display` has no Codex case: it reads a stored cost Codex never records, so
// a Codex event shows $0 there (ADR-0151 §6).
export function computeCost(
  model: string,
  tokenCounts: CostTokenCounts,
  mode: CostMode,
  storedCostUSD: number | undefined,
  pricedAs: PricedAs = PRICED_AS_CLAUDE,
): number {
  computeCostBreakdownInto(costScratch, model, tokenCounts, mode, storedCostUSD, pricedAs);
  return costScratch.total;
}

const costScratch = emptyCostBreakdown();

// The cost of one event split into its output + cache components, for the
// token-type group-by (ADR-0040, superseding ADR-0026's cache-only split).
// `total` is the mode-resolved cost (identical to `computeCost`); `outputCost` /
// `cacheCreationCost` / `cacheReadCost` are the corresponding slices of it. The
// renderer derives the Input band as the remainder:
// `total - outputCost - cacheCreationCost - cacheReadCost`.
//
// The slices ALWAYS reconcile to `total`: the pricing snapshot is read exactly
// once per event (one `computeCostBreakdownInto` call), so `total` and the
// slices derive from the same component sum — the invariant is structural, not
// dependent on two snapshot reads landing in the same synchronous tick. The
// components are token-priced, then scaled by `total / computedTotal`. In
// `calculate` mode, or `auto` falling through to the computed cost (Claude Code
// JSONL omits `costUSD`), that scale is 1 and the slices are exact; in
// `display` mode with no stored cost the total is 0 and every slice is 0. When
// `total` is a stored `costUSD`, the slices are apportioned so the chart's
// stacked bands still reconcile penny-exactly with the Total. computedTotal ===
// 0 (unresolved model / zero tokens) → nothing to apportion; all of `total` is
// the derived input.
export type CostBreakdown = {
  total: number;
  outputCost: number;
  cacheCreationCost: number;
  cacheReadCost: number;
};

// A zeroed breakdown, for a fold to own and price every event into.
export function emptyCostBreakdown(): CostBreakdown {
  return { total: 0, outputCost: 0, cacheCreationCost: 0, cacheReadCost: 0 };
}

// Price one event into `out`, overwriting all four fields. It allocates
// nothing, so a fold prices every event into one breakdown it owns (#416):
// `tokenCounts` may be the stored event itself, and `out` is the caller's to
// reuse. The next call overwrites it, so a caller that keeps a breakdown past
// its loop iteration copies the numbers out, into its own accumulators; it
// never holds `out` itself.
//
// An unresolved model — or a missing price field — yields 0 for the affected
// component rather than throwing. The four components sum in the order
// `input + output + cacheCreation + cacheRead`, the order the golden corpus
// pins.
export function computeCostBreakdownInto(
  out: CostBreakdown,
  model: string,
  tokenCounts: CostTokenCounts,
  mode: CostMode,
  storedCostUSD: number | undefined,
  pricedAs: PricedAs = PRICED_AS_CLAUDE,
): void {
  const key = resolveModelKey(model, pricedAs.provider);
  let input = 0;
  let output = 0;
  let cacheCreation = 0;
  let cacheRead = 0;
  if (pricedAs.provider === "anthropic") {
    const pricing: ModelPricing | undefined =
      key === null ? undefined : activePricingSnapshot().models[key];
    if (pricing !== undefined) {
      input = tokenCounts.inputTokens * (pricing.input_cost_per_token ?? 0);
      output = tokenCounts.outputTokens * (pricing.output_cost_per_token ?? 0);
      cacheCreation =
        tokenCounts.cacheCreationTokens * (pricing.cache_creation_input_token_cost ?? 0);
      cacheRead = tokenCounts.cacheReadTokens * (pricing.cache_read_input_token_cost ?? 0);
    }
  } else {
    const pricing: OpenAIModelPricing | undefined =
      key === null ? undefined : activePricingSnapshot().openaiModels[key];
    if (key !== null && pricing !== undefined) {
      const tier =
        SERVICE_TIER_SUFFIX[pricedAs.serviceTier ?? CODEX_DEFAULT_SERVICE_TIERS[key] ?? "default"];
      const long =
        tokenCounts.inputTokens + tokenCounts.cacheReadTokens + tokenCounts.cacheCreationTokens >
        LONG_CONTEXT_INPUT_TOKENS;
      input = tokenCounts.inputTokens * openaiRate(pricing, "input_cost_per_token", tier, long);
      output = tokenCounts.outputTokens * openaiRate(pricing, "output_cost_per_token", tier, long);
      cacheCreation =
        tokenCounts.cacheCreationTokens *
        openaiRate(pricing, "cache_creation_input_token_cost", tier, long);
      cacheRead =
        tokenCounts.cacheReadTokens *
        openaiRate(pricing, "cache_read_input_token_cost", tier, long);
    }
  }
  const computedTotal = input + output + cacheCreation + cacheRead;
  const total = resolveTotal(mode, storedCostUSD, computedTotal);
  const scale = computedTotal > 0 ? total / computedTotal : 0;
  out.total = total;
  out.outputCost = output * scale;
  out.cacheCreationCost = cacheCreation * scale;
  out.cacheReadCost = cacheRead * scale;
}

// One Codex unit price for a tier and a side of the long-context threshold,
// each price read on its own (ADR-0151 §4, §5):
//   - long context: the tier's crossed field, else long-context Standard.
//     Only retired models lack the crossed field (GPT-5.5 and GPT-5.4 Fast,
//     GPT-5.5 Pro Flex), and LiteLLM's own calculator drops the tier there
//     too: slightly low, accepted.
//   - otherwise flat: the tier's field, else Standard, so a model with no
//     field for its tier, and a model with no long-context field at any size,
//     is priced at its Standard rate.
// A price the model has no field for at all is 0.
function openaiRate(
  pricing: OpenAIModelPricing,
  base: OpenAIPriceBase,
  tier: ServiceTierSuffix,
  long: boolean,
): number {
  if (long) {
    const longRate =
      pricing[`${base}${LONG_CONTEXT_SUFFIX}${tier}`] ?? pricing[`${base}${LONG_CONTEXT_SUFFIX}`];
    if (longRate !== undefined) return longRate;
  }
  return pricing[`${base}${tier}`] ?? pricing[base] ?? 0;
}
