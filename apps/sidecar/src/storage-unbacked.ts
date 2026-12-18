import { ANTHROPIC_PROVIDER, providerOf, sessionPairKey } from "@maxprice/shared";
import type { FleetRecord } from "@maxprice/usage-core";
import { identityFromPath } from "./identity";

// The unbacked-row classifier and its four guards (map #124, ticket #130).
//
// WHAT IT DECIDES. Which of THIS machine's rows in the fleet replica no
// surviving local transcript backs — the population the Settings › Storage
// section's destructive "Forget unbacked history" action would drop, from the
// client's replica AND from the hub archive (#128's machine-scoped route).
//
// The attribution unit is `(projectSlug, sessionId)` — the pair the engine
// already tags every event with. `identityFromPath` maps BOTH a flat
// `<root>/<slug>/<session>.jsonl` and a nested
// `<root>/<slug>/<session>/subagents/agent-*.jsonl` onto the SAME pair, so a
// session is backed if its flat transcript OR any of its subagent transcripts
// survives. Nothing here re-derives that rule; it calls the one function the
// scan and the watcher both call.
//
// WHY IT IS PURE. Detection runs on the client but its consequence lands on the
// shared archive, so the failure this module exists to prevent is irreversible.
// It takes already-loaded state and does no IO of its own: that is what makes
// every guard unit-testable, and it keeps the classification off the storage
// walk's critical path (ADR-0056 — the sidecar's saturation detector trips at
// 30% `blockedPct`, and this runs inside the same request).
//
// WHERE `backed` COMES FROM — and why NOT the engine store. The obvious source
// is the event store's scan, which already builds exactly this identity set.
// It cannot be used: the store's event set "never shrinks for the process
// lifetime" (engine/store.ts) — an `unlink` resets a tail-reader offset and
// evicts nothing — so its identities answer "was this ever seen?", not "does a
// transcript exist NOW?". Claude Code's 30-day `cleanupPeriodDays` deletes
// transcripts under a long-running app, and a set that never shrinks would call
// those sessions backed forever, quietly reducing the feature to a no-op. The
// set therefore comes from the storage report's OWN corpus enumeration — the
// fresh async walk #126 §5 already mandates for the corpus context line — via
// `backedSessionsFromPaths` below. Guard 1's `fileErrors` is that walk's error
// count for the same reason: the guard has to vouch for the enumeration that
// produced the set it is guarding, not for an unrelated earlier one.
//
// CLAUDE ROWS ONLY (#879). That enumeration walks the Claude data roots and
// nothing else, so it can vouch only for Claude rows: a Codex row's rollout
// lives in a Codex home it never lists, and would look unbacked however
// alive it is. A record whose Provider is not Anthropic's therefore never
// enters the classification — not the totals, the bytes, the sample, the
// per-Membership disclosure, the tripwire's arithmetic or the sessions the
// forget request carries — the rule peers' rows and withheld rows follow.
// The residual is ADR-0063's to name: a Codex thread whose rollout really is
// gone cannot be forgotten here.

// The guard reasons, exactly as #126 locked them on the wire. Guard 4 (the
// confirm's second click) is deliberately absent: it is a UI gate fed by `unbackedRows`
// + `sampleSessions`, never a `block`.
export type UnbackedBlockReason = "scan-incomplete" | "roots-missing" | "ratio-tripwire";

export type UnbackedBlock = { reason: UnbackedBlockReason; detail: string };

// One session's worth of unbacked rows: the wire's `sampleSessions` element,
// and the list the forget route takes. `rows` is a COUNT, for the dialog; the
// route hands the Hub each session as a bare pair ref (`forgetSessionRef`),
// since a forget ref's `rows` names the rows themselves (#777, #879).
export type UnbackedSession = { projectSlug: string; sessionId: string; rows: number };

// One Membership's share of the unbacked rows (#295, per Membership since
// #631) — the wire's `forget.memberships` element. A disclosure, never a
// scope: Forget still removes every unbacked session whatever Membership its
// rows resolve to. `accountKey` null = the row's Account is unknown.
export type UnbackedMembership = {
  organizationUuid: string;
  accountKey: string | null;
  rows: number;
};

// What `UnbackedInput.membershipOf` answers for one row: its Organization, and
// its Account key or null when that is unknown.
export type ForgetMembership = { organizationUuid: string; accountKey: string | null };

// Structurally the `forget` object of the `GET /api/storage` payload (#126).
// The Zod schema itself lands with the endpoint (#131); assigning this to it
// there is what proves the two agree.
export type UnbackedReport = {
  unbackedRows: number;
  // The on-disk bytes of those rows, measured through the archive's own line
  // layout (`fleetRowBytes`, which each replica record carries as `bytes`,
  // ADR-0111 §1). APPROXIMATE in one direction only, and stated so:
  // it counts LIVE rows, so the bytes a forget actually frees are >= this — the
  // rewrite drops each row's superseded predecessors too.
  unbackedBytes: number;
  // This machine's total rows in the replica: the ratio tripwire's denominator
  // and the "N of M" the confirm copy needs.
  selfRows: number;
  // Every distinct unbacked session, counted in full. `sampleSessions` is
  // capped, so the confirm's "N sessions" and its "…and N more" tail both need
  // this: without it a 5-row sample of 147 sessions reads as the whole list.
  sessionCount: number;
  sampleSessions: UnbackedSession[];
  // null = enabled. Non-null = the action renders present but DISABLED with
  // `detail` stated inline (a control that silently vanishes reads as a bug).
  block: UnbackedBlock | null;
  // The unbacked rows split by Membership (#295, #631), biggest first, ties by
  // Organization uuid then Account key (null first). ABSENT — the key itself,
  // not an empty array — unless a `membershipOf` was supplied, every unbacked
  // row resolved to an Organization, and the rows span two or more
  // Memberships. "Every row resolved" is what makes the entries sum to
  // `unbackedRows` by construction; "two or more" is what keeps a
  // single-Membership machine's report byte-identical to the one it got
  // before. Informational only: the confirm's ceiling is still `unbackedRows`.
  memberships?: UnbackedMembership[];
};

export type UnbackedClassification = {
  // null = no hub configured, or the fleet replica is off. The action is ABSENT
  // from the UI, not disabled — a hub-less client has no replica, so nothing it
  // shows can be unbacked, and that is permanent rather than a tripped guard.
  // Keeping this separate from `block` is what stops the two from collapsing
  // into each other.
  forget: UnbackedReport | null;
  // EVERY unbacked session, not just the sample — the payload the forget route
  // takes. Empty whenever `forget` is null OR `forget.block` is non-null, so a
  // caller cannot reach past a tripped guard to the rows it refused.
  sessions: readonly UnbackedSession[];
};

// The ratio tripwire (guard 3). Loose on purpose: it is not trying to model a
// plausible orphan rate, only to catch the shape of a bad enumeration, where
// nearly everything looks unbacked at once. No minimum-row floor — on a tiny
// corpus a single unbacked row trips it, and refusing is the safe direction.
export const UNBACKED_RATIO_LIMIT = 0.5;

// How many sessions the wire carries as evidence. Enough for a human to see
// whether the list looks like their own history; the confirm states the
// full count beside it.
export const UNBACKED_SAMPLE_LIMIT = 5;

// Build the backed-session set from a corpus enumeration's file paths. Pure —
// the caller does the walking. Non-`.jsonl` paths are ignored: they are part of
// the corpus's byte total but they are not transcripts and back nothing.
export function backedSessionsFromPaths(
  paths: Iterable<string>,
  roots: readonly string[],
): Set<string> {
  const backed = new Set<string>();
  for (const path of paths) {
    if (!path.endsWith(".jsonl")) continue;
    const { projectSlug, sessionId } = identityFromPath(path, [...roots]);
    backed.add(sessionPairKey(projectSlug, sessionId));
  }
  return backed;
}

export type UnbackedInput = {
  // Whether the replica exists at all: hub configured AND `hubFleetReplica` on.
  // False ⇒ `forget: null`.
  replicaAttached: boolean;
  // The replica's records — `replica.records()` verbatim, one per live row
  // (ADR-0111 §2): the classification reads no row. Read-only.
  records: Iterable<FleetRecord>;
  // This machine's id. Compared BYTE-EQUAL and never alias-resolved, matching
  // the scoping rule #128 locked for the hub route: a merged-away alias is a
  // display concern, and resolving it here would let one machine's forget reach
  // another machine's rows.
  selfMachineId: string;
  // Every `(projectSlug, sessionId)` a surviving transcript backs, keyed by
  // `sessionPairKey` — build it with `backedSessionsFromPaths`.
  backed: ReadonlySet<string>;
  // Guard 1. `ready` = the engine store's initial scan has resolved; the app is
  // not mid-boot with a half-filled picture. `fileErrors` = per-file read
  // failures from the enumeration that produced `backed`.
  scan: { ready: boolean; fileErrors: number };
  // Guard 2. `roots` = the configured Claude paths; `missingRoots` = those that
  // do not exist or hold no transcripts (#126's `corpus.missingRoots`). This is
  // the unmounted-drive / edited-`claudePaths` case — the one that goes
  // catastrophic, because a vanished root makes every session under it look
  // unbacked at once.
  roots: readonly string[];
  missingRoots: readonly string[];
  // The subset of `missingRoots` that listed FINE and simply held no
  // transcripts. Wording only: the block and its `roots-missing` reason are
  // identical either way, but "that drive is not mounted" and "that folder is
  // there and has nothing in it" have different remedies, and a user reading the
  // first sentence about the second one will go looking for a fault that is not
  // there. Optional so every existing caller and test keeps the unlistable-root
  // wording by default.
  emptyRoots?: readonly string[];
  // Self rows the engine is withholding here — the live store's `isWithheld`:
  // dormant rows (#311) and rows tagged with an Excluded Organization (#295),
  // either (a) a walked session's awaiting the scoped repair, which is
  // transient and the repair's, or (b) a pruned session's, which ADR-0103's
  // accepted departure leaves in the replica for good. No report counts any of
  // them, so they leave the arithmetic before `selfRows`: they are in neither
  // the numerator nor the tripwire's denominator, the rule peers' rows already
  // follow, and the verdict is the one the same replica would get without
  // them.
  withheld?: (record: FleetRecord) => boolean;
  // The Membership an unbacked row counts under, for the per-Membership
  // disclosure (#295, #631) — bootSidecar() wires `forgetMembershipOf` against
  // the live store's presumption, so a row answers here exactly as it does in
  // every report: evidence, then assertion, then presumption, for its
  // Organization and its Account alike. `undefined` = it resolves to no
  // Organization (no Home to presume under), which suppresses the breakdown
  // rather than leaving a row out of it. Omitted = no breakdown.
  membershipOf?: (record: FleetRecord) => ForgetMembership | undefined;
  // Test seams.
  sampleLimit?: number;
  ratioLimit?: number;
};

export function classifyUnbacked(input: UnbackedInput): UnbackedClassification {
  if (!input.replicaAttached) return { forget: null, sessions: [] };

  const sampleLimit = input.sampleLimit ?? UNBACKED_SAMPLE_LIMIT;
  const ratioLimit = input.ratioLimit ?? UNBACKED_RATIO_LIMIT;

  // One pass over the replica's records, one per row. Rows belonging to other
  // machines are not merely excluded from the unbacked set — they never enter
  // the arithmetic at all, including the tripwire's denominator, because this
  // machine cannot forget them and a peer's history must not dilute a ratio
  // computed about ours. Another Provider's rows leave the same way (#879,
  // CLAUDE ROWS ONLY above).
  let selfRows = 0;
  let unbackedRows = 0;
  let unbackedBytes = 0;
  const perSession = new Map<string, UnbackedSession>();
  // The #295 tally, kept in the same pass over the same unbacked rows, so it
  // cannot count a row the totals above did not. `resolvedAll` drops to false
  // at the first row with no Organization, and with it the whole breakdown.
  const membershipOf = input.membershipOf;
  const perMembership = new Map<string, UnbackedMembership>();
  let resolvedAll = membershipOf !== undefined;

  for (const record of input.records) {
    if (record.machineId !== input.selfMachineId) continue;
    if (providerOf(record) !== ANTHROPIC_PROVIDER) continue;
    if (input.withheld?.(record) === true) continue;
    selfRows += 1;
    const key = sessionPairKey(record.projectSlug, record.sessionId);
    if (input.backed.has(key)) continue;
    unbackedRows += 1;
    unbackedBytes += record.bytes;
    if (resolvedAll && membershipOf !== undefined) {
      const membership = membershipOf(record);
      if (membership === undefined) resolvedAll = false;
      else {
        // A NUL never occurs in a uuid or a `pending:<hash>` key, so the pair
        // keys one entry; the null Account keys apart from every real one.
        const key = `${membership.organizationUuid}\u0000${membership.accountKey ?? ""}`;
        const seen = perMembership.get(key);
        if (seen === undefined) perMembership.set(key, { ...membership, rows: 1 });
        else seen.rows += 1;
      }
    }
    const seen = perSession.get(key);
    if (seen === undefined) {
      perSession.set(key, {
        projectSlug: record.projectSlug,
        sessionId: record.sessionId,
        rows: 1,
      });
    } else {
      seen.rows += 1;
    }
  }

  // Biggest sessions first — they are the ones a human recognises. Ties break
  // lexicographically so the sample is stable across calls rather than riding
  // the replica's seq order.
  const sessions = [...perSession.values()].sort(
    (a, b) =>
      b.rows - a.rows ||
      (a.projectSlug < b.projectSlug ? -1 : a.projectSlug > b.projectSlug ? 1 : 0) ||
      (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0),
  );

  const block = evaluateGuards({ input, selfRows, unbackedRows, ratioLimit });

  // Past one Membership only (#295, the rule on `UnbackedReport`). Ordered
  // as the sample is — biggest first, a stable lexicographic tie-break — and
  // computed whatever `block` says, like every other count here.
  const memberships =
    resolvedAll && perMembership.size >= 2
      ? [...perMembership.values()].sort(
          (a, b) =>
            b.rows - a.rows ||
            compareText(a.organizationUuid, b.organizationUuid) ||
            compareText(a.accountKey ?? "", b.accountKey ?? ""),
        )
      : undefined;

  // The counts and the sample are reported even when a guard trips: the schema
  // carries them unconditionally, and on the roots-missing case they are the
  // evidence that makes the refusal legible ("these look unbacked because that
  // drive is not mounted"). What a block withholds is the ACTIONABLE list.
  //
  // `memberships` is spread in LAST and only when present, so a report
  // without it is the pre-#295 object key for key (storage.test.ts pins it).
  return {
    forget: {
      unbackedRows,
      unbackedBytes,
      selfRows,
      sessionCount: sessions.length,
      sampleSessions: sessions.slice(0, sampleLimit),
      block,
      ...(memberships === undefined ? {} : { memberships }),
    },
    sessions: block === null ? sessions : [],
  };
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Guards 1-3, in a fixed order, first match winning. The order is by
// specificity, and it matters most in the catastrophic case: roots edited away
// trips guard 2 AND guard 3 at once, and "a configured Claude path is missing"
// tells the user what to fix, where "more than half your history looks
// unbacked" only tells them something is wrong.
function evaluateGuards(args: {
  input: UnbackedInput;
  selfRows: number;
  unbackedRows: number;
  ratioLimit: number;
}): UnbackedBlock | null {
  const { input, selfRows, unbackedRows, ratioLimit } = args;

  if (!input.scan.ready) {
    return {
      reason: "scan-incomplete",
      detail: "The usage engine is still reading your Claude Code history.",
    };
  }
  if (input.scan.fileErrors > 0) {
    return {
      reason: "scan-incomplete",
      detail: `${input.scan.fileErrors} transcript${input.scan.fileErrors === 1 ? "" : "s"} could not be read, so some history may look missing when it is not.`,
    };
  }

  if (input.roots.length === 0) {
    return {
      reason: "roots-missing",
      detail: "No Claude Code path is configured, so nothing can be matched to a transcript.",
    };
  }
  if (input.missingRoots.length > 0) {
    // One reason, two sentences. A root that could not be listed at all is a
    // mount or permissions problem; a root that listed fine and held no
    // transcripts is a path pointed at the wrong folder. Both block, because a
    // readable-but-empty root is indistinguishable from a wiped drive and
    // refusing is the conservative direction — but the remedy differs, so the
    // wording does too.
    const empty = new Set(input.emptyRoots ?? []);
    const unreadable = input.missingRoots.filter((r) => !empty.has(r));
    const emptied = input.missingRoots.filter((r) => empty.has(r));
    const parts: string[] = [];
    if (unreadable.length > 0) {
      parts.push(
        `${unreadable.length === input.roots.length ? "Every" : "A"} configured Claude Code path is missing: ${unreadable.join(", ")}. Check Settings › Data › Claude data paths.`,
      );
    }
    if (emptied.length > 0) {
      parts.push(
        `${emptied.join(", ")} ${emptied.length === 1 ? "exists but holds" : "exist but hold"} no transcripts — remove ${emptied.length === 1 ? "it" : "them"} in Settings › Data › Claude data paths, or add the folder that does.`,
      );
    }
    return { reason: "roots-missing", detail: parts.join(" ") };
  }

  // selfRows === 0 leaves the ratio undefined — and with nothing to forget
  // there is nothing to guard, so it is not a trip.
  if (selfRows > 0 && unbackedRows / selfRows > ratioLimit) {
    return {
      reason: "ratio-tripwire",
      detail: `${unbackedRows} of this machine's ${selfRows} stored rows look unbacked — more than ${Math.round(ratioLimit * 100)}%. That usually means a transcript folder moved rather than that the history is gone. Check Settings › Data › Claude data paths.`,
    };
  }

  return null;
}
