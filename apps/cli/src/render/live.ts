import {
  abbreviate,
  LIMIT_STATE_WORDS,
  type MembershipLimitState,
  type MembershipWindow,
  membershipWindows,
  noFiveHourLimitWords,
  type OrganizationEntry,
  type TimeDisplay,
  type UsageReading,
  type WindowStates,
} from "@maxprice/shared";
import { terminalText } from "@maxprice/usage-core/terminal-text";
import { type ChatgptRow, chatgptRowPhrase } from "./chatgpt-limits";
import { limitsText, type MembershipRow, resetText, STALE, tonedPct } from "./membership-limits";
import type { Style } from "./style";
import type { Output } from "./table";

// `maxprice live`: the limits first, a line per window the plan reports, then
// Today (ADR-0142 §2, §7). A snapshot of what the tray popout reads, printed
// once: one Membership's limits as `Limits · <Organization> (<plan>)`, or,
// while the Scope holds two or more Memberships, a Limits line for each. The
// one Membership is the head Organization's projection while the Scope's
// multi-Membership set is empty, else the set's one Membership's own reading,
// which says its state as the Limits lines do (#763). A
// percent with no fresh reading prints `—` (ADR-0030), with no reset beside
// it. Nothing is estimated, and limits are never summed across Memberships.
// The panel is never truncated: its lines are short, and a pipe keeps them
// whole.
//
// While ChatGPT is a Tracked provider (#829), each Tracked ChatGPT Membership
// adds a line after Claude's limits, before Today: `ChatGPT` (or `ChatGPT ·
// <workspace>`, most used first) and its limits in the one phrase
// (`chatgptLimitsPhrase`).

// The popout's first-launch copy.
export const NO_DATA = "No usage yet — MaxPrice is waiting for your first Claude Code session.";
export const LIMITS = "Limits";
const DASH = "—";

// The key column's least width: `5-hour limit` and two spaces. A longer key,
// a model's limit or a Membership's name, widens the whole column.
const KEY_MIN = 14;

type Line = { key: string; value: string };

// Today's cost and tokens, as the popout's Today row prints them.
export type LiveToday = { label: string; cost: number; tokens: number };

function todayLine(today: LiveToday, s: Style): Line {
  return {
    key: terminalText(today.label),
    value: `${s.bold(`$${today.cost.toFixed(2)}`)}  ${s.dim(`${abbreviate(today.tokens)} tok`)}`,
  };
}

// Lines under one key column.
function rowsAt(lines: readonly Line[], s: Style): string[] {
  const width = Math.max(KEY_MIN, ...lines.map((l) => Bun.stringWidth(l.key) + 2));
  return lines.map(
    (l) => `  ${s.dim(l.key)}${" ".repeat(width - Bun.stringWidth(l.key))}${l.value}`,
  );
}

// --- One Membership ------------------------------------------------------------

export type LiveReport = {
  // The corpus is scanned and empty: the popout's first-launch copy.
  noData: boolean;
  // The Organization whose limits print: the Head membership's
  // (`scope-head.ts`), or the set's one Membership's (`membership`). Its
  // uuid, its label over the whole roster, its plan word, and what its last
  // read said of each window. Null with no Home.
  organization: {
    uuid: string;
    label: string;
    plan: string | null;
    windowStates: WindowStates | null;
  } | null;
  // Its usage current's reading, null when it holds none. It names the
  // windows the plan reports, a Model-scoped one included.
  reading: Pick<UsageReading, "fiveHour" | "weekly" | "weeklyModel"> | null;
  // The limits connection is up. Down, no percent is fresh (ADR-0030): every
  // window prints —.
  connected: boolean;
  // The Scope's multi-Membership set holds one Membership (#763): its state
  // (`membershipLimitState`), `reading` its own and `connected` whether it is
  // Readable. Readable, the windows print as a connected head's do; an expired
  // key's last reading prints each percent marked stale, with no reset; any
  // other state prints its words on every window's line, as the Limits
  // lines say it (`LIMIT_STATE_WORDS`). Absent for the head Organization.
  membership?: MembershipLimitState;
  today: LiveToday;
  // The Tracked ChatGPT Memberships (`chatgptRows`), none while ChatGPT is
  // excluded or the Scope spans no ChatGPT Membership.
  chatgpt: readonly ChatgptRow[];
  now: number;
  display: TimeDisplay;
  // Whether the Scope spans Claude (#828, ADR-0156 §3): false, as under
  // `--provider chatgpt`, no Claude limit prints, and the panel is `Limits`,
  // the ChatGPT lines and Today. Absent is true.
  claude?: boolean;
};

// One line per ChatGPT Membership, its name and its phrase.
function chatgptLimitLines(
  rows: readonly ChatgptRow[],
  options: { now: number; display: TimeDisplay },
  s: Style,
): Line[] {
  return rows.map((row) => ({
    key: terminalText(row.label),
    value: chatgptRowPhrase(row, { ...options, style: s, toned: true }),
  }));
}

// The header: `Limits · <Organization> (<plan>)`, the plan only where the
// label is not already the plan word, as Settings' account cards print it.
function limitsTitle(organization: LiveReport["organization"]): string {
  if (organization === null) return LIMITS;
  const { label, plan } = organization;
  const tag = plan === null || plan === label ? "" : ` (${terminalText(plan)})`;
  return `${LIMITS} · ${terminalText(label)}${tag}`;
}

function windowKey(w: MembershipWindow): string {
  if (w.kind === "fiveHour") return "5-hour limit";
  if (w.kind === "weekly") return "Weekly limit";
  // Labelled from the wire (`Fable limit`); a Model-scoped window always
  // names its model.
  return `${terminalText(w.model ?? "Model")} limit`;
}

// A window's value: its percent and reset while fresh, else —; for the
// set's one Membership, its state's words where it is not readable.
function windowValue(w: MembershipWindow, report: LiveReport, s: Style): string {
  const state = report.membership ?? "readable";
  if (state === "stale") {
    return s.dim(`${w.pct === null ? DASH : `${Math.round(w.pct)}%`} · ${STALE}`);
  }
  if (state !== "readable") return s.dim(LIMIT_STATE_WORDS[state]);
  if (!report.connected || w.pct === null || w.resetAtMs === null) return s.dim(DASH);
  const reset = resetText(w.kind, w.resetAtMs, report.now, report.display);
  return `${tonedPct(Math.round(w.pct), true, s)}  ${s.dim(reset)}`;
}

// The first-launch copy shows only while no ChatGPT Membership holds a
// reading either: Codex can write a reading before any usage.
const empty = (report: { noData: boolean; chatgpt: readonly ChatgptRow[] }): boolean =>
  report.noData && report.chatgpt.every((row) => row.reading === null);

export function renderLive(report: LiveReport, out: Output): string {
  if (empty(report)) return `${NO_DATA}\n`;
  const s = out.style;
  const { organization, now, display } = report;
  if (report.claude === false) {
    const lines = [
      ...chatgptLimitLines(report.chatgpt, { now, display }, s),
      todayLine(report.today, s),
    ];
    return [s.bold(LIMITS), ...rowsAt(lines, s)].join("\n") + "\n";
  }
  const states = organization?.windowStates ?? null;
  const windows = membershipWindows(
    report.reading,
    organization?.uuid ?? "",
    (_, window) => states?.[window],
    now,
  );
  const lines: Line[] = windows.map((w) => ({
    key: windowKey(w),
    value: windowValue(w, report, s),
  }));
  // A plan with no 5-hour limit says so where the limit would be (ADR-0142 §2),
  // unless no window prints and the one Membership has a state's words to
  // say (an Organization reporting no limit has neither window), which then
  // stand there instead.
  if (organization?.windowStates?.fiveHour === "absent") {
    const state = report.membership ?? "readable";
    const words =
      windows.length === 0 && state !== "readable" && state !== "stale"
        ? LIMIT_STATE_WORDS[state]
        : noFiveHourLimitWords(organization.plan);
    lines.unshift({ key: "5-hour limit", value: s.dim(words) });
  }
  lines.push(...chatgptLimitLines(report.chatgpt, { now, display }, s));
  lines.push(todayLine(report.today, s));
  return [s.bold(limitsTitle(organization)), ...rowsAt(lines, s)].join("\n") + "\n";
}

// --- Several Memberships (ADR-0140 §3, #642) ----------------------------------
//
// While the Scope holds two or more of the Memberships the Desktop's ranked
// Popout lists, `Limits`, then a line per Membership in the Scope, most used
// first, every window with its reset, `no 5-hour limit` where its plan has
// none, an expired key's last reading marked `stale`, else its state's words;
// then Today, the Scope's day, named for the Scope.

export type RankedLiveReport = {
  noData: boolean;
  // Every Membership in the Scope, most used first.
  rows: readonly MembershipRow[];
  roster: readonly OrganizationEntry[];
  // The header's scope label, which Today's key carries.
  scopeLabel: string | null;
  today: Omit<LiveToday, "label">;
  chatgpt: readonly ChatgptRow[];
  now: number;
  display: TimeDisplay;
};

export function renderRankedLive(report: RankedLiveReport, out: Output): string {
  if (empty(report)) return `${NO_DATA}\n`;
  const s = out.style;
  const options = { roster: report.roster, now: report.now, display: report.display };
  const limits: Line[] = [
    ...report.rows.map((row) => ({
      key: terminalText(row.label),
      value: limitsText(row, options, s),
    })),
    ...chatgptLimitLines(report.chatgpt, { now: report.now, display: report.display }, s),
  ];
  const label = report.scopeLabel === null ? "Today" : `Today · ${report.scopeLabel}`;
  const listed = rowsAt([...limits, todayLine({ ...report.today, label }, s)], s);
  return [s.bold(LIMITS), ...listed.slice(0, -1), "", listed.at(-1)!].join("\n") + "\n";
}
