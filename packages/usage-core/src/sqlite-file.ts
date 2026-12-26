import { constants, type Database, type SQLiteError } from "bun:sqlite";

// What the products' SQLite files share (fleet-sync-store.ts, gateway/database.ts).

// Deletes the WAL and its -shm when the last connection closes, or when the
// journal leaves WAL mode. macOS's SQLite, which bun:sqlite uses there, keeps
// them unless told not to (persistent WAL is Apple's default); elsewhere this
// is the default already (ADR-0146 §1, §14).
export function dropWalOnClose(db: Database): void {
  db.fileControl(constants.SQLITE_FCNTL_PERSIST_WAL, 0);
}

// SQLite's primary result codes (sqlite3.h) that describe the file: a SQL
// error (a foreign schema's "no such column"), a schema change, a row too big,
// a constraint, a datatype mismatch, corruption, not a database. Every other
// code (I/O, a full disk, cannot open, read-only, no memory, permission, busy,
// locked) is about the disk or the process.
const SQLITE_FILE_CODES: ReadonlySet<number> = new Set([1, 11, 17, 18, 19, 20, 26]);

/** Whether an SQLite error says something about the file itself, rather than the disk or the process. */
export function sqliteErrorNamesTheFile(error: SQLiteError): boolean {
  return SQLITE_FILE_CODES.has(error.errno & 0xff);
}
