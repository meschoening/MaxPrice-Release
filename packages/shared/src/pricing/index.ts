// The pricing module — native cost computation from a vendored LiteLLM
// price snapshot. Re-exported through `packages/shared/src/index.ts`.

export type {
  CodexServiceTier,
  ModelPricing,
  OpenAIModelPricing,
  PricingProvider,
  PricingSnapshot,
} from "./snapshot";
export { CODEX_SERVICE_TIERS } from "./snapshot";
export {
  pricingSnapshot,
  resolveModelKey,
  unresolvedModels,
  setActivePricingSnapshot,
  activePricingSnapshot,
} from "./resolve";
export {
  computeCost,
  computeCostBreakdownInto,
  LONG_CONTEXT_INPUT_TOKENS,
  PRICED_AS_CLAUDE,
  pricedAsOf,
  emptyCostBreakdown,
  type CostBreakdown,
  type CostTokenCounts,
  type PricedAs,
} from "./compute-cost";
export { transformUpstreamPricing, UPSTREAM_PRICING_URL } from "./snapshot-transform";
export { carryForwardPricing } from "./carry-forward";

export {
  fetchPricingSnapshot,
  type PricingFetchResult,
  type RefreshPricingResult,
  type RefreshPricingOptions,
} from "./fetch-snapshot";
export { parsePricingSnapshot } from "./validate-snapshot";
