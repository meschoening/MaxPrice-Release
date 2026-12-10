import { useEffect, useRef, useState } from "react";
import { matchPath, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Copy } from "lucide-react";
import { deriveProjectPath, machineName } from "@maxprice/shared";
import { sessionBackTarget } from "@/lib/session-back";
import { copyText } from "@/lib/clipboard";
import { showToast } from "@/lib/toast";
import { sessionWhen } from "@/lib/session-requests";
import { useMachineAxis } from "@/state/use-machine-axis";
import { useSessionRow } from "@/state/use-session-row";
import { useSessionStream } from "@/state/use-session-stream";
import { useTimeDisplay } from "@/state/use-settings";

// A page's own heading (ADR-0162 §2). Live and Projects carry none: the top
// bar's navigation names them. Session detail heads its page with Back, its
// title and one line of context. Settings' title heads its index, which
// scrolls with the page (ADR-0164 §1).
export function PageHead(): React.ReactElement | null {
  const { pathname } = useLocation();
  const sessionId = matchPath("/sessions/:id", pathname)?.params.id;
  if (sessionId !== undefined) return <SessionHead id={sessionId} />;
  return null;
}

// "Session <id8>" with the full id beside it to copy, then one line: the
// session's project path and machine from its `/api/sessions` row
// (`useSessionRow`), and when it ran, first Request to last, from the page's
// own stream (ADR-0167 §8). Machine only under the ADR-0041 M6 gate.
function SessionHead({ id }: { id: string }): React.ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  const display = useTimeDisplay();
  const machineAxis = useMachineAxis();
  const row = useSessionRow(id);
  const events = useSessionStream(id).data?.events;
  const first = events?.[0]?.timestamp;
  const last = events?.at(-1)?.timestamp;
  const when =
    first === undefined ? "" : sessionWhen(Date.parse(first), Date.parse(last ?? first), display);
  const context = [
    row ? deriveProjectPath(row.path) : null,
    row && machineAxis.enabled ? machineName(row.machineId, machineAxis.directory) : null,
    when || null,
  ].filter((part): part is string => part !== null);

  // Back in history when the page was reached in-app, else Projects
  // (`sessionBackTarget`, #640). The fallback replaces the entry, so the
  // browser's back never returns to the session page it left.
  const onBack = (): void => {
    const target = sessionBackTarget(location.key);
    if (target.kind === "history") void navigate(-1);
    else void navigate(target.path, { replace: true });
  };

  return (
    <div className="page-head">
      <button
        type="button"
        onClick={onBack}
        aria-label="Back"
        title="Back"
        className="chip icon-chip"
      >
        <ArrowLeft aria-hidden />
      </button>
      <div className="min-w-0">
        <div className="page-head-line">
          <h1>Session {id.slice(0, 8)}</h1>
          <CopyId id={id} />
        </div>
        {context.length > 0 ? (
          <p className="page-head-context">
            {context.map((part, i) => (
              <span key={i} className={i === 0 && row ? "num truncate" : undefined}>
                {part}
              </span>
            ))}
          </p>
        ) : null}
      </div>
    </div>
  );
}

// The full session id, which a click copies.
function CopyId({ id }: { id: string }): React.ReactElement {
  const [copied, setCopied] = useState(false);
  // Cleared on unmount, so leaving mid-confirmation sets no state.
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className="sd-copy num"
      title="Copy the full session id"
      aria-label="Copy the full session id"
      onClick={() => {
        // The check shows only once the clipboard took the id.
        void copyText(id).then((ok) => {
          if (!ok) {
            showToast("Couldn’t copy the session id");
            return;
          }
          setCopied(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 1200);
        });
      }}
    >
      <span className="truncate">{id}</span>
      {copied ? <Check aria-hidden className="ok" /> : <Copy aria-hidden />}
    </button>
  );
}
