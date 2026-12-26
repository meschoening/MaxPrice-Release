import type { ReducedGatewayRecord } from "@maxprice/shared";
import {
  GATEWAY_EMAIL_HASH,
  type ClientGatewayDatabase,
  type GatewayOffer,
  type PendingGatewayRecord,
} from "./gateway-database";

export type { GatewayOffer, PendingGatewayRecord };

// The Gateway records this client holds (ADR-0141 §5, D3), in three parts:
//
// - `pending`: reduced records offered for matching (a drain's, or the Hub
//   feed's) and not yet matched, each with its credential's email hash where
//   this machine read one, and when it was received. A record is matched
//   within 24 hours of receipt or not at all (`GATEWAY_PENDING_TTL_MS`),
//   because a line can be written after its record arrives.
// - `seen`: every `executionId` offered, with when it was first received, kept
//   7 days (`GATEWAY_SEEN_TTL_MS`, the Hub feed's window), so a record drained
//   twice, or served again by the feed, is never matched twice.
// - `outbox`: the records this client drained in fallback, matched or not,
//   kept until the Hub acknowledges them in a push-up. Reduced records only:
//   the email hash never travels (ADR-0137 §1).
//
// LOCAL ONLY. Its rows are `gateway.sqlite`'s (gateway-database.ts), written
// only once something was offered or put in the outbox: an install with no
// Gateway writes nothing. A write that fails is logged, and the next one saves
// its rows too.
//
// What a crash would lose is written at once: a newly offered record, the
// outbox and its acks. A removal (`remove`, `expire`) waits for the next write.
// For a match that is its evidence's write (gateway-matcher.ts), so both are
// durable at once. Until the next write the file still holds a record ignored
// or expired, which a restart ignores or expires again.

export const GATEWAY_PENDING_TTL_MS = 24 * 60 * 60 * 1000;
export const GATEWAY_SEEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type GatewayPendingStore = {
  // Admits each offer whose `executionId` was not seen within 7 days, as
  // pending, received now. Returns the admitted ones; the rest are ignored.
  admit: (offers: readonly GatewayOffer[]) => PendingGatewayRecord[];
  // Every pending record, oldest receipt first.
  pending: () => readonly PendingGatewayRecord[];
  // Removes pending records (matched, or consumed as ignored); their ids stay
  // seen. On disk with the next write (header).
  remove: (executionIds: Iterable<string>) => void;
  // Drops pending records received more than 24 hours ago, and seen ids more
  // than 7 days old. Returns the expired pending records. On disk with the next
  // write (header).
  expire: () => PendingGatewayRecord[];
  // The fallback drain's outbox (ADR-0141 §5): records kept until acked.
  addOutbox: (records: readonly ReducedGatewayRecord[]) => void;
  outbox: () => readonly ReducedGatewayRecord[];
  ack: (executionIds: Iterable<string>) => void;
};

export function createGatewayPendingStore(opts: {
  database: ClientGatewayDatabase;
  now?: () => number;
}): GatewayPendingStore {
  const now = opts.now ?? Date.now;
  const { pending, seen, outbox, save } = opts.database;

  return {
    admit: (offers) => {
      const at = now();
      const admitted: PendingGatewayRecord[] = [];
      for (const offer of offers) {
        const id = offer.reduced.executionId;
        if (seen.has(id)) continue;
        seen.set(id, at);
        const emailHash =
          offer.emailHash !== undefined && GATEWAY_EMAIL_HASH.test(offer.emailHash)
            ? offer.emailHash
            : undefined;
        const record: PendingGatewayRecord = {
          reduced: offer.reduced,
          ...(emailHash === undefined ? {} : { emailHash }),
          receivedAt: at,
        };
        pending.set(id, record);
        admitted.push(record);
      }
      if (admitted.length > 0) save();
      return admitted;
    },
    pending: () => [...pending.values()],
    remove: (executionIds) => {
      for (const id of executionIds) pending.delete(id);
    },
    expire: () => {
      const at = now();
      const expired: PendingGatewayRecord[] = [];
      for (const [id, record] of pending.entries()) {
        if (at - record.receivedAt > GATEWAY_PENDING_TTL_MS) {
          pending.delete(id);
          expired.push(record);
        }
      }
      for (const [id, firstAt] of seen.entries()) {
        if (at - firstAt > GATEWAY_SEEN_TTL_MS && !pending.has(id)) seen.delete(id);
      }
      return expired;
    },
    addOutbox: (records) => {
      let changed = false;
      for (const r of records) {
        if (outbox.has(r.executionId)) continue;
        outbox.set(r.executionId, r);
        changed = true;
      }
      if (changed) save();
    },
    outbox: () => [...outbox.values()],
    ack: (executionIds) => {
      let changed = false;
      for (const id of executionIds) if (outbox.delete(id)) changed = true;
      if (changed) save();
    },
  };
}
