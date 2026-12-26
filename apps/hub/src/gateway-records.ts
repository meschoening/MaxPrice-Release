// Exported via a package.json subpath for the fleet test rigs (the sidecar's test Hub, ADR-0141's fleet acceptance) — keep signatures stable, a cross-app test contract.
import { randomBytes } from "node:crypto";
import type { Database } from "bun:sqlite";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
  GATEWAY_RECORDS_PAGE_MAX,
  reducedGatewayRecordSchema,
  type GatewayRecordsFeed,
  type ReducedGatewayRecord,
} from "@maxprice/shared";
import { gatewayMeta, openGatewayDatabase, setGatewayMeta } from "@maxprice/usage-core";

// The Hub's Gateway record feed (ADR-0141 §5, D9): the reduced records it
// drained from its Gateways or a client pushed up, held 7 days from when the
// Hub received each, and served oldest first to every client, which matches
// only its own sessions.
//
// `gateway.sqlite` beside hub.json: one row per record (`seq`, when it was
// received, the record as JSON), with the feed's epoch and its `seq`
// high-water mark in `meta`. The feed is read once at construction and served
// from memory; an add or a prune writes only the rows it adds and drops, in
// one transaction (#940). The file's mechanics, an unreadable one kept as
// `.bak` (the feed then starts empty under a new epoch) and the one-time import
// of `gateway-records.json`, are usage-core's `gateway/database.ts`. Created
// only once a record exists, so a Hub with no Gateway has no such file; it
// stays, with its epoch and high-water mark, when the last record expires.
//
// - Deduplicated by `executionId`: a record drained twice, or drained here
//   and pushed by a client, is held once, under its first `seq`.
// - Each stored record takes the next `seq`, which never goes back within an
//   epoch (`seq` is the high-water mark, persisted beside the records).
// - The cursor is `<epoch>.<seq>`, opaque to clients. A page holds the
//   records after the cursor's `seq`, at most GATEWAY_RECORDS_PAGE_MAX, and
//   its cursor is its last record's, or the high-water mark when it is empty.
//   A cursor this feed cannot read, or one from another epoch (a store that
//   was reset, or another Hub's), starts again from the oldest record held;
//   one older than the window resumes at the oldest held, which is the same
//   thing. A client's own dedup by `executionId` makes the replay harmless.
// - At most GATEWAY_RECORDS_MAX records are held; past that the oldest go
//   early (a warning says how many).
//
// Never an email or an email hash: the record schema is strict and has no
// field for either (ADR-0137 §1, ADR-0138 §9).

export const GATEWAY_RECORDS_FILE = "gateway.sqlite";
// The feed's file before #940, imported once from beside the new one.
const OLD_RECORDS_FILE = "gateway-records.json";
export const GATEWAY_RECORDS_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
// Far above a week of one person's Gateway traffic; bounds the file
// (~450 bytes a record).
export const GATEWAY_RECORDS_MAX = 100_000;

const entrySchema = z.object({
  seq: z.number().int().positive(),
  receivedAt: z.number().int().nonnegative(),
  record: reducedGatewayRecordSchema,
});
type Entry = z.infer<typeof entrySchema>;
const headSchema = z.object({
  epoch: z.string().regex(/^[0-9a-f]{16}$/),
  seq: z.number().int().nonnegative(),
});
const oldFileSchema = headSchema.extend({
  version: z.literal(1),
  records: z.array(z.unknown()),
});

export type GatewayRecordsAdd = {
  // How many records were new and are now held.
  stored: number;
  // Every executionId the caller may drop: stored now, already held, or (for
  // a push) refused as past the window. A push's ack.
  accepted: string[];
};

export type GatewayRecordsStore = {
  // Adds records. A drain's records are held from now, whatever their
  // timestamps; a push's (`push: true`) whose timestamp is already past the
  // window is refused and acked. Persists before it returns when anything was
  // stored; a write that fails keeps the previous feed and throws.
  add: (records: readonly ReducedGatewayRecord[], opts?: { push?: boolean }) => GatewayRecordsAdd;
  // A page of the feed after `since` (null: from the start).
  feed: (since: string | null) => GatewayRecordsFeed;
  // Drops what is past the window, persisting when anything went. Returns
  // how many went. A write that fails keeps them, and throws.
  prune: () => number;
  size: () => number;
  // Closes the file; every later write throws. The feed is still served.
  close: () => void;
};

function newEpoch(): string {
  return randomBytes(8).toString("hex");
}

export function createGatewayRecordsStore(opts: {
  path: string;
  now?: () => number;
  retentionMs?: number;
  max?: number;
  // Test seam: runs in each write's transaction, before its commit.
  beforeCommit?: () => void;
  warn?: (line: string) => void;
}): GatewayRecordsStore {
  const { path } = opts;
  const now = opts.now ?? Date.now;
  const retentionMs = opts.retentionMs ?? GATEWAY_RECORDS_RETENTION_MS;
  const max = opts.max ?? GATEWAY_RECORDS_MAX;
  const warn = opts.warn ?? ((line: string) => console.warn(line));

  let epoch = newEpoch();
  let seq = 0;
  // Ascending by seq.
  let entries: Entry[] = [];
  let byExecution = new Map<string, Entry>();
  // The seqs the file holds, and what the write under way makes it hold.
  let stored = new Set<number>();
  let writing = { entries, seq };

  function adopt(nextEntries: Entry[], nextSeq: number): void {
    entries = nextEntries;
    seq = nextSeq;
    writing = { entries, seq };
    byExecution = new Map(entries.map((e) => [e.record.executionId, e]));
  }

  // Each readable entry once, by seq; warns how many were not.
  function readEntries(candidates: Iterable<unknown>, maxSeq: number, label: string): Entry[] {
    const read: Entry[] = [];
    const seen = new Set<string | number>();
    let skipped = 0;
    for (const candidate of candidates) {
      const parsed = entrySchema.safeParse(candidate);
      if (
        !parsed.success ||
        parsed.data.seq > maxSeq ||
        seen.has(parsed.data.seq) ||
        seen.has(parsed.data.record.executionId)
      ) {
        skipped += 1;
        continue;
      }
      seen.add(parsed.data.seq).add(parsed.data.record.executionId);
      read.push(parsed.data);
    }
    if (skipped > 0) {
      warn(`[hub] ${label}: skipped ${skipped} unreadable ${skipped === 1 ? "record" : "records"}`);
    }
    return read.sort((a, b) => a.seq - b.seq);
  }

  function load(db: Database): void {
    const head = headSchema.parse({
      epoch: gatewayMeta(db, "epoch"),
      seq: Number(gatewayMeta(db, "seq")),
    });
    const rows = db
      .query<
        { seq: number; received_at: number; record: string },
        []
      >("SELECT seq, received_at, record FROM records ORDER BY seq")
      .all();
    epoch = head.epoch;
    // Never below a row the file holds, so a new record takes no held seq.
    const mark = Math.max(head.seq, rows.at(-1)?.seq ?? 0);
    // An unreadable row counts as stored, so the next write drops it.
    stored = new Set(rows.map((row) => row.seq));
    adopt(
      readEntries(
        rows.map((row) => ({
          seq: row.seq,
          receivedAt: row.received_at,
          record: parseJson(row.record),
        })),
        mark,
        GATEWAY_RECORDS_FILE,
      ),
      mark,
    );
  }

  // gateway-records.json: the feed as it stood, its epoch, high-water mark and
  // seqs kept, so a client's cursor still works. Beside a feed this file
  // already holds (an older build ran in between), its unknown records follow
  // that feed's own.
  function takeOldFile(json: unknown): boolean {
    const file = oldFileSchema.safeParse(json);
    if (!file.success) return false;
    const old = readEntries(file.data.records, file.data.seq, OLD_RECORDS_FILE);
    if (seq === 0) {
      epoch = file.data.epoch;
      adopt(old, file.data.seq);
      return true;
    }
    let nextSeq = seq;
    const added = old
      .filter((e) => !byExecution.has(e.record.executionId))
      .map((e) => ({ ...e, seq: (nextSeq += 1) }));
    adopt([...entries, ...added].slice(-max), nextSeq);
    return true;
  }

  const file = openGatewayDatabase({
    path,
    tag: "[hub]",
    schema:
      "CREATE TABLE records(seq INTEGER PRIMARY KEY, received_at INTEGER NOT NULL, record TEXT NOT NULL)",
    load,
    write: (db) => {
      const kept = new Set<number>();
      const insert = db.query("INSERT INTO records(seq,received_at,record) VALUES (?,?,?)");
      for (const e of writing.entries) {
        kept.add(e.seq);
        if (!stored.has(e.seq)) insert.run(e.seq, e.receivedAt, JSON.stringify(e.record));
      }
      const drop = db.query("DELETE FROM records WHERE seq=?");
      for (const held of stored) if (!kept.has(held)) drop.run(held);
      setGatewayMeta(db, "epoch", epoch);
      setGatewayMeta(db, "seq", String(writing.seq));
    },
    committed: () => {
      stored = new Set(writing.entries.map((e) => e.seq));
    },
    oldFiles: [{ path: join(dirname(path), OLD_RECORDS_FILE), take: takeOldFile }],
    warn,
    beforeCommit: opts.beforeCommit,
  });

  // Makes the file, then the feed, hold these entries. A write that fails
  // throws and leaves both as they were.
  function commit(nextEntries: Entry[], nextSeq: number): void {
    writing = { entries: nextEntries, seq: nextSeq };
    try {
      file.save();
    } catch (err) {
      writing = { entries, seq };
      throw err;
    }
    adopt(nextEntries, nextSeq);
  }

  const live = (list: readonly Entry[], at: number) =>
    list.filter((e) => e.receivedAt > at - retentionMs);

  function parseCursor(since: string | null): number {
    if (since === null) return 0;
    const match = /^([0-9a-f]{16})\.(\d{1,15})$/.exec(since);
    if (match === null || match[1] !== epoch) return 0;
    return Number(match[2]);
  }

  return {
    add(records, addOpts = {}) {
      file.ready();
      const at = now();
      const accepted: string[] = [];
      const fresh: Entry[] = [];
      let nextSeq = seq;
      const batch = new Set<string>();
      for (const record of records) {
        const id = record.executionId;
        if (byExecution.has(id) || batch.has(id)) {
          accepted.push(id);
          continue;
        }
        if (addOpts.push === true && Date.parse(record.timestamp) <= at - retentionMs) {
          accepted.push(id);
          continue;
        }
        batch.add(id);
        nextSeq += 1;
        fresh.push({ seq: nextSeq, receivedAt: at, record: { ...record } });
        accepted.push(id);
      }
      if (fresh.length === 0) return { stored: 0, accepted };
      // Pruned on write, the window first, then the cap.
      let next = live([...entries, ...fresh], at);
      if (next.length > max) {
        const over = next.length - max;
        next = next.slice(over);
        warn(`[hub] Gateway record feed is full; dropped its ${over} oldest`);
      }
      commit(next, nextSeq);
      const stored = fresh.filter((e) => byExecution.has(e.record.executionId)).length;
      return { stored, accepted };
    },
    feed(since) {
      const after = parseCursor(since);
      const at = now();
      const page: Entry[] = [];
      for (const entry of entries) {
        if (entry.seq <= after || entry.receivedAt <= at - retentionMs) continue;
        page.push(entry);
        if (page.length === GATEWAY_RECORDS_PAGE_MAX) break;
      }
      const last = page.length === 0 ? seq : page[page.length - 1]!.seq;
      return { records: page.map((e) => ({ ...e.record })), cursor: `${epoch}.${last}` };
    },
    prune() {
      const next = live(entries, now());
      const gone = entries.length - next.length;
      if (gone === 0) return 0;
      commit(next, seq);
      return gone;
    },
    size: () => entries.length,
    close: file.close,
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
