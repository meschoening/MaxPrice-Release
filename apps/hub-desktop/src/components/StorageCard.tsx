import { DaemonCard } from "@/components/state-lines";
import { cardLook, useHubDaemon } from "@/state/use-hub-daemon";
import { useCompactStore } from "@/state/use-machine-mutations";
import { useNowTick } from "@/state/use-now-tick";
import { formatRelativeTime, hubLastReadAt } from "@maxprice/shared";
import { showToast } from "@/lib/toast";
import { formatBytes, formatCount } from "@/lib/presentation";

// Storage (ADR-0163 §3): what the Hub keeps, as Facts, and compaction. The
// fleet events and their size and the last event (the event archive,
// ADR-0041), the Usage samples and the last successful read of the limits
// (the Usage history, ADR-0145 §6), then the synchronization history the
// archive retains, its unused space and Compact now. Facts that were the Hub
// status Container's, whose state, address and uptime ride the header now.
// The event facts and compaction need the archive: a Hub whose archive failed
// to load lists that under Needs attention and shows its samples alone here.
// Until the daemon answers the card says nothing but a quiet line, and while
// it is not responding its facts grey (#873).
export function StorageCard(): React.ReactElement {
  const { daemon, status } = useHubDaemon();
  const look = cardLook(daemon, status);
  const compact = useCompactStore();
  const now = useNowTick();
  const events = status?.events;
  return (
    <DaemonCard look={look} daemon={daemon} title="Storage">
      <div className="card-head">
        <h2 className="ctitle">Storage</h2>
      </div>
      <dl className="facts two">
        {events === undefined ? null : (
          <>
            <Fact
              title="Fleet events"
              value={`${formatCount(events.eventCount ?? 0)} · ${formatBytes(events.fileBytes ?? 0)}`}
            />
            <Fact title="Last event" value={formatRelativeTime(events.lastAppendAt ?? null, now)} />
          </>
        )}
        <Fact
          title="Usage samples"
          value={status !== undefined ? formatCount(status.sampleCount) : "—"}
        />
        <Fact
          title="Last read"
          value={formatRelativeTime(hubLastReadAt(status?.accounts ?? []), now)}
        />
      </dl>
      {events === undefined ? null : (
        <>
          <div className="krow control">
            <span>
              {formatBytes(events.changeBytes ?? 0)} of synchronization history, about{" "}
              {formatBytes(events.reclaimableBytes ?? 0)} unused
            </span>
            <span className="val">
              <button
                type="button"
                className="chip"
                disabled={compact.isPending}
                onClick={() =>
                  compact.mutate(undefined, {
                    onSuccess: (result) => showToast(`Reclaimed ${formatBytes(result.freedBytes)}`),
                  })
                }
              >
                {compact.isPending ? "Compacting…" : "Compact now"}
              </button>
            </span>
          </div>
          <p className="hint">Compaction preserves usage and synchronization history.</p>
          {compact.isError ? <p className="err">{compact.error.message}</p> : null}
        </>
      )}
    </DaemonCard>
  );
}

// A fixed title over its value (ADR-0163 §3, the Hub page's recipe at the
// console's size).
export function Fact({ title, value }: { title: string; value: string }): React.ReactElement {
  return (
    <div className="fact">
      <dt>{title}</dt>
      <dd>{value}</dd>
    </div>
  );
}
