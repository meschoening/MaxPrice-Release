// Model-key resolver — raw JSONL model string → pricing snapshot key, within
// one Provider's part of the snapshot (ADR-0151 §2).
//
// Distinct from `normalizeModelName` (raw → display family). This maps a raw
// model identity to the exact key under which its prices live in the LiteLLM
// snapshot. For current Claude Code model strings (`claude-opus-4-7`,
// `claude-sonnet-4-5`) the exact key hits directly; the alias steps exist for
// provider-prefixed and dated-suffix variants the oracle also tolerates.
//
// A model resolves only within the part of the Provider its event belongs to,
// so a Claude event never takes an OpenAI price, nor a Codex event a Claude
// one, whatever its model string says. An unresolved model returns `null` —
// `computeCost` turns that into a `0` cost.
//
// This module also owns the *active* pricing snapshot. The active snapshot
// defaults to the vendored `snapshot.json`, but E11's startup pricing-refresh
// can swap in a fresher upstream fetch via `setActivePricingSnapshot`. Both the
// resolver's key set and `computeCost`'s price lookups read the active
// snapshot, so a swap is reflected everywhere at once.

import snapshotJson from "./snapshot.json";
import type { PricingProvider, PricingSnapshot } from "./snapshot";
import { withPricingOverrides } from "./overrides";
import { carryForwardPricing } from "./carry-forward";

// The raw bundled floor: every key any committed snapshot priced (ADR-0114).
const bundledSnapshot = snapshotJson as PricingSnapshot;

// The vendored offline-floor snapshot — what ships in the binary, and what the
// active snapshot is initialised to. Always available, even with no network.
// Gap-filled with `PRICING_OVERRIDES` (ADR-0027) so a release-day model the
// vendored LiteLLM slice doesn't carry yet still prices; the raw
// `snapshot.json` on disk stays free of overrides.
export const pricingSnapshot = withPricingOverrides(bundledSnapshot);

// The currently-active snapshot. Mutable module state: `setActivePricingSnapshot`
// (E11) swaps in a fresher fetch; everything else only reads it.
let activeSnapshot: PricingSnapshot = pricingSnapshot;

// One Provider's part of a snapshot: the model → pricing map its events are
// priced from.
function pricingPart(snapshot: PricingSnapshot, provider: PricingProvider): Record<string, object> {
  return provider === "anthropic" ? snapshot.models : snapshot.openaiModels;
}

// The resolver's key sets, one per Provider, derived from `activeSnapshot`.
// Cached (not rebuilt per `resolveModelKey` call) — but they MUST be rebuilt
// whenever the active snapshot is swapped, or the resolver would match against
// stale keys.
let snapshotKeys = keySets(activeSnapshot);

function keySets(snapshot: PricingSnapshot): Record<PricingProvider, Set<string>> {
  return {
    anthropic: new Set(Object.keys(snapshot.models)),
    openai: new Set(Object.keys(snapshot.openaiModels)),
  };
}

// Memoize raw-model → resolved-key. `resolveModelKey` runs once per event on
// the auto/calculate cost path, almost always over the same handful of distinct
// raw model strings, so the common-case exact match collapses to a single Map
// hit with no allocation. Key space is tiny → no leak. One memo per Provider,
// since the same string resolves in one part and not the other. MUST be
// cleared whenever the active snapshot is swapped (the key sets change), so a
// stale resolution can't outlive its snapshot — see `setActivePricingSnapshot`.
const resolveCache: Record<PricingProvider, Map<string, string | null>> = {
  anthropic: new Map(),
  openai: new Map(),
};

// Swap the active pricing snapshot. Used by the sidecar's startup
// pricing-refresh (E11) and pricing-cache load (ADR-0096) to install a fresher
// upstream fetch over the vendored floor. Rebuilds the resolver's key set and
// clears the resolution cache so a model present only in the new snapshot
// resolves immediately after the swap.
// The incoming snapshot is first carried forward over the raw bundled floor
// (ADR-0114), so a key upstream has retired keeps its bundled price, then
// gap-filled with `PRICING_OVERRIDES` (ADR-0027) — snapshot-wins, so an
// override only survives until a snapshot prices the model.
export function setActivePricingSnapshot(snapshot: PricingSnapshot): void {
  activeSnapshot = withPricingOverrides(carryForwardPricing(bundledSnapshot, snapshot));
  snapshotKeys = keySets(activeSnapshot);
  resolveCache.anthropic.clear();
  resolveCache.openai.clear();
}

// The currently-active snapshot — `computeCost` reads its prices, and the
// sidecar reads its `capturedAt` + model count for the status snapshot's
// `pricing` provenance object (ADR-0053). Its IDENTITY is load-bearing too:
// `buildPricingStatus` derives `source` from `activePricingSnapshot() ===
// pricingSnapshot`, which holds because `carryForwardPricing` and
// `withPricingOverrides` are both identity-preserving on the floor itself.
export function activePricingSnapshot(): PricingSnapshot {
  return activeSnapshot;
}

// A trailing `-YYYYMMDD` dated suffix, e.g. the `-20251101` in
// `claude-opus-4-5-20251101`. LiteLLM keys some models dated and some not, so
// the resolver tries both forms.
const DATED_SUFFIX = /-\d{8}$/;

// Resolve a raw model string to its key in `provider`'s part of the active
// pricing snapshot. Resolution order, first hit wins:
//   1. exact match against a snapshot key
//   2. strip a provider prefix (`anthropic/claude-…` → `claude-…`)
//   3. drop a trailing dated suffix (`claude-opus-4-5-20251101` → `claude-opus-4-5`)
// Resolution only ever *relaxes* the raw string. The reverse — inventing a
// dated variant of an undated key (`claude-opus-4-5` → `claude-opus-4-5-…`) —
// is never attempted: there is no date to invent, so an undated raw string
// only ever matches an undated snapshot key.
// Returns the resolved snapshot key, or `null` if nothing matches. An explicit
// snapshot supports release coverage checks without changing active prices or
// consulting/populating their resolution cache.
export function resolveModelKey(
  rawModel: string,
  provider: PricingProvider,
  snapshot?: PricingSnapshot,
): string | null {
  if (typeof rawModel !== "string" || rawModel.length === 0) return null;

  // `Map.get` returns `undefined` for an absent key but the stored value `null`
  // for a previously-resolved unresolvable model, so `!== undefined` reads a
  // cached `null` as a hit rather than recomputing it.
  const cache = resolveCache[provider];
  const cached = snapshot === undefined ? cache.get(rawModel) : undefined;
  if (cached !== undefined) return cached;

  // The ordered candidate list: each transform is additive over the previous.
  const candidates: string[] = [rawModel];

  // Provider prefix — `anthropic/claude-opus-4-7`, `bedrock/claude-…`,
  // `openai/gpt-6-sol`. Only the segment after the last slash carries the
  // model identity.
  const slash = rawModel.lastIndexOf("/");
  if (slash !== -1) candidates.push(rawModel.slice(slash + 1));

  // Dated-suffix relaxation — try every candidate so far without its date.
  for (const candidate of [...candidates]) {
    if (DATED_SUFFIX.test(candidate)) {
      candidates.push(candidate.replace(DATED_SUFFIX, ""));
    }
  }

  const keys = snapshotKeys[provider];
  const part = snapshot === undefined ? undefined : pricingPart(snapshot, provider);
  let resolved: string | null = null;
  for (const candidate of candidates) {
    if (part === undefined ? keys.has(candidate) : Object.hasOwn(part, candidate)) {
      resolved = candidate;
      break;
    }
  }
  if (snapshot === undefined) cache.set(rawModel, resolved);
  return resolved;
}

// The subset of `rawModels`, all of one Provider's events, that the ACTIVE
// snapshot's part for that Provider cannot price — every raw
// string `resolveModelKey` maps to `null`, deduped and sorted so two callers
// over the same set produce byte-identical lists (the status wire compares
// them to decide whether to re-broadcast). Pure: this is the whole reason the
// sidecar's unpriced set is a store scan rather than a resolver side effect
// (ADR-0087) — the resolver's memo is cleared on every swap and only ever
// knows the models some report happened to price, whereas this answers for
// exactly the set it is handed, whenever it is asked. The release gate reuses
// the same resolution rules against the bundled offline floor; the app may
// instead have a newer fetched snapshot.
export function unresolvedModels(
  rawModels: Iterable<string>,
  provider: PricingProvider,
  snapshot?: PricingSnapshot,
): string[] {
  const out = new Set<string>();
  for (const raw of rawModels) {
    if (typeof raw !== "string" || raw.length === 0) continue;
    if (resolveModelKey(raw, provider, snapshot) === null) out.add(raw);
  }
  return Array.from(out).sort();
}
