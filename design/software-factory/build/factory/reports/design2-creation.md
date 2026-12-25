# design2 creation: the New Project window

A side checkout on its own branch, tip `14940c125`, committed, **not pushed**. **Never seen running:** no app, browser, typecheck, lint, formatter, cargo or e2e (rule of this round). Only vitest ran: 3754 passed on the affected paths.

## Not done, or different from the boards
- **Nothing was looked at**: both themes, 720×480 and focus rings come from tokens and flexible layout only.
- **Remote board has no scene with a configuration.** `NewProjectRemote` runs in a browser without SSH configurations, so it shows the empty choice.
- **The Rust change is not compiled**: `askpass_window` in `src-tauri/src/state.rs` (one match arm and its test).
- **Left over in Rust**: `window_open_clone`, `window_open_connect`, `AuxKind::Clone`, `AuxKind::Connect` and `clone-*`/`connect-*` in the capabilities have no user in the frontend now. I left them, because removing them also changes the bindings.
- **Closing the native window during the folder or repository step ends the work there.** What is on disk stays. It does not continue in the background (a clone does).
- The template form keeps its text "Project will be created in: …" (board: without the colon). Shallow clone keeps its number field (board: fixed "1 commit").
- The boards' `NewQuestions` follows the opening of the project, because the Lead reads the folder. It is therefore a dialog in the project window, not in the native New Project window.
- The docs pages are not edited (list below).

## The merge (`d07f065c6`, the development branch at `c9fdbe349`)
- Before it, the uncommitted work of the four other areas was committed by area: `96f13d1e5`, `6c1d67447`, `a68fcb7b3`, `918315d36`, `3e6906e4f`.
- One conflict: `showNewProject` in `src/features/factory/setup/newProject.ts`. Both sides kept: the typed sentence of Welcome, and the resume logic of fix round 2.
- Merged by git without conflict, both sides changed: `crates/ide-host/src/factory/mod.rs`, `crates/ide-host/src/ops/factory.rs`, `setup/activate.ts`, `setup/setup.module.css`, `workbench/contributions.ts`.

## Built, board by board
- **New / NewLight**: one window. Left: search and list (Software Factory, Repository, Remote, then the templates). Right: the chosen form. Factory Project is first and chosen. Sentence, Kind, Name, Location, Runs on. The note of the next step stands left in the footer.
- **NewQuestions**: the sentence is on top with "Edit the Sentence"; questions, and what the Lead assumed, now also "Runs on".
- **NewTemplate**: the template forms as before, in the new layout; the Xcode chooser and New Module too.
- **NewClone**: URL, Name, Location, shallow clone. GitHub and other clone sources (plugins too) and Subversion are entries of the list.
- **NewRemote**: SSH, P2P (iroh), WSL (only with a distribution), Dev Container.
- **WelcomeTyped**: the same form component stands on Welcome's right side, filled with what is typed. Enter in the field presses its button. No Cancel there.
- **Four steps**: folder, repository with first commit, open, start. Each has its own busy note and its own failed state with Try Again, which continues at that step. Generated folder name, Rename, folder button, last parent, taken folder: kept from fix round 2.

### How it is made
- Features register a `ProjectKind` (`src/workbench/contributions/newProject.ts`). The shared form parts are in `src/workbench/newProject/`.
- `file.newProject` accepts `{ generator?, kind?, text? }`. A text that looks like a repository address opens Repository URL, an svn address Subversion, anything else Factory Project. Asked again while open, the window goes there, unless work is under way.
- Name and location are kept from one kind to the next, and forgotten when the window closes.

## Before → after
| Before | After |
| --- | --- |
| Clone Repository, Remote Development and New Factory Project were windows or dialogs of their own | Entries of New Project. The actions `vcs.clone`, `remote.connect`, `factory.setup.new` and their shortcuts still work and open it there |
| Clone: "Directory:" with the whole path | "Name:" and "Location:"; a folder that is taken is refused before cloning |
| Clone: "Version control" select, "Clone source" sidebar | List entries |
| Clone: Cancel while it runs | Stop, and Run in Background; closing the window still moves it to the background |
| Remote: "Connect through" select | List entries |
| Remote: "Browse" and "Forget" as words | Icon buttons with tooltips |
| New factory project: Create | Continue (Creating…, Try Again, Connect…) |
| Escape closed the window | Asks first when something typed would be lost; Cancel closes at once |
| `file.newProject` ignored its argument | See above |

Saved locations, remembered template values, recent URLs and the dialog's size keep their storage keys.

## Tests added or rewritten
- New: `app/__tests__/newProjectKinds.test.tsx` (list, search, arrow keys, kept entries, busy, Escape, argument, carried text, requests between windows), `factory/setup/openInParent.test.ts` (opening through the project window: success, failure, cancelled, form closed).
- Rewritten for the new forms: `factory/setup/newProject.test.tsx` (four steps, Try Again, name), `newProjectDialog.test.tsx`, `newProjectWindowBoot.test.ts`, `RemotePane.test.tsx`, and the clone and Subversion tests. `welcome.test.tsx` has the hosted form.
- Scenes: the ten kept; added `NewProjectNotOpened`, `NewProjectNotStarted`, `NewProjectTemplate(Light)`, `NewProjectClone(Light)`, `NewProjectRemote(Light)`, `NewFactoryLight`. All are in `SCREENS`.
- e2e adapted, **not run**: `newProjectLayout` (one new test), `cloneLayout`, `projectGithubAccount`, `welcomeProjectsLayout`.

## For the integrator
1. Texts: `text4/creation.{en,zh,rename,remove}.json` (28 new, 17 removed), with the `welcome.*` fragments: some texts are used by both. Until then `textCatalog.test.ts` fails. `en.json` lacks three of the removed keys ("Clone source", "Directory:", "Version control:"); they are only in `zh.json`. Other locales hold stale keys too.
2. First compile: `pnpm typecheck`, then `src-tauri`. The formatter will change files. The nine commits compile only together.
3. Least sure: focus and Escape in the native window; the relay between the New Project window and its project window (`openInParent.ts`, `connectHandoff.ts`); GitHub sign-in inside that window (it now loads terminal and GitHub code, `src/newProjectWindowBoot.ts`); a Git password prompt while cloning there; the e2e selectors for stacked layout at 440 px.
4. Knip may report `takeRequest` and helpers of `clone.tsx` that only tests import.

## Steps for a tester
1. File › New Project. Type a sentence, Continue. The folder appears under Location, the project opens, the questions come up.
2. The same with Git not on the PATH: the second step fails; repair it, Try Again; no second folder.
3. Name an existing non-empty folder: refused, for a factory, a template and a clone.
4. Type a sentence, go to Vite, come back: the sentence, name and location are there. Escape asks.
5. Welcome: paste a repository URL, press Enter; it clones. Type a sentence, press Enter. Click a template tile; that template is chosen.
6. Clone a private repository over HTTPS: the password prompt is above the window. Try Stop, and Run in Background.
7. SSH: a host, a folder, Open. Also a wrong host key: the message stays in the form.
8. Both Islands themes, at 720×480 and in Chinese.
9. In a remote window: New Project is a dialog in the page and makes the project on the host.

## Facts for the docs
- To update: `docs/en/guide/quickstart.mdx`, `vcs.mdx`, `github.mdx`, `remote/ssh.mdx`, `remote/p2p.mdx`, `docs/en/contribute/architecture/remote.mdx`, and their `zh` pages.
- New Project holds all ways to begin. Get from Version Control… and Remote Development… open it at Repository URL and SSH.
- Clone sources of plugins appear in its Repository group.
