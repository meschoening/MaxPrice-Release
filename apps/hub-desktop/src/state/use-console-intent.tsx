import { createContext, useContext, useEffect, useRef, useState } from "react";

// What a Needs attention button asks of the card that owns the fix
// (ADR-0163 §3): open that card's form, scrolled into view. The form itself
// stays where it always lived, so the console has one key paste and one
// password field, whichever button opened them.
//
// - `key`: an Account's key paste, by its row key (`accountUuid`, or `legacy`
//   for the unmoved legacy key), on the Accounts card or the Claude account
//   card.
// - `add-key`: the first key, for a Hub that knows no Account yet.
// - `password`: the Access card's password field.
export type ConsoleIntent =
  | { kind: "key"; account: string }
  | { kind: "add-key" }
  | { kind: "password" };

type Pending = { intent: ConsoleIntent; seq: number };

const IntentContext = createContext<{
  pending: Pending | null;
  request: (intent: ConsoleIntent) => void;
  done: (seq: number) => void;
}>({ pending: null, request: () => {}, done: () => {} });

export function ConsoleIntentProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const [pending, setPending] = useState<Pending | null>(null);
  const value = {
    pending,
    // A sequence number, so a card consumes only the request it saw, never
    // one a later button press put in its place.
    request: (intent: ConsoleIntent) => setPending((p) => ({ intent, seq: (p?.seq ?? 0) + 1 })),
    done: (seq: number) => setPending((p) => (p?.seq === seq ? null : p)),
  };
  return <IntentContext.Provider value={value}>{children}</IntentContext.Provider>;
}

// Ask the card that owns a fix to open it.
export function useRequestIntent(): (intent: ConsoleIntent) => void {
  return useContext(IntentContext).request;
}

// A card's side: when a pending intent is one `accept` takes, run it and
// consume it; then, once the form it opened has mounted, bring that form into
// view and put the cursor in its field. `accept` returns false for an intent
// the card does not own, which stays pending for the card that does.
export function useConsoleIntent<T extends HTMLElement>(
  accept: (intent: ConsoleIntent) => boolean,
): React.RefObject<T | null> {
  const { pending, done } = useContext(IntentContext);
  const ref = useRef<T | null>(null);
  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  // Counts the intents taken, so the reveal below runs in the commit that
  // mounts the form `accept` opened, not before it.
  const [taken, setTaken] = useState(0);
  useEffect(() => {
    if (pending === null || !acceptRef.current(pending.intent)) return;
    done(pending.seq);
    setTaken((n) => n + 1);
  }, [pending, done]);
  useEffect(() => {
    if (taken === 0) return;
    const card = ref.current;
    const form = card?.querySelector<HTMLElement>(".flow") ?? card;
    form?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    form?.querySelector("input")?.focus({ preventScroll: true });
  }, [taken]);
  return ref;
}
