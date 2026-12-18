import { access, constants, open, readdir, readlink, realpath, stat } from "node:fs/promises";
import { delimiter, dirname, join, resolve, sep } from "node:path";
import { CODEX_APP_SERVER_FLOOR, type CodexBinaryStatus } from "@maxprice/shared";

// Map 10 (#830) — finding the `codex` binary whose app-server reads a ChatGPT
// Membership's limits (ADR-0152 §5). MaxPrice ships none: it starts the one it
// finds. In order:
//
//   1. the path the user sets (settings.json's `codexBinary`, which
//      `maxprice settings set codex-binary` writes), when it is new enough;
//   2. `PATH`, the first `codex` on it that is new enough;
//   3. the known install locations on this OS (the standalone installer,
//      npm's vendored native binary, Homebrew, the desktop app, on Windows
//      its Microsoft Store package, and the IDE extension), the newest of
//      them.
//
// The status names the binary used, so a set path passed over shows.
//
// npm's `codex` on `PATH` is a Node script, never started: its package's
// vendored native binary is. Below Codex 0.154.0, or with none found, a home
// has no app-server read (Logged readings only). Daemons get no shell `PATH`
// (a systemd user unit's lacks `~/.local/bin` and nvm, a LaunchAgent's
// `/opt/homebrew/bin`), so the known locations are what they rely on.
//
// A binary's version is its own `codex --version`, run once per binary file
// (its path, size and mtime), so a binary updated in place is asked again.

// The verdict: a binary new enough to read with (`found`); binaries found,
// none new enough, and the newest of them (`too-old`); or none at all. The
// status carries it as it is.
export type CodexBinary = CodexBinaryStatus;

// The version triple in `codex --version`'s line (`codex-cli 0.171.0`), or
// null. A pre-release (`0.171.0-alpha.13.2`) counts as its triple.
export function codexVersionOf(text: string): string | null {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  return match === null ? null : `${match[1]}.${match[2]}.${match[3]}`;
}

// Negative, zero or positive as `a` is older than, equal to or newer than `b`.
export function compareCodexVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export const codexVersionReads = (version: string): boolean =>
  compareCodexVersions(version, CODEX_APP_SERVER_FLOOR) >= 0;

// npm's per-target package and Rust triple (`codex-cli/bin/codex.js`).
function npmTarget(platform: string, arch: string): { pkg: string; triple: string } | null {
  const table: Record<string, { pkg: string; triple: string }> = {
    "linux-x64": { pkg: "codex-linux-x64", triple: "x86_64-unknown-linux-musl" },
    "linux-arm64": { pkg: "codex-linux-arm64", triple: "aarch64-unknown-linux-musl" },
    "darwin-x64": { pkg: "codex-darwin-x64", triple: "x86_64-apple-darwin" },
    "darwin-arm64": { pkg: "codex-darwin-arm64", triple: "aarch64-apple-darwin" },
    "win32-x64": { pkg: "codex-win32-x64", triple: "x86_64-pc-windows-msvc" },
    "win32-arm64": { pkg: "codex-win32-arm64", triple: "aarch64-pc-windows-msvc" },
  };
  return table[`${platform}-${arch}`] ?? null;
}

// The IDE extension's per-target directory (`bin/<os>-<arch>/`).
function extensionTarget(platform: string, arch: string): string | null {
  const os = platform === "darwin" ? "macos" : platform === "win32" ? "windows" : platform;
  const cpu = arch === "x64" ? "x86_64" : arch === "arm64" ? "aarch64" : null;
  return cpu === null || !["macos", "windows", "linux"].includes(os) ? null : `${os}-${cpu}`;
}

export type CodexSearchHost = {
  platform: NodeJS.Platform;
  arch: string;
  // The user's home directory.
  home: string;
  env: Record<string, string | undefined>;
};

// A Microsoft Store package's file, found through the package's app execution
// aliases (#884). The package's folder,
// `C:\Program Files\WindowsApps\<Name>_<version>_<arch>__<publisher id>`,
// changes name at every Store update, and a standard user may not list
// `WindowsApps`, so it cannot be globbed. Its per-user alias folder,
// `%LOCALAPPDATA%\Microsoft\WindowsApps\<family>`, has no version in its name
// and lists normally; each alias in it is a link whose target `readlink`
// returns (`realpath` and `stat` are refused on one). Any alias whose target
// passes through a folder of this package gives the package's folder, and
// `file` under it is the candidate. Nothing else is started or read to find
// it: no PowerShell, no registry (ADR-0152 §7).
export type CodexStorePackage = {
  // The per-user alias folder of the package family.
  aliases: string;
  // The package family name, `<Name>_<publisher id>`.
  family: string;
  // The candidate's path inside the package's folder.
  file: string;
};

// A known location: a path (with `*` segments, see `codexKnownLocations`) or
// a Store package.
export type CodexLocation = string | CodexStorePackage;

// The Codex desktop app's Store package (#884): package `OpenAI.Codex`, its
// CLI at `app\resources\codex.exe`. The package declares no alias for the CLI
// itself, so `PATH` never finds it.
export const CODEX_STORE_FAMILY = "OpenAI.Codex_2p2nqsd0c76g0";

// The known install locations on this OS, in order (#818 §6). A location is a
// binary's path, or an npm package root (`…/node_modules/@openai/codex`),
// whose vendored native binary is the candidate. A `*` segment matches any
// directory name there (each IDE extension version, each nvm Node). On
// Windows the desktop app's is a Store package (`CodexStorePackage`).
export function codexKnownLocations(host: CodexSearchHost): CodexLocation[] {
  const { platform, home, env } = host;
  const ext = extensionTarget(platform, host.arch);
  const exe = platform === "win32" ? "codex.exe" : "codex";
  const editors = [
    ".vscode",
    ".vscode-insiders",
    ".vscode-server",
    ".vscode-server-insiders",
    ".cursor",
    ".cursor-server",
    ".windsurf",
    ".windsurf-server",
  ];
  const extensions =
    ext === null
      ? []
      : editors.map((d) => join(home, d, "extensions", "openai.chatgpt-*", "bin", ext, exe));
  if (platform === "win32") {
    const local = env.LOCALAPPDATA ?? join(home, "AppData", "Local");
    const roaming = env.APPDATA ?? join(home, "AppData", "Roaming");
    return [
      join(local, "Programs", "OpenAI", "Codex", "bin", "codex.exe"),
      join(roaming, "npm", "node_modules", "@openai", "codex"),
      {
        aliases: join(local, "Microsoft", "WindowsApps", CODEX_STORE_FAMILY),
        family: CODEX_STORE_FAMILY,
        file: join("app", "resources", "codex.exe"),
      },
      ...extensions,
    ];
  }
  const npmRoots = [
    "/opt/homebrew/lib/node_modules",
    "/usr/local/lib/node_modules",
    "/usr/lib/node_modules",
    join(home, ".npm-global", "lib", "node_modules"),
    join(home, ".nvm", "versions", "node", "*", "lib", "node_modules"),
    join(home, ".bun", "install", "global", "node_modules"),
  ].map((root) => join(root, "@openai", "codex"));
  const desktop =
    platform === "darwin"
      ? [
          "/Applications/Codex.app/Contents/Resources/codex",
          join(home, "Applications", "Codex.app", "Contents", "Resources", "codex"),
        ]
      : ["/usr/lib/chatgpt/resources/codex"];
  return [
    ...(env.CODEX_INSTALL_DIR ? [join(env.CODEX_INSTALL_DIR, "codex")] : []),
    join(home, ".local", "bin", "codex"),
    "/opt/homebrew/bin/codex",
    "/usr/local/bin/codex",
    "/home/linuxbrew/.linuxbrew/bin/codex",
    ...npmRoots,
    ...desktop,
    ...extensions,
  ];
}

// Each `codex` on `PATH`, in its order.
export function codexPathCandidates(host: Pick<CodexSearchHost, "platform" | "env">): string[] {
  const path = host.env.PATH ?? host.env.Path ?? "";
  const names = host.platform === "win32" ? ["codex.exe", "codex.cmd"] : ["codex"];
  return path
    .split(delimiter)
    .filter((d) => d !== "")
    .flatMap((d) => names.map((n) => join(d, n)));
}

// A link's target, as `fs.readlink` reads it.
export type ReadLink = (path: string) => Promise<string>;

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The Store package's candidates: for each alias, in name order, `file` under
// the package folder its target passes through. A missing alias folder, an
// alias that cannot be read, and a target outside the package each give none.
async function storeCandidates(pkg: CodexStorePackage, readLink: ReadLink): Promise<string[]> {
  const cut = pkg.family.lastIndexOf("_");
  if (cut <= 0) return [];
  // `<Name>_<version>_<arch>_<resource id>_<publisher id>`, the resource id
  // usually empty; never another package whose name starts alike
  // (`OpenAI.CodexPrimaryRuntime`).
  const folder = new RegExp(
    `^${escapeRegExp(pkg.family.slice(0, cut))}_[^_]*_[^_]*_[^_]*_${escapeRegExp(pkg.family.slice(cut + 1))}$`,
    "i",
  );
  let names: string[];
  try {
    names = (await readdir(pkg.aliases)).sort();
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of names) {
    let target: string;
    try {
      target = resolve(pkg.aliases, await readLink(join(pkg.aliases, name)));
    } catch {
      continue;
    }
    // The target up to the end of the package's folder.
    let end = 0;
    for (const part of target.split(/[\\/]/)) {
      end += part.length;
      if (folder.test(part)) {
        const candidate = join(target.slice(0, end), pkg.file);
        if (!out.includes(candidate)) out.push(candidate);
        break;
      }
      end += 1;
    }
  }
  return out;
}

// Every path a location names: its `*` segments matched against what exists,
// or a Store package's file through its aliases.
async function expand(location: CodexLocation, readLink: ReadLink): Promise<string[]> {
  if (typeof location !== "string") return storeCandidates(location, readLink);
  if (!location.includes("*")) return [location];
  const parts = location.split(sep);
  // The root: `/`, or a drive's (`C:` alone would be drive-relative).
  let paths = [parts[0]! + sep];
  for (const part of parts.slice(1)) {
    if (part === "") continue;
    if (!part.includes("*")) {
      paths = paths.map((p) => join(p, part));
      continue;
    }
    const pattern = new RegExp(`^${escapeRegExp(part).replace(/\\\*/g, ".*")}$`);
    const next: string[] = [];
    for (const p of paths) {
      try {
        for (const name of (await readdir(p)).sort()) {
          if (pattern.test(name)) next.push(join(p, name));
        }
      } catch {
        // No such directory: nothing there.
      }
    }
    paths = next;
  }
  return paths;
}

const isDir = async (path: string): Promise<boolean> =>
  stat(path).then(
    (s) => s.isDirectory(),
    () => false,
  );

// Whether a file is npm's shim, never started: a `.js`, `.cmd` or `.ps1`
// file, or a script whose `#!` line runs Node. Any other file, a shell
// wrapper included, is started as the binary.
async function isNodeShim(path: string): Promise<boolean> {
  if (/\.(c?js|mjs|cmd|ps1)$/i.test(path)) return true;
  try {
    const handle = await open(path, "r");
    try {
      const head = Buffer.alloc(128);
      const { bytesRead } = await handle.read(head, 0, 128, 0);
      const line = head.subarray(0, bytesRead).toString("latin1").split("\n")[0]!;
      return line.startsWith("#!") && /\bnode\b/.test(line);
    } finally {
      await handle.close();
    }
  } catch {
    return false;
  }
}

// An npm package root's vendored native binaries: nested under it, hoisted
// beside it, or in its own `vendor/` (`codex-cli/bin/codex.js`).
function vendored(root: string, host: Pick<CodexSearchHost, "platform" | "arch">): string[] {
  const target = npmTarget(host.platform, host.arch);
  if (target === null) return [];
  const exe = host.platform === "win32" ? "codex.exe" : "codex";
  const tail = ["vendor", target.triple, "bin", exe];
  return [
    join(root, "node_modules", "@openai", target.pkg, ...tail),
    join(dirname(root), target.pkg, ...tail),
    join(root, ...tail),
  ];
}

// The native binaries a candidate path stands for: itself, or, for npm's
// shim or package root, its package's vendored binaries.
async function nativeOf(
  path: string,
  host: Pick<CodexSearchHost, "platform" | "arch">,
): Promise<string[]> {
  if (await isDir(path)) return vendored(path, host);
  let real: string;
  try {
    real = await realpath(path);
  } catch {
    return [];
  }
  // A binary keeps the path it was found by (Homebrew's link, not its
  // Cellar target), which is what the status and the log name.
  if (!(await isNodeShim(real))) return [path];
  // `<prefix>/bin/codex` → `…/@openai/codex/bin/codex.js`; on Windows
  // `%APPDATA%\npm\codex.cmd` beside `node_modules\@openai\codex`.
  const root = /\.(cmd|ps1)$/i.test(real)
    ? join(dirname(real), "node_modules", "@openai", "codex")
    : dirname(dirname(real));
  return vendored(root, host);
}

async function runnable(path: string, platform: NodeJS.Platform): Promise<boolean> {
  try {
    const s = await stat(path);
    if (!s.isFile()) return false;
    if (platform !== "win32") await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export type CodexBinaryFinderOptions = {
  host: CodexSearchHost;
  // Where to look after the setting, in place of `PATH` and the known
  // locations: a test's seam, so no test ever finds a real Codex. Each entry
  // is a binary's path or an npm package root, as a known location is.
  // Undefined searches the host's `PATH`, then its known locations.
  search?: { path: readonly string[]; known: readonly CodexLocation[] };
  // A binary's `codex --version` output, or null when it cannot answer.
  probeVersion?: (path: string) => Promise<string | null>;
  // A link's target: `fs.readlink`, unless a test stands in for a link its
  // host cannot create.
  readLink?: ReadLink;
};

export type CodexBinaryFinder = {
  // The binary to read with now, `configured` the user's set path (null or
  // empty when none is set). A `~/` prefix is the user's home.
  // `signal`, once aborted, stops the search before its next candidate: what
  // it then returns is partial, for a caller that no longer wants it.
  find: (configured: string | null | undefined, signal?: AbortSignal) => Promise<CodexBinary>;
};

// `codex --version`, bounded: a binary that does not answer in 10 s has none.
export async function probeCodexVersion(path: string): Promise<string | null> {
  try {
    const proc = Bun.spawn([path, "--version"], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        proc.kill("SIGKILL");
        resolve(null);
      }, 10_000);
    });
    // Bounded as a whole: a wrapper's child holding stdout open cannot hang it.
    const answered = (async () => {
      const out = await new Response(proc.stdout).text();
      return (await proc.exited) === 0 ? out : null;
    })();
    try {
      return await Promise.race([answered, timedOut]);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

const ABORTED = Symbol("aborted");
// `work`, or ABORTED once `signal` aborts first; `work` goes on for whoever
// else awaits it.
function untilAborted<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T | typeof ABORTED> {
  if (signal === undefined) return work;
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(ABORTED);
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

export function createCodexBinaryFinder(opts: CodexBinaryFinderOptions): CodexBinaryFinder {
  const { host } = opts;
  const probe = opts.probeVersion ?? probeCodexVersion;
  const readLink: ReadLink = opts.readLink ?? ((path) => readlink(path));
  // Per binary file, its version: a promise, so two homes asking at once
  // start one probe.
  const versions = new Map<string, Promise<string | null>>();

  async function versionOf(path: string, signal?: AbortSignal): Promise<string | null> {
    let s;
    try {
      s = await stat(path);
    } catch {
      return null;
    }
    const key = `${path}\u0000${s.size}\u0000${s.mtimeMs}`;
    let held = versions.get(key);
    // Ended while the file was looked at: no new probe starts.
    if (held === undefined && signal?.aborted) return null;
    if (held === undefined) {
      held = probe(path).then((out) => {
        const version = out === null ? null : codexVersionOf(out);
        // A probe that failed (a timeout under load) is asked again next time.
        if (version === null) versions.delete(key);
        return version;
      });
      versions.set(key, held);
    }
    return held;
  }

  // Each runnable native binary the candidates stand for, once, in order,
  // with its version; with `untilReads`, stopping at the first new enough,
  // so a usable binary is never held up by probing the ones after it.
  async function binaries(
    candidates: readonly CodexLocation[],
    untilReads = false,
    signal?: AbortSignal,
  ): Promise<Array<{ path: string; version: string }>> {
    const seen = new Set<string>();
    const out: Array<{ path: string; version: string }> = [];
    for (const candidate of candidates) {
      for (const expanded of await expand(candidate, readLink)) {
        for (const native of await nativeOf(expanded, host)) {
          if (signal?.aborted) return out;
          if (!(await runnable(native, host.platform))) continue;
          // Two names for one file (a link and its target) are one binary.
          const real = await realpath(native).catch(() => native);
          if (seen.has(real)) continue;
          seen.add(real);
          // Ended while the file was looked at: no probe starts, and one
          // already shared with another home's lookup is not waited on.
          if (signal?.aborted) return out;
          const version = await untilAborted(versionOf(native, signal), signal);
          if (version === ABORTED) return out;
          if (version === null) continue;
          out.push({ path: native, version });
          if (untilReads && codexVersionReads(version)) return out;
        }
      }
    }
    return out;
  }

  const newest = <T extends { version: string }>(list: readonly T[]): T | undefined =>
    list.reduce<T | undefined>(
      (best, b) =>
        best === undefined || compareCodexVersions(b.version, best.version) > 0 ? b : best,
      undefined,
    );

  function verdict(list: ReadonlyArray<{ path: string; version: string }>): CodexBinary {
    const best = newest(list);
    if (best === undefined) return { kind: "none" };
    return { kind: codexVersionReads(best.version) ? "found" : "too-old", ...best };
  }

  return {
    find: async (configured, signal) => {
      const reads = (list: ReadonlyArray<{ path: string; version: string }>) =>
        list.find((b) => codexVersionReads(b.version));
      const set =
        configured == null || configured === ""
          ? []
          : await binaries(
              [
                configured === "~" || configured.startsWith("~/")
                  ? join(host.home, configured.slice(2))
                  : configured,
              ],
              false,
              signal,
            );
      const fromSet = reads(set);
      if (fromSet !== undefined) return { kind: "found", ...fromSet };
      const onPath = await binaries(opts.search?.path ?? codexPathCandidates(host), true, signal);
      const fromPath = reads(onPath);
      if (fromPath !== undefined) return { kind: "found", ...fromPath };
      const known = opts.search?.known ?? codexKnownLocations(host);
      return verdict([...set, ...onPath, ...(await binaries(known, false, signal))]);
    },
  };
}
