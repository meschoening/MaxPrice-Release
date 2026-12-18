# Usage limits

Claude plans limit how much you can use in a 5-hour window and in a week. MaxPrice reads those limits from claude.ai and shows them as claude.ai reports them. It never estimates a limit from your usage. ChatGPT plans limit Codex too, and once you track ChatGPT MaxPrice reads [ChatGPT's limits](#chatgpts-limits) through Codex.

A plan has up to three usage limits, each with how much of it you have used and when it resets:

- The **5-hour limit**.
- The **weekly limit**.
- On some plans, a model-scoped weekly limit, which caps one model for the week.

MaxPrice reads them from claude.ai about once a minute, for every [Tracked organization](organizations.md#tracked-and-excluded-organizations) whose limits can be read. With a [Hub](hubs.md), the Hub reads them for every machine.

Some plans have no 5-hour limit. For them claude.ai reports only the weekly limits, and MaxPrice shows no 5-hour limit and says so where one would be.

The limits show as meters in Live's [Limits](../desktop-client/live.md#limits), **5-hour**, **Weekly** and **Weekly ·** the model. The Popout shows the most used of them in large type and the others as rows, **5-hour limit** and **Weekly limit**. With two or more Accounts tracked and a Scope of two or more Memberships, each Membership's limits show on their own row on Live, and the Popout starts with the most used Membership's and gives the next three a row each. The Popout shows the model-scoped weekly limit once you turn on **Model limit in the tray popout** in Settings › Claude, under the Accounts. The switch is there only when your plan has such a limit.

A usage limit covers all your work, so no filter narrows one. The Project, Model and Machine filters change cost and tokens, never a limit. Each [Membership](organizations.md#memberships) has its own limits, and MaxPrice never adds two Memberships' limits together.

## The claude.ai session key

Reading Claude's limits takes a claude.ai session key, your own or your Hub's while you are joined to one. With neither, the limit meters don't show and MaxPrice records no limit readings. ChatGPT's limits need no key, and neither do cost and tokens. A client joined to a Hub still uses its own key whenever it has to [poll by itself](hubs.md#fallback-polling).

The key is the `sessionKey` cookie of a browser signed in to claude.ai, a value starting `sk-ant-sid01-`. To copy it, sign in at claude.ai, open the browser's developer tools, then Application (Chrome, Edge) or Storage (Firefox), Cookies, `https://claude.ai`, and copy the value of `sessionKey`. It is not Claude Code's OAuth token, which starts `sk-ant-oat`.

Each Account has its own key. In the Desktop client, choose **Connect** on the Account in [Settings › Claude](../desktop-client/settings.md#connecting-an-account), or **+ Add account**, paste it and choose **Connect**. The Desktop client keeps each Account's key in the system keychain. The [Headless client](../../../cli/README.md#maxprice-key-setlistremove) and the [Headless Hub](../../../hub/README.md#the-session-key) each have a `key set` command, and the Hub tray app's console has a Claude account card, or an Accounts card once it knows several Accounts.

> [!CAUTION]
> The session key signs in to your whole claude.ai account. Don't share it, and paste it only into MaxPrice.

The key expires every few weeks. Live's Limits then reads **Key expired**. Copy a new key and connect again.

## ChatGPT's limits

Once you [track ChatGPT](../desktop-client/settings.md#tracking-a-provider), MaxPrice reads each ChatGPT Membership's limits in two ways:

- **From Codex's logs.** Codex writes its limits into a thread's log as it works, and MaxPrice reads them with the usage. This needs no login and no Codex to start.
- **From Codex itself.** Every 5 minutes, for each Codex home, MaxPrice starts Codex's own app-server for a moment, asks it for that home's login and limits, and stops it. This read needs Codex 0.154.0 or later, as [Settings › Data › Codex](../desktop-client/settings.md#codex) explains.

MaxPrice holds no ChatGPT credential. It never opens Codex's login, never asks for a ChatGPT password or token, and never signs in or out. Only Codex touches the login.

Each limit is named by its length, as **5-hour** and **Weekly**. A plan shows only the limits it reports. MaxPrice shows a plan's own limits alone. ChatGPT also reports limits it keeps for one model or one feature, and the **Credit limit**, the cap a workspace sets on one member's credits, which only the read through Codex sees. MaxPrice reads and keeps those, and with a Hub passes them on, but shows them nowhere and leaves them out of the order and the tray's figure. A workspace with nothing else to show reads as credits only while it has credits, and otherwise as no supported limit. Credits, a workspace's prepaid balance, are not a limit. [Live](../desktop-client/live.md#credits) lists them apart, under **Credits**, in whole credits and never in dollars.

MaxPrice shows the newest reading of each limit, from either way of reading and, with a Hub, from any machine. A ChatGPT reading is never greyed, since it was true when it was read, but once it is older than 15 minutes it says so, as **read 40m ago**. A limit whose reset has passed with nothing read since shows **—**, never 0%. While Codex is signed in to a workspace's Account but none of that Account's Codex homes has the workspace selected, the workspace keeps its last reading and adds [**Not readable now**](../desktop-client/live.md#chatgpts-limits). With a Hub, that means no Codex home on any machine connected to it now.

When Codex is signed out, its login expired, or it uses an API key, MaxPrice can't read through Codex, and limits come from Codex's logs alone until you run `codex login` in a terminal. Nothing in MaxPrice signs in for you.

### The macOS keychain prompt

A Codex home whose `config.toml` sets `cli_auth_credentials_store` to `"keyring"` or `"auto"` keeps its login in the macOS keychain, not in a file. Every Codex that OpenAI ships reads the others' login there without asking. A Codex OpenAI didn't sign, such as one built from source, is different: when it signed in and MaxPrice starts another Codex, or the other way round, macOS asks whether "codex" may use your confidential information stored in "Codex Auth". The prompt names Codex, never MaxPrice.

Codex waits for your answer, and so does MaxPrice, starting no other Codex for that home meanwhile. After 30 seconds it says **Codex has not answered**. There are two ways out:

- Choose **Always Allow** on the prompt, with your login keychain password. That read goes through, and no later one asks. **Allow** lets only that one through.
- Point MaxPrice at the Codex you signed in with: **Change…** in [Settings › Codex](../desktop-client/settings.md#codex), or `maxprice settings set codex-binary <path>` on the [Headless client](../../../cli/README.md#chatgpts-limits-and-codexs-app-server). MaxPrice stops the waiting Codex and reads again with that one at once.

**Deny** makes Codex answer as if it were signed out, so the Account reads **Codex signed out**, and MaxPrice says a Deny may be why. The next read, 5 minutes later, asks again. MaxPrice reads only that one setting of `config.toml`, on a Mac, and never the login itself. A home that keeps its login in a file, and every home on Windows and Linux, never meets the prompt.

A [Hub](hubs.md#what-a-hub-does) never reads ChatGPT. Each client that tracks ChatGPT reports what it read, and the Hub keeps the newest reading of each limit, for each Account in each workspace, from any machine.
