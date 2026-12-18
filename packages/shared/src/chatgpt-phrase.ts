import type {
  ChatgptConnection,
  ChatgptCredits,
  ChatgptLiveReading,
  ChatgptWindowLength,
  CodexHomeFact,
} from "./chatgpt-limits";
import {
  chatgptMostUsedPct,
  chatgptReadTimeShows,
  chatgptShownReading,
  chatgptWindowReset,
} from "./chatgpt-reading";
import { accountLabel } from "./accounts";
import { formatRemainingLong } from "./figure-format";
import { byCodeUnit, LIMIT_STATE_WORDS } from "./membership-rank";
import { formatRelativeTime } from "./relative-time";
import { formatWallClock, type TimeDisplay } from "./time-format";
import type { MembershipReadability, UsageWindow } from "./usage-limits";

// The one phrase for a ChatGPT Membership's limits (ADR-0154 §7, #829), which
// `maxprice live`'s Limits list, `maxprice status`'s lines and
// `maxprice-hub status`'s Membership lines (#831) print: the shown windows
// (`chatgptShownReading`, the plan's own) by length, then the balance,
// joined by ` · `. No extra bucket's window and no Credit limit is said
// (ADR-0173).
//
//   weekly 41% (resets in 3d 4h) · 1,250 credits
//   credits only · 8,400 credits
//
// Each window wears its reset as Claude's do on a Limits line: the 5-hour
// one at its wall-clock time, a longer one by the time left. An item read
// more than 15 minutes ago also wears its read time (`read 40m ago`), and a
// window whose reset has passed with no newer reading reads as reset, never
// 0% (ADR-0152 §4). Nothing is ever marked stale.

export type ChatgptPhraseOptions = {
  now: number;
  display: TimeDisplay;
  // A percent as the surface prints it, `41%` by default; a terminal paints
  // it by its tone.
  pct?: (pct: number) => string;
};

// The phrase of a Membership with no reading yet.
export const CHATGPT_NO_READING = "no reading yet";

// A shown window's name (ADR-0152 §3): its length's word. A shown window is
// the plan's own, so no bucket's name is ever part of it (ADR-0173).
const LENGTH_WORDS: Readonly<Record<ChatgptWindowLength, string>> = {
  "five-hour": "5-hour",
  daily: "daily",
  weekly: "weekly",
  "thirty-day": "30-day",
  yearly: "yearly",
};

export function chatgptWindowLabel(length: ChatgptWindowLength): string {
  return LENGTH_WORDS[length];
}

// A shown balance in whole credits, rounded down so it never overstates
// (ADR-0154 §1): `1,250 credits`, `unlimited credits`. A balance ChatGPT sent
// as nothing a number reads (none, or not a decimal) reads `credits available`,
// as Codex words it.
export function chatgptCreditsText(credits: Pick<ChatgptCredits, "balance" | "unlimited">): string {
  if (credits.unlimited) return "unlimited credits";
  const whole = credits.balance === null ? null : floorDecimal(credits.balance);
  if (whole === null) return "credits available";
  const magnitude = whole < 0n ? -whole : whole;
  return `${whole.toLocaleString("en-US")} ${magnitude === 1n ? "credit" : "credits"}`;
}

// A decimal string's floor, exactly, or null when it is not one.
function floorDecimal(value: string): bigint | null {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(value.trim());
  if (match === null || ((match[2] ?? "") === "" && (match[3] ?? "") === "")) return null;
  const [, sign, int = "", fraction = ""] = match;
  const whole = BigInt(int === "" ? "0" : int);
  if (sign !== "-") return whole;
  return /[1-9]/.test(fraction) ? -whole - 1n : -whole;
}

// The time words of one window: its reset, and its read time once that
// shows.
function windowPart(
  label: string,
  window: UsageWindow & { readAt: string },
  fiveHour: boolean,
  options: ChatgptPhraseOptions,
): string {
  const { now, display } = options;
  if (chatgptWindowReset(window, now)) {
    // Read before its reset: nothing has been read of it since. Read after
    // it (a reading that still reported the old window), its read time
    // shows as any item's does.
    const since =
      window.readAt < window.resetAt
        ? ", no reading since"
        : chatgptReadTimeShows(window.readAt, now)
          ? `, read ${formatRelativeTime(window.readAt, now)}`
          : "";
    return `${label} — (reset ${formatRelativeTime(window.resetAt, now)}${since})`;
  }
  const resetMs = Date.parse(window.resetAt);
  const words = [
    fiveHour
      ? `resets ${formatWallClock(resetMs, display)}`
      : `resets in ${formatRemainingLong(resetMs - now)}`,
  ];
  if (chatgptReadTimeShows(window.readAt, now)) {
    words.push(`read ${formatRelativeTime(window.readAt, now)}`);
  }
  const pct = (options.pct ?? ((p: number) => `${p}%`))(Math.round(window.utilizationPct));
  return `${label} ${pct} (${words.join(", ")})`;
}

export function chatgptLimitsPhrase(
  reading: ChatgptLiveReading | null,
  options: ChatgptPhraseOptions,
): string {
  return chatgptLimitsItems(reading, options).join(" · ");
}

// The phrase's items, which it joins by ` · `: the hub console lists them one
// per line, on demand, under a workspace's one figure (#873).
export function chatgptLimitsItems(
  reading: ChatgptLiveReading | null,
  options: ChatgptPhraseOptions,
): string[] {
  if (reading === null) return [CHATGPT_NO_READING];
  const shown = chatgptShownReading(reading);
  const items = shown.windows.map((w) =>
    windowPart(chatgptWindowLabel(w.length), w, w.length === "five-hour", options),
  );
  const balance = shown.credits;
  const credits =
    balance === undefined
      ? null
      : chatgptReadTimeShows(balance.readAt, options.now)
        ? `${chatgptCreditsText(balance)} (read ${formatRelativeTime(balance.readAt, options.now)})`
        : chatgptCreditsText(balance);
  if (items.length === 0) {
    return credits === null ? [LIMIT_STATE_WORDS["no-limits"]] : ["credits only", credits];
  }
  return credits === null ? items : [...items, credits];
}

// What an Account's surfaces say while a Keychain home standing for it waits
// on Codex (#893, ADR-0175 §4): its row, the top bar and a terminal line.
export const CODEX_NOT_ANSWERED = "Codex has not answered";

// What a terminal line ends with for an Account a signed-out Keychain home
// stands for (ADR-0175 §4): MaxPrice cannot tell a Deny from a sign-out.
export const CODEX_KEYCHAIN_SIGNED_OUT = "Codex signed out, or its keychain prompt was denied";

// What a ChatGPT Membership's line says after its phrase of its Account's
// login (ADR-0152 §6, #830): a Codex home signed out (or expired, or an
// API-key login), no `codex` to read with, or, its Account connected, no
// home with this workspace selected (an Unreadable membership). Null while
// it reads, and for an Account known from its logs alone. `maxprice`'s
// lines and `maxprice-hub status`'s say the same (#831). `fact` is what this
// machine's Keychain homes add (`codexHomeFact`, ADR-0175 §4): a Hub, which
// has none, passes none.
export function chatgptLoginWords(
  connection: ChatgptConnection | null,
  readability: MembershipReadability | null,
  fact: CodexHomeFact | null = null,
): string | null {
  if (fact === "waiting") return CODEX_NOT_ANSWERED;
  switch (connection) {
    case "signed-out":
      return fact === "keychain" ? CODEX_KEYCHAIN_SIGNED_OUT : "Codex signed out";
    case "no-codex":
      return "no codex to read limits with";
    case "connected":
      return readability === "unreadable"
        ? "unreadable: no Codex home has this workspace selected"
        : null;
    case null:
      return null;
  }
}

// The word every ChatGPT Membership's line is named by.
export const CHATGPT_ROW_LABEL = "ChatGPT";

// A ChatGPT Membership's name on a terminal line (#829, #831): one Membership
// among those listed is `ChatGPT`; several, `ChatGPT · <workspace>`, with the
// Account after it while they span Accounts, as Claude's Memberships are
// named. `workspaceLabel` names a workspace by the surface's labels, and
// `accountName` an Account where the surface knows a name for it: the email
// a client's daemon read (#801, ADR-0169 §5); else, as on a Hub, `Account
// <first 8>`.
export function chatgptMembershipName(
  membership: { accountUuid: string; organizationUuid: string },
  all: readonly { accountUuid: string }[],
  workspaceLabel: (organizationUuid: string) => string,
  accountName: (accountUuid: string) => string | undefined = () => undefined,
): string {
  if (all.length === 1) return CHATGPT_ROW_LABEL;
  const accounts = new Set(all.map((m) => m.accountUuid));
  const name = (id: string): string => accountName(id) ?? accountLabel(id, null);
  const account = accounts.size > 1 ? ` · ${name(membership.accountUuid)}` : "";
  return `${CHATGPT_ROW_LABEL} · ${workspaceLabel(membership.organizationUuid)}${account}`;
}

// A ChatGPT workspace's name when no label or plan word names it: its first
// 8 (`resolveWorkspaceLabel`, ADR-0169 §2), and a Hub's name for every
// unrenamed workspace, since a Hub is told no plan.
export function chatgptWorkspaceFallback(organizationUuid: string): string {
  return `Workspace ${organizationUuid.slice(0, 8)}`;
}

// The order every terminal lists ChatGPT Memberships in (#829, #831): most
// used first (`chatgptMostUsedPct`: a window whose reset has passed counts for
// nothing), then by name, then by Account and workspace. A new array.
export function orderChatgptMemberships<
  T extends { accountUuid: string; organizationUuid: string; reading: ChatgptLiveReading | null },
>(rows: readonly T[], nameOf: (row: T) => string, now: number): T[] {
  const peak = (row: T): number => chatgptMostUsedPct(row.reading, now) ?? Number.NEGATIVE_INFINITY;
  return [...rows].sort(
    (a, b) =>
      (peak(b) === peak(a) ? 0 : peak(b) > peak(a) ? 1 : -1) ||
      byCodeUnit(nameOf(a), nameOf(b)) ||
      byCodeUnit(
        `${a.accountUuid}/${a.organizationUuid}`,
        `${b.accountUuid}/${b.organizationUuid}`,
      ),
  );
}
