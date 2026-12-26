import type { GatewayEvidence, GatewayEvidenceLookup } from "./engine/store";
import { GATEWAY_EMAIL_HASH, type ClientGatewayDatabase } from "./gateway-database";

// The Gateway evidence store (ADR-0141 §1, D2): one entry per transcript line a
// Gateway record was matched to, keyed by the line's store session and its
// dedup key (`fleetDedupKey(messageId, requestId)`), naming the record's
// Organization and its Account, an account uuid or the credential's email hash.
// A Codex line (ADR-0150) is keyed by its own thread and its row key
// (`fleetRowKey`, naming the Provider) instead: its Session can move when a
// parent thread's log is read later.
//
// LOCAL ONLY, like the pair table: no wire, Hub, archive or directory carries
// it, and an email hash in it never leaves this machine (ADR-0137 §1). The
// event store reads it at every append (`createEventStore`'s
// `gatewayEvidence`), as it reads a transcript's own records, so a re-parse, a
// rebuild after re-tracking, or a Local archive reset finds the evidence again
// without the record, which the Gateway's queue no longer holds.
//
// Its rows are `gateway.sqlite`'s (gateway-database.ts), written only once a
// match exists: an install with no Gateway writes nothing. An `add` writes the
// lines it adds. Entries are kept: nothing prunes a line's evidence (a
// residual: the file grows by one row per matched line).

export type GatewayEvidenceEntry = {
  sessionId: string;
  dedupKey: string;
  evidence: GatewayEvidence;
};

export type GatewayEvidenceStore = GatewayEvidenceLookup & {
  // Whether the line already holds Gateway evidence (a line is matched at
  // most once, across restarts too).
  has: (sessionId: string, dedupKey: string) => boolean;
  // Records matches and persists them in one durable write. An entry naming
  // neither an Organization nor an Account is not kept. A line that already
  // holds evidence keeps it (first match wins). Returns how many were added.
  // When the write fails the matches still apply in this process, and the next
  // write saves them.
  add: (entries: readonly GatewayEvidenceEntry[]) => number;
  size: () => number;
};

export function createGatewayEvidenceStore(opts: {
  database: ClientGatewayDatabase;
}): GatewayEvidenceStore {
  const { evidence: rows, save } = opts.database;
  return {
    lookup: rows.get,
    has: (sessionId, dedupKey) => rows.get(sessionId, dedupKey) !== undefined,
    add: (entries) => {
      const before = rows.size();
      for (const { sessionId, dedupKey, evidence } of entries) {
        const accountEmailHash =
          evidence.accountUuid === undefined ? evidence.accountEmailHash : undefined;
        if (
          evidence.organizationUuid === undefined &&
          evidence.accountUuid === undefined &&
          accountEmailHash === undefined
        ) {
          continue;
        }
        if (accountEmailHash !== undefined && !GATEWAY_EMAIL_HASH.test(accountEmailHash)) continue;
        rows.set(sessionId, dedupKey, { ...evidence, accountEmailHash });
      }
      const added = rows.size() - before;
      if (added > 0) save();
      return added;
    },
    size: rows.size,
  };
}
