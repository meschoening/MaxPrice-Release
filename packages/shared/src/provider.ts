import { z } from "zod";
import type { CodexServiceTier } from "./pricing/snapshot";

// The Providers (GLOSSARY.md): the companies whose subscriptions MaxPrice
// tracks, named on the wire and in settings.json as companies, `anthropic`
// and `openai` (ADR-0155 §3). Users see Claude and ChatGPT, and the Headless
// client's commands take `claude` and `chatgpt` (ADR-0153 §6). The order is
// canonical: every list of Providers this package builds follows it.
export const PROVIDERS = ["anthropic", "openai"] as const;
export const providerSchema = z.enum(PROVIDERS);
export type Provider = z.infer<typeof providerSchema>;

export const ANTHROPIC_PROVIDER = "anthropic" satisfies Provider;
export const OPENAI_PROVIDER = "openai" satisfies Provider;

// What a user calls each Provider: its subscription's name, as every surface
// and message prints it (ADR-0153 §6).
export const PROVIDER_NAMES: Readonly<Record<Provider, string>> = {
  anthropic: "Claude",
  openai: "ChatGPT",
};

// A name followed by its Provider in brackets, where one line names both
// Providers' Accounts or Memberships (ADR-0156 §5, ADR-0169 §6):
// `Personal (Claude)`, `Personal (ChatGPT)`.
export function providerNamed(name: string, provider: Provider): string {
  return `${name} (${PROVIDER_NAMES[provider]})`;
}

// Each item's name for one line naming several, in their order: bracketed
// with its Provider (`providerNamed`) only where an item of the other
// Provider bears the same name, case-insensitively, as the Windows tooltip
// names two Memberships called `Personal` (ADR-0168's notes, ADR-0169 §6).
export function nameAcrossProviders(
  items: readonly { provider: Provider; name: string }[],
): string[] {
  const providersOf = new Map<string, Set<Provider>>();
  for (const { provider, name } of items) {
    const key = name.toLowerCase();
    providersOf.set(key, (providersOf.get(key) ?? new Set()).add(provider));
  }
  return items.map(({ provider, name }) =>
    (providersOf.get(name.toLowerCase())?.size ?? 0) > 1 ? providerNamed(name, provider) : name,
  );
}

// The Headless client's word for each Provider on its command line (ADR-0140
// §1, ADR-0153 §6): `claude` and `chatgpt`, in the canonical order.
export const PROVIDER_TOKENS = ["claude", "chatgpt"] as const;
export type ProviderToken = (typeof PROVIDER_TOKENS)[number];

const PROVIDER_OF_TOKEN: Readonly<Record<ProviderToken, Provider>> = {
  claude: ANTHROPIC_PROVIDER,
  chatgpt: OPENAI_PROVIDER,
};

// The Provider a command-line token names, or null for any other word.
// Exact, as every other token is.
export function providerOfToken(token: string): Provider | null {
  return Object.hasOwn(PROVIDER_OF_TOKEN, token) ? PROVIDER_OF_TOKEN[token as ProviderToken] : null;
}

// The command-line token that names `provider`.
export function providerToken(provider: Provider): ProviderToken {
  return PROVIDER_TOKENS.find((token) => PROVIDER_OF_TOKEN[token] === provider)!;
}

// The Provider of anything that names one the wire's way (ADR-0155 §3, §4):
// a row, a stored record, a roster entry. None is Anthropic's.
export function providerOf(item: { provider?: EventProvider | undefined }): Provider {
  return item.provider ?? ANTHROPIC_PROVIDER;
}

// The Provider a usage event row, a stamp or a deletion names (ADR-0155 §4):
// absent for Anthropic, so a Claude row carries none and its bytes never
// move; OpenAI's is `"openai"`.
export type EventProvider = typeof OPENAI_PROVIDER;

// A row's `provider` field as its wire and stores carry it: nothing for a
// Claude row, `{ provider }` for another Provider's.
export function providerField(provider: EventProvider | undefined): { provider?: EventProvider } {
  return provider === undefined ? {} : { provider };
}

// A Codex row's own fields (ADR-0151 §3–§4, ADR-0155 §4, #825): the Service
// tier its thread requested, absent when none was recorded, and its reasoning
// tokens, a part of its output tokens. A Claude row has neither.
export type CodexRowFields = {
  serviceTier?: CodexServiceTier;
  reasoningTokens?: number;
};

// A row's Codex fields as its wire and stores carry them: each only when
// present, and only on a Codex row, so a Claude row's bytes never move.
export function codexRowFields(
  row: CodexRowFields & { provider?: EventProvider | undefined },
): CodexRowFields {
  if (row.provider !== OPENAI_PROVIDER) return {};
  return {
    ...(row.serviceTier !== undefined ? { serviceTier: row.serviceTier } : {}),
    ...(row.reasoningTokens !== undefined ? { reasoningTokens: row.reasoningTokens } : {}),
  };
}

// The Providers a list names, once each and in the canonical order.
export function canonicalProviders(list: Iterable<Provider>): Provider[] {
  const named = new Set(list);
  return PROVIDERS.filter((provider) => named.has(provider));
}

/**
 * The Tracked providers a sidecar admits (ADR-0153 §1, ADR-0155's amendment
 * of 2026-11-29): the ones settings.json tracks that its host can show. The
 * host names its Providers when it boots the sidecar, so a capped Provider is
 * excluded whatever the file says; since #801 both the Desktop and the
 * Headless client name both, so the file decides (ADR-0168's Consequences).
 * No machine counts nothing (ADR-0153 §4): when the file tracks only
 * Providers its host cannot show, the host's own Providers are tracked.
 */
export function resolveTrackedProviders(
  tracked: readonly Provider[],
  shown: readonly Provider[],
): readonly Provider[] {
  const both = canonicalProviders(tracked.filter((provider) => shown.includes(provider)));
  return both.length > 0 ? both : canonicalProviders(shown);
}

// Whether a usage event row is of a Tracked provider: a row with no
// `provider` is Anthropic's (ADR-0155 §4).
export function rowProviderTracked(
  row: { provider?: EventProvider | undefined },
  tracked: readonly Provider[],
): boolean {
  return tracked.includes(providerOf(row));
}
