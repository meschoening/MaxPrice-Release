import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { openClientGatewayDatabase, type ClientGatewayDatabase } from "./gateway-database";
import { STORAGE_FILE } from "./storage";

// A client's gateway.sqlite in tests: databases closed before their directory
// is deleted (Windows deletes no open file), and the file's rows read as a
// process beside the store would read them.

const open: ClientGatewayDatabase[] = [];

export function openTestGatewayDatabase(
  dir: string,
  opts: Omit<Parameters<typeof openClientGatewayDatabase>[0], "dir"> = {},
): ClientGatewayDatabase {
  const database = openClientGatewayDatabase({ dir, ...opts });
  open.push(database);
  return database;
}

export function closeTestGatewayDatabases(): void {
  for (const database of open.splice(0)) database.close();
}

export type GatewayFileRows = {
  // By session, then line.
  evidence: { session: string; line: string; organization: string | null }[];
  pending: string[];
  seen: string[];
  outbox: string[];
};

/** What `dir`'s gateway.sqlite holds, sorted but for `pending` and `outbox`; empty when there is no file. */
export function gatewayFileRows(dir: string): GatewayFileRows {
  const path = join(dir, STORAGE_FILE.gateway);
  const none: GatewayFileRows = { evidence: [], pending: [], seen: [], outbox: [] };
  if (!existsSync(path)) return none;
  const db = new Database(path);
  try {
    // A file whose first write never committed holds no table.
    if (db.query("SELECT 1 FROM sqlite_master LIMIT 1").get() === null) return none;
    const ids = (sql: string) =>
      db
        .query<{ id: string }, []>(sql)
        .all()
        .map((row) => row.id);
    return {
      evidence: db
        .query<
          GatewayFileRows["evidence"][number],
          []
        >("SELECT session, line, organization FROM evidence ORDER BY session, line")
        .all(),
      pending: ids("SELECT id FROM pending ORDER BY n"),
      seen: ids("SELECT id FROM seen ORDER BY id"),
      outbox: ids("SELECT id FROM outbox ORDER BY n"),
    };
  } finally {
    db.close();
  }
}
