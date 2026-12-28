# `chrome`: the window's chrome

62 rows of 62 covered. Boards are in `design/azure-view/project/`.

## Bold variant

- `PopStatusIdea`: the status bar has one item. It says the worst thing about this window, or the file's language when all is well.
  Behind it is one popover: what needs you, this file, its servers, what runs, the host. A field on top changes any of it by typing ("crlf", "restart").

## Boards

| Board | Height | Holds |
| --- | --- | --- |
| `PopTitle` | 1861 | Project, branch, run configuration, session and place pickers; the gear; the main menu; branch view options; no repository; project without Welcome; loading; nothing found |
| `PopTargetsRun` | 1601 | Device, Flutter, iOS, several devices; Android, CMake, Unity and its pipeline; JSON Schema, PHP, Python; loading, none, failed, greyed |
| `PopStatus` | 1477 | Language servers, In the Background, host resources, memory, automations, encoding, remote connection, This File, line separator, indent, Vim, a plugin's item, what did not fit; two empty states |
| `PopTabs` | 1680 | Editor tab, tab without a file, hidden tabs; project tab and colour; Agents; folder and symbol crumbs; request card; after closing many |
| `PopStripe` | 1185 | Tool window ⋮, title, stripe button, … button, more tool windows; three drags; Presentation Assistant; status bar and title bar menus; question from the team; phone sheet |
| `PopStatusIdea` | 959 | The window with the popover open; the item when quiet, busy, in trouble |

## Checks

`check.mjs --strict`: 0 problems, 0 warnings on all six, in both themes, in the default state and in 76 other states
(every submenu alone, all closed, a filter that matches, a filter that finds nothing, and the flags below).
Popup and cell heights were added up by the generator. Popups hang from their real button in the markup, so their edges line up without
measuring; a right-click menu stands at a typed position. Label widths are estimates. Nobody has seen a render, and nothing has run the handlers.

| Flag | Board | Values |
| --- | --- | --- |
| `sub` | all but the idea | `id:Label`; several joined with a bar are open together at the start (`br:main` and others) |
| `q` | all with a field | `{"br":"rel"}` filters that picker |
| `ck`, `ch` | checks and single choices | `{"sv:Pixel Fold":true}`, `{"cm":"Release"}` |
| `tone` | `PopTabs` | a colour name |
| `zone` | `PopStripe` | Left, Up, As a Tab, Down, Split Right |
| `mood`, `fact`, `shut`, `pick` | `PopStatusIdea` | Quiet, Busy, Needs you; the open setting; popover closed; values chosen |

## Coverage

| Inventory row | Board | Cell |
| --- | --- | --- |
| Project widget popup | `PopTitle` | Project |
| Branch widget popup (Place) | `PopTitle` | Branch |
| Branches popup | `PopTitle` | Branch: the same picker, it has no head |
| Branch submenu | `PopTitle` | Branch, menu of ‘main’ |
| Which place the tools follow | `PopTitle` | Place |
| Run configuration chooser | `PopTitle` | Run configuration |
| Session widget popup | `PopTitle` | Session |
| Main menu drop-down | `PopTitle` | Main menu |
| In the Background | `PopStatus` | In the Background; No tasks |
| Status bar: items that did not fit | `PopStatus` | What did not fit |
| Memory details | `PopStatus` | Memory |
| Language servers | `PopStatus` | Language servers; No language server |
| File encoding | `PopStatus` | Encoding |
| Scheduler status | `PopStatus` | Automations |
| Agents popup | `PopTabs` | Agents |
| Remote host resources | `PopStatus` | Remote host resources |
| Hidden tabs | `PopTabs` | Hidden tabs |
| Project Color | `PopTabs` | Project color |
| Stripe button drag ghost | `PopStripe` | Dragging a button |
| Editor drop zones | `PopStripe` | Dragging a tab |
| Drag ghost (rows, tabs) | `PopStripe` | Dragging a tab; Dragging files |
| Presentation Assistant | `PopStripe` | Presentation Assistant |
| Question from the team | `PopStripe` | Question from the team |
| Phone quick menu | `PopStripe` | Phone |
| Request card over the workbench | `PopTabs` | Request card (docked, not a popup) |
| M006 Editor tab menu (tab without a file) | `PopTabs` | Tab without a file |
| M007 Editor tab menu | `PopTabs` | Editor tab |
| M008 Tab actions (⋮) | `PopTabs` | Editor tab: the same menu, drawn once |
| M011 Breadcrumb file menu | `PopTabs` | Folder crumb |
| M012 Breadcrumb symbol menu | `PopTabs` | Symbol crumb |
| M013 Line separator menu | `PopStatus` | Line separator |
| M014 Indentation menu | `PopStatus` | Indent |
| M015 This File | `PopStatus` | This File |
| M183 Plugin status item menu | `PopStatus` | A plugin's item |
| M197 Remote connection menu | `PopStatus` | Remote connection |
| M198 Android build variant | `PopTargetsRun` | Android variant |
| M201 CMake profile | `PopTargetsRun` | CMake profile |
| M202 Actions for a configuration | `PopTitle` | Run configuration, menu of ‘OrderTests’ |
| M206 Device | `PopTargetsRun` | Device; Loading; Nothing there |
| M207 Flutter device | `PopTargetsRun` | Flutter device; Failed |
| M208 iOS simulator | `PopTargetsRun` | iOS |
| M248 JSON Schema | `PopTargetsRun` | JSON Schema |
| M249 PHP Language Level | `PopTargetsRun` | PHP level |
| M257 Python Interpreter | `PopTargetsRun` | Python interpreter |
| M273 Unity menu | `PopTargetsRun` | Unity |
| M274 Unity pipeline menu | `PopTargetsRun` | Unity pipeline |
| M275 Branches Popup Options | `PopTitle` | Branch view options |
| M331 Vim | `PopStatus` | Vim |
| M338 Chat card: more answers | `PopTabs` | Request card |
| M339 Project window rail menu | `PopTabs` | Project tab: one menu for both |
| M340 Status bar menu | `PopStripe` | Status bar |
| M341 Project widget menu (fallback) | `PopTitle` | Project without Welcome |
| M342 Version Control | `PopTitle` | No repository yet |
| M343 IDE and Project Settings | `PopTitle` | Gear |
| M344 Title bar menu | `PopStripe` | Title bar |
| M345 Project tab menu | `PopTabs` | Project tab |
| M349 Stripe button menu (keyboard) | `PopStripe` | Stripe button: drawn once |
| M350 Stripe button menu | `PopStripe` | Stripe button |
| M351 More tool windows: move | `PopStripe` | Stripe button, the … button below it |
| M352 More tool windows | `PopStripe` | More tool windows |
| M353 Tool window options (⋮) | `PopStripe` | Tool window ⋮ |
| M354 Tool window title menu | `PopStripe` | Its title |

## Ideas of my own

| Idea | Where |
| --- | --- |
| The encoding picker shows how a word of this file would read in each encoding, so you choose by looking | `PopStatus`, Encoding |
| Check several devices and start on all of them; the foot counts them | `PopTargetsRun`, Several devices |
| While a tab is dragged, a small map names the five places it can go, and the wash follows it | `PopStripe`, Dragging a tab |
| A number beside every way to close says how many tabs it closes; closing many offers Undo, never a question | `PopTabs`, Editor tab and After closing many |
| Each language server state has its own next step beside it: update, show the log, start, cancel | `PopStatus`, Language servers |

## One family of pickers

Field first; what is in use has the check; recent, then all; the verb at the left of the foot, adding and settings at its right.
Project, Session and Agents have a head, as the mapping asks, because their add buttons live there; the others have none.

## Built because the kit has no part for it

- **Row actions.** A `button` cannot hold buttons, so the row is a `div.pr.ra` with the row's button (`.rb`) and up to two 20 px buttons (`.ia`) in it.
- **A letter badge and a status dot** in the leading column (`bt`, `bc`, `dot` in a row's options).
- **A popover row with a state and actions** (`.lr`, 28 high) and **a meter row** (`.mt`).
- **`rows()` and `field()`** around the kit's `list()`: checks toggle, one of several, a field that filters.
- `list()` has one changed line: `sub` may name several open submenus.

## Where the standard did not fit (drawn to it anyway unless said)

1. **Line separator and indent** are menus in the mapping, encoding is a picker. Side by side in the bar they differ by a field and a foot. With three to five fixed rows a menu is right; the rows and the checks are the same.
2. **A branch has more than five changes.** No submenu may open from the branch's menu, so New Worktree… stands in group 2 (it opens elsewhere) and Update is left to the picker's first section.
3. **One-row menus** (symbol crumb, the … button). The symbol crumb gained Find Usages, Copy Reference and Rename…; the … button keeps its single row.
4. **M340 and M344** are listed as actions on a thing, yet "checks only". Drawn without the Ask line.
5. **Main menu.** Its File menu is shortened to the rows people meet first. The rows left out are New Projects Setup, Manage IDE Settings, Export, Save As and a few more: they stay in the product.
6. **The question from the team** has a field in its foot where the Ask line would be: it answers the question in your own words.
7. **Presentation Assistant** uses 15 for the action's name, one step over the popup scale: it is read from across a room.

## Open questions

1. Closing tabs: do pinned tabs stay when you choose Close All Tabs? Drawn as yes (9 open, 2 pinned, 7 close).
2. Reload or Convert for an encoding: drawn as ↩ and ⇧↩ in the foot. Is that safe enough for a file with unsaved changes, where Reload cannot work?
3. Is running on several devices at once wanted? It needs the run store to start one configuration several times.
4. "Check Out" (two words, as in the anchors) or "Checkout", as in the product today?
