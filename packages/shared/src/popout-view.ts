import { CHATGPT_NO_READING } from "./chatgpt-phrase";
import { chatgptLimitsAnswerOf } from "./chatgpt-reading";
import { abbreviate } from "./figure-format";
import { corpusIsEmpty } from "./corpus-empty";
import type { CostMode } from "./cost-mode";
import type { DailyResponse } from "./daily";
import { isoFromYmd, ymdShift } from "./dates";
import type { StatusSnapshot } from "./live";
import {
  LIMIT_STATE_WORDS,
  membershipLimitState,
  membershipWindows,
  mostUsedWindow,
  noFiveHourLimitWords,
  rankMemberships,
  resetIn,
  USE_BAD_PCT,
  usageTone,
  windowTag,
  type LiveWindowKind,
  type MembershipLimitState,
  type RankableMembership,
} from "./membership-rank";
import {
  liveReadable,
  membershipNameText,
  type MembershipName,
  type ScopeMembershipReading,
} from "./membership-readout";
import {
  organizationLabel,
  organizationLabelMap,
  organizationLabelParts,
  type OrganizationEntry,
} from "./organizations";
import { ANTHROPIC_PROVIDER, OPENAI_PROVIDER, type Provider } from "./provider";
import { formatRelativeTime } from "./relative-time";
import type { ReportQueryInput } from "./report-url";
import type { ScopeQueryParams } from "./scope-params";
import {
  chatgptCreditsFigure,
  chatgptTrayWindowName,
  chatgptTrayWindows,
  rankTray,
  trayDrives,
  trayLiveDrivers,
  trayTopWindow,
  trayWindowTag,
  type ChatgptTrayMembership,
  type TrayMembership,
  type TrayWindow,
  type TrayWindowKind,
} from "./tray-membership";
import {
  membershipReadability,
  type OrgLimitsAnswer,
  type UsageConnection,
  type UsageCurrent,
  type UsageOrganizations,
  type WindowStates,
} from "./usage-limits";

// Pure view-state for the tray Popout (map #168 M3; ADR-0050, rebuilt by
// ADR-0163 §1). Extracted from the component so the state ladder — sidecar
// down / first launch / the dash with its head + rows — and every formatted
// string are pinnable without a DOM.
//
// The head is the most used window, whatever its kind (ADR-0142 §2): its
// Membership's name, its percent as a figure, its window and reset, and a
// meter. It reads the Readout's rule (`liveReadable`), so the Popout's head
// and the tray's figure name the same window. The head's line is never
// repeated in the rows (ADR-0163 §1): with one Membership the rows are its
// other windows; with several, the next three most used Memberships
// (`rankedPopoutView`). Today closes the dash.

// The window the one-Membership head stands for, which the rows leave out
// (ADR-0163 §1): the live window it shows, else the first window the plan
// reports, the 5-hour one, then the weekly one. The idle head and the inset
// stand for one too, so a window that resets or a key that expires leaves
// the rows' count, which the shell sized the window by, as it was.
export function popoutHeadWindow(
  windowStates: WindowStates | null | undefined,
  shown: LiveWindowKind | null,
): LiveWindowKind | null {
  if (shown !== null) return shown;
  if (windowStates?.fiveHour !== "absent") return "fiveHour";
  if (windowStates?.weekly !== "absent") return "weekly";
  return null;
}

// The one-Membership Popout's rows: the 5-hour row (its note where the plan
// has no 5-hour limit) and the weekly one unless the Organization has no
// weekly limit, less the row of the head's window (`popoutHeadWindow`) when
// it is one of them. The sidecar sends it as `/api/readout`'s
// `popoutLimitRows`, which the shell sizes the window by; its model row is
// `hasModelWindow`'s, which is false while the head is the model window.
export function popoutLimitRowsOf(
  windowStates: WindowStates | null | undefined,
  headWindow: LiveWindowKind | null,
): number {
  const kinds: LiveWindowKind[] =
    windowStates?.weekly === "absent" ? ["fiveHour"] : ["fiveHour", "weekly"];
  return kinds.length - (headWindow !== null && kinds.includes(headWindow) ? 1 : 0);
}

export type PopoutHead =
  | {
      // The most used window, as a figure over a meter.
      kind: "figure";
      // The Membership it belongs to: its Organization's label with one
      // Membership (`Claude` while that is not known), its Popout name
      // (`popoutNames`) with several.
      name: MembershipName;
      // The ranked Popout's: the Membership's full name, for the name's
      // title, where `name` is briefer (`popoutNames`, #746).
      title?: string;
      // The Membership's key, which the ranked rows leave out.
      key: string;
      // The window, which the one-Membership rows leave out: a ChatGPT
      // Credit limit or other window too (#801).
      window: TrayWindowKind;
      // Its percent used, rounded: the meter's fill, and `64%` as the figure.
      pct: number;
      valueText: string;
      // The window and its reset: `Weekly limit, resets in 1d 19h`.
      metaText: string;
      // The meter's tone (`usageTone`); the figure stays in the text colour
      // (ADR-0163 §1).
      tone: "bad" | "warn" | null;
      // Its Provider, whose mark leads the name while the Popout shows both
      // Providers' Memberships (ADR-0168 §6, §7); absent otherwise.
      provider?: Provider;
    }
  // A Readable membership with no window in flight: an em dash over an empty
  // meter and `Nothing used`. An idle window is a limit with nothing used
  // (ADR-0142 §2). A ChatGPT Membership says why in `note` (#801):
  // `Credits only`, `Weekly reset 2h ago, no reading since`, `Not readable
  // now` or `No reading yet` (`chatgptIdleNote`).
  | {
      kind: "idle";
      name: MembershipName;
      title?: string;
      key: string;
      note?: string;
      provider?: Provider;
    }
  // No Membership whose limits can be read: the inset `No limits read` over
  // `Connect an account in Settings.`, in the head's place.
  | { kind: "none" };

// One limit row of the one-Membership Popout: a window its plan reports.
export type PopoutLimitRow = {
  // A ChatGPT Membership's rows (#801) are its windows of every kind and its
  // `Credits` line.
  kind: TrayWindowKind | "credits";
  // Its key among the rows, where its kind does not tell it apart (a
  // ChatGPT Membership's windows).
  key?: string;
  // "5-hour limit", "Weekly limit", "Fable limit".
  label: string;
  // The percent used, rounded; null draws a quiet "—" (ADR-0030: a fresh
  // reading only, never a stale percent). No row has a meter or a tone
  // (ADR-0163 §1).
  pct: number | null;
  // Words in the percent's place: `none on Ultra` for a plan with no 5-hour
  // limit (ADR-0142 §2).
  note: string | null;
  // A figure in the percent's place: the `Credits` line's balance, `1,250`
  // (ADR-0168 §5).
  valueText?: string;
};

export type PopoutViewState =
  // Queries not settled, OR the engine's boot scan has not landed — actions
  // only. Both mean the same thing to a reader: nothing here is a verdict yet.
  | { kind: "loading" }
  // The sidecar is unreachable — the danger inset. `stopped` is the shell's
  // confirmed exit (ADR-0112 §4): the inset names the stop and the actions
  // gain a Relaunch door. Otherwise the process is alive but not answering,
  // and the copy stays "isn't responding".
  | { kind: "down"; stopped: boolean }
  | { kind: "no-data" } // scanned and genuinely empty — the orb inset, no rows
  | {
      kind: "dash";
      head: PopoutHead;
      // The 5-hour row, then weekly unless the Organization has no weekly
      // limit, then the Model-scoped one under its opt-in, less the head's
      // window. The shell sizes the window by the same rows (/api/readout's
      // `popoutLimitRows` and `hasModelWindow`).
      rows: PopoutLimitRow[];
      // The Today row's name: "Today", or "Today · all" under All
      // organizations, where its money is the day over every tracked
      // Organization rather than the head Organization's alone.
      todayLabel: string;
      todayText: string;
      // Today's total tokens (the daily row's totalTokens, every token type),
      // abbreviated and drawn to the right of the cost: "41.2M tok".
      todayTokensText: string;
    };

export type PopoutViewInput = {
  // Any popout query errored — getSidecarUrl failed or a fetch died. One bit:
  // the popout explains trouble with one danger inset, not per-row apologies.
  anyError: boolean;
  // The shell confirms the sidecar exited (`sidecarExited`, asked only while a
  // query is failing). It says why `anyError` holds; it never stands alone,
  // and it is a stop only once the engine has answered this popout (`ready`
  // non-null): a sidecar that never came up failed to start, and keeps the
  // unresponsive copy while the window's Boot gate card says so.
  engineStopped: boolean;
  // Every popout query has settled (data present).
  settled: boolean;
  // /api/status `ready` + `hasData` (ADR-0047), and they are read TOGETHER by
  // `corpusIsEmpty` — never `hasData` alone. `hasData: false` before `ready`
  // means "the scan has not finished", not "there is nothing to scan", and
  // reading it as the latter is what made the popout announce a first launch
  // on a machine with 650 MB of history (issue #183). `null` until the first
  // status frame arrives.
  ready: boolean | null;
  hasData: boolean | null;
  // The head Organization's reading (/api/usage/current), or the one
  // Membership's (`PopoutResponses.membership`), null with none.
  reading: RankableMembership["reading"];
  // The usage connection (/api/status), and the head Organization's last
  // Limits answer, null before any, or the one Membership's: together,
  // whether its limits can be read (`membershipReadability`).
  usageConnection: UsageConnection;
  limits: OrgLimitsAnswer | null;
  // What its last successful read said of each window (#384): an `absent`
  // window is a limit its plan does not have. Null before any.
  windowStates: WindowStates | null;
  // Its plan word ("Ultra plan"), off the roster; null when unknown.
  plan: string | null;
  showModelLimit: boolean;
  todayCost: number;
  todayTokens: number;
  now: number;
  // The head Organization's label, which names the head whether or not more
  // than one Organization is tracked; null while the roster has not answered.
  organizationName: string | null;
  // The scope is All organizations: the Today row spans every tracked one.
  allOrganizations: boolean;
};

// The ladder every Popout shares: down, loading, first launch.
function ladder(
  input: Pick<PopoutViewInput, "anyError" | "engineStopped" | "settled" | "ready" | "hasData">,
): Extract<PopoutViewState, { kind: "loading" | "down" | "no-data" }> | null {
  if (input.anyError) {
    return { kind: "down", stopped: input.engineStopped && input.ready !== null };
  }
  // Settled means the fetches answered; `ready` means the answers are final.
  // Before `ready` every number below is a lower bound with nothing on screen
  // to say so, so the popout stays quiet rather than asserting either an
  // empty corpus or a $0.00 day.
  if (!input.settled || input.ready !== true) return { kind: "loading" };
  if (corpusIsEmpty(input.ready, input.hasData)) return { kind: "no-data" };
  return null;
}

// The Membership the head describes (ADR-0142 §2): the most used Readable
// membership with a window in flight, as the Readout picks it; else a
// Readable one with none in flight, the idle head; else none, the inset. One
// with windows, all idle, comes before one with no limits at all, whose `no
// limits` the ranked rows would otherwise lose to the head.
function headMembership<T extends RankableMembership>(
  memberships: readonly T[],
  now: number,
): { live: boolean; membership: T } | null {
  const [top] = liveReadable(memberships, now);
  if (top !== undefined) return { live: true, membership: top };
  const isReadable = (m: T): boolean =>
    membershipReadability(m.connection, m.limits) === "readable";
  const idle =
    memberships.find((m) => isReadable(m) && m.limits === "windows") ??
    memberships.find(isReadable);
  return idle === undefined ? null : { live: false, membership: idle };
}

// The head over the Memberships the Popout reads: the most used window of
// `headMembership`'s, as a figure; the idle head; or the inset.
function headOf<T extends RankableMembership>(
  memberships: readonly T[],
  now: number,
  nameOf: (m: T) => MembershipName,
  titleOf: (m: T) => string | undefined = () => undefined,
): PopoutHead {
  const picked = headMembership(memberships, now);
  if (picked === null) return { kind: "none" };
  const { membership: top } = picked;
  if (!picked.live) return { kind: "idle", name: nameOf(top), title: titleOf(top), key: top.key };
  const window = mostUsedWindow(top.reading, now)!;
  const reading = top.reading?.[window.kind];
  const model = window.kind === "weeklyModel" ? (top.reading?.weeklyModel?.model ?? null) : null;
  const pct = Math.round(window.utilizationPct);
  const reset = reading == null ? null : `resets in ${resetIn(Date.parse(reading.resetAt) - now)}`;
  return {
    kind: "figure",
    name: nameOf(top),
    title: titleOf(top),
    key: top.key,
    window: window.kind,
    pct,
    valueText: `${pct}%`,
    metaText: [rowLabel(window.kind, model), reset].filter((x) => x !== null).join(", "),
    tone: usageTone(window.utilizationPct),
  };
}

function todayRow(input: Pick<PopoutViewInput, "todayCost" | "todayTokens" | "allOrganizations">): {
  todayLabel: string;
  todayText: string;
  todayTokensText: string;
} {
  return {
    todayLabel: input.allOrganizations ? "Today · all" : "Today",
    todayText: `$${input.todayCost.toFixed(2)}`,
    todayTokensText: `${abbreviate(input.todayTokens)} tokens`,
  };
}

function rowLabel(kind: LiveWindowKind, model: string | null): string {
  if (kind === "fiveHour") return "5-hour limit";
  if (kind === "weekly") return "Weekly limit";
  // Labelled from the wire ("Fable limit"), never from an assumed family.
  return `${model ?? "Model"} limit`;
}

export function popoutView(input: PopoutViewInput): PopoutViewState {
  const settled = ladder(input);
  if (settled !== null) return settled;

  const { now, windowStates } = input;
  const membership: RankableMembership = {
    key: "head",
    label: input.organizationName ?? "",
    connection: input.usageConnection,
    limits: input.limits,
    reading: input.reading,
  };
  const readable = membershipReadability(input.usageConnection, input.limits) === "readable";
  const noFiveHour = windowStates?.fiveHour === "absent";
  const name: MembershipName = { organization: input.organizationName ?? "Claude", account: null };
  const head = headOf([membership], now, () => name);

  // A row per window the plan reports (`membershipWindows`): no weekly row
  // where the Organization has no weekly limit, and the 5-hour row's note
  // where it has no 5-hour one. A reading that cannot be read draws every
  // window "—" (ADR-0030).
  const windows = membershipWindows(
    readable ? input.reading : null,
    "head",
    (_, window) => windowStates?.[window],
    now,
  ).filter((w) => w.kind !== "weeklyModel" || input.showModelLimit);
  const rows: PopoutLimitRow[] = windows.map((w) => {
    const pct = w.pct === null ? null : Math.round(w.pct);
    return {
      kind: w.kind,
      label: rowLabel(w.kind, w.model),
      pct,
      note: null,
    };
  });
  // The model row can be missing from an unreadable reading: it is held, as
  // the shell sizes for it (`hasModelWindow`), so it keeps its "—".
  const model = input.reading?.weeklyModel;
  if (!readable && model != null && input.showModelLimit) {
    rows.push({
      kind: "weeklyModel",
      label: rowLabel("weeklyModel", model.model),
      pct: null,
      note: null,
    });
  }
  if (noFiveHour) {
    rows.unshift({
      kind: "fiveHour",
      label: "5-hour limit",
      pct: null,
      note: noFiveHourLimitWords(input.plan),
    });
  }
  // The head's window is never repeated beneath it (ADR-0163 §1).
  const headWindow = popoutHeadWindow(
    windowStates,
    head.kind === "figure" ? liveKindOf(head.window) : null,
  );
  const shown = rows.filter((r) => r.kind !== headWindow);
  return { kind: "dash", head, rows: shown, ...todayRow(input) };
}

// The popout's report window, as its hook (`use-popout-data.ts`) and the
// Headless client's `live` both request it, so the two ask the routes the
// same question. Its other fetches, usage current and the status, read the
// head Organization's entry (`buildUsageCurrentUrl`) and nothing; while the
// Scope's multi-Membership set holds one or more Memberships the Desktop's
// Popout reads `/api/accounts` in usage current's place (`popoutSource`).
export type PopoutQueryInputs = {
  // Today in the zone, dashless YYYYMMDD (`ymdShift`): the date the Today
  // row is picked by.
  todayYmd: string;
  // Today's row only — the Today tile's cost + tokens (ADR-0020's calendar
  // day), under the scope: every tracked Organization's day under All.
  today: ReportQueryInput;
};

export function popoutQueryInputs(options: {
  mode: CostMode;
  // The Settings timezone; undefined is the host zone, as `ymdShift` reads it.
  tz: string | undefined;
  // The routes' Scope params (`scopeQueryParams`, or the Headless client's
  // `scopeParams`): absent for the default Scope.
  scope: ScopeQueryParams;
  // Pins "today"; the wall clock by default.
  now?: number;
}): PopoutQueryInputs {
  const { mode, tz, scope, now } = options;
  const today = ymdShift(0, tz, now);
  return {
    todayYmd: today,
    today: { since: today, until: today, mode, tz, ...scope },
  };
}

// The popout's answers: /api/status, the Today window's /api/daily and the
// head Organization's usage current, each undefined while its fetch is in
// flight, and the one Membership below.
//
// `membership`: the Scope's one Membership off `/api/accounts` while the
// multi-Membership set holds exactly one (#738), as Live's card reads it.
// Its reading, its Account's connection and its Limits answer stand in for
// the head Organization's, whose projection reads the Home Account's while
// its key works; the Window states are its Organization's. Absent while the
// set is empty, as on every one-Account install: `usage` and the status are
// then the reading.
export type PopoutResponses = {
  status: StatusSnapshot | undefined;
  today: DailyResponse | undefined;
  usage: UsageCurrent | undefined;
  membership?: Pick<
    ScopeMembershipReading,
    "organizationUuid" | "connection" | "limits" | "reading"
  >;
};

// What `popoutView` reads from those answers, each field as `PopoutViewInput`
// documents it.
export type PopoutReadings = Pick<
  PopoutViewInput,
  | "ready"
  | "hasData"
  | "reading"
  | "usageConnection"
  | "limits"
  | "windowStates"
  | "todayCost"
  | "todayTokens"
>;

// The answers as the view's readings. An answer still in flight reads as
// nothing: no status frame (null), no reading, and a $0.00 day, which the
// view keeps off screen until every answer has settled. The Today row is the
// one whose date is today, never merely the first.
export function popoutReadings(
  { status, today, usage, membership }: PopoutResponses,
  todayYmd: string,
  quotaOrganization: string | undefined,
): PopoutReadings {
  // The wire `date` is dashed YYYY-MM-DD; `todayYmd` is dashless.
  const todayRow = today?.daily.find((r) => r.date === isoFromYmd(todayYmd));
  const organization = headOrganizationStatus(
    status?.organizations,
    membership?.organizationUuid ?? quotaOrganization,
  );
  return {
    ready: status?.ready ?? null,
    hasData: status?.hasData ?? null,
    ...(membership === undefined
      ? {
          reading: usage?.sample ?? null,
          usageConnection: status?.usageConnection ?? "disconnected",
          limits: organization?.limits ?? null,
        }
      : {
          reading: membership.reading,
          usageConnection: membership.connection,
          limits: membership.limits,
        }),
    windowStates: organization?.windowStates ?? null,
    todayCost: todayRow?.totalCost ?? 0,
    todayTokens: todayRow?.totalTokens ?? 0,
  };
}

// The one-Membership Popout's name: the head Organization's label, under
// every scope and however many Organizations are tracked (ADR-0163 §1). The
// Popout has no scope chip, so its head is the one place that says whose
// limit this is. The label is the collision-suffixed one over the whole
// roster, with the shared fallback for a uuid the roster lacks. The roster is
// /api/organizations' `organizations`; one not yet loaded, or failed, names
// nothing, and the head reads `Claude`: flashing `Organization <first 8>`
// before the real label would be worse.
export function popoutOrganizationName(
  quotaOrganization: string | undefined,
  roster: ReadonlyArray<Pick<OrganizationEntry, "uuid" | "label">> | undefined,
): string | null {
  if (quotaOrganization === undefined || roster === undefined) return null;
  return organizationLabel(organizationLabelMap(roster), quotaOrganization);
}

// The head Organization's entry in the status's Organization map: undefined
// with no Home, before a status frame, or before its first read. An own key
// only: a uuid is never a prototype name.
export function headOrganizationStatus(
  organizations: UsageOrganizations | undefined,
  quotaOrganization: string | undefined,
): UsageOrganizations[string] | undefined {
  if (organizations === undefined || quotaOrganization === undefined) return undefined;
  if (!Object.hasOwn(organizations, quotaOrganization)) return undefined;
  return organizations[quotaOrganization];
}

// --- The ranked Popout (#638) -------------------------------------------------
//
// The Popout over the Scope's multi-Membership set (`scopeMembershipSet`, two
// or more Memberships): #610's "head + ranked" (ADR-0136 §6's Popout
// paragraph, #622 item 6), as ADR-0163 §1 rebuilt it. A head, then the next
// three most used Memberships a row each, leaving out the one the head
// names, then one `N more` row for the rest, then Today: four Memberships are
// named in all, the first of them in the head. The shell sizes the window by
// the same count (`rankedPopoutLines`). A one-Membership Scope never comes
// here: `popoutView` draws it.

// The Memberships the ranked rows name, past the head's.
export const RANKED_POPOUT_ROWS = 3;

// The Memberships the ranked Popout's rows and `N more` take, most used
// first, past the one its head names. Shared by the view and the sidecar's
// row count, so the window the shell sizes is the one the Popout draws.
function rankedRest<T extends RankableMembership>(
  memberships: readonly T[],
  now: number,
): { rows: T[]; rest: T[] } {
  const named = headMembership(memberships, now)?.membership.key ?? null;
  const ranked = rankMemberships(memberships, now).filter((m) => m.key !== named);
  return { rows: ranked.slice(0, RANKED_POPOUT_ROWS), rest: ranked.slice(RANKED_POPOUT_ROWS) };
}

// The ranked Popout's lines under its head: a row per Membership it names
// there, and the `N more` row while any are left. The sidecar sends it as
// `/api/readout`'s `popoutLimitRows`, which the shell sizes the window by.
export function rankedPopoutLines(memberships: readonly RankableMembership[], now: number): number {
  const { rows, rest } = rankedRest(memberships, now);
  return rows.length + (rest.length > 0 ? 1 : 0);
}

// A row's state: `membershipLimitState`'s, with a Readable membership that
// holds no live window split out as `idle` ("—" on an empty bar, #610: an
// idle 5-hour window is no reading).
//
// A ChatGPT Membership's row (#801, ADR-0168 §7, board 10) adds two:
// `credits-only` (a balance and no window) and `no-reading` (none yet). An
// Unreadable one is `unreadable`, and one whose windows all reset with no
// reading since is `idle`, an em dash.
export type RankedPopoutRowState = MembershipLimitState | "idle" | "credits-only" | "no-reading";

// What a row with no percent says, in each state that says something.
export const RANKED_ROW_WORDS: Record<
  Exclude<RankedPopoutRowState, "readable" | "idle">,
  string
> = {
  ...LIMIT_STATE_WORDS,
  "credits-only": "credits only",
  "no-reading": CHATGPT_NO_READING,
};

export type RankedPopoutRow = {
  key: string;
  // The Popout is 248px wide: the Organization's label, with the Account's
  // only where another Membership of the set shares that Organization label
  // (the #610 prototype's `shortName`), briefer then (`popoutNames`, #746).
  name: MembershipName;
  // The full label (`scopeMembershipLabel`), for the row's title.
  label: string;
  state: RankedPopoutRowState;
  // The most used live window's percent, rounded: a readable one, or a stale
  // one's last known (drawn greyed). Null for every other state, and for a
  // stale reading whose windows have all reset.
  pct: number | null;
  // `wk` while that window is not the 5-hour one (#610, `windowTag`;
  // ChatGPT's by `trayWindowTag`).
  windowTag: "wk" | null;
  // Its tone (`usageTone`), a Readable reading's only, which `N more`
  // counts hot by: a stale percent is never a live one. No row draws a
  // meter (ADR-0163 §1).
  tone: "bad" | "warn" | null;
  // Its Provider, whose mark leads the row while the Popout shows both
  // Providers' Memberships (ADR-0168 §6, §7); absent otherwise.
  provider?: Provider;
};

export type RankedPopoutMore = {
  // "3 more, none above 29%": the set's Memberships past the head and the
  // three rows, then "2 at 90% or more" while any of them is hot (Readable,
  // at 90% or more), else "none above 41%" over the highest percent any of
  // them shows, else nothing past the count when none shows one.
  text: string;
  hot: boolean;
};

export type RankedPopoutViewState =
  | Extract<PopoutViewState, { kind: "loading" | "down" | "no-data" }>
  | {
      kind: "ranked";
      // The most used window over the set, named by its Membership
      // (`PopoutHead`).
      head: PopoutHead;
      rows: RankedPopoutRow[];
      more: RankedPopoutMore | null;
      todayLabel: string;
      todayText: string;
      todayTokensText: string;
    };

export type RankedPopoutViewInput = Pick<
  PopoutViewInput,
  | "anyError"
  | "engineStopped"
  | "settled"
  | "ready"
  | "hasData"
  | "todayCost"
  | "todayTokens"
  | "now"
  | "allOrganizations"
> & {
  memberships: readonly ScopeMembershipReading[];
};

export function rankedPopoutView(input: RankedPopoutViewInput): RankedPopoutViewState {
  const settled = ladder(input);
  if (settled !== null) return settled;

  const { memberships, now } = input;
  const names = popoutNames(memberships);
  const nameOf = (m: ScopeMembershipReading): MembershipName => names.get(m.key)!;
  const head = headOf(memberships, now, nameOf, (m) => m.label);
  const { rows, rest } = rankedRest(memberships, now);

  return {
    kind: "ranked",
    head,
    rows: rows.map((m) => rankedRow(m, nameOf(m), now)),
    more: rest.length === 0 ? null : moreOf(rest.map((m) => rankedRow(m, nameOf(m), now))),
    ...todayRow(input),
  };
}

// The Popout's names, briefer than the set's for its 248px (#746). A
// Membership is named by its Organization's label alone, unless another
// Membership of the set shares that label; then by the label's plan word or
// rename without its collision suffix, and its Account's. The Account half
// is what tells those two apart, so the suffix, which tells namesake
// Organizations apart, goes. An Account named by its email reads its local
// part where no other Account of the Organization reads that already, by its
// own local part or its label: two members of one Team share a domain. Two
// names that would still read alike are drawn whole (`readsAs`).
type PopoutNamed = Pick<ScopeMembershipReading, "key" | "organizationLabel" | "accountLabel">;
function popoutNames(memberships: readonly PopoutNamed[]): Map<string, MembershipName> {
  const brief = new Map<string, MembershipName>(
    memberships.map((m) => {
      const sharers = memberships.filter(
        (x) => x.key !== m.key && x.organizationLabel === m.organizationLabel,
      );
      if (sharers.length === 0)
        return [m.key, { organization: m.organizationLabel, account: null }];
      const local = emailLocalPart(m.accountLabel);
      const key = local === null ? null : readsAs(local);
      const taken = (x: PopoutNamed): boolean =>
        [x.accountLabel, emailLocalPart(x.accountLabel)].some(
          (a) => a !== null && readsAs(a) === key,
        );
      const account = local !== null && !sharers.some(taken) ? local : m.accountLabel;
      return [m.key, { organization: organizationLabelParts(m.organizationLabel).label, account }];
    }),
  );
  const texts = new Map<string, number>();
  for (const name of brief.values()) {
    const text = readsAs(membershipNameText(name));
    texts.set(text, (texts.get(text) ?? 0) + 1);
  }
  return new Map(
    memberships.map((m) => {
      const name = brief.get(m.key)!;
      const alike =
        name.account !== null && (texts.get(readsAs(membershipNameText(name))) ?? 0) > 1;
      return [m.key, alike ? { organization: m.organizationLabel, account: m.accountLabel } : name];
    }),
  );
}

// A name as a glance tells it apart: canonically equal characters alike (the
// Kelvin sign is a K), and case ignored (`Straße` reads as STRASSE does), so
// two names that differ only by case are drawn whole: a case-only difference
// is too slight to tell two Memberships apart by.
function readsAs(text: string): string {
  return text.normalize("NFC").toUpperCase();
}

// An email address's local part, null for any other label.
function emailLocalPart(label: string): string | null {
  return /^([^\s@]+)@[^\s@]+$/.exec(label)?.[1] ?? null;
}

function rankedRow(m: ScopeMembershipReading, name: MembershipName, now: number): RankedPopoutRow {
  const limitState = membershipLimitState(m.connection, m.limits, m.reading);
  const numbers = limitState === "readable" || limitState === "stale";
  const window = numbers ? mostUsedWindow(m.reading, now) : null;
  const state: RankedPopoutRowState =
    limitState === "readable" && window === null ? "idle" : limitState;
  return {
    key: m.key,
    name,
    label: m.label,
    state,
    pct: window === null ? null : Math.round(window.utilizationPct),
    windowTag: window === null ? null : windowTag(window.kind),
    tone: state === "readable" && window !== null ? usageTone(window.utilizationPct) : null,
  };
}

// The `N more` row over the Memberships past the rows: Live's board foot's
// rule (`restOf`, `restPill`) at the Popout's width, on one line.
function moreOf(rest: readonly RankedPopoutRow[]): RankedPopoutMore {
  const hot = rest.filter((r) => r.tone === "bad").length;
  const read = rest.map((r) => r.pct).filter((p): p is number => p !== null);
  const note =
    hot > 0
      ? `${hot} at ${USE_BAD_PCT}% or more`
      : read.length > 0
        ? `none above ${Math.max(...read)}%`
        : null;
  const count = `${rest.length} more`;
  return { text: note === null ? count : `${count}, ${note}`, hot: hot > 0 };
}

// --- ChatGPT on the Popout (#801, ADR-0168 §7) --------------------------------
//
// While the Scope holds a ChatGPT Membership the Popout reads it beside
// Claude's, by Map 6's rules (`./tray-membership.ts`). Two or more
// Memberships, either Provider's, are the ranked Popout over both
// (`trayRankedPopoutView`), each row and the head led by its Provider's mark
// while both Providers show; a ChatGPT Membership alone is the
// one-Membership Popout of its windows (`chatgptPopoutView`): `5-hour`,
// `Weekly`, `30-day`, then its `Credits` line. Board 10's forms. No extra
// bucket's window and no Credit limit is shown (ADR-0173).
// A Scope that holds none is drawn as before, by `popoutView` and
// `rankedPopoutView`.

// A tray window's kind as Claude's, or null for a ChatGPT window of another
// length, which no Claude row stands for.
export function liveKindOf(kind: TrayWindowKind): LiveWindowKind | null {
  return kind === "named" ? null : kind;
}

// The head's window and reset: Claude's words (`Weekly limit`, `Fable
// limit`), a ChatGPT window's by its name (`Weekly limit`, `30-day limit`).
function trayWindowMeta(w: TrayWindow, provider: Provider, now: number): string {
  const label =
    provider === ANTHROPIC_PROVIDER && liveKindOf(w.kind) !== null
      ? rowLabel(liveKindOf(w.kind)!, w.model)
      : `${chatgptTrayWindowName(w)} limit`;
  return `${label}, resets in ${resetIn(w.resetAtMs - now)}`;
}

// Why a ChatGPT Membership has no figure to lead with (ADR-0168 §4's words):
// none read yet, Unreadable, credits alone or nothing shown at all (no
// supported limit, ADR-0173), or a window whose reset passed with no reading
// since; else `Nothing used`, as an idle Claude window.
export function chatgptIdleNote(m: ChatgptTrayMembership, now: number): string {
  const { reading, readability } = m.status;
  if (reading === null) return "No reading yet";
  if (readability === "unreadable") return "Not readable now";
  const answer = chatgptLimitsAnswerOf(reading);
  if (answer !== "windows") return answer === "credits-only" ? "Credits only" : "No limits";
  const unread = chatgptTrayWindows(m, now).find(
    (w) => w.pct === null && w.readAt !== null && Date.parse(w.readAt) < w.resetAtMs,
  );
  if (unread !== undefined) {
    const ago = formatRelativeTime(new Date(unread.resetAtMs).toISOString(), now);
    return `${chatgptTrayWindowName(unread)} reset ${ago}, no reading since`;
  }
  return "Nothing used";
}

// The Membership a tray head describes: the most used driving one; else an
// idle one, Claude's by `headMembership`'s rule, then a ChatGPT one that is
// not Unreadable and holds a reading; else none.
function trayHeadMembership<T extends TrayMembership>(
  memberships: readonly T[],
  now: number,
): { live: boolean; membership: T } | null {
  const [top] = trayLiveDrivers(memberships, now);
  if (top !== undefined) return { live: true, membership: top };
  const claudeReadable = (m: T): boolean =>
    m.provider === ANTHROPIC_PROVIDER &&
    membershipReadability(m.connection, m.limits) === "readable";
  const idle =
    memberships.find(
      (m) => claudeReadable(m) && m.provider === ANTHROPIC_PROVIDER && m.limits === "windows",
    ) ??
    memberships.find(claudeReadable) ??
    memberships.find(
      (m) =>
        m.provider === OPENAI_PROVIDER &&
        m.status.readability !== "unreadable" &&
        m.status.reading !== null,
    );
  return idle === undefined ? null : { live: false, membership: idle };
}

// Whether a set of tray Memberships shows both Providers: each row and the
// head then lead with their mark.
function providersShown(memberships: readonly TrayMembership[]): boolean {
  return new Set(memberships.map((m) => m.provider)).size > 1;
}

function trayHeadOf(
  memberships: readonly TrayMembership[],
  now: number,
  nameOf: (m: TrayMembership) => MembershipName,
  titleOf: (m: TrayMembership) => string | undefined,
  marked: boolean,
): PopoutHead {
  const picked = trayHeadMembership(memberships, now);
  if (picked === null) return { kind: "none" };
  const { membership: top } = picked;
  const mark = marked ? { provider: top.provider } : {};
  if (!picked.live) {
    return {
      kind: "idle",
      name: nameOf(top),
      title: titleOf(top),
      key: top.key,
      ...(top.provider === OPENAI_PROVIDER ? { note: chatgptIdleNote(top, now) } : {}),
      ...mark,
    };
  }
  const window = trayTopWindow(top, now)!;
  const pct = Math.round(window.pct!);
  return {
    kind: "figure",
    name: nameOf(top),
    title: titleOf(top),
    key: top.key,
    window: window.kind,
    pct,
    valueText: `${pct}%`,
    metaText: trayWindowMeta(window, top.provider, now),
    tone: usageTone(window.pct),
    ...mark,
  };
}

// The Memberships the ranked rows and `N more` take past the head's.
function trayRankedRest<T extends TrayMembership>(
  memberships: readonly T[],
  now: number,
): { rows: T[]; rest: T[] } {
  const named = trayHeadMembership(memberships, now)?.membership.key ?? null;
  const ranked = rankTray(memberships, now).filter((m) => m.key !== named);
  return { rows: ranked.slice(0, RANKED_POPOUT_ROWS), rest: ranked.slice(RANKED_POPOUT_ROWS) };
}

// The ranked Popout's lines over both Providers, as `rankedPopoutLines`
// counts Claude's: the shell sizes the window by it (`/api/readout`'s
// `popoutLimitRows`).
export function trayRankedPopoutLines(memberships: readonly TrayMembership[], now: number): number {
  const { rows, rest } = trayRankedRest(memberships, now);
  return rows.length + (rest.length > 0 ? 1 : 0);
}

// A ChatGPT Membership's ranked row (board 10): its most used live window's
// percent and tag while it drives; else `no reading yet`, `not readable now`,
// `credits only` (no window shown, ADR-0173) or, every window reset with no
// reading since, an em dash.
function chatgptRankedRow(
  m: ChatgptTrayMembership,
  name: MembershipName,
  now: number,
): RankedPopoutRow {
  const { reading, readability } = m.status;
  const window = trayTopWindow(m, now);
  const answer = chatgptLimitsAnswerOf(reading);
  const state: RankedPopoutRowState =
    reading === null
      ? "no-reading"
      : readability === "unreadable"
        ? "unreadable"
        : window !== null
          ? "readable"
          : answer === "credits-only"
            ? "credits-only"
            : answer === "none"
              ? "no-limits"
              : "idle";
  const shown = state === "readable" ? window : null;
  return {
    key: m.key,
    name,
    label: m.label,
    state,
    pct: shown === null ? null : Math.round(shown.pct!),
    windowTag: shown === null ? null : trayWindowTag(shown.kind),
    tone: shown === null ? null : usageTone(shown.pct),
  };
}

export type TrayRankedPopoutViewInput = Omit<RankedPopoutViewInput, "memberships"> & {
  memberships: readonly TrayMembership[];
};

// The ranked Popout over both Providers' Memberships: `rankedPopoutView`'s
// head, rows and `N more` by the one most used order, each named within its
// own Provider (`popoutNames`), its mark telling the two apart.
export function trayRankedPopoutView(input: TrayRankedPopoutViewInput): RankedPopoutViewState {
  const settled = ladder(input);
  if (settled !== null) return settled;

  const { memberships, now } = input;
  const names = new Map<string, MembershipName>([
    ...popoutNames(memberships.filter((m) => m.provider === ANTHROPIC_PROVIDER)),
    ...popoutNames(memberships.filter((m) => m.provider === OPENAI_PROVIDER)),
  ]);
  const nameOf = (m: TrayMembership): MembershipName => names.get(m.key)!;
  const marked = providersShown(memberships);
  const mark = (m: TrayMembership): { provider?: Provider } =>
    marked ? { provider: m.provider } : {};
  const head = trayHeadOf(memberships, now, nameOf, (m) => m.label, marked);
  const { rows, rest } = trayRankedRest(memberships, now);
  const row = (m: TrayMembership): RankedPopoutRow => ({
    ...(m.provider === ANTHROPIC_PROVIDER
      ? rankedRow(m, nameOf(m), now)
      : chatgptRankedRow(m, nameOf(m), now)),
    ...mark(m),
  });
  return {
    kind: "ranked",
    head,
    rows: rows.map(row),
    more: rest.length === 0 ? null : moreOf(rest.map(row)),
    ...todayRow(input),
  };
}

// The one-Membership ChatGPT Popout's rows (board 10): every shown window
// (ADR-0173), the head's left out (ADR-0163 §1), then the `Credits` line
// while a balance shows. An Unreadable Membership's draw `—`, as an
// unreadable Claude reading's do.
export function chatgptPopoutRows(m: ChatgptTrayMembership, now: number): PopoutLimitRow[] {
  const head = trayDrives(m, now) ? trayTopWindow(m, now)!.key : null;
  const readable = m.status.readability !== "unreadable";
  const rows: PopoutLimitRow[] = chatgptTrayWindows(m, now)
    .filter((w) => w.key !== head)
    .map((w) => ({
      kind: w.kind,
      key: w.key,
      label: chatgptTrayWindowName(w),
      pct: readable && w.pct !== null ? Math.round(w.pct) : null,
      note: null,
    }));
  const credits = m.status.reading?.credits;
  if (credits !== undefined) {
    rows.push({
      kind: "credits",
      key: "credits",
      label: "Credits",
      pct: null,
      note: null,
      valueText: chatgptCreditsFigure(credits),
    });
  }
  return rows;
}

export type ChatgptPopoutViewInput = Omit<RankedPopoutViewInput, "memberships"> & {
  membership: ChatgptTrayMembership;
};

// The Popout of one ChatGPT Membership: its most used window as the head,
// else an em dash over why (`chatgptIdleNote`: `Credits only` on a
// credits-only install), then its other windows and its Credits line, then
// Today. Named by its workspace, as Claude's one-Membership head is by its
// Organization.
export function chatgptPopoutView(input: ChatgptPopoutViewInput): PopoutViewState {
  const settled = ladder(input);
  if (settled !== null) return settled;
  const { membership: m, now } = input;
  const name: MembershipName = { organization: m.organizationLabel, account: null };
  const picked = trayHeadOf(
    [m],
    now,
    () => name,
    () => undefined,
    false,
  );
  // Never the `Connect an account` inset, Claude's: a ChatGPT Membership has
  // no key to connect, so its head always names it and says why.
  const head: PopoutHead =
    picked.kind === "none"
      ? { kind: "idle", name, key: m.key, note: chatgptIdleNote(m, now) }
      : picked;
  return { kind: "dash", head, rows: chatgptPopoutRows(m, now), ...todayRow(input) };
}

// What the first-launch inset waits for, by the Providers tracked: Claude
// Code's first session, Codex's, or either's.
export function popoutNoDataWords(providers: readonly Provider[]): string {
  const claude = providers.includes(ANTHROPIC_PROVIDER);
  const codex = providers.includes(OPENAI_PROVIDER);
  const tool = claude && codex ? "Claude Code or Codex" : codex ? "Codex" : "Claude Code";
  return `No usage yet — MaxPrice is waiting for your first ${tool} session.`;
}

// The Popout's lines under its head over a tray set (`trayMemberships`): a
// ChatGPT Membership alone is the Popout of its windows, two or more the
// ranked Popout. The sidecar sends it as `/api/readout`'s `popoutLimitRows`.
export function trayPopoutLines(memberships: readonly TrayMembership[], now: number): number {
  const [only] = memberships;
  if (memberships.length === 1 && only !== undefined && only.provider === OPENAI_PROVIDER) {
    return chatgptPopoutRows(only, now).length;
  }
  return trayRankedPopoutLines(memberships, now);
}
