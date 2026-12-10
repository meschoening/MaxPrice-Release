# Join clients

Each machine you run Claude Code on joins the Hub through its client, a [Desktop client](../desktop-client/overview.md) or a [Headless client](../headless-client/overview.md). Join one client per machine. [Hubs and the fleet](../concepts/hubs.md) explains what a client then shares, and the switches that choose it.

Before you start, check three things:

- The Hub's Popout reads **Online**, and on Windows the [firewall step](install.md#let-it-through-the-windows-firewall) is done.
- The machine is on the same tailnet as the Hub's computer.
- The client runs [the same release](../concepts/hubs.md#versions) as the Hub.

## The Hub's address

A client names the Hub by a URL: `http://`, the Hub computer's address on your tailnet, and the Hub's port, 47100 unless you [changed it](install.md#where-the-hub-listens). The console's Access card shows the address and the port as its **Address** row, such as `100.101.102.103:47100`, and so does its header once the window is wide enough.

Either the computer's Tailscale address or its Tailscale name works. A name such as `http://my-desktop.tailnet.ts.net:47100` keeps working if the address changes. A client on the Hub's own computer can use `http://127.0.0.1:47100` too.

## From a Desktop client

In the Desktop client's Settings › **Usage hub**, enter the Hub's URL, and its Hub password if it has one, then choose **Connect**. The status line reads **Connected — hub is polling** once the Hub answers. [Join a Hub](../desktop-client/join-a-hub.md) has the whole step.

## From a Headless client

On the server, join with [`maxprice hub join`](../../../cli/README.md#maxprice-hub-joinleave), giving it the Hub's URL, and its Hub password when the Hub has one.

## What the Hub shows

A client that has joined appears in the console's [Machines card](popout-and-console.md#machines), named after its hostname, and reads **live** while it is connected. The Popout counts it among its **connected clients**. Its usage then reaches the Hub's archive, and each client copies the whole fleet's usage back from it.

Rename the machine from its row's **⋯** menu, if its hostname isn't the name you want.

If the Hub has no session key yet, the first client that joins with Send keys to the Hub on sends it its own, and the Popout's claude.ai row goes away, since the key works. A client that uses another claude.ai Account sends that Account's key too, and the console's [Accounts card](popout-and-console.md#accounts) lists it beside the first. A client that holds a [Gateway](popout-and-console.md#gateways) sends it up once, and the Hub drains it from then on.

## With a Hub password

When the Hub has a Hub password, a client joins only with it, and enters it once. After you change the password in the console's [Access card](popout-and-console.md#access), each client reads **Hub password rejected — polling locally** until you enter the new one in it.

## Leaving

A Desktop client leaves the Hub with **Disconnect** in Settings › Usage hub, and a Headless client with [`maxprice hub leave`](../../../cli/README.md#maxprice-hub-joinleave). What the machine already shared stays on the Hub, and its row stays in the Machines card. To delete that usage from the Hub too, use **Purge…** on its row.

## Moving the fleet to another Hub

To move the fleet from the Hub tray app to a [Headless Hub](../headless-hub/overview.md), quit the Hub tray app, copy its data dir, `%APPDATA%\maxprice-hub` on Windows or `~/Library/Application Support/maxprice-hub` on a Mac, and restore the copy onto the Headless Hub before its first start. The [Headless Hub's manual](../../../hub/README.md#moving-a-fleet-to-another-hub) has the whole procedure, from the backup to pointing every client at the new address.
