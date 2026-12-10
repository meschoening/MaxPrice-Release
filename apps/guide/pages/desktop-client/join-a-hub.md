# Join a Hub

Join the Desktop client to a [Hub](../concepts/hubs.md) to see the usage of every computer you run Claude Code or Codex on, and to let the Hub read your claude.ai usage limits for all of them. ChatGPT's limits come from what the Hub's machines report. Joining takes the Hub's address, and its password if it has one.

## Before you join

You need a Hub running on a computer that stays on: the [Hub tray app](../hub-tray-app/overview.md) on Windows or a Mac, or the [Headless Hub](../headless-hub/overview.md) on a Linux server or a Mac. Each computer reaches it over your [tailnet](../concepts/hubs.md#tailnet), so this computer must be on the same one.

The Hub's address is its computer's Tailscale name or address and the port, as `http://my-desktop.tailnet.ts.net:47100`. The Hub tray app's console shows it as the Access card's **Address**, as [Join clients](../hub-tray-app/join-clients.md) describes.

> [!NOTE]
> A Hub counts the Desktop client and the [Headless client](../headless-client/overview.md) on one computer as two machines. Join only one of them.

## Join

1. Open Settings › **Usage hub**.
2. Type the Hub's address. Without `http://` MaxPrice adds it, and without a port it uses 47100.
3. If the Hub has a [Hub password](../concepts/hubs.md#hub-password), type it in **hub password**. Otherwise leave that field blank.
4. Choose **Connect**.

The status line above the address reads **Connected — hub is polling** once the Hub answers.

![Settings › Usage hub: Connected — hub is polling, the Hub's address, the password field with Save and Disconnect, and the three switches, Send keys to the Hub, Share usage events and Fleet replica, each on](../../screenshots/join-a-hub-connected.light.png "Settings › Usage hub, connected")

The first time, MaxPrice copies the other machines' usage from the Hub, and a **Syncing fleet history** bar shows how far it has got. Once it is done, every report can show each machine's usage. Live's chart can be grouped **by machine**, and a [**Machine** filter](../concepts/hubs.md#the-machine-filter-and-grouping-by-machine) appears.

While you are joined, [Settings › Claude](settings.md#claude) shows the state of the Hub's [session keys](../concepts/usage-limits.md#the-claudeai-session-key), not this computer's. Each Account reads **Connected through the Hub**, **Key expired at the Hub** or **No key at the Hub**, and says whether this machine also holds a key. While the Hub is connected, a notice at the top of Settings, **Limits come from the Hub**, names the Hub and carries the **Send keys to the Hub** switch, the same one as in Usage hub. Keep a key of your own anyway. This computer reads your limits with it whenever it [can't use the Hub](../concepts/hubs.md#fallback-polling), and with Send keys to the Hub on it gives the Hub its key for any Account the Hub holds no working key for.

## The three switches

Under the password are three switches, each on by default: [Send keys to the Hub](../concepts/hubs.md#send-keys-to-the-hub), [Share usage events](../concepts/hubs.md#share-usage-events) and [Fleet replica](../concepts/hubs.md#fleet-replica). Leave them on unless you have a reason not to. [Hubs and the fleet](../concepts/hubs.md#the-clients-switches) explains what each one does and what turning it off changes.

> [!WARNING]
> If the address isn't a tailnet or loopback one, MaxPrice warns under it. Traffic to a Hub isn't encrypted, and with **Send keys to the Hub** on your session key may be sent to that address. Join a Hub over your tailnet.

## Change the address or password

Edit the address and choose **Save**. Leave the password field blank to keep the password MaxPrice already has, or type a new one. MaxPrice keeps the address in its settings file, `settings.json`, and the password in the system's keychain.

A Hub's password is set on the Hub's computer, not here, in the Hub tray app's console or with [`maxprice-hub password set`](../../../hub/README.md#the-hub-password) on a Headless Hub.

## Leave the Hub

Choose **Disconnect**. MaxPrice forgets the address and the password, stops syncing, and reads your limits with its own session key again. What this computer already sent stays on the Hub.

## If it doesn't connect

The status line says what is wrong, each ending **polling locally**: the Hub is unreachable, has no working claude.ai key, rejected the password, or runs a different version. [Troubleshooting](troubleshooting.md#the-hub-doesnt-connect) covers each one.
