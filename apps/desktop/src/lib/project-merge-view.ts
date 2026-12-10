import type { IdentityIndex, ProjectAnchorSnapshot, ResolvedProjectMerge } from "@maxprice/shared";

// The project merge dialog's logic (ADR-0166 §3): which tab it opens on, the
// projects it offers as targets and in what order, what its search keeps, the
// footer's sentence and each merged row's state. The dialog itself is
// components/project-merge-dialog.tsx.

export type MergeTab = "merge" | "merged";

// Opened from a project it is the Merge tab, titled after that project. With
// no project there is no title to build, so it opens on Merged, the only tab
// it offers then (ADR-0166 Consequences, ADR-0167 §7).
export function initialMergeTab(source: ProjectAnchorSnapshot | null): MergeTab {
  return source === null ? "merged" : "merge";
}

export type MergeTarget = {
  snapshot: ProjectAnchorSnapshot;
  // Why it is suggested (`same directory name`, `same trailing path`), or
  // null for a project listed only under All projects.
  reason: string | null;
};

function trailingParts(path: string): string[] {
  return path
    .replaceAll("\\", "/")
    .split("/")
    .filter(Boolean)
    .map((part) => part.toLocaleLowerCase());
}

// A candidate sharing the source's directory name is suggested; the more of
// the trailing path they share, the higher it ranks. Everything else ranks
// last with no reason.
export function candidateSuggestion(
  source: ProjectAnchorSnapshot,
  candidate: ProjectAnchorSnapshot,
): { rank: number; reason: string | null } {
  const sourceParts = trailingParts(source.path);
  const candidateParts = trailingParts(candidate.path);
  const sourceBase = sourceParts.at(-1);
  const candidateBase = candidateParts.at(-1);
  if (sourceBase === undefined || sourceBase !== candidateBase) {
    return { rank: 10_000, reason: null };
  }
  let matching = 0;
  while (
    matching < sourceParts.length &&
    matching < candidateParts.length &&
    sourceParts[sourceParts.length - 1 - matching] ===
      candidateParts[candidateParts.length - 1 - matching]
  ) {
    matching += 1;
  }
  return {
    rank: 100 - matching,
    reason: matching > 1 ? "same trailing path" : "same directory name",
  };
}

const byNameThenPath = (a: ProjectAnchorSnapshot, b: ProjectAnchorSnapshot): number =>
  a.name === b.name ? a.path.localeCompare(b.path) : a.name.localeCompare(b.name);

// Every project `source` can merge into: one entry per anchor, never the
// source itself or a project already counted with it (same identity key),
// best suggestion first, then by name and path.
export function mergeTargets(
  source: ProjectAnchorSnapshot,
  catalog: readonly ProjectAnchorSnapshot[],
  identity: Pick<IdentityIndex, "keyOf">,
): MergeTarget[] {
  const byAnchor = new Map(catalog.map((snapshot) => [snapshot.anchor, snapshot]));
  const sourceKey = identity.keyOf(source.anchor);
  return [...byAnchor.values()]
    .filter(
      (candidate) =>
        candidate.anchor !== source.anchor && identity.keyOf(candidate.anchor) !== sourceKey,
    )
    .map((snapshot) => ({ snapshot, ...candidateSuggestion(source, snapshot) }))
    .sort((a, b) => (a.rank === b.rank ? byNameThenPath(a.snapshot, b.snapshot) : a.rank - b.rank))
    .map(({ snapshot, reason }) => ({ snapshot, reason }));
}

// The search keeps a target whose name, path or reason contains the text,
// ignoring case; blank text keeps them all. The kept targets split into the
// list's two groups, Suggested and All projects.
export function filterMergeTargets(
  targets: readonly MergeTarget[],
  text: string,
): { suggested: MergeTarget[]; rest: MergeTarget[] } {
  const needle = text.trim().toLocaleLowerCase();
  const kept =
    needle === ""
      ? targets
      : targets.filter(({ snapshot, reason }) =>
          `${snapshot.name} ${snapshot.path} ${reason ?? ""}`.toLocaleLowerCase().includes(needle),
        );
  return {
    suggested: kept.filter((t) => t.reason !== null),
    rest: kept.filter((t) => t.reason === null),
  };
}

// The footer's sentence. `sessions` is the source's session count over its
// whole history (the all-time Projects report, every Membership); unknown
// (still loading) drops the number rather than guess one.
export function mergeFooterSentence(
  target: ProjectAnchorSnapshot | null,
  sessions: number | undefined,
): string {
  if (target === null) return "Choose the project its history belongs to.";
  const its =
    sessions === undefined ? "Its sessions" : `Its ${sessions} session${sessions === 1 ? "" : "s"}`;
  return `${its} will count under ${target.name}. Nothing is deleted.`;
}

// Git names both projects' repositories and they differ (ADR-0064 §1: the
// merge stays allowed; the dialog only says so). A project Git never
// identified keys to its own anchor and raises nothing.
export function differentRepositories(
  identity: Pick<IdentityIndex, "automaticKeyOf">,
  source: ProjectAnchorSnapshot,
  target: ProjectAnchorSnapshot | null,
): boolean {
  if (target === null) return false;
  const sourceKey = identity.automaticKeyOf(source.anchor);
  const targetKey = identity.automaticKeyOf(target.anchor);
  return sourceKey !== source.anchor && targetKey !== target.anchor && sourceKey !== targetKey;
}

// The Merged tab's rows: every assertion still merging something. An Unmerge
// tombstone is history, not a merge, so it has no row.
export function mergedRows(entries: readonly ResolvedProjectMerge[]): ResolvedProjectMerge[] {
  return entries.filter((entry) => entry.status !== "unmerged");
}

export function mergedStateLabel(status: ResolvedProjectMerge["status"]): string {
  switch (status) {
    case "conflict":
      return "Conflict, ignored";
    case "redundant":
      return "Also matched automatically";
    case "unmerged":
      return "Unmerged";
    case "active":
      return "Merged";
  }
}
