import { ANTHROPIC_PROVIDER, modelReportName, type Provider } from "@maxprice/shared";
import type { Style } from "./style";

// Model families as the reports print them: the text the Desktop's model
// badges name, and each family's colour on a terminal.

// Each family's colour follows its price rank (ADR-0157 §6): ChatGPT's take
// the colour of Claude's family at the same rank, Astra Fable's, Sol Opus's,
// Terra Sonnet's and Luna Haiku's. The name beside it tells the Provider.
const FAMILY_PAINT: Record<string, (s: Style) => (text: string) => string> = {
  fable: (s) => s.yellow,
  opus: (s) => s.magenta,
  sonnet: (s) => s.blue,
  haiku: (s) => s.green,
  astra: (s) => s.yellow,
  sol: (s) => s.magenta,
  terra: (s) => s.blue,
  luna: (s) => s.green,
};

// Every model is Claude's, as before Map 10.
const CLAUDE = (): Provider => ANTHROPIC_PROVIDER;

// A row's model families, as the Desktop's model badges list them: each
// family once, in first-seen order, lowercased. `providerOf` reads each
// model's Provider (a session's, or the request's `modelProvider` for a
// day): a Codex model in no family is named by its recorded name, a Claude
// one `unknown` (ADR-0157 §3).
export function modelFamilies(
  modelsUsed: readonly string[],
  providerOf: (model: string) => Provider = CLAUDE,
): string {
  return [
    ...new Set(modelsUsed.map((model) => modelReportName(model, providerOf(model)).toLowerCase())),
  ].join(" ");
}

// One lowercased family in its colour; anything else gray: `unknown`, and a
// Codex model named by its recorded name.
export function paintFamily(family: string, s: Style): string {
  return (Object.hasOwn(FAMILY_PAINT, family) ? FAMILY_PAINT[family]! : () => s.gray)(s)(family);
}

// `modelFamilies` text, each family in its colour.
export function paintModels(text: string, s: Style): string {
  return text
    .split(" ")
    .map((word) => paintFamily(word, s))
    .join(" ");
}
