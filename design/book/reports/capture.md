# Report: `capture`

Nothing was run, compiled, type-checked or formatted. Everything below comes from reading.

## Files

| File in `capture/` | Holds |
| --- | --- |
| `run.ts` | the command: `--only`, `--check`, `--list`; four pages, `take`, proof, what it says |
| `browser.ts`, `vite.config.ts` | own Vite, fresh pages, one state drawn, pictures compared |
| `inpage.ts` | `settle`, `cutOut`, `sheetsOf`, icons, tokens. No imports |
| `inpage-script.ts` (extra) | `inpage.ts` as one script for a page |
| `sheets.ts` (extra) | names of sheets, one order for all screens, tokens and movements |
| `seed.ts`, `private.ts` (extra) | same chance each run; words of this computer |
| `taken.ts` (extra) | hands the drop to `take` and reads its answer |
| `drop.ts`, `compare.ts`, `complete.ts`, `left-out.json` | as in the plan |
| `screens/*.ts`, `parts/*` | recipes and the page of the design system |
| `*.test.ts`, `parts/parts.test.tsx`, `page.testing.ts` (extra) | tests and their layout helper |

Changed: `package.json`, `knip.ts`, `vite.config.ts`, `.oxfmtrc.json`, `src/ui/icons.tsx` and its test.

## Screens

Written by hand: 113.

| Kind | Screens |
| --- | --- |
| Whole windows | 8 |
| Editors | 13 |
| Dialogs | 37 |
| Popups and menus | 24 |
| Parts | 31 |

Made from what the app registers: tool windows (at least 46 found in the source), pages of Settings, and the factory's scenes
(36 groups, more than 240 scenes after leaving out repeats in the other theme). Exact numbers need the running app: `pnpm design:capture --list`.

Left out in `left-out.json`: 474. The number is large because every file that opens a dialog, popup or menu counts by itself.

| Kind | Left out | Of these "later" |
| --- | --- | --- |
| Files with a dialog, popup or menu | 343 | 341 |
| Overlays | 74 | 69 |
| Editor kinds | 56 | 46 |
| Scenes | 1 | 0 |

"Later" means I could not confirm how to reach it on the sample project. It is a list of work, not a list of things that cannot be drawn.

## Nothing private can enter

- A plain browser without the desktop's backend: only the sample project `/dev/acme-api` and made-up answers.
- A new browser context for each state, so storage is empty. Requests to any address but the capture's own Vite are refused.
- Paths Vite puts on sheets are made relative to the checkout.
- Drawings, sheets, icons and `drop.json` are searched for this computer's checkout, home folder, user, host, git name and mail before `take`. A drawing with one fails; anything else stops the run. The word itself is never said. The raw files are in `target/` by then.
- `take` looks again with its patterns and the private list. Text inside a picture of a canvas is not searched by either.

## Changes to `cutOut` asked for by `convert`

- **`foreignObject` and `<image>` in SVG stay.** `<image>` is kept with a `data:` picture, one of the page itself, or `book:pictures/…`; one from outside is dropped.
- **Inline styles are copied with `getAttribute("style")`**, so a border with `var()` survives. `sheetsOf` had the same fault and now reads the sheet's text; a search found about 290 rules in `src/` of the kind that could lose something.

Each has a test.

## Asked for by `pieces`

- **White space.** `cutOut` puts `data-keep` on what has a computed `white-space` of `pre`, `pre-wrap`, `pre-line` or `break-spaces`, on `<pre>`, `<textarea>`, the editor's lines (`.cm-line`) and terminal rows (`.xterm-rows > *`), and on an element whose inline children touch. A test has a small page for each.
- **Refusals.** `taken.ts` reads what `take` printed, whatever its exit code. A refused screen is listed under "Failed" with its finding; a refused sheet, icon or entry under "Not taken into the book". What went in is listed, and the run ends with 1 at the very end. `taken.test.ts` uses made-up answers.
  - A full run calls `take` twice: first with `--only` and every screen, which takes nothing away, and again without it only when nothing was refused.
  - Pages with a refused screen are not compared with their pictures, because the book may still show their older drawings.

## Departures

1. When a screen fails, `drop.json` says `full: false`, so nothing leaves the book in that run. `failed` of `take.rs` is not used.
2. The run stops at once when `.openidea/design/book.json` is missing, because without `samples` every page with `ORD-…` is refused.
3. A spinner still there after two seconds is drawn and listed as "Drawn while something loads". It does not fail the run.
4. `--check` also allows 2 px in the sizes in `page.json`, and does not compare places there.
5. Scenes that repeat another in light or dark are left out. A light scene without a partner is drawn dark.
6. `randomUUID` gives ids beginning `a0000000-`, since `take` refuses others.
7. The clock stops at 10:05, not 10:00: it cannot be put back after a screen has opened.

## What others must do

- **`format`, `private.rs`**: accept `example.test`. `sample/activity.ts` and `sample/ownCommit.ts` use it, and one such address on screen keeps the whole page out of the book.
- **Whoever writes the first `book.json`**: `samples` needs `ORD`, `Acme`, `Contoso`, `Orders` and `noor` (Welcome shows `/Users/noor`).

## Not known

- Whether each recipe reaches its screen. Weakest, known only by action id or store: Invalidate Caches, Go to Line, the messages and the text input. Tool windows that need a condition may not open; those belong in `left-out.json`.
- Whether `e2e/fixtures.ts` can be imported outside Playwright's runner, as the recipes do.
- Whether a stopped Playwright clock disturbs taking the picture.
- Whether every part in `parts.tsx` renders in jsdom.
- How long a run takes, and which drawings pass 512 KB.

## For the builder first

1. `pnpm exec oxfmt capture src/ui/icons.tsx src/ui/icons.test.tsx knip.ts vite.config.ts`; many lines are over 120 columns.
2. `pnpm exec tsrs -p capture --noEmit`, then `pnpm vitest run capture src/ui/icons.test.tsx`.
3. `pnpm design:capture --list`, then write `book.json`.
4. `pnpm design:capture --only parts/button,windows/usual`, and look at `target/design-capture/unlike/`.
5. The whole run. Move what cannot be reached to `left-out.json`.
