import {
  CHATGPT_WINDOW_LENGTHS,
  type ChatgptCleared,
  type ChatgptCredits,
  type ChatgptLimitsAnswer,
  type ChatgptLiveReading,
  type ChatgptMembershipStatus,
  type ChatgptUsageSample,
  type ChatgptWindow,
  type ChatgptWindowLength,
} from "./chatgpt-limits";
import type { UsageWindow } from "./usage-limits";

// The ChatGPT reading model (#829, ADR-0152 §2–§4, ADR-0154 §1–§6): what a
// reading from either reader becomes, how one Membership's readings join, and
// what its Usage history keeps of each. Pure: the sidecar's Logged readings
// (`engine/codex/readings.ts`), the app-server read (#830) and the Hub (#831)
// feed it; `chatgpt-phrase.ts` words what it holds.

// One ChatGPT Membership, as every reading is filed: the login's Account (its
// `chatgpt_user_id`) in one workspace.
export type ChatgptMembershipRef = { accountUuid: string; organizationUuid: string };

// A Membership's key wherever readings or lines are held by Membership.
export function chatgptMembershipKey(m: ChatgptMembershipRef): string {
  return `${m.accountUuid}\u0000${m.organizationUuid}`;
}

// Each length's nominal minutes (ADR-0152 §3).
const CHATGPT_WINDOW_MINUTES: Readonly<Record<ChatgptWindowLength, number>> = {
  "five-hour": 300,
  daily: 1_440,
  weekly: 10_080,
  "thirty-day": 43_200,
  yearly: 525_600,
};

// A window is named by its duration within ±5%, as Codex labels it.
const LENGTH_TOLERANCE = 0.05;

// The length a window's minutes name, or null when they name none of the five
// (or there are none): such a window has no name but its position, which is
// never shown (`primary`, `secondary`), so no reader keeps it.
export function chatgptWindowLength(
  minutes: number | null | undefined,
): ChatgptWindowLength | null {
  if (minutes == null || !(minutes > 0)) return null;
  for (const length of CHATGPT_WINDOW_LENGTHS) {
    const nominal = CHATGPT_WINDOW_MINUTES[length];
    if (Math.abs(minutes - nominal) <= nominal * LENGTH_TOLERANCE) return length;
  }
  return null;
}

// ---------------------------------------------------------------------------
// One bucket's snapshot, as both readers report it
// ---------------------------------------------------------------------------

// Both readers report a reading as Codex's `RateLimitSnapshot`: a bucket
// (`limitId`, `limitName`), two positional windows, and credits. A Logged
// reading carries one bucket per `token_count` (`engine/codex/readings.ts`),
// an app-server read every bucket at once (`@maxprice/usage-core`'s
// `codex-app-server.ts`); each names its windows, buckets and credits here, so
// the two readers never disagree on a name.

// One positional window: `usedPercent`, its length in minutes, and its reset
// in Unix seconds, as Codex sends them.
export type ChatgptSnapshotWindow = {
  usedPercent: number;
  windowMinutes: number | null;
  resetsAt: number | null;
};

// Credits as Codex sends them (`balance` a decimal string, or none).
export type ChatgptSnapshotCredits = {
  hasCredits: boolean;
  unlimited: boolean;
  balance: string | null;
};

// The bucket every plan reports, whose windows are the plan's own: a reading
// naming no `limit_id` predates extra buckets and is this one.
export const CODEX_MAIN_BUCKET = "codex";

// The label an extra bucket's windows wear (ADR-0152 §3): the name ChatGPT
// gives it, else its id; undefined for the plan's own bucket.
export function chatgptBucketLabel(
  limitId: string | null,
  limitName: string | null,
): string | undefined {
  if (limitId === null || limitId === CODEX_MAIN_BUCKET) return undefined;
  return limitName !== null && limitName !== "" ? limitName : limitId;
}

// One window as the model keeps it (ADR-0152 §3): named by its length, after
// its extra bucket's label. A window with no reset is not in flight and holds
// no reading, as an idle Claude window holds none, and neither does one whose
// reset names no instant. One whose minutes name none of the five lengths is
// named by its bucket alone; on the plan's own bucket it has no name but its
// position, so it is not kept.
export function chatgptWindowOf(
  window: ChatgptSnapshotWindow | null,
  bucket: string | undefined,
): ChatgptWindow | null {
  if (window === null || window.resetsAt === null) return null;
  const length = chatgptWindowLength(window.windowMinutes);
  const reset = new Date(window.resetsAt * 1000);
  if ((length === null && bucket === undefined) || Number.isNaN(reset.getTime())) return null;
  return {
    utilizationPct: window.usedPercent,
    resetAt: reset.toISOString(),
    ...(length === null ? {} : { length }),
    ...(bucket === undefined ? {} : { bucket }),
  };
}

// A reading's credits (ADR-0154 §1): undefined when it carried none, null
// when they show nothing (neither `hasCredits` nor `unlimited`), else the
// balance as sent.
export function chatgptCreditsOf(
  credits: ChatgptSnapshotCredits | null,
): ChatgptCredits | null | undefined {
  if (credits === null) return undefined;
  if (!credits.hasCredits && !credits.unlimited) return null;
  return {
    balance: credits.balance === null || credits.balance === "" ? null : credits.balance,
    unlimited: credits.unlimited,
  };
}

// A reading older than this shows its read time (ADR-0152 §4: Codex's own
// staleness threshold). No ChatGPT reading is ever marked stale.
export const CHATGPT_READ_TIME_AFTER_MS = 15 * 60_000;

// A Membership's Usage history takes a line a minute at most (ADR-0145 §3).
export const CHATGPT_LINE_CADENCE_MS = 60_000;

// One reading from either reader, as the model takes it. `windows` are the
// windows it reports, each named; a window it does not report is no word
// about that window. `creditLimit` is undefined when the reader never carries
// one (a Logged reading), null when it reported none (an app-server read with
// no `individualLimit`, which removes the one held). `credits` is undefined
// when the reading carried no credits, null when it did and they show nothing
// (`hasCredits` and `unlimited` both false), else the shown balance.
// `readAt` is the instant it was read, `toISOString()`'s fixed width.
export type ChatgptReadingInput = {
  readAt: string;
  windows: readonly ChatgptWindow[];
  creditLimit?: UsageWindow | null;
  credits?: ChatgptCredits | null;
};

// A window's identity within one Membership: its bucket and its length.
function chatgptWindowKey(window: Pick<ChatgptWindow, "bucket" | "length">): string {
  return `${window.bucket ?? ""}\u0000${window.length ?? ""}`;
}

const LENGTH_ORDER = new Map<string, number>(CHATGPT_WINDOW_LENGTHS.map((l, i) => [l, i]));

// The order every surface lists windows in (ADR-0154 §7): the plan's own
// windows by length, then each extra bucket's, by its name, each by length.
export function compareChatgptWindows(
  a: Pick<ChatgptWindow, "bucket" | "length">,
  b: Pick<ChatgptWindow, "bucket" | "length">,
): number {
  if (a.bucket !== b.bucket) {
    if (a.bucket === undefined) return -1;
    if (b.bucket === undefined) return 1;
    return a.bucket < b.bucket ? -1 : 1;
  }
  const rank = (w: Pick<ChatgptWindow, "length">): number =>
    w.length === undefined ? CHATGPT_WINDOW_LENGTHS.length : LENGTH_ORDER.get(w.length)!;
  return rank(a) - rank(b);
}

/**
 * One Membership's live reading with `input` joined in (ADR-0154 §5): each
 * window, the Credit limit and the balance take the newest reading that
 * reports them, a tie going to `input`, and an item `input` does not report is
 * kept as it was. A new object; `live` is not touched.
 */
export function mergeChatgptReading(
  live: ChatgptLiveReading | null,
  input: ChatgptReadingInput,
): ChatgptLiveReading {
  const { readAt } = input;
  const windows = new Map((live?.windows ?? []).map((w) => [chatgptWindowKey(w), w]));
  for (const window of input.windows) {
    const key = chatgptWindowKey(window);
    const held = windows.get(key);
    if (held === undefined || held.readAt <= readAt) windows.set(key, { ...window, readAt });
  }
  let creditLimit = live?.creditLimit;
  if (
    input.creditLimit !== undefined &&
    (creditLimit === undefined || creditLimit.readAt <= readAt)
  ) {
    creditLimit = input.creditLimit === null ? undefined : { ...input.creditLimit, readAt };
  }
  let credits = live?.credits;
  if (input.credits !== undefined && (credits === undefined || credits.readAt <= readAt)) {
    credits = input.credits === null ? undefined : { ...input.credits, readAt };
  }
  return {
    windows: [...windows.values()].sort(compareChatgptWindows),
    ...(creditLimit === undefined ? {} : { creditLimit }),
    ...(credits === undefined ? {} : { credits }),
  };
}

/**
 * Several live readings of one Membership joined (ADR-0154 §5, ADR-0155 §5,
 * §11): each window, the Credit limit and the balance from the part that
 * read it newest, a tie going to the earlier part; then the Credit limit and
 * the balance dropped when a part took them away after they were read
 * (`cleared`). What a Hub serves of the readings its machines report.
 */
export function joinChatgptReadings(
  parts: readonly { reading: ChatgptLiveReading; cleared?: ChatgptCleared }[],
): ChatgptLiveReading {
  const windows = new Map<string, ChatgptLiveReading["windows"][number]>();
  let creditLimit: ChatgptLiveReading["creditLimit"];
  let credits: ChatgptLiveReading["credits"];
  const cleared: ChatgptCleared = {};
  const newer = (a: string | undefined, b: string | undefined): string | undefined =>
    a === undefined ? b : b === undefined || a >= b ? a : b;
  for (const { reading, cleared: gone } of parts) {
    for (const window of reading.windows) {
      const key = chatgptWindowKey(window);
      const held = windows.get(key);
      if (held === undefined || held.readAt < window.readAt) windows.set(key, window);
    }
    if (
      reading.creditLimit !== undefined &&
      (creditLimit === undefined || creditLimit.readAt < reading.creditLimit.readAt)
    ) {
      creditLimit = reading.creditLimit;
    }
    if (
      reading.credits !== undefined &&
      (credits === undefined || credits.readAt < reading.credits.readAt)
    ) {
      credits = reading.credits;
    }
    cleared.creditLimit = newer(cleared.creditLimit, gone?.creditLimit);
    cleared.credits = newer(cleared.credits, gone?.credits);
  }
  if (creditLimit !== undefined && cleared.creditLimit !== undefined) {
    if (creditLimit.readAt < cleared.creditLimit) creditLimit = undefined;
  }
  if (credits !== undefined && cleared.credits !== undefined) {
    if (credits.readAt < cleared.credits) credits = undefined;
  }
  return {
    windows: [...windows.values()].sort(compareChatgptWindows),
    ...(creditLimit === undefined ? {} : { creditLimit }),
    ...(credits === undefined ? {} : { credits }),
  };
}

const inFlightAt = (window: UsageWindow, at: number): boolean => Date.parse(window.resetAt) > at;

/**
 * The Usage sample a reading writes (ADR-0145 §2, ADR-0154 §6): the windows
 * in flight when it was read, the Credit limit while in flight, and a shown
 * balance; null when it holds none of them, which writes no line. One line is
 * one read, so it holds the reading's own items, never the joined state.
 */
export function chatgptSampleOf(
  membership: ChatgptMembershipRef,
  input: ChatgptReadingInput,
): ChatgptUsageSample | null {
  const at = Date.parse(input.readAt);
  const windows = input.windows.filter((w) => inFlightAt(w, at)).sort(compareChatgptWindows);
  const creditLimit =
    input.creditLimit != null && inFlightAt(input.creditLimit, at) ? input.creditLimit : undefined;
  const credits = input.credits ?? undefined;
  if (windows.length === 0 && creditLimit === undefined && credits === undefined) return null;
  // The schema's key order, which is the line's byte order on disk.
  return {
    provider: "openai",
    capturedAt: input.readAt,
    windows,
    ...(creditLimit === undefined ? {} : { creditLimit }),
    ...(credits === undefined ? {} : { credits }),
    organizationUuid: membership.organizationUuid,
    accountUuid: membership.accountUuid,
  };
}

// What every surface shows of a ChatGPT reading (#876, ADR-0173): the
// windows of the plan's own bucket, those with no `bucket` label, and the
// balance. An extra bucket's windows (per model or per feature: a reading
// cannot tell which) and the Credit limit are still read, joined, recorded in
// the Usage history and carried by hub protocol 9 and the ChatGPT report, but
// no surface shows, names, counts or ranks them. A plan's own window always
// has a length (`chatgptWindowOf` keeps no other), so a shown one is named by
// it alone.
export type ChatgptShownWindow = Omit<
  ChatgptLiveReading["windows"][number],
  "bucket" | "length"
> & {
  length: ChatgptWindowLength;
};
export type ChatgptShownReading = {
  windows: ChatgptShownWindow[];
  credits?: ChatgptLiveReading["credits"];
};

const isShownWindow = (w: ChatgptLiveReading["windows"][number]): w is ChatgptShownWindow =>
  w.bucket === undefined && w.length !== undefined;

/**
 * The items of `reading` a surface shows (ADR-0173): its plan's own windows,
 * in the order every surface lists them, and its balance. A new object;
 * `reading` is not touched. A shown reading is a live reading too, so the
 * rule may be applied again, to the same result.
 */
export function chatgptShownReading(reading: ChatgptLiveReading): ChatgptShownReading {
  return {
    windows: reading.windows.filter(isShownWindow).sort(compareChatgptWindows),
    ...(reading.credits === undefined ? {} : { credits: reading.credits }),
  };
}

// The Limits answer a reading carries where it leaves this machine or the Hub
// (ADR-0154 §2, ADR-0155 §10): `windows` while it holds any window or the
// Credit limit, hidden ones included, `credits-only` while it holds a shown
// balance alone, `none` while it holds nothing; null with no reading. Hub
// protocol 9 and the ChatGPT report carry it as they did before ADR-0173;
// no surface shows it (`chatgptShownAnswer`).
export function chatgptCarriedAnswerOf(
  reading: ChatgptLiveReading | null,
): Exclude<ChatgptLimitsAnswer, "error"> | null {
  if (reading === null) return null;
  if (reading.windows.length > 0 || reading.creditLimit !== undefined) return "windows";
  return reading.credits === undefined ? "none" : "credits-only";
}

// A live reading's Limits answer as every surface shows it (ADR-0173):
// `windows` while it shows a window, `credits-only` while it shows a balance
// alone, `none` while it shows neither; null with no reading. A window whose
// reset has passed is still held, shown as reset. A reading of an extra
// bucket or a Credit limit alone is credits only beside a balance, else no
// supported limit.
export function chatgptLimitsAnswerOf(
  reading: ChatgptLiveReading | null,
): Exclude<ChatgptLimitsAnswer, "error"> | null {
  return reading === null ? null : chatgptCarriedAnswerOf(chatgptShownReading(reading));
}

// A carried answer (a Hub's, ADR-0155 §10) as the surfaces show it beside
// the reading it came with: `windows` is answered again from what that
// reading shows, which may be a balance alone or nothing; every other answer
// stands, and so does `windows` with no reading to answer from.
export function chatgptShownAnswer<A extends ChatgptLimitsAnswer | null>(
  carried: A,
  reading: ChatgptLiveReading | null,
): A | Exclude<ChatgptLimitsAnswer, "error"> {
  if (carried !== "windows" || reading === null) return carried;
  return chatgptLimitsAnswerOf(reading)!;
}

// The status's ChatGPT entry (loopback, ADR-0154 §7), which holds the joined
// reading and its carried answer, as `maxprice live` and `maxprice status`
// show it (ADR-0173): its reading's shown items alone and its answer from
// them, in text and under `--json` alike, so a script reads what the text
// says. A new object, its keys in the entry's order.
export function chatgptShownStatus(m: ChatgptMembershipStatus): ChatgptMembershipStatus {
  return {
    ...m,
    limits: chatgptShownAnswer(m.limits, m.reading),
    reading: m.reading === null ? null : chatgptShownReading(m.reading),
  };
}

// Whether a held item's reset has passed (ADR-0152 §4): it shows as reset at
// that time, never 0%, and drives neither the Readout nor Most used.
export function chatgptWindowReset(window: UsageWindow, nowMs: number): boolean {
  return !inFlightAt(window, nowMs);
}

// Whether an item's read time shows: it was read more than 15 minutes ago.
export function chatgptReadTimeShows(readAt: string, nowMs: number): boolean {
  return nowMs - Date.parse(readAt) > CHATGPT_READ_TIME_AFTER_MS;
}

// The most used shown window's percent (`chatgptShownReading`), which
// orders ChatGPT Memberships as `mostUsedWindow` orders Claude's (ADR-0136
// §6, ADR-0173); null with no shown window whose reset is still ahead. An
// extra bucket's window and the Credit limit count for nothing.
export function chatgptMostUsedPct(
  reading: ChatgptLiveReading | null,
  nowMs: number,
): number | null {
  if (reading === null) return null;
  let best: number | null = null;
  for (const window of chatgptShownReading(reading).windows) {
    if (chatgptWindowReset(window, nowMs)) continue;
    if (best === null || window.utilizationPct > best) best = window.utilizationPct;
  }
  return best;
}
