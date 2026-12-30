# Design page: whole features, approved into user stories

Build spec. The drawings are in `.openidea/design/next/design-view-*`; each heading names page / frame / state.
They were checked as files and never seen rendered: where a drawing and the product's own part differ in
spacing or colour, the product's part wins. **[D]** marks a rule the drawings do not show, settled here.

**Replaced by `SPEC-CANVAS.md`**: 3.1 on the shelf and in a feature, 3.4 and 3.5. The pages `design-view-shelf` and `design-view-feature` are out of the book, `design-view-big` stays until the owner says which he means (`SPEC-CANVAS.md`, 9);
what of them is built is on Built, `factory-design/shelf` and `factory-design/feature`. The list (3.3) and the story line's texts stay as described here.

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

### 3.1 Head — now only over an opened design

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

### 3.4 Canvas — replaced, see `SPEC-CANVAS.md`

- **Shelf**: one section per feature: mark, name (button, opens the feature), count, Approve icon.
- **Feature**: one section per design: mark, name (button, opens the design), its step on the right; frames side by side. Options stand together with their letters A, B.
- **Big feature**: rows by part with the row title, 14 to a row, small. No names: tooltip "Booking for two" / "Drawn. Open it". Click opens the design.
- A round badge with the mark sits on a picture when its standing is anything but "Drawn". No drawing: an empty sheet.
- Pictures are focusable; Enter opens. Cmd+Enter approves what the head shows. **[D]** Pan, zoom and all canvas tools stay as built. Going up a depth puts the design you came from in view and in focus. **[D]**

### 3.5 Empty shelf — replaced, see `SPEC-CANVAS.md`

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

## 8. The Book's foundations — `design-view-book/book`

States: **Spacing** usual, off-the-scale, chosen, narrow, no-scale. **Colours** colours, colours-nearly-the-same, colours-chosen,
colours-narrow. **Typography** typography, typography-no-line-height, typography-chosen, typography-narrow. For all: not-read, no-tokens. They replace the
built `factory-design/foundations`. Drawn with openidea's own tokens. A list of tokens is not a design: each section shows a
**system**, and where it is not kept.

### 8.1 The frame all three share

- **Column**: at most 1040 px wide, at the left beside the list. The window's rest stays empty; the detail stays at the right edge.
- **Head**: section name, how many tokens, "from `tokens.css`" (link, opens the file), then the filters and the switch. Under it one line that says how the system stands (texts in 8.8). From several files: "from 3 files", the tooltip names them. The place is on no row or card any more.
- **One picture per value.** Tokens with the same value share one tile or line: picture, value large, then their names with how often the code uses each, most used first. More than 5 names: "4 more" opens them in place. A colour's line shows 3 names and "+7"; all are in the tooltip and the detail.
- **Folding**: a group shows its most used values; "28 more" under it opens the rest in place, and stays open until the book is left.
- **Names** lose what the heading already says (`radius-small` is "small" under Corners). The whole name is in the tooltip and the label.
- Uses are written "2,175 uses", "1 use", "Not used". Until the number is there (8.9), leave it and its bar out; never show 0 for unknown.
- Proposed, Drawing and Retired keep their tag beside the name.

### 8.2 Spacing

1. **The scale**, one picture on one ground line, smallest first. A step: square of its size, value, name, uses, and a thin bar of its uses against the most used step. **1× / 4×** in the head draws squares and corners true or four times as large; 4× at first, remembered per person. At 4× a square stops at 96 px, and then all of them shrink by the same share. **[D]**
2. **The rest, by what it belongs to**, two columns while there is room (each at least 340 px). A row: bar in true size (at most 20 px), short name, value, and one word on the scale: the step it equals (`space-2`), "none" for 0, or "off the scale" in the warning colour. Smallest first, then by name.
3. **Corners**, a tile per radius with that corner drawn. Heading: "15 names, 5 corners".
4. **Sizes**, a tile per value, always in true size up to 64 px: a square; a width is a bar lying down, a height one standing up.

**Off the scale** is what makes the page useful: filter chips "On the scale 16" and "Off the scale 8" in the head, counting group 2 only. One at a time, press again to clear. A filter hides Corners, Sizes and the rows that do not match; the scale stays. With "Off the scale" its values stand **between the steps** as dashed squares with "4 tokens"; a press on one selects its rows. No chips when there is no scale.

openidea now: 48 tokens = 6 steps + 24 others (16 on, 8 off: 5, 5, 9, 10 ×4, 14) + 15 corners + 3 sizes.

### 8.3 Rules

**The scale.** Among spacings that are no corner and no size:

1. Split a name in stem and suffix. A suffix is a number (`2`, `0-5` and `1-5` are 0.5 and 1.5, `1_5`, `2.5`, `100`) or a size word: `none, px, 3xs, 2xs, xs, sm, small, md, medium, base, lg, large, xl, 2xl …`.
2. A family is one stem with at least 3 different values that never fall as the suffix rises.
3. The largest family is the scale. Equal: the stem with the word `space` or `spacing`, then the one used most.
4. None: "No scale is named here. These are the values in use." and one tile per value (state no-scale). No chips, no words on the scale.

**On the scale**: the value in px (`rem`, `em` at 16) equals a step exactly. 0 counts as on. A negative value counts by its size. A value that is no plain length (`clamp`, `calc`) gets no word and is not counted. Corners and sizes are never judged by it.

**What is a corner or a size**: a word `radius` or `rounded` → corner. Else `size`, `w`, `width`, `h`, `height` → size.

**Groups**: tokens with the same first word, two or more. The heading is all the words they share, leaving each at least one of its own ("Agent chat", "Combo pad"). Largest group first, then by name. Single ones stand last under "Other" with their whole names.

### 8.4 Colours — all of them, not the 120 most used

Order of the groups, each with its picture first and its values under it, most used first. A name belongs to the first group that fits, by its words.

| Group | Names | Shown as | Values under it |
| --- | --- | --- | --- |
| Surfaces | `bg`, `background`, `surface` | the layers, one in another | 8, then "more" |
| Text | `fg`, `text`, `foreground` | its own lines (below) | 9, then "more" |
| Borders | `border`, `line`, `divider`, `outline` | a box with that border | all |
| Accent and feedback | `accent`, `primary`, `link`, `focus`, `danger`, `error`, `warning`, `success`, `info`, `wave` | four messages, a button, links, a field in focus, the wavy lines | 6 |
| Syntax | `syn`, `syntax`, `token`, `code` | a piece of code in them | 10 |
| Version control | `vcs`, `diff`, `gutter` | changed files, a diff with its marks | 4 |
| Terminal | `ansi` | strips of eight, plain over bright, per family | none: the strips are all |
| Agents | `role`, `agent` | a dot and the name in the colour | none |
| Sets | a stem with a number in it and 4 or more members, or 4 or more under one `…-color-` | a strip per set, in the order of the numbers | none |
| Other | the rest | no picture | 8 |

`syn` and `ansi` go before Sets, Sets before all others. When Other would hold more than half (`teal-700`, `sand-100`), group by first word, each group a strip from light to dark. **[D]**

- **Pictures use what is there.** Every layer, message or word is left out when the project lacks its token; a picture with fewer than 2 parts is not drawn. Each part is a button that opens its colour.
- **Layers**: outermost the surface named `frame`, `app`, `body` or `canvas`; in it `island`, `panel`, `card` or `editor`; on those the states (`hover`, `selected`) as rows; then `popup`, `menu`, `dialog`, `tooltip`. At most 14, the most used.
- **Code**: the sample is ours, one per project language of the three we have words for (TypeScript, C#, Java), else TypeScript. **[D]** It never wraps; it is cut at the edge and scrolls sideways.
- **Text lines**: a sample in that colour on the surface it stands on, name, "on accent" when that is not the base, value, and the contrast: "11.1 reads well". One line per value.
- **The surface a text stands on**: `fg-on-X` → `X`; else the surface with the same rest (`fg-tooltip` → `bg-tooltip`); else the base. **The base**: the most used surface with a word `app`, `body`, `base`, `page`, `canvas`, `background`, `island`, `editor`; none: the most used.
- **Contrast** as WCAG 2 has it. 4.5 and more "reads well"; from 3 "large text only"; below "too faint". A mark, never a refusal: a line number may be faint.
- **With transparency**: always painted over the base; the value says "white 9 %". Contrast counts the painted result.

**Nearly the same**: two opaque values of one group whose names begin with the same word and whose distance in OKLab is under 0.015, but not 0. The less used one is marked, with the more used one as its neighbour; one token has one neighbour, the nearest. Not in Terminal, Sets and numbered syntax colours. The filter shows them as two halves that touch, so the eye judges.

Filters: "Nearly the same 14", "Hard to read 11" (Text below 4.5), "Not used 142". One at a time; groups without a match go. "Not used" shows value lines only, no pictures, and is absent while uses are not known.

openidea now: 420 names, 228 colours.

### 8.5 Typography

1. **Roles**, a tile each, most used size first. A specimen set in **all** tokens of the role, the name, its facts ("13 / 22 · JetBrains Mono · 400, 700"), uses, its tokens. Code is a wide tile with coloured code.
2. **Sizes**, one ramp: value and names in a narrow column at the left, the same words right beside it. Largest first; one line per size.
3. **Families**, a tile each: "Aa" at 48 px, letters, family, what it is for, its weights, its tokens, "Installed here" or in the warning colour "Not installed here, drawn in Georgia". Families that are only the system's are one tile.
4. **Weights**: the same words in each. **Line heights**: a paragraph with its lines drawn in.

**How a role is found.** Take the type words from a name (`font`, `fs`, `size`, `text`, `lh`, `line`, `height`, `leading`, `fw`, `weight`, `family`): what is left is the role (`fs-code`, `lh-code`, `fw-code` → Code; `agent-chat-line-height` → Agent chat). Then:

- A further word on a weight or line height is a variant of the role that has the rest (`fw-code-bold` → Code; `…-phone` → Agent chat).
- `mono` joins the role `code`, `editor` or `terminal`, the first there is. A family used by no role with a size stands as a role of its own only if it is not generic.
- What a role lacks comes from the base: size, family and weight of the role `ui`, `body`, `base` or `text`; none: the most used size, `textFamilyOf`, 400. What is borrowed is said in the tooltip ("Size from UI").
- Whole styles (`font` shorthands) are roles as they are. A lone weight or line height with no such role (`matched-brace-weight`) is only in its own section. No roles at all: the section is left out.
- Specimen: words of the product. OpenIDEA has none for a foreign project, so there it is the names of the built screens, as now; code roles use the code sample.
- What a family is for: the roles that use it, by name. The drawn "Interface" is "UI, Small, Tiny". **[D]**

Filter: **"No line height 6"**: roles with a size and no line height of their own, neither a token nor in a style. That is where text sits differently from place to place.

openidea now: 10 roles, 4 sizes under 7 names, 4 families under 5, 3 weights, 3 line heights.

### 8.6 The detail

As built, with: a large demonstration (spacing: the distance between two blocks at 4× and in true size; corner: a block with that corner; colour and type as built), **Value**, **Scale** (the step, or "Off the scale, between space-2 (8) and space-3 (12)", each a link), **Same value** (links; left out when none), **Uses** ("3 in the code"), Used in, **From** with the line. Colours: the colour (a text on the four most used surfaces, with each contrast), Value, **Contrast**, **Reads well** (the next more readable text colour), Same value, **Nearly the same**. A role: its specimen, then Size, Line height, Weights, Family, each with its token; **Same size**.

Below the smallest or above the largest step: "below space-0-5 (2)", "above space-4 (16)".

### 8.7 Controls

| | |
| --- | --- |
| Click, Enter, Space on a step, row or name | opens its detail; again closes it |
| Double click | Open on the Canvas, as built |
| Hover or cursor on a row | the icon button "Open the File" at its end; tooltip `src/styles/tokens.css:436`, opens that line |
| F4 | the same from the keyboard |
| Tab | head (link, chips, switch), then one stop for each group: its picture, then its values |
| Left, Right | along the scale and tiles; Up, Down through rows and names, across groups; Home, End |
| Escape | closes the detail, then clears the filter |
| Find in the Book | filters names, values and paths in place; groups stay; headings count what is left |

Under 560 px of room: one column, no bars under the steps, names of a line under its specimen. Nothing scrolls sideways; more than 8 steps wrap to a second line. **[D]**

Not read yet, and none: as built, under the head.

### 8.8 Texts and parts

| Text | |
| --- | --- |
| {count} tokens | new |
| {shown} of {total} tokens | new |
| {shown} of {total}, the ones the code uses most. | existing |
| from {start} | existing |
| from {count} files | new |
| On the scale | new |
| Off the scale | new |
| off the scale | new |
| none | new |
| The scale | new |
| Drawn at | new |
| {count} uses | new |
| 1 use | new |
| Not used | existing |
| {count} token | new |
| {n} more | existing |
| Corners | existing |
| Sizes | existing |
| Other | existing |
| {names} names, {count} corners | new |
| {names} names, {count} sizes | new |
| {names} names, {count} colours | new |
| No scale is named here. These are the values in use. | new |
| Text | existing |
| Borders | new |
| Syntax | existing |
| Version control | new |
| Terminal | existing |
| System font | new |
| Scale | existing |
| between {below} ({low}) and {above} ({high}) | new |
| below {step} ({value}) | new |
| above {step} ({value}) | new |
| Same value | new |
| Uses | existing |
| {count} in the code | new |
| true size | new |
| Open the File | existing |
| Open {path} at line {line} | existing |
| Not read from the project yet. | existing |
| This project has no spacing tokens. | existing |
| {steps} steps. Of {others} others, {on} are on the scale. | new |
| {count} are between the steps. | new |
| {colours} colours under {names} names. | new |
| {roles} roles in {sizes} sizes and {families} families. | new |
| Nearly the same | new |
| Hard to read | new |
| Surfaces | new |
| Accent and feedback | new |
| Agents | existing |
| Sets | new |
| on {surface} | existing |
| reads well | new |
| large text only | new |
| too faint | new |
| {colour} {percent} % | new |
| Contrast | new |
| {ratio}, too faint for text | new |
| Reads well | new |
| from {name} ({ratio}) | new |
| Nearly the same as {name} | new |
| Roles | new |
| No line height | new |
| Size | existing |
| Line height | new |
| Line heights | existing |
| Weights | existing |
| Family | new |
| Families | existing |
| Same size | new |
| {part} from {role} | new |
| Installed here | new |
| Not installed here, drawn in {family} | new |
| Of this computer | new |
| This project has no colour tokens. | existing |
| This project has no typography tokens. | existing |

| New | Made from |
| --- | --- |
| Head, column | `BookView.tsx`, `.link`, `Chip`, `ChoiceGroup` |
| Scale, tiles, rows | `Tokens.tsx`: replaces `Line`, `SpacingMark` and `Card`; `IconButton` with `edit-source` |
| Colour pictures, text lines, pairs | new file `ColourSystem.tsx`; code by `src/ui/tokenSpans.tsx`; painting over the base with `color-mix` or worked out in `model.ts` |
| Roles, ramp, families | new file `TypeSystem.tsx`, from today's `TokenGroups`, `FamilyCard`, `useSpecimens`, `fontOf` |
| Rules | a new `foundations.ts` beside `model.ts`: `scaleOf`, `stepOf`, `tokenGroups`, `byValue`, `colourGroupOf`, `surfaceOf`, `contrastOf`, `nearlyTheSame`, `typeRoles`, each tested with openidea's names and with a project without a scale |

### 8.9 For the backend

1. **Uses per token.** `find` in `crates/ide-design/src/foundations.rs` counts them and throws them away after ranking. The page needs them by entry, as `tokenLines` is given: `tokenUses?: { [entry]: number }` on `DesignBook`. Not in the book's files: they change with every line of code. Absent = not known.
2. What it counts is `var(--name)`. Uses in SCSS (`$name`), JSON tokens and code that reads a token by its name are missed; for those files give no number instead of 0.
3. **Whether a token names a step or only equals it** (`var(--space-2)` or `8px`): the reading follows references and forgets them. Not needed for this page; it is needed for the next one, that offers to put a token back on the scale.
4. **All tokens of a kind.** `MOST` holds 120 colours, 60 type and 60 spacing; openidea has 420 colours. Raise it to 600, 120 and 200, keep the ranking for what is over, and keep `foundationsLeft`: the head says "600 of 900, the ones the code uses most." The book's file grows by about 300 lines once. The page must stay quick with 600: pictures are plain elements, folded values are not in the page.
5. The line of a token in more files than one: openidea's colours come from 3 (`tokenLines` has them today; the head needs only the paths).
6. Contrast, distance, roles and groups are worked out on the page, not by the host.
7. Nothing else changes: what counts as typography or spacing is as built (`kind_of`).
