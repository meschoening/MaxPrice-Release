import { useEffect, useRef, useState } from "react";
import { XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

// A dialog is one card (ADR-0166 §1): centred over the flat scrim, a close
// button at its top right, the title, the body, and its buttons at the bottom
// right, Cancel before the action. The recipe is Glass's `.dialog-card`.
//
// While it saves (`pending`) the close button goes and every way out locks:
// Cancel (the caller disables it), the ×, Esc and the scrim. A save that
// fails keeps it open over one `DialogFailure` line.
//
// `DialogCard` is the root and the card; its first child is a `DialogCardHead`,
// which needs only a Dialog root around it, so a dialog's inside can be
// rendered statically in a test. `initialFocus` is what takes focus as it
// opens, in place of the × Radix would pick first; it closes back onto
// whatever held focus before. `described`: the head carries a description.
export function DialogCard({
  pending = false,
  onClose,
  initialFocus,
  described = true,
  className,
  children,
}: {
  pending?: boolean;
  onClose: () => void;
  initialFocus?: React.RefObject<HTMLElement | null>;
  described?: boolean;
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  const focus = useDialogFocus(initialFocus);
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !pending) onClose();
      }}
    >
      <DialogContent
        className={cn("dialog-card", className)}
        showCloseButton={false}
        // A card with no description says so, or Radix warns of a missing one.
        {...(described ? {} : { "aria-describedby": undefined })}
        {...focus}
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

// The card's head: the × (gone while it saves), the title, and the first
// paragraph, which the dialog announces as its description.
export function DialogCardHead({
  title,
  description,
  pending = false,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  pending?: boolean;
}): React.ReactElement {
  return (
    <>
      {pending ? null : <DialogX />}
      <DialogTitle asChild>
        <h3>{title}</h3>
      </DialogTitle>
      {description === undefined ? null : (
        <DialogDescription asChild>
          <p>{description}</p>
        </DialogDescription>
      )}
    </>
  );
}

export function DialogX(): React.ReactElement {
  return (
    <DialogClose asChild>
      <button type="button" className="dialog-x" aria-label="Close">
        <XIcon aria-hidden />
      </button>
    </DialogClose>
  );
}

// The one line a failed save leaves above the buttons: a red dot, then the
// words in the text colour (red is a mark, never small text, ADR-0161 §6).
export function DialogFailure({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <p className="dialog-fail" role="alert">
      <span className="dot bad" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

export function DialogButtons({ children }: { children: React.ReactNode }): React.ReactElement {
  return <div className="dialog-btns">{children}</div>;
}

// Focus opens on `initial` (when given) and closes back on whatever held it
// before. With no DialogTrigger, Radix's modal close focuses nothing.
function useDialogFocus(initial: React.RefObject<HTMLElement | null> | undefined): {
  onOpenAutoFocus: (e: Event) => void;
  onCloseAutoFocus: (e: Event) => void;
} {
  const returnTo = useRef<Element | null>(null);
  return {
    onOpenAutoFocus: (e) => {
      returnTo.current = document.activeElement;
      if (initial?.current == null) return;
      e.preventDefault();
      initial.current.focus();
    },
    onCloseAutoFocus: (e) => {
      e.preventDefault();
      if (returnTo.current instanceof HTMLElement) returnTo.current.focus();
    },
  };
}

// How long an armed button waits for its second click before it disarms.
export const ARM_MS = 5_000;

// A destructive confirmation takes a second click (ADR-0166 §2): the danger
// button arms on the first click and reads `armedLabel` on a red fill; the
// second click acts. It disarms after ARM_MS. A caller whose confirmation
// states a fact that can change under it keys the button by that fact, so a
// change remounts it disarmed and a second click only ever confirms what the
// first one saw (Forget's count, ADR-0063).
export function ArmButton({
  label,
  armedLabel,
  pendingLabel,
  pending = false,
  disabled = false,
  onConfirm,
  buttonRef,
  className,
}: {
  label: string;
  armedLabel: string;
  pendingLabel?: string;
  pending?: boolean;
  disabled?: boolean;
  onConfirm: () => void;
  buttonRef?: React.Ref<HTMLButtonElement>;
  className?: string;
}): React.ReactElement {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), ARM_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);
  return (
    <button
      ref={buttonRef}
      type="button"
      className={cn("chip danger", armed && !pending && "armed", className)}
      disabled={disabled || pending}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
    >
      {pending && pendingLabel !== undefined ? pendingLabel : armed ? armedLabel : label}
    </button>
  );
}
