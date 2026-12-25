import type { HomeMembership, Settings } from "@maxprice/shared";
import {
  createCodexFeed,
  createCodexScanCache,
  resolveCodexHomes,
  unlistedCodexHome,
  type CodexFeed,
  type FiledReading,
} from "./engine/codex/feed";
import type { CodexRecord, CodexSource, EventStore } from "./engine/store";
import { createCodexWatcher, type CodexWatcher } from "./codex-watcher";
import { sameSet } from "./organization-boot";
import { resolveTrackedAccounts, resolveTrackedOrganizations } from "./settings-file";
import { sameHome } from "./fleet";

// Map 10 (#826) — the Codex homes' part of bootSidecar(), as
// `organization-boot.ts` is the Organizations': the Codex feed, ChatGPT's
// Home membership and the sets OpenAI's rows are admitted under, the Codex
// watcher, and what a settings edit does to them. Everything here is inert
// while OpenAI is excluded (ADR-0153 §1): no home is resolved, listed, walked,
// watched or opened, ChatGPT's Home holds nothing, and no step runs a
// rebuild of its own.

// OpenAI's inner sets while ChatGPT has no Home membership: no tagged Codex
// row is admitted.
const NO_OPENAI_MEMBERSHIP: ReadonlySet<string> = new Set();

export type CodexBootDeps = {
  // Whether OpenAI is a Tracked provider, as bootSidecar() resolves it now.
  openaiTracked: () => boolean;
  // ChatGPT's Home membership and the `codexPaths` settings.json names at boot.
  settings: Pick<Settings, "homeMemberships" | "codexPaths"> | null;
  // The tracked lists in force (ChatGPT's ids sit beside Claude's in them).
  trackedOrganizationList: () => readonly string[];
  trackedAccountList: () => readonly string[] | null;
  // settings.json's `codexPaths` as it stands now.
  readCodexPaths: () => readonly string[] | undefined;
  codexHomeEnv: string | undefined;
  homedir: string;
  dirExists: (path: string) => Promise<boolean>;
  cachePath: string;
  getStore: () => EventStore;
  // The presumption writer (`withOpenaiHome`), and the Machine directory
  // publish of both Home memberships, each after ChatGPT's moved.
  installHome: (home: HomeMembership | null) => void;
  publishHomes: () => void;
  // The project slugs of a batch just appended, for the identity prober
  // (ADR-0178). Called with no await after the append, so no request can see
  // the new usage before its probe is pending.
  noticeSlugs: (slugs: Iterable<string>) => void;
  // After a batch of Codex rows changed the live store `changed` rows.
  appended: (changed: number) => void;
  rebuild: () => Promise<void>;
  // A Home picked after the boot, for the host to persist.
  onHomeSeeded?: (home: HomeMembership) => void;
  // The homes each resolve settled on, and `$CODEX_HOME` when the listed
  // homes leave it out (#827): the status's `codexHomes` and
  // `unlistedCodexHome`. `null` homes while OpenAI is excluded, when none is
  // resolved and nothing is flagged.
  homesResolved?: (homes: readonly string[] | null, unlisted: string | null) => void;
  // The feed's homes just moved (#893), before `$CODEX_HOME`'s check, which
  // may stall on a slow mount, and before `homesResolved`.
  homesSet?: () => void;
  // Where the homes' Logged readings go (#829, `chatgpt-limits.ts`): each
  // batch the feed takes, and a reset whenever the sets they are admitted
  // under move, after which every reading is taken again. `whole` says the
  // batch is every reading the homes hold (the first take, or the first after
  // the feed's readings were reset), not a watcher's new readings alone.
  readings: {
    ingest: (batch: readonly FiledReading[], whole: boolean) => Promise<void>;
    reset: () => void;
  };
};

// What a settings edit compares against: read before its inputs are written.
export type CodexSnapshot = {
  home: HomeMembership | null;
  organizations: ReadonlySet<string>;
  accounts: ReadonlySet<string>;
  codexPaths: readonly string[] | null;
};

export type CodexBoot = {
  feed: CodexFeed;
  // ChatGPT's Home membership in force, null while ChatGPT is excluded.
  home: () => HomeMembership | null;
  // The picked Home the host has not been told of at boot, or null.
  seededHome: () => HomeMembership | null;
  // What every store is built with.
  storeOptions: () => {
    openaiTrackedOrganizations: ReadonlySet<string>;
    openaiTrackedAccounts: ReadonlySet<string>;
    codex: CodexSource;
  };
  scopeSets: () => { organizations: ReadonlySet<string>; accounts: ReadonlySet<string> };
  // Resolve the homes (none while OpenAI is excluded). Awaited at boot.
  resolveHomes: () => Promise<void>;
  // The boot walk's settle: pick the Home from the homes it read, when
  // ChatGPT is tracked and none is chosen. True when one was picked, so the
  // walk builds its store again under it.
  settleBoot: () => boolean;
  // Once the boot's store is installed: the watcher, and a catch-up read.
  start: () => void;
  // The boot walk's Logged readings, once its sets are settled (#829).
  bootReadings: () => Promise<void>;
  snapshot: () => CodexSnapshot;
  // Whether a settings edit's re-read of the homes is queued or running
  // (#827): the roster's `openaiReading`, which a command waiting on its
  // edit reads to know ChatGPT's Home is picked.
  reading: () => boolean;
  // A settings edit, its inputs already written: install ChatGPT's Home,
  // and re-resolve, rebuild and restart as the edit needs. Answers whether
  // ChatGPT's Home moved, which the caller publishes.
  // `providers` says whether the edit tracked a Provider (`widened`) and
  // whether it excluded one (`narrowed`).
  settingsChanged: (
    settings: Pick<Settings, "homeMemberships" | "codexPaths">,
    before: CodexSnapshot,
    providers: { widened: boolean; narrowed: boolean },
  ) => { homeChanged: boolean };
  stop: () => Promise<void>;
};

export function createCodexBoot(deps: CodexBootDeps): CodexBoot {
  // Set once by `stop`.
  let stopped = false;
  // A walk stops opening rollouts the moment OpenAI is excluded.
  const feed = createCodexFeed({
    cache: createCodexScanCache({ path: deps.cachePath }),
    active: () => deps.openaiTracked() && !stopped,
  });
  let persistedHome: HomeMembership | null = deps.settings?.homeMemberships.openai ?? null;
  let seededHome: HomeMembership | null = null;
  let codexPaths: readonly string[] | null = deps.settings?.codexPaths ?? null;

  const home = (): HomeMembership | null =>
    deps.openaiTracked() ? (persistedHome ?? seededHome) : null;
  const organizations = (): ReadonlySet<string> => {
    const h = home();
    return h === null
      ? NO_OPENAI_MEMBERSHIP
      : (resolveTrackedOrganizations(h.organizationUuid, deps.trackedOrganizationList()) ??
          NO_OPENAI_MEMBERSHIP);
  };
  const accounts = (): ReadonlySet<string> => {
    const h = home();
    return h === null
      ? NO_OPENAI_MEMBERSHIP
      : (resolveTrackedAccounts(h, deps.trackedAccountList() ?? []) ?? NO_OPENAI_MEMBERSHIP);
  };
  const homeChosen = (): boolean =>
    !deps.openaiTracked() || persistedHome !== null || seededHome !== null;

  async function resolveHomes(): Promise<void> {
    if (!deps.openaiTracked()) {
      feed.setHomes([]);
      deps.homesResolved?.(null, null);
      return;
    }
    const params = {
      codexPaths: deps.readCodexPaths(),
      codexHomeEnv: deps.codexHomeEnv,
      homedir: deps.homedir,
      dirExists: deps.dirExists,
    };
    feed.setHomes(await resolveCodexHomes(params));
    deps.homesSet?.();
    deps.homesResolved?.(feed.homes(), await unlistedCodexHome(params));
  }

  // Pick ChatGPT's Home membership from the homes read so far, while ChatGPT
  // is tracked and none is chosen, and install it in the presumption;
  // `announce` publishes it and tells the host at once (a pick after the
  // boot), else the boot's install does both. True when one was picked.
  function seed(announce: boolean): boolean {
    if (homeChosen()) return false;
    const picked = feed.chooseHome();
    if (picked === null) return false;
    seededHome = picked;
    deps.installHome(home());
    if (announce) {
      deps.publishHomes();
      deps.onHomeSeeded?.(picked);
    }
    return true;
  }

  // The feed as every store reads it: nothing once OpenAI is excluded, even
  // for a store built before the edit whose walk was queued behind it.
  const source = {
    read: (): Promise<readonly CodexRecord[]> =>
      deps.openaiTracked() ? feed.read() : Promise.resolve([]),
  };

  // The one serialized chain every step after the boot runs on: the start,
  // each settings edit, each watcher flush, and stop.
  let watcher: CodexWatcher | null = null;
  let chain: Promise<void> = Promise.resolve();
  function serial(step: () => Promise<void>): Promise<void> {
    chain = chain.then(step).catch((err: unknown) => {
      console.error("[sidecar] codex feed step failed:", err);
    });
    return chain;
  }

  // The readings the feed holds that it has not handed on, or, `again`,
  // every one it holds, the readings joined so far forgotten first.
  // Whether the next take is every reading the homes hold (#830).
  let wholeTake = true;
  async function feedReadings(again: boolean): Promise<void> {
    if (again) {
      feed.resetReadings();
      wholeTake = true;
      deps.readings.reset();
    }
    const whole = wholeTake;
    wholeTake = false;
    await deps.readings.ingest(feed.takeReadings(), whole);
  }

  // Codex rows into the live store (through the accessor: a rebuild swaps
  // it). A first pick of ChatGPT's Home rebuilds under it.
  function append(rows: readonly CodexRecord[]): void {
    if (rows.length > 0) {
      const changed = deps.getStore().appendCodex(rows);
      deps.noticeSlugs(new Set(rows.map((row) => row.projectSlug)));
      deps.appended(changed);
    }
    // The rows the empty sets refused are admitted by the rebuild's walk, and
    // reported once it is installed; the readings they refused, by a feed
    // from the start.
    if (seed(true)) {
      void deps.rebuild().then(() => deps.appended(0));
      void serial(() => feedReadings(true));
    }
  }

  // Replace the watcher over the feed's homes, or close it while OpenAI is
  // excluded, then read every home once more, so a write between the last
  // walk and the watcher's `ready` is not lost (cache hits, a stat a file).
  async function restart(): Promise<void> {
    await watcher?.close();
    watcher = null;
    if (stopped || !deps.openaiTracked()) return;
    const homes = feed.homes();
    if (homes.length > 0) {
      watcher = await createCodexWatcher({
        homes,
        onPaths: (paths) =>
          void serial(async () => {
            if (stopped || !deps.openaiTracked()) return;
            append(await feed.refresh(paths));
            await feedReadings(false);
          }),
        onError: (err) => console.error("[sidecar] codex watcher error:", err),
      });
    }
    // An edit that excluded OpenAI while the watcher came up: its own step,
    // queued behind this one, closes it.
    if (stopped || !deps.openaiTracked()) return;
    append(await feed.read());
    await feedReadings(false);
  }

  // A settings edit that may move what the feed reads or admits: the homes
  // are resolved again, a ChatGPT newly tracked with no Home picks one from
  // them first, and the engine is rebuilt when the admitted rows moved, else
  // the live store catches up on what a home added. A home dropped from
  // `codexPaths` is no longer read; the rows it gave stay, as the Local
  // archive keeps them for every later store too, as with a Claude root.
  // `applying` counts the edits whose step has not finished (`reading`).
  // `refeed`: the sets readings are admitted under moved (#829), so every
  // reading is fed again by the restart's read, or, OpenAI excluded, none
  // is; a Home picked here moves them too.
  let applying = 0;
  function apply(rebuild: boolean, refeed: boolean): void {
    applying += 1;
    void serial(async () => {
      try {
        await applyStep(rebuild, refeed);
      } finally {
        applying -= 1;
      }
    });
  }
  async function applyStep(rebuild: boolean, refeed: boolean): Promise<void> {
    await resolveHomes();
    let rebuildNow = rebuild;
    let refeedNow = refeed;
    if (!homeChosen()) {
      await feed.read();
      if (seed(true)) {
        rebuildNow = true;
        refeedNow = true;
      }
    }
    if (rebuildNow) await deps.rebuild();
    if (refeedNow) {
      feed.resetReadings();
      wholeTake = true;
      deps.readings.reset();
    }
    await restart();
    // What this edit read, so the next boot parses none of it again.
    await feed.cache.save();
  }

  return {
    feed,
    home,
    seededHome: () => seededHome,
    storeOptions: () => ({
      openaiTrackedOrganizations: organizations(),
      openaiTrackedAccounts: accounts(),
      codex: source,
    }),
    scopeSets: () => ({ organizations: organizations(), accounts: accounts() }),
    resolveHomes,
    settleBoot: () => seed(false),
    start: () => void serial(restart),
    reading: () => applying > 0,
    bootReadings: () => feedReadings(false),
    snapshot: () => ({
      home: home(),
      organizations: organizations(),
      accounts: accounts(),
      codexPaths,
    }),
    settingsChanged: (settings, before, providers) => {
      persistedHome = settings.homeMemberships.openai ?? null;
      // Excluding ChatGPT forgets its Home membership (#827): a pick this
      // process made and the host has not persisted goes with it, so
      // tracking it again picks afresh from the homes as they are then.
      if (!deps.openaiTracked()) seededHome = null;
      codexPaths = settings.codexPaths ?? null;
      const pathsChanged = JSON.stringify(codexPaths) !== JSON.stringify(before.codexPaths);
      const homeChanged = !sameHome(before.home, home());
      if (homeChanged) deps.installHome(home());
      // ChatGPT excluded: its limits leave the status now, not after the
      // rebuild the edit queues (#829).
      if (providers.narrowed && !deps.openaiTracked()) deps.readings.reset();
      // A widening of OpenAI's admitted sets rebuilds, and so does a Provider
      // tracked again, re-reading what its logs still hold (ADR-0153 §3). An
      // edit that excludes a Provider, a workspace or a ChatGPT Account does
      // not: the Organization driver rebuilds for it before its repair
      // (#827), which it judges by these sets too, and a second walk would
      // only repeat that one. Any move of the sets feeds the readings again.
      const nextOrganizations = organizations();
      const nextAccounts = accounts();
      const setsChanged =
        !sameSet(before.organizations, nextOrganizations) ||
        !sameSet(before.accounts, nextAccounts);
      const setsNarrowed =
        [...before.organizations].some((id) => !nextOrganizations.has(id)) ||
        [...before.accounts].some((id) => !nextAccounts.has(id));
      const providersChanged = providers.widened || providers.narrowed;
      if (providersChanged || setsChanged || pathsChanged || homeChanged) {
        apply(
          (providers.widened || setsChanged) && !providers.narrowed && !setsNarrowed,
          providersChanged || setsChanged,
        );
      }
      return { homeChanged };
    },
    stop: async () => {
      stopped = true;
      await serial(async () => {
        await watcher?.close();
        watcher = null;
      });
    },
  };
}
