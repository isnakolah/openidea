# 37 run-widget

Nothing was run: no type check, test, formatter, lint, knip or browser. Everything was only read again.

## Files
- Changed: `src/features/run/{RunWidget.tsx, RunWidget.test.tsx, RunControl.module.css, RunMark.tsx, RunningItem.tsx, top.ts, processes.ts, index.ts, store.ts, beforeLaunch.ts, beforeLaunch.test.ts, buildTask.ts}`, `src/workbench/{flutterDevices.ts, backgroundWork.ts}`, `src/features/factory/board/{browserRun.ts, browserModel.ts, browserModel.test.ts}`, `e2e/runControl.spec.ts`.
- New: `src/features/run/{places.ts, places.test.ts, RunLead.tsx}`, `src/features/factory/sample/scenes/run.ts` (13 scenes), `e2e/runPlaces.spec.ts`.
- Second round: changed `src/features/mcp/{requests.ts, requests.test.tsx}`, `src/features/run/{webApp.ts, webApp.test.ts}` and the test files under 3; new `src/features/run/agentPlace.test.ts`, `src/workbench/{backgroundWork,flutterEmulator}.test.ts`.
- Third round: changed `src/platform/dotnet.ts`, `src/features/python-console/store.ts`, `src/features/django/manage.ts`, `src/features/debugger/{java.ts, actions.ts}`, `src/features/debugger/__tests__/java.test.ts`, `crates/ide-dap/src/{lib.rs, session.rs, tests.rs}`; new `crates/ide-dap/src/place.rs`. No brief lists the debugger files or `ide-dap`; 16 had changed notice levels in `actions.ts`.
- `buildTask.ts` was handed over by 39; `RunLead.tsx` was asked for by 36.
- Text: `37.en.json`, `37.zh.json` (32 keys, some also in 22 and 38 with the same words). `run.inPlace` is a message key for `t()`: the shape "{} in {}" is taken by "{route} in {took}", whose Chinese is about time. No renames or removals.

## Not done, or different
- Refused in a worktree, before any task runs: Tomcat, Debug of Java with java-debug, and the before-launch kinds `tool`, `buildArtifacts` and `tomcatBuild`. JVM applications run there once package 12's change below is in. See "Second round", 6.
- Debug in a worktree: the window moves the paths itself (`inPlace`) and marks the configuration with the parameter `run.place`, because the debugger takes no place.
- Commit checks stay in the project.
- "Build Before Every Run" applies to `cargo run/test`, `go run/test`, `dotnet run` and `dotnet test` without a before-launch list. A build that passed with nothing changed since is not repeated.
- Stopping an agent's run is said in a notice, without Undo.
- "Debugger is not available" and "… did not connect" have tests.
- `backgroundWork.ts` now carries port, start and owner; it has a test, but the title bar does not show them yet.

## Changed on purpose, also without a factory
- The device choosers and `+N` stand before the run control as title item `run.lead`; Build is not in Run's group (36 and 39). The group keeps today's 300 px without a factory.
- A start that ends with "cancelled" without a Stop in this window ends its tab as stopped. Before, the tab stayed "starting".

## Requests addressed to 37
| From | Request | |
| --- | --- | --- |
| 12 | pass `place` to `runStart`, refuse three kinds first, pass the place to `run` and `build` tasks | done, tested |
| 12 | `RunConfiguration` with `place`: compare root too, send back without place | done, tested (second round, 1) |
| 12 | `RunsChanged`, `run_place_list`, a start that waits | done, tested. Take over and hand back are called by 38's `owner.ts`; the change of owner is tested here |
| 16 | two notices become `info` | done |
| 27 | notice key `run.notStarted:${name}` | done, tested |
| 36 | `run.lead`, no items of group `run`, `data-run-*` kept, scenes with branches and Git | done |
| 38 | `root`, `owner`, `port`; owner on `runsChanged`; `stop()` gives a waiting start up; `putOnTop` for another place; no second "past the memory limit"; four scenes | done |
| 39 | `run.buildBeforeRun`, `{ place }` for builds, `buildTask.ts`, group `run`, build marks in the scenes | done |

## For the integrator
- Regenerate `src/bindings.ts` first, merge the texts, then format.
- `runStart` is now `(config, place, channel, request)`. Every caller in `src/` passes it so (list under "Third round"). They do not match the old `src/bindings.ts`, so regenerate first.
- `crates/ide-dap` changed (third round): run its whole test suite. No type of the bindings changed there.
- Expected changes in my tests: `browserModel.test.ts` lost the test of `inWorktree`, which is gone: the host moves the configuration (tested in 12). In `RunWidget.test.tsx` the chooser test renders `RunningItem` beside the widget.
- `src/features/run/store.ts` is the riskiest file: `showPlace`, `reattachRuns` and the check for a running instance.

## For other packages
- 18: call `registerTaskPlaceItems()` (38's request; Start Now depends on it).

## Host sentences
One new, for Tomcat (below, "For package 12").

## Not checked
Types, tests, format, knip; the pictures against a running app in both themes and at 1440, 1100, 900, 860 and 480 px; motion; a real host with a run that waits, is taken over or was started by the previous version; debugging in a worktree with each debugger (third round, 2).

# Second round: the seven open points

Again nothing was run.

**1. Place of an agent's run.** `mcp/requests.ts` passes `place: request.place ?? null`; `requests.test.tsx` checks both. New `src/features/run/agentPlace.test.ts` runs the real action `run.mcpStart`: an agent's run in a worktree leaves the project's run of the same configuration alone, one in the same place still replaces it, and the configuration goes back to the host without a place.

**2. `webApp.ts` goes by configuration and place.** A worktree's run never takes the project's declared or remembered address: it is probed at the port the host gave it (`port`, with the declared scheme and path), or at the address it printed. Its address is not remembered for the project, it does not make the project's configuration "running" in the browser's list, and "Run and Open" and "Start Without Opening" stay with the project's run. Callers changed: `RunWidget.tsx`, `processes.ts`. Tests in both directions in `webApp.test.ts`, one in `RunWidget.test.tsx`. Also fixed: `run.startInBackground` with `watch` stopped the runs of all worktrees; it now stops the project's only.

**3. Shifted `runStart` calls: done.** `src/features/run/{testStderr, flutterHotReload, terminal, executors, resolveCancellation, javaModule, remote}.test.*`, `src/features/python-console/store.test.ts`, `src/features/django/load.test.ts`, `src/platform/{dotnetProcess, dotnetWorkspace}.test.ts`. Expectations are the same apart from the added `null`. The other files that fake `runStart` read only the configuration. The host signature is `run_start(config, place, on_output, request)`; `src/bindings.ts` still has the old one. The production callers were changed in the third round.

**4. Tests.** New: `src/workbench/flutterEmulator.test.ts` ("did not connect", connects, replaced), `src/workbench/backgroundWork.test.ts` (with and without a factory, older host), `agentPlace.test.ts`.

**5. Test counts.** Order Tests in the scenes has 14 of 61 tests done (`fillSampleTests` in `store.ts`, development only). For 38: the canvas writes "14 of 61", `PlacedRuns.tsx` `Tests` writes `14 / 61`. My browser test accepts both.

**6. JVM applications and Tomcat in a worktree.**

| | Why it could not | Now |
| --- | --- | --- |
| Run of Application, Spring Boot, JUnit runner | `resolve_launch` resolves the module, build model, outputs and cache from the project's root, then asks the Java language server, which has imported only the project | Closed, with the host change below. The window sends the module of the worktree. "Build and run using: Gradle" needs no host change: it runs the worktree's own Gradle build |
| Debug with java-debug | java-debug runs inside that language server. It starts an application with what it knows of the project | Refused: "'Orders API' can not be debugged in CRT-733: the Java debugger knows only the files of the project. Run it there, or open that folder as a project." Kotlin's debugger and java-analyzer get root and class path from us, so they are not refused |
| Tomcat | Artifacts, build and deployed files come from the project's root; one running server per configuration; fixed ports | Refused: "'Orders API' can not run in CRT-733: Tomcat deploys only what the project builds. Run it in the project, or open that folder as a project." |

What the rest would take:
- **Java Debug**: a second Java language server for the worktree (memory, and an import on first use), or java-analyzer's debugger for worktrees even where the other server serves the project. Importing the worktree into the same server is risky: the same project names twice.
- **Tomcat**: a `place` on `run_tomcat_build` and the artifact list; `worktree_scope` for model and cache; `tomcat::prepare` with the worktree's root and cache; "already running" by configuration and root; HTTP, HTTPS and AJP ports per worktree in `checkout_ports`; the Tomcat panel by place.
- Debug of a Maven or Gradle task in a worktree: solved in the third round.
- A Java configuration of a module that also has Kotlin sources is refused for Debug, though Kotlin's debugger might do it.

**7. Projects without a factory.** The canvas has one such picture, `SetupFind`. It shows Build in a group of its own, nothing running, and a Run group about 253 px wide that fits its name. So it confirms neither change, and both are back to today's behaviour:
- What an agent starts comes to the top and flashes again; only with a factory it stays beside the control (`top.ts`, new test in `RunWidget.test.tsx`).
- The group is 300 px again, and `e2e/runControl.spec.ts` is back to what it was. Build beside it is what the canvas shows, so where Build is shown the title bar needs about 50 px more than today.

# Third round: two closers

Again nothing was run or compiled.

**1. Callers of `runStart`.** `null` added as second argument in `src/platform/dotnet.ts`, `src/features/python-console/store.ts` and `src/features/django/manage.ts`. Searched `src/` again; checked:
- Production, all four: those three and `src/features/run/store.ts` (passes the place).
- Tests that read the channel or request by position, all with the new order: `src/features/run/{executors, testStderr, flutterHotReload, terminal, remote, resolveCancellation, places, agentPlace, javaModule}.test.*`, `src/features/python-console/store.test.ts`, `src/features/django/load.test.ts`, `src/platform/{dotnetProcess, dotnetWorkspace}.test.ts`.
- Tests that read only the configuration or nothing: `src/features/run/{autoRerun, clearConsole, devicePrepare, executorStop, mavenProfiles, runTabReuse, session, tomcatSession, updateSnapshots, watchRun}.test.*`, `src/features/dotnet/edit.untrusted.test.ts`, `src/workbench/buildToolRecovery.test.ts`.
- `e2e/` fakes `run_start` by argument name, so the order does not matter there.

**2. A debug session of a worktree opens the worktree's file.**

Found: the window opens the path of the stack frame as it is (`openFrameSource` in `debugger/state.ts`). The path comes from the debugger through `Session::client_path` in `crates/ide-dap`, the one place where it can be changed. java-debug runs inside the project's language server, so it names the project's file. Only a stop at a breakpoint showed the file of that breakpoint. Two more faults were there: the session also got the breakpoints of the project's copy (Java finds them by class name), and `projectName` was guessed from the worktree's folder, which breaks Evaluate.

Changed:
- `debugger/java.ts`: a session whose configuration has `run.place` tells the host `__openideaPlace` (since the fourth round from `sourcePlace.ts`); the host takes it out before the debugger sees it. The language server is asked about the project's module. The same for Kotlin, java-analyzer and Remote JVM Debug.
- `ide-dap/place.rs`: a file of the project becomes the worktree's copy when that exists, else the project's file stays. Breakpoints of the project and of other worktrees are not sent.
- Reload Changed Classes is off for java-debug in a worktree: it would load the project's classes into the worktree's program.
- Without a factory nothing is sent and the session behaves as before.

Tests: `place.rs` (3), `tests.rs` `a_worktrees_session_stops_in_its_own_files_and_leaves_the_projects_breakpoints`, `java.test.ts` "in a worktree" (3). `place.rs` has 5 since the fourth round.

To check in the running app, with Maven and with Gradle: a breakpoint in the worktree's file is hit (I expect java-debug to read that file itself, but have only read about it, not tried it); a step into another class and a click on a lower frame open the worktree's files; Evaluate works. Evaluate and conditions use the project's version of the classes, so a member that exists only in the worktree may be unknown.

Left as it is:
- Breakpoints of worktrees in a session of the project: closed in the fourth round.
- Debug of a Java application with java-debug stays refused in a worktree. With this mapping it may be possible; try the Maven case first.

# Fourth round: each session gets the breakpoints of its own copy

Again nothing was run or compiled.

Files: new `src/features/debugger/sourcePlace.ts` and `__tests__/sourcePlace.test.ts`; changed `src/features/debugger/{state.ts, java.ts}`, `__tests__/{java, startupBreakpoints}.test.ts`, `crates/ide-dap/src/{place.rs, session.rs, tests.rs}`, `crates/ide-core/src/project_roots.rs` (`worktree_common_dir` is now `pub`).

- With a factory, a session of the project gets no breakpoints of its worktrees, and a session of a worktree only those of that worktree. A breakpoint in a file of no copy (a library, another repository) goes to both, as before.
- For the debuggers that find a breakpoint by class or module: java-debug, java-analyzer, Kotlin's two and ElixirLS. The others were taken to go by path and are unchanged. I did not check how netcoredbg treats a path it does not know; if it falls back to the file name, add it to `BY_NAME` in `sourcePlace.ts`.
- The host asks Git's own files which copy a file is in, each time breakpoints are sent. So a worktree that a task makes while a session runs is known too, and the window no longer sends a list of worktrees.
- `startSession` adds the marker in one place, for every way to start. The launch kept for Rerun stays as it was.
- Not marked: a process chosen in Attach to Process without a configuration. Nobody knows which copy it runs, so it still gets all breakpoints.
- Method, field and exception breakpoints have no copy: they name a class and go to every session, as before.
- Breakpoints view: unchanged, still lists all. It already shows each one's folder, from the project's root or in full for a worktree outside it. The canvas has only the button that opens it.
- Run to Cursor in another copy's file still sets its one temporary line.

Tests: `place.rs` (each copy takes only its own; a worktree that comes later; another repository; without Git), `tests.rs` `a_projects_session_gets_no_breakpoints_of_its_worktrees` (full session), `sourcePlace.test.ts`, one in `startupBreakpoints.test.ts`.

For the integrator: run the suites of `ide-dap` and `ide-core`.

## For package 12 (13 owns `build.rs`)

Until this is in, the host refuses a JVM application in a worktree with its old sentence; nothing wrong runs. Not compiled.

`crates/ide-host/src/ops/build.rs`, beside `build_order`:
```rust
/// What builds in the worktree `root` of `project`.
pub(super) fn worktree_scope(host: &Host, project: &Project, root: PathBuf) -> workspace::Scope {
    workspace::Scope { cache: record::cache_of(host, &root), settings: project.settings.effective(), root }
}
```

`crates/ide-host/src/ops/java.rs`: import `worktree_scope` from `super::build`, and add
```rust
/// The module of a launch, what builds it, and whether that is a worktree of the project, which no
/// language server of the window has imported.
async fn launch_scope(
    host: &Host,
    project: &std::sync::Arc<crate::Project>,
    module: PathBuf,
) -> IdeResult<(PathBuf, workspace::Scope, bool)> {
    let (own, path) = (project.clone(), module.clone());
    let (scope, worktree) = super::blocking(move || {
        let scope = workspace::scope_for(&own, &path)?;
        // A member of the workspace may be a worktree as well; the window has imported that one.
        let worktree = if scope.root == own.root { super::run::worktree_of(&own.root, &path) } else { None };
        Ok((scope, worktree))
    })
    .await?;
    Ok(match worktree {
        Some(root) => (ide_core::canonicalize(&module).unwrap_or(module), worktree_scope(host, project, root), true),
        None => (module, scope, false),
    })
}
```
- `resolve_launch`: replace `let scope = std::sync::Arc::new({ … });` with
```rust
    let (module, scope, worktree) = launch_scope(host, &project, module).await?;
    let scope = std::sync::Arc::new(scope);
```
  and the condition after it with `if worktree || !project.lsp.java_served_by_jdtls(&module) {`.
- `resolve_launch_without_jdtls`: new last parameter `ask_server: bool`; pass `!worktree` in the first call and `true` in the one for a Maven aggregator; then
```rust
    let from_server = if aggregator || !ask_server { None } else { project.lsp.java_server_classpath(&module, test, cancel).await? };
```
- `java_junit_runner`: before `spawn_blocking` add `let (module, scope, _) = launch_scope(host, &project, module).await?;` and drop `let scope = workspace::scope_for(&project, &module)?;` inside it.

`crates/ide-host/src/ops/run.rs`: `built_for_the_project` becomes private, and `check_place` starts with
```rust
/// `built`: where the IDE keeps the classes it built for the project.
fn check_place(config: &RunConfig, place: &Path, built: &Path, person: bool) -> IdeResult<()> {
    if config.kind == "tomcat" {
        return Err(IdeError::invalid(format!(
            "'{}' can not run in {}: Tomcat deploys only what the project builds. Run it in the project, or open that folder as a project.",
            config.name,
            place_name(place)
        )));
    }
    let built = [built.to_string_lossy().into_owned(), to_ipc(built)];
    if config.args.iter().any(|arg| built.iter().any(|dir| arg.contains(dir.as_str()))) {
        return Err(IdeError::invalid(built_for_the_project(&config.name, place)));
    }
```
  in place of the `java` / `jvm` lines; the call is `check_place(&config, place, &project.build_cache_dir(), origin.starter.is_none())?`.

  Test `a_worktree_refuses_what_would_run_the_projects_code`: the first case becomes
```rust
        let mut java = api();
        java.kind = "application".into();
        java.args.push(orders.host.project("main").unwrap().build_cache_dir().join("classes").to_string_lossy().into_owned());
        let refused = orders.run(java, place).await.unwrap_err().message;
        assert!(refused.starts_with("'Orders API' can not run in CRT-733: its classes"), "{refused}");
        let mut tomcat = api();
        tomcat.kind = "tomcat".into();
        let refused = orders.run(tomcat, place).await.unwrap_err().message;
        assert!(refused.starts_with("'Orders API' can not run in CRT-733: Tomcat deploys"), "{refused}");
```

`crates/ide-host/src/mcp/run/configs.rs`, `resolve_jvm_application`: replace the refusal with `let worktree = super::exec::caller_worktree(call);`, and after `let module = match … ;` add
```rust
    // The class is looked up in the project; an agent's worktree is built where it is.
    let module = match &worktree {
        Some(root) => ide_core::ipc_path::to_ipc(&root.join(&module)),
        None => module,
    };
```

To check with a real Maven project: Run in a worktree uses that worktree's classes, and Run in the project still goes through the language server. One case changes without a factory: a Java module that is linked from another worktree of the same repository, outside a workspace, is now built without the language server.

## For package 22
Add to `src/features/factory/shared/hostSentences.ts` (the words are in `37.en.json` and `37.zh.json`): `"'{title}' can not run in {folder}: Tomcat deploys only what the project builds. Run it in the project, or open that folder as a project."` The sentence "its classes are built for the project" stays in use.
