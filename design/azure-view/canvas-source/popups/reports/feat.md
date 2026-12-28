# `feat`: the features outside the Factory

| Board | Height | Flags |
| --- | --- | --- |
| `PopSettings` | 2090 | tweak `layers`: Menu, Settings, Workbench; state `lay` 3, 2, 1; `chk` idle, busy, ok, bad; `sub`: `mod:Framework`, `sdk:More from Disk`, `dsrv:Add` |
| `PopHttp` | 1483 | `flt` M, T, F, empty; `sub`: `more:Environment` |
| `PopReading` | 2450 | threads: see below; `note`; `mode` w, p, a; `rt` h, l, empty; `big` diagram, image; `sub`: `img:Zoom`, `thm:Status` |
| `PopPlugins` | 1494 | `shot` 0, 1, 2; `sub`: `pgr:Import Theme` |
| `PopWelcome` | 880 | `wel` row, head; `sub`: `rec:Move to Group` |
| `PopReadingIdea` | 1000 | one flag per surface (`rd` `ed` `cd` `ch` `im` `tm`): c comment, a ask, l link, empty; `note` |

The bold variant bets on one thing: whatever is selected, wherever, the same strip appears, and its last two buttons are always Comment and Ask.

`check.mjs --strict`: 0 problems and 0 warnings on all six, in the default state and in the states above. `PopReading` and `PopReadingIdea` were redrawn after that and checked in dark.
Nobody has seen a render. Text widths are estimates from a table of character widths; heights are sums of the kit's metrics. A script checked that every popup stays inside its surface and that the bands add up to 1392. Submenus were left out of that check: they open over the next cell.

## Coverage: 74 of 74 rows

**Settings (24), Tools (1), Templates (1)**

| Row | Board, cell |
| --- | --- |
| Override File Type | `PopSettings`, File type |
| Font list | `PopSettings`, Font (with nothing found) |
| Sync with OS: themes | `PopSettings`, Themes for day and night |
| Check Connection | `PopSettings`, Check connection |
| M243 Settings page menu | `PopSettings`, A page in the tree |
| M244 Keymap scheme menu | `PopSettings`, A popup over a dialog over the workbench |
| M245, M246, M247 Keymap action menu | `PopSettings`, A shortcut (one menu, three ways to open it) |
| M250 Module: Add | `PopSettings`, Add a module |
| M251 Library roots: Add | `PopSettings`, Add to a library |
| M252 Library: New | `PopSettings`, New library |
| M253 Facet: Add | `PopSettings`, Add a facet |
| M254 SDK: Add | `PopSettings`, Add an SDK |
| M255 Python package | `PopSettings`, A Python package |
| M256 Interpreter | `PopSettings`, An interpreter |
| M258 Deployment server | `PopSettings`, A deployment server |
| M259 Deployment: Add, M260 empty area | `PopSettings`, Add a server (one menu: M260's only row was a submenu with the same two rows) |
| M261 Colour scheme | `PopSettings`, A colour scheme |
| M262 Inspection profile | `PopSettings`, An inspection profile |
| M263 Overwrite Settings | `PopSettings`, Overwrite settings |
| M264 Installed shells | `PopSettings`, An installed shell |
| M265 Macros | `PopSettings`, Macros |
| Languages of a server | `PopSettings`, Languages of a server |
| Template contexts | `PopSettings`, Where a template applies |

**Viewers and Markdown (7), Comments (4)**

| Row | Board, cell |
| --- | --- |
| Symbol peek in Markdown | `PopReading`, A symbol named in a page |
| Reading settings | `PopReading`, Reading settings |
| Rich text menus: heading, list, table, more | `PopReading`, Writing in the page; List; Table; More |
| Insert link or image | `PopReading`, Writing in the page (`rt: l`); Insert an image. The link popover is open by default in `PopReadingIdea`, A page you write |
| Diagram full screen | `PopReading`, A diagram or an image, large |
| M328 Image viewer | `PopReading`, An image file |
| M329 Markdown layout | `PopReading`, Markdown view |
| Comment + button | `PopReading`, Say something |
| Comment thread card | `PopReading`, The thread; Minimized; A long one; In code, on a pull request; A thread's ⋯; The Comments window |
| Comment mode banner | `PopReading`, Comment Mode |
| M073 Rendered page | `PopReading`, The page |

**HTTP Client and Endpoints (14)**

| Row | Board, cell |
| --- | --- |
| Pick an endpoint | `PopHttp`, Pick an endpoint; Loading; Nothing found; It failed |
| Ask Claude about a request | `PopHttp`, Ask about a request |
| Add step | `PopHttp`, Add a step |
| M161 Response body | `PopHttp`, A response body |
| M162 New Flow | `PopHttp`, New flow |
| M163 Environment | `PopHttp`, Environment |
| M164 HTTP page: More | `PopHttp`, A flow page |
| M165, M166 Row menu | `PopHttp`, A flow or request in the list (one menu; the Ask line goes when agents are off) |
| M167 Request: More | `PopHttp`, A request page |
| M168 Request file | `PopHttp`, A request file |
| M169 Pick a Request | `PopHttp`, Pick the request that gives a value |
| M170 .http toolbar | `PopHttp`, Above an .http file |
| M172 Endpoints filters | `PopHttp`, Endpoint filters (Module open; Type and Framework on click) |

**Plugins (9), Game (2), one each**

| Row | Board, cell |
| --- | --- |
| Plugin overlay | `PopPlugins`, What a plugin floats |
| Screenshot viewer | `PopPlugins`, A screenshot, large |
| M177 Plugin, M178 Disable options | `PopPlugins`, A plugin (one menu) |
| M179 Sort By | `PopPlugins`, Sort by |
| M180 Gear | `PopPlugins`, The gear |
| M184 Change review: View Options | `PopPlugins`, A plugin's changes |
| M185 List item | `PopPlugins`, An item a plugin lists |
| M186 Table row | `PopPlugins`, A row a plugin lets you edit |
| Pin a note on a picture | `PopPlugins`, A note on a picture |
| M144 Game view | `PopPlugins`, A game view |
| Upload hint (deployment) | `PopPlugins`, Dropping files; performance |
| Performance overlay | `PopPlugins`, Dropping files; performance |
| M096 Assembly (.NET) | `PopPlugins`, An assembly |
| M176 Notebook cell | `PopPlugins`, A notebook cell |
| M196 Remote process | `PopPlugins`, A remote host |
| M330 Vim action | `PopPlugins`, A Vim action |

**Welcome (6)**

| Row | Board, cell |
| --- | --- |
| M332 Project actions | `PopWelcome`, A recent project (click ⋮, or `wel: head`) |
| M333, M334, M337 Recent project menu | `PopWelcome`, A recent project; A group; Its folder is gone |
| M335 Settings | `PopWelcome`, Settings |
| M336 More Actions | `PopWelcome`, More actions |

M337 (`→menu`) is the group menu, the open project's menu or the recent project's menu. The open project's menu is the recent one without Open, Move to Group and Remove, and is not drawn by itself.

## Settings: the layers

The first cell shows the workbench, the Settings dialog on it, and the menu on the dialog. Nothing dims. Esc on the menu closes the menu and gives the focus to its gear; Esc on the gear, or on Cancel, closes Settings and gives the focus to the gear in the title bar; the workbench stays. The buttons in the caption jump to each state. Only those controls handle Esc on the board, as global key handlers are not allowed there.

## The thread: the rule

Now `STANDARD.md` 3.12. The thread's cells moved from `PopReading` to their own board, `PopThread`; where this report says `PopReading` for a comment, read `PopThread`.

For `STANDARD.md`. It replaces case 18 in 3.9.

A thread has two states, open and minimized. Nothing puts it away: there is no Resolve, no Reopen and no list of finished threads. It stays under the words it is about.

| | Rule |
| --- | --- |
| Place | In the text, under its line or paragraph, and the text makes room. Where text cannot make room (a picture, a diagram, a terminal) it is a pin, and it opens as a Popover of 320 beside it, with the same block inside |
| Minimized | One line, 24 high: the mark of who spoke last, the first words of the last message, the count, a dot when unread. Claude's mark is in `--agent-claude`, a person's in `--fg-muted`; a spinner stands there while Claude works. Unread words are `--fg-strong`, the others `--fg-secondary`. Words not sent yet show as "Not sent: …" |
| Opening | A click, ↩ or Space. The caret goes to the reply. Typing on the focused line opens the thread and types |
| Minimizing | A click on the head line, Esc, or a click elsewhere while the reply is empty. Focus returns to the minimized line, except after a click elsewhere. Esc keeps what was typed |
| By itself | When the end of Claude's answer has been on screen and the caret then goes elsewhere. Never while the reply holds text, and never by scrolling. The line you clicked stays where it is on the screen |
| Open | Surface `--bg-elev`, radius 10, no border, no shadow. Head line 24 high: chevron, time, then which of how many, Previous, Next, More. No title, no foot |
| Alignment | The words stand 38 from the frame, in line with the text the thread is about. The mark, the chevron and Claude's line share the column at 14 |
| Messages | 8 apart, lines 18 high. Yours are plain, without a name. Anyone else has the name in front, 12. Claude's have a line of 2 in `--agent-claude` at the left |
| In an answer | Code is mono 12 in the `--syn-*` colours. A change is one line: +6 −1, Show Diff, Undo. After six lines: Show More. More than two messages before the last question: "3 earlier" |
| Reply | One field, 28 high, that grows to six lines. ↩ sends, ⇧↩ starts a line. The Claude button in it says who answers; Send appears with the first letter |
| A new comment | The same block with only the field. Esc on an empty field takes it away |
| Lost words | The thread stands at the nearest place and says "Was on ‹old words›", with Keep It Here |
| Menu | Minimize, Open in Browser (host); Copy Text, Copy Link (host); Status ▸ (host), Mark as Unread; Minimize All, Expand All; Delete Thread… No Ask line: the thread is the place to ask |
| On a code host | The host's status stands in the head line and in the minimized line, and changes only from the menu. A thread with the status Resolved looks and behaves like any other |
| Comments window | Unread first, then the rest, the newest first. A row opens the thread where it stands, with the caret in the reply |

## Comments: what the review window should copy

All from `PopReading.dc.html`; the threads there can be opened, minimized and answered. Copy the style lines from `.thw` to `.rp .ib[aria-pressed="true"]`, the token `--agent-claude`, and the script from "Claude answers here" to the end of the loop over `TH`.

| Block | Cell | What to copy |
| --- | --- | --- |
| Holder | every thread | `<div class="thw" data-thread="1">`: keeps both states; the script finds the reply through it |
| Minimized | Minimized | `<button class="tm">`: mark (`.ag` Claude, `.yo` a person, `.busy` working), last words, count `.n`, dot `.un` |
| Open | The thread | `<div class="th">`: head line `.thh` with the button `.tmn`, messages `.tc`, reply `.rp` |
| Claude's answer | The thread | `.cl`, with `.cd` for code and `.cg` for a change |
| Long | A long one | `.six` with Show More, and "3 earlier" |
| On a pull request | In code, on a pull request | `.ed .thw` for the place between code lines; `host` gives the status; `.who` a teammate's name |
| New comment | Say something | `.th.new` |
| On a picture | Comment Mode | `.pin` with `.pp > .thw > .th` |
| Menu | A thread's ⋯ | `thm` in the script |
| List | The Comments window | `.trw` |

**Script values.** `TH[id]` holds `open`, `last`, `by` (c Claude, y a person, b working), `n`, `unread`, `host`. The template reads `t.‹id›`: `open`, `min`, `last`, `n`, `unread`, `show`, `hide`, `send`, `typ`, `hot` (typing on the minimized line), `keys` (↩ and Esc in the reply), `esc`. `c` is the switch for who answers.

**Keys.** Minimized: ↩, Space or any letter opens. Open: Esc minimizes, ↩ sends, ⇧↩ new line. ⌥⌘↓ and ⌥⌘↑ go to the next and the previous thread and leave its state alone. Minimize All and Expand All are actions without a key.

**Flags.** Tweak `threads`: As Drawn, All Open, All Minimized. State `thr` {id: true or false}, `say`, `draft`, `early`, `grow`, `note`. Ids: `hero`, `m1` (unread), `m2` (working), `m3` (yours last), `m4` (lost words), `long`, `pr` (code host), `pin`, `new`.

**Not on the board:** minimizing by a click elsewhere and by itself, and the row and menu actions Minimize All, Expand All and Mark as Unread. The board format has no global handlers.

**Boards of others that still have the old thread:** `PrDesk`, `PrRead`, `PrWindow` (Resolve and Reopen buttons), `PopTask` (Resolve rows in a comment's menu).

**The mode picker** (`<div class="strip at" aria-label="Comment mode">`: Words, Pin, Area) is my reading of "mode". Today the banner only says "Click to pin, drag to mark an area". The keyboard cannot drag, so each has its button.

## A key for Comment…

**⌃⌘M** on macOS (`Ctrl+Meta+M`), **Ctrl+Alt+Shift+M** on Windows and Linux.
Neither is bound in any keymap in `src/platform/keymaps/`, and a search of `src`, `src-tauri` and `plugins` found no other use. I did not check them against the system's own shortcuts. On Windows, Ctrl+Alt is also AltGr, so the second key needs a try on keyboards that type a character with AltGr+Shift+M. The letter stays, so the hand learns one new modifier.
Looked at and left: ⇧⌘M (Move to Another Changelist…), ⌃⌥M (amend), ⌥⇧⌘M (free, but four keys).
Today ⌥⌘M is Comment… only where a rendered page has the focus (`keyWhen: renderedViewFocus`), so the two do not collide in practice; the new key lets Comment… work in code as well.
The lead accepted ⌃⌘M; it is on the boards.

## Ideas

| Idea | Drawn |
| --- | --- |
| Who answers is a switch in the comment field | `PopReading`, `PopReadingIdea` |
| The comments of a page are a run: "2 of 5", next, previous, in the head line | `PopReading`, The thread |
| Every word of a thread stands in line with the text it is about | `PopReading`, `PopReadingIdea` |
| A minimized thread shows words you typed and did not send | `PopReading`, Minimized |
| Pick a Request shows the value each request would give, before you choose | `PopHttp`, Pick the request that gives a value |
| The endpoint picker says which endpoints no flow tests | `PopHttp`, Pick an endpoint |
| Macros show the value each has right now | `PopSettings`, Macros |
| Where a plugin runs is one choice of four, not pairs of Enable and Disable | `PopPlugins`, A plugin |
| In a narrow Welcome, resting on a project shows where you left it | `PopWelcome`, A narrow window |
| A project whose folder is gone offers its new place first | `PopWelcome`, Its folder is gone |

The values in Pick a Request and Macros, and the card in Welcome, need data those popups do not read today.

## From the existing HTTP design

Kept from `design/api-testing/project/`: the numbered steps with what each passes on, the add field at the end of the list, "Pick a Request, Type a Value, Ask Claude" in one line, and where the answer comes ("answers here", "in the chat") beside what Claude can do.

## Parts the kit lacks

- **Method column** (`.vb`, 44 wide, row option `vb`): for rows that start with GET or POST. The standard says 40; six letters at 12 do not fit in 40.
- **Row option `rad`**: checks of which one is in use, with the role `menuitemradio`.
- **Row option `face`**: a label in its own font.
- **The thread**: see above.
- **`--bg-dialog`**: a product token that KIT 1a does not have.

## Where the standard did not fit

- **Apply on a link, Insert on an image, Keep on a note**: the standard names three popovers with a verb. These have one too (6.1 gives Link its Apply), because half an address must not be written into the page.
- **Check Connection** has a verb because it sends something.
- **M262, M255, M258 in Settings** carry the Ask line, as "actions on a thing". Asking closes nothing, but the chat is behind the dialog. See question 1.
- **Copy Path/Reference…** on a project in Welcome: there is only one path to copy, so the "…" promises a choice that is not there.
- **Overwrite Settings**: both rows are red. Each loses one side, and there is no harmless first row.

## Questions

1. Where does the answer show when you ask from inside Settings? The chat is under the dialog.
2. Is the mode picker with Words, Pin and Area what was meant by "mode"?
3. `PopSettings` is 2,090 high and `PopReading` 2,450. If that is too much, the Add menus of the first and the reading and picture bands of the second can move to boards of their own.
