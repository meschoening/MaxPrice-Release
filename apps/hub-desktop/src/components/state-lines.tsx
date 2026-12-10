import type { HubDaemonState } from "@maxprice/shared";
import type { CardLook } from "@/state/use-hub-daemon";

// Inside a Container nothing is boxed (ADR-0166 §10). The recipes are
// Glass's `.state-none` and `.state-line`; a per-app copy of the Desktop
// client's state-lines.tsx, less the page-level StateMissing the console has
// no use for.

// Nothing to show: one line in the soft colour where the rows would be.
export function StateNone({ children }: { children: React.ReactNode }): React.ReactElement {
  return <p className="state-none">{children}</p>;
}

// Trouble (`tone` bad or warn: a load that failed, something that needs a
// decision): a dot, the line at 14px 650, its reason under it, and its one
// button at the right. Something to act on is the same line with no `tone`:
// its sentence, then its button.
export function StateLine({
  tone,
  title,
  reason,
  action,
  role,
}: {
  tone?: "bad" | "warn";
  title?: React.ReactNode;
  reason?: React.ReactNode;
  action?: React.ReactNode;
  // A trouble line is an alert unless the caller says otherwise.
  role?: "alert" | "note";
}): React.ReactElement {
  return (
    <div className="state-line" role={role ?? (tone === undefined ? undefined : "alert")}>
      {tone === undefined ? null : <span className={`dot ${tone}`} aria-hidden />}
      <span className="state-msg">
        {title === undefined ? null : <b>{title}</b>}
        {reason === undefined ? null : <small>{reason}</small>}
      </span>
      {action}
    </div>
  );
}

// A daemon-backed card (#873): its Container, greyed while the daemon is not
// responding (`.card.stale`), and before the daemon has answered its title
// and one quiet line where its rows will be, as Machines says Loading…, so it
// claims nothing (no `Not connected`, `No key set` or no-password warning). A
// daemon that never answered says so; Needs attention carries its fix. Its
// `ref` stays on the Container in every look, so a console intent that lands
// before the first answer is held until the card can draw its form.
export function DaemonCard({
  look,
  daemon,
  title,
  ref,
  children,
}: {
  look: CardLook;
  daemon: HubDaemonState;
  title: string;
  ref?: React.Ref<HTMLElement>;
  children: React.ReactNode;
}): React.ReactElement {
  if (look === "waiting") {
    return (
      <section ref={ref} className="panel card" aria-label={title}>
        <div className="card-head">
          <h2 className="ctitle">{title}</h2>
        </div>
        <WaitingLine daemon={daemon} />
      </section>
    );
  }
  return (
    <section ref={ref} className={cardClass(look)} aria-label={title}>
      {children}
    </section>
  );
}

// The quiet line where a card's rows will be until the daemon first answers.
function WaitingLine({ daemon }: { daemon: HubDaemonState }): React.ReactElement {
  return (
    <p className="hint">{daemon === "starting" ? "Loading…" : "No answer from the hub yet."}</p>
  );
}

// A card's Container class: greyed while stale.
export function cardClass(look: CardLook): string {
  return look === "stale" ? "panel card stale" : "panel card";
}
