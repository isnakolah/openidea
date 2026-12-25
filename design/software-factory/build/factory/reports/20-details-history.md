# 20 details-history

Nothing was run: no type check, test, formatter or browser.

## Files
New (`src/features/factory/task/`): `Details.tsx`, `Details.module.css`, `Details.test.tsx`, `historyLines.ts`, `historyLines.test.ts`, `jiraHistory.ts`.
Changed: `task/LinksPage.tsx`; `shared/{ticketWork,ticketWork.test,needs,pullRequest,pullRequest.test,format}.ts`, `shared/needs.test.tsx`.
Deleted: `task/Properties.tsx`, `task/Properties.module.css` (Details replaces them). `task/parts.tsx` needed no change.
Texts: `text/20.{en,zh,rename,remove}.json`. `Committer` comes from 15, `The team works on it.` from 19.

## For the integrator (without 1 to 3 it does not type-check)
1. **`src/features/factory/client.ts`** (15). The history goes through the client because the browser sample has no Tauri.
   - import type `JiraActivity`; in `FactoryClient`, after `ticket`:
     `/** What was done to a ticket, as Jira kept it. */ ticketHistory(key: string): Promise<JiraActivity[]>;`
   - in `hostClient`: `ticketHistory: (key) => call(commands.jiraActivity(null, key, 200)),`
2. **`src/features/factory/sample/client.ts`** (15), after `ticket`:
   `ticketHistory: async () => { const down = currentScene()?.jiraDown; if (down) throw new Error(down); return []; },`
3. Needs the regenerated bindings (`ticketMoves`, `workspaceMs`, `sheet`, `own`, `required`, `build`, `buildUrl`, `putBackWork`, the new `JiraActivityKind`s) and 34's `task/commit/sheet.ts` (`sheetLine`).
4. `task/pages.test.tsx`: tests that look for the aside "Properties" must look for "Details". On purpose: every row is always there; "Pull request" has its state under it; no Jira or Worktree row (the folder is in the tooltip and menu of Branch).
5. Host sentences: none new.

## For other packages
- **42**: scenes give the history with `answers: { ticketHistory: async () => [...] }` (`JiraActivity[]`, `at` as ISO), or the pictures lack Jira's lines.
- **18**: `TaskPage` places `<Details>` and `useDossier` is shared, so the ticket is read once. "What it touches" and "Pages" are in Details for tickets: check that the ticket card does not show them a second time.
- **21**: `useJiraHistory` and `useJiraHistoryState(key)` are in `./jiraHistory`, not in `historyLines` as C19 says. When the state is `"missing"`, the History tab should show "Jira can't be read right now. Its part of the history is missing." (key is in my fragment). `HistoryLine` has one more optional field, `named`: the text already names who did it.

## Different from the brief or the pictures
- Row order is the canvas source's: Branch, Changes, Commits (the checklist has Commits first).
- **Approved** has no history line: neither the record nor `PullRequest` keeps when or by whom. A field for it is needed.
- Who merged is unknown, so that line has no name. Board moves name somebody only at the move to Testing.
- A ticket's creator is named only when Jira's history says so; the reporter can be somebody else.
- Found work says "Ida Holm, yesterday" and "Claude Code outside the IDE, yesterday": the data does not tell "pushed" or "in a terminal".
- An epic has no status of its own in the data. Its ring shows only if the board or an open page read it; else a ticket icon.
- The person is recognised in Jira's history by the name on a ticket they are on (assignee, reporter or comment). Until one was read, their own name stands there.
- Jira's "from here" is said only for the person's moves, as the record has it.

## Not checked
Pictures at 1100 and 900 px, both themes, focus and motion in a browser, and every test. The six new files and the edits are unformatted: run the formatter.
