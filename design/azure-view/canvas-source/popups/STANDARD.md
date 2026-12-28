# The popup standard

Governs every popup in OpenIDEA. `POPKIT.md` has the markup, `PopSystem`, `PopMenu` and `PopHover` show it.
Tokens are the product's (`src/styles/tokens.css`). Keys are the macOS defaults. Changes from today are only in parts 4 to 7. The hard cases are in 3.9, each with a number to cite.

**The standing rule.** The owner: "lets avoid reinventing the wheel, we need a user experience that is standard so that users don't have to relearn things".
A popup that exists in the product keeps its shape, place and keys unless a rule here names the reason to change it. A new part is drawn only where the product has none.
What the product keeps against an earlier draft of this standard is listed in `DECISIONS.md`, "Kept as the product has it".

## 1. The parts

A popup has up to four parts, always in this order. A part it does not need takes no space.

| Part | Holds | Height | Rules |
| --- | --- | --- | --- |
| Head | Name, count, its own icon actions | 32 (card 36) | Only when the name is not already in the thing it opened from. A × only where the product has one today (rule 28); Esc and a click outside close every popup. No hairline under it |
| Field | Search or filter, 28 high | 34 under a head, 40 alone, and its hairline | Has the focus when there is one. Options of the field sit inside it, at the right |
| Body | Rows in groups, or blocks | content | Scrolls alone; head, field and foot stay |
| Foot | What to do next: the Ask line, or key hints, then icon actions at the right | 36 with its hairline | One line, never two. Key hints left, actions right |

**Frame**

| | Value | Token |
| --- | --- | --- |
| Corner | 10: menu, picker, search, card, popover, completion, confirm | `--radius-popup-large` |
| | 6: tooltip, tool strip, the left corners of a news page | `--radius-tooltip` |
| | 4: rows, fields and buttons inside; drag mark | `--radius-row`, `--radius-control` |
| Border | 1 px solid | `--border-popup`; tooltip `--border-tooltip` |
| Fill | | `--bg-popup`; tooltip `--bg-tooltip` |
| Shadow | | `--shadow-popup`; tooltip, strip, drag mark `--shadow-tooltip`; confirm `--shadow-dialog` |
| Inset | 6 all round; every text starts 14 from the frame (6 + 8) | `--space-1-5`, `--space-2` |
| From its anchor | 4; tooltip 6; at the pointer 0; from the window edge 6 | |
| Opens | fade and 2 px slide, 80 ms; closes at once | `--dur-fast`, `--ease` |
| Layer | popup 1000, tooltip 1200, confirm 900. News is in the status bar and needs no layer | `--z-*` |

Why 10, 6 and 4: the frame's 10 less the inset of 6 is the row's 4, so the corners run parallel. There is no 3, 8 or 12.
No box in a box: a group is a hairline or a heading, never a frame.

**Row**

| | Value |
| --- | --- |
| Height | 24, compact 22; phone 44 |
| Inside, left to right | padding 8 · leading 16 · gap 8 · label · gap 8 · detail · value or shortcut or › · padding 8 |
| Leading column | Icons, letter marks or checks. In a menu it is always there, empty where the action has no icon. A check wins over an icon. Numbers, where a menu has them, stand in a column of their own before it, 10 wide |
| Label | 13, `--fg-strong`. Gives way last |
| Detail | 12, `--fg-secondary`, right after the label: container, path, reason. Clips first |
| Value | 12, `--fg-secondary`, right-aligned, tabular: time, count, type |
| Shortcut | 12, `--font-keys`, `--fg-muted`, right-aligned |
| Selected | `--bg-tree-selected`, everything on it `--fg-strong`. One at a time: pointer and keys move the same one |
| Greyed | `--fg-faint`; the reason stands in place of the shortcut in `--fg-muted`. Can be selected (`--bg-hover`), does nothing |
| Loses something | label `--danger`; `--fg-strong` when selected |
| Matched letters | `--bg-list-match`, `--fg-list-match` |
| Row actions | At most two icon buttons, 20 px, on the selected row only, before the value (rule 14) |
| Separator | 1 px `--border-content`, margin 4 14: 9 in all |
| Section heading | 24 high, 12, `--fg-muted`, sentence of one to three words |

One line per row. Recent Locations, code results of the search window and sessions have two: a session is title and time, then its state, ticket and branch.

**Type.** 13 for names and text, 12 for details, values, keys and headings, 600 for the head. Code 13 in names, 12 in blocks. Nothing else in a popup; the Presentation Assistant (rule 22) is not one.

## 2. The kinds

Nine. A new need picks one; there is no tenth.

| Kind | For | Not for |
| --- | --- | --- |
| **Menu** | Actions on a thing; or one of ten or fewer fixed choices; or on/off view options | A list that comes from data. That is a Picker |
| **Picker** | One or several from a list that grows: targets, branches, configurations, history | Searching the whole project; actions |
| **Search window** | Finding anything by its name or its text. There is one for names, ⇧⇧ (3.11) | A list that belongs to one button. That is a Picker |
| **Card** | Facts about a thing, in place, with what can be done | Naming a control (Tooltip); settings (Popover) |
| **Tooltip** | The name and key of a control; the rest of a clipped text; one line of news at the caret | Any fact about the thing. That is a Card |
| **Popover** | A few controls or a short form that belongs to one button | More than eight controls, or twelve under headings: a dialog or a settings page |
| **Completion** | Text offered while typing. The focus stays in the text | Choosing without typing |
| **News** | What arrives by itself, or was done and can be undone: a page in the status bar (3.10) | The answer to something just clicked, when the place itself can show it |
| **Confirm** | A question before something is lost or reaches other people, or one text that must be given; both together when the text is the proof (rule 1) | Anything with an Undo: do it and offer Undo in the status bar |

**Marks**, which are not popups: they take no focus and are not in the Esc stack. *Tool Strip*: tools over content (28 high, corner 6, padding 2, buttons 24). *Drag Mark*: what is moved, at 85 %, or a wash over where it lands (`--accent` at 16 %).

### Sizes, place, time

| Kind | Width | Height, scroll | Opens at | Delay |
| --- | --- | --- | --- | --- |
| Menu | content, 180 to 420 | content; scrolls only at the window's edge | pointer; or 4 under its button, edges in line; submenu 6 over the parent's edge, rows in line | none; submenu 120 ms, closes 200 ms, aim help 300 ms |
| Picker | S 320 · M 480 · L 720 with preview; under a Select, the width of its field | 12 rows, then scrolls | 4 under its button; at the caret; without an anchor centred, 20 % from the top | none; spinner in the field after 300 ms |
| Search | 720; 960 with preview; 560 in a window under 800 | 16 rows, then scrolls; the height does not jump while typing | centred, 10 % from the top | none |
| Card | S and M: content, 320 to 480 · L: 90 % of the window, at most 1080 | S, M 380; L 80 %; only the text and lists scroll | 4 under the word, its text in line with the word; above when there is no room | in code 500 ms (`quickDocDelay`, the user's setting, 100 at least); a value while debugging has its own setting; folded text 300; blame 250 in the column, 300 at the line's end; a reference chip 400; in lists 600; card to card 0; stays 200 ms after leaving |
| Tooltip | content, at most 480, then wraps | 3 lines | 6 under the control, centred | 600 ms, 400 when one was just open |
| Popover | 320 · 400 | content, at most 70 % of the window | as Picker | none |
| Completion | content, 320 to 720 | 11 rows | 4 under the line, names in line with the typed word; documentation beside, or below | none by key; typing: the user's setting |
| News | 480 | 24, the bar less 4 above and below; at most 5 edges beside it | in the status bar, flush to its right end | information 8 s, with Undo 12 s; warnings and errors until handled |
| Confirm | 420; 560 with a command | content | centred, 20 % from the top; the workbench does not dim | none |

### Keys, closing, focus, roles

| Kind | Keys | Closes on | Focus on close | Roles |
| --- | --- | --- | --- | --- |
| Menu | ↑ ↓ Home End, ↩, → ← submenu, 1 to 9 when numbered; letters filter a menu with a title or numbers, in others they jump to the row | choice, Esc, click outside, window loses focus | where it was | `menu`, `menuitem`, `menuitemcheckbox`, `menuitemradio`; `aria-haspopup`, `aria-expanded` |
| Picker | ↑ ↓ PgUp PgDn, ↩, ⇧↩ Split Right, → actions of the row (rule 15), Space checks, letters filter | the same | where it was; after a jump, the editor | `dialog` holding `listbox` and `option`, field `combobox` with `aria-activedescendant` |
| Search | the same, ⇥ next tab, ⌘↩ all results in a tool window | the same; pin keeps it | the same | the same, tabs `tablist` |
| Card | F1 opens at the caret; ⌘↓ pins and moves the focus in; Tab through links; ⌘[ back; F4 source; ⇧↩ opens a link beside | leaving, typing, scroll of the text, Esc. Pinned: Esc on it, or Unpin | the text | `dialog` with a name, not modal; `aria-describedby` on the word |
| Tooltip | shows on focus too | leaving, any key, press | never had it | `tooltip`, `aria-describedby` |
| Popover | Tab; ↩ in a one-field popover accepts; ⌘↩ the verb in the foot | Esc, click outside: what was set is kept | its button | `dialog` with a name |
| Completion | ↑ ↓, ↩ insert, ⇥ replace, Esc | choice, Esc, leaving the word | never left the text | `listbox`; `aria-activedescendant` on the text |
| News | Tab reaches its edges, action, count and Dismiss | Dismiss, its action, the clock | never takes it | `status`; error `alert` |
| Confirm | ↩ the default button, Esc Cancel | an answer only | where it was | `alertdialog`, `aria-modal` |

- Only a Confirm is modal. In a Confirm that loses something Cancel has the focus; where a text is asked the field has it; in all others the verb.
- A Popover keeps the buttons the product gives it today (rule 28). Those that apply at once today go on doing so.
- Esc closes the top one only. A field with text: the first Esc clears it, the second closes.
- Focus goes back always. `restoreFocus={false}` is for Completion only.
- On the phone Menu, Picker and Popover are sheets from the bottom; Tooltip does not exist there; a Card opens on a long press.

## 3. Contents

### 3.1 The one order of a menu

| # | Group | Holds | Asks |
| --- | --- | --- | --- |
| 1 | **Open** | What you most likely came for: Show Context Actions, Jump to Source, Show Diff, Close Tab, New ▸ on a folder | What does it do? |
| 2 | **Go** | Go to Declaration, Find Usages, Go To ▸, Split Right, Split Down, Open In ▸ last | Where can I go from it? |
| 3 | **Clipboard** | Cut, Copy, Paste, then what else can be copied | Take it along |
| 4 | **Change** | Rename…, Refactor ▸, Generate…, Reformat, Commit, Move | Change it, reversibly |
| 5 | **Run** | Run, Debug, More Run/Debug ▸, Build, deploy | Make it work |
| 6 | **History** | Show History, Annotate, Compare With ▸, Local History ▸, Git ▸ last | How did it get here? |
| 7 | **Set Up** | Pin, Mark Directory as ▸, colours, folding, reload, stop using, "Configure…" last | How is it shown? |
| 8 | **Remove** | Remove from a list, Archive, Set Aside, then Rollback…, Delete… last | Put it away, or lose it |
| 9 | **Ask** | The Ask line, in the foot | Anything else |

Why: it runs from looking to losing. The first row is the safest and most used, right under the pointer; the last is the most
dangerous, furthest from it. The clipboard keeps the middle, where IDEA has it. An absent group leaves no gap.

- **Closing is not removing.** Close Tab loses nothing, so on tabs and sessions it is group 1, as in IDEA.
- **New ▸ opens group 1 on a folder**, as in IDEA. Copy never opens a menu.
- Plugins name a group from this table, never a position. Without a name they land in 7.
- A view options menu has checks only, by heading: Group By, Sort By, Show, then the behaviour; "Configure…" last.
- A choice menu has the choices, then the way to add or configure one. The Remove rule still holds.
- Several selected: the head says how many ("3 Files"); only what works on all stays, the rest greyed with the reason.

### 3.2 Submenus

- A top level has at most 20 rows and a group at most 5. The sixth row sends the least used of that group into one submenu.
- A submenu has 2 rows or more, at most 20, in groups of at most 5 in the order of 3.1.
- **What the product has flat stays flat,** also past five: the ways to close a tab, the splits, the commit menu, the folder comparison. The two caps are for new rows.
- The most used action of a group is never in a submenu.
- **Where it stands:** by rank, like any row. The submenu that takes a group's overflow ("More Run/Debug ▸") is the last of its actions. "Configure…" and "Settings…" come after it and close the group.
- **How many:** one overflow submenu a group. Others are welcome when each is named for one subject: Compare With ▸, Local History ▸, Git ▸; Priority ▸, Size ▸.
- **How deep:** one level. Only New ▸ may open a second one, for a catalogue of kinds (Data Source ▸): icons on every row, at most 12, recent first. Anything longer opens a Picker.
- In a menu that filters, typing finds rows inside submenus too: it shows them with the submenu's name as detail.

### 3.3 Words

- Title Case for actions, sentence case for headings, details and messages. At most four words; the thing's name in ‘quotes’ only when it is not the thing clicked.
- "…" when it asks for something before it acts, a Confirm included. Not when it opens a view.
- Say what it does, not that it is a toggle: a check does that. Never "Enable/Disable" pairs side by side.
- Shortcuts come from the keymap by action id, never typed in. No key, no text. ↩ is always ↩.
- **What is going on comes first.** While a rebase, a merge or a run is under way, its Continue or Stop is the first row.
- Details are facts: no sentence, no full stop. Counts are numbers with a noun ("3 in 2 files"), once.

### 3.4 Icons

**Menus keep the product's icons**, on by default, off with Settings, Appearance, "Display icons in menu items" (`appearance.menuIcons`). The icon is the one the product gives that row (`src/ui/icons.tsx`), 14 in a slot of 16; a row without one keeps the slot empty, so labels stay in line, and so does every row when the setting is off. A tick takes the icon's place. A Picker whose rows are different *kinds* of things has an icon on every row.

**Code keeps its lines.** A signature, a diff, a snippet, a command, a query, JSON or log lines never wrap: `white-space: pre`. A longer line is cut at the edge of its box and the block scrolls sideways, with the product's thin scrollbar (`--scrollbar-thumb`) while there is more. No ellipsis inside a block. In a diff the tint of a line runs the whole scrolling width. A row that only names code (a list row, a status line, a tab) is cut at its end with an ellipsis and has the whole text in its tooltip.

**A style for a line or a row names its direct child (`>`) or a class,** never a bare descendant `span`, `svg` or `*`: coloured words and icons are spans and svgs inside it.

**Code is always coloured.** Wherever code shows it has the editor's own colours: signatures and documentation in completion and cards,
previews in search and fixes, values in debug cards, code in an agent's message and in the composer, commands in confirms and run popups,
diff lines, query text, JSON and YAML values. A name inside a sentence is mono; an expression inside a sentence is mono and coloured.
Only a plain name in a list row (a method, a file, a branch) stays uncoloured. A greyed row's reason is text, not code.
In a language the IDE does not know, code is mono and uncoloured, never a guess. The block is POPKIT 4b.

### 3.5 Long, loading, empty, failed

| State | Shows |
| --- | --- |
| Long | A field from 12 rows. Sections when the source has them, best first. 10 rows a section, then "14 more", which opens in place |
| Loading | The head and field at once. After 300 ms a spinner in the field; three grey lines when nothing is known yet. Rows found are shown while the rest load; the selected row never moves |
| Nothing found | One line that quotes the text, then what to do: "No branch ‘relase’", New Branch ‘relase’…. When an option or a filter hides results, it is named with its count and lifted with one key |
| Nothing there | One line and the way to make the first one |
| Failed | Error mark, what failed in plain words, one action (Try Again, Sign In…). The server's words behind Copy Message |

### 3.6 Removing and greying

- Red is for what takes a thing or your work away. It is last in its menu, ends in "…" and asks. Close, Hide, Stash, Shelve, Archive and Set Aside are never red.
- A red row says how much is lost where the count is at hand: "Rollback… 12 lines".
- Where the product asks today it still asks. A new action that ⌘Z or one click undoes does not ask: it happens and the status bar offers Undo.
- An action that never applies to this kind of thing is left out. One that applies but not now is greyed with its reason, two to four words: "Clipboard is empty", "Still running", "Pick two".

### 3.7 A card's contents

| Slot | Holds |
| --- | --- |
| 1 Name | Mark, name in code, container |
| 2 What is wrong | Each problem, errors first: message, source and code. Two types under each other when they do not match |
| 3 What it is | The signature |
| 4 What is known | Text of the documentation; then label and value: Usages, Tests, Assigned, Changed |
| 5 What can be done | Fixes as rows, first one selected, ⌥⇧↩. The change of the selected one under them |
| Foot | The Ask line; Jump to Source, Show in Documentation Tool Window, Pin. Pinned, or opened by key: ⋮ More Actions too, with Back and Forward |

Commit, person, table, variable and plugin cards use the same slots and leave out what they lack.

### 3.8 The Ask line

Always the foot's left part: in the menu of a thing and in a card. "Ask Claude about ‹thing›", ⌥⌘I from any popup, ↩ sends to the chat
you are in with the thing quoted. It names who will answer: **the Lead** in the Factory, **Claude** elsewhere.
Not in view options, choice menus, tooltips, completion, news, confirms, nor in the box where you write to the agent.
Off when agents are off: the foot goes with it.

### 3.9 The hard cases

| # | Case | Rule |
| --- | --- | --- |
| 1 | A question that needs proof | Production, and what has no copy anywhere (Drop database): a Confirm with the command, then one field, "Type orders_dev to go on". The verb stays grey until it matches. Order: question, what is lost, command, field, buttons. 420 wide, 560 with a command |
| 2 | The list of a Select | As wide as its field, 180 at least. When its longest row does not fit it grows to that row, 480 at most, left edges in line |
| 3 | News and a dialog | News stays in the status bar and covers nothing. While a modal question is open its page waits there, and its clock stands still |
| 4 | Parameter Info | Alone: a foot with its keys (Previous, Next, Documentation). Together with completion: no foot, the list below has one |
| 5 | Checks and actions in one menu | As soon as one row can be checked, every row keeps the leading column, empty where there is no check. Labels stay in line. A tick stands in the icon's place |
| 6 | One check | A menu may hold one check. Where the product has a button that opens such a menu (Memory, Dependencies) it stays |
| 7 | A menu with one row | Allowed on a right-click and behind the arrow of a split button (Create ▾). Behind an icon button never: the button does it |
| 8 | A popover's size | Eight controls; twelve when headings part them. More is a dialog |
| 9 | Keys of Delete…, Drop… and Remove | The keymap's binding, never typed in. Of several, the one a laptop's keyboard has: ⌫ where it is bound alone (files, lists), else ⌘⌫ (database, sessions). Lists that listen for ⌫ by themselves today get it as a binding. Not bound, not shown |
| 10 | The Ask line in a narrow menu | The full text when it fits, else "Ask Claude about this", else "Ask Claude". Never cut. The full text stays the label for screen readers. The key always shows |
| 11 | The Ask line as a row | Where the foot is full of keys (search windows, Show Usages) it is the last row, with the text you typed: Ask Claude ‘exp’ |
| 12 | The foot of a list | Follows the selected row: a file offers Split Right, a setting says Switch. At most three keys |
| 13 | Menu or Picker, side by side | The rows decide, not the neighbour: three to ten fixed rows are a Menu (Line Separator, Indent), a list that grows is a Picker (Encoding) |
| 14 | Row actions, badge, dot, state, meter | One form each, in POPKIT 6b. Badge and dot stand in the leading column. A state row is 28 high with its next steps at the right; a meter is 4 high, under or in its row |
| 15 | → in a list | Opens the row's actions. Where the foot holds one value with steps (Effort), ← → change it, the foot says so, and the actions are reached with Tab |
| 16 | A search window's width | 720. The preview widens it to 960, in place. In a window under 800 it is 560 and the preview goes below. It never changes while you type |
| 17 | Second pane | List and side stand in one frame with a hairline between. Documentation beside completion is such a pane, not a second popup |
| 18 | A comment thread | Open or minimized in its place, never resolved or reopened: 3.12. Its name for screen readers is "Comment on ‹words›" |
| 19 | A Popover with a verb | Only when it sends (Submit Review, New Task, Check Connection, a comment) or writes into a document (Link, Image, Note, Colour). One verb, at the foot's right, ⌘↩; ↩ when there is one field. Text you wrote is kept when it closes |
| 20 | HTTP method | A leading column of its own, 44 wide, code 12, in the method's colour. It stands for the icon |
| 21 | Several red rows | At most three. The least loss first, the greatest last. When every row is red the popup is a choice of what to lose, and each one asks |
| 22 | Presentation Assistant | A mark, not a popup: it is read across a room, so its name is 15 and its keys 13 |
| 23 | Nothing can be deleted | The group ends with what puts it away: Set Aside, Archive. Not red, no "…" |
| 24 | Remove… that is not red | Red follows the loss, not the word. When the thing itself stays (Remove Data Source…, Remove Interpreter) it is not red. It keeps "…" if it asks |
| 25 | A menu inside a card | One row of the fixes may open a submenu. It is a Menu, with no Ask line of its own |
| 26 | One path only | Copy Path, no "…" and no chooser |
| 27 | Comment and Extract Method on one key | ⌥⌘M is Comment… in a rendered page and Extract Method… in code, as today; the place decides. C turns Comment Mode on |
| 28 | OK, Cancel, Done, × | As the product has them: OK and Cancel in Go to Line and Choose several; Paste and Cancel; Cancel and Apply in Colour and Schemas; Cancel and Add to Planned; More, Remove and Done on a breakpoint; Close in Changed lines; × on In the Background, a question of the team, Submit Review, plan details and Limits. A new popover has none unless it sends or writes (rule 19) |
| 29 | Another encoding | Choosing one asks "Use ‘windows-1252’ for this file?": Reload, Convert, Cancel, with the focus on Cancel |

From the designers, now the rule: "what is going on comes first" and "a red row says how much" (`vcs`), the foot that follows the row and
"nothing found names what stood in the way" (`find`), ← → for the value in the foot (`run`), the switch in place of a menu (`run`), the row parts (`chrome`), the typed name (`base`).

### 3.10 News

`PopNews` is the model; the block is `NEWSBAR.md`, pasted in POPKIT 6.

1. News is a card in the status bar and never leaves the bar: no balloon, no deck, no column. Nothing opens over the editor.
2. The card is 24 high in the bar's 32, so 4 above and 4 below. It is 480 wide, always the same, and flush with the window's right end. In a narrow window its words give way first, then its name.
3. In it: mark, name, words, place in the code, one action (Undo first), "1 of 3", Dismiss.
4. Several lie behind it as pages, side by side. Each shows an edge of 8 at the left with a mark in its level's colour and no text. One waiting: no edge. Two: 1. Three: 2. Six or more: 5, and the count says how many ("1 of 12").
5. Worst first, then newest. One that arrives goes behind; the front page stays. Dismiss, or its action, brings the next forward. A click on an edge, on the count, or the wheel turns the pages.
6. Information goes after 8 s, with Undo after 12 s. The clock stops under the pointer, with the keyboard on it, and while the window is not active. Warnings and errors stay until handled; an error in code leaves when it is fixed.
7. News never takes the focus. Clicking the words opens the code at the line, or the Notifications window.
8. Past news is in the Notifications tool window, opened from the bell in the right stripe, as today. There is no bell in the status bar.

| Part | Size |
| --- | --- |
| Bar | 32 high |
| Card | 24 high, 480 wide, at least 4 from the bar's top and bottom; left corners 6, right side open |
| Edge | 8 seen of 14, 24 high; mark 2 × 10; at most 5, so 40 |
| Mark | 14, with 7 before it and 6 after |
| Action, count | 18 high, 6 at each side |
| Dismiss | 18, with a cross of 12 |
| Text | 12; the place in `--mono` |

### 3.11 One search window

**There is one search window, Search Everywhere (⇧⇧).** A list that finds a thing by its name anywhere in the IDE is a tab of it, never a popup of its own.
Find in Files, Recent Files, the Switcher and pickers that belong to one place (a branch, a target, a revision) stay apart.

| Old popup | Tab | Key that opens it there | Sign |
| --- | --- | --- | --- |
| Search Everywhere | All | ⇧⇧ | |
| Go to Class, File, Symbol | Classes, Files, Symbols | ⌘O, ⇧⌘O, ⌥⌘O | |
| Find Action | Actions | ⇧⌘A | `>` |
| Keyboard Shortcuts | Actions | Help ▸ Keyboard Shortcuts | `>` |
| Vim Action List | Actions | `:actionlist`; opened so, ↩ copies the id | `>` |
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
| Session | two lines: state icon · title · when; then its state in words, ticket, branch; groups Needs You, Running, Finished, Older | ↩ Switch, ⌥↩ Chat Only, → Actions; one that asks: 1 – 3 Answer |
| Project | folder · name · place · This Window, Open, or when | ↩ Open, ⇧↩ New Window, ⌫ Remove; one that is open: ↩ Go to Its Window |
| Command | icon · the command, coloured · kind · when, or its state; groups by kind | ↩ Run, ⌥↩ Debug, ⇥ Complete |
| History | kind icon · what was said or done · where · when | ↩ Open the Task, ⇧↩ Open the Transcript |

6. **Preview** shows the code for a file and the facts for everything else; for a session also its question and an answer field. 1 to 3 answer only while the field is empty.
7. **Last rows** after a separator: in Sessions "Start: ‘words’" (⌘↩), then in every tab "Ask Claude ‘words’" (⌥⌘I).

### 3.12 The comment thread

`PopThread` is the model; its blocks are in POPKIT 6b.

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

### 3.13 Co-authored-by

**Add Co-authored-by** is one switch, off by default, in Commit Options and in Settings, Version Control, Commit (`vcs.commit.addCoAuthoredBy`).

- Off, no message has the line. The Committer, every agent that commits, Generate Commit Message and the completion of trailers all follow it, and a line an agent wrote anyway is taken out before the commit.
- On, the line names the agent that helped. The Committer's own rule for its last line gives way to the switch while it is off.

## 4. One name per action

| Action | Today | Name | Group | Key |
| --- | --- | --- | --- | --- |
| Close one tab | Close / Close Tab | **Close Tab** | 1 | ⌘W |
| Close the others | Close Other Tabs / Close Others | **Close Other Tabs**; the editor's tabs keep IDEA's rows (Other, All, Unmodified, All but Pinned, to the Left, to the Right), tool windows Close Tab, Close All Tabs, Close Other Tabs | 1 | none |
| Go to the code | Jump to Source / Edit Source / Open / Open Source / Show Source / Show in Editor | **Jump to Source** | 1 | F4 |
| Open a thing with its own page | Open / Open … | **Open** (sessions, pull requests, tasks, issues) | 1 | ↩ |
| Diff | Show Diff | **Show Diff** | 1 on a change, 6 elsewhere | ⌘D |
| Diff on its own | Show Diff in a New Tab / in New Window / in a New Tab or Window | **Show Diff in New Tab**; **… in New Window** in Open In ▸ | 2 | none |
| Rename | Rename… / Rename Session… / Rename Tab / Rename File… | **Rename…** | 4 | ⇧F6; F2 beside it on a changelist, a shelf and a commit message. F2 is Set Value… in the debugger. An editor tab keeps Rename File… |
| Take out of a list, the thing stays | Delete / Remove | **Remove from ‹list›** (Remove Bookmark, Remove from Favorites, Remove from Recent Projects) | 8, not red | ⌫ where bound |
| Destroy the thing | Delete / Remove / Drop | **Delete…**; **Drop…** for database objects only | 8, red | ⌫, or ⌘⌫ (rule 9) |
| Read again | Refresh / Refresh List / Reload from Disk / Read Now | **Refresh**; **Reload from Disk** for files and projects | 7 | ⌘R; ⌥⌘Y |
| Stop | Stop / Stop Build / Stop Process / Kill process | **Stop**; **Kill…** only when it ends without warning | 5 | ⌘F2 |
| Open outside | Open in Browser / View in Browser / Open '…' in Browser | **Browser** in Open In ▸; alone, **Open in Browser** | 2 | ⌃⇧R for a web file |
| Copy its address | Copy Link / Copy URL / Copy Pull Request URL | **Copy Link**; **Copy URL** when the thing is a URL | 3 | none |
| Copy the path | Copy Path / Copy File Name / Copy Path/Reference… | As today: **Copy Path/Reference…** in the editor, on tabs and in the project; **Copy Path** and **Copy File Name** on a changed file | 3 | ⇧⌘C |
| Copy a commit's id | Copy Revision Number | **Copy Revision Number** | 3, no longer first | ⌥⇧⌘C |
| Ask | Send to Agent / Ask Agent About Selection / Ask Claude / Diagnose with Agent | **Ask Claude about …** (the agent's name; the Lead in the Factory) | 9 | ⌥⌘I |
| View options | View Options / Options / More / More Actions | **View Options** (eye) for how it is shown; **More** (⋮) for further actions | | none |
| Split | Split Right / Right Split / Open in Right Split | **Split Right**, in every menu, tooltip and foot; in a tab's menu with Split and Move Right, Split Down, Split and Move Down as rows of their own | 2 | ⌘\\ on a tab; ⇧↩ on a row, which opens there |
| Fixes | More actions ⌘. / Show Quick Fixes / Show Context Actions | **Show Context Actions** (it opens a list, so no "…") | 1; card slot 4 | ⌥↩ |
| Expand, collapse | Expand All Files / Expand All | **Expand All**, **Collapse All** | 7 | ⌘= ⌘- |
| Database: other rows | F4 Go to Related Rows | **Go to Related Rows** | 2 | none; F4 stays Jump to Source, which there edits the data |

| Switch to a branch or revision | Checkout / Check Out | **Checkout**, one word, in every label; Checkout and Update; Checkout Tag or Revision… | 1 | ↩ |
| Comment | Comment… (⌥⌘M) / C | **Comment…** | 4; 1 on a page | ⌥⌘M on a page (rule 27); C for Comment Mode |

**In the Factory he speaks to the Lead, who runs the Builders.** No row, button or message sends, gives or assigns anything to a Builder,
Tester, Reviewer or Designer. They show only as status ("a Builder is on ORD-812").

| Today | Name |
| --- | --- |
| Give It to Another Builder, Give It to Another Tester | **Let the Lead Swap the Builder**, … the Tester |
| Replace (a member) | **Let the Lead Replace It…** |
| Hand to Team | **Give to the Lead** |
| Send to the Team, Let the Builder Do It | **Let the Lead Fix It** |
| Run the Pre-review Again | **Let the Lead Review Again** |
| Ask the Lead to reword it | **Let the Lead reword it** (heading) |
| Ask the Architect About It, Ask the Architect to Look Closer | the Ask line: **Ask the Lead about …** |
| Who gets this, @ mentions | the Lead, teammates, files, tasks, plain sessions |

Keys typed in today and what replaces them: F4 `view.jumpToSource`, ⌫ the delete action of that list,
⌥↑ ⌥↓ ← → the list's own move actions, ⌘↩ the accept action of the popover, ⌘↓ the pin action. F2 and C stay as they are.

## 5. Tooltips

**One rule: every tooltip is ours, and the system never draws one.** `title` on our components means the product's Tooltip, on `Button`
as on `IconButton`. A plain element uses `tooltipAttrs`. Lint forbids `title=` on plain elements (839 today, 70 more set in code).

| The thing | Gets |
| --- | --- |
| An icon button | Its name in Title Case and its key: "Optimize Imports ⌃⌥O". The same words as `aria-label` |
| A clipped text | The whole text, only while it is clipped |
| A button with words | Nothing, unless it has a key; then the key alone |
| A greyed control | Its name and the reason: "Merge: checks are running" |
| A status mark | Its word: "Failing" |

A tooltip holds at most a name, a key and one line of twelve words. No link, no button, no list, no second paragraph.
It is a **Card** as soon as one of these is true: there is something to click; there are two facts or more; it names a thing
that has its own page or source; or it would need a line break. `title` in the boards of this folder stands for the product's Tooltip.

## 6. The mapping

Every row of the inventory. 6.1 has the rows that are not menus, one by one. 6.2 has the lists of the editor's popup shell by family.
6.3 has the menus: by pattern, then those where something particular changes.

| Becomes | Rows |
| --- | --- |
| Menu | 324 |
| Picker | 149 |
| Search | 15 |
| Card | 35 |
| Tooltip | 8 |
| Popover | 48 |
| Completion | 15 |
| News | 3 |
| Confirm | 11 |
| Tool Strip | 11 |
| Drag Mark | 8 |
| Not a popup | 4 |
| **All** | **631** |

### 6.1 Not menus: 222 rows

**In code** (45)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Code completion | Completion | Corner 8 to 10; the kind badge fills the icon column; foot hints and ⋮ in the standard foot |
| Parameter Info | Card | Size S, no foot; the current overload first, the rest as rows; "2 of 4" in the head |
| Code hover card (Quick Documentation) | Card | The problem stays above the signature; fixes become rows with a preview; Ask in the foot; opens with a 2px slide in 80 ms |
| Problem hover / Error Description | Card | The same card with only the problem slot and its fixes |
| Quick Documentation, pinned; Macro Expansion; type of expression | Card | Not a second popup: the same card, pinned; its corner no longer changes |
| Quick Definition / Quick Type Definition | Card | Size M with a code body; [Edit Source] becomes Jump to Source in the foot; Previous and Next in the head |
| Quick Preview of a file | Card | Size L with a code body; path as the container in the head |
| Editor list popup (shell of 53 lists, see 2.1.1) | Picker | Head only when the title says something the field does not; pin moves to the foot as Open in Find |
| Show Context Actions (intentions, quick fixes) | Picker | Preview at the side stays; error fixes, then intentions, each a section |
| Intention submenu | Menu | Corner, padding and width of Menu |
| Import class hint, then Import list | Picker | Size S; the hint before it is a Tooltip that names ⌥↩ |
| Rename in place | Completion | The box stays in the text; the names under it are a Completion list; foot hints from the keymap |
| Name popup (new variable, constant, move to package, class or file) | Popover | One field with its label as the head; suggestions as rows, not buttons; foot hints translated |
| Refactor This | Picker | Size S, numbers before the icons; same order as Refactor ▸ |
| Generate | Picker | Size S |
| Unwrap/Remove | Picker | Size S; the range stays lit in the text |
| Surround With, Insert Live Template, From Template | Picker | Size S; mnemonics in the icon column |
| Editor hint | Tooltip | Same frame; stays 4 s; a link inside it makes it a Card, size S |
| ⌘ hover info (what the link opens) | Card | Size S, no foot, no arrow; the word is underlined instead |
| Folded text preview | Card | Size M, code body only |
| Replace preview | Card | Size S, code body only, no arrow |
| Navigation bar popup | Picker | Crumbs are the head; children the body |
| Navigation bar: children of a crumb | Picker | Size S, beside its crumb |
| Breadcrumb children | Picker | Size S |
| Ask Agent About Selection | Popover | Same composer as the Ask line, with the selection quoted; radius and padding of Popover |
| Send to Agent button | Tool Strip | Joins one strip with Run to Cursor and plugin buttons; reachable by ⌥⌘I |
| Value hover while debugging | Card | The value is the head; members are a tree in the body; the drag edge is the shared one |
| Run to Cursor button | Tool Strip | Standard strip button |
| Breakpoint popover | Popover | [More], [Remove] and [Done] in the foot |
| Smart Step Into | Picker | Size S; the call is lit in the text |
| Changed lines popup | Card | Gets the frame, corner and shadow; actions become foot icons; [Close] stays |
| Blame details | Card | Kind mark is the commit icon; takes focus when opened by key |
| Inline blame hover | Card | The same card as Blame details, with working links |
| Plugin hover card | Card | Plugin blocks go in the "known" slot, its actions in the action slot |
| Plugin line buttons | Tool Strip | 20px buttons, ⋮ opens a Menu |
| Variable hover in a flow | Card | Size S |
| Column hint in INSERT values | Card | Size S |
| Completion in the workspace file | Completion | Product frame instead of the editor default |
| Image hover in the message box | Card | Size M, picture body |
| Show Usages | Picker | Size L with preview; settings and Open in Find in the foot; focus returns to the caret |
| Font zoom indicator | Tool Strip | Corner 6; Reset and gear stay |
| Check RegExp | Popover | The result is a status line under the field, not a colour alone |
| Paste from History | Picker | Size L with preview; [Paste] and [Cancel] stay |
| Go to Line:Column | Popover | One field; [OK] and [Cancel] stay |
| Colour picker | Popover | Width 320; [Cancel] and [Apply] stay |

**Navigation and search** (29)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Search Everywhere; Go to Class, File, Symbol; Find Action; Text | Search | The one window (3.11), tabs All, Classes, Files, Symbols, Actions, Text; the last row asks Claude the same words |
| Search Everywhere filter | Popover | Width 320; checks in sections |
| Recent Files; Switcher | Search | Width 720 for both; tool windows are the left column; ⌫ closes a file and the foot says so |
| Recent Locations | Search | Width 720; each result is two lines of code, the one kind that may |
| Find in Files / Replace in Files | Search | Width 960 with the preview below; pin in the head |
| File Structure | Search | Width 560; the list is a tree |
| File Structure while it loads | Search | Not a second window: the same one, loading |
| Show Bookmarks | Search | Width 960 with preview at the side |
| Choose bookmark mnemonic | Popover | Width 320; legend goes, the used letters show the name as a tooltip |
| Switch Session | Search | Tab Sessions of ⇧⇧; ⌥⇧N opens it there, sign `@` |
| Manage Projects / Recent Projects | Search | Tab Projects of ⇧⇧, sign `~`; same rows as the Project widget |
| Run Anything | Search | Tab Commands of ⇧⇧; ⌃⌃ opens it there, sign `$` |
| Execute Maven Goal / Gradle Task | Search | Tab Commands, with `mvn ` or `gradle ` typed |
| Vim Action List | Search | Tab Actions; `:actionlist` opens it there, and then ↩ copies the id; the id is searched too |
| Keyboard Shortcuts | Search | Tab Actions; ⌥↩ changes the shortcut of the row |
| Compare with Revision | Picker | Size M |
| Debug…: choose configuration | Picker | The run configuration picker, opened for Debug |
| Choose Stream Chain | Picker | Size M |
| Factory memory search | Search | Tab History, sign `?`; the Memory page's search opens it there |
| New: choose a template | Picker | Size S |
| New file: name | Picker | Size S: the field is the name, the rows are the kinds |
| New File… chooser | Picker | Size S; the same picker as New: choose a template |
| New Scratch File | Picker | Size S |
| Choose Declaration, Implementation, Type, Super Method, Test | Picker | Size M; container in secondary ink after the name, path at the right |
| Copy Path/Reference | Picker | Size M; the text that will be copied is the detail |
| File Path | Picker | Size S |
| Recent Changes | Picker | Size M |
| Choose one (chooseItem) | Picker | Size S |
| Choose several (pickItems) | Picker | Size M, checks in the icon column; foot [Apply ⌘↩] |

**Window chrome** (25)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Project widget popup | Picker | Size M; icon buttons go to the head; phone link leaves (it is in the gear menu) |
| Branch widget popup (Place) | Picker | Size M; actions are the first section; options gear in the field |
| Branches popup | Picker | The same picker without the head |
| Branch submenu | Menu | Padding 4 to 6; order of 3.1 |
| Which place the tools follow | Picker | Size M; two sections; hand-made rows and keys go |
| Run configuration chooser | Picker | Size M; row actions on the selected row; the three foot rows become one section "More" |
| Session widget popup | Picker | Size M; [New] in the head; foot Search All Sessions… |
| Main menu drop-down | Menu | Rows 24 everywhere |
| In the Background | Popover | Width 400; its × stays |
| Status bar: items that did not fit | Popover | Width content; the items keep their own popups |
| Memory details | Popover | Width 320; label and number rows |
| Language servers | Popover | Width 400; row actions are icon buttons with tooltips |
| File encoding | Picker | Size S; settings link in the foot; choosing asks Reload, Convert or Cancel (rule 29) |
| Scheduler status | Popover | Width 320 |
| Agents popup | Picker | Size M; [New…] in the head |
| Remote host resources | Popover | Width 400 |
| Hidden tabs | Picker | Size S; rows 26 to 24 |
| Project Color | Popover | Width 320; the shared colour parts |
| Stripe button drag ghost | Drag Mark | Shared mark; layer from the token |
| Editor drop zones | Drag Mark | Shared wash |
| Drag ghost (rows, tabs) | Drag Mark | This is the shared mark |
| Presentation Assistant | Not a popup | A mark (rule 22): bottom centre, no buttons, 4 s |
| Question from the team | Popover | Width 320; one primary answer, the rest as rows; its × stays |
| Phone quick menu | Menu | Sheet, as every menu on the phone |
| Request card over the workbench | Not a popup | Docked in the workbench; takes the popup type scale only |

**Project** (4)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Rename error | Tooltip | Danger mark and the reason; stays while the name is wrong |
| File drag ghost | Drag Mark | Shared mark with a count |
| Full row popout | Tooltip | Opens after 600 ms like the others, over the row |
| Tree speed search | Search | Field part alone, at the top of the tree; letters matched in the rows |

**Commit, Git log, diff, merge, stash, shelf, Subversion** (15)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Commit options | Popover | Width 320; checks in sections |
| Commit message history | Picker | Size M; full message as preview |
| Choose Commit to Amend | Picker | Size M |
| Target changelist | Picker | Size S; New Changelist… last |
| Changed files | Picker | Size M, tree rows; three head buttons become icons |
| Push target branch | Completion | Shared list |
| Repositories filter | Picker | Checks in the icon column; hand-made rows go |
| Paths editor | Popover | Width 400; error under the field |
| Branch filter | Picker | Size S |
| Choose several | Picker | As Choose several of navigation |
| Branch name prefixes | Completion | Shared list |
| Commit hover card | Card | The commit card: the same as Blame details |
| Incoming and Outgoing Commits | Picker | Size M, two sections |
| Commit message completion | Completion | Shared list |
| Diff: next file hint | Tooltip | At the edge of the diff, 4 s |

**Pull Requests and Issues (GitHub)** (9)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Reviewers, assignees, labels, filters | Picker | Size S; faces in the icon column; checks at the right |
| Submit Review | Popover | Width 400; verbs as buttons in the foot; its × stays, [Discard] asks |
| Pull request branch | Menu | Copy Branch Name first, then the branches |
| Commits of the pull request | Picker | Size M |
| Hover balloon on a list row | Card | Popup fill and frame, not the tooltip's; size S |
| Reactions | Popover | One row of 8 icon buttons, arrows move |
| Commit suggestion | Popover | Width 400; one field |
| Creation error | Card | Problem slot with Copy in the foot |
| Head and base branch | Picker | Size M; repository as a select in the head |

**Agents and agent chats** (16)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Composer completion: / commands, @ files, # pull requests, shell | Completion | Shared list; sections by kind |
| Stashed Prompts | Picker | Size M; Delete on the selected row |
| Session settings | Popover | Width 320 |
| Model and effort | Picker | Size S; effort as a segmented control in the foot |
| Permission mode | Picker | Size S; hand-made rows go; one line under each mode is its detail |
| Tools and skills of the session | Picker | Size M with checks |
| Session files and links | Picker | Size M; row actions on the selected row |
| Context and usage | Popover | Width 320 |
| Compare Models | Popover | Width 400; checks in sections by agent |
| Who gets this | Picker | Size S |
| Resume in | Menu | Hand-made rows go; Recommended is a detail |
| Ticket | Picker | Size M |
| Turn outline | Picker | Opens on click or key; hovering the rail shows a Tooltip with the turn |
| File or image reference card | Card | Size M; can be entered; layer from the token |
| Large image | Card | Size L, opened by click |
| Composer drop overlay | Drag Mark | Shared wash with its words |

**Run and tests** (4)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Add a configuration to run together | Picker | Size S |
| Add New Configuration | Picker | Size S, sections by family |
| Expanded field | Popover | As wide as the field; [Cancel] and [OK] stay; ⌘↩ keeps, Esc drops |
| Argument completion | Completion | Shared list |

**Debug** (4)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Evaluate: history | Picker | Size M |
| Watch field: history | Picker | Size M |
| Expression completion | Completion | Shared list; hand-made rows go |
| View value | Card | Size L, code body; Copy in the foot |

**Database and results** (11)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Column filter | Popover | Width 320; field, checks, foot [Clear] |
| Columns | Picker | Size S with checks |
| Quick Documentation of a table | Card | The symbol card for a table |
| Aggregate function | Picker | Size S |
| WHERE / ORDER BY history | Picker | Size M; ⌫ removes a row |
| WHERE / ORDER BY completion | Completion | Shared list; padding 4 to 6 |
| Schemas to show | Popover | [Cancel] and [Apply] stay |
| Diagram in a popup | Card | Size L |
| Column drag ghost and drop mark | Drag Mark | Shared mark |
| Grid filter pill | Tool Strip | Border and corner of the strip |
| Result pager | Tool Strip | As is, on the shared strip |

**Terminal** (3)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Rename terminal tab | Popover | One field on the tab |
| Terminal drop zone | Drag Mark | Shared wash |
| Terminal find bar | Not a popup | Docked bar; the shared find bar |

**Browser** (1)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Still picture label | Tooltip | Shared frame, does not time out |

**Settings** (4)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Override File Type | Picker | Size S |
| Font list | Completion | Shared list, each name in its face |
| Sync with OS: themes | Popover | Width 320 |
| Check Connection | Popover | Width 400; the result under the field |

**Tools** (1)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Languages of a server | Picker | Size S with checks |

**Templates** (1)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Template contexts | Popover | Width 320 |

**Viewers and Markdown** (5)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Symbol peek in Markdown | Card | The symbol card, pinned |
| Reading settings | Popover | Width 320 |
| Rich text toolbar menus: heading, list, table, more | Menu | Four real Menus: rows 24, 13px, in the Esc stack, never cut off |
| Rich text: insert link or image | Popover | Width 320; [Apply] in the foot |
| Diagram full screen | Card | Size L; zoom on a Tool Strip |

**HTTP Client and Endpoints** (3)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Pick an endpoint | Picker | Size M; method in the icon column's place, 44 wide |
| Ask Claude about a request | Popover | The Ask composer with the request quoted |
| Add step | Completion | Shared list |

**Comments** (3)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Comment + button | Tool Strip | One strip button; also Comment… in the menu |
| Comment thread card | Popover | Set into the text, open or minimized (3.12); a Popover of 320 only beside a pin. No Resolve |
| Comment mode banner | Tool Strip | Corner 12 to 6; top centre |

**Factory (board, task, design, manage, setup, Azure)** (15)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Add a Member | Popover | Width 400 |
| Set aside | Picker | Size M; Take Back on the selected row |
| New Task | Popover | Width 400; the one popover that keeps its text when you click outside |
| Setup plan details | Popover | Width 400; its × stays |
| Needs you | Popover | Width 400; questions as rows |
| Found work | Picker | Size M |
| Roles of a skill | Popover | Width 320 |
| Limits | Popover | Width 320; its × stays, [Change…] in the foot |
| @ mentions in the write box | Completion | Shared list; rows 26 to 24 |
| Table in full | Card | Size L |
| Cost chart tip | Tooltip | Shared frame; shows on focus too; not hidden from screen readers |
| Azure confirm | Confirm | The shared confirm with a command and rows |
| Design canvas card and tools | Tool Strip | Typed-in 10 becomes the strip's 6; no ring made of shadow |
| Task details over the page | Not a popup | A panel that slides over: a tool window in overlay mode |
| Design stage cue | Tool Strip | One line and its button |

**Game** (1)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Pin a note on a picture | Popover | Width 320; hints from the keymap |

**Plugins** (2)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Plugin overlay | Popover | The frame is ours, the contents the plugin's; layer popup |
| Screenshot viewer | Card | Size L; previous and next in the head |

**deployment** (1)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Upload hint | Drag Mark | Shared wash with its words |

**Performance** (1)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Performance overlay | Tool Strip | Developer tool: shared strip, draggable |

**Text fields and forms** (6)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Select list | Picker | Size: as wide as the field, up to 12 rows; the field part from 12 rows |
| Editable combo list | Completion | Shared list |
| Recent Searches | Picker | As wide as the field; ⌫ removes a row |
| @ mentions in a review comment | Completion | Shared list |
| Tooltip | Tooltip | Max 720 to 480; see section 5 |
| Native tooltip | Tooltip | All 909 become the product's tooltip |

**Notifications, confirms and prompts** (13)

| Popup | Becomes | What changes |
| --- | --- | --- |
| Balloon | News | A card in the status bar; one action |
| News in the status bar | News | The one form of news (3.10) |
| Toast | News | The same card in the status bar |
| Confirm | Confirm | This is the shared one |
| Confirm with a checkbox | Confirm | The check sits left in the foot |
| Error message | Confirm | One button; Copy Message as an icon. If nothing has to be decided, News |
| Prompt for one text | Confirm | The shared prompt: label, field, error |
| Confirm (version control) | Confirm | Own copy goes |
| Prompt (version control) | Confirm | Own copy goes; the name check is a prop |
| Prompt (services) | Confirm | Own copy goes |
| Confirm and prompt (GitHub) | Confirm | Own copies go |
| MCP client wants to run | Confirm | The command in the code block; Deny takes the focus |
| Open File Request | Confirm | Path in the code block; Cancel takes the focus |

### 6.2 The editor's popup shell: 55 rows

The inventory's 2.1.1 has 76 calls: 9 are already in 6.1, 12 open dialogs (rename, preview, reformat) and are not popups. The other 55:

| Family | Rows | Becomes | What changes |
| --- | --- | --- | --- |
| Choose a target: declarations, implementations, mappings, feign, templates, target files | 21 | Picker M | Head "Declarations of ‹name›" with the count; container as detail, path as value; ⇧↩ Split Right; Open in Find in the foot |
| Choose how: statement, expression, occurrences, extraction, code action variants, import, tag style, language, column alignment, spelling | 15 | Picker S | The part it acts on is lit in the text; no field under 12 rows; preview where the action has one |
| Choose a place or host: folding regions, SSH and P2P hosts, Subversion branches and folders, plugin prompts, copy a reference | 8 | Picker S or M | Field from 12 rows; the way to add one is the last row |
| Documentation, definition and file preview | 6 | Card | Slots of 3.7; pinned from the start when opened by key |
| Name for a new thing: extract, move to package, class or file | 5 | Popover | One field; suggestions as rows; "↩ Extract", "⇧F6 More Options…" in the foot |

### 6.3 Menus: 354 rows

| Pattern | Rows | Becomes | What changes |
| --- | --- | --- | --- |
| Actions on a thing | 216 | Menu | Order of 3.1. Names of part 4. No icon column. Ask line in the foot. Reasons on greyed rows. Red only by 3.6 |
| View options and settings | 59 | Menu | Checks only, headings Group By, Sort By, Show; Configure… last. No Ask line |
| A few fixed choices | 28 | Menu | The one in use has the check; the way to configure is last. No Ask line |
| Add or new | 14 | Menu | An icon on every row, the most used first, then by family. No Ask line |
| A list from data | 37 | Picker S | Leading check or icon on every row, field from 12 rows, ⌫ removes from a history, the way to add or configure in the foot |
| **All** | **354** | | |

By place, with the menu numbers of the inventory's part 3:

| Place | Rows | Actions on a thing | View options | Fixed choices | Add or new | From data: Picker |
| --- | --- | --- | --- | --- | --- | --- |
| In code | 19 | M002 M003 M004 M005 M016 M017 M171 M173 M174 M181 M182 M224 M225 M242 M299 | M001 M009 M010 | M072 | – | – |
| Navigation and search | 7 | M230 M231 | M233 M347 | M266 | – | M232 M348 |
| Window chrome | 37 | M006 M007 M008 M011 M012 M183 M197 M202 M273 M274 M338 M339 M340 M341 M344 M345 M349 M350 M351 M354 | M013 M014 M015 M275 M331 M343 M353 | M198 M201 M342 | – | M206 M207 M208 M248 M249 M257 M352 |
| Project | 6 | M188 M189 M190 M191 M192 | – | M193 | – | – |
| Commit, Git log, diff, merge, stash, shelf, Subversion | 51 | M279 M280 M281 M282 M284 M285 M287 M288 M289 M290 M294 M295 M296 M297 M298 M300 M302 M303 M305 M306 M307 M308 M309 M310 M311 M314 M315 M320 M321 M323 M325 M326 M327 | M276 M277 M278 M283 M286 M292 M293 M304 M317 M322 | M291 M319 | – | M301 M312 M313 M316 M318 M324 |
| Pull Requests and Issues (GitHub) | 16 | M145 M147 M148 M149 M151 M152 M153 M157 M159 M160 | M146 M155 M156 | M158 | – | M150 M154 |
| Pull Requests (Azure DevOps) | 3 | M052 | – | M050 M051 | – | – |
| Agents and agent chats | 30 | M018 M020 M021 M022 M023 M024 M026 M027 M028 M029 M030 M031 M032 M035 M036 M037 M038 M039 M040 M041 M042 M043 M045 M046 | M019 M034 | M033 M047 | M025 | M044 |
| Run and tests | 21 | M200 M205 M210 M211 M213 M214 M219 | M204 M209 M215 M216 | M212 M217 M220 | M199 M218 | M203 M221 M222 M223 M226 |
| Debug | 9 | M088 M089 M090 M091 M092 M093 M094 | M086 | – | – | M087 |
| Database and results | 12 | M075 M077 M080 M082 M083 | M074 | M079 M081 M085 | M076 | M078 M084 |
| Terminal | 4 | M267 M268 M270 | – | M269 | – | – |
| Browser | 8 | M053 M054 M057 M058 M059 M060 | M055 M056 | – | – | – |
| Services | 4 | M240 M241 | M239 | – | M238 | – |
| Maven, Gradle, sbt | 5 | M062 M063 M064 M066 | M065 | – | – | – |
| Build | 1 | M061 | – | – | – | – |
| Problems, Find Usages, Hierarchy | 5 | M067 M068 M069 M070 | – | – | – | M071 |
| Find, Structure, Bookmarks | 7 | M227 M228 M229 M234 M235 | M236 M237 | – | – | – |
| TODO | 2 | M272 | M271 | – | – | – |
| Logcat | 1 | – | – | – | – | M175 |
| Python Packages | 2 | M195 | – | – | M194 | – |
| Profiler | 1 | M187 | – | – | – | – |
| Inspection results | 2 | M048 M049 | – | – | – | – |
| Remote Host | 1 | M095 | – | – | – | – |
| Settings | 20 | M243 M245 M246 M247 M255 M256 M258 M260 M262 | M244 M261 M263 | – | M250 M251 M252 M253 M254 M259 | M264 M265 |
| Viewers and Markdown | 2 | M328 | M329 | – | – | – |
| HTTP Client and Endpoints | 11 | M161 M163 M164 M165 M166 M167 M168 M170 | M172 | – | M162 | M169 |
| Comments | 1 | M073 | – | – | – | – |
| Factory (board, task, design, manage, setup, Azure) | 47 | M097 M098 M103 M104 M108 M111 M112 M115 M119 M120 M121 M122 M123 M125 M127 M128 M129 M132 M133 M136 M139 M140 M143 | M101 M106 M110 M113 M117 M130 M131 M137 M141 | M100 M102 M107 M118 M124 M134 M135 M138 | M109 | M099 M105 M114 M116 M126 M142 |
| Game | 1 | – | M144 | – | – | – |
| Plugins | 7 | M177 M178 M185 M186 | M179 M180 M184 | – | – | – |
| .NET | 1 | M096 | – | – | – | – |
| Notebook | 1 | M176 | – | – | – | – |
| Remote Development | 1 | M196 | – | – | – | – |
| Vim | 1 | M330 | – | – | – | – |
| Welcome | 6 | M332 M333 M334 M336 M337 | M335 | – | – | – |
| Text fields and forms | 1 | M346 | – | – | – | – |

Particular changes, beyond the pattern:

| Menu | What changes |
| --- | --- |
| M003, M004 Editor | Order 1 to 7: context actions; declaration, usages, Go To ▸, Open In ▸ (takes Split Right); clipboard; Rename, Refactor ▸, Generate; Run when there is one; Compare With ▸, Local History ▸, Git ▸; Folding ▸, Column Selection Mode. The ask box moves from the top to the foot. The two menus become one |
| M005 Gutter | Breakpoint and bookmark rows first; Appearance ▸ and "Configure…" last |
| M006, M007 Editor tab | IDEA's rows to close, the four splits and Rename File… stay; the groups follow the order |
| M008 Tab actions | Undo and Redo first, as today; the rest is the tab menu |
| M011, M188, M191, M192 Project | New ▸ stays first; Jump to Source next; Delete… moves from the middle to the end and is red; Mark Directory as ▸ and Mark File as ▸ stay. The empty area keeps New ▸, Paste, Reload from Disk |
| M016 Card's More | Stays on a card that is pinned or opened by key, with Back and Forward |
| M047 Send to Agent | With one session the Ask line does it; with several the menu to choose one stays |
| M054, M055, M056 Browser | Open first; page size in Set Up |
| M067, M069, M211, M234, M302 Tabs of tool windows | Close Tab, Close All Tabs, Close Other Tabs, as today |
| M053, M082, M083, M159, M268 Other tabs | Close first, with the rows each has today; Pin Tab and Rename… move down |
| M068 Problem | Show Context Actions, Jump to Source; copy; severity and suppression in Set Up |
| M075 Database | One order for all nine node types; Refresh in Set Up; Drop… last and red, ⌘⌫; Navigation ▸ keeps its name |
| M080 Grid cell | Copy, Copy As ▸ (takes the five other copies); Edit Cell, Set NULL, Set DEFAULT in Change |
| M097 Board card | 43 rows: Open; Go ▸; copy; Move ▸, Priority ▸, Size ▸ in Change; Set Aside last, not red (rule 23); Ask the Lead |
| M121 Repository | 11 groups become 5 |
| M178 Plugin, Disable | The plugin's own menu, M177 |
| M180, M335, M343 Gears | Settings… first, then what is set most; Check for Updates last |
| M193 Select In | Numbers stay |
| M205, M088, M267 Consoles and terminal | Copy and Paste in the clipboard group; Clear is Set Up; Close Session… last |
| M228 Bookmarks, empty area | Only what needs no bookmark |
| M280 Changed file | Show Diff, Jump to Source; Open In ▸; copy; commit, move, shelve, patch; history; Rollback… and Delete… last. The five versions of the menu keep one order |
| M298 VCS Operations | IDEA's order and numbers stay: 1 Commit… to 9 Push…; it is the one menu outside 3.1, because people know the numbers |
| M311 Commit | Open: Show Diff, Show Repository at Revision; the copy rows move from first to group 3; reset, drop and undo go to Remove and are red when pushed work is lost |
| M331 Vim | Stays; Settings… last |
| M340, M344 Bars | Checks only |
| M349, M350 Stripe button | Hide is group 1: closing |
| M065, M086 Options with one check | Stay a menu (rule 6) |
| M353, M354 Tool window | View options of the window first, then Move To ▸, View Mode ▸, Resize ▸; Hide last ⇧Esc |

25 rows of the inventory repeat another row's items (keyboard and pointer, with and without the ask box): each pair is one menu.

**The main menu** (3.4) keeps its order: it is the map IDEA users know, and on macOS the system draws it. Names follow part 4.
**Selects** (408) count as one row in 6.1.

## 7. The code change

| Today | Becomes |
| --- | --- |
| `Popup` | Stays: the one frame, place, layer, Esc stack, focus. Takes `kind` and `size` instead of a width |
| New `PopupHead`, `PopupField`, `PopupFoot`, `PopupRow` | The parts. Every kind below uses them. `PopupRow` takes badge, dot, method, row actions, value and meter; `PopupFoot` picks the Ask line's form by width |
| `Menu`, `MenuList`, `showContextMenu` | Stay, on `PopupRow`. Items carry `group: 1…8`; the menu sorts and draws the lines, so no separators in features. Filter by typing becomes the same in both |
| `PickerPopup`, `HiddenTabsPopup`, `SearchHistoryMenu`, editor list popup, `SelectListbox` | Merge into one `Picker` |
| Search windows on `Dialog` | One `SearchWindow` on `Popup`; everything found by name registers a tab in it |
| `HoverCard`, CodeMirror hover styles, `HoverBalloon`, blame, commit, reference and plugin cards | One `Card` with slots; CodeMirror only says where |
| 13 completions and `EditableCombo` | One `CompletionList` |
| Five sets of confirms and prompts | `confirm()` and `promptText()` in `src/workbench/messages.tsx` |
| `Tooltip`, `tooltipAttrs` | Stay; `Button` uses it; native `title=` goes |
| `Balloons`, `Toast`, the news line of the status bar | One `StatusNews` in the status bar |
| Comment cards, reply boxes | One `CommentThread`, open or minimized, for pages, code, pictures and reviews |
| `FloatingToolbar`, `FontZoomIndicator`, line buttons, banners | One `ToolStrip` |
| Four drag ghosts | `src/ui/pointerDrag.ts` |
| Tokens | `--radius-popup` (8), `--radius-floating-toolbar` (3) go; `--radius-popup-large` takes the name `--radius-popup`; `--shadow-balloon` goes; `--agent-claude` is new. Layers typed in go |
