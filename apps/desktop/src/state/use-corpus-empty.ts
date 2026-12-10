import { corpusIsEmpty } from "@maxprice/shared";
import { useLiveStatus } from "./use-live-status";

// useCorpusEmpty — the single source of truth for the first-launch empty-state
// signal (Task 6.5): `corpusIsEmpty` (packages/shared/src/corpus-empty.ts,
// ADR-0047) over the live status's `ready` + `hasData`, never `hasData` alone.
// Live shows its first-run steps when it is true, and Projects' table says so
// in its empty line; neither swaps itself for a card (ADR-0166 §9).
export function useCorpusEmpty(): boolean {
  return useLiveStatus((s) => corpusIsEmpty(s.ready, s.hasData));
}
