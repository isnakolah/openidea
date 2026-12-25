# Package 46 — migration: a project that already has a factory

The person's order (23 Dec): "so for even products with factories right now, they should be able
to migrate tot he new software". A project whose factory was made and used by the version before
this round (branch `dogfood` at commit `18f25e47b`, read it with `git show 18f25e47b:<path>`; that
is "the previous version") must open in the new version and simply work: its board, its tasks in
every state, its team, its settings, its Jira and pull request links, its worktrees and what is in
them. Nothing is set up again, nothing is lost, nothing is half upgraded, and the person is told
once, briefly, what changed for them.

Read first: `CODER.md` (binding), `PLAN.md`, `HANDOFFS.md` (search "format", "older", "previous
version", "made.json", "workflow.toml", "Committer"), and the reports 01, 02, 03, 04, 06, 07, 08,
10, 11, 12, 13, 15, 16, 24, 32, 36, 37. You run nothing.

## What you own

- A new host/engine test module for upgrades (put it where the record's load/upgrade code is; one
  file, e.g. `crates/ide-factory/src/store/upgrade_tests.rs`, and one in `ide-host` if host state
  is upgraded there), plus fixtures written by code, never copied from a real project.
- Any file in the repository, for migration purposes only: a default for a field older data lacks,
  an alias for a renamed id, a guard where older data would crash or show nonsense. Every such
  edit is small, has a test, and is listed in your report with file and line. All other coders
  have stopped writing backend files when you start; frontend files may still be in use by
  packages 40 to 45: there, write the exact change under that package's number instead of editing,
  unless the file is in none of their lists.
- `docs/` is package 44's: write the paragraph on updating an existing factory under "For package 44".

## The audit (deliver it as a table in your report)

One row per thing that is stored or outlives a restart. Columns: what, where it is stored, shape
in the previous version, shape now, how it gets from one to the other, what the person sees, test.
Find the rows yourself by reading both versions; at least these:

1. The factory record (`factory.sqlite3`): format 1 → 2, the copy `factory.format1.sqlite3`, every
   event and state kind of format 1. A stop in the middle of the upgrade (after the copy, before
   the new format is complete; power cut) leaves a record that opens: either still format 1 and
   upgraded on the next open, or format 2, never in between. Upgrading twice changes nothing.
2. Tasks in every state the previous version could store: planned, building, testing, in review,
   done (also closed by "mark done"), set aside, waiting on a question (answers stored by label:
   see `answerWord`), a Jira ticket's mirror card, a pull request under review, linked work, work
   merged outside, drafts and comments being posted when the app stopped, a turn that was running.
   Each has the fields the new pages read (overview lines, history, criteria marks, commit groups,
   `kept`, `state` of waiting starts, impact/proof of questions): a sensible value, never a
   crash, an empty box, "undefined", a negative number or a date of 1970.
3. The team: an existing team gets exactly one Committer with the defaults a new factory gets;
   delegation gets the new entries (`commit`, the factory's own files) with the defaults that keep
   today's behaviour where the new default would surprise (say which you chose and why); limits
   get the new fields. Tests that count roles.
4. Work in flight at the moment of the update: worktrees with uncommitted changes, step commits
   already on task branches (some pushed, some with an open pull request), `try-*`, `check-*`,
   `pr-*`, `land-*` copies left by the previous version, branches named the old way. The Committer
   never rewrites what is already pushed; the first hand-over after the update sorts only what is
   not pushed; nothing of this is removed without the recovery copy (package 08's `saved.rs`).
5. The start: a factory started by the previous version has no setup record, no `made.json`, no
   "what was found". The board opens directly; "Undo the Start…" is off with a plain reason; no
   start page is ever shown for it (package 32 covers the page; you cover the host).
6. Jira and Azure DevOps / GitHub: the previous version read the Jira site from the person's
   settings; the new board reads it from `.openidea/workflow.toml` (package 07). An existing
   factory with tickets on its board and no `[jira]` section must keep its tickets, links and
   history: fall back to what the previous version used, and never write a file into the
   repository without the person's say-so. Sources, sign-ins, read times, pull request links.
7. Health: suggestions, rules in effect, things put off or refused, look-backs, "fixed by itself".
   Limits: plans, spend by day, the record, waiting starts. Skills, versions, sources, your edits,
   access given, memory.
8. What the IDE stores outside the record: tool window ids and layouts (the view is now "Factory";
   Health is a section of it; a layout that remembers the old ids must still open the right
   thing), open tabs restored at launch (a task tab, a ticket tab that is now one page, the
   Changes page), action ids and keymap overrides for renamed or removed actions (an override of
   an old id still works or is carried to the new id), settings keys, run configuration
   selections and last-used places (package 37 says it understands the old ids: verify), notices
   and "don't show again" choices, the recent-projects entry.
9. Remote development: a desktop of the new version against an `openidea-server` of the previous
   one and the reverse. A format the other side does not know is refused with one plain sentence
   that says which side to update; nothing is written.
10. Going back: what the previous version does with a format-2 record, and the exact steps to
    return to the copy. If the previous version would damage a format-2 record, the new version
    must have made that impossible (the file name, a marker the old code refuses); say what you found.
11. The person is told once: one calm notice on the first open after the update, in the status-bar
    notice style of package 16 (not a dialog): the factory was updated, a copy of the record is
    kept (where), and what is new for them in one line with a link to the docs page. It never
    shows again, and never for a new factory. Texts in both catalogs through your fragment.

## Fixtures and tests

- Build the format-1 fixtures with code that writes what the previous version wrote (read its
  writer with `git show`), with made-up content only (the sample's `orders` project, tickets
  `CRT-…`): never a byte from a real project or a real record.
- One test per row of the table at least; one large test that upgrades a factory holding every
  kind of task at once and then walks the public views (board, task, Health, limits) and asserts
  nothing is missing; one that stops the upgrade after each step and reopens.
- A browser scene for the sample: `FactoryUpgraded` (a factory as the previous version left it,
  opened now): write what it must hold under "For package 43".

## For the testers (write this section in your report)

Exact steps to try it on a copy of a real record without touching the original: copy the record
file to a scratch folder with `sqlite3 -readonly`'s backup or a plain file copy while the app is
closed, point a debug build at the copy, compare counts of tasks, comments, links and questions
before and after. The steps must never write to the original and never print its content.

## Report

`reports/46-migration.md`: the table, every edit outside your test files, every case you could
not make safe and why, the notice's wording, and what the integrator must run first.
