import {
  chatgptBucketLabel,
  chatgptCreditsOf,
  chatgptWindowOf,
  type ChatgptMembershipRef,
  type ChatgptReadingInput,
  type ChatgptWindow,
} from "@maxprice/shared";
import type { CodexThreadMeta, LoggedReadingRecord } from "./rollout";

// Map 10 (#829) — a Logged reading (ADR-0152 §2), as the reading model takes
// it, and the Membership it is filed under. Pure. Its windows, bucket and
// credits are named as an app-server read's are (`chatgptWindowOf`, #830).

// The Membership a thread's Logged readings are filed under (ADR-0152 §2):
// its first `session_meta`'s creator ids, the Account and workspace its usage
// is attributed to (ADR-0137 §7). None on a Gateway-served thread, whose
// creator ids name only the local login while its readings describe the
// Gateway credential's workspace (ADR-0150 §5), nor on a thread whose ids
// name no Account in the form a ChatGPT Account takes, or no workspace: such
// a thread's usage is owner-less, presumed at query time, and a reading is
// never filed by a presumption.
export function readingMembership(
  meta: CodexThreadMeta | undefined,
  chatgptAccountOf: (creatorUserId: string | undefined) => string | undefined,
  idsAreEvidence: (modelProvider: string | undefined) => boolean,
): ChatgptMembershipRef | null {
  if (meta === undefined || !idsAreEvidence(meta.modelProvider)) return null;
  const accountUuid = chatgptAccountOf(meta.creatorUserId);
  const organizationUuid = meta.creatorAccountId;
  if (accountUuid === undefined || organizationUuid === undefined || organizationUuid === "") {
    return null;
  }
  return { accountUuid, organizationUuid };
}

// A Logged reading as the reading model takes it, or null when its line's
// timestamp names no instant. A Logged reading never carries a Credit limit
// (ADR-0154 §3), so it never removes one.
export function loggedReadingInput(record: LoggedReadingRecord): ChatgptReadingInput | null {
  const readMs = Date.parse(record.timestamp);
  if (Number.isNaN(readMs)) return null;
  const bucket = chatgptBucketLabel(record.limitId, record.limitName);
  const windows = [
    chatgptWindowOf(record.primary, bucket),
    chatgptWindowOf(record.secondary, bucket),
  ].filter((w): w is ChatgptWindow => w !== null);
  const credits = chatgptCreditsOf(record.credits);
  return {
    readAt: new Date(readMs).toISOString(),
    windows,
    ...(credits === undefined ? {} : { credits }),
  };
}
