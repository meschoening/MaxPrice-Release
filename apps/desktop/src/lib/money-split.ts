import {
  type AccountEntry,
  type ScopeSetting,
  type Settings,
  type TrackedMembership,
} from "@maxprice/shared";
import {
  effectiveProviderChoice,
  providerScopeMemberships,
  scopeProviders,
  type ProviderChoice,
  type ProviderMembership,
} from "./provider-scope-view";

// Which way Live splits money between the Scope's Memberships (#613 §4, #637
// D6): the Today tile offers its Accounts half while there is a split
// (`today-split.ts`, ADR-0165 §2). The rule counts the Scope's known
// Memberships (`scopeMembershipSet`): "account" while they span two or more
// Accounts, "organization" while they are one Account's two or more, and none
// for one (the default Scope, the Home membership with its Unknown usage, is
// one).

export type SplitRule = "none" | "account" | "organization";

// The Memberships Live's split bars and limit area show, and their split
// (`useScopeMemberships`): the Scope's known Memberships while the Account
// filter shows (two or more tracked Accounts, `accountFilterVisible` over
// `/api/accounts`), else none. Both Providers' since #801, under the Provider
// switch's choice (`providerScopeMemberships`); Claude's alone are the shared
// rule's (`scopeMembershipSet`), which the tray readout's sidecar half reads
// too, so the tray, the Popout and Live switch together (#638). A single-Account user sees no split bars and one
// limit card, the head Membership's (ADR-0142 §2), under every Organization
// scope chip choice, All organizations included (#613 §8, ADR-0106 §9's #637
// note). Empty, with no split, until
// settings and `/api/accounts` answer.
export function liveScopeMemberships(
  accounts: readonly AccountEntry[] | undefined,
  settings: ScopeMembershipSettings | undefined,
  selection: ScopeSetting | null,
  choice: ProviderChoice = "all",
): { memberships: ProviderMembership[]; rule: SplitRule } {
  if (settings === undefined || accounts === undefined) {
    return { memberships: [], rule: "none" };
  }
  const memberships = providerScopeMemberships(
    accounts,
    settings,
    selection,
    effectiveProviderChoice(choice, scopeProviders(accounts)),
  );
  return { memberships, rule: splitRule(memberships) };
}

type ScopeMembershipSettings = Pick<
  Settings,
  "homeMemberships" | "trackedOrganizations" | "trackedAccounts"
> &
  Partial<Pick<Settings, "trackedProviders">>;

export function splitRule(
  memberships: readonly Pick<TrackedMembership, "accountKey">[],
): SplitRule {
  if (memberships.length < 2) return "none";
  return new Set(memberships.map((m) => m.accountKey)).size >= 2 ? "account" : "organization";
}
