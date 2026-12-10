import { useEffect, useRef, useState } from "react";
import { NO_TOAST, presentToast, registerToastEmitter, type ToastState } from "@/lib/toast";
import { cn } from "@/lib/utils";

// The toast (T1/T7; ADR-0166 §5) — an opaque floating surface (ADR-0161 §1),
// bottom-center, auto-dismissed after ~2.2s, ONE at a time (a new message
// replaces the current one and restarts the clock). The recipe lives in
// @maxprice/glass (`.toast`, tucked to bottom 14px by the hub's tray-scale
// override); this is the hub host, mounted once by App. Console mutations land
// their confirmations and failures here — callers use `showToast` and
// `showFailureToast` from @/lib/toast. The desktop's ToastHost also carries an
// action (#312's Undo) that the hub, with nothing to undo, does not; a message
// and a failure look and dwell the same on both.

const DWELL_MS = 2200;

// The toast stays in the tree (opacity 0, no pointer events) so the 250ms
// fade/lift transition runs both ways. A dismissed toast keeps its content.
export function ToastContent({ toast }: { toast: ToastState }): React.ReactElement {
  return (
    <div className={cn("toast", toast.show && "show")} role="status">
      {toast.failure === null ? (
        toast.message
      ) : (
        <>
          <span className="dot bad" aria-hidden />
          <span>
            {toast.message}
            {toast.failure.reason === undefined ? null : (
              <span className="toast-reason">{toast.failure.reason}</span>
            )}
          </span>
        </>
      )}
    </div>
  );
}

export function ToastHost(): React.ReactElement {
  const [toast, setToast] = useState(NO_TOAST);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    registerToastEmitter((message, options) => {
      setToast(presentToast(message, options));
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(
        () => setToast((shown) => ({ ...shown, show: false })),
        DWELL_MS,
      );
    });
    return () => {
      registerToastEmitter(null);
      window.clearTimeout(timer.current);
    };
  }, []);

  return <ToastContent toast={toast} />;
}
