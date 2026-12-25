# design2 welcome-host: reads of a project that is not open

**Nothing here has been compiled or run** (rule of this round). Rust only; no pictures of its own: it feeds `Main` and `WelcomeNeeds`.

## Not done, or different from the task
- **"Where you left off" cannot come from the host.** Open tabs are saved only in the webview's `localStorage` (`openidea.editorSession.v1:<root>`). Welcome names the files (`open`), the host returns those that still exist. No times are stored anywhere, so none are given.
- **No "many" for a huge repository.** Status is all or nothing: the exact total with the first 5 files, or `changes: null` with the reason `tooSlow` after 2 s.
- "Done since the person last had it open" is `doneSince`, from the record's "last looked" time. It is a count, not a list.
- `FactoryProject.root` still has symlinks resolved, so such a row may not match `RecentProject.path`.
- The reason `newer` (record from a newer OpenIDEA) has no test here: making one needs SQL in `ide-host`.

## What was built
- `project_front(path, request, open)` and `project_factory_act(path, act)`, new domain `front`. Shapes, limits and errors: `design2-welcome-contract.md`, "Answer from the backend".
- Each part has its own time limit and failure. Work past its limit is told to stop. A disk that never answers can hold at most 12 threads per project.
- **Nothing is changed by looking.** Git: restricted mode, no index write, no fetch. Factory: `Factory::look`, a read-only SQLite connection without lock, upgrade or checkpoint. SQLite may leave empty `-wal`/`-shm` files beside the record, as a running factory has.
- `Repo::last_commits`: the existing log sorts the whole history first, too slow for three rows.
- Answering works without a window: the factory is opened as `FactoryService::start` already does for active ones, needs the project's trust, and uses the same code as `factory_act` (its body is now `act`, called by both).
- Trust `outside_restricted` for both: Welcome has no project, and a window on an untrusted project must not reach the person's others.

## Before → after
Existing commands keep their behaviour. `factory_act` now finds the factory's folder once at the start instead of at each use.

## Files
- `crates/ide-host/src/ops/front.rs`, `ops/front/tests.rs` (new); `ops/mod.rs`; `ops/factory.rs` (`act` split from `factory_act`)
- `crates/ide-host/src/factory/mod.rs`: `main_checkout`, `glance`, `without_window`, test helper `testing::stored`
- `crates/ide-factory/src/store.rs`, `factory.rs`: `look`; `Store::open`'s format check moved to `is_record`
- `crates/ide-vcs/src/lib.rs`, `history.rs`: `last_commits`; `tests/integration/repo.rs`

## Tests added, none run
14 in `ops/front/tests.rs`: missing folder, no repository, no commits, 302 changes with the cap, project inside a repository, session files, cancel, time limit, thread limit, factory question, unreadable record, answering (untrusted, stale, needs words, done, twice), names of work, diff needs the window. 1 in `ide-vcs`. `ide-factory`: the format 1 test now also checks that `look` leaves the file byte for byte.

## Rust I am unsure of
1. `front.rs` `read`: closures bound with `let` (`files`, `changes`, `commits`) and passed to `within`, which wants `FnOnce(&CancellationToken)`; the parameter is annotated, but lifetimes may still need them inline.
2. `front.rs` `within`: `tokio::select!` with `biased` and a nested `match` as handler.
3. `front.rs` `READING`: `parking_lot::Mutex::new(BTreeMap::new())` in a `static`.
4. `front.rs` `name_of`: the closure `request` is called and also passed by value (needs `Copy`).
5. `front.rs` `project_front`: `#[default]` on `open`, on one line with the argument.
6. `history.rs` `last_commits`: `gix::revision::walk::Sorting`, `gix::traverse::commit::simple::CommitTimeOrder`, `gix::date::Time` (paths read in gix 0.90, not compiled); `id` moved in the struct after `short_id` borrowed it.
7. `store.rs` `look`: `store.conn.close()` moves out of `store` after `is_record`/`load` borrowed it. Also at run time: a read-only connection to a WAL database whose `-wal` is gone has to create it; the format 1 test covers that.
8. `factory/mod.rs` `glance`: generic `impl FnOnce(&State) -> R + Send` held across an `await`; the command's future must stay `Send`.
9. `front/tests.rs`: `async` closures that borrow `p`; `&dyn Fn(&mut TaskRecord)` from `&|t| …`; that `settle` leaves a hand-made waiting `Choice` alone.

## For a tester
1. Close a project with open tabs and changes; highlight it in Welcome: files, changes and commits show, and `git status` there is as before.
2. A project whose factory asks something: answer in Welcome, open the project: the answer is in the Lead's talk.
3. The same with an untrusted project: refused, with an offer to open it.
4. Delete the folder of a listed project; highlight a very large repository; highlight a project on an unplugged share.

## Facts for the docs
Welcome reads a highlighted project without opening it and changes nothing in it. An answer given there counts as one given in the project, and an unpaused team goes on at once without a window.

## For others
- **Welcome coder:** send `open`; show `problems`; use `question.inWindow`; the stale kind is `outOfSync`.

## For the integrator
`cargo fmt --all` (some signatures will be joined), `pnpm gen:bindings` (`src/bindings.ts`, `src-tauri/tests/commands.snap`), then the whole tests of `ide-factory`, `ide-vcs` and `ide-host`, since `factory_act` was split. Then `frontClient.ts` can use the generated types.
