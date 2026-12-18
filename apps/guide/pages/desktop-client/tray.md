# Tray and Popout

On macOS and Windows, MaxPrice keeps an icon in the menu bar or the notification area. Clicking it opens the Popout, with your limits and today's cost. By default, MaxPrice keeps running after you close its main window, and you open it again from the tray icon.

> [!IMPORTANT]
> On Linux the Desktop client has no tray icon and no Popout. Closing its window quits it, and it has no **Start at login**.

## The tray icon

- **macOS:** a `$` in the menu bar. Beside it, the menu bar shows how much you have used of your most used [limit](../concepts/usage-limits.md), whichever window it is: **41%** for a 5-hour limit, or **64% wk** for a weekly one.
- **Windows:** the MaxPrice icon in the notification area. Hover over it for the same figure, as **MaxPrice — 5-hour limit 41%** or **MaxPrice — weekly limit 64%**. Where you track several Organizations, it names the Organization [whose limits it reads](../concepts/organizations.md#whose-limits-a-page-shows), the Scope's or, under **All organizations**, Home's, as **MaxPrice — Northwind Labs weekly limit 64%**. Windows may hide a new icon behind the **^** arrow. Drag it onto the taskbar to keep it in view.

On a plan with no 5-hour limit, such as Ultra, the figure is always a weekly one. Between two 5-hour windows on a Max plan, it is your weekly limit.

Only when MaxPrice can't read any of your limits, with no [session key](../concepts/usage-limits.md#the-claudeai-session-key) or one that has expired, does the figure show today's cost instead: **$3.72** in the menu bar, **MaxPrice — today $3.72** in the tooltip. While the [Scope](filters.md#the-scope) holds more than one Membership, the tooltip says what that cost adds up: **MaxPrice — today $3.72 (all accounts)** under All accounts, **(all organizations)** under All organizations, or **(3 memberships)** for any other set.

The figure updates about once a minute. While a [new version](update.md) is waiting, the icon carries a dot.

### The figure with several Memberships

With one Account tracked, the figure reads the Scope's one Organization as above, whatever the Scope holds. With two or more Accounts tracked and one Membership in the Scope, the figure reads that Membership's own limits, as Live's [Limits](live.md#one-membership) does. Where two Accounts share an Organization, it is the chosen Account's percent, not Home's, and it shows today's cost while that Account's session key has expired. Once the Scope holds two or more [Memberships](../concepts/organizations.md#memberships), as under **All accounts**, each with its own limits, the figure is the most used limit of any of them. On macOS the menu bar reads **91%**, or **82% wk** for a weekly limit. On Windows the tooltip names the Membership and the limit, and how many more the Scope holds, as **MaxPrice — Northwind Labs · Account 7… 5-hour limit 91%** and **+2 more**. Windows shows a tooltip whole only up to 63 characters, so a long name keeps its start and ends in **…**, and the percent always shows. When there is room, a **Next:** line names the next most used, as **Next: Personal 82% wk**.

A Membership whose Account's session key has expired keeps its place in the Popout's list, but its last reading never sets the figure.

## The Popout

Click the tray icon, with either mouse button, to open the Popout beside it. Click it again, click anywhere else or press Esc to close it.

![The Popout: Northwind Labs over 44% in large type, Weekly limit, resets in 1d 19h and a meter, then a 5-hour limit row, Today with its tokens and cost, and the Open and Quit buttons](../../screenshots/tray-popout.light.png "The Popout, on Windows")

From the top:

- **The limit you have used most**, whichever window it is. It shows the Organization's name, how much you have used in large type, as **64%**, the limit and when it resets, as **Weekly limit, resets in 2d 3h**, and a meter that turns amber from 75% and red from 90%. With no window open it reads **—** and **Nothing used**. When MaxPrice can't read your limits, without a [session key](../concepts/usage-limits.md#the-claudeai-session-key), it reads **No limits read** and **Connect an account in Settings.**
- **Your other limits,** a row each, with how much you have used, **—** while a window isn't open. The limit shown above has no row of its own, so a plan with a 5-hour and a weekly limit shows one row. With no window open, or no limits read, the 5-hour limit has no row, on a plan that has one. On a plan with no 5-hour limit the **5-hour limit** row reads **none on Ultra**, and an Organization with no weekly limit has no weekly row. They read **—** without a session key.
- A row for a model's own weekly limit, such as **Fable limit**, when your plan limits one model for the week and you turn on **Model limit in the tray popout** in [Settings › Claude](settings.md#claude), unless that limit is the one shown above.
- **Today**, with the day's tokens and cost.
- **↑ Update available**, while a new version is waiting. Click it to open the window with the [update offer](update.md) open.
- **Open** brings the main window back, and **Quit** quits MaxPrice.

Three messages take the place of those rows:

- Before any usage is written, **No usage yet — MaxPrice is waiting for your first Claude Code session.** It ends **your first Codex session** with ChatGPT tracked alone, or **your first Claude Code or Codex session** while both are.
- When the Popout can't reach MaxPrice's engine, **MaxPrice isn't responding — open the window to retry.**
- After the [engine has stopped](troubleshooting.md#the-engine-stopped), **MaxPrice’s engine stopped — relaunch to start it again.** **Relaunch MaxPrice**, above Open and Quit, then restarts MaxPrice and brings its window back.

The Popout reads its numbers again each time it opens. With one Account tracked in several [Organizations](../concepts/organizations.md), its limits are one Organization's, the Scope's or, under **All organizations**, Home's, and the Popout names it. While the [Scope](filters.md#the-scope) holds every tracked Membership, as under **All accounts** or **All organizations**, **Today · all** is the day's cost over all of them.

### The Popout with several Memberships

With two or more Accounts tracked, a Scope of one Membership shows that Membership's own limits, as the figure does. Once the Scope holds two or more Memberships, the Popout leads with the most used of them and lists the next ones, most used first. It grows a row for each.

![The Popout under All accounts: Personal over 64% in large type, Weekly limit, resets in 1d 19h and a meter, then a row each for Northwind Labs under Account 7b2e4d6f at 44% wk and Northwind Labs under Account 3c9a1e5f at 29% wk, each name cut short at its end, the Organization's first, so each Account's id still shows, and Today · all with its tokens and cost](../../screenshots/tray-popout-ranked.light.png "The Popout with several Memberships, on Windows")

- **The limit you have used most** of any of them, as above, named by its Membership. With no Membership whose limits can be read, it reads **No limits read** and **Connect an account in Settings.**
- **A row for each of the next three Memberships.** Its name is the Organization's label or, where two Memberships share one Organization, the Organization's and the Account's, as **Ultra plan · max**. An Account named by its email reads the part before the **@**, unless another Account in that Organization reads the same, and two Memberships that would still read alike show both names whole. Two Organizations on one plan word, as two Accounts' personal Organizations on the Max plan are, carry the first 8 characters of their id, as **Max plan · 1a2b3c4d**, which a name with an Account's leaves out unless it needs them to tell two apart. A name too long for its row keeps its start and ends in **…**. Beside an Account, those 8 go first, then the Organization's name is cut short, down to its first few letters, and only then the Account's, so two Memberships of one Organization still read differently. Alone, a long Organization's name is cut short before its 8. After the name comes how much of its most used limit the Membership has used, tagged **wk** when that is a weekly limit. A row can also read **—** with no window open, **key expired** beside its last reading, greyed, **not connected**, **not readable now** or **no limits**. The Membership shown above has no row of its own.
- **N more**, past those, with how many of the rest are close to a limit, as **3 more, 2 at 90% or more**, or the highest of them, as **3 more, none above 41%**.
- **Today**, as above.

Live's [Limits](live.md#several-memberships) has each Membership's windows and resets in full.

### ChatGPT in the tray

While you [track ChatGPT](settings.md#accounts), its Memberships join Claude's by the same rules. The figure, the tooltip and the Popout lead with the most used limit of any of them, whichever Provider's it is.

- **The figure** tags every ChatGPT limit that is not a 5-hour one **wk**, as Claude's weekly limits do, a 30-day one included. The tooltip names the limit in words, as **MaxPrice — Tyrell 30-day limit 33%**. Only a plan's own limits count: a limit ChatGPT keeps for one model or one feature, and a workspace's [credit limit](../concepts/usage-limits.md#chatgpts-limits), never set the figure. Where the two Memberships it names share a name, each carries its Provider, as **Personal (Claude)** and **Personal (ChatGPT)**.
- **What sets the figure.** A ChatGPT limit's last reading sets it even while Codex is signed out, since that reading is still true. A workspace with credits and no limit, a limit that has reset with no reading since, and a workspace that isn't readable now never set it. With nothing else to show, the figure is today's cost.
- **The Popout** lists Claude's and ChatGPT's Memberships in one list, each row and the name at the top led by its Provider's mark, **C** or **G**, while both show. A ChatGPT row can also read **credits only**, **not readable now**, **no reading yet**, or **—** when its limit has reset with no reading since.
- **ChatGPT alone, one Membership.** The Popout lists that Membership's other limits, as **5-hour**, then **Credits** with its balance, as **1,250**. With credits and no limit, its top reads **—** over **Credits only**, then the **Credits** row and today's cost. With neither, it reads **—** over **No limits**.

![The Popout under all accounts with both Providers: Personal, led by C, over 64% in large type, Weekly limit, resets in 1d 19h and a meter, then rows for Pro plan, led by G and tagged wk, at 57%, Northwind Labs, led by C, at 44% and Plus plan, led by G, at 33%, 3 more, none above 29%, and Today · all at $7.27](../../screenshots/tray-popout-chatgpt.light.png "The Popout, both Providers")

## Closing the window

With **Background** on, the default, closing the main window hides it, and MaxPrice keeps running with no window. It goes on reading Claude Code's logs, reading your limits and syncing with a [Hub](../concepts/hubs.md). Open it again from the Popout's **Open**, or by opening MaxPrice as you would start it.

Turn **Background** off, in Settings › Application, and closing the window quits MaxPrice instead.

> [!NOTE]
> On Windows, the first time closing the window leaves MaxPrice running, a notification says **MaxPrice is still running**.

> [!NOTE]
> On macOS, MaxPrice leaves the Dock and the app switcher while its window is hidden, and comes back when the window does. Clicking MaxPrice in Applications or Spotlight brings the window back too.

## Quit

- **macOS:** the Popout's **Quit**, or **Quit MaxPrice** in the MaxPrice menu or ⌘Q while the window is showing.
- **Windows:** the Popout's **Quit**, or closing the window with **Background** off.
- **Linux:** close the window.

Quitting stops MaxPrice's data engine too.

## Start at login

Turn on **Start at login** in Settings to have MaxPrice start when you sign in to your computer. It is off until you turn it on, and exists on macOS and Windows only.

A login start opens no window. The tray icon is all you see until you open the Popout or the window. If you turn MaxPrice off in Task Manager's Startup tab on Windows, Settings says so, and turning **Start at login** on again re-enables it there.

## Opening MaxPrice when it is already running

Only one MaxPrice runs at a time. Starting it again, from the Start menu, Applications or your applications menu, brings the running one's window forward, even when it was hidden.
