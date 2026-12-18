import type { AccountEntry } from "./accounts";
import { SCOPE_ALL } from "./scope";
import type { ScopeSetting } from "./settings";

// The Desktop client's default Scope (ADR-0172): all accounts, every tracked
// Membership and the usage whose Account is not known, both axes `all`. A
// persisted `null` reads as it, so the Desktop opens on everything and a
// filter only ever narrows. The wire's default (no Scope params) is still
// the Home membership. The Headless client never reads this (ADR-0122 §4),
// but its reports default to the same Scope, as `--account all --org all`
// (ADR-0172 §3).
export const DEFAULT_SCOPE: ScopeSetting = {
  account: [SCOPE_ALL],
  organization: [SCOPE_ALL],
};

// The persisted Scope as the visible controls can show it (#637; ADR-0106's
// #637 parent-decision note: "a saved Account or Membership Scope the visible
// controls cannot show is not applied, and the UI says so"). One rule for
// every reader of `Settings.scope`: the main window and the popout
// (`useScope`), the tray readout (`/api/readout`, whose Scope tokens the
// shell reads off settings.json) and the status's usage connection
// (boot.ts's `statusHeadOrganization` input). Each counts the same thing:
// the tracked entries of the Account roster, GET /api/accounts
// (`accountFilterVisible`).
//
// While fewer than two Accounts are tracked the Account filter is hidden
// (`accountFilterVisible`): Filters' Accounts list shows only in its
// one-Account form, listing the Organizations of an Account in several. That
// form is the only control that writes `scope` (ADR-0162 §4, once the
// topbar's Organization scope chip), and it names the Organization axis
// alone. So only the default Scope (null, all accounts: `DEFAULT_SCOPE`), an
// Organization-axis Scope and one that leaves nothing out (`selectsAll`)
// apply; any other persisted Scope (one written while two Accounts were
// tracked, or a hand-edited file) reads as the default. The file is never
// rewritten by this rule.

// Whether a persisted Scope names the Organization axis alone: what a
// released file's `organizationScope` reads as, and what Filters' one-Account
// Accounts list writes. The one non-default Scope a hidden Account
// filter still applies.
export function isOrganizationAxisScope(scope: ScopeSetting | null): boolean {
  return (
    scope !== null &&
    scope.membership === undefined &&
    scope.account === undefined &&
    scope.organization !== undefined
  );
}

// The Account filter shows once the install tracks two or more Accounts
// (#613 §3, #620), counted over the Account roster (GET /api/accounts) by its
// `tracked` flags. A Pending account counts, as the menu lists it.
export function accountFilterVisible(accounts: readonly Pick<AccountEntry, "tracked">[]): boolean {
  return accounts.filter((account) => account.tracked).length >= 2;
}

// Whether the persisted Scope applies as written: the Account filter shows,
// or the roster is not known yet (`undefined`), when it is honoured, so a
// several-Account install does not read every report twice at boot.
export function persistedScopeShown(
  accounts: readonly Pick<AccountEntry, "tracked">[] | undefined,
): boolean {
  return accounts === undefined || accountFilterVisible(accounts);
}

// Whether a Scope leaves nothing out: every axis it names is `all` (all
// accounts, or a one-Account install's All organizations). Read from the
// Scope's form alone, so it holds whatever the Providers and tracked sets, and
// a Membership list never is, however much it names (#635). The default
// (null) is all accounts (ADR-0172). Filters counts the Accounts filter as
// set unless this holds (ADR-0162 §4's 2026-12-10 note).
export function selectsAll(scope: ScopeSetting | null): boolean {
  if (scope === null) return true;
  if (scope.membership !== undefined) return false;
  const { account, organization } = scope;
  if (account === undefined && organization === undefined) return false;
  return (
    (account === undefined || account.includes(SCOPE_ALL)) &&
    (organization === undefined || organization.includes(SCOPE_ALL))
  );
}

// The Scope a reader applies: the persisted one when `shown`
// (`persistedScopeShown`), else only an Organization-axis Scope or one that
// leaves nothing out, which the hidden filter has nothing to hide of; the
// default (null) and any other is `DEFAULT_SCOPE`. Never null.
export function effectiveScope(scope: ScopeSetting | null, shown: boolean): ScopeSetting {
  if (scope === null) return DEFAULT_SCOPE;
  if (shown || isOrganizationAxisScope(scope) || selectsAll(scope)) return scope;
  return DEFAULT_SCOPE;
}
