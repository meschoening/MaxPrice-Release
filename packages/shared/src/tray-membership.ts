import { ACCOUNT_NOT_KNOWN, accountLabel, type AccountEntry } from "./accounts";
import type { ChatgptLiveReading, ChatgptMembershipStatus, ChatgptWindow } from "./chatgpt-limits";
import { chatgptCreditsText, chatgptWindowLabel } from "./chatgpt-phrase";
import { chatgptWindowReset, compareChatgptWindows } from "./chatgpt-reading";
import {
  byCodeUnit,
  mostUsedWindow,
  type LiveWindowKind,
  type RankableMembership,
} from "./membership-rank";
import {
  membershipNameText,
  scopeMembershipName,
  spansAccounts,
  type ScopeMembershipReading,
} from "./membership-readout";
import { organizationLabel } from "./organizations";
import { ANTHROPIC_PROVIDER, nameAcrossProviders, OPENAI_PROVIDER } from "./provider";
import { requestScope, type OpenaiScopeState, type ScopeTokens } from "./provider-scope";
import type { ReadoutMostUsed } from "./readout";
import { formatMembershipToken, scopeStateOf, type ResolvedScope } from "./scope";
import { homeMembershipOf, type Settings } from "./settings";
import { membershipReadability } from "./usage-limits";

// The tray over both Providers (#801, ADR-0168 §7): the Readout, the macOS
// menu-bar title, the Windows tooltip and the Popout read ChatGPT's
// Memberships beside Claude's, by Map 6's rules. Pure, so the sidecar's
// `/api/readout` and the Popout's view read one rule each:
//
// - One ordering, most used first, whichever Provider's (`rankTray`): the
//   highest percent of any live window, a ChatGPT Credit limit among them
//   (ADR-0154 §3), then by label, then by key.
// - Only a Membership that may drive the one number drives it
//   (`trayDrives`): a Claude Readable membership with a window in flight, as
//   before; a ChatGPT Membership with a window in flight that is not
//   Unreadable. No ChatGPT reading is stale (ADR-0152 §4), so a signed-out
//   Codex's or a logs-only Account's reading drives it, while a credits-only
//   Membership, a window whose reset passed with no reading since and an
//   Unreadable one, whose Popout row shows no percent, drive nothing.
// - A window's kind is what the title tags (`trayWindowOf`): the 5-hour
//   one none, a Credit limit `credit`, every other `wk` (ADR-0168 §7).
//
// While the Scope holds no ChatGPT Membership nothing here is read: a
// Claude-only install's tray is built as it was, byte for byte.

// --- The Scope's ChatGPT Memberships -----------------------------------------

// OpenAI's half of the Scope state off settings.json, as the sidecar builds it
// (`codex-boot.ts`'s `scopeSets`): null while ChatGPT is not tracked or has no
// Home membership, when no ChatGPT Membership is in any Scope.
export function trayOpenaiScopeState(
  settings: Pick<
    Settings,
    "homeMemberships" | "trackedOrganizations" | "trackedAccounts" | "trackedProviders"
  >,
): OpenaiScopeState | null {
  if (!settings.trackedProviders.includes(OPENAI_PROVIDER)) return null;
  const home = homeMembershipOf(settings, OPENAI_PROVIDER);
  if (home === null) return null;
  const organizations = new Set<string>([home.organizationUuid]);
  for (const uuid of settings.trackedOrganizations) if (uuid !== "") organizations.add(uuid);
  const accounts = new Set<string>();
  if (home.accountUuid !== null) accounts.add(home.accountUuid);
  for (const key of settings.trackedAccounts ?? []) if (key !== "") accounts.add(key);
  return { home, trackedOrganizations: organizations, trackedAccounts: accounts };
}

// The Popout's Scope over both Providers, as the sidecar resolves the
// readout's tokens (`requestScope`).
export function trayResolvedScope(
  tokens: ScopeTokens,
  settings: Parameters<typeof trayOpenaiScopeState>[0],
): ResolvedScope {
  return requestScope(tokens, {
    ...scopeStateOf(settings),
    openai: trayOpenaiScopeState(settings),
  });
}

// Whether a resolved Scope holds a ChatGPT Membership, as the store matches a
// Codex row: by OpenAI's own share of the axes (`ResolvedScope.openai`)
// whenever the Scope carries one, null holding none; else by its Membership
// tokens when it is named by them. Claude's `memberships` beside an OpenAI
// share is Claude's alone: a Scope whose axes name only ChatGPT's resolves
// Claude's to no Membership (`memberships: []`) and still holds ChatGPT's
// (#801).
export function trayScopeHoldsChatgpt(
  scope: ResolvedScope,
  organizationUuid: string,
  accountUuid: string,
): boolean {
  const share = scope.openai;
  if (share === undefined) {
    if (scope.memberships === undefined) return false;
    return scope.memberships.includes(formatMembershipToken(organizationUuid, accountUuid));
  }
  if (share === null) return false;
  if (share.organizations.length > 0 && !share.organizations.includes(organizationUuid)) {
    return false;
  }
  return share.accounts.length === 0 || share.accounts.includes(accountUuid);
}

// Whether the Claude half of a resolved Scope holds a Membership of
// `organizationUuid`: the one-Account head the tray reads (`scopeHead`)
// joins ChatGPT's only while the Scope holds Claude's share at all.
export function trayScopeHoldsClaudeOrganization(
  scope: ResolvedScope,
  organizationUuid: string,
): boolean {
  if (scope.memberships !== undefined) {
    return scope.memberships.some((token) => token.startsWith(`${organizationUuid}~`));
  }
  return scope.organizations.length === 0 || scope.organizations.includes(organizationUuid);
}

// --- A Membership as the tray reads it ---------------------------------------

export type ClaudeTrayMembership = ScopeMembershipReading & { provider: typeof ANTHROPIC_PROVIDER };

// One Tracked ChatGPT Membership the Scope holds, named as Claude's are: its
// workspace's label, and its Account's (its email where read, ADR-0169 §4)
// while the ChatGPT Memberships shown span Accounts.
export type ChatgptTrayMembership = Pick<
  ScopeMembershipReading,
  "key" | "token" | "name" | "label" | "organizationLabel" | "accountLabel"
> & {
  provider: typeof OPENAI_PROVIDER;
  organizationUuid: string;
  accountKey: string;
  home: boolean;
  status: ChatgptMembershipStatus;
};

export type TrayMembership = ClaudeTrayMembership | ChatgptTrayMembership;

export function claudeTrayMembership(m: ScopeMembershipReading): ClaudeTrayMembership {
  return { ...m, provider: ANTHROPIC_PROVIDER };
}

// The one-Account Claude head (`/api/usage/current`'s Organization) as a
// Membership of the tray's set, beside ChatGPT's: its Organization's label,
// its Account's connection, Limits answer and reading.
export function claudeHeadTrayMembership(head: {
  organizationUuid: string;
  accountKey: string | null;
  label: string;
  connection: RankableMembership["connection"];
  limits: RankableMembership["limits"];
  reading: RankableMembership["reading"];
}): ClaudeTrayMembership {
  const token = formatMembershipToken(head.organizationUuid, head.accountKey);
  return {
    provider: ANTHROPIC_PROVIDER,
    key: token,
    token,
    organizationUuid: head.organizationUuid,
    accountKey: head.accountKey ?? "",
    home: true,
    name: { organization: head.label, account: null },
    label: head.label,
    organizationLabel: head.label,
    accountLabel: ACCOUNT_NOT_KNOWN,
    connection: head.connection,
    limits: head.limits,
    reading: head.reading,
    lastReadAt: null,
  };
}

// The tray's set while the Scope holds a ChatGPT Membership: Claude's half,
// while Anthropic is tracked, as the tray reads it without ChatGPT (the
// multi-Membership set's readings while it holds any, else the one-Account
// head while the Scope holds it), then ChatGPT's. Null while the Scope holds
// no ChatGPT Membership: the tray is then built as before. The sidecar's
// `/api/readout` and the Popout read this one rule, so the window the shell
// sizes is the one the Popout draws.
export function trayMemberships(input: {
  chatgpt: readonly ChatgptTrayMembership[];
  claudeTracked: boolean;
  // Claude's multi-Membership set's readings; empty with none.
  claudeSet: readonly ScopeMembershipReading[];
  // The one-Account head, null with none or while the Scope leaves it out.
  claudeHead: Parameters<typeof claudeHeadTrayMembership>[0] | null;
}): TrayMembership[] | null {
  if (input.chatgpt.length === 0) return null;
  const claude: TrayMembership[] = !input.claudeTracked
    ? []
    : input.claudeSet.length > 0
      ? input.claudeSet.map(claudeTrayMembership)
      : input.claudeHead === null
        ? []
        : [claudeHeadTrayMembership(input.claudeHead)];
  return [...claude, ...input.chatgpt];
}

// The status's ChatGPT Memberships the Scope holds (`inScope`), named by the
// roster's labels: the workspace's display label, the Account's from
// `/api/accounts` (its email where this machine read it), else `Account
// <first 8>`.
export function chatgptTrayMemberships(
  statuses: readonly ChatgptMembershipStatus[],
  accounts: readonly Pick<AccountEntry, "key" | "label">[],
  organizationLabels: ReadonlyMap<string, string>,
  inScope: (status: ChatgptMembershipStatus) => boolean,
): ChatgptTrayMembership[] {
  const held = statuses.filter(inScope);
  const across = spansAccounts(held.map((s) => ({ accountKey: s.accountUuid })));
  const labelOf = new Map(accounts.map((a) => [a.key, a.label]));
  return held.map((status) => {
    const token = formatMembershipToken(status.organizationUuid, status.accountUuid);
    const orgLabel = organizationLabel(organizationLabels, status.organizationUuid);
    const acctLabel = labelOf.get(status.accountUuid) ?? accountLabel(status.accountUuid, null);
    const name = scopeMembershipName(orgLabel, acctLabel, across);
    return {
      provider: OPENAI_PROVIDER,
      key: `${OPENAI_PROVIDER}:${token}`,
      token,
      organizationUuid: status.organizationUuid,
      accountKey: status.accountUuid,
      home: status.home,
      name,
      label: membershipNameText(name),
      organizationLabel: orgLabel,
      accountLabel: acctLabel,
      status,
    };
  });
}

// --- Windows -----------------------------------------------------------------

// A window's kind on the tray (`READOUT_WINDOW_KINDS`): Claude's three, a
// Credit limit, and every other ChatGPT window.
export type TrayWindowKind = LiveWindowKind | "credit" | "named";

// One window of a tray Membership.
export type TrayWindow = {
  kind: TrayWindowKind;
  // A Model-scoped weekly window's model ("Fable").
  model: string | null;
  // A ChatGPT window's words where its kind's alone would not say them
  // (`30-day`, `Astra weekly`, `Astra 5-hour`); null otherwise.
  name: string | null;
  // Its key among its Membership's windows.
  key: string;
  // The percent used, unrounded; null once its reset has passed with no
  // reading since (ADR-0152 §4).
  pct: number | null;
  resetAtMs: number;
  // When it was read; null for Claude's, which carry no read time.
  readAt: string | null;
};

// A ChatGPT window's kind and name (ADR-0168 §7): the 5-hour length the
// 5-hour kind, the weekly length the weekly kind, each named only beside an
// extra bucket's name; any other length or a bucket alone `named`.
function chatgptKind(w: Pick<ChatgptWindow, "bucket" | "length">): {
  kind: TrayWindowKind;
  name: string | null;
} {
  const label = chatgptWindowLabel(w);
  if (w.length === "five-hour") {
    return { kind: "fiveHour", name: w.bucket === undefined ? null : label };
  }
  if (w.length === "weekly") return { kind: "weekly", name: w.bucket === undefined ? null : label };
  return { kind: "named", name: label };
}

// A ChatGPT Membership's windows, in the order the terminals list them, the
// Credit limit last. A window whose reset has passed holds no percent.
export function chatgptTrayWindows(m: ChatgptTrayMembership, nowMs: number): TrayWindow[] {
  return chatgptReadingWindows(m.status.reading, nowMs);
}

// The same from a reading alone, which is what the hub console holds of a
// Hub's ChatGPT Membership (`chatgptTopWindow`, #873).
export function chatgptReadingWindows(
  reading: ChatgptLiveReading | null,
  nowMs: number,
): TrayWindow[] {
  if (reading === null) return [];
  const out: TrayWindow[] = [...reading.windows].sort(compareChatgptWindows).map((w) => {
    const { kind, name } = chatgptKind(w);
    return {
      kind,
      model: null,
      name,
      key: `${w.bucket ?? ""}/${w.length ?? ""}`,
      pct: chatgptWindowReset(w, nowMs) ? null : w.utilizationPct,
      resetAtMs: Date.parse(w.resetAt),
      readAt: w.readAt,
    };
  });
  const credit = reading.creditLimit;
  if (credit !== undefined) {
    out.push({
      kind: "credit",
      model: null,
      name: null,
      key: "credit",
      pct: chatgptWindowReset(credit, nowMs) ? null : credit.utilizationPct,
      resetAtMs: Date.parse(credit.resetAt),
      readAt: credit.readAt,
    });
  }
  return out;
}

// A Membership's most used live window, either Provider's: Claude's by
// `mostUsedWindow`, ChatGPT's the highest of its windows in flight, the
// first in order on a tie, as Claude's keeps its first.
export function trayTopWindow(m: TrayMembership, nowMs: number): TrayWindow | null {
  if (m.provider === ANTHROPIC_PROVIDER) {
    const top = mostUsedWindow(m.reading, nowMs);
    if (top === null) return null;
    const window = m.reading?.[top.kind];
    return {
      kind: top.kind,
      model: top.kind === "weeklyModel" ? (m.reading?.weeklyModel?.model ?? null) : null,
      name: null,
      key: top.kind,
      pct: top.utilizationPct,
      resetAtMs: window == null ? Number.NaN : Date.parse(window.resetAt),
      readAt: null,
    };
  }
  return chatgptTopWindow(m.status.reading, nowMs);
}

// A ChatGPT reading's most used window in flight, the first in order on a
// tie; null with none.
export function chatgptTopWindow(
  reading: ChatgptLiveReading | null,
  nowMs: number,
): TrayWindow | null {
  let best: TrayWindow | null = null;
  for (const w of chatgptReadingWindows(reading, nowMs)) {
    if (w.pct === null) continue;
    if (best === null || w.pct > best.pct!) best = w;
  }
  return best;
}

// The tag a window wears beside its percent (ADR-0168 §7): none for a
// 5-hour window, `credit` for a Credit limit, `wk` for every other.
export function trayWindowTag(kind: TrayWindowKind): "wk" | "credit" | null {
  if (kind === "fiveHour") return null;
  return kind === "credit" ? "credit" : "wk";
}

// A window's name on a row of the one-Membership ChatGPT Popout and its
// head: `5-hour`, `Weekly`, `Astra weekly`, `30-day`, `Credit limit`.
export function chatgptTrayWindowName(w: Pick<TrayWindow, "kind" | "name">): string {
  if (w.kind === "credit") return "Credit limit";
  const words = w.name ?? (w.kind === "fiveHour" ? "5-hour" : "weekly");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// A shown balance as the Popout's Credits line's figure, in whole credits:
// `1,250`, `Unlimited`, or `Available` where ChatGPT sent no number
// (`chatgptCreditsText`'s words, less the noun).
export function chatgptCreditsFigure(credits: Parameters<typeof chatgptCreditsText>[0]): string {
  const text = chatgptCreditsText(credits);
  if (credits.unlimited) return "Unlimited";
  if (text === "credits available") return "Available";
  return text.replace(/ credits?$/, "");
}

// --- Ranking and the one number ----------------------------------------------

// Whether a Membership ranks among the first group of the most used order:
// Claude's rule (a Readable membership, or a dead key's readable last
// answer), and every ChatGPT Membership that is not Unreadable, since no
// ChatGPT reading is stale.
function trayRanked(m: TrayMembership): boolean {
  if (m.provider === OPENAI_PROVIDER) return m.status.readability !== "unreadable";
  if (membershipReadability(m.connection, m.limits) === "readable") return true;
  return m.connection === "expired" && (m.limits === "windows" || m.limits === "none");
}

// Whether a Membership may drive the one number (the Readout's and the
// Popout head's): a window in flight, and a Readable Claude membership or a
// ChatGPT one that is not Unreadable.
export function trayDrives(m: TrayMembership, nowMs: number): boolean {
  if (trayTopWindow(m, nowMs) === null) return false;
  if (m.provider === OPENAI_PROVIDER) return m.status.readability !== "unreadable";
  return membershipReadability(m.connection, m.limits) === "readable";
}

// Most used first, either Provider's: `rankMemberships`' order over both.
export function rankTray<T extends TrayMembership>(memberships: readonly T[], nowMs: number): T[] {
  const keyed = memberships.map((m) => ({
    m,
    ranked: trayRanked(m),
    peak: trayTopWindow(m, nowMs)?.pct ?? Number.NEGATIVE_INFINITY,
  }));
  keyed.sort(
    (a, b) =>
      Number(b.ranked) - Number(a.ranked) ||
      (b.peak === a.peak ? 0 : b.peak > a.peak ? 1 : -1) ||
      byCodeUnit(a.m.label, b.m.label) ||
      byCodeUnit(a.m.key, b.m.key),
  );
  return keyed.map((k) => k.m);
}

// The Memberships that drive, most used first.
export function trayLiveDrivers<T extends TrayMembership>(
  memberships: readonly T[],
  nowMs: number,
): T[] {
  return rankTray(
    memberships.filter((m) => trayDrives(m, nowMs)),
    nowMs,
  );
}

// The Readout's percent over a set that holds a ChatGPT Membership: the most
// used window of the most used driving Membership, then the second's; null
// with none driving, which is money. `named`: whether the line names its
// Memberships, which a one-Membership set's does only while more than one
// Organization is tracked. Where the two it names share a name across
// Providers, each carries its Provider in brackets (`Personal (ChatGPT)`,
// ADR-0169 §6).
export function trayReadoutPick(
  memberships: readonly TrayMembership[],
  nowMs: number,
  named: boolean,
): ReadoutMostUsed | null {
  const [top, next] = trayLiveDrivers(memberships, nowMs);
  if (top === undefined) return null;
  const pair = next === undefined ? [top] : [top, next];
  const labels = nameAcrossProviders(pair.map((m) => ({ provider: m.provider, name: m.label })));
  const named_ = named || memberships.length > 1;
  const wire = (m: TrayMembership, label: string): ReadoutMostUsed["top"] => {
    const window = trayTopWindow(m, nowMs)!;
    return {
      label: named_ ? label : null,
      window: window.kind,
      ...(window.model === null ? {} : { model: window.model }),
      ...(window.name === null ? {} : { name: window.name }),
      pct: window.pct!,
    };
  };
  return {
    count: memberships.length,
    top: wire(top, labels[0]!),
    next: next === undefined ? null : wire(next, labels[1]!),
  };
}
