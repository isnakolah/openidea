# 17 documents

Nothing was run: no build, test, formatter, type check or browser. All of it is unverified until the integrator runs it.

## Files
Changed: `shared/{MessageText.tsx,MessageText.module.css,message-blocks.ts,message-blocks.test.ts,ui.tsx}`. `shared/ui.module.css` needed no change.
New: `shared/{DocTable.tsx,DocTable.module.css,DocTable.test.tsx,tableColumns.ts,tableColumns.test.ts,MessageText.test.tsx}`, `e2e/factory-documents.spec.ts`.
Texts: `text/17.{en,zh,rename,remove}.json`. Nothing to remove.

## Checklist
All items are written. Different from the brief, or decided here:
- The table dialog opens with the shared `Dialog`'s own 140 ms entrance, which also moves a little. Closing removes it at once and fades a picture of it for 80 ms, so focus and keys never wait.
- `DocText` never folds. A comment that folds uses `WrittenText`, which now also takes `people`, `files` and `id` (all optional).
- The picture shows a table's caption, the brief turns caption heuristics off. In tickets and comments a short line without an end mark right above a table is drawn as its caption; no word changes. A quote's short last line is drawn as its author.
- `DocTable` has one more optional prop, `align`. `plain` holds the head row first when there is one.
- `--code-wash` is not in `tokens.css`; it is defined in `MessageText.module.css` from `--fg-strong`.
- `#n` of a task the board does not know is plain text in messages, no longer a button. A ticket key is a link when the board knows its Jira project.
- `CodeText` writes task names but no links: it is used inside buttons.
- Files that the text does not name are not drawn by `DocText`; the ticket card (18) shows those.

## For the integrator
- Needs 14 (`Fold` in `@/ui/motion`, `--border-content`), 15 (`names.ts`, icon `expand`) and 42 (scenes `TaskTicket`, `TaskTable`, `TaskComment`). The e2e spec sets `data-theme` itself after the scene is open.
- `17.rename.json`: "a message on #{task}" becomes "a message on {task}". Drop the `#` in the translated values too, else they read "#CRT-733".
- `DocTable.test.tsx` needs the new text keys merged ("2 rows").
- Task links now show the ticket key. Tests that look for a button "#45" and the like change where that card has a ticket: `manage/limits.test.tsx`, `e2e/factory-{task,limits,lead}.spec.ts`. I did not change them.
- `task/TicketPage.tsx` still uses `useMarkupHtml`; 18 replaces it with `DocText`.
- `DocText` has no user in the app until 18 and 22 are in; only its tests use it.
