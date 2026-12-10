import { useFirewallCheck, useFirewallFix } from "@/state/use-firewall";
import { useHubDaemon } from "@/state/use-hub-daemon";
import { useHubLabelDirectory } from "@/state/use-hub-label-directory";
import { useRequestIntent } from "@/state/use-console-intent";
import { relaunchApp } from "@/lib/tauri";
import { showToast } from "@/lib/toast";
import {
  attentionFixLabel,
  attentionItems,
  formatCount,
  type AttentionFix,
  type AttentionItem,
} from "@/lib/presentation";

// Needs attention (ADR-0163 §3): the console's first Container while anything
// needs doing, absent otherwise. Each item is a dot, what is wrong, one line
// of consequence, and the one filled button that fixes it. Restart hub and the
// firewall fix act here; a key or the password opens the form on the card that
// owns it (use-console-intent.tsx), where the same action is an ordinary
// button. A fault the Hub cannot fix lists with no button: the bind's own
// warning, and a ChatGPT Account signed out of Codex (ADR-0168 §8). A daemon
// not responding is listed with Restart hub (#873).
export function NeedsAttentionCard(): React.ReactElement | null {
  const { daemon, status } = useHubDaemon();
  const { data: firewall } = useFirewallCheck();
  const { data: labels } = useHubLabelDirectory();
  const items = attentionItems({ daemon, status, firewall, labels: labels?.accounts });
  if (items.length === 0) return null;
  return <NeedsAttentionContent items={items} />;
}

function NeedsAttentionContent({ items }: { items: readonly AttentionItem[] }): React.ReactElement {
  return (
    <section className="panel card" aria-label="Needs attention">
      <div className="card-head">
        <h2 className="ctitle">Needs attention</h2>
        <span className="status">{formatCount(items.length)}</span>
      </div>
      <div>
        {items.map((item) => (
          <div key={item.key} className="todo">
            <span aria-hidden className={`dot ${item.dot}`} />
            <span className="todo-text">
              <b>{item.title}</b>
              {item.sub === null ? null : <small>{withCommand(item.sub, item.command)}</small>}
            </span>
            {item.fix === null ? null : <FixButton fix={item.fix} />}
          </div>
        ))}
      </div>
    </section>
  );
}

// The sub's words, the command it names drawn as code where it stands.
function withCommand(sub: string, command: string | undefined): React.ReactNode {
  if (command === undefined) return sub;
  const at = sub.indexOf(command);
  if (at < 0) return sub;
  return (
    <>
      {sub.slice(0, at)}
      <code>{command}</code>
      {sub.slice(at + command.length)}
    </>
  );
}

function FixButton({ fix }: { fix: AttentionFix }): React.ReactElement {
  const request = useRequestIntent();
  const firewallFix = useFirewallFix();
  if (fix.kind === "firewall") {
    return (
      <span className="todo-fix">
        <button
          type="button"
          className="chip active"
          disabled={firewallFix.isPending}
          onClick={() =>
            firewallFix.mutate(undefined, {
              onSuccess: (result) => {
                if (result === "applied") showToast("Firewall rule added");
              },
            })
          }
        >
          {firewallFix.isPending ? "Waiting for approval…" : attentionFixLabel(fix)}
        </button>
        {firewallFix.isError ? <p className="err">{firewallFix.error.message}</p> : null}
      </span>
    );
  }
  const act = (): void => {
    switch (fix.kind) {
      case "restart":
        // The shell never respawns the daemon, so Restart hub relaunches the
        // whole tray app; clients reconnect on their own, since the hub's port
        // is fixed (ADR-0112 §6).
        relaunchApp().catch((err: unknown) => {
          console.warn("[hub] relaunch_app failed:", err);
        });
        return;
      case "key":
        request({ kind: "key", account: fix.account });
        return;
      case "add-key":
        request({ kind: "add-key" });
        return;
      case "password":
        request({ kind: "password" });
        return;
    }
  };
  return (
    <button type="button" className="chip active" onClick={act}>
      {attentionFixLabel(fix)}
    </button>
  );
}
