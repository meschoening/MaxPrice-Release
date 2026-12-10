# MaxPrice User guide

MaxPrice shows what your Claude Code and Codex use would cost at API prices, and how close you are to your plans' usage limits. It reads the session logs each Agent writes on your machine, prices every request, and charts the result by hour, day, session and project.

<!-- providers -->

## Claude

Claude Code writes its session logs under `~/.claude/projects` or `~/.config/claude/projects`, or under `$CLAUDE_CONFIG_DIR/projects`. MaxPrice reads the folders [Settings › Claude data paths](desktop-client/settings.md#claude-data-paths) lists, and tracks Claude from the start.

Its [usage limits](concepts/usage-limits.md), such as 5-hour and weekly, come from claude.ai once you connect an Account with its session key.

## ChatGPT

MaxPrice reads nothing of Codex until you turn ChatGPT on, in the Desktop client's [Settings](desktop-client/settings.md#tracking-a-provider) or with `maxprice provider track chatgpt`. Then it reads the session logs in each Codex home, which is `~/.codex` or where `$CODEX_HOME` points unless you list others.

Its [usage limits](concepts/usage-limits.md) come from Codex's logs and from Codex itself, which MaxPrice starts for a moment every 5 minutes. MaxPrice never signs in to ChatGPT.

<!-- /providers -->

![The Live page: today's cost and its tokens, Limits with its 5-hour and weekly limits, and this week's chart by model](../screenshots/landing-live.light.png "Live, in the Desktop client")

MaxPrice never changes the Agents' logs. It keeps usage alone: when each request ran, its model, its token counts and cost, and the directory it ran in, never your prompts or the replies. It keeps that history after the Agents delete their old logs. Your usage stays on your machine unless you join it to a Hub.

Apart from a Hub and any [Gateway](desktop-client/settings.md#gateways) you connect, MaxPrice connects to three places: claude.ai, for Claude's limits, only once you connect an Account; LiteLLM's model prices on GitHub; and MaxPrice's update channel. While ChatGPT is tracked, the Codex that MaxPrice starts to read its limits connects to ChatGPT itself, as Codex always does.

## Which do I need?

<!-- cards -->

### [Desktop client](desktop-client/overview.md)

See your usage and cost on your own computer, in a window with reports, charts and Settings. On macOS and Windows it also has a tray icon with a Popout.

macOS (Apple Silicon and Intel), Windows x64, Linux x64 (`.deb`)

### [Headless client](headless-client/overview.md)

Track a Linux server or a Mac that nobody sits at, with the `maxprice` terminal command and a daemon that runs as a service.

Linux x64, glibc 2.28 or later; macOS 13 or later, Apple Silicon

### [Hub tray app](hub-tray-app/overview.md)

See several machines in one place. The Hub runs in the tray or the menu bar of an always-on Windows PC or Mac, with a Popout and a console. Its download is "MaxPrice Hub".

macOS (Apple Silicon), Windows x64

### [Headless Hub](headless-hub/overview.md)

Run that Hub on a Linux server or a Mac instead. It is the `maxprice-hub` terminal command, run as a service, and it can publish a read-only Hub page.

Linux x64, glibc 2.28 or later; macOS 13 or later, Apple Silicon

<!-- /cards -->

A [Hub](concepts/hubs.md) is optional. One machine with the Desktop client or the Headless client needs nothing else.

Every product is on the [releases page](https://github.com/meschoening/MaxPrice-Release/releases). On macOS and Windows the Desktop client and the Hub tray app update themselves. On Linux, install a new `.deb` to update the Desktop client. The two terminal binaries update only when you ask them to. This guide describes the version named at the foot of every page.

## Concepts

- [Accounts and Organizations](concepts/organizations.md): which login and Organization your usage belongs to, and which ones MaxPrice counts.
- [Usage limits](concepts/usage-limits.md): the limits your plans set, and what reads them.
- [Cost modes and pricing](concepts/cost-modes.md): how MaxPrice prices each request, at Anthropic's and OpenAI's API rates.
- [Projects](concepts/projects.md): how directories, worktrees and checkouts on other machines become one project.
- [Hubs and the fleet](concepts/hubs.md): what a Hub does, what a client sends it, and what both Hubs share.
- [The archive and where data lives](concepts/archive.md): the copy of your usage MaxPrice keeps, and where each product keeps its files.
