# Inventory of every design

Taken on 27 December 2026, about 22:00 UTC, before anything is moved into the design book. Counts come from a script over
the board files, except where a line says otherwise. "Folder" is the folder under `design/`. "Canvas" is a Claude Design
canvas. "Newest copy" says where to convert from. Azure view is being drawn while this is written, so its numbers will move.

**In short**

- 21 topics: 19 folders and 2 designs that exist only as a canvas. 786 current boards.
- The newest copy is in the repository for 17 topics (Work board as sources, not boards), on another branch for Azure view, on a
  canvas for 2 topics, and split between the two for Software factory.
- The repository copies are the clean ones. Nine canvases still hold real names or keys, and must not be copied over the folders.
- Switches are on Azure view, 15 older boards, and Work board (theme only). Many more change when clicked.

## 1. Topics

All folders are the same on `design/book` and `dogfood`. Every `canvas.json` says format version 3. "Same" under *Newer*
means every board and `canvas.json` are identical by checksum. Open threads are comment threads not marked resolved; most
of them were answered but never closed. The date is the canvas's last change, in UTC.

| Topic | Folder, newest copy | Canvas | Boards: folder / canvas | Newer | Pages and rows | Other material | Threads: open / all | Made | Hard to convert |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Symbol hover card | `symbol-hover-card`, `dogfood` | Richer symbol hover card | 10 / 10 | Same names. 5 differ only by a person's name, cleaned in the folder: Command, Compact, Inspector, Lens, Main. Use the folder. 6 Dec | 1 page, 2 rows | none | 0 / 1 | By hand | A1 to A4 import `Main` with a density |
| Hover card in every case | `symbol-hover-card-scenarios`, `dogfood` | Agents tool window — scenarios (the title is wrong; it holds the hover cards) | 20 / 20 | Same names. 4 differ only by a person's name: MasterAnatomy, MasterBlame, MasterLinks, MasterMethod. Use the folder. 8 Dec | 1 page, 1 row | none | 0 / 11 | By hand | Nothing special |
| Agent workbench | `agent-workbench`, `dogfood` | OpenIDEA Agent Workbench | 9 + 3 / 9 | Same names. EditorAsk and Spec differ only by a person's name. Use the folder. 7 Dec. Only in the folder: DeepLinks, MissionControl, Trace | 2 pages (Spec, Screens), 1 row | `other-screens` (3 boards) | 0 / 2 | By hand | `Spec` imports the 8 other boards |
| Claude live session | `claude-live-session`, `dogfood` | OpenIDEA · Claude live session | 4 / 4 | Same. 8 Dec | 1 page, no rows | none | 0 / 0 | By hand | Timers in Main |
| Built-in browser and reading mode | `browser-and-reading`, `dogfood` | Built-in browser & reading mode | 10 / 10 | Same. 8 Dec | 4 pages, 4 rows | none | 0 / 25 | By hand | Clickable |
| Ticket to pull request | none | Ticket to PR Flow in OpenIDEA | 0 / 18 | **Canvas only.** 9 Dec | 1 page, 5 rows | 2 sticky notes | 0 / 16 | By hand, as far as can be seen | Every board needs cleaning. Boards are plain HTML, no holes |
| Chat request dock | `chat-request-dock`, `dogfood` | Chat request dock | 6 / 6 | Same names. Cards, Main, Reports differ only by a ticket key. Use the folder. 15 Dec | 1 page, no rows | none | 0 / 2 | By hand | `Dark` imports `Main` |
| API testing | `api-testing`, `dogfood` | API testing in Endpoints | 42 / 42 | Same. 16 Dec | 7 pages, 7 rows | none | 9 / 9 | By hand, or by a script that was not kept | Nothing special: plain HTML, 12 boards with a hole or two |
| Run toolbar | `run-toolbar`, `dogfood` | Run toolbar overhaul | 3 / 3 | Same. 16 Dec | 1 page, no rows | none | 0 / 0 | By hand | Clickable |
| Recent sessions, notifications, usage, run | `recent-sessions`, `dogfood` | Recent sessions quick switch and Sessions window | 7 / 7 | Same names. Main, NotifyStatus, SessionsWindow differ only by a project name. Use the folder. 17 Dec | 4 pages, 2 rows | 3 sticky notes | 16 / 24 | By hand | Clickable |
| Browser tabs | `browser-tabs`, `dogfood` | Browser tabs per workspace | 8 / 8 | Same. 17 Dec | 1 page, 1 row | none | 5 / 5 | By hand | Nothing special |
| Session switcher | `session-switcher`, `dogfood` | Unified Session Switcher | 15 / 15 | Same. 17 Dec | 2 pages (In the app, Earlier sketches), 2 rows | 10 sticky notes | 0 / 22 | By hand | 9 boards are under 1 KB and import `Ide` with one of 9 variants |
| Follow and handover | `follow-and-handover`, `dogfood` | Follow mode and handover | 20 / 20 | Same. 21 Dec | 1 page, 3 rows | none | 1 / 1 | By hand, on shared markup | 14 boards play by themselves over time |
| Renew, driven by Claude | `renew-driven-by-claude`, `dogfood` | Renew in OpenIDEA, driven by Claude | 1 / 1 | Same. 21 Dec | 1 page, no rows | none | 0 / 0 | By hand | A playable scene with timers |
| Top and bottom bars | `top-and-bottom-bars`, `dogfood` | OpenIDEA top and bottom bars | 10 + 5 / 10 | Same. 22 Dec. Only in the folder: AccountBottom, AccountTop, Backgrounds, Moments, NowAndAfter | 1 page, no rows | `other-screens` (5 boards) | 4 / 5 | By hand | 2 pictures of one `other-screens` board are only on the canvas. Boards up to 270 KB |
| Game factory, first idea | `game-factory-first-idea`, `dogfood` | Game factory in OpenIDEA | 11 / 11 | Same. 23 Dec | 1 page, no rows | `critique.md` | 3 / 3 | By hand, on shared markup | 9 boards show 10 pictures that are only on the canvas |
| Software factory | `software-factory`, `dogfood` for most, the canvas for 12 boards | OpenIDEA Software Factory | 84 + 31 / 115 | **Both have something.** See section 2. Canvas 22 Dec 19:05, folder 22 Dec 16:07 | 3 pages (One way for agents, Software factory, Earlier rounds), 16 rows | `first-round` (31 boards), `canvas-source`, 7 documents, `build/` (plans and reports) | 30 / 31 | 84 by `canvas-source/v2/build.py`, with `kit.py` and `s_*.py`. The first round has older scripts, `gf_base.py` and `gf_screens.py` | 23 first-round boards show 8 pictures that are only on canvases |
| Work board | `work-board`, `dogfood`, as sources only | Work board redesign (current), and Work board proposal: one task page, Factory with Health (merged into it) | 0 / 175, and 137 on the proposal | Sources and canvas should match: both 25 Dec. All 175 board names are in the sources. The folder's `canvas.json` is **old**: 51 boards, from 22 Dec. The proposal is older (24 Dec) and all its 137 names are on the redesign | 1 page, 37 named sections (proposal: 26) | `canvas-source` | 56 / 64, and 16 / 22 on the proposal | `canvas-source/build.mjs`, with `boards*.mjs`, `logic/`, `src/` | Every board is over 1 MB. See section 6 |
| Welcome and create | none | OpenIDEA welcome and create flow | 0 / 32 | **Canvas only.** 24 Dec | 2 pages (Islands Dark, Islands Light), 4 rows each | none | 3 / 4 | By a script that was not kept, as far as can be seen: 16 screens, each drawn dark and light | Clickable. 12 boards need cleaning |
| Game studio | `game-studio`, `dogfood` | OpenIDEA Game Studio | 76 / 76 | Same. 26 Dec | 1 page, 11 rows | `canvas-source`, `HANDOVER.md`, `RECOMMENDATIONS.md` | 4 / 5 | `canvas-source/build.py`, with `kit.py`, `align.py`, `words.py`, `s_*.py` | 9 pictures by canvas address; the files are in `canvas-source/pics`. Links to DesignBook and PlanTalk lead nowhere |
| Azure view, Popups, Review, Agents followed | `azure-view`, branch `design/azure-view-round-2`, not all committed | Azure view in the factory board (being drawn now) | 186 / 186 there, 22 on `dogfood` | The names match on both sides. Contents were not compared. The folder's `canvas.json` has two more rows than the canvas. 27 Dec | 4 pages: Live in the board 38 boards, Popups 60, Review 49, Agents followed 39. 36 rows in the folder | `canvas-source` (briefs, kit, facts, reviews, reports, checks), README | 9 / 11 | By hand on a shared kit; `wrappers.py` writes a few tiny boards | Up to 228 states on one board. 11 boards import another. See section 6 |

Two boards are on `dogfood` but were removed in the Azure round: Needs and Review. They are the design needs and the review
of the first round, and their text lives on in `canvas-source/NEEDS.md` and `REVIEW.md` on that branch.

## 2. Canvases newer than the repository

1. **Ticket to PR Flow in OpenIDEA**: 18 boards, no folder.
   Main, Stage1-Ticket, Stage2-Plan, Stage3-Build, Stage4-PR, Stage5-Review, Stage6-Diff, Loop-BackToBuild, Track1-Panel,
   Track2-Ticket, Track3-Tagging, Track4-Review, Track5-Switcher, Net1-Local, Net2-Remote, Net3-FullWidth, Net4-Json, Term1-Color.
2. **OpenIDEA welcome and create flow**: 32 boards, no folder.
   Main, WelcomeNeeds, WelcomeTyped, WelcomeEmpty, New, NewQuestions, NewTemplate, NewClone, NewRemote, Switcher, SwitcherUrl,
   HttpFlow, HttpFailed, HttpSource, HttpEndpoint, HttpFile, and each of these again with `Light` at the end.
3. **OpenIDEA Software Factory**: 71 of 115 boards differ, by styles only in the 12 that were compared line by line.
   - One change is only on the canvas: the strip that shows a task's steps is 32 px high there and 60 px in the folder and in
     `kit.py`. 12 boards show that strip: CoinTask, ManualEdits, OneLive, OneOther, OneWide, TaskBuilding, TaskDark,
     TaskInterrupted, TaskReturn, TaskScope, TaskSmall, TaskTesting. OneLive, OneOther and OneWide were checked and have it.
   - Other boards on the canvas carry an older shared style sheet than the folder. For those the folder is newer.
   - Simplest: convert from the folder, with the 32 px strip put in.
4. **Work board redesign**: its boards are not in the repository. The sources that make them are, and they are the clean copy.

## 3. Totals

| | Boards | Bytes |
| --- | ---: | ---: |
| In folders on `dogfood`, without Azure view | 375 | 35,901,104 |
| Azure view, newest branch | 186 | 19,917,224 |
| Only on a canvas: Ticket to pull request (18), Welcome and create (32) | 50 | 1,999,845 |
| **Files that can be read today** | **611** | **57,818,173** |
| Work board, built from sources | 175 | about 237 MB, by its README |
| **All current boards** | **786** | about 295 MB |

- Topics: 21. Canvases: 22, all of them Design canvases. Work board has two.
- The proposal's 137 boards are not in the total: every one is on the redesign under the same name.
- Boards only on a canvas, with no board and no source in the repository: 50.
- Boards only in history: 42 files.
  - 32 rendered Work board boards of 22 December, 10.7 MB. 28 have names that exist nowhere now: Busy, Light, PartAsk,
    PartBuild, PartChecks, PartHistory, PartPlan, PartTest, TalkBack, TalkJira, TalkReview, Task1 to Task6, Ticket, TicketCode,
    TicketFollow, TicketHanded, TicketPr, ToolChanges, ToolCoverage, ToolDebug, ToolEndpoints, ToolFlow, ToolPr. The other 4
    are older versions of boards still on the canvas: Browser, Design, Main, TicketOffline.
  - 10 Azure boards, on the round 2 branch: AppLight, AzureLight, ConfigLight, EditorLight, EverywhereLight, IncidentLight,
    PipelineLight, ResourcesLight (the theme became a switch), PopSearchIdea, PopSwitch (merged into search).
- Named in the old Work board `canvas.json`, but with no file anywhere: DesignCanvas, DesignEmpty, DesignHistory,
  DesignScreen, FileView, LightChanges, LightDesign, LightFlow, LightTalk, LightTask, PartLimit, PartMerge, PartStuck.
- No board, `canvas.json`, mockup or wireframe was ever committed outside `design/`.

The largest boards of all are on the two Work board canvases: about 1.83 MB each on the proposal and 1.41 to 1.52 MB on the
redesign. They hold nearly the same prototype, so a top ten of them says nothing. The largest ten of the rest:

| Board | Topic | Bytes |
| --- | --- | ---: |
| TooBig | Game studio | 641,736 |
| AssetGenerate | Game studio | 600,986 |
| PrNarrowSmall | Azure view | 575,797 |
| AssetKeeper | Game studio | 433,060 |
| Assets | Game studio | 403,018 |
| GameExperiments | Game studio | 392,597 |
| AssetBoat | Game studio | 346,974 |
| AssetBoatDark | Game studio | 346,959 |
| PrDocked | Azure view | 342,965 |
| PlanReadiness | Game studio | 338,760 |

## 4. Families

Order is by canvas dates and READMEs. Where the link is only a likeness of subject, it says "related".

1. **The factory and the Work board**: Game factory, first idea (21 Dec) → Software factory, first round (page Earlier rounds)
   → Software factory → its page One way for agents → Work board, first version (22 Dec, history only) → Work board proposal
   (merged) → Work board redesign (25 Dec) → Azure view, page Live in the board (26 Dec, now).
2. **Games**: Game factory, first idea → the sample game in Software factory → Game studio (26 Dec). Renew, driven by Claude
   (21 Dec) is related.
3. **Watching an agent work**: Agent workbench (7 Dec) → Claude live session (8 Dec) → Follow and handover (21 Dec) → the Follow
   sections of Work board → Azure view, page Agents, followed.
4. **Hover card and popups**: Symbol hover card, six options (6 Dec) → Hover card in every case, the chosen one (8 Dec) → Azure
   view, page Popups.
5. **Tickets and review**: Ticket to pull request (9 Dec) → tickets and pull requests on Work board → Azure view, page Review.
6. **Sessions and bars**: Session switcher (started 8 Dec) → Recent sessions (17 Dec) → Top and bottom bars (22 Dec) → the title
   bar and notice sections of Work board. Run toolbar (16 Dec) and the run board in Recent sessions belong here too.
7. **Browser**: Built-in browser and reading mode (8 Dec) → Browser tabs (17 Dec).
8. **Requests and .http files**: API testing (16 Dec) → the Http boards of Welcome and create (24 Dec) → database and API
   requests in Agents, followed (related).
9. **Alone**: Chat request dock (15 Dec), whose questions return in Follow and in Popups (related). Welcome and create.

## 5. What a board is made of

A board is one `.dc.html` file: a head with a title and one script tag for the canvas runtime (`support.js`, not in the
repository), an `<x-dc>` wrapper with the markup, and one logic script.

Counted over the 611 readable files. Work board boards are not in the counts; the three that were opened are described below.

| Construct | What it is | Folders (375) | Azure (186) | Canvas only (50) |
| --- | --- | ---: | ---: | ---: |
| `<x-dc>`, `<helmet>`, logic class, `data-props`, `$preview` size | The fixed skeleton. `$preview` is the preferred width and height | 375 | 186 | 50 |
| `{{hole}}` | A value from the logic, by name. Never an expression | 75 | 186 | 32 |
| `sc-if` | Shown or not | 53 | 177 | 32 |
| `sc-for` | Repeated for a list | 45 | 179 | 32 |
| `dc-import` | Another board placed inside, with values given to it | 15 | 11 | 0 |
| `x-import` | A design system component | 0 | 0 | 0 |
| Click and input handlers | `onClick="{{name}}"` and others | 55 | 178 | 32 |
| Own state (`setState`) | Changes when used | 51 | 180 | 32 |
| Timers | Plays by itself, or delays | 26 | 153 | 10 |
| Reads the page or window | `document`, `window` | 14 | 83 | 9 |
| Switches with options | See below | 15 | 186 | 0 |
| Link to another board | Moves the player to that board | 201 | 85 | 22 |
| Real form fields | `input`, `textarea`, `select` | 107 | 170 | 40 |
| Inline SVG | Icons, maps, scenes | 342 | 181 | 33 |
| `<img>` by canvas address | The picture is not in the file | 105 | 0 | 0 |
| `data:image` | Small pictures written into the styles | 1 | 121 | 0 |
| CSS variables | Colour names | 256 | 181 | 32 |
| `@keyframes` | Motion | 216 | 180 | 0 |
| `@media` | Width or reduced motion | 245 | 180 | 0 |
| `position: fixed` | Sticks to the window | 0 | 72 | 0 |
| Google Fonts link | Inter and JetBrains Mono, and Source Serif in 4 boards | 369 | 186 | 50 |

Not used at all: embedded frames, video, a drawing canvas, fonts inside the file, picture slots, extra script tags,
`prefers-color-scheme`.

**Switches.** They are entries of `data-props` with an editor. 201 of the 611 boards have at least one with options.

- `theme` (Islands Dark, Islands Light) is on 197: all 186 Azure boards and 11 older ones (Chat request dock, Claude live
  session, Run toolbar). The 175 Work board boards have it too, going by the two that were opened.
- Azure boards add `show` (which moment or popup is open, 4 to 8 options and more), `sub`, `moment`, `position`, `place`,
  `view`, `threads`, `card` and some used once. 122 of the 186 have more than the theme.
- Older ones: `variant` with 9 options (Session switcher, Ide), `density` with 4 (Symbol hover card, Main), `moment` with 5 (Top
  and bottom bars, Main and MainCompact).
- States at most, all switches multiplied: 45 in the 15 older boards, 1,810 in Azure (905 in one theme), 350 for Work board.
  **2,205 in all**, or about half of that in one theme. The largest single boards: PopData 228, Editor 80, Map 72, PopProject 52,
  Settings 50, Access 50, Compare 48. Many combinations may show nothing new.
- Clicking makes more states than this. 263 readable boards hold state of their own. They cannot be counted by reading.

**Names, captions and sizes.** A board's caption, place, size and page are in `canvas.json`, not in the board. The board's own
`<title>` often says something shorter. Rows are `title1` notes above the boards; Work board uses named `section` boxes instead.
Notes on the canvas (stickies) are in `canvas.json` only. Older boards have a fixed pixel width and height on the outer
element. Newer ones fill what they are given (`expand` in `canvas.json`) and take their size from there.

**Dark or light.** Five ways, by age: colours written straight into each element; a class on the outer element (`t-dark`); a
second board with `Light` or `Dark` in its name; a `theme` switch that sets a class; a `theme` switch that sets `data-theme` on
the outer element (all of Azure).

**Oldest against newest.** Looked at: Symbol hover card, Lens (6 Dec, 4 KB, fixed size, colours in place, no logic to speak of),
Follow and handover, Main (21 Dec, 77 KB at most in that topic, fixed size, a script that plays steps and answers messages), and
Azure view, Main (27 Dec, fills its window, two switches, the IDE's own colour names, imports the map). The skeleton never changed.
What grew is the shared style sheet and icon set copied into every board, the logic, and the switches. Boards made by the Python
kits (Software factory, Game studio) are large but plain: no holes, no state.

**Work board boards.** Each is the whole prototype, opened at one place. They use holes, `sc-if`, `sc-for`, state, timers, a theme
switch and `data:image`. The 32 of 22 December were smaller, about 335 KB each, 11 of them with pictures.

## 6. What makes conversion hard

- **The logic has to be run.** 293 of the 611 readable boards have holes, and so do all Work board boards. Without the canvas runtime
  they show `{{name}}`. The book holds still HTML, so each state has to be rendered first. The other 318 can be taken almost as they are.
- **Work board is over 1 MB a board.** Render from `canvas-source` and keep only what is on screen, not the prototype behind it.
- **Pictures that are not in the repository.** 33 boards show 20 picture addresses, 12 different pictures by checksum. They
  are still on the canvases Game factory in OpenIDEA (10, of which 8 are used again by Software factory) and OpenIDEA top and
  bottom bars (2). Save them before the canvases go. Game studio's 9 are in `canvas-source/pics`, one more there is unused.
- **26 boards import another board**: 9 in Session switcher, 4 in Symbol hover card, Agent workbench Spec, Chat request dock Dark,
  and 11 in Azure (Map in 6, PrDocked in 2, Azure, Main, PrSession). Draw the inner board in place.
- **Fonts from the web** in 605 boards. The app has its own copies of the fonts it uses; Source Serif is the one to check.
- **Links between boards** in 308 boards. They need the book's own way to point at a frame, or they go.
- **States**: choose per board which ones are worth a frame. Taking all 2,205 would bury the book.
- **Motion** is lost in a still. It matters most in Follow and handover, Renew, and the Motion sections of Work board.

## 7. Needs cleaning

Something that looks like a real person, ticket key, organisation, host, email address or id is in these. Values are not repeated here.
The scan looked for patterns and a few known words, so a person should still look at each canvas-only board once.

- Ticket to PR Flow in OpenIDEA: **all 18 boards**, and one sticky note.
- OpenIDEA welcome and create flow: Main, WelcomeNeeds, WelcomeTyped, WelcomeEmpty, Switcher, SwitcherUrl, and their six `Light` twins.
- Work board redesign and its proposal: the three boards opened have ticket keys, and all boards share the same data. The sources
  in the repository are clean.
- Canvas copies of boards whose folder copy is already clean: 5 in Richer symbol hover card, 4 in Agents tool window — scenarios,
  2 in OpenIDEA Agent Workbench, 3 in Chat request dock, 3 in Recent sessions quick switch and Sessions window. Names in section 1.
- Comment threads were counted only. Some quote text from the boards above, so do not copy them over unread.
- In the repository's own boards nothing was found, except Azure host names in FollowRuns, Pipeline, Registry and Network that look
  made up but could not be told apart from real ones.

## 8. Documents that are not boards

The base of the book:

- `DESIGN.md`: colours, type, layout, components, what to do and not to do
- `PRODUCT.md`: who it is for, principles, accessibility
- `.impeccable/design.json`, `.impeccable/config.json`: the design system as data, and the checker's exceptions
- `docs/en/contribute/guidelines/ui.mdx`: the rules in code
- `src/styles/tokens.css`: the source of truth for colours and sizes; `src/styles/fonts.css`, `src/styles/global.css`
- `src/platform/themes.ts`: the built-in themes (Islands Light, Islands Dark, High Contrast, Solarized Light, Solarized Dark);
  `src/workbench/theme.ts`, `src/editor/core/cm/theme.ts`, `src/features/terminal/theme.ts`
- `plugins/themes.md`, `docs/en/guide/themes.mdx`, `docs/en/plugins/guides/themes.mdx`, `docs/en/plugins/guides/icon-themes.mdx`,
  with the Chinese pages beside them
- `src/ui/icons.tsx` and `src/ui/`: the icons and parts as built

Belonging to a topic: `design/README.md`; Software factory's `design-decisions.md`, `design-requirements.md`,
`design-interaction-notes.md`, `design-inventory.md`, `operating-model.md`, `implementation-plan.md`, `STATUS.md` and `build/`; Game
studio's `HANDOVER.md`, `RECOMMENDATIONS.md` and briefs; `critique.md` of the first game idea; Work board's README; Azure view's README and
`canvas-source` documents on its branch.

## 9. Not found or not sure

- Whether the Work board sources build exactly what is on the canvas. Nothing was built. The names match, the contents are unchecked.
- `design/work-board/README.md` says the folder's `canvas.json` differs from the canvas in one section name. It does not match: it has
  51 boards and no sections. The new one was probably meant to be committed and was not.
- Whether the Azure folder or its canvas is ahead, board by board. Only names and pages were compared, while both were changing.
- 59 of the 71 differing Software factory boards were not opened. The 12 opened differ in styles only.
- Whether the 13 Work board boards with no file can be rebuilt from the sources in history.
- Whether a script made API testing, Welcome and create, Follow and handover. None is in the repository or its history.
- Which open threads still matter.
- Previews and research that Software factory's documents point to are in another repository, which was not opened.
- Canvases outside the 22 given were not searched for.
