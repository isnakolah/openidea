# Integration 5: approved designs on branch `designs` (running report)

- Started: tip 14940c125, tree clean.
- Step 0: reading the briefs and reports.
- env: source scratchpad/i5-env.sh; merge script scratch/impl3/merge-text4.mjs (folder argument)
- texts merged (338 added, 90 removed over all locales) + 'open now', 'SQL（n）', 4 stale removed; type + lint repairs done, waiting for cargo check (i5-check.log)
- removed window_open_clone / window_open_connect and window kinds clone/connect (Rust, capabilities, auxWindow.ts)
- vitest on the affected folders: 5625 passed, 1 failed -> narrowWindow.test (outdated: Welcome has its own 720 px breakpoint now) repaired. Vite of mine on 1483 (i5-vite.log; stop at the end)
- cargo check --workspace --all-targets (cold, 18 min on a loaded machine): 0 errors, nothing to repair in the Rust
- Welcome + dropdown pictures (scratchpad/i5-pw/welcome.spec.ts -> shots5/) looked at in Dark: repaired: field icon gap (class .field was defined twice), VCS colours of changed files, template grid in full rows, Continue no longer pushes the page, task names in one column, short branch never cut
- pnpm gen:bindings: ok (130 lines), commands snapshot ok; frontClient.ts uses the generated commands and types
- New Project boards looked at (dark/light, 1440/900/720): repaired: failed message brought in sight in a small window; the shared place no longer clears what the form holds; scenes for a taken name and a long path showed nothing (order in the scene)
- Http boards looked at: repaired: a named check is known again ("Expected 200, the API answered 500."), "Failed at" is red, chip of a passed value, head in two tidy lines when narrow, padding of an empty answer
- e2e: new e2e/startProject.spec.ts; outdated specs updated: httpSource, apiTesting, httpJsonValidation, nodeEndpoints, pluginEndpoints, recentProjectsByHost, projectSwitcherLayout
- cargo test: ide-http ok, ide-vcs 184 + 440 ok (3 ignored before), ide-factory 581 ok
- Repaired after a new browser test: a change in Form rewrote a body of one line over several lines; now only the changed value's text is replaced (src/features/http-client/api/jsonPatch.ts, jsonPatch.test.ts, e2e httpSource)
- Repaired: the strip of times moved the text down 4 px on the first run (Editor.module.css)
- Repaired: the dropdown on a phone had its field against the head of the sheet and cut its words (ProjectPopup.module.css); mobilePickers was right
- factory-setup: 3 failures are in the base c9fdbe349 (focus of the setup page's first button; "Factory Skills" above "Make … a Factory" in Search Everywhere); src/features/factory/setup/page and search are unchanged here; the main checkout has uncommitted repairs of both, so nothing done here

## Boards (Islands Dark and Light, 1440 and 900 wide; New Project also 720×480; pictures in scratchpad/shots5/)

| Board | Matches | Differs, why | Repaired |
| --- | --- | --- | --- |
| Main, WelcomeNeeds | yes | – | file colours by VCS state, task names in one column, space under the field |
| WelcomeTyped | yes | – | Continue sits in the box's corner and no longer pushes the page |
| WelcomeEmpty | yes | – | template tiles in full rows of 4, 3 or 2 |
| Switcher, SwitcherUrl | yes | – | a short branch is not cut; on a phone the field has a line of its own |
| New | yes | – | shared place no longer clears the form |
| NewQuestions | yes | – | – |
| NewTemplate, NewClone, NewRemote | yes | – | a failed message scrolls into sight in a small window |
| HttpFlow | yes | tab has the file's name (no hook for a flow's title); each row has a More button; method select, Body Form/JSON, Needs, Headers and empty rows stay in the open step (they are used today); `id → todoId` | chip colour, `+` alignment, two-line head when narrow |
| HttpFailed | yes | – | "Failed at" is red; a named check gives its own expectation again |
| HttpSource | yes | – | the strip of times moves nothing on the first run |
| HttpEndpoint | yes | title is "Delete a todo" from the document | – |
| HttpFile | yes | the schema section in the answer stays (exists today) | padding of an empty answer |

The half-width split group was judged from the 514 px wide editor of the 900 px pictures (answer below, head in two lines); no picture of a split group was taken.

## Feature → checks

| Feature | Unit test | Browser test |
| --- | --- | --- |
| Welcome: click highlights, Enter opens, arrows | welcome.test.tsx | startProject:99, welcomeProjectsLayout:14 |
| Front page: files, changes, commits, factory | FrontPage.test.tsx, front/tests.rs | welcomeProjectsLayout:14 |
| Answer a question on Welcome / one that needs the window / untrusted | FrontPage.test.tsx, commands/mod.rs trust test | welcomeProjectsLayout:69 / startProject:111 / :118 |
| Typed sentence and template tile carried | field.test.ts, welcome.test.tsx | startProject:126 |
| Dropdown: filter, address offers clone, phone | ProjectPopup.test.tsx | startProject:142, projectSwitcherLayout, mobilePickers |
| New Project: kinds, narrow window, Esc asks | newProjectKinds, newProjectDialog | newProjectLayout:55, :118 |
| Old actions open their kind | newProjectKinds.test.tsx | startProject:158 |
| Focus, Tab order, generated name | setup/newProject.test.tsx, folderName.test.ts | startProject:179 |
| Folder, repository, opening: busy, failed, Try Again | setup/newProject.test.tsx | startProject:210 |
| Lead not started, tried again | setup/startLands.test.tsx | startProject:263 |
| Clone, GitHub account | vcs/__tests__/clone* | cloneLayout, projectGithubAccount |
| Editor: open a step, ⌘Enter, failed step | HttpEditor.test.tsx, failure.test.ts | apiTesting:149, :172, :113 |
| Form ↔ Source, caret's request, only its bytes | HttpEditor, httpEdit, jsonPatch tests | apiTesting:163, httpSource:120 |
| Run from the gutter, results at line ends | HttpSource.test.tsx, source.test.ts | httpSource:65, :84, :114 |
| "split" opens in Form | view.test.ts | apiTesting:185 |
| Environments | values.test.ts | httpEnvSource |
| Send an endpoint | send.test.ts | apiTesting:91, nodeEndpoints, pluginEndpoints |
- wrapped up on request: commits done, tree clean, Vite stopped; build, clippy, /verify in the app and pnpm test not run
