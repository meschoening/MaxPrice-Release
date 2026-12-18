# Settings

Settings is the last page in the top bar. It has six sections, **Accounts**, **Data**, **Storage**, **Connections**, **Application** and **Appearance**, with an index beside them under the title **Settings**. The index marks the section in view as you scroll, and choosing a name jumps to it. In a window narrower than about 900 pixels the index is a strip of the six names above the page, and stays in view as you scroll.

![Settings as it opens: the index on the left with Accounts marked, and the Accounts section beside it, its notice, the Claude box with the Home membership and two Accounts](../../screenshots/settings-page.light.png "Settings, with its index")

On Settings the top bar shows neither the Provider switch nor **Filters**, since nothing here is filtered. A change takes effect as you make it. There is no Save button, except for session keys, Gateways and the Hub, which you connect.

The settings are kept in `settings.json` in the [Desktop client's folder](../concepts/archive.md#desktop-client). The claude.ai session keys, Gateway management keys and the [Hub](../concepts/hubs.md) password are kept in the system's keychain instead.

## Accounts

![The Accounts section of Settings on a machine joined to a Hub, with two Accounts: the Limits come from the Hub notice with its Send keys to the Hub switch, the Claude box, Tracked, with the Home membership menu and two Accounts with their Organizations, the ChatGPT box reading Not tracked. Nothing of Codex is read on this machine, and Gateways with none connected](../../screenshots/settings-accounts.light.png "The Accounts section, with two Accounts")

The first section lists every [Account](../concepts/organizations.md#accounts) this machine knows, each with its [Organizations](../concepts/organizations.md), and what reads their limits. From top to bottom it holds the notices that need you, a box per Provider, **Claude** and **ChatGPT**, each with its switch, its Home membership and its Accounts, then **Gateways** and **Unattributed usage**, each in its own box.

### Tracking a Provider

Both boxes always show, and each one's header carries that Provider's switch, **Tracked** or **Not tracked**. A Provider that isn't tracked shows its header and one line, such as **Not tracked. Nothing of Codex is read on this machine.** MaxPrice reads none of its logs and counts none of its usage. Claude is tracked, and ChatGPT is not until you turn its switch on. Nothing else offers ChatGPT, even when Codex is on the machine.

- **Tracking ChatGPT** asks once. The card says that MaxPrice will read Codex's session logs in each Codex home, which it names: `~/.codex`, or where `$CODEX_HOME` points, unless you list others under [Codex data paths](#codex-data-paths). It also says that reading limits starts Codex for a moment every 5 minutes, and that MaxPrice never signs in to ChatGPT and holds no ChatGPT login. Tracking starts with one workspace, the one most of Codex's sessions on this machine ran in, and its Account. The other Accounts and workspaces Codex's logs name sit under **Not tracked** until you track them. **Track ChatGPT** tracks it.
- **Excluding a Provider** takes **Exclude**, then **Click again to exclude**. Its usage leaves every report on this machine, and with a Hub this machine's sessions for it leave the Hub. Its Agent's own logs aren't touched, so tracking it again reads back whatever they still hold. Excluding ChatGPT also forgets which of its Accounts and workspaces you tracked.
- **One Provider stays tracked.** While only one is, its switch is locked, and its tooltip says to track the other first. Either may be the one excluded.

### Notices

A notice shows at the top only while it applies, and while one asks you to reconnect, the index's **Accounts** carries a dot:

- **Your saved session key has expired.** A key saved before this version, which MaxPrice could not yet file under its Account, stopped working. **Reconnect** opens the paste step under the notice: paste a fresh key, and MaxPrice files it under the Account it belongs to.
- **N Accounts need reconnecting**, naming each one. Their limits show the last reading until you reconnect. Click a name to open that Account's Connect, or **Reconnect** for the first one named.
- **Limits come from the Hub**, while this machine is connected to its [Hub](join-a-hub.md), with the [**Send keys to the Hub**](../concepts/hubs.md#send-keys-to-the-hub) switch. Keys you connect here also stay on this machine, for when the Hub can't read. While ChatGPT is tracked, it adds that ChatGPT's limits are the newest reading any of the Hub's machines has made.

The index's **Accounts** also carries its dot while a tracked ChatGPT needs you, as [ChatGPT](#chatgpt) describes: Codex is signed out, no Codex can read its limits, or no Codex home was found.

### Home membership

With two or more Accounts of a Provider, the **Home membership** row at the top of its box chooses this machine's [Home membership](../concepts/organizations.md#home-membership), one Organization reached through one Account, listed as **Organization · Account (plan)**. The Home membership is where usage with no attribution evidence counts. The row lists the Memberships of tracked Accounts, so track an Account first to make one of its Organizations Home. Choosing one also tracks its Organization, and while it is Home neither its Account's switch nor its Organization's can be turned off.

### Claude

The box is headed by Claude's mark, **C**, **+ Add account** and its switch. Under the Home membership, each tracked Account is a group of rows, the most used first. The Account with the highest limit reading leads, and one whose limits can't be read comes last. An Account's usage counts while it is tracked, in each Organization that is tracked too.

**The Account.** Its title is the Account's label, with its email under it. With no label the email is the title. A [Pending account](../concepts/organizations.md#accounts), known only by an email in your logs, is titled **Pending account** and the first 8 characters of its id, over a dashed **@** and **Known by email only**. Once you connect it, its email takes that title's place. On the right sit its key's state, **Connect** or **Reconnect** when it needs a key, a **⋯** button and its switch:

| State                     | Means                                                 |
| ------------------------- | ----------------------------------------------------- |
| **Connected**             | Its session key works and reads its limits.           |
| **Key expired**           | claude.ai refused its key. Choose **Reconnect**.      |
| **No key**                | This machine holds no key for it. Choose **Connect**. |
| **Can't reach claude.ai** | MaxPrice couldn't ask claude.ai. It tries again.      |

On a machine joined to a Hub the states are the Hub's: **Connected through the Hub**, **Key expired at the Hub** or **No key at the Hub**, and the line under the title adds whether this machine also holds a key.

Beside its email, **key set** and a date say when the key was saved, and under them **Seen through** says where this machine sees the Account: its own login, a [Gateway](#gateways), or both. The **⋯** button opens its menu:

- **Label**, or **Rename** once it has one, edits the Account's [label](../concepts/organizations.md#accounts) in place. Save it empty to go back to the email.
- **Disconnect**, while this machine holds its key, removes that key at once. Its tracking, label and history stay. On a machine joined to a Hub that holds a key for it too, a note says to remove that one at the Hub.

**Its Organizations** sit under the Account, indented, one row each. A row shows the [label](../concepts/organizations.md#organization-labels), which you click to rename the Organization, its plan, a **New** tag for one first seen since you last opened Settings, and **also** with the other Accounts that reach it. While sessions are [assigned](#unattributed-usage) to the Organization, the row adds **N sessions assigned · Unassign**. **Unassign** clears every one of those assignments, with a Hub on every machine, so each session counts under its Presumed membership again and returns to Unattributed usage. MaxPrice offers **Undo**. On the right:

- **Limits not readable** when this key can't read that Organization's limits. MaxPrice asks again every hour, and the Organization's usage still counts while it is tracked.
- **Last reading 71% · 2 days ago · Reconnect** while the Account's key is expired, or **Not read since the key expired** when there is no reading to show.
- **⌂ Home** on the Home membership.
- The Organization's switch. An Organization's tracking is shared by every Account that reaches it.

**Tracking.** The Account's switch tracks it at once, or excludes it once you choose **Exclude**, then **Click again to exclude**. Its usage then leaves every report on this machine, and with a Hub this machine's sessions for it leave the Hub, as [tracked and excluded](../concepts/organizations.md#tracked-and-excluded-organizations) explains. An Organization's switch tracks it once you confirm **Track**, or excludes it with the same two clicks.

**Not tracked.** Accounts this machine doesn't count, Pending ones included, sit under **Not tracked · N** below the tracked Accounts. They were seen in your logs, and nothing of theirs is counted. The group folds once it holds more than two, and shows **New** while it holds an Account with a new Organization. Each row shows its key's state, **Connect** or **Reconnect** when it needs a key, **Label** or **Rename** in its **⋯** menu, and its switch.

**Many Accounts.** Past six, each Account folds to one line, its email and its Organizations, and a chevron opens it. An Account that needs a key, holds a new Organization or holds Home stays open. A filter, **Filter N accounts or their Organizations**, matches labels, emails and Organization labels.

At the box's end, **Model limit in the tray popout** shows only when your plan has a model-scoped weekly limit. On, it adds that limit's row to the [Popout](tray.md), unless the Popout already leads with it. While Claude Code's **Remote Control at startup** is off, a line under them asks you to turn it on, so [every terminal session records its Organization](../concepts/organizations.md#owner-less-usage).

### ChatGPT

The box is headed by ChatGPT's mark, **G**, and its switch, with no **+ Add account**. Its Accounts are the ChatGPT logins of the Codex homes MaxPrice reads, and MaxPrice holds no key for them. Each Account is the same group of rows as a Claude Account, named by the email Codex reports for it on this machine, else **Account user-** and the first characters of its id. It has no **⋯** menu, since a ChatGPT Account takes no label and holds no key to disconnect. On the right sit its state and its switch:

| State                               | Means                                                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Signed in through Codex**         | A Codex home on this machine is signed in to it, and MaxPrice reads its limits through Codex.                          |
| **Codex signed out**                | Codex's login for it expired, was signed out, or is an API key. Limits come from its logs.                             |
| **Codex has not answered**          | Codex has not answered for 30 seconds or more, probably waiting on macOS's keychain prompt. Limits come from its logs. |
| **No Codex to read limits with**    | MaxPrice found no Codex to start. Limits come from Codex's logs alone.                                                 |
| **Codex is too old to read limits** | The Codex found is older than 0.154.0. Limits come from Codex's logs alone.                                            |
| **Known from Codex's logs**         | No Codex home here is signed in to it. Its limits are what Codex's logs recorded.                                      |

**Codex signed out** adds one line under the Account, always in view. It says Codex's login expired, or it uses an API key, and limits come from Codex's logs until you run `codex login` in a terminal, since MaxPrice never signs in to ChatGPT itself. **Copy** copies `codex login`. Run it, and MaxPrice reads the limits again within 5 minutes. When that Codex home keeps its login in the macOS keychain, the line also says you may have chosen **Deny** on [the keychain prompt](../concepts/usage-limits.md#the-macos-keychain-prompt), and how to answer it next time.

**Codex has not answered** adds a line too, on a Mac whose Codex home keeps its login in the macOS keychain. macOS is probably asking whether "codex" may use that login, and Codex waits for the answer. Choose **Always Allow** on that prompt, or set [**Codex**](#codex) in Data to the Codex you signed in with. MaxPrice keeps waiting and starts no other Codex for that home meanwhile, and the line goes once Codex answers.

**Its workspaces** sit under it, one row each, as a Claude Account's Organizations do. A workspace nobody renamed is named by its plan, such as **Pro plan**, else **Workspace** and the first 8 characters of its id. Click the name to rename it, as an Organization is renamed. Two ChatGPT workspaces can't share a name, but a ChatGPT workspace may share one with a Claude Organization. [**Not readable now**](../concepts/usage-limits.md#chatgpts-limits) means Codex is signed in to the Account but none of its Codex homes, here or, with a Hub, on a machine connected to it now, has that workspace selected. The workspace keeps its last reading, and its usage still counts while it is tracked. Each workspace has its switch, and the Home membership's is locked on.

![The ChatGPT box, Tracked: the Home membership Pro plan · alex@example.invalid, then Account user-4Bl reading Codex signed out, with its Plus plan workspace and the line to run codex login with its Copy button, then alex@example.invalid, Signed in through Codex, with Pro plan marked ⌂ Home, Northwind Labs on the Business plan and Business plan, those two Not readable now](../../screenshots/settings-accounts-chatgpt.light.png "The ChatGPT box")

With no Codex home found, the box holds **No Codex home found**, where MaxPrice looked, and **Add a Codex data path**, which picks a folder and adds it to [Codex data paths](#codex-data-paths).

### Connecting an Account

Each claude.ai Account has its own [session key](../concepts/usage-limits.md#the-claudeai-session-key). Choose **+ Add account** beside **Claude** for a new one, **Connect** or **Reconnect** on an Account, or a stale reading's **Reconnect**. The Connect step opens in place:

![Connect open under + Add account: the line saying MaxPrice reads which Account a key is from, the session key field with Connect and Cancel, and the line under it saying the key also goes to the Hub if the Hub holds no working key for that Account](../../screenshots/settings-connect.light.png "Connect, opened from + Add account")

1. Paste the value of your browser's `sessionKey` cookie and choose **Connect**. MaxPrice checks it with claude.ai and learns which Account it belongs to from the key. On a machine joined to a Hub, the line under the field says whether the key also goes to the Hub.
2. The result names the Account, as **● Connected Work**, and says what happened: the earlier key was replaced, connecting tracked the Account, or the key also went to the Hub.
3. **Its N Organizations** lists the key's Organizations, each with its switch. A new Organization starts not tracked, and its usage counts only once you turn it on. Choose **Done**.

A key for another Account than the one you started from still connects. MaxPrice connects and tracks that Account and says **This key is for another Account**, naming it, while the one you started from stays as it was. When claude.ai refuses the key, or you paste a Claude Code token by mistake, the reason shows under the field.

Live's **Reconnect** and **Settings** links open this section with that Account's Connect already open.

### Gateways

A Gateway, such as CLIProxyAPI, serves Claude Code on accounts it holds itself and records which one served each request. It is one way to use an Account, as logging in directly is, and neither comes first. Connected, its records tell MaxPrice which Account and Organization a session used when the session's own log doesn't say.

Each Gateway has a row with its address, its state, when its last record came, **Drained by the Hub** while your Hub reads it, the Accounts it holds, and **Remove**. Its state is **Draining** while it works, else **Statistics off**, **Unreachable**, **Key refused** or **Error**.

To connect one, choose **Connect a Gateway**, type its address and its management key, and choose **Connect**. MaxPrice checks that the Gateway answers, that the key works and that it answers as CLIProxyAPI's management API does, and stores nothing when a check fails. Once it passes, it reads **Connected** with the Gateway's host and shows two warnings:

- Set the Gateway's usage queue retention to 3600 seconds or more, so its records wait between MaxPrice's reads.
- MaxPrice must be the only consumer of that queue. Anything else that drains it takes records MaxPrice then never sees.

Connecting tracks nothing, and an Account first seen through a Gateway starts not tracked. With none connected, the box reads **No Gateway is connected on this machine.** On a machine joined to a Hub, the Gateway is also sent to the Hub once, and the Hub reads it from then on. **Remove** here leaves the Hub's copy, which you remove at the Hub.

### Unattributed usage

While there are any, the section ends with the sessions of the last 30 days whose logs give no evidence of their Account or Organization and that nobody has assigned. Each counts under its [Presumed membership](../concepts/organizations.md#owner-less-usage), the Home membership of the machine it ran on, until you assign it, and counts under no Account until then, even with one Account tracked. The box's pill counts them and their cost.

They are grouped by project. Open a project to see its sessions, or search them. When they look like they ran through a Gateway, a note offers **Connect a Gateway**.

1. Select sessions, or tick a project for all of its sessions.
2. Choose **Assign to…** and pick the Membership, **Organization · Account**, to count them under. MaxPrice counts them there at once and offers **Undo**.

An assignment covers the sessions you selected, not later ones, and with a Hub it applies on every machine. An assigned session leaves the list. Its Organization's row under its Account counts it, and **Unassign** there brings it back. Assigning sessions to an [Excluded organization](../concepts/organizations.md#tracked-and-excluded-organizations) asks first, because that usage then leaves every report on this machine. [Organizations](../concepts/organizations.md#assigning-owner-less-sessions) says how to bring it back.

## Data

![Settings › Data: Claude data paths, Timezone, Time format, Week and Cost mode](../../screenshots/settings-data.light.png "Settings › Data")

### Claude data paths

MaxPrice reads Claude Code's session logs from these folders, `~/.config/claude/projects` and `~/.claude/projects` by default. **Add path** picks another folder, such as one on another drive. Each path's folder button opens it in Finder, Explorer or your file manager, and its **×** removes it at once.

If you set `CLAUDE_CONFIG_DIR` to move Claude Code's data, MaxPrice still reads the folders in this list, not the variable's. It falls back to the variable's `projects` folder only when none of the listed folders exists. When MaxPrice can see the variable and its `projects` folder exists but isn't listed, a note under the list names the folder, and its **Add** button adds it as a path. MaxPrice sees the variable only if it is set where the app starts, such as your user environment on Windows. One set in a terminal reaches MaxPrice only when you start MaxPrice from that terminal. Otherwise, add the folder with **Add path**.

### Codex data paths

This row shows while ChatGPT is tracked. It lists the Codex homes MaxPrice reads Codex's session logs from. Until you change the list, that is the folder `$CODEX_HOME` names, else `~/.codex`. **Add path** picks another, such as a second home signed in to another ChatGPT login. Each path's folder button opens it and its **×** removes it. When `$CODEX_HOME` names a folder the list leaves out, a note under the list names it, and its **Add** button adds it.

### Codex

This row shows while ChatGPT is tracked. It names the Codex that MaxPrice starts for a moment every 5 minutes to read ChatGPT's limits, with its version and where it was found, and **Change…** chooses another. On Windows it also finds the Codex inside the Codex app from the Microsoft Store, and follows it to its new folder after each Store update. With none found, or one older than 0.154.0, the row leads with an amber dot and says limits come from Codex's logs alone, and its button, **Choose Codex…**, picks the Codex to use.

![Settings › Data with ChatGPT tracked: Claude data paths, Codex data paths listing ~/.codex and ~/.codex-blair, the Codex row reading Codex 0.172.0, found at ~/.local/bin/codex, with Change…, then Timezone, Time format, Week and Cost mode](../../screenshots/settings-data-chatgpt.light.png "Settings › Data, ChatGPT tracked")

### Timezone

MaxPrice counts days and shows times in this timezone. It sets where today starts, which day a request falls on, and every clock time on screen. It starts as your system's. Its menu lists each zone with its offset from UTC. Type part of a name, such as **new york**, to find one.

### Time format

**24h** or **AM/PM** sets how times read, as **14:05** or **2:05 PM**. Its line shows the time as it reads.

### Week

Week sets what **this week** means for Live's chart on its [**Week** span](live.md#the-chart) and the list under it, and for Projects' **Week** Date range:

- **Rolling 7d**, the default, is today and the 6 days before.
- **Limit reset** is the time since your [weekly limit](../concepts/usage-limits.md) last reset, as claude.ai reports it. Until there is a reading, it falls back to the last 7 days.
- **Custom** is the time since a weekday and time you choose, under **Week starts on** and **Week starts at**.

Its line says when this week started.

### Cost mode

Cost mode sets where each request's cost comes from: **auto**, the default, **calculate** or **display**. [Cost modes](../concepts/cost-modes.md#cost-modes) explains each. The mode applies to every report, and shows only here. Costs are in US dollars, and there is no other currency.

## Storage

![Settings › Storage: Disk usage, its bar and its legend, and Clean up](../../screenshots/archive-storage.light.png "Settings › Storage")

### Disk usage

This shows how much Claude Code's session logs take, which MaxPrice reads but never changes, and, as a bar split by kind, how much MaxPrice's own files take. Hover a legend entry for what it holds. [Storage in Settings](../concepts/archive.md#storage-in-settings) lists every kind.

### Clean up

**Clean up** frees the space MaxPrice can rebuild, and says how much before you choose it. With a Hub and its [Fleet replica](../concepts/hubs.md#fleet-replica), **Forget N rows…** deletes the Claude usage this machine shared whose session logs are gone, from the Hub too, once you choose **Forget history**, then **Click again to forget**. It never touches ChatGPT usage. [Storage in Settings](../concepts/archive.md#storage-in-settings) says what each keeps.

## Connections

![Settings › Connections: Usage hub, connected, then a row each for Send keys to the Hub, Share usage events and Fleet replica](../../screenshots/settings-connections.light.png "Settings › Connections")

### Usage hub

This row joins this machine to a Hub. Type the Hub's address, as `http://my-desktop.tailnet.ts.net:47100`, and its password if it has one, in the fields under the row, and choose **Connect**. MaxPrice adds `http://` and port 47100 when you leave them out. [Join a Hub](join-a-hub.md) walks through it.

The row's line says how the Hub is doing: **Connected — hub is polling** while it works, or why this machine is [polling locally](../concepts/hubs.md#fallback-polling). While you are connected, [Accounts](#accounts) shows each Account's key as the Hub holds it. An amber warning shows under an address that isn't on a [tailnet](../concepts/hubs.md#tailnet) or this machine.

Once you are connected, the button reads **Save**. To change the password, type the new one and save. Leave the field blank to keep the stored one. **Disconnect**, on the row's right, leaves the Hub at once, and this machine reads its limits with its own session key again.

Three rows follow, each a switch, each on by default:

- [**Send keys to the Hub**](../concepts/hubs.md#send-keys-to-the-hub) sends this machine's session keys to the Hub, each one when the Hub holds no working key for its Account. It is the same switch as the one in the [Accounts](#notices) notice.
- [**Share usage events**](../concepts/hubs.md#share-usage-events) sends this machine's usage to the Hub.
- [**Fleet replica**](../concepts/hubs.md#fleet-replica) keeps a copy of every machine's usage here, for the Machine filter and the machine columns. Turning it off deletes the copy.

## Application

![Settings › Application: Background, Start at login, Updates, Pricing, Reset and App info](../../screenshots/settings-application.light.png "Settings › Application")

### Background

On macOS and Windows, **Background**, on by default, keeps MaxPrice running when you close its window, with its icon in the system tray, so it goes on reading your usage, your limits and your Hub. Quit it from the [tray](tray.md). With Background off, closing the window quits MaxPrice.

### Start at login

On macOS and Windows, **Start at login** opens MaxPrice when you sign in to your computer, hidden in the tray until you open it. On Windows, if you turned it off in Task Manager's **Startup** tab, turning it on here turns it back on there too.

### Updates

**Check for updates** looks for a newer release. When there is one, **Update to …** downloads and installs it, and MaxPrice reopens on its own. On Linux there are no updates here. Install the newest `.deb` from the releases page, as [Update](update.md) describes.

### Pricing

**Refresh prices** fetches the newest model prices from LiteLLM now. Its line says which prices are in use, as **Live · fetched 2h ago · LiteLLM · 419 models** or **Built-in snapshot · captured Oct 18, 2026 · LiteLLM · 419 models**, and a line under the row names any [unpriced model](../concepts/cost-modes.md#unpriced-models). [Where prices come from](../concepts/cost-modes.md#where-prices-come-from) says when MaxPrice fetches them by itself.

### Reset

**Reset to defaults**, then **Reset**, returns every setting kept in `settings.json` to its default, though its prompt names only three of them. That includes:

- The Hub. MaxPrice leaves it, and forgets its address and password.
- Your Home and Tracked organizations, and the [Scope](filters.md#the-scope), which returns to everything, **All accounts**. At its next start MaxPrice picks a Home again, as at its first launch, and tracks only that one.
- Which Providers it counts. ChatGPT is no longer tracked, so Codex's usage leaves this machine's reports and archive. [Tracking ChatGPT](#tracking-a-provider) again reads it back from the logs Codex still keeps.
- Which [Accounts](../concepts/organizations.md#accounts) it counts. At its next start it counts only the new Home's Account, as at its first launch. That is the Account of the one kept session key that reads Home's Organization, else the one that owns most of its sessions.

It keeps the claude.ai session keys, Gateways, Start at login, the Theme and the Dark theme.

> [!WARNING]
> Reset forgets which Providers, Organizations and Accounts this machine tracks. Track them again afterwards in [Accounts](#accounts). An Account's switch, or connecting its session key, tracks it again.

### App info

- **Version** and **Engine** are the versions of the Desktop client and of the engine that reads your logs and computes every figure. They match.
- **Sidecar** says whether the engine is running: **Online**, **Reconnecting…** or **Offline**.
- **User guide** opens this guide's [Desktop client Overview](overview.md) in your browser.

## Appearance

![Settings › Appearance: the Black, Light and Classic cards, each a small picture of its look, then the Match the system and Dark theme rows](../../screenshots/settings-appearance.light.png "Settings › Appearance")

The last section chooses how MaxPrice looks. The **Appearance** button at the top bar's right opens it.

**Black**, **Light** and **Classic** are three cards, each a small picture of its look. Choose one and MaxPrice uses it from then on, day and night. Black is true black. Classic keeps the purple MaxPrice had before.

**Match the system**, on by default, follows your system instead, with Light by day and your **Dark theme** at night. While it is on, two cards are marked, the Light card **By day** and your Dark theme's card **At night**. Choosing a card turns it off.

**Dark theme** is **Black**, the default, or **Classic**. MaxPrice uses it whenever it is dark, because you chose it or because it matches your system and the system is dark.
