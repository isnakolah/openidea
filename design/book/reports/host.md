# Report: `host`

Nothing was compiled, formatted or run. Written against `ide-design`, `ide-factory` and `factory/tools.rs` as they are in this checkout.

## Files (`crates/ide-host/`)

| File | Holds |
| --- | --- |
| `src/factory/design.rs` (rewritten) | the types of the commands, drawing (plan, ask the record, write), what `tools.rs` calls |
| `src/factory/design/sync.rs` (new) | looking, taking in, writing; one lock per project; waiting for rest and for Git |
| `src/factory/design/merge.rs` (new, not in the plan's list) | both tables of section 2, without touching a file |
| `src/factory/design/bring.rs` (new, not in the list) | format 1 to 2 when a drawing does not fit |
| `src/factory/design/drawings.rs` (new) | the shown book and its stamp, composed documents, earlier drawings, differences |
| `src/factory/design/proof.rs` (new) | `design_compare` |
| `src/factory/design/gather.rs` | drawings go to the store; no `*.dc.html`, nothing under a folder with `canvas.json` |
| `src/factory/landing.rs` | the design in a landing |
| `src/factory/mod.rs`, `runner.rs`, `undo_start.rs`, `src/project.rs`, `src/ops/factory.rs`, `Cargo.toml` | `is_design`, `design_on_disk`, the 30-second look, the note after going back a version, undoing a start, the watcher, five commands, `ide-design` |
| `src/factory/design/tests.rs` (rewritten), tests in `landing.rs`, `undo_start/tests.rs`, `tests/integration/factory.rs` | tests |

`versions.rs`, `worked.rs` and `looks.rs` needed no change. `versions::is_agreement` still covers the whole book.

## What `tools` calls

All answer `IdeResult<String>`. They match `tools.rs` name for name and type for type; it needs no change.

```rust
pub async fn copy(running: &Arc<Running>, actor: Actor, from: Spot, all_states: bool, to: CopyTo)
pub async fn change(running: &Arc<Running>, actor: Actor, change: Change)
pub async fn new_frame(running: &Arc<Running>, actor: Actor, frame: NewFrame)
pub async fn page(running: &Arc<Running>, actor: Actor, asked: PageInput)
pub async fn text(running: &Arc<Running>, seat: &AgentTaskFactory, asked: ReadInput)
pub async fn compare(running: &Arc<Running>, actor: Actor, seat: &AgentTaskFactory, ask: CompareAsk)
pub struct CompareAsk { pub page: String, pub picture: Option<String>, pub checked: Option<String>, pub differences: Option<Vec<String>> }
pub async fn start(factory: &Factory, paths: &FactoryPaths, cancel: CancellationToken) -> IdeResult<()>
```

## Section 2 in the new wording

Three lines of "Git's view of the book" are written as section 14 changed them:

1. **Next side and built side.** The next side of the main checkout goes into the merge under both settings. The built side is settled file by file: the branch's where the branch changed it, else the main checkout's, also uncommitted.
2. **Groups.** Those the branch added to `book.json` are added to the main checkout's. Everything else in that file is the main checkout's.
3. **Conflicts.** What a branch did to the next side is put back. A merge that conflicts only in built files takes the candidate's and goes on, with the line in the History.

Tests: `a_landing_takes_built_from_the_branch_and_the_rest_from_the_main_checkout`, `a_newer_capture_of_the_main_checkout_lands_where_the_branch_changed_nothing`, `a_group_the_branch_added_is_kept_beside_those_of_the_main_checkout`, `a_merge_that_conflicts_only_in_built_screens_goes_on`.

- Which files are the built side is asked of `ide_design::is_built_side`. When wave 3 adds `screens/` there, landing follows.
- Where Git merges a built file without a conflict, its result stays. The candidate's is taken literally only in a conflict.
- An uncommitted built screen in the main checkout is replaced when the landed branch changed the same one.

## A drawing over 512 KB

- Its content is in the drawings store on this computer and is named as an earlier drawing of its state, so it is not deleted at the next start.
- The state has no digest and a problem: "The drawing is N KB. At most 512 KB are shown. Cut it or draw it again. It is kept among the earlier drawings."
- `page.json` still names the state, so the check names its missing file.
- An old file that is not text can't be in the store. Then the old `frames/` folder stays.
- One that is too large in a book of format 2 stays where it is. Its page says so, and nothing is written over it.

## Different from the plan on disk

- `ide_design::old::bring` refuses the whole book for one drawing that does not fit. `bring.rs` goes round it.
- `Factory::drawings` is pruned when a factory opens. Contents of format 1's `versions/` that no line names go then; Git has them.
- The engine takes a drawing only when every state sent has a digest. States without one are left out of the request, and the record keeps them.
- `take_files` writes "… changed on disk" for a page that was only copied in a conflict as well. There are two lines then.
- `git::commit_all` leaves out new files under `.openidea/`. A caller that should commit a new page of the book does not. Not changed here.
- `src/bindings.ts` still has the old `factoryDesign()` and `factoryDesignVersion`; it is generated.

## Departures

1. Two more files, `merge.rs` and `bring.rs`.
2. **The whole folder is gone**: nothing is taken from that and nothing written, because another branch may have no book. After the next change in the app all of Coming Next is written again; the built side is not.
3. `design-files.json` also holds styles and first drawings that no file has yet, and the factory's word. Another word there counts as no earlier agreement, so a new record never deletes a file.
4. **Copy Again from Built** (`Copy` of one state onto a page that has that screen) makes a new state of that frame, "… (as built now)", and replaces nothing.
5. The digests in the shown book include the styles, so a changed `page.css` makes the page ask again. They are not the digests of the files or of `DesignVersion`. `factory_design_versions` leaves out the drawing of now by itself.
6. In `design_compare` a built screen that is still what the proposal was copied from counts as not captured.
7. While Git is busy, someone who draws waits five seconds and is then refused. Other changes stay on record and are written afterwards.
8. Undoing a start also removes the page "Found in the project" when it is as the factory wrote it. A book with any other page stays.
9. A `format` below 2 that is not 1 is unreadable, not empty.

## Others must

- **Builder**: `pnpm gen:bindings`, `src-tauri/tests/commands.snap`, `cargo fmt --all`.
- **`tools`**: nothing.
- **Frontend**: nothing found. `client.ts` calls the five commands by these names; its types were not compared with the Rust ones.

## Without a test

- the five seconds of waiting for Git, and the refusal after them
- the watcher in `project.rs`, the 400 ms and the 30-second look
- `design::compare` as a whole: which checkout it takes. `proof::held`, the comparison itself, has one
- the note after going back a version
- `design::page` has only the long test in `tools.rs`; the list of its changes has one here

## Not known

- Whether it compiles.
- Whether the file times of every system are fine enough for two changes of the same length in a row.
- Whether the texts some tests look for are exactly those of the engine and `ide-design`.

## For the builder

1. `cargo check -p ide-host --all-targets`. Look first at `design.rs` (`draw`, `drawn`) and `design/drawings.rs`: they were written last and read over the least.
2. `cargo nextest run -p ide-host factory::design factory::landing factory::undo_start`, then `factory::tools`.
3. A failure in "Both changed" or "Git at work" in `design/tests.rs` can mean a lost design. Fix the code there, not the test.
