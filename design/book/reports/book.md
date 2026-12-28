# Report: `book`

Nothing was compiled, formatted or run. All of it, tests included, is written against the code in this checkout, so expect small compile errors and long lines.

## Files

| File | What changed |
| --- | --- |
| `crates/ide-design/src/model.rs`, `names.rs`, `saved.rs`, `files.rs`, `lib.rs` | the types of section 14; `built` in `book.json`; `screens/**`, `README.md` and `.gitattributes` as files of the book |
| `src/screens.rs` (new) | `read`, `put`, `begin`, `ensure`, `Beginning`; also `USUAL_WIDTH` and `usual_state()` |
| `src/readme.rs` (new) | the plan's text, and whether a file on disk is ours |
| `src/cli.rs` (new) | the whole command line, moved out of `src/bin/openidea-design.rs`; `screens`, `screens add` |
| `src/private.rs` | `values`; `scan` is built on it |
| `src/css.rs`, `compose.rs`, `differ.rs` | `data-window`; plain class names; the theme of the capture |
| `src/check.rs`, `take.rs`, `old.rs` | see below |
| `tests/screens.rs` (new), `tests/{files,check,take,cli,pieces}.rs` | tests |
| `src-tauri/src/cli.rs`, `src-tauri/Cargo.toml` | `openidea design …`; writes the script at start |
| `crates/ide-host/src/bin/server.rs` | `openidea-server design …`; writes the script at start |
| `crates/ide-tools/src/lib.rs` | `<data>/bin` in `tools_bin_dirs`, last; `write_command` |
| `crates/ide-cli/src/args.rs` | help: `openidea design <command>`, `openidea ./design` |

## One drawing never refuses the book

`old::bring` takes a book of format 1 over whole. What becomes of one drawing:

| Old drawing | In the new book |
| --- | --- |
| fits | as before |
| over 512 KB as an element, or over 2 MB as a document, or no UTF-8 | its file comes over with its content; the state has a `problem` |
| missing | a state without a file; its `problem` says so |
| there, but can't be opened | the same, `frames/` is not deleted, and `trouble` names the old file |

`bring` still refuses, and puts `book.json` back, when `book.json` can't be read or when what it reads back is not all there.
`old::Brought` has a new field `unread`.

The check says for each such state: "page orders, frame list, state usual: the drawing is 701 KB. At most 512 KB are shown. Cut it or draw it again". A drawing whose file is missing has no size in the book, so the check gives the limit instead, and says that the app may still have the drawing. **The check can't give the size of a drawing that is only in the machine's store**: it reads files, and the store belongs to the host. No new ones arise from `bring`, because the content is now in the book.

**`bring.rs` in the host can drop** `piecewise`, `old_file`, `STUB`, `MOST_OLD` and the branch that calls it.

## What others must change

1. **`crates/ide-host/src/factory/design/tests.rs`, `a_book_of_format_1_is_brought_over_and_loses_nothing`** (lines 767 to 769) expects the large drawing in the store, under `versions`. It is now the file `next/<page>/<frame>.usual.html`. Either assert that this file holds the text, or let `bring.rs` fill `unfit` from the states with a `problem`. I expect this test to fail until then.
2. **`tools.rs` needs no change** for `screens::read` and `private::values`: names and types match by reading. `design/capture.rs` of `filling` fits by reading too.

## Differences found in earlier waves

- Tests in `tests/cli.rs` and `tests/take.rs` expected a mail address at a `.test` domain to be refused. `private.rs` accepts `.test` as made up, so they could not pass. They use another made-up domain now.
- A test in `private.rs` had a registry name that looked real; it has another now. The coordinator reports that the owner confirmed the name is made up, so it stays in the other files and is listed in the book's `samples`.
- `compose` and `canvas.rs` wrote `data-theme="dark"` for every project. Both take the theme of the capture now (`canvas.rs` changed at the coordinator's request).

## Departures

1. **`values` gives the whole value as written** (the whole address, `ABC-42`), not only the host or prefix. `tools.rs` and `capture.rs` replace it in a text: with the host alone, the person's name would stay. `sample_of` in `capture.rs` makes the sample from it.
2. **`Sheets::cut` keeps its signature** and is not told the window. `cut_in(classes, window)` is new, and `compose` settles by `data-window` itself, for `page.css` too. Conditions on anything but width stay.
3. **`built` is written only when it was said** or differs from what `capture` implies, so reading and writing an older book changes no byte. A hidden field `DesignBook.built_said` carries that. `begin` and `ensure` always write it.
4. **A take on Built refuses the state, on Coming Next the page.** A private word in a page's title or caption still refuses the page on both.
5. **`card__title` without a sheet `card`** is no finding when a rule names it or a Built drawing has it. Otherwise it is reported as before.
6. `screens add` also takes `--group`, and refuses when the book is not filled by the browser. It adds one state, "Usual".
7. `show` without `--out` writes to `target/` only when the project has one, else to the system's temporary folder.
8. An address with `#`, `\` or white space is refused too. No message repeats an address.
9. A screen without `place` stands behind those that have one.
10. The finding "not in the written form" says "The command `fix`", without a program's name.
11. A group that `book.json` lacks is added by the take, not by `screens::put`.

## Added after the first delivery

- **`DesignOpening.scheme` is an `Option<DesignScheme>`.** `None`, left out of `open.json`: not settled; the first capture uses the IDE's theme and the host writes it down. `light` is now written too: before, it was left out as the usual one. This mends what the coder of `filling` found: a rewrite dropped `"scheme": "light"`, so a light project could later be captured dark. The test `a_settled_scheme_is_written_again` in `saved.rs` compares both values byte for byte. The check has no finding for `None`, and drawings are shown dark until it is settled. `DesignScheme` has no `Default` any more. The README of a `browser` book says so in two sentences, which the plan's text does not have.
- The table and the types of section 14 in `SPEC.md` still give `light` as the usual scheme.

## The choice in a drop

`take` reads `choice` of a page in `drop.json`, `{question, options: [{letter, title, tradeoff}]}`, and offers it on Coming Next as an open choice, with the fields the engine's `offer` sets. A frame belongs to the option its own `option` names. `Built` ignores it.

- **Answered stays.** A choice that is chosen, or for which a mix was asked, is kept as it is, also when the drop has other words or drawings. When the drop has other letters, the page is refused. An open choice takes the drop's words; without `choice` in the drop, the page keeps the one it has.
- **Refused, that page only**: no question, fewer than two options, a letter other than A to D or there twice, an option without a title or without a frame, a frame with a letter the choice lacks, and a new choice on a page that a task was made of. The engine refuses the last one while the task is open; `take` can't see whether it is open, so it refuses for any.
- **All or nothing**: when one drawing of such a page can't be taken, the page waits. A choice with one option drawn would be no choice.
- The words of the choice are looked at for private things.
- `check` warns about a page of Coming Next whose frames are options and which offers no choice. It is no error: a Designer draws the options first and offers them after.
- No option is recommended (`pick`): the converter sends none.
- In `SPEC.md` section 8, `--page` is `--group`.

## Could not know

- Whether specta accepts `#[serde(flatten)]` inside a variant of a tagged enum (`DesignStep::Fill`). `src/bindings.ts` must be generated again.
- Whether the script works on Windows. Its lines follow those of `ide-cli/src/install.rs`; a test compares text only.
- An app opened from a macOS quarantine path writes no script, because that path is gone at the next start.
- `<data>/bin` stands before the user's own `PATH`, so in the IDE's terminals `openidea` is the running app, not another version installed on the machine.

## Run first

1. `cargo check -p ide-design --all-targets`
2. `cargo test -p ide-design`
3. `cargo test -p ide-tools -p ide-cli`, then `cargo test -p ide-host design`
4. `cargo check` for `src-tauri`, then `pnpm gen:bindings`
