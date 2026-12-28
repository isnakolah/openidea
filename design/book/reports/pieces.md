# Report: `pieces`

Nothing was compiled, run or formatted. It is written against the code in this checkout and the sources of `dom_query` 0.30; every method of it that is used was looked up there.

## Files

All under `crates/ide-design/`.

| File | Holds |
| --- | --- |
| `src/markup.rs` | the drawing's tree, `tidy`, `piece`, `find`, `outline`, selectors |
| `src/css.rs` | reading, cutting and joining styles; `Sheets`, `MissingStyle`, `used_classes` |
| `src/edit.rs` | `edit`, `css_edit`, and `EditInput`, an edit as it is asked for |
| `src/compose.rs` | `Shared`, `compose` |
| `src/differ.rs` | `compare`, `told` |
| `src/draw.rs`, `src/draw/arrange.rs`, `src/draw/text.rs` | plans, `design_page`, and every answer an agent reads. The two in `draw/` are not in the plan's list |
| `src/take.rs` | the way into the book for the capture and the converter |
| `src/canvas.rs` | boards for a Claude Design canvas |
| `src/bin/openidea-design.rs` | the command line |
| `tests/pieces.rs`, `take.rs`, `cli.rs`, `data/` | tests. `edit.rs` and `css.rs` have some of their own |

## Asked for on the way

1. **Private words.** `take` runs `private::scan` over every raw drawing, page style, sheet, icon, SVG picture and entry, and over the titles in `drop.json`. A finding refuses that page, sheet, icon or entry; the rest goes in. The answer has the place and the kind, never the value, and the command ends non-zero. Without a private list it says so. Tests: a made-up mail address in a drawing, in a caption, in a sheet and in an entry; sample names that pass.
2. **`book` is no page.** `new_page` in `draw.rs` refuses a title that would get this id and says to give another. `take` refuses the id too. Tests in `pieces.rs` and `take.rs`.
3. **A screen that failed.** A run that is not full takes nothing away: rules, sheets, tokens, icons, pictures, fonts, drawings and entries that the drop lacks stay. A full run removes a rule, icon or picture only when no drawing that stays names it. That counts Coming Next and also built screens that were refused. Tests: `a_screen_that_failed_keeps_all_it_names` compares every file by digest; two more cover the full run.
   - One exception: a rule in `earlier.css` goes, also in a run that is not full, once the product's sheets name its class again. Otherwise the old rule would win over the new one.
   - In a full run what a refused screen still needs moves to `earlier.css`.

## Departures from the plan

- **One line or several.** The plan's example has an icon and "New Task" on lines of their own although they fit in 160 characters. Lines that were broken beside a mark stay broken, so both forms are stable.
- **Text against a mark** (`word<b>x</b>`) is never cut, even above 160 characters: a new line would show as a blank.
- `tidy` accepts `data:image/` addresses, because format 1 has them.
- `inside` puts the piece last in the element.
- `Plan.frames` has only new and changed frames. This is what the engine's `draw` merges.
- `plan_text` compares with the files: call it before the plan is written.
- The text functions take `&Shared`, so that it is read once.
- `compare` gets no page styles for a page with its own look. Differences between rules are looked for only at the top level of `page.css`.
- `@keyframes` are left out of a cut: a drawing stands still.
- Sheets get a second selector, `[data-shown~="hover"]` and the like, beside `:hover`, `:focus`, `:focus-visible`, `:focus-within` and `:active`.
- An entry of the capture that left the product stays as `retired` while a comment, a proposal or another entry names it.
- `take` reads two more fields when they are there: `failed` (frames to keep in a full run) and `capture` (the command for `book.json`). Nobody writes them today.

## For the others

- `host`, `tools`: `DrawInput`, `ReadInput` and `PageInput` in `ide_design::draw` are the tools' inputs. `DrawInput::plan`, `plan_text`, then write with `apply` or through the engine. `arrange` does the same for `design_page`. `brief_text` is the brief; `ReadInput.brief` and `task` are for the caller, `read_text` does not look at them.
- `capture`: white space that shows, and inline elements that touch, need `data-keep` on the element around them. `take` ends non-zero when anything is refused, also when the other pages went in. `execFileSync` throws then, and what `take` printed is in the error's `stdout`.
- `convert`: the same exit code. Pages that were not refused are in the book, so `written.json` should be noted for them, or the next run takes them for somebody's changes.

## Not known

- Whether it compiles. Likely places: closures that borrow `self` in `take.rs`, `naming` in `css.rs`, lifetimes in `differ.rs`.
- The exact list of differences for "moved" and "wrapped" in `small_differences_are_found`: reasoned, not seen.
- Whether a Claude Design canvas opens the boards. The form is taken from an existing `canvas.json`. Rules for `:root[data-theme^="dark"]` may not match there.
- Time and size with the real book.

## For the builder

1. `cargo check -p ide-design --all-targets`, then `cargo fmt --all`: some lines are over 120.
2. `cargo test -p ide-design --test take`, then `pieces`, then `cli`.
3. `pnpm design check` on the real book after the first capture.
