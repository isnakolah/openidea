# design2 welcome: the Welcome window and the project dropdown

Side checkout, not committed. **Never seen running:** no app, browser, typecheck, lint, formatter or e2e (rule of this round). Only vitest ran.

## Not done, or different from the task
- **The creation form is not hosted in Welcome's right side** (`WelcomeTyped`). A typed sentence or URL shows what will happen and what was typed; Continue (or Enter) opens the existing window with it. Kind, name and location are set there. Hosting it needs the creation window as a part without its own window.
- **A template tile opens the New Project window, but the template is not picked yet:** `file.newProject` ignores its argument (see "For others").
- **"Where you left off" has no times and no "most recent" order**, because neither is stored: active file first, then tab order. Projects never opened on this computer show no such section.
- **A project opened through a symlink** can appear twice: under "In the factory" by its real path and under "Other projects" by the symlink (`FactoryProject.root` is resolved).
- **Remote projects** show only the header on the right: nothing is read over SSH before opening.
- `frontClient.ts` calls the two commands by name with types of its own until bindings exist.
- Both themes and the 900 px width are built with tokens and flexible layout, **not looked at**.

## Built, board by board
- **`Main`**: field, "In the factory" with status, "Other projects", New Project / Open / Clone / Remote / More; right side with header, Where you left off, Factory, Uncommitted changes, Last commits; Customize, Plugins, Settings top right.
  - Differs: the person's project groups stay, inside "Other projects". The button says "Open…" (it opens a dialog). A project's place shows in its row only when another has the same name or the search matched it.
  - A part that is empty has no heading. A part that could not be read says so: too slow, not allowed, newer OpenIDEA, unreadable. Too slow for changes: "Too many files to check quickly. Open the project to see what changed."
- **`WelcomeNeeds`**: the question on top. An answer is sent without opening the project. Answers in `question.inWindow` open the project at the question, and their tooltip says so. An untrusted project shows the question read-only with "Open to Answer". A changed question is read again and says nothing was decided; an answer not recorded says so and keeps the question.
  - Differs: "Needs you · Lead", the name the host sends. A paused factory also gets Resume (trusted projects only).
- **`WelcomeTyped`**: see "Not done".
- **`WelcomeEmpty`**: as drawn. New Project shows the same pane later, titled "New Project". Without the desktop host the template tiles are absent; All Templates stays.
- **`Switcher`**: same field, rows and sections, 480 px; "open now" on open projects, which come first in their section; four icon buttons with tooltips.
  - Differs: the row's two buttons are hidden on projects that cannot use them (a missing folder has no Open in New Window).
- **`SwitcherUrl`**: one row, Clone Repository with the address.

### Decisions
- **Status words:** no shared vocabulary for projects exists here (the factory's chip is per task). Rows use quiet text with a dot or pause mark; task states use the factory's own words through a contribution.
- **Welcome:** a click highlights; double click, Enter or Open opens. With a modifier key a click opens at once, as before. Dropdown: a click opens.
- **Narrow:** at 720 px and below the right side goes away and the list takes the window with two-line rows; there a click opens. Customize and Plugins then fill the window.
- **First paint** needs `recent_projects` and `recent_project_groups` (plus app info and home folder, as before). Factories, templates and the front page come after. The front page is read once the highlight rests 120 ms, and cancelled when it moves.
- **Saved tabs of another project can be read:** all windows of the app share one origin and storage, and `seedSession` already does it. `leftOff.ts` sends at most 40 paths.
- **The field** (`field.ts`, `readField`): https/ssh/git/scp-like addresses and bare GitHub, GitLab, Bitbucket and Codeberg ones are URLs; `/`, `~`, `C:\`, `\\share` and `file:///` are paths; three words or more (two Chinese characters count as one) are a sentence; the rest is a name.

## Before → after
| Before | After |
| --- | --- |
| Sidebar: Projects | the window itself; Close on a page, or typing, goes back |
| Sidebar: Customize, Plugins | icons top right |
| Sidebar: gear menu ("Manage") | Settings icon top right, same items |
| Sidebar: brand and version | version: Settings icon › About |
| Header: New, Open, Clone, Remote, More Actions | bottom of the list, same actions and menu items |
| Band: New Factory Project | More, a typed sentence, the start pane |
| Band: factory projects and status | "In the factory" |
| Row: click opens | click highlights, double click or Enter opens (**changed**) |
| Row: Open in New Window, menu button | front page header; right click or Shift+F10 on the row |
| Row: branch | front page header; still searchable |
| Row menu (open, new window, reveal, copy path, colour, icon, group, remove) | same |
| Groups: fold, rename, open all, remove, new | same, for projects outside the factory (**factory projects leave their group**) |
| Keys: arrows, Page Up/Down, Enter with modifiers, Delete, Escape | same |
| Drop a folder or files; reopening view with Cancel | same |
| Landing page without projects | the start pane; the field is there too |
| Dropdown: "Open Projects" / "Recent Projects" | "open now" mark, open ones first |
| Dropdown: action rows | icon buttons; on the phone too |
| File › Open Recent | same popup and field label, new rows and sections |

No action id or shortcut changed. Persisted data is read as before; nothing new is stored.

## Files
Under `src/`:
- New in `features/welcome/`: `field.ts`, `rows.ts`, `useProjectList.ts`, `ProjectRows.tsx`, `FactoryStatus.tsx`, `rows.module.css`, `projectMenu.tsx`, `typedPath.ts`, `offer.ts`, `openAt.ts`, `leftOff.ts`, `front.ts`, `frontClient.ts`, `FrontPage.tsx`, `OfferPane.tsx`, `StartPane.tsx`, `panes.module.css`, `WelcomeTools.tsx`, `welcomeStore.ts`
- Rewritten there: `WelcomeView.tsx`, `RecentList.tsx`, `ProjectPopup.tsx`, both CSS files; small changes in `recent.ts`, `RecentProjectsPopup.tsx`, `index.ts`
- New: `workbench/contributions/projectFactories.ts`, `features/factory/setup/projectFactories.ts` (its provider)
- Changed outside my area: `platform/projectList.ts` (`projectKey` exported), `workbench/contributions.ts`, `workbench/contributions/registry.ts` (`provideWelcomeTools`), `workbench/Welcome.tsx` + CSS (band removed), `workbench/TitleBar.tsx` + CSS (`tools`), `features/factory/setup/activate.ts` and `newProject.ts` (`factory.setup.new` takes `{ idea }`), `setup.module.css` (dead styles)
- Deleted: `features/factory/setup/WelcomeFactories.tsx`, `features/welcome/ProjectsPage.tsx`

## Tests
`pnpm vitest run src/features/welcome`: **11 files, 130 tests pass.** With `features/factory/setup`, `platform/projectList`, `workbench/TitleBar*` and `workbench/Welcome*`: 20 files, 304 pass.
- New: `field`, `rows`, `leftOff`, `FrontPage` (loading, empty, failed, missing, too slow, question states); cases in `welcome` and `ProjectPopup`.
- Old expectations changed on purpose: click highlights; the phone's Shift+Tab from Close Project goes to the field, not the list; section names. The unit test of the old key helper went with the helper; its keys are tested through the field.

e2e, all **unrun**: `welcomeProjectsLayout` (rewritten, plus clone and question cases), `projectSwitcherLayout`, `recentProjectsByHost`, `openProject`, `mobilePickers`. Expected to hold without changes: `projectColorIcon`, `runAnything`, `attachProject`, `remoteOpeningTab`, and `factory.spec` "Welcome".

## Rust
None written.

## Steps for a tester
1. Start without a project, in both themes, at 1200, 900 and 700 px wide. Nothing is cut off; at 700 the list is alone.
2. Hold the down arrow through the list: no flicker, the right side fills when you stop.
3. Close a project with open tabs and changes; highlight it: files, changes, commits. Click each.
4. Type: part of a name, an https and an ssh address, `~/some/folder`, a path that does not exist, a sentence, a Chinese sentence.
5. Answer a factory's question from Welcome, then open the project: the answer is there. Repeat with "changes", with a question that has a diff, and with an untrusted project.
6. Delete a listed project's folder; highlight it; remove it.
7. Customize, Plugins, Settings: open, close, focus back in the field.
8. Dropdown: hover, arrows, Enter with modifiers, the four buttons, an address. Phone: open and close a project.
9. A fresh profile: the start pane, each tile and button.

## Facts for the docs
- Welcome has one field: name, address, path or sentence. The right side shows a project without opening it and changes nothing in it.
- An answer given in Welcome counts as one given in the project; a team that is not paused goes on at once.
- `docs/en/guide/software-factory/start.mdx`, "A new project": New Factory Project is now under More on Welcome, or type a sentence. The `zh` page likewise.

## For others
- **Creation window:** `file.newProject` should take `{ generator?: string }` (Welcome sends it from the tiles) and open on that template. `factory.setup.new` takes `{ idea?: string }` and `vcs.clone` a URL string: please keep both.
- **Host coder:** a `FactoryProject` that also names the path it was opened by would end the symlink double.

## For the integrator
- Texts: `text4/welcome.{en,zh,rename,remove}.json` (48 new, 4 removed, none renamed). Unmerged, `textCatalog.test.ts` fails.
- After `pnpm gen:bindings`, replace the bodies and types in `features/welcome/frontClient.ts`.
- Run typecheck, `oxlint`, the formatter, `knip`, and the style and token tests: none has seen these files. `knip` may name exports used only inside their file.
- `WelcomeView.tsx` and `ProjectRows.tsx` import `features/remote-dev/model`; the old view did too.
