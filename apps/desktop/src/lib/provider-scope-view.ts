import {
  DEFAULT_SCOPE,
  accountFilterVisible,
  ANTHROPIC_PROVIDER,
  canonicalProviders,
  homeMembershipOf,
  MEMBERSHIP_NONE,
  OPENAI_PROVIDER,
  parseMembershipToken,
  providerOf,
  requestScope,
  scopeHasMembership,
  scopeQueryParams,
  scopeStateOf,
  trackedScopeMemberships,
  type AccountEntry,
  type OpenaiScopeState,
  type Provider,
  type ProviderScopeState,
  type ResolvedScope,
  type ScopeQueryParams,
  type ScopeSetting,
  type Settings,
  type TrackedMembership,
} from "@maxprice/shared";

// The Scope over both Providers as the renderer reads it (#801, ADR-0168 §6,
// ADR-0156 §3). Since ChatGPT can be tracked on the Desktop client, the
// sidecar resolves every Scope with an OpenAI half (`requestScope`): on the
// wire no Scope param is both Home memberships, and `all` each Provider's
// every Membership. The Desktop's default is all accounts (ADR-0172). Live's
// Limits, its split and the Provider switch read the same rule here, so what
// Live lists is what its money sums. Pure.

export type ProviderChoice = "all" | Provider;

// A tracked Membership with its Provider.
export type ProviderMembership = TrackedMembership & { provider: Provider };

// `trackedProviders` absent reads as Claude alone, as settings.json does.
type ScopeSettings = Pick<
  Settings,
  "homeMemberships" | "trackedOrganizations" | "trackedAccounts"
> &
  Partial<Pick<Settings, "trackedProviders">>;

// OpenAI's half of the Scope state, as the sidecar holds it (`codex-boot.ts`'s
// `scopeSets`): only while ChatGPT is a Tracked provider with a Home
// membership. The tracked lists hold both Providers' ids; a Claude id in
// OpenAI's sets names no ChatGPT Membership, so it changes nothing here.
export function openaiScopeStateOf(settings: ScopeSettings): OpenaiScopeState | null {
  if (!(settings.trackedProviders ?? []).includes(OPENAI_PROVIDER)) return null;
  const home = homeMembershipOf(settings, OPENAI_PROVIDER);
  if (home === null) return null;
  const organizations = new Set([home.organizationUuid, ...settings.trackedOrganizations]);
  const accounts = new Set(settings.trackedAccounts ?? []);
  if (home.accountUuid !== null) accounts.add(home.accountUuid);
  organizations.delete("");
  accounts.delete("");
  return { home, trackedOrganizations: organizations, trackedAccounts: accounts };
}

export function providerScopeStateOf(settings: ScopeSettings): ProviderScopeState {
  return { ...scopeStateOf(settings), openai: openaiScopeStateOf(settings) };
}

// The Providers the tracked Accounts span, canonical order: the Provider
// switch shows while there are two (ADR-0162 §3).
export function scopeProviders(
  accounts: readonly Pick<AccountEntry, "provider" | "tracked">[] | undefined,
): Provider[] {
  return canonicalProviders((accounts ?? []).filter((a) => a.tracked).map(providerOf));
}

// The switch's choice as it applies: All while the tracked Accounts do not
// span the Provider it names (the switch is gone, or that Provider's last
// Account left).
export function effectiveProviderChoice(
  choice: ProviderChoice,
  providers: readonly Provider[],
): ProviderChoice {
  return choice !== "all" && providers.length > 1 && providers.includes(choice) ? choice : "all";
}

// The Provider a Membership token names: its Account's, else (an Account not
// known) its Organization's, from `/api/accounts`; null when neither is
// listed.
export function membershipTokenProvider(
  token: string,
  accounts: readonly Pick<AccountEntry, "key" | "provider" | "memberships">[],
): Provider | null {
  const m = parseMembershipToken(token);
  if (m === null) return null;
  if (m.accountUuid !== null) {
    const entry = accounts.find((a) => a.key === m.accountUuid);
    if (entry !== undefined) return providerOf(entry);
  }
  const holder = accounts.find((a) =>
    a.memberships.some((x) => x.organizationUuid === m.organizationUuid),
  );
  return holder === undefined ? null : providerOf(holder);
}

// The report params with the switch's choice applied (ADR-0168 §6): one
// Provider narrows the Scope to its share. A Scope named by its axes, the
// default's none included, sends that Provider as `provider=` (ADR-0156 §3).
// A Membership list keeps the chosen Provider's Memberships alone and sends
// no `provider=`: the sidecar reads a list as Provider-blind tokens, and a
// list holding no Membership is the empty Scope (`MEMBERSHIP_NONE`).
export function withProviderChoice(
  params: ScopeQueryParams,
  choice: ProviderChoice,
  accounts: readonly Pick<AccountEntry, "key" | "provider" | "memberships">[],
): ScopeQueryParams {
  if (choice === "all") return params;
  if (params.memberships !== undefined) {
    const kept = params.memberships.filter((t) => membershipTokenProvider(t, accounts) === choice);
    return { memberships: kept.length === 0 ? [MEMBERSHIP_NONE] : kept };
  }
  return { ...params, provider: [choice] };
}

// The persisted Scope with the choice applied, resolved as the sidecar
// resolves the same params against the same file. The default (null) is all
// accounts (ADR-0172).
export function providerResolvedScope(
  selection: ScopeSetting | null,
  settings: ScopeSettings,
  accounts: readonly Pick<AccountEntry, "key" | "provider" | "memberships">[],
  choice: ProviderChoice,
): ResolvedScope {
  const params = withProviderChoice(scopeQueryParams(selection ?? DEFAULT_SCOPE), choice, accounts);
  return requestScope(
    {
      account: params.account ?? [],
      organization: params.organization ?? [],
      membership: params.memberships ?? [],
      provider: params.provider ?? [],
    },
    providerScopeStateOf(settings),
  );
}

// Whether a resolved Scope holds a Membership of `provider`. A Claude one is
// matched by the axes (or the list); a ChatGPT one by OpenAI's share when the
// Scope has one, null holding none, else (a Membership list, or no OpenAI
// half) by the list or the axes, as the store matches a Codex row.
export function scopeHoldsMembership(
  scope: ResolvedScope,
  provider: Provider,
  organizationUuid: string,
  accountKey: string | undefined,
): boolean {
  if (provider === ANTHROPIC_PROVIDER || scope.openai === undefined) {
    return scopeHasMembership(scope, organizationUuid, accountKey);
  }
  if (scope.openai === null) return false;
  return scopeHasMembership(scope.openai, organizationUuid, accountKey);
}

// Every tracked Membership with its Provider: Claude's by the shared rule
// (`trackedScopeMemberships`) over Claude's Accounts, then ChatGPT's, a
// tracked ChatGPT Account's Memberships in OpenAI's tracked workspaces, its
// Home membership first. None of ChatGPT's while it is not tracked.
export function providerTrackedMemberships(
  accounts: readonly Pick<AccountEntry, "key" | "provider" | "tracked" | "memberships">[],
  settings: ScopeSettings,
): ProviderMembership[] {
  const claude = trackedScopeMemberships(
    accounts.filter((a) => providerOf(a) === ANTHROPIC_PROVIDER),
    scopeStateOf(settings),
  ).map((m) => ({ ...m, provider: ANTHROPIC_PROVIDER }) as ProviderMembership);
  const openai = openaiScopeStateOf(settings);
  if (openai === null) return claude;
  const chatgpt = trackedScopeMemberships(
    accounts.filter((a) => providerOf(a) === OPENAI_PROVIDER),
    { home: openai.home, trackedOrganizations: openai.trackedOrganizations },
  ).map((m) => ({ ...m, provider: OPENAI_PROVIDER }) as ProviderMembership);
  return [...claude, ...chatgpt];
}

// A one-Account install's Membership when that Account is ChatGPT's (#801):
// the first tracked Membership the selected Scope holds, Home's first, for
// Live's Limits, which otherwise reads the Claude head (`headMembership`).
// Null while the tracked Accounts of the Tracked providers are not exactly one
// ChatGPT Account, or the Scope holds none of its Memberships.
export function loneChatgptMembership(
  accounts: readonly Pick<AccountEntry, "key" | "provider" | "tracked" | "memberships">[],
  settings: ScopeSettings,
  selection: ScopeSetting | null,
  choice: ProviderChoice,
): ProviderMembership | null {
  const providers = settings.trackedProviders ?? [ANTHROPIC_PROVIDER];
  const tracked = accounts.filter((a) => a.tracked && providers.includes(providerOf(a)));
  if (tracked.length !== 1 || providerOf(tracked[0]!) !== OPENAI_PROVIDER) return null;
  // The switch's saved choice as it applies: All here, so a Claude choice
  // left from before Claude was excluded narrows nothing away (Sol S15).
  const effective = effectiveProviderChoice(choice, scopeProviders(tracked));
  const resolved = providerResolvedScope(selection, settings, accounts, effective);
  return (
    providerTrackedMemberships(tracked, settings).find((m) =>
      scopeHoldsMembership(resolved, m.provider, m.organizationUuid, m.accountKey),
    ) ?? null
  );
}

// The Scope's known Memberships of both Providers while the Account filter
// shows (two or more tracked Accounts), else none: Live's Limits rows and the
// split read them (`liveScopeMemberships`).
export function providerScopeMemberships(
  accounts: readonly AccountEntry[],
  settings: ScopeSettings,
  selection: ScopeSetting | null,
  choice: ProviderChoice,
): ProviderMembership[] {
  if (!accountFilterVisible(accounts)) return [];
  const resolved = providerResolvedScope(selection, settings, accounts, choice);
  return providerTrackedMemberships(accounts, settings).filter((m) =>
    scopeHoldsMembership(resolved, m.provider, m.organizationUuid, m.accountKey),
  );
}

// Whether a set of Memberships spans both Providers: rows lead with their
// Provider's mark, and the Today tile offers its Providers half (ADR-0168 §6).
export function spansProviders(
  memberships: readonly Pick<ProviderMembership, "provider">[],
): boolean {
  return new Set(memberships.map((m) => m.provider)).size > 1;
}
