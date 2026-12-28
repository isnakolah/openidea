# Report: `filling`

Nothing was compiled, formatted, tested or started. All of it, tests included, is written against the code in this checkout, so expect compile errors and some long lines.

## Files

| File | What |
| --- | --- |
| `crates/ide-host/src/factory/design/capture.rs`, `capture/tests.rs` (new) | jobs, claiming, taking in, what is left out, Accept as Sample, the agent's answer, captures nobody asked for |
| `.../design/pictures.rs` (new) | pictures and logs as Built; waiting for the landing; comparing pixels |
| `crates/ide-factory/src/design/{filling,removed}.rs` (new) | how Built is filled, samples, waiting pictures; removed frames |
| `.../design/{sync,bring,gather,proof,merge,tests}.rs`, `design.rs` | beginning a book and completing an old one; capture command and samples of a project; comparison with pictures; `book.json` when both sides changed |
| `crates/ide-host/src/ops/factory.rs` | `factory_design_capture`, `_claim`, `_put`, `_end` |
| `crates/ide-host/src/factory/{mod,runner,landing,git}.rs`, `discovery/files.rs`, `undo_start.rs`, `undo_start/tests.rs`, `src/rpc.rs` | wiring; new book files are work; undoing a start |
| `crates/ide-factory/src/{model,state,policy,engine,kinds,setup,design,lib}.rs`, `engine/{start,scenarios}.rs`, `factory/tests.rs`, `setup/{evidence,tests}.rs`, `design/{taken,task,tests}.rs` | actions, `Setup.design`, `DesignLocal`, the capture check |
| `crates/ide-core/src/event.rs` | `IdeEvent::DesignCapture` |
| `crates/ide-host/tests/integration/factory.rs` | one capture from the button to the book |

Not in my entry of the plan, but needed: `git.rs`, `merge.rs`, `rpc.rs`, `discovery/files.rs`, `undo_start/tests.rs`, `engine.rs`, `engine/*`, `factory/tests.rs`, `setup/evidence.rs`, `setup/tests.rs`, `taken.rs`, `lib.rs`.

## The coordinator's two messages

- `design::capture` never calls `running.permit`. The tool has asked already.
- `CaptureAsk.may_start` goes into the job as `mayStart`. If it is false and the product does not run, there is no job and no event; the answer is "The product does not run here, and this capture may not start it. The person has to start it first." If it stops before the window looks, the job still says `mayStart: false`. The host itself never starts a product. True only for the person's Capture and Find Screens, or when the tool sets it; captures after a landing and the first one have it false.
- A run configuration without a command line of its own: the host does not look at that. It relies on `agents` setting `may_start` to false.
- Test: `a_capture_that_may_not_start_the_product_never_does`.

## The scheme

`factory_design_capture_end(job, found, problem, scheme: Option<DesignScheme>)`. The job's `themed` is true exactly when `opening.scheme` is `None`. Only then, and only when the capture took something and was no check, the host writes what comes back to `screens/open.json`. A settled scheme is never overwritten, also not when somebody settles it while the capture runs. Tests: `the_scheme_of_the_first_capture_is_written_down`, `a_settled_scheme_is_never_overwritten`.

## What others must change

1. `book`: nothing any more; `DesignOpening.scheme` is an `Option` now.
2. **`everywhere`**, sentences without a translation: the one above; "This capture has ended."; "The capture took longer than 10 minutes, so it was stopped. The old drawings stay."; "This can't be made a sample. Let the product show made-up data there."; "The browser does not fill Built in this project."; "It was not drawn."; "It could not be drawn."; "It has no drawing yet."; "Say which command fills Built"; "At most 40 screens are added at a time."; "A capture has at most 256 MB. Capture fewer screens at a time."; the note after going back a version, "Built still shows the pictures of what came after."
3. **Generated**: `src/bindings.ts`, `src-tauri/tests/commands.snap`.
4. `everywhere`: Undo after removing a frame, below.
5. `book` reports a name that looks real in `format.md`, `capture/convert/privacy.test.ts` and `design/azure-view/**`. I did not look at it. Somebody must before anything is pushed.

## Differences found in earlier waves

- New book files were missing from landings because of `git::made_by_ide`, which left out everything new under `.openidea/`.
- `git::commit_all`, which one might suspect first, is only for tests. A member's commit goes through `committer`.
- `drop.json` holds `failed` as plain ids for `take`; the window sends `{screen, why}`. I read both and hand `take` the ids.
- A take on Built now refuses one state, not the page. My code follows that; a refused page on Coming Next does not concern it.
- The large drawing of a format 1 book is now a file of the book. I changed `a_book_of_format_1_is_brought_over_and_loses_nothing` accordingly.

## Departures

1. The job has two more fields than the plan: `mayStart`, `themed`.
2. `refused[].spot` can also be a file of the drop (a style sheet) or a found screen.
3. `factory.record` always acts as the host, so `accept_samples` is given who asked and refuses everybody but the person.
4. Accept as Sample accepts the shared part: the host of a mail address, the prefix of a ticket, the name of an organisation. The value stays in memory and is in no answer, log or History line. After a restart the person must capture again first.
5. A book is begun only when the folder is absent or empty, the record has no book and nothing was agreed before. A book that exists gets only missing files; its own README stays.
6. Samples are read from `HEAD`, never from the working copy, the remote or the branch's name. A ticket prefix needs three files.
7. Screens two landings changed are remembered in memory only. A restart forgets them; the sentence "Run the capture again" stays.
8. A capture nobody asked for is tried once per screen and commit.
9. `npm run` gets `--` before `--only`.
10. "It is running" for a named run configuration is also true when another one that serves a page runs in that checkout.

## After the other packages

1. **A removed frame comes back**: `FactoryAction::DesignPutBack { page, frame }`, wire name `designPutBack`; `frame` is `page/frame`. New: `crates/ide-factory/src/design/removed.rs`; `DesignLocal.removed` (the last 30) and `.firsts`; `design::put_back` in `sync.rs`.
   - Kept of a frame: its entry with the fields this version does not know, its place among the frames, its comments and entries, the digests of its states, and the built drawings they were copied from (`from/`), which the host puts in the store before it deletes the files. The start of a factory no longer clears these drawings.
   - Refused, each with a sentence: another frame has its id; another frame stands where it was (one that overlapped it before does not count); its row is gone; another frame becomes the same screen; a drawing is not in the store any more; it is no longer kept.
   - Who may is the same as for removing. On a Built page both are refused.
   - Not possible: a frame with a drawing over 512 KB. The store never had it, so putting it back is refused.
   - Not covered: one **state** of a frame. The action names only page and frame. `everywhere` has to keep the question there. A removed page forgets its removed frames.
   - Byte for byte holds for files in the book's written form. A `page.json` formatted by hand gets that form with the removal, as with every change in the app.
   - `everywhere`: wire Undo to it, `case "designPutBack"` in `sample/design.ts`, and the new sentences: "{0} has its place on the page now. Nothing was put back.", "{0} stands where {1} was. Move it first.", "The row {0} was in is gone. Nothing was put back.", "This frame is not kept any more, so it can't be put back.", "A drawing of {0} is not kept any more, so it can't be put back.", History "You put {0} back".
   - Tests: `a_removed_frame_comes_back_as_it_was`, `a_frame_whose_place_is_taken_is_not_put_back`, `a_removed_frame_comes_back_byte_for_byte`, `a_frame_is_not_put_back_over_another_or_without_its_drawings`; Built in `only_the_capture_changes_what_is_built`.
2. **Scheme**: see "The scheme".
3. **The capture check in `task.rs`** is right on disk already: `browser` and `command` get it, pictures do not. It goes by `built_by`, not by `capture`. `everywhere` read it before that change. Tested for all three.
4. **`bring.rs`**: `piecewise`, `old_file`, `STUB`, `MOST_OLD` and the type `Brought` are gone. The test looks for the large drawing in `next/booking/…`.
5. **Unclaimed and not started**: as `everywhere` expects. No claim within 3 seconds: "The capture needs this project open in OpenIDEA on a Mac." A product that did not start: one `failed` entry with an empty `screen`, `why` being the reason and then the last lines of output, with private values taken out.

## Tests that need real time, and so are missing

- The watcher's own loop (`on_disk`): only its decisions (`still_loud`, `is_over`) are tested, with a clock passed in.
- The five seconds `look_now` waits for Git and its refusal, end to end: it uses `std::time::Instant`.

Tests that take real time: the integration test polls every 10 ms; `one_that_takes_too_long_ends_and_lets_the_next_begin` waits 20 ms; `agents`' `a_capture_starts_only_what_its_member_may_run` waits 3 s.

## Could not know

- Whether `take` counts differences of the test drawings exactly as my tests say (`usual 1 change`).
- Whether the leak guard stops at the made-up host in `capture/tests.rs`. It is put together with `concat!`.
- Whether the capture works in a real window: no window was opened.

## Run first

1. `cargo check -p ide-factory --all-targets`, then `cargo check -p ide-host --all-targets`
2. `cargo test -p ide-factory`
3. `cargo test -p ide-host --lib factory::design`, then `factory::landing`, `factory::git`, `factory::undo_start`
4. `cargo test -p ide-host --test integration a_capture_goes_from_the_button_to_the_book`
5. `pnpm gen:bindings`
