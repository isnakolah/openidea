# 13 build-host

## Files
- New: `crates/ide-host/src/ops/build/record.rs` (types of C11, the record, changes since, tests)
- Changed: `crates/ide-host/src/ops/build.rs` (`build_run` with `place`, `build_marks`, `files_changed`, `build_order`, `build_dotnet_command` counts as a build, `domain!` entry)
- Changed: `crates/ide-host/src/mcp/run/build.rs` (`build_project` builds the caller's worktree, `follow` for routed commands, tests)

## Checklist
- Done in my files: `place`; one mark per folder in memory and in `<data_dir>/builds/<project key>.json`; who built; `build_project` in the caller's worktree; `share`; `problems`; the look at worktrees; the record after a restart.
- `BuildsChanged` as soon as a file of the open project changes: done, the watcher in `project.rs` calls `files_changed`.
- The mark of a routed build command of an agent: done, package 12 put the `exec.rs` hook in.

## The integrator must do
1. `src/features/build/store.ts:129` (assigned to package 39's coder; check that it is in): `commands.buildRun(kind, file, cmake, place, request, clear, channel)`.
2. `pnpm gen:bindings`.

Order: after package 12. I use its `RunOwner`, `IdeEvent::BuildsChanged`, `ops::run::starter_of` and `ops::run::worktree_of`, all in the tree when I finished.

## Decisions other packages should know
- `problems` holds errors only, never warnings: `BuildProblem` has no severity, so "2 errors" = `problems.length + more`. A failed build may have none (a routed command, or a tool that printed nothing readable).
- `line` and `column` are 0-based: show `line + 1`.
- `build_marks` always has the project's own folder (`known: false` when never built). A worktree that was never built is not in the list; no entry means the same as `known: false`.
- A build of one module (`file`, `filesToRebuild`, one .NET project below the root) decides the mark only when it fails. When it passes or is stopped, the earlier mark stands again.
- A second build of the same folder waits, as before, and says "Waiting for the running build of this project". It is not refused. A routed command keeps nobody waiting; if the IDE starts a build meanwhile, that build owns the mark.
- `.NET › Build` counts as a build; clean, restore, format, publish, EF and T4 do not.
- `share` sends no event of its own (the brief names three moments). A window that did not start the build sees the share it had when it last asked.
- A build in a worktree uses the project's settings and the cache that a window on that worktree would use.
- An agent's build in its worktree no longer puts diagnostics into the person's window.
- `build_once` also builds the caller's worktree for the before-launch task "Build Project" of `execute_run_configuration`, whose run is there too.
- After a restart, a build that was running is `Stopped` without `endedMs`, so `changedSince` stays empty.
- The record is found through a static list per host, because `Host` is not my file. A field on `Host` would be cleaner.
- Missing fields in the stored file are filled in by `BuildMark::read`, not by `#[serde(default)]`: that would make every field optional in the bindings, against C11.

## Host sentences
- `<folder> is not a worktree of this project` (same shape as package 12's)
- `Waiting for the running build of this project` (existed already)

## Not checked
Nothing was compiled, formatted or run. Look first at:
- The new tests build a small Cargo project and need `cargo` and `git`; no network.
- No test covers a real factory member as the owner; that path is package 12's `starter_of`.
- No test follows a real routed run to its exit code. The tests cover the exit codes, and a run that is gone.
- Maven's "up to date" answer against a changed file has no test.
- On Windows a stopped configuration may report exit code 1 and then shows as failed.

## Added later, assigned by the orchestrator
- `crates/ide-host/src/project.rs`: the project watcher calls `crate::ops::build::files_changed` after `record_external_changes`. Nothing else in the file changed.
- `crates/ide-host/tests/integration/java_build.rs` (two calls) and `android_problems.rs` (two calls): `None` for `place` in `build_run`.
- Not compiled or run either.

## Added for package 12: `worktree_scope`
- `ops/build.rs`: `pub(super) fn worktree_scope(host, project, root) -> workspace::Scope`, with the signature 12 asked for. `build_order` uses it too.
- One difference from 12's text: it also changes the output folders in the settings (compiler output, module outputs, artifact outputs). A folder in the project becomes the same folder in the worktree. A folder outside both becomes the worktree's default `out`.
- A plain Java build whose output folder leads out of the worktree through a link is refused.
- New host sentence: `The output folder {folder} leads out of the worktree. Nothing was built.`
- Tests, not run: `worktree_output_tests` in `ops/build.rs`. The one with a real build compares the project's output and cache before and after a build and a rebuild of the worktree. It needs a JDK and **skips itself without one**, so check that it really ran.
- Not covered: a CMake profile with an absolute build folder, and folders named in the free text of the additional javac options. Both are used as they are, also in a worktree.
