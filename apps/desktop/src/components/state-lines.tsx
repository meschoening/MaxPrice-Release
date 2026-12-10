import { RotateCw } from "lucide-react";

// Inside a Container nothing is boxed (ADR-0166 §10). The recipes are
// Glass's `.state-none`, `.state-line` and `.state-missing`.

// Nothing to show: one line in the soft colour where the rows would be.
export function StateNone({ children }: { children: React.ReactNode }): React.ReactElement {
  return <p className="state-none">{children}</p>;
}

// Trouble (`tone` bad or warn: a load that failed, something that needs a
// decision): a dot, the line at 14px 650, its reason under it, and its one
// button at the right. Something to connect is the same line with no `tone`
// and no `title`: its sentence, then its button.
export function StateLine({
  tone,
  title,
  reason,
  action,
  className,
}: {
  tone?: "bad" | "warn";
  title?: React.ReactNode;
  reason?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}): React.ReactElement {
  return (
    <div
      className={className === undefined ? "state-line" : `state-line ${className}`}
      role={tone === undefined ? undefined : "alert"}
    >
      {tone === undefined ? null : <span className={`dot ${tone}`} aria-hidden />}
      <span className="state-msg">
        {title === undefined ? null : <b>{title}</b>}
        {reason === undefined ? null : <small>{reason}</small>}
      </span>
      {action}
    </div>
  );
}

// A page for something that is not there (a session that was forgotten): a
// title at page-title size, one sentence and one button, with no Container.
export function StateMissing({
  title,
  children,
  action,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
  action: React.ReactNode;
}): React.ReactElement {
  return (
    <section className="state-missing">
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </section>
  );
}

// A failed load's one button (the prototype's): it asks again.
export function TryAgain({ onClick }: { onClick: () => void }): React.ReactElement {
  return (
    <button type="button" className="chip" onClick={onClick}>
      <RotateCw aria-hidden />
      Try again
    </button>
  );
}
