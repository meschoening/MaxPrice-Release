import { Database, SQLiteError } from "bun:sqlite";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { basename, dirname } from "node:path";
import { dropWalOnClose, sqliteErrorNamesTheFile } from "../sqlite-file";

// `gateway.sqlite` (ADR-0141 §1, §5; #940): the Hub's Gateway record feed, or a
// client's Gateway evidence, pending records, seen ids and outbox. Each side
// keeps its rows in memory, as it did when they were JSON files, and this file
// is where they last: a save writes the rows that changed, in one transaction,
// durable when it returns.
//
// This module holds what the two sides share, and knows none of their tables:
//
// - NO GATEWAY, NO FILE. Nothing is created until the first save.
// - AN UNREADABLE FILE (damage, another format) is kept as `.bak`, its WAL as
//   `.bak-wal`, and the store starts empty. A file that cannot be opened for a
//   reason that is not its own (locked, no permission, a failing disk) is left
//   where it is: the store starts empty, and each save tries to read it again
//   before it writes, so nothing is written over rows nobody read.
// - THE OLD JSON FILES are read once, at the first open, into memory as changed
//   rows, so one transaction writes them all and notes each file's digest.
//   Only then are they deleted. When that save fails they stay, and the next
//   save, or the next boot, writes them again. A file whose digest is already
//   noted was imported by a process that died before the delete: it is deleted
//   unread, so a record matched or acknowledged since does not come back. Any
//   other old file beside a database (an older build ran in between) is merged,
//   and the database's own rows win.

const FORMAT = 1;
const BUSY_TIMEOUT_MS = 5000;

/** One JSON file `gateway.sqlite` replaced. */
export type OldGatewayFile = {
  path: string;
  // Takes the file's rows into memory as changed ones, skipping what cannot be
  // read and what the database already settled. False, having taken nothing,
  // when the file as a whole cannot be read.
  take: (json: unknown) => boolean;
};

export type GatewayDatabaseOptions = {
  path: string;
  // The process, as its log lines name it.
  tag: "[hub]" | "[sidecar]";
  // The store's tables. `meta(name, value)` is this module's (gatewayMeta).
  schema: string;
  // Takes every row of an existing file into memory. It runs its queries
  // before it changes anything, so a throw (damage) leaves the store empty.
  load: (db: Database) => void;
  // Writes what changed since the last commit, inside the save's transaction.
  write: (db: Database) => void;
  // The transaction `write` ran in is durable.
  committed: () => void;
  oldFiles: readonly OldGatewayFile[];
  warn: (line: string) => void;
  // Test seam: runs after `write`, before the commit; a throw fails the save.
  beforeCommit?: () => void;
};

export type GatewayDatabase = {
  // Reads the file when the open could not. Throws while it still cannot.
  ready: () => void;
  // Writes what changed. Throws when it could not, and the file is as it was.
  save: () => void;
  close: () => void;
};

export function gatewayMeta(db: Database, name: string): string | undefined {
  return db.query<{ value: string }, [string]>("SELECT value FROM meta WHERE name=?").get(name)
    ?.value;
}

export function setGatewayMeta(db: Database, name: string, value: string): void {
  db.query("INSERT OR REPLACE INTO meta(name,value) VALUES (?,?)").run(name, value);
}

export function openGatewayDatabase(opts: GatewayDatabaseOptions): GatewayDatabase {
  const { path, tag, warn } = opts;
  const name = basename(path);
  let db: Database | null = null;
  // The file, if there was one, and the old JSON files are in memory.
  let loaded = false;
  let closed = false;
  // Old files in memory whose rows no commit holds yet.
  let taken: { path: string; digest: string }[] = [];

  const format = (from: Database): number =>
    from.query<{ user_version: number }, []>("PRAGMA user_version").get()!.user_version;

  // Opens the file, creating it when missing, and loads what it holds.
  function connect(): Database {
    mkdirSync(dirname(path), { recursive: true });
    const opened = new Database(path, { create: true, strict: true });
    try {
      dropWalOnClose(opened);
      opened.exec(`PRAGMA busy_timeout=${BUSY_TIMEOUT_MS}`);
      const tables = opened
        .query<{ count: number }, []>("SELECT count(*) AS count FROM sqlite_master")
        .get()!.count;
      // No table: created by a save that never committed.
      if (tables > 0) {
        if (format(opened) !== FORMAT) throw new Error(`format ${format(opened)} is not known`);
        const check = opened.query<{ quick_check: string }, []>("PRAGMA quick_check").get();
        if (check?.quick_check !== "ok") throw new Error("integrity check failed");
        opts.load(opened);
      }
      // After the checks: it rewrites the header, and a file set aside keeps
      // its own bytes.
      opened.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL");
      return opened;
    } catch (err) {
      opened.close();
      throw err;
    }
  }

  // The WAL goes first: left behind, SQLite would replay it into the next file.
  function setAside(): void {
    rmSync(`${path}.bak`, { force: true });
    rmSync(`${path}.bak-wal`, { force: true });
    if (existsSync(`${path}-wal`)) renameSync(`${path}-wal`, `${path}.bak-wal`);
    renameSync(path, `${path}.bak`);
    rmSync(`${path}-shm`, { force: true });
  }

  function load(): void {
    if (existsSync(path)) {
      try {
        db = connect();
      } catch (err) {
        if (err instanceof SQLiteError && !sqliteErrorNamesTheFile(err)) throw err;
        setAside();
        warn(`${tag} ${name} unreadable; starting empty (kept .bak): ${reason(err)}`);
      }
    }
    loaded = true;
    for (const old of opts.oldFiles) takeOldFile(old);
  }

  function takeOldFile(old: OldGatewayFile): void {
    const label = basename(old.path);
    let bytes: Buffer;
    try {
      bytes = readFileSync(old.path);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        warn(`${tag} ${label} could not be read; the next boot tries again: ${reason(err)}`);
      }
      return;
    }
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (db !== null && format(db) !== 0 && gatewayMeta(db, `imported ${label}`) === digest) {
      removeOldFile(old.path);
      return;
    }
    let json: unknown;
    try {
      json = JSON.parse(bytes.toString("utf8"));
    } catch {
      json = undefined;
    }
    if (json !== undefined && old.take(json)) {
      taken.push({ path: old.path, digest });
      return;
    }
    try {
      renameSync(old.path, `${old.path}.bak`);
      warn(`${tag} ${label} unreadable; not imported (kept .bak)`);
    } catch (err) {
      warn(`${tag} ${label} unreadable; not imported, and not renamed to .bak: ${reason(err)}`);
    }
  }

  function removeOldFile(oldPath: string): void {
    try {
      rmSync(oldPath, { force: true });
      rmSync(`${oldPath}.tmp`, { force: true });
    } catch (err) {
      // Its digest is noted, so the next boot deletes it unread.
      warn(`${tag} ${basename(oldPath)} is imported but could not be deleted: ${reason(err)}`);
    }
  }

  function ready(): void {
    if (closed) throw new Error(`${name} is closed`);
    if (!loaded) load();
  }

  function save(): void {
    ready();
    const open = (db ??= connect());
    const imported = taken;
    open
      .transaction(() => {
        if (format(open) === 0) {
          open.exec(
            "CREATE TABLE meta(name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;" +
              `${opts.schema}; PRAGMA user_version=${FORMAT};`,
          );
        }
        opts.write(open);
        for (const old of imported) {
          setGatewayMeta(open, `imported ${basename(old.path)}`, old.digest);
        }
        opts.beforeCommit?.();
      })
      .immediate();
    taken = [];
    opts.committed();
    if (imported.length === 0) return;
    for (const old of imported) removeOldFile(old.path);
    // An import can be megabytes, and the WAL file never shrinks by itself.
    try {
      open.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } catch {
      // A later checkpoint, or the close, does it.
    }
  }

  try {
    load();
  } catch (err) {
    warn(`${tag} ${name} could not be opened; starting empty: ${reason(err)}`);
  }
  if (taken.length > 0) {
    try {
      save();
    } catch (err) {
      const files = taken.map((old) => basename(old.path)).join(", ");
      warn(
        `${tag} ${files} could not be moved into ${name}; kept for the next try: ${reason(err)}`,
      );
    }
  }

  return {
    ready,
    save,
    close: () => {
      closed = true;
      db?.close();
      db = null;
    },
  };
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
