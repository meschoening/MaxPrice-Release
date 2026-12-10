# Troubleshooting

Start with the Popout. Its first line says whether the Hub is running and reachable, and it lists a claude.ai row while the Hub can't read all your usage limits. The console's Needs attention card shows any warning in full.

## A client reads "Hub unreachable — polling locally"

The client can't reach the Hub at the URL it was given. Open the Hub's Popout, and go by the Hub's state:

- **No icon.** First check that [it isn't hidden](#the-icon-is-missing). If it isn't there either, the Hub isn't running. Start **MaxPrice Hub** from the Start menu, or from Applications on a Mac.
- **Local only.** Nothing off the Hub's computer can reach it. The console's Needs attention card says why, with either the [Windows Firewall warning](#windows-firewall-is-blocking-tailnet-connections) or [no tailnet interface](#no-tailnet-interface). With neither, and a grey dot, the Hub's `hub.json` sets `bind` to `loopback`, which [serves this computer alone on purpose](install.md#where-the-hub-listens).
- **Online.** The Hub is reachable on the tailnet, so look at the client. Check that [its URL](join-clients.md#the-hubs-address) matches the **Address** row on the console's Access card, port included, and that the client's machine is signed in to the same tailnet.

## Other client statuses

A Desktop client's Settings › Usage hub gives the reason it is polling by itself:

| Status                                                       | What to do                                                                                                                         |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Hub has no working Claude key — polling locally**          | Give the Hub a new session key, as [the claude.ai row](#the-claudeai-row-reads-key-expired-no-key-or-poll-failing) below describes |
| **Hub password rejected — polling locally**                  | Enter [the Hub's current password](join-clients.md#with-a-hub-password) in the client                                              |
| **Hub version mismatch — update both apps; polling locally** | [Update](update-and-quit.md#update) the Hub and the client to the same release                                                     |

## Windows Firewall is blocking tailnet connections

The Hub runs, but Windows Firewall drops connections to it from other machines. Choose **Allow through firewall…** in the console's Needs attention card, then **Yes** at the Windows prompt, as [Install](install.md#let-it-through-the-windows-firewall) describes. If you chose **No**, the warning stays, so choose the button again.

## No tailnet interface

> No tailnet interface — the hub is serving loopback only. It will bind Tailscale automatically as soon as it connects.

Tailscale isn't connected on the Hub's computer, so the Hub serves the computer alone. Start Tailscale and sign in. Within about 10 seconds the Hub binds the tailnet on its own, and the Popout reads **Online**. There is nothing to restart.

## The claude.ai row reads Key expired, No key or Poll failing

- **Key expired** means claude.ai refused the session key, which happens when that browser session ends. Paste a new key with **Replace key…** in the console's Needs attention card, in the [Claude account card](popout-and-console.md#claude-account), or on that Account's row of the [Accounts card](popout-and-console.md#accounts) when the Hub has several. A client with Send keys to the Hub on sends the Hub its own key for that Account when its own works, unless you removed the Account's key at the Hub after that key was set.
- **No key** means the Hub has no session key. Set one the same way, or join a client with Send keys to the Hub on.
- **Poll failing** means the Hub couldn't read your limits from claude.ai, for a reason other than the key, such as the computer's network. It keeps trying once a minute, and the row recovers on its own when a read succeeds.

With keys for several Accounts the row counts them instead, as in **1 key expired**, **2 need a key** or **No key works**. The console's [Accounts card](popout-and-console.md#accounts) lists the Accounts that need a key first, each with what it needs.

## ChatGPT reads signed out

**ChatGPT · 1 signed out** in the Popout, and **Account user-… is signed out of Codex** in the console's Needs attention card, mean every machine using that ChatGPT login reports Codex signed out of it. Until one of them signs in again, ChatGPT's limits come from Codex's logs alone. The Hub can't sign in. Run `codex login` in a terminal on a machine that uses that login, and its client reports the login again within 5 minutes.

## The Hub reads Not responding

The console can't reach its own Hub. Its Needs attention card says so, with **Restart hub**, and the other cards grey what the Hub last said. If a restart doesn't bring it back, most often the Hub couldn't start because another program holds its port, 47100. One example is a second Hub on the same computer, such as [a Headless Hub on the same Mac](install.md#one-hub-per-mac). The [log](#the-log) says what held it. Quit the Hub tray app, stop that program or [change the port](install.md#where-the-hub-listens), and start the Hub tray app again.

## The Hub reads Stopped

The Hub stopped after it had started. Choose **Restart hub**, in the Popout or in the console's Needs attention card. It restarts the whole app, and clients reconnect on their own. If it keeps stopping, the [log](#the-log) says why.

## The Hub reads Event sync down

> The fleet event archive failed to load

The Hub still reads your usage limits, but no client can send it usage. Choose **Restart hub** in the console's Needs attention card, or quit the Hub tray app from the Popout and start it again. If the warning comes back, the [log](#the-log) says why the archive didn't load.

## Starts at login reads No — not registered

This row is Windows only. The Hub couldn't register itself to start at login, so it won't start after a restart of Windows. It tries again each time it starts, so quit it and start it again from the Start menu. If the row still reads the same, the [log](#the-log) says why.

## Updates reads Check failed

The Hub couldn't get an answer from its update channel, because of the network or the channel itself. Choose **Try again**. If it keeps failing, the reason is in the [log](#the-log). You can always [install a release by hand](update-and-quit.md#installing-by-hand).

## The icon is missing

- **macOS.** When the menu bar has more icons than room, macOS hides the ones that don't fit, and on a Mac with a notch an icon can sit behind it. Quit a menu-bar app you don't need. On macOS 26 or later, also check that MaxPrice Hub is on under **Allow in the Menu Bar** in System Settings › Menu Bar.
- **Windows.** On Windows 11, a new tray icon goes into the overflow, behind the **^** arrow at the right of the taskbar. To keep it in sight, drag it onto the taskbar, or turn on **MaxPrice Hub** under Settings › Personalization › Taskbar › Other system tray icons.

## The log

The Hub tray app writes its log to `%APPDATA%\com.maxprice.hub\logs\hub.log` on Windows, and `~/Library/Application Support/com.maxprice.hub/logs/hub.log` on a Mac, the Hub's own lines included. Where the console's messages say "the reason is in hub.log", this is the file.
