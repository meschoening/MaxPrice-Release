import { type AccountEntry, isClaudeAccountKey } from "./accounts";
import type { OrganizationsResponse } from "./organizations";
import {
  canonicalProviders,
  OPENAI_PROVIDER,
  providerOf,
  PROVIDERS,
  type Provider,
} from "./provider";
import { homeMembershipOf, type Settings } from "./settings";

// Tracking a Provider (ADR-0153 §1, §4): the settings writes that track one
// and exclude one. The Headless client's `maxprice provider` writes them
// (§6), and the Desktop client's Provider switch on each Container in
// Settings › Accounts (ADR-0168 §1, #801). Each patch is
// a pure function of the settings it is built from, built inside the write
// from the file as read under the settings lock, as the Organization and
// Account patches are, and returns null when there is nothing to write.

// The settings write that tracks `provider`: the Tracked providers with it
// added, in the canonical order. null when it is tracked already.
export function trackProviderPatch(
  settings: Pick<Settings, "trackedProviders">,
  provider: Provider,
): Pick<Settings, "trackedProviders"> | null {
  if (settings.trackedProviders.includes(provider)) return null;
  return { trackedProviders: canonicalProviders([...settings.trackedProviders, provider]) };
}

// Why `excludeProviderPatch` writes nothing: the Provider is excluded
// already, or it is the last Tracked provider, which is refused so no machine
// counts nothing (§4).
export type ExcludeProviderRefusal = "excluded" | "last";

// The settings write that excludes `provider`: the Tracked providers without
// it, or the refusal when there is nothing to write.
//
// Excluding OpenAI also forgets its own tracking (#827): its Home membership,
// and its Accounts and workspaces in the tracked lists, which hold both
// Providers' ids (#826), so tracking it again starts as §5's first tracking
// does and no ChatGPT id is left for Claude's rosters to show. `chatgptIds`
// are the ids its host knows as ChatGPT's (its rosters' entries); a listed
// Account key no claude.ai Account can have, a ChatGPT user id, goes too,
// known or not. Anthropic's Home and lists are kept, so tracking it again
// counts what it counted.
export function excludeProviderPatch(
  settings: Pick<
    Settings,
    "trackedProviders" | "homeMemberships" | "trackedOrganizations" | "trackedAccounts"
  >,
  provider: Provider,
  chatgptIds: ReadonlySet<string> = new Set(),
):
  | Partial<
      Pick<
        Settings,
        "trackedProviders" | "homeMemberships" | "trackedOrganizations" | "trackedAccounts"
      >
    >
  | ExcludeProviderRefusal {
  if (!settings.trackedProviders.includes(provider)) return "excluded";
  const rest = settings.trackedProviders.filter((member) => member !== provider);
  if (rest.length === 0) return "last";
  if (provider !== OPENAI_PROVIDER) return { trackedProviders: rest };
  const homeMemberships = { ...settings.homeMemberships };
  delete homeMemberships.openai;
  return {
    trackedProviders: rest,
    homeMemberships,
    trackedOrganizations: settings.trackedOrganizations.filter((id) => !chatgptIds.has(id)),
    ...(settings.trackedAccounts === null
      ? {}
      : {
          trackedAccounts: settings.trackedAccounts.filter(
            (key) => !chatgptIds.has(key) && isClaudeAccountKey(key),
          ),
        }),
  };
}

// Every ChatGPT id the rosters list, workspaces and Accounts, ChatGPT's Home
// workspace included: what excluding ChatGPT takes out of the tracked lists
// (`excludeProviderPatch`'s `chatgptIds`). `maxprice provider exclude` and
// the Desktop client's switch both build it from GET /api/organizations and
// GET /api/accounts.
export function chatgptIdsOf(
  roster: {
    organizations: readonly Pick<
      OrganizationsResponse["organizations"][number],
      "uuid" | "provider"
    >[];
    openaiHome?: OrganizationsResponse["openaiHome"];
  },
  accounts: { accounts: readonly Pick<AccountEntry, "provider" | "key">[] },
): Set<string> {
  const ids = new Set<string>();
  for (const entry of roster.organizations) {
    if (providerOf(entry) === OPENAI_PROVIDER) ids.add(entry.uuid);
  }
  for (const entry of accounts.accounts) {
    if (providerOf(entry) === OPENAI_PROVIDER) ids.add(entry.key);
  }
  if (roster.openaiHome !== undefined && roster.openaiHome !== null) ids.add(roster.openaiHome);
  return ids;
}

// The Providers a machine does not count: every Provider the resolved
// Tracked providers leave out.
export function excludedProviders(tracked: readonly Provider[]): Provider[] {
  return PROVIDERS.filter((provider) => !tracked.includes(provider));
}

// ChatGPT's Home membership as settings.json keeps it.
type OpenaiHome = NonNullable<Settings["homeMemberships"]["openai"]>;

// The settings write that keeps ChatGPT's Home membership the sidecar picked
// from the Codex homes (#826, ADR-0153 §5): only while ChatGPT is tracked and
// the file names none, so a choice is never overwritten. Built inside the
// write from the file as read then. The Headless client's `serve` writes it
// when the boot hears the pick (`onCodexHomeSeeded`); the Desktop renderer,
// whose sidecar entry has no such callback, from the rosters
// (`openaiHomeSeedOf`, #801). Either way the sidecar is already using it, so
// the settings watch sees no change and nothing rebuilds.
export function seedOpenaiHomePatch(
  settings: Pick<Settings, "homeMemberships" | "trackedProviders">,
  home: OpenaiHome,
): Pick<Settings, "homeMemberships"> | null {
  if (!settings.trackedProviders.includes(OPENAI_PROVIDER)) return null;
  if (homeMembershipOf(settings, OPENAI_PROVIDER) !== null) return null;
  return { homeMemberships: { ...settings.homeMemberships, openai: home } };
}

// ChatGPT's Home membership in force as the rosters report it (#801): GET
// /api/organizations' `openaiHome` (present only while ChatGPT is tracked,
// null before a Codex thread names a workspace), and the ChatGPT Account GET
// /api/accounts lists as Home in that workspace. null with no workspace, and
// null while no Account holds it as Home: the two answers are fetched apart,
// so an Account roster read before ChatGPT was tracked, or a moment before the
// pick, names none, and a seed with no Account would override the sidecar's
// own pick with one that admits no ChatGPT row (`resolveTrackedAccounts`).
export function openaiHomeSeedOf(
  roster: Pick<OrganizationsResponse, "openaiHome">,
  accounts: {
    accounts: readonly (Pick<AccountEntry, "provider" | "accountUuid" | "home"> & {
      memberships: readonly Pick<
        AccountEntry["memberships"][number],
        "organizationUuid" | "home"
      >[];
    })[];
  },
): OpenaiHome | null {
  const organizationUuid = roster.openaiHome ?? null;
  if (organizationUuid === null) return null;
  const holder = accounts.accounts.find(
    (a) =>
      a.provider === OPENAI_PROVIDER &&
      a.home &&
      a.memberships.some((m) => m.home && m.organizationUuid === organizationUuid),
  );
  if (holder === undefined) return null;
  return { organizationUuid, accountUuid: holder.accountUuid };
}
