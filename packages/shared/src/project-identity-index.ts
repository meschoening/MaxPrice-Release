// Client-side identity resolution (ADR-0062 §5, ADR-0118, ADR-0178) — the project
// axis's twin of machines.ts. Rows and directories arrive per (machine,
// directory); identity is resolved at PARENT-slug level (the stage-1 worktree
// fold's output), newest probedAt winning when machines disagree mid-rename.
import {
  buildAutomaticProjectIdentity,
  type ProjectDirectory,
  type ProjectIdentityRow,
} from "./project-identity";
import {
  mergedAnchors,
  resolveProjectMergeAssertions,
  type ProjectAnchorSnapshot,
  type ProjectMergeAssertion,
  type ResolvedProjectMerge,
} from "./project-merges";
import {
  deriveProjectName,
  isWorktreeSlug,
  parentProjectPath,
  parentProjectSlug,
  slugFromPath,
  t3WorktreeFolder,
} from "./project-path";
import { foldT3Worktrees, isT3FolderKey, t3FolderKey } from "./t3-worktrees";

export type IdentityIndex = {
  // The fold key a parent slug belongs to: its repoId, the key a T3 Code
  // worktree's folder name decides, or the slug itself for anything else
  // (a definite answer, never a guess), after the user's merges.
  keyOf: (parentSlug: string) => string;
  automaticKeyOf: (parentSlug: string) => string;
  // The automatic group a merge FROM this anchor moves, or an Unmerge frees.
  sourceKeyOf: (parentSlug: string) => string;
  // Every parent slug sharing a key, sorted — the closure a filter widens to.
  membersOf: (key: string) => readonly string[];
  // Whether the slug is a directory of THIS machine (the local-checkout marker).
  isLocal: (parentSlug: string) => boolean;
  isT3Worktree: (parentSlug: string) => boolean;
  // Whether a T3 Code worktree is in the group. Such a Project is named by
  // `representativeOf` alone, whatever a report returned (ADR-0178). Every other
  // one shows the best directory the report did return (ADR-0062 §5).
  hasT3Worktrees: (key: string) => boolean;
  // What names the group: a merge target the user picked, or, for a group with
  // T3 Code worktrees, the directory ADR-0178's order picks. Null for the rest.
  representativeOf: (key: string) => ProjectAnchorSnapshot | null;
  isManualSource: (parentSlug: string) => boolean;
  assertions: readonly ProjectMergeAssertion[];
  mergeEntries: readonly ResolvedProjectMerge[];
  conflicts: readonly ResolvedProjectMerge[];
};

const NO_MEMBERS: readonly string[] = [];

// The identity fold: every slug keys to itself, nothing shares, nothing is
// local. What every surface uses before the directory has loaded (and forever,
// on a hub-less client) — so an absent index is exactly the pre-ADR-0062 app.
export const EMPTY_IDENTITY_INDEX: IdentityIndex = {
  keyOf: (s) => s,
  automaticKeyOf: (s) => s,
  sourceKeyOf: (s) => s,
  membersOf: () => NO_MEMBERS,
  isLocal: () => false,
  isT3Worktree: () => false,
  hasT3Worktrees: () => false,
  representativeOf: () => null,
  isManualSource: () => false,
  assertions: [],
  mergeEntries: [],
  conflicts: [],
};

// A parent directory whose real path is known. `path` is this machine's
// spelling where it has one, for display; `classifiedPath` is the same on every
// machine, so no two of them can take one slug for different things.
type KnownDirectory = { machines: Set<string>; path: string; classifiedPath: string };

function knownDirectories(
  directories: readonly ProjectDirectory[],
  self: string | null,
): Map<string, KnownDirectory> {
  const paths = new Map<string, Map<string, string>>();
  for (const { machineId, projectSlug, path } of directories) {
    const slug = parentProjectSlug(projectSlug);
    const parentPath = parentProjectPath(path);
    if (slugFromPath(parentPath) !== slug) continue;
    const byMachine = paths.get(slug) ?? new Map<string, string>();
    const held = byMachine.get(machineId);
    if (held === undefined || parentPath < held) byMachine.set(machineId, parentPath);
    paths.set(slug, byMachine);
  }
  const known = new Map<string, KnownDirectory>();
  for (const [slug, byMachine] of paths) {
    const classifiedPath = [...byMachine.values()].reduce((a, b) => (b < a ? b : a));
    known.set(slug, {
      machines: new Set(byMachine.keys()),
      path: (self === null ? undefined : byMachine.get(self)) ?? classifiedPath,
      classifiedPath,
    });
  }
  return known;
}

// `directories` is every project directory the engine holds usage for
// (`sidecarProjectIdentityResponseSchema`), so a Project's members and name
// answer all time and the whole Fleet, never one report's rows.
export function buildIdentityIndex(
  rows: readonly ProjectIdentityRow[],
  self: string | null,
  assertions: readonly ProjectMergeAssertion[] = [],
  directories: readonly ProjectDirectory[] = [],
): IdentityIndex {
  const automatic = buildAutomaticProjectIdentity(rows, self);
  const repoKeyOf = (slug: string): string => automatic.keyBySlug.get(slug) ?? slug;
  const known = knownDirectories([...rows, ...directories], self);
  const localSlugs = new Set(automatic.localSlugs);
  for (const d of directories)
    if (d.machineId === self && !isWorktreeSlug(d.projectSlug)) localSlugs.add(d.projectSlug);

  // T3 Code worktrees by their folder, and the main checkouts they can match.
  const worktrees = new Map<string, { folder: string; machines: ReadonlySet<string> }>();
  const checkouts = new Map<string, Map<string, ReadonlySet<string>>>();
  // A repo folder's own slug, `…/.t3/worktrees/<repo folder>`, which a path the
  // user typed may name; null where two folders share it.
  const folderOfSlug = new Map<string, string | null>();
  const NOWHERE: ReadonlySet<string> = new Set();
  const addWorktree = (slug: string, path: string, machines: ReadonlySet<string>): boolean => {
    const repo = t3WorktreeFolder(path);
    if (repo === null) return false;
    const folder = t3FolderKey(repo.name);
    worktrees.set(slug, { folder, machines });
    const folderSlug = slugFromPath(repo.path);
    const held = folderOfSlug.get(folderSlug);
    folderOfSlug.set(folderSlug, held === undefined || held === folder ? folder : null);
    return true;
  };
  for (const [slug, { classifiedPath, machines }] of known) {
    if (addWorktree(slug, classifiedPath, machines)) continue;
    const folder = t3FolderKey(deriveProjectName(classifiedPath));
    const named = checkouts.get(folder) ?? new Map<string, ReadonlySet<string>>();
    named.set(slug, machines);
    checkouts.set(folder, named);
  }
  // A worktree only a merge still names is on no machine, and matches as one.
  for (const { source, target } of assertions)
    for (const end of target === null ? [source] : [source, target])
      if (!known.has(end.anchor) && slugFromPath(end.path) === end.anchor)
        addWorktree(end.anchor, end.path, NOWHERE);

  const merged = mergedAnchors(assertions);
  const t3 = foldT3Worktrees({
    worktrees,
    checkouts,
    repoKeyOf,
    settle: (keys, sources) => resolveProjectMergeAssertions(assertions, keys, sources).targetOf,
    anchors: assertions.flatMap(({ source, target }) =>
      target === null ? [source.anchor] : [source.anchor, target.anchor],
    ),
    isMerged: (anchor) => merged.has(anchor),
  });

  const automaticKeyOf = (slug: string): string => {
    const folder =
      known.has(slug) || automatic.keyBySlug.has(slug) ? undefined : folderOfSlug.get(slug);
    return t3.automaticKeyOf(folder ?? slug);
  };
  const { sourceKeyOf } = t3;
  const resolved = resolveProjectMergeAssertions(assertions, automaticKeyOf, sourceKeyOf);
  const keyOf = (slug: string): string => resolved.targetOf(automaticKeyOf(slug));

  // Assertion snapshots keep dormant sources/targets addressable even after
  // Settings > Storage removes every retained report row for them.
  const knownParents = new Set([...automatic.keyBySlug.keys(), ...known.keys()]);
  for (const { folder } of worktrees.values()) knownParents.add(folder);
  for (const assertion of assertions) {
    knownParents.add(assertion.source.anchor);
    if (assertion.target !== null) knownParents.add(assertion.target.anchor);
  }
  const members = new Map<string, string[]>();
  for (const parent of knownParents) {
    const key = keyOf(parent);
    const list = members.get(key) ?? [];
    list.push(parent);
    members.set(key, list);
  }
  for (const list of members.values()) list.sort();

  // What names a group (ADR-0178). A target the user picked does, unless it is
  // a T3 Code worktree, or a repo folder, that folded into a Project of its
  // own; then that Project's order decides, as it does with no merge: a main
  // checkout here, one elsewhere, then the repo folder.
  const hasT3Worktrees = (key: string): boolean =>
    (members.get(key) ?? []).some((slug) => worktrees.has(slug));
  function nameGroup(key: string): ProjectAnchorSnapshot | null {
    const picked = resolved.representativeOf(key);
    if (!hasT3Worktrees(key)) return picked;
    if (picked !== null) {
      const { anchor } = picked;
      const folded =
        isT3FolderKey(anchor) || (worktrees.has(anchor) && automaticKeyOf(anchor) !== anchor);
      if (!folded) {
        const path = known.get(anchor)?.path ?? picked.path;
        return path === picked.path ? picked : { anchor, path, name: deriveProjectName(path) };
      }
    }
    // Only the group's own directories: what the user merged into it names nothing.
    const own = (members.get(key) ?? []).filter(
      (slug) => !isT3FolderKey(slug) && automaticKeyOf(slug) === key,
    );
    const first = [...own].sort((a, b) => compareRepresentatives(a, b, index))[0];
    const path = first === undefined ? undefined : known.get(first)?.path;
    if (first === undefined || path === undefined) return picked;
    const worktree = worktrees.get(first);
    // A main checkout, or a worktree nothing could place, is its own name.
    if (worktree === undefined || automaticKeyOf(first) === first)
      return { anchor: first, path, name: deriveProjectName(path) };
    const folderPath = t3WorktreeFolder(path)?.path ?? path;
    return {
      // The folder stands for the group wherever it folds with it. Where its
      // worktrees are several Projects, each keeps a worktree's slug.
      anchor: automaticKeyOf(worktree.folder) === key ? worktree.folder : first,
      path: folderPath,
      name: deriveProjectName(folderPath),
    };
  }

  const names = new Map<string, ProjectAnchorSnapshot | null>();
  const manualSourceKeys = new Set(
    resolved.entries.filter((entry) => entry.status === "active").map((entry) => entry.sourceKey),
  );
  const index: IdentityIndex = {
    keyOf,
    automaticKeyOf,
    sourceKeyOf,
    membersOf: (k) => members.get(k) ?? NO_MEMBERS,
    isLocal: (s) => localSlugs.has(s),
    isT3Worktree: (s) => worktrees.has(s),
    hasT3Worktrees,
    representativeOf: (key) => {
      let name = names.get(key);
      if (name === undefined) names.set(key, (name = nameGroup(key)));
      return name;
    },
    isManualSource: (s) => manualSourceKeys.has(automaticKeyOf(s)),
    assertions: [...assertions],
    mergeEntries: resolved.entries,
    conflicts: resolved.conflicts,
  };
  return index;
}

// The one order a group's directories represent it in: a main checkout before
// a T3 Code worktree, this machine's before another's, then the lowest slug.
export function compareRepresentatives(
  a: string,
  b: string,
  identity: Pick<IdentityIndex, "isLocal" | "isT3Worktree">,
): number {
  return (
    Number(identity.isT3Worktree(a)) - Number(identity.isT3Worktree(b)) ||
    Number(identity.isLocal(b)) - Number(identity.isLocal(a)) ||
    (a < b ? -1 : a > b ? 1 : 0)
  );
}

// The machine filter's closure-expansion, for projects (ADR-0062 §5): each
// selected parent slug widens to every parent sharing its Repo identity; the
// sidecar's worktree prefix predicate widens each member to its worktrees.
export function expandProjectFilter(selected: readonly string[], index: IdentityIndex): string[] {
  const out = new Set(selected);
  for (const s of selected) for (const m of index.membersOf(index.keyOf(s))) out.add(m);
  return [...out].sort();
}
