import {
  type AccountEntry,
  chatgptMembershipName,
  chatgptWorkspaceFallback,
  displayOrganizationLabels,
  orderChatgptMemberships,
  type ChatgptMembershipStatus,
  chatgptLimitsPhrase,
  chatgptLoginWords,
  codexHomeFact,
  type CodexHomeFact,
  type CodexKeychainStatus,
  type OrganizationEntry,
  type TimeDisplay,
} from "@maxprice/shared";
import { tonedPct } from "./membership-limits";
import type { Style } from "./style";

// The Tracked ChatGPT Memberships as `live`'s Limits list and `status`'s
// lines name them (#829, ADR-0154 §7): one row each, off the status's
// `chatgpt` entries, printed with the one phrase (`chatgptLimitsPhrase`).
// They follow Claude's rows, most used first (`chatgptMostUsedPct`: a window
// whose reset has passed counts for nothing), then by name. One Membership
// is named by the shared rule (`chatgptMembershipName`).

// `fact`: what this machine's Keychain homes add to the row's Account
// (`codexHomeFact`, #893, ADR-0175 §4).
export type ChatgptRow = ChatgptMembershipStatus & { label: string; fact: CodexHomeFact | null };

// A workspace's label: the roster's when it lists the workspace, first-8
// suffixed where another workspace shows the same (`displayOrganizationLabels`,
// judged within its Provider; ADR-0169 §2, §6), else its first 8, as an
// Organization the roster has not listed reads.
function workspaceLabel(labels: ReadonlyMap<string, string>, uuid: string): string {
  return labels.get(uuid) ?? chatgptWorkspaceFallback(uuid);
}

// `accounts`, GET /api/accounts' entries where read: an Account is named by
// its label there, the email its daemon read (#801, ADR-0169 §5), else
// `Account <first 8>`. `keychain`: the status's `codexKeychain` (#893).
export function chatgptRows(
  memberships: readonly ChatgptMembershipStatus[] | undefined,
  roster: readonly OrganizationEntry[],
  now: number,
  accounts: readonly Pick<AccountEntry, "key" | "label">[] = [],
  keychain?: CodexKeychainStatus,
): ChatgptRow[] {
  const all = memberships ?? [];
  const accountNames = new Map(accounts.map((a) => [a.key, a.label]));
  const labels = displayOrganizationLabels(roster);
  const rows = all.map((m) => ({
    ...m,
    label: chatgptMembershipName(
      m,
      all,
      (uuid) => workspaceLabel(labels, uuid),
      (account) => accountNames.get(account),
    ),
    fact: codexHomeFact(m.accountUuid, m.connection, keychain),
  }));
  return orderChatgptMemberships(rows, (row) => row.label, now);
}

// A row's login state (#830, ADR-0152 §6), said after its phrase: its
// Account's Codex home signed out (or expired, or an API-key login), no
// `codex` to read with, or, its Account connected, no home with this
// workspace selected (an Unreadable membership). Null while it reads, and for
// an Account known from its logs alone. `remedy` is the command that fixes
// it, run on this machine. #893 (ADR-0175 §4): a home standing for it waiting
// on Codex says so, with `codex-binary`; signed out through a Keychain home,
// it says a Deny may be why, and still names `codex login`.
export function chatgptRowState(
  row: Pick<ChatgptRow, "connection" | "readability"> & { fact?: CodexHomeFact | null },
): { words: string; remedy?: string } | null {
  const words = chatgptLoginWords(row.connection, row.readability, row.fact ?? null);
  if (words === null) return null;
  if (row.fact === "waiting") return { words, remedy: CODEX_BINARY_REMEDY };
  switch (row.connection) {
    case "signed-out":
      return { words, remedy: "codex login" };
    case "no-codex":
      return { words, remedy: CODEX_BINARY_REMEDY };
    default:
      return { words };
  }
}

// The command that sets the `codex` the daemon starts.
export const CODEX_BINARY_REMEDY = "maxprice settings set codex-binary <path>";

// A row's phrase, its percents painted by their tone where `toned`, then its
// login state.
export function chatgptRowPhrase(
  row: ChatgptRow,
  options: { now: number; display: TimeDisplay; style: Style; toned: boolean },
): string {
  const { now, display, style, toned } = options;
  const phrase = chatgptLimitsPhrase(row.reading, {
    now,
    display,
    pct: (pct) => tonedPct(pct, toned, style),
  });
  const state = chatgptRowState(row);
  return state === null ? phrase : `${phrase} · ${state.words}`;
}
