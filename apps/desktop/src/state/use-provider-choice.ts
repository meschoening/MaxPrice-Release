import { create } from "zustand";
import type { ProviderChoice } from "@/lib/provider-scope-view";

// The Provider switch's choice (ADR-0162 §3, ADR-0168 §6): which Provider's
// share of the Scope every report reads. Session state, never persisted; it
// shows only on an install whose tracked Accounts span two Providers, and
// reads All elsewhere (`effectiveProviderChoice`). Its own module so the
// Scope's hook (`useScope`) reads it without importing the Accounts filter.
export const useProviderChoice = create<{
  provider: ProviderChoice;
  setProvider: (p: ProviderChoice) => void;
}>((set) => ({ provider: "all", setProvider: (provider) => set({ provider }) }));
