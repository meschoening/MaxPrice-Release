import { useEffect, useRef, useState } from "react";
import type { HubMachine } from "@maxprice/shared";
import { useHubMachines } from "@/state/use-hub-machines";
import { useHubLabelDirectory } from "@/state/use-hub-label-directory";
import { useHubOrganizations } from "@/state/use-hub-organizations";
import { cardLook, useHubDaemon } from "@/state/use-hub-daemon";
import { useMergeMachine, usePurgeMachine, useRenameMachine } from "@/state/use-machine-mutations";
import { useNowTick } from "@/state/use-now-tick";
import { dotVariant } from "@/lib/dot-variant";
import { showToast } from "@/lib/toast";
import { ArmButton, DialogButtons, DialogCard, DialogFailure } from "@/components/dialog-card";
import { DaemonCard, StateLine, StateNone } from "@/components/state-lines";
import {
  formatCount,
  claudeOrganizationRows,
  homeLineContext,
  machineHomeLines,
  type HomeLineContext,
  machineStateDot,
  machineSubline,
  resolveMergeTargetName,
  shortMachineId,
  sortMachines,
  stillSharing,
} from "@/lib/presentation";

// The directory-backed Machines card (ADR-0041 M7) — every directory entry,
// live and orphaned, with per-row rename / merge-into / purge flows. Replaces
// the M3 roster card whenever the daemon speaks event sync (the App swaps on
// the 404 probe). The kebab opens a floating glass leaf (T1: the .kmenu
// recipe re-anchored to the row; outside click closes it), Purge… under a
// separator (ADR-0166 §4). Rename and merge open inline under the row, one at
// a time, unboxed; the purge is a dialog card that carries the merge-source
// and still-sharing warnings and is confirmed by a second click (ADR-0166 §1,
// §2). Once the console knows more than one Organization, each row also reads
// its machine's published Home (#294), read-only.

type Flow = { machineId: string; kind: "menu" | "rename" | "merge" | "purge" };

export function MachinesCard(): React.ReactElement {
  const { data, isError, isPending, refetch } = useHubMachines();
  const { data: organizations } = useHubOrganizations();
  // Greyed while the daemon is not responding: its rows are its last answer
  // (#873).
  const { daemon, status } = useHubDaemon();
  const look = cardLook(daemon, status);
  const { data: labels } = useHubLabelDirectory();
  const now = useNowTick();
  const rename = useRenameMachine();
  const merge = useMergeMachine();
  const purge = usePurgeMachine();
  const [flow, setFlow] = useState<Flow | null>(null);
  const [renameInput, setRenameInput] = useState("");
  const [mergeTarget, setMergeTarget] = useState("");
  // Each row's kebab, where focus returns when the purge dialog closes.
  const kebabs = useRef(new Map<string, HTMLButtonElement>());

  const machines = data !== undefined && data !== null ? sortMachines(data.machines) : [];
  const homeContext = homeLineContext(
    claudeOrganizationRows(organizations?.organizations, status?.chatgpt),
    machines,
    status?.accounts,
    labels?.accounts,
  );

  const openFlow = (next: Flow, m: HubMachine): void => {
    setFlow(next);
    setRenameInput(m.name);
    setMergeTarget("");
    rename.reset();
    merge.reset();
    purge.reset();
  };
  const closeFlow = (): void => setFlow(null);
  const purging =
    flow?.kind === "purge" ? machines.find((m) => m.machineId === flow.machineId) : undefined;

  // Outside click closes an open kebab MENU (the glass leaf convention);
  // committed flows only close via their own buttons. Clicking another
  // row's kebab re-opens there — its own handler runs before this one sees
  // the .kebab guard.
  const menuOpen = flow?.kind === "menu";
  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent): void => {
      if (e.target instanceof Element && e.target.closest(".kmenu, .kebab") !== null) return;
      setFlow(null);
    };
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, [menuOpen]);

  return (
    <DaemonCard look={look} daemon={daemon} title="Machines">
      <div className="card-head">
        <h2 className="ctitle">Machines</h2>
        <span className="status">{data ? formatCount(machines.length) : "—"}</span>
      </div>
      <div>
        {/* While the daemon is not responding, its last rows, greyed;
            until it first answers, DaemonCard's quiet line alone (#873). */}
        {isPending ? (
          <p className="hint">Loading…</p>
        ) : isError && (look !== "stale" || data === undefined || data === null) ? (
          <StateLine
            tone="bad"
            title={<>Couldn&rsquo;t reach the hub.</>}
            action={
              <button type="button" className="chip" onClick={() => void refetch()}>
                Try again
              </button>
            }
          />
        ) : machines.length === 0 ? (
          <StateNone>No machines yet — clients register on first contact.</StateNone>
        ) : (
          machines.map((m) => {
            const active = flow?.machineId === m.machineId ? flow : null;
            return (
              <div key={m.machineId} className="mrow">
                <div className="mrow-top">
                  <span aria-hidden className={`dot ${dotVariant(machineStateDot(m))}`} />
                  <span className="mname">{m.name}</span>
                  <span className="mid">{shortMachineId(m.machineId)}</span>
                  <span className="mcount">{formatCount(m.eventCount ?? 0)} events</span>
                  <button
                    ref={(el) => {
                      if (el === null) kebabs.current.delete(m.machineId);
                      else kebabs.current.set(m.machineId, el);
                    }}
                    type="button"
                    className="chip kebab"
                    aria-label={`actions for ${m.name}`}
                    aria-haspopup="menu"
                    aria-expanded={active !== null}
                    onClick={() =>
                      active !== null
                        ? closeFlow()
                        : openFlow({ machineId: m.machineId, kind: "menu" }, m)
                    }
                  >
                    ⋯
                  </button>
                </div>
                <p className="msub">{machineSubline(m, now, machines)}</p>
                <MachineHomeLines machine={m} context={homeContext} />

                {active?.kind === "menu" ? (
                  <div className="kmenu" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => openFlow({ machineId: m.machineId, kind: "rename" }, m)}
                    >
                      Rename…
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => openFlow({ machineId: m.machineId, kind: "merge" }, m)}
                    >
                      Merge into…
                    </button>
                    <div className="opt-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="danger"
                      onClick={() => openFlow({ machineId: m.machineId, kind: "purge" }, m)}
                    >
                      Purge…
                    </button>
                  </div>
                ) : null}

                {active?.kind === "rename" ? (
                  <div className="flow mflow">
                    <div className="btns">
                      <input
                        className="input"
                        value={renameInput}
                        onChange={(e) => setRenameInput(e.target.value)}
                        maxLength={63}
                        aria-label="machine name"
                        style={{ flex: 1 }}
                      />
                      <button
                        type="button"
                        className="chip active"
                        disabled={rename.isPending || renameInput.trim() === ""}
                        onClick={() =>
                          rename.mutate(
                            { machineId: m.machineId, name: renameInput.trim() },
                            {
                              onSuccess: () => {
                                closeFlow();
                                showToast("Machine renamed");
                              },
                            },
                          )
                        }
                      >
                        {rename.isPending ? "Saving…" : "Save"}
                      </button>
                      <button type="button" className="chip ghost-btn" onClick={closeFlow}>
                        Cancel
                      </button>
                    </div>
                    {rename.isError ? <p className="err">{rename.error.message}</p> : null}
                  </div>
                ) : null}

                {active?.kind === "merge" ? (
                  <div className="flow mflow">
                    <div className="btns">
                      <div className="select-wrap">
                        <select
                          className="input"
                          value={mergeTarget}
                          onChange={(e) => setMergeTarget(e.target.value)}
                          aria-label="merge target"
                        >
                          <option value="">Merge {m.name} into…</option>
                          {machines
                            .filter((t) => t.machineId !== m.machineId)
                            .map((t) => (
                              <option key={t.machineId} value={t.machineId}>
                                {t.name}
                              </option>
                            ))}
                        </select>
                        <CaretIcon />
                      </div>
                      <button
                        type="button"
                        className="chip active"
                        disabled={merge.isPending || mergeTarget === ""}
                        onClick={() =>
                          merge.mutate(
                            { machineId: m.machineId, into: mergeTarget },
                            {
                              onSuccess: () => {
                                closeFlow();
                                showToast("Machine merged");
                              },
                            },
                          )
                        }
                      >
                        {merge.isPending ? "Merging…" : "Merge"}
                      </button>
                      <button type="button" className="chip ghost-btn" onClick={closeFlow}>
                        Cancel
                      </button>
                    </div>
                    <p className="hint">
                      Alias only — {m.name}&rsquo;s events keep their attribution and render under
                      the target&rsquo;s name. Reversible by purging no one: re-merge or rename
                      anytime.
                    </p>
                    {merge.isError ? <p className="err">{merge.error.message}</p> : null}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
      {purging === undefined ? null : (
        <PurgeMachineDialog
          machine={purging}
          machines={machines}
          pending={purge.isPending}
          failure={purge.isError ? purge.error.message : null}
          onConfirm={() =>
            purge.mutate(
              { machineId: purging.machineId },
              {
                onSuccess: () => {
                  closeFlow();
                  showToast("Machine purged");
                },
              },
            )
          }
          onClose={closeFlow}
          returnFocus={() => kebabs.current.get(purging.machineId) ?? null}
        />
      )}
    </DaemonCard>
  );
}

// The machine purge (ADR-0041, ADR-0166 §1, §2): one card over the scrim with
// what it deletes and, when they apply, the merge-source and still-sharing
// warnings. Purge arms on the first click and purges on the second; focus
// opens on Cancel, so a stray Enter never arms it. A failed purge keeps the
// card open over the Hub's words. `maxprice-hub purge-machine` keeps its typed
// confirmation.
export function PurgeMachineDialog({
  machine: m,
  machines,
  pending,
  failure,
  onConfirm,
  onClose,
  returnFocus,
  initialArmed,
}: {
  machine: HubMachine;
  machines: HubMachine[];
  pending: boolean;
  // The Hub's words for a purge that failed, else null.
  failure: string | null;
  onConfirm: () => void;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null;
  // Armed at first render, for the tests.
  initialArmed?: boolean;
}): React.ReactElement {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <DialogCard
      title={`Purge ${m.name}?`}
      description={
        <>
          Permanently deletes {m.name}&rsquo;s {formatCount(m.eventCount ?? 0)} archived event(s)
          and its directory entry, and re-seeds every client. Past ~30 days the hub is the only
          holder of these rows.
        </>
      }
      pending={pending}
      onClose={onClose}
      initialFocus={cancel}
      returnFocus={returnFocus}
    >
      {m.mergedInto !== null ? (
        <p>
          This machine was merged into {resolveMergeTargetName(m, machines) ?? "another machine"} —
          its events render under that name and will disappear from it.
        </p>
      ) : null}
      {stillSharing(m) ? (
        <p>
          This machine is live and sharing — recent events will return unless sharing is turned off
          on it first.
        </p>
      ) : null}
      {failure !== null ? <DialogFailure>{failure}</DialogFailure> : null}
      <DialogButtons>
        <button ref={cancel} type="button" className="chip" disabled={pending} onClick={onClose}>
          Cancel
        </button>
        <ArmButton
          label="Purge"
          armedLabel="Click again to purge"
          pendingLabel="Purging…"
          pending={pending}
          onConfirm={onConfirm}
          initialArmed={initialArmed}
        />
      </DialogButtons>
    </DialogCard>
  );
}

// The machine's published Home membership, one secondary line per Provider
// (#614 §6). `context` is the card's gate (homeLineContext): null hides every
// line.
export function MachineHomeLines({
  machine,
  context,
}: {
  machine: HubMachine;
  context: HomeLineContext | null;
}): React.ReactElement | null {
  if (context === null) return null;
  return (
    <>
      {machineHomeLines(machine, context).map((line) => (
        <p key={line} className="msub">
          {line}
        </p>
      ))}
    </>
  );
}

// The glass select's soft caret (the .select-wrap overlay).
function CaretIcon(): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}
