# Inventory brief (read-only)

You compare an approved design with the app and write down the EXACT delta. You write no app code and no plan.

- Design canvas: `scratch/wb2/` — `src/*.mjs` are templates (markup with inline styles), `logic/*.js` the behaviour and all sample content, `boards-*.mjs` the artboards (title + initial state). Pictures: `scratch/shots2/all/all-<Name>.png` (Read every one of your area; the picture is the truth of how it must look).
  Do not rebuild anything in wb2. Ignore `data-mo*` attributes, `motion.*` and `commit.*`: motion and the commit step are not in this round.
- History and the owner's words: `scratch/impl/ROUND2.md`.
- The app: the repository (Rust + Tauri 2, React). Read the WORKING TREE as it is, uncommitted changes included. Another agent is integrating it: do not edit, build, test, format, stash or commit there. Read `CLAUDE.md`, `DESIGN.md`, `src/styles/tokens.css` first.
- You may only write files under `scratch/impl3/inventory/`.

Method: take your artboards one by one with the picture open. List every distinct element and behaviour (including tooltips, menus and their items, empty/loading/error states, keyboard, focus return, narrow-width rules, both themes). For each, open the app code that does it (or should) and decide:
- `done` — already exactly so, with file:line;
- `partial` — what is there (file:line) and precisely what differs (text, size in px, colour token, behaviour);
- `missing` — and where it belongs (file, component, function), with the existing helpers to reuse.
Never judge from a file name. Quote the current text when wording differs. Say when something exists but under another name.

Then, for the area as a whole, write:
1. "Seams": the existing types, commands, stores, props, CSS classes the change must go through, with exact current signatures (copy them), Rust and TypeScript.
2. "Backend needs": every datum the design shows that the backend does not send today, and what in the engine or host already knows it.
3. "Files touched": every app file that must change or be added, with its line count and which behaviours land there; flag files that several behaviours fight over.
4. "Tests that will break": vitest and `e2e/` specs asserting today's behaviour, with file:line of the assertion and what it asserts.
5. "Cannot be built as designed" and "traps" (things a coder who sees only the picture will get wrong).

Write it to the file named in your task, tables and lists, exact and terse. Your final message to me: under 60 lines, the most important deltas, traps and open questions; the detail stays in the file.
