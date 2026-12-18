# Troubleshooting

Find what you see below. Most problems show their own message, and each has a fix here.

## The log

MaxPrice writes what happens to `logs/sidecar.log`, in its [data folder](../concepts/archive.md#desktop-client). Each start opens with a line naming the version. At 5 MB the log becomes `sidecar.log.1`, and only that one older copy is kept. When you ask for help with a problem, the log from around that time is the most useful thing to send.

## MaxPrice couldn't start

**MaxPrice couldn’t start** means its data engine didn't come up. **MaxPrice is still starting** means it is taking longer than a usual start, which can happen on a first run with many logs to read. A line under it says how far it got.

- Choose **Try again**, which restarts MaxPrice and its engine.
- Choose **Check for updates**, in case a newer version fixes it. A first click checks. If it finds one, a second click on **Update to** installs it.
- If it fails again, look at the end of the log.

## The engine stopped

**MaxPrice’s engine stopped** means the data engine quit while MaxPrice was running, so nothing in the window can update. Under it, in plain type, is the reason the engine exited, as it was logged.

![The MaxPrice’s engine stopped page, with the reason the engine exited and the Relaunch, Check for updates and Quit MaxPrice buttons](../../screenshots/troubleshooting-engine-stopped.light.png "The engine stopped page")

Choose **Relaunch**, which restarts MaxPrice and its engine and opens the window. MaxPrice never restarts the engine by itself. On macOS and Windows the [Popout](tray.md#the-popout) says **MaxPrice’s engine stopped — relaunch to start it again.** and has a **Relaunch MaxPrice** button that does the same.

If it keeps stopping, check for updates from the same page and look at the log.

## The numbers stop changing

The status beside the pages in the top bar tells you whether MaxPrice is up to date:

- **Live on this machine**, or **Live from 3 machines** with a Hub. All is well.
- **Reconnecting**, then **Offline**. The window lost contact with the engine. Once it is Offline, a strip under the top bar says **The engine isn’t answering.** and the time the figures on screen are from. Choose **Reconnect** to try again at once. It keeps retrying either way, and the strip goes when the engine answers. If it stays offline, quit MaxPrice and start it again.
- **Catching up**. The engine is busy, so the numbers may lag for a while. It clears by itself.
- **Watcher stalled**. MaxPrice isn't seeing new log lines as Claude Code writes them. Refresh by hand, or restart MaxPrice.

Click the status for [Connections](filters.md#the-status-and-connections), which says when new usage last arrived, and choose **Refresh**, or press Shift+R, to refresh by hand.

On macOS and Windows, **MaxPrice isn't responding — open the window to retry.** in the Popout means the engine didn't answer it. Open the window to see why.

## No usage shows

- **No Claude usage data yet** on Projects, and three steps on Live. MaxPrice found no usage in the folders it reads, and [No usage yet](first-run.md#no-usage-yet) says what to do.
- **A report is empty, but others aren't.** The [filters](filters.md) leave nothing. Widen the chart's span on Live or the Date range on Projects, or clear the Project, Model and [Machine](../concepts/hubs.md#the-machine-filter-and-grouping-by-machine) filters.
- **Some usage is missing.** It may belong to an [Excluded organization](../concepts/organizations.md#tracked-and-excluded-organizations), whose usage MaxPrice drops on purpose. Track it in [Settings › Claude](settings.md#claude). It may belong to another claude.ai login than the ones MaxPrice counts. Since its first launch or a Reset, MaxPrice counts one [Account](../concepts/organizations.md#accounts) until you track another, which sits under **Not tracked** in Settings › Claude until you do. Or Claude Code may have deleted the logs before MaxPrice first read them, and those can't be counted. Codex's usage counts only while ChatGPT is tracked, from the Codex homes listed under [Codex data paths](settings.md#codex-data-paths).
- **A Settings warning reads No Claude data paths configured.** Every folder was removed from **Claude data paths**. Add one, or choose **Reset to defaults** in Settings › Reset.

## Usage limits don't show

- **Key expired** in Live's Limits, or **Claude session expired** in the top bar. claude.ai session keys expire every few weeks. Open the Membership's row, or look under its limits with one Membership. **Reconnect** there opens that Account's Connect in Settings, and [Settings](settings.md#notices) opens with a notice at the top that names each Account that needs reconnecting. Choose **Reconnect** on the Account, or its name in the notice, and paste a fresh [session key](../concepts/usage-limits.md#the-claudeai-session-key) from a browser signed in as that Account.
- **claude.ai didn't accept this key.** when you connect. The key was mistyped, cut short or has expired. Copy it again, the whole `sessionKey` value.
- **This is a Claude Code token, not a claude.ai session key.** when you connect. You pasted Claude Code's own token. Paste the `sessionKey` cookie from your browser instead.
- **Couldn't reach Anthropic — check your connection and try again.** This computer couldn't reach claude.ai.
- **This plan has no 5-hour limit.** in Live's Limits. claude.ai reports no 5-hour limit for that plan, as for some Ultra plans. Its weekly limits still show.
- **Not readable right now** in Live's Limits. claude.ai doesn't let this key read that Organization's limits, or gave no reading.
- **Not connected**, or **No Account is connected.** No key reads that Account, and [Connect your claude.ai account](first-run.md#connect-your-claudeai-account) says how to add one.
- **Codex signed out** on a ChatGPT Account in [Settings](settings.md#chatgpt), and in the top bar. Codex's login for it expired, was signed out, or is an API key. ChatGPT's limits come from Codex's logs until you run `codex login` in a terminal. MaxPrice then reads them again within 5 minutes.
- **Codex has not answered** on a ChatGPT Account, and in the top bar, on a Mac. That Codex home keeps its login in the macOS keychain, and macOS is probably asking whether "codex" may use it, in a prompt that names Codex, not MaxPrice. Choose **Always Allow** on it, with your login keychain password, or choose **Change…** in [Settings › Codex](settings.md#codex) and pick the Codex you signed in with. [The keychain prompt](../concepts/usage-limits.md#the-macos-keychain-prompt) says when it appears.
- **Codex signed out** right after a keychain prompt on a Mac. Choosing **Deny** looks to MaxPrice like a signed-out Codex, and the next read asks again 5 minutes later. Choose **Always Allow** that time, or pick the Codex you signed in with in [Settings › Codex](settings.md#codex).
- **No Codex to read limits with** or **Codex is too old to read limits**. MaxPrice found no Codex to start, or one older than 0.154.0. Install a newer Codex, or pick one with **Choose Codex…** in [Settings › Codex](settings.md#codex).
- **No Codex home found**. MaxPrice found no Codex home to read. Choose **Add a Codex data path** in [Settings](settings.md#chatgpt) and pick the folder Codex keeps its sessions in.

## The Hub doesn't connect

Settings › Usage hub says why your [Hub](../concepts/hubs.md) doesn't connect. Each status ends **polling locally**, because MaxPrice [reads your limits itself](../concepts/hubs.md#fallback-polling) until it can use the Hub.

| Status                                                       | What to do                                                                                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Hub unreachable — polling locally**                        | Check that the Hub is running, that both computers are on your [tailnet](../concepts/hubs.md#tailnet), and that the address and port are right   |
| **Hub password rejected — polling locally**                  | Type the Hub's password again and choose **Save**                                                                                                |
| **Hub has no working Claude key — polling locally**          | Give the Hub a fresh session key, or leave [Send keys to the Hub](../concepts/hubs.md#send-keys-to-the-hub) on so this computer sends it its own |
| **Hub version mismatch — update both apps; polling locally** | [Update](update.md#with-a-hub) the Hub and this computer to the same release                                                                     |

**Fleet event sync is unavailable on this hub** means the Hub reads limits but can't sync usage. Update the Hub if it is older than this computer's MaxPrice. Otherwise check its console and restart it.

## A model is unpriced

An **unpriced** chip means MaxPrice has no price for one of your models, so its calculated cost is $0. Choose **Refresh prices** in Settings › Pricing. If it stays unpriced, it needs a MaxPrice [update](update.md), as [Unpriced models](../concepts/cost-modes.md#unpriced-models) explains.

## Windows won't run the installer

SmartScreen shows **Windows protected your PC** because the installer is not code-signed. Click **More info**, then **Run anyway**, as [Install](install.md#windows) describes.

## Start over with the settings

**Reset to defaults**, in Settings › Reset, puts every setting back to its default and disconnects from your Hub. That includes your [Home](../concepts/organizations.md#home) and the Accounts and Organizations you track. Set them again in [Settings](settings.md#accounts), with the switches under **Claude** and, once there are two or more Accounts, the **Home membership** menu. To rebuild the Local archive from the logs instead, see [Starting the archive over](../concepts/archive.md#starting-the-archive-over).
