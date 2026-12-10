import { isOpenaiPendingAccountKey, isPendingAccountKey } from "./accounts";
import { ANTHROPIC_PROVIDER, type Provider } from "./provider";
import { trackedAccountListFor } from "./organization-tracking";
import { homeMembershipOf, type Settings } from "./settings";

// Choosing the Home membership (ADR-0136 §5; #621's Home select, #639): the
// settings write that makes `organizationUuid` held by `accountUuid` the
// Anthropic Home membership.
//
// The Home membership's Account and Organization are always tracked: the
// sidecar resolves each tracked set as its list UNION the Home's
// (`resolveTrackedOrganizations`, `resolveTrackedAccounts`). So choosing a
// Membership tracks its Account and Organization by making them Home, and
// they leave the lists, which need not name them. The old Home's Account and
// Organization would fall out of both sets with it, so they join the lists
// and stay tracked: what `makeHomePatch` does for an Organization alone. A
// pick whose Organization or Account was excluded widens the sets by exactly
// that one entry (an additive change, ADR-0098 §5); nothing else moves.
//
// `trackedAccounts: null` is a file that predates Accounts (ADR-0136 §8): the
// sidecar excludes no Account until the host persists its seed, so the patch
// leaves it null rather than write a one-Account list over the upgrade set
// (`accountList`'s rule in organization-tracking.ts). Every other Provider's
// Home membership is kept.
//
// null with no Home membership yet: the sidecar then resolves no tracked set
// and excludes nothing, so writing a Home would narrow both sets to it plus the
// lists, an exclusion no confirm asked for (`makeHomePatch`'s rule). The Home
// comes from the first launch's seed instead (ADR-0136 §4). Also null when
// there is nothing to write (the pick already is Home) or the pick
// cannot be a Home membership: a Pending account's key never leaves this
// machine, and a Home membership is published (ADR-0136 §4's note), so its
// Account must be an account uuid. Built inside the settings write chain, like
// `trackPatch`.
//
// `provider` (#827): whose Home membership it moves, Anthropic's by default.
// ChatGPT's moves the same way within the same lists, which hold both
// Providers' ids, and leaves Claude's Home as it is. A ChatGPT Pending
// account, a Gateway credential's email (#843), is refused as Claude's is.
export function homeMembershipPatch(
  settings: Pick<
    Settings,
    "homeMemberships" | "trackedOrganizations" | "trackedAccounts" | "claudeAccountsPending"
  >,
  organizationUuid: string,
  accountUuid: string,
  provider: Provider = ANTHROPIC_PROVIDER,
):
  | (Pick<Settings, "homeMemberships" | "trackedOrganizations" | "trackedAccounts"> & {
      claudeAccountsPending?: true;
    })
  | null {
  if (
    organizationUuid === "" ||
    accountUuid === "" ||
    isPendingAccountKey(accountUuid) ||
    isOpenaiPendingAccountKey(accountUuid)
  ) {
    return null;
  }
  const old = homeMembershipOf(settings, provider);
  if (old === null) return null;
  if (old.organizationUuid === organizationUuid && old.accountUuid === accountUuid) return null;

  const organizations = new Set(settings.trackedOrganizations);
  organizations.add(old.organizationUuid);
  organizations.delete(organizationUuid);

  // The list this Provider's edits build on; with none (Claude's seed still
  // to come), the list stands as it is, whatever ChatGPT's edits put in it.
  const list = trackedAccountListFor(settings, provider);
  let trackedAccounts = settings.trackedAccounts;
  if (list !== null) {
    const accounts = new Set(list);
    if (old.accountUuid !== null) accounts.add(old.accountUuid);
    accounts.delete(accountUuid);
    trackedAccounts = [...accounts];
  }

  return {
    homeMemberships: {
      ...settings.homeMemberships,
      [provider]: { organizationUuid, accountUuid },
    },
    trackedOrganizations: [...organizations],
    trackedAccounts,
    // ChatGPT's move that starts the list leaves Claude's seed to come (#827).
    ...(settings.trackedAccounts === null && trackedAccounts !== null
      ? { claudeAccountsPending: true as const }
      : {}),
  };
}
