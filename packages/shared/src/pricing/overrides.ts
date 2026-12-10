// Local pricing overrides — gap-fills for models upstream LiteLLM does not
// price yet (ADR-0027), one table per Provider's part (ADR-0151 §2).
//
// LiteLLM lags Anthropic releases: a model can appear in Claude Code JSONL on
// release day with no upstream price entry, which would price its real spend
// at $0 across every report. Each entry here is a *published* Anthropic price
// hand-vendored for that gap — never an invented number (that stance is
// ADR-0011's and it stands). A model upstream has retired needs no entry: the
// bundled snapshot carries every key it ever priced forward (ADR-0114).
//
// Precedence is the load-bearing rule: THE SNAPSHOT ALWAYS WINS. An override
// fills a model key only when the active snapshot lacks it, so the day
// upstream publishes the model, the upstream entry takes over automatically
// and the override becomes inert — it self-retires. A stale local number can
// never mask a corrected upstream price. Delete retired entries at leisure.
//
// Parity caveat: the golden oracle prices these models at $0. The
// frozen golden corpus predates every entry here, so parity tests are
// unaffected — but a corpus re-capture containing an overridden model would
// need this documented divergence accounted for (ADR-0027).
//
// `withPricingOverrides` is applied at the two points a snapshot becomes
// active (`resolve.ts`: module init and `setActivePricingSnapshot`, after the
// carry-forward), so the gap-fill survives both the runtime refresh swap and a
// `snapshot.json` regen.

import type { ModelPricing, OpenAIModelPricing, PricingSnapshot } from "./snapshot";
import { sortedByKey } from "./snapshot-transform";

// The Claude part's gap-fills, keyed like it: the exact JSONL model string.
// Prices are USD per token, same four fields `computeCost` reads.
export const PRICING_OVERRIDES: Record<string, ModelPricing> = {
  // claude-fable-5 — released 2026-06-09; Anthropic-published launch pricing
  // ($10 / $50 / $12.50 / $1 per Mtok). Remove once upstream LiteLLM carries
  // the key (https://github.com/BerriAI/litellm — model_prices_and_context_window.json).
  "claude-fable-5": {
    input_cost_per_token: 1e-5,
    output_cost_per_token: 5e-5,
    cache_creation_input_token_cost: 1.25e-5,
    cache_read_input_token_cost: 1e-6,
  },
  // claude-fable-5-2 — Anthropic-published pricing ($8 input / $10 5-minute
  // cache write / $0.20 cache hit / $40 output per Mtok; the cache hit is 0.025x
  // input), https://platform.claude.com/docs/en/about-claude/pricing, read
  // 2026-11-13. Standard rates cover the whole 1M context window, so there is
  // no long-context tier to vendor. Remove once upstream LiteLLM carries the key.
  "claude-fable-5-2": {
    input_cost_per_token: 8e-6,
    output_cost_per_token: 4e-5,
    cache_creation_input_token_cost: 1e-5,
    cache_read_input_token_cost: 2e-7,
  },
};

// The Codex part's gap-fills, keyed by the Codex rollout's model slug.
export const OPENAI_PRICING_OVERRIDES: Record<string, OpenAIModelPricing> = {
  // codex-auto-review — the hidden model Codex's auto-review (Guardian) checks
  // run on. A known $0, not an unpriced model (ADR-0151 §6): "auto-review
  // safety checks are free and don't count toward your plan's usage limits"
  // with ChatGPT sign-in (https://help.openai.com/en/articles/12642688, read
  // 2026-11-27), it has no API price, and Codex sends its requests with no
  // Service tier, so the Standard fields alone cover every tier. Like any
  // override it yields the day upstream LiteLLM prices the key.
  "codex-auto-review": {
    input_cost_per_token: 0,
    output_cost_per_token: 0,
    cache_creation_input_token_cost: 0,
    cache_read_input_token_cost: 0,
  },
};

// Merge the overrides into a snapshot, snapshot-wins, in each part.
// Identity-preserving: when every override key is already present (the
// post-self-retirement state, and re-activations of an already-merged
// snapshot), the input object is returned unchanged — so
// `setActivePricingSnapshot(pricingSnapshot)` keeps `activePricingSnapshot()
// === pricingSnapshot`, a property the sidecar's refresh tests assert on every
// failure path.
export function withPricingOverrides(snapshot: PricingSnapshot): PricingSnapshot {
  const models = gapFilled(snapshot.models, PRICING_OVERRIDES);
  const openaiModels = gapFilled(snapshot.openaiModels, OPENAI_PRICING_OVERRIDES);
  if (models === snapshot.models && openaiModels === snapshot.openaiModels) return snapshot;
  return { capturedAt: snapshot.capturedAt, models, openaiModels };
}

// One part gap-filled with its overrides: the part itself when it lacks none.
function gapFilled<T>(part: Record<string, T>, overrides: Record<string, T>): Record<string, T> {
  const missing = Object.keys(overrides).filter((key) => !(key in part));
  if (missing.length === 0) return part;

  const merged: Record<string, T> = { ...part };
  for (const key of missing) merged[key] = overrides[key]!;
  // Keep the snapshot's sorted-keys invariant (snapshot-transform sorts).
  return sortedByKey(merged);
}
