# `find`: navigation and search

There is one window to find anything, ⇧⇧. Sessions, projects, commands, actions and the history are tabs of it; their old keys open it on their tab.

| Board | Height | States that open (`--state`) |
| --- | --- | --- |
| `PopSearch` | 1995 | `q` (`cert`, `r`, `/`, `zzz`), `tab` (`all`, `classes`, `files`, `symbols`, `actions`, `text`, `ses`, `prj`, `cmd`, `end`, `his`), `cur:{"hit":n}`, `pick`, `menu:true`, `filter:false` |
| `PopSearchKinds` | 1998 | the same, opened on `ses`; no `filter` |
| `PopFind` | 2001 | `open`: `masks`, `context` (also a tweak) |
| `PopRecent` | 1891 | `options:true`, `edited:true`, `side:"tools"`, `cur:{"loc":n}` |
| `PopChoose` | 1706 | `sub`: `m_qs:Theme`, `m_qs:Editor Color Scheme`, `m_qs:Keymap`, `m_qs:View Mode` (also a tweak); `name:"ExpiryRow"`, `picked:{}`, `cur:{"ch":1}` |

`check.mjs --strict`: 0 problems, 0 warnings on all five, by default and in the states above. Islands Dark is the default and the one judged.
Every handler was also called outside a browser, and none throws. Nobody has seen a render: widths and heights are sums, not measurements.

## Coverage: 36 of 36

| Inventory row (2.2) | Board | Cell |
| --- | --- | --- |
| Search Everywhere; Go to Class, File, Symbol; Find Action; Text | `PopSearch`, `PopSearchKinds` | Search Everywhere (every tab live); All, every kind mixed; Symbols, filter open; Text, with the preview; Still looking; Classes, nothing found; Actions; Files, a long list; Endpoints |
| Search Everywhere filter | `PopSearch` | Symbols, filter open (Kinds, Languages); Filter of Text (mask). File Types of the Files tab is the same popover with only its Languages part: not drawn apart |
| Recent Files; Switcher | `PopRecent` | Recent Files; Switcher |
| Recent Locations | `PopRecent` | Recent Locations |
| Find in Files / Replace in Files | `PopFind` | Find in Files; Replace in Files; Nothing found; A mistake in the pattern; Pinned; Scope; Module |
| File Structure | `PopRecent` | File Structure, with View Options (`options`) |
| File Structure while it loads | `PopRecent` | File Structure, still reading |
| Show Bookmarks | `PopRecent` | Show Bookmarks |
| Choose bookmark mnemonic | `PopRecent` | Bookmark with a letter |
| Switch Session | `PopSearchKinds` | Sessions; Start a session |
| Manage Projects / Recent Projects | `PopSearchKinds` | Projects |
| Run Anything | `PopSearchKinds` | Commands |
| Execute Maven Goal / Gradle Task | `PopSearchKinds` | Commands (`mvn …`, `gradle …`) |
| Vim Action List | `PopSearchKinds` | Actions (the id is at the side, and is searched) |
| Keyboard Shortcuts | `PopSearchKinds` | Actions (the shortcut in the row, ⌥↩ changes it, Find by Shortcut in the field) |
| Compare with Revision | `PopChoose` | Compare with Revision; Nothing found, and a failure |
| Debug…: choose configuration | `PopChoose` | Debug… |
| Choose Stream Chain | `PopChoose` | Choose Stream Chain |
| Factory memory search | `PopSearchKinds` | History |
| New: choose a template | `PopChoose` | New File… (section Your templates) |
| New file: name | `PopChoose` | Its name |
| New File… chooser | `PopChoose` | New File… |
| New Scratch File | `PopChoose` | New Scratch File |
| Choose Declaration, Implementation, Type, Super Method, Test | `PopChoose` | Choose a target (one example; the family is in `PopTargets`) |
| Copy Path/Reference | `PopChoose` | Copy Path/Reference |
| File Path | `PopChoose` | File Path |
| Recent Changes | `PopRecent` | Recent Changes |
| Choose one (chooseItem) | `PopChoose` | Choose one; Choose one, nothing there |
| Choose several (pickItems) | `PopChoose` | Choose several |
| Search Everywhere result menu, M230 | `PopSearch` | All, every kind mixed: the menu beside the row; `menu:true` for every other kind |
| Search Everywhere item menu, M231 | `PopSearch` | The same menu: → and right-click give one |
| Recent file masks, M232 | `PopFind` | File masks; in place with `open:"masks"` |
| Search context, M233 | `PopFind` | Context; in place with `open:"context"` |
| Quick list popup, M266 | `PopChoose` | Quick list. The empty list is not drawn: it follows Choose one, nothing there |
| Quick Switch Scheme, M347 | `PopChoose` | Quick Switch Scheme, each submenu by `sub` |
| Stop Background Processes, M348 | `PopChoose` | Stop Background Processes |

## Ideas

| Idea | Drawn |
| --- | --- |
| The foot follows the selected row: a file offers Split Right, an action Change Shortcut…, a switch says Switch | `PopSearch`, and every other board |
| Nothing found names what stood in the way, with a count and one key to lift it: another spelling, outside the project, hidden by the filter, Match Case | `PopSearch`, `PopFind` |
| Recent Files says who changed a file since you left it, in place of the time | `PopRecent` |
| A session that asks is answered from ⇧⇧, with 1 to 3 | `PopSearch`, `PopSearchKinds` (the numbers are new) |
| A mistake in a pattern keeps the last good results, dimmed | `PopFind` |
| The window for a new file shows the path it will make, and says at once when the name is taken | `PopChoose` |
| The stream chain you are on is lit in the code | `PopChoose` |
| One window for everything; a sign typed first picks the kind, `/` lists them; the group this letter led to before comes first | `PopSearch`, `PopSearchKinds` |
| Words that no session has start one, from the same field | `PopSearchKinds` |

## Kept from `design/session-switcher`

One field finds or starts; the groups Needs You, Running, Finished, Older; ticket, branch, folder, to merge and not committed at the side;
agent, effort, place and base branch beside the row that starts one. Changed: a row is one line, and the state is an icon and its section, not a coloured chip.

## Where the standard did not fit

Drawn to the standard anyway.

- **Two windows of 720 do not fit side by side.** Loading, Nothing found, Projects, History, Endpoints and some of Find are drawn at 560, the narrow size of 3.9.
- **Copy Path and Copy Path from Project Root** (M230) became the one Copy Path/Reference…, which holds both.
- **Rows have one line**, so a session loses its second line (branch, state of the merge). They are at the side for the selected one only.
- **The search window's Ask line is a row**, not the foot. Find in Files shows it only when nothing is found; elsewhere the foot is full of keys.
- **Quick Switch Scheme** has letter marks 1 to 4 in the leading column, but its submenus have checks there, so they carry no numbers.

## Parts added to the kit's manner

`.md` a detail that clips in the middle; `.so` a line of options under the field, 34 high; `.duo` list and side by side; `.pw` the preview;
`.loc` the row with two lines of code; `.ky` the letters of a bookmark; `.idle` the selection while the focus is elsewhere.
In the script `rich()` (the kit's `list()` with a path, depth and code names), `hints()` (the foot of the selected row), `one()` (two lists, one selection).

## Not sure

- Icons for Preview, Open in Find and actions are the nearest in the kit, not the product's own.
- Text widths in the option line of Find in Files at 560 were estimated with room to spare; look at that one first.
- Some values are sample behaviour the code may not offer today: ‘Claude changed it’ in Recent Files, counts under Nothing found.

## Questions

1. ⌫ in Recent Files closes the file, as in IDEA. In Recent Locations and Recent Projects it removes the row. Is one key for both fine when the foot says which?
2. `:actionlist` copied the id with ↩. In Actions ↩ runs, and Copy Id is in the row's menu. Is that fine for Vim users?
3. The order by first letter is learned from what you opened. Should it be a setting, or always on?

## One search window: the rule

**There is one search window, Search Everywhere (⇧⇧).** A list that finds a thing by its name anywhere in the IDE is a tab of it, never a popup of its own.
Find in Files, Recent Files, the Switcher and pickers that belong to one place (a branch, a target, a revision) stay apart.

| Old popup | Tab | Key that opens it there | Sign |
| --- | --- | --- | --- |
| Search Everywhere | All | ⇧⇧ | |
| Go to Class, File, Symbol | Classes, Files, Symbols | ⌘O, ⇧⌘O, ⌥⌘O | |
| Find Action | Actions | ⇧⌘A | `>` |
| Keyboard Shortcuts | Actions | Help ▸ Keyboard Shortcuts | `>` |
| Vim Action List | Actions | `:actionlist` | `>` |
| Text | Text | ⌥⇧⌘E | |
| Switch Session | Sessions | ⌥⇧N | `@` |
| Manage Projects, Recent Projects | Projects | File ▸ Open Recent | `~` |
| Run Anything | Commands | ⌃⌃ | `$` |
| Execute Maven Goal, Gradle Task | Commands, with `mvn ` or `gradle ` typed | their own actions | `$` |
| Endpoints | Endpoints | | |
| Factory memory search | History | the Memory page's search | `?` |

1. **Tabs** stand in this order: All, Classes, Files, Symbols, Actions, Text, Sessions, Projects, Commands, Endpoints, History. Those that do not fit are under More Tabs (⋮); the open tab always shows.
2. **Sign.** Typed first in the empty field it opens its tab and leaves the field. `/` lists the tabs with their keys and signs. ⌫ in the empty field goes back to All.
3. **Before a letter** All shows: Needs You (the session that asks, selected), Recent Files (4), Last Commands (3). With no session asking, the file before this one is selected. A tab shows its own list, newest first.
4. **Order in All.** The group that this first letter led to before comes first, with 3 rows and "n more"; the rest keep the order of the tabs, 2 rows each. The foot says why. Rows already shown never move while results arrive.
5. **Rows and keys**, at most three in the foot:

| Kind | Leading · label · detail · value | Keys |
| --- | --- | --- |
| File, class, symbol, endpoint | icon or letter · name · path or container · when, who changed it, line | ↩ Open, ⇧↩ Split Right, → Actions |
| Text | icon · the line, coloured · none · file and line | ↩ Open, ⇧↩ Split Right, ⌘↩ All in Find |
| Action | icon · name · its menu, or why it is greyed · shortcut, or On and Off | ↩ Run or Switch, ⌥↩ Change Shortcut…, → Actions |
| Session | state icon · title · branch · when; groups Needs You, Running, Finished, Older | ↩ Switch, ⌥↩ Chat Only, → Actions; one that asks: 1 – 3 Answer |
| Project | folder · name · place · This Window, Open, or when | ↩ Open, ⇧↩ New Window, ⌫ Remove; one that is open: ↩ Go to Its Window |
| Command | icon · the command, coloured · kind · when, or its state; groups by kind | ↩ Run, ⌥↩ Debug, ⇥ Complete |
| History | kind icon · what was said or done · where · when | ↩ Open the Task, ⇧↩ Open the Transcript |

6. **Preview** shows the code for a file and the facts for everything else; for a session also its question and an answer field. 1 to 3 answer only while the field is empty.
7. **Last rows** after a separator: in Sessions "Start: ‘words’" (⌘↩), then in every tab "Ask Claude ‘words’" (⌥⌘I).
