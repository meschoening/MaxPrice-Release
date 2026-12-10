import { PROVIDER_NAMES, type Provider } from "@maxprice/shared";

// A Provider mark (ADR-0162 §3): a letter in a small box, an orange C for
// Claude and a G in the text colour for ChatGPT. Glass draws it; the
// Provider's name is its accessible name.
const LETTER: Readonly<Record<Provider, string>> = { anthropic: "C", openai: "G" };
const CLASS: Readonly<Record<Provider, string>> = { anthropic: "claude", openai: "chatgpt" };

export function ProviderMark({ provider }: { provider: Provider }): React.ReactElement {
  return (
    <i
      className={`provider-mark ${CLASS[provider]}`}
      role="img"
      aria-label={PROVIDER_NAMES[provider]}
    >
      {LETTER[provider]}
    </i>
  );
}
