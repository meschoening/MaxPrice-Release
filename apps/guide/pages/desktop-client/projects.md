# Projects

Projects shows what each piece of work cost in the Date range. It has one row per [Project](../concepts/projects.md), with a repository's [Worktrees](../concepts/projects.md#worktrees) and its [checkouts on other machines](../concepts/projects.md#repo-identity) folded into it. The list fills the page, and a panel beside it describes the project you choose, or all projects while none is chosen.

![Projects: the Date range over the list of projects, each with its trend, cost and last activity, maxprice opened to its folders, and the panel beside it with all projects' totals](../../screenshots/projects-worktree-expanded.light.png "Projects, with a project opened to its folders")

## The Date range

Projects has its own Date range, at the top of the page. No other page follows it. The dates it covers are written beside it, as **Nov 29 to Dec 5**.

| Choice        | Covers                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| **Today**     | Today, as a calendar day                                                                                 |
| **This week** | This week, as [Settings › Data › Week](settings.md#week) sets it, by default today and the 6 days before |
| **30 days**   | Today and the 29 days before                                                                             |
| **90 days**   | Today and the 89 days before                                                                             |
| **All time**  | Every day there is usage for                                                                             |

In a narrow window they read **Today**, **Week**, **30d**, **90d** and **All**. Days are counted in the timezone set in [Settings › Data](settings.md#timezone). There is no custom range.

## The list

| Column          | Shows                                   |
| --------------- | --------------------------------------- |
| **Project**     | Its name, and its directory under it    |
| **Trend**       | Its cost over the Date range, as a line |
| **Cost**        | Its cost                                |
| **Last active** | The day of its last request             |

[Every figure answers the Date range](../concepts/projects.md#projects-and-the-date-range), the trend too. Each trend is drawn to its own scale, so it shows when a project was busy, not how it compares with the others.

The trend's title is the two ends of its line. On **Today** that is midnight and **Now**. On the other ranges it is the first day the line covers and **Today**, as **Sep 25** and **Today**. On **All time** the first day is the earliest first activity among the projects, so a filter can move it, but the search box doesn't. One in an earlier year reads as its month and year, as **Jun 2026**.

The line has one point an hour on Today, one a day on This week and 30 days, and one a week on 90 days and All time. A week is seven days counted back from today, so only the oldest can be short. Hover over the title to see the step.

The list starts with the most expensive project. Click **Project**, **Cost** or **Last active** to sort by it, and again to reverse.

A project with no activity for 90 days or more is [stale](../concepts/projects.md#stale-projects), and has its name and cost in a softer grey.

While the Scope holds both Providers' Memberships, each project's name leads with the mark of each Provider that worked in it in the Date range, **C** for Claude and **G** for ChatGPT. A directory used by Claude Code and Codex is one project with both marks. With the top bar's Provider switch on one Provider the marks go.

### Folders

A project that folds more than one directory has a chevron before its name. Click it to open the project into one row per folder: first each checkout's own directory, then its worktrees, each with its own trend, cost and last activity. A folder [merged by hand](#merging-projects) carries **Merged by hand**. Click the chevron again to close it.

### Search

The search box at the top of the list keeps the projects whose name or directory contains the text, a folder's included, and those with a session whose id contains it. A project kept for one of its folders opens to that folder. A session kept for its id is listed under its project, as **A session id matches**. Click it for its [detail](#session-detail). Session ids are matched from three characters.

Search looks only in the Date range. When nothing in it matches, the list says so. [Find](overview.md#find) searches all time.

## The panel

With nothing chosen, the panel beside the list reads **All projects**, with how many there are, and sums every project the list shows: the Date range's cost, **Sessions**, **Tokens**, **First seen**, **Last active** and, when there are several, **Machines**, a chart of the **Last 30 days**, and **Models**, which divides the cost between model families.

Click a row for that project's panel, or a folder's row for that folder alone. Click the row again, press **Esc**, or the panel's **×**, to go back to all projects. In a narrow window a chosen row's panel takes the list's place. Its **←**, where the **×** stands in a wide window, goes back to the list at the row you left, and so does **Esc**.

![Projects: northwind-api chosen, its panel with its cost this week, its figures, its last 30 days by model, its models and its five costliest sessions, with All 15 to list every one](../../screenshots/projects-sessions.light.png "A project's panel")

A project's panel shows, from the top:

- Its name and directory, the **…** menu and **×**.
- Its cost in the Date range, under the Date range's name.
- **Sessions**, **Tokens**, **First seen**, which is the day of its first usage ever, whatever the Date range, and **Last active**. **Machines** counts the machines it ran on when there are several, only with a [Hub](../concepts/hubs.md) and its [Fleet replica](../concepts/hubs.md#fleet-replica). Hover it for their names. While the Scope spans two or more [Organizations](../concepts/organizations.md), **Organizations** names the project's.
- **Last 30 days**, its cost by day and model. This chart always covers the last 30 days, whatever the Date range, and ignores the Machine filter.
- **Models**, its cost divided between model families.
- Its [sessions](#a-projects-sessions).
- **Open in Live**.

## A project's sessions

A project's panel lists its sessions, each a Claude Code session log, or a Codex thread, with its own id. It starts with **Costliest sessions**, the five that cost the most. When the project has more, **All N** lists every one, and **Costliest 5** goes back to the five.

Each row shows:

- The first eight characters of the session's id, led by its Provider's mark while the Scope holds both Providers' Memberships. While two or more [Organizations](../concepts/organizations.md) are tracked, an [owner-less](../concepts/organizations.md#owner-less-usage) session carries a **presumed** or **assigned** pill after it, which [Unattributed usage](settings.md#unattributed-usage) explains.
- The first model family it used, and how many others.
- Its cost.
- The day of its last request.

Click a row for the session's [detail](#session-detail).

A session counts in the Date range when its last request falls inside it, and then its whole cost shows, from its first request on. So the sessions don't add up to the project's cost, which counts only what was spent inside the Date range.

## Session detail

A session's detail shows what it cost and how that cost built up, request by request. It opens from a [project's sessions](#a-projects-sessions) and from [Find](overview.md#find).

![Session detail: the session's cost and facts over the chart of its cost building up, beside its list of requests](../../screenshots/session-detail.light.png "Session detail")

The page's heading names the session, as **Session 63fba3c4**, with the whole id beside it. Click the id to copy it. Under it are the session's directory, its machine, and the day and times it ran, as **Dec 5, 2026, 14:02 to 14:45**. Projects stays chosen in the top bar. The arrow before the heading goes back to where you opened it from, as Projects with the project still selected.

**Cost** leads the page, with the session's facts beside it: how many **Requests** it made, its **Tokens**, how long it **Took** from its first request to its last, when it **Started**, its **Project**, which you click to choose the project on Projects, the **Machine** it ran on, and the **Organization** it counts under.

Under them, a chart draws the cost building up. The line steps up at each request, to the session's cost at the right. A pause of 20 minutes or more is folded to a dashed line labelled with how long it lasted, so the stretches of work fill the chart. Each request is a dot in its model's colour. A session of more than 60 requests is drawn as the line alone, with a tick under the chart for each request. Point at the chart to read one request's time, model, cost and the total so far, and click to choose that request in the list. Under the chart, each model shows its cost and its number of requests.

**Requests** lists every request in the order Claude Code made them:

| Column              | Shows                                                                              |
| ------------------- | ---------------------------------------------------------------------------------- |
| **Time**            | When it ran                                                                        |
| **After**           | How long after the request before it, or **start**                                 |
| **Model**           | Its model family. Hover for the exact model                                        |
| **Tokens, by type** | A bar as long as its tokens, coloured by cache read, cache write, output and input |
| **Tokens**          | Its tokens                                                                         |
| **Cost**            | Its cost                                                                           |
| **Total**           | The session's cost up to and including it                                          |

Click a request to open its four counts: **Cache read**, **Cache write**, **Output** and **Input**. A pause of 20 minutes or more is a line in the list saying how long, as **1 h 30 min later**. The page scrolls however many requests there are, and the column titles stay in view. In a narrow window **After** goes, and narrower still **Model** and **Total**.

A long session loads in pieces, with a count until every request has arrived. If it stops early, the list says so, and **Try again** loads it again.

In the **display** cost mode, when every request reads **$0.00**, the session's logs stored no cost, and a line under the cost says so. Set [Settings › Cost mode](settings.md#cost-mode) to **calculate**, which the line links, to price its tokens, as [Cost modes](../concepts/cost-modes.md#cost-modes) describes.

The Date range and the Project filter don't narrow a session's detail. The Model and Machine filters and the Scope do, so a session with none of the filtered models lists no requests until you clear them. A session opened from [Find](overview.md#find) ignores those too, and shows the whole session. [Which filter applies where](filters.md#which-filter-applies-where) has the table.

## Open a project in Live

**Open in Live**, at the foot of a project's panel or in its **…** menu, sets the Project filter to that project and opens [Live](live.md). A folder's panel opens its whole project.

## Merging projects

When two rows are the same work but don't fold by themselves, merge them:

1. Choose the project to fold away, then **…**, **Merge into another project…** in its panel.
2. **Merge <project> into…** lists the projects it can merge into, with the likely ones first under **Suggested**, each with its reason: the same directory name or the same trailing path. Search for any other. Pick the project to keep.
3. Choose **Merge into** and its name. The toast that says it is merged carries **Undo**.

The kept project then folds both, and the merged directory carries **Merged by hand** when you open it. **Merges**, at the top right of the page, shows how many merges exist and opens the dialog's **Merged** tab, which lists every merge. **Unmerge** undoes one at once, and its toast carries **Undo** too. A merge that conflicts with another is marked **Conflict, ignored** there, and **Resolve** removes it. While a merge conflicts, a line above the list says so, with **Review merges**. The **…** menu's **Copy path** copies the project's directory. A merge changes no files or session logs, and with a Hub it applies on every machine, as [Merging projects](../concepts/projects.md#merging-projects) explains.
