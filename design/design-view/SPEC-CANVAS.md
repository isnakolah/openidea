# The endless canvas: the whole design book in one place

Build spec. Drawn in `.openidea/design/next/design-view-canvas` (`page / frame / state` in each heading). The drawings were checked as
files and never seen rendered: where one differs from the product's own part in spacing or colour, the product's part wins.
**[D]** marks a rule the drawings do not show, settled here. Texts are word for word; each needs `en.json` and `zh.json`.

The owner: "this should be the way claude shows its design, like an endless canvas with the pages well placed and all".

It replaces, in `SPEC.md`: 3.1 (the head, on the shelf and in a feature), 3.4, 3.5, and the pages `design-view-shelf` and
`design-view-feature`, which are taken out of Coming Next. `design-view-big` stands beside it, open: section 9. The list, the story, approving, the board and the opened design stay as they are built.
`design-view-answers` and `design-view-after` still show the canvas from before behind what they are about: take the words from them, the canvas from here.

## 1. What is the product's and what is new

| Kept | From |
| --- | --- |
| Pan, zoom, wheel, pinch, Space, pins, cursors, drawing only what is near | `Canvas.tsx`, `viewport.ts` |
| Bands' titles with their step, picture buttons, marks | `Overview.tsx` (`Heading`, `PictureButton`) |
| The list, its filter chips, its search field, its strip | `PageTree.tsx`, `SideList.tsx` |
| Standings and steps | `standing.ts` |
| An opened page, options compared, what changed, comments | `PageCanvas`, `ChoiceCanvas`, `Comparison` |

| New | |
| --- | --- |
| One placement for the whole book | `crates/ide-design/src/place.rs`, used by the app and by `design canvas` |
| Kept pictures of drawings, and the far layer | section 5 |
| Actions over the chosen frame | the existing steps in a `Toolbar` |
| Arrows between frames, the dot for what is new, the canvas goes along with Follow | sections 4, 6 |

Gone: the switch "Built / Coming Next" of the Canvas view (one canvas has both), the page head on the shelf and in a feature (the band's title has its
step and story), "Select and move" in the tools (nothing is moved here). The head stays in an opened page.

## 2. Placement: `whole / usual`, `near / usual`, `near / proposal`

Worked out from the book alone, never dragged, never saved. The same book gives the same places on every computer. An agent that adds a page gives no position.
`x` and `y` in `page.json` count only on the page when it is opened, as today.

The rule starts from the one in `canvas.rs` (a line per row, states left to right, 80 between them, titles above) and adds what a whole book needs.
Move it to `place.rs`; `canvas.rs` then only writes the boards. A page published alone comes out as today: test it against a fixture.

1. **Band** = a group of the book. Those with a page in Coming Next stand first, then the rest; both in the order of `book.json`. Pages without a group: "Other", last.
2. **In a band**, its pages in book order. A part (row title of the feature) starts a new line. Pages stand beside each other while they fit in 24,000; then a new line begins.
3. **In a page**, one *stack* per screen. Stacks stand beside each other and wrap at 24,000 too.
4. **A stack**: the built screen, its states left to right; under it what it becomes (`becomes`), its states left to right. Options stand on one line, A before B, 160 between them. Several proposals for one screen stand under each other. **[D]**
5. **A built screen of another band** is shown again above its proposal: the feature stays whole, and the original does not move when somebody proposes something. The original carries a small mark `arrow-right`, tooltip "Tip at checkout is coming. Go there". **[D]**
6. **A new screen** is a stack of its own, after those with something built.
7. **The bands** fill columns from the top, in their order; the number of columns (1 to 8) is the one that shows the whole book largest in a 3:2 window. **[D]**

Distances at 100 %: states 80, screens 160, lines 120, pages 240, bands 1,500, columns 2,600; above a band 700, above a page 150. A line is as tall as its tallest frame, all tops in line. One state wider than 24,000 stands alone.

openidea's own book today: 310 pages, 1,421 states → 88,000 × 73,000 in 3 columns, all of it at 0.9 %. So `MIN_ZOOM` becomes 0.005. Placing must take under 20 ms and runs once for each change of the book, not while moving.

When the book changes while he looks, the frame nearest to the middle stays where it is on the screen and everything else is placed around it. Nothing jumps.

## 3. On the canvas

- **Band title**: mark, name, "3 designs", the story on the line under it, its step at the right: Approve with the word, others as icons. A press on the name fits the band. The story is changed there with the double click or "Change the Story" of the menu. **[D]**
- **Over a line of states**: a built one has its name and "Built". A proposal has its mark, name, standing in words, and its step as an icon. Under each frame the name of its state.
- **Options**: the letter on the frame. Open: both at full strength, "Waits for your choice". Chosen: the letter is filled, the caption says "chosen", the other stands at half strength, and nothing moves.
- **Filter chips** of the list fade what does not match and move nothing. **[D]**
- **How much is said** depends on the room on the screen, not on the zoom:

| Width on the screen | Shown |
| --- | --- |
| a band, any | its title, 13 px, cut at its column |
| a page's line under 90 px | no name; the tooltip has it |
| 90 px and more | name; from 200 px also the standing in words, the step and the state names |
| a frame under 36 px | no mark, no pin, no letter |

- **Names, the cost of "On the canvas"** in `design-view-big` ("names only under the pointer and in the list"): here the bands' names keep their size at every zoom, and a page's name stands over it as soon as its line has 90 px.
  Not met far out for the pages: `whole / usual` shows names of bands only, and in `find / usual` the 48 designs of "New look for guests" have no names. There it costs what option A costs, until he zooms in.
- **Long names** (`near / long-names`) are cut at their line's width; the tooltip has the whole name and the standing.

### The chosen frame: `near / selected`, `near / options`

Outlined, with a toolbar over it at the frame's right edge, inside the window: Open (`open`), Comment (`comment-add`), then the steps its page has today, then More (`more`): the frame's menu of today. Icons with tooltips.

| Frame | Steps between |
| --- | --- |
| Drawn, or chosen | Approve This Design. It opens the approve box, which makes the story |
| Its choice is open | "Choose B", the tooltip's note is what the option costs |
| Approved | Take Back the Approval, Open the Story |
| Being built | Open the Story |
| Built, waits for the capture | Capture |
| Built with differences | Compare with What Was Built |
| Built screen | Copy to Coming Next; What Changed when there is something |

Several chosen (Shift): one toolbar over the last one, Approve only. A frame too small for the toolbar keeps it, over the frame's middle. **[D]**

### Opening, and back

Enter or a double click opens the page as today. Escape there, with nothing else to close, comes back to the same place, zoom and frame, with the focus on it. The path in the head does the same for its band.

### Comments

Pins stand on their frames. A press opens the thread there, `C` writes on the chosen frame, `N` and Shift+N go through all open ones, across the whole canvas.

### States

- **loading**: the places and names are there at once, from `page.json`; every frame is a sheet until its picture comes. No spinner over the canvas. Only while the book itself is read: the spinner of today.
- **empty**: "No designs yet", "Ask an agent for a design, or bring your own. Every page finds its place here.", "Add Designs…", "Find Screens". No list, no tools.
- **cannot-be-drawn**: in the frame's own place and size, "This drawing can't be shown", the reason, "Open File". Under 200 px wide only the `warning` icon. A page whose `page.json` can't be read stands as one sheet of 1,400 × 828 with "This page can't be read. Nothing on it was changed." **[D]**
- **narrow**: the list is the strip of today with a letter per band; a press flies there. The story is one line, cut.

## 4. Moving about

The tools keep their place, bottom middle: Comment, Add Designs…, the zoom in percent with its menu, and "Fit All" (`maximize`).

| | Mac | Windows, Linux | Action |
| --- | --- | --- | --- |
| Pan | two fingers, Space and drag, middle button | wheel, Shift and wheel, Space and drag | |
| Zoom | pinch, ⌘ and scroll | Ctrl and wheel | |
| Zoom In, Zoom Out | ⌘= ⌘- | Ctrl+= Ctrl+- | `factory.design.zoomIn`, `zoomOut` |
| 100 % | ⌘0 | Ctrl+0 | `factory.design.actualSize` |
| Fit All | ⇧1 | Shift+1 | `factory.design.fit` (title "Design: Fit All") |
| Zoom to the Selection | ⇧2 | Shift+2 | `factory.design.fitSelection`, new |
| To the next frame | arrows | arrows | |
| Choose more | ⇧ and a press | Shift and a press | |
| Open | ↵ | Enter | |
| Approve | ⌘↵ | Ctrl+Enter | `factory.design.makeTask` |
| Find in Designs | typing in the list, or its icon | the same | `factory.design.findPage` |

All but `fitSelection` exist. ⇧1 and ⇧2 are read by `Canvas.tsx` itself today: move both to the keymaps, all of them, under `factoryDesignCanvas`, so they can be changed.

- **Arrows** go to the nearest frame in that direction by its middle; down from a built screen is what it becomes. With nothing chosen the first arrow takes the frame nearest to the middle. A frame out of view comes into view by the smallest move. They no longer pan; pressing at an edge does nothing.
- **Tab** goes from the list to the canvas, to the chosen frame's toolbar, to the tools. The focus is visible on the frame and is not the same as the outline: `near / keyboard`.
- **Flying** (a press in the list, a found page, a band's name): 200 ms, straight; with reduced motion at once. It fits the target, never above 100 %. A press on a feature's row still unfolds it.
- **Kept**: the frame nearest to the middle, its offset and the zoom, per project on this computer. The first time, or when that frame is gone: the first band fitted, not the whole book. **[D]**

### Find: `find / usual`, `find / there`

The product's Find in Designs, over both shelves now. Typing changes the list only, the canvas stays. ↑ ↓ move in the list. Enter or a press flies there, chooses the frame and leaves the field open. Escape clears the field; again closes it and goes back to where he was before the search. **[D]** Nothing: "Nothing found".

## 5. Far out and near: what a frame is

Only frames in view, and half a window around it, are in the page at all. By the frame's width on the screen:

| Width | A frame is |
| --- | --- |
| under 40 px | a small picture painted into **one** `<canvas>` for the whole view. No element per frame; the pointer is answered from the places |
| 40 px to 12 % zoom | an `<img>` of the kept picture |
| from 12 % (`LEAST_LIVE_ZOOM`) | the live drawing for the 24 nearest to the middle (`MOST_LIVE`), the kept picture for the rest |

While he pans or zooms nothing turns live; it does 150 ms after he stops. The picture stays under a live drawing until that is painted, so nothing flashes.

**Kept pictures**: 320 px wide, one for each drawing and theme by the drawing's digest, in the app's cache, never in the project. Made in the background, one at a time, while nothing is moving, nearest first; a hidden view draws it and the platform takes the picture
(`browser_macos.rs` has `snapshot`). At most 100 MB, oldest use goes first. Until there is one, a sheet. No agent and no capture is needed for it.
**To prove first**: that a hidden view can be taken on all three platforms. If not on one, a frame below 12 % is a sheet there.

**Must hold** (`pnpm perf`, on a book of 1,500 states): a pan or zoom frame within the budget of the canvas today; the first view, with sheets, under 300 ms; at most 400 elements for frames; no more memory after flying to 100 places than after 10.

## 6. Agents: `follow / usual`

Nothing here asks an agent for anything. All of it comes from the design tool calls it makes anyway (`present`, the frame's holder) and from the files.

- **Follow off**: a frame that is being drawn has the spinner and "Being drawn", as today. No cursor, nothing moves.
- **Follow on** (the switch in the status bar): the agent's cursor with its name, on the frame it reads or draws; that frame is outlined; the canvas flies there when the agent goes to another frame, at most every 2 s. **[D]** A drawing appears as far as it is written.
- When he pans, zooms or chooses something, the canvas stays with him, as Follow does elsewhere; the switch brings it back.
- **New since he looked**: a dot on the frame's corner, tooltip "New since you looked", and on its row in the list. A frame is looked at once it was at least 200 px wide in view for 2 s, or was opened. Kept per project on this computer, by digest. On the first day nothing is new. It does not need Follow. **[D]**

## 7. The Book view: the number beside Screens

In the owner's picture the list says "Screens 0" over hundreds of screens. `BookList` counts `entries` of the kind; the grid beside it shows the built **frames**, which need no entry. Rule: **the number is what a press shows.**

- **Screens** = built frames, and entries of the kind Screens that are on no built page, without the retired ones. openidea today: 539.
- **Assets**, and every other kind: its entries, as now. Where there are none the number is left out, never "0".
- "37 entries" in the bar counts entries only and stays.
- A press on **Screens** opens the Canvas at the first built band. The grid of tall cards goes: a wide screen in a tall card left most of its height empty. Searching in the Book still lists screens, as rows that fly to the canvas. **[D]**

## 8. To prove

1. The same book gives the same places twice, and in Rust and in the app. No two frames touch, for the books in `fixtures/` and openidea's own.
2. A page exported alone is placed as before.
3. Adding a page above what is in view moves nothing on the screen.
4. Every built screen with a proposal has it directly below, also from another band.
5. The whole way without a pointer: find, fly, choose, approve, open, back to the same place with the focus.
6. With Follow off, an agent that draws moves nothing. With it on, no call and no token more than without.
7. Data from before: the remembered zoom per page is left alone; the canvas starts at the first band.

## 9. Open, for the owner

1. **"A feature of 48 designs"** (`design-view-big`): on 30 Dec he chose B, "As a wall of cards", before he asked for this canvas. The canvas replaces the wall only on his word. Until then neither is dropped, and a feature of many designs is not built from this spec.
2. May the switch "Built / Coming Next" go, with what is coming placed first? Drawn gone.
3. May Screens in the Book open this canvas, so that its grid of cards goes? Written in section 7, not drawn.
4. Is a built screen shown a second time above its proposal, or does a proposal stand only under the original?
