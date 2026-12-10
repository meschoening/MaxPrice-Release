# Hubs and the fleet

A Hub is an optional MaxPrice service that runs all the time on one of your machines. Each client you join to it shares its usage through it, so every machine's reports can show the whole fleet, and the Hub reads your claude.ai [usage limits](usage-limits.md) for all of them.

There are two Hubs, which do the same job: the [Hub tray app](../hub-tray-app/overview.md) on Windows or a Mac, and the [Headless Hub](../headless-hub/overview.md) on a Linux server or a Mac. Run one Hub for all your machines, and [only one on a Mac](../hub-tray-app/install.md#one-hub-per-mac).

## The fleet

The fleet is every machine joined to one Hub. A machine is one client, a Desktop client or a Headless client. The Hub names each machine after its hostname the first time it sees it, and keeps that name. You rename a machine at the Hub alone, in the Hub tray app's console or with [`maxprice-hub rename`](../../../hub/README.md#maxprice-hub-rename).

> [!NOTE]
> A Desktop client and a Headless client on the same machine are two machines to a Hub. [Join only one of them](../../../cli/README.md#a-desktop-client-on-the-same-machine).

## What a Hub does

- **It reads Claude's usage limits once for everyone.** While a client is connected, the Hub is the only thing that polls claude.ai, for every [Organization](organizations.md) its [session keys](usage-limits.md#the-claudeai-session-key) list. It keeps one key per claude.ai [Account](organizations.md#accounts), and each key reads its own Account's limits in every Organization the Account belongs to. It sends each reading to every client. Its console's [Accounts card](../hub-tray-app/popout-and-console.md#accounts) lists each Account with those Organizations. Its Popout and [Hub page](../headless-hub/hub-page.md) only count the keys and name no Account.
- **It gathers ChatGPT's limits from its clients.** A Hub never reads ChatGPT and holds no ChatGPT credential. Each client that tracks ChatGPT reports what its Codex homes read, and the Hub keeps the newest reading of each limit, for each Account in each workspace, from any machine and sends it to every client that tracks ChatGPT. Its console lists each ChatGPT login and how the machines using it are signed in to Codex, its Popout says when one is signed out, and its [Hub page](../headless-hub/hub-page.md#chatgpt) counts them. When every machine using a login is signed out of Codex, run `codex login` on one of them. The Hub can't sign in.
- **It keeps the fleet's usage.** Each client sends the Hub its usage, and the Hub keeps every machine's in one archive. Clients copy that archive back, so each one can report on every machine.
- **It reads your Gateways for everyone.** If Claude Code on your machines runs through a [Gateway](organizations.md#how-maxprice-knows-the-organization), such as CLIProxyAPI, instead of a direct login or as well as one, the Hub reads its records and keeps them for a week for every client, so each one learns which Account and Organization served its own requests. A client reads a Gateway it holds itself only while it has no Hub, can't reach it, or the Hub can't read that Gateway.
- **It shares what you set up once.** That is Account and Organization labels, ChatGPT workspace labels included, project merges, assigned sessions, machine names and Gateways. A ChatGPT Account takes no label.

## What a client sends

A client sends the Hub one Fleet event per request. Each holds when the request ran, its model, its token counts and cost, the full path of the directory it ran in, its project and session ids, and its Organization. A Codex request's event also names its Provider, ChatGPT, and the Service tier it asked for, when Codex recorded one. None holds your prompts, Claude's or Codex's replies, or any file.

While **Share usage events** is on, the client also sends each of its checkouts' Git `origin` remote and its place in the repository, so that [checkouts fold across machines](projects.md#repo-identity), and the project merges you make on it.

Whatever the switches, it sends:

- Its machine id and hostname.
- Its [Home membership](organizations.md#home-membership) for each Provider it tracks, which is Home's Organization with the id of the [Account](organizations.md#accounts) it counts there, never its email.
- The labels and session assignments you make on it.
- The limit readings it took itself.
- Each [Gateway](organizations.md#how-maxprice-knows-the-organization) it holds, once, and the Gateway records it read itself.

With [Send keys to the Hub](#send-keys-to-the-hub) on it also sends its claude.ai session keys.

While it tracks ChatGPT, it also sends a ChatGPT report after each reading. The report holds, for each Codex home, the id of the ChatGPT login it stands for, whether Codex is signed in there, and the workspace it has selected. It also holds the newest reading of each workspace the client read. It holds no Codex home's path, no email and no ChatGPT credential.

## The client's switches

A Desktop client joins a Hub in Settings › **Usage hub**, which has three switches, each on by default. The Headless client has the same three, as two settings and an option of [`maxprice hub join`](../../../cli/README.md#maxprice-hub-joinleave).

### Share usage events

**Share usage events** sends this machine's usage to the Hub. Turning it off stops sending. What was already sent stays on the Hub. This machine's own usage stays in its [Local archive](archive.md#the-local-archive) either way.

### Fleet replica

The **Fleet replica** is a copy of every machine's usage, kept on this machine. The Machine filter, grouping **by machine** and the machine columns need it. Turning it off deletes the copy.

It keeps both Providers' usage, but a machine shows only the Providers it tracks. A machine that doesn't track ChatGPT shows none of the fleet's Codex usage or ChatGPT limits, and shows them at once when you track ChatGPT.

### Send keys to the Hub

**Send keys to the Hub**, also called auto-heal, sends this machine's claude.ai session keys to the Hub, each one when the Hub holds no working key for its Account. A Hub with no key at all gets one from the first client that joins with it on. On the Desktop client it is a switch in Settings › Usage hub and in the Hub notice at the top of [Settings](../desktop-client/settings.md#notices). The Headless client turns it off with `--no-auto-heal`.

When you remove an Account's key at the Hub, the Hub records when. The client then sends this machine's key for that Account only if it was set after the removal, so a key you removed doesn't come straight back, while a new key pasted on any machine still does.

## Fallback polling

When a client can't use its Hub, it reads the usage limits from claude.ai itself, with its own session key, once a minute, and sends those readings up when it reconnects. It also reads any Gateway it holds itself, and sends those records up too. Settings › Usage hub says why, in a status that ends **polling locally**:

| Status                                                       | What it means                                                            |
| ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| **Hub unreachable — polling locally**                        | The Hub isn't running, or this machine can't reach its address           |
| **Hub has no working Claude key — polling locally**          | None of the Hub's session keys works, because they're missing or expired |
| **Hub password rejected — polling locally**                  | The Hub has a password, and this client's is wrong or missing            |
| **Hub version mismatch — update both apps; polling locally** | The Hub and the client use different versions of the Hub protocol        |

While the client can use its Hub, the status reads **Connected — hub is polling**.

## The network

### Tailnet

A Hub is meant to be reached over a tailnet, a private network between your own devices, made by [Tailscale](https://tailscale.com). By default a Hub listens on port 47100, on its machine's Tailscale addresses and on the machine itself, and nowhere else, so only your devices can reach it. A client names it by its Tailscale name or address, as `http://my-desktop.tailnet.ts.net:47100`.

A Hub can [listen on another address](../../../hub/README.md#bind-and-port) instead, but its traffic is not encrypted there. Settings › Usage hub shows a warning under an address that isn't a tailnet or loopback one, since [Send keys to the Hub](#send-keys-to-the-hub) may send your session keys to it.

### Hub password

A Hub can also require a Hub password, which each client enters once when it joins. It adds to the tailnet's protection and does not replace it. With no password set, any client that reaches the Hub can join.

## Versions

A client and its Hub must use the same version of the Hub protocol. A new release can change that version, so a client and a Hub on different releases may not match. Update the Hub and every client to the same release and they always do. Until then the client falls back to its own polling and reads **Hub version mismatch — update both apps; polling locally**. It reads your limits only with a [session key](usage-limits.md#the-claudeai-session-key) of its own, and shows none without one, and it sends the Hub no usage until both match.

## The Machine filter and grouping by machine

With a Hub and the Fleet replica, the Desktop client gains a **Machine** filter, a **by machine** grouping for the Live chart, and machine columns in its tables. Your own machine is marked **(this)**.

![The Live chart grouped by machine: each day's cost split between STUDIO-DESKTOP, travel-laptop and build-server](../../screenshots/hubs-live-by-machine.light.png "The Live chart, grouped by machine")
