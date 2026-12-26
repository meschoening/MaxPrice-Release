import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { z } from "zod";
import { reducedGatewayRecordSchema, type ReducedGatewayRecord } from "@maxprice/shared";
import { openGatewayDatabase } from "@maxprice/usage-core";
import type { GatewayEvidence } from "./engine/store";
import { STORAGE_FILE } from "./storage";

// A client's `gateway.sqlite` (ADR-0141 §1, §5; #940): the rows of the Gateway
// evidence store (gateway-evidence.ts) and of the pending store
// (gateway-pending.ts), which hold the rules. Every row is in memory, so a
// lookup is a Map read, and each changed row is noted until a save commits it.
//
// ONE SAVE FOR BOTH STORES. A save writes every row changed since the last one
// that succeeded, whichever store changed it, in one transaction. So a save
// that fails loses nothing while the process runs: the next one carries its
// rows. And a match's evidence and its pending record's removal are durable
// together, because the matcher notes the removal just before the evidence's
// save.
//
// LOCAL ONLY: no wire, Hub, archive or directory carries it, and an email hash
// in it never leaves this machine (ADR-0137 §1). A file of its own, since
// deleting `local-archive.sqlite` is that file's supported reset and the
// evidence must outlive it. The file's mechanics (created only at the first
// save, an unreadable one kept as `.bak`, the one-time import of
// `gateway-evidence.json` and `gateway-pending.json`) are usage-core's
// `gateway/database.ts`.

const OLD_EVIDENCE_FILE = "gateway-evidence.json";
const OLD_PENDING_FILE = "gateway-pending.json";

export const GATEWAY_EMAIL_HASH = /^[0-9a-f]{64}$/;

// A record offered for matching: the reduced record, and the credential's
// email hash where the machine that read it is this one (a drain here). A
// record from the Hub's feed carries no hash.
export type GatewayOffer = { reduced: ReducedGatewayRecord; emailHash?: string };
export type PendingGatewayRecord = GatewayOffer & { receivedAt: number };

const uuidField = z.string().min(1).max(256);
const evidenceSchema = z
  .object({
    organizationUuid: uuidField.optional(),
    accountUuid: uuidField.optional(),
    accountEmailHash: z.string().regex(GATEWAY_EMAIL_HASH).optional(),
  })
  .refine((e) => e.accountUuid === undefined || e.accountEmailHash === undefined);
const pendingSchema = z.object({
  reduced: reducedGatewayRecordSchema,
  emailHash: z.string().regex(GATEWAY_EMAIL_HASH).optional(),
  receivedAt: z.number().finite(),
});
// `unknown` per entry so one bad entry cannot empty the whole file.
const oldEvidenceSchema = z.object({
  version: z.literal(1),
  sessions: z.record(z.unknown()),
});
const oldPendingSchema = z.object({
  version: z.literal(1),
  pending: z.array(z.unknown()),
  seen: z.record(z.unknown()),
  outbox: z.array(z.unknown()),
});

// Every table is keyed by `n` alone, in the order written: the ids are looked
// up in memory, and an index over a Gateway's random ids would touch pages all
// over the file for each record.
const SCHEMA = `
  CREATE TABLE evidence(n INTEGER PRIMARY KEY, session TEXT NOT NULL, line TEXT NOT NULL,
    organization TEXT, account TEXT, email_hash TEXT);
  CREATE TABLE pending(n INTEGER PRIMARY KEY, id TEXT NOT NULL, received_at REAL NOT NULL,
    email_hash TEXT, record TEXT NOT NULL);
  CREATE TABLE seen(n INTEGER PRIMARY KEY, id TEXT NOT NULL, at REAL NOT NULL);
  CREATE TABLE outbox(n INTEGER PRIMARY KEY, id TEXT NOT NULL, record TEXT NOT NULL)`;

// Rows by id, in the order they were set.
export type GatewayRows<V> = {
  get: (id: string) => V | undefined;
  has: (id: string) => boolean;
  values: () => IterableIterator<V>;
  entries: () => IterableIterator<[string, V]>;
  set: (id: string, value: V) => void;
  // Whether there was such a row.
  delete: (id: string) => boolean;
};

export type GatewayEvidenceRows = {
  get: (sessionId: string, dedupKey: string) => GatewayEvidence | undefined;
  set: (sessionId: string, dedupKey: string, evidence: GatewayEvidence) => void;
  size: () => number;
};

export type ClientGatewayDatabase = {
  evidence: GatewayEvidenceRows;
  pending: GatewayRows<PendingGatewayRecord>;
  seen: GatewayRows<number>;
  outbox: GatewayRows<ReducedGatewayRecord>;
  // Writes every changed row. One that fails is logged, and its rows go with
  // the next save.
  save: () => void;
  // Writes what is still unsaved, and closes the file.
  close: () => void;
};

type StoredRows<V> = GatewayRows<V> & {
  // A row read from the file, or null for one that cannot be read, which the
  // next save drops. What this process changed meanwhile wins.
  read: (n: number, id: string, value: V | null) => void;
  unsaved: () => boolean;
  // Makes the file's rows of each changed id what memory holds: replaced, or
  // gone. `insert` adds one row and returns its `n`.
  write: (db: Database, insert: (id: string, value: V) => number) => void;
  committed: () => void;
};

function storedRows<V>(table: "pending" | "seen" | "outbox"): StoredRows<V> {
  const rows = new Map<string, V>();
  // Each id's row in the file, and the ids whose row there is not as it is here.
  const stored = new Map<string, number>();
  const changed = new Set<string>();
  let written: [string, number][] = [];
  return {
    get: (id) => rows.get(id),
    has: (id) => rows.has(id),
    values: () => rows.values(),
    entries: () => rows.entries(),
    set: (id, value) => {
      rows.set(id, value);
      // Last among the changed too, so the file keeps the rows' order.
      changed.delete(id);
      changed.add(id);
    },
    delete: (id) => {
      if (!rows.delete(id)) return false;
      changed.add(id);
      return true;
    },
    read: (n, id, value) => {
      stored.set(id, n);
      if (changed.has(id)) return;
      if (value === null) changed.add(id);
      else rows.set(id, value);
    },
    unsaved: () => changed.size > 0,
    write: (db, insert) => {
      written = [];
      const drop = db.query(`DELETE FROM ${table} WHERE n=? AND id=?`);
      for (const id of changed) {
        const n = stored.get(id);
        if (n !== undefined) drop.run(n, id);
        const value = rows.get(id);
        if (value !== undefined) written.push([id, insert(id, value)]);
      }
    },
    committed: () => {
      for (const id of changed) stored.delete(id);
      for (const [id, n] of written) stored.set(id, n);
      changed.clear();
    },
  };
}

type EvidenceRow = {
  session: string;
  line: string;
  organization: string | null;
  account: string | null;
  email_hash: string | null;
};

export function openClientGatewayDatabase(opts: {
  // The data dir.
  dir: string;
  warn?: (line: string) => void;
  // Test seam: runs in each save's transaction, before its commit.
  beforeCommit?: () => void;
}): ClientGatewayDatabase {
  const warn = opts.warn ?? ((line: string) => console.warn(line));
  // Nested, so the lookup at every append builds no key.
  const sessions = new Map<string, Map<string, GatewayEvidence>>();
  let evidenceCount = 0;
  let unsavedEvidence: { sessionId: string; dedupKey: string; evidence: GatewayEvidence }[] = [];
  const pending = storedRows<PendingGatewayRecord>("pending");
  const seen = storedRows<number>("seen");
  const outbox = storedRows<ReducedGatewayRecord>("outbox");

  // The first evidence of a line stays. Whether it was added.
  function putEvidence(sessionId: string, dedupKey: string, evidence: GatewayEvidence): boolean {
    let lines = sessions.get(sessionId);
    if (lines === undefined) {
      lines = new Map();
      sessions.set(sessionId, lines);
    }
    if (lines.has(dedupKey)) return false;
    lines.set(dedupKey, evidence);
    evidenceCount += 1;
    return true;
  }

  const evidence: GatewayEvidenceRows = {
    get: (sessionId, dedupKey) => sessions.get(sessionId)?.get(dedupKey),
    set: (sessionId, dedupKey, value) => {
      if (putEvidence(sessionId, dedupKey, value)) {
        unsavedEvidence.push({ sessionId, dedupKey, evidence: value });
      }
    },
    size: () => evidenceCount,
  };

  function parseEvidence(candidate: unknown): GatewayEvidence | null {
    const parsed = evidenceSchema.safeParse(candidate);
    if (!parsed.success) return null;
    const { organizationUuid, accountUuid, accountEmailHash } = parsed.data;
    return { organizationUuid, accountUuid, accountEmailHash };
  }

  function parsePending(candidate: unknown): PendingGatewayRecord | null {
    const parsed = pendingSchema.safeParse(candidate);
    if (!parsed.success) return null;
    const { reduced, emailHash, receivedAt } = parsed.data;
    return { reduced, ...(emailHash === undefined ? {} : { emailHash }), receivedAt };
  }

  function warnSkipped(label: string, skipped: number): void {
    if (skipped === 0) return;
    warn(
      `[sidecar] ${label}: skipped ${skipped} unreadable ${skipped === 1 ? "entry" : "entries"}`,
    );
  }

  function load(db: Database): void {
    const evidenceRows = db.query<EvidenceRow, []>("SELECT * FROM evidence ORDER BY n").all();
    const pendingRows = db
      .query<
        { n: number; id: string; received_at: number; email_hash: string | null; record: string },
        []
      >("SELECT * FROM pending ORDER BY n")
      .all();
    const seenRows = db
      .query<{ n: number; id: string; at: number }, []>("SELECT * FROM seen ORDER BY n")
      .all();
    const outboxRows = db
      .query<{ n: number; id: string; record: string }, []>("SELECT * FROM outbox ORDER BY n")
      .all();
    let skipped = 0;
    for (const row of evidenceRows) {
      const read = parseEvidence({
        organizationUuid: row.organization ?? undefined,
        accountUuid: row.account ?? undefined,
        accountEmailHash: row.email_hash ?? undefined,
      });
      if (read === null) skipped += 1;
      else putEvidence(row.session, row.line, read);
    }
    for (const row of seenRows) seen.read(row.n, row.id, row.at);
    for (const row of pendingRows) {
      const read = parsePending({
        reduced: parseJson(row.record),
        emailHash: row.email_hash ?? undefined,
        receivedAt: row.received_at,
      });
      if (read === null) skipped += 1;
      pending.read(row.n, row.id, read);
    }
    for (const row of outboxRows) {
      const read = reducedGatewayRecordSchema.safeParse(parseJson(row.record));
      if (!read.success) skipped += 1;
      outbox.read(row.n, row.id, read.success ? read.data : null);
    }
    warnSkipped(STORAGE_FILE.gateway, skipped);
  }

  function takeOldEvidence(json: unknown): boolean {
    const file = oldEvidenceSchema.safeParse(json);
    if (!file.success) return false;
    let skipped = 0;
    for (const [sessionId, lines] of Object.entries(file.data.sessions)) {
      if (typeof lines !== "object" || lines === null || Array.isArray(lines)) {
        skipped += 1;
        continue;
      }
      for (const [dedupKey, candidate] of Object.entries(lines)) {
        const read = parseEvidence(candidate);
        if (read === null) skipped += 1;
        else evidence.set(sessionId, dedupKey, read);
      }
    }
    warnSkipped(OLD_EVIDENCE_FILE, skipped);
    return true;
  }

  function takeOldPending(json: unknown): boolean {
    const file = oldPendingSchema.safeParse(json);
    if (!file.success) return false;
    let skipped = 0;
    // A record the database has seen is pending there, or settled.
    const known = new Set([...seen.entries()].map(([id]) => id));
    for (const [id, at] of Object.entries(file.data.seen)) {
      if (typeof at !== "number" || !Number.isFinite(at)) skipped += 1;
      else if (!known.has(id)) seen.set(id, at);
    }
    for (const candidate of file.data.pending) {
      const read = parsePending(candidate);
      if (read === null) {
        skipped += 1;
        continue;
      }
      const id = read.reduced.executionId;
      if (known.has(id)) continue;
      pending.set(id, read);
      if (!seen.has(id)) seen.set(id, read.receivedAt);
    }
    for (const candidate of file.data.outbox) {
      const read = reducedGatewayRecordSchema.safeParse(candidate);
      if (!read.success) skipped += 1;
      else if (!outbox.has(read.data.executionId)) outbox.set(read.data.executionId, read.data);
    }
    warnSkipped(OLD_PENDING_FILE, skipped);
    return true;
  }

  function write(db: Database): void {
    const addEvidence = db.query(
      "INSERT INTO evidence(session,line,organization,account,email_hash) VALUES (?,?,?,?,?)",
    );
    for (const { sessionId, dedupKey, evidence: e } of unsavedEvidence) {
      addEvidence.run(
        sessionId,
        dedupKey,
        e.organizationUuid ?? null,
        e.accountUuid ?? null,
        e.accountEmailHash ?? null,
      );
    }
    const addSeen = db.query("INSERT INTO seen(id,at) VALUES (?,?)");
    const addPending = db.query(
      "INSERT INTO pending(id,received_at,email_hash,record) VALUES (?,?,?,?)",
    );
    const addOutbox = db.query("INSERT INTO outbox(id,record) VALUES (?,?)");
    seen.write(db, (id, at) => Number(addSeen.run(id, at).lastInsertRowid));
    pending.write(db, (id, r) =>
      Number(
        addPending.run(id, r.receivedAt, r.emailHash ?? null, JSON.stringify(r.reduced))
          .lastInsertRowid,
      ),
    );
    outbox.write(db, (id, r) => Number(addOutbox.run(id, JSON.stringify(r)).lastInsertRowid));
  }

  const file = openGatewayDatabase({
    path: join(opts.dir, STORAGE_FILE.gateway),
    tag: "[sidecar]",
    schema: SCHEMA,
    load,
    write,
    committed: () => {
      unsavedEvidence = [];
      for (const rows of [pending, seen, outbox]) rows.committed();
    },
    oldFiles: [
      { path: join(opts.dir, OLD_EVIDENCE_FILE), take: takeOldEvidence },
      { path: join(opts.dir, OLD_PENDING_FILE), take: takeOldPending },
    ],
    warn,
    beforeCommit: opts.beforeCommit,
  });

  let closed = false;
  function save(): void {
    try {
      file.save();
    } catch (err) {
      console.error(`[sidecar] ${STORAGE_FILE.gateway} write failed:`, err);
    }
  }

  return {
    evidence,
    pending,
    seen,
    outbox,
    save,
    close: () => {
      if (closed) return;
      closed = true;
      const unsaved =
        unsavedEvidence.length > 0 || [pending, seen, outbox].some((rows) => rows.unsaved());
      if (unsaved) save();
      file.close();
    },
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
