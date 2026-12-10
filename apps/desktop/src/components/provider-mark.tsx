import type { Provider } from "@maxprice/shared";

// A Provider's mark (ADR-0162 §3): Claude's orange C, ChatGPT's G in the text
// colour, drawn by Glass's one `.provider-mark` recipe, which the hub tray app
// and the User guide share. Its own module so a row anywhere can lead with one
// (#801, ADR-0168 §6) without importing the top bar.
export function ProviderMark({ provider }: { provider: Provider }): React.ReactElement {
  return (
    <i className={`provider-mark ${provider === "anthropic" ? "claude" : "chatgpt"}`} aria-hidden>
      {provider === "anthropic" ? "C" : "G"}
    </i>
  );
}
