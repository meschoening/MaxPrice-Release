// Which automatic key a T3 Code worktree's directory folds under (ADR-0178).
//
// The evidence, strongest first: a merge the user made, the worktree's own
// probed Repo identity, then the repo folder in its path. This module answers
// the last one, for the worktrees the first two leave open: matched against the
// folder names of main checkouts, on the worktree's own machine first and then
// across the Fleet, and never guessed when several Projects match.

// `.t3/worktrees/<repo folder>`, lower-cased: the key, and the slug-typed value,
// of the Project that worktrees of one folder form when no main checkout is
// known. No slug holds a "/" and no Repo identity starts with ".", so it is
// neither's.
const FOLDER_KEY_PREFIX = ".t3/worktrees/";

export function t3FolderKey(folderName: string): string {
  return FOLDER_KEY_PREFIX + folderName.toLowerCase();
}

export function isT3FolderKey(anchor: string): boolean {
  return anchor.startsWith(FOLDER_KEY_PREFIX);
}

export type T3FoldInput = {
  // Every T3 Code worktree known, with its folder key and the machines it is on.
  worktrees: ReadonlyMap<string, { folder: string; machines: ReadonlySet<string> }>;
  // Every main checkout known, by the folder key its name would have.
  checkouts: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;
  // A directory's Repo identity, or its own slug when it has none.
  repoKeyOf: (slug: string) => string;
  // The user's merges over an automatic fold: a key to the key it ends at.
  settle: (
    automaticKeyOf: (anchor: string) => string,
    sourceKeyOf: (anchor: string) => string,
  ) => (key: string) => string;
  // The anchors those merges name, and whether one is merged into another.
  anchors: readonly string[];
  isMerged: (anchor: string) => boolean;
};

export type T3Fold = {
  // The automatic key of any directory, or of a repo folder as a merge's
  // target or a filter's value. An unprobed worktree nothing could place is its
  // own slug.
  automaticKeyOf: (anchor: string) => string;
  // The automatic group a merge FROM this anchor moves, or an Unmerge frees: an
  // unprobed worktree alone, and a folder's own Project, never a checkout that
  // only a folder name ties to either.
  sourceKeyOf: (anchor: string) => string;
};

const SEVERAL = Symbol("several Projects match");
type Match = string | typeof SEVERAL;

export function foldT3Worktrees(input: T3FoldInput): T3Fold {
  const { worktrees, checkouts, repoKeyOf, isMerged } = input;
  // The path alone must place these: none was probed, or the probe found no
  // repository or no remote.
  const isUnprobed = (slug: string): boolean => worktrees.has(slug) && repoKeyOf(slug) === slug;

  const reposByFolder = new Map<string, Set<string>>();
  for (const [slug, { folder }] of worktrees) {
    if (isUnprobed(slug)) continue;
    const repos = reposByFolder.get(folder) ?? new Set<string>();
    repos.add(repoKeyOf(slug));
    reposByFolder.set(folder, repos);
  }
  // The Project a folder's worktrees form by themselves: their one Repo
  // identity's, or the folder's own.
  function ownProjectOf(folder: string): Match {
    const [repo, ...others] = reposByFolder.get(folder) ?? [];
    return others.length > 0 ? SEVERAL : (repo ?? folder);
  }
  const sourceKeyOf = (anchor: string): string => {
    if (!isT3FolderKey(anchor)) return repoKeyOf(anchor);
    const own = ownProjectOf(anchor);
    return own === SEVERAL ? anchor : own;
  };

  // The keys under one answer to "which Project is this checkout in".
  function keysUnder(projectOf: (key: string) => string): (anchor: string) => string {
    // The one Project these checkouts are in, as the lowest one's key.
    function theProjectOf(slugs: readonly string[]): Match | null {
      const [first, ...rest] = [...slugs].sort();
      if (first === undefined) return null;
      const project = projectOf(repoKeyOf(first));
      return rest.every((slug) => projectOf(repoKeyOf(slug)) === project)
        ? repoKeyOf(first)
        : SEVERAL;
    }
    const byFolder = new Map<string, Match>();
    // Where the Fleet as a whole puts a folder's unprobed worktrees.
    function folderMatch(folder: string): Match {
      let match = byFolder.get(folder);
      if (match === undefined) {
        // Once the user merged the Project these worktrees formed, they follow
        // it, whatever checkout of that name is found since.
        match = isMerged(folder)
          ? sourceKeyOf(folder)
          : (theProjectOf([...(checkouts.get(folder)?.keys() ?? [])]) ?? ownProjectOf(folder));
        byFolder.set(folder, match);
      }
      return match;
    }
    return (anchor) => {
      if (isT3FolderKey(anchor)) {
        const own = sourceKeyOf(anchor);
        const match = own === anchor ? folderMatch(anchor) : own;
        return match === SEVERAL ? anchor : match;
      }
      const worktree = worktrees.get(anchor);
      if (worktree === undefined || !isUnprobed(anchor)) return repoKeyOf(anchor);
      // A merged worktree is its own source: the merge moves it alone.
      if (isMerged(anchor)) return anchor;
      const { folder, machines } = worktree;
      const here = isMerged(folder)
        ? []
        : [...(checkouts.get(folder) ?? [])]
            .filter(([, on]) => [...on].some((machine) => machines.has(machine)))
            .map(([checkout]) => checkout);
      const match = theProjectOf(here) ?? folderMatch(folder);
      return match === SEVERAL ? anchor : match;
    };
  }

  // Checkouts the user merged are one match, and a merge may reach its target
  // through a worktree that itself folds by its folder name. So the merges are
  // settled over the keys so far until no merge's anchor changes key. Each round
  // can only join more of them, so a round per anchor is enough.
  let automaticKeyOf = keysUnder((key) => key);
  for (let round = 0; round < input.anchors.length; round += 1) {
    const before = automaticKeyOf;
    automaticKeyOf = keysUnder(input.settle(before, sourceKeyOf));
    if (input.anchors.every((anchor) => automaticKeyOf(anchor) === before(anchor))) break;
  }
  return { automaticKeyOf, sourceKeyOf };
}
