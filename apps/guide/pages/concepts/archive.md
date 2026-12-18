# The archive and where data lives

Claude Code deletes its old session logs, after 30 days unless you change its `cleanupPeriodDays` setting. MaxPrice keeps its own copy of your usage, so your reports reach back further than the logs do.

## The Local archive

The Local archive is MaxPrice's copy of this machine's own usage. Every request MaxPrice reads from a session log goes into it, and it is kept after Claude Code deletes that log. Where a log is already gone, the archive is the only copy.

- **It holds usage alone.** That is when each request ran, its model, its token counts and cost, the directory it ran in, its session, and its Organization and Account where known. It holds none of your prompts or Claude's replies.
- **It is always on.** It needs no Hub and has no setting.
- **It starts when you install MaxPrice.** History from logs Claude Code deleted before then can't be recovered.
- **It holds only usage whose Provider, Account and Organization are all tracked.** An [Excluded](organizations.md#tracked-and-excluded-organizations) Account's or Organization's usage is never written to it.
- **It holds Codex's usage too**, while ChatGPT is tracked. Excluding a Provider removes this machine's usage of it from the archive. Tracking it again reads back what its Agent's logs still hold.

With a [Hub](hubs.md), the Hub keeps an archive of the whole fleet's usage too, and the [Fleet replica](hubs.md#fleet-replica) is this machine's copy of it.

## Storage in Settings

Settings › Storage shows what MaxPrice keeps on this machine. Its first line gives the size of Claude Code's own session logs, which MaxPrice reads but never changes. Codex's logs aren't counted there. The bar below it splits MaxPrice's own files:

- **Fleet history** is the Fleet replica, with a Hub. It holds both Providers' usage even while this machine doesn't track ChatGPT.
- **Local archive**, with the date it reaches back to.
- **Parse cache** is what MaxPrice has already read from each Claude Code session log, so a restart reads only what changed.
- **Usage limit readings** are the limit readings from claude.ai, and ChatGPT's from Codex.
- **Logs**, capped at 5 MB with one older copy kept.
- **Other app files** are settings, machine and project identity, model prices, your Account and Organization labels and session assignments, which login is which Account, Gateway records, and the parse cache of Codex's logs.
- **System webview** is the window's own browser data.

![Settings › Storage: the disk usage bar and its legend, and Clean up](../../screenshots/archive-storage.light.png "Settings › Storage")

**Clean up** frees the space MaxPrice can rebuild: the Parse cache and unused space in its databases. It keeps your usage history and what this machine shares with a Hub.

With a Hub and the Fleet replica, a second button, **Forget N rows…**, deletes the Claude usage this machine shared whose Claude Code session logs are gone, from the Hub and from this machine's archive. It never touches ChatGPT usage: its count names Claude rows alone. It asks first, with **Forget history** and then **Click again to forget**, because it can't be undone. While every Claude row this machine shared still has its log, it reads **Nothing unbacked**.

## Where data lives

### Desktop client

The Desktop client keeps its settings, its archive, its caches and its logs in one folder. Only the window's own browser data, the **System webview** in Storage, is elsewhere on macOS and Windows.

| System  | Folder                                                                    |
| ------- | ------------------------------------------------------------------------- |
| macOS   | `~/Library/Application Support/com.maxprice.desktop`                      |
| Windows | `%APPDATA%\com.maxprice.desktop`                                          |
| Linux   | `~/.local/share/com.maxprice.desktop`, or under `$XDG_DATA_HOME` when set |

In it, `settings.json` holds the settings, `local-archive.sqlite` the Local archive, `fleet-events.sqlite` the Fleet replica, and `logs/sidecar.log` the log. The claude.ai [session keys](usage-limits.md#the-claudeai-session-key), Gateway management keys and the Hub password are never in that folder. They are in the system's keychain, which is the macOS Keychain, the Windows Credential Manager or the Secret Service on Linux.

### Hub tray app

The Hub's files are in its data dir, laid out as a [Headless Hub's data dir](../../../hub/README.md#the-data-dir) is. Its log is `logs/hub.log` in a folder of its own, and its session keys and Gateway management keys are in the system's keychain.

| System  | Data dir                                     | Log folder                                       | Keys                           |
| ------- | -------------------------------------------- | ------------------------------------------------ | ------------------------------ |
| macOS   | `~/Library/Application Support/maxprice-hub` | `~/Library/Application Support/com.maxprice.hub` | The macOS Keychain             |
| Windows | `%APPDATA%\maxprice-hub`                     | `%APPDATA%\com.maxprice.hub`                     | The Windows Credential Manager |

### Headless client and Headless Hub

The [Headless client's manual](../../../cli/README.md#the-data-dir) and the [Headless Hub's manual](../../../hub/README.md#the-data-dir) each list its data dir and every file in it. The Headless client and the Headless Hub each keep their secrets in a `secrets.json` file only their user can read.

## Starting the archive over

To rebuild the Local archive, quit MaxPrice, delete `local-archive.sqlite` and its `-wal` and `-shm` files from the folder above, and start it again. MaxPrice refills it from the session logs still on disk, Codex's too while ChatGPT is tracked. Usage whose logs are already deleted can't come back into it.
