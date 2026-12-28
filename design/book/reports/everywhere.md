# Report: `everywhere`

Nothing was compiled, formatted, tested or started. Written against section 14 and the code on disk. `pagecode` and `filling` were still writing: what I assume of them is under "Needed from others".

## Files

| Part | Files |
| --- | --- |
| New in `src/features/factory/design/` | `CaptureBar.tsx` (tools in the bar, progress, result, empty Built), `BuiltBy.tsx` (the box), `LeftOut.tsx`, `Filling.module.css` |
| Changed there | `DesignEditor.tsx`, `CanvasView.tsx`, `HistoryView.tsx`, `MakeTask.tsx`, `WorkStage.tsx`, `activate.ts`, `state.ts`, `model.ts`, `standing.ts`, `work.ts`, `shelves.test.tsx` |
| Client and sample | `client.ts`, `sample/client.ts`, `sample/design.ts`, `sample/scenes/design.ts`, `e2e/factory-design.spec.ts` |
| Setup | `setup/store.ts`, `setup/page/factList.ts`, `Facts.tsx`, `page.test.tsx` |
| Texts | `locales/{en,zh}.json`, `locales/text/{en,zh}.json`, `shared/hostSentences.ts`, `hostWords.test.ts` |
| Guide | `design`, `known-limits`, `command-line`, `start` in en and zh; `ui.mdx` in en; `AGENTS.md`; `.agents/skills/design/SKILL.md` (2,579 bytes) |
| Fixture | `fixtures/shop-web/`: `package.json`, `server.mjs`, `shop.css`, `README.md` |

Not changed, nothing to do: `Thread.tsx`, `board.mdx`, `docs/zh/.../ui.mdx`.

New actions: `factory.design.capture`, `captureFrame`, `findScreens`, `builtBy`. New scenes: `DesignBuiltEmpty`, `DesignCapturing`, `DesignLeftOut`, `DesignPictures`. The e2e file opens all four, but `DesignLeftOut` at one width only.

## The eight points

1. **"Shelf".** The label is "Built or Coming Next". The history says "Built since …". Two sentences of the host still have the word in Rust; the window says "is in Built" in English and Chinese. Also gone from the guide, the action keywords, `AGENTS.md` and the skill.
2. **New screen.** `MakeTask` says "It is email/wide, a new screen", as the engine. The check about the capture is there for `browser` and `command`. The engine on disk (`task.rs`) still asks `capture.is_some()`: see below.
3. **`onBefore`** was done already; both sides pass `Compare`.
4. **Chinese for "Reads / Edits / Reviews the design"**: added in `hostSentences.ts` instead of `hostDoing.ts`, whose test wants the window to say each fixed text too. `agents` has no new texts. Open: the follow page builds its own sentence from the object, so there it is still "正在读取 the design" (below).
5. **"That is not a version of a design"** is removed in all four places.
6. **The six claims.** I read the host for each: "(from the app)" (`merge.rs`), main checkout for a linked worktree (`factory/mod.rs`), uncommitted designs with the next landing (`landing.rs`), the Tester's comparison (`proof.rs`), 30 earlier drawings (`ide-factory/src/design.rs`). They stay. That changes on disk are read I have from `host.md` and the timings in `sync.rs`, not from following the code. The new limits are in both languages.
7. **Undo for a removed frame: not possible with what the host had** (now it is, see the end). After `designFrameRemove` the frame is out of the book. `restore` and `factory_design_versions` look the frame up first and answer "not found"; `copy` needs a frame that is there. The question stays. Missing: a request such as `DesignDrawRequest::PutBack { frame, state }`, with the removed `DesignFrame` (states, digests, `from`, sizes, row, option, entry) and its comments kept by the host. The drawings themselves are still in the store.
8. **Scheme.** The guide says: left out, the first capture takes the theme OpenIDEA has and writes it down. The code does not do that yet: `DesignOpening.scheme` can't be empty and is `light`.

## Needed from others

**These break the typecheck until done** (files I don't own):

- `design/Differences.tsx`, `KINDS`: `picture: { icon: "image", word: "Picture" }`. "Picture" is in both text catalogs already.
- `sample/designShop.ts`, `shopDesign`: `builtBy: "pictures", screens: [], opening: { run: null, scheme: "light", clock: null, fresh: false }`.
- `sample/setup.ts` (`reviewed`) and `sample/setupPlan.ts` (the setup near line 612): `design: { by: "browser", capture: null }`.
- `sample/setupWay.ts`, `edited`: `case "setDesign": return { ...setup, design: { by: edit.by, capture: edit.capture } };`. Without it the menu does nothing in the sample.

**This one breaks a test**: `design/design.test.tsx`, line 309, expects "On the Built shelf since"; it has to be "Built since".

**`pagecode`**: `useDesignCapture` exported from `@/workbench/contributions` with the six fields of the plan; `screen` is the id `page/frame`; `last` is a new object for each capture, also after a failed one.

**`filling`**:

- `factory_design_capture` answers when a window has claimed the job, and fails after 3 seconds with "The capture needs this project open in OpenIDEA on a Mac." If it answers at once instead, the person never reads that.
- A product that did not start: one entry in `failed` with an empty `screen`, `why` = the reason, then a new line and the last lines of output. That shows **Open Run**. Under any other shape the button is missing.
- `refused[].kind` is the text of `Kind::text()`.
- `design/task.rs`: the check about the capture for `browser` and `command`, not `capture.is_some()`.

**`book`, `pagecode`**: `scheme: Option<DesignScheme>`; the window fills it with the IDE's theme and the first capture writes it to `open.json`.

**Owner of `follow/sentences.ts`**: put the object through `worded`, with "the design" as a known word.

**`fixtures/README.md`**: a row for `shop-web/`.

## Departures

1. **The menu beside the bar has "Capture This Page"** too, with `browser`.
2. **Capture says why it can't** while one runs or no screen is listed. It stays in the tab order, so the keyboard is not lost.
3. **The result stays until it is closed** or the next capture. After the last "Accept as Sample" the keyboard goes to Capture.
4. **`browser` without a web run configuration** has only Edit Configurations… in the empty page; Capture and Find Screens are in the bar all the same.
5. **`webAppAt` is not used**: whether a run configuration serves a page comes from `useWebRunConfigs`.
6. **In setup a command can be chosen again** after another way was, while the page is open: the host forgets it.
7. **Counts of a capture are message keys** (`factory.design.new` …): "{count} new" exists already and means new steps in Chinese.
8. **A picture's difference** stands in the list of words, not among the elements.

## Texts

Added: about 60 in the text catalogs and 9 message keys, each in both languages. Removed: "On the Built shelf since {on}", "That is not a version of a design", "{title}: {states}. It is a new screen", and the two host sentences of point 1, which are message keys now. A script of mine looked up the texts in the files I changed; it is no replacement for `textCatalog.test.ts`.

In English still: nested errors of `screens/*.json` ("states, usual: step 2: …"), and whatever `pagecode` says of a single screen, which I have not seen.

## On disk, different from the plan

- `checked_way` in the engine drops the command for the other two ways.
- `begin` lists one screen, "Home", so a new project can capture before Find Screens.

## Not known

- Nothing was seen on a screen: colours, the light theme, narrow widths and long Chinese are unchecked.
- `EmptyBuilt` and the bar both show a button called Capture. A test that asks for it by name alone may find two.
- `fixtures/shop-web/server.mjs` was never started.

## For the builder

1. The patches of `KINDS`, the sample and `design.test.tsx`, then `pnpm gen:bindings` and `pnpm typecheck`.
2. `pnpm vitest run src/features/factory/design src/features/factory/setup src/features/factory/shared src/platform/locales`.
3. `pnpm e2e e2e/factory-design.spec.ts`.
4. In the app: `DesignLeftOut` and `DesignCapturing` first, at 1,400 and 560 pixels, dark then light; then a copy of `fixtures/shop-web/`.

## After the other packages

Nothing was run for this pass either.

**1. For the typecheck.** Done: `picture` in `KINDS`; `builtBy`, `screens`, `opening` in `designShop.ts`; `design` in `sample/setup.ts` and `setupPlan.ts`; `setDesign` in `sample/setupWay.ts` (it is in `sample/`, not `setup/`) and in `sample/client.ts`, which has a second switch; "Built since" in `design.test.tsx`.

**2. `pagecode`.** The attribute is `data-capture-button`. Its sentences and those `filling` lists are in `hostSentences.ts` with Chinese, 44 of them. `hostWords.ts` has a new place, `{control}`: button “Refund”. The role stays English, as in the list's files. The test that looks for each sentence in the sources now also reads `capture/inpage.ts`, `job.ts` and `drop.ts`.
By reading, these match name for name: `useDesignCapture` with `job`, `done`, `of`, `screen`, `last`; `screen` is `page/frame`; `factoryDesignCapture(wanted)`; a product that did not start is a `failed` entry with an empty `screen` and its output on the lines after the reason.
Nothing is left that does not match. `job.ts` takes the IDE's theme when `opening.scheme` is null.
**Open Run** shows only when the product printed something, ended or served nothing in time, or has to be started by the person. Beside a missing run configuration stands **Edit Configurations…** (`run.editConfigs`), else nothing. The empty page and the guide now use that name too; my text "Edit Run Configurations" is gone. The reasons are told apart by the English sentences of `job.ts`: whoever rewords them changes `WayOut` in `CaptureBar.tsx` as well. Tests: "leads only where it helps".

**3. "The design" in the follow page.** Translated in `follow/sentences.ts`, without the space a name has in Chinese. Other fixed objects of the host were not looked for.

**4. `fixtures/README.md`** has the row.

**5. Undo for a removed frame.** Remove Frame asks nothing. The notification says "Removed “Checkout”." with Undo, which sends `{ type: "designPutBack", page, frame }`, opens the page and selects the frame. In another project it says so instead. A refusal shows the host's sentence. This replaces point 7 above.
- It matches `removed.rs`: `frame` is `page/frame`. The four refusals there, the one in `sync.rs` and the two lines have Chinese.
- The sample now does as `removed.rs` and `sync.rs`: old place, comments with their state, entries, drawings, and the same refusals with the same sentences. Left out there: a page that can't be read, the History line, the limit of 30.
- "… becomes … already" (another frame is that screen now) had no rule either; it has one, with Chinese.
- Checked: Undo sends `{ type: "designPutBack", page: "checkout-tip", frame: "checkout-tip/checkout" }`, two fields as the action has them. Nothing to correct.
- A drawing over the size limit: only the notification with "A drawing of … is not kept any more, so it can't be put back." No page opens, nothing is selected, and there is no second Undo.
- **Remove State and removing a page still ask**: the action takes a whole frame only.

**6. Scheme.** "How Built Is Filled…" says "Follows the IDE’s theme until the first capture." for the browser while `opening.scheme` is null, and nothing once it is settled. It showed no value before. `ide-design` has the `Option` already. The guide's sentence stays.

**A mistake of mine, corrected.** I had taken `worded` to apply the rules in English too; it does not. So "is on the Built shelf" would have stayed in English. `hostWords.ts` now replaces it there for the two sentences.

**For the builder**
1. `pnpm gen:bindings` first: `designPutBack` and the empty scheme have to be in `src/bindings.ts` before `pnpm typecheck`.
2. `pnpm vitest run src/features/factory/design src/features/factory/follow src/features/factory/shared src/features/factory/setup src/features/factory/sample src/platform/locales`.
3. In the app: remove a frame, Undo, also after opening another page; then the box in Chinese.

## Approve

BRIEF, point 14. Frontend, texts, guide and skill; no Rust. Nothing was run.

**Files.** New: `design/approve.ts`. Changed in `design/`: `standing.ts`, `state.ts`, `activate.ts`, `PageHead.tsx`, `PageTree.tsx`, `MakeTask.tsx`, `WorkStage.tsx`, `Design.module.css`, `shelves.test.tsx`, `work.test.tsx`. Also `shared/hostSentences.ts`, `hostWords.test.ts`, the four locale files, `e2e/factory-design.spec.ts`, the guide's `design` and `board` in both languages, the skill (2,673 bytes).

**What a person sees**
- "Make It a Task" is **Approve**, 批准 (the word the pull requests use). The palette has "Approve Design" and still finds it by "make it a task". The id `factory.design.makeTask` and the host's action stay; it has no shortcut and got none.
- In the page's head, at a page in the list and in its menu: the check icon. The tooltip has the name and one line, "The design becomes a task on the Work board, and the factory builds it.", or why it can't be done. The box has the same line, and its button says Approve too. In the Work tab it stays a button with words, beside Add a Note.
- Why not: an open choice, a frame without a drawing, a task that builds it. Therefore a page with a task shows Approve switched off beside Open the Task. A built page that waits for the capture has none.
- "Task #47" is "Approved: #47".

**Several.** The `Tree` has multiple selection already (Shift, ⌘ or Ctrl, ⌘A); the list had it switched off. It is on for Coming Next. A selected group stands for its pages. With several rows selected the menu has only Approve. "Approve All in Group" is on each group, on "Other" too. One question for two or more; one `designMakeTask` after the other in the list's order; one notification with at most six reasons, then "and 4 more".
- A group leaves out what is approved already without a word; a selection names it.
- A task of another copy is left out with that reason, since the single Approve asks about it.
- `size` is `null` with several: the factory chooses it by the same rule.
- Dragging, renaming and Remove Page still act on one row, the one with the cursor.
- With more than 5, the status bar's background task shows "Approving designs: 37 of 250" with its own Cancel (`workbench/tasks`, nothing new drawn). Why 5: a few calls should end before a bar could be read, and a bar that only flashes is noise. It is a judgement, not a measurement: `MOST_WITHOUT_PROGRESS` in `approve.ts`.
- Cancel lets the call under way end and sends no more. The notification then says how many were approved, "163 were not sent, because you cancelled.", and the skipped ones with their reasons.
- One batch at a time: while one runs, of any size, every Approve is off with "Designs are being approved. Wait until that is done." (`approving` in `state.ts`), a box that is already open too. A page with a reason of its own keeps that reason.
- Added for this: 4 texts in both languages, a sentence in the guide, 4 tests in `shelves.test.tsx`. Nothing was run.

**Texts.** Added 13, each in both languages, and `factory.host.design.madeTask`. Removed "Task #{number}". "Make It a Task" stays in the catalogs for `manage/Edits.tsx`, which is about a hand edit, not a design.

**For the builder, in Rust.** The standing is made in the frontend, so only the History line is left:
- `crates/ide-factory/src/design/task.rs`, line 95: `"{} approved {title}: #{id}"` instead of `"{} made {title} a task: #{id}"`.
- `crates/ide-factory/src/design/tests.rs`, line 369: `"You approved Tips by card: #{id}"`.
The Chinese for both is there, so old lines read the same. The bindings don't change.

**Look at first.** Whether the list has the keyboard after the question and after Escape in the box: I could only read how the dialogs give it back. Then the narrow list, where the check stands beside the standing.

**Test taken out.** "waits for a frame that is not drawn" opened the box of such a page. Now it does not open; "says why … can't be approved" covers it. The box still has its own check.
