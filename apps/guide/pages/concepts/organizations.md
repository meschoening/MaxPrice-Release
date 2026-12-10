# Accounts and Organizations

An Organization is the claude.ai billing entity a request ran under, such as a personal Max plan or Ultra plan, or a company's Team or Enterprise plan. An [Account](#accounts) is one claude.ai login. One Account can belong to several Organizations, and one Organization, such as a Team plan, can have several Accounts. Each Account's place in an Organization is a [Membership](#memberships), and each Membership has its own usage limits. MaxPrice counts usage per Membership, and on each machine you choose which Accounts and Organizations it counts.

Once you track ChatGPT, the same words describe Codex. An Account is one ChatGPT login, an Organization is one ChatGPT workspace, and a Membership is a login's place in a workspace. Each Account and Organization belongs to one Provider, Claude or ChatGPT, and MaxPrice never mixes the two.

## How MaxPrice knows the Organization

MaxPrice learns which Organization, and which [Account](#accounts), a request ran under in one of two ways, and neither comes first: from the session's own log when you log in to Claude Code directly, or from a Gateway's records when Claude Code runs through one.

**Logging in directly.** When you are signed in to Claude Code with a claude.ai login, Claude Code records the Organization a session runs under in that session's log:

- At its first request, from Claude Code 2.1.281 on, and again after a `/login` inside the session.
- When the session is attached to Remote Control, Claude Code's link between a terminal session and your claude.ai account.

**Through a Gateway.** A Gateway, such as CLIProxyAPI, serves Claude Code's requests on claude.ai logins it holds itself, so the log of a session it serves names no login. Once you connect the Gateway, MaxPrice reads its record of each request, which names the Organization and the Account that served it, and matches it to the session's line. A record fills in only a line whose own log names no Organization and no Account. It never replaces what a log says. Connect one in [Settings › Gateways](../desktop-client/settings.md#gateways), with [`maxprice gateway connect`](../../../cli/README.md#maxprice-gateway-connectlistremove) on the Headless client, or at your [Hub](hubs.md), which then reads it for every machine.

MaxPrice reads these records. A session that has none is [owner-less](#owner-less-usage).

**Codex.** Codex records in each thread's log the ChatGPT login and the workspace that started it, and MaxPrice counts the whole thread under them, so a thread resumed after you switch workspace still counts under the first one. A thread Codex ran through a Gateway names the Gateway rather than ChatGPT, so its log's login doesn't count. A connected Gateway's record supplies the workspace of the credential that served it, and an Account MaxPrice knows only by that credential's email.

With one Organization there is nothing to choose. [Settings › Claude](../desktop-client/settings.md#claude) shows it under your Account, marked **⌂ Home**. The rest of this page matters once your login belongs to two or more.

## Organization labels

MaxPrice never shows the name claude.ai gives an Organization, because it can hold an email address. It shows a label instead. The label is the plan's name, as claude.ai names it, such as "Max plan" or "Ultra plan", or `Organization` and the first eight characters of its id. Click an Organization's label under an Account in [Settings › Claude](../desktop-client/settings.md#claude) to rename it. With a [Hub](hubs.md), your rename shows on every machine.

A ChatGPT workspace nobody renamed is named by its plan, as Codex reports it: **Free plan**, **Go plan**, **Plus plan**, **Pro plan**, **Business plan**, **Enterprise plan** or **Edu plan**, else `Workspace` and the first eight characters of its id. Rename it the same way, under its Account in [Settings › ChatGPT](../desktop-client/settings.md#chatgpt). Its label must differ from every other ChatGPT workspace's, but may match a Claude Organization's. A Hub learns no plan, so it names a workspace nobody renamed by its id.

## Home

Each machine has one Home per Provider, its [Home membership](#home-membership), one Account in one Organization. Home's Organization is always tracked, the [Scope](#the-scope) starts on the Home membership, and owner-less usage is counted under Home's Organization. At the first launch MaxPrice picks the Organization that owned the most sessions on the machine. MaxPrice picks ChatGPT's Home when you first track ChatGPT. It is the ChatGPT login that ran the most Codex sessions on the machine, in its most used workspace.

To change it, choose another [Home membership](#home-membership) in the **Home membership** row at the top of that Provider's box in [Settings](../desktop-client/settings.md#home-membership), which shows once the Provider has two or more Accounts. The new Home's Account and Organization are tracked, and the old ones stay tracked. Changing Home changes no stored usage, but this machine's owner-less usage then counts under the new Home. If the new Home's Organization was excluded, MaxPrice reads its history as tracking it does. On the Headless client, [`maxprice home set`](../../../cli/README.md#maxprice-home-set) chooses another Home membership, its Account and its Organization together.

## Tracked and Excluded organizations

Every Organization is either tracked or excluded on a machine, and so is every Account and every Provider. Usage counts only when its Provider, its Account and its Organization are all tracked.

- **Tracked organization.** Its usage counts in every report, is kept in the [Local archive](archive.md#the-local-archive), and goes to your Hub while **Share usage events** is on.
- **Excluded organization.** MaxPrice drops its usage as it reads the logs. No report counts it or names it, and none of it reaches a Hub.

An Organization that the machine has never opted into is excluded. A new one appears in Settings › Claude, under each Account that reaches it, with a **New** tag and its switch off. One Organization's switch is the same under every Account it shows under.

![An Account in Settings › Claude: its Organizations Contoso Studio with its switch off, Northwind Labs marked ⌂ Home, and Personal with its switch on](../../screenshots/organizations-account-card.light.png "An Account: an Excluded, the Home and a Tracked organization")

**To track an Organization**, turn its switch on and confirm **Track**. MaxPrice reads that Organization's history from the Claude Code or Codex session logs still on the machine. History whose logs are already gone can't be counted.

**To exclude one**, turn its switch off, choose **Exclude**, then **Click again to exclude**. Its usage leaves every report on this machine. With a Hub, this machine's sessions for it are removed from the Hub. What other machines recorded for it stays there. The session logs are not touched, so tracking it again brings back whatever they still hold.

> [!WARNING]
> Excluded usage is never written to the Local archive. Once Claude Code deletes an old log, the excluded usage in it can't be brought back.

On the Headless client, [`maxprice org`](../../../cli/README.md#maxprice-org-listtrackexcludelabel) lists, tracks, excludes and labels Organizations, ChatGPT workspaces included.

### Tracked and Excluded providers

The Provider is the outermost level. Claude is tracked and ChatGPT is not, on a new install and after an update alike, until you turn on ChatGPT's switch in [Settings](../desktop-client/settings.md#tracking-a-provider) or run [`maxprice provider track chatgpt`](../../../cli/README.md#maxprice-provider-listtrackexclude). While a Provider is excluded, MaxPrice reads nothing of it on that machine, no log of its Agent and none of its limits.

Tracking ChatGPT tracks its Home membership alone. Every other ChatGPT Account and workspace Codex's logs name starts under **Not tracked**, until you turn its switch on. Excluding a Provider works as excluding an Organization does, and one Provider always stays tracked.

## Accounts

An Account is one claude.ai login. Claude Code records in a session's log which login it runs under, and MaxPrice reads that too, or [a connected Gateway's record](#how-maxprice-knows-the-organization) of the login that served a request. It keeps the login's email address only as a one-way digest, on this machine alone.

Like an Organization, each Account is tracked or excluded on a machine, and usage counts only when both its Account and its Organization are tracked. A session that names no login, in its log or a Gateway's record, such as an [owner-less](#owner-less-usage) one, is counted by its Organization alone.

- **On its first launch**, and at the first start after [Reset](../desktop-client/settings.md#reset), MaxPrice counts one Account in Home's Organization. It is the Account of the one session key that reads that Organization, if one does, else the one that owns most of its sessions. MaxPrice drops the usage of any other Account on the machine as it reads the logs, as it drops an Excluded organization's.
- **After an update** from a version that did not know Accounts, MaxPrice keeps counting every Account it found, so no report changes.
- **An Account it first sees later** is not counted. It stays under **Not tracked** in [Settings › Claude](../desktop-client/settings.md#claude) until you turn its switch on.

A ChatGPT Account is one ChatGPT login, as Codex's logs name it. MaxPrice names it by the email Codex reports for it on this machine, else **Account user-** and the first characters of its id. It keeps that email in memory alone, never on disk or on a Hub, so a Hub names the Account by its id. A ChatGPT Account takes no label and holds no key. MaxPrice reads [its limits](usage-limits.md#chatgpts-limits) through Codex.

Excluding an Account you track asks the same way, **Exclude** then **Click again to exclude**, and works as excluding an Organization does. Its usage leaves every report on this machine, and with a Hub this machine's sessions for it leave the Hub.

On the Desktop client, connecting an Account's [session key](usage-limits.md#the-claudeai-session-key) in [Settings › Claude](../desktop-client/settings.md#connecting-an-account) tracks that Account, and so does its switch there. Each Account's **⋯** menu also lets you label it. The label replaces its email wherever MaxPrice names it. On the Headless client, [`maxprice key set`](../../../cli/README.md#maxprice-key-setlistremove) tracks the Account of the key it stores, and [`maxprice account`](../../../cli/README.md#maxprice-account-listtrackexcludelabel) lists, tracks, excludes and labels Accounts.

## Memberships

A Membership is one Account's place in one Organization. On a Team or seat-based Enterprise plan each login's seat has its own 5-hour and weekly limits, so two Accounts in one Organization are two Memberships, told apart:

- Each Membership has its own [Usage limits](usage-limits.md), and MaxPrice never adds two Memberships' limits together, a Claude and a ChatGPT one included.
- Cost and tokens can add up across any set of Memberships. That set is the [Scope](#the-scope).

With one Account in one Organization, as on most machines, there is one Membership, and nothing here changes.

### Home membership

The usage in Home's Organization of the Account MaxPrice counts there, most often your own login, is the **Home membership**. The Scope starts on it. It also holds the usage in that Organization [whose Account MaxPrice can't tell](#presumed-organization). Other tracked Accounts' usage in Home's Organization is left out until you add their Memberships to the Scope.

## Owner-less usage

A session whose log records no Organization, and that no Gateway record names, is owner-less. These sessions are owner-less:

- Sessions signed in with an API key instead of a claude.ai login.
- Sessions from Claude Code before 2.1.281 that were never attached to Remote Control, scripted `claude -p` runs on those versions included.
- Sessions run through a Gateway that MaxPrice doesn't read, or whose records the Gateway dropped before MaxPrice read them.
- Codex threads run through a Gateway that no Gateway record matches.

> [!TIP]
> Turn on **Remote Control at startup** in Claude Code (`/config`) so that every terminal session records its Organization, whatever its version.

### Presumed organization

MaxPrice counts owner-less usage under its Presumed organization. That is the Organization of the Home membership of the machine that recorded it, as that machine told your Hub, or else of this machine's Home membership. It counts under no Account, since MaxPrice can't tell which one it came from. It does not count under your [Home membership](#home-membership)'s Account, the Account that machine told your Hub, or one a session key connected here lists. The same goes for usage whose log records its Organization but not its Account, on this machine or another. Only usage that records its own Account keeps it. Usage with no Account still counts wherever every Account's usage does, as under the Organization's name, **All organizations** or **All accounts**, and in the default Scope too, whether one Account is tracked or several.

Owner-less usage stays within its own Provider. Owner-less Codex usage counts under ChatGPT's Home's workspace, never under a Claude Organization, and the other way round. While two or more Organizations are tracked, such a session has a **presumed** pill after its id, as in a [project's sessions](../desktop-client/projects.md#a-projects-sessions).

### Assigning owner-less sessions

[Settings › Unattributed usage](../desktop-client/settings.md#unattributed-usage) lists the last 30 days' sessions that are counted by presumption, whenever there are any. Select sessions there and choose **Assign to…** to count them under a Membership, an Organization reached through one Account. They then have an **assigned** pill and leave the list. **Undo** takes it back, and so later does **Unassign** on the Organization's row in Settings › Claude, which clears every session assigned to that Organization.

An assignment covers the sessions you selected, not later ones. With a Hub it applies on every machine.

Assigning sessions to an Excluded organization asks first, because that usage then leaves every report on this machine. It is not deleted. It stays in the machine's archive, and tracking that Organization again in Settings › Claude, or **Unassign** on its row there, brings it back.

## The Scope

The Scope is the set of Memberships every report counts. It starts on the [Home membership](#home-membership), or with both Providers tracked on both Home memberships, whose cost and tokens then read as one figure.

- **With two or more Tracked accounts**, the Desktop client's [Account filter](../desktop-client/filters.md#the-account-filter), in Filters, chooses it. You choose any Accounts, any of their Memberships, or every one with **All accounts**.
- **With [one Account in two or more Organizations](../desktop-client/filters.md#one-account-in-several-organizations)**, the same Accounts column chooses it by Organization. You choose Home, marked **⌂ Home**, any other Tracked organizations, or every one, which adds up the money while the limits stay Home's.

Cost and tokens add up across every Membership in the Scope. [Usage limits](usage-limits.md) can't be added, so with two or more Accounts tracked a Scope of several Memberships shows a row for each in [Live's Limits](../desktop-client/live.md#several-memberships), the Popout [leads with the most used and lists the next ones](../desktop-client/tray.md#the-popout-with-several-memberships), and the tray icon shows the most used one's limit. With one Account tracked, Live's [Limits](../desktop-client/live.md#one-membership), the Popout and the tray describe [one Organization](#whose-limits-a-page-shows).

While your Tracked accounts span both Providers, the [top bar](../desktop-client/filters.md#the-top-bar)'s **Provider** switch, **All**, **Claude** or **ChatGPT**, narrows every report to one Provider's share of the Scope. It opens on **All**.

Usage whose Account isn't known counts in the default Scope, under **All accounts** and under an Organization, but never in an Account you choose by name. The Account filter lists it as a row of its own, **Account not known**.

On the Headless client, reports take [`--account` and `--org`](../../../cli/README.md#report-options), which name the Scope by its Accounts and its Organizations, and `--provider`, which narrows it to one Provider. With two or more Accounts tracked, a Scope of several Memberships makes `live` print [a Limits line for each](../headless-client/overview.md#accounts-and-organizations).

## Whose limits a page shows

With one Account tracked, a page shows the usage limits of one Organization. It is the Scope's Organization, or Home's Organization when the Scope spans two or more Organizations, as under **All organizations**. Where the Scope spans two or more, each page names the Organization it shows, as Live's Limits always does. The Popout always names it, over its most used limit and that limit's window and reset, as **Northwind Labs** over **64%** and **Weekly limit, resets in 2d 3h**. Where two or more tracked Accounts use that Organization, its limits are those of the Home membership, or else of one Account in it.

With two or more Accounts tracked and a Scope of one Membership, Live's Limits, the Popout and the tray icon all show that Membership's own limits, even where another tracked Account shares its Organization. With a Scope of two or more Memberships, no one Organization is shown. Live and the Popout name each Membership instead, and the tray icon shows the most used one.
