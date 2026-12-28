# Popups: what needs the owner

Boards are in `design/azure-view/project/`. The rules are in `STANDARD.md`; every row's drawing is in `COVERAGE.md`.

## Decided by the owner on 27 Dec 2026

His comments on the canvas, in his words, and what each changed.

| His words | What changed | Where |
| --- | --- | --- |
| "we had a way to handle notifications at the menu bar at bottom, lets do that please, and make it span top and botom and hug the right side completely, and they all have a similar width, or the can come and overlap each other so that we see them as like pages so that I can see we have many coming in". After the first drawing: "we go with just at the bottom bar, nothing goes out of it, but they are like pages horizontally, not vertically, no need to read what is next, its so that I can see there's someting else. and height to be top to bottom of the it, the card to be top and bottom margin" | News is a card in the status bar and never leaves it; others lie behind it as pages, each an edge. No balloon and no toast. Past news is in the Notifications window, as today | `PopNews`, `PopNewsIdea`, `PopSystem`, `PopTabs`; standard 3.10, `NEWSBAR.md` |
| "anywhere there's code anywhere inclduing ai chat windows or here, they should be color coeded" | Code has the editor's colours wherever it shows, from one block | every board; standard 3.4, POPKIT 4b |
| "bundle this with the shift shift, this moves there find a way" | One search window. Sessions, projects, commands, actions, endpoints and history are its tabs; the old keys open the tab | `PopSearch`, `PopSearchKinds`; standard 3.11 |
| "commit message, we can have setting to turn on/off co-authored by, so that no message have that" | Add Co-authored-by, one switch, off by default | `PopCommitMessage`; standard 3.13 |
| "Noooo, this thread is awful, and it should colapse easily and we don't need to resolve, coz resolving puts it away, we can just have it there minimized and easy for me to resume" | A thread is open or minimized where it stands. No Resolve, no Reopen | `PopThread`, `PopTask`; standard 3.12 |
| "rather we have it cut out with scrolling than this sort of wrapping" | A block of code never wraps: it is cut at its edge and scrolls sideways. The product wraps today in the hover card, fix and rename previews, commands, query and JSON output; there his words win | `PopHover` and every board with code; standard 3.4 |

And a standing rule, made on the review window: "lets avoid reinventing the wheel, we need a user experience that is standard so that users don't have to relearn things". It opens the standard.
A popup the product has keeps its shape, place and keys unless a rule names the reason.

Settled with them: one search window instead of the bold board for it; one name, **Split Right**, for "Right Split" and "Open in Right Split" (the lead's choice).

## Kept as the product has it (director, under the owner's rule of 27 Dec 2026)

| What | How it stands |
| --- | --- |
| VCS Operations | IDEA's order and numbers, 1 to 9 |
| Icons in right-click menus | The product's, on by default, off with its setting; no icon, an empty slot |
| OK, Cancel, Done and × in popovers | Where the product has them; one that applies at once stays so |
| F2 | Renames beside ⇧F6 on a changelist, a shelf and a commit message |
| Pinning a card | ⌘↓ |
| A card with a problem | The problem stands above the signature |
| Delays | Today's: 500 ms in code (a setting), the others as they are |
| Closing tabs | IDEA's rows, flat |
| A session in the list | Two lines |
| Another encoding | Asks: Reload, Convert, Cancel |
| Vim Action List | ↩ copies the id when opened with `:actionlist` |

Restored after a second look through A and B, for the same reason:

- **Names:** Rename File… on an editor tab; Copy Path and Copy File Name on changed files; Maximize Commit Message; Navigation ▸ in databases; Mark Directory as ▸, Mark File as ▸; Add to .gitignore ▸; blame's Options ▸ with its own words; Merge ‘a’ into ‘b’ and Rebase ‘a’ onto ‘b’ in the Branches popup; Except Comments and String Literals; Re-request Review from ‹name›, Remove ‹name› from reviewers; Disable Parameter name hints; Show in Documentation Tool Window.
- **Shape:** the four splits, the commit menu and the seven Set … rows of the folder comparison are flat again; each tab menu has its own close rows in its own order; Close All Tabs closes pinned tabs too; a button with one check opens its menu; ⋮ More on a pinned card; the menu to send to one of several sessions; Undo and Redo in Tab actions.
- **Keys and habits:** ⌥⌘M for Comment… on a page and C for Comment Mode; letters filter only menus with a title or numbers, in others they jump; what asks today still asks.

## First, these three

| # | Decision | Recommended |
| --- | --- | --- |
| 1 | The Ask line stands in the foot of every menu and card, not on top as built | Yes: the first row stays under the pointer, and the place is the same in cards |
| 2 | In the Factory every request goes to the Lead; eleven rows change their words, and some what they do | Yes |
| 3 | One order in every menu but VCS Operations | Yes: it is what the standard was asked for |

## A. Renames

### In the Factory

| Today | Drawn | Board |
| --- | --- | --- |
| Give It to Another Builder, … Tester | Let the Lead Swap the Builder, … the Tester | `PopTask` |
| Replace | Let the Lead Replace It… | `PopTeam` |
| Hand to Team | Give to the Lead | `PopBoard`, `PopSetup` |
| Send to the Team, Let the Builder Do It | Let the Lead Fix It | `PopTask` |
| Run the Pre-review Again | Let the Lead Review Again | `PopTask` |
| Ask the Architect About It, … to Look Closer | Ask the Lead about … (the Ask line) | `PopSetup` |
| Ask the Lead to reword it | Let the Lead reword it | `PopTask` |
| Who gets this, @ mentions: Builder, Tester, Reviewer, Designer | the Lead, teammates, files, tasks | `PopComposer`, `PopTask` |
| Read Again from Jira | Refresh from Jira | `PopTask` |
| Edit There | Its Own Files, Open Its Files | `PopTask` |
| Not Connected With ‹home› | Remove from ‹home› | `PopSetup` |
| Not Used Any More | Remove Link | `PopSetup` |
| Remove This Rule | Remove Rule | `PopTeam` |

### Everywhere

Each removes a difference between two of the product's own popups; the commoner form wins.

| Today | Drawn | Why this one |
| --- | --- | --- |
| Edit Source, Open Source, Show Source, Show in Editor | Jump to Source | about 40 uses against 4 other forms |
| Rename Session…, Rename Tab | Rename… | 14 uses |
| Close, Close Others (database results) | Close Tab, Close Other Tabs | every other tab menu |
| Delete, Remove (the thing goes) | Delete…; Drop… in databases | the same word for the same loss |
| Delete, Remove (only off a list) | Remove ‹thing›, Remove from ‹list› | as above |
| Refresh List, Read Now | Refresh; Reload from Disk for files | the common form |
| Stop Build, Stop Process, Kill process | Stop | the common form |
| View in Browser, Open '…' in Browser | Open in Browser | 10 uses against 2 |
| Copy Pull Request URL | Copy Link | the common form |
| Right Split, Open in Right Split | Split Right | the editor's own word |
| Ask Agent About Selection, Diagnose with Agent | Ask Claude about … | the Ask line |
| Show Quick Fixes, More actions | Show Context Actions | the action's own name |

New rows, nothing to relearn: Copy Tag Name, Write It into the Code, Jump to Parameter.

## B. Behaviour that changes

| Change | Reason |
| --- | --- |
| The Ask line in the foot, one key ⌥⌘I | The last group of the one order; the key is the product's |
| One order in every menu: Open, Go, Clipboard, Change, Run, History, Set Up, Remove. Delete… is last, in the project tree too | The standard the owner asked for |
| 37 menus made from data are Pickers with a field | The nine kinds; the product's other lists have a field |
| A greyed row says why, and can be reached | The product does it in some menus; now in all |
| Tasks have Set Aside last, no Delete | The product cannot delete a task |
| Delete key: ⌫ in lists, ⌘⌫ in databases and sessions | Mixed today; the bound key wins |
| News in the status bar, one search window, the thread | The owner's words, above |

## C. Ideas beyond tidying

### Small and safe

| Idea | Board |
| --- | --- |
| Submenu rows answer when you type in the menu | `PopMenu` |
| The change of a fix shows inside the card before you take it | `PopHover` |
| Walk through a card: links open inside, Back returns, ⇧↩ opens beside | `PopHover` |
| Pinned cards stack and fold | `PopHover` |
| Each choice lights its part of the code (occurrences, expressions, stream chain) | `PopFixes`, `PopChoose` |
| The line shows what ↩ will write | `PopComplete` |
| Parameter Info above, names below, at the same time | `PopComplete` |
| Paste from History and Go to Line show the result before you take it | `PopEditorTools` |
| The foot follows the selected row | `PopSearch` |
| Nothing found names what stood in the way, with one key to lift it | `PopSearch`, `PopFind` |
| A mistake in a pattern keeps the last good results | `PopFind` |
| New File shows the path it makes, and says when the name is taken | `PopChoose` |
| A number beside each way to close tabs, and Reopen after | `PopTabs` |
| A map of the five drop places while a tab is dragged | `PopStripe` |
| The encoding picker shows a word of the file in each encoding | `PopStatus` |
| Each language server state has its next step beside it | `PopStatus` |
| A rebase puts Continue first in the commit menu | `PopLog` |
| Speed search that finds nothing offers the next step | `PopProject` |
| Submit Review lists its comments | `PopReview` |
| Settings show their value beside the submenu | `PopDiff` |
| / @ # ! in one list; the plus menu teaches them | `PopComposer` |
| ← → for effort while ↑ ↓ choose the model | `PopComposer` |
| The Ask line suggests the likely question ("why it failed") | `PopRun`, `PopDebug` |
| Renaming a terminal tab offers names | `PopTerminal` |
| A Select tries a value as you move; Esc puts it back | `PopFields` |
| A wrong text offers the right one | `PopAsk` |
| A confirm lists what is lost, each item can be opened | `PopAsk` |
| The same news again counts up | `PopNews` |
| Who answers is a switch in the comment field | `PopThread` |
| A page's comments are a run: 2 of 5, next, previous | `PopThread` |
| Where a plugin runs is one choice of four | `PopPlugins` |
| A project whose folder is gone offers its new place | `PopWelcome` |

### Needs backend

| Idea | Needs | Board |
| --- | --- | --- |
| A card says which tests cover the thing and if they pass | coverage by symbol | `PopHover` |
| A pinned card follows edits | live symbol updates | `PopHover` |
| Nothing found, with counts of what is hidden | second searches | `PopSearch`, `PopFind` |
| A fix with its counts for file, project, solution | the server's counts | `PopFixes` |
| A red row says how much is lost | counts from Git | `PopCommit`, `PopLog` |
| The drag mark says what follows ("5 usages") | a dry run of the move | `PopProject` |
| The push target counts first | ahead and behind per branch | `PopStash` |
| The checks card shows the line that failed | the CI log | `PopReview` |
| Reviewers who know the files come first | blame by person | `PopReview` |
| Recent Files says who changed a file since you left | change origin | `PopRecent` |
| Answer a waiting session from the Sessions tab | the question's choices | `PopSearchKinds` |
| Start on several devices | the run store | `PopTargetsRun` |
| Values inside expression completion | cheap evaluation | `PopDebug` |
| Break When It Changes | data breakpoints | `PopDebug` |
| Stop several processes at once | the run store | `PopRun` |
| A null value says which line set it | history of writes | `PopHoverMore` |
| A value card, results beside each aggregate, rows in the table card | a query each | `PopGrid`, `PopData` |
| A request card: what failed, its log, since when | request history | `PopTerminal` |
| Pick a Request and Macros show the values | evaluation | `PopHttp`, `PopSettings` |
| Endpoints that no flow tests | flow index | `PopHttp` |
| Where you left a project, on hover in Welcome | session store | `PopWelcome` |

### Bold

| Bet | Board |
| --- | --- |
| Pinned cards live in the margin beside their line, with your note | `PopHoverIdea` |
| Fixes are stepped through in the text, without a list | `PopFixesIdea` |
| The status bar has one item: the worst news, or the language | `PopStatusIdea` |
| The commit card stays and takes a second one to compare | `PopLogIdea` |
| A value card keeps the last five values and their lines | `PopDebugIdea` |
| A column's head sorts, filters, hides and shows its shape | `PopGridIdea` |
| One strip for selected text everywhere | `PopReadingIdea` |
| Nothing that time can give back asks first | `PopNewsIdea` |
| The card menu is one line: say what should happen | `PopBoardIdea` |

## D. Open questions

| From | Question | Recommended |
| --- | --- | --- |
| `code` | ↑ ↓ taken from the caret while a fix is previewed? | Yes; Esc gives the arrows back |
| `code` | A debugger that keeps no history of writes | Hide the line |
| `code` | Copy on the strip of a selection? | No: Ask and plugins only, ⌘C is known |
| `find` | ⌫ closes a file in Recent Files but removes a row in other lists | Keep; the foot says which |
| `find` | Is the learned order a setting? | No, always on |
| `chrome` | Reload with unsaved changes, in the encoding question | Reload greyed: "Unsaved changes" |
| `chrome` | Run on several devices at once? | Later; one device until the run store can |
| `vcs` | The eight reactions are emoji | Yes: GitHub's content, not our icons |
| `vcs` | ⇧ click selects a range today, stacks a card in `PopLogIdea` | Keep the range; the card's Compare button stacks |
| `vcs` | Create Draft as one row behind an arrow | A check in the form; until then the arrow stays |
| `run` | May the / list set model and mode? | Yes |
| `run` | Archive in the last group, not red? | Yes |
| `run` | Model names | The product reads them from the agent; the boards are samples |
| `data` | May the grid count by itself? | Only once the popup is open, and not on a slow source |
| `data` | Does a head filter the loaded rows or the table? | The table, and it says so |
| `data` | A click on a head opens; sorting is one click further | No: a click sorts, the head's arrow opens |
| `feat` | Where does an answer show when you ask from Settings? | In the chat; news with Show says it is there |
| `feat` | Words, Pin and Area as the comment mode? | Yes |
| `feat` | `PopSettings` is 2,090 high | Leave it |
| `base` | `PopSetup` as an extra board? | Yes, it is on the canvas |
| `base` | May a reply to others wait 10 seconds? | No: only local actions wait |
| `base` | "Let the Team Work Here…" | Keep: a permission, not an order |
| lead | The Azure screens keep their own popup values | Move them to POPKIT's in their next round |
