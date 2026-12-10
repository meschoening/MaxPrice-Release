# Cost modes and pricing

MaxPrice gives every request a dollar figure. It is what the request would cost at API prices, Anthropic's for Claude Code and OpenAI's for Codex. On a subscription plan you don't pay that amount. It measures how much you use, in a unit that adds up across models.

## Cost modes

The cost mode decides where each request's cost comes from. Change it in Settings › Data › **Cost mode**.

| Mode          | What it does                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| **auto**      | The default. It uses the cost Claude Code recorded in its log when there is one, and otherwise prices the tokens. |
| **calculate** | It always prices the tokens at the current price snapshot, and ignores any recorded cost.                         |
| **display**   | It shows only the cost Claude Code recorded, so a request with none counts as $0.                                 |

Current versions of Claude Code record no cost in their logs, so on recent usage **auto** and **calculate** give the same figures, and **display** shows $0. Codex records no cost either, so **auto** and **calculate** always price its tokens, and **display** shows $0 for it.

The mode applies to every report. It shows only in Settings. Nothing else on screen says which mode is on. On the Headless client it is the [`cost-mode` setting](../../../cli/README.md#maxprice-settings-getsetunset).

## Where prices come from

MaxPrice prices tokens with a price snapshot, a table of each model's token prices, taken from LiteLLM's public list on GitHub. It fetches a new one:

- At startup, then once a day.
- When usage appears on a model the snapshot doesn't price yet.
- When you choose **Refresh prices** in Settings › Application › Pricing.

The snapshot holds each Provider's models apart, so a Claude model is priced only from Anthropic's prices and a Codex model only from OpenAI's. A fetched snapshot is kept for the next launch. Every release also includes a built-in snapshot, which MaxPrice uses until a fetch succeeds, or when LiteLLM can't be reached. A failed fetch changes nothing and is retried.

The Pricing section's status line says which snapshot is in use: **Live · fetched …** for a fetched one, or **Built-in snapshot · captured …** for the built-in one, each with how many Claude models it prices. On the Headless client, [`maxprice pricing refresh`](../../../cli/README.md#maxprice-pricing-refresh) fetches it.

MaxPrice prices every cache write at LiteLLM's one rate for cache writes, the 5-minute cache's. That includes writes to Claude's 1-hour cache, which Anthropic bills higher.

A Codex request is priced at its Service tier, the speed its thread asked for: Standard, Fast, Flex or Ultrafast. MaxPrice uses that model's own rate for the tier, or the model's default tier when Codex recorded none. A request whose input, cached input included, passes 272,000 tokens has all its tokens priced at the model's long-context rates, as OpenAI charges, where the snapshot lists them, and at its usual rates where it doesn't. Claude has no Service tier, and its prices stay flat.

## Unpriced models

A model the price snapshot doesn't include is unpriced. Its calculated cost is $0, so totals that include it have an amber **unpriced** chip, and its model badge has an **unpriced** mark. Under **auto** and **display**, a cost Claude Code recorded still counts. A Codex model is unpriced the same way, with one exception. `codex-auto-review`, Codex's auto-review model, costs $0 on purpose and has no **unpriced** mark, because OpenAI makes auto-review free with a ChatGPT sign-in and gives it no API price.

To fix it, choose **Refresh prices** in Settings › Application › Pricing. If the model is still unpriced, LiteLLM doesn't list it yet, and a later MaxPrice update brings its price.
