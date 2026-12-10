import { Check, Minus } from "lucide-react";

// The marks of a menu's options (ADR-0166 §4; the recipe is Glass's `.opt`).
//
// One choice: the chosen option wears the selected fill (its `aria-selected`)
// and `OptTick` after its label. Several choices: every option leads with
// `OptBox`, a square box Glass fills and ticks while the option carries
// `.checked`. Actions carry no mark. A box `mixed` (some of an option's own
// choices taken, as an Account with some of its Memberships) draws a dash in
// place of the tick; its option carries `.half`, which Glass fills like
// `.checked`.

export function OptTick({ on }: { on: boolean }): React.ReactElement | null {
  return on ? <Check className="tick" strokeWidth={2.5} aria-hidden /> : null;
}

export function OptBox({ mixed = false }: { mixed?: boolean }): React.ReactElement {
  return (
    <span className="box" aria-hidden>
      {mixed ? <Minus strokeWidth={3.5} /> : <Check strokeWidth={3.5} />}
    </span>
  );
}
