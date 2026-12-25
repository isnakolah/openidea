# fix1-browser

## The reported fault: the page is lost after leaving the Browser

Closed in code. Unit tests ran and pass; the native web view itself was NOT exercised (see "For testers").

### Every path away from the page, from reading the code

| Path | Before | Now |
|---|---|---|
| **Work bar: from the Browser page to Board (or any view), then Browser** | **Lost, with one click.** The bar marks the person's Browser tabs as "Browser", but its Browser button opened the other Browser view (the running result), often "Nothing is running". Even a click on the marked Browser did that. The page was alive, with no way back to it in the bar. Most likely the reported case. | Browser goes back to whichever of the two was left. A click on the marked one does nothing. More Pages offers the other one ("Watch the Product Run" / "Show the Browser", both existing texts) |
| **More than 5 other pages looked at in the Work tab** (Plan, All Live, designs, Team, Factory pages…) | **Destroyed.** The Browser fell out of the tab's list of 5 kept pages, which counted as closing it: every web view closed | Never dropped: new `keepsState` on an editor kind |
| Tab limit, Browser tab unpinned | Destroyed | Skipped by the limit (`keepsState`) |
| Window shows another worktree of the project, and back | Destroyed, came back as addresses | Pages stay alive; at most 6 in the worktrees left, the oldest beyond that become addresses |
| 13th browser tab opened | Oldest tab closed, even the one on screen or in Work | Never one on screen or in Work; a page the agent is done with goes first |
| Tester finishes, while its page is looked at | Another, fresh page took its place | Same page stays |
| Result A, result B, back to A | A's page was looked up by address: another tab could come, or a new one | Each result remembers its page; never given another result's page |
| Popup over the page, a file or another browser tab chosen in it | Not lost, but the old page flashed over the new one | Stays hidden |
| Popup, menu, tooltip over the page | Still frame, page back 150 ms after; the keyboard was not given back | The page gets the keyboard back, unless the person went on elsewhere |
| Click in another pane, window loses focus | Only focus moves; page untouched | Unchanged |
| Other editor tab, tool window, board and back | Web view hidden in place, not reloaded | Unchanged |
| Lead's window opens or moves | Page follows its place (size observer, and a look every 250 ms) | Unchanged |

### Neighbours fixed
- Typed address was wiped by any click elsewhere, in both Browser views. It stays, per page, until Enter, Escape or the page moves on.
- The person clicks into a result's page: another task that starts running no longer replaces it.
- Cmd+L from inside the page takes the keyboard from the page first.
- **Game**: a running game was stopped by the same list of 5; it has `keepsState` too.

## Files
`src/features/browser/{store,stillFrame,native,pages,index}.ts`, `{BrowserEditor,EmbeddedPage,TabRow}.tsx`; `src/features/factory/board/{WorkBar,BrowserView}.tsx`, `{browserModel,browserActivate}.ts`; `src/features/factory/sample/browserPages.tsx`; `src/features/game/index.ts` (one line); `src/editor/core/{controller,model/tabs}.ts`; `src/workbench/contributions/{editor,browserPages}.ts`. No Rust change, no new texts.

## Tests
New: `src/editor/core/keepsState.test.ts`, `src/features/browser/TabRow.test.tsx`. Added to: `store.test.ts`, `stillFrame.test.tsx`, `WorkBar.test.tsx`, `BrowserView.test.tsx`. All pass. With the "stays hidden" rule switched off, its two tests fail; the other new tests were not run against the old code.
Not run (not allowed): typecheck, lint, format, e2e. `e2e/factory-browser.spec.ts` has one new test (typed address over a change of view).
Fails, not mine: `Board.test.tsx` "tells the number of comments and the status of a ticket apart in Chinese" (another coder's card texts; probably waits for the merge of the Chinese texts).

## Not fixed, with the reason
- Closing the project ends the pages; tabs come back as addresses. Closing the Work tab puts them to sleep (round 2).
- The IDE's own page reloading ends all pages: the new page doesn't know the old views.
- (Hidden pages ended by macOS, and the 12-tab limit: solved in round 2 below.)
- Run "open in browser" may load the app in the person's tab on screen (existing rule; Back returns).
- Coming back from another editor tab, the keyboard is in the pane, not in the page: one click.
- A page that is busy can hold a popup under it until its picture is taken (up to 10 s, existing).

## Design decision
"Browser" stays one entry in the Work bar and means "where I was in Browser". The other of its two pages is in More Pages. No new control, colour or text.

## Integrator
Typecheck, lint, format, `e2e/factory-browser.spec.ts` and the other Work bar specs. Generated files and texts: see round 2.

## For testers: only the installed app can show these
Use a page with a form. Before each: type into a field without sending, scroll down, follow one link and go Back.
What must stay each time: the text, the scroll position, Back/Forward, being signed in, and no reload.
1. Factory project, Work > More Pages > Show the Browser, open the page. Click Board, then Browser. Same page. Click Browser again: nothing changes.
2. From the page open Plan, All Live, Team, Design, and three pages of the Factory view, then Browser.
3. Click in the Lead's chat, type, click the page: it is live at once. Close and open the Lead's window: the page fits its place within a moment.
4. Caret in a field of the page. Open a menu over the page, press Escape: live page, and typing goes on in that field. Again, but close the menu by a click in the Lead's chat: typing goes to the chat.
5. Search Everywhere over the page, choose a file: no flash of the page over the file. Back to Browser.
6. Page's ... menu in a narrow pane, choose another browser tab: only that one shows.
7. Switch to another app and back; hide and show a tool window; go to an editor tab and back.
8. Show a worktree of the project in this window, then the main checkout again.
9. Watch the Product Run with two results running: choose one, the other, the first again. Let the Tester finish while you look.
10. Type half an address, click elsewhere, come back: still there. Escape: the page's address.

## For the translation table
Nothing.

## For the docs
- A page of the Browser keeps its state while its tab exists, also when another worktree of the project is shown (up to 6 pages); Browser in the Work bar returns to the page you left.
- See round 2 for the limit of 12.

# Round 2

## 1. Pages sleep, tabs never close by themselves
One form of "asleep" for every limit: the tab keeps its place, address, title, typed address, page size and owner. Its page ends, and WebKit's own record of its history and place (`interactionState`, macOS 12+) is kept for the next view. Shown again, it goes on there.

| Path | Before | Now |
| --- | --- | --- |
| A 13th page loads | oldest hidden tab closed | the page out of sight the longest sleeps; what Claude is done with first, a pinned one last |
| macOS ends a hidden page | "stopped responding" on return | sleeps, loads again on return |
| The same again right after, or on screen | the same | says "The page stopped responding", so it is not tried for ever |
| More than 6 pages in other worktrees | closed to an address, typed address and history lost | sleeps; the ones seen last stay |
| Work or Browser tab closed | addresses only | every page sleeps |
| Saved tabs past 12 | dropped on restart without a word | all come back |
| The list of 5 others in the Work tab | solved in round 1 (`keepsState`) | unchanged |

Never put to sleep by the limit: the selected page, the one in Work, one Claude works in or asks for. If all are such, there are more than 12.
What still closes a tab: Close Tab, Close Other Tabs, and an empty tab whose place a link takes.
Limit: 12 loaded pages; tabs themselves have no limit any more, so tabs of Claude's stay until closed.

Said: moon and dimmed letter on the tab, "Orders · Sleeping" as name and tooltip (the mark and word of a sleeping project). After waking, once: "Loaded again" in the place of "Ready in 1.1 s", or under the page in Work; the tooltip says typed text is not kept. It goes when the person leaves the page or opens another.

## 2. The Work bar
One mechanism in `board/workViews.ts`: a page can belong to a view (`PAGES`). The bar notes per project which page a view was left on; every button goes there, or to the view itself as it was left. The special case for Browser is gone.
- Design: back to the open design book (entry, canvas, comparison were already kept). "Choose Designs" in More Pages leads to the view itself. Clicking the marked Design no longer jumps to it.
- Browser: as in round 1. Board: a card being written stays open. Standup and Factory kept their place already.
- Counts, dots and marks: unchanged.
- Changes, Checks, Flows and Usage are in the bar of a task, not in the Work bar. Changes, Flows and Usage kept their place; Checks forgot the picked test and now keeps it (`shared/left.ts`, `useLeft`).
- Left alone: a click on a card opens the task on its overview, also when its tab was on Flows. The task's own tab still shows Flows.
- Forgotten still: words in the search field of the design book.

## Files
`src-tauri/src/{browser,browser_macos}.rs`, `src-tauri/src/commands/browser.rs` (`browser_sleep`, `resume` on `browser_open`); `src/features/browser/{store,model,native}.ts`, `{TabRow,PageStatus,BrowserEditor,EmbeddedPage}.tsx`, `Browser.module.css`; `src/features/factory/board/{WorkBar,BrowserView}.tsx`, `{workViews,view,browserModel,browserActivate}.ts`; `src/features/factory/shared/left.ts`; `src/features/factory/task/ChecksPage.tsx`.

## Tests
Run: `src/features/browser`, `WorkBar`, `BrowserView`, `browserModel`, `Board`, `checks`, `factory/index`, `keepsState`: 236 passed, 1 failed (the Chinese card text in `Board.test.tsx`, as above, not mine). An earlier run in this round also had `factory/place` and `factory/design`, both passing.
Written and never run: the Rust code and its test `a_sleeping_view_takes_no_calls_and_goes_with_its_window`; the e2e case in `e2e/factory-board.spec.ts` ("a view of the bar comes back on the page that was left there…").

## Integrator
1. Rust was not compiled: `cargo test -p` the app crate, clippy, fmt.
2. `pnpm gen:bindings`: new command `browser_sleep`, new argument `resume`; also changes `src-tauri/tests/commands.snap`.
3. Merge `text2/browser.en.json` and `browser.zh.json` (2 texts).
4. Typecheck, lint, format, `e2e/factory-board`, `factory-browser`, `factory-design`, `factory-sections`.

## For testers (installed app)
11. Open 13 pages. The first tab is still there with a moon. Before that, follow two links in it. Click it: the same page, "Loaded again", Back works twice.
12. With a page hidden, end its "Web Content" process in Activity Monitor. Go back: loaded again, said once. End it while it is on screen: "The page stopped responding".
13. Close the Work tab, open Browser: every tab is there, Back works.
14. Pinned tab asleep: wakes on its site, still pinned.
15. Work > Design, open the design book on an entry, Board, Design: the same entry. More Pages > Choose Designs: the choice.
16. A task > Checks, pick a test, Flows, Checks: the same test.
17. Dark and Light, 900 px with the Lead's window: moon and "Loaded again" are readable and nothing is cut off.

## Design decision
A sleeping tab looks like a sleeping project: the same moon, the same word. "Loaded again" takes the place of the loading time, so nothing moves and there is no bar to dismiss. A click on the marked view does nothing, as with any tab; its other page is in More Pages.

## For the translation table
Nothing (no host sentences).

## For the docs
- Up to 12 pages stay loaded. Past that, the page you have not looked at the longest goes to sleep: its tab stays, marked with a moon, and loads again with its history when you open it. The same happens when macOS needs the memory.
- Text typed in a page that slept is not kept.
- Each view of the Work bar comes back as you left it; More Pages leads to the view itself.

# Round 3

## Texts without Chinese
The one place listed for this area, `EmbeddedPage.tsx:83`, is "Loaded again" with its tooltip; both have been in `text2/browser.{en,zh}.json` since round 2. I searched `src/features/browser`, the bar and the Browser view of Work for others: only `Fetch/XHR` in `network/NetworkView.tsx:121`, a technical name that is older than this work. Nothing was added to the fragments.

## Names of the marks in the tab row
- `Icon` takes its accessible name from `label` (it then has `role="img"`). Six marks in `TabRow.tsx` passed `aria-label`, which it ignores: "The page didn't load", "Claude asks to use this tab", "Claude paused here", "Claude is using this tab", "Secure connection", "Not secure". They use `label` now.
- A screen reader does not read elements inside a tab one by one. So the tooltip, read after the name, now also says "The page didn't load" and "Changed while you were away".
- The names of the tabs have the same words as before ("Orders"). They are set on the tab, so the named marks do not run into them.
- Test: "names the marks of its tabs and of the address, and leaves the tabs their names" in `TabRow.test.tsx`. All of `src/features/browser`: 141 passed. No e2e spec of the browser looks for a tab of this row by name (read, not run).
