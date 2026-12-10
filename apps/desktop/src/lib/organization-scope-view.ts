import type { OrganizationEntry, OrganizationLimits, WindowState } from "@maxprice/shared";

// The quota surfaces' view (ADR-0106 §10): whether the Organization whose
// limits Live reads has a weekly limit (the Week's fallback warning on Live's
// chart, ADR-0165),
// and the note a hidden selection shows. Pure, so their markup is testable
// without the query hooks. The Scope's head Organization
// (`useScope().quotaOrganization`) is the one they read under every Scope.

// "No limits": a Limits answer of `none` or `forbidden`, where the last read
// found no supported limit at all (including idle model-scoped caps), or could
// not read any. A transient `error`, or an Organization never read, still has
// limits to read. An idle Organization answers `windows` (#384).
export function isNoLimitsAnswer(
  answer: OrganizationLimits["answer"] | undefined,
): answer is "none" | "forbidden" {
  return answer === "none" || answer === "forbidden";
}

// The note a hidden selection shows (`ScopeView.hiddenSelection`): the saved
// Scope names Accounts or Memberships, which no control on a one-Account
// install can show, so the window reads the default Scope until a second
// Account is tracked. The file keeps it.
export const HIDDEN_SELECTION_NOTE =
  "A saved Account selection is not applied while only one Account is tracked. Showing the Home membership.";

// An Organization's Limits answer as the roster reports it: undefined for an
// unread entry, a uuid the roster lacks, or a roster not yet loaded. A string,
// so it keeps its value across the roster's per-read status churn and a memo
// keyed on it holds.
export function rosterLimitsAnswer(
  roster: ReadonlyArray<Pick<OrganizationEntry, "uuid" | "limits">> | undefined,
  uuid: string | undefined,
): OrganizationLimits["answer"] | undefined {
  if (uuid === undefined) return undefined;
  return roster?.find((entry) => entry.uuid === uuid)?.limits?.answer;
}

// One window's Window state as the roster reports it (#384): what the
// Organization's last successful poll said, kept across a failed read.
// undefined with no such poll (an unread entry, a Connect seed), a uuid the
// roster lacks or a roster not yet loaded. A string, so a memo keyed on it
// holds across the roster's per-read churn.
export function rosterWindowState(
  roster: ReadonlyArray<Pick<OrganizationEntry, "uuid" | "limits">> | undefined,
  uuid: string | undefined,
  window: "fiveHour" | "weekly",
): WindowState | undefined {
  if (uuid === undefined) return undefined;
  return roster?.find((entry) => entry.uuid === uuid)?.limits?.windowStates?.[window];
}

// Whether the Quota organization has no weekly limit to read, so the This
// week tile has no weekly reset to wait for (ADR-0106 §10, #384):
//   - `forbidden` reads nothing about its limits;
//   - otherwise an `absent` weekly Window state is no such limit (an
//     Enterprise organization's). The state is the last successful poll's, so
//     a transient `error` keeps it;
//   - an `active` or `idle` window is a limit (#384), and so is a window with
//     no state yet, a Connect-seeded `none` included, so the tile never drops
//     its warning before a poll.
// No Quota organization (no Home) has none to lack.
export function noWeeklyLimit(input: {
  quotaOrganization: string | undefined;
  answer: OrganizationLimits["answer"] | undefined;
  weekly: WindowState | undefined;
}): boolean {
  if (input.quotaOrganization === undefined) return false;
  return input.answer === "forbidden" || input.weekly === "absent";
}
