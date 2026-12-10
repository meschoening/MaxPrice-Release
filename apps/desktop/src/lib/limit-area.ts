import {
  ANTHROPIC_PROVIDER,
  chatgptCreditsText,
  chatgptMostUsedPct,
  chatgptReadTimeShows,
  chatgptWindowLabel,
  chatgptWindowReset,
  compareChatgptWindows,
  DAY_MS,
  formatRelativeTime,
  formatWallClock,
  formatWallDayMonth,
  formatWallWeekday,
  type TimeDisplay,
  limitWindowWords,
  membershipLimitState,
  membershipReadability,
  organizationLabel,
  scopeMembershipName,
  spansAccounts,
  WEEK_MS,
  type ChatgptLiveReading,
  type ChatgptMembershipStatus,
  type ChatgptWindowLength,
  type CodexBinaryStatus,
  type MembershipName,
  type Provider,
  membershipWindows,
  mostUsedWindow,
  organizationLabelParts,
  resetIn,
  scopeMembershipReadings,
  type AccountEntry,
  type LiveWindowKind,
  type MembershipLimitState,
  type RankableMembership,
  type ScopeMembershipReading,
  type TrackedMembership,
  USE_BAD_PCT,
  usageTone,
  type WindowStateOf,
  byCodeUnit,
  accountLabel as defaultAccountLabel,
} from "@maxprice/shared";
import { chatgptAccountState, type ChatgptAccountState } from "./chatgpt-connection";
import {
  effectiveProviderChoice,
  scopeProviders,
  type ProviderChoice,
} from "./provider-scope-view";
import { capitalized } from "./utils";

// Live's Limits (ADR-0165 §3, amending ADR-0142 §2), as pure data;
// `limit-area.tsx` draws it. It adapts to the Scope's Memberships:
//   - one: the head Membership (`kind: "single"`), every window at once, each
//     drawn as its stretch of time (`windowInTime`, ADR-0171);
//     null with no head, or none the roster lists, and undefined while
//     settings or the roster have not answered;
//   - two or more: a row each, most used first (`kind: "rows"`), the four
//     most used shown, then "Show ‹N› more, none above ‹X›%" (or "‹H› at 90%
//     or more"), which opens the rest in place.
// Ranked by the one most-used ordering (`rankMemberships`). Limits are never
// summed: every number is one Membership's own window.
//
// ChatGPT's Memberships (#801, ADR-0168 §4–§5) rank with Claude's in the one
// list, each row led by its Provider's mark while both Providers show. Their
// windows are named by length, an extra bucket by ChatGPT's name for it, and
// the Credit limit is one more window; a reading older than 15 minutes says
// so after its reset, a window whose reset passed with no reading since is an
// em dash, and nothing is greyed. A credits-only Membership is no row: it is
// a line of the Credits list under the rows, beside every other shown
// balance.

export const LIMIT_ROWS_SHOWN = 4;

// A row's state (`membershipLimitState`); a stale row adds Reconnect.
export type LimitCardState = MembershipLimitState;

export type LimitWindowView = {
  // Unique within its card: Claude's window kind, or ChatGPT's bucket and
  // length (`credit` for the Credit limit).
  key: string;
  label: string;
  // The percent used, or null for an idle window (no reading: "—").
  pct: number | null;
  // When it resets, for a live window.
  resetAtMs: number | null;
  // How far through the window the clock is, 0 to 1, for the meter's tick
  // (ADR-0165 §3); null with no reset to measure from.
  through: number | null;
  // The window's length, from which one Membership's Limits draws when it
  // opened (ADR-0171 §3); null for a window that reports none, such as the
  // Credit limit (ADR-0154 §3).
  lengthMs: number | null;
  // A ChatGPT window's read time once it is older than 15 minutes ("40m
  // ago", ADR-0152 §4), else null. Claude's windows never carry one.
  readAgo?: string | null;
  // A ChatGPT window whose reset passed with no reading since: when it reset
  // ("2h ago"). Its `pct` is null, drawn an em dash on an empty meter.
  resetAgo?: string | null;
  // It was read before that reset: `no reading since`.
  noReadingSince?: boolean;
};

// What a ChatGPT row knows beyond its windows (ADR-0168 §2, §4).
export type ChatgptCardInfo = {
  // Its Account's connection as the Desktop client words it, null when the
  // status names none. The row never says a fault; its opened row explains.
  account: ChatgptAccountState | null;
  // No Codex home has this workspace selected: the row adds `Not readable
  // now` and keeps its last reading.
  unreadable: boolean;
  // No reading of it yet.
  noReading: boolean;
};

// One line of the Credits list (ADR-0168 §5): a Membership with a shown
// balance, in whole credits, or `Unlimited`.
export type CreditLine = {
  key: string;
  provider: Provider;
  name: MembershipName;
  balance: string;
};

export type LimitCard = {
  key: string;
  // Its Provider: the row's mark while both Providers show.
  provider: Provider;
  // ChatGPT's own, null on a Claude row.
  chatgpt: ChatgptCardInfo | null;
  // Its Account's key: Reconnect and Settings open that Account's Connect
  // (`settingsConnectPath`, #638's D3).
  accountKey: string;
  organizationLabel: string;
  // Shown beside the Organization while the area spans Accounts.
  accountLabel: string | null;
  // The Account's label always: an opened row names its Account and plan.
  account: string;
  // The Organization's plan word ("Ultra plan", "Team"), null when unknown
  // or when it is the label itself, an Organization the user never renamed.
  plan: string | null;
  home: boolean;
  state: LimitCardState;
  // The most used live window's percent, null with none: the row's meter and
  // the rank.
  topPct: number | null;
  tone: "bad" | "warn" | null;
  windows: LimitWindowView[];
  // The plan has no 5-hour limit (its Window state is `absent`, as on an
  // Ultra plan): no 5-hour meter, and the row says so when opened.
  noFiveHour: boolean;
  // When the stale reading was taken, for "last read … ago".
  lastReadAtMs: number | null;
};

// `credits` is the Credits list under the rows or the one Membership's
// windows; `marks` whether rows lead with their Provider's mark (both
// Providers show).
export type LimitArea =
  | { kind: "single"; card: LimitCard | null | undefined; credits: CreditLine[] }
  // `rest` is null while every row shows.
  | {
      kind: "rows";
      cards: LimitCard[];
      top: number;
      rest: LimitRest | null;
      credits: CreditLine[];
      marks: boolean;
    };

// What the link under the rows says of the Memberships past the top four.
export type LimitRest = {
  count: number;
  // Readable ones at 90% or more (a card's `bad` tone).
  hot: number;
  // The highest most-used percent among them, null when none reads one.
  maxPct: number | null;
};

// A Membership the area lists: a tracked one, of Claude when no Provider is
// named.
export type AreaMembership = TrackedMembership & { provider?: Provider };

export type LimitAreaInput = {
  memberships: readonly AreaMembership[];
  // The head Membership (`headMembership`): the one card's while the Scope's
  // set holds none, as on a one-Account install. Undefined while it cannot
  // be told yet.
  head: TrackedMembership | null | undefined;
  accounts: readonly AccountEntry[];
  organizationLabels: ReadonlyMap<string, string>;
  // Each Organization's plan word off the roster, by uuid.
  plans: ReadonlyMap<string, string | null>;
  // The roster's Window states (#384): an `absent` window has no limit, so
  // the card draws no meter for it.
  windowState?: WindowStateOf;
  // ChatGPT's Memberships' limits and connections off the status, and the
  // Codex binary (#801); none while ChatGPT is not tracked.
  chatgpt?: readonly ChatgptMembershipStatus[];
  codexBinary?: CodexBinaryStatus | null;
  nowMs: number;
};

// Every window of a Membership's reading, as Live's rows draw them
// (`membershipWindows`): 5-hour and weekly (no meter for one whose
// Organization has no such limit), then the model weekly one when held,
// labelled `Weekly · <model>`. A window with no live reading is idle: `pct`
// null, drawn "—" on an empty bar.
export function windowsOf(
  reading: RankableMembership["reading"],
  organizationUuid: string,
  windowState: WindowStateOf | undefined,
  nowMs: number,
): LimitWindowView[] {
  return membershipWindows(reading, organizationUuid, windowState, nowMs).map(
    ({ kind, model, pct, resetAtMs }) => {
      return {
        key: kind,
        label: capitalized(limitWindowWords(kind, model)),
        pct,
        resetAtMs,
        through: throughOf(kind, resetAtMs, nowMs),
        lengthMs: WINDOW_MS[kind],
      };
    },
  );
}

// Each window's length, for the tick: the 5-hour window and the weekly ones.
const WINDOW_MS: Record<LiveWindowKind, number> = {
  fiveHour: 5 * 3_600_000,
  weekly: WEEK_MS,
  weeklyModel: WEEK_MS,
};

// How far through its window the clock is, from the window's own reset time
// (ADR-0165 §3). It ranks nothing.
export function throughOf(
  kind: LiveWindowKind,
  resetAtMs: number | null,
  nowMs: number,
): number | null {
  if (resetAtMs === null) return null;
  const left = (resetAtMs - nowMs) / WINDOW_MS[kind];
  return Math.min(1, Math.max(0, 1 - left));
}

export function limitArea(input: LimitAreaInput): LimitArea {
  const { nowMs } = input;
  const all = input.memberships.map((m) => ({ ...m, provider: m.provider ?? ANTHROPIC_PROVIDER }));
  const claude = all.filter((m) => m.provider === ANTHROPIC_PROVIDER);
  const chatgpt = all.filter((m) => m.provider !== ANTHROPIC_PROVIDER);
  const chatgptCards = chatgpt.map((m) => chatgptCardOf(m, chatgpt, input));
  const credits = creditLines(chatgptCards);
  // A credits-only Membership is a Credits line alone, never a row (§5).
  const rowCards = chatgptCards.filter((c) => !c.creditsOnly).map((c) => c.card);
  if (all.length <= 1) {
    const one = all[0] ?? input.head;
    if (one === null || one === undefined) return { kind: "single", card: one, credits };
    if (chatgpt.length === 1) {
      // A credits-only Membership is its Credits line alone (§5): no card,
      // and no row, so nothing draws an empty meter.
      if (chatgptCards[0]!.creditsOnly) {
        return { kind: "rows", cards: [], top: 0, rest: null, credits, marks: false };
      }
      return { kind: "single", card: chatgptCards[0]!.card, credits };
    }
    const [reading] = scopeMembershipReadings([one], input.accounts, input.organizationLabels);
    return {
      kind: "single",
      card: reading === undefined ? null : cardOf(reading, input),
      credits,
    };
  }
  const claudeRows = scopeMembershipReadings(claude, input.accounts, input.organizationLabels).map(
    (m) => ({ ...m, card: cardOf(m, input) }),
  );
  const cards = rankCards([...rankedClaude(claudeRows, nowMs), ...rowCards.map(rankedChatgpt)]);
  const marks = new Set(all.map((m) => m.provider)).size > 1;
  if (cards.length <= LIMIT_ROWS_SHOWN) {
    return { kind: "rows", cards, top: cards.length, rest: null, credits, marks };
  }
  return {
    kind: "rows",
    cards,
    top: LIMIT_ROWS_SHOWN,
    rest: restOf(cards.slice(LIMIT_ROWS_SHOWN)),
    credits,
    marks,
  };
}

// --- One most-used order across both Providers --------------------------------

type Ranked = { card: LimitCard; ranked: boolean; peak: number; label: string };

// Claude's rows as the shared rule ranks them (`rankMemberships`): readable,
// or stale with a readable last answer, first.
function rankedClaude(
  rows: ReadonlyArray<ScopeMembershipReading & { card: LimitCard }>,
  nowMs: number,
): Ranked[] {
  return rows.map((m) => ({
    card: m.card,
    ranked:
      membershipReadability(m.connection, m.limits) === "readable" ||
      (m.connection === "expired" && (m.limits === "windows" || m.limits === "none")),
    peak: mostUsedWindow(m.reading, nowMs)?.utilizationPct ?? Number.NEGATIVE_INFINITY,
    label: m.label,
  }));
}

// A ChatGPT row ranks by its reading, which is never stale (ADR-0152 §4), by
// its most used live window, the Credit limit among them. It ranks among the
// first group unless it is Unreadable, as the tray ranks it (`rankTray`) and
// as Claude's Unreadable membership does not (#801); a row with no reading
// yet holds no percent, so it follows every row that holds one.
function rankedChatgpt(card: LimitCard): Ranked {
  return {
    card,
    ranked: card.chatgpt?.unreadable !== true,
    peak: card.topPct ?? Number.NEGATIVE_INFINITY,
    label:
      card.accountLabel === null
        ? card.organizationLabel
        : `${card.organizationLabel} · ${card.accountLabel}`,
  };
}

// The shared most-used order (`rankMemberships`' rule) over both Providers'
// rows: ranked first, then the highest percent, then by label and key.
function rankCards(rows: readonly Ranked[]): LimitCard[] {
  return [...rows]
    .sort(
      (a, b) =>
        Number(b.ranked) - Number(a.ranked) ||
        (b.peak === a.peak ? 0 : b.peak > a.peak ? 1 : -1) ||
        byCodeUnit(a.label, b.label) ||
        byCodeUnit(a.card.key, b.card.key),
    )
    .map((r) => r.card);
}

// --- ChatGPT's cards ------------------------------------------------------------

// Each length's span, for the tick (ADR-0152 §3).
const CHATGPT_LENGTH_MS: Readonly<Record<ChatgptWindowLength, number>> = {
  "five-hour": 5 * 3_600_000,
  daily: 86_400_000,
  weekly: WEEK_MS,
  "thirty-day": 30 * 86_400_000,
  yearly: 365 * 86_400_000,
};

// A ChatGPT reading's windows, as the rows draw them: by length, each extra
// bucket's after the plan's own (`compareChatgptWindows`), then the Credit
// limit. A plan shows only the windows it reports.
export function chatgptWindowsOf(
  reading: ChatgptLiveReading | null,
  nowMs: number,
): LimitWindowView[] {
  if (reading === null) return [];
  const items: Array<{
    key: string;
    label: string;
    lengthMs: number | null;
    window: { utilizationPct: number; resetAt: string; readAt: string };
  }> = [...reading.windows].sort(compareChatgptWindows).map((w) => ({
    key: `${w.bucket ?? ""}/${w.length ?? ""}`,
    label: capitalized(chatgptWindowLabel(w)),
    lengthMs: w.length === undefined ? null : CHATGPT_LENGTH_MS[w.length],
    window: w,
  }));
  if (reading.creditLimit !== undefined) {
    items.push({
      key: "credit",
      label: "Credit limit",
      lengthMs: null,
      window: reading.creditLimit,
    });
  }
  return items.map(({ key, label, lengthMs, window }) => {
    const resetAtMs = Date.parse(window.resetAt);
    const reset = chatgptWindowReset(window, nowMs);
    const readAgo = chatgptReadTimeShows(window.readAt, nowMs)
      ? formatRelativeTime(window.readAt, nowMs)
      : null;
    if (reset) {
      // Read before its reset: nothing has been read of it since, so no
      // percent is true now (ADR-0152 §4).
      return {
        key,
        label,
        pct: null,
        resetAtMs: null,
        through: null,
        lengthMs,
        readAgo: window.readAt < window.resetAt ? null : readAgo,
        resetAgo: formatRelativeTime(window.resetAt, nowMs),
        noReadingSince: window.readAt < window.resetAt,
      };
    }
    return {
      key,
      label,
      pct: window.utilizationPct,
      resetAtMs,
      through:
        lengthMs === null ? null : Math.min(1, Math.max(0, 1 - (resetAtMs - nowMs) / lengthMs)),
      lengthMs,
      readAgo,
      resetAgo: null,
    };
  });
}

type ChatgptCardResult = { card: LimitCard; creditsOnly: boolean; credits: string | null };

function chatgptCardOf(
  m: AreaMembership & { provider: Provider },
  set: readonly AreaMembership[],
  input: LimitAreaInput,
): ChatgptCardResult {
  const { nowMs } = input;
  const status = (input.chatgpt ?? []).find(
    (s) => s.accountUuid === m.accountKey && s.organizationUuid === m.organizationUuid,
  );
  const reading = status?.reading ?? null;
  const windows = chatgptWindowsOf(reading, nowMs);
  const entry = input.accounts.find((a) => a.key === m.accountKey);
  const account = entry?.label ?? defaultAccountLabel(m.accountKey, null);
  const organization = organizationLabel(input.organizationLabels, m.organizationUuid);
  const name = scopeMembershipName(organization, account, spansAccounts(set));
  const topPct = chatgptMostUsedPct(reading, nowMs);
  const plan = input.plans.get(m.organizationUuid) ?? null;
  const card: LimitCard = {
    key: m.token,
    provider: m.provider,
    chatgpt: {
      account: chatgptAccountState(m.accountKey, input.chatgpt, input.codexBinary ?? undefined),
      unreadable: status?.readability === "unreadable",
      noReading: reading === null,
    },
    accountKey: m.accountKey,
    organizationLabel: name.organization,
    accountLabel: name.account,
    account,
    plan: plan === organizationLabelParts(name.organization).label ? null : plan,
    home: m.home,
    // A ChatGPT reading is a real reading whatever its Account's login now
    // (ADR-0168 §4): never stale, never greyed.
    state: "readable",
    topPct,
    tone: usageTone(topPct),
    windows,
    noFiveHour: false,
    lastReadAtMs: null,
  };
  const credits = reading?.credits === undefined ? null : creditBalance(reading.credits);
  return {
    card,
    creditsOnly: windows.length === 0 && credits !== null,
    credits,
  };
}

// A balance as the Credits list prints it (ADR-0168 §5): whole credits
// (`chatgptCreditsText`, rounded down), `Unlimited`, or `Available` for one
// ChatGPT sent as no number.
export function creditBalance(credits: { balance: string | null; unlimited: boolean }): string {
  if (credits.unlimited) return "Unlimited";
  const text = chatgptCreditsText(credits);
  const whole = /^(-?[\d,]+) credits?$/.exec(text);
  return whole === null ? "Available" : whole[1]!;
}

// The Credits list: every ChatGPT Membership with a shown balance, by name.
function creditLines(cards: readonly ChatgptCardResult[]): CreditLine[] {
  return cards
    .filter((c) => c.credits !== null)
    .map((c) => ({
      key: c.card.key,
      provider: c.card.provider,
      name: { organization: c.card.organizationLabel, account: c.card.accountLabel },
      balance: c.credits!,
    }))
    .sort(
      (a, b) =>
        byCodeUnit(a.name.organization, b.name.organization) ||
        byCodeUnit(a.name.account ?? "", b.name.account ?? "") ||
        byCodeUnit(a.key, b.key),
    );
}

function cardOf(m: ScopeMembershipReading, input: LimitAreaInput): LimitCard {
  const { nowMs } = input;
  const state = membershipLimitState(m.connection, m.limits, m.reading);
  const numbers = state === "readable" || state === "stale";
  const windows = numbers ? windowsOf(m.reading, m.organizationUuid, input.windowState, nowMs) : [];
  const topPct = numbers ? (mostUsedWindow(m.reading, nowMs)?.utilizationPct ?? null) : null;
  const plan = input.plans.get(m.organizationUuid) ?? null;
  return {
    key: m.token,
    provider: ANTHROPIC_PROVIDER,
    chatgpt: null,
    accountKey: m.accountKey,
    organizationLabel: m.name.organization,
    accountLabel: m.name.account,
    account: m.accountLabel,
    plan: plan === organizationLabelParts(m.name.organization).label ? null : plan,
    home: m.home,
    state,
    topPct,
    tone: state === "readable" ? usageTone(topPct) : null,
    windows,
    noFiveHour: numbers && input.windowState?.(m.organizationUuid, "fiveHour") === "absent",
    lastReadAtMs:
      m.lastReadAt !== null && Number.isFinite(Date.parse(m.lastReadAt))
        ? Date.parse(m.lastReadAt)
        : null,
  };
}

// The Membership a one-Membership Scope's Limits reads: the tracked Membership
// of the head Organization (`useScope().quotaOrganization`), the Home
// membership when it is one of them. Null with no head, or while the roster
// lists no tracked Membership of it.
export function headMembership(
  tracked: readonly TrackedMembership[],
  headOrganization: string | undefined,
): TrackedMembership | null {
  if (headOrganization === undefined) return null;
  const of = tracked.filter((m) => m.organizationUuid === headOrganization);
  return of.find((m) => m.home) ?? of[0] ?? null;
}

// The head Limits reads while the Scope's Membership list is empty
// (`headMembership` over the tracked Memberships): none while the Provider
// switch narrows the Scope, whose list then holds every Membership of that
// Provider it has, so an empty one is no card, never the unnarrowed head
// (ADR-0168 §6, #801).
export function limitAreaHead(
  tracked: readonly TrackedMembership[],
  headOrganization: string | undefined,
  accounts: readonly Pick<AccountEntry, "provider" | "tracked">[],
  choice: ProviderChoice,
): TrackedMembership | null {
  if (effectiveProviderChoice(choice, scopeProviders(accounts)) !== "all") return null;
  return headMembership(tracked, headOrganization);
}

export function restOf(rest: readonly LimitCard[]): LimitRest {
  const read = rest.map((c) => c.topPct).filter((p): p is number => p !== null);
  return {
    count: rest.length,
    hot: rest.filter((c) => c.tone === "bad").length,
    maxPct: read.length > 0 ? Math.max(...read) : null,
  };
}

// The link under the rows: "Show ‹N› more, ‹H› at 90% or more" while any of
// the rest is hot, else "Show ‹N› more, none above ‹X›%"; just "Show ‹N›
// more" when none of them reads a percent (ADR-0165 §3).
export function restLink(rest: LimitRest): string {
  const more = `Show ${rest.count} more`;
  if (rest.hot > 0) return `${more}, ${rest.hot} at ${USE_BAD_PCT}% or more`;
  if (rest.maxPct === null) return more;
  return `${more}, none above ${Math.round(rest.maxPct)}%`;
}

// A row's most used window, the one its meter draws: the live window with the
// highest percent, else its first window (idle), else none.
export function topWindow(card: LimitCard): LimitWindowView | null {
  let top: LimitWindowView | null = null;
  for (const w of card.windows) {
    if (w.pct === null) continue;
    if (top === null || w.pct > (top.pct ?? -1)) top = w;
  }
  return top ?? card.windows[0] ?? null;
}

// A window and its reset in words: "5-hour, resets in 35m"; an idle window
// "5-hour, no window open". A ChatGPT window adds its read time once it shows
// ("Weekly, resets in 5d 1h, read 40m ago"), and one whose reset passed
// unread says so ("Weekly reset 2h ago, no reading since", ADR-0168 §4).
export function resetWords(w: LimitWindowView, nowMs: number): string {
  if (w.resetAgo != null) return `${w.label} ${passedWords(w)}`;
  if (w.pct === null) return `${w.label}, no window open`;
  const phrase = resetPhrase(w, nowMs);
  return phrase === null ? w.label : `${w.label}, ${phrase}`;
}

// "resets in 35m", with ", read 40m ago" once a ChatGPT reading's age shows;
// null for an idle window or one with no reset.
export function resetPhrase(w: LimitWindowView, nowMs: number): string | null {
  if (w.pct === null || w.resetAtMs === null) return null;
  return `resets in ${resetIn(w.resetAtMs - nowMs)}${readSuffix(w)}`;
}

// A ChatGPT reading's age after its reset once it shows (", read 40m ago").
function readSuffix(w: LimitWindowView): string {
  return w.readAgo != null ? `, read ${w.readAgo}` : "";
}

// A passed window's words after its label: "reset 2h ago, no reading since".
export function passedWords(w: LimitWindowView): string {
  const since = w.noReadingSince
    ? ", no reading since"
    : w.readAgo != null
      ? `, read ${w.readAgo}`
      : "";
  return `reset ${w.resetAgo}${since}`;
}

// --- One Membership's windows in time (ADR-0171) -----------------------------

const HOUR_MS = 3_600_000;

// A window drawn as its stretch of time (ADR-0171 §3–§4): where the marks
// under its track fall, 0 to 1, and the words under its two ends. A window
// with no length has no start and no marks, only its reset; an idle or passed
// window has neither, only its words.
export type WindowInTime = {
  marks: number[];
  start: string | null;
  end: string;
};

export function windowInTime(
  w: LimitWindowView,
  nowMs: number,
  display: TimeDisplay,
): WindowInTime {
  if (w.resetAgo != null) return { marks: [], start: null, end: capitalized(passedWords(w)) };
  if (w.pct === null || w.resetAtMs === null) {
    return { marks: [], start: null, end: "No window open" };
  }
  const left = w.resetAtMs - nowMs;
  // With no length, the reset's moment is named on the scale of the time left.
  const end = `Resets ${windowMoment(w.resetAtMs, w.lengthMs ?? left, display)}, in ${resetIn(left)}${readSuffix(w)}`;
  if (w.lengthMs === null) return { marks: [], start: null, end };
  return {
    marks: windowMarks(w.lengthMs),
    start: windowMoment(w.resetAtMs - w.lengthMs, w.lengthMs, display),
    end,
  };
}

// A moment in a window, named as its length needs (ADR-0171 §4): a time alone
// in a window a day long or less, a weekday and a time in one up to eight
// days, a month and a day in a longer one.
export function windowMoment(atMs: number, lengthMs: number, display: TimeDisplay): string {
  if (lengthMs <= DAY_MS) return formatWallClock(atMs, display);
  if (lengthMs <= 8 * DAY_MS) {
    return `${formatWallWeekday(atMs, display)} ${formatWallClock(atMs, display)}`;
  }
  return formatWallDayMonth(atMs, display);
}

// Where the marks under a track fall, 0 to 1 (ADR-0171 §3): every hour of a
// window a day long or less, every day of one up to eight days, every week of
// a longer one. None at either end.
export function windowMarks(lengthMs: number): number[] {
  const step = lengthMs <= DAY_MS ? HOUR_MS : lengthMs <= 8 * DAY_MS ? DAY_MS : 7 * DAY_MS;
  const out: number[] = [];
  for (let t = step; t < lengthMs; t += step) out.push(t / lengthMs);
  return out;
}

// "Last read 2h 14m ago", for a stale row.
export function lastReadText(lastReadAtMs: number | null, nowMs: number): string | null {
  if (lastReadAtMs === null) return null;
  return `Last read ${resetIn(nowMs - lastReadAtMs)} ago`;
}
