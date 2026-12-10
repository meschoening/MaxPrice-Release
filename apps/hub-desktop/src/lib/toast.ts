// The toast imperative (T7) — module-level so any surface can land a
// confirmation on the toast without context plumbing. The toast itself is
// components/toast.tsx's ToastHost, which registers the live emitter on
// mount; a call with no host mounted is a silent no-op (boot, tests). A
// subset of apps/desktop/src/lib/toast.ts: a message, or a failure with its
// reason, but no action (#312's Undo), which the hub has no use for.

// A failure (ADR-0166 §5) leads with a red dot and adds its `reason`, when
// it has one, in the soft colour after the message.
export interface ToastFailure {
  reason?: string;
}

export interface ToastOptions {
  failure?: ToastFailure;
}

// What the toast shows. A dismissed toast keeps its message, so the 250ms
// fade-out runs on unchanged content rather than a toast that jumps.
export interface ToastState {
  message: string;
  failure: ToastFailure | null;
  show: boolean;
}

export const NO_TOAST: ToastState = { message: "", failure: null, show: false };

export function presentToast(message: string, options?: ToastOptions): ToastState {
  return { message, failure: options?.failure ?? null, show: true };
}

type Emit = (message: string, options?: ToastOptions) => void;

let emit: Emit | null = null;

export function showToast(message: string, options?: ToastOptions): void {
  emit?.(message, options);
}

// A failure's toast: `Couldn't remove the key`, then its reason.
export function showFailureToast(message: string, reason?: string): void {
  emit?.(message, { failure: reason === undefined ? {} : { reason } });
}

// ToastHost's registration hook — not for general use.
export function registerToastEmitter(fn: Emit | null): void {
  emit = fn;
}
