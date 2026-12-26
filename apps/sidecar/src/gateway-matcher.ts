import {
  fleetDedupKey,
  fleetDedupTokenTotal,
  fleetRowKey,
  OPENAI_PROVIDER,
} from "@maxprice/shared";
import type { CodexRecord, EventStore, LocalAppend } from "./engine/store";
import type { UsageRecord } from "./engine/types";
import type { GatewayEvidenceEntry, GatewayEvidenceStore } from "./gateway-evidence";
import type { GatewayOffer, GatewayPendingStore, PendingGatewayRecord } from "./gateway-pending";

// The Gateway record matcher (ADR-0141 §2–§3, D4): joins the Gateway records
// this client receives (its own fallback drain's, or the Hub's feed) to its
// own transcript lines, and turns each match into Attribution evidence.
//
// The join, for each record (a reduced record is never a failed attempt):
//   1. exact: the lines, in any session, whose `requestId` equals the
//      record's upstream `Request-Id`;
//   2. otherwise: the lines of the record's session (`parentSessionId ??
//      sessionId`) with no `requestId`, whose model and four token counts
//      equal the record's.
// Exactly one candidate is a match; none, or two or more, leaves the record
// pending (a later line can still decide it) until it expires 24 hours after
// receipt. A candidate the transcript already attributes (the store's
// `hasTranscriptEvidence`), or one a record already matched, consumes the
// record as ignored: a record never replaces a tag (§1). The builder's
// `matchRecords` (apps/sidecar/scripts/build-multi-account-corpus.ts) is the
// oracle; the several-Account corpus's `gateway/` holds this to it.
//
// A match is written to the Gateway evidence store first, then the line's
// original record is re-appended to the live store (`EventStore.reapply`), so
// the admission gate, the excluded holder, the foreign evidence listeners and
// the repair run on it as on any line (§3): a tag gained is a replacement, an
// Excluded Membership evicts the row.
//
// The line index holds the lines of the last 7 days (the Hub feed's window),
// fed by every store's `onLocalAppend` (`onLines`): the boot walk, a rebuild's
// walk, the watcher and the re-appends alike, deduplicated by (session, dedup
// key). Matching runs on `offer` and, a microtask after new lines, for the
// pending records those lines could decide; never before `start` (the live
// store is installed: before it the store's owner points are not there to
// tell a subagent line's evidence).
//
// RESIDUAL: two lines with equal counts and model in one session are
// ambiguous only if both are indexed when the record is evaluated. A record
// that arrives before the second is written matches the first.
//
// ── Codex (ADR-0150) ──
// A Codex record (`provider: "openai"`) is joined to Codex lines alone, and
// a Claude record to Claude lines alone: the two never meet (§2). While
// OpenAI is an Excluded provider (`openaiTracked`) a Codex record offered is
// ignored, neither pending nor seen, and none pending is judged. The join
// (§4), for each Codex record:
//   1. its thread tree: the Session (ADR-0158, a root thread with the
//      subagents it spawned) of the record's own `sessionId`, or of its
//      `parentSessionId` when the `sessionId` is CLIProxyAPI's hash of a
//      spawned agent's path (`codexTreeId`). Never the parent otherwise,
//      because a fork is a tree of its own whose record names the thread it
//      was forked from as its parent; a subagent's two ids name one tree;
//   2. the tree's lines whose five counts equal the record's: the whole
//      input (the line's input, cache-read and cache-write tokens summed, as
//      CLIProxyAPI reports `input_tokens`), cache-read, cache-write, output
//      and reasoning. No model test;
//   3. within CODEX_JOIN_WINDOW: the line is written after its response
//      completes and the record stamps the attempt's start, so a line from
//      a little before (clock skew) to some hours after the record.
// Exactly one is a match. A line whose thread gave it evidence (an `"openai"`
// thread's creator ids, §5) consumes the record as ignored: the
// `openai_base_url` residual. A match writes the evidence store under the
// line's own thread and row key, which no later log moves (a Session can:
// a parent's log read later re-roots it), then re-appends the line
// (`appendCodex`).

export const GATEWAY_LINE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
// The thread a Codex record names its tree by (ADR-0150 §4): its own
// `sessionId`, unless that is CLIProxyAPI's hash of a spawned agent's path, a
// UUIDv8 (`NormalizeToCanonicalUUID`), which no Codex thread id is; then its
// `parentSessionId`. Never the parent otherwise: a fork's record names the
// thread it was forked from as its parent, a tree that may hold an equal
// tuple, so it waits for the fork's own lines.
const UUID_V8 = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function codexTreeId(
  sessionId: string | undefined,
  parentSessionId: string | undefined,
): string | undefined {
  return sessionId === undefined || UUID_V8.test(sessionId) ? parentSessionId : sessionId;
}

// How far a Codex line may sit from its record's timestamp (ADR-0150 §4: a
// window, not a key): from 15 minutes before (two hosts' clocks) to 6 hours
// after (the response's own run, a long one included).
export const CODEX_JOIN_WINDOW = { beforeMs: 15 * 60 * 1000, afterMs: 6 * 60 * 60 * 1000 };
// How often, at most, the line index drops lines past its window.
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;

export type GatewayMatchCounters = {
  // Records matched to a line (since this process started).
  matched: number;
  // Records consumed without a match: their one candidate already carried
  // evidence (the transcript's, or an earlier record's).
  ignored: number;
  // Records pending now, and how many of those had two or more candidates at
  // their last evaluation.
  pending: number;
  ambiguous: number;
  // Records that expired unmatched (since this process started).
  expired: number;
};

export type GatewayMatcher = {
  // Offers records for matching (a drain's or the Hub feed's). A record whose
  // `executionId` was already offered within 7 days is ignored. Matching runs
  // at once when started.
  offer: (records: readonly GatewayOffer[]) => void;
  // Indexes one batch of local lines; subscribe it to every store's
  // `onLocalAppend`. Matching for the pending records the batch can decide
  // runs a microtask later.
  onLines: (batch: LocalAppend) => void;
  // The live store is installed (the boot walk is done): match everything
  // pending against the index. Idempotent.
  start: () => void;
  // Settles once every matching pass scheduled so far has run (tests).
  settled: () => Promise<void>;
  counters: () => GatewayMatchCounters;
  // When the last match was made (epoch ms), null before the first.
  lastMatchAt: () => number | null;
};

type IndexedLine = {
  record: UsageRecord;
  projectSlug: string;
  sessionId: string;
  isSubagent: boolean;
  dedupKey: string;
  ms: number;
};

export function createGatewayMatcher(deps: {
  // The live store, or null before the boot installed one.
  getStore: () => EventStore | null;
  // Whether OpenAI is a Tracked provider now (ADR-0153 §1): while it is not,
  // a Codex record is ignored. Omitted: never, so every Codex record is.
  openaiTracked?: () => boolean;
  evidence: GatewayEvidenceStore;
  pending: GatewayPendingStore;
  now?: () => number;
  // Hears how many rows a pass's re-appends changed, when any did (the
  // renderer's usage poke).
  onApplied?: (changed: number) => void;
}): GatewayMatcher {
  const now = deps.now ?? Date.now;
  const openaiTracked = deps.openaiTracked ?? (() => false);
  let started = false;

  // ── The line index ──
  const lines = new Map<string, IndexedLine>(); // by session \0 dedup key
  const byRequestId = new Map<string, Set<IndexedLine>>();
  const bySession = new Map<string, Set<IndexedLine>>(); // lines with no requestId
  let lastPrune = 0;

  const lineKey = (sessionId: string, dedupKey: string): string => `${sessionId}\u0000${dedupKey}`;

  function addTo(map: Map<string, Set<IndexedLine>>, key: string, line: IndexedLine): void {
    let set = map.get(key);
    if (set === undefined) {
      set = new Set();
      map.set(key, set);
    }
    set.add(line);
  }
  function removeFrom(map: Map<string, Set<IndexedLine>>, key: string, line: IndexedLine): void {
    const set = map.get(key);
    if (set === undefined) return;
    set.delete(line);
    if (set.size === 0) map.delete(key);
  }

  // Indexes one record; returns it when it is new or replaced a smaller copy
  // (a streamed message's partial), else null.
  function indexRecord(
    record: UsageRecord,
    projectSlug: string,
    sessionId: string,
    isSubagent: boolean,
    floor: number,
  ): IndexedLine | null {
    const ms = Date.parse(record.timestamp);
    if (Number.isNaN(ms) || ms < floor) return null;
    const dedupKey = fleetDedupKey(record.messageId, record.requestId);
    const key = lineKey(sessionId, dedupKey);
    const held = lines.get(key);
    if (held !== undefined) {
      // One line per key: the fullest copy, as the store keeps it.
      if (fleetDedupTokenTotal(record) <= fleetDedupTokenTotal(held.record)) return null;
      held.record = record;
      held.ms = ms;
      return held;
    }
    const line: IndexedLine = { record, projectSlug, sessionId, isSubagent, dedupKey, ms };
    lines.set(key, line);
    if (record.requestId !== undefined) addTo(byRequestId, record.requestId, line);
    else addTo(bySession, sessionId, line);
    return line;
  }

  function prune(): void {
    const at = now();
    if (at - lastPrune < PRUNE_INTERVAL_MS) return;
    lastPrune = at;
    const floor = at - GATEWAY_LINE_WINDOW_MS;
    pruneCodex(floor);
    for (const [key, line] of lines) {
      if (line.ms >= floor) continue;
      lines.delete(key);
      if (line.record.requestId !== undefined) {
        removeFrom(byRequestId, line.record.requestId, line);
      } else {
        removeFrom(bySession, line.sessionId, line);
      }
    }
  }

  // ── The Codex line index (ADR-0150 §4) ──
  // Each Codex line once, by its Session and row key; each Session's lines;
  // and each thread a line came from, to its Session. Ids are compared in
  // lower case: CLIProxyAPI writes a thread's uuid so.
  type CodexLine = { row: CodexRecord; key: string; ms: number };
  // A line of either Provider, as a pass marks it taken.
  type Line = IndexedLine | CodexLine;
  const codexLines = new Map<string, CodexLine>(); // by Session \0 row key
  const codexBySession = new Map<string, Set<CodexLine>>();
  const threadSession = new Map<string, string>();

  function indexCodexRow(row: CodexRecord, floor: number): CodexLine | null {
    const ms = Date.parse(row.timestamp);
    if (Number.isNaN(ms) || ms < floor) return null;
    threadSession.set(row.threadId.toLowerCase(), row.sessionId);
    threadSession.set(row.sessionId.toLowerCase(), row.sessionId);
    const key = fleetRowKey(row);
    const at = lineKey(row.sessionId, key);
    const held = codexLines.get(at);
    if (held !== undefined) {
      // A re-read of equal size still replaces it: its thread's evidence may
      // have been read since, and a match re-appends this copy.
      if (fleetDedupTokenTotal(row) < fleetDedupTokenTotal(held.row)) return null;
      held.row = row;
      held.ms = ms;
      return held;
    }
    const line: CodexLine = { row, key, ms };
    codexLines.set(at, line);
    let set = codexBySession.get(row.sessionId);
    if (set === undefined) {
      set = new Set();
      codexBySession.set(row.sessionId, set);
    }
    set.add(line);
    return line;
  }

  function pruneCodex(floor: number): void {
    for (const [at, line] of codexLines) {
      if (line.ms >= floor) continue;
      codexLines.delete(at);
      const set = codexBySession.get(line.row.sessionId);
      set?.delete(line);
      if (set !== undefined && set.size === 0) codexBySession.delete(line.row.sessionId);
    }
    for (const [thread, session] of threadSession) {
      if (!codexBySession.has(session)) threadSession.delete(thread);
    }
  }

  // The Session a Codex record's thread tree is, when this machine's lines
  // name it (the join's step 1).
  function codexSessionOf(r: PendingGatewayRecord): string | undefined {
    const id = codexTreeId(r.reduced.sessionId, r.reduced.parentSessionId);
    return id === undefined ? undefined : threadSession.get(id.toLowerCase());
  }

  // ── Pending records, indexed by what a line can decide them by ──
  const pendingBySession = new Map<string, Set<string>>();
  const pendingByUpstream = new Map<string, Set<string>>();
  // Pending Codex records, whose tree a later line may name: each pass over
  // a Codex batch judges those whose tree is one of the batch's Sessions.
  const pendingCodex = new Set<string>();
  const ambiguousIds = new Set<string>();
  let matched = 0;
  let ignored = 0;
  let expired = 0;
  let lastMatchAt: number | null = null;

  const joinSession = (r: PendingGatewayRecord): string | undefined =>
    r.reduced.parentSessionId ?? r.reduced.sessionId;

  function indexPending(r: PendingGatewayRecord): void {
    const id = r.reduced.executionId;
    if (r.reduced.provider === OPENAI_PROVIDER) {
      pendingCodex.add(id);
      return;
    }
    const session = joinSession(r);
    if (session !== undefined) addId(pendingBySession, session, id);
    if (r.reduced.upstreamRequestId !== undefined) {
      addId(pendingByUpstream, r.reduced.upstreamRequestId, id);
    }
  }
  function unindexPending(r: PendingGatewayRecord): void {
    const id = r.reduced.executionId;
    ambiguousIds.delete(id);
    if (r.reduced.provider === OPENAI_PROVIDER) {
      pendingCodex.delete(id);
      return;
    }
    const session = joinSession(r);
    if (session !== undefined) removeId(pendingBySession, session, id);
    if (r.reduced.upstreamRequestId !== undefined) {
      removeId(pendingByUpstream, r.reduced.upstreamRequestId, id);
    }
  }
  function addId(map: Map<string, Set<string>>, key: string, id: string): void {
    let set = map.get(key);
    if (set === undefined) {
      set = new Set();
      map.set(key, set);
    }
    set.add(id);
  }
  function removeId(map: Map<string, Set<string>>, key: string, id: string): void {
    const set = map.get(key);
    if (set === undefined) return;
    set.delete(id);
    if (set.size === 0) map.delete(key);
  }
  for (const r of deps.pending.pending()) indexPending(r);

  function expirePending(): void {
    for (const r of deps.pending.expire()) {
      unindexPending(r);
      expired += 1;
    }
  }

  // ── The join ──
  type Verdict =
    | { kind: "match"; line: IndexedLine }
    | { kind: "codex-match"; line: CodexLine }
    | { kind: "ignored" }
    | { kind: "ambiguous" }
    | { kind: "none" };

  function candidatesOf(r: PendingGatewayRecord): IndexedLine[] {
    const upstream = r.reduced.upstreamRequestId;
    const exact = upstream === undefined ? undefined : byRequestId.get(upstream);
    if (exact !== undefined && exact.size > 0) return [...exact];
    const session = joinSession(r);
    if (session === undefined) return [];
    const out: IndexedLine[] = [];
    for (const line of bySession.get(session) ?? []) {
      const l = line.record;
      if (
        l.model === r.reduced.model &&
        l.outputTokens === r.reduced.outputTokens &&
        l.cacheReadTokens === r.reduced.cacheReadTokens &&
        l.cacheCreationTokens === r.reduced.cacheCreationTokens &&
        l.inputTokens === r.reduced.inputTokens
      ) {
        out.push(line);
      }
    }
    return out;
  }

  function codexCandidatesOf(r: PendingGatewayRecord): CodexLine[] {
    const session = codexSessionOf(r);
    if (session === undefined) return [];
    const record = r.reduced;
    const at = Date.parse(record.timestamp);
    const out: CodexLine[] = [];
    for (const line of codexBySession.get(session) ?? []) {
      const l = line.row;
      if (
        l.inputTokens + l.cacheReadTokens + l.cacheCreationTokens === record.inputTokens &&
        l.cacheReadTokens === record.cacheReadTokens &&
        l.cacheCreationTokens === record.cacheCreationTokens &&
        l.outputTokens === record.outputTokens &&
        l.reasoningTokens === record.reasoningTokens &&
        line.ms >= at - CODEX_JOIN_WINDOW.beforeMs &&
        line.ms <= at + CODEX_JOIN_WINDOW.afterMs
      ) {
        out.push(line);
      }
    }
    return out;
  }

  function judgeCodex(r: PendingGatewayRecord, taken: Set<Line>): Verdict {
    const candidates = codexCandidatesOf(r);
    if (candidates.length === 0) return { kind: "none" };
    if (candidates.length > 1) return { kind: "ambiguous" };
    const line = candidates[0] as CodexLine;
    const l = line.row;
    if (
      taken.has(line) ||
      deps.evidence.has(l.threadId, line.key) ||
      l.organizationUuid !== undefined ||
      l.accountUuid !== undefined ||
      l.accountEmailHash !== undefined
    ) {
      return { kind: "ignored" };
    }
    return { kind: "codex-match", line };
  }

  function judge(r: PendingGatewayRecord, store: EventStore, taken: Set<Line>): Verdict {
    if (r.reduced.provider === OPENAI_PROVIDER) return judgeCodex(r, taken);
    const candidates = candidatesOf(r);
    if (candidates.length === 0) return { kind: "none" };
    if (candidates.length > 1) return { kind: "ambiguous" };
    const line = candidates[0] as IndexedLine;
    if (
      taken.has(line) ||
      deps.evidence.has(line.sessionId, line.dedupKey) ||
      store.hasTranscriptEvidence(line.record, line.projectSlug, line.sessionId, line.isSubagent)
    ) {
      return { kind: "ignored" };
    }
    return { kind: "match", line };
  }

  // Evaluates the given pending records against the index, and applies every
  // match: the evidence store first (one durable write, which also removes the
  // consumed records from the pending ones), then one re-append
  // per line.
  let applying = false;
  function evaluate(records: Iterable<PendingGatewayRecord>): void {
    const store = deps.getStore();
    if (!started || store === null) return;
    const codexTracked = openaiTracked();
    const taken = new Set<Line>();
    const matches: { record: PendingGatewayRecord; line: IndexedLine }[] = [];
    const codexMatches: { record: PendingGatewayRecord; line: CodexLine }[] = [];
    const consumed: string[] = [];
    for (const r of records) {
      const id = r.reduced.executionId;
      // A Codex record waits, unjudged, while OpenAI is excluded.
      if (r.reduced.provider === OPENAI_PROVIDER && !codexTracked) continue;
      const verdict = judge(r, store, taken);
      if (verdict.kind === "ambiguous") {
        ambiguousIds.add(id);
        continue;
      }
      ambiguousIds.delete(id);
      if (verdict.kind === "none") continue;
      consumed.push(id);
      unindexPending(r);
      if (verdict.kind === "ignored") {
        ignored += 1;
        continue;
      }
      taken.add(verdict.line);
      if (verdict.kind === "codex-match") codexMatches.push({ record: r, line: verdict.line });
      else matches.push({ record: r, line: verdict.line });
    }
    if (consumed.length === 0) return;
    const evidenceOf = (record: PendingGatewayRecord) => ({
      organizationUuid: record.reduced.organizationUuid,
      accountUuid: record.reduced.accountUuid,
      accountEmailHash: record.reduced.accountUuid === undefined ? record.emailHash : undefined,
    });
    const entries: GatewayEvidenceEntry[] = [
      ...matches.map(({ record, line }) => ({
        sessionId: line.sessionId,
        dedupKey: line.dedupKey,
        evidence: evidenceOf(record),
      })),
      ...codexMatches.map(({ record, line }) => ({
        sessionId: line.row.threadId,
        dedupKey: line.key,
        evidence: evidenceOf(record),
      })),
    ];
    // The removal first: it waits for the next write, which is the evidence's.
    // Both durable at once, a crash leaves no record that could match again.
    deps.pending.remove(consumed);
    deps.evidence.add(entries);
    if (matches.length === 0 && codexMatches.length === 0) return;
    matched += matches.length + codexMatches.length;
    lastMatchAt = now();
    let changed = 0;
    applying = true;
    try {
      for (const { line } of matches) {
        changed += store.reapply([line.record], line.projectSlug, line.sessionId, line.isSubagent);
      }
      if (codexMatches.length > 0) {
        changed += store.appendCodex(codexMatches.map(({ line }) => line.row));
      }
    } finally {
      applying = false;
    }
    if (changed > 0) deps.onApplied?.(changed);
  }

  function pendingById(): Map<string, PendingGatewayRecord> {
    return new Map(deps.pending.pending().map((r) => [r.reduced.executionId, r]));
  }

  // Lines that arrived since the last pass, and the pass's scheduling.
  const dirtySessions = new Set<string>();
  const dirtyRequestIds = new Set<string>();
  const dirtyCodexSessions = new Set<string>();
  let scheduled: Promise<void> | null = null;
  function schedule(): void {
    if (scheduled !== null) return;
    scheduled = Promise.resolve().then(() => {
      scheduled = null;
      runDirty();
    });
  }
  function runDirty(): void {
    if (!started || deps.getStore() === null) return;
    if (dirtySessions.size === 0 && dirtyRequestIds.size === 0 && dirtyCodexSessions.size === 0) {
      return;
    }
    expirePending();
    const ids = new Set<string>();
    for (const s of dirtySessions) for (const id of pendingBySession.get(s) ?? []) ids.add(id);
    for (const q of dirtyRequestIds) {
      for (const id of pendingByUpstream.get(q) ?? []) ids.add(id);
    }
    const byId = pendingById();
    if (dirtyCodexSessions.size > 0) {
      for (const id of pendingCodex) {
        const r = byId.get(id);
        const session = r === undefined ? undefined : codexSessionOf(r);
        if (session !== undefined && dirtyCodexSessions.has(session)) ids.add(id);
      }
    }
    dirtySessions.clear();
    dirtyRequestIds.clear();
    dirtyCodexSessions.clear();
    if (ids.size === 0) return;
    evaluate([...ids].flatMap((id) => byId.get(id) ?? []));
  }

  return {
    offer: (records) => {
      // ADR-0155 §13: a machine that excludes OpenAI ignores Codex records.
      const codexTracked = openaiTracked();
      const admitted = deps.pending.admit(
        codexTracked ? records : records.filter((r) => r.reduced.provider !== OPENAI_PROVIDER),
      );
      for (const r of admitted) indexPending(r);
      if (!started) return;
      prune();
      expirePending();
      evaluate(admitted);
    },
    onLines: (batch) => {
      const floor = now() - GATEWAY_LINE_WINDOW_MS;
      // A Codex batch is indexed apart: only a Codex record joins it (§2).
      if (batch.provider === OPENAI_PROVIDER) {
        for (const row of batch.rows) {
          const line = indexCodexRow(row, floor);
          if (line === null || applying) continue;
          dirtyCodexSessions.add(row.sessionId);
        }
        if (dirtyCodexSessions.size > 0) schedule();
        return;
      }
      for (const record of batch.records) {
        const line = indexRecord(
          record,
          batch.projectSlug,
          batch.sessionId,
          batch.isSubagent,
          floor,
        );
        // A re-append's own batch decides nothing new.
        if (line === null || applying) continue;
        if (line.record.requestId !== undefined) dirtyRequestIds.add(line.record.requestId);
        else dirtySessions.add(line.sessionId);
      }
      if (dirtySessions.size > 0 || dirtyRequestIds.size > 0) schedule();
    },
    start: () => {
      if (started) return;
      started = true;
      dirtySessions.clear();
      dirtyRequestIds.clear();
      dirtyCodexSessions.clear();
      prune();
      expirePending();
      evaluate(deps.pending.pending());
    },
    settled: async () => {
      while (scheduled !== null) await scheduled;
    },
    counters: () => ({
      matched,
      ignored,
      pending: deps.pending.pending().length,
      ambiguous: ambiguousIds.size,
      expired,
    }),
    lastMatchAt: () => lastMatchAt,
  };
}
