# The Popout and the console

The Hub tray app has two parts. The Popout opens from its icon in the Windows tray or the macOS menu bar and shows the Hub's state. The console is the window where you run the Hub. Closing the console only hides it. The Hub keeps running until you [quit](update-and-quit.md#quit) it.

## The Popout

Click the icon, with either button, to open the Popout. Click anywhere else, or press Esc, to close it.

![The Popout: MaxPrice Hub, Online in large type, 3 connected clients, then Access No password, then the Open and Quit buttons](../../screenshots/hub-tray-popout.light.png "The Popout")

It starts with the Hub's state, in large type beside its dot. The state says whether the Hub is running and whether the rest of the fleet can reach it. **Online** means both. The other states are **Starting…**, **Local only**, **Event sync down**, **Not responding** and **Stopped**. The [Hub page](../headless-hub/hub-page.md#what-it-shows), which the Headless Hub publishes, explains each, and [Troubleshooting](troubleshooting.md) says what to do about the ones that need you.

The line under it counts the clients connected to the Hub now, as **3 connected clients**. A machine that has joined but is asleep or offline isn't counted. While the Hub is starting, or isn't answering, the count is a dash, since there is nothing current to show.

Below that, the Popout lists only what needs doing, and nothing when all is well:

- **claude.ai** shows while the Hub's session keys don't all read your usage limits. With one key it reads **Key expired**, **Poll failing** or **No key**. With keys for several claude.ai [Accounts](../concepts/organizations.md#accounts) it counts them and never names one: **1 key expired**, **1 poll failing** or **1 needs a key** when one doesn't work, **2 need a key** when more don't, and **No key works**, in red, when every key has expired or is missing. An Account the fleet's usage names but the Hub holds no key for counts as needing one.
- **ChatGPT** reads **1 signed out** while every machine using a ChatGPT login is signed out of Codex. The Hub can't sign in. To fix it, run `codex login` on a machine using that login.
- **Access** reads **No password** while the Hub has no Hub password.

![The Popout on a fleet with a ChatGPT login signed out: MaxPrice Hub, Online in large type, 3 connected clients, then ChatGPT 1 signed out and Access No password, each with an amber dot, then the Open and Quit buttons](../../screenshots/hub-tray-popout-chatgpt.light.png "The Popout, a ChatGPT login signed out")

Two buttons follow:

- **Open** opens the console.
- **Quit** quits the app, and the Hub with it.

When the Hub has [stopped](troubleshooting.md#the-hub-reads-stopped), the line under its state reads **Restart it to serve the fleet again.**, and **Restart hub** comes first, above the other two.

Hover the icon for the same state in one line, such as `MaxPrice Hub — online`, or `MaxPrice Hub — online · key expired` when the key needs you. With several keys the clause names the row, as in `MaxPrice Hub — online · claude.ai: 1 key expired`.

## The menu-bar icon

On a Mac the icon shows the Hub's state too. While the Hub is **Online** it is a plain glyph in the menu bar's own colour, like the icons beside it. Any other state adds a small dot at its top right, in the colour of the state's dot: orange for **Local only** and **Event sync down**, red for **Stopped** and **Not responding**, and grey for **Starting…** and for a Hub that serves this Mac alone on purpose. The glyph is dark on a light menu bar and light on a dark one. On Windows the icon is the MaxPrice Hub logo in every state, and its tooltip gives the state.

## The console

The console's header shows the Hub's state, the same as the Popout's. Once the window is wide enough, it also shows the address other machines reach the Hub at and how long the Hub has run, as **up 3d**. Below the header the console is a set of cards. They sit in one column at the size the window opens at. Once you widen the window the lists sit beside the other cards, and a wide screen has three columns.

![The console: the header reading Online, then the Needs attention, Accounts, Machines, Gateways, Access, Storage, Appearance and App info cards](../../screenshots/hub-tray-console.light.png "The console")

While the Hub is starting, each card that shows what the Hub says reads **Loading…** until the Hub first answers. While it isn't responding, those cards keep what it last said, greyed, with no coloured dots, since none of it is current.

### Needs attention

While anything needs doing, this card comes first, and it is gone when nothing does. Each item says what is wrong and what that means, with the one button that fixes it:

- [**The hub's daemon stopped**](troubleshooting.md#the-hub-reads-stopped), with **Restart hub**, which restarts the app.
- [**The hub isn't responding**](troubleshooting.md#the-hub-reads-not-responding), with **Restart hub**.
- [**Windows Firewall blocks tailnet connections**](install.md#let-it-through-the-windows-firewall), with **Allow through firewall…**.
- A warning about the address the Hub bound, as the Hub words it, such as when it found no tailnet.
- **The fleet event archive failed to load**, with **Restart hub**.
- An Account whose key has expired, whose limits can't be read, or that has no key, with **Replace key…** or **Add key…**, which opens that Account's key field on the [Accounts](#accounts) card. A Hub that knows no Account yet asks for its first key.
- A ChatGPT Account every machine using it reports signed out of Codex, as **Account user-4f2 is signed out of Codex**, with no button. ChatGPT's limits come from Codex's logs until a machine using that login runs `codex login`, and the Hub can't sign in.
- **No password set**, with **Set password…**, which opens the field on the [Access](#access) card.

![Needs attention with two items: Account user-4Bl is signed out of Codex, saying ChatGPT's limits come from Codex's logs until a machine using this login runs codex login and that the Hub can't sign in, with no button; then No password set with Set password…](../../screenshots/hub-console-attention-chatgpt.light.png "Needs attention, a ChatGPT login signed out")

### Claude account

A Hub that knows one claude.ai [Account](../concepts/organizations.md#accounts) in one Organization, or no Account yet, and no ChatGPT Account, shows this card. With more, the console shows the [Accounts](#accounts) card in its place.

The card's heading shows whether the Hub's session key reads your usage limits: **Connected**, **Session expired**, **Connection error** or **Not connected**. The card has three rows:

- **Last read** is when the Hub last read the limits. It is a dash until a read succeeds after the Hub starts.
- **Organization** is the [Organization](../concepts/organizations.md) the key belongs to.
- **Key** says whether a key is set, when, and by whom. It reads `locally` when you set it in this console, or `healed by` and the id of the machine whose client sent it under [Send keys to the Hub](../concepts/hubs.md#send-keys-to-the-hub).

**Replace key…** takes a new key, as **Add key…** does while the Hub holds none. Paste [the value of your browser's `sessionKey` cookie](../../../hub/README.md#the-session-key) for claude.ai, then choose **Save key**. The Hub asks claude.ai which Account the key belongs to and keeps it as that Account's key, replacing the Account's earlier one. A key for another Account brings the Accounts card. Do this when the heading reads **Session expired**.

**Clear**, shown while a key is set, removes it, and the Hub stops reading the limits until a key comes back. The Hub records when you cleared it, so [Send keys to the Hub](../concepts/hubs.md#send-keys-to-the-hub) doesn't send the same key straight back. A key pasted after that, here or on any client, brings it back.

Each key is kept in the Windows Credential Manager or the macOS Keychain, one entry per Account, and never shown. A key kept from before keys were per Account has no record of when or by whom it was set, so its Key row reads **Key set (time unknown)** until it moves under its Account.

### Accounts

![The Accounts card: two Accounts, each with its Organizations beneath it and its most used limit, and Add key… at the foot](../../screenshots/hub-console-accounts.light.png "The Accounts card")

Once the Hub knows several Accounts, whether it holds their keys or the fleet's usage names them, or one Account in several Organizations, or any ChatGPT Account, the console shows one Accounts card. Its heading counts the Accounts the Hub knows, of both Providers, how many need a key and how many ChatGPT logins are signed out, as in **5 · 2 need a key** or **3 · 1 signed out**. Its dot is the Popout's claude.ai row's, amber while a ChatGPT login is signed out.

Each row is one Account and starts with its Provider's mark, an orange **C** for Claude. The row shows the Account's label, the start of its id when the label hides it, and its key's state: **Connected**, **Key expired**, **Poll failing**, **No key**, or **Not read yet** for a key claude.ai hasn't answered yet. The Hub never holds an Account's email, so an Account without a label of yours reads **Account** and the first eight characters of its id. The line beneath says when and by whom its key was set, as the Claude account card's Key row does, or **No key on this Hub**. Accounts that need a key come first, then the one with the most used limit.

The Hub also lists an Account the fleet's usage names when it holds no key for it, as **No key**. Paste its key to read its limits.

Under each Account are its [Memberships](../concepts/organizations.md#accounts), one line per Organization it belongs to, most used first. Each line shows the Organization's label and its most used limit, such as **91%** or **82% wk** for the weekly one, or **Idle**, **No limits**, **Can't read limits**, **Error** or **Not read yet**. While an Account's key has expired, its lines keep their last reading, greyed and marked **stale**. An Account with no key reads **Not connected**. Past three lines the rest fold into one, such as **2 more, none above 4%**, and **Show all** opens them.

An Account whose key needs you has a **Replace key…** button under its Organizations, or **Add key…** when there is none, as its Needs attention item does. Its **⋯** menu holds:

- **Replace key…** takes a new key for it, as the Claude account card does. The Hub files a key under whichever Account it belongs to, so a key for another Account goes there instead.
- **Rename…** gives the Account a label of your own, and **Use default** takes it back. The label reaches every machine, through the Hub.
- **Remove key** removes its key, and records when, so [Send keys to the Hub](../concepts/hubs.md#send-keys-to-the-hub) doesn't send the same key straight back.

Each key is kept in the Windows Credential Manager or the macOS Keychain and never shown.

Each Organization line's **⋯** menu holds **Rename organization…**. An Organization two Accounts belong to is one entry, so its new label shows under both, and on every machine.

#### ChatGPT Accounts

A ChatGPT Account is listed beside Claude's, starting with a **G**, once a client that tracks ChatGPT, a [Desktop client](../desktop-client/settings.md#tracking-a-provider) or a [Headless client](../headless-client/overview.md#chatgpt-and-codex), has reported it. The Hub holds no ChatGPT key and reads nothing of ChatGPT itself. Each client reports what its Codex homes read and how each is signed in, and the Hub keeps the newest reading from any machine. In place of a key's state, the row says how the machines using the login are signed in to Codex:

| Reads          | What it means                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| **Signed in**  | A connected machine using this login is signed in to Codex, and reads its limits                      |
| **Signed out** | Every machine using this login is signed out of Codex, so its limits come from Codex's logs alone     |
| **No Codex**   | No machine using this login has a Codex new enough to read limits with, so they come from its logs    |
| **Logs only**  | No connected machine reports this login, so its readings come from what its clients' logs read before |

The Hub can't tell which machine signed out, so the line beneath says every machine using the login is. The Hub is told no email, so the Account reads **Account** and the first eight characters of its ChatGPT id, and it takes no label. Its row has no **⋯** menu.

Under it are its workspaces, most used first. Each has one figure, as a Claude Organization's line has:

- Its most used limit, as **64% wk**, or **91%** for a 5-hour one. Only the plan's own limits count: a limit ChatGPT keeps for one model or one feature, and the Credit limit, are not shown.
- **Idle** when every window has reset.
- Its balance, as **8,400 credits**, when it has credits and none of the plan's own limits.
- **No limits** when it has neither.
- **Not read yet**.

**not readable now** follows the figure while no home signed in to the login has that workspace selected. A workspace's **⋯** menu holds:

- **Show limits** lists every limit beneath the line, one a line, in the words `maxprice live` prints. It lists each of the plan's own windows by its length with its reset, then the balance, as **weekly 64% (resets in 5d 0h, read 2h ago)**, with a reading's age once it is older than 15 minutes. **Hide limits** folds them away.
- **Rename workspace…** labels it on every machine, as an Organization's rename does. Without a label the Hub names it **Workspace** and the first eight characters of its id, since it is told no plan.

![The Accounts card with ChatGPT's Accounts beside Claude's, 4 · 1 signed out: Account user-4Bl, led by G, Signed out, with Workspace d4b8f062 at 33% wk; Account 7b2e4d6f, led by C, with Personal, Contoso Studio and Northwind Labs; Account user-7Al, led by G, Signed in, with Workspace 6f3b9a21 at 57% wk, Northwind Labs at 48% wk, not readable now, and Workspace a17c5e93 at 1,250 credits, not readable now; then Account 3c9a1e5f with Northwind Labs](../../screenshots/hub-console-accounts-chatgpt.light.png "The Accounts card, with ChatGPT")

**Add key…** at the foot of the card takes the key of an Account the Hub doesn't list yet. Once claude.ai names its Account, the console offers to label it.

### Machines

The card has one row per machine in the fleet, each a client that has joined the Hub. A row shows the machine's name, the start of its machine id, and how many Fleet events it has shared. Its second line says whether it's **live**, connected now, or when it was last **seen**, and when it last **pushed** its usage. It reads **not seen since hub start** for a machine that hasn't connected since the Hub last started, **never shared** when the machine has shared no usage at all, and **not sharing** when it has pushed none since the Hub last started, as when its [Share usage events](../concepts/hubs.md#share-usage-events) is off. A machine merged into another reads **merged into** and that machine's name, as **seen 3d ago · merged into studio-mac**, in place of when it pushed. With more than one Organization or Account, a third line names the Organization of the machine's [Home membership](../concepts/organizations.md#home-membership), as in **Home: Acme Team**, and with several Accounts its Account too, as in **Home: Work · Acme Team**. A machine that hasn't said which reads **Home: not set**.

The **⋯** button on each row opens three actions:

- **Rename…** names the machine for the whole fleet, with a name no other machine has. The Hub first names a machine after its hostname.
- **Merge into…** makes this machine an alias of another, such as the old machine id a reinstall left behind. Reports then show its usage under the other machine's name. No usage is rewritten, and you can merge it into a different machine later.
- **Purge…** permanently deletes the machine's usage from the Hub, and the machine's row with it. Every client then reloads the fleet's usage without it. Choose **Purge**, then **Click again to purge** to confirm. The Hub may hold the only copy of usage older than about 30 days, since Claude Code deletes its old logs, so a purge can't be undone. If the machine is still connected and sharing, its recent usage comes back unless you turn off Share usage events on it first.

### Gateways

A Gateway, such as CLIProxyAPI, serves Claude Code's requests on claude.ai Accounts it holds itself. It is one way to use an Account, as logging in directly is another, and neither comes first. The Hub drains the Gateway's usage records, so the usage it served is counted under [the right Account and Organization](../concepts/organizations.md#how-maxprice-knows-the-organization) on every machine.

The card's heading counts the Gateways the Hub holds, or reads **None**. Each row is one Gateway, by its address. It reads **Draining** while the Hub drains the Gateway, or says why not: **Unreachable**, **Key refused**, **Statistics off** or **Error**. It also says when the Gateway's last record arrived, as **Last record 2m ago**, or **No record yet**. **Remove** stops draining it. A Gateway a client connected and sent up shows here too, and is removed only here.

**Connect a Gateway…** takes the Gateway's URL and its management key, and checks that the Gateway answers and accepts the key. Once connected it reminds you to keep the Gateway's usage records for at least an hour, and that MaxPrice must be the only consumer of them. The key is kept in the Windows Credential Manager or the macOS Keychain, and never shown.

### Access

The card's heading reads **Password set**, or **No password — open on the tailnet**. Its **Address** row is the address other machines reach the Hub at, its tailnet address and port. A client [joins](join-clients.md) at `http://` and this address.

**Set password…** sets a Hub password, and **Replace password…** changes it. A password is 1 to 128 printable ASCII characters, with no spaces. **Clear** removes it. Once a password is set, [each client has to enter it to join](join-clients.md#with-a-hub-password), and after a change each client enters the new one.

Without a password, any device on your tailnet can join the Hub, read the fleet's usage, and change the Hub's session key and password. The console itself always has access, password or not, so a forgotten password locks you out of nothing. Replace it here.

### Storage

- **Fleet events** and **Last event** say how many [Fleet events](../concepts/hubs.md#what-a-client-sends) the Hub's archive holds, its size on disk, and when the last one arrived.
- **Usage samples** is how many usage samples the Hub has kept. It keeps one a minute for each Membership while any of its limits has a window in progress.
- **Last read** is when the Hub last read the limits of any Account it holds a key for. It is a dash until a read succeeds after the Hub starts.

Below them, the card shows how much synchronization history the archive keeps, and how much unused space its database holds. **Compact now** gives that unused space back to the disk, and keeps all usage and synchronization history.

### Appearance

- **Theme** is **Match the system**, **Light** or **Dark**.
- **Dark theme** is what Dark looks like, **Black** or **Classic**, the colours the app had before.

The Popout shows the console's choice the next time it opens. The Hub tray app keeps its own choice, apart from the Desktop client's.

### App info

- **Version** is the app's version, which is also its Hub's.
- **Updates** says whether a newer release is out, with a button to [check](update-and-quit.md#update).
- **Starts at login** says whether the app [starts when you log in](install.md#starts-at-login) to Windows. A Mac shows no such row.
- **User guide** opens this guide in your browser.
