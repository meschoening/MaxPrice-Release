# Projects

A Project is a directory you ran Claude Code or Codex in. MaxPrice takes each directory's path from the session logs, then folds a repository's worktrees and its checkouts on other machines into one Project, so the [Projects](../desktop-client/projects.md) page shows one row per piece of work, not one per folder.

A directory both Agents worked in is one Project, whose cost adds up Claude's and ChatGPT's usage. The Provider takes no part in folding.

## Worktrees

MaxPrice folds the worktrees of two tools by their path alone, so the fold holds after the worktree is deleted. It doesn't matter which Agent worked in them.

- **Claude Code** puts a worktree under the project's `.claude/worktrees/` directory. It folds into that project.
- **T3 Code** puts one at `.t3/worktrees/<repo folder>/<name>`, usually in your home directory. It folds into the project whose folder has the same name as `<repo folder>`. MaxPrice looks on the worktree's own machine first, then on your other machines.

If MaxPrice has read a T3 Code worktree's [Repo identity](#repo-identity), that decides instead of the folder name. If more than one project has that folder name, MaxPrice doesn't guess: the worktree stays a project of its own until you [merge it](#merging-projects). If none has, the T3 Code worktrees with that repo folder are one project, named after the folder, unless MaxPrice has read different Repo identities from them. Then the ones it couldn't read one from each stay a project of their own.

A worktree anywhere else folds only by its Repo identity.

In Projects a project with more than one directory gets a chevron that expands it into one row per directory. The project takes its name from a checkout on this machine if it has one, else from a checkout on another machine, never from a T3 Code worktree that folded into it.

## Repo identity

Checkouts of one Git repository fold into one Project too, on this machine or on others. MaxPrice reads each checkout's `origin` remote from its `.git` folder. It never runs Git. A checkout's Repo identity is that remote plus the checkout's place inside the repository, and two checkouts with the same Repo identity fold. An SSH and an HTTPS address for the same remote count as the same. A repository with no remote folds with nothing this way; its worktrees still fold by their path.

MaxPrice reads a new directory's remote soon after it is first used, and remembers it, so a fold holds after the checkout is deleted. Folding with another machine's checkouts needs a [Hub](hubs.md) with **Share usage events** and **Fleet replica** on.

## Merging projects

When two Projects are the same work but don't fold by themselves, such as a repository that was renamed or one with no remote, merge them by hand. In Projects, choose the project, then **Merge into another project…** in its panel's **…** menu, pick the project to keep, and choose **Merge into** and its name. The toast has **Undo**. The merged folder is then marked **Merged by hand**.

To undo a merge later, open **Merges** at the top right of Projects, which lists every merge on its **Merged** tab, and choose **Unmerge** on it. A merge changes no files or session logs. With a Hub, merges apply on every machine.

## Stale projects

A project with no activity for 90 days or more has its name and cost in a softer grey, and its trend fainter. It is never hidden or moved. It shows only while the Date range reaches back to its last activity.

## Projects and the Date range

Every number in Projects answers its [Date range](../desktop-client/projects.md#the-date-range), Projects' own: its cost, its tokens, its sessions and its last activity. The one exception is when a project was **first seen**, which is the first day of its usage ever.
