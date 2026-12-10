# First run

The first time MaxPrice opens, it reads all of Claude Code's session logs on your computer. Then it opens on [Live](live.md) and adds new usage as Claude Code writes it.

## Reading your logs

While it starts, MaxPrice shows its progress on one thin bar, with the step it is on under it: **Starting the engine**, then **Finding session files** and **Reading session files** with a count of files read, then **Rendering your usage**. With a [Hub](../concepts/hubs.md)'s [Fleet replica](../concepts/hubs.md#fleet-replica) it also shows **Merging fleet history**. The first start parses every log, so it takes longest. Later starts reuse what they parsed before.

It reads the folders listed in Settings › **Claude data paths**. By default they are `~/.claude/projects` and `~/.config/claude/projects`, the two places Claude Code writes its logs.

## No usage yet

If those folders hold no usage, Live keeps its layout, empty, and shows [three steps](live.md#before-there-is-any-usage) where its chart will be. Projects reads **No Claude usage data yet**. The cause is one of these:

![Live before any usage: Today at $0.00, Limits for Northwind Labs reading Not connected, and the chart's header at $0.00 over three steps: MaxPrice is watching ~/.claude/projects, Run a Claude Code session, and Connect an Account to see its limits](../../screenshots/first-run-empty.light.png "Live before any usage")

- **You haven't used Claude Code on this computer yet.** Open a session. Your usage shows up without a refresh.
- **Claude Code writes its logs somewhere else.** Choose **Add a data path in Settings** on Live, then **Add path** under **Claude data paths**, and pick the `projects` folder Claude Code writes its logs into.

## Connect your claude.ai account

Cost and tokens need nothing more. To see your 5-hour and weekly [usage limits](../concepts/usage-limits.md), give MaxPrice your [claude.ai session key](../concepts/usage-limits.md#the-claudeai-session-key):

1. Copy the key from your browser, as that page describes.
2. Open Settings › [**Claude**](settings.md#claude). Choose **Connect** on your Account, or **+ Add account** beside **Claude** if it has none, paste the key and choose **Connect**.

![Connect open under + Add account in Settings › Claude: the session key field with Connect and Cancel, and how to copy the key](../../screenshots/settings-connect.light.png "Connect, in Settings › Claude")

The card then reads **Connected**, the step lists the key's Organizations, and Live's [Limits](live.md#limits) shows how much of each limit you have used. Without a key, Limits reads **Not connected**. A computer [joined to a Hub](join-a-hub.md) reads the Hub's limits instead, but it still needs a key of its own to read them whenever it [can't reach the Hub](../concepts/hubs.md#fallback-polling).

## Check your Organization

On its first run MaxPrice picks as [Home](../concepts/organizations.md#home) the [Organization](../concepts/organizations.md) that owns the most sessions on this computer. If it has seen only one, there is nothing to check.

With two or more, open Settings › [**Claude**](settings.md#claude) after the first run. Each Account lists its Organizations, each with a switch. Home's is marked **⌂ Home** and stays on. Each other switch is on for a [Tracked organization](../concepts/organizations.md#tracked-and-excluded-organizations) and off for an Excluded one. Every Organization but Home starts with its switch off, so its usage is not counted until you track it.

At first MaxPrice also counts only one [Account](../concepts/organizations.md#accounts), one claude.ai login. It is the one that owns most of the sessions in Home's Organization, or, when you have already connected a session key that reads it, that key's Account. If Claude Code on this computer has run under another login too, that Account sits under **Not tracked** in Settings › Claude. Turn its switch on, or connect its session key, to count its usage.

If Claude Code here runs through a [Gateway](settings.md#gateways), such as CLIProxyAPI, rather than, or as well as, logging in directly, connect the Gateway in Settings › Gateways too. Its records tell MaxPrice [which Account and Organization each request used](../concepts/organizations.md#how-maxprice-knows-the-organization), since the session logs don't. An Account first seen through a Gateway also starts under **Not tracked**.

## After the first run

- On macOS and Windows, MaxPrice puts an icon in the menu bar or the notification area, and closing the window hides it while MaxPrice keeps running. [Tray and Popout](tray.md) covers both, and **Start at login**.
- To see several computers' usage together, [join a Hub](join-a-hub.md).
- To count Codex's usage too, turn ChatGPT on in [Settings](settings.md#tracking-a-provider).
