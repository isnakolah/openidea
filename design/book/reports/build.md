# Log: the one who builds and tests

`cargo nextest` is not installed on this machine, so `cargo test` is used everywhere (CLAUDE.md allows it). Node 22.23.5,
pnpm 11.28.12, Rust 1.100.0.

## A

- `pnpm install`: done, `pnpm-lock.yaml` unchanged.
- `pnpm gen:capture`: wrote `capture.js` (60 KB) and `capture-start.js` (2.7 KB).

## B. Rust

**`ide-design`**: check clean after 1 fix; `cargo test`: 154 passed.
- `src/cli.rs`: a replace had made `fn to.say` of `fn say`.
- `tests/cli.rs`, `it_draws` (test changed): it wanted a clean check with two proposals for one screen, which section 9
  calls bad. It now wants that finding, and a clean check once the page is removed.

**`ide-factory`**: compiled as written; 798 passed, 1 ignored (it was before). The upgrade tests are among them. Read before
running: `design_rows.rs` and `Store::migrate` copy the whole record first, store every drawing before the step, and change
the rows in one transaction.

**`ide-host`**: first run of `factory::{design,landing,undo_start,git}`: 145 passed, 7 failed. Fixes:
- `design/merge.rs`, `tools.rs` (test): one borrow error each.
- **`design/sync.rs`, `take`: a hand edit of a page's `page.css` (or of a file in `from/`) was written back to the old text.**
  What the record would write was worked out before the new digests were noted. Now it is worked out after. Behaviour.
- `design/merge.rs`, `pages`: a file that is none of the book's (`notes.txt`) in a page's folder kept a removed page alive.
  Now only `.json`, `.css` and `.html` count. Section 2: files the app does not know are left alone. Behaviour.
- `git.rs`, `commit_all` (tests only): `add -u` with a path fails in a repository without a file.
- `on_word.rs`, `setup()` (test data): says that the browser fills Built, as a review of a web product does.
- `design/tests.rs` (two tests changed): a redraw answers an open comment ("changed"), as it did before this round, so the
  comment's file changes too.
- Second run, all of `ide-host`: 3,546 passed, 6 failed. Two are this machine's: `build_project_compiles_deep_go_modules…`
  (its Go is for Intel, no Rosetta) and `a_loose_java_file_shares_no_workspace…` (no Java). The other four, now passing:
  - **`design/capture.rs`, `is_running`: looked for runs by the project, not by the checkout they run in.** A capture in a
    worktree never found its running product, and one of a worktree counted for the main checkout. Behaviour.
  - `tools.rs` (tests): the Designer gets a place in the team, the session its seat (`runner.rs`: `sit` is `pub(super)`),
    the branch its `open.json`.
  - `tests/integration/factory.rs`: the record's format is 4; the capture test starts the runner and waits for the book.

**`ide-browser`, `ide-tools`, `ide-cli`, `ide-mcp`, `ide-core`, the app crate**: all passed; `src/bindings.ts` and
`src-tauri/tests/commands.snap` written by their tests.

**Clippy** (`--workspace --all-targets -D warnings`): clean. Fixes without a change of behaviour: six findings of style in
`ide-design`, `ide-factory` and a test of `ide-host`; `FactoryAction::DesignDraw` holds its page in a `Box` (it made every
action 568 bytes; the wire is the same).
- `ide-design/src/model.rs`, `ide-browser/src/capture.rs`: the generated TypeScript of a screen's steps was wrong
  (`{ click: { do: "click", … } }`; the wire has `{ do: "click", … }`). Two types now only say the written form.

## C. Frontend

- `pnpm typecheck`: 26 errors. Fields with a serde default are optional in the generated types; the page now has a default
  for each (`screens ?? []`, Built filled by the Tester's pictures), as it has elsewhere.
- `pnpm lint`: 11 errors of this round (loops that must wait in turn, an unused import) and 103 that were there before: 98
  in `design/work-board/canvas-source` (pieces of pages, no modules; now in `ignorePatterns`) and 5 in the factory (fixed).
- `pnpm format`: 61 files. `crates/ide-design/tests/data` is in `ignorePatterns`: those files are compared byte by byte.
- `pnpm knip`: 17 unused exports, all there before; taken out.
- Tests of `capture`: 5 failed. `left-out.json` names `BuiltBy.tsx`; the parts have a Spinner; three tests of `inpage` get
  what jsdom lacks (an event's `view`, a font rule's `src`).
- `textCatalog`: “Usual” is in both catalogs.
- `src/platform/locales/actionTitles.test.ts` runs out of memory with Node's usual 4 GB. So does the commit before this
  round (checked on a copy); it passes with 5 GB.

**Change of plan (from the coordinator, during C):** the converter's grouping is being rewritten by its coder. From here on
nothing under `capture/convert/` is fixed or formatted, and `pnpm design:convert` is not run in E; both belong to the
second leg. Done there before the message: the formatter's pass, and in `run.ts`, `convert.ts` and `page.ts` comments for
lint on loops that wait in turn (`page.ts` also names the picture's promise first).

Free disk: 84 GB at the start, 25 GB while the workspace's tests build.

**Tests, first runs:** `src/features/browser`, `src/features/run`, `i18n`, `webkitCompatibility`: 3,482 passed. `capture` with
`textCatalog`: 411 passed, 9 skipped. `src/features/factory`: 3,138 passed, 8 failed; after the fixes its `design` and
`sample` folders pass (214); the whole folder was not run again.
- `design/shelves.test.tsx` (7): the test drew no `ContextMenuHost`, so no menu could show.
- `sample/client.test.ts` (1): `capture` is among the calls this scene has no data for.

**Stopped: disk.** `cargo test --workspace --no-fail-fast` built everything (10 m 31 s), and free disk fell to 21 GB, then
17 GB, under the limit of 25 GB. The run was stopped before a result of any test was seen: **the whole workspace's tests have
not run**, nor all of `ide-host` since its last fixes. This checkout's `target/` is 66 GB, 64 GB of it in `target/debug/build`.

Open: `pnpm typecheck` had 1 error left (`browser/capture/job.test.ts`), which newly generated `src/bindings.ts` should
settle; not confirmed. Not done: the rest of C, D, E. Nothing is committed.

## Second leg

Every cargo call has `CARGO_PROFILE_DEV_DEBUG=0 CARGO_PROFILE_TEST_DEBUG=0 CARGO_INCREMENTAL=0`; the limit is 20 GB free.

- `cargo clean` in this checkout: 65.5 GB gone, 80 GB free. Clippy on the workspace: clean, 342 s, 78 GB free.
- `cargo test --workspace --no-fail-fast`, before the coders' last changes: 14,678 passed, 49 failed, 58 GB free. 48 of them name
  what this machine lacks: Subversion (32), `dotnet-counters` (5), `dotnet-trace` (3), `dotnet-t4` (1), a Java runtime (2), a
  Go that runs (5: `/usr/local/go/bin/go` is `x86_64`, the machine is `arm64` without Rosetta, "Bad CPU type").
- Left out with `--skip`: `a_loose_java_file_shares_no_workspace_or_build_settings_with_other_folders`. Before the host starts its
  server it needs a JDK (`java_runtime::prepare`); without one it **downloads Temurin from the network**, and the test ends after
  30 s. My two earlier runs of `ide-host` did run it, so they asked for that download; nothing of this repository is in the request.
- `ide-factory/src/design/task.rs` and its test: the History line is "{who} approved {title}: #{id}", as `hostSentences.ts` has it.
- `ide-design`, `take` and `check` with a drop's choice: 27 and 21 passed.
- **B, final.** `cargo test --workspace --no-fail-fast`: 14,683 passed, 50 failed, 340 ignored, 1 skipped (above); 1,255 s, 55 GB free.
  Of the 50: 48 are this machine's (above). `ide-agent`'s `a_copy_waits_until_the_texts_can_be_shown` fails on the commit before
  this round too (run on a copy). `ide-host`'s `remote_focus_preserves_the_editor_for_following_plugin_events` failed once in this
  run, passed in the run before and in 5 of 5 repeats: it depends on timing. Clippy clean, format clean, bindings and
  command snapshot written.

**C again**, with the coders' last work:
- `capture/browser.ts`: a parameter called `document` hid the page's own. Renamed.
- `design/work.test.tsx`: with the box open there are two buttons called Approve, as meant; the test asks for the open one.
- By path: `capture`, texts, i18n, WebKit and icons 631 passed, 9 skipped; factory, browser and run 6,605 passed.
- `pnpm test` (6 GB): 46,416 passed, 6 failed, 24 skipped. 5 fail with the same lists on the commit before this round (run on a
  copy): `cssModules`, `desktopCursor`, `spacingScale`, two of `PlaceItem.test.tsx`. Left as they are. The sixth was ours: the
  sample of a design read `--teal-500`, which nothing declares; now `--accent`. `pnpm build`: passed.
- `actionTitles.test.ts` needs more than Node's 4 GB. It is older than this round.
- `.oxfmtrc.json`: `design` left out every folder of that name, `src/features/factory/design` too. Now `/design`; 18 files of the
  page formatted.

## D. Playwright

- `factory-design`, `factory-board`, `factory`: 448 passed, 1 failed in 8.8 min. `CaptureBar.tsx`, `BuiltBy.tsx`: after Escape in
  "How Built Is Filled" the keyboard went to where it was before the design opened; it goes to More now.
- `factory-design`, `-browser`, `-setup`, `-setup-plan`, `-changes`, `-follow`, `runConfigChooser`: 143 passed, 8 failed.
  Three counted nine facts in `factory-setup.spec.ts`; section 14 adds Design as the tenth, so they count ten (test changed).
  Five fail the same way on the commit before this round (run on a copy): two in `factory-follow`, three in `runConfigChooser`.
- After the fixes `factory-design` and `factory-setup`: 52 passed.

## E. The first real run

- `pnpm design:capture --list`: 526 screens, 541 states; left out 475 by name (46 kinds of editor, 69 overlays and 342 files say "later").
- `book.json`: `built` is `command`; `samples`: ORD, Acme, Contoso, Orders, noor.
- Five screens, mended until they were right. Found and fixed:
  - `capture/drop.ts`: sheets kept the path of this checkout and of the capture's server (`/Users/…`, `127.0.0.1`), because
    `sourceOf` was never called. The capture's own private check stopped it: nothing was written. Test extended.
  - `ide-design/src/take.rs`: an SVG that begins with a comment was "no picture".
  - `ide-design/src/css.rs`: a rule whose class stands only inside `:where(…)` was left out of a drawing (paragraphs had the
    browser's margins). Test added.
  - `capture/inpage.ts`: the editor's sheet stood last instead of first, so it won over the product's (wrong font in a
    composer); a text against a button got a blank ("#44 ,"); a part cut out of a dialog lost the colour it stands on. Test added.
  - `capture/screens`: `expect` waits 30 s instead of 5; the narrow Welcome opens from a window that has room for the workbench.
  - `capture/run.ts`: a failure says which locator was not found.
- First full capture: 506 of 526 screens, 520 states, 1,210 s, 20 failed, 129 "not alike". Second try after the fixes below: 523 screens,
  537 states, 1,397 s, 1 failed (mended after it), 17 "not alike" (0.6 to 2.5 %), book 52 GB free beside it.
  - `capture/inpage.ts`: a size in `vh`/`vw` is written as it was (a part has a smaller window of its own: a text area and the game's
    picture shrank); `translate` of a popup is undone (it was drawn outside its frame); what a frame (`iframe`) shows is kept as a
    picture; `:is(:hover, :focus)` no longer marks a focused button as hovered.
  - `capture/browser.ts`: in a scene the open dialog or popup is what is cut out, as section 9 says of dialogs (before, the board behind it
    was drawn and the dialog lost); a scene without a tool window gives the whole window (13 new-project and welcome scenes failed);
    a part that stands between two pixels is moved to a whole one.
  - `capture/rules.ts`: a rule of a later screen stands behind the one it follows. At the end of the sheet it won over the
    product's theme (code in a serif font).
  - Recipes: invalidate caches, definition, line separator, background tasks, new project (narrow).
  - `book.json`: "dev" is a sample too (the sample project's home folder is `/Users/dev`).
  - Left out, with the reason: `ChangesReadme`, `ChangesOtherFiles`. **A fault of the product, older than this round:** the side-by-side
    diff makes itself longer without end (108,000 px after some seconds, about 560 changes of the page a second). `DiffEditor.tsx`.
  - Departure: `capture/compare.ts` takes two pixels as the same when the neighbour within one pixel is. Without it every dialog
    whose text stands on half a pixel is "not alike". Test added.
- The second full capture was stopped by the coordinator after about 15 minutes: the owner waits for the app. It runs again after the build.

## F. The app for the owner

- `pnpm dogfood:local --build-only`, release profile as the script has it, without the variables of the debug builds. The branch has all of `dogfood`.
- First start of this build, read from the code and from the records (opened read only):
  - `factory/<id>/factory.sqlite3` goes to record format 4. Before each step a whole copy is kept beside it (`factory.format2.sqlite3`,
    `factory.format3.sqlite3`); drawings become files in `factory/<id>/drawings/`.
  - A project's `.openidea/design/` of format 1 becomes format 2. `book.json`, `frames/` and `versions/` of old are deleted once the
    new ones are written and read back. **In a project that does not keep them in git this is the only copy.**
  - New: `bin/openidea` in the data folder.
  - A build from before opens everything else. The factory itself it refuses ("last run by a newer OpenIDEA", nothing changed).
- First try stopped after 140 s: the shell had a `CI` variable Tauri's command can't read. Without it: built in 864 s, 365 GB free. No code changed for it.
- Built, not installed: `target/release/bundle/macos/openidea_dogfood.app`. `installDogfood` of `scripts/dogfood.ts` installs it without a build.
  Its What's New lists the commits up to `ac97ceda7`; this round was not committed yet.

## G. Before the commit of the product

- `cargo test -p ide-design`: all passed except `own_book`, which found a fault of the capture (next line); without the book, as in this commit, it passes.
  `cargo test -p ide-browser` 36, clippy of both crates clean, fmt, typecheck, lint, format, knip clean, vitest `capture` + `browser` + `factory/design`: 680 passed.
- `capture/inpage.ts`: the pictures the editor's sheet names were not handed over, so `editor.css` named files the book did not have. Test
  added. This is also in the script the app puts in a product (`capture.js`): **the built app has the script from before this fix**; it matters only
  when a captured product uses CodeMirror.
- Not run again since B, C and D: the whole workspace, the whole frontend suite, Playwright.

## H. The Built book

- Product committed as `8cfe0147d`. Full capture with the last fix: 524 screens, 539 states on 49 pages, 1,192 s, none failed, 17 "not alike"
  (0.6 to 2.5 %: tooltips outside the part, half pixels, a selected text). 477 left out by name, 457 of them "later".
- `pnpm design:check`: 0 to mend, 91 warnings (drawings over 96 KB). `own_book` passed. 1,179 files, 31 MB on disk.
- 27 drawings differ from those of the pass before. Looked at after the commit.
- Setup writes two files into a project that has a book of format 2: `README.md` and `.gitattributes`. Written with `ide_design::screens::ensure`
  itself and committed; a second call writes nothing. `book.json` stays: setup proposes what it says (`command`), and only another choice of
  the person changes `built` and `capture`. `screens/` comes only when OpenIDEA's browser fills Built.

## I. Coming Next, group by group

- Dry run of Game (1 page), then of all (`--at azure-view=…`): 248 pages wanted, 247 converted, one stopped by the private check (`Network`).
- Agent workbench: 1 page, 1 state, looked at.
- Hover card: 2 pages, 2 states, looked at. Two long notes of the canvas are not in it (over 200 characters).
- Azure: Agents, followed, the first time: 39 pages, 112 states. Its sample names were not all made up; it is replaced since by 41 pages, with `FollowMode` and `FollowCost`, see the later entry.
- Game studio: 73 pages, 73 states, 5.8 MB, 468 s; 15 looked at. 21 drawings are over 96 KB, the largest 502 KB.
- The groups of the Azure boards were held until the sample names in them were renamed. All are in since.
- `Network` was stopped for two things: addresses of a private network (10.30/10.40/10.50, made by the board's own script) and one host in a
  button, the storage account `storders…eus001` at `blob.core.windows.net` (the word "orders" inside it does not stand alone, so it is no sample).

## The last capture pass

524 screens, 1,275 s, none failed, 17 not alike as before. 492 drawings changed: 443 only lose a left-over `tabindex="-1"`. Three were taken too early
before and now have their diff: `factory-commit/commit-left`, `factory-commit/commit-secret`, `factory-changes/changes-unified`. The rest is spacing, focus and small measures.

- The capture waits until nothing is loaded any more (400 ms without a request and without a change).
- A picture inside a drawing that looks like the book's keeps the book's file. Sheets, and the rules of the editor's sheet, keep the book's order. **Departure:** a changed order of sheets in the product does not reach the book by itself.
- Not shown yet: that a further pass changes nothing. The second pass was stopped by order; `pnpm design:capture --check` tells it.
- `own_book` failed on Game studio (6b6e4fdf8) over a text, "Look book: lamp light". The test took it for an address; it now asks for `book:` without a blank behind it.
- `FollowMode` and `FollowCost` are sorted in. `acr-shared-d-eus` is a sample.
- Azure: Agents, followed, again from the renamed boards: 41 pages, 114 states, 3.2 MB, 25 s; `FollowMode` and `FollowCost` are in. 6 looked at. None of the old sample names is left in it.
- Azure: Live in the board: 33 pages, 35 frames, 242 states, 8.5 MB, 37 s, two choices open; `Network` is in. 13 looked at.
- Azure: Popups: 55 pages, 60 frames, 233 states, 15.6 MB, 44 s, five choices open; 12 looked at. Over 12 states a board stops: PopTabs, PopProject, PopCommit and PopData have opened submenus left out.
- In boards whose code line `.el` is `display: flex`, blanks between two coloured words do not show ("publicsealedclass"). It is so in the board too; the text itself has them.
- Azure: Review: 45 pages, 46 frames, 76 states, 2.3 MB, 16 s, one choice open; 12 looked at. With it every group of Coming Next is in.

## Leg 2: the Azure sources

`design/azure-view` is replaced by round 2 (4da41f11e), 261 files, 21 MB, as they are but for one line: the link to the canvas in its README is taken out. In `design/README.md` only the line of azure-view.

## Coming Next, whole

250 pages, 258 frames, 741 states, eight choices open. A second conversion of all groups but Game studio (it takes 8 minutes) changed no file.

States left out, because a board gets 12: PopTabs 1, PopProject 14, PopCommit 7, PopData 9. All are submenus opened, and two views ("Project View", "Data Source").

The book: 2,450 files, 79 MB on disk, about 8 MB as git objects. Not run again since the first full checks: the whole workspace, the whole frontend suite, Playwright.

## No state stays out

By the coordinator's decision a frame takes up to 24 states, what the book's format allows, in place of 12. A board with more gets a further frame (`parts` in `sorted.json`). PopTabs has 13 states, PopCommit 19, PopData 21, PopProject 26 in two frames of 13, split between "Three files" and "Module". No other board was cut. Coming Next now has 250 pages, 259 frames, 772 states.

`design/azure-view` is at 58fda3e4a: code lines keep their blanks. Popups and Review are converted from it.

`design/azure-view` is at f6c9ffaa8: code stays in its panel, the path in the status bar is one line, "Notifications" is whole. Popups (21 states changed), Review (1) and Agents, followed (5) are converted from it.

`design/azure-view` is at f21d4f4e68: a found word in a code preview stands on `--bg-search-result`. Popups is converted from it (4 states and three sheets changed). The word's contrast is 2.9 to 1.

## The book without a factory

Taken from `design/board-entry/reports/design-entry.md`, with one correction. With a factory the book is a view inside the
Work tab, which many pages share. The written tab therefore replaced Work instead of standing beside it. Now the book has
a tab of its own only while there is no factory. When the factory starts, that tab goes and Work shows the book, and this
does not count as closing it.

- Checked: 80 design tests of `ide-host`, typecheck, vitest for the design, setup, place, board, MCP and text folders, and
  the `factory-design`, `factory-setup` and `factory-setup-plan` specs. The last one ran before the correction.
- `src/platform/locales/actionTitles.test.ts` runs out of memory with Node's usual 4 GB here. It passes with 12 GB. Whether
  it did so before this change was not checked.
- Not built: the Lead of setup does not know what "move to the design" means. A book in the earlier form is read only once
  a factory was started.

## Built at 1112298128

Full capture of the product at 1112298128, then the System page alone.

- 98 drawings changed. In most of them only the Follow button's shortcut is gone from its markup; a few differ only in a made-up
  id or in where the focus stood. New screens: the System page of Settings with the rows
  only a Mac has, Tickets in the setup with a tracker left out, a Design page before the start after a press on Approve. New
  state: the computer kept awake, on the usual window. `factory-setup-page/setup-design` came with the scene.
- 18 drawings are "not alike", one more than before: `windows/factory-design-read-only`, 1.2%, from pictures drawn smaller
  inside a drawing.
- The first commit of it, 9d23e9d028, had the rules of `styles/editor.css` in a wrong order: a capture with `--only` after the full
  one moved them, and 11 drawings with a code editor got a white gutter. Joining a part of a sheet now pairs equal rules first,
  and the capture fails when shared rules of that sheet change their order. Captured in full again.
- A repeat is not the same to the letter: about ten drawings change each time, in where the focus stood, the caret, a scroll place and what shows only then.

## So that a repeat changes nothing

Its tests and type checks pass, and the repeat of the whole book is clean (see the last section).

- The editor's rules moved because the capture did not know the book's own form of a rule again (a second selector for hover
  and focus, the line that names the source), took it for a new one and put it elsewhere. Joining also paired blocks for one
  condition (`@media`) that had nothing in common. Both are mended.
- CodeMirror's own three classes were called after all their rules, and parts of the editor (blame, SQL in strings) add rules as
  they load. They are now `cm__base`, `cm__light` and `cm__dark`. The sheet had 13, 5 and 7 readings of them, 1,785 of its 2,508 rules.
- The 10 drawings of `next/design-view-board` have the new names too: `cm__base` for `cm__703463`, `cm__light` for `cm__47f80b`.
- Four scenes write in the conversation with the Lead, and the page beside it sometimes took the focus. The capture now holds
  it in the message box: CommentsResolved, LeadLong, MotionAsk, TaskTyping.
- `checks` and `stuck`: the drawing held the Work tab kept behind the shown one, measured at a chance moment. Nobody sees it, and it
  is left out now, in 135 drawings, a fifth of all their text.
- `setup-card`, `setup-tool`, `repos-board`: a popup that lost the focus to the page under it gets it back. `factory-work/empty`:
  the focus is held on New Task. `select-in` waits for the editor to have the focus, beside which it opens.
- `factory-proposal`: the conversation was not at its end. The capture goes there. **The app can do this too:** in `Talk.tsx` a scroll
  event between two changes of size counted as reading further up. Mended, with a test that failed before.
- `tool-windows/project`: an unseen measure of the widest row, taken before the font was there, is left out.
- `task-reword` has such a hidden tab too, which is probably its reason. `task-table` and the size in `page.json` of its page are not
  explained: the first repeat's copy is gone.

## Who fills Built, chosen while a capture runs

`book.json` is written by the app and at the end of a capture. Two ways a person's choice was lost:

- The app took the whole of the file when it had changed, so a choice not yet written went back to the earlier one. The app
  now keeps it unless the file made another choice. The test failed before: Pictures became Browser again.
- A capture wrote the `book.json` it had read at its start. It now reads the file again before it writes and adds only what it
  brought itself. Its test is of the new function, so it has no result on the old code. Between that reading and the
  writing there is still a moment without a lock.

Reading the colours, type and spacing from the code now reads the book after the code, for the same reason.

## Built with the reworked Design page

Full capture of the product at 26c86bdd24: 539 screens, 566 states, none failed.

- New: the stories on the board and their pages (`factory-stories`, 5), and on `factory-design` the shelf, a feature, its
  approval, a big one's approval, what an approval answers, and the foundations in the Book (6 screens, 17 states).
- `windows/factory-design-read-only` shows the box of Approve now. Before the start Approve is no longer off: the approval is kept.
- Four more drawings changed by chance and are steadied: made-up names of radio buttons, the blinking of the editor's caret,
  where the caret stands (`motion-ask`), and the focus (`factory-reword`, `no-match`).
- 24 drawings are "not alike", 0.6% to 2.4%. Seven are new in that list: five of the new states, `design-change` and
  `design-choose`. In those that were looked at it is the softer look of pictures drawn smaller. `factory-design-read-only` left the list.
- `styles/earlier.css` has one label of the Design page that the product no longer has and `next/design-view-feature` still uses.
- A repeat of the whole book with `--check` right after it: no file differs.

## Built with the plain project

Two full captures of the product with the plain project's fixes: 544 screens, 572 states.

- New: the branch the team works from, Jira on offer before the start, the board after a start without tasks and what it sets
  aside, and a choice on the Design page without a factory (5 screens, 6 states).
- 91 drawings changed: a project that merges its own work has no In review and its tasks no row for a pull request, the head
  of the setup has the branch and the start without tasks, and the made-up tickets have new titles.
- The first run missed one screen, Go to Line, so it kept the old order of the pages and one old rule. The second run missed
  none; its drawings were the same, and what it made was taken into the book with `openidea-design take`. The book and the second
  run's copy are the same, byte for byte.
- 26 drawings are "not alike", 0.6% to 2.4%. The two new ones are the choice without a factory: pictures drawn smaller.
- The tip of a card is not captured: a tooltip came out 21.5% different.

## Built with the quick task and the workflow

Full capture of the product at 210ace0ecc: 572 screens, 600 states, none failed.

- New: the quick task on the board and beside its result (`factory-quick`, 17 screens), and the workflow in the setup, on the
  Team page and in the limits (`factory-workflow`, 11).
- 60 drawings changed: the Workflow part on the Team page, the limit of a quick task, the head of the setup and the task pages.
- 27 drawings are "not alike", 0.6% to 2.4%. The new one is `workflow-limit-edit`: the tip
  over its first field is not drawn.
- A repeat of the whole book with `--check` right after it: no file differs. 477 screens are left out, 456 of them for later.

### Taken again at aed47fbdbb

A second full capture, because the first left the Limit column out of the 8 drawings of the limits table. The table hid two
columns by their position when it was narrow, the capture leaves hidden cells out, and Limit then stood in a hidden position.
The tables of the Factory pages, except the one of the repositories, now name the columns they hide.

- 572 screens, 600 states, none failed; 36 drawings changed. All 8 show the Limit column. None of the 61 drawings with tables
  of this kind has a cell hidden wrongly.
- A capture with `--only` could not mend it: it adds rules to a sheet and never takes away one that no page uses any more. The
  old rule stayed and still hid the column. Only a full capture drops such a rule.
- The repeat of the whole book differs in one drawing, `factory-lead/lead-long`: the caret in the message box stood at the end of
  the text and not at its start, by when the text came. The capture now puts it at the end, where a person who writes has it
  (`capture/screens/registered.ts`). The page was taken again, and four repeats of it are the same.

## Builds 12 and 13

Build 12 is 30934fbf93. Build 13 is 210815eda4: on top of it the kind and the branch of a started factory, the canvas without
white flashes, and the kept pictures made faster.

What was mended on the way to build 13:

- A drawing counted as painted when it was loaded. One loaded out of view then came into view white, and in Chromium also one
  that had left the view and came back. It counts as painted now two frames after it is loaded and in view (`design/Picture.tsx`).
  Its test fails on both older versions.
- The reason a part of the Team page was not saved ended with a Latin full stop in Chinese.

What was looked at:

- The production bundle with 1,500 states, zoomed out to 5 or 6 % and back, in two window sizes: no white place in WebKit or
  Chromium. At most 114 frames were in the page. In WebKit the fast pass is screenshots, not every painted frame.
- The kept pictures in a development session of the app, with the screen locked, so the page was told that it is visible: 1,500
  states out of 377 whole drawings of this repository in 78 s, p50 27 ms, p95 56 ms, none refused; the 9 in view after 0.42 s.
  While typing, only pictures already begun were finished. 40 were compared with their documents, none was wrong.
- The chat at its end and scrolled up, while the page, the file and the answer change: it stays where it was in both browsers,
  at 1440 and 900 px.

Tests at 210815eda4:

- Units: 53,037 passed, 27 skipped, 5 failed, all five older.
- Browsers: 3,722 tests, 3,546 passed, 176 failed; repeated, 21 of those passed and 155 failed. 143 of the 155 were red at
  e642a67b10 already. The other 12 pass at upstream's 99fed33709: their pages differ here (one Markdown view button, a request
  file opens as a form, one action in the status bar's notice, no New Task button at that place). None is of the factory.
- Canvas: first view 37.6 ms, pan and zoom p95 16.7 ms, no frame dropped.

Built: a full capture had 192 of 630 states different. The 121 with the Team page's new lines or the canvas's ground are taken into the
book; the other 71 are behind the product since the upstream merge.

## Build 14

Build 14 is 03b8b27e43. On top of build 13 it holds upstream up to 9c416704d1, open conversations as tabs in the Agents window,
the count of files to review on a task's Shelf, the Builders in use counted as the engine counts them, and a request file with
an agent's change waiting, which opens in Source.

Tests before it:

- Units at 567999106c: 58,346 passed, 27 skipped, 7 failed: five older, and two of `OverviewText.test.tsx`, which pass alone
  (three times out of three).
- Rust at 567999106c (the app, `ide-core`, `ide-factory`, the factory integration): 1,650 passed.
- At 03b8b27e43, which adds frontend changes only: units of the agents, the app pages and the workbench, 4,421 passed, 2 failed,
  both older.

Tests after it:

- Browsers at 03b8b27e43, the specs of the factory, the canvas, the agents and seven fitted ones: 1,653 passed, 70 failed;
  repeated, 1 passed and 69 failed. 54 of the 69 were red at 210815eda4. The other 15 are upstream's tests of pages that differ
  here.
- Those 15 and three older ones were fitted afterwards, in the merge of fix/upstream-tests-2 and in f9b4308d59. The two specs they
  are in pass whole at f9b4308d59, 81 of 81 in Chromium and WebKit. The other specs were not repeated there.
- Follow no longer throws for a task that names no agent. This came after the build.

Built at 6489041118: a full capture of 602 screens, 630 states, none failed, taken twice. In the first run
`factory-design/approve` did not open in time; taken alone it came three times out of three. Between the two runs only
`factory-setup-page/page-failed` changed: its stack trace has a number of the development server in it, so it changes with
every capture.
