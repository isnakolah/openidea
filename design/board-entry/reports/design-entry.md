# The design book is one click away

Written, not run: no build, test, formatter or capture was started for this change.

## What was found

- **Before a factory was started, and after it was turned off, the book could not be read.** `factory_design` and the
  three commands for drawings, earlier drawings and differences all asked for a factory and answered "This project has
  no factory". The Design tab said the same without even asking. A paused factory has its record, so its book did open.
- **Nothing led to the tab.** It opened only from the action **Design**.
- **The Lead can open files, not tabs.** `open_file_in_editor` is the only tool found that opens something for the
  person. No tool runs an action.

## What changed

Host:

- `crates/ide-host/src/factory/design/drawings.rs`: `Source` is the factory's record, or the files alone. The files are
  read again only when one of them changed. Nothing is written for it.
- `crates/ide-host/src/factory/design.rs`, `design/sync.rs`: the reading functions take a `Source`; `all_marks`.
- `crates/ide-host/src/ops/factory.rs`: the four reading commands use the files when there is no factory. Drawing,
  capturing and approving still need one. A project without a book gets an empty stamp. No IPC type changed.

Window:

- `src/features/factory/design/besideWork.ts` (new): opens Design right after Work, once per project, when the project
  has a book with something in it. A tab the person closes stays closed in that project, also after a restart, until
  they open it again.
- `src/workbench/contributions/editor.ts`, `src/editor/core/controller.ts`: `background` for opening a tab. It leaves
  the tab in front and the keyboard alone, and does not get in the way of another tab that is opening.
- `src/features/factory/design/DesignEditor.tsx`, `state.ts`: the book shows without a factory and is read again when
  the window gets the focus. "This project has no factory" is left for a project without a book.
- `design/state.ts`, `standing.ts`, `PageHead.tsx`, `CaptureBar.tsx`: without a factory, Approve and Capture are off and
  say why. Any other change says "The design book was not changed. Start the factory first. Until then the design book
  can only be read."
- `src/features/factory/setup/page/Facts.tsx`: **Open the Design Book** is the first item of the Design fact. The menu is
  now called **Design**, and "How Built Is Filled" stands over the three ways.
- `src/features/mcp/requests.ts`: `open_file_in_editor` on the project's own `.openidea/design/book.json`, or on a page's
  `page.json`, shows the Design tab in place of the JSON. With a line it opens the file as before. No new tool, and
  nothing new is said to any agent.
- Three texts in `en.json` and `zh.json`, one host sentence, the Design page of the docs in both languages, and a sample
  scene `SetupDesign`.

## What the builder should check first

1. `cargo test -p ide-host design` for `without_a_factory_the_book_is_read_from_its_files_and_nothing_is_written`, then
   clippy and `pnpm gen:bindings` (expected: no difference).
2. `pnpm typecheck`, and vitest on `src/features/factory`, `src/features/mcp`, `src/editor/core/opening.test.ts` and
   `src/platform/locales`.
3. `e2e/factory-setup.spec.ts`. Then the other factory specs: every sample scene with a design book now has a Design tab
   beside Work, so a spec that counts tabs or looks for one called "Design" may need a word more.
4. `pnpm design:capture`: the setup's menu and the tab strip look different.

## What to try by hand

1. Open a project with a book whose factory is not started. Design stands after Work; Work stays in front.
2. Look at a page of Coming Next. Approve is off and its tooltip says why.
3. Close Design and restart the app: it stays closed. Open it from the Design fact, restart: it is there.
4. Do the same with a factory that is paused, one that runs, and one that was turned off.
5. Change a drawing's file in another editor and come back to the window: the drawing is the new one.
6. With a running factory, ask the Lead to open the design book.

## Still open

- **The Lead before the start.** The setup's Lead answers one question at a time from its own prompt, which says nothing
  about opening things. "Move to the design" is still not understood there. That needs words in its prompt or a rule for
  the message, in the setup part another coder works on.
- Whether a running Lead picks the book's file when asked was not tried. Nothing tells it to, to keep its prompt as it is.
- **Not Now** on the start page closes Work and leaves Design open.
- A book that gets its first page while the window is open does not bring the tab. The next opening of the window does.
- A book in the form of an earlier version can be read only once a factory was started, because bringing it over writes.
