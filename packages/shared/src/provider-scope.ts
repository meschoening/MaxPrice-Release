import { ANTHROPIC_PROVIDER, OPENAI_PROVIDER, type Provider, PROVIDERS } from "./provider";
import {
  type ResolvedScope,
  resolveScope,
  SCOPE_ALL,
  SCOPE_HOME,
  type ScopeState as ClaudeScopeState,
} from "./scope";
import type { HomeMembership } from "./settings";

// The Scope over two Providers (#826, ADR-0140 §1, ADR-0156 §3): one request's
// tokens resolved as the sidecar resolves them, here so the Headless client's
// report flags resolve by the daemon's own rule (ADR-0118 §7).

// OpenAI's half of the Scope state: ChatGPT's Home membership and the sets
// OpenAI's rows are admitted under, present only while ChatGPT is tracked and
// has a Home membership.
export type OpenaiScopeState = {
  home: HomeMembership;
  trackedOrganizations: ReadonlySet<string>;
  trackedAccounts: ReadonlySet<string>;
};

// The Scope state: Claude's, as `resolveScope` takes it, and OpenAI's beside
// it. With no OpenAI half every Scope resolves exactly as before Map 10.
export type ProviderScopeState = ClaudeScopeState & { openai?: OpenaiScopeState | null };

// A request's raw Scope tokens: the repeated `account`, `organization` and
// `membership` params, each possibly absent (`membership` optional for the
// callers that name axes alone), and the repeated `provider` params
// (ADR-0156 §3), the wire's Provider names, absent or empty for any.
export type ScopeTokens = {
  account: readonly string[];
  organization: readonly string[];
  membership?: readonly string[];
  provider?: readonly string[];
};

// Claude's share of a Scope that names only ChatGPT's: no Membership.
const NO_CLAUDE_ROW: ResolvedScope = {
  organizations: [],
  accounts: [],
  unknownAccount: false,
  memberships: [],
};

// The Providers a request's `provider` tokens select: every one when it names
// none; otherwise the Providers it names, a token naming none adding nothing.
export function selectedProviders(tokens: readonly string[] | undefined): readonly Provider[] {
  if (tokens === undefined || tokens.length === 0) return PROVIDERS;
  return PROVIDERS.filter((provider) => tokens.includes(provider));
}

// Resolve one request's tokens. `[]` on an axis is no narrowing.
//
// With ChatGPT tracked (#826, ADR-0140 §1) the Scope spans both Providers:
// each resolves its own share of the tokens by `resolveScope`'s rule, Claude's
// in the axes and OpenAI's in `openai`, which the store matches against a
// Codex row alone (`ResolvedScope.openai`), so the two are never joined. The
// default Scope is both Home memberships; `all` and `home` are each
// Provider's; an Organization or Account a token names is resolved by the
// Provider that tracks it, so a ChatGPT workspace named alone is never read as
// a stale Claude token that falls back to the Claude Home, and the other way
// about. Membership tokens name the Scope alone, as before. Without an OpenAI
// half, nothing changes.
//
// `provider` tokens (ADR-0156 §3) intersect with the rest: a Provider they
// leave out holds no row, so naming one alone is that Provider's share of the
// Scope, its Home membership when nothing else is named. Absent, every
// Provider's share stands, so a request that names no Provider, every
// Desktop's among them, resolves as it always did.
export function requestScope(tokens: ScopeTokens, state: ProviderScopeState): ResolvedScope {
  const providers = selectedProviders(tokens.provider);
  const claudeSelected = providers.includes(ANTHROPIC_PROVIDER);
  const openaiSelected = providers.includes(OPENAI_PROVIDER);
  const both = claudeSelected && openaiSelected;
  const membership = tokens.membership ?? [];
  const openai = state.openai ?? null;
  if (openai === null || membership.length > 0) {
    const scope = claudeSelected
      ? resolveScope(tokens.account, tokens.organization, state, membership)
      : NO_CLAUDE_ROW;
    // With no OpenAI half a Codex row is matched by the axes; a request that
    // leaves ChatGPT out keeps it out all the same.
    return both || !claudeSelected ? scope : { ...scope, openai: null };
  }
  const keyword = (t: string): boolean => t === SCOPE_ALL || t === SCOPE_HOME;
  const openaiOrganization = (t: string): boolean =>
    t === openai.home.organizationUuid || openai.trackedOrganizations.has(t);
  const openaiAccount = (t: string): boolean =>
    t === openai.home.accountUuid || openai.trackedAccounts.has(t);
  // A Provider's share of the tokens, or null when an axis the request named
  // names nothing of that Provider's: the axes intersect, so a Claude Account
  // beside a ChatGPT workspace is no Membership of either Provider.
  const share = (
    organization: (t: string) => boolean,
    account: (t: string) => boolean,
  ): { account: string[]; organization: string[] } | null => {
    const out = {
      account: tokens.account.filter((t) => keyword(t) || account(t)),
      organization: tokens.organization.filter((t) => keyword(t) || organization(t)),
    };
    const lost =
      (tokens.account.length > 0 && out.account.length === 0) ||
      (tokens.organization.length > 0 && out.organization.length === 0);
    return lost ? null : out;
  };
  // The tracked lists hold both Providers' ids, so an id either Provider
  // tracks goes to that Provider's share, one both track to both, and one
  // neither tracks to Claude's, whose stale token falls back to its Home.
  const claudeOrganization = (t: string): boolean =>
    t === state.home?.organizationUuid ||
    state.trackedOrganizations?.has(t) === true ||
    !openaiOrganization(t);
  const claudeAccount = (t: string): boolean =>
    t === state.home?.accountUuid || state.trackedAccounts?.has(t) === true || !openaiAccount(t);
  const claudeTokens = claudeSelected ? share(claudeOrganization, claudeAccount) : null;
  const openaiTokens = openaiSelected ? share(openaiOrganization, openaiAccount) : null;
  const claude =
    claudeTokens === null
      ? NO_CLAUDE_ROW
      : resolveScope(claudeTokens.account, claudeTokens.organization, state);
  const openaiShare =
    openaiTokens === null
      ? null
      : // With no tracked Account set, the Home membership's Account stays
        // explicit beside Unknown: a peer's other ChatGPT Account in the
        // Home workspace is never in the default Scope. The widening to any
        // Account is Claude's, for its single-Account history (ADR-0136 §2).
        resolveScope(openaiTokens.account, openaiTokens.organization, {
          ...openai,
          trackedAccounts: null,
        });
  return {
    ...claude,
    openai:
      openaiShare === null
        ? null
        : {
            organizations: openaiShare.organizations,
            accounts: openaiShare.accounts,
            unknownAccount: openaiShare.unknownAccount,
          },
  };
}
