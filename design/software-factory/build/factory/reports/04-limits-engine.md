# 04 limits-engine

Nothing was run: no build, no test, no formatter.

## Files changed (no new ones)
- `crates/ide-factory/src/line.rs`: `Yours`, `StartNow`, `Line::join_yours`, `Line::start_now`; `shown` fills `id`, `yours`, `config`, `place`.
- `crates/ide-factory/src/limits.rs`: new fields in the literals; the person's start is named, holds no card and asks no "raise the limit" question. `refresh`, `measured` and `room` are untouched.
- `crates/ide-factory/src/usage.rs`: the Committer's turns count for the task, in Building.
- `crates/ide-factory/src/engine/access.rs`: `give_back`, `is_past`, `works_on` (taken out of `ask`), first unit tests of the file.
- `crates/ide-host/src/factory/resources.rs`: `own_of_agents`, `is_helper`, `add_up`; `agents_cpu` / `agents_memory_gb`.
- `crates/ide-host/src/factory/gate.rs`: `PersonStart`, `person_start`, `start_now`, `may_build`.
- `crates/ide-host/src/factory/usage.rs`: a session whose seat says `committer` gets the role Committer although nobody of that name is in the team's list.
- `serving.rs`: no change was needed.

## Checklist
All lines and all named tests are written, with these limits:
- The tests of the line, the split and `give_back` are unit tests beside the code. `scenarios.rs` is not mine, so there is no scenario test there.
- `gate::start_now` and `person_start` with a running factory have no test of their own; the `Line` below them has. `person_start` without a factory has one.

## How it decides
- **Agents' share.** Counted: the agent's process, and children that are neither a shell or sandbox, nor a known build/test/server program, nor a bare runtime with no readable script. A child that is not counted takes its whole subtree with it. So an MCP server started with `uv`, `uvx`, `java` or a shell counts for the project, and on Windows (no command lines) `node.exe` does too. The numbers are `None` where no agent runs, and always `None` on the part `ide`, which is the IDE's as a whole.
- **`start_now`** works for every start in line with an `id`, agents' too (the picture shows it on both). `StartKind::Task` rows have `id: null`. It passes processor, memory and disk only; a start held by money or a decision is refused with the reason. Twice, or just after it went, is no error. An unknown or ended one is "not found".
- **Before the first look** at the machine the person's start is not kept waiting; agents' starts are, as before. Pausing the factory, or closing it, lets a waiting start of the person go (`None`).
- **`give_back`.** Who took it back is read from the last message about the grant, because `Grant` has no such field. Refused when the task is done or was done since; for access given by the Lead "until handoff" or "for this attempt", also when the task moved on or the member no longer works on it.

## For the integrator
1. `mod gate;` in `factory/mod.rs` (08) is private. 12 needs `gate::{person_start, PersonStart, Room}` from outside `factory`: make it `pub(crate) mod gate;`. If `Running` is then "more private than the item", keep `runner` private and mark `gate::{room, show, shell, start_now}` `pub(super)`.
2. `factory_start_now` (01) needs the `Running` of the window; `FactoryService::running` is private. Add in `factory/mod.rs` (08):
   ```rust
   pub async fn start_now(&self, host: &Host, window: &str, id: &str) -> IdeResult<()> {
       let paths = self.paths(host, window)?;
       let running = self.running(&paths.root).ok_or_else(|| IdeError::unavailable("This project has no factory"))?;
       gate::start_now(&running, id).await
   }
   ```
3. `engine.rs` has the `GiveBackAccess` arm already (01). The action lists in `engine/scenarios.rs` (near line 2784) need the variant if it is not there yet.
4. 12: check `cancel` once more after `person_start` returns; a start can get its room in the same moment.
5. 10/11: the Committer's tokens reach the task only when somebody hands them over: `ide_factory::usage::note` with a `SessionNote { role: Role::Committer, task: Some(id), .. }`, or a session with a seat `role: "committer"` read by `usage::Look::note`. No brief names who does it.
6. 27: IDE = part `ide` + `agents*` of the others. Each part is rounded to 0.01, so take project = total - IDE; do not add rounded parts.
7. `cargo fmt` will rewrap a few lines.

## New host sentences (22)
- `Your start of {config} waits in line. {why}`
- `Access to {target} given back.`
- `Only the person gives an access back.`
- `This access is open already.`
- `This access was not taken back.`
- `You did not take this access back. The member can ask for it again.`
- `This access would have ended by now. The member can ask for it again.`
- `It can't start now. {why}`
- `This start does not wait any more.`

No text fragment: this package adds no page text.

## Not checked
Compiling, all tests, and the split against a real agent with real MCP servers (macOS, Linux, Windows).

## Addition: the kind of wait as a typed fact
- Type `WaitingStartState` (new, `crates/ide-factory/src/model.rs`, assigned by the orchestrator), field `state` on `WaitingStart`, so the page reads `factory.usage.queue[].state`.
- Wire strings: `"held"` (default, also for older data), `"looking"`, `"unmeasured"`. In the bindings the field is expected to be optional (`state?: WaitingStartState`), like its neighbours with a serde default; missing means `"held"`.
- Set in `Line::place` (`looking`), `Line::let_in` (`held` / `unmeasured`), `Line::shown`, and `limits::line_up` for planned tasks. The host compares no wording: `limits::kind_of_wait` compares with what `unmeasured()` returns for the same state.
- `"held"` also covers money and an open decision; `reason` tells those apart.
- Tests: `a_waiting_start_says_what_kind_of_wait_it_is`, `a_planned_task_says_when_the_use_could_not_be_measured` (limits.rs), `a_start_in_line_says_whether_it_is_held_or_the_use_is_not_known` (line.rs). Not run.
- For 16: `board/notify.ts` can drop `NOT_LOOKED` (line 90) and the `includes("could not be measured")` test (line 98) for `first.state === "looking"` and `=== "unmeasured"`. Its test and sample entries need `state` where they show those two cases.
- For the integrator: run `pnpm gen:bindings` after this.

## Addition: saved uncommitted files (`<factory data>/recovered`)

All in `crates/ide-host/src/factory/resources.rs`. Nothing was compiled or run.

- **Left Alone** (preview and receipt of every full cleanup): `Saved uncommitted files`, total size, full path of the folder, only the person removes them. Young temporary copies have a line of their own, because they do go later.
- **Temporary copies** go once they were saved 14 days ago or more. The receipt has one line for all of them: how many and how much.
- **Everything else** stays, also when the marker is missing, unreadable or unknown. A name like `land-9` alone proves nothing.
- **The choice (d)** works in the host: `Wanted { task, old_saved }`. With `old_saved`, copies of 30 days or more go, one receipt line each. It is reached through 01's edits below and the page (27).
- A copy that is open, or in which a program runs, stays and says why. Folders that begin with a dot are skipped (being written, or moved aside).
- The age is that of the newest file directly in the saved folder (`about.json`, the marker, the patches). Changes a person makes later below `files/` do not count.
- A cleanup of one task does not touch or name any of this.
- **Known follow-up, not in this round:** a row of its own under What uses it (12's proposal in `12-run-host.md`). It needs a new `UsagePlace` value (01), `sizes` and `Sampler::look` (04) and the page (27). The Left Alone line shows size and path until then.
- `clean_up` takes `impl Into<Wanted>`, so the call in `runner.rs` stays valid as it is.

Tests: `saved_files_stay_and_only_old_temporary_copies_go`, `the_choice_removes_old_saved_files_and_nothing_else_that_was_saved`. They replace the test 12 wrote.

### For package 08: the marker (needed for (c))
Agreed with 08 through the coordinator. I read a file named `from` directly in the saved folder, holding one word: `land`, `try`, `check`, `pr`, `commit` or `setup` (space around it is ignored). Task worktrees and Undo the Start write any other word, for example `task`, or no file.
- Write it into the `.part` folder before the rename. The kind should come from the caller, not from the folder's name.
- Until it is written, every copy counts as the person's and nothing in `recovered` is removed.
- When `same_as_before` returns an older folder, write its `from` file again (or `about.json`). Otherwise the copy keeps the age of the first save, and a cleanup may take it soon after.
- Another name: change `CAME_FROM` and `TEMPORARY` at the top of `resources.rs`.

### For packages 01, 02 and 08: carrying the choice
Make these together, then run `pnpm gen:bindings`.
1. `ide-factory/src/model.rs`, `FactoryAction`: `CleanUp,` becomes
   ```rust
   CleanUp {
       /// Also the person's saved uncommitted files older than 30 days. Only the person may ask.
       #[serde(default)]
       old_saved: bool,
   },
   ```
   and `CleanupReceipt` gets
   ```rust
   /// In a preview: what the choice to remove old saved files would free; `None` when there are none.
   #[serde(default)]
   #[specta(type = Option<Num>)]
   old_saved_bytes: Option<f64>,
   ```
2. `ide-factory/src/state.rs`, `EffectKind`: `CleanUp { task: Option<u32>, #[serde(default)] old_saved: bool }`.
3. `A::CleanUp` becomes `A::CleanUp { .. }` in `engine.rs` (`apply`), `policy.rs` (two lists) and `engine/scenarios.rs`. `K::CleanUp { task }` in `engine.rs` becomes `K::CleanUp { task, .. }`. `engine/review.rs` and `engine/tests.rs` (the assertion) add `old_saved: false`.
4. `ide-factory/src/limits.rs` (mine): **on disk.** The action takes `old_saved` and refuses it from anyone but the person; the other cleanups pass `false`. Test: `only_the_person_chooses_to_remove_old_saved_files`.
5. `ide-host/src/factory/runner.rs`: `EffectKind::CleanUp { task, old_saved }`, and pass `resources::Wanted { task: *task, old_saved: *old_saved }` in place of `*task`.
6. `ide-host/src/factory/resources.rs` (mine): **on disk.** The preview fills `old_saved_bytes`; a receipt has `None`. Copies that are open or in use are not offered. The test of the choice checks this too.

**4 and 6 depend on 01's edits (1 to 3 and 5): `ide-factory` and `ide-host` do not compile before those are on disk.**

### For package 27: the choice in `CleanupDialog` (`src/features/factory/manage/Usage.tsx`)
Needs the fields above.
```tsx
const [oldSaved, setOldSaved] = useState(false);
const offered = preview?.oldSavedBytes ?? null;
const also = oldSaved && offered !== null;
const frees = (preview?.freedBytes ?? 0) + (also ? offered : 0);
const some = preview !== null && (preview.reclaimed.length > 0 || also);
```
- `clean` sends `change(also ? { type: "cleanUp", oldSaved: true } : { type: "cleanUp" })`. If the generated type requires `oldSaved`, send `{ type: "cleanUp", oldSaved: also }` and adapt `manage.test.tsx`.
- The button label uses `frees` in place of `preview.freedBytes`.
- The `Can go` list depends on `preview.reclaimed.length > 0`, not on `some`.
- After the Left alone list:
  ```tsx
  {offered !== null && (
    <Checkbox
      checked={oldSaved}
      onChange={setOldSaved}
      label={tx`Also remove saved uncommitted files older than 30 days (${bytes(offered)})`}
    />
  )}
  ```
- New text, en: `Also remove saved uncommitted files older than 30 days ({0})`; zh: `同时移除 30 天前保存的未提交文件（{0}）` (use the catalog's own form for the placeholder).
- Tests: off when the dialog opens; not shown without `oldSavedBytes`; when checked, the label counts it and the action has `oldSaved: true`; with nothing else to go, the button works only when it is checked.

### New host sentences (22)
- `Saved uncommitted files` · `They may be your work, so only you remove them: {folder}`
- `1 saved temporary copy` · `{n} saved temporary copies` · `Removed by a cleanup once older than 14 days: {folder}`
- `Mostly build and test output, saved more than 14 days ago`
- `Saved temporary copy {name}` (only when it could not go)
- `Saved uncommitted files {name}` · `You chose to remove what was saved more than 30 days ago`
- `Only the person removes saved uncommitted files.`
