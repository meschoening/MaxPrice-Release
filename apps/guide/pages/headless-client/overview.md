# Overview

The Headless client is MaxPrice with no window, for a Linux server, or a Mac that nobody sits at, that you reach over SSH. It is one terminal command, `maxprice`. Its daemon reads the session logs Claude Code writes on that machine, and Codex's once you [track ChatGPT](#chatgpt-and-codex), and keeps their usage in the [Local archive](../concepts/archive.md#the-local-archive). Its commands print the Desktop client's reports as tables in your terminal, and it can join a [Hub](../concepts/hubs.md) as one of the fleet's machines.

On a Mac, a Windows PC or a Linux desktop that you work at, the [Desktop client](../desktop-client/overview.md) does the same job in a window.

## What it is

- **One binary for each platform.** It runs on Linux x64, with glibc 2.28 or later, and on macOS 13 or later on Apple Silicon. There is no musl build, so it does not run on Alpine, and no build for Linux on arm64 or for Intel Macs. The [Platform floor](../../../cli/README.md#platform-floor) lists the systems it was tried on.
- **A daemon and its commands.** The daemon, `maxprice serve`, does the work and runs all the time, as a systemd user unit on Linux, as a LaunchAgent on macOS, or under another init. The reports, and most other commands, ask it and print its answer. The daemon listens on a socket in its data dir, never on a network port, so only your own user can reach it.
- **The same reports as the Desktop client.** They are per day, per session and per project, with a snapshot of your [usage limits](../concepts/usage-limits.md) and today. They take the Desktop client's filters as options, and `--json` gives the daemon's answer for a script.
- **No root.** It installs into your home directory and runs as you.
- **It updates only when you ask it to**, from its own signed channel.

## Get started

Each step links the Reference section that holds its commands.

1. **Install it.** Download your platform's tarball from the releases page and unpack it into `~/.local/bin`, as the Reference shows for [Linux](../../../cli/README.md#linux) and [macOS](../../../cli/README.md#macos). On a Mac, fetch it with `curl` as shown there, because a copy downloaded in a browser is quarantined, and macOS may stop it from starting.
2. **Start the daemon and read a report.** For the [first run](../../../cli/README.md#first-run), run it in a terminal, then check it with `maxprice status` and try `maxprice daily`.
3. [**Run it as a service**](../../../cli/README.md#run-it-as-a-service), so it keeps running when you close the terminal. On Linux it is a systemd user unit, which can keep running after you log out. With no systemd user manager, as in a container, run it under [another init](../../../cli/README.md#other-inits).

   On macOS it is a [LaunchAgent](../../../cli/README.md#a-launchagent-on-macos), which runs while you are logged in to the Mac and starts again at each login. On a Mac with FileVault, that means after a restart it waits until you unlock the disk and log in. For a Mac that nobody logs in to, the Reference shows a [LaunchDaemon](../../../cli/README.md#a-launchdaemon-on-macos) that runs it from boot.

4. **Set the timezone.** Servers often run in UTC, and the reports count days in the `timezone` setting, which follows the shell's `TZ` until you set it. Set yours with [`maxprice settings`](../../../cli/README.md#maxprice-settings-getsetunset) so that today and this week fall where you expect, and choose how a week is counted.
5. **Give it your claude.ai session key** with [`maxprice key`](../../../cli/README.md#maxprice-key-setlistremove), to see your real usage limits. [Usage limits](../concepts/usage-limits.md#the-claudeai-session-key) explains what the key reads. A key for another Account is kept beside the first, and storing one tracks its Account. When the client is joined to a Hub, the Hub reads the limits for you, and these keys are only the fallback. If Claude Code reaches claude.ai through a Gateway, such as CLIProxyAPI, connect it too with [`maxprice gateway`](../../../cli/README.md#maxprice-gateway-connectlistremove), so the usage it routes is counted under its Account.
6. **Read your usage.** The [Report options](../../../cli/README.md#report-options) choose the range, the models, the projects, the machines and the [Scope](../concepts/organizations.md#the-scope), and each report's section lists its columns: [`daily`](../../../cli/README.md#maxprice-daily), [`sessions`](../../../cli/README.md#maxprice-sessions), [`projects`](../../../cli/README.md#maxprice-projects) and [`live`](../../../cli/README.md#maxprice-live), which prints your usage limits, a line per limit window your plan reports, then today.
7. **Track ChatGPT**, if you also use Codex on this machine. Claude is counted from the start, and ChatGPT only once you run [`maxprice provider track chatgpt`](../../../cli/README.md#maxprice-provider-listtrackexclude). [ChatGPT and Codex](#chatgpt-and-codex) below says more.
8. **Join a Hub** with [`maxprice hub join`](../../../cli/README.md#maxprice-hub-joinleave), if you run one, so this machine's usage joins the fleet's. [Hubs and the fleet](../concepts/hubs.md) says what joining shares. To run the Hub itself on a Linux server or a Mac, see the [Headless Hub](../headless-hub/overview.md).
9. **Keep it current.** `maxprice status` says when a newer release is out, and [`maxprice update`](../../../cli/README.md#updating) installs it.

## Accounts and Organizations

If you use one claude.ai login in one [Organization](../concepts/organizations.md), there is nothing to set up, and every report counts it. The rest of this section matters once you use more than one of either.

**Choose what this machine counts.** [Accounts and Organizations](../concepts/organizations.md) explains Tracked and Excluded. These commands do what the Accounts and the Home membership menu in the Desktop client's [Settings](../desktop-client/settings.md#accounts) do:

- [`maxprice account list`](../../../cli/README.md#maxprice-account-listtrackexcludelabel) shows each [Account](../concepts/organizations.md#accounts) this machine knows, whether it is tracked, whether its key works and how many of its Organizations are tracked. `track`, `exclude` and `label` change one.
- [`maxprice org list`](../../../cli/README.md#maxprice-org-listtrackexcludelabel) does the same for Organizations.
- [`maxprice home`](../../../cli/README.md#maxprice-home-set) shows the [Home membership](../concepts/organizations.md#home-membership), and `maxprice home set` chooses another, as the Desktop client's Settings › Home membership does. Home's Account and Organization are always tracked, so to exclude one, make another Membership Home first.
- [`maxprice key set`](../../../cli/README.md#maxprice-key-setlistremove) connects an Account. It stores the key, tracks the Account, lists the key's Memberships, and on a terminal asks whether to track each Organization the key brought that this machine didn't know. `maxprice key list` shows each stored key and, on a client joined to a Hub, what the Hub holds for that Account. `maxprice key remove` removes one key, never the Hub's.
- [`maxprice gateway connect`](../../../cli/README.md#maxprice-gateway-connectlistremove) connects a Gateway, such as CLIProxyAPI, which serves Claude Code on logins it holds itself. A Gateway is one way to use an Account, as logging in directly is another. Its records tell MaxPrice [which Account and Organization served each request](../concepts/organizations.md#how-maxprice-knows-the-organization) the session logs leave unnamed. Connecting tracks nothing. An Account first seen through a Gateway starts excluded, so count it with `maxprice account track`. `maxprice gateway list` and `remove` show and remove Gateways.

**Choose what a report describes.** With no option, a report describes all accounts, every tracked Membership, as the Desktop client opens on **All accounts**. A machine with one login in one Organization reads as it always did. `--account` and `--org`, two of the [Report options](../../../cli/README.md#report-options), narrow the [Scope](../concepts/organizations.md#the-scope). Each repeats, the two narrow each other, `all` on either means every tracked one, and `home` names your [Home membership](../concepts/organizations.md#home-membership)'s side, so `--account home --org home` describes your Home membership alone. Naming an Account or Organization this machine excludes, or a Scope that holds no tracked Membership, is an error, not an empty report.

**With two or more Accounts tracked**, a Scope of several [Memberships](../concepts/organizations.md#memberships) reads as the Desktop client's does, since usage limits never add up across Memberships:

- [`live`](../../../cli/README.md#maxprice-live) prints one Limits line per Membership, most used first, as the Popout lists them, each with every limit window and its reset. A Scope of one Membership prints that Membership's own limits, as the [tray's figure](../desktop-client/tray.md) does: where two Accounts share an Organization, the chosen Account's percents, not Home's, and an expired key's last reading marked **stale**.
- [`projects`](../../../cli/README.md#maxprice-projects) and [`sessions`](../../../cli/README.md#maxprice-sessions) add a column naming each row's Accounts while the Scope spans several Accounts, beside the one naming its Organizations while it spans several Organizations.

On any machine, `sessions`' Total row is the Desktop client's [Projects](../desktop-client/projects.md#the-panel) total for the same range and Scope, so it can differ from the sum of the rows above it.

[`maxprice status`](../../../cli/README.md#maxprice-status) describes the whole machine, whatever the Scope. It prints:

- With two or more session keys stored, a line per key, under a count of the Accounts that need reconnecting while any key has expired.
- With two or more Accounts tracked, a line per tracked Membership in place of the line per Organization.
- While ChatGPT is tracked, a line per tracked ChatGPT Membership with its limits, as `live` prints them.
- A line per connected Gateway.

While Claude is excluded it prints no Limits, Organization or Membership line, and its Engine line has no count of Claude's log files or watched paths, so a machine that tracks ChatGPT alone shows only what it reads.

On its first start the daemon counts [only one Account](../concepts/organizations.md#accounts), its Home membership's, as the Desktop client does. `maxprice account track` counts another.

> [!WARNING]
> On a machine that also runs the Desktop client, [join only one of the two](../../../cli/README.md#a-desktop-client-on-the-same-machine) to a Hub.

## ChatGPT and Codex

The Headless client can count Codex, the agent of a ChatGPT subscription, beside Claude Code. The two Providers are Claude and ChatGPT. Claude is tracked from the start, and ChatGPT is not, so an upgrade counts nothing new until you ask it to:

- [`maxprice provider track chatgpt`](../../../cli/README.md#maxprice-provider-listtrackexclude) reads the Codex logs on this machine, from `$CODEX_HOME`, else `~/.codex`, or the homes `maxprice settings set codex-paths` lists. It chooses ChatGPT's own Home membership, the ChatGPT login that ran the most Codex sessions there in its most used workspace, and prints it. Each ChatGPT login is an Account and each workspace an Organization, so `maxprice account` and `maxprice org` list them beside Claude's and track or exclude them the same way. A workspace is named by its plan, as in `ChatGPT · Pro plan`, until you label it with `maxprice org label`, and a login by the email Codex reports for it on this machine. MaxPrice keeps neither on disk or on a Hub. Codex run through a [Gateway](../../../cli/README.md#maxprice-gateway-connectlistremove) this client drains counts under the ChatGPT credential that served it, in its workspace and under an Account known only by the credential's email. Both start Excluded. `maxprice org track` and `maxprice account track <email> --provider chatgpt` count it.
- `maxprice provider exclude chatgpt` stops counting it, and removes this machine's Codex sessions from the Hub, as excluding an Account does. Excluding `claude` instead leaves a machine that counts only Codex. One Provider always stays tracked.
- A daemon run as a service sees no shell's `CODEX_HOME`. List such a home with `maxprice settings set codex-paths`. `maxprice status` says when one is left out.
- With both tracked, a report with no option describes every tracked Membership of both, and its costs and totals are one figure over both. `--provider claude` or `--provider chatgpt` splits them. While a report spans both, its title reads **All accounts**, or, once `--account` or `--org` narrows it, names each Account with its Provider. It names a Provider whose usage it holds under no known Account, such as Claude before a claude.ai key is set, as `Account not known (Claude)`. `sessions` shows a Provider column and `projects` a Providers column, and a repository both agents worked in is one project. [`--model`](../../../cli/README.md#report-options) takes ChatGPT's model families too, Astra, Sol, Terra and Luna, and `--model sol` describes ChatGPT alone.
- [ChatGPT's limits](../../../cli/README.md#chatgpts-limits-and-codexs-app-server) come from the Codex logs and, every 5 minutes, from Codex itself. The daemon briefly starts Codex's own app-server in each Codex home, so it needs Codex 0.154.0 or later on this machine. `maxprice settings set codex-binary` names a Codex the daemon does not find. The daemon never reads your ChatGPT sign-in. A home that is signed out says `Codex signed out`, and `codex login` fixes it. On a Mac whose Codex home keeps its login in the keychain, a home waiting on [the keychain prompt](../concepts/usage-limits.md#the-macos-keychain-prompt) says `Codex has not answered`: choose Always Allow on the prompt, or set `codex-binary` to the Codex you signed in with.
- Joined to a Hub, the client reports what its Codex homes read to the Hub, and its ChatGPT lines [show the Hub's readings](../../../cli/README.md#chatgpts-limits-and-codexs-app-server), joined from every connected machine. They show another machine's readings, and `Codex signed out` only when no connected machine is signed in to that Account. A client that tracks ChatGPT and not Claude stays joined to a Hub that holds no claude.ai key.

The Desktop client counts ChatGPT the same way once it is tracked there, reading the same Codex homes and starting the same app-server.

## When something is wrong

Start with [`maxprice status`](../../../cli/README.md#maxprice-status). It prints one line per part of the daemon, and each line with a problem names the command that fixes it. The Reference page's [Troubleshooting](../../../cli/README.md#troubleshooting) table lists the messages you may see and what to do, and [Exit codes](../../../cli/README.md#exit-codes) says what each exit code means for a script.

## Files and uninstalling

The Headless client keeps everything in one data dir in your home directory: its settings, its secrets, its archive and its caches. [The data dir](../../../cli/README.md#the-data-dir) lists every file, and [Uninstalling](../../../cli/README.md#uninstalling) says what to remove.
