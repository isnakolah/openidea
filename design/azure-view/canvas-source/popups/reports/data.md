# `data`: data and the other tool windows

The bold variant `PopGridIdea` bets that a column needs one popup, not four: its head sorts it, shows its shape, filters by it and hides it.

| Board | Height | Holds |
| --- | --- | --- |
| `PopData` | 1990 | Database node menus, New, schemas, coloring, export and restore, table card, diagram |
| `PopGrid` | 1840 | Everything that opens on a data grid |
| `PopTerminal` | 1790 | Terminal, then the built-in browser |
| `PopLists` | 1964 | Row menus with the group numbers beside them, tool window menus on their surface, view options, histories |
| `PopGridIdea` | 1152 | A live grid with the six heads, and four kinds of column under it |

Checker, strict: 0 problems and 0 warnings on all five, in both themes, in the default state and with every submenu and flag. Nobody has seen a render.
Places and heights are sums made by the script that wrote the boards; label widths are estimates.

## Coverage: 64 of 64

| Inventory row | Board | Cell |
| --- | --- | --- |
| Column filter | PopGrid | Column filter |
| Columns | PopGrid | Columns |
| Quick Documentation of a table | PopData | Table card |
| Aggregate function | PopGrid | Aggregate |
| WHERE / ORDER BY history | PopGrid | Filter history |
| WHERE / ORDER BY completion | PopGrid | Filter completion |
| Schemas to show | PopData | Schemas to show (`sch`: list, loading, failed) |
| Diagram in a popup | PopData | Diagram, and the menu of a table in it |
| Column drag ghost and drop mark | PopGrid | Dragging columns |
| Grid filter pill | PopGrid | Column filter, bottom right |
| Result pager | PopGrid | A cell, bottom right |
| M074 Table Coloring Options | PopData | Table coloring |
| M075 Database node menu | PopData | Data source, Schema, Table, Column; Several; Folder; Query Workspace; Index, view, routine, sequence; Foreign key, other database |
| M076 New | PopData | New |
| M077 Diagram menu | PopData | Diagram, and the menu of a table in it |
| M078 Schemas or tables to dump | PopData | Export and restore, upper |
| M079 Dump source | PopData | Export and restore, lower |
| M080 Data grid cell menu | PopGrid | A cell |
| M081 Export result, M085 Export table | PopGrid | Export |
| M082, M083 Result tab menu, pointer and keyboard | PopGrid | Result tab |
| M084 Go to Related Rows | PopGrid | Go to Related Rows |
| Rename terminal tab | PopTerminal | Rename a tab |
| Terminal drop zone | PopTerminal | Drop a tab |
| Terminal find bar (not a popup) | PopTerminal | Find |
| M267 Terminal menu | PopTerminal | Terminal |
| M268 Terminal tab menu | PopTerminal | Terminal tab |
| M269 New Predefined Session | PopTerminal | New session |
| M270 Command block menu | PopTerminal | A finished command |
| Still picture label | PopTerminal | A page that stands still |
| M053 Browser tab menu | PopTerminal | Browser tab |
| M054 Browser page menu | PopTerminal | Page; Page, in a narrow pane |
| M055 Console options | PopTerminal | Console and Network, upper |
| M056 Network filter | PopTerminal | Console and Network, lower |
| M057, M058, M059 Request menu, pointer, keyboard, details | PopTerminal | Request |
| M060 Trace menu | PopTerminal | Trace |
| M238 Add Service, M240 Services menu (empty area) | PopLists | Add a service |
| M239 Services view options | PopLists | Services |
| M241 Service menu | PopLists | A service |
| M067 Hierarchy tab, M069 Usages tab, M234 Find tab | PopLists | Tab of results |
| M068 Problem menu | PopLists | Problem |
| M070 Usage menu | PopLists | Usage; Several usages |
| M071 Recent Find Usages | PopLists | Recent Find Usages |
| M227 Bookmark list menu, M228 empty area | PopLists | A list of bookmarks, and the empty area |
| M229 Bookmark menu | PopLists | Bookmark |
| M235 Find result menu | PopLists | Find result |
| M236 Structure View Options | PopLists | Structure |
| M237 File Structure View Options | PopLists | File Structure |
| M271 TODO filters | PopLists | TODO, in the band of view options |
| M272 TODO menu | PopLists | TODO, in the first band |
| M175 Logcat filter history | PopLists | Logcat filter history |
| M194 Add package | PopLists | Add a package |
| M195 Package menu | PopLists | A package, installed and not |
| M187 Call tree menu | PopLists | Call |
| M048 Duplicate menu | PopLists | Duplicate |
| M049 Inspection result menu | PopLists | Inspection result |
| M095 Remote file menu | PopLists | A remote file |

## The one row menu of a list, and what each window adds

All share Jump to Source in 1 (Show Diff for a duplicate) and the Ask line in 9.

| Window | Adds | Group |
| --- | --- | --- |
| Problems | Show Context Actions…; Copy Description; Change Severity ▸, Suppressed Rules ▸, Disable Inspection, Configure Inspection… | 1; 3; 7 |
| Inspection results | As Problems without the copy; Exclude | 4 |
| Usages, Hierarchy | Exclude | 4 |
| Find | Export to Text File…; Replace Selected, Preview Replacement, Exclude | 3; 4 |
| Bookmarks | Rename…, Move to Another List ▸; Remove Bookmark, not red | 4; 8 |
| TODO | Copy, Copy Location | 3 |
| Profiler | Focus on Subtree | 7 |
| Python Packages | Upgrade or Install; Uninstall…, red | 4; 8 |

Exclude is Change, not Remove: the row stays and can be included again.

## Ideas of my own, drawn

- **Value card** (`PopGrid`): rest on a clipped or JSON value and it opens formatted, with how many rows share it.
- **Request card** (`PopTerminal`): rest on a request to see what went wrong, its handler, its log, since when, and where the time went.
- **Answers before you choose**: every aggregate shows its result; related tables, filter history and completion show how many rows they give; Recent Find Usages says what changed ("14, 2 new").
- **The table card shows its latest rows**, with the definition one button away.
- **Rename a terminal tab** offers names from what is running, the folder and the branch.
- **`PopGridIdea`**: the counts of each head follow the filters of the others, and the WHERE line writes itself.

Need data the code may not have today: row counts of history, completion and related rows (a query each, so they should arrive late or be left out on a slow source), earlier usage counts, and the request history of a route.

## Where the standard did not fit

Drawn to the standard in each case.

- Remove Data Source… only leaves the list, so it is not red, although M075 says the last row is. Drop… and Truncate… are red.
- Close Session…: the anchor `PopMenu` draws it red and puts Split after the clipboard. 3.6 says Close is never red and 3.1 puts Split in Go. I followed the text; the anchor needs the change.
- Drop… shows ⌫ as part 4 says. The keymap has ⌦ and ⌘⌫.
- Delete Rows has no "…" and is not red: nothing is lost until Submit.
- Object Actions ▸ (one row) and Navigation ▸ in some nodes break "2 rows or more", so their rows stand on the top level.
- New ▸ Data Source ▸ needs a third level. The kit draws two; I extended its row markup and `list()` in my boards.
- The export formats, SQL templates and vendors are more than 5 in a group. I read them as choices, not as actions.
- Close All Tabs is new in the browser tab menu, for the same start everywhere.
- The menus of the bookmarks' empty area and the extra View Options headings use rows that exist elsewhere in those windows.

Built in the kit's manner: the data grid (`.gw`, `.gl`), the WHERE line (`.wh`), the histogram (`.hist`), the wash (`.wash`), the table box of a diagram (`.dt`).

## Open questions

1. May the grid ask the database for counts by itself, or only when the popup has been open a moment?
2. In `PopGridIdea`, does the head filter the loaded rows (as the local filter does) or the whole table (as WHERE does)? The board shows the second, on 24 rows.
3. A click on a head sorts today. In the variant it opens; sorting is one click further. Is that a fair price?
