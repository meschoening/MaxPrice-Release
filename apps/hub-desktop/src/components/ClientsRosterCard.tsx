import { formatRelativeTime } from "@maxprice/shared";
import { useHubClients } from "@/state/use-hub-clients";
import { cardLook, useHubDaemon } from "@/state/use-hub-daemon";
import { useNowTick } from "@/state/use-now-tick";
import { dotVariant } from "@/lib/dot-variant";
import { DaemonCard, StateLine, StateNone } from "@/components/state-lines";
import {
  clientPrimaryLabel,
  clientStateDot,
  formatCount,
  shortMachineId,
  sortClients,
} from "@/lib/presentation";

// The M3 roster card — the degrade target when the daemon doesn't speak event
// sync (the App swaps here on the 404 probe). Wears the same glass row
// language as the Machines card, minus the kebab flows.

export function ClientsRosterCard(): React.ReactElement {
  const { data, isError, isPending, refetch } = useHubClients();
  // Greyed while the daemon is not responding (#873).
  const { daemon, status } = useHubDaemon();
  const look = cardLook(daemon, status);
  const now = useNowTick();
  const clients = data !== undefined ? sortClients(data.clients) : [];

  return (
    <DaemonCard look={look} daemon={daemon} title="Connected clients">
      <div className="card-head">
        <h2 className="ctitle">Connected clients</h2>
        <span className="status">{data !== undefined ? formatCount(clients.length) : "—"}</span>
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
        ) : clients.length === 0 ? (
          <StateNone>No clients connected.</StateNone>
        ) : (
          clients.map((c) => (
            <div key={c.machineId} className="mrow">
              <div className="mrow-top">
                <span aria-hidden className={`dot ${dotVariant(clientStateDot(c.live))}`} />
                <span className="mname">{clientPrimaryLabel(c)}</span>
                <span className="mid">{shortMachineId(c.machineId)}</span>
                <span className="mcount">
                  {c.live ? "live" : `seen ${formatRelativeTime(c.lastSeenAt, now)}`}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </DaemonCard>
  );
}
