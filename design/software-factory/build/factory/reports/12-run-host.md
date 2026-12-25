# 12 run-host

Nothing was built, tested or formatted. Everything below was only read through.

## Files changed (no new ones)

`crates/ide-core/src/event.rs`, `crates/ide-run/src/{lib,process}.rs`, `crates/ide-remote/src/target.rs`,
`crates/ide-host/src/ops/run.rs`, `crates/ide-host/src/checkout_ports.rs`, `crates/ide-host/src/mcp/run/{configs,exec}.rs`.

## Checklist: what is not complete inside my files

- **`BuildsChanged`** is declared here only; the build package sends it.
- **Before-launch tasks**: the window runs them before it calls `run_start`. The host refuses `tool`, `buildArtifacts` and
  `tomcatBuild` for a worktree, but by then the window may have run them. See request 3.
- **Ports**: an ASP.NET Core app is moved with `-- --urls` when a launch profile names its address. An app that does not pass
  its arguments to the builder ignores that. Vite in a script with several commands (`a && vite`) and .NET or Vite inside an
  agent tab's shell line are not moved. On Windows only declared ports are known.
- **SSH and container targets** keep the project's place, declare no port and do not stand in the line.

## Requests to others (needed to compile: 1 and "For package 13"; 2 for the frontend and the snapshot)

1. `crates/ide-host/src/factory/mod.rs:18` (package 08): `pub(crate) mod gate;`.
2. Integrator: `pnpm gen:bindings`, then `null` as second argument of `runStart` in `src/platform/dotnet.ts:109`,
   `src/features/python-console/store.ts:186`, `src/features/django/manage.ts:122`. `src-tauri/tests/commands.snap` gets
   `run_hand_back`, `run_place_list`, `run_take_over`.
3. Package 37 (`src/features/run/store.ts`): pass `place`; for a worktree refuse `tool`, `buildArtifacts` and `tomcatBuild`
   before running any task, and pass the place on to `run` and `build` tasks (`build_run` has a `place`). Otherwise a `build`
   task builds the project. `McpUiRequest::RunConfiguration` has a new optional `place`: compare configuration **and** root
   when it looks for the run to replace. Its configuration is moved already, so send it back **without** `place`; the host
   knows the starter's.

## Package 13 (build host)

Its request 2 is done: both ends of `agent_exec` go through `super::build::follow`. Its uses of `RunOwner`,
`RunOwner::person`, `IdeEvent::BuildsChanged { root }`, `starter_of(call, None).await.owner` and
`worktree_of(root, dir)` match my signatures; no difference found by reading.

## What the integrator must know

- `RunInfo.root` is always set for real runs, in the IPC spelling. A run the person took over is
  `{ kind: you, name: "", role, task, startedBy, taken: true }`; hand back restores the owner stored at the start.
- When the person reruns an agent's tab or configuration, the new run is the person's and can not be handed back.
- A start that waits longer than 150 ms is in `run_place_list` with an id of its own. `run_stop` on that id, or
  `cancel_request`, gives it up. After `person_start` returns, `cancel` is checked once more and the room is given back.
- `into_worktree` now also moves the command, arguments, variables and files; `mcp/run/test_runs.rs` uses it too. Tests that
  expect only a changed `cwd` need the new paths. Agent results may have the new key `stoppedByUser`, and the description of
  `execute_run_configuration` grew by one clause (snapshots).
- In a worktree window, Vite now gets `--port` instead of `PORT`.
- `cargo fmt --all` will rewrap some lines.

## New host sentences

- The person took this run over. Leave it alone, and use the one that runs.
- The run has ended
- No agent started this run
- {name} does not work on this any more
- The folder {place} does not exist
- {place} is not a worktree of this project
- '{name}' can not run in {folder}: its classes are built for the project. Run it there through Maven or Gradle.
- '{name}' can not run in {folder}: an external tool runs before it, and that works only in the project.
- '{name}' can not run in {folder}: a build of artifacts runs before it, and that works only in the project.

## Tests written, not run

- `ops/run.rs`: one configuration in the project and two worktrees (stop one, two stay; `RunsChanged`); twice in one root and
  unchanged without a place; stop and start of a taken-over run refused, allowed after hand back; worktree refusals; a waiting
  start listed and given up; cancelled while waiting; reading `lsof`.
- `checkout_ports.rs`: .NET and Vite. `exec.rs`: moving a configuration; the Python interpreter.
- No test covers: hand back with a real member or session, `person_start` with a running factory, a real dev server's port, SSH runs. In the first test the project's own run declares no port, so it
  checks two ports, not three.

## Added later: files the orchestrator assigned to me

- `crates/ide-host/src/mcp/run/agent_tools.rs`: `stop_run` (by name and by `runId`, also with `force`), Ctrl+C, and
  `run_command` in the same tab refuse a taken-over run with the sentence above. **Ctrl+D is refused too**, because the end of
  its input ends many commands; plain text still goes in. `run_command` without `workingDirectory` starts in the agent's
  worktree, and the parameter's description says so. `stop_run` with `runId` answers `stoppedByUser` when the person had
  stopped the run. A relative `workingDirectory` still starts at the project's root, as before.
- Tests there, not run: a taken-over tab against all of these tools, then hand back and stop; the same for a configuration by
  `runId`; the default folder of `run_command`.
- `crates/ide-host/src/rpc.rs`: `client_accepts` takes `RunsChanged` and `BuildsChanged`.
- `place` (`None`) at the 32 other `run_start` calls: `ops/run/commands.rs` (2), `mcp/run/git_guard.rs` (1),
  `tests/docker_run_targets.rs` (4), and in `tests/integration/`: `docker_run_targets_real.rs` (1),
  `container_python_real.rs` (1), `android_problems.rs` (1), `mcp.rs` (3), `plugin_workbench.rs` (19).
  Tests that call `run_start` over JSON need nothing: a missing `place` is null.
- `src-tauri/src/commands/profiler.rs`: the four new `RunInfo` fields, `None`.

## The `recovered/` folder of package 08

No code of mine changed for this. My files report no disk use and have no cleanup. The only files they delete are single
output files of runs. `resources::clean_up`, which 08's report gives to 12, is in package 04's `resources.rs`, and so are the
disk numbers.

Read, not run: no cleanup reaches `recovered/` today. `resources::plan` takes only `builds/v<n>`, folders in `caches/`,
worktrees below the worktrees folder with their build output, and files in `transcripts/`. `undo_start::clear_data` removes
folders and files by name, and `recovered` is not one. Its size **is** counted already: in the disk total and in the row
OpenIDEA, because it lies in the factory's private folder. It is only not named.

## For package 04

`crates/ide-host/src/factory/resources.rs`. This alone names the folder with its size and path, in Clean Up… and in every full
cleanup's receipt, under Left alone. The page needs no change for it.

1. In `plan`, the last block becomes:
   ```rust
       if only.is_none() {
           plan.items.extend(old_transcripts(places));
           plan.left.extend(recovered(places));
       }
   ```
2. After `old_transcripts`:
   ```rust
   /// What was saved before a checkout went may be a person's work: it is named and never removed.
   fn recovered(places: &Places) -> Option<CleanupLine> {
       let path = places.data.join(super::saved::FOLDER);
       std::fs::read_dir(&path).ok()?.next()?.ok()?;
       let why = format!("They may be your work, so only you remove them: {}", path.display());
       Some(line("Saved uncommitted files", why, size_of(&path)))
   }
   ```
3. The test, after `caches_wait_for_running_work_and_transcripts_are_only_packed`:
   ```rust
       #[test]
       fn what_was_saved_before_a_checkout_went_is_named_and_never_removed() {
           let (p, places, path) = finished();
           let folder = places.data.join(super::super::saved::FOLDER);
           // Named like everything a cleanup takes elsewhere, and old.
           let files = ["files/a.txt", "files/node_modules/x/i.js", "caches/npm/x", "builds/v1/app", "transcripts/old.jsonl"];
           let files = files.map(|file| folder.join("CRT-733").join(file));
           let long_ago = SystemTime::now() - OLD_TRANSCRIPT - Duration::from_secs(60);
           for file in &files {
               std::fs::create_dir_all(file.parent().unwrap()).unwrap();
               std::fs::write(file, "mine\n").unwrap();
               std::fs::File::options().write(true).open(file).unwrap().set_modified(long_ago).unwrap();
           }
           let cache = places.data.join(CACHES).join("npm");
           std::fs::create_dir_all(&cache).unwrap();

           let names_it = |receipt: &CleanupReceipt| {
               let shown = folder.display().to_string();
               receipt.left_alone.iter().any(|l| l.why.contains(&shown) && l.bytes.is_some_and(|b| b > 0.0))
           };
           assert!(names_it(&cleanup_preview(&places, &p.state, None, &[]).unwrap()));
           assert!(!names_it(&cleanup_preview(&places, &p.state, Some(1), &[]).unwrap()), "not a part of the task");
           let done = clean(&places, &p.state, None, &[], "e1").unwrap();
           assert!(names_it(&done), "{done:?}");
           assert!(!path.exists() && !cache.exists(), "the cleanup did its work");
           for file in &files {
               assert_eq!(std::fs::read_to_string(file).unwrap(), "mine\n", "{}", file.display());
           }
       }
   ```
   `undo_start/tests.rs` checks already that saved files are there after an undo.

New host sentences: `Saved uncommitted files` · `They may be your work, so only you remove them: {folder}`

**A row of its own under What uses it** is more than 04: it needs a new value `Recovered` in `UsagePlace`
(`ide-factory/src/model.rs`, 01) and the page (27).
- 04, `sizes`: put `data.join(super::saved::FOLDER)` at the end of `all`, and store its size under
  `places.data.join(super::saved::FOLDER)`. Today every index past `folders` is stored as `places.data`, so that line must tell
  the two apart. The row OpenIDEA then no longer includes it, and the total stays the same.
- 04, `Sampler::look`: when that size is known, push `part(UsagePlace::Recovered, <the path>, size)` **after** the folders,
  because `add_up` finds the parts by their index.
- 27, `limits.ts` `partsShown`: add `...of("recovered")` at the end of `shown`; `PartName.tsx`: a name and words for it, with
  the path in the tooltip. `splitOf` then counts it for the project.

## JVM applications in a worktree (from package 37's second round, 6)

Changed: `crates/ide-host/src/ops/java.rs` (in no package's list, so I made the change), `ops/run.rs`, `mcp/run/configs.rs`.
**It does not compile without the part under "For package 13".**

- Run of Application, Spring Boot and the JUnit runner: a module in a worktree is built in that worktree, with the worktree's
  build model and cache. The Java language server is not asked, because it knows only the project's classes.
- It works for Maven modules, and for Gradle modules with "Build and run using: OpenIDEA". Refused with a reason: every other
  module (plain Java folders, Gradle's own build, Gradle modules with Kotlin, Groovy or Scala sources, Gradle modules our Java
  build gives back), a module that is missing there, a build that can not start, a class path Maven does not tell.
- Second guard, in `run_start`: a JVM whose class path or module path names a folder in the project, or anything in the
  project's build cache, is refused. Jars in the project are allowed, because only configured libraries name them.
- An agent's Application and Spring Boot runs take the same way. If the agent's folder is no worktree of the project, they are refused as before.
- Tomcat has a sentence of its own. Java Debug is refused by the window (37), not by the host.

Differences from 37's proposal: the refusals above, no Gradle build before one of them, "no build before launch" uses the
worktree's last build, and the guard also covers folders like `target/classes`, not only the build cache.

Without a factory one case changes: a Java module linked from another worktree of the same repository, outside a workspace,
is now built without the language server.

Tests, not run, in `ops/run.rs`: `a_java_application_in_a_worktree_runs_the_worktrees_classes` (a copy of `fixtures/java-app`
in both checkouts, one string changed in the worktree; needs `mvn` and `JAVA_HOME`, **else it skips itself**, so check that it
really ran), `a_java_module_whose_class_path_a_worktree_can_not_tell_is_refused`, and new cases in
`a_worktree_refuses_what_would_run_the_projects_code`. No test covers the agent's way through `resolve_jvm_application`,
Gradle, or JUnit in a worktree.

## For package 13

`crates/ide-host/src/ops/build.rs`, beside `build_order` (checked against `record::cache_of` and `workspace::Scope`):
```rust
/// What builds in the worktree `root` of `project`.
pub(super) fn worktree_scope(host: &Host, project: &Project, root: PathBuf) -> workspace::Scope {
    workspace::Scope { cache: record::cache_of(host, &root), settings: project.settings.effective(), root }
}
```
Also seen, by reading: `build_order` in a worktree uses the project's settings. If Project Structure has an **absolute**
compiler output inside the project, a plain Java build of a worktree would write there. Runs are not affected; they refuse
such modules.

## For package 22

In `hostSentences.ts` already: the Tomcat sentence and "its classes are built for the project". New, all with the same frame
`This module can not run in {folder}: {why}. Run it in the project, or open that folder as a project.`, where `{why}` is:
- only Maven modules, and Gradle modules that OpenIDEA builds itself, run in a worktree
- {file} does not exist there
- it could not be built there ({why})
- Maven did not tell its class path ({why})

## Could not be checked

Whether it compiles, clippy, and everything that needs a process: real ports, `dotnet run -- --urls`, `npm run dev -- --port`.
