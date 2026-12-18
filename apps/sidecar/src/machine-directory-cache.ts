import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { machineDirectorySchema, type MachineDirectoryEntry } from "@maxprice/shared";

// ADR-0041 — the client-side [[Machine directory]] cache. A tiny RAM copy of the
// hub's authoritative directory (machineId → display name), persisted to one
// small JSON file so machine names still render when the app opens OFFLINE —
// before, or without, a hub connection. fleet.ts (Task 9) refreshes it on
// connect and on every hub:machines poke; the loopback GET /api/machines
// (Task 10) serves list().
//
// Unlike the hub's own directory (apps/hub/src/machine-directory.ts) this copy
// is DISPOSABLE: the hub is the source of truth, so a missing or corrupt file
// just starts empty and the next refresh repairs it — no .bak, no merge. The
// disk write is a pure offline nicety, so a persist failure only warns while
// RAM keeps serving.
//
// The file holds the directory of record alone (`machineDirectorySchema`,
// #848): each entry's `machineId`, `name`, `registeredAt`, `mergedInto` and
// published Home, `homeMemberships` (ADR-0139 §6, #635). The Hub's joined
// stats (`live`, `lastSeenAt`, `eventCount`, `lastEventAt`, `lastPushAt`) are
// never kept: they were as old as the last pull, and no client reads them. A
// file an older build cached still carries them, and a v6 client's carries
// `homeOrganization` too; `load` strips every such key, so they are never
// served, and the next refresh rewrites the file without them. A v6 file's
// peers are presumed, offline, as though they had published nothing (under
// this machine's Home Organization, with no Account: its peers are still
// peers, as its `mergedInto` chains say, ADR-0137 §4's 2026-11-09 note)
// until that refresh. No migration, as the cache is disposable.

export type MachineDirectoryCache = {
  load: () => void;
  update: (machines: MachineDirectoryEntry[]) => void;
  list: () => MachineDirectoryEntry[];
};

export function createMachineDirectoryCache(opts: { path: string }): MachineDirectoryCache {
  const path = opts.path;
  let machines: MachineDirectoryEntry[] = [];

  return {
    // Synchronous read at the caller's chosen moment. A MISSING file is the
    // benign first-run case (silent); a present-but-unreadable file is a genuine
    // anomaly worth a single warn. Either way we fall back to an empty list and
    // never throw — names are a nicety, and the hub will resend the directory.
    load: () => {
      let text: string;
      try {
        text = readFileSync(path, "utf8");
      } catch (err) {
        // A MISSING file is the benign first-run case (silent); a present-but-
        // unreadable one (EACCES, EIO, …) is a genuine anomaly worth a single
        // warn — matching the doc comment above. Either way, start empty.
        machines = [];
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
          console.warn(
            `[sidecar] machine directory cache at ${path} was unreadable — starting empty:`,
            err,
          );
        }
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        machines = [];
        console.warn(`[sidecar] machine directory cache at ${path} was corrupt — starting empty`);
        return;
      }
      const result = machineDirectorySchema.safeParse(parsed);
      if (!result.success) {
        machines = [];
        console.warn(
          `[sidecar] machine directory cache at ${path} failed validation — starting empty`,
        );
        return;
      }
      machines = result.data.machines;
    },

    // The hub's list is AUTHORITATIVE — replace wholesale, never merge. RAM is
    // updated first so list() serves the fresh names even if the disk write
    // fails; the atomic tmp+rename persist (the settings-file pattern) is a pure
    // offline convenience, so a write failure only warns.
    update: (next) => {
      machines = next;
      try {
        const tmp = `${path}.tmp`;
        writeFileSync(tmp, `${JSON.stringify({ machines }, null, 2)}\n`);
        renameSync(tmp, path);
      } catch (err) {
        console.warn(
          `[sidecar] failed to persist machine directory cache to ${path} (serving from memory):`,
          err,
        );
      }
    },

    list: () => machines,
  };
}
