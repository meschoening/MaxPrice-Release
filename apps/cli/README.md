# The MaxPrice Headless client

`maxprice` is the Headless client, MaxPrice with no window, for a Linux server or a Mac that nobody sits at. It tracks this machine's Claude Code usage from its session logs, and once you track ChatGPT with [`maxprice provider track chatgpt`](#maxprice-provider-listtrackexclude), its Codex usage too. It prints the Desktop client's reports in a terminal, and can join a Hub as a Connected client. Its commands also do what the Desktop client's Settings do: choose the Providers, Accounts, Organizations and Home memberships it counts, and connect session keys and Gateways. It is one binary, built for Linux x64 with glibc and for macOS on Apple Silicon.

## Contents

- [Install](#install)
- [First run](#first-run)
- [Run it as a service](#run-it-as-a-service)
- [Other inits](#other-inits)
- [Commands](#commands)
- [Exit codes](#exit-codes)
- [Updating](#updating)
- [A Desktop client on the same machine](#a-desktop-client-on-the-same-machine)
- [ChatGPT's limits and Codex's app-server](#chatgpts-limits-and-codexs-app-server)
- [The data dir](#the-data-dir)
- [Uninstalling](#uninstalling)
- [Troubleshooting](#troubleshooting)
- [Platform floor](#platform-floor)

## Install

The Headless client ships as two tarballs on the [releases page](https://github.com/meschoening/MaxPrice-Release/releases), each starting with the first release that ships it: `maxprice_<version>_linux-x64.tar.gz` for Linux and `maxprice_<version>_darwin-arm64.tar.gz` for macOS. Each holds one file, `maxprice`, with mode 0755.

### Linux

Download the Linux tarball, then, in the directory that holds it and no other `maxprice_` tarball:

```sh
mkdir -p ~/.local/bin && tar -xzf maxprice_*_linux-x64.tar.gz -C ~/.local/bin
```

The same line replaces an older `maxprice` there and leaves the rest of `~/.local/bin` alone. It needs no root. A daemon already running keeps the old version, and the other commands exit 4 until it restarts, so restart it, with `systemctl --user restart maxprice` for the user unit. [`maxprice update`](#updating) replaces the binary and restarts the unit in one step.

On Ubuntu and Debian, the default `~/.profile` adds `~/.local/bin` to `PATH` at your next login once the directory exists. Until then, or in a shell that does not, add it yourself:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

Then check that it runs:

```sh
maxprice --version
```

### macOS

The macOS tarball is for Apple Silicon. Its `maxprice` is signed with MaxPrice's Developer ID. Fetch it with `curl`:

```sh
v=$(curl -fsSLI -o /dev/null -w '%{url_effective}' https://github.com/meschoening/MaxPrice-Release/releases/latest) && v=${v##*/v}
mkdir -p ~/.local/bin && curl -fsSL "https://github.com/meschoening/MaxPrice-Release/releases/download/v$v/maxprice_${v}_darwin-arm64.tar.gz" | tar -xz -C ~/.local/bin
```

The first line sets `v` to the newest release's version, such as `0.9.4`. Set it by hand for another release. If the download stops partway, `tar` may leave a half-written `maxprice`, which does not start. Run the two lines again. The second line replaces an older `maxprice` there and leaves the rest of `~/.local/bin` alone. It needs no root. A daemon already running keeps the old version, and the other commands exit 4 until it restarts, so restart it, with `launchctl kickstart -k gui/$(id -u)/com.maxprice.headless-client` for the LaunchAgent. [`maxprice update`](#updating) replaces the binary and restarts the agent in one step.

A tarball downloaded in a browser has macOS's quarantine attribute, and `tar` gives it to the `maxprice` it unpacks. `curl` sets none. Unless Apple has notarized the release, a quarantined `maxprice` never starts. Over SSH macOS kills it at once, the shell prints `killed`, and the exit is 137. In a session at the Mac's own screen it waits on Gatekeeper and prints nothing. Remove the attribute, then run it again:

```sh
xattr -d com.apple.quarantine ~/.local/bin/maxprice
```

macOS's shells do not put `~/.local/bin` on `PATH`. Add it for zsh, macOS's default shell, at every login, and in this shell:

```sh
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zprofile
export PATH="$HOME/.local/bin:$PATH"
```

Then check that it runs:

```sh
maxprice --version
```

## First run

The daemon, `maxprice serve`, does the work. It reads this machine's Claude Code logs, keeps the Local archive, and answers the commands that need it over a Unix socket in its [data dir](#the-data-dir). Run it in one shell:

```sh
maxprice serve
```

It stays in the foreground and logs to stderr. `[serve] listening on …/daemon.sock` means it is up. In another shell:

```sh
maxprice status
```

`status` prints the daemon's state as a checklist, one line per part. While the first scan runs, its Engine line says so, and the reports wait for the scan to end. Then try a report:

```sh
maxprice daily
```

By default the daemon reads `~/.config/claude/projects` and `~/.claude/projects`, or `$CLAUDE_CONFIG_DIR/projects` when `CLAUDE_CONFIG_DIR` is set. `maxprice settings set claude-paths` changes the list. The Usage limits need the claude.ai session key, set with `maxprice key set`, and other machines' usage needs a Hub, joined with `maxprice hub join`.

Ctrl-C stops `serve` with exit 0, and so does closing its terminal. To keep it running, run it [as a service](#run-it-as-a-service).

## Run it as a service

`maxprice service install` runs the daemon as a service, a systemd user unit on Linux or a LaunchAgent on macOS.

### A systemd user unit

```sh
maxprice service install
```

This writes a systemd user unit, `~/.config/systemd/user/maxprice.service`, then enables and starts it. When the user manager has another config home, the unit goes there. The unit's `ExecStart` is the `maxprice` that ran `install`, so run it from the binary the unit should run. Run it again after moving the binary.

A user unit runs while your user manager does, and by default that ends with your last login session. When linger is off, `install` says so and prints the step that keeps the manager running from boot, logged in or not:

```sh
loginctl enable-linger
```

If `loginctl` refuses, an administrator can enable it for you with `sudo loginctl enable-linger <user>`.

The unit `install` writes, for a user `dev`:

```ini
# Generated by `maxprice service install`, which rewrites this file.
# Customize it with `systemctl --user edit maxprice`.
[Unit]
Description=MaxPrice Headless client
StartLimitIntervalSec=15min
StartLimitBurst=5

[Service]
Type=exec
ExecStart=/home/dev/.local/bin/maxprice serve
Restart=on-failure
RestartSec=10s
RestartPreventExitStatus=5 6

[Install]
WantedBy=default.target
```

- **Restarts.** A crash (exit 1) restarts after 10 s. Once five starts fall within 15 minutes, systemd refuses the next and leaves the unit failed. It counts every start, hand restarts and `maxprice update`'s included. Exits 5 and 6 never restart. They mean another `serve` holds the data dir, or `serve` refused its settings.json, and a relaunch fixes neither. `maxprice service install` clears a failed state.
- **Your shell's variables.** The user manager never sees them. When the installing shell sets `CLAUDE_CONFIG_DIR` or `XDG_DATA_HOME`, `install` adds an `Environment=` line for each after `ExecStart`, and prints it. A relative `CLAUDE_CONFIG_DIR` entry is made absolute against the current directory.
- **Customizing.** `install` puts the generated text back whenever the file differs from it, so a hand edit is lost, and it never touches the unit's drop-ins. Put changes in one with `systemctl --user edit maxprice`. When the file changed, `install` restarts a running daemon.

Day to day, `systemctl --user start|stop|restart maxprice` drives the unit, `maxprice service status` describes it, and `maxprice service logs -f` follows its journal.

The unit needs a systemd user manager, which `systemctl --user` reaches. With none, as in a container or an SSH session with no `XDG_RUNTIME_DIR` or user bus, every `service` verb exits 1 and says so. Run `serve` under another init instead.

### A LaunchAgent on macOS

```sh
maxprice service install
```

This writes a LaunchAgent, `~/Library/LaunchAgents/com.maxprice.headless-client.plist`, then loads it into your login session and starts it, with no root. Its `ProgramArguments` is the `maxprice` that ran `install`, so run it from the binary the agent should run. Run it again after moving the binary.

A LaunchAgent runs while you are logged in to the Mac, at its screen or through Screen Sharing, and starts again at your next login. An SSH session is not a login. Over SSH the `service` verbs work only while you are also logged in that way, and with no login every verb exits 1 and says so. On a Mac with FileVault, which offers no automatic login, the agent comes back after a restart once you unlock the disk and log in. For a Mac that nobody logs in to, run [a LaunchDaemon](#a-launchdaemon-on-macos) instead.

The agent `install` writes, for a user `dev`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- Generated by `maxprice service install`, which rewrites this file. -->
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.maxprice.headless-client</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/dev/.local/bin/maxprice</string>
    <string>serve</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>MAXPRICE_SUPERVISOR</key>
    <string>launchd</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>/Users/dev/.local/share/maxprice/serve.log</string>
  <key>StandardErrorPath</key>
  <string>/Users/dev/.local/share/maxprice/serve.log</string>
</dict>
</plist>
```

- **Restarts.** launchd starts the daemon again after a crash (exit 1) or a signal it does not catch, such as `kill -9`, at most once every 10 s. SIGTERM, SIGINT and SIGHUP stop it cleanly with exit 0, and launchd leaves it stopped until the next `launchctl kickstart` or login. launchd cannot bound those relaunches, so the daemon bounds its own, in `relaunch.json` in its data dir. It counts every start, hand restarts and `maxprice update`'s included. The sixth start within 15 minutes, another `maxprice serve` holding the data dir, and a refused `settings.json` are each recorded there as the reason it stopped, and the daemon exits 0, which launchd never relaunches. launchd then reports a last exit of 0, whatever stopped it, so `maxprice service status` reads the reason from `relaunch.json`. `maxprice service install` clears the count.
- **Your shell's variables.** launchd never sees them. When the installing shell sets `CLAUDE_CONFIG_DIR` or `XDG_DATA_HOME`, `install` adds each to `EnvironmentVariables` and prints it. As on Linux, a relative `CLAUDE_CONFIG_DIR` entry is made absolute against the current directory, and a relative `XDG_DATA_HOME`, which `serve` ignores, is kept as it is. `MAXPRICE_SUPERVISOR=launchd` is what tells `serve` that launchd runs it.
- **Its log.** launchd writes the daemon's stdout and stderr to `serve.log` in the data dir, creating the file. `install` makes the data dir first, since launchd cannot open a log in a directory that does not exist. At each start the daemon moves a `serve.log` past 10 MB to `serve.log.1`, replacing the older one.
- **Customizing.** There are no drop-ins. `install` puts the generated text back whenever the file differs from it, so a hand edit is lost. When the file changed, it reloads the agent, which restarts a running daemon. For another shape, run [a LaunchDaemon](#a-launchdaemon-on-macos), or your own plist under another label.

Day to day, `launchctl kickstart gui/$(id -u)/com.maxprice.headless-client` starts the agent and `launchctl kickstart -k …` restarts it. `maxprice service status` describes it, and `maxprice service logs -f` follows `serve.log`. `maxprice service uninstall` stops and removes it.

## Other inits

`maxprice serve` runs under any supervisor that keeps a process in the foreground.

### A systemd system unit

A system unit runs the daemon for one user, with no user manager and no linger. Write `/etc/systemd/system/maxprice-dev.service`, with `dev` replaced by that user's name:

```ini
[Unit]
Description=MaxPrice Headless client for dev
StartLimitIntervalSec=15min
StartLimitBurst=5

[Service]
Type=exec
User=dev
ExecStart=/home/dev/.local/bin/maxprice serve
Restart=on-failure
RestartSec=10s
RestartPreventExitStatus=5 6

[Install]
WantedBy=multi-user.target
```

Name it `maxprice-<user>.service`, never `maxprice.service`. `maxprice update` takes a daemon running in a `maxprice.service` cgroup for the user unit, and would not tell you to restart it. The name also lets several users run one each.

systemd sets `HOME` from `User=`, so the daemon reads that user's `~/.claude` and keeps its files in that user's `~/.local/share/maxprice`, the data dir that user's own commands reach. When that user's logs or data dir are elsewhere, add `Environment=CLAUDE_CONFIG_DIR=…` or `Environment=XDG_DATA_HOME=…` under `[Service]`, with absolute paths, since a system unit runs in `/`. Then:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now maxprice-dev
```

It differs from the user unit in four ways:

- `maxprice service …` manages only the user unit. Use `sudo systemctl status|restart|stop maxprice-dev`, and `sudo journalctl -u maxprice-dev` for its logs.
- The hints a command prints when the daemon is down or runs another version name the user unit or a foreground `serve`. Read them as `sudo systemctl … maxprice-dev`, and never also run `maxprice service install`. The two units would contend for one data dir, and the loser stops on exit 5.
- `maxprice update`, run as that user from a shell whose data dir is the unit's, swaps the binary and prints `A 'maxprice serve' (pid N) still runs <old version>: restart it to finish the update.` Restart it with `sudo systemctl restart maxprice-dev`.
- Linger is not needed.

On a host where SELinux is enforcing, as RHEL and Rocky Linux ship, the system manager may be refused a binary under `/home`, which `systemctl status` shows as `status=203/EXEC`. Then install the binary outside `/home`, such as `/usr/local/bin`, and point `ExecStart` there, or use the user unit, which is not affected.

### A LaunchDaemon on macOS

The LaunchAgent runs only while you are logged in. On a Mac that nobody logs in to, a LaunchDaemon runs the daemon for one user from boot, with no login. On a Mac with FileVault it still waits for the disk to be unlocked. Installing it needs root, and nothing in `maxprice` installs it. Write `com.maxprice.headless-client.dev.plist`, with `dev` replaced by that user's name and `/Users/dev` by their home:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.maxprice.headless-client.dev</string>
  <key>UserName</key>
  <string>dev</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/dev/.local/bin/maxprice</string>
    <string>serve</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key>
    <string>/Users/dev</string>
    <key>MAXPRICE_SUPERVISOR</key>
    <string>launchd</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>/Users/dev/.local/share/maxprice/serve.log</string>
  <key>StandardErrorPath</key>
  <string>/Users/dev/.local/share/maxprice/serve.log</string>
</dict>
</plist>
```

- **Its label** is `com.maxprice.headless-client.<user>`, never the agent's `com.maxprice.headless-client`, which `maxprice service status` and `maxprice update` take for theirs. The name also lets several users run one each.
- **`UserName`** runs it as that user, and **`HOME`** points it at their home, so the daemon reads that user's `~/.claude` and keeps its files in their `~/.local/share/maxprice`, the data dir their own commands reach. When their logs or data dir are elsewhere, add `CLAUDE_CONFIG_DIR` or `XDG_DATA_HOME` to `EnvironmentVariables`, with absolute paths, and point both log paths at `serve.log` in that data dir.
- **`MAXPRICE_SUPERVISOR=launchd`** gives it the agent's bound on relaunches and its log rotation. The rest is the agent's plist.

Create the data dir and the log as that user, so the log is theirs. Then install the plist, owned by root, and load it:

```sh
sudo -u dev mkdir -p /Users/dev/.local/share/maxprice
sudo -u dev touch /Users/dev/.local/share/maxprice/serve.log
sudo install -m 644 -o root -g wheel com.maxprice.headless-client.dev.plist /Library/LaunchDaemons/
sudo launchctl enable system/com.maxprice.headless-client.dev
sudo launchctl bootstrap system /Library/LaunchDaemons/com.maxprice.headless-client.dev.plist
```

It differs from the agent in four ways:

- `maxprice service …` manages only the agent. Use `sudo launchctl print system/com.maxprice.headless-client.dev` for its state, `sudo launchctl kickstart -k system/com.maxprice.headless-client.dev` to restart it, and `tail -f /Users/dev/.local/share/maxprice/serve.log` for its log. Why it last stopped is in `relaunch.json`. After repeated crashes, delete that file to clear the count, as `service install` does for the agent, then start it.
- The hints a command prints when the daemon is down or runs another version name the agent or a foreground `serve`. Read them as `sudo launchctl … system/com.maxprice.headless-client.dev`, and never also run `maxprice service install`. The two would contend for one data dir, and the one that starts second stops.
- `maxprice update`, run as that user from a shell whose data dir is the daemon's, swaps the binary and prints `A 'maxprice serve' (pid N) still runs <old version>: restart it to finish the update.` Restart it with `sudo launchctl kickstart -k system/com.maxprice.headless-client.dev`.
- It needs no login.

### Any other supervisor

Give `serve` this contract:

| Exit | When                                                                     | The supervisor                                                                                                              |
| ---- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| 0    | SIGTERM, SIGINT or SIGHUP stopped it cleanly                             | Leaves it stopped                                                                                                           |
| 1    | A crash or a failed bind                                                 | Restarts it after a delay, within a bound: the generated unit waits 10 s, and gives up once 5 starts fall within 15 minutes |
| —    | Killed by a signal the supervisor did not send, such as the OOM killer's | Restarts it, as after exit 1                                                                                                |
| 5    | Another `maxprice serve` holds this data dir                             | Never restarts it                                                                                                           |
| 6    | It refused its settings.json                                             | Never restarts it. Its log says why; fix the file, then start it                                                            |

- Run it as the user whose `~/.claude` it reads, with that user's `HOME`, and with `CLAUDE_CONFIG_DIR` or `XDG_DATA_HOME` when that user's commands set them.
- It stays in the foreground. It never daemonizes and writes no PID file for the supervisor. `serve.lock` holds its pid for its own messages, and keeps it after it exits.
- Stop it with SIGTERM. SIGINT and SIGHUP do the same. Once it has logged `listening on`, each runs its teardown and exits 0. Before that, the signal's default action ends it.
- It logs to stderr, and its boot trace to stdout. Keep both.
- One `serve` runs per data dir. A second one exits 5 and leaves the first running.
- It listens on no network port. The other commands reach it over `daemon.sock` in the data dir. It connects out over HTTPS to claude.ai, the LiteLLM price list and the update channel, and to its Hub when one is joined.

## Commands

Every command takes `-h` or `--help`, and `maxprice help <command>` prints the same text. Every command exits 0 when it succeeds. Each section's table lists its other codes, and [Exit codes](#exit-codes) lists them all. Errors go to stderr, and stdout carries only the answer, so `--json` output pipes cleanly.

### Report options

`daily`, `sessions` and `projects` take every one of these, and `live` only `--provider`, `--account`, `--org` and `--json`.

| Option                  | Meaning                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `--since <date>`        | The first day, `YYYYMMDD` or `YYYY-MM-DD`                                                                                                  |
| `--until <date>`        | The last day, in the same forms. With neither, the range is this week, as the Week setting defines it                                      |
| `--model <family>`      | Only this Model family: Fable, Opus, Sonnet or Haiku (Claude); Astra, Sol, Terra or Luna (ChatGPT). Each narrows the Scope to its Provider |
| `--project <name>`      | Only this project, by its path or its folder name                                                                                          |
| `--machine <name>`      | Only this machine, by its name, its id or an 8-character id prefix; needs a Hub joined with the Fleet replica on                           |
| `--provider <provider>` | Only this Provider: `claude` or `chatgpt`                                                                                                  |
| `--account <account>`   | Only this Account, by its label, its uuid, an 8-character uuid prefix, or its email as read here                                           |
| `--org <org>`           | Only this Organization, by its label, its uuid or an 8-character uuid prefix                                                               |
| `--json`                | Print the daemon's response verbatim                                                                                                       |

`--model`, `--project` and `--machine` repeat to name more. Days are local dates in the timezone setting, or with none set, the shell's `TZ`.

`--provider`, `--account` and `--org` name the Scope, the Memberships a report describes. Each repeats to name more, and the three intersect. The Scope is every tracked Membership of a Provider `--provider` names whose Account is one `--account` names and whose Organization is one `--org` names. One left out matches any. With neither `--account` nor `--org`, the Scope is all accounts: every tracked Membership of every Tracked provider, with the usage whose Account is not known, the Scope the Desktop client opens on. A single-Account install with one Tracked organization reads as it always did, since all accounts there is its Home membership. `all` on any matches any, so `--org all` is still every Tracked organization, and `home` names that side of each Home membership. `--account home` is every tracked Membership of a Home membership's Account, `--org home` is every one in a Home membership's Organization, and both together are the Home memberships. The usage whose Account is not known is in the Scope unless every `--account` is a name, not `all` or `home`.

`--provider` alone narrows the Scope to that Provider's share: `--provider chatgpt` is every tracked ChatGPT Membership, and `--provider chatgpt --account home --org home` is ChatGPT's Home membership. A name is matched only among the Accounts and Organizations of the Providers `--provider` names, so `--provider chatgpt --account Alex` names ChatGPT's `Alex` where Claude has an `Alex` too. Without `--provider`, a label both Providers answer to exits 2, `'Alex' names a Claude Account and a ChatGPT Account; name one with --provider claude or --provider chatgpt`. A `--model` family belongs to one Provider and narrows the Scope to it as well. `--model sol` alone is every tracked ChatGPT Membership, `--model opus --model sol` spans both Providers, and `--provider claude --model sol` exits 2, `sol is a ChatGPT model family, and --provider names only claude`.

While the Scope spans both Providers, every row's Cost, every Total and `live`'s Today are one figure over both, with no subtotal per Provider. `--provider claude` and `--provider chatgpt` split it. The report header then reads `All accounts` while the Scope holds every tracked Membership of both, and otherwise names each Account with its Provider, as in `Alex (Claude), Alex (ChatGPT)` under `--account home --org home`, and names a Provider whose share holds none of the Scope's Memberships, only usage whose Account is not known, after them, as in `Alex (ChatGPT), Account not known (Claude)` while Claude has no Home membership yet. `sessions` and `projects` show a Provider column. A Scope of one Provider prints what that Provider's install prints alone.

A model is named by its Model family. A ChatGPT model in none of its four, such as a retired one, is named by its own name in gray (`gpt-5.5`), and a Claude model in none of its four is named `unknown`. `--json` gives every model's own name.

A name that matches no Account or Organization, or several, exits 2, and so does an excluded one, `<label> is excluded`, with the `maxprice account track` or `maxprice org track` line that tracks it, and a Scope that holds no tracked Membership, `no tracked Membership matches …`. An Excluded provider, named by `--provider` or owning a family `--model` names, exits 2 before the Scope is checked, `chatgpt is excluded`, with the `maxprice provider track chatgpt` line that tracks it. A report never prints for an empty Scope.

With `--json`, a report pipes into a tool such as `jq`:

```sh
maxprice daily --since 2026-10-01 --json | jq '.daily[] | {date, totalCost}'
maxprice live --json | jq '.usage'
```

### `maxprice daily`

`maxprice daily [options]` prints usage and cost per day, oldest first, then a Total row that sums the days. Its columns are Date, Models, Input, Output, Cache create, Cache read, Total tokens and Cost. Models names each Model family used that day, and a ChatGPT model in none by its own name. `daily` shows no Provider column, as its Models already name each Provider's models. On a terminal too narrow for them all, columns drop. Piped output keeps every column.

Its options are the [Report options](#report-options): `--since`, `--until`, `--model`, `--project`, `--machine`, `--provider`, `--account`, `--org` and `--json`.

| Exit | Meaning                                                                                                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | A daemon error, a timeout or a bad response, or a settings.json it cannot read as a JSON object                                                                |
| 2    | A bad option or argument, a name that matches no or several things, an excluded Provider, Account or Organization, or a Scope that holds no tracked Membership |
| 3    | The daemon is not running                                                                                                                                      |
| 4    | The daemon runs another version than this maxprice                                                                                                             |

### `maxprice sessions`

`maxprice sessions [options]` prints usage and cost per session, newest last activity first, then a Total row. Its columns are Session, Project, Provider, Machine, Account, Organization, Models, Input, Output, Total tokens, Cost and Last activity. Provider (`Claude` or `ChatGPT`, a session being one Provider's) appears while the Scope spans both Providers, Machine while a Hub is joined with the Fleet replica on, Account while the Scope spans two or more Accounts, and Organization while it spans two or more Organizations. Account lists the Accounts with usage on that row in the range. Rows hold no Account, so `sessions` asks the daemon once more for each Account in the Scope to fill it, and not at all under `--json` or while the column is hidden.

The Total row is the Desktop's Projects strip total for the same range and Scope, not the sum of the rows above it. A session counts whole in its row, but only its usage in the range counts in the Total, so a session that began before the range makes the Total smaller than the rows' sum. A session with usage in the range under two projects counts in the Total once for each. `--json` prints `/api/sessions`' answer alone.

Its options are the [Report options](#report-options): `--since`, `--until`, `--model`, `--project`, `--machine`, `--provider`, `--account`, `--org` and `--json`.

| Exit | Meaning                                                                                                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | A daemon error, a timeout or a bad response, or a settings.json it cannot read as a JSON object                                                                |
| 2    | A bad option or argument, a name that matches no or several things, an excluded Provider, Account or Organization, or a Scope that holds no tracked Membership |
| 3    | The daemon is not running                                                                                                                                      |
| 4    | The daemon runs another version than this maxprice                                                                                                             |

### `maxprice projects`

`maxprice projects [options]` prints usage and cost per project over the range, by cost, then a Total row. A project folded from several directories, its own, its worktrees and its other checkouts, lists each beneath it. Its columns are Project, Path, Top model, Providers, Machines, Accounts, Organizations, Sessions, Total tokens, Cost and Last activity. A repository both Claude Code and Codex worked in is one project, whose Cost sums both. Providers appears while the Scope spans both Providers and lists those with usage on that row in the range (`Claude, ChatGPT`). Machines appears while a Hub is joined with the Fleet replica on, Accounts while the Scope spans two or more Accounts, and Organizations while it spans two or more Organizations. Accounts lists the Accounts with usage on that row in the range, filled as `sessions` fills its Account column.

Its options are the [Report options](#report-options): `--since`, `--until`, `--model`, `--project`, `--machine`, `--provider`, `--account`, `--org` and `--json`.

| Exit | Meaning                                                                                                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | A daemon error, a timeout or a bad response, or a settings.json it cannot read as a JSON object                                                                |
| 2    | A bad option or argument, a name that matches no or several things, an excluded Provider, Account or Organization, or a Scope that holds no tracked Membership |
| 3    | The daemon is not running                                                                                                                                      |
| 4    | The daemon runs another version than this maxprice                                                                                                             |

### `maxprice live`

`maxprice live [options]` prints one snapshot of the Usage limits the Desktop client's tray popout reads, then today. It prints once and does not refresh.

```text
Limits · Acme Research (Max plan)
  5-hour limit  41%  resets 2:36 AM
  Weekly limit  33%  resets in 3d 3h
  Today         $10.75  8.2M tok
```

The limits are one Organization's. They are Home's while the Scope holds the Home membership, as with no flag and under `--org all`, else those of the one it names. While two or more Accounts are tracked and the Scope holds one of their Memberships, as `--account home --org home` does, they are that Membership's own, read with its Account's key from `/api/accounts` as the tray popout reads them, never another Account's in the same Organization. Its plan follows its label in parentheses, unless the label is the plan. A line prints for each limit window the plan reports, with its reset. On a plan with no 5-hour limit, such as Ultra, the 5-hour line reads `none on Ultra`, and an Organization with no weekly limit prints no weekly line. A Model-scoped weekly limit adds its own line, named by the model it limits (`Fable limit`). A limit with no fresh reading (no limits connection, an idle window, or a reading whose reset has passed) prints `—`, with no reset. For one Membership of several Accounts, an expired key's last reading prints each percent marked stale (`44% · stale`), with no reset, and a Membership with no reading says `not connected`, `not readable now` or `no limits` on each line, as the list below says it. Today is the day's cost and tokens, `Today · all` with no flag or under `--org all` while two or more Organizations are tracked.

While two or more Accounts are tracked and the Scope holds two or more of their Memberships, the panel lists them all, with nothing folded. It prints `Limits`, then one line per Membership in the Scope, most used first. The order is by the highest percent of any live limit window, an expired key's last reading included, then the Memberships with no reading, by name. A line holds every limit window with its reset (`5-hour 41% (resets 2:36 AM) · weekly 20% (resets in 3d 3h)`), a window with no live reading as `—`, and `no 5-hour limit` where the plan has none. An expired key's last reading is marked `stale`, and a Membership with no reading says `not connected`, `not readable now` or `no limits`. Today is the Scope's day, `Today · <scope>`, named as the report headers name the Scope. It asks what the ranked popout asks: `/api/accounts` for every reading, and Today, with no `/api/usage/current`. A Scope that holds one of their Memberships prints the panel above, filled from that Membership's reading, and asks the same.

Each Provider's limits print while the Scope holds it. Claude's panel prints unless `--provider` or `--model` leaves Claude out, and the ChatGPT lines below print unless they leave ChatGPT out. Under `--provider chatgpt` the panel is `Limits`, the ChatGPT lines and Today. While the Scope spans both Providers, Today is named as the report headers name the Scope, `Today · Alex (Claude), Alex (ChatGPT)`.

While ChatGPT is a Tracked provider, either panel adds a line before Today for each tracked ChatGPT Membership, after Claude's limits. The line is `ChatGPT` for one, or `ChatGPT · <workspace>` for several, with the Account after it while they span Accounts, most used first. A workspace is named by its label, else by the plan word of the newest plan read for it (`ChatGPT · Pro plan`), else `Workspace <first 8>`, and two workspaces of one name each add their first 8 (`Pro plan · 3f2a91c0`). An Account is named by the email Codex reported for its login on this machine, else `Account <first 8>` of its id. Its limits are read from Codex's session logs, as Codex wrote them beside each response, and filed under the Account and workspace the thread belongs to. A thread served through a Gateway gives none. Every 5 minutes they are also read through [Codex's own app-server](#chatgpts-limits-and-codexs-app-server). For each window and the balance, the newest reading is the one shown. The line holds the windows of the plan's own limits, named by their length (`5-hour`, `daily`, `weekly`, `30-day`, `yearly`), then the credit balance in whole credits, rounded down, while the workspace has credits. ChatGPT also reports limits it keeps for one model or one feature, each its own bucket, and the app-server alone reads the credit limit a workspace sets for each member. The daemon reads, records and reports both to its Hub, but no line shows them, and they do not count toward the order:

```text
  ChatGPT       weekly 41% (resets in 3d 4h) · 1,250 credits
```

A workspace with credits and none of the plan's own windows reads `credits only · 8,400 credits`, and one with neither reads `no limits`. A reading more than 15 minutes old shows its read time (`read 40m ago`). A window whose reset has passed with no reading since reads `weekly — (reset 2h ago, no reading since)`, never 0%, and does not count toward the order. A Membership with no reading yet says `no reading yet`.

A line ends with its Account's Codex login when that keeps its limits from being read: `Codex signed out` while the Codex home signed in to it is signed out, its sign-in has expired, or it signed in with an API key (run `codex login` on this machine), or `Codex signed out, or its keychain prompt was denied` when that home keeps its login in the macOS keychain; `Codex has not answered` while a home standing for it waits on [the macOS keychain prompt](#chatgpts-limits-and-codexs-app-server) and no home here reads it (choose Always Allow, or set the `codex` you signed in with by `maxprice settings set codex-binary <path>`); `no codex to read limits with` while no `codex` 0.154.0 or later is found (set one with `maxprice settings set codex-binary <path>`); and `unreadable: no Codex home has this workspace selected` for a workspace of a signed-in Account that no Codex home here has selected. Each still shows its readings from the logs.

Options: `--provider`, `--account` and `--org` ([Report options](#report-options)), and `--json`, which prints `{"usage":…,"today":…}`: the `/api/usage/current` and `/api/daily` responses the panel reads, each verbatim. While two or more Accounts are tracked and the Scope holds one or more of their Memberships it prints `{"accounts":…,"today":…}`: `/api/accounts` and `/api/daily`; with no Claude in the Scope, `{"today":…}`. While the ChatGPT lines print, the object ends with `"chatgpt":[…]`, the status's ChatGPT entries: for each tracked ChatGPT Membership its Account and workspace, whether it is ChatGPT's Home membership, its limits answer (`windows`, `credits-only` or `none`), and its reading, with each of the plan's own windows and the balance (`balance`, the decimal string ChatGPT sent) carrying its own `readAt`. Like the line, it holds no extra bucket's window and no credit limit, and its limits answer counts neither.

| Exit | Meaning                                                                                                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | A daemon error, a timeout or a bad response, or a settings.json it cannot read as a JSON object                                                                |
| 2    | A bad option or argument, a name that matches no or several things, an excluded Provider, Account or Organization, or a Scope that holds no tracked Membership |
| 3    | The daemon is not running                                                                                                                                      |
| 4    | The daemon runs another version than this maxprice                                                                                                             |

### `maxprice serve`

`maxprice serve` runs the daemon in the foreground, as [First run](#first-run) does. It takes no options.

- It keeps its files in the [data dir](#the-data-dir), tightens that dir to 0700, listens on `daemon.sock` there (0600), and holds a lock on `serve.lock`, so one daemon runs per data dir.
- It reads `settings.json` and refuses to start on a file it cannot read as a JSON object, or one whose Home membership or a tracked list is a value the setting does not take. On a first boot it saves the Home membership it chose there. On the first boot of a file that names no tracked Accounts (a first boot, or the first after an upgrade from a release before them) it saves which Accounts it tracks, and the Account of its Home. It tracks every Account it knew of at the upgrade, or on a first boot only its Home's.
- It reads `secrets.json` once, at start. It tightens one that group or others can reach to 0600, and skips one it cannot use with one log line. It never exits for that file. A change made by hand applies at the next start.
- It checks the update channel at boot and every 6 hours, writes what it found to `update-check.json`, and never installs anything.
- It logs to stderr, and its boot trace to stdout. SIGTERM, SIGINT and SIGHUP stop it cleanly, with exit 0.
- On macOS, under launchd (`MAXPRICE_SUPERVISOR=launchd`, which its LaunchAgent sets), it bounds its own relaunches. A sixth start within 15 minutes, another `maxprice serve` holding the data dir, or a refused `settings.json` is recorded in `relaunch.json` in the data dir, and it exits 0, which launchd does not relaunch. It moves a `serve.log` past 10 MB to `serve.log.1` at boot.

| Exit | Meaning                                                                                                               |
| ---- | --------------------------------------------------------------------------------------------------------------------- |
| 1    | A crash or a failed bind                                                                                              |
| 2    | An option or an argument: `serve` takes none                                                                          |
| 5    | Another `maxprice serve` holds this data dir                                                                          |
| 6    | settings.json cannot be read, or its Home membership or a tracked list is rejected; fix the file, then start it again |

### `maxprice service install|uninstall|status|logs`

`maxprice service <verb>` manages the daemon as a [systemd user unit](#run-it-as-a-service). There is no start, stop or restart verb, since `systemctl --user` does those.

- `install` writes the unit, enables it and starts it, as above.
- `uninstall` stops and disables the unit and removes its file. The data dir, its secrets.json, the drop-ins and linger stay.
- `status` shows the unit's state, start time, restarts and last exit; whether it runs this maxprice and serves this shell's data dir; linger; and whether the daemon answers on its socket. The daemon's own state is `maxprice status`.
- `logs` shows the unit's journal, as `journalctl --user --user-unit=maxprice.service` does, and exits with journalctl's own code. `-f` or `--follow` follows it, and `-n <N>` or `--lines <N>` shows the last N lines.

| Exit | Meaning                                                                                                                                                  |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | No systemd user manager, a systemctl step failed, `journalctl` is not on `PATH`, or `uninstall` found the file gone while the manager still has the unit |
| 2    | A bad verb or option, an argument after the verb, `-f` or `-n` with a verb other than `logs`, or a `-n` that is not a whole number                       |
| 3    | `status`: the unit is inactive, failed or not installed; `logs`: the unit is not installed                                                               |

#### On macOS

`maxprice service <verb>` manages the daemon as a LaunchAgent, `com.maxprice.headless-client`, in your login session. Its plist is `~/Library/LaunchAgents/com.maxprice.headless-client.plist`. It runs while you are logged in to the Mac and starts again at your next login. On a Mac with FileVault, that is after you unlock the disk and log in. There is no start, stop or restart verb. `launchctl kickstart [-k] gui/$(id -u)/com.maxprice.headless-client` starts or restarts it.

- `install` clears the relaunch count in `relaunch.json`, makes the data dir, writes the plist when it changed, loads it and starts the agent. It bakes in `CLAUDE_CONFIG_DIR` and `XDG_DATA_HOME` when the shell sets them.
- `uninstall` unloads the agent, which stops it, and removes its plist. The data dir, its `secrets.json`, `serve.log` and `relaunch.json` stay.
- `status` shows the agent's state, pid, runs and last exit; why it stopped, from `relaunch.json` (a stopped agent's own exit status reads 0 whatever stopped it), and its starts in the last 15 minutes; whether it runs this maxprice and serves this shell's data dir; and whether the daemon answers on its socket.
- `logs` runs `tail` on `serve.log` in the agent's data dir, and exits with tail's own code. `-f` or `--follow` follows it, and `-n <N>` or `--lines <N>` shows the last N lines.

| Exit | Meaning                                                                                                                            |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 1    | No launchd GUI session for this user, a launchctl step failed, or `tail` is not on `PATH`                                          |
| 2    | A bad verb or option, an argument after the verb, `-f` or `-n` with a verb other than `logs`, or a `-n` that is not a whole number |
| 3    | `status`: the agent is not running or not installed; `logs`: the agent is not installed                                            |

### `maxprice status`

`maxprice status [--json]` prints the daemon's state as a checklist. Its lines come in this order:

- Daemon, with its version and socket.
- Engine, with the scan, how many Claude log files it read and how many paths it watches, a saturated event loop, a stalled watcher, and an archive it cannot write.
- Codex, while ChatGPT is tracked. It says how many Codex homes it reads, or names a `$CODEX_HOME` that `codex-paths` leaves out, with the `maxprice settings set codex-paths …` that lists it. Then it names the `codex` binary whose app-server reads ChatGPT's limits, as `codex 0.171.0 at /opt/homebrew/bin/codex`, or warns that none 0.154.0 or later was found and the limits come from the logs alone, with `maxprice settings set codex-binary <path>`. While a home's read waits on [the macOS keychain prompt](#chatgpts-limits-and-codexs-app-server), it says how many homes wait, with the same command.
- Limits, Hub and Pricing.
- Each Tracked organization's claude.ai limits once the scan is done, or while two or more claude.ai Accounts are tracked each tracked Claude Membership's. A ChatGPT workspace has none, since its limits are on its ChatGPT line.
- A ChatGPT line per tracked ChatGPT Membership.
- A line per Gateway.
- Update, the daemon's last check of the update channel.
- A Settings line for each value in settings.json the setting does not take.
- A Secrets line when secrets.json is open to group or others or cannot be used.
- The [double-join warning](#a-desktop-client-on-the-same-machine).

Each line is marked `✓` ok, `!` warn, `✗` bad or `–` off, and one with a fix names the command for it. No line shows any part of a session key, a Gateway's management key or the Hub password.

While Claude is excluded (`maxprice provider exclude claude`), no line describes Claude alone. There is no Limits line and no Organization or Membership line, since no claude.ai limit is read, and the Engine line gives the scan's state and any trouble without the Claude file and path counts. The Codex line says what of ChatGPT is read.

- **Limits.** With one session key stored, or none, it is one line: the limits' connection, how long ago the Home membership's limits were last read (`read 3m ago`; none until a read succeeds after the daemon starts), and the date the key was set and its age, or `key not set`. With several, it is one line per key, the Home membership's Account first: the Account's label, the key's connection, and the date it was set and its age. When any Account's key has expired, a first line counts them, as in `2 Accounts need reconnecting`, and each expired key's line names `maxprice key set`. A key stored before keys were kept per Account is `Unfiled key`; once it has expired, its line reads `Your saved key has expired; maxprice key set replaces it`.
- **Memberships.** While two or more claude.ai Accounts are tracked, the Organization lines are replaced by one line per tracked Claude Membership, named by its Organization's label and, while the lines span several Accounts, its Account's (`Work · Blair`), the Home membership marked `(Home)`. A ChatGPT Account neither counts nor gets one, since its limits are on its ChatGPT line. They are ranked most used first, as `live`'s Limits list is, and none is folded. Each says `not connected` or `key expired` for an Account whose key is missing or has expired, else its last limits answer, as an Organization line does.
- **ChatGPT.** While ChatGPT is a Tracked provider, one line per tracked ChatGPT Membership after the Organization or Membership lines, named as `live` names it, the Home membership marked `(Home)`, with its limits in the words of `live`'s ChatGPT line (`ChatGPT (Home): weekly 41% (resets in 3d 4h) · 1,250 credits`), its Codex login's state included. A line whose Codex home is signed out names `codex login`, and one with no `codex` to read with `maxprice settings set codex-binary <path>`.
- **Gateways.** One line per Gateway this client holds: its host, its state (Draining, Statistics off, Unreachable, Key refused or Error) and the age of its last record, and `drained by the Hub` while the joined Hub drains it. A Gateway that refuses its key names `maxprice gateway connect <url>`. One with statistics off says what to turn on.

```
✓ Daemon    running 0.10.0 · ~/.local/share/maxprice/daemon.sock
✓ Engine    ready · 62 files · watching 1 path
! Limits    1 Account needs reconnecting
✓           Alex: Connected · key set 2026-11-02 (9d ago)
!           Blair: Session expired · key set 2026-10-20 (22d ago)   → maxprice key set
– Hub       Not configured   → maxprice hub join <url>
✓ Pricing   vendored · 419 models · captured Nov 9
            Work · Blair: key expired
            Personal · Alex (Home): 5h active, wk active
✓ Gateways  gw.example:8317 · draining · last record 2m ago
✓ Update    current
```

Once the daemon answers, `status` exits 0, whatever the marks say. `--json` prints the daemon's `/api/status` answer verbatim. While ChatGPT is a Tracked provider it holds `chatgpt`, the entries `live --json` has. Colour shows only on a terminal, and `NO_COLOR` or `TERM=dumb` turns it off.

| Exit | Meaning                                            |
| ---- | -------------------------------------------------- |
| 1    | A daemon error, a timeout or a bad response        |
| 2    | An option other than `--json`, or an argument      |
| 3    | The daemon is not running                          |
| 4    | The daemon runs another version than this maxprice |

### `maxprice rescan`

`maxprice rescan [--json]` re-reads every JSONL file under the Watched roots, a full walk that catches what the watcher missed. It only adds. An event already counted is never counted twice, and nothing is removed. It waits for the daemon's initial scan first, saying `scanning…` on a terminal, then prints how many events it added or updated and the total. `--json` prints the daemon's answer verbatim.

| Exit | Meaning                                            |
| ---- | -------------------------------------------------- |
| 1    | A daemon error, a timeout or a bad response        |
| 2    | An option other than `--json`, or an argument      |
| 3    | The daemon is not running                          |
| 4    | The daemon runs another version than this maxprice |

### `maxprice pricing refresh`

`maxprice pricing refresh [--json]` fetches the LiteLLM price list once and makes it the active Price snapshot. The daemon also refreshes at startup, daily, and when it sees usage on a model it cannot price. A refresh already running is joined, and for 10 s after one ends, another reports that one's outcome again. A failed fetch leaves the active snapshot as it was. `--json` prints the daemon's answer verbatim, a failed attempt's too.

| Exit | Meaning                                                                                                  |
| ---- | -------------------------------------------------------------------------------------------------------- |
| 1    | The refresh failed (under `--json` its answer still prints), a daemon error, a timeout or a bad response |
| 2    | Usage error                                                                                              |
| 3    | The daemon is not running                                                                                |
| 4    | The daemon runs another version than this maxprice                                                       |

### `maxprice settings get|set|unset`

`maxprice settings get [<setting>]`, `maxprice settings set <setting> <value>...` and `maxprice settings unset <setting>` show or change this client's settings, kept in `settings.json` in the data dir. `get` shows each value that applies and its source: set in the file, the default, or rejected (the file holds a value the setting does not take, and the default applies). `set` refuses a value the setting does not take with exit 2, writing nothing. `unset` removes the setting from the file, so it follows its default.

| Setting         | Values                                                                                                                                                |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `timezone`      | An IANA time zone, such as `Europe/Berlin`. Unset, the shell's `TZ`                                                                                   |
| `cost-mode`     | `auto`, `calculate` or `display`. Unset, `auto`                                                                                                       |
| `week`          | `rolling`, `limit-reset`, or `custom <day> <HH:MM>`, the day `sun` to `sat` and the time on a 24-hour clock. Unset, `rolling`                         |
| `time-format`   | `12h` or `24h`. Unset, the host's                                                                                                                     |
| `claude-paths`  | One or more directories to watch, replacing the list. Unset, `$CLAUDE_CONFIG_DIR/projects`, or `~/.config/claude/projects` and `~/.claude/projects`   |
| `codex-paths`   | One or more Codex homes to read while ChatGPT is tracked, replacing the list, the first one first. Unset, `$CODEX_HOME`, or `~/.codex`                |
| `codex-binary`  | The `codex` binary whose app-server reads ChatGPT's limits. Unset, the first `codex` 0.154.0 or later on `PATH`, else the newest where Codex installs |
| `share-events`  | `on` or `off`: share this machine's Fleet events with the Hub. Unset, `on`                                                                            |
| `fleet-replica` | `on` or `off`: keep a Fleet replica of the Hub's events. Unset, `on`                                                                                  |

`claude-paths` and `codex-paths` take paths alike. A relative path is made absolute against the current directory, `~/...` is kept as typed, and a path that is no directory is saved with a warning. A daemon run by systemd or launchd sees no shell's `CODEX_HOME`, so list a home it names in `codex-paths`. `maxprice status` flags a `$CODEX_HOME` the listed homes leave out. `codex-binary` takes one path the same way, and a path that is no file is saved with a warning. Once set, it is the `codex` the daemon starts while it is 0.154.0 or later, as [ChatGPT's limits and Codex's app-server](#chatgpts-limits-and-codexs-app-server) describes. The daemon applies `claude-paths`, `codex-paths`, `codex-binary`, `share-events` and `fleet-replica` live. When it is not running, the change applies when it starts. The other four apply from the next command on. Each write takes a lock on `settings.lock` and changes only its own setting.

```sh
maxprice settings set week custom mon 09:00
```

| Exit | Meaning                                                                                                                                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | settings.json cannot be read or is not a JSON object (it is left as it is), another maxprice held the lock for 5 s, the write failed, or the daemon failed to answer the check (the change is still written) |
| 2    | A bad command, option, setting or value                                                                                                                                                                      |
| 4    | The daemon runs another version than this maxprice; the change is still written                                                                                                                              |

### `maxprice provider list|track|exclude`

`maxprice provider list`, `maxprice provider track <provider>` and `maxprice provider exclude <provider> [--confirm <label>]` list the Providers, and change which of them this machine counts, which is kept in settings.json. A Provider is Claude (`claude`), whose Agent is Claude Code, or ChatGPT (`chatgpt`), whose Agent is Codex. Claude is tracked and ChatGPT is not until you track it, on a fresh install and an upgrade alike. Either may be excluded, never both. Every verb needs the daemon, and first waits for its initial scan.

- `list` shows each Provider. Its columns are Provider, Name (the word a command takes), Tracking (Tracked or Excluded) and Home membership (its Organization and Account, `none yet` before one is chosen).
- `track` counts a Provider. Its Agent's logs are read into every report. Tracking ChatGPT reads the Codex homes (`codex-paths` in [`maxprice settings`](#maxprice-settings-getsetunset)) and makes the Account owning the most Codex sessions there, in its most used workspace, ChatGPT's Home membership. Its other Accounts and workspaces start Excluded, for `maxprice account track` and `maxprice org track`. It asks nothing, and prints the Home membership. Claude's is chosen when the daemon starts, so a daemon that has never had one, as on a machine that tracked ChatGPT alone, chooses it at its next start.
- `exclude` stops counting a Tracked provider. Nothing of it is read on this machine, its usage leaves every report here, and while a Hub is joined, this machine's sessions of it leave the Hub. What other machines recorded stays. It asks first, as `org exclude` does. Type `Claude` or `ChatGPT`, or give it with `--confirm <label>`. Excluding ChatGPT also forgets its Home membership and which of its Accounts and workspaces were tracked, so tracking it again starts afresh. Tracking a Provider again reads back what its Agent's logs still hold. The last Tracked provider cannot be excluded.

Tracking a Tracked provider, or excluding an Excluded one, says so in one line and exits 0. A change takes a lock on `settings.lock`, then waits until the daemon shows it and nothing is being re-walked. Ctrl-C stops the wait, and the daemon finishes on its own. It does not wait for the Hub to forget an Excluded provider's sessions.

```sh
maxprice provider track chatgpt
```

| Exit | Meaning                                                                                                                                                                                                                     |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | exclude of the last Tracked provider; a label that does not match; settings.json cannot be read, or its Home or a tracked list is rejected (it is left as it is); another maxprice held the lock for 5 s; or a daemon error |
| 2    | A bad command or option, a word that names no Provider, or exclude off a terminal with no `--confirm`                                                                                                                       |
| 3    | The daemon is not running                                                                                                                                                                                                   |
| 4    | The daemon runs another version than this maxprice; nothing is written                                                                                                                                                      |
| 130  | `exclude`: Ctrl-C at the label prompt; nothing is written                                                                                                                                                                   |

### `maxprice account list|track|exclude|label`

`maxprice account list [--json]`, `maxprice account track <account> [--provider <provider>]`, `maxprice account exclude <account> [--provider <provider>] [--confirm <label>]`, `maxprice account label <account> [--provider <provider>] <label>` and `maxprice account label <account> [--provider <provider>] --unset` list the Accounts this machine knows, change which of them it counts, or label one. The tracked Accounts are kept in settings.json. Tracking has two levels. A session counts only when both its Account and its Organization are tracked, and an Account's Organizations are [`maxprice org`](#maxprice-org-listtrackexcludelabel)'s. Every verb needs the daemon, and first waits for its initial scan.

- `list` shows each Account, the Home membership's first. Its columns are Account, Id (its uuid's first 8, or `pending`), Email (as read here, from a login on this machine), Tracking (Home, Tracked or Excluded), Connection (its session key's), Current login (a login on this machine names it) and Organizations (how many it is known in, and how many of those are tracked: `3, 2 tracked`). While ChatGPT is tracked its Accounts are listed after Claude's, with a Provider column after Account while both are listed. A ChatGPT Account is named, and its Email shown, by the email Codex's app-server reported for its login on this machine, else `Account <first 8>` of its id, and it has no session key, so its Connection is `—`. A ChatGPT Account seen only through a Gateway is a Pending account, listed under ChatGPT with Id `pending` and the workspace of the credential that served it. On a narrow terminal Email drops first, then Current login, then Organizations. `--json` prints the daemon's answer verbatim.
- `track` counts an Excluded account again. Its usage is re-walked from the session files into every report.
- `exclude` stops counting a Tracked account. Its usage leaves every report on this machine, and while a Hub is joined, this machine's sessions for it leave the Hub. It asks for the Account's label exactly as `org exclude` does, or takes `--confirm <label>`. There is no `--yes`.
- `label` sets the Account label, which the Hub's Label directory sends to every machine. `--unset` removes it, so the Account shows its email as read here, else `Account <first 8>`. A label is trimmed, 1 to 40 characters, and no other Account's. A Pending account takes no label. This machine keeps only a hash of its email, so it shows as `Account <first 8>` of that hash until a key or a login names its Account. Neither does a ChatGPT Account, whose id the Label directory cannot key.

A ChatGPT Pending account is the email of a [Gateway](#maxprice-gateway-connectlistremove) credential that served Codex. Nothing on this machine ever names the ChatGPT Account behind that email, since MaxPrice never reads Codex's login, so it stays Pending for good. It is never merged with the ChatGPT Account a Codex session names, even when they are one person, and it cannot be Home. It starts Excluded. `track` with its email counts the Gateway's responses under it, and `exclude` stops again. The same email can name a claude.ai Pending account too, a different Account. Name either with `--provider chatgpt` or `--provider claude`.

`<account>` is an Account's label, exact and case-sensitive, its uuid, or a ChatGPT Account's user id, an 8-character prefix of either, or its email as read here. A Pending account, one known only by an email no login or key has paired with its Account, is named by that email alone. A name is matched among both Providers' Accounts, or with `--provider claude` or `--provider chatgpt` among that Provider's alone. A label both Providers' Accounts answer to exits 2 and says which `--provider` names it. The Home membership's Account is always tracked. To exclude it, make a Membership of another Account Home first, with [`maxprice home set`](#maxprice-home-set). Each Provider has its own Home membership. Until the daemon has saved this machine's tracked Accounts after its first scan, every Account is counted and `track` and `exclude` refuse. Until a Codex session names a workspace, ChatGPT has no Home membership, counts nothing, and no ChatGPT Account can be edited. After a change, `account` waits until the daemon shows it and nothing is being re-walked. Ctrl-C stops the wait, and the daemon finishes on its own.

```sh
maxprice account exclude Alex --confirm Alex
```

| Exit | Meaning                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | No Home membership yet, or no tracked Account list yet; exclude of the Home membership's Account; a label that does not match; label of a Pending account or a ChatGPT Account; a label another Account already shows, or a full Label directory; settings.json cannot be read, or its Home or a tracked list is rejected (it is left as it is); another maxprice held the lock for 5 s; or a daemon error |
| 2    | A bad command or option, a name that matches no or several Accounts, a word that names no Provider, an empty or overlong label, or exclude off a terminal with no `--confirm`                                                                                                                                                                                                                              |
| 3    | The daemon is not running                                                                                                                                                                                                                                                                                                                                                                                  |
| 4    | The daemon runs another version than this maxprice; nothing is written                                                                                                                                                                                                                                                                                                                                     |
| 130  | `exclude`: Ctrl-C at the label prompt; nothing is written                                                                                                                                                                                                                                                                                                                                                  |

### `maxprice org list|track|exclude|label`

`maxprice org list [--json]`, `maxprice org track <org> [--provider <provider>]`, `maxprice org exclude <org> [--provider <provider>] [--confirm <label>]`, `maxprice org label <org> [--provider <provider>] <label>` and `maxprice org label <org> [--provider <provider>] --unset` list this machine's Organizations, change which of them it counts, or label one. The Tracked organizations are kept in settings.json. Every verb needs the daemon, and first waits for its initial scan. The Home membership is [`maxprice home`](#maxprice-home-set)'s.

- `list` shows each Organization, Home first. Its columns are Organization, Id, Tracking (Home, Tracked or Excluded), Current login (a login on this machine names it), Seen on and Re-walking. While ChatGPT is tracked its workspaces are listed after Claude's organizations, each by its label, else by the plan word of the newest plan this machine has read for it from Codex (`Pro plan`; see [ChatGPT's limits and Codex's app-server](#chatgpts-limits-and-codexs-app-server)), else as `Workspace <first 8>`, with a Provider column after Organization while both are listed. `--json` prints the daemon's answer verbatim.
- `track` counts an Excluded organization again. Its usage is re-walked from the session files into every report.
- `exclude` stops counting a Tracked organization. Its usage leaves every report on this machine, and while a Hub is joined, this machine's sessions for it leave the Hub. It prints what it removes, then on a terminal asks you to type the Organization's label. Off a terminal, `--confirm <label>` gives the label instead. There is no `--yes`.
- `label` sets the Organization label, which the Hub's Label directory sends to every machine as the Desktop's Rename does. `--unset` removes it, back to its default. A ChatGPT workspace takes one too. A label is trimmed, 1 to 40 characters, and no other Organization's of the same Provider, so a ChatGPT workspace and a Claude Organization may both be `Personal`.

`<org>` is an Organization's uuid, an 8-character uuid prefix (the Id `org list` prints), or its label, exact and case-sensitive. A name is matched among both Providers' Organizations, or with `--provider claude` or `--provider chatgpt` among that Provider's alone. A label both Providers' answer to exits 2 and says which `--provider` names it. The Home membership's Organization is always tracked. To exclude it, make a Membership in another Organization Home first, with `maxprice home set`. Each Provider has its own Home membership. Until a Codex session names a workspace, ChatGPT has no Home membership, counts nothing, and no ChatGPT workspace can be edited. After a change, `org` waits until the daemon shows it and nothing is being re-walked. Ctrl-C stops the wait, and the daemon finishes on its own.

```sh
maxprice org exclude 1a2b3c4d --confirm "Example Research"
```

| Exit | Meaning                                                                                                                                                                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | No Home membership yet; exclude of the Home membership's Organization; a label that does not match; a label another Organization already shows, or a full Label directory; settings.json cannot be read, or its Home or a tracked list is rejected (it is left as it is); another maxprice held the lock for 5 s; or a daemon error |
| 2    | A bad command or option, a name that matches no or several Organizations, a word that names no Provider, an empty or overlong label, or exclude off a terminal with no `--confirm`                                                                                                                                                  |
| 3    | The daemon is not running                                                                                                                                                                                                                                                                                                           |
| 4    | The daemon runs another version than this maxprice; nothing is written                                                                                                                                                                                                                                                              |
| 130  | `exclude`: Ctrl-C at the label prompt; nothing is written                                                                                                                                                                                                                                                                           |

### `maxprice home [set]`

`maxprice home [--json]` and `maxprice home set [--account <account>] [--org <org>] [--provider <provider>]` show or choose the Home membership, the Account and Organization a report describes under `--account home --org home`, and the one this machine's usage with no Account or Organization evidence counts under. Both need the daemon, and first wait for its initial scan.

- `home` prints one line per Tracked provider, the Home membership's Organization and Account by their labels, `Account not known` while no evidence names its Account, or `no Home membership yet` before one is chosen:

  ```
  Claude   Example Research · Alex
  ChatGPT  Pro plan · Account user-AbC
  ```

  `--json` prints `{"organizations":…,"accounts":…}`, the daemon's `/api/organizations` and `/api/accounts` answers verbatim, since no one route holds the Home membership.

- `set` makes a Membership Home. `--account` and `--org` name it as a report's do, one of each: a name, `home` (that side of the Home membership) or `all` (any). Either may be left out while the other names exactly one tracked Membership. With both, the Account must hold a Membership in that Organization. An Excluded organization is tracked in the same write, and `set` waits through its re-walk. As in Settings, the Account must be tracked and not Pending. The old Home's Account and Organization stay tracked, so moving Home excludes nothing. Each Provider has its own Home membership. `set` moves the one of the Provider its names resolve under, or that `--provider claude` or `--provider chatgpt` names. With only `home` or `all` while both Providers are tracked, `--provider` is needed.

A change takes a lock on `settings.lock`, writes the Home membership and the tracked lists alone, and waits as `org track` does. It prints a `Tracked …` line for an Organization it tracked, then the new Home and the one that stays tracked. Choosing the Home membership says so and exits 0.

```sh
maxprice home set --account Alex --org "Example Research"
```

| Exit | Meaning                                                                                                                                                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | No Home membership yet, or for ChatGPT no tracked Account list yet; an Account that is excluded or Pending; settings.json cannot be read, or its Home or a tracked list is rejected (it is left as it is); another maxprice held the lock for 5 s; or a daemon error                                   |
| 2    | A bad command or option, a name that matches no or several Accounts or Organizations, a word that names no Provider, an Account with no Membership in the Organization, flags that leave no or several tracked Memberships, or no `--provider` while both Providers are tracked and no name says which |
| 3    | The daemon is not running                                                                                                                                                                                                                                                                              |
| 4    | The daemon runs another version than this maxprice; nothing is written                                                                                                                                                                                                                                 |

### `maxprice key set|list|remove`

`maxprice key set`, `maxprice key list [--json]`, `maxprice key remove <account>` and `maxprice key remove --unfiled` connect, list or remove the claude.ai session keys the daemon reads the Usage limits with, one for each Account. They are kept in `secrets.json` in the data dir, readable by this user alone (0600), and never in settings.json. No command prints any part of a key.

- `set` connects an Account. It reads a key, checks it with claude.ai through the daemon, and stores it as the key of the Account it signs in to, replacing that Account's earlier key. It then hands the daemon every stored key and tracks that Account. A key for another Account is stored beside the first. On a terminal it asks for the key and shows nothing as it is typed or pasted. Otherwise it reads all of stdin, as in `maxprice key set < key.txt`. The key is never an argument, since argv lands in shell history and `ps`. It needs the daemon running, waits for its initial scan, and stores nothing until claude.ai lists the key's Organizations and names its Account. It then prints `Connected Blair (22222222), now tracked` and each of the key's Memberships with its Organization's tracking (Home, Tracked or Excluded), marked `(new)` when this machine did not know the Organization before the key:

  ```
  Connected Blair (22222222), now tracked
    Personal · Blair  Tracked
    Lab · Blair       Excluded (new)
  ```

  A new Organization starts Excluded. On a terminal `set` asks `Track <org>? [y/N]` for each, and tracks the ones answered `y` as `maxprice org track` does, waiting through the re-walk. Off a terminal it asks nothing and prints a `maxprice org track <org>` line for each.

- `list` shows each stored key, one row each: Account (its label), Id (its uuid's first 8), Connection (the key's, as the daemon holds it) and Set at (the date and its age). While a Hub is joined, At Hub says what the Hub holds for the Account, as its last status said: `connected`, `expired`, `error`, `not read yet` (a key it has not read), `no key`, or `unknown` before the daemon has reached the Hub. A local key never stands in for the Hub's. A key stored before keys were kept per Account, whose Account is not read yet, is one row, `Unfiled key`, with Id `—`. On a narrow terminal Set at drops. It needs the daemon running. `--json` prints `{"hubJoined":…,"keys":[…]}`: each row's `account` (its uuid, null for the unfiled key), `label`, `connection` (`connected`, `expired`, `error`, `disconnected`, or null when the daemon holds no such key), `setAt` and `atHub` (`connected`, `expired`, `error`, `pending`, `none`, `unknown`, or null with no Hub joined and for the unfiled key).
- `remove` removes one Account's key, and the daemon's copy when it runs. `--unfiled` removes the unfiled key, the only way to name it. It needs no daemon: one that is down starts without the key. It never touches the Hub's key. When the joined Hub holds one for the Account, it still exits 0 and adds the line `The Hub still holds a key for this Account; remove it on the Hub with maxprice-hub key remove <id>.` When that is not known, with no daemon or no answer from it, and settings.json names a Hub, the line is `If the Hub holds a key for this Account, remove it there with maxprice-hub key remove <id>.` An Account that holds no key, or `--unfiled` with no unfiled key, exits 2.

`<account>` is an Account's label, exact and case-sensitive, its uuid, an 8-character uuid prefix, or its email as read here, as for [`maxprice account`](#maxprice-account-listtrackexcludelabel). With the daemon not running, or not listing its Accounts, only a stored key's uuid or its prefix names one. The name is never printed back, since it may be a key pasted in its place.

A key stored before keys were kept per Account moves into its Account's entry by itself, once the daemon has read which Account it signs in to. While that key is expired or claude.ai cannot be reached it stays as it is, as the one key, and the daemon tries again at each start. A `set` of a key for its Account replaces it, as does any `set` while it is expired with its Account never read.

On a client joined to a Hub, the keys are the fallback poller's, and auto-heal pushes each one the Hub holds no working key for its Account, unless that Account's key was removed at the Hub after this key was set. A key stored before keys were kept per Account goes only to a Hub none of whose keys works.

The key is the `sessionKey` cookie of a browser signed in to claude.ai, a value starting `sk-ant-sid01-`. To copy it from a browser on another machine, open the developer tools at claude.ai, then Application (Chrome, Edge) or Storage (Firefox), Cookies, `https://claude.ai`, and copy the value of `sessionKey`. It is not Claude Code's OAuth token (`sk-ant-oat…`), which `set` refuses. maxprice never reads `~/.claude/.credentials.json`.

Ctrl-C at the key prompt exits 130, having stored nothing. Ctrl-C at a Track prompt exits 130 too. The key and its Account's tracking stay, and no Organization is tracked.

| Exit | Meaning                                                                                                                                                                                                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | The key is a Claude Code OAuth token, claude.ai refused it or could not be reached, secrets.json cannot be used or written, the daemon did not take the key (it is still stored, for the daemon's next start), its Account could not be tracked in settings.json (the key is stored and in use), or another daemon error |
| 2    | A bad command or option, an argument after `set` or `list`, no key given, a name that matches no or several Accounts, or one whose Account holds no key to remove, or no unfiled key to remove                                                                                                                           |
| 3    | `set`, `list`: the daemon is not running                                                                                                                                                                                                                                                                                 |
| 4    | The daemon runs another version than this maxprice; for `remove`, the change is still written                                                                                                                                                                                                                            |
| 130  | `set`: Ctrl-C at the key prompt (nothing is stored) or at a Track prompt (the key stays)                                                                                                                                                                                                                                 |

### `maxprice gateway connect|list|remove`

`maxprice gateway connect <url>`, `maxprice gateway list [--json]` and `maxprice gateway remove <url>` connect, list or remove the Gateways this client drains. They are CLIProxyAPI services that serve Claude Code's and Codex's requests on credentials of their own and keep a Gateway record of each. Each Gateway's URL and management key are kept in `secrets.json` in the data dir, readable by this user alone (0600), under its Gateway id, the first 16 hex digits of a hash of its URL. No command prints any part of a management key.

- `connect` reads the Gateway's management key, checks through the daemon that the Gateway at `<url>` answers and takes the key, and stores the URL and key, replacing the key of a Gateway already connected at that URL. It then hands the daemon every stored Gateway. On a terminal it asks for the key and shows nothing as it is typed or pasted. Otherwise it reads all of stdin, as in `maxprice gateway connect http://gw.example:8317 < key.txt`. The key is never an argument, since argv lands in shell history and `ps`. It needs the daemon running, and stores nothing when the check fails. A Gateway that does not answer, refuses the key, or answers something unreadable exits 1, saying `The Gateway didn't answer at that URL.`, `The Gateway refused that management key.` or `The Gateway answered, but not as CLIProxyAPI's management API does.`, then `Nothing was stored.` It then prints `Connected Gateway gw.example:8317 (0123456789abcdef)` and two warnings, since MaxPrice can read neither: set the Gateway's usage queue retention to 3600 seconds or more, and let nothing else drain its usage queue, since anything else that drains it takes records MaxPrice then never sees. Connecting tracks nothing. An Account first seen through the Gateway starts Excluded, which [`maxprice account list`](#maxprice-account-listtrackexcludelabel) shows and `maxprice account track` changes.
- `list` shows each stored Gateway, one row each: Gateway (its URL), Id (its Gateway id), State (`Draining`, `Statistics off`, `Unreachable`, `Key refused`, `Error`, or `not in use` when the daemon does not hold it), Last record (the age of the last record drained this run, or `none yet`), Drained by (`this machine`, or `the Hub` while the joined Hub drains it) and Set at (the date and its age). On a narrow terminal Set at, Last record and Drained by drop in that order. It needs the daemon running. `--json` prints `{"gateways":[…]}`: each row's `id`, `url`, `state` (`draining`, `unreachable`, `unauthorized`, `statistics-off`, `error`, or null), `lastRecordAt`, `drainedBy` (`this-machine`, `hub`, or null) and `setAt`.
- `remove` removes one Gateway, named by its URL or its Gateway id, and the daemon's copy when it runs. It needs no daemon. One that is down starts without the Gateway. A Gateway this client sent to its Hub stays on the Hub, where a Gateway is removed only at the Hub. While settings.json names a Hub, a line says so.

A URL is `http` or `https`, with no username, password, query or fragment. Its scheme and host are read in any case and a trailing slash is dropped, so `http://GW.example:8317/` is `http://gw.example:8317`. A URL that is not one is never printed back, since it may be a key pasted in its place.

While the client is joined to a Hub, the daemon sends each Gateway up to the Hub once, and the Hub drains it while it holds a working connection to it. This client drains it only while the Hub cannot. Ctrl-C at the key prompt exits 130, having stored nothing.

A Gateway can serve Codex as well, from the ChatGPT credentials it holds. Codex's logs never name the Gateway that served a response, so MaxPrice knows Codex's Gateway use only by the provider Codex was set to. Configure the Gateway as a custom provider in Codex's `config.toml`, a `[model_providers.<id>]` table whose `base_url` is the Gateway, with an id other than `openai`, chosen by `model_provider`. Until its Gateway record is matched, each response counts under this machine's ChatGPT Home membership. Once it is, the response belongs to the ChatGPT workspace of the credential that served it. A record this client drained also names that credential's ChatGPT Account, a Pending account known by the credential's email, which starts Excluded like any newly seen Account, so the response is counted only once that Account and the workspace are tracked, with `maxprice account track <email> --provider chatgpt` and `maxprice org track <workspace>`. A record the Hub drained names the workspace alone. A Gateway reached only by overriding `openai_base_url` looks in the logs like direct use of this machine's own ChatGPT login. Its usage counts under that login, and its Gateway records are ignored. While ChatGPT is not tracked, every Codex record is ignored.

| Exit | Meaning                                                                                                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | The Gateway did not answer, refused the management key or answered something unreadable (nothing is stored), secrets.json cannot be used or written, the daemon did not take the Gateways (the Gateway is still stored, for the daemon's next start), or another daemon error |
| 2    | A bad command or option, no URL or more than one argument, a URL that is not a Gateway URL, no Gateway with that URL or id connected to remove, no management key given, or one that is not printable ASCII with no spaces                                                    |
| 3    | `connect`, `list`: the daemon is not running                                                                                                                                                                                                                                  |
| 4    | The daemon runs another version than this maxprice; for `remove`, the change is still written                                                                                                                                                                                 |
| 130  | `connect`: Ctrl-C at the key prompt; nothing is stored                                                                                                                                                                                                                        |

### `maxprice hub join|leave`

`maxprice hub join <url> [--password] [--no-auto-heal]` and `maxprice hub leave` join this client to a MaxPrice Hub, or leave it. The Hub's URL and auto-heal are kept in settings.json, and its Hub password in secrets.json (0600).

- `join` joins the Hub at `<url>`: a host, `host:port` or a full URL, with `http://` and port 47100 when it names none. The URL cannot carry a username or password. It needs the daemon running, saves the config, hands it to the daemon and waits up to 10 s for the daemon to reach the Hub. Each join writes the URL, the password and auto-heal together, so re-run it to change any one of them.
- `leave` removes the Hub's URL and password, and tells the daemon when it runs. It needs no daemon, and keeps the auto-heal setting.
- `--password` says the Hub has a password. `join` asks for it, showing nothing as it is typed, or with no terminal reads all of stdin. Without it the join is passwordless, and a stored password is removed.
- `--no-auto-heal` never pushes this client's session keys to the Hub when it holds no working key for their Account. Auto-heal is on without it.

A rejected password, a Hub version mismatch or no answer in 10 s exits 1, with the config still saved. The daemon keeps retrying a Hub that did not answer. While the Desktop client on this machine is joined to a Hub too, `join` [warns](#a-desktop-client-on-the-same-machine). Ctrl-C at the password prompt exits 130, having saved nothing.

```sh
maxprice hub join hub.example:47100 --password
```

| Exit | Meaning                                                                                                                                                                                                                                                                    |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | The Hub rejected the password, is another version or did not answer in 10 s (the config is saved); another command left the Hub meanwhile; a file cannot be used or written; the daemon did not take the config (it is saved, for the next start); or another daemon error |
| 2    | A bad command or option, a missing or invalid URL, or no password given                                                                                                                                                                                                    |
| 3    | `join`: the daemon is not running                                                                                                                                                                                                                                          |
| 4    | The daemon runs another version than this maxprice; for `leave`, the change is still written                                                                                                                                                                               |
| 130  | `join --password`: Ctrl-C at the prompt; nothing is saved                                                                                                                                                                                                                  |

### `maxprice update`

`maxprice update [--check [--json]]` installs the newest maxprice from the update channel over this binary. `--check` only says whether a newer one is available, exiting 100 when it is and 0 when this one is current. With it, `--json` prints `{"current":…,"latest":…,"available":…}`. [Updating](#updating) says what it checks and what it restarts.

| Exit | Meaning                                                                                                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | The check or the update failed, and this binary is unchanged; or, with this binary already replaced, the restart failed or the restarted daemon did not report the new version within 30 s |
| 2    | Usage error                                                                                                                                                                                |
| 100  | `--check` found a newer maxprice                                                                                                                                                           |

### `maxprice help`

`maxprice help [<command>]` prints, with no command, the list of commands, the global options, the exit codes and the address of the User guide's Headless client Overview. With one, it prints that command's help, as `maxprice <command> --help` prints it. `maxprice` alone prints the list too.

| Exit | Meaning                                  |
| ---- | ---------------------------------------- |
| 2    | More than one command, or an unknown one |

### `maxprice --version`

`maxprice --version` prints the bare version, such as `0.9.0`, with no name, and nothing else.

| Exit | Meaning                    |
| ---- | -------------------------- |
| 2    | Another argument beside it |

## Exit codes

| Exit | Meaning                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Success                                                                                                                                                     |
| 1    | Failure: a daemon error, a timeout, a bad response or a crash                                                                                               |
| 2    | Usage error                                                                                                                                                 |
| 3    | The daemon is not running                                                                                                                                   |
| 4    | The daemon runs another version than this maxprice                                                                                                          |
| 5    | Another `maxprice serve` holds this data dir                                                                                                                |
| 6    | `maxprice serve` refused its settings.json                                                                                                                  |
| 100  | `maxprice update --check` found an update                                                                                                                   |
| 130  | Ctrl-C at a prompt: `key set` (the key or a Track prompt), `gateway connect`, `hub join --password`, `org exclude`, `account exclude` or `provider exclude` |

Nothing is written when a prompt is interrupted, but for a `key set` Track prompt, which comes after the key is stored. `key set`, `gateway connect` and `hub join --password` exit 130 themselves. At the `org exclude`, `account exclude` and `provider exclude` prompts the SIGINT ends the process, which a shell reports as 130 and a supervisor as a signal.

## Updating

```sh
maxprice update --check
maxprice update
```

`update` reads the Headless client's own channel entry, `headless-latest.json`, and installs a release only when it is signed by MaxPrice's key, under its own version, newer than this maxprice, and its binary runs here and prints that version. Anything else leaves this binary as it is. There is no downgrade and no rollback. The previous release stays on its release page. It never runs sudo, so this user must be able to read, write and search the binary's directory, as it can `~/.local/bin`.

After the swap:

- A running `maxprice.service` whose `ExecStart` is this binary is restarted with `systemctl --user restart maxprice.service`, and `update` waits up to 30 s for it to report the new version. If it does not, `update` exits 1 and names `maxprice service logs`.
- A unit that runs another binary is left running, and `update` says so.
- A `maxprice serve` outside the user unit, in a terminal, a [system unit](#a-systemd-system-unit) or another init, is left running, and `update` says to restart it. Until you do, commands exit 4 and name the two versions.
- Run as root, as for a shared `/usr/local/bin`, it restarts nothing. Each user restarts their own unit with `systemctl --user restart maxprice`.
- On macOS the same holds for the LaunchAgent. A running `com.maxprice.headless-client` whose program is this binary is restarted with `launchctl kickstart -k gui/$(id -u)/com.maxprice.headless-client`, and `update` waits on the agent's own data dir. One that runs another binary is left running. As root it restarts nothing, and each user runs that `launchctl kickstart -k` line.

The daemon checks the channel at boot and every 6 hours, and never installs anything. `maxprice status`'s Update line shows what it found: `! Update` with `→ maxprice update` when a newer release is out, `✓ Update current`, `– Update check failed` with the reason, or `– Update not checked yet` just after a boot. A failed check is not `✗`, since a server with no route to GitHub is not broken.

## A Desktop client on the same machine

A Desktop client and a Headless client on one machine can both join a Hub. They do not double-count, since the Hub keeps one copy of each usage event. But this machine's usage then splits between two Machine directory entries, so the Machine filter misleads. Join only one of them to a Hub.

The Headless client cannot tell whether the Desktop client's Hub is its own, so it warns whenever the Desktop client's settings name any Hub. On Linux they are `$XDG_DATA_HOME/com.maxprice.desktop/settings.json`, by default `~/.local/share/com.maxprice.desktop/settings.json`. On macOS they are `~/Library/Application Support/com.maxprice.desktop/settings.json`, whatever `XDG_DATA_HOME` is. It warns at `maxprice hub join`, as a line in `maxprice status`, and once in the daemon's log at boot. It never blocks.

## ChatGPT's limits and Codex's app-server

While ChatGPT is a Tracked provider, the daemon reads each tracked ChatGPT Membership's limits two ways. Codex writes a reading into its session log beside each response, and the daemon reads those with the rest of the logs. Every 5 minutes it also asks Codex itself, once for each Codex home it reads (`codex-paths`), by starting Codex's own app-server in that home:

```sh
CODEX_HOME=<home> codex -c features.plugins=false -c skills.bundled.enabled=false -c analytics.enabled=false app-server
```

It asks the app-server which account the home is signed in to, then for its limits, then closes its input, which ends it. A read that has not finished in 30 seconds is killed, unless the home keeps its login in the macOS keychain (below), as is an app-server still running 5 seconds after its input closed. It is never left running between reads, and it is the only program the daemon starts besides `codex --version`, which it runs once on each `codex` it finds, to know its version. Through the app-server the daemon reads what the logs never carry: the credit limit a workspace sets for each member, which it records and reports to a Hub but never shows, and the limits of use the logs never saw (Codex cloud, another machine). It reads only the workspace selected in that home. To read another workspace's limits, sign in to it in another Codex home on this machine and add that home to `codex-paths`. The app-server also reports the login's email and its workspace's plan, which the logs report too. The daemon names an Account by that email and a workspace by that plan's word (`Pro plan`), keeping both in memory alone. Neither is written to disk or reported to a Hub, so after a restart an Account whose home is still signed out reads `Account <first 8>` until it signs in again.

**The daemon never reads a Codex home's login.** It never opens `auth.json` or the keyring entry Codex keeps its sign-in in, and it takes no ChatGPT password, token or cookie. On macOS it reads one setting of the home's `config.toml` before each read, `cli_auth_credentials_store`, to know whether the login is in the keychain. Only Codex touches the login. The app-server refreshes an expiring sign-in as any Codex window does, under Codex's own locks, and the daemon never signs in, signs out, switches workspace, redeems a limit reset or starts a Codex session. When a home is signed out, its sign-in has expired, or it signed in with an API key, its Account's lines say `Codex signed out`. Run `codex login` on this machine, with `CODEX_HOME` set to the home for a home other than `~/.codex`.

**The macOS keychain prompt.** A home whose `config.toml` sets `cli_auth_credentials_store = "keyring"` or `"auto"` keeps its login in the macOS keychain. Every `codex` OpenAI signs reads the others' login there with no prompt. A `codex` OpenAI did not sign, such as one you built from source, is different: when it signed in and the daemon starts another `codex`, or the other way round, macOS asks whether "codex" may use your confidential information stored in "Codex Auth". The prompt names `codex`, never MaxPrice. The app-server waits on it, so for such a home the daemon waits too, as long as it takes, and starts no second `codex` for that home meanwhile. After 30 seconds unanswered, `maxprice status`'s Codex line says `1 home waiting on Codex: choose Always Allow on the keychain prompt from "codex", or set the codex that signed in`, and that home's Account's lines end `Codex has not answered`. There are two ways out. Choose **Always Allow** on that prompt, with your login keychain password, and that read goes through and no later one asks; Allow lets only that one through. Or run `maxprice settings set codex-binary <path>` with the `codex` you signed in with: the daemon ends the waiting `codex` and reads again with that one at once. Stopping the daemon, excluding ChatGPT or dropping the home from `codex-paths` also ends it. If you choose Deny, Codex answers as a signed-out home, three prompts later, so the lines end `Codex signed out, or its keychain prompt was denied`, `status` still names `codex login`, and the next read 5 minutes later asks again. A home that keeps its login in `auth.json`, and every home on Linux, never meets the prompt.

**Through a Hub.** While this client is [joined to a Hub](#maxprice-hub-joinleave), it reports to the Hub what its Codex homes read and how each is signed in, once it connects and again within 10 seconds of a new reading. The Hub never reads ChatGPT itself. It joins what every connected client reports, the newest of each window, credit limit and balance from any machine, and the ChatGPT lines of `live` and `status` show the Hub's: a reading another machine made, and a login state that is the best of every connected machine's homes. A line then says `Codex signed out` only when no connected machine's home is signed in to that Account, and `codex login` runs on the machine whose home signed out. A Membership the Hub has nothing of yet shows this machine's own reading. A client that has never tracked ChatGPT reports nothing. One that excludes Anthropic stays joined to a Hub that holds no working claude.ai key, since it reads no Claude limit. One that tracks Claude falls back to its own polling there.

A start writes nothing in `sessions/`. It writes to the home what any Codex program writes there: Codex's SQLite databases (`state_5.sqlite`, `logs_2.sqlite` and their siblings, with their `-wal` and `-shm` files), `installation_id`, `models_cache.json` and a temporary directory under `tmp/`. The `-c` options keep it from syncing plugins, rewriting the bundled skills and sending analytics. A `codex` of another version than the one you use can update those databases to its own version, so keep them alike, or set `codex-binary` to the one you use.

The daemon starts the `codex` set by `maxprice settings set codex-binary <path>` while it is 0.154.0 or later. Otherwise it starts the first `codex` 0.154.0 or later on its `PATH`, else the newest it finds where Codex installs: `~/.local/bin/codex` (the standalone installer), npm's global packages (the native binary inside `@openai/codex`, never its Node script), Homebrew's `bin`, the desktop app (`/Applications/Codex.app` on macOS, `/usr/lib/chatgpt` on Linux) and the IDE extension (`openai.chatgpt` in VS Code's, Cursor's and Windsurf's extension directories, remote servers' included). A daemon run by systemd or launchd has no shell's `PATH`, so it relies on those places, or on `codex-binary`. With no `codex` 0.154.0 or later, ChatGPT's limits come from the logs alone, and `maxprice status` says so. It looks again before every read, so a Codex installed, updated or set later is used from that home's next read on. `maxprice status` names the one in use.

## The data dir

The data dir is `$XDG_DATA_HOME/maxprice`, or `~/.local/share/maxprice` when `XDG_DATA_HOME` is unset or not absolute, on macOS as on Linux. The daemon and every command compute it the same way, so a shell with another `XDG_DATA_HOME` reaches another daemon. `maxprice service status` flags a unit or agent whose data dir is not the shell's. `serve` creates it 0700 and tightens one that group or others can reach, so only this user can open the files in it. Keep it on a local filesystem, since its locks, its socket and its SQLite files are unsupported on a network filesystem.

| File                                           | What it holds                                                                                                                                           | Mode                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `daemon.sock`                                  | The daemon's socket, which every other command connects to. The next `serve` removes a stale one                                                        | 0600                 |
| `serve.lock`                                   | The lock that keeps one `serve` per data dir, and the pid of the last `serve` that took it                                                              | 0600                 |
| `settings.json`                                | This client's settings, written by `settings`, `account`, `org`, `home`, `key set` and `hub`, and by a first boot's Home, or ChatGPT's                  | 0600                 |
| `settings.lock`                                | The lock every settings write takes                                                                                                                     | 0600                 |
| `secrets.json`                                 | The claude.ai session keys, the Hub password, and each Gateway's URL and management key; there is no file while none is stored                          | 0600                 |
| `update-check.json`                            | The daemon's last check of the update channel, which `status` shows                                                                                     | 0600                 |
| `relaunch.json`                                | macOS, under launchd: the daemon's starts in the last 15 minutes and why it last stopped, which `service status` shows                                  | 0600                 |
| `serve.log`, and `serve.log.1` once rotated    | macOS, under launchd: the daemon's log, which `service logs` shows                                                                                      | 0644, from launchd   |
| `machine-id`                                   | This machine's id, minted at its first boot; a Hub knows the machine by it                                                                              | umask                |
| `local-archive.sqlite`, with `-wal` and `-shm` | The Local archive: this machine's own usage events, kept after Claude Code prunes their JSONL                                                           | 0644, less the umask |
| `usage-history.jsonl`                          | The Usage history: the usage-limit samples the daemon took or received from a Hub                                                                       | umask                |
| `scan-cache.json`                              | The parse cache, so a restart re-reads only the JSONL that changed                                                                                      | umask                |
| `codex-scan-cache.json`                        | While ChatGPT is tracked: the Codex parse cache, so a restart re-reads only the Codex rollouts that changed                                             | umask                |
| `pricing-cache.json`                           | The last LiteLLM price list fetched                                                                                                                     | umask                |
| `organizations.json`                           | The Organizations the daemon has seen, with their plans                                                                                                 | umask                |
| `organization-labels.json`                     | The Organization labels                                                                                                                                 | umask                |
| `organization-assertions.json`                 | The Organization assertions                                                                                                                             | umask                |
| `organization-repair.json`                     | The record of the repair a change to the tracked sets runs                                                                                              | umask                |
| `account-pairs.json`                           | Which Account each email seen in the logs belongs to, by a hash of the address; never sent anywhere                                                     | umask                |
| `sample-stamps.json`                           | When the Usage history last stamped its own samples with an Account or Organization                                                                     | umask                |
| `hub-sample-exchange.json`                     | The Hub and stamp times of the last whole-history sample exchange with a joined Hub                                                                     | umask                |
| `fleet-events.sqlite`, with `-wal` and `-shm`  | The Fleet replica, while a Hub is joined and `fleet-replica` is on; a disposable copy of the Hub's events                                               | 0644, less the umask |
| `fleet-forget.json`                            | A forget on the Hub still in progress, with its receipts, so a lost answer never repeats it                                                             | umask                |
| `machine-directory.json`                       | A copy of the Hub's Machine directory, for machine names while the Hub is away                                                                          | umask                |
| `identity-directory.json`                      | The Identity directory, which folds a project's checkouts across machines                                                                               | umask                |
| `gateway-evidence.json`                        | Which Account and Organization each matched Gateway record names, by the log line it matched; never sent anywhere                                       | umask                |
| `gateway-pending.json`                         | The Gateway records not yet matched (kept 24 hours), the ids of those already seen, and the records drained here that a joined Hub has not yet received | umask                |
| `gateway-relay.json`                           | Per Hub, where its Gateway record feed was last read, and the Gateways already sent to it                                                               | umask                |

A file marked umask has the mode the umask gives a new file. A write to most of these goes through a temporary file beside it, renamed into place. A file the daemon cannot read is kept beside it as `<name>.bak`, and the daemon starts that part empty.

A first boot over Claude Code logs, with no session key and no Hub, writes `daemon.sock`, `serve.lock`, `settings.json` (its Home membership and tracked Accounts), `settings.lock`, `update-check.json`, `machine-id`, the Local archive, `scan-cache.json`, `organizations.json`, `organization-repair.json` and `account-pairs.json`. The others appear with what they hold.

On Linux, both the archive reset below and the data deletion in [Uninstalling](#uninstalling) require `realpath` with `-m -s` support (GNU coreutils or a compatible implementation). These options normalize `.` and `..` lexically without following symlinks, matching the client's path calculation even when a symlink precedes `..` or a component does not exist. Deletion runs only if normalization succeeds. If the tool is missing or rejects these options, install a compatible coreutils tool before retrying. This requirement applies to these shell cleanup recipes. macOS's `realpath` has neither option, so each recipe has a macOS form, which hands the same steps to zsh, present on every Mac, whose `:a` modifier normalizes a path the same way.

Deleting the data dir resets the client. It loses the settings, the session key and the Hub password, and on a client with no Hub, what no other place holds: the Local archive's events whose JSONL Claude Code has since pruned, and the Usage history's samples. A Hub keeps its own copies of the events and samples it received. It also loses the machine id, so a Hub sees the next boot as a new machine, and this machine's past usage stays under the old Machine directory entry. To reset only the Local archive, stop the daemon and delete the archive with its `-wal` and `-shm` files. Like the client, this recipe ignores an unset, empty or relative `XDG_DATA_HOME`:

```sh
case "${XDG_DATA_HOME:-}" in
  /*) data_dir="$XDG_DATA_HOME/maxprice" ;;
  *) data_dir="$HOME/.local/share/maxprice" ;;
esac
data_dir=$(realpath -m -s -- "$data_dir") &&
  rm -f -- "$data_dir/local-archive.sqlite" "$data_dir/local-archive.sqlite-wal" "$data_dir/local-archive.sqlite-shm"
```

On macOS:

```sh
zsh -f <<'EOF'
case "${XDG_DATA_HOME:-}" in
  /*) data_dir="$XDG_DATA_HOME/maxprice" ;;
  *) data_dir="$HOME/.local/share/maxprice" ;;
esac
data_dir=${data_dir:a} &&
  rm -f -- "$data_dir/local-archive.sqlite" "$data_dir/local-archive.sqlite-wal" "$data_dir/local-archive.sqlite-shm"
EOF
```

The next boot fills it again from the JSONL still on disk.

## Uninstalling

On macOS, first note the `Data dir:` line that `maxprice service status` prints. It is the agent's data dir, which the cleanup below removes. If you cannot tell which data dir the agent served, skip that cleanup.

```sh
maxprice service uninstall && rm ~/.local/bin/maxprice
```

The binary goes only once the service is gone, so a failed `uninstall` leaves the command that retries it. Run `rm ~/.local/bin/maxprice` alone only when you never installed the service on this machine, so there is no unit or agent left to start it, and `service uninstall` fails for want of a systemd user manager or a macOS login session.

On Linux, `service uninstall` stops and disables the unit and removes its file. It keeps the data dir with its secrets.json, the unit's drop-ins in the `maxprice.service.d` dir it names (`~/.config/systemd/user/maxprice.service.d` by default), and linger. Stop any `maxprice serve` running outside the unit, then remove those too if you want them gone: that `.d` dir, `loginctl disable-linger` when nothing else of yours needs it, and the data dir, which deletes everything [the data dir](#the-data-dir) lists, the Local archive included. This recipe also ignores an unset, empty or relative `XDG_DATA_HOME` and requires the `realpath -m -s` support described [above](#the-data-dir):

```sh
case "${XDG_DATA_HOME:-}" in
  /*) data_dir="$XDG_DATA_HOME/maxprice" ;;
  *) data_dir="$HOME/.local/share/maxprice" ;;
esac
data_dir=$(realpath -m -s -- "$data_dir") &&
  rm -r -- "$data_dir"
```

For a system unit, in place of `service uninstall`:

```sh
sudo systemctl disable --now maxprice-dev
sudo rm /etc/systemd/system/maxprice-dev.service
sudo systemctl daemon-reload
```

On macOS, `service uninstall` unloads the agent, which stops it, and removes its plist. It keeps the data dir with its secrets.json, `serve.log` and `relaunch.json`. Stop any `maxprice serve` running outside the agent, then remove the data dir too if you want it gone, which deletes everything [the data dir](#the-data-dir) lists, the Local archive included. The recipe removes this shell's data dir. When the agent's `Data dir:` you noted is another, first export `XDG_DATA_HOME` as the directory that holds the agent's, which is the agent's data dir without its last `/maxprice`, as in `export XDG_DATA_HOME=/Users/dev/data`, or run `unset XDG_DATA_HOME` when the agent's is `~/.local/share/maxprice`. The recipe's `zsh` sees only exported variables. This recipe ignores an unset, empty or relative `XDG_DATA_HOME` too:

```sh
zsh -f <<'EOF'
case "${XDG_DATA_HOME:-}" in
  /*) data_dir="$XDG_DATA_HOME/maxprice" ;;
  *) data_dir="$HOME/.local/share/maxprice" ;;
esac
data_dir=${data_dir:a} &&
  rm -r -- "$data_dir"
EOF
```

For a [LaunchDaemon](#a-launchdaemon-on-macos), in place of `service uninstall`:

```sh
sudo launchctl bootout system/com.maxprice.headless-client.dev
sudo rm /Library/LaunchDaemons/com.maxprice.headless-client.dev.plist
```

## Troubleshooting

Start with `maxprice status`. Each line that has a fix names the command for it.

| What you see                                                                                      | What to do                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `the daemon is not running.` (exit 3)                                                             | Run the hint it prints: `systemctl --user start maxprice` once the unit is installed (on macOS `launchctl kickstart gui/$(id -u)/com.maxprice.headless-client` once the agent is), else `maxprice service install` or `maxprice serve`. A shell with another `XDG_DATA_HOME` reaches another daemon |
| `the daemon is X but this maxprice is Y.` (exit 4)                                                | This binary and the daemon differ, as after an install over a running daemon: `systemctl --user restart maxprice` (on macOS `launchctl kickstart -k gui/$(id -u)/com.maxprice.headless-client`), or restart your `serve`                                                                            |
| `the daemon is already running for …`: `serve` exits 5                                            | Another `maxprice serve` already holds this data dir; use that one                                                                                                                                                                                                                                  |
| `Fix the file, then start the daemon again.`: `serve` exits 6                                     | It refused `settings.json`, for the reason on the line above. Fix the file, then start it again                                                                                                                                                                                                     |
| The unit failed, or stops when you log out                                                        | `maxprice service logs -n 100` says why; `maxprice service install` clears a failed state, and `loginctl enable-linger` keeps it running after logout                                                                                                                                               |
| Every `service` verb exits 1: `no systemd user manager here (…)`                                  | Run `maxprice serve` under another init; see [Other inits](#other-inits)                                                                                                                                                                                                                            |
| The agent stopped (macOS)                                                                         | `maxprice service status` says why, from `relaunch.json`, and `maxprice service logs -n 100` shows what the daemon logged; `maxprice service install` clears the relaunch count and starts it again                                                                                                 |
| Every `service` verb exits 1: `no launchd GUI session for this user here (…)`                     | Log in to the Mac, at its screen or through Screen Sharing, then run it again; for a Mac nobody logs in to, see [A LaunchDaemon on macOS](#a-launchdaemon-on-macos)                                                                                                                                 |
| `maxprice` is killed as it starts (`killed`, exit 137), or hangs before printing anything (macOS) | A browser download left it quarantined: `xattr -d com.apple.quarantine ~/.local/bin/maxprice`. A binary copied over an older one in place is killed too; install it again with the [Install](#macos) line, which writes a new file                                                                  |
| Limits print `—`                                                                                  | No fresh reading: with no Hub, set the session key with `maxprice key set`, then check the Limits line of `maxprice status`                                                                                                                                                                         |
| A report misses recent sessions                                                                   | Check that its Account and Organization are tracked (`maxprice account list`, `maxprice org list`), check `maxprice settings get claude-paths`, then `maxprice rescan`                                                                                                                              |
| A model shows no cost                                                                             | `maxprice pricing refresh`, then the Pricing line of `maxprice status`. Under `cost-mode display` a request counts only the cost its log recorded, and current Claude Code records none, so it reads $0                                                                                             |
| `'alpha' names 2 projects; give its path` (exit 2)                                                | Pass the project's path, such as `--project ~/git/alpha`                                                                                                                                                                                                                                            |
| `--machine needs the Fleet replica, which is off here: …` (exit 2)                                | Join a Hub, and leave `fleet-replica` on                                                                                                                                                                                                                                                            |

## Platform floor

On Linux, `maxprice` is built by Bun for linux-x64 and links against glibc. In each image below, it ran as a new user other than root, with no network: `maxprice --version`, then `maxprice serve` over a small synthetic set of Claude Code logs, then `maxprice status` against that daemon, and `maxprice daily`, which answered the same totals in every image that ran it. The floor, the oldest glibc where all three pass, is **glibc 2.28** (Rocky Linux 8). No older glibc was tried.

| Image          | glibc       | `--version`                       | `serve`                  | `status` |
| -------------- | ----------- | --------------------------------- | ------------------------ | -------- |
| `ubuntu:20.04` | 2.31        | exit 0                            | scanned; SIGTERM exits 0 | exit 0   |
| `ubuntu:22.04` | 2.35        | exit 0                            | scanned; SIGTERM exits 0 | exit 0   |
| `ubuntu:24.04` | 2.39        | exit 0                            | scanned; SIGTERM exits 0 | exit 0   |
| `debian:11`    | 2.31        | exit 0                            | scanned; SIGTERM exits 0 | exit 0   |
| `debian:12`    | 2.36        | exit 0                            | scanned; SIGTERM exits 0 | exit 0   |
| `rockylinux:8` | 2.28        | exit 0                            | scanned; SIGTERM exits 0 | exit 0   |
| `rockylinux:9` | 2.34        | exit 0                            | scanned; SIGTERM exits 0 | exit 0   |
| `alpine`       | none (musl) | exit 127: the shell's `not found` | not run                  | not run  |

- **musl.** There is no musl build. On Alpine the glibc binary does not start. The kernel finds no glibc loader, and the shell reports `not found`.
- **arm64.** There is no Linux arm64 build. The Linux tarball is x86-64 only.
- **No runtime check.** On a host below the floor the loader fails before any of maxprice's code runs, so the first command fails with the loader's own message.
- **The kernel.** The containers share the host's kernel, so the table says nothing about an older kernel.
- **systemd.** `systemd-analyze verify` reports no problem with the generated unit or the system unit above under systemd 259, as user and system units, or under Rocky Linux 8's systemd 239. The 239 warning about an unknown service type came only from a separate deliberate `Type=bogus` control. Neither MaxPrice unit emitted it. With no user manager in a container, 239 parsed the generated unit as a system unit. Neither ran under a manager for this table.

### The macOS floor

On macOS, `maxprice` is built by Bun for darwin-arm64, which is Apple Silicon only, with no Intel or universal build. Its binary names **macOS 13.0** as its minimum (`vtool -show-build` reads `minos 13.0`), which is Bun 1.3.14's own floor, so an older macOS refuses to start it.

- **Where it ran.** It ran on macOS 27.2.1, on an Apple Silicon Mac mini: `--version`, `serve` in a terminal and as the LaunchAgent, `status`, the reports, and `maxprice update` from one build to the next. No macOS between 13 and 27 was tried.
- **launchd.** `plutil -lint` accepts the generated LaunchAgent and the [LaunchDaemon](#a-launchdaemon-on-macos) above. The LaunchDaemon was not run.
