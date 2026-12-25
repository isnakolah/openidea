# Work board

The Work board, a task and its Jira ticket, changes and commits, several repositories, Follow, setup, notices,
Run and Build. Canvas: https://claude.ai/artifact/7vKdiyfy4fd4bun7VP29tM

- `canvas-source/`: the scripts that make the boards. `src/` is the markup, `logic/` the behaviour, `boards*.mjs`
  says which state each board shows and in what order.
- `project/canvas.json`: where the boards sit on the canvas. It differs from the live canvas in one section name.

## Make the boards

The boards are built, not committed: all 175 of them are about 237 MB, and each one is the whole prototype opened
at one place, so the sources say everything.

```sh
node design/work-board/canvas-source/build.mjs
```

This writes `project/*.dc.html` (ignored by Git). The screens need the Design canvas runtime (`support.js`) to be
interactive.

`node design/work-board/canvas-source/canvas.mjs <the live canvas.json>` rewrites `project/canvas.json` from the
sections in `boards.mjs`, keeping the live canvas's other notes.

`boards-before-merge.mjs` lists the boards of the canvas as it was before the multi-repository, Follow and setup
proposals were merged into it; `boards-old.mjs` takes the ones nothing replaced. The earlier sources and the boards
copied on 22 December 2026 are in Git history.

Names, tickets and projects in the screens are sample data.
