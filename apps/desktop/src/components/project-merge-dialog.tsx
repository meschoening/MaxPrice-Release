import { useMemo, useRef, useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  deriveProjectPath,
  type IdentityIndex,
  type ProjectAnchorSnapshot,
  type ResolvedProjectMerge,
} from "@maxprice/shared";
import { errorReason, showFailureToast, showToast } from "@/lib/toast";
import {
  differentRepositories,
  filterMergeTargets,
  initialMergeTab,
  mergeFooterSentence,
  mergeTargets,
  mergedRows,
  mergedStateLabel,
  type MergeTab,
  type MergeTarget,
} from "@/lib/project-merge-view";
import { useProjectMerge, writeProjectMerge } from "@/state/use-project-merges";
import { DialogTitle } from "@/components/ui/dialog";
import { DialogCard, DialogX } from "@/components/ui/dialog-card";
import { OptTick } from "@/components/ui/menu-marks";
import { cn } from "@/lib/utils";

// The project merge dialog (ADR-0166 §3, ADR-0064): one card with two tabs.
// Merge, opened from a project, is the list of projects it can merge into,
// suggested ones first; one click merges, and the toast carries Undo, which
// writes the Unmerge statement (ADR-0064 §2). Merged is one row per merge with
// Unmerge, or Resolve for a conflict, each acting at once and closing the
// dialog, Unmerge's toast with Undo (decided with #798). Opened with no project
// it offers Merged alone.
//
// While a statement saves, every way out locks; a save that fails stays open
// over a note with its reason.

type Props = {
  // The project it was opened from, or null (the Merged tab alone).
  source: ProjectAnchorSnapshot | null;
  // Every project, all time and every Membership, so a dead checkout can
  // still be merged.
  catalog: readonly ProjectAnchorSnapshot[];
  // Session counts over each project's whole history, by identity key; a
  // missing key (the report still loading) drops the footer's number.
  sessionsByKey: ReadonlyMap<string, number>;
  identity: IdentityIndex;
  onClose: () => void;
  onMerged: (target: ProjectAnchorSnapshot) => void;
};

// Undo on a toast: the opposite statement, written after the dialog is gone.
function undoMerge(
  queryClient: QueryClient,
  source: ProjectAnchorSnapshot,
  target: ProjectAnchorSnapshot | null,
): void {
  writeProjectMerge(queryClient, { source, target }).then(
    () =>
      showToast(
        target === null ? `Unmerged ${source.name}` : `Merged ${source.name} into ${target.name}`,
      ),
    (error: unknown) => showFailureToast("Couldn't undo", errorReason(error)),
  );
}

export function ProjectMergeDialog({
  source,
  catalog,
  sessionsByKey,
  identity,
  onClose,
  onMerged,
}: Props): React.ReactElement {
  const queryClient = useQueryClient();
  const mutation = useProjectMerge();
  const pending = mutation.isPending;
  const [tab, setTab] = useState<MergeTab>(() => initialMergeTab(source));
  const rows = mergedRows(identity.mergeEntries);
  const search = useRef<HTMLInputElement>(null);

  const switchTab = (next: MergeTab): void => {
    setTab(next);
    mutation.reset();
  };

  // Unmerge and Resolve act at once and close the dialog, so the toast's Undo
  // is reachable outside the modal. Resolve's toast has no Undo: the merge it
  // removes was the ignored one that closes a cycle, which the sidecar refuses
  // to write back (409), and removing it changed nothing on screen.
  const unmerge = (entry: ResolvedProjectMerge): void => {
    const { source: from, target: to } = entry.assertion;
    const conflict = entry.status === "conflict";
    mutation
      .mutateAsync({ source: from, target: null })
      .then(() => {
        onClose();
        showToast(
          `Unmerged ${from.name}`,
          conflict
            ? undefined
            : { action: { label: "Undo", run: () => undoMerge(queryClient, from, to) } },
        );
      })
      .catch(() => {});
  };

  return (
    <DialogCard
      pending={pending}
      onClose={onClose}
      described={false}
      initialFocus={tab === "merge" ? search : undefined}
      className="merge-dialog"
    >
      <header className="merge-dialog-tabs">
        <div className="seg" role="tablist" aria-label="Project merges">
          {source === null ? null : (
            <button
              type="button"
              role="tab"
              aria-selected={tab === "merge"}
              className={cn(tab === "merge" && "active")}
              disabled={pending}
              onClick={() => switchTab("merge")}
            >
              Merge
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={tab === "merged"}
            className={cn(tab === "merged" && "active")}
            disabled={pending}
            onClick={() => switchTab("merged")}
          >
            Merged <span className="count">{rows.length}</span>
          </button>
        </div>
        {pending ? null : <DialogX />}
      </header>
      {tab === "merge" && source !== null ? (
        <MergeTabBody
          source={source}
          catalog={catalog}
          sessions={sessionsByKey.get(identity.keyOf(source.anchor))}
          identity={identity}
          pending={pending}
          error={mutation.error}
          searchRef={search}
          onPick={mutation.reset}
          onCancel={onClose}
          onMerge={(target) => {
            mutation
              .mutateAsync({ source, target })
              .then(() => {
                showToast(`Merged ${source.name} into ${target.name}`, {
                  action: { label: "Undo", run: () => undoMerge(queryClient, source, null) },
                });
                onMerged(target);
                onClose();
              })
              .catch(() => {});
          }}
        />
      ) : (
        <MergedTabBody rows={rows} pending={pending} error={mutation.error} onUnmerge={unmerge} />
      )}
    </DialogCard>
  );
}

function MergeTabBody({
  source,
  catalog,
  sessions,
  identity,
  pending,
  error,
  searchRef,
  onPick,
  onCancel,
  onMerge,
}: {
  source: ProjectAnchorSnapshot;
  catalog: readonly ProjectAnchorSnapshot[];
  sessions: number | undefined;
  identity: IdentityIndex;
  pending: boolean;
  error: Error | null;
  searchRef: React.RefObject<HTMLInputElement | null>;
  // A new choice clears a failed save's note.
  onPick: () => void;
  onCancel: () => void;
  onMerge: (target: ProjectAnchorSnapshot) => void;
}): React.ReactElement {
  const [query, setQuery] = useState("");
  const [targetAnchor, setTargetAnchor] = useState<string | null>(null);
  const targets = useMemo(
    () => mergeTargets(source, catalog, identity),
    [source, catalog, identity],
  );
  const { suggested, rest } = filterMergeTargets(targets, query);
  const target = targets.find((t) => t.snapshot.anchor === targetAnchor)?.snapshot ?? null;

  const row = (t: MergeTarget): React.ReactElement => {
    const chosen = t.snapshot.anchor === targetAnchor;
    return (
      <li key={t.snapshot.anchor} role="option" aria-selected={chosen}>
        <button
          type="button"
          className="opt merge-prow"
          disabled={pending}
          onClick={() => {
            setTargetAnchor(t.snapshot.anchor);
            onPick();
          }}
        >
          <span className="merge-who">
            <b>{t.snapshot.name}</b>
            <small className="num">{deriveProjectPath(t.snapshot.path)}</small>
          </span>
          {t.reason === null ? null : <em>{t.reason}</em>}
          {/* The check's slot is kept while unchosen, so the reason never moves. */}
          <span className="merge-tick">
            <OptTick on={chosen} />
          </span>
        </button>
      </li>
    );
  };

  return (
    <>
      <div className="merge-dialog-head">
        <DialogTitle asChild>
          <h3>
            Merge {source.name} into<span className="ell">…</span>
          </h3>
        </DialogTitle>
        <small className="num">{deriveProjectPath(source.path)}</small>
      </div>
      <label className="search-field merge-dialog-search">
        <Search aria-hidden />
        <input
          ref={searchRef}
          className="input"
          placeholder="Search projects"
          aria-label="Search projects"
          value={query}
          disabled={pending}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="merge-dialog-list">
        {suggested.length === 0 && rest.length === 0 ? (
          <p className="menu-none">
            {targets.length === 0 ? "No other projects." : `No project matches "${query.trim()}"`}
          </p>
        ) : null}
        {suggested.length === 0 ? null : (
          <>
            <h4>Suggested</h4>
            <ul role="listbox" aria-label="Suggested">
              {suggested.map(row)}
            </ul>
          </>
        )}
        {rest.length === 0 ? null : (
          <>
            <h4>All projects</h4>
            <ul role="listbox" aria-label="All projects">
              {rest.map(row)}
            </ul>
          </>
        )}
      </div>
      {error !== null ? (
        <SaveFailed error={error} />
      ) : differentRepositories(identity, source, target) ? (
        <div className="merge-note warn" role="status">
          <span className="dot warn" aria-hidden />
          <p>
            Git identifies these as different repositories. Merge them only if that is wrong, or no
            longer the history you want grouped.
          </p>
        </div>
      ) : null}
      <footer className="merge-dialog-foot">
        <p>{mergeFooterSentence(target, sessions)}</p>
        <button type="button" className="chip" disabled={pending} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="chip active"
          disabled={target === null || pending}
          onClick={() => {
            if (target !== null) onMerge(target);
          }}
        >
          {pending ? "Merging…" : target === null ? "Merge" : `Merge into ${target.name}`}
        </button>
      </footer>
    </>
  );
}

function SaveFailed({ error }: { error: Error }): React.ReactElement {
  return (
    <div className="merge-note bad" role="alert">
      <span className="dot bad" aria-hidden />
      <p>
        <b>Couldn&apos;t save the merge.</b> {error.message}
      </p>
    </div>
  );
}

function MergedTabBody({
  rows,
  pending,
  error,
  onUnmerge,
}: {
  rows: readonly ResolvedProjectMerge[];
  pending: boolean;
  error: Error | null;
  onUnmerge: (entry: ResolvedProjectMerge) => void;
}): React.ReactElement {
  return (
    <div className="merge-dialog-merged">
      <DialogTitle className="sr-only">Merged</DialogTitle>
      {error === null ? null : <SaveFailed error={error} />}
      {rows.length === 0 ? (
        <p className="state-none">No merged projects.</p>
      ) : (
        <>
          {rows.map((entry) => {
            const { source, target } = entry.assertion;
            const conflict = entry.status === "conflict";
            return (
              <div
                className="merge-mrow"
                key={`${entry.assertion.authorMachineId}:${source.anchor}`}
              >
                <span className="merge-who">
                  <b>{source.name}</b>
                  <small className="num">{deriveProjectPath(source.path)}</small>
                </span>
                <ArrowRight aria-hidden className="arrow" />
                <span className="merge-who">
                  <b>{target?.name ?? "unknown"}</b>
                  <small>
                    {conflict ? <span className="dot warn" aria-hidden /> : null}
                    {mergedStateLabel(entry.status)}
                  </small>
                </span>
                <button
                  type="button"
                  className="chip"
                  disabled={pending}
                  onClick={() => onUnmerge(entry)}
                >
                  {conflict ? "Resolve" : "Unmerge"}
                </button>
              </div>
            );
          })}
          <p className="merge-hint">
            Unmerging shows a project on its own again. Its sessions were never changed.
          </p>
        </>
      )}
    </div>
  );
}
