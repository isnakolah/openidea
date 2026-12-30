# The canvas: every design, everywhere, in one place

Build spec. Drawn in `.openidea/design/next/design-view-canvas` (`frame / state` in each heading). The drawings were checked as
files and never seen rendered: where one differs from the product's own part in spacing or colour, the product's part wins.
**[D]** marks a rule the drawings do not show, settled here. Texts are word for word; each needs `en.json` and `zh.json`.

**The measure.** The owner, 30 Dec: "anywhere we have designs, we should have it in a canvas so that I can scroll and check easily".
Before that: "this should be the way claude shows its design, like an endless canvas with the pages well placed and all".

It replaces, in `SPEC.md`: 3.1 (the head), 3.4, 3.5, and the pages `design-view-shelf`, `design-view-feature` and `design-view-big`, which are out of Coming Next.
`design-view-answers` and `design-view-after` still show the canvas from before behind what they are about: take the words from them, the canvas from here.

## Decisions

- **30 Dec, the owner: the canvas is the way designs are shown, everywhere in the product** (his words above). It replaces his choice of the same morning on "A feature of 48 designs", B "As a wall of cards". There is no wall and no grid of cards for designs.
- **30 Dec, the owner: "build it once the design is drawn".** The Lead had asked him to say no to any of three open choices. The Lead's reading, not his words: they stand as drawn.
  1. The Design view of Work (`WorkDesign`, with its steps Brief, Options, Chosen, Built) goes; its steps are places on the canvas.
  2. The switch "Built / Coming Next" goes; what is coming stands first.
  3. A built screen is shown again above its proposal.
- One canvas component. A place differs from another only in where it starts and how large its window is. No second viewer.

## 0. Every place that shows a design

| Place | Today | Becomes |
| --- | --- | --- |
| Design, Canvas: the whole book, a shelf, a feature | `BookCanvas`, `Overview` on `Canvas.tsx`, each with its own placement | the canvas, at the top or at the feature: `whole / usual` |
| A page with its states | `PageCanvas`, one state at a time with `StateSwitch`, or all | the canvas, with that page filling the view: `near / opened`. `StateSwitch` goes: all states stand there |
| Options | `ChoiceCanvas`: side by side, one at a time, try them | the options' line on the canvas: `near / options`. One at a time is the arrow keys on an opened one; trying is Try It |
| A proposal and what is built | `Comparison` over the canvas, `Changes` | they stand under each other already: `near / proposal`. What Changed opens the product's list beside the two: `near / what-changed` |
| Earlier drawings | `StateVersions`, `EntryVersions`, over the canvas | in the frame's own place, with Earlier, Later and Bring Back over it: `near / earlier` |
| Design, Book: Screens | grid of `ScreenCard` | the canvas at the first built band |
| Design, Book: Components, Assets | grids of `EntryCard` | two bands after the screens: `kinds / usual`. A press on one opens its facts beside the canvas, `EntryDetail` without its picture |
| Design, Book: Colours, Typography, Spacing | lists, cards of values | **stay**. They are values with names and uses, read and compared as lists; nothing in them has a size or a state |
| The Design view of Work ("Choose Designs") | `WorkDesign`, `WorkStage`: a viewer of its own with a list, steps and zoom | goes. The canvas, at the design. Its steps are places there: Options the options' line, Chosen the design, Built what stands under it (`near / as-built`); Brief is the story |
| The Tester's screenshot beside its design | `BuiltStage` | the line "As built" under the design, with Looks Right and Send Back With a Note: `near / as-built` |
| A story's page: "… looks as drawn" | `DesignLine`, a picture of 44 × 52, which opens the design | one small window over the lines; the small pictures go: `in-story / usual`, `in-story / moved` |
| A design's sub-task | no lines of designs, or the same `DesignLine` | the same small window, at its own designs |
| The Lead's chat, and a session of the Designer or a Builder | words only; steps say "Edits the design" | a small window under the message: `in-chat / usual` |
| A task's activity: a message of the Designer, "Drew Tip at checkout" | words only | the same window under the comment: `in-story / activity` |
| The approve box | `MakeTask`: names only | a small window over the names: `at-approval / usual` |
| Taking back, made again, thrown away | a menu entry and a line in the status bar | **stay** words; "Go There" in the line flies to the design **[D]** |
| Comments window | `Thread`, words | **stays**: the talk. A press flies to the pin, as today |
| Cards on the board | ring, "1 of 2 designs look as drawn" | **stay**. A card is a line to read; its page has the window |
| History of the book | text rows | **stay**; a row opens the canvas at the built frame it became |
| Follow | the text "Edits the design" | "Open" there goes to the canvas at the frame that is drawn; the canvas itself goes along (section 6) |
| Setup, the fact Design | a menu with "Open the Design Book" | **stays**; it shows no design |
| Proofs of a task (screenshots) | `ProofPicture`, the proof page | **stay** pictures: they prove a check. One of a design is also on the canvas as "As built" |
| An agent that opens a file of the book for him | `mcp/requests.ts` → `factory.design.open` | the same, at that frame |

### The small window: `in-story`, `in-chat`, `at-approval`

`Canvas.tsx` with a start (`spot`) and a height; no other code draws a design inside something else.

- **It is the whole canvas.** He can move out of what it started with; the names at its edge say where he is. "Open on the Canvas" (`open-in-tool-window`) opens the large one at the very place and zoom it stands at.
- **It never catches the page's scrolling.** The wheel scrolls the page or the chat until he presses in the window, or while ⌘ (Ctrl) is held; pinch works at once. Pressed in, it has the focus ring and takes the wheel; Escape, or a press outside, gives it back. A scroll that began on the page stays the page's. **[D]**
- **By keyboard** it is one stop: Tab reaches it, arrows go from frame to frame, Enter opens the large canvas at the frame, Escape leaves.
- Height 258 in a page and in the chat, 226 in the approve box. At the start the frames' line fits it, never above 100 %. In a chat at its narrowest the line goes on to the right.
- Bar at its corner: open, and the one step its design waits for (in the chat: "Choose B"). Comments and everything else are on the large canvas.
- In a story, a press on a line flies the window to that design and marks the line; a second press opens it. In the approve box an unticked design fades.
- **A design that was built since** and left Coming Next: the window stands at the built screen it became, with "Tip at checkout, built since" behind that screen's name (`in-story / built-since`). The same in a story's page and in a message. The app knows it from the book: the entry of `book.left` for the page has the built frames in `became`, and the first one is shown, as `becameOf` in `DesignLine.tsx` reads it today.
- **A design that is truly gone**, thrown away or its page deleted, so with nothing in `became`: "This design is not in the book any more", one line in the window's place (`in-story / gone`).
- It starts again where it started each time its page is opened; nothing is kept for it.

**In a chat** the window comes from what the agent did anyway. A turn that drew, offered or compared a design (`present` in `ide-factory/src/design.rs` has the frame) gives its last message that spot: one window per message, at most one line of designs. Reading alone gives none. No tool, no argument and no word more for the agent. A message keeps the spot, not a picture: it shows the design as it is now, the built screen it became, or the line that it is gone, as above.

## 1. What is the product's and what is new

| Kept | From |
| --- | --- |
| Pan, zoom, wheel, pinch, Space, pins, cursors, drawing only what is near | `Canvas.tsx`, `viewport.ts` |
| Bands' titles with their step, picture buttons, marks | `Overview.tsx` (`Heading`, `PictureButton`) |
| The list, its filter chips, its search field, its strip | `PageTree.tsx`, `SideList.tsx` |
| Standings and steps | `standing.ts` |
| Comments, the list of what changed, facts of an entry | `Thread`, `DifferenceList`, `EntryDetail` |

| New | |
| --- | --- |
| One placement for the whole book | `crates/ide-design/src/place.rs`, used by the app and by `design canvas` |
| Names that stay at the edge | section 3 |
| Kept pictures of drawings | section 5 |
| The small window | section 0 |
| Actions over the chosen frame | the existing steps in a `Toolbar` |
| Arrows between frames, the dot for what is new, the canvas goes along with Follow | sections 4, 6 |

Gone: the switch "Built / Coming Next" (one canvas has both), the page head (the name that stays has its step), "Select and move" (nothing is moved here),
`StateSwitch`, `ChoiceCanvas`, `Overview`, `BookCanvas`, `ScreenCard`, `EntryCard`, `WorkDesign` with `WorkStage`, `Comparison` as a layer over the canvas.

## 2. Placement: one path down

Worked out from the book alone, never dragged, never saved. The same book gives the same places on every computer. An agent that adds a page gives no position.
`x` and `y` in `page.json` are no longer read.

**Scrolling down passes everything.** All designs stand on one sheet, and the canvas opens with the sheet as wide as the view. Whatever does not fit in a line goes on in the next, states too. So nothing lies to a side until he zooms in; then scrolling sideways passes the states of the line he is on.

1. **The sheet** is as wide as two frames of the book's most common width, and at least 1,800, at most 3,000. openidea: 2,960. Table for Two, with phones of 300: 1,800, four beside each other.
2. **Bands** stand under each other, never beside. First the groups with a page in Coming Next, then the built ones, both in the order of `book.json`; pages without a group are "Other"; then "Components" and "Assets".
3. **In a band**, its pages in book order, left to right while they fit, then the next line. A part (row title) starts a new line.
4. **In a page**, one stack per screen, in the same way.
5. **A stack**: the built screen with its states; under it what it becomes, with its states; under that what was built from it, "As built", from the hand-over until the capture. A line of states or of options wraps at the sheet. Several proposals for one screen stand under each other. **[D]**
6. **A built screen of another band** is shown again above its proposal, and the original does not move. The original carries a small mark `arrow-right`, tooltip "Tip at checkout is coming. Go there". **[D]**
7. **Entries** (components, assets) flow in the same way, each in a cell of at least 200.

Distances at 100 %: states and options 80, pages and screens beside each other 160, lines 160, bands 400, above a band's first line 240, above a page 150. All tops of a line are level. Only a state wider than the sheet would pass its edge; there is none today.

It starts from the rule in `canvas.rs` and moves to `crates/ide-design/src/place.rs`, used by the app and by `design canvas`. A page exported alone keeps its lines unwrapped, as today **[D]**.

openidea's own book, worked out with this rule: 310 pages, 1,449 states (a built screen above its proposal counts twice), none over the sheet's edge, no two touching, 1,037,785 high. In a view 1,010 wide the sheet stands at 32 %, in one 2,100 wide at 69 %.
From top to bottom that is about 500 views either way: the list, find and the arrows are for going somewhere, scrolling is for checking a feature. Placing must take under 20 ms and runs once for each change of the book.

When the book changes while he looks, the frame nearest to the middle stays where it is on the screen and everything else is placed around it.

## 3. On the canvas

### He always knows what he is looking at: `whole / on-the-way`, `whole / next-band`

- **The band's name stays** at the top edge of the view while any of it is there: mark, name, "48 designs", its step at the right. The next band's title pushes it out. A press goes to the band's start.
- **A design's name stays** under it, over its own column, until its last frame has passed. So several beside each other each keep theirs.
- **To the side** the names stay at the left edge in the same way when he is zoomed in.
- **Zoomed out** (`whole / far`), when a line on the screen is under 90 px, the names stand beside the sheet, one under the other, level with their line. The sheet is narrower than the view then, so there is room. No view is without names.
- **The list goes along**: the row of the design at the top is marked, and scrolled into its view. It never takes the focus.

### The rest

- **Band title**: mark, name, "2 designs", the story on the line under it, its step at the right: Approve with the word, others as icons. The story is changed there with the double click or "Change the Story" of the menu. **[D]**
- **Over a line of states**: a built one has its name and "Built". A proposal has its mark, name, standing in words (from 200 px), and its step as an icon. Under each frame the name of its state.
- **Options**: the letter on the frame. Open: both at full strength, "Waits for your choice". Chosen: the letter is filled, the caption says "chosen", the other stands at half strength, and nothing moves.
- **Filter chips** of the list fade what does not match and move nothing. **[D]**
- A frame under 36 px has no mark, no pin and no letter.
- **Long names** (`near / long-names`) are cut at their line's width; the tooltip has the whole name and the standing.

### The chosen frame: `near / selected`, `near / options`

Outlined, with a toolbar over it at the frame's right edge, inside the window: Try It (`run`), Comment (`comment-add`), then the steps its page has today, then More (`more`): the frame's menu of today. Icons with tooltips.

| Frame | Steps between |
| --- | --- |
| Drawn, or chosen | Approve This Design. It opens the approve box, which makes the story |
| Its choice is open | "Choose B", the tooltip's note is what the option costs |
| Approved | Take Back the Approval, Open the Story |
| Being built | Open the Story |
| Built, waits for the capture | Capture |
| Built with differences | on "As built": Looks Right, Send Back With a Note |
| Built screen | Copy to Coming Next; What Changed when there is something |

Several chosen (Shift): one toolbar over the last one, Approve only. A frame too small for the toolbar keeps it, over the frame's middle. **[D]**

### Opening, and back: `near / opened`

Enter or a double click makes the page fill the view, on the same canvas, never above 100 %. Enter again, or Try It, gives the frame the pointer and the keyboard, for a design that can be used. Escape goes one step back each time, to the same place, zoom and frame he came from, with the focus on it.

### What was built: `near / as-built`

The line "As built", "#52, 14:20", under the design: the captured screen, or the Tester's picture where there is none. Each state says "Matches" or "2 differences". The chosen one has its differences beside it and the steps Looks Right and Send Back With a Note, which writes there.

### What changed: `near / what-changed`, `near / what-changed-long`

"What Changed" of a proposal opens its list beside the frames, the product's `Differences` as it is: "Changed from the built screen", then "Styles of this page". The built screen and the proposal stay where they stand, one above the other.
The list lies in the view, not on the sheet: at the right of the frames, or at the left where there is more room, as tall as the view allows, and it scrolls in itself. Code is coloured and cut at the edge. "The product changed since" stands first when it is so. It follows the frame that is chosen; Escape or its cross closes it and gives the focus back to the frame.

### Earlier drawings: `near / earlier`, `near / no-earlier`

"Earlier Drawings" of the frame's menu puts the drawing before this one in the frame's own place, at the same size. Over it: Earlier, "2 of 4", Later, Bring Back, Back to Now. Under it when, who, and the note. Going back and forth in one place shows what moved; the list of versions, the slider and "Side by side" go.

- "1 of 4" is the oldest. Later from the newest earlier one is the drawing of now. ← and → do the same while it is shown; Escape is Back to Now.
- Bring Back is there where the page can be changed. The drawing of now is kept as an earlier one.
- Without one: Earlier and Later are off, "Now" stands between them, and under them "No earlier drawings on this computer. Git has those that were committed." When they can't be read: "The earlier drawings could not be read", with the reason.
- A component or an asset has the same, without Bring Back, and "No earlier version of this design is kept".

### Comments

Pins stand on their frames. A press opens the thread there, `C` writes on the chosen frame, `N` and Shift+N go through all open ones, across the whole canvas.

### States

- **loading**: the places and names are there at once, from `page.json`; every frame is a sheet until its picture comes. No spinner over the canvas. Only while the book itself is read: the spinner of today.
- **empty** (`whole`): "No designs yet", "Ask an agent for a design, or bring your own. Every page finds its place here.", "Add Designs…", "Find Screens". No list, no tools.
- **cannot-be-drawn**: in the frame's own place and size, "This drawing can't be shown", the reason, "Open File". Under 200 px wide only the `warning` icon. A page whose `page.json` can't be read stands as one sheet of 1,400 × 828 with "This page can't be read. Nothing on it was changed." **[D]**
- **narrow**: the list is the strip of today with a letter per band; a press flies there. The story is one line, cut.

## 4. Moving about

The tools keep their place, bottom middle: Comment, Add Designs…, the zoom in percent with its menu, and "Fit Width" (`maximize`).

| | Mac | Windows, Linux | Action |
| --- | --- | --- | --- |
| Scroll | two fingers | wheel; Shift and wheel to the side | |
| A view on, a view back | Page Down, Page Up | the same | |
| Top, end | Home, End | the same | |
| Pan | Space and drag, middle button | the same | |
| Zoom | pinch, ⌘ and scroll | Ctrl and wheel | |
| Zoom In, Zoom Out | ⌘= ⌘- | Ctrl+= Ctrl+- | `factory.design.zoomIn`, `zoomOut` |
| 100 % | ⌘0 | Ctrl+0 | `factory.design.actualSize` |
| Fit Width | ⇧1 | Shift+1 | `factory.design.fit` (title "Design: Fit Width") |
| Zoom to the Selection | ⇧2 | Shift+2 | `factory.design.fitSelection`, new |
| To the next frame | arrows | arrows | |
| Choose more | ⇧ and a press | Shift and a press | |
| Open | ↵ | Enter | |
| Approve | ⌘↵ | Ctrl+Enter | `factory.design.makeTask` |
| Find in Designs | typing in the list, or its icon | the same | `factory.design.findPage` |

All but `fitSelection` exist. ⇧1 and ⇧2 are read by `Canvas.tsx` itself today: move both to the keymaps, all of them, under `factoryDesignCanvas`, so they can be changed.

- **Scrolling** at the opening width goes straight down: a small sideways part of the gesture is dropped while the sheet fits the view. The sheet stops at its edges; there is no empty space to get lost in. A scrollbar shows how far he is. **[D]**
- **Zooming** keeps the point under the pointer. From 5 %, as today.
- **Arrows** go to the nearest frame in that direction by its middle; down from a built screen is what it becomes. With nothing chosen the first arrow takes the frame nearest to the middle. A frame out of view comes into view by the smallest move. They no longer pan; pressing at an edge does nothing.
- **Tab** goes from the list to the canvas, to the chosen frame's toolbar, to the tools. The focus is visible on the frame and is not the same as the outline: `near / keyboard`.
- **Flying** (a press in the list, a found page, a band's name): 200 ms, straight; with reduced motion at once. It fits the target, never above 100 %. A press on a feature's row still unfolds it.
- **Kept**: the frame nearest to the middle, its offset and the zoom, per project on this computer. The first time, or when that frame is gone: the top of the book, the sheet as wide as the view. When the window changes its width, a sheet that filled it fills it again. **[D]**

### Find: `find / usual`, `find / there`

The product's Find in Designs, over both shelves now. Typing changes the list only, the canvas stays. ↑ ↓ move in the list. Enter or a press flies there, chooses the frame and leaves the field open. Escape clears the field; again closes it and goes back to where he was before the search. **[D]** Nothing: "Nothing found".

## 5. Far out and near: what a frame is

Only frames in view, and half a window around it, are in the page at all.

| Zoom | A frame is |
| --- | --- |
| under 12 % | an `<img>` of the kept picture |
| from 12 % (`LEAST_LIVE_ZOOM`) | the live drawing for the 24 nearest to the middle (`MOST_LIVE`), the kept picture for the rest |

While he pans or zooms nothing turns live; it does 150 ms after he stops. The picture stays under a live drawing until that is painted, so nothing flashes.

**Kept pictures**: 320 px wide, one for each drawing and theme by the drawing's digest, in the app's cache, never in the project. Made in the background, one at a time, while nothing is moving, nearest first; a hidden view draws it and the platform takes the picture
(`browser_macos.rs` has `snapshot`). At most 100 MB, oldest use goes first. Until there is one, a sheet. No agent and no capture is needed for it.
**To prove first**: that a hidden view can be taken on all three platforms. If not on one, a frame below 12 % is a sheet there.

**Small windows** share the 24 live drawings with the large canvas. One that is out of view has nothing in it but its height. In a chat a window shows kept pictures, and turns live when he presses in it. **[D]**

**Must hold** (`pnpm perf`, on a book of 1,500 states): a pan or zoom frame within the budget of the canvas today; the first view, with sheets, under 300 ms; at most 400 elements for frames; scrolling the whole book from top to end never waits for a drawing, a kept picture or a sheet is there; no more memory after flying to 100 places than after 10.

## 6. Agents: `follow / usual`

Nothing here asks an agent for anything. All of it comes from the design tool calls it makes anyway (`present`, the frame's holder) and from the files.

- **Follow off**: a frame that is being drawn has the spinner and "Being drawn", as today. No cursor, nothing moves.
- **Follow on** (the switch in the status bar): the agent's cursor with its name, on the frame it reads or draws; that frame is outlined; the canvas flies there when the agent goes to another frame, at most every 2 s. **[D]** A drawing appears as far as it is written.
- When he pans, zooms or chooses something, the canvas stays with him, as Follow does elsewhere; the switch brings it back.
- **New since he looked**: a dot on the frame's corner, tooltip "New since you looked", and on its row in the list. A frame is looked at once it was at least 200 px wide in view for 2 s, or was opened. Kept per project on this computer, by digest. On the first day nothing is new. It does not need Follow. **[D]**

## 7. The Book view: what is left of it

In the owner's picture the list says "Screens 0" over hundreds of screens. `BookList` counts `entries` of the kind; the grid beside it showed the built **frames**, which need no entry. Rule: **the number is what a press shows.**

- **Screens** = built frames, and entries of the kind Screens that are on no built page, without the retired ones. openidea today: 539. A press opens the canvas at the first built band.
- **Components**, **Assets** = their entries; a press opens the canvas at their band. Where there are none the number is left out, never "0".
- **Colours, Typography, Spacing** open their lists, as built.
- "37 entries" in the bar counts entries only and stays. Searching in the Book still lists screens and components, as rows that fly to the canvas. **[D]**

## 8. To prove

1. The same book gives the same places twice, and in Rust and in the app. No two frames touch, for the books in `fixtures/` and openidea's own.
2. At the opening width no frame passes the sheet's edge, and the wheel alone, downwards, brings every state of the book into view once.
3. In every view, at every zoom from 5 %, the design at the top left has its name on the screen.
4. The wheel over a small window scrolls the page around it until the window was pressed.
5. A page exported alone is placed as before.
6. Adding a page above what is in view moves nothing on the screen.
7. Every built screen with a proposal has it directly below, also from another band.
8. The whole way without a pointer: find, fly, choose, approve, open, back to the same place with the focus.
9. With Follow off, an agent that draws moves nothing. With it on, no call and no token more than without.
10. Data from before: the remembered zoom per page is left alone; the canvas starts at the top. `factory.design.decide` with a page and a step still works, for links in old messages, and goes to the place in section 0.
