# Design page: whole features, approved into user stories

Build spec. The drawings are in `.openidea/design/next/design-view-*`; each heading names page / frame / state.
They were checked as files and never seen rendered: where a drawing and the product's own part differ in
spacing or colour, the product's part wins. **[D]** marks a rule the drawings do not show, settled here.

Not to build: `design-view-big/big-wall` (the rejected option). Whole feature = `big-canvas`.

## 1. The model

- **Design** = a page of Coming Next. **Feature** = a group of the book (`book.json` `groups`). Pages without a
  group are the existing "Other": shown last, no story line, no feature approve; its designs are approved one by one. **[D]**
- **Three depths, one canvas, one list, one head**: shelf (all features) → feature → one design. Design opens on the shelf.
- **Story**: one sentence on the feature. Optional: without it the feature's name stands in and Approve still works.
- **Approving** makes a user story on the board. The approved designs are its acceptance lines.

### Standings of a design

| Standing | Mark (`StatusMark`) | Words, also the tooltip | Next step on the row (icon) |
| --- | --- | --- | --- |
| no drawing | `neutral` | Not drawn yet | none |
| drawn | `neutral` | Drawn | Approve (`check`) |
| choice open | `needsYou` | Waits for your choice | Choose (`scale`) |
| chosen | `todo` | B is chosen | Approve (`check`) |
| approved, on the board | `waiting` | Approved: #52 | Take Back the Approval (`undo`) |
| approved, no factory yet | `waiting` | Approved, waits for the factory | Take Back the Approval (`undo`) |
| being built | `progress` | Being built by #52 | Open the Story (`open-in-tool-window`) |
| built | `done` | Built by #43. Waits for the capture | Capture (`image`) |
| built, differs | `done` + warning icon + count | Built by #52, 2 differences | Compare with What Was Built (`diff`) |

### Standing of a feature (first that holds)

1. any choice open → `needsYou`, "1 waits for your choice"
2. any being built → `progress`, "1 is being built"
3. any approved → `waiting`, "Approved: #52" (or "Approved, waits for the factory")
4. all built → `done`, "Built by #52" (with the differences added up)
5. else → `neutral`, "2 designs"

**Count** on the row: the number of designs ("2") until one is being built or built; then `built/total` ("0/2", "1/48").
Its step: Approve while anything can be approved; else Choose if a choice is open; else Take Back; else Open the Story; else Compare. **[D for the order]**

## 2. Rules

- **Can be approved**: drawn or chosen, every frame has a drawing, not approved or built already. Same order of reasons as `whyNot` in `standing.ts`.
- **Partly blocked**: the box opens and lists the rest under "Left out": open choice → "Choose an option first", step Choose;
  no drawing → "Has no drawing yet", step Open; already built → "Built by #41 already", no step; already approved → "Approved: #52 already", no step **[D]**.
  Left-out designs stay as they are and can be approved later, as a story of their own. **[D]**
- **Fully blocked** (nothing can be approved, or the one design is blocked): no box. News in the status bar with the first reason and its step. The button is never dead and never silent.
- **Part** = a row of the feature's canvas with a row title. The titles come from the book, not from guessing.
- **Big** = more than 12 designs covered **and** at least two parts **[D]**. A big feature becomes one story with one sub-task per part that has a covered design.
  Sample: 48 designs, 3 left out, 45 covered, 5 parts → 5 sub-tasks (10, 12, 8, 8, 7). A design without a part goes to a last sub-task named "Other". **[D]**
- **Order**: one story takes the place its feature has in the list; sub-tasks follow the rows, each after the one before it; "one for each" follows the list. The Lead may reorder afterwards.
- **One for Each Design**: one story per ticked design, titled by the design, with that design as its only acceptance line and the feature's sentence as the goal. No sub-tasks, also when big. **[D]**
- **Several features chosen**: one story per feature, in list order; one box, no segmented choice. **[D]** Several designs of one feature: the box as for a feature, those designs only.
- **Size**: Medium up to 3 frames, else Large (as `task.rs` does). Changing it changes the story; in a big one each sub-task is sized by itself and the select is hidden. **[D]**
- **No factory**: the approval is kept with the project. When the factory starts, each kept approval becomes its story, once, in list order. A design changed meanwhile keeps its approval; the story is made from the newest drawing. **[D]**
- **Take back**: possible until a Builder picks the story up. It takes back the whole story, not one design: its card leaves the board and its designs are "Drawn" or "B is chosen" again. Picked up in the same moment: refused with news "Work has begun on #52." **[D]**
- **A design left the story's feature or was removed after approval**: the acceptance line stays with the name it had. **[D]**

## 3. The screens

### 3.1 Head — `design-view-feature/feature` usual, several, one-design, narrow; `design-view-shelf/shelf` usual

Path, mark, standing, facts, steps, on one line.

- Path: `Coming Next › Pay and tip › Tip at checkout`. Earlier parts are link buttons to that depth; the last is plain text. Narrow (≤ 760 px): only the last name, and the tooltip has the path. **[D for the tooltip]**
- Shelf: "4 features, 55 designs", no Approve. Filtered: "2 wait for your choice".
- Feature: small primary button with the word **Approve**. One design: icon button "Approve This Design".
- Several chosen in the list: "2 features" or "4 designs", and Approve.
- Approve is always enabled unless the book is only to read or approvals are running (tooltip gives the reason).

### 3.2 Story line — `feature` usual, change-the-story

Under the head, at feature depth only. Icon, sentence, icon button "Change the Story". No story: "Say who wants this and why" as a quiet button. **[D]**

- Edit in place: two-row text field, all selected. **Enter** saves, **Escape** leaves it as it was, leaving the field saves, Shift+Enter does nothing, Enter while composing is the input method's. Empty removes the story. Focus returns to the edit button. **[D, as `Name` in `PageTree.tsx`]**
- After approval the story on the board keeps the sentence it was made with. **[D]**

### 3.3 List — `feature` list, list-waits-for-you, list-long-name, list-narrow

264 px wide by default (was 232), 184 px in a narrow window. Rows 26 px, chip row 36 px.

- **Chip row**: one toggle per standing that occurs, mark + count, counting designs. One filter at a time; press again to clear; Escape in the list clears it before it goes to the canvas **[D]**. A filter keeps the feature rows of its matches, unfolded, and the canvas shows the same designs. At the end the icon button "Find in Designs"; typing in the list still starts the search.
- **Feature row**: chevron, mark, name in bold, count, step icon always visible.
- **Design row**: mark instead of the document icon, name, step icon on hover and on the row with the cursor. At one-design depth its frames stay listed under it, as built.
- Long names end in an ellipsis; tooltip = full name and standing.

| | Feature row | Design row |
| --- | --- | --- |
| Click | opens the feature; chevron only folds | opens the design |
| Double click | same as click | same as click |
| Cmd/Shift click | adds to the selection | adds to the selection |
| Up, Down | move the cursor, open nothing | same |
| Right, Left | unfold, fold | Left goes to its feature |
| Enter | opens it | opens it |
| Space | nothing (starts no search) | nothing |
| Cmd+Enter **[D]** | Approve | Approve |
| F2 | rename in place | rename in place |

Right-click, feature: Open, Approve (or its step now), Change the Story, separator, Rename…, Remove Group. "Approve All in Group" goes: Approve replaces it.
Right-click, design: as `pageItems` today, with "Open the Story" for "Open the Task" and Take Back the Approval added.
Several rows: Approve. Every row step is also in the menu, so nothing needs hover.

### 3.4 Canvas — `feature` usual; `shelf` usual, waits-for-you; `design-view-big/big-canvas`

- **Shelf**: one section per feature: mark, name (button, opens the feature), count, Approve icon.
- **Feature**: one section per design: mark, name (button, opens the design), its step on the right; frames side by side. Options stand together with their letters A, B.
- **Big feature**: rows by part with the row title, 14 to a row, small. No names: tooltip "Booking for two" / "Drawn. Open it". Click opens the design.
- A round badge with the mark sits on a picture when its standing is anything but "Drawn". No drawing: an empty sheet.
- Pictures are focusable; Enter opens. Cmd+Enter approves what the head shows. **[D]** Pan, zoom and all canvas tools stay as built. Going up a depth puts the design you came from in view and in focus. **[D]**

### 3.5 Empty shelf — `shelf` empty

`EmptyState`: "Nothing is coming next", one line, buttons "Add Designs…" and "Show Built".

### 3.6 Approve box — `design-view-approve/approve` usual, big, one-for-each, no-factory, no-story

`Popup` at the pressed button, 420 px. Focus starts on Approve.

1. Story icon and the feature's name; the sentence with "Change the Story" (or the empty field with its placeholder; it is optional and saves on the feature).
2. Segmented: One Story | One for Each Design. Hidden for a single design.
3. One line saying what will happen (texts in 5).
4. "Left out · 3" when there are any: mark, name, reason, step icon. A step closes the box and goes there.
5. "Done when these look as drawn": a ticked checkbox per design, name, "1 screen" / "2 screens". Big: one folded line per part with its count; its checkbox is mixed when some are off. Unticked = not in this story.
6. No factory: the hourglass line. Then Size, Cancel, Approve.

Enter approves (not from the text field, there it saves the sentence); Space toggles the focused line; Escape or a press outside closes and changes nothing. With nothing ticked, Approve is disabled with "Tick at least one design." **[D]** Focus returns to the pressed button, or to the list row from a menu.
A failure keeps the box open with the backend's message in it. **[D]**

### 3.7 Answers — `design-view-answers/answers` usual, kept, taken-back

Every press of Approve gives one of these at once: the box, the news, or the changed standing.

- Blocked: head "Staff view", "Choose an option first.", action Choose.
- Approved: the standing changes in head, list and canvas; news "Pay and tip" / "#52 is on the board." with "Open the Board". **[D for the text]**
- Kept: "Approved. Its story goes to the board when the factory starts.", action "Open the Board". Without a factory that opens the board's start page. **[D]**
- Taken back: "The approval is taken back.", action "Approve Again" (same choices, no box).

### 3.8 After approval — `design-view-after/after` usual, building, differences

- Approved: "Approved: #52" (number is a link), "Waits to be picked up", steps Take Back, Open the Story.
- Building: "Being built by #52", "1 of 2 built", the Builder's face with "Picked up by Builder 2", Open the Story. No take back.
- Differences: "2 differences", Open the Story, button "Compare": opens the existing Differences view at the first one. Each built design has the same as an icon.

## 4. Board and the story's page

**Card** — `design-view-board/story-board` usual, big, picked-up. The existing card plus the **Story mark** before the key.
Tracker tickets whose type is a story get the same mark; others get none.

- Planned: `#52`, name, "Starts when a Builder is free", tag with the size, ring 0/2 ("0 of 2 designs look as drawn").
- Big: story ring counts sub-tasks ("0 of 5 sub-tasks done"). Sub-task cards behind it: parent chip `#54`, "After #55", ring of their own designs, no Story mark.
- Picked up: moves to Building, Builder's face, "Building Tip at checkout", 1/2. Click, Enter and menu as on every card.

**Page** — `design-view-board/story-page` usual, big.

- Goal = the sentence. "Nothing built yet. It is done when both designs look as drawn."
- **Acceptance criteria**, "0 of 2 pass": mark, 44×52 picture, "**Tip at checkout** looks as drawn", "1 screen". Click or Enter opens that design in Design; once built it opens the comparison. **[D for the comparison]**
- Big: Sub-tasks instead ("0 of 5 done, 45 designs"), each with its own page and acceptance lines.
- Details, section Design: Type "Story", Feature (link to it), Approved "You, 14:03".
- One acceptance line per design. Today's extra check about the capture (`card` in `task.rs`) goes into that line: it passes when the capture was compared and no difference is left open.

## 5. Texts (English; every new one also needs `zh.json`)

"existing" = the key is in `en.json` today. `{…}` are values. Plurals follow the catalog's own way.

| Text | |
| --- | --- |
| Coming Next | existing |
| Approve | existing |
| Approve This Design | new |
| Choose | existing |
| Open | existing |
| Take Back the Approval | new |
| Open the Story | new |
| Compare with What Was Built | new |
| Compare | existing |
| Capture | existing |
| Change the Story | new |
| Say who wants this and why | new |
| As a guest, I want…, so that… | new |
| Find in Designs | new |
| Drawn | existing |
| Not drawn yet | existing |
| Waits for your choice | existing |
| {letter} is chosen | existing |
| Approved: #{number} | existing |
| Approved, waits for the factory | new |
| Being built by #{number} | existing |
| Built by #{number} | new |
| Built by #{number}. Waits for the capture | existing |
| Built by #{number}, {count} differences | new |
| {count} waits for your choice | new |
| {count} wait for your choice | new |
| {count} is being built | new |
| {count} are being built | new |
| {features} features, {designs} designs | new |
| {count} features | new |
| {count} designs | new |
| Drawn. Open it | new |
| {count} designs, one story | new |
| Can be approved | new |
| Waits for you | existing |
| Approved | existing |
| Being built | new |
| Built | existing |
| Nothing is coming next | new |
| A design you ask an agent for comes here. | new |
| Add Designs… | existing |
| Show Built | new |
| Nothing found | existing |
| One Story | new |
| One for Each Design | new |
| One story on the board, to be picked up. | new |
| One story with {count} sub-tasks, each looked at by itself. | new |
| {count} stories, in the order of the list. | new |
| The approval is kept. The story goes to the board when the factory starts. | new |
| Left out | existing |
| Choose an option first | new |
| Has no drawing yet | new |
| Built by #{number} already | new |
| Approved: #{number} already | new |
| Done when these look as drawn | new |
| {count} screen | new |
| {screens} screens | existing |
| Tick at least one design. | new |
| Size | existing |
| Medium | existing |
| Large | existing |
| Cancel | existing |
| Choose an option first. | new |
| #{number} is on the board. | new |
| Approved. Its story goes to the board when the factory starts. | new |
| The approval is taken back. | new |
| Work has begun on #{number}. | new |
| Open the Board | existing |
| Approve Again | new |
| Waits to be picked up | new |
| {built} of {total} built | new |
| Picked up by {name} | new |
| {count} differences | new |
| Story | new |
| Starts when a Builder is free | new |
| {done} of {total} designs look as drawn | new |
| {done} of {total} sub-tasks done | existing |
| After #{number} | new |
| Building {name} | new |
| Nothing built yet. It is done when both designs look as drawn. | new |
| Nothing built yet. It is done when all {count} designs look as drawn. | new |
| Nothing built yet. Each sub-task is done when its designs look as drawn. | new |
| Acceptance criteria | existing |
| {passed} of {total} pass | existing |
| {name} looks as drawn | new |
| Sub-tasks | existing |
| {done} of {total} done, {designs} designs | new |
| Design | existing |
| Type | existing |
| Feature | new |
| Other | existing |

## 6. New parts, and what they are made from

| New | Made from |
| --- | --- |
| Head path | `src/features/factory/design/PageHead.tsx`, link class of `Design.module.css`, `Icon` |
| Filter chips | `src/ui` `Chip`, `StatusMark` |
| Feature and design rows | `Row` in `PageTree.tsx`, `Tree`, `StatusMark`, `IconButton` |
| Story line | `Icon`, text, `IconButton`; editing: `Input` with the keys of `Name` in `PageTree.tsx` |
| Section headings, badges, part rows | `Canvas.tsx`, `CanvasView.tsx`, `layOutBook` and `groupsOn` in `model.ts`, `StatusMark` |
| Approve box | `MakeTask.tsx` (`Popup`, `ChoiceGroup`, `Checkbox`, `Select`); order of approving: `approve.ts` |
| News | `notifications().notify`, `src/workbench/StatusNews.tsx` |
| Standings and steps | `standing.ts` (`standingOf`, `nextSteps`, `whyNot`): add the feature's here, once for head, list, canvas |
| Compare | `Differences.tsx`, `Versions.tsx` |
| Card | `src/features/factory/board/Card.tsx`: `Refs`, `ParentLink`, `Progress` |
| Sub-tasks | `src/features/factory/task/parts/SubTasks.tsx` |
| Acceptance line | the task page's check list row and `design/Picture.tsx` through a contribution (features do not import each other) |

Approve, Choose, Take Back the Approval, Open the Story and Change the Story are actions with ids, so they are in Find Action and the keymaps. Extend `factory.design.makeTask`; do not add a second approve.

## 7. For the backend: what the product cannot know yet

1. A **story** sentence on a group; writable by the agent that draws (design tools and `openidea design`) and by the user.
2. **Parts**: the row title of a design in its group, in the book, with the order of the rows.
3. **Approve many at once**: group or pages, one story or one each, designs left out, size; one command, one change, all or nothing. `designMakeTask` takes one page.
4. **A task with several designs**. Page to task is one to one today; `own_task`, `open_task` and `make` in `crates/ide-factory/src/design/task.rs` rely on it.
5. **Acceptance lines tied to a design**, passed by the comparison, so progress per design and `built/total` can be counted.
6. **Task kind "Story"**, and the tracker's type on the board's cards.
7. **Sub-tasks from parts** with "after" between them (`card` sets `parent: None` today).
8. **Approvals without a factory**: kept with the project, survive a restart, turned into stories once when it starts, never twice.
9. **Take back** an approval: refused once picked up; removes the story and its sub-tasks.
10. **Who picked it up and when**, and who approved and when, readable from the design.
11. **Differences left open** per design after the capture.
12. Old data: a project with one task per design keeps working; those designs show their own number, and their feature takes its standing from them.

## 8. The book, filled — `design-view-book/book`

States: usual (Typography), chosen, colours, spacing, not-read, no-tokens, narrow. The Book view's Foundations come from
the project's own tokens, so they are there the first time the book opens, also in a book made by the capture.

### What is shown

- **List**: the section is called **Typography** everywhere ("Type" goes: list, strip, search headings, detail). Counts as today. One section at a time, as built.
- **Where it comes from**: every entry shows file and line, short: `tokens.css:17`. The whole path is in the tooltip and in the detail's From.
- **State tag**: a foundation shows a tag only when it is not in use (Proposed, Drawing, Retired); "In use" on every line says nothing.
- **Colours**: the existing cards: swatch, name, value and place. Order of the file.
- **Typography**, five groups in this order; an empty group is left out:
  1. **Families**: a card each: one line at 30 px in that family, its letters and digits below, name, first family of the value.
  2. **Sizes**: a line each, set in its own size, largest first.
  3. **Weights**: a line each at 19 px in its weight, lightest first.
  4. **Line heights**: a card each: the same few lines at 13 px, tightest first.
  5. **Styles**: tokens that are a whole `font` value, set as they are, largest first; value "19/24 semibold".
- Lines are set in the project's text family: the family token whose name has `text`, `body`, `ui`, `sans` or `base` as a word, else the first that is not monospace, else the system font. **[D]**
- **Specimen words** are the names of the project's built screens in the book's order, one per line, starting again when they run out; line heights take the first six joined by commas. No built screens: the project's name. **[D]**
- A size above 48 px is drawn at 48 px; its value stays true. A family this computer lacks is drawn in the fallback, and its value ends with "not installed here". **[D]**
- **Spacing**: groups Spacing (a bar of the true length, at most the column's width), **Corners** (names with `radius`; a corner drawn at its value), **Sizes** (names with `size`, a bar). Smallest first.
- "Foundations in use" above Parts stays; its type facts open Typography.

### Controls

| | |
| --- | --- |
| Click, Enter or Space on a line or card | opens the detail at the right; again closes it (as `EntryCard`) |
| Double click | Open on the Canvas, as built |
| Tab | line, then its place, then the next line |
| `tokens.css:17` on a line | opens the file at that line in the editor. On a card it is plain text; the way there is From in the detail |
| Detail | as built: Value, Used in, From (now a link), Open on the Canvas, Comment. No Earlier Drawings for a token |
| Find in the Book | finds names, values and paths, as built; Typography results keep their groups |
| Right click | nothing new |

Room under 560 px (narrow window, or a detail beside it): name and value go under the specimen and the place is left out; it is in the detail. The list is the strip of icons, as built.

### When there is nothing

- **Not read yet** (reading was stopped or failed, or the book is older): "Not read from the project yet." and the button **Read From the Project**. It reads all three foundations at once. While it reads: spinner in the button, disabled. If it fails: the reason in place of the line, the button stays. Book only to read: the button is disabled with the existing reason.
- **Read, and there is none**: "This project has no typography tokens." (colour, spacing likewise) and the existing **Add Designs…**, which takes a CSS or token file.
- "Nothing here yet. It appears when a design is made or added." stays for Components, Screens and Assets only.

### What counts as typography

First match wins. A name is split into words at `-`, `_`, `.` and capitals, so `context` is not `text` and `prototype` is not `type`. References (`var(--…)`, `{…}`) are followed first; a value that stays unresolved is left out. JSON tokens: `$type` decides before the name.

1. The value is a colour → Colours, whatever the name. This includes `color-mix()` and `light-dark()`.
2. The value is a `font` shorthand (size and family) → **Style**. A JSON token of `$type: typography` too.
3. A word `font`, `family`, `typeface` and the value is a list of families → **Family**. Icon fonts (`icon`, `icons`) are left out.
4. A word `weight`, or `font` with a value of 1 to 1000, `normal`, `bold` → **Weight**.
5. `leading`, `lh`, or `line` + `height`; a plain number or a length → **Line height**.
6. `fs`, `font`, `text`, `type`, or `size` with one of them; a length → **Size**. `rem` and `em` are drawn at 16 px to one. `clamp()`: its largest value.
7. Letter spacing (`tracking`, `letter`) and anything else with these words is left out for now. **[D]**
8. Then spacing, by today's words.

Two tokens with one value stay two lines. The first value of a name counts, as today; other themes are not shown.

### Texts

| Text | |
| --- | --- |
| Typography | new |
| Colours | existing |
| Spacing | existing |
| Families | new |
| Sizes | new |
| Weights | new |
| Line heights | new |
| Styles | existing |
| Corners | new |
| {family}, not installed here | new |
| Open {path} at line {line} | existing |
| Not read from the project yet. | new |
| Read From the Project | new |
| This project has no typography tokens. | new |
| This project has no colour tokens. | new |
| This project has no spacing tokens. | new |
| Add Designs… | existing |
| Value | existing |
| Used in | existing |
| From | existing (`factory.from`) |
| Type → Typography | `factory.design.type` changes its text, in every locale that has it |

### New parts, and what they are made from

| New | Made from |
| --- | --- |
| Token line | `EntryPicture` and `Fact` ideas of `BookView.tsx`, `Book.module.css` `.link` for the place |
| Family and line-height cards | `EntryCard` (`.card`, `.name`, `.facts`) |
| Groups | the `section` + `h3` of `BookView`; the grouping itself in `model.ts` beside `KINDS`, tested there |
| Nothing-yet line | `.none` and `Button` |

### For the backend: what it does not give today

1. **Reading into a book that exists.** `gather::project` runs only when a project has no book (`sync.rs`: `look` with `first`, and the beginning). A book made by the capture must get its foundations too: once on opening, without a press, and by Read From the Project.
2. **Reading again** when a token file changed: values follow the file, new tokens come, gone ones become Retired only if a design uses them, else they go. Entries a person or agent made or changed by hand are never touched. Same token, same id. **[D]**
3. **What a type entry is**: family, size, weight, line height or style, with its parts (family, px, weight, line height). Today only a value; `fontOf` in `Picture.tsx` puts it into `font`, which is valid for a whole shorthand only, so a lone `13px` or a family is drawn wrong.
4. **The line** of the token in its file; today the path alone.
5. **Whether it was read**, when, and why not: "not read" and "none" look the same today.
6. **The rules above.** `kind_of_token` finds words anywhere in a name, and misses `--fs-*` and `--lh-*`, which are OpenIDEA's own sizes and line heights, and `color-mix()`.
7. **A limit per kind.** `MOST_TOKENS` is 200 for all together, in file order: a project with many colours loses its typography. Give each kind its own.
8. **Used in**: which built screens and components use a token. Without it the detail leaves the line out; it never says "not used".
9. Where the tokens are is the reader's to find; no setting. Tests, generated and vendored files are left out as today.
