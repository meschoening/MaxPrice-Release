import { useRef, useState } from "react";
import { excludeCopy, PROVIDER_NAMES, type Provider } from "@maxprice/shared";
import {
  trackCopy,
  trackProviderCopy,
  trackProviderTitle,
  trackTitle,
  type TrackingFacts,
} from "@/lib/tracking-confirm";
import {
  ArmButton,
  DialogButtons,
  DialogCard,
  DialogCardHead,
  DialogFailure,
} from "@/components/ui/dialog-card";

// Settings › Accounts' tracking confirmations (ADR-0098, ADR-0136 §3; #639),
// each one card (ADR-0166 §1). Tracking an Organization asks once; excluding
// an Organization or an Account takes a second click on its danger button
// (ADR-0166 §2), since excluding either removes this machine's history for it
// from the Local archive and the hub (a repair, ADR-0136 §3). Tracking an
// Account asks nothing: it only widens what counts, as Connect's own tracking
// does. Tracking or excluding a Provider takes the same two forms (ADR-0168
// §1). Tracking's words come from lib/tracking-confirm, and excluding's from
// packages/shared (organization-tracking.ts), which `maxprice org exclude`
// prints too; the terminal keeps its typed line, the window does not.
//
// While the write is pending every dismiss locks (Cancel, ×, Esc, scrim). A
// failed write keeps the dialog open over the failure line (the settings
// writer has already logged and toasted it); a write that resolves —
// including one with nothing left to write — closes it.

interface ConfirmActions {
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

// The confirm button's write, shared with Unattributed usage's Excluded confirm
// (assign-excluded-confirm.tsx) — a hook beside the dialogs it drives; a file
// of its own would cost more than fast refresh does.
// eslint-disable-next-line react-refresh/only-export-components
export function usePendingConfirm(
  onConfirm: () => Promise<void>,
  onClose: () => void,
): { pending: boolean; failed: boolean; confirm: () => void } {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const confirm = (): void => {
    if (pending) return;
    setPending(true);
    setFailed(false);
    onConfirm().then(onClose, () => {
      setPending(false);
      setFailed(true);
    });
  };
  return { pending, failed, confirm };
}

// `label`: the Organization as Settings shows it, collision suffix included.
// Focus opens on Track.
export function TrackConfirm({
  label,
  facts,
  onConfirm,
  onClose,
}: ConfirmActions & { label: string; facts: TrackingFacts }): React.ReactElement {
  const { pending, failed, confirm } = usePendingConfirm(onConfirm, onClose);
  const trackButton = useRef<HTMLButtonElement>(null);
  const [lead, ...rest] = trackCopy(facts);

  return (
    <DialogCard pending={pending} onClose={onClose} initialFocus={trackButton}>
      <DialogCardHead title={trackTitle(label)} description={lead} pending={pending} />
      {rest.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      {failed ? <DialogFailure>Couldn&apos;t save settings.</DialogFailure> : null}
      <DialogButtons>
        <button type="button" className="chip" disabled={pending} onClick={onClose}>
          Cancel
        </button>
        <button
          ref={trackButton}
          type="button"
          className="chip active"
          disabled={pending}
          onClick={confirm}
        >
          {pending ? "Tracking…" : "Track"}
        </button>
      </DialogButtons>
    </DialogCard>
  );
}

// Tracking a Provider from its Container's switch (ADR-0168 §1): asks once,
// with `trackProviderCopy`'s words. Focus opens on Track.
export function TrackProviderConfirm({
  provider,
  codexPaths,
  onConfirm,
  onClose,
}: ConfirmActions & {
  provider: Provider;
  codexPaths?: readonly string[] | undefined;
}): React.ReactElement {
  const { pending, failed, confirm } = usePendingConfirm(onConfirm, onClose);
  const trackButton = useRef<HTMLButtonElement>(null);
  const [lead, ...rest] = trackProviderCopy(provider, { codexPaths });

  return (
    <DialogCard pending={pending} onClose={onClose} initialFocus={trackButton}>
      <DialogCardHead title={trackProviderTitle(provider)} description={lead} pending={pending} />
      {rest.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      {failed ? <DialogFailure>Couldn&apos;t save settings.</DialogFailure> : null}
      <DialogButtons>
        <button type="button" className="chip" disabled={pending} onClick={onClose}>
          Cancel
        </button>
        <button
          ref={trackButton}
          type="button"
          className="chip active"
          disabled={pending}
          onClick={confirm}
        >
          {pending ? "Tracking…" : `Track ${PROVIDER_NAMES[provider]}`}
        </button>
      </DialogButtons>
    </DialogCard>
  );
}

// `title`: `excludeTitle(bareLabel, shortId)` for an Organization (its
// unsuffixed label) or an Account (its title), the id's first 8 after it;
// `Exclude ChatGPT?` for a Provider. `hub`: a Hub is configured. `provider`:
// whose Agent's session files the card says are untouched (ADR-0153 §3).
// Focus opens on Cancel, so a stray Enter never arms Exclude.
export function ExcludeConfirm({
  title,
  hub,
  provider,
  onConfirm,
  onClose,
}: ConfirmActions & { title: string; hub: boolean; provider?: Provider }): React.ReactElement {
  const { pending, failed, confirm } = usePendingConfirm(onConfirm, onClose);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const [lead, ...rest] = excludeCopy({ hub, ...(provider === undefined ? {} : { provider }) });

  return (
    <DialogCard pending={pending} onClose={onClose} initialFocus={cancelButton}>
      <DialogCardHead title={title} description={lead} pending={pending} />
      {rest.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      {failed ? <DialogFailure>Couldn&apos;t save settings.</DialogFailure> : null}
      <DialogButtons>
        <button
          ref={cancelButton}
          type="button"
          className="chip"
          disabled={pending}
          onClick={onClose}
        >
          Cancel
        </button>
        <ArmButton
          label="Exclude"
          armedLabel="Click again to exclude"
          pendingLabel="Excluding…"
          pending={pending}
          onConfirm={confirm}
        />
      </DialogButtons>
    </DialogCard>
  );
}
