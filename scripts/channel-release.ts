// The update channel's release: one permanent prerelease on MaxPrice-Release
// that holds what installed copies read, the four manifests and the macOS
// updater bundles (ADR-0179).
//
//   bun scripts/channel-release.ts open --repo <o/r> --tag update-channel
//   bun scripts/channel-release.ts previous --repo <o/r> --tag update-channel <manifest>...
//   bun scripts/channel-release.ts upload --repo <o/r> --tag update-channel <file>...
//   bun scripts/channel-release.ts prune --repo <o/r> --tag update-channel \
//       --version <v> --previous <v>
//
// PUBLIC-ONLY FILE, as its sibling compose-updater-manifest.ts is: authored in
// the private repo under release/overlay/, run only by the public repo's
// release workflow. Its tests, scripts/channel-release.test.ts there, run the
// workflow's own steps over it.
//
// EVERY COMMAND CAN BE RUN AGAIN. `gh run rerun --failed` repeats
// verify-updater from its top, whichever step stopped it, so each command says
// what the release must hold and not what to change: a file already replaced is
// replaced by the same bytes, and one already deleted counts as deleted. Every
// call to GitHub is retried with a growing backoff, because a file being
// replaced is missing between `gh`'s delete and its upload: giving up there
// would leave every install's check failing until someone reran the job.
//
// THE RELEASE STAYS A PUBLISHED PRERELEASE. GitHub never serves a prerelease
// as releases/latest, which is where people and the manuals' install lines
// download a version from, and a draft's files answer 404 to everyone.
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const TRIES = 5;

type Ran = { ok: boolean; stdout: string; stderr: string };

function gh(args: string[]): Ran {
  const ran = Bun.spawnSync(["gh", ...args]);
  return { ok: ran.exitCode === 0, stdout: `${ran.stdout}`, stderr: `${ran.stderr}`.trim() };
}

/**
 * Runs `attempt` until it returns a value, which a failed one does by
 * returning an Error, and throws the last one after TRIES.
 */
function retried<T>(what: string, attempt: () => T | Error): T {
  for (let n = 1; ; n++) {
    const got = attempt();
    if (!(got instanceof Error)) return got;
    if (n === TRIES) throw new Error(`Could not ${what} after ${TRIES} tries: ${got.message}`);
    console.error(`::warning::Could not ${what} (try ${n} of ${TRIES}): ${got.message}. Retrying.`);
    // The `sleep` on PATH, which the tests replace.
    Bun.spawnSync(["sleep", String(n * 10)]);
  }
}

type Release = { repo: string; tag: string };

/** What `gh release view --json <fields>` says, null when there is no such release. */
function view(release: Release, fields: string): Record<string, unknown> | null | Error {
  const { repo, tag } = release;
  const ran = gh(["release", "view", tag, "--repo", repo, "--json", fields]);
  if (ran.ok) return JSON.parse(ran.stdout) as Record<string, unknown>;
  // Any other failure says nothing about whether the release exists.
  return ran.stderr.includes("release not found") ? null : new Error(ran.stderr);
}

function assetNames(release: Release): string[] | Error {
  const seen = view(release, "assets");
  if (seen instanceof Error) return seen;
  if (seen === null) return new Error(`${release.repo} has no release ${release.tag}`);
  return (seen.assets as { name: string }[]).map((asset) => asset.name);
}

/**
 * The release exists and is a published prerelease: created when it is
 * missing, put right when someone changed it, left alone otherwise.
 */
function open(release: Release): void {
  const { repo, tag } = release;
  retried(`open the release ${tag}`, () => {
    const seen = view(release, "isDraft,isPrerelease");
    if (seen instanceof Error) return seen;
    if (seen !== null && seen.isPrerelease === true && seen.isDraft === false) return true;
    const ran =
      seen === null
        ? gh([
            "release",
            "create",
            tag,
            "--repo",
            repo,
            "--prerelease",
            "--title",
            "Update channel",
            "--notes",
            "These files are for MaxPrice's own updater, and there is nothing here to install. " +
              `The installers are on the latest release: https://github.com/${repo}/releases/latest`,
          ])
        : gh(["release", "edit", tag, "--repo", repo, "--prerelease", "--draft=false"]);
    return ran.ok ? true : new Error(ran.stderr);
  });
}

/**
 * The oldest version a live manifest serves, null when none is live. They all
 * serve one version, unless a run stopped while it was replacing them and the
 * next release began from there.
 */
function previous(release: Release, manifests: string[]): string | null {
  const { repo, tag } = release;
  const names = retried(`list the files on ${tag}`, () => assetNames(release));
  const versions = manifests
    .filter((name) => names.includes(name))
    .map((name) =>
      retried(`read the live ${name}`, () => {
        const ran = gh([
          "release",
          "download",
          tag,
          "--repo",
          repo,
          "--pattern",
          name,
          "--output",
          "-",
        ]);
        if (!ran.ok) return new Error(ran.stderr);
        return (JSON.parse(ran.stdout) as { version: string }).version;
      }),
    );
  return versions.sort(Bun.semver.order)[0] ?? null;
}

/** Each file is on the release with these bytes, whatever was there under its name. */
function upload(release: Release, files: string[]): void {
  const { repo, tag } = release;
  // A missing file is this run's fault and not GitHub's, so it is found first.
  for (const file of files) readFileSync(file);
  for (const file of files) {
    retried(`upload ${basename(file)}`, () => {
      const ran = gh(["release", "upload", tag, file, "--repo", repo, "--clobber"]);
      return ran.ok ? true : new Error(ran.stderr);
    });
    console.log(`uploaded ${basename(file)}`);
  }
}

/** The version in a macOS bundle's name, or null for any other file. */
export function bundleVersion(name: string): string | null {
  return /^MaxPrice(?:\.Hub)?_(\d+\.\d+\.\d+)_[a-z0-9]+\.app\.tar\.gz$/.exec(name)?.[1] ?? null;
}

/**
 * No macOS bundle older than the previous version's is left. The previous
 * version's stay: an app that checked before the manifests were replaced may
 * still be about to download one. With no version live before this one, which
 * one is the previous is not known, so nothing goes.
 */
function prune(release: Release, version: string, before: string): void {
  const { repo, tag } = release;
  if (before === "" || Bun.semver.order(before, version) >= 0) {
    console.log(`the version before ${version} is not known, so every bundle stays`);
    return;
  }
  const old = retried(`list the files on ${tag}`, () => assetNames(release)).filter((name) => {
    const of = bundleVersion(name);
    return of !== null && Bun.semver.order(of, before) < 0;
  });
  for (const name of old) {
    retried(`delete ${name}`, () => {
      const ran = gh(["release", "delete-asset", tag, name, "--repo", repo, "--yes"]);
      if (ran.ok) return true;
      const left = assetNames(release);
      return left instanceof Error || left.includes(name) ? new Error(ran.stderr) : true;
    });
    console.log(`deleted ${name}`);
  }
}

const USAGE = `usage:
  channel-release.ts open --repo <o/r> --tag <tag>
  channel-release.ts previous --repo <o/r> --tag <tag> <manifest>...
  channel-release.ts upload --repo <o/r> --tag <tag> <file>...
  channel-release.ts prune --repo <o/r> --tag <tag> --version <v> --previous <v>`;

function main([command, ...argv]: string[]): number {
  const flags = new Map<string, string>();
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) flags.set(arg.slice(2), argv[++i] ?? "");
    else words.push(arg);
  }
  const release = { repo: flags.get("repo") ?? "", tag: flags.get("tag") ?? "" };
  const [version, before] = [flags.get("version"), flags.get("previous")];
  if (release.repo !== "" && release.tag !== "") {
    if (command === "open") {
      open(release);
      return 0;
    }
    if (command === "previous" && words.length > 0) {
      console.log(previous(release, words) ?? "");
      return 0;
    }
    if (command === "upload" && words.length > 0) {
      upload(release, words);
      return 0;
    }
    if (command === "prune" && version !== undefined && version !== "" && before !== undefined) {
      prune(release, version, before);
      return 0;
    }
  }
  console.error(USAGE);
  return 2;
}

if (import.meta.main) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (err) {
    console.error(`::error::${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
