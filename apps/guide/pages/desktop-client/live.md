# Live

Live is the page the Desktop client opens on. It shows what you have spent today, your [Usage limits](../concepts/usage-limits.md), a chart of your usage over time, and where the money went. It updates as Claude Code and Codex write their logs. On a Mac, a ChatGPT conversation that is still open in Codex or the ChatGPT app can be up to a minute behind.

![Live as it opens, on all accounts: Today at $6.40 with 5.1M tokens split by token type, Limits most used first, a row for each Membership: Account 7b2e4d6f, Ultra plan · Personal, at 64% of its weekly limit, Account 7b2e4d6f, Max plan · Northwind Labs, at 44% and Account 3c9a1e5f, Max plan · Northwind Labs, at 29%, and the chart for this week at $75.39, a running total by model](../../screenshots/landing-live.light.png "Live")

The page has four parts, in the same order at every window size: **Today**, **Limits**, the chart, and **Where it went**. In a narrow window they stand in one column. In a window of middling width Today and Limits sit side by side over the chart and the list. In a wide window the list stands in its own column beside the rest, with a list of models under it.

The top bar's [status](filters.md#the-status-and-connections) says where the usage comes from while all is well, **Live on this machine**, or **Live from 3 machines** with a [Hub](../concepts/hubs.md) and its [Fleet replica](../concepts/hubs.md#fleet-replica), and names a fault when there is one.

## Before there is any usage

Until Claude Code has written any usage, Live keeps its layout. Today reads **$0.00**. Limits reads what it can, since your limits can be read before you have used anything. Under the chart's title and controls, where its plot will be, are three steps:

![Live before any usage: Today at $0.00, Limits for Northwind Labs reading Not connected, and the chart's header at $0.00 over three steps: MaxPrice is watching ~/.claude/projects, Run a Claude Code session, and Connect an Account to see its limits](../../screenshots/first-run-empty.light.png "Live before any usage")

1. **MaxPrice is watching**, with the folders it reads, already done.
2. **Run a Claude Code session**. It shows up within a second or two.
3. **Connect an Account to see its limits**, in [Settings, under Accounts](settings.md#connecting-an-account).

If your logs are somewhere other than `~/.claude/projects` or `~/.config/claude/projects`, **Add a data path in Settings** opens [Settings › Data › Claude data paths](settings.md#claude-data-paths).

## Today

![The Today tile: $3.72 and 2.6M tokens, with a bar split by token type: Output 65K, Input 3K, Cache create 278K and Cache read 2.3M, and the Token types menu at its top right](../../screenshots/live-today.light.png "Today")

The tile shows today's cost since local midnight, in the timezone set in [Settings › Data](settings.md#timezone), with the day's tokens under it. The figure is the day's exact total, and the chart's **Today** span adds up to it to the cent.

Under them, a bar splits the day one way, with each part's figure beside its colour. The menu at the tile's top right names that way and lists the others.

| Choice                    | Splits                                                                            |
| ------------------------- | --------------------------------------------------------------------------------- |
| **Token types** (default) | the day's tokens: **Output**, **Input**, **Cache create** and **Cache read**      |
| **Accounts**              | the day's cost, a part per [Membership](../concepts/organizations.md#memberships) |
| **Machines**              | the day's cost, by machine                                                        |
| **Models**                | the day's cost, by model                                                          |
| **Providers**             | the day's cost, **Claude** and **ChatGPT**                                        |

**Providers** is offered while the Scope holds both Providers' Memberships and the top bar's Provider switch is on **All**. Its two parts are drawn in the Providers' own colours, orange for Claude and the text colour for ChatGPT, each named with its cost, and the two add up to the tile's figure to the cent.

![The Today tile on Providers: $7.27 and 6.1M tokens, an orange part for Claude at $6.40 and a dark one for ChatGPT at $0.87](../../screenshots/live-today-providers.light.png "Today, by Provider")

A choice with only one part is not offered: **Accounts** shows only with two or more [Memberships](../concepts/organizations.md#memberships) in the [Scope](filters.md#the-scope) at work today, and **Machines** only with a [Hub](../concepts/hubs.md#the-machine-filter-and-grouping-by-machine) and two or more machines at work today. When the one you chose is no longer offered, the tile shows **Token types**. MaxPrice remembers your choice on this computer.

Up to four parts are named. Past four, the three largest are named and the rest fold into one part, as **2 more**. Parts run from the largest down. A cost split's figures are rounded so that they always add up to the tile's figure to the cent, which can put a part a cent away from its own rounded cost.

![The Today tile under all accounts: $6.40 and 5.1M tokens, a part per Membership: Northwind Labs · Account 7b2e4d6f $3.71, Northwind Labs · Account 3c9a1e5f $1.44 and Personal · Account 7b2e4d6f $1.25](../../screenshots/live-today-accounts.light.png "Today, by Membership")

Each part names its Organization, and its Account too while the Scope's Memberships span two or more Accounts, as **Northwind Labs · Account 7b2e4d6f**. Usage whose Account MaxPrice can't tell gets a part of its own, as **Northwind Labs · Account not known**. Hover a part for its exact figure, unrounded.

## Limits

Limits shows your [Usage limits](../concepts/usage-limits.md) as claude.ai reports them, each [Membership](../concepts/organizations.md#memberships)'s own. Limits are never added up across Memberships. Each limit is a meter that turns amber at 75% and red at 90%, with its percent beside it:

- **5-hour** is the share of your plan's 5-hour limit used.
- **Weekly** is the share of your weekly limit.
- **Weekly · Fable**, or another model, is the share of that model's own limit, where the plan limits the model on its own.

A ChatGPT Membership's limits are named by their length, as **5-hour** and **Weekly**. A plan shows only the limits it has. Live shows the plan's own limits alone: a limit ChatGPT keeps for one model or one feature, and the credit limit a workspace sets, are not shown and don't count toward the order.

### One Membership

![Limits for one Membership, Northwind Labs, Max plan beside its heading: 5-hour at 41% on a track from 12:00 PM to Resets 5:00 PM, in 2h 20m, marked by the hour, and Weekly at 44% on a track from Fri 10:00 AM to Resets Fri 10:00 AM, in 1d 19h, marked by the day, each with a tick for the clock](../../screenshots/live-limits.light.png "Limits, one Membership")

While the Scope holds one Membership, as it does on an install tracking one Account in one Organization, Limits names its Organization and its plan beside its heading, as **Max plan** or **Ultra plan**. It draws each limit as its stretch of time: its name over its percent, and a track that runs from when its window opened, named at the left end, to when it resets, at the right, as **Resets 6:40 PM, in 2h 20m**.

- The fill is the share of the limit used. Its end is not a time. The track's ends and its tick are.
- The upright tick is the clock, so you can tell a limit filling faster than its window from one keeping pace.
- The small marks under the track count its hours, its days for a weekly limit, or its weeks for a longer one.

A 5-hour window names times alone, and a weekly one its weekday too, as **Thu 6:00 PM**. A longer one, as ChatGPT's 30-day limit, names its month and day, as **Dec 19**. All follow your [Time format](settings.md#time-format) and [Timezone](settings.md#timezone). A plan with a single limit draws it larger. A limit with no window open, as between two 5-hour windows, reads **—** over an empty track and **No window open**. A plan with no 5-hour limit, as some Ultra plans are, has no 5-hour row and reads **This plan has no 5-hour limit.**

With one Account tracked, Limits stays on one Membership under every choice of [Organizations](filters.md#one-account-in-several-organizations) in Filters, all of them included. It describes the Scope's Organization, or Home's when the Scope spans two or more, by the rule in [whose limits a page shows](../concepts/organizations.md#whose-limits-a-page-shows).

### Several Memberships

With two or more Accounts tracked, while the Scope holds two or more Memberships, as it does by default under **All accounts**, Limits lists them **Most used first**, one row each:

![Limits under all accounts, most used first, each led by its Account: Account 7b2e4d6f, Ultra plan · Personal, at 64% of its weekly limit, resets in 1d 19h, opened to its Weekly and Weekly · Fable meters and This plan has no 5-hour limit, then Account 7b2e4d6f and Account 3c9a1e5f, each Max plan · Northwind Labs, at 44% and 29%](../../screenshots/live-limits-rows.light.png "Limits, a row per Membership")

A row leads with the Account: its label, else its email, else **Account 7b2e4d6f**, the start of its id. Its plan comes next, as **Max plan**, then its most used limit: a meter, its percent, which limit it is, as **5-hour**, and when it resets, as **resets in 2h 20m**.

- **An Organization you renamed** has its name after the plan, as **Max plan · Northwind Labs**. Where MaxPrice doesn't know the plan, the Organization's label stands in its place.
- **In a narrow window** the row leaves the Organization's name out and gives the time alone, as **2h 20m**. Long names end in an ellipsis. Hover one to read it whole.
- **Two rows with the same Account and plan** always show what tells them apart: the Organization's name, or the start of its id if you never renamed it.

Click a row to open it in place. It then shows its Account, plan and renamed Organization in full, every limit with its own meter, percent and reset, the mark for how far through each window the clock is, and **This plan has no 5-hour limit.** where that is so. Click it again to close it.

While both Providers' Memberships show, each row leads with its Provider's mark, **C** for Claude and **G** for ChatGPT, and the two rank in one list by the same rule. Limits are never added up across Providers either.

![Limits under all accounts with both Providers, most used first, each row led by its mark, then its Account and plan: Account 7b2e4d6f, Ultra plan · Personal, at 64% of its weekly limit; alex@example.invalid, Pro plan, at 57% of its weekly limit, opened to its 5-hour and Weekly meters; Account 7b2e4d6f, Max plan · Northwind Labs, at 44%; Account user-4Bl, Plus plan, at 33% weekly, with read 2h ago under its reset; then Show 2 more, none above 48%, and Credits with Business plan · alex@example.invalid at 1,250](../../screenshots/live-limits-chatgpt.light.png "Limits, both Providers")

Four rows show. With five or more Memberships a link under them names the rest, as **Show 2 more, none above 22%**, or **Show 3 more, 1 at 90% or more** when some are close to a limit, and lists them in place. **Show fewer** goes back to four.

![Limits with six Memberships: four rows, from Account 9d4f2b6a, Max plan · Fabrikam Research, at 91% of its 5-hour limit, its meter red, to Account 3c9a1e5f, Max plan · Northwind Labs, at 29%, then Show 2 more, none above 22%](../../screenshots/live-limits-more.light.png "Limits, six Memberships")

### When a limit can't be read

MaxPrice can read a limit once you connect a [session key](../concepts/usage-limits.md#the-claudeai-session-key) in [Settings › Claude](settings.md#connecting-an-account), or while you are joined to a Hub that has one. Otherwise a Membership's row reads, in words where its limit and reset would be:

- **Key expired**. Its Account's session key expired. The row keeps its last reading, greyed. Opened, it says when that reading was taken and offers **Reconnect**, which opens that Account's Connect in [Settings › Claude](settings.md#connecting-an-account).
- **Not connected**. No session key reads this Account. Opened, the row offers **Connect**, which opens that Account's Connect.
- **Not readable right now**. There is a key, but claude.ai gave no reading.
- **No usage limits reported**. The Organization has no limit MaxPrice can read.

With no Account to read at all, Limits reads **No Account is connected.**, with **Connect**, which opens Settings.

### ChatGPT's limits

Live shows ChatGPT's limits once you [track ChatGPT](settings.md#tracking-a-provider). MaxPrice reads them from Codex's logs, and every 5 minutes from Codex itself while a Codex home on this machine is signed in. A ChatGPT reading is never greyed, since it was true when it was read. Once a reading is older than 15 minutes, its row says how old it is, in a small line under its reset, as **read 40m ago**. With one Membership the age follows the reset.

- A limit whose reset has passed with nothing read since reads **—** on an empty bar, as **Weekly reset 2h ago**. Opened, the row adds **no reading since**. The next Codex session on any machine brings a new reading.
- While Codex is signed in to a workspace's Account but none of that Account's Codex homes has the workspace selected, the workspace keeps its last reading and adds [**not readable now**](../concepts/usage-limits.md#chatgpts-limits) under its reset. Opened, its row says how old the reading is. With a Hub, the Codex homes on every machine connected to it now count.
- When Codex is signed out on this machine, or there is no Codex to read with, or it is too old, the row still shows its last reading and says nothing of the fault. What happened and **Open Settings** show under the tracks with one Membership, and in the opened row with several. The top bar's status names the fault, as **Codex signed out**. Run `codex login` in a terminal to sign Codex back in.
- On a Mac, when Codex has waited 30 seconds or more on [the macOS keychain prompt](../concepts/usage-limits.md#the-macos-keychain-prompt), the row stays as it was too. The same place says Codex has not answered and why, and the top bar's status reads **Codex has not answered**. Choose **Always Allow** on the prompt, or set [**Codex**](settings.md#codex) in Settings › Data to the Codex you signed in with.

### Credits

ChatGPT workspaces that hold credits are listed under the rows, under **Credits**, a line each with its mark, its name and its balance in whole credits, or **Unlimited**. A workspace that has credits and no limit is listed there alone, not as a row. With one Membership, the same list sits under its limits. A workspace whose reading holds none of the plan's own limits is listed under **Credits** while it has credits, and otherwise reads **No usage limits reported**.

## The chart

![The chart for this week: $75.39, every control beside it, a running total by model, and the legend reading Opus $43.82, Sonnet $30.22, Haiku $1.34 and Last week $69.49](../../screenshots/live-chart-by-model.light.png "The chart, grouped by model")

The chart's title names its span, as **This week**, over the span's total. Every control is in view beside them:

| Control                   | What it does                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| **15m** to **30d**        | The span: how much time the chart covers, and the list under it with it. See [Spans](#spans). |
| **Cost** / **Tokens**     | What the chart measures.                                                                      |
| **Cumulative** / **Bars** | A running total through the span, the default; or one bar per period.                         |
| **by model**              | Which series the chart is split into. See [Grouping](#grouping).                              |

While the span is **Week**, a line under its total says when the week began, as **Sun Nov 29 → now**. What a week is follows [Settings › Data › Week](settings.md#week), the last 7 days by default. With the week set to start at your limit reset, the line adds **Weekly reset not read yet, so this is the last 7 days** until claude.ai has reported a reset time. Where the Organization whose limits Live shows has no weekly limit, or its limits can't be read with your key, it reads **last 7 days** instead, since there is no reset to wait for.

Hover the chart for each series' figure at that moment, and their total, in a tooltip.

### The legend

Each entry in the legend under the chart shows its series' figure for the whole span and, while you hover the chart, its figure at that moment: the running total so far on **Cumulative**, or that bar's on **Bars**. Click an entry to mute that series. It leaves the chart until you click it again. Muting changes only this chart, never Today, the other pages or the filters.

The dashed entry, named after the span, as **Last week**, **Yesterday** or **Previous hour**, compares with the period before and shows that period's total. Click it to turn the comparison off or on. On **Bars** it draws a dashed cap on each bar at the previous period's figure:

![The chart as bars, one a day for this week, each split by model, with a dashed cap at last week's figure for that day, and Last week $76.68 in the legend](../../screenshots/live-chart-bars.light.png "The chart as bars, with last week's caps")

On **Cumulative** it draws a dashed line beside a single line. Split into several lines, the chart draws no comparison line, and the entry's figure is the comparison.

**Log scale**, at the legend's end, draws the y-axis in powers of ten, so a small model stays legible beside a large one. It draws lines, and needs the chart grouped by model or by token type.

### Spans

| Span      | Covers                                       | One bar per |
| --------- | -------------------------------------------- | ----------- |
| **15m**   | the last 15 minutes                          | minute      |
| **1h**    | the last hour                                | minute      |
| **Today** | since local midnight                         | hour        |
| **Week**  | this week, as Settings › Data › Week sets it | day         |
| **30d**   | the last 30 days                             | day         |

**Cumulative** works in 15-minute steps on **Week** and **30d**, and in steps of a minute or two on the shorter spans. A chart left on **Trend** by an earlier version opens on **Cumulative**, and one left on the **Block** span opens on **Today**.

### Grouping

The **by model** menu groups the chart **by machine**, **by provider**, **by model**, **by project** or **by token type**, or by two or more at once, as **by model + token type**. Whatever order you pick them in, the first of them in the menu's order sets each series' colour and the next its shade. Clear every choice for a single series. **by project** shows the five most expensive projects, or three beside another choice, and puts the rest under **Other**. **by machine** is there only with a Hub and the Fleet replica. The [Hubs page](../concepts/hubs.md#the-machine-filter-and-grouping-by-machine) shows it.

**by provider** is there while the Scope holds both Providers' Memberships and the Provider switch is on **All**, as the Today tile's **Providers** is. Otherwise the chart draws as if the choice were cleared, and the choice comes back with both Providers. It splits the chart into **Claude**, in orange, and **ChatGPT**, in the text colour, and their figures in the legend add up to the chart's to the cent. With **by model** too, each Provider's models are shades of its colour. A model in no family is counted under Claude when its name starts with `claude`, and under ChatGPT otherwise.

## Where it went

![Where it went this week, on Sessions: five sessions, four in northwind-api and one in northwind-web, from $2.13 to $1.72, each with its id, a bar coloured by its models and the day it was last active](../../screenshots/live-lists.light.png "Where it went")

**Where it went** lists what cost the most in the chart's [span](#spans), counted in whole days: **today** for **15m**, **1h** and **Today**, **this week** for **Week**, and **in the last 30 days** for **30d**. Its title names the period. It has three tabs:

- **Sessions** lists each session's project, its id, and the day it was last active. Click one to open its [Session detail](projects.md#session-detail).
- **Projects** lists each [project](../concepts/projects.md), its folder, and how many sessions it had in the period.
- **Models** lists each model's cost and its share of the period.

Each row's bar is as long as its share of the top row's cost and coloured by the models it used. While the Scope holds both Providers' Memberships, a session leads with its Provider's mark, a project with the mark of each Provider that worked in it, and a model with its Provider's. With the Provider switch on one Provider the marks go. Five rows show. In a wide window nine do, and **Models** leaves the tabs for a list of its own under the first. **All projects** opens [Projects](projects.md), where each project lists [its sessions](projects.md#a-projects-sessions). MaxPrice remembers the tab you chose on this computer.

![Where it went this week, on Projects: northwind-api at D:\code\northwind-api led by both marks, C and G, at $20.81 over 26 sessions, then four projects Claude alone worked in, each led by C, from $10.53 to $9.91](../../screenshots/live-lists-providers.light.png "Where it went, both Providers")

## Reading the logs again

The top bar's status opens [Connections](filters.md#the-status-and-connections), which says when new usage last arrived and holds **Refresh**. **Refresh**, or **Shift+R** anywhere outside a text field, reads every log again now, and then says **Refreshed · +N** with the number of new requests it found, or **Up to date**.

Connections also lists anything that needs attention:

- Claude's limits, when the session key needs replacing.
- ChatGPT's limits while ChatGPT is tracked, as **Signed in through Codex** with when it was last read, or **Codex signed out**.
- The Hub, when it can't be reached.
- **Engine**, **catching up**, while a burst of usage is being read.
- **File watcher**, **stalled, refresh to catch up**, if MaxPrice stopped seeing new usage, which may not appear until you read the logs again.

The status in the top bar names the worst of them.

## The filters

[Filters](filters.md) narrows Live, but not every part of it in the same way. Today keeps to today. The chart and the list follow the chart's span. Limits shows what claude.ai reports, which no filter narrows. [Filters and the Scope](filters.md#which-filter-applies-where) has the whole table.
