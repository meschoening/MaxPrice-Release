# Overview

The Desktop client is the MaxPrice app. It reads the session logs Claude Code writes on your computer, and Codex's once you turn ChatGPT on. Its window shows what that use would cost at API prices and how close you are to your plans' usage limits.

## Platforms

| System  | Download                                                     | Tray and Popout | Updates itself |
| ------- | ------------------------------------------------------------ | --------------- | -------------- |
| macOS   | One `.dmg` for Apple Silicon and Intel, signed and notarized | Yes             | Yes            |
| Windows | An `.exe` installer for x64, not code-signed                 | Yes             | Yes            |
| Linux   | A `.deb` for x64, for Debian, Ubuntu and their derivatives   | No              | No             |

On a Linux server with no desktop, or a Mac that nobody sits at, use the [Headless client](../headless-client/overview.md) instead.

## What it shows

The [top bar](filters.md#the-top-bar) holds two reports and Settings:

- [Live](live.md): today's cost, your [usage limits](../concepts/usage-limits.md), a chart of your usage over time and where it went.
- [Projects](projects.md): your usage by [project](../concepts/projects.md), each project's Claude Code and Codex sessions, and the [detail](projects.md#session-detail) of one session.
- [Settings](settings.md): which Providers, Accounts and Organizations count, where the logs are read from, your [claude.ai session key](../concepts/usage-limits.md#the-claudeai-session-key), a [Hub](../concepts/hubs.md), and the app itself.

The [filters](filters.md) and the [Scope](filters.md#the-scope), which chooses whose usage counts by [Account and Organization](../concepts/organizations.md), narrow every report.

On macOS and Windows a [tray icon](tray.md) stays in the menu bar or notification area, with a small Popout of your limits and today's cost. By default, closing the window hides it and leaves MaxPrice running, and you get back to it from the tray icon.

## Find

**Find anything** in the top bar, or ⌘K on macOS and Ctrl+K on Windows and Linux, opens a search over every session and project you have ever used, your Accounts and the sections of Settings. Type the start of a session id, part of a project's name or directory, a model such as **opus**, an Account or a setting, and the results show in groups: **Sessions**, **Projects**, **Accounts** and **Settings**.

![Find, open on northwind-web: its sessions, costliest first, above the project itself](../../screenshots/finder.light.png "Find")

Find searches all time and the usage of every tracked [Membership](../concepts/organizations.md#memberships), whatever the filters and the [Scope](filters.md#the-scope). A session's result shows when it was last active and its whole cost. A project's shows when it was last active and its **Cost, all time**.

The arrow keys move through the results, **Enter** opens the marked result, or the first, and **Esc** closes Find. Each kind of result does one thing:

- A session opens its [detail](projects.md#session-detail), whole, whatever the filters and the Scope.
- A project sets the Project filter to it and opens [Projects](projects.md).
- An Account, listed only while the [Account filter](filters.md#the-account-filter) shows, sets the Account filter to it.
- A setting opens Settings at its section.

While two or more [Organizations](../concepts/organizations.md) are tracked, an [owner-less](../concepts/organizations.md#owner-less-usage) session still counted under its [Presumed organization](../concepts/organizations.md#presumed-organization) carries an **Unknown** tag, since its Account can't be determined. Typing **unknown** lists those sessions, with [Settings › Unattributed usage](settings.md#unattributed-usage), where you assign them.

## How it works

MaxPrice has two parts on your computer: the window, and a data engine that starts and stops with MaxPrice. The engine watches Claude Code's logs, prices every request and keeps a copy of your usage in the [Local archive](../concepts/archive.md#the-local-archive). The window shows what the engine reports.

What it reads and what it keeps are on the [home page](../index.md). Your usage leaves the computer only if you [join a Hub](join-a-hub.md).

## Where to start

1. [Install](install.md) the Desktop client.
2. Open it for the [first run](first-run.md), and paste your claude.ai session key to see your real limits.
3. Read [Live](live.md), the page it opens on.

If you use Claude Code on more than one machine, [join each one to a Hub](join-a-hub.md). [Update](update.md) explains how new versions arrive, and [Troubleshooting](troubleshooting.md) covers what to do when something looks wrong.
