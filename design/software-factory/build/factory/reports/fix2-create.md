# fix2-create

Tests run and passing: `setup/newProject.test.tsx` (new, 18), `setup/folderName.test.ts` (new, 24), `setup/setup.test.tsx`, `app/__tests__/windows.test.ts`, `ui/Dialog.test.tsx`, `shared/hostWords.test.ts`, `sample/scenes.test.ts`. Not run: Rust, type check, lint, formatter, browser tests, the app. The dialog's look was never seen in a window; it is from the CSS only.

## Fault 1: cause

The creation was never reached. `startSetupStore` (`src/features/factory/setup/store.ts`) asked the host for the setup (`factory_setup`) in every window, also on Welcome. That command needs an open project, so `Host::project` (`crates/ide-host/src/lib.rs:574`) refused with "no project is open in this window", which stayed in `useSetup.error`. `NewFactory.tsx` read any such error without a review as "the folder is open, but the Lead could not be asked", so the main button was "Try Again" from the start. It called `continueWish`, which returns at once without a project. The same happened in a window with a project whose last setup request had failed.

## What changed

- `store.ts`: a window without a project asks for no setup.
- `newProject.ts`: four steps, in this order: folder, repository with its first commit, open, start. The dialog's state is its own now (`busy`, `failed`, `made`, `problem`), not read from the setup's error. Try Again goes on from the failed step. Once made, the folder keeps its name even if the sentence changes. After Cancel the folder is remembered and used the next time.
- New host command `factory_new_repository(root)` (`ops/factory.rs`, `discovery.rs` `begin_new`, `begin_empty`): no project needed, only for a folder the person trusts (`scaffold_create` trusts what it makes). It makes an empty first commit on `main`; asked again it changes nothing.
- `begin_at` in `discovery.rs`: it used to stop as soon as there was a commit, so the early commit would have cost a web project its starter files. It now goes on when the only commit is that empty one, and takes the branch named in the review. It also counts a folder with only `.openidea` in it as empty.
- `src/features/app/windows.ts`: `openMadeProject` and hidden action `file.openMadeProject`. Same question and setting as New Project ("Open project in"), without Attach, because a factory needs a window's own project. It throws instead of showing a notification.
- `src/ui/Dialog.tsx`: `DialogButton` has `busy` (spinner, keeps focus, does nothing) and `id` (same button when the label changes).

## Fault 2 and the look

- `folderName.ts`: pure function while typing. Filler words out, a comparison ("in the style of…", "like…") is left out unless it is all there is, kind added to a single word, at most three words and 40 characters. A small list of Chinese nouns is translated ("平台跳跃游戏" gives `platformer-game`). Without any usable word: the kind, then `factory-project`.
- `-2`, `-3` when taken: the host is asked 250 ms after typing stops, and again on Create.
- One line with the whole path, pencil "Rename", folder button "Choose Folder…". A typed name is never overwritten; left empty it follows the sentence again. Escape in the name field gives up the change only.
- The location is no longer a text field. The last chosen parent comes before the "Default directory" setting; it was the other way round.
- No design picture shows this dialog. Width 520 instead of 680 (920 with the Lead's questions, as before), 10vh from the top as DESIGN.md says. An error about a field is under the field, any other in a row with an icon above the buttons. The button says Create, Creating…, Try Again.
- Enter on the kind selector opens its list, as everywhere in the IDE; it does not create.

## Host sentences

None new for a person: this path shows its own sentences and writes the host's to the log. Only a refusal of the start that was written for a person (begins with a capital letter, no "os error") is shown after "The project is open, but the Lead could not start:".

## Unsure of in Rust

- `super::trusted(&at, &root)` from `discovery.rs` (private function in `factory/mod.rs`).
- `e.file_name() == ide_core::project_dir::DIR` (`OsString` with `&str`).
- `src-tauri/tests/commands.snap`: line for `factory_new_repository` added by hand.
- New test `a_new_project_has_its_first_commit_before_it_is_opened` in `discovery/tests.rs`.

## For the integrator

- `pnpm gen:bindings` before the type check: `commands.factoryNewRepository` does not exist until then.
- Merge `text3/create.{en,zh,remove}.json`. Until then `textCatalog.test.ts` fails on 12 texts of mine (and on others').
- Formatter over the files above.
- `setup/page/page.test.tsx` had an unhandled "executeAction is not defined" from `page/SetupHead.tsx:145` when I ran it. That is another coder's edit under way; look at it if it is still there.

## For testers

- App: Welcome, New Factory Project, type a sentence, Create. Expect the folder, `git log` with "Start the project", the project in this window, the Lead's questions. Then the same from a window with a project, once per choice (this window, new window, new tab, Cancel).
- Failures: a parent folder without write access; Git off the PATH.
- Scenes: `NewProjectEmpty`, `NewProjectFilled`, `NewProjectWorking`, `NewProjectFailed` (each with a `Light` twin), `NewProjectLongPath`, `NewProjectTaken`. At 900 px too.

## For the docs

- `start.mdx`, "A new project" (en and zh): the folder is named from the sentence, you choose only where it goes. It becomes a Git repository with an empty first commit before the project opens. The factory's files still come only with Start the Factory.

## For others

- Nothing open. The Attach case is closed, see "Windows on a server".

## Windows on a server (follow-up)

Read in the code: `scaffold_target_taken`, `scaffold_create`, `factory_new_repository` and `factory_setup_start` are host commands, so a connected window sends them to its server. `scaffold_create` trusts the folder there, which `factory_new_repository` needs. No Rust change in this follow-up.

- No Attach: `openRemoteProject` (`src/workbench/projectWindow.ts`) has a fifth argument `attach = true`; `openMadeProject` passes `false`. Other callers are unchanged. `file.openMadeProject` now takes `{ path, target }`.
- The start follows by itself after this window, new window and new tab. The kept sentence now also holds the server, so the same path on another machine does not take it.
- Fixed on the way, local too: a start that failed at once could be sent a second time by the dialog.
- If connecting to the new folder costs the window its server, Try Again opens the folder on that server and makes nothing twice.
- The parent folder is remembered per server; the first time it is the open project's parent there. The desktop's default directory and home are not used.
- The path shows the server's name. "Where should it run?" is hidden there. A lost connection has its own sentence.
- 3 new texts in `create.{en,zh}.json`.

Needs a decision: a dev container. The app treats a container as one project: any path in it counts as the window that is already open. A second project there cannot get a window. Create now says so and makes nothing. To decide: keep that, or let one container hold several projects (`window_of` and `remote_location` in `src-tauri/src/remote_dev.rs`).

Not covered: if the new folder is already open in another window when Create reaches the question, that window is only brought to the front and the start does not follow there until its project is opened again.

Tests: 8 in `newProject.test.tsx` ("in a window on a server"), 1 in `projectWindow.test.ts`, 1 in `windows.test.ts`. The host is mocked; the new window is simulated by a change of session and project. No real server was used.

For testers, on a real server: Create once per choice (this window, new window, new tab, Cancel then Try Again). Expect no Attach, the folder and its first commit on the server, and the Lead starting by itself.
