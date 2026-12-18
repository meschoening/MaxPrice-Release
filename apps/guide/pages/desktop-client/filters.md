# Filters and the Scope

**Filters**, in the top bar, narrows the reports to some projects, to some models and, with a Hub, to some machines. The [Scope](#the-scope) chooses whose usage they count. It is a set of [Memberships](../concepts/organizations.md#memberships), each one [Account](../concepts/organizations.md#accounts)'s place in one [Organization](../concepts/organizations.md). Both stay as you set them across pages and restarts.

![The top bar: MaxPrice, the Live, Projects and Settings pages, the status Live on this machine, then Filters, Find anything and the Appearance button](../../screenshots/top-bar.light.png "The top bar")

## The top bar

From the left, the bar holds MaxPrice, the pages **Live**, **Projects** and **Settings**, and the [status](#the-status-and-connections). Projects stays chosen while a session is open. At the right it holds:

- A chip for each filter in use, in a wide window.
- The **Provider** switch, once your Tracked accounts span two Providers.
- **Filters**.
- **Find anything**, which opens [Find](overview.md#find).
- **Appearance**, which opens [Settings › Appearance](settings.md#appearance).

![The top bar while ChatGPT is tracked: the status reading Codex signed out, then the Provider switch on All, with Claude and ChatGPT beside it, each with its mark, Filters, Find anything and Appearance](../../screenshots/top-bar-providers.light.png "The top bar, both Providers")

In a narrow window the bar keeps every control and drops their words. The status keeps its dot, and Filters, Find and the Provider switch keep their icons and marks.

There is no Date range in Filters. Each page keeps its own time. Live's lists follow the chart's span, and Projects has its own [Date range](projects.md#the-date-range).

## Filters

**Filters** opens one panel with every filter side by side: **Accounts**, **Projects**, **Models** and **Machines**. Accounts shows only when [the Scope](#the-scope) leaves a choice to make. In a window narrower than about 1100 pixels the panel shows two columns and scrolls.

![Filters, open: the Accounts column with Account 7b2e4d6f under Selected · 1 and Account 3c9a1e5f under Others, then Projects, Models and Machines, each with what it costs](../../screenshots/filters-panel.light.png "Filters")

Tick one or more rows in a column to narrow every report to them. With none ticked, or every one, the column reads **All** at its head. With one ticked it reads that one's name, and with more, how many. **Clear all**, at the panel's top, clears every filter.

- **Projects** lists the [Projects](../concepts/projects.md) with usage in the page's period, the costliest first, with a search box. A project's [Worktrees](../concepts/projects.md#worktrees) and its [checkouts on other machines](../concepts/projects.md#repo-identity) come with it.
- **Models** lists the model families: Fable, Opus, Sonnet and Haiku, and while ChatGPT is tracked Astra, Sol, Terra and Luna too, each then led by its Provider's mark.
- **Machines** shows only with a [Hub](../concepts/hubs.md) and its [Fleet replica](../concepts/hubs.md#fleet-replica). It lists every machine in the fleet, with yours marked **this machine**.

The costs in the panel follow the page behind it, as the line at its top says. On Live that is the period its lists show: today, this week or the last 30 days, by the chart's span. On Projects it is the Date range, and elsewhere this week.

With the panel closed, the **Filters** button counts the filters in use. A filter is in use while it leaves something out, so with none in use, as when MaxPrice opens, every report shows everything, and **All accounts** counts as none. In a window wider than about 1500 pixels each one also shows as a chip beside it, as **Models Opus**, with **×** to clear it, which for Accounts counts every Account again.

**Open in Live** on a project in [Projects](projects.md) sets the Projects filter to that project alone.

## The status and Connections

Beside the pages, a dot and a few words say how MaxPrice's connections are. While all is well they read **Live on this machine**, or **Live from 3 machines** with a [Hub](../concepts/hubs.md) and its [Fleet replica](../concepts/hubs.md#fleet-replica). Otherwise they name the worst fault:

- **Reconnecting** or **Offline**, when the window has lost the engine that reads the logs.
- **Claude session expired** or **Claude limits unreadable**.
- **Codex has not answered**, **Codex signed out**, **No Codex to read limits with**, **Codex is too old to read limits** or **No Codex home found**, when Codex can't read ChatGPT's limits.
- **Hub offline**, **Hub version mismatch**, **Hub password rejected** or **Hub has no Claude key**.
- **Catching up**, while a burst of usage is being read.
- **Watcher stalled**.

While the Fleet replica first copies the Hub's history the status reads **Syncing fleet history, 40%**.

![Connections: This machine streaming, Claude limits read 2m ago, the Hub with 3 machines, and Refresh](../../screenshots/connections.light.png "Connections")

Click the status for **Connections**, which has a row for each of:

- This machine's stream.
- Claude's limits, with how long ago they were read, or **not connected** with no session key.
- ChatGPT's limits, while ChatGPT is tracked: **signed in through Codex** with how long ago they were read, **known from Codex's logs**, or what stops Codex reading them, which opens [Settings](settings.md#accounts).
- The Hub, with a Hub.
- Each warning.

Under the rows, Connections says when new usage last arrived and holds **Refresh**, which reads every log again now. **Shift+R** does the same anywhere outside a text field. While a refresh runs, a mark beside the status, with its words where the window is wide enough, and the line in Connections read **Refreshing…**, then **Refreshed · +N** with the number of new requests it found, or **Up to date**. A refresh by Shift+R shows that way too, and the status keeps naming any fault. **session expired, reconnect in Settings** opens [Settings](settings.md#accounts), where you reconnect it under **Claude**.

## The Scope

The Scope is the set of Memberships every report, tile and the [Popout](tray.md) count. It starts on everything: **All accounts**, every tracked Membership, with the usage whose Account isn't known. Cost and tokens add up across every Membership in the Scope. Usage limits never do. Each Membership has its own, so with two or more Accounts tracked [Live](live.md#several-memberships) shows one row per Membership.

How you choose it depends on what this machine tracks:

| This machine tracks                      | You choose the Scope with                                                     |
| ---------------------------------------- | ----------------------------------------------------------------------------- |
| Two or more Accounts                     | The [Accounts column](#the-account-filter) in Filters                         |
| One Account in two or more Organizations | The [Accounts column](#one-account-in-several-organizations), by Organization |
| One Account in one Organization          | Nothing. The Scope is that one Membership, and Filters has no Accounts column |

### The Account filter

While two or more [Tracked accounts](../concepts/organizations.md#accounts) are on this machine, Filters opens with an **Accounts** column. Its head reads what the Scope holds, as **All**, an Account's label, or **Northwind Labs · Account 7b2e4d6f** for one Membership. The line at its foot counts the boxes it ticks, **Account not known** included, as **2 of 4 Memberships · 1 of 2 Accounts**.

Each row is a tracked Account: a box to tick, its label, its email when MaxPrice knows it, how much of its limits it has used, and its cost in the page's period under the other filters. Its use is its most used Membership's most used limit window. **no limits read** means none of its Memberships has a limit MaxPrice can read. The figure turns amber from 75%, and from 90% a red dot marks it.

- **Tick an Account** to add all its Memberships to the Scope, or untick it to take them out. The chevron at its right, with a count such as **2/2** when it has several, opens its Memberships, one row per Organization, Home marked **⌂ Home**, each with its own box.
- **only**, on any row, makes the Scope that Account or that Membership alone.
- **Selected · N**, at the top, holds the Accounts the Scope includes. **Clear** beside it returns to every Account. The Scope then holds every tracked Membership, the menu heads its list **All accounts**, and the Selected section goes.
- **Others** lists the rest. **Most used** ranks them with the highest use first, and **Most free** with the most room left first. Accounts with no limits read come last.
- **Search and the fold.** With more than six Accounts, a search box finds an Account by its label or email, or by one of its Organizations, which opens that Account's matching Memberships. The list then shows the top five and folds the rest under one line, as **4 more · none above 32% used**, or under **Most free** as **4 more · none more than 68% free**. The line adds **· 2 with no limits read** when some have none. Click it to show them all, and **Show the top 5** to fold them again.
- **Pending accounts.** An [Account](../concepts/organizations.md#accounts) MaxPrice knows only by an email has an **@** in place of its letter and reads **Known by email only**. It is ticked and counted like any other.
- **Account not known.** When the page's period holds usage whose Account MaxPrice can't tell, or the Scope counts such usage, a last row, **Account not known**, holds it, with one Membership per Organization, at **$0.00** where the period has none. **All accounts**, the default, ticks every Organization's, so nothing counts without a ticked box. Tick it to count that usage too. An Account you tick never includes it, so ticking every row is exactly **All accounts**.

The footer counts the Accounts MaxPrice has seen but doesn't track, which the column leaves out, or reads **Every Account seen is tracked.** **Manage Accounts ›** opens [Settings](settings.md#accounts), where you track them under **Claude**.

The column's costs follow the page's period and the other filters, never the Scope, so you can see what an Account would add before you tick it.

Once your Tracked accounts span two Providers, as when you track ChatGPT beside Claude, the column lists each Provider's Accounts under its mark and name, **Claude** with an orange **C** and **ChatGPT** with a **G**. The top bar then shows the **Provider** switch: **All**, **Claude** or **ChatGPT**. Choosing one Provider narrows every report to that Provider's share of the Scope. The column then lists that Provider's Accounts alone, Limits lists its Memberships alone, and rows lose their marks. **All** puts both back. The switch is not remembered, and the app opens on **All**.

![Filters with both Providers tracked, as it opens on All accounts: the Accounts column with every box ticked, Account 7b2e4d6f and Account 3c9a1e5f under Claude, alex@example.invalid and Account user-4Bl under ChatGPT, and Account not known, then Projects, Models with Claude's four families and ChatGPT's Astra, Sol, Terra and Luna, each led by its mark, and Machines](../../screenshots/filters-providers.light.png "Filters, both Providers")

### One Account in several Organizations

While one Account is tracked and it is in two or more [Organizations](../concepts/organizations.md), the Accounts column lists that Account with its Organizations under it, and chooses the Scope by Organization. It starts with every Organization ticked, [Home](../concepts/organizations.md#home) marked **⌂ Home**.

- **Tick an Organization**, or choose **only** on it, and every report, its cost, its tokens and its limits, is about the Organizations ticked.
- **Every Organization ticked** is all of them. Cost and tokens add up across every Tracked organization, while [Usage limits](../concepts/usage-limits.md) stay Home's. [Whose limits a page shows](../concepts/organizations.md#whose-limits-a-page-shows) explains the split.
- The last ticked Organization stays ticked, since the Scope always holds one.

Once you track a second Account the column lists Accounts instead, as above.

### A saved selection not applied

If you go back to one Account after choosing Accounts or Memberships in the Account filter, MaxPrice keeps that choice but counts everything until you track a second Account again, since nothing on screen could show or undo it. Filters says so at its top. Choosing an Organization in the column replaces the kept choice.

### Where the Scope shows

The Scope applies to every page at once, and to the Popout the next time it opens. Whenever it holds more than one Membership:

- While it spans two or more Organizations, Projects gains an **Organizations** column.
- With two or more Accounts tracked, Live's Today tile can split the day by Account or by Organization, and [Limits](live.md#several-memberships) shows a row per Membership, most used first. The Popout shows the most used one's limit with a row for each of the next three, and the [tray icon](tray.md#the-figure-with-several-memberships) the most used one's limit. With one Account, Live's Today and Limits, the Popout and the tray icon's figure stay as they are.
- On Windows, the tray icon's [tooltip](tray.md#the-tray-icon) says what today's cost adds up: **(all accounts)**, **(all organizations)** or, for any other set, **(3 memberships)**.

## Which filter applies where

Not every filter narrows every part of every page. A Usage limit covers all your work, so nothing that measures one takes the Project filter, and each page keeps its own period.

| Where                          | Period                                                       | Project | Model                 | Machine               | Scope                                                                                      |
| ------------------------------ | ------------------------------------------------------------ | ------- | --------------------- | --------------------- | ------------------------------------------------------------------------------------------ |
| Live: **Today**                | Always today                                                 | Yes     | Yes                   | Yes                   | Yes                                                                                        |
| Live: **Limits**               | What claude.ai reports                                       | No      | No                    | No                    | One Organization; with two or more Accounts tracked, a row per Membership                  |
| Live: the chart                | Its span                                                     | Yes     | Yes                   | Yes                   | Yes                                                                                        |
| Live: **Where it went**        | The span in whole days: today, this week or the last 30 days | Yes     | Yes                   | Yes                   | Yes                                                                                        |
| Session detail                 | The whole session                                            | No      | Yes, except from Find | Yes, except from Find | Yes, except from Find                                                                      |
| Projects                       | Its Date range                                               | Yes     | Yes                   | Yes                   | Yes                                                                                        |
| Projects: **Last 30 days**     | Always the last 30 days                                      | Yes     | Yes                   | No                    | Yes                                                                                        |
| Projects: a project's sessions | Its Date range, by each session's last request               | Yes     | Yes                   | Yes                   | Yes                                                                                        |
| The Popout                     | Today, and its limits                                        | No      | No                    | No                    | Yes; its limits are one Organization's, or the most used Membership's and the next three's |
| Find                           | All time                                                     | No      | No                    | No                    | No: every tracked Membership                                                               |

In the Scope column, "one Organization" is the Organization [whose limits a page shows](../concepts/organizations.md#whose-limits-a-page-shows) with one Account tracked: the Scope's, or Home's when the Scope spans two or more. "A row per Membership" applies with two or more Accounts tracked and a Scope of two or more Memberships. The Machine column applies only where the Machine filter shows.

Muting a series in the [chart's legend](live.md#the-legend) is not a filter. It changes that chart alone.
