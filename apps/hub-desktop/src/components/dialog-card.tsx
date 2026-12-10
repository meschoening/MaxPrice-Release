import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

// A dialog is one card (ADR-0166 §1): centred over the flat scrim, a close
// button at its top right, the title, the body, and its buttons at the bottom
// right, Cancel before the action. The recipe is Glass's `.dialog-card`; the
// hub has no dialog primitive, so this is the modal itself: a per-app copy of
// the Desktop client's DialogCard (apps/desktop/src/components/ui/dialog-card.tsx),
// which Radix runs there (CLAUDE.md, copies over shared crates).
//
// While it saves (`pending`) the close button goes and every way out locks:
// Cancel (the caller disables it), the ×, Esc and the scrim. A save that
// fails keeps it open over one `DialogFailure` line.
//
// It renders through a portal into <body>, so its scrim covers the sticky
// header whatever stacking contexts the Board's Containers make. With no
// document (a test's static render) it renders in place. Focus opens on
// `initialFocus` (else the card), stays inside the card on Tab, and closes
// back onto `returnFocus`, since what held focus before (a menu item) is
// usually gone by then.
export function DialogCard({
  title,
  description,
  pending = false,
  onClose,
  initialFocus,
  returnFocus,
  children,
}: {
  title: React.ReactNode;
  // The first paragraph, which the dialog announces as its description.
  description?: React.ReactNode;
  pending?: boolean;
  onClose: () => void;
  initialFocus?: React.RefObject<HTMLElement | null>;
  returnFocus?: () => HTMLElement | null;
  children: React.ReactNode;
}): React.ReactElement {
  const titleId = useId();
  const descriptionId = useId();
  const card = useRef<HTMLDivElement>(null);
  // The latest of each, for listeners bound once.
  const live = useRef({ pending, onClose, returnFocus });
  live.current = { pending, onClose, returnFocus };
  const close = (): void => {
    if (!live.current.pending) live.current.onClose();
  };

  useEffect(() => {
    // The console behind the portal is inert while the dialog is open, so no
    // keyboard path (macOS's Option+Tab included) reaches it around the trap.
    const behind = document.getElementById("root");
    behind?.setAttribute("inert", "");
    (initialFocus?.current ?? card.current)?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      behind?.removeAttribute("inert");
      live.current.returnFocus?.()?.focus();
    };
    // Mount-only: the dialog opens once; `live` carries what changes.
  }, []);

  // A save disables the button that held focus, which would drop focus to the
  // page behind, outside the card's Tab trap: the card takes it instead.
  useEffect(() => {
    if (pending) card.current?.focus();
  }, [pending]);

  const dialog = (
    <div
      className="dialog-scrim"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget) return;
        // A press on the scrim never takes focus out of the card's Tab trap.
        e.preventDefault();
        close();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.preventDefault();
      }}
    >
      <div
        ref={card}
        className="dialog-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description === undefined ? undefined : descriptionId}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Tab" && card.current !== null) trapTab(e, card.current);
        }}
      >
        {pending ? null : <DialogX onClick={close} />}
        <h3 id={titleId}>{title}</h3>
        {description === undefined ? null : <p id={descriptionId}>{description}</p>}
        {children}
      </div>
    </div>
  );
  return typeof document === "undefined" ? dialog : createPortal(dialog, document.body);
}

// Tab and Shift-Tab wrap within the card. With nothing to focus (every button
// locked mid-save), focus stays on the card itself.
function trapTab(e: React.KeyboardEvent, card: HTMLElement): void {
  const focusable = [
    ...card.querySelectorAll<HTMLElement>(
      "button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]",
    ),
  ];
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (first === undefined || last === undefined) {
    e.preventDefault();
    card.focus();
    return;
  }
  const at = document.activeElement;
  if (e.shiftKey && (at === first || at === card)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && at === last) {
    e.preventDefault();
    first.focus();
  }
}

function DialogX({ onClick }: { onClick: () => void }): React.ReactElement {
  return (
    <button type="button" className="dialog-x" aria-label="Close" onClick={onClick}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M18 6 6 18" />
        <path d="m6 6 12 12" />
      </svg>
    </button>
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

// How long an armed button waits for its second click before it disarms.
export const ARM_MS = 5_000;

// A destructive confirmation takes a second click (ADR-0166 §2): the danger
// button arms on the first click and reads `armedLabel` on a red fill; the
// second click acts. It disarms after ARM_MS. The Desktop client's ArmButton,
// less the `resetKey` no hub dialog needs.
export function ArmButton({
  label,
  armedLabel,
  pendingLabel,
  pending = false,
  onConfirm,
  initialArmed = false,
}: {
  label: string;
  armedLabel: string;
  pendingLabel: string;
  pending?: boolean;
  onConfirm: () => void;
  // Armed at first render, for the tests.
  initialArmed?: boolean;
}): React.ReactElement {
  const [armed, setArmed] = useState(initialArmed);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), ARM_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      className={cn("chip danger", armed && !pending && "armed")}
      disabled={pending}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
    >
      {pending ? pendingLabel : armed ? armedLabel : label}
    </button>
  );
}
