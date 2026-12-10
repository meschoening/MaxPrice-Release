import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { accessDot, accessLabel, isValidHubPassword } from "@maxprice/shared";
import { Row } from "@/components/Rows";
import { DaemonCard } from "@/components/state-lines";
import { useConsoleIntent } from "@/state/use-console-intent";
import { cardLook, useHubDaemon } from "@/state/use-hub-daemon";
import { useHubUrl } from "@/state/use-hub-url";
import { hubFetch, hubStatusQueryKey } from "@/lib/hub-api";
import { dotVariant } from "@/lib/dot-variant";
import { showToast } from "@/lib/toast";
import { formatListening } from "@/lib/presentation";

// The Access card (ADR-0037): the address machines join the Hub at, and the
// optional password gating them, set / replaced / cleared here. The address
// is the header's too from about 560px wide (ADR-0163 §3); here it shows at
// every width, the 420-wide window's included. Needs attention's Set
// password… opens this card's field. The console itself authenticates with the per-launch
// operator secret, so it keeps working whatever the password state — including
// recovering from a forgotten password. Write-only: never echoed back. Until
// the daemon answers the card claims nothing, no-password warning included,
// and while it is not responding its rows grey (#873). Its one hint line;
// what a missing password allows is the User guide's Access section.

export function AccessCard(): React.ReactElement {
  const { daemon, status } = useHubDaemon();
  const look = cardLook(daemon, status);
  const { data: hubUrl } = useHubUrl();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const ref = useConsoleIntent<HTMLElement>((intent) => {
    if (intent.kind !== "password") return false;
    setEditing(true);
    return true;
  });
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isProtected = status?.passwordProtected ?? false;

  async function postPassword(value: string | null): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const res = await hubFetch("/api/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: value }),
      });
      if (!res.ok) throw new Error(`password ${res.status}: ${await res.text()}`);
      setPassword("");
      setEditing(false);
      await qc.invalidateQueries({ queryKey: hubStatusQueryKey() });
      showToast(value === null ? "Password cleared" : "Password set");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const trimmed = password.trim();

  return (
    <DaemonCard look={look} daemon={daemon} title="Access" ref={ref}>
      <div className="card-head">
        <h2 className="ctitle">Access</h2>
        <span className="status">
          {/* Vocabulary lives in @maxprice/shared's hub-rows.ts (ADR-0050):
              the popout's Access row consumes the same source, so the words
              can't drift. */}
          <span aria-hidden className={`dot ${dotVariant(accessDot(isProtected))}`} />
          {accessLabel(isProtected)}
        </span>
      </div>
      <div className="krows">
        <Row
          label="Address"
          value={formatListening(status?.bindHosts, hubUrl)}
          title="The client-facing tailnet address — what other machines type into Settings"
        />
      </div>

      {editing ? (
        <div className="flow">
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="New hub password"
            aria-label="hub password"
            onKeyDown={(e) => {
              if (e.key === "Enter" && isValidHubPassword(trimmed) && !busy) {
                void postPassword(trimmed);
              }
            }}
          />
          <div className="btns">
            <button
              type="button"
              className="chip active"
              disabled={busy || !isValidHubPassword(trimmed)}
              onClick={() => void postPassword(trimmed)}
            >
              {busy ? "Saving…" : "Save password"}
            </button>
            <button
              type="button"
              className="chip ghost-btn"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setError(null);
                setPassword("");
              }}
            >
              Cancel
            </button>
          </div>
          {trimmed !== "" && !isValidHubPassword(trimmed) ? (
            <p className="err">Printable ASCII, no spaces, max 128 characters.</p>
          ) : null}
        </div>
      ) : (
        <div className="btnrow">
          <button type="button" className="chip" onClick={() => setEditing(true)}>
            {isProtected ? "Replace password…" : "Set password…"}
          </button>
          <button
            type="button"
            className="chip ghost-btn"
            disabled={busy || !isProtected}
            title={isProtected ? undefined : "No password to clear"}
            onClick={() => void postPassword(null)}
          >
            Clear
          </button>
        </div>
      )}

      {error !== null ? <p className="err">{error}</p> : null}
      <p className="hint">Clients join with it. This console always has access.</p>
    </DaemonCard>
  );
}
