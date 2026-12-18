import { readFile } from "node:fs/promises";
import { join } from "node:path";

// #893 (ADR-0175 §1) — a Keychain home: a Codex home whose `config.toml` sets
// the top-level `cli_auth_credentials_store` to `"keyring"` or `"auto"`, on
// macOS. Codex keeps such a home's login in the login keychain, where a
// `codex` other than the one that wrote it can raise macOS's prompt, and its
// app-server waits on that prompt.
//
// This is the one key of a home's files MaxPrice reads: never `auth.json`,
// never the keychain item (ADR-0152 §1 as ADR-0175 amends it). The file is
// read again before each read, so an edit applies from that home's next read.
// A missing or unparsable file, any other value, and every platform but
// macOS make no Keychain home.

// The values that keep a home's login in the keychain (Codex 0.174.0's
// `AuthCredentialsStoreMode`): `auto` uses it where it can, and on macOS it
// can.
export const CODEX_KEYCHAIN_STORES: readonly string[] = ["keyring", "auto"];

export type CodexKeychainHostOptions = {
  // The platform whose Keychain homes these are: this process's.
  platform?: NodeJS.Platform;
  // How a file is read: `node:fs/promises`', as UTF-8. Asynchronous, so a
  // home on a stalled mount holds up only its own read.
  readFile?: (path: string) => Promise<string>;
};

/** Whether `home` is a Keychain home (ADR-0175 §1). */
export async function isCodexKeychainHome(
  home: string,
  opts: CodexKeychainHostOptions = {},
): Promise<boolean> {
  if ((opts.platform ?? process.platform) !== "darwin") return false;
  const read = opts.readFile ?? ((path: string) => readFile(path, "utf8"));
  try {
    const config: unknown = Bun.TOML.parse(await read(join(home, "config.toml")));
    if (typeof config !== "object" || config === null) return false;
    const store = (config as Record<string, unknown>).cli_auth_credentials_store;
    return typeof store === "string" && CODEX_KEYCHAIN_STORES.includes(store);
  } catch {
    return false;
  }
}
