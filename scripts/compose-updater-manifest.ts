// Compose and verify the four updater manifests that drive MaxPrice's update
// channel, which is served from one permanent release, `update-channel`, on
// MaxPrice-Release (ADR-0179): the two Tauri apps' manifests, the Headless client's (ADR-0123 §3) and the Headless Hub's
// (ADR-0129 §3), all in Tauri's format.
//
//   bun scripts/compose-updater-manifest.ts stage --dir staged
//   bun scripts/compose-updater-manifest.ts compose --channel desktop ...
//   bun scripts/compose-updater-manifest.ts verify latest.json hub-latest.json \
//       headless-latest.json headless-hub-latest.json
//
// PUBLIC-ONLY FILE. It lives in the private repo under release/overlay/ and
// reaches the public build repo through the overlay pass, never the allowlist
// (ADR-0070 §5). Nothing in the private repo's own release path calls it: the
// local hand-built pipeline (ADR-0052) produces no updater artifacts at all,
// because `createUpdaterArtifacts` is false in both committed tauri.conf.json
// files and only the CI build merges the overlay that flips it on, and it
// packs both Headless tarballs unsigned. So this runs once per release, inside
// GitHub Actions. Its only dependencies are node builtins, its sibling
// build-headless.ts (beside it at both paths: release/overlay/scripts/ here,
// scripts/ in the mirror), whose asset names and `.sig` reader it shares and
// which imports only node builtins, the `gh` CLI the runners already carry,
// and, for the two headless channels' key, the checked-out
// packages/shared/src/update-channel.ts, found under --root.
//
// WHERE THE PIECES LIVE, and why they are on two releases at all:
//
//   v<version>         the five installers and the four Headless tarballs,
//                      the Headless client's and the Headless Hub's. This is
//                      what a human downloads, and keeping its asset list to
//                      those is the entire point of the split — updater
//                      freight used to double it.
//   update-channel     the four manifests, plus the artifacts that have
//                      nowhere else to go: each Tauri app on macOS updates
//                      in-place from a .app.tar.gz, which is not an installer
//                      anybody would download.
//
// A manifest is just URLs, so the Windows entries point straight at the .exe,
// and each headless product's at its tarball, already sitting on the version's
// release, and nothing is copied. Detached .sig files are never
// published anywhere — the signature travels INSIDE the manifest as a string,
// which is the only place an updater reads it from.
//
// PLATFORM COVERAGE is asserted in both directions, not discovered. A missing
// .sig would otherwise drop its platform from the manifest silently and every
// client on it would sit on "no update available" forever, which is
// indistinguishable from a healthy channel until someone notices a version gap
// in the wild. And an artifact for a platform its manifest does not carry is
// refused rather than added, because one bad entry fails every client's parse
// of that manifest.
//
//   desktop        latest.json                darwin-aarch64, darwin-x86_64, windows-x86_64
//   hub            hub-latest.json            darwin-aarch64, windows-x86_64
//   headless       headless-latest.json       linux-x86_64, darwin-aarch64
//   headless-hub   headless-hub-latest.json   linux-x86_64, darwin-aarch64
//
// Linux is deliberately absent from the two Tauri manifests. Tauri v2 can only
// update an AppImage, and this release ships a .deb (release-assets.ts records
// why no AppImage is built: linuxdeploy runs ldd over the Bun-compiled sidecar
// and the dynamic loader segfaults). A .deb updates through the distro, or by
// re-downloading. Each Headless product's tarballs are its own manifest's only
// entries (ADR-0123 §3, ADR-0129 §3, ADR-0144 §5, ADR-0147 §6), so a Desktop updater on
// Linux never finds a tarball, the hub tray app's hub-latest.json never
// carries the Headless Hub's, and a bad Headless entry never fails another
// product's parse. Every darwin-aarch64 entry, the Desktop app's in latest.json,
// the hub tray app's in hub-latest.json (ADR-0148 §7) and each Headless
// product's, shares its key with the others, which is why no two of them
// share a manifest.
//
// STAGING goes by asset name. `stage` routes each .sig off the draft release to
// its channel's directory by the prefix of the asset it signs (ADR-0129 §3):
//
//   MaxPrice.Hub_   hub
//   maxprice-hub_   headless-hub
//   maxprice_       headless
//   anything else   desktop
//
// THE SIGNED NAME is checked where a channel's clients check it. Each headless
// product's update, `maxprice update` and ADR-0129 §4's `maxprice-hub update`,
// computes its asset name from the manifest's version and its own platform,
// and refuses a signature whose trusted comment names any other file
// (ADR-0123 §4 check 3, ADR-0129 §4), so the composer refuses that manifest
// first, rather than publish one every install on that platform refuses. It reads `file:` with build-headless's
// `signedFileOf`, which finds the trusted comment by the update's own rules.
//
// A MACOS BUNDLE serves the architectures tauri-action's upload names it for:
// `<product>_<arch>.app.tar.gz`, where <arch> is `universal`, `aarch64` or
// `x64` by the leg's `--target`. The Desktop app builds
// `--target universal-apple-darwin`, so its one bundle serves both darwin keys,
// which was a bug in the Actions-era predecessor this replaces and is correct
// here. The hub tray app builds `--target aarch64-apple-darwin` (ADR-0148 §1),
// so its bundle serves darwin-aarch64 alone, and hub-latest.json carries no
// darwin-x86_64. No leg builds an x86_64-only bundle, so a bundle named for
// neither arch is refused rather than guessed at.
// One channel takes ONE macOS bundle, published under one --darwin-asset
// name, so `composeManifest` refuses a channel handed two rather than map
// both onto that one URL.
import { mkdirSync, readFileSync, readdirSync, renameSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  DEFAULT_TARGET,
  HEADLESS_TARGETS,
  headlessAssetName,
  headlessHubAssetName,
  signedFileOf,
  type Target,
} from "./build-headless";

export type Channel = "desktop" | "hub" | "headless" | "headless-hub";

/** Tauri's platform keys — `<os>-<arch>`, as the updater looks them up. */
export type UpdaterPlatform =
  | "darwin-aarch64"
  | "darwin-x86_64"
  | "windows-x86_64"
  | "linux-x86_64";

/** Which release holds the artifact a platform entry points at: the version's, or the channel's. */
export type Host = "version" | "channel";

export type PlatformEntry = { signature: string; url: string };

export type Manifest = {
  version: string;
  pub_date: string;
  platforms: Record<string, PlatformEntry>;
};

/** A staged updater artifact: the bundle's published name and its signature. */
export type StagedArtifact = { name: string; signature: string };

/** Each channel's manifest carries exactly these platforms, no fewer and no more. */
export const EXPECTED_PLATFORMS: Record<Channel, readonly UpdaterPlatform[]> = {
  desktop: ["darwin-aarch64", "darwin-x86_64", "windows-x86_64"],
  hub: ["darwin-aarch64", "windows-x86_64"],
  headless: ["linux-x86_64", "darwin-aarch64"],
  "headless-hub": ["linux-x86_64", "darwin-aarch64"],
};

export const CHANNELS = Object.keys(EXPECTED_PLATFORMS) as Channel[];

const MANIFEST_NAMES: Record<Channel, string> = {
  desktop: "latest.json",
  hub: "hub-latest.json",
  headless: "headless-latest.json",
  "headless-hub": "headless-hub-latest.json",
};

export function manifestNameOf(channel: Channel): string {
  return MANIFEST_NAMES[channel];
}

/**
 * Where each channel's trusted pubkey is committed: the key its installed
 * copies were built to verify against. The two Tauri apps carry theirs in
 * tauri.conf.json; the two headless products have none, and both verify
 * against packages/shared's UPDATE_CHANNEL (ADR-0123 §9, ADR-0129 §3).
 */
const PUBKEY_SOURCES: Record<Channel, string> = {
  desktop: "apps/desktop/src-tauri/tauri.conf.json",
  hub: "apps/hub-desktop/src-tauri/tauri.conf.json",
  headless: "packages/shared/src/update-channel.ts",
  "headless-hub": "packages/shared/src/update-channel.ts",
};

export function pubkeySourceOf(channel: Channel): string {
  return PUBKEY_SOURCES[channel];
}

/** The build target whose tarball serves a headless platform key: HEADLESS_TARGETS read backwards. */
function targetOf(platform: UpdaterPlatform): Target | null {
  const found = Object.entries(HEADLESS_TARGETS).find(([, key]) => key === platform);
  return found === undefined ? null : (found[0] as Target);
}

/**
 * The channels whose clients check the name a signature binds, and the asset
 * name each computes from a manifest's version on a platform. Only the
 * headless products read the trusted comment: Tauri's updater does not, and
 * the rename step changes a Windows installer's published name after
 * tauri-action signed it, so its `file:` names the pre-rename bundle and must
 * not be checked.
 */
export const SIGNED_ASSETS: Partial<
  Record<Channel, { client: string; assetName(version: string, platform: UpdaterPlatform): string }>
> = {
  headless: {
    client: "maxprice update",
    assetName: (version, platform) => headlessAssetName(version, targetOf(platform) ?? undefined),
  },
  "headless-hub": {
    client: "maxprice-hub update",
    assetName: (version, platform) =>
      headlessHubAssetName(version, targetOf(platform) ?? undefined),
  },
};

/**
 * The macOS bundles the release's legs upload, by the arch tauri-action's
 * upload appends: the Desktop client's `universal-apple-darwin` build serves
 * both darwin keys, and the hub tray app's `aarch64-apple-darwin` one
 * darwin-aarch64. tauri-action always appends an arch, so a bundle with
 * neither is one no leg uploads.
 */
const MAC_BUNDLE_ARCHES: readonly (readonly [suffix: string, platforms: UpdaterPlatform[]])[] = [
  ["_universal.app.tar.gz", ["darwin-aarch64", "darwin-x86_64"]],
  ["_aarch64.app.tar.gz", ["darwin-aarch64"]],
];

/**
 * Which platforms an artifact serves, and which release holds it.
 *
 * Extension-driven because that is genuinely what decides it: under Tauri v2's
 * `createUpdaterArtifacts`, the NSIS installer IS the Windows updater bundle
 * (there is no separate .nsis.zip — mapping one was the second bug in the
 * Actions-era predecessor), while macOS gets a purpose-built .app.tar.gz,
 * whose name says its architecture (MAC_BUNDLE_ARCHES and the header). Any
 * other .tar.gz is a Headless tarball, which the Headless client or the
 * Headless Hub downloads straight from the version's release, and which serves the
 * platform its name ends in: `_darwin-arm64.tar.gz` darwin-aarch64 (ADR-0144
 * §5), and any other, `_linux-x64.tar.gz` among them, linux-x86_64, as every
 * tarball did before it. Returns null for anything else so an unrecognised
 * artifact is REPORTED rather than quietly left out of the manifest.
 */
export function classifyArtifact(
  name: string,
): { platforms: UpdaterPlatform[]; host: Host } | null {
  if (name.endsWith(".app.tar.gz")) {
    const arch = MAC_BUNDLE_ARCHES.find(([suffix]) => name.endsWith(suffix));
    return arch === undefined ? null : { platforms: [...arch[1]], host: "channel" };
  }
  for (const [target, platform] of Object.entries(HEADLESS_TARGETS)) {
    if (target !== DEFAULT_TARGET && name.endsWith(`_${target}.tar.gz`)) {
      return { platforms: [platform], host: "version" };
    }
  }
  if (name.endsWith(".tar.gz")) {
    return { platforms: ["linux-x86_64"], host: "version" };
  }
  if (name.endsWith(".exe")) {
    return { platforms: ["windows-x86_64"], host: "version" };
  }
  return null;
}

/** A GitHub release asset's public download URL. */
export function assetUrl(repo: string, tag: string, name: string): string {
  return `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(name)}`;
}

type KeyIdResult = { keyId: Buffer; error: null } | { keyId: null; error: string };

/**
 * The 8-byte minisign key id out of a base64-wrapped minisign file — the shape
 * of BOTH halves compared here. A `.sig` file and a tauri.conf.json `pubkey`
 * are each base64 of a 2+ line minisign file whose SECOND line decodes to
 * `alg(2) | keyId(8) | payload`. Never throws: a corrupt input has to be
 * reportable alongside every other defect, not abort the run holding them.
 */
export function minisignKeyId(encoded: string, what: string): KeyIdResult {
  const lines = Buffer.from(encoded.trim(), "base64")
    .toString("utf8")
    .split("\n")
    .filter((line) => line.trim() !== "");
  const payload = lines[1];
  if (payload === undefined) {
    return {
      keyId: null,
      error: `${what} does not decode to a minisign file (expected 2+ lines, got ${lines.length})`,
    };
  }
  const raw = Buffer.from(payload.trim(), "base64");
  if (raw.length < 10) {
    return {
      keyId: null,
      error: `${what} has a truncated minisign payload (${raw.length} bytes, expected at least 10)`,
    };
  }
  return { keyId: raw.subarray(2, 10), error: null };
}

/** A key id the way minisign itself prints it — the raw bytes are reversed. */
export function formatKeyId(keyId: Buffer): string {
  return Buffer.from(keyId).reverse().toString("hex").toUpperCase();
}

export type ComposeInput = {
  channel: Channel;
  version: string;
  tag: string;
  artifacts: StagedArtifact[];
  /** The channel's committed updater pubkey, base64 as its source holds it. */
  pubkey: string;
  /** The repo both releases are on. */
  repo: string;
  /** The tag of the update channel's release. */
  channelTag: string;
  /** Published name for the macOS bundle on the channel's release. */
  darwinAsset: string | null;
  /** ISO-8601, injected so the pure core has no clock. */
  now: string;
};

export type ComposeResult =
  | { manifest: Manifest; errors: null }
  | { manifest: null; errors: string[] };

/**
 * Build one channel's manifest, or report EVERY defect that stopped it.
 *
 * Pure — no filesystem, no network, no clock — because the interesting
 * failures here are all classification and key-identity ones, and they are
 * worth pinning in tests that never touch a release.
 */
export function composeManifest(input: ComposeInput): ComposeResult {
  const errors: string[] = [];
  const platforms: Record<string, PlatformEntry> = {};

  // Which key SIGNED a bundle is invisible to every other gate: a mismatched
  // keypair signs cleanly, uploads cleanly, verifies as well-formed, and only
  // fails inside the installed app — where it presents as every client
  // silently refusing an update that looks perfectly healthy from here.
  const decodedPub = minisignKeyId(input.pubkey, `the updater pubkey for ${input.channel}`);
  if (decodedPub.error !== null) errors.push(decodedPub.error);
  const shippedKeyId = decodedPub.keyId;

  const manifestName = manifestNameOf(input.channel);
  const expectedPlatforms = EXPECTED_PLATFORMS[input.channel];
  const signedAsset = SIGNED_ASSETS[input.channel];

  let darwinSeen: string | null = null;

  for (const artifact of input.artifacts) {
    const kind = classifyArtifact(artifact.name);
    if (kind === null) {
      errors.push(
        `${artifact.name} is not a recognised updater bundle ` +
          `(expected *_<universal|aarch64>.app.tar.gz, *.tar.gz or *.exe) — ` +
          `refusing to guess its platform`,
      );
      continue;
    }

    // The other half of coverage: an entry this manifest's clients do not
    // expect. A Linux tarball in latest.json is the case ADR-0123 §3 rules
    // out, since a Desktop updater on Linux would find a tarball there; any
    // such entry means the staging split misfiled an artifact.
    const unexpected = kind.platforms.filter((p) => !expectedPlatforms.includes(p));
    if (unexpected.length > 0) {
      errors.push(
        `${artifact.name} serves ${unexpected.join(" and ")}, which ${manifestName} does not ` +
          `carry (it carries ${expectedPlatforms.join(", ")}) — refusing to add an entry its ` +
          `clients do not expect, since one bad entry fails every client's parse of the manifest`,
      );
      continue;
    }

    // One platform per headless tarball, so its expected name is one name.
    const expectedName = signedAsset?.assetName(input.version, kind.platforms[0]!) ?? null;
    if (signedAsset !== undefined && artifact.name !== expectedName) {
      errors.push(
        `${artifact.name} is not ${expectedName}, the name ${signedAsset.client} computes from ` +
          `version ${input.version} — every client on ${manifestName} would refuse this entry`,
      );
    }

    if (kind.host === "channel") {
      if (darwinSeen !== null) {
        // See the header: a channel's macOS bundle is published under the one
        // --darwin-asset name, so a second would share its URL.
        errors.push(
          `two macOS bundles were staged (${darwinSeen} and ${artifact.name}) — ` +
            `a channel publishes ONE macOS bundle, under its one --darwin-asset name, ` +
            `so a second would point its darwin keys at the first one's URL`,
        );
        continue;
      }
      darwinSeen = artifact.name;
    }

    if (artifact.signature.trim() === "") {
      errors.push(`${artifact.name}.sig is empty — that bundle shipped unsigned`);
      continue;
    }

    if (signedAsset !== undefined) {
      const file = signedFileOf(artifact.signature);
      if (file !== expectedName) {
        errors.push(
          `${artifact.name}.sig's trusted comment names ${file ?? "no file"}, not ` +
            `${expectedName} — ${signedAsset.client} refuses a signature for any other file ` +
            `(ADR-0123 §4 check 3), so every client on ${manifestName} would refuse this update`,
        );
      }
    }

    if (shippedKeyId !== null) {
      const signed = minisignKeyId(artifact.signature, `${artifact.name}.sig`);
      if (signed.error !== null) {
        errors.push(signed.error);
        continue;
      }
      if (!signed.keyId.equals(shippedKeyId)) {
        errors.push(
          `${artifact.name}.sig was signed by key ${formatKeyId(signed.keyId)}, but ` +
            `${pubkeySourceOf(input.channel)} ships pubkey ` +
            `${formatKeyId(shippedKeyId)} — every installed copy would reject this update`,
        );
        continue;
      }
    }

    let url: string;
    if (kind.host === "channel") {
      if (input.darwinAsset === null) {
        errors.push(
          `${artifact.name} is a macOS bundle but no --darwin-asset name was given, ` +
            `so its URL on ${input.channelTag} cannot be constructed`,
        );
        continue;
      }
      url = assetUrl(input.repo, input.channelTag, input.darwinAsset);
    } else {
      url = assetUrl(input.repo, input.tag, artifact.name);
    }

    for (const platform of kind.platforms) {
      platforms[platform] = { signature: artifact.signature.trim(), url };
    }
  }

  for (const expected of EXPECTED_PLATFORMS[input.channel]) {
    if (platforms[expected] === undefined) {
      errors.push(
        `no updater bundle covers ${expected} — every ${input.channel} client on that ` +
          `platform would see "no update available" indefinitely`,
      );
    }
  }

  if (errors.length > 0) return { manifest: null, errors };

  return {
    manifest: {
      version: input.version,
      // Composition time, deliberately: the legs finish at different moments
      // on different runners and there is no single build clock.
      pub_date: input.now.replace(/\.\d{3}Z$/, "Z"),
      platforms,
    },
    errors: null,
  };
}

// ---------------------------------------------------------------------------
// Staging — which channel each signature off the draft release belongs to.
// ---------------------------------------------------------------------------

/**
 * ADR-0129 §3's table, matched against the asset a `.sig` signs; no match is
 * the desktop app. No prefix begins another, so the order of the rows decides
 * nothing. GitHub rewrites the space in the hub's "MaxPrice Hub_…" bundle to a
 * dot on upload, so on the release the hub's prefix is "MaxPrice.Hub_". The
 * match is case-sensitive: "maxprice_" is the Headless client and "MaxPrice_"
 * the desktop app.
 */
const STAGING_PREFIXES: readonly (readonly [prefix: string, channel: Channel])[] = [
  ["MaxPrice.Hub_", "hub"],
  ["maxprice-hub_", "headless-hub"],
  ["maxprice_", "headless"],
];

/** The channel of one published asset name (the `.sig`'s name minus `.sig`). */
export function stagingChannelOf(assetName: string): Channel {
  for (const [prefix, channel] of STAGING_PREFIXES) {
    if (assetName.startsWith(prefix)) return channel;
  }
  return "desktop";
}

export type StagingMove = { name: string; channel: Channel };

/**
 * Where every `.sig` among a directory's entries goes, by the name of the
 * asset it signs, never by its extension: a tarball under the desktop app's
 * prefix is staged as desktop, where the composer then refuses its Linux key.
 * Every `.sig` has a channel, so none is left where no compose reads it, which
 * would drop its platform silently (ADR-0071 §8). Anything that is not a
 * `.sig` stays where it is.
 */
export function planStaging(names: readonly string[]): StagingMove[] {
  return names
    .filter((name) => name.endsWith(".sig"))
    .map((name) => ({ name, channel: stagingChannelOf(basename(name, ".sig")) }));
}

// ---------------------------------------------------------------------------
// Verification — the last gate before a manifest goes live.
// ---------------------------------------------------------------------------

export type UrlCheck = { url: string; ok: boolean; detail: string };

/**
 * Prove a manifest URL actually serves bytes.
 *
 * The manifest and the artifact it names are published by different steps, on
 * different releases, and a manifest advertising a 404 is
 * worse than no manifest at all — clients would retry the same dead download
 * on every launch. So every URL is fetched before the channel is switched over.
 *
 * HEAD first; a ranged GET is the fallback, because the redirect target GitHub
 * hands out for release assets is object storage that has historically been
 * less consistent about HEAD than about GET. One byte is enough to prove the
 * object resolves.
 */
export async function checkUrl(url: string, fetchImpl = fetch): Promise<UrlCheck> {
  const attempt = async (init: RequestInit): Promise<Response | string> => {
    try {
      return await fetchImpl(url, { redirect: "follow", ...init });
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  };

  const head = await attempt({ method: "HEAD" });
  if (typeof head !== "string" && head.ok) {
    return { url, ok: true, detail: `HEAD ${head.status}` };
  }

  const ranged = await attempt({ method: "GET", headers: { Range: "bytes=0-0" } });
  if (typeof ranged === "string") {
    return { url, ok: false, detail: `GET failed: ${ranged}` };
  }
  if (ranged.ok) {
    return { url, ok: true, detail: `GET ${ranged.status}` };
  }
  return {
    url,
    ok: false,
    detail: `HEAD ${typeof head === "string" ? head : head.status}, ` + `GET ${ranged.status}`,
  };
}

/** Every URL a manifest advertises, deduplicated — darwin keys share one. */
export function manifestUrls(manifest: Manifest): string[] {
  return [...new Set(Object.values(manifest.platforms).map((p) => p.url))];
}

/** The channel a manifest file is, by its name, or null for a name no channel writes. */
export function channelOfManifest(fileName: string): Channel | null {
  return CHANNELS.find((channel) => manifestNameOf(channel) === fileName) ?? null;
}

/**
 * What is wrong with a downloaded manifest's platform set, or null when it is
 * exactly its channel's EXPECTED_PLATFORMS: compose asserts the set when it
 * writes a manifest, and `verify` again on the bytes actually attached, so a
 * manifest that lost or gained an entry on its way up fails before the
 * channel switches.
 */
export function platformSetProblem(fileName: string, manifest: Manifest): string | null {
  const channel = channelOfManifest(fileName);
  if (channel === null) return `${fileName} is not a manifest any channel writes`;
  const expected = [...EXPECTED_PLATFORMS[channel]].sort();
  const got = Object.keys(manifest.platforms ?? {}).sort();
  if (got.length === expected.length && got.every((key, i) => key === expected[i])) return null;
  return `${fileName} carries ${got.join(", ") || "no platform"}, not ${expected.join(", ")}`;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

/**
 * The updater pubkey a channel's installed copies were actually built to
 * verify against, read under `root`: a Tauri app's tauri.conf.json's
 * `plugins.updater`, or, for both headless channels, the `UPDATE_CHANNEL` that
 * packages/shared's update-channel.ts exports. The module is imported
 * from `root` and never from beside this script, which sits at a different
 * depth in each repo; it imports nothing, so no `bun install` is needed.
 */
export async function readPubkey(root: string, channel: Channel): Promise<string | null> {
  const path = join(root, pubkeySourceOf(channel));
  try {
    if (path.endsWith(".ts")) {
      const source = (await import(pathToFileURL(path).href)) as {
        UPDATE_CHANNEL?: { pubkey?: unknown };
      };
      const pubkey = source.UPDATE_CHANNEL?.pubkey;
      return typeof pubkey === "string" ? pubkey : null;
    }
    const conf = JSON.parse(readFileSync(path, "utf8")) as {
      plugins?: { updater?: { pubkey?: string } };
    };
    return conf.plugins?.updater?.pubkey ?? null;
  } catch {
    return null;
  }
}

/**
 * Staged artifacts, read from a directory of `<bundle>.sig` files.
 *
 * The directory is populated by `gh release download` off the draft release, so
 * the names here are already the PUBLISHED ones — which matters, because GitHub
 * rewrites the space in the hub's "MaxPrice Hub_…" bundle to a dot on upload.
 * Reading them back from the release rather than from the build's bundle
 * directory is what keeps the manifest's URLs and the release's asset names the
 * same strings.
 */
function readStaged(dir: string): StagedArtifact[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sig"))
    .sort()
    .map((sig) => ({
      name: basename(sig, ".sig"),
      signature: readFileSync(join(dir, sig), "utf8").trim(),
    }));
}

function flag(argv: string[], name: string): string | null {
  const i = argv.indexOf(`--${name}`);
  if (i === -1) return null;
  return argv[i + 1] ?? null;
}

function requireFlag(argv: string[], name: string): string {
  const value = flag(argv, name);
  if (value === null || value.startsWith("--")) {
    throw new Error(`missing required --${name}`);
  }
  return value;
}

function cmdStage(argv: string[]): number {
  const dir = requireFlag(argv, "dir");
  const moves = planStaging(readdirSync(dir).sort());
  // Every channel's directory, even an empty one, so that a channel with no
  // signature fails its compose by naming the missing .sig.
  for (const channel of CHANNELS) mkdirSync(join(dir, channel), { recursive: true });
  for (const move of moves) {
    renameSync(join(dir, move.name), join(dir, move.channel, move.name));
  }
  for (const channel of CHANNELS) {
    console.log(`${channel}:`);
    for (const move of moves.filter((m) => m.channel === channel)) {
      console.log(`  ${move.name}`);
    }
  }
  return 0;
}

async function cmdCompose(argv: string[]): Promise<number> {
  const rawChannel = requireFlag(argv, "channel");
  const channel = CHANNELS.find((c) => c === rawChannel);
  if (channel === undefined) {
    console.error(`Unknown channel "${rawChannel}" (expected ${CHANNELS.join(", ")})`);
    return 2;
  }
  const version = requireFlag(argv, "version");
  const tag = requireFlag(argv, "tag");
  const dir = requireFlag(argv, "dir");
  const repo = requireFlag(argv, "repo");
  const channelTag = requireFlag(argv, "channel-tag");
  const darwinAsset = flag(argv, "darwin-asset");
  const root = flag(argv, "root") ?? process.cwd();
  const out = flag(argv, "out") ?? manifestNameOf(channel);

  const pubkey = await readPubkey(root, channel);
  if (pubkey === null) {
    console.error(
      `No updater pubkey in ${join(root, pubkeySourceOf(channel))} — ` +
        `cannot tell what should have signed these bundles.`,
    );
    return 1;
  }

  const artifacts = readStaged(dir);
  if (artifacts.length === 0) {
    console.error(
      `No .sig files under ${dir}, so no job uploaded a signed ${channel} bundle. The Tauri ` +
        `legs produce updater bundles only when the CI config overlay ` +
        `(src-tauri/tauri.updater.conf.json) was merged — check that the build jobs still ` +
        `pass --config; build-headless signs and uploads both tarballs' .sigs itself.`,
    );
    return 1;
  }

  const result = composeManifest({
    channel,
    version,
    tag,
    artifacts,
    pubkey,
    repo,
    channelTag,
    darwinAsset,
    now: new Date().toISOString(),
  });

  if (result.errors !== null) {
    console.error(`\nRefusing to compose ${out} — the release is incomplete:\n`);
    for (const e of result.errors) console.error(`  - ${e}`);
    console.error("");
    return 1;
  }

  await Bun.write(out, `${JSON.stringify(result.manifest, null, 2)}\n`);
  console.log(`Assembled ${out}:`);
  console.log(JSON.stringify(result.manifest, null, 2));
  return 0;
}

async function cmdVerify(argv: string[]): Promise<number> {
  const files = argv.filter((a) => !a.startsWith("--"));
  if (files.length === 0) {
    console.error("usage: compose-updater-manifest.ts verify <manifest.json>...");
    return 2;
  }

  let failed = 0;
  for (const file of files) {
    let manifest: Manifest;
    try {
      manifest = JSON.parse(readFileSync(file, "utf8")) as Manifest;
    } catch (err) {
      console.error(`✗ ${file} — unreadable: ${err instanceof Error ? err.message : err}`);
      failed++;
      continue;
    }

    const problem = platformSetProblem(basename(file), manifest);
    if (problem !== null) {
      console.error(`✗ ${problem}`);
      failed++;
      continue;
    }

    const urls = manifestUrls(manifest);
    console.log(`\n${file} — ${urls.length} URL(s), version ${manifest.version}`);
    const checks = await Promise.all(urls.map((u) => checkUrl(u)));
    for (const check of checks) {
      console.log(`  ${check.ok ? "✓" : "✗"} ${check.detail}  ${check.url}`);
      if (!check.ok) failed++;
    }
  }

  if (failed > 0) {
    console.error(
      `\n${failed} manifest URL(s) do not resolve. NOT publishing the update channel — ` +
        `a manifest advertising a dead download is worse than no manifest, because every ` +
        `client would retry it on every launch.\n`,
    );
    return 1;
  }
  console.log("\nEvery manifest URL resolves.");
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  switch (command) {
    case "stage":
      return cmdStage(rest);
    case "compose":
      return cmdCompose(rest);
    case "verify":
      return cmdVerify(rest);
    default:
      console.error(
        "usage:\n" +
          "  compose-updater-manifest.ts stage --dir <staged>\n" +
          `  compose-updater-manifest.ts compose --channel <${CHANNELS.join("|")}> --version <v> \\\n` +
          "      --tag <vX.Y.Z> --dir <staged>/<channel> --repo <o/r> \\\n" +
          "      --channel-tag <tag> [--darwin-asset <name>] [--root <dir>] [--out <file>]\n" +
          "  compose-updater-manifest.ts verify <manifest.json>...",
      );
      return 2;
  }
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (err) {
    console.error(String(err instanceof Error ? err.message : err));
    process.exit(2);
  }
}
