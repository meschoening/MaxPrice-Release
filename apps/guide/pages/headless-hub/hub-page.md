# The Hub page

The Hub page is a read-only web page that shows how a [Headless Hub](overview.md) is doing. Whoever runs the Hub publishes it through their own web server, so that you can check the Hub from a browser without signing in to its server. It shows the facts the Hub tray app's [Popout](../hub-tray-app/popout-and-console.md) reads, in the same words, and nothing on it changes the Hub.

![The Hub page: the MaxPrice Hub header with the host it was reached at, then one card with the Hub, Claude, Access and Machines facts](../../screenshots/hub-page.light.png "The Hub page")

## What it shows

The header reads **MaxPrice Hub**, with the address your browser reached the page at. Below it, one card holds four facts, each a title over its value: **Hub**, **Claude**, **Access** and **Machines**. All but Machines have a coloured dot. A fifth, **ChatGPT**, follows Claude once the Hub knows a ChatGPT Account. They sit side by side on a wide window and wrap onto more lines on a narrow one. The footer reads **Read-only · refreshes every 5 s**, and the Hub's version once the first reading arrives.

### Hub

This fact says whether the Hub can do its job for the fleet.

| Reads               | What it means                                                                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Online**          | The Hub is running, and listens beyond its own machine, as on your [tailnet](../concepts/hubs.md#tailnet), so clients can join it                                                            |
| **Local only**      | The Hub is running, but only its own machine can reach it, so no other machine can join. It is grey when it was set up that way, and amber while it waits for its network, such as Tailscale |
| **Event sync down** | Clients can reach the Hub, but its archive of the fleet's usage did not load, so they can't share their usage through it                                                                     |
| **Not responding**  | The page could not get a reading, because the Hub has stopped or the web server can't reach it. The other facts go grey and read **—** until a reading comes back                            |
| **Starting…**       | The page is waiting for its first reading                                                                                                                                                    |

### Claude

This fact says whether the Hub can read your claude.ai [usage limits](../concepts/usage-limits.md). The Hub keeps one session key per claude.ai Account. With one key, it reads:

| Reads            | What it means                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| **Connected**    | The Hub's [session key](../concepts/usage-limits.md#the-claudeai-session-key) works, and it reads the limits |
| **No key**       | The Hub has no session key, or has just started and is waiting for claude.ai's first answer                  |
| **Key expired**  | claude.ai no longer accepts the Hub's session key                                                            |
| **Poll failing** | The Hub has a key, but it can't read the limits with it, as when it can't reach claude.ai                    |

With keys for several Accounts, it counts them and names none, since the page is public to whoever can reach it:

| Reads                                                    | What it means                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **3 connected**                                          | Every key works                                                                            |
| **1 key expired**, **1 poll failing**, **1 needs a key** | One Account's key doesn't work, or the Hub has none for an Account the fleet's usage names |
| **2 need a key**                                         | More than one Account's key doesn't work, or is missing                                    |
| **No key works**                                         | Every key has expired or is missing, in red                                                |

While none of the Hub's keys works, each client [reads the limits itself](../concepts/hubs.md#fallback-polling), with its own keys.

### ChatGPT

This fact shows once a client that tracks ChatGPT has reported a ChatGPT login. The Hub holds no ChatGPT key, so the fact counts logins, never keys, and names none. It says how the machines using each login are signed in to Codex, as their clients report it.

| Reads                        | What it means                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **1 signed in**              | A connected machine using each login is signed in to Codex, and reads its limits                                                     |
| **1 signed out**             | Every machine using a login is signed out of Codex, in amber. Its limits come from Codex's logs until one of them runs `codex login` |
| **No Codex**, **1 no Codex** | No machine using a login has a Codex new enough to read limits with, in amber. It reads **No Codex** when that is so of every login  |
| **Logs only**                | No connected machine reports any login, so its readings come from what its clients' logs read                                        |

Each counts only the logins it describes, so **1 signed out** may sit beside others signed in. `maxprice-hub status` lists each login on its own row.

![The Hub page with its ChatGPT fact: Hub Local only, Claude 2 connected, ChatGPT 1 signed out in amber, Access No password and Machines 3 clients](../../screenshots/hub-page-chatgpt.light.png "The Hub page, with ChatGPT")

### Access

This fact says whether the Hub asks clients for a [Hub password](../concepts/hubs.md#hub-password). It reads **Password set**, or **No password**, in amber, when any client that can reach the Hub may join it. The Hub password does not protect this page. The web server that publishes the page decides who may see it.

### Machines

This fact counts the clients connected to the Hub now, as **3 clients**. Each is a [Desktop client](../desktop-client/overview.md) or a [Headless client](../headless-client/overview.md). A machine whose client is not running, or that can't reach the Hub, isn't counted.

## How it refreshes

The page reads the Hub every 5 seconds while its tab is showing. In a background tab it pauses, and it reads again as soon as you come back. A failed reading shows at once as **Not responding**, and the next reading that works brings the facts back. When the Hub is updated to a new version, the page reloads itself.

The browser tab shows the Hub fact too. Its title reads it, as **Online · MaxPrice Hub**, and once the first reading arrives, its icon has the Hub fact's coloured dot.

## What it doesn't show

The page shows no usage, costs or limits, no machine names, no clients' addresses, no [Organizations](../concepts/organizations.md), and nothing about the session keys but how many work. It never shows an Account or its label. To see usage, use a client, the [Desktop client](../desktop-client/overview.md) or the [Headless client](../headless-client/overview.md).

## For the Hub's operator

The Hub serves the page only to its own machine. A web server on that machine publishes it at the Hub page URL you set, and decides who may see it. [Publish the Hub page](../../../hub/README.md#publish-the-hub-page) has the steps and the snippet, and the page's own section, [The Hub page](../../../hub/README.md#the-hub-page), says what it answers. The data behind the page also includes the addresses the Hub listens on and the counters of its fleet archive, so anyone who can see the page can read those. With no web server, an SSH tunnel to the Hub's machine opens it in your own browser.

[`maxprice-hub status`](../../../hub/README.md#maxprice-hub-status) prints the same facts, as rows, in the Hub's terminal, with the Hub's own details beside them. Once the Hub holds several keys it prints one line per key, with its fix.
