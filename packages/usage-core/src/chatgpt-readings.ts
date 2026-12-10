import {
  CHATGPT_LINE_CADENCE_MS,
  chatgptMembershipKey as keyOf,
  type ChatgptMembershipRef,
  chatgptSampleOf,
  isChatgptSample,
  mergeChatgptReading,
  type ChatgptCleared,
  type ChatgptLiveReading,
  type ChatgptReadingInput,
  type ChatgptUsageSample,
} from "@maxprice/shared";
import type { SampleStore } from "./sample-store";

// Each ChatGPT Membership's live reading, and the Usage history lines its
// readings write (#829, ADR-0152 §4, ADR-0154 §5–§6). Either reader feeds it
// one reading at a time, filed by the Membership it reads: the sidecar's
// Logged readings (`chatgpt-limits.ts`), and the app-server read (#830).
//
//   - The newest reading wins per item (`mergeChatgptReading`), so the order
//     readings arrive in decides nothing. A reading that reported a balance
//     showing nothing, or no Credit limit, took that item away; when it did is
//     kept, so an older reading of the item arriving after it (a Codex home
//     added later) does not bring it back.
//   - A Membership this process has read nothing of shows what its history
//     holds (ADR-0155 §12): every line of it joined as a reading, so each item
//     is the newest line that reports it, and an item only an older line holds
//     (a Credit limit read before a restart, under a later Logged reading's
//     line) stays. The first reading it joins starts from that, so the item
//     stays until a newer reading of it. A line cannot say a reading showed no
//     balance, so a balance a later reading took away is back after a restart
//     until the next reading that carries credits.
//   - A reading writes its own line (`chatgptSampleOf`: one line is one read)
//     a minute or more after the Membership's newest line, and only while it
//     holds a window in flight or a shown balance. A reading older than that
//     line writes nothing, so reading the same logs again writes no line twice.

export type ChatgptReadings = {
  // Join one reading into its Membership's live reading, and append its line
  // when the minute allows. The history must have loaded (`SampleStore.ready`)
  // first: a line's minute is counted from the newest line it holds.
  record: (membership: ChatgptMembershipRef, input: ChatgptReadingInput) => void;
  // A Membership's live reading: what this process joined over its history,
  // else its history's lines joined; null with neither.
  reading: (membership: ChatgptMembershipRef) => ChatgptLiveReading | null;
  // Every Membership with a reading either way, in no order.
  memberships: () => ChatgptMembershipRef[];
  // Every Membership this process has recorded a reading of, with its live
  // reading and when a reading last took its Credit limit or balance away,
  // in no order: what a client reports to its Hub (#831, ADR-0155 §5). A
  // Membership its history alone holds is not among them: those lines came
  // from the machine that read them, or from the Hub itself.
  recorded: () => Array<{
    membership: ChatgptMembershipRef;
    reading: ChatgptLiveReading;
    cleared: ChatgptCleared;
  }>;
  // Forget every reading this process joined (the tracked sets moved and the
  // readings are fed again); the history keeps its lines.
  clear: () => void;
};

export function createChatgptReadings(opts: {
  store: Pick<SampleStore, "append" | "latestChatgptByMembership" | "history">;
}): ChatgptReadings {
  const { store } = opts;
  const live = new Map<
    string,
    {
      membership: ChatgptMembershipRef;
      reading: ChatgptLiveReading;
      // When the newest reading that took each item away was read.
      cleared: ChatgptCleared;
    }
  >();

  const newestLine = (key: string): ChatgptUsageSample | undefined =>
    store.latestChatgptByMembership().find((s) => keyOf(s) === key);

  // A Membership's lines joined as readings, kept until a newer line lands.
  const fromHistory = new Map<string, { newestAt: string; reading: ChatgptLiveReading }>();
  function historyReading(key: string): ChatgptLiveReading | null {
    const newest = newestLine(key);
    if (newest === undefined) return null;
    const held = fromHistory.get(key);
    if (held?.newestAt === newest.capturedAt) return held.reading;
    let reading: ChatgptLiveReading | null = null;
    for (const line of store.history()) {
      if (!isChatgptSample(line) || keyOf(line) !== key) continue;
      reading = mergeChatgptReading(reading, {
        readAt: line.capturedAt,
        windows: line.windows,
        ...(line.creditLimit === undefined ? {} : { creditLimit: line.creditLimit }),
        ...(line.credits === undefined ? {} : { credits: line.credits }),
      });
    }
    fromHistory.set(key, { newestAt: newest.capturedAt, reading: reading! });
    return reading;
  }

  return {
    record: (membership, input) => {
      const key = keyOf(membership);
      const line = chatgptSampleOf(membership, input);
      const newest = newestLine(key);
      const held = live.get(key);
      const before = held?.reading ?? historyReading(key);
      const cleared = { ...held?.cleared };
      // An item an older reading carries that a newer one took away stays away.
      let joined = input;
      for (const item of ["credits", "creditLimit"] as const) {
        const at = cleared[item];
        if (joined[item] != null && at !== undefined && joined.readAt < at) {
          joined = { ...joined };
          delete joined[item];
        }
        if (joined[item] === null && (at === undefined || at < joined.readAt)) {
          cleared[item] = joined.readAt;
        }
      }
      live.set(key, {
        membership: {
          accountUuid: membership.accountUuid,
          organizationUuid: membership.organizationUuid,
        },
        reading: mergeChatgptReading(before, joined),
        cleared,
      });
      if (
        line !== null &&
        (newest === undefined ||
          Date.parse(line.capturedAt) - Date.parse(newest.capturedAt) >= CHATGPT_LINE_CADENCE_MS)
      ) {
        store.append(line);
      }
    },
    reading: (membership) => {
      const key = keyOf(membership);
      const held = live.get(key);
      return held !== undefined ? held.reading : historyReading(key);
    },
    memberships: () => {
      const out = new Map<string, ChatgptMembershipRef>();
      for (const [key, held] of live) out.set(key, held.membership);
      for (const line of store.latestChatgptByMembership()) {
        const key = keyOf(line);
        if (!out.has(key)) {
          out.set(key, { accountUuid: line.accountUuid, organizationUuid: line.organizationUuid });
        }
      }
      return [...out.values()];
    },
    recorded: () =>
      [...live.values()].map((held) => ({
        membership: held.membership,
        reading: held.reading,
        cleared: { ...held.cleared },
      })),
    clear: () => live.clear(),
  };
}
