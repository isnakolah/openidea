# Report: `engine`

Nothing was compiled, formatted or run. It is written against the types of `crates/ide-design` as they were in this checkout.

## Files (`crates/ide-factory/`)

| File | Holds |
| --- | --- |
| `src/design.rs` | the actions on pages, groups, frames, comments, choices, entries; `drew`, `versions`, `kept`, `note` |
| `src/design/task.rs` (new) | a page becomes a task: the rules, the card, the factory's word |
| `src/design/standing.rs` (new) | `shown`, `standing`, `arrived` |
| `src/design/taken.rs` (new, not in the plan's list) | `take_files`, `join_files`, `take_in`, added files. It would have made `design.rs` 1,700 lines |
| `src/drawings.rs` (new) | drawings as files named by their digest |
| `src/store.rs`, `src/store/design_rows.rs` (new, not in the list) | format 4; the rows of formats 1 to 3 read as today's book |
| `src/factory.rs`, `state.rs`, `change.rs`, `model.rs`, `policy.rs`, `memory.rs`, `engine.rs`, `engine/work.rs`, `engine/scenarios.rs`, `lib.rs`, `Cargo.toml` | the fields, actions, permissions and calls around it. `change.rs` is not in the list: it got `drawn: bool` |
| `src/design/tests.rs`, `src/store/upgrade_tests.rs`, tests in `drawings.rs`, `policy.rs`, `store.rs` | tests |

`src/engine/view.rs` and `team.rs` needed no change.

## What `host` and `tools` call

```rust
// ide_factory::design
pub const FIRST_PAGE: &str; pub const ONLY_THE_CAPTURE: &str;        // MOST_DRAWING, WHOLE_BOOK, digest come from ide-design
pub fn shown(state: &State) -> DesignBook;
pub fn standing(state: &State, page: &DesignPage) -> DesignStanding;
pub fn own_task(state: &State, page: &DesignPage) -> Option<u32>;
pub fn word(state: &mut State) -> String;
pub fn arrived(change: &mut Change<'_>) -> Vec<String>;
pub fn take_files(change: &mut Change<'_>, read: Read) -> Vec<Redrawn>;     // Redrawn { spot: String, before: String }
pub fn join_files(change: &mut Change<'_>, read: Read) -> Vec<String>;
pub fn drew(change: &mut Change<'_>, spot: &str, before: Option<&str>);
pub fn versions(state: &State, spot: &str) -> Vec<DesignVersion>;           // newest first
pub fn kept(state: &State) -> BTreeSet<String>;
pub fn note(change: &mut Change<'_>, text: impl Into<String>);
pub fn leave(state: &mut State, member: &str);
pub fn waits(page: &DesignPage) -> bool;
pub fn unread(state: &State) -> Vec<(String, String)>;                      // took &DesignBook before
pub fn not_read(change: &mut Change<'_>, entry: &str, why: String);
pub fn take_in(change: &mut Change<'_>, gathered: Gathered) -> IdeResult<()>;
pub fn kind_of(path: &str) -> Option<DesignKind>;  pub fn name_of(path: &str) -> String;
// ide_factory
pub const DESIGN_FILES: &str = "design-files.json";
impl Factory {
    pub fn drawings(&self) -> &Drawings;
    pub async fn draw(&self, actor: Actor, request: FactoryRequest) -> IdeResult<FactoryReceipt>;
}
impl Drawings {
    pub fn new(data: &Path) -> Self;
    pub fn put(&self, text: &str) -> IdeResult<String>;
    pub fn get(&self, digest: &str) -> Option<String>;
}
```

`GatheredEntry.html` is now `drawing: Option<GatheredDrawing { digest: String, bytes: u32 }>`.

## Departures

1. **`Factory::draw`** is new. `DesignDraw`, and the `frames` of `DesignCompare`, count only through it. Through `Factory::act` a `DesignDraw` is refused for everybody and the `frames` are dropped, so a client can't pretend.
2. **`take_files` answers what was replaced.** The files no longer have the earlier drawing, so the host has to look whether it still has the content, put it in `drawings()`, and call `drew`.
3. **`join_files`** is the plan's "the files lead, the rest goes to '… (from this computer)'", for the first meeting only.
4. **`design_local.adding`** is a new field: entries added by path whose file was not read yet. The old mark for it (version 0) is gone.
5. **Earlier drawings are rows of their own** (`designVersions`), so a change does not write all of them again.
6. **`DesignStateTitle { id, title }`** is a new type, for `DesignFrameChange.states`.
7. A task of a design skips the rule that the Lead writes a few checks only: the card has one per frame. A task that was set aside does not block a new one of the same title when it comes from a design.
8. **The upgrade keeps every old drawing twice**: in the form of the files, which the frame shows, and letter for letter as its first earlier version ("As it was kept before"). One that can't have the new form is shown as it was.
9. The upgrade gives the same ids as `ide_design::old`, so a project with format 1 files and a record gets one book. `join_files` relies on that.
10. Not kept by the upgrade, because it is counted or worked out today: `inUse` of a page, `revision` and `savedMs`, the numbers of versions, an entry's count of open comments, and what a design comment had of a chat message beside author, time and text.

## What others must do

**`host`**
- Put the content **before and after** a drawing into `drawings()` first, then call `Factory::draw`. Unnamed drawings are cleared only when a writer opens the factory.
- First time a record that is not empty meets a readable book: `join_files`, then write the whole book. Every time after that: `take_files`.
- Before `old::bring` deletes `versions/`, put those files into `drawings()`. The entries' versions name them.
- Keep what was last read or written in `<data>/design-files.json` (`DESIGN_FILES`). `start_over` moves it aside and `erase` deletes it. Kept elsewhere, all files would look deleted to a new factory.
- Call `arrived` after the files were taken in and after a landing.
- "The capture shows no change" is `standing == Built` while the page is still there. `arrived` gives no reason why it stays.
- Adapt: `factory/mod.rs` (the action list of `is_design`), `design.rs` (`note` has no task any more), `design/gather.rs` (`MOST_HTML` is gone, use `MOST_DRAWING`: 512 KB, was 2 MB), `tools.rs`, `undo_start.rs`, and their tests.

**`format`**: nothing is needed. `old::still` is private, so the upgrade uses `tidy`, and its drawings differ from those `bring` makes of the same page. `join_files` allows for it.

## Not known

- Whether an old drawing over 512 KB exists. It is stored whole, but the files will refuse it.
- Whether the tests' expected text of the board's messages is exact in every place: none was run.

## What to look at first

1. `cargo test -p ide-factory store::` — the upgrade. Then `design::tests`, then `engine::scenarios`.
2. `src/store/design_rows.rs` and `Store::migrate`: the only code here that can lose something of a user's.
3. Lines over 120 columns: `cargo fmt` was not run.
