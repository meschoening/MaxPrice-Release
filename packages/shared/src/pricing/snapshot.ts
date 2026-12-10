// The vendored LiteLLM price snapshot — shape + typed accessor.
//
// `model_prices_and_context_window.json` (~5 MB upstream) is the source of
// truth for per-token model pricing. We vendor two slices of it (`snapshot.json`,
// refreshed by release preparation, ADR-0096) so the engine can price tokens
// natively without a runtime fetch — E11 adds an optional runtime refresh on
// top of this baseline. Each slice is one Provider's part, and a model is only
// ever priced from its own Provider's part (ADR-0151 §2):
//
//   - `models`, the Claude part (Anthropic): the four unit-price fields the
//     cost math needs, plus `cache_creation_input_token_cost_above_1hr` —
//     retained verbatim from upstream for a possible future tiered-pricing
//     mode, even though `computeCost` deliberately never reads it (the flat
//     rate is the parity contract; see the `compute-cost.ts` doc comment).
//   - `openaiModels`, the Codex part (OpenAI): the same four unit prices for
//     each Service tier and each side of the 272K long-context threshold
//     (ADR-0151 §4, §5).
//
// Every refresh carries forward the keys upstream has retired (ADR-0114), in
// each part, so the file holds every key any committed snapshot priced, not
// only those upstream lists today.

// The two Providers a snapshot holds prices for. `anthropic` and `openai` name
// the companies, as GLOSSARY's **Provider** and the Hub wire do (ADR-0155 §3).
export type PricingProvider = "anthropic" | "openai";

// One Claude model's pricing entry, as filtered into the vendored snapshot. All
// fields are USD-per-token. `cache_creation_input_token_cost_above_1hr` is
// kept for future tiered pricing but is not consumed by `computeCost`.
export type ModelPricing = {
  input_cost_per_token?: number;
  output_cost_per_token?: number;
  cache_creation_input_token_cost?: number;
  cache_read_input_token_cost?: number;
  // Upstream LiteLLM's time-tiered cache-creation rate. Retained verbatim,
  // intentionally unused — cache-creation tokens are priced flat.
  cache_creation_input_token_cost_above_1hr?: number;
};

// The Service tiers a Codex thread can request, as
// `thread_settings_applied.thread_settings.service_tier` records them:
// `default` is Standard and `priority` is Fast (ADR-0151 §4).
export const CODEX_SERVICE_TIERS = ["default", "priority", "flex", "ultrafast"] as const;
export type CodexServiceTier = (typeof CODEX_SERVICE_TIERS)[number];

// The four unit prices, the two context sides and the four tiers whose
// cross-product names every OpenAI field the snapshot keeps. LiteLLM spells a
// field `<price><context><tier>`, e.g. `input_cost_per_token_above_272k_tokens_priority`;
// Standard and short context have no suffix. Its `_batches`, `_above_12hr`
// (the 12-hour cache write) and audio and image fields are not kept: Codex
// neither batches nor records a 12-hour write (ADR-0151 §3).
export const OPENAI_PRICE_BASES = [
  "input_cost_per_token",
  "output_cost_per_token",
  "cache_creation_input_token_cost",
  "cache_read_input_token_cost",
] as const;
export type OpenAIPriceBase = (typeof OPENAI_PRICE_BASES)[number];
export const LONG_CONTEXT_SUFFIX = "_above_272k_tokens";
export const SERVICE_TIER_SUFFIX = {
  default: "",
  priority: "_priority",
  flex: "_flex",
  ultrafast: "_ultrafast",
} as const satisfies Record<CodexServiceTier, string>;
export type ServiceTierSuffix = (typeof SERVICE_TIER_SUFFIX)[CodexServiceTier];
export type OpenAIPriceField =
  `${OpenAIPriceBase}${"" | typeof LONG_CONTEXT_SUFFIX}${ServiceTierSuffix}`;

// Every OpenAI field the transform keeps and the validator admits, in the
// order an entry lists them: each price's Standard short-context field first.
export const OPENAI_PRICE_FIELDS: readonly OpenAIPriceField[] = OPENAI_PRICE_BASES.flatMap((base) =>
  (["", LONG_CONTEXT_SUFFIX] as const).flatMap((context) =>
    Object.values(SERVICE_TIER_SUFFIX).map((tier): OpenAIPriceField => `${base}${context}${tier}`),
  ),
);

// The Codex part's keys: OpenAI's own `gpt-*` and `codex-*` LiteLLM rows
// (ADR-0151 §2). The transform keeps only these, and the validator admits only
// these.
export const OPENAI_MODEL_KEY = /^(gpt-|codex-)/;

// One Codex model's pricing entry: USD per token, every field optional, since
// a model lists only the tiers and the long-context rates it is offered at.
export type OpenAIModelPricing = Partial<Record<OpenAIPriceField, number>>;

// The vendored snapshot's top-level shape: an embedded capture timestamp plus
// each Provider's model → pricing map. `capturedAt` is stamped by the refresh
// script (and by E11's runtime fetch, from its own fetch time) and rides the
// live status as `pricing.capturedAt` — the age of the prices actually in use,
// which is what ADR-0053's provenance row reports. Both parts share it: they
// come from one fetch.
export type PricingSnapshot = {
  // ISO 8601 timestamp of when the refresh script fetched upstream.
  capturedAt: string;
  // The Claude part, keyed by the exact upstream LiteLLM model key (also the
  // JSONL model string for current Claude Code models, e.g. `claude-opus-4-7`).
  // It keeps the name it had while it was the only part, so the provenance
  // row's model count, the completeness floor and a cache an earlier release
  // wrote all go on reading Claude's models from it.
  models: Record<string, ModelPricing>;
  // The Codex part, keyed by the exact OpenAI-provider LiteLLM key (also the
  // Codex rollout's model slug, e.g. `gpt-6.2-sol`).
  openaiModels: Record<string, OpenAIModelPricing>;
};
