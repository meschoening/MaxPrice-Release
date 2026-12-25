import { useState, useSyncExternalStore } from "react";

// Round coherence (ADR-0176): a round's refetches (`lib/live-stream.ts`, ADR-0058)
// settle one by one, so two surfaces fed by different queries — the Today
// tile's `/api/daily` and the chart's `/api/intraday` — would each change when
// its own answer lands. A surface wrapped in `useRoundHeld` keeps the value it
// last showed while a round is in flight and takes the newest one when that
// round settles, in the same render as every other held surface.

// There is no timeout: a round that never settles already stops every later
// round (ADR-0058), and a new key or a first load passes through regardless;
// what such a round did fetch waits with it.

export type RoundHoldState = {
  // Whether a round is in flight now.
  holding: boolean;
  // Bumped each time a round settles.
  epoch: number;
};

let state: RoundHoldState = { holding: false, epoch: 0 };
const listeners = new Set<() => void>();

function emit(next: RoundHoldState): void {
  state = next;
  for (const l of listeners) l();
}

/**
 * A round starts: held surfaces keep what they show until it settles. The
 * completion gate runs one round at a time, and drops a round orphaned by
 * teardown before its settle, so a settle always ends the round in flight.
 */
export function beginRoundHold(): void {
  emit({ holding: true, epoch: state.epoch });
}

/** The round in flight settled: every held surface takes its newest value now. */
export function settleRoundHold(): void {
  emit({ holding: false, epoch: state.epoch + 1 });
}

/** Teardown: drop any hold, so a stream torn down mid-round never freezes a surface. */
export function resetRoundHold(): void {
  if (state.holding) settleRoundHold();
}

export function getRoundHoldState(): RoundHoldState {
  return state;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// The take a held surface shows: its value, the key it answered, whether it
// had anything to show (`hasValue`), and the round epoch it was taken in.
export type Held<T> = { value: T; key: string; hasValue: boolean; epoch: number };

/**
 * What a held surface shows next. The new value passes straight through when
 * no round is in flight, when a round has settled since the last take, when
 * the surface now answers a different `key` (the user changed what it asks),
 * or when the last take had nothing to show (a first load). A take equal to
 * the last one is the last one, so the hook's state settles.
 */
export function nextHeld<T>(
  prev: Held<T> | null,
  value: T,
  key: string,
  hasValue: boolean,
  round: RoundHoldState,
): Held<T> {
  const passes =
    prev === null ||
    !round.holding ||
    round.epoch !== prev.epoch ||
    key !== prev.key ||
    !prev.hasValue;
  if (!passes) return prev;
  if (
    prev !== null &&
    prev.value === value &&
    prev.key === key &&
    prev.hasValue === hasValue &&
    prev.epoch === round.epoch
  ) {
    return prev;
  }
  return { value, key, hasValue, epoch: round.epoch };
}

/**
 * `value` held to round boundaries (see the top of this file). `key` names
 * what the value answers, its query inputs; `hasValue` is false
 * while it has nothing to show yet.
 */
export function useRoundHeld<T>(value: T, key: string, hasValue: boolean): T {
  const round = useSyncExternalStore(subscribe, getRoundHoldState);
  // The last take is state, updated during render as React's "storing
  // information from previous renders" pattern does, so a render React
  // discards never moves it.
  const [held, setHeld] = useState<Held<T> | null>(null);
  const next = nextHeld(held, value, key, hasValue, round);
  if (next !== held) setHeld(next);
  return next.value;
}
