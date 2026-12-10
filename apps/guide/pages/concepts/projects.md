# Projects

A Project is a directory you ran Claude Code or Codex in. MaxPrice takes each directory's path from the session logs, then folds a repository's worktrees and its checkouts on other machines into one Project, so the [Projects](../desktop-client/projects.md) page shows one row per piece of work, not one per folder.

A directory both Agents worked in is one Project, whose cost adds up Claude's and ChatGPT's usage. The Provider takes no part in folding.

## Worktrees

A worktree Claude Code makes is under the project's `.claude/worktrees/` directory. MaxPrice folds it into its project by its path alone, so the fold holds after the worktree is deleted. Any directory under `.claude/worktrees/` folds this way, a Codex session's included. A worktree elsewhere doesn't fold by its path. In Projects a project with more than one directory gets a chevron that expands it into one row per directory.

## Repo identity

Checkouts of one Git repository fold into one Project too, on this machine or on others. MaxPrice reads each checkout's `origin` remote from its `.git` folder. It never runs Git. A checkout's Repo identity is that remote plus the checkout's place inside the repository, and two checkouts with the same Repo identity fold. An SSH and an HTTPS address for the same remote count as the same. A repository with no remote folds with nothing.

MaxPrice remembers each checkout's remote, so a fold holds after the checkout is deleted. Folding with another machine's checkouts needs a [Hub](hubs.md) with **Share usage events** and **Fleet replica** on.

## Merging projects

When two Projects are the same work but don't fold by themselves, such as a repository that was renamed or one with no remote, merge them by hand. In Projects, choose the project, then **Merge into another project…** in its panel's **…** menu, pick the project to keep, and choose **Merge into** and its name. The toast has **Undo**. The merged folder is then marked **Merged by hand**.

To undo a merge later, open **Merges** at the top right of Projects, which lists every merge on its **Merged** tab, and choose **Unmerge** on it. A merge changes no files or session logs. With a Hub, merges apply on every machine.

## Stale projects

A project with no activity for 90 days or more has its name and cost in a softer grey, and its trend fainter. It is never hidden or moved. It shows only while the Date range reaches back to its last activity.

## Projects and the Date range

Every number in Projects answers its [Date range](../desktop-client/projects.md#the-date-range), Projects' own: its cost, its tokens, its sessions and its last activity. The one exception is when a project was **first seen**, which is the first day of its usage ever.
