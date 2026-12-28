# Popups: the inventory

Read from the code of this branch, 27 December 2026. The app was not run. Keys are the macOS defaults.
"Popup" here is everything that floats over the workbench and goes away. Dialogs are only listed (part 7).

How to read it: part 2 has one row per popup. A row that ends in "see M123" has its items in part 3. "Rows as written" counts what the code names; a list built from data counts as one. The "opens" text of the smaller menus comes from the component that opens them, not from trying it.

## 1. The primitives

| Primitive | File | For | Metrics and tokens | Keyboard and focus | Used by |
| --- | --- | --- | --- | --- | --- |
| Popup | `src/ui/Popup.tsx` | Any floating surface with free contents | offset 4, 6px to the window edge; `--bg-popup`, 1px `--border-popup`, `--radius-popup-large` (10), `--shadow-popup`, z `--z-popup` (1000); opens with a 2px slide in `--dur-fast` (80 ms); no padding of its own | role dialog; Esc closes the top one; takes focus and gives it back by default (`autoFocus`, `restoreFocus`); closes on outside click and when the window loses focus; can drag and resize | 111 |
| Menu, MenuList | `src/ui/Menu.tsx` | Drop-down menus and submenus | padding 6 0; 180 to 420 wide; rows 24 (22 compact), margin 0 6, radius 4; icon column 16; line margin 4 14; heading in `--fs-small`, muted; selection `--bg-tree-selected` | arrows, Home, End, ↩, Space, → and ← for submenus, Esc; 1 to 9 when numbered; type to search in Menu and in titled or numbered context menus, else jump by first letter; submenu opens after 120 ms, closes after 200 ms, 300 ms of aim help | 116 + 12 |
| showContextMenu, ContextMenuHost | `src/ui/Menu.tsx:1144` | Right-click menus, and menus opened from code | as Menu; may have a title or a header slot (the ask box) | as Menu; `owner` says where focus returns | 241 calls |
| PickerPopup | `src/ui/PickerPopup.tsx` | A Popup that becomes a sheet on the phone | as Popup | as Popup | 9, and inside others |
| Select, SelectListbox | `src/ui/Select.tsx:577` | One of many in a form or a popup | field 28 high; list padding 6 0, max 320 high, rows 24; optional search field | arrows, type to select, Esc | 408 + 11 |
| EditableCombo | `src/ui/EditableCombo.tsx:115` | A text field with a list | list padding 6 0 | focus stays in the field | 6 |
| Tooltip | `src/ui/Tooltip.tsx` | Name and shortcut of a control | padding 6 10; `--radius-tooltip` (6); max 720; offset 6; `--shadow-tooltip`; z 1200. Stripe variant: padding 8 12, radius 4 | after 600 ms, 400 ms when one was just open; also on focus; cannot be hovered into | 1397 IconButton titles, 428 `tooltipAttrs`, 21 `data-tooltip` |
| HiddenTabsPopup | `src/ui/HiddenTabsPopup.tsx:103` | Tabs that did not fit | 340 wide, rows 26, up to 10 shown | list keys, speed search | 1 shell, every tab strip |
| FloatingToolbar | `src/ui/FloatingToolbar.tsx` | Tools over content (diagrams, images, rendered pages) | padding 2; radius 3; `--bg-floating-toolbar`; no border, no shadow; z 5; hides after 1400 ms | Tab reaches it | 7 |
| FontZoomIndicator | `src/ui/FontZoomIndicator.tsx:32` | Font size after a zoom | radius 3 with `--shadow-popup` | goes after 5 s; hover or focus keeps it; Esc | 5 |
| ColorPicker, ColorInput | `src/ui/ColorPicker.tsx:153`, `src/ui/ColorInput.tsx:47` | Colours | 304 wide | Tab order, Cancel and Apply | 4 + 2 |
| SearchHistoryMenu | `src/ui/SearchHistoryMenu.tsx:12` | Recent texts of a search field | a Menu | a Menu | 2 |
| Editor list popup | `src/editor/lsp/Popups.tsx:421` | Targets, intentions, choices at the caret | 360 to 720 wide; padding 0; title bar; rows 24 | list keys, speed search, → submenu, pin to Find | 76 calls with its other kinds |
| Editor tooltip | `src/editor/core/cm/theme.ts:459`, `src/editor/lsp/theme.ts` | Everything CodeMirror shows: completion, hover, parameter info, hint | base radius 8; hover padding 10 14, max 580 × 380; completion max 720, 11 rows; navigation info radius 10 with an arrow | focus stays in the text, except the pinned hover | 14 kinds |
| Balloons | `src/workbench/Notifications.tsx:153` | News that wants attention | 360 wide; padding 8 12; radius 10; `--shadow-balloon`; gap 8; up to 3, bottom right of the editor; z 899; slides in 12px | never takes focus; the timer stops under the pointer and while the window is inactive | 97 notify calls |
| Toast | `src/ui/Feedback.tsx:112` | The same without a workbench | as a balloon | role status | phone, small windows |
| Dialog | `src/ui/Dialog.tsx:808` | Modal windows, search windows, confirms | z 900; `--radius-dialog` (10), `--shadow-dialog`; `alert`: radius 8 with an inset ring; `position="top"`: 10vh from the top; `popup`: closes on outside click | traps focus, gives it back; Esc; ↩ is the default button | 285 |
| Tree popout and tree search | `src/ui/Tree.tsx:1340`, `:1415` | The rest of a cut row; letters typed in a tree | radius 4, z 1000 | Esc clears the search | every Tree |
| Drag ghost | `src/ui/pointerDrag.ts:214` | What is being dragged | 85% opaque, `--shadow-tooltip`, z 1200 | Esc cancels | tabs, rows, stripes |

Tokens in `src/styles/tokens.css`: `--radius-popup` 8, `--radius-popup-large` 10, `--radius-dialog` 10, `--radius-tooltip` 6, small, row and control radii 4, floating toolbar 3. Layers: panel 10, background 20, dialog 900, popup 1000, toast 1100, tooltip 1200. The stack that decides who gets Esc is `src/ui/popupState.ts`.

On the phone, pickers and menus become sheets from the bottom.

## 2. Every popup, grouped by where it shows

"Inside" names the parts in order. [Name] is a button. Text in quotes is what the user reads. Parts that show only in some states are listed too. Size gives the CSS where there is one; "content" means no fixed size.

### 2.1 In code

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Code completion | ⌃Space, ⌃⇧Space, or while typing | completion | CodeMirror tooltip | `src/editor/lsp/completion.ts:2083` | rows: kind badge, name with matched letters, detail and type at the right; documentation pane at the side; foot with key hints and ⋮ | up to 720 wide, 11 rows |
| Parameter Info | ⌘P, or typing "(" | hover | CodeMirror tooltip | `src/editor/lsp/signature.ts:45` | each overload, the current parameter in bold, its documentation | own padding in lsp/theme.ts:363 |
| Code hover card (Quick Documentation) | Hover, F1 / ⌃J | hover | CodeMirror tooltip | `src/editor/lsp/HoverCard.tsx:551` | head: kind icon, name, container; the problem with its type comparison and "Full names"; signature; documentation; assigned from; last change; foot: More actions ⌘., usages, links, More Actions menu | max 580 × 380 |
| Problem hover / Error Description | Hover a squiggle, ⌘F1 | hover | CodeMirror tooltip | `src/editor/lsp/hover.ts:535` | severity, message, source and code, first fix and More actions | max 580 × 380 |
| Quick Documentation, pinned; Macro Expansion; type of expression | F1 twice; Show Macro Expansion; Type Info | hover | Popup | `src/editor/lsp/Popups.tsx:779` | the same card as the hover, with back and the menu | content |
| Quick Definition / Quick Type Definition | ⌥Space, ⌘Y | hover | Popup | `src/editor/lsp/Popups.tsx:837` | head: icon and name, or a select of definitions; place; [Previous] "n/m" [Next] [Edit Source]; the code | width:600px; height:400px |
| Quick Preview of a file | Space in the Project view | hover | Popup | `src/editor/lsp/FilePreviewPopup.tsx:83` | head: icon, path; the file; states Loading… and error | width:min(720px, 90vw); height:min(480px, 70vh); padding:0 |
| Editor list popup (shell of 53 lists, see 2.1.1) | Many actions | list | Popup | `src/editor/lsp/Popups.tsx:421` | head: title, spinner, [pin]; rows: detail, icon, label, container, path, → submenu; optional preview; "Computing…" or "Nothing matches" | min-width:360px; max-width:min(720px, 90vw); padding:0; min-width:min(360px, 90vw); width:500px; min-width:0; max-width:calc(100vw - 12px); min-width:0; min-width:min(360px, 90vw) |
| Show Context Actions (intentions, quick fixes) | ⌥↩, bulb | list | Editor list popup | `src/editor/lsp/intentions.ts:634` | spinner while computing; rows: bulb or error icon, title, → submenu; preview panel at the side | min 360, max 720 |
| Intention submenu | → on a row | menu | Popup | `src/editor/lsp/Popups.tsx:573` | list | min-width:200px; max-width:420px; padding:6px 0 |
| Import class hint, then Import list | Automatic on an unresolved name; ⌥↩ | list | Editor hint + list popup | `src/editor/lsp/importPopup.ts:348` | "‹name›? ⌥↩" hint; then each candidate with its package | hint: text wide |
| Rename in place | ⇧F6 | other | CodeMirror tooltip | `src/editor/lsp/inplaceRename.ts:96` | box in the text; lookup under it: suggested names; foot "↩ Rename, ⇧F6 more options" | lookup: lsp/theme.ts:511 |
| Name popup (new variable, constant, move to package, class or file) | Extract Variable, Move… | other | Popup | `src/editor/lsp/Popups.tsx:612` | title; field "New name"; suggested names as buttons; foot "↵ Rename · Esc Cancel" | width:300px; padding:10px 12px |
| Refactor This | ⌃T | list | Editor list popup | `src/editor/refactor/refactorThis.ts:477` | numbered rows, compact | content |
| Generate | ⌘N in code | list | Editor list popup | `src/editor/lsp/actions.ts:651` | compact rows | content |
| Unwrap/Remove | ⇧⌘⌫ | list | Editor list popup | `src/editor/core/extras.ts:85` | compact rows; the row's range is highlighted in the text | content |
| Surround With, Insert Live Template, From Template | ⌥⌘T, ⌘J, ⌥⌘J | list | PickerPopup | `src/features/templates/popup/Chooser.tsx:105` | list; "Nothing to show"; mnemonic label | min-width:260px; max-width:520px; width:320px; min-width:0 |
| Editor hint | After an action that found nothing or has something to say (178 calls) | balloon | CodeMirror tooltip | `src/editor/lsp/hint.ts:81` | one line of text, sometimes a link | 4 s, or until the next edit |
| ⌘ hover info (what the link opens) | Hold ⌘ over a symbol | hover | CodeMirror tooltip | `src/editor/lsp/navigation.ts:1522` | signature or path; arrow to the word | content |
| Folded text preview | Hover a fold mark | hover | CodeMirror tooltip | `src/editor/core/cm/foldPreview.ts:64` | the folded code | 88 characters × 16 em |
| Replace preview | Replace bar, on the current match | hover | CodeMirror tooltip | `src/editor/core/cm/find.ts:533` | the replacement, up to 6 lines; arrow | max 400 |
| Navigation bar popup | ⌘↑ | other | Popup | `src/editor/core/view/NavBarPopup.tsx:354` | the crumbs from project to symbol; the children of the chosen one below | width:max-content; font-size:var(--fs-chrome) |
| Navigation bar: children of a crumb | ↩ or ↓ on a crumb | list | Popup | `src/editor/core/view/NavBarPopup.tsx:399` | list Children | width:max-content; font-size:var(--fs-chrome) |
| Breadcrumb children | Click a crumb in the status bar | list | Popup | `src/editor/core/view/NavBarPopup.tsx:522` | list | width:max-content; font-size:var(--fs-chrome) |
| Ask Agent About Selection | ⌥⌘I | popover | Popup | `src/features/agents/inlineAsk/InlineAsk.tsx:64` | "Ask about ‹…›"; "+ 1 problem"; "+ ‹…› problems"; field Question; "Send to"; select Send to; [Cancel]; [Ask (⌘↩)]; "Ask" | width:460px; max-width:calc(100vw - 24px); padding:var(--space-3); border-radius:var(--radius-popup-large); gap:var(--space-2); background:var(--bg-popup); box-shadow:var(--shadow-popup) |
| Send to Agent button | Select code | floating toolbar | own | `src/features/agents/selectionButton.ts:30` | one 20px icon button at the end of the selection (this is the only editor selection toolbar) | 20 × 20 |
| Value hover while debugging | Hover an expression; ⌥⌘F8 | hover | CodeMirror tooltip | `src/features/debugger/editor/valueTooltip.ts:511` | value; + opens a tree of its members | expanded 560 × 360, own resize handles |
| Run to Cursor button | Hover a line number while paused | floating toolbar | own | `src/features/debugger/editor/runToCursor.ts:99` | one icon button | row high |
| Breakpoint popover | Right-click a breakpoint; ⇧⌘F8 on its line | popover | Popup | `src/features/debugger/ui/Overlays.tsx:176` | title; Enabled; Suspend with All or Thread; Condition; [More] with its keys; [Remove]; [Done] | width:400px; font-size:var(--fs-ui) |
| Smart Step Into | ⇧F7 | list | Popup | `src/features/debugger/ui/Overlays.tsx:1667` | "Step Into"; list Calls on the current line | width:min(460px, calc(100vw - 12px)); font-size:var(--fs-ui) |
| Changed lines popup | Click a change mark in the gutter | popover | Popup (own frame) | `src/features/vcs/HunkPopup.tsx:388` | toolbar: [Previous Change] [Next Change] [Rollback] [Show Diff] [Copy Original Text] [stage] [unstage], "n of m", [Close], or a commit field; the original text, or HEAD and Staged (index) one above the other | width:max-content |
| Blame details | Hover the annotation column | hover | Popup | `src/features/vcs/BlamePopup.tsx:169` | commit id (link), Author, Date; subject; message with links | width:max-content; max-height:min(480px, 65vh); font-size:var(--fs-ui) |
| Inline blame hover | Hover the blame text at the line end | hover | CodeMirror tooltip | `src/features/vcs/inlineBlame.ts:594` | commit, author, date, message as plain text | CodeMirror default |
| Plugin hover card | Hover a plugin mark (agent change, Sonar, …) | hover | CodeMirror tooltip | `src/features/plugins/decorationHover.ts:79` | the plugin's blocks; its actions; More Actions | 580 × 380, resizable |
| Plugin line buttons | Hover a line | floating toolbar | own | `src/features/plugins/hoverActions.ts:258` | 16px icon buttons, ⋮ | z 24 |
| Variable hover in a flow | Hover {{variable}} | hover | CodeMirror tooltip | `src/features/http-client/api/source/hover.ts:54` | value and where it comes from | content |
| Column hint in INSERT values | Hover a value | hover | CodeMirror tooltip | `src/features/database/valuesHints.ts:194` | column name and type | content |
| Completion in the workspace file | Typing | completion | CodeMirror tooltip | `src/features/database/WorkspaceEditor.tsx:516` | keys and values | CodeMirror default |
| Image hover in the message box | Hover [Image #n] | hover | CodeMirror tooltip | `src/features/agents/composerEditor.ts:61` | the image | content |
| Show Usages | ⌥⌘F7, or ⌘B on a declaration | list | Popup | `src/features/code-insight/UsagesPopup.tsx:565` | head: "Usages of ‹name›", "n found", read/write filter, scope select, spinner, [Show Preview] [Open in Find Tool Window] [Find Usages Settings…]; list: icon, file, line, code; optional preview at the side; drag edge | resizable; width remembered |
| Font zoom indicator | ⌘ wheel in the editor | other | FontZoomIndicator | `src/ui/FontZoomIndicator.tsx:32` | size, Reset, settings gear | 5 s |
| Check RegExp | ⌥↩ on a regular expression | popover | Popup | `src/features/check-regexp/CheckRegExpPopup.tsx:32` | "RegExp:"; " <Input aria-label="; "Sample:"; field Sample text; status | width:420px; padding:var(--space-3); gap:var(--space-2); font-size:var(--fs-ui) |
| Paste from History | ⇧⌘V | list | Dialog | `src/editor/core/view/PasteHistoryDialog.tsx:217` | list of clips; preview; Paste, Cancel | 560 |
| Go to Line:Column | ⌘L | other | Dialog | `src/editor/core/view/GotoLineDialog.tsx:35` | field; OK, Cancel | 340 |
| Colour picker | Click a colour swatch in the gutter or a field | popover | ColorPicker | `src/ui/ColorPicker.tsx:153` | field and hue strips; [eyedropper]; swatch; R, G, B, A%, HEX; recent colours; [Cancel] [Apply] | width:304px; max-width:calc(100vw - 12px); max-height:calc(100vh - 12px) |
| Highlighting Level | Action Highlighting Level | menu | showContextMenu | `src/editor/core/actions.ts:1213` | 1 row as written, 1 group; see M001 | 180 to 420 |
| Code lens menu | Right-click a lens above a line | context menu | showContextMenu | `src/editor/core/cm/codeLens.ts:149` | 3 rows as written, 2 groups; see M002 | 180 to 420 |
| Editor context menu, with ask box | Right-click in code (agents on) | context menu | showContextMenu | `src/editor/core/contextMenus.ts:277` | 62 rows as written, 6 groups; see M003 | 180 to 420 |
| Editor context menu | Right-click in code | context menu | showContextMenu | `src/editor/core/contextMenus.ts:278` | 62 rows as written, 6 groups; see M004 | 180 to 420 |
| Gutter context menu | Right-click the gutter | context menu | showContextMenu | `src/editor/core/model/slot.ts:307` | 13 rows as written, 2 groups; see M005 | 180 to 420 |
| Find options | Button in FindPanel | menu | Menu | `src/editor/core/view/FindBar.tsx:825` | 4 rows as written, 3 groups; see M009 | 180 to 420 |
| Filter search results | Button in FindPanel | menu | Menu | `src/editor/core/view/FindBar.tsx:833` | 4 rows as written, 2 groups; see M010 | 180 to 420 |
| More Actions | Button in DocView | menu | Menu | `src/editor/lsp/DocView.tsx:384` | 5 rows as written, 2 groups; see M016 | 180 to 420 |
| Inlay hint menu | Right-click an inlay hint | context menu | showContextMenu | `src/editor/lsp/inlay.ts:157` | 2 rows as written, 2 groups; see M017 | 180 to 420 |
| Colour notation menu | Pick a colour with several notations | menu | showContextMenu | `src/features/color-preview/providerSwatch.ts:106` | 1 row as written, 1 group; see M072 | 180 to 420 |
| Endpoint gutter menu | Click the endpoint gutter icon | menu | showContextMenu | `src/features/http-client/endpoints.ts:259` | 3 rows as written, 1 group; see M171 | 180 to 420 |
| Actions for URL | ⌥↩ or click on a URL | menu | showContextMenu | `src/features/http-client/spring/editor.ts:373` | 4 rows as written, 1 group; see M173 | 180 to 420 |
| Spring gutter menu | Click the gutter icon | menu | showContextMenu | `src/features/http-client/spring/editor.ts:592` | 2 rows as written, 1 group; see M174 | 180 to 420 |
| Hover: More Actions | ⋮ in a plugin hover | menu | showContextMenu | `src/features/plugins/decorationHover.ts:79` | 1 row as written, 1 group; see M181 | 180 to 420 |
| Line hover actions: More | ⋮ after the plugin line buttons | menu | showContextMenu | `src/features/plugins/hoverActions.ts:258` | 1 row as written, 1 group; see M182 | 180 to 420 |
| npm script gutter menu | Click the run icon in package.json | menu | showContextMenu | `src/features/run/npmGutter.ts:349` | 2 rows as written, 1 group; see M224 | 180 to 420 |
| Run gutter menu | Click the run icon | menu | showContextMenu | `src/features/run/runGutter.ts:159` | 6 rows as written, 2 groups; see M225 | 180 to 420 |
| Docker gutter menu | Click the gutter icon | menu | showContextMenu | `src/features/services/dockerGutter.ts:99` | 3 rows as written, 1 group; see M242 | 180 to 420 |
| Annotation menu | Right-click the blame column | context menu | showContextMenu | `src/features/vcs/blame.ts:671` | 9 rows as written, 1 group; see M299 | 180 to 420 |

#### 2.1.1 The lists and small windows of the editor popup shell

All 76 calls of `openPopup`. The shell is `src/editor/lsp/Popups.tsx`: title bar, optional spinner and pin, rows with speed search, optional preview at the side. Kinds `symbolRename`, `preview` and `reformat` are dialogs.

| Title | Kind | Called from | How |
| --- | --- | --- | --- |
| Custom Folding Regions | list | `src/editor/core/actions.ts:646` | at the caret |
| Copy Path/Reference | list | `src/editor/core/actions.ts:861` | at the caret |
| Inject Language | list | `src/editor/core/cm/injectLanguage.ts:154` | at the caret |
| Copy Path/Reference | list | `src/editor/core/copyPathChooser.ts:51` | at the caret |
| Choose the Statement to Unwrap/Remove | list | `src/editor/core/extras.ts:85` | compact, at the caret |
| chooserTitle("declaration", name, targets.length | list | `src/editor/core/index.ts:100` | pin, at the caret |
| Generate | list | `src/editor/lsp/actions.ts:651` | compact, at the caret |
| Reformat File: ‹name› | reformat | `src/editor/lsp/format.ts:571` | at the caret |
| Copy Path/Reference | doc | `src/editor/lsp/hover.ts:420` | at the caret |
| Copy Path/Reference | doc | `src/editor/lsp/hover.ts:603` | at the caret |
| Copy Path/Reference | definition | `src/editor/lsp/hover.ts:826` | at the caret |
| Import | list | `src/editor/lsp/importPopup.ts:348` | compact, at the caret |
| Copy Path/Reference | list | `src/editor/lsp/importsOnPaste.ts:357` | at the caret |
| Intentions | list | `src/editor/lsp/intentions.ts:634` | at the caret |
| opts.label | list | `src/editor/lsp/intentions.ts:739` | compact, at the caret |
| Copy Path/Reference | doc | `src/editor/lsp/macroExpansion.ts:45` | at the caret |
| searchingTitle(name, first.length | list | `src/editor/lsp/navigation.ts:448` | pin, at the caret |
| Choose Declaration | list | `src/editor/lsp/navigation.ts:977` | pin, at the caret |
| chooserTitle(kind, propertyKey.key, keys.length | list | `src/editor/lsp/navigation.ts:1179` | pin, at the caret |
| chooserTitle(kind, name, targets.length | list | `src/editor/lsp/navigation.ts:1217` | pin, at the caret |
| chooserTitle(kind, keys.name, keys.limitHit ? ‹name›+ : count, true | list | `src/editor/lsp/navigation.ts:1238` | pin, at the caret |
| chooserTitle(kind, name, others.length | list | `src/editor/lsp/navigation.ts:1293` | pin, at the caret |
| chooserTitle(kind, name, locs.length, fromSyntax | list | `src/editor/lsp/navigation.ts:1313` | at the caret |
| Choose Declaration of '‹name›' (‹name› found) | list | `src/editor/lsp/navigation.ts:1372` | pin, at the caret |
| Rename '‹name›' | symbolRename | `src/editor/lsp/rename.ts:120` | at the caret |
| Rename '‹name›' | symbolRename | `src/editor/lsp/rename.ts:172` | at the caret |
| Rename '‹name›' to '‹name›' | preview | `src/editor/lsp/rename.ts:444` | at the caret |
| Rename '‹name›' | symbolRename | `src/editor/lsp/rename.ts:532` | at the caret |
| Rename '‹name›' to '‹name›' | preview | `src/editor/lsp/rename.ts:588` | at the caret |
| parent.title | list | `src/editor/lsp/roslynActions.ts:52` | at the caret |
| action.title | list | `src/editor/lsp/roslynActions.ts:92` | at the caret |
| Change field name style in tags | list | `src/editor/lsp/semantic/go/tagStyle.ts:145` | at the caret |
| rename | list | `src/editor/lsp/spelling.ts:176` | at the caret |
| Copy Path/Reference | doc | `src/editor/lsp/typeInfo.ts:406` | at the caret |
| Choose Source Definition | list | `src/editor/lsp/typescriptCommands.ts:54` | at the caret |
| Move to File | list | `src/editor/lsp/typescriptCommands.ts:138` | at the caret |
| Copy Path/Reference | list | `src/editor/navigation/implementationGutter.ts:809` | pin, at the caret |
| method | list | `src/editor/navigation/index.ts:183` | at the caret |
| Copy Path/Reference | list | `src/editor/navigation/index.ts:212` | at the caret |
| Choose Target | list | `src/editor/navigation/index.ts:319` | at the caret |
| Expressions | list | `src/editor/refactor/expressionChooser.ts:23` | compact, at the caret |
| Extract Interface from '‹name›' | preview | `src/editor/refactor/extractInterface.ts:183` | at the caret |
| kind | preview | `src/editor/refactor/hierarchy.ts:191` | at the caret |
| Multiple occurrences found | list | `src/editor/refactor/introduce.ts:658` | at the caret |
| p.kind | rename | `src/editor/refactor/introduce.ts:733` | at the caret |
| Copy Path/Reference | list | `src/editor/refactor/javaMove.ts:152` | at the caret |
| Move ‹name› to Package | rename | `src/editor/refactor/javaMove.ts:353` | at the caret |
| Move ‹name› to Class | rename | `src/editor/refactor/javaMove.ts:370` | at the caret |
| Move ‹name› to a new file | rename | `src/editor/refactor/javaMove.ts:419` | at the caret |
| Move | preview | `src/editor/refactor/pythonMove.ts:131` | at the caret |
| Copy Path/Reference | list | `src/editor/refactor/refactorThis.ts:143` | at the caret |
| Refactor This | list | `src/editor/refactor/refactorThis.ts:477` | compact, at the caret, numbered |
| Refactor This | list | `src/editor/refactor/refactorThis.ts:491` | compact, at the caret |
| Safe Delete ‹name› '‹name›' | preview | `src/editor/refactor/safeDelete.ts:379` | at the caret |
| Multiple occurrences found | list | `src/editor/refactor/serverIntroduce.ts:152` | at the caret |
| Rename '‹name›' | rename | `src/editor/refactor/serverIntroduce.ts:485` | at the caret |
| Change Signature of '‹name›' | preview | `src/editor/refactor/signature.ts:473` | at the caret |
| Change Signature of '‹name›' | preview | `src/editor/refactor/signature.ts:538` | at the caret |
| Choose Target File | list | `src/features/code-insight/targetFiles.ts:7` | centred |
| Copy Path/Reference | list | `src/features/django/templateGutter.ts:126` | at the caret |
| direction | list | `src/features/http-client/spring/feignNavigation.ts:542` | at the caret |
| Choose Declaration | list | `src/features/jni/index.ts:92` | at the caret |
| Choose Target File | list | `src/features/logcat/MessageText.tsx:44` | at the caret |
| Choose Mapping Target | list | `src/features/plugins/navigationButton.ts:13` | at the caret |
| prompt.title | list | `src/features/plugins/runtimeUi.tsx:1010` | compact, at the caret |
| Copy Path/Reference | filePreview | `src/features/project-tree/ProjectView.tsx:294` | at the caret |
| File Path | list | `src/features/project-tree/filePath.ts:45` | top centre |
| Browse P2P Host | list | `src/features/remote-dev/index.ts:487` | top centre |
| Start SSH Session | list | `src/features/ssh/session.ts:166` | top centre |
| Browse SSH Host | list | `src/features/ssh/session.ts:184` | top centre |
| Recent Changes | list | `src/features/vcs/recentChanges.ts:58` | centred |
| Select Branch | list | `src/features/vcs/svnMergeFrom.tsx:98` | centred |
| urlTail(location | list | `src/features/vcs/svnMergeFrom.tsx:123` | centred |
| Set column alignment | list | `src/features/viewers/markdown/tableEdits.ts:232` | at the caret |
| Choose Declaration | list | `src/features/xml-java/index.ts:90` | at the caret |
| Choose Declaration | list | `src/features/xml-java/index.ts:98` | at the caret |

### 2.2 Navigation and search

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Search Everywhere; Go to Class, File, Symbol; Find Action; Text | ⇧⇧, ⌘O, ⇧⌘O, ⌥⌘O, ⇧⌘A | search | Dialog | `src/features/search/everywhere/SearchEverywhere.tsx:716` | tabs head 44px with filter and "open in tool window" buttons; field; rows in groups with "… more"; foot: details of the row and a link | 700 wide, near the top |
| Search Everywhere filter | Filter button | popover | Popup | `src/features/search/everywhere/FilterPopup.tsx:125` | Text: a file mask; Files: checks for File Types; Classes and Symbols: checks for Kinds and Languages | min-width:220px; max-height:60vh; padding:6px 0; width:min(280px, calc(100vw - 12px)); max-height:min(460px, 70vh); font-size:var(--fs-ui) |
| Recent Files; Switcher | ⌘E; ⌃Tab | search | Dialog | `src/features/search/recent/RecentPopups.tsx:375` | title and "Show edited only"; two columns: tool windows, files; foot: path | 720; Switcher 560 |
| Recent Locations | ⇧⌘E | search | Dialog | `src/features/search/recent/RecentPopups.tsx:704` | title and filter; code snippets with path | 720 |
| Find in Files / Replace in Files | ⇧⌘F, ⇧⌘R | search | Dialog | `src/features/search/find/FindInFiles.tsx:729` | head: title, file mask, filter, pin; field with toggles; scope tabs; results; preview; foot: Open in Find Window | 820, resizable, can be pinned |
| File Structure | ⌘F12 | search | Dialog | `src/features/search/structure/StructureView.tsx:609` | title, view options; field; tree | 540 |
| File Structure while it loads | ⌘F12 | search | Dialog | `src/features/search/structure/StructureView.tsx:394` | title; message | 540 |
| Show Bookmarks | ⌘F3 | search | Dialog (popup) | `src/features/search/bookmarks/BookmarkPopups.tsx:322` | list; preview; actions | 820 |
| Choose bookmark mnemonic | ⌥F3 | popover | Popup | `src/features/search/bookmarks/BookmarkPopups.tsx:131` | field Description; grid of 0 to 9 and A to Z; legend: Assigned bookmark, Current bookmark | content |
| Switch Session | Session widget; action Switch Session | search | Dialog | `src/features/agents/sessions/SessionsPopup.tsx:587` | field; groups Needs You, Running, Finished, Older; rows with state, place, changes; preview at the side; foot: keys | size remembered |
| Manage Projects / Recent Projects | File, Open Recent | search | Dialog | `src/features/welcome/RecentProjectsPopup.tsx:28` | field; project rows; foot | 560 |
| Run Anything | ⌃⌃ | search | Popup | `src/features/run-anything/RunAnything.tsx:124` | head: Run Anything, [Clear History]; field; groups of entries; foot: ↑↓ Navigate, "Tab to complete, Enter to run" | width:min(670px, calc(100vw - 32px)) |
| Execute Maven Goal / Gradle Task | m button in the tool window | search | Popup | `src/features/build-tools/ExecutePopup.tsx:136` | "Tab to complete, Enter to run"; field; completions; Project: select | width:620px; max-width:calc(100vw - 32px) |
| Vim Action List | :actionlist | search | Dialog | `src/features/vim/ActionList.tsx:184` | field; rows: id, title, keys | 680 |
| Keyboard Shortcuts | Help menu | search | Dialog | `src/features/app/KeymapReference.tsx:98` | field; groups of actions and keys | 720 |
| Compare with Revision | Git, Compare with Revision… | search | Dialog | `src/features/vcs/RevisionChooser.tsx:194` | field; revisions | 460 |
| Debug…: choose configuration | ⌃⌥D | list | Dialog | `src/features/debugger/ui/Overlays.tsx:1423` | rows of configurations | 420 |
| Choose Stream Chain | Trace Stream Chain | list | Dialog | `src/features/debugger/streams/StreamChainChooser.tsx:38` | the chains on the line | 560 |
| Factory memory search | Memory page | search | Dialog (popup) | `src/features/factory/manage/Memory.tsx:260` | field; results; the entry | 1080 |
| New: choose a template | From Template… | list | Dialog | `src/features/templates/files/NewFileDialog.tsx:98` | field; templates | 320 |
| New file: name | New, any template | other | Dialog | `src/features/templates/files/NewFileDialog.tsx:245` | name field, kinds list | 320, 380 with variables |
| New File… chooser | ⌘N in the Project view; ⌃⌥N | list | PickerPopup | `src/features/project-tree/NewPopup.tsx:46` | field Search for file type; list File types; "Nothing found" | width:304px |
| New Scratch File | ⇧⌘N | list | PickerPopup | `src/features/scratch/ScratchChooser.tsx:62` | "New Scratch File"; field Filter languages; list Languages; "No matching languages" | width:320px |
| Choose Declaration, Implementation, Type, Super Method, Test | ⌘B, ⌥⌘B, ⇧⌘B, ⌘U, ⇧⌘T | list | Editor list popup | `src/editor/lsp/navigation.ts:1313` | title with the count, pin; rows: icon, name, container, path | min 360, max 720 |
| Copy Path/Reference | ⇧⌘C | list | Editor list popup | `src/editor/core/copyPathChooser.ts:51` | rows: name of the form, its text | 500 |
| File Path | ⌥⌘F12 | list | Editor list popup | `src/features/project-tree/filePath.ts:45` | each folder of the path | min 360 |
| Recent Changes | ⌥⇧C | list | Editor list popup | `src/features/vcs/recentChanges.ts:58` | rows: change, time | min 360 |
| Choose one (chooseItem) | Any action that asks for one of a few (10 calls) | list | Dialog | `src/workbench/inputDialogs.tsx:321` | title; rows | 360 |
| Choose several (pickItems) | 14 calls | list | Dialog | `src/workbench/inputDialogs.tsx:480` | title; field; check rows; OK, Cancel | 420 |
| Search Everywhere result menu | Right-click a result | context menu | showContextMenu | `src/features/search/everywhere/SearchEverywhere.tsx:575` | 7 rows as written, 2 groups; see M230 | 180 to 420 |
| Search Everywhere item menu | ⇧F10 / → on a result | menu | Menu | `src/features/search/everywhere/SearchEverywhere.tsx:933` | 1 row as written, 1 group; see M231 | 180 to 420 |
| Recent file masks | Arrow in the mask field | menu | Menu | `src/features/search/find/FindInFiles.tsx:1096` | 1 row as written, 1 group; see M232 | 180 to 420 |
| Search context | Button in FindInFilesDialog | menu | Menu | `src/features/search/find/FindInFiles.tsx:1109` | 1 row as written, 1 group; see M233 | 180 to 420 |
| Quick list popup | The quick list's shortcut | menu | showContextMenu | `src/features/settings/quickLists.ts:142` | 3 rows as written, 1 group; see M266 | 180 to 420 |
| Quick Switch Scheme | ⌃` | menu | showContextMenu | `src/workbench/quickSwitch.ts:159` | 4 rows as written, 1 group; see M347 | 180 to 420 |
| Stop Background Processes | ⇧⌘F2 | menu | showContextMenu | `src/workbench/shellActions.ts:75` | 2 rows as written, 2 groups; see M348 | 180 to 420 |

### 2.3 Window chrome

Title bar, main toolbar, tabs, status bar, stripes, project rail.

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Project widget popup | Title bar, project button | popover | Popup | `src/features/welcome/ProjectPopup.tsx:91` | field for a project or path; row of icon buttons (Project actions); list Projects with [Close Project]; phone link status | width:min(480px, calc(100vw - 24px)); padding:var(--space-2) |
| Branch widget popup (Place) | Title bar, branch button | list | Popup | `src/features/vcs/BranchWidget.tsx:555` | head: the place in use; field "Search for branches, actions, repositories" with options gear; actions (update, commit, push, new branch); tree of recent, local, remote branches and tags; → submenu on a row | width:380px |
| Branches popup | Action Branches… | list | Popup | `src/features/vcs/BranchWidget.tsx:1259` | as the branch widget, without the head | width:380px |
| Branch submenu | → on a branch | menu | Popup | `src/features/vcs/BranchWidget.tsx:862` | the branch menu, see 3.3 branchMenu | padding:4px 0 |
| Which place the tools follow | Title bar, place item | menu | Popup (own rows) | `src/workbench/PlaceItem.tsx:205` | heading "Where Build and Run work"; Follow the Tab, "now ‹ref›"; line; Keep one place: a row for each checkout, grouped by repository | width:372px; max-width:calc(100vw - 2 * var(--space-2)); padding:var(--space-1) |
| Run configuration chooser | Title bar run control; ⌃⌥R | list | Popup | `src/features/run/ConfigChooser.tsx:629` | field "Search configurations and runs" with [refresh]; running items; groups of configurations: icon, name, folder, target, tags test, user, temporary; on hover [Run] [Debug] [⋮]; foot rows: Save '‹name›' Configuration, All Configurations, Edit Configurations… | 456 wide under the run control |
| Session widget popup | Title bar, session widget | list | Popup | `src/features/agents/sessions/SessionWidget.tsx:125` | head: "n need you", "n working", [New]; list of conversations; foot: Search all sessions… | width:min(400px, calc(100vw - 2 * var(--space-3))); max-height:min(560px, 80vh) |
| Main menu drop-down | Menu bar or ☰ | menu | Popup | `src/workbench/MainMenu.tsx:464` | list | content |
| In the Background | Status bar, progress item | popover | Popup | `src/workbench/StatusBar.tsx:532` | h2; "In the Background"; [Close]; progress bar; " <TaskControl>]:"; "] <ul role="; ">[<Icon> <IconButton title="; " icon="; " aria-label=tx'Switch to ‹…›'>] <h3>["; "] <ul role="; ">[<li title=path>[<ProjectBadge> <IconButton title="; " icon="; " aria-label=tx'Open ‹…› in a new window'> <IconButton title="; " icon="; " aria-label=tx'Unload ‹…›'>]] <button>[" | content |
| Status bar: items that did not fit | … in the status bar | popover | Popup | `src/workbench/StatusBar.tsx:277` | the hidden status items | content |
| Memory details | Status bar, memory | popover | Popup | `src/features/perf/MemoryStatus.tsx:145` | rows for memory of the IDE and its servers, processor, disk | content |
| Language servers | Status bar, language server | popover | Popup | `src/features/code-insight/ServerStatus.tsx:98` | one block per server: name, state; [Install] or [Update], [Stop], [Restart], [Configure…]; progress bar while installing; empty: "No language servers" | content |
| File encoding | Status bar, This File, Encoding | list | Popup | `src/editor/core/view/StatusItems.tsx:701` | "Change File Encoding"; list File encoding; button; [File Encodings Settings…] | width:264px |
| Scheduler status | Status bar, automations | popover | Popup | `src/features/agents/AgentsStatus.tsx:107` | "Remote Daemon Scheduler"; "Local Host Scheduler"; "1 active"; "‹…› active"; "Login auto-start:"; "Registered"; "Idle"; "Next scheduled run:"; "1 unread run"; "‹…› unread runs"; [Pause All]; [Open Automations] | content |
| Agents popup | Title of the Agents window | list | Popup | `src/features/agents/place/AgentsWindow.tsx:134` | the agents list; finished line; foot: [New…] [Find a conversation] | max-height:min(480px, 70vh); width:min(360px, 90vw) |
| Remote host resources | Status bar, host load | popover | Popup | `src/features/remote-dev/RemoteResources.tsx:226` | processor, memory, disk and round trip with meters; process rows with End Process; "n other processes" | content |
| Hidden tabs | ⌄ at the end of a tab strip | list | PickerPopup | `src/ui/HiddenTabsPopup.tsx:103` | list | width:min(340px, calc(100vw - 12px)); font-size:var(--fs-ui) |
| Project Color | Change Project Color… | popover | Popup | `src/workbench/TabColorPicker.tsx:66` | group Project Color; button; field Custom colour; field Custom colour hex; [Reset to Default] | padding:var(--space-2) |
| Stripe button drag ghost | Drag a stripe button | drag | own | `src/workbench/toolwindows/ToolWindows.tsx:401` | the button's icon | z 1000 literal |
| Editor drop zones | Drag a tab or file over the editor | drag | own | `src/editor/core/view/EditorArea.tsx:271` | a wash over the half that will take it | half the pane |
| Drag ghost (rows, tabs) | Drag a row or tab | drag | own | `src/ui/pointerDrag.ts:214` | a copy of the row, 85% opaque | row |
| Presentation Assistant | Any action, when switched on | balloon | own | `src/features/settings/presentation/PresentationAssistant.tsx:48` | action name and its keys | content, bottom centre |
| Question from the team | Title bar badge | popover | Popup | `src/features/factory/shared/NeedsBadge.tsx:199` | head: icon, task, "waits n min", [Close]; the question; "The Lead suggests:"; proof; [Show What It Changes]; one button per answer | width:300px; padding:8px 10px 10px 12px; gap:var(--space-1) |
| Phone quick menu | Tap the project badge | menu | Popup | `src/phone/PhoneGate.tsx:1096` | badge; list | min-width:240px; max-width:min(320px, calc(100vw - 24px)); padding:var(--space-1) |
| Request card over the workbench | An agent asks and its chat is closed | other | own | `src/workbench/ChatCard.tsx:190` | question, answers, more; docked, not a Popup | see workbench/ChatCard.module.css |
| Editor tab menu (tab without a file) | Right-click a tab | context menu | showContextMenu | `src/editor/core/view/EditorArea.tsx:812` | 1 row as written, 1 group; see M006 | 180 to 420 |
| Editor tab menu | Right-click a tab | context menu | showContextMenu | `src/editor/core/view/EditorArea.tsx:814` | 1 row as written, 1 group; see M007 | 180 to 420 |
| Tab actions (⋮) | Button at the end of the tab strip | menu | Menu | `src/editor/core/view/EditorArea.tsx:1212` | 7 rows as written, 1 group; see M008 | 180 to 420 |
| Breadcrumb file menu | Right-click a path crumb | context menu | showContextMenu | `src/editor/core/view/StatusItems.tsx:307` | 1 row as written, 1 group; see M011 | 180 to 420 |
| Breadcrumb symbol menu | Right-click a symbol crumb | context menu | showContextMenu | `src/editor/core/view/StatusItems.tsx:445` | 1 row as written, 1 group; see M012 | 180 to 420 |
| Line separator menu | Status bar, click LF / CRLF | menu | Menu | `src/editor/core/view/StatusItems.tsx:577` | 1 row as written, 1 group; see M013 | 180 to 420 |
| Indentation menu | Status bar, click the indent | menu | Menu | `src/editor/core/view/StatusItems.tsx:828` | 2 rows as written, 2 groups; see M014 | 180 to 420 |
| This File | Button in FileStatus | menu | Menu | `src/editor/core/view/StatusItems.tsx:920` | 8 rows as written, 1 group; see M015 | 180 to 420 |
| Plugin status item menu | Click a plugin's status item | menu | Menu | `src/features/plugins/runtimeUi.tsx:220` | 1 row as written, 1 group; see M183 | 180 to 420 |
| Remote connection menu | Status bar / title bar host widget | menu | showContextMenu | `src/features/remote-dev/RemoteStatus.tsx:144` | 9 rows as written, 2 groups; see M197 | 180 to 420 |
| Android build variant | Main toolbar widget | menu | Menu | `src/features/run/AndroidVariantChooser.tsx:118` | 5 rows as written, 1 group; see M198 | 180 to 420 |
| CMake profile | Main toolbar widget | menu | Menu | `src/features/run/CMakeProfileChooser.tsx:96` | 7 rows as written, 2 groups; see M201 | 180 to 420 |
| Actions for ‹menu.name› | Button in ConfigChooser | menu | Menu | `src/features/run/ConfigChooser.tsx:914` | 7 rows as written, 2 groups; see M202 | 180 to 420 |
| Device | Main toolbar widget | menu | Menu | `src/features/run/DeviceChooser.tsx:107` | 6 rows as written, 3 groups; see M206 | 180 to 420 |
| Flutter device | Main toolbar widget | menu | Menu | `src/features/run/FlutterDeviceChooser.tsx:102` | 8 rows as written, 2 groups; see M207 | 180 to 420 |
| iOS simulator | Main toolbar widget | menu | Menu | `src/features/run/IosSimulatorChooser.tsx:153` | 11 rows as written, 2 groups; see M208 | 180 to 420 |
| JSON Schema | Button in JsonSchemaStatus | menu | Menu | `src/features/settings/languages/JsonSchemaStatus.tsx:221` | 7 rows as written, 3 groups; see M248 | 180 to 420 |
| PHP Language Level | Button in PhpStatus | menu | Menu | `src/features/settings/languages/PhpStatus.tsx:142` | 3 rows as written, 1 group; see M249 | 180 to 420 |
| Python Interpreter | Button in PythonStatus | menu | Menu | `src/features/settings/languages/PythonStatus.tsx:235` | 5 rows as written, 2 groups; see M257 | 180 to 420 |
| Unity menu | Main toolbar widget | menu | Menu | `src/features/unity/UnityTitleItem.tsx:86` | 14 rows as written, 3 groups; see M273 | 180 to 420 |
| Unity pipeline menu | Main toolbar widget | menu | Menu | `src/features/unity/UnityTitleItem.tsx:125` | 2 rows as written, 2 groups; see M274 | 180 to 420 |
| Branches Popup Options | Button in OptionsButton | menu | Menu | `src/features/vcs/BranchWidget.tsx:411` | 3 rows as written, 1 group; see M275 | 180 to 420 |
| Vim | Button in VimStatus | menu | Menu | `src/features/vim/VimStatus.tsx:33` | 4 rows as written, 2 groups; see M331 | 180 to 420 |
| Chat card: more answers | Arrow beside the answers | menu | Menu | `src/workbench/ChatCard.tsx:106` | 1 row as written, 1 group; see M338 | 180 to 420 |
| Project window rail menu | Right-click a project | context menu | showContextMenu | `src/workbench/ProjectWindowRail.tsx:75` | 7 rows as written, 2 groups; see M339 | 180 to 420 |
| Status bar menu | Right-click the status bar | context menu | showContextMenu | `src/workbench/StatusBar.tsx:256` | 2 rows as written, 1 group; see M340 | 180 to 420 |
| Project widget menu (fallback) | Project button when Welcome is off | menu | Menu | `src/workbench/TitleBar.tsx:174` | 4 rows as written, 2 groups; see M341 | 180 to 420 |
| Version Control | Button in VcsFallback | menu | Menu | `src/workbench/TitleBar.tsx:209` | 1 row as written, 1 group; see M342 | 180 to 420 |
| IDE and Project Settings | Button in GearButton | menu | Menu | `src/workbench/TitleBar.tsx:342` | 12 rows as written, 5 groups; see M343 | 180 to 420 |
| Title bar menu | Right-click the title bar | context menu | showContextMenu | `src/workbench/TitleBar.tsx:526` | 1 row as written, 1 group; see M344 | 180 to 420 |
| Project tab menu | Right-click a project tab | context menu | showContextMenu | `src/workbench/WindowGroupTabs.tsx:255` | 7 rows as written, 2 groups; see M345 | 180 to 420 |
| Stripe button menu (keyboard) | Shift+F10 | menu | showContextMenu | `src/workbench/toolwindows/ToolWindows.tsx:510` | 4 rows as written, 3 groups; see M349 | 180 to 420 |
| Stripe button menu | Right-click a stripe button | context menu | showContextMenu | `src/workbench/toolwindows/ToolWindows.tsx:514` | 4 rows as written, 3 groups; see M350 | 180 to 420 |
| More tool windows: move | Right-click … | context menu | showContextMenu | `src/workbench/toolwindows/ToolWindows.tsx:564` | 1 row as written, 1 group; see M351 | 180 to 420 |
| More tool windows | … on the stripe | menu | Menu | `src/workbench/toolwindows/ToolWindows.tsx:577` | 1 row as written, 1 group; see M352 | 180 to 420 |
| Tool window options (⋮) | ⋮ in a tool window head | menu | Menu | `src/workbench/toolwindows/ToolWindows.tsx:890` | 7 rows as written, 1 group; see M353 | 180 to 420 |
| Tool window title menu | Click the title | menu | Menu | `src/workbench/toolwindows/ToolWindows.tsx:962` | 1 row as written, 1 group; see M354 | 180 to 420 |

### 2.4 Tool windows

#### Project (`src/features/project-tree`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Rename error | Typing a bad name in the tree | tooltip | Popup | `src/features/project-tree/ProjectView.tsx:415` | the reason | max-width:320px; padding:4px 8px; font-size:var(--fs-small) |
| File drag ghost | Drag a file | drag | own | `src/features/project-tree/ProjectView.tsx:1759` | names or a count | content |
| Full row popout | Hover a cut-off tree row | tooltip | own | `src/ui/Tree.tsx:1340` | the whole row over the edge of the window | row |
| Tree speed search | Type in any tree | search | own | `src/ui/Tree.tsx:1415` | the typed letters | content |
| Project view menu (empty area) | Right-click below the tree | context menu | showContextMenu | `src/features/project-tree/ProjectView.tsx:1235` | 44 rows as written, 10 groups; see M188 | 180 to 420 |
| Project group menu | Right-click a group node | context menu | showContextMenu | `src/features/project-tree/ProjectView.tsx:1246` | 1 row as written, 1 group; see M189 | 180 to 420 |
| Solution group menu | Right-click a solution node (.sln) | context menu | showContextMenu | `src/features/project-tree/ProjectView.tsx:1261` | 2 rows as written, 1 group; see M190 | 180 to 420 |
| Project view context menu, with ask box | Right-click a file (agents on) | context menu | showContextMenu | `src/features/project-tree/ProjectView.tsx:1279` | 44 rows as written, 10 groups; see M191 | 180 to 420 |
| Project view context menu | Right-click a file or folder | context menu | showContextMenu | `src/features/project-tree/ProjectView.tsx:1280` | 44 rows as written, 10 groups; see M192 | 180 to 420 |
| Select In | ⌥F1 | menu | showContextMenu | `src/features/project-tree/actions.ts:279` | 6 rows as written, 1 group; see M193 | 180 to 420 |

#### Commit, Git log, diff, merge, stash, shelf, Subversion (`src/features/vcs`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Commit options | Gear beside Commit | popover | Popup | `src/features/vcs/CommitOptions.tsx:248` | groups: Git (Sign-off commit, Commit All when Nothing Is Staged, author); Commit Checks (Run Git hooks, format, analysis, TODO, Run Tests with a configuration); Advanced Commit Checks | width:384px; max-height:min(560px, 80vh); padding:4px 16px 12px |
| Commit message history | Clock button | menu | Popup | `src/features/vcs/CommitView.tsx:1931` | list Recent commit messages | min-width:min(180px, calc(100vw - var(--space-3))); max-height:calc(7 * var(--history-row-height) + var(--space-2… |
| Choose Commit to Amend | Arrow beside Amend | list | PickerPopup | `src/features/vcs/AmendTargetMenu.tsx:84` | list Choose Commit to Amend; "No matches" | width:max-content; min-width:min(280px, calc(100vw - var(--space-4))) |
| Target changelist | Move to Changelist | list | Popup | `src/features/vcs/changelistsUi.tsx:88` | list Target changelist | content |
| Changed files | File count in the diff toolbar | list | Popup | `src/features/vcs/DiffFilesPopup.tsx:201` | group Changed files; [View Options]; [Expand All]; [Collapse All]; list Changed files | width:380px; height:320px |
| Push target branch | Typing in the push target | completion | Popup | `src/features/vcs/TargetBranchInput.tsx:191` | list Remote branches; "No matching remote branches" | min-width:260px |
| Repositories filter | Paths in the log filter | list | Popup (own rows) | `src/features/vcs/PathsFilterPopup.tsx:323` | field Search repositories; group Filter by Paths; "No matching repositories" | min-width:240px; max-width:380px |
| Paths editor | Paths filter, Select… | popover | Popup | `src/features/vcs/PathFilterDialog.tsx:84` | field Paths; "Choose a path inside a repository."; "One path per line"; [OK] | content |
| Branch filter | Branch in the log filter | list | Popup | `src/features/vcs/BranchFilterPopup.tsx:162` | field Search branches; list Branches; "No matching branches"; [Select…] | width:360px |
| Choose several | Filter bar, Select… | list | Popup | `src/features/vcs/dialogs.tsx:389` | field Filter; checkbox; "No matches"; field; button; [Cancel] | width:360px |
| Branch name prefixes | Typing a branch name | completion | Popup | `src/features/vcs/dialogs.tsx:254` | list Branch name prefixes | content |
| Commit hover card | Hover a commit subject | hover | Popup | `src/features/vcs/log/CommitRow.tsx:244` | commit message | width:min(520px, calc(100vw - 32px)); max-height:60vh; padding:12px |
| Incoming and Outgoing Commits | Title bar arrows | list | Popup | `src/features/vcs/SyncCommitsPopup.tsx:340` | "Push destination: ‹name›"; lists Incoming commits and Outgoing commits; "Remote changes available to fetch" with [Fetch]; foot: [Open in Git Log] | width:560px |
| Commit message completion | Typing a trailer, an author or # | completion | Popup | `src/features/vcs/CommitMessageCompletion.tsx:242` | list | min-width:240px |
| Diff: next file hint | F7 past the last change | tooltip | own | `src/features/vcs/DiffEditor.tsx:2195` | "Press again to go to the next file" / "previous file" | 2.5 s |
| Combined diff options | Gear | menu | Menu | `src/features/vcs/CombinedDiff.tsx:1315` | 4 rows as written, 2 groups; see M276 | 180 to 420 |
| TODO filters | Button in ConfigureTodoFilter | menu | Menu | `src/features/vcs/CommitOptions.tsx:93` | 2 rows as written, 2 groups; see M277 | 180 to 420 |
| Commit view options | Eye button | menu | showContextMenu | `src/features/vcs/CommitView.tsx:1329` | 10 rows as written, 2 groups; see M278 | 180 to 420 |
| Changelist menu | Right-click a changelist | context menu | showContextMenu | `src/features/vcs/CommitView.tsx:1518` | 12 rows as written, 5 groups; see M279 | 180 to 420 |
| Changed file menu | Right-click a file | context menu | showContextMenu | `src/features/vcs/CommitView.tsx:1524` | 48 rows as written, 5 groups; see M280 | 180 to 420 |
| Comparison: folder menu | Right-click a folder | context menu | showContextMenu | `src/features/vcs/ComparisonTree.tsx:177` | 1 row as written, 1 group; see M281 | 180 to 420 |
| Comparison: file menu | Right-click a file | context menu | showContextMenu | `src/features/vcs/ComparisonTree.tsx:184` | 5 rows as written, 1 group; see M282 | 180 to 420 |
| Diff settings | Gear in the diff toolbar | menu | showContextMenu | `src/features/vcs/DiffEditor.tsx:2546` | 20 rows as written, 4 groups; see M283 | 180 to 420 |
| Diff context menu | Right-click in a diff | context menu | showContextMenu | `src/features/vcs/DiffEditor.tsx:2824` | 7 rows as written, 1 group; see M284 | 180 to 420 |
| Diff line menu (review) | Right-click a line's body in a review | context menu | showContextMenu | `src/features/vcs/DiffEditor.tsx:2847` | 2 rows as written, 1 group; see M285 | 180 to 420 |
| Changed files: View Options | Eye button in the popup | menu | showContextMenu | `src/features/vcs/DiffFilesPopup.tsx:189` | 4 rows as written, 1 group; see M286 | 180 to 420 |
| Folder comparison menu | Right-click a row | context menu | showContextMenu | `src/features/vcs/DirectoryCompare.tsx:1040` | 7 rows as written, 4 groups; see M287 | 180 to 420 |
| Blocking change menu | Right-click a file | context menu | showContextMenu | `src/features/vcs/LocalChangesReviewDialog.tsx:272` | 2 rows as written, 1 group; see M288 | 180 to 420 |
| Repository file menu | Right-click a file | context menu | showContextMenu | `src/features/vcs/RevisionBrowser.tsx:147` | 3 rows as written, 1 group; see M289 | 180 to 420 |
| Sorted commit file menu | ⋮ or right-click a file | context menu | showContextMenu | `src/features/vcs/SortCommit.tsx:294` | 4 rows as written, 2 groups; see M290 | 180 to 420 |
| Staged comparison | Button in the bar above a staged file | menu | showContextMenu | `src/features/vcs/StagedEditor.tsx:178` | 1 row as written, 1 group; see M291 | 180 to 420 |
| Staging diff settings | Gear | menu | showContextMenu | `src/features/vcs/StagingDiff.tsx:428` | 1 row as written, 1 group; see M292 | 180 to 420 |
| Stash changes: View Options | Eye button | menu | showContextMenu | `src/features/vcs/StashChanges.tsx:242` | 3 rows as written, 1 group; see M293 | 180 to 420 |
| Stashed folder menu | Right-click a folder | context menu | showContextMenu | `src/features/vcs/StashChanges.tsx:304` | 1 row as written, 1 group; see M294 | 180 to 420 |
| Stashed file menu | Right-click a file | context menu | showContextMenu | `src/features/vcs/StashChanges.tsx:307` | 4 rows as written, 2 groups; see M295 | 180 to 420 |
| Stash menu | Right-click a stash | context menu | showContextMenu | `src/features/vcs/StashesPanel.tsx:142` | 5 rows as written, 2 groups; see M296 | 180 to 420 |
| Worktree menu | Right-click a worktree | context menu | Menu | `src/features/vcs/WorktreesPanel.tsx:486` | 10 rows as written, 2 groups; see M297 | 180 to 420 |
| VCS Operations | ⌃V | menu | Menu | `src/features/vcs/actions.tsx:505` | 18 rows as written, 1 group; see M298 | 180 to 420 |
| Tag menu | Right-click a tag | context menu | showContextMenu | `src/features/vcs/branchMenu.ts:462` | 1 row as written, 1 group; see M300 | 180 to 420 |
| Recent repository URLs | Arrow in the URL field | menu | showContextMenu | `src/features/vcs/clone.tsx:371` | 1 row as written, 1 group; see M301 | 180 to 420 |
| Comparison tab menu | Right-click a tab | context menu | showContextMenu | `src/features/vcs/compareTool.tsx:296` | 3 rows as written, 1 group; see M302 | 180 to 420 |
| Resolved file menu | Right-click a resolved file | context menu | showContextMenu | `src/features/vcs/conflictsUi.tsx:438` | 1 row as written, 1 group; see M303 | 180 to 420 |
| Modify options | Button in GitOptionMenu | menu | Menu | `src/features/vcs/gitMenuDialogs.tsx:74` | 1 row as written, 1 group; see M304 | 180 to 420 |
| Log branches menu (read-only log) | Right-click a branch | context menu | showContextMenu | `src/features/vcs/log/BranchesPanel.tsx:760` | 2 rows as written, 1 group; see M305 | 180 to 420 |
| Log branches menu (branch of several repositories) | Right-click a branch | context menu | showContextMenu | `src/features/vcs/log/BranchesPanel.tsx:801` | 3 rows as written, 2 groups; see M306 | 180 to 420 |
| Log branches menu | Right-click a branch, or a selection | context menu | showContextMenu | `src/features/vcs/log/BranchesPanel.tsx:847` | 1 row as written, 1 group; see M307 | 180 to 420 |
| Repository column menu | Right-click the repository column head | context menu | showContextMenu | `src/features/vcs/log/ColumnHeaders.tsx:55` | 1 row as written, 1 group; see M308 | 180 to 420 |
| Log columns menu | Right-click the column heads | context menu | showContextMenu | `src/features/vcs/log/ColumnHeaders.tsx:195` | 4 rows as written, 1 group; see M309 | 180 to 420 |
| Changed file menu (log) | Right-click a file | context menu | showContextMenu | `src/features/vcs/log/CommitDetails.tsx:465` | 15 rows as written, 5 groups; see M310 | 180 to 420 |
| Commit menu | Right-click a commit | context menu | showContextMenu | `src/features/vcs/log/CommitRow.tsx:291` | 36 rows as written, 7 groups; see M311 | 180 to 420 |
| Paths filter | Paths in the log filter bar | menu | Menu | `src/features/vcs/log/FilterBar.tsx:512` | 5 rows as written, 1 group; see M312 | 180 to 420 |
| Log dropdowns: Branch, User, Date, options | Filter bar and log toolbar buttons | menu | Menu | `src/features/vcs/log/logHooks.tsx:33` | 1 row as written, 1 group; see M313 | 180 to 420 |
| Merge result menu | Right-click the result pane | context menu | showContextMenu | `src/features/vcs/mergeMenus.ts:18` | 7 rows as written, 3 groups; see M314 | 180 to 420 |
| Merge side menu | Right-click a side pane | context menu | showContextMenu | `src/features/vcs/mergeMenus.ts:34` | 5 rows as written, 2 groups; see M315 | 180 to 420 |
| Merge: Compare Contents | Toolbar button | menu | showContextMenu | `src/features/vcs/mergeMenus.ts:59` | 1 row as written, 1 group; see M316 | 180 to 420 |
| Merge settings | Gear | menu | showContextMenu | `src/features/vcs/mergeMenus.ts:63` | 3 rows as written, 2 groups; see M317 | 180 to 420 |
| Choose Matching Directory | Missing base in Apply Patch | menu | showContextMenu | `src/features/vcs/patches.tsx:839` | 2 rows as written, 1 group; see M318 | 180 to 420 |
| Patch mapping | Button in Apply Patch | menu | showContextMenu | `src/features/vcs/patches.tsx:1079` | 7 rows as written, 2 groups; see M319 | 180 to 420 |
| Patch mapping | Right-click a file | context menu | showContextMenu | `src/features/vcs/patches.tsx:1120` | 7 rows as written, 2 groups; see M320 | 180 to 420 |
| Shelf menu | Right-click a shelved change | context menu | showContextMenu | `src/features/vcs/shelf.tsx:855` | 9 rows as written, 4 groups; see M321 | 180 to 420 |
| Shelf options | Eye button | menu | showContextMenu | `src/features/vcs/shelf.tsx:1045` | 5 rows as written, 1 group; see M322 | 180 to 420 |
| Subversion entry menu | Right-click an entry | context menu | showContextMenu | `src/features/vcs/svnBrowser.tsx:256` | 7 rows as written, 3 groups; see M323 | 180 to 420 |
| Recent Subversion URLs | Arrow in the URL field | menu | showContextMenu | `src/features/vcs/svnCheckout.tsx:141` | 1 row as written, 1 group; see M324 | 180 to 420 |
| Incoming change list menu | Right-click a change list | context menu | showContextMenu | `src/features/vcs/svnIncoming.tsx:296` | 4 rows as written, 1 group; see M325 | 180 to 420 |
| Incoming file menu | Right-click a file | context menu | showContextMenu | `src/features/vcs/svnIncoming.tsx:475` | 1 row as written, 1 group; see M326 | 180 to 420 |
| Updated file menu | Right-click a file | context menu | showContextMenu | `src/features/vcs/svnUpdateInfo.tsx:410` | 3 rows as written, 1 group; see M327 | 180 to 420 |

#### Pull Requests and Issues (GitHub) (`src/features/github`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Reviewers, assignees, labels, filters | Links and filter chips | list | PickerPopup | `src/features/github/ui/ChooserPopup.tsx:168` | field; list; "Nothing to show"; avatar | 250 × 300 by default |
| Submit Review | Submit button | popover | Popup | `src/features/github/details/SubmitReviewPopup.tsx:100` | head: Submit Review, "n pending comments", [Discard] [Close]; field; [Approve] [Request Changes] [Comment] | width:500px; max-width:calc(100vw - 12px); height:200px; max-height:calc(100vh - 12px); padding:var(--space-3); gap:var(--space-2) |
| Pull request branch | Branch chip | menu | Popup | `src/features/github/details/BranchWidget.tsx:68` | list Branches; "Remote branches are not available for private forks" | min-width:200px |
| Commits of the pull request | Commit chip | list | Popup | `src/features/github/details/CommitPicker.tsx:157` | field Search commits; list Commits | width:360px; height:340px |
| Hover balloon on a list row | Hover an avatar, label or status | hover | Popup (recoloured) | `src/features/github/list/HoverBalloon.tsx:54` | whatever the row gives: people, checks, labels | content |
| Reactions | ☺ button | popover | Popup | `src/features/github/timeline/comments/Reactions.tsx:55` | the 8 reactions | content |
| Commit suggestion | Commit… | popover | Popup | `src/features/github/timeline/comments/SuggestedChange.tsx:57` | field Commit message; "Commit message is empty"; [Commit]; [Cancel] | content |
| Creation error | Details link | popover | Popup | `src/features/github/create/CreatePanel.tsx:172` | the error text | width:300px; max-height:400px; padding:10px 12px |
| Head and base branch | Branch links | list | Popup | `src/features/github/create/DirectionSelector.tsx:134` | "Repository:"; select Head repository; field Search branches; list Branches; "Nothing to show" | width:300px; height:340px |
| Changed file menu (create) | Right-click a file | context menu | showContextMenu | `src/features/github/create/ChangesPanel.tsx:217` | 1 row as written, 1 group; see M145 | 180 to 420 |
| Create options | Button in CreateButton | menu | Menu | `src/features/github/create/CreatePanel.tsx:278` | 1 row as written, 1 group; see M146 | 180 to 420 |
| Pull request file menu | Right-click a file | context menu | showContextMenu | `src/features/github/details/ChangesTree.tsx:161` | 11 rows as written, 3 groups; see M147 | 180 to 420 |
| Pull request details menu | Right-click the panel | context menu | showContextMenu | `src/features/github/details/DetailsPanel.tsx:52` | 3 rows as written, 1 group; see M148 | 180 to 420 |
| Review: More | ⋮ beside the review button | menu | showContextMenu | `src/features/github/details/ReviewActions.tsx:114` | 3 rows as written, 1 group; see M149 | 180 to 420 |
| Merge method | Arrow of the merge button | menu | showContextMenu | `src/features/github/details/ReviewActions.tsx:155` | 1 row as written, 1 group; see M150 | 180 to 420 |
| Status check menu | Right-click the checks | context menu | showContextMenu | `src/features/github/details/StatusSection.tsx:203` | 2 rows as written, 1 group; see M151 | 180 to 420 |
| Issue menu | Right-click an issue | context menu | showContextMenu | `src/features/github/issues/IssuesToolWindow.tsx:234` | 5 rows as written, 2 groups; see M152 | 180 to 420 |
| Pull request menu | Right-click a pull request | context menu | showContextMenu | `src/features/github/list/ListPanel.tsx:112` | 6 rows as written, 2 groups; see M153 | 180 to 420 |
| Search history (pull requests) | Magnifier in the field | menu | showContextMenu | `src/features/github/list/SearchPanel.tsx:78` | 1 row as written, 1 group; see M154 | 180 to 420 |
| Quick Filters | Button in QuickFilterButton | menu | Menu | `src/features/github/list/SearchPanel.tsx:135` | 3 rows as written, 2 groups; see M155 | 180 to 420 |
| Review mode options | Button in the review toolbar | menu | Menu | `src/features/github/reviewMode/Toolbar.tsx:95` | 4 rows as written, 1 group; see M156 | 180 to 420 |
| Timeline menu | Right-click the timeline | context menu | showContextMenu | `src/features/github/timeline/TimelineEditor.tsx:65` | 3 rows as written, 1 group; see M157 | 180 to 420 |
| Commit suggestion | Arrow of the split button | menu | Menu | `src/features/github/timeline/comments/SuggestedChange.tsx:132` | 1 row as written, 1 group; see M158 | 180 to 420 |
| Pull request tab menu | Right-click a tab | context menu | showContextMenu | `src/features/github/toolwindow/PullRequestsToolWindow.tsx:125` | 2 rows as written, 1 group; see M159 | 180 to 420 |
| GitHub account menu | Account badge | menu | showContextMenu | `src/features/github/toolwindow/PullRequestsToolWindow.tsx:196` | 5 rows as written, 1 group; see M160 | 180 to 420 |

#### Pull Requests (Azure DevOps) (`src/features/azure-devops`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Vote menu | Click the vote button | menu | showContextMenu | `src/features/azure-devops/pr/PrTab.tsx:175` | 1 row as written, 1 group; see M050 | 180 to 420 |
| Thread status menu | Click the thread status | menu | showContextMenu | `src/features/azure-devops/review/ThreadInlay.tsx:121` | 1 row as written, 1 group; see M051 | 180 to 420 |
| Azure DevOps pull request menu | Right-click a pull request | context menu | showContextMenu | `src/features/azure-devops/toolwindow/PullRequestsToolWindow.tsx:91` | 3 rows as written, 2 groups; see M052 | 180 to 420 |

#### Agents and agent chats (`src/features/agents`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Composer completion: / commands, @ files, # pull requests, shell | Typing / @ # ! | completion | Popup | `src/features/agents/Composer.tsx:2164` | list by kind: / commands, @ files and symbols, # pull requests, shell; each with icon, matched name, detail; empty: "No command matches…"; foot: ↑↓, ↵ or ⇥ Insert, ⇥ Enter Folder or Subcommands, esc Close | width:min(560px, var(--composer-popup-width, 560px), cal…; border-radius:var(--radius-popup) |
| Stashed Prompts | Stash button | list | Popup | `src/features/agents/Composer.tsx:2597` | "Stashed Prompts"; button; [Delete Stash] | width:min(360px, calc(100vw - 24px)); padding:6px 0 |
| Session settings | Settings chip | popover | Popup | `src/features/agents/ConfigPickers.tsx:622` | one row per setting: a switch, or a list of its values | width:min(356px, calc(100vw - 24px)); padding:6px 0 |
| Model and effort | Model chip | list | PickerPopup | `src/features/agents/ConfigPickers.tsx:854` | list Model with a pin on each row, or "Loading models…"; Effort Level and Context Size; foot: refresh models | width:min(356px, calc(100vw - 24px)); padding:6px 0 |
| Permission mode | Mode chip | list | Popup (own rows) | `src/features/agents/ConfigPickers.tsx:1173` | one row per mode: icon, name, check; below a line: switch to allow all | min-width:260px; padding:6px 0 |
| Tools and skills of the session | Tools chip | list | PickerPopup | `src/features/agents/SessionPicker.tsx:160` | head: title, [Reset], [settings]; search field; groups of tools or skills with switches; foot: "Changes apply on the next message." | width:min(352px, calc(100vw - 24px)); padding:8px 0 6px |
| Session files and links | Assets chip | list | Popup | `src/features/agents/SessionAssets.tsx:626` | rows: icon, name; on hover [Copy Path or Copy Link] [Add to Message] [Remove] | width:min(440px, calc(100vw - 24px)); max-height:300px; padding:6px 0 |
| Context and usage | Context ring | popover | Popup | `src/features/agents/session/ContextMeter.tsx:268` | Context window with "n% full" bar; Session Info; plan limits, each "n% left · resets" | max-width:calc(100vw - 24px); max-height:min(65vh, 560px) |
| Compare Models | Compare button | popover | Popup | `src/features/agents/CompareModelsPopup.tsx:226` | tabs by agent; field "Filter models"; models with checks and [+]; Selected Attempts with effort and approval selects; Judge with agent and model; foot: start | width:min(416px, calc(100vw - 24px)); max-height:min(400px, calc(100vh - 140px)); padding:var(--space-2) 0 var(--space-1-5) |
| Who gets this | Recipient chip | list | PickerPopup | `src/features/agents/place/RecipientChoice.tsx:61` | list Who gets this | width:min(330px, calc(100vw - 2 * var(--space-3))); padding:var(--space-1) 0 |
| Resume in | Arrow beside Resume | menu | Popup (own rows) | `src/features/agents/sessions/ResumeActions.tsx:134` | "Resume in"; [Recommended] | width:340px; max-width:calc(100vw - 32px) |
| Ticket | Ticket chip | list | PickerPopup | `src/features/agents/sessions/TicketPicker.tsx:162` | list Ticket | content |
| Turn outline | Hover the rail; Go to Turn… | hover | own | `src/features/agents/session/TurnRail.tsx:473` | filter; the turns | 312 |
| File or image reference card | Hover a chip | hover | own | `src/features/agents/ReferenceChip.tsx:300` | path, size; the image (≤ 360 × 240) or 12 lines | max 520 |
| Large image | Click a thumbnail | other | own | `src/features/agents/ImagePreview.tsx:140` | the image; Copy Image by right-click | window |
| Composer drop overlay | Drag files over the message box | drag | own | `src/features/agents/Composer.tsx:2368` | "Drop to attach" | the box |
| Agent branch menu | Right-click the branch chip | context menu | showContextMenu | `src/features/agents/AgentBranchPicker.tsx:179` | 2 rows as written, 1 group; see M018 | 180 to 420 |
| Plugin options | Button in AgentPluginsPage | menu | Menu | `src/features/agents/AgentPluginsPage.tsx:601` | 3 rows as written, 1 group; see M019 | 180 to 420 |
| Reply Actions / Message Actions (phone) | ⋮ under a message | menu | Menu | `src/features/agents/AgentReply.tsx:106` | 1 row as written, 1 group; see M020 | 180 to 420 |
| Automations page menu | ⋮ in the page head | menu | showContextMenu | `src/features/agents/AutomationsEditor.tsx:529` | 2 rows as written, 1 group; see M021 | 180 to 420 |
| Automation menu | Right-click an automation | context menu | showContextMenu | `src/features/agents/AutomationsEditor.tsx:687` | 7 rows as written, 4 groups; see M022 | 180 to 420 |
| Automation menu | ⋮ on an automation | menu | showContextMenu | `src/features/agents/AutomationsEditor.tsx:797` | 7 rows as written, 4 groups; see M023 | 180 to 420 |
| Composer text menu | Right-click the message box | context menu | showContextMenu | `src/features/agents/Composer.tsx:1693` | 7 rows as written, 1 group; see M024 | 180 to 420 |
| Add Context | Button in Composer | menu | Menu | `src/features/agents/Composer.tsx:2469` | 3 rows as written, 1 group; see M025 | 180 to 420 |
| Image menu (preview) | Right-click the large image | context menu | showContextMenu | `src/features/agents/ImagePreview.tsx:163` | 1 row as written, 1 group; see M026 | 180 to 420 |
| Image menu (thumbnail) | Right-click a thumbnail | context menu | showContextMenu | `src/features/agents/ImageStrip.tsx:49` | 1 row as written, 1 group; see M027 | 180 to 420 |
| Image menu (phone thumbnail) | Long press a thumbnail | context menu | showContextMenu | `src/features/agents/ImageStrip.tsx:231` | 1 row as written, 1 group; see M028 | 180 to 420 |
| Code block menu in a reply | Right-click a code block | context menu | showContextMenu | `src/features/agents/Markdown.tsx:1033` | 4 rows as written, 2 groups; see M029 | 180 to 420 |
| More Actions | Button in McpServersPage | menu | Menu | `src/features/agents/McpServersPage.tsx:977` | 6 rows as written, 3 groups; see M030 | 180 to 420 |
| Task menu (parallel comparison) | Right-click a column head | context menu | showContextMenu | `src/features/agents/ParallelComparisonEditor.tsx:607` | 24 rows as written, 2 groups; see M031 | 180 to 420 |
| Swarm member menu | ⋮ on a member | menu | showContextMenu | `src/features/agents/SwarmPanel.tsx:730` | 5 rows as written, 1 group; see M032 | 180 to 420 |
| Steps | Button in StepCount | menu | Menu | `src/features/agents/follow/StepLine.tsx:153` | 1 row as written, 1 group; see M033 | 180 to 420 |
| How Steps Turn | Button in LineMenu | menu | Menu | `src/features/agents/follow/StepLine.tsx:198` | 5 rows as written, 2 groups; see M034 | 180 to 420 |
| Conversation menu | Right-click or ⋮ in the agents list | context menu | showContextMenu | `src/features/agents/place/AgentList.tsx:108` | 1 row as written, 1 group; see M035 | 180 to 420 |
| Session actions | Button in OwnTools | menu | Menu | `src/features/agents/place/OwnConversation.tsx:157` | 1 row as written, 1 group; see M036 | 180 to 420 |
| Task changes: selection menu | Right-click several files | context menu | showContextMenu | `src/features/agents/session/ChangesTab.tsx:851` | 4 rows as written, 2 groups; see M037 | 180 to 420 |
| Task changes: file menu | Right-click a file | context menu | showContextMenu | `src/features/agents/session/ChangesTab.tsx:922` | 11 rows as written, 2 groups; see M038 | 180 to 420 |
| Task changes: more | ⋮ in the head | menu | showContextMenu | `src/features/agents/session/ChangesTab.tsx:1295` | 3 rows as written, 1 group; see M039 | 180 to 420 |
| Comparison changes: file menu | Right-click a file | context menu | showContextMenu | `src/features/agents/session/ChangesTab.tsx:1903` | 4 rows as written, 2 groups; see M040 | 180 to 420 |
| Session menu | Right-click the session head | context menu | showContextMenu | `src/features/agents/session/SessionHeader.tsx:319` | 24 rows as written, 2 groups; see M041 | 180 to 420 |
| Session branch menu | Right-click the branch | context menu | showContextMenu | `src/features/agents/session/SessionHeader.tsx:345` | 1 row as written, 1 group; see M042 | 180 to 420 |
| Conversation text menu | Right-click the conversation | context menu | showContextMenu | `src/features/agents/session/Stream.tsx:1545` | 4 rows as written, 1 group; see M043 | 180 to 420 |
| Branch to merge into | Button in Card | menu | Menu | `src/features/agents/sessions/MergeBack.tsx:261` | 2 rows as written, 2 groups; see M044 | 180 to 420 |
| External session menu | Right-click a row in Switch Session | context menu | showContextMenu | `src/features/agents/sessions/SessionsPopup.tsx:447` | 2 rows as written, 2 groups; see M045 | 180 to 420 |
| Session row menu | Right-click a row in Switch Session | context menu | showContextMenu | `src/features/agents/sessions/SessionsPopup.tsx:456` | 24 rows as written, 2 groups; see M046 | 180 to 420 |
| Send to Agent | Action Send to Agent with several sessions | menu | showContextMenu | `src/features/agents/terminalAgent.ts:98` | 2 rows as written, 1 group; see M047 | 180 to 420 |

#### Run and tests (`src/features/run`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Add a configuration to run together | + in a compound | list | PickerPopup | `src/features/run/ConfigForm.tsx:1140` | field Search configurations; list Configurations; "Nothing found" | content |
| Add New Configuration | + in Run/Debug Configurations | list | PickerPopup | `src/features/run/AddConfigPopup.tsx:124` | "Add New Configuration"; field Search configuration types; list Configuration types; "Nothing found" | width:280px |
| Expanded field | ⇧↩ or the expand icon | popover | Popup | `src/features/run/ExpandableTextarea.tsx:113` | field; [Cancel]; [OK] | width:512px; height:272px |
| Argument completion | Typing in program arguments | completion | Popup | `src/features/run/PluginArgsInput.tsx:113` | list Argument completions | min-width:260px; max-width:min(640px, 70vw) |
| Before launch: Add Task | + in the list | menu | Menu | `src/features/run/BeforeLaunchTasks.tsx:264` | 10 rows as written, 1 group; see M199 | 180 to 420 |
| Task Actions | Button in BeforeLaunchTasks | menu | Menu | `src/features/run/BeforeLaunchTasks.tsx:266` | 3 rows as written, 1 group; see M200 | 180 to 420 |
| Macros | Button in CwdMacroButton | menu | Menu | `src/features/run/ConfigForm.tsx:335` | 1 row as written, 1 group; see M203 | 180 to 420 |
| Modify options | Link in the configuration form | menu | Menu | `src/features/run/ConfigForm.tsx:592` | 4 rows as written, 1 group; see M204 | 180 to 420 |
| Run console menu | Right-click the console | context menu | showContextMenu | `src/features/run/ConsoleView.tsx:997` | 11 rows as written, 2 groups; see M205 | 180 to 420 |
| Filter Levels | Button in DefaultSessionPanel | menu | Menu | `src/features/run/RunView.tsx:502` | 1 row as written, 1 group; see M209 | 180 to 420 |
| More Actions | Button in DefaultSessionPanel | menu | Menu | `src/features/run/RunView.tsx:565` | 4 rows as written, 1 group; see M210 | 180 to 420 |
| Run tab menu | Right-click a run tab | context menu | showContextMenu | `src/features/run/RunView.tsx:768` | 5 rows as written, 1 group; see M211 | 180 to 420 |
| Archived agent tabs | Button in AgentArchive | menu | Menu | `src/features/run/RunView.tsx:832` | 2 rows as written, 2 groups; see M212 | 180 to 420 |
| Test menu, with ask box | Right-click a test (agents on) | context menu | showContextMenu | `src/features/run/TestTreeView.tsx:380` | 7 rows as written, 1 group; see M213 | 180 to 420 |
| Test menu | Right-click a test | context menu | showContextMenu | `src/features/run/TestTreeView.tsx:381` | 7 rows as written, 1 group; see M214 | 180 to 420 |
| Test sort | Sort button | menu | Menu | `src/features/run/TestTreeView.tsx:532` | 2 rows as written, 1 group; see M215 | 180 to 420 |
| Test options | Gear button | menu | Menu | `src/features/run/TestTreeView.tsx:556` | 11 rows as written, 4 groups; see M216 | 180 to 420 |
| Tomcat JRE | Arrow in the JRE field | menu | Menu | `src/features/run/TomcatSettings.tsx:568` | 2 rows as written, 1 group; see M217 | 180 to 420 |
| Tomcat: Add deployment | + in Deployment | menu | Menu | `src/features/run/TomcatSettings.tsx:670` | 2 rows as written, 1 group; see M218 | 180 to 420 |
| Unit test node menu | Right-click a test | context menu | showContextMenu | `src/features/run/UnitTestsView.tsx:101` | 4 rows as written, 2 groups; see M219 | 180 to 420 |
| Update Application | Update button / ⌘F10 | menu | showContextMenu | `src/features/run/applicationUpdate.ts:203` | 2 rows as written, 1 group; see M220 | 180 to 420 |
| Run context: choose | ⌃⇧R with several choices | menu | showContextMenu | `src/features/run/contextRun.ts:330` | 2 rows as written, 1 group; see M221 | 180 to 420 |
| Stop Process (debug) | ⌘F2 with several sessions | menu | showContextMenu | `src/features/run/index.ts:672` | 2 rows as written, 1 group; see M222 | 180 to 420 |
| Stop Process | ⌘F2 with several processes | menu | showContextMenu | `src/features/run/index.ts:683` | 6 rows as written, 2 groups; see M223 | 180 to 420 |
| Open service in browser | Browser button with several URLs | menu | showContextMenu | `src/features/run/services.tsx:636` | 1 row as written, 1 group; see M226 | 180 to 420 |

#### Debug (`src/features/debugger`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Evaluate: history | Arrow in the field | menu | Popup | `src/features/debugger/ui/Overlays.tsx:1354` | list Expression history | width:0 |
| Watch field: history | Arrow in the field | menu | Popup | `src/features/debugger/ui/DebugToolWindow.tsx:1010` | list Expression history | content |
| Expression completion | Typing an expression | completion | Popup (own rows) | `src/features/debugger/ui/ExpressionCompletion.tsx:224` | group Completions | min-width:240px; max-width:520px; padding:6px 0 |
| View value | View link on a long value | popover | Dialog (popup) | `src/features/debugger/ui/VariablesView.tsx:805` | the value; Copy | 420 to 820 |
| View Options | Button in MemoryView | menu | Menu | `src/features/debugger/memory/MemoryView.tsx:191` | 1 row as written, 1 group; see M086 | 180 to 420 |
| Console history | History button | menu | showContextMenu | `src/features/debugger/ui/DebugConsole.tsx:509` | 1 row as written, 1 group; see M087 | 180 to 420 |
| Debug console menu | Right-click the console | context menu | showContextMenu | `src/features/debugger/ui/DebugConsole.tsx:605` | 5 rows as written, 2 groups; see M088 | 180 to 420 |
| Debug: More | ⋮ in the debug toolbar | menu | Menu | `src/features/debugger/ui/DebugToolWindow.tsx:136` | 13 rows as written, 5 groups; see M089 | 180 to 420 |
| Debug tab menu | Right-click a session tab | context menu | showContextMenu | `src/features/debugger/ui/DebugToolWindow.tsx:206` | 5 rows as written, 1 group; see M090 | 180 to 420 |
| Variables tab menu | Right-click the Threads & Variables tab | context menu | showContextMenu | `src/features/debugger/ui/DebugToolWindow.tsx:443` | 1 row as written, 1 group; see M091 | 180 to 420 |
| Frame menu | Right-click a frame | context menu | showContextMenu | `src/features/debugger/ui/DebugToolWindow.tsx:682` | 5 rows as written, 2 groups; see M092 | 180 to 420 |
| Breakpoint menu | Right-click a breakpoint in the dialog | context menu | showContextMenu | `src/features/debugger/ui/Overlays.tsx:743` | 1 row as written, 1 group; see M093 | 180 to 420 |
| Variable menu | Right-click a variable | context menu | showContextMenu | `src/features/debugger/ui/VariablesView.tsx:659` | 15 rows as written, 2 groups; see M094 | 180 to 420 |

#### Database and results (`src/features/database`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Column filter | Funnel in a column head | popover | Popup | `src/features/database/DataView.tsx:744` | field Search values; group Values; checkbox; "No matching values"; [Clear Filter]; [Clear Local Filter For All Columns] | width:280px; padding:8px; gap:var(--space-1-5) |
| Columns | Columns button | list | Popup | `src/features/database/ColumnsPopup.tsx:38` | field Search columns; list Columns; "No matching columns" | width:320px; padding:8px; gap:var(--space-1-5) |
| Quick Documentation of a table | F1 in the tree | hover | Popup | `src/features/database/ObjectDialogs.tsx:2122` | name; Definition; DDL; [Show table data] | width:460px; max-width:calc(100vw - 32px); padding:10px 12px; gap:var(--space-2) |
| Aggregate function | Status of a selection | list | PickerPopup | `src/features/database/Grid.tsx:1478` | list | content |
| WHERE / ORDER BY history | Clock in the filter | list | Popup (own rows) | `src/features/database/FilterHistoryMenu.tsx:25` | "No history"; button; [Remove from History]; [Clear History] | width:300px; max-height:240px; padding:4px |
| WHERE / ORDER BY completion | Typing | completion | Popup (own rows) | `src/features/database/SqlFilterInput.tsx:209` | button | width:300px; max-height:240px; padding:4px |
| Schemas to show | "n of m" on a data source | popover | Popup | `src/features/database/IntrospectionPicker.tsx:122` | field "Filter names"; Use source settings; All databases or schemas; checks; states Loading…, error with [Retry]; "Enter or click outside to apply"; [Cancel] [Apply] | content |
| Diagram in a popup | Show Visualization Popup | other | Dialog (popup) | `src/features/database/DiagramView.tsx:638` | the diagram | dialog |
| Column drag ghost and drop mark | Drag columns | drag | own | `src/features/database/columnDrop.ts:93` | the names, one per line | content |
| Grid filter pill | Shown over the grid while a filter is on | other | own | `src/features/database/DataView.tsx:558` | what is filtered; × | content |
| Result pager | Always over the grid foot | floating toolbar | own | `src/features/database/ResultsView.tsx:228` | first, previous, range, next, last | content |
| Table Coloring Options | Button in TableColoringMenu | menu | Menu | `src/features/database/DataView.tsx:233` | 5 rows as written, 2 groups; see M074 | 180 to 420 |
| Database node menu | Right-click a node | context menu | showContextMenu | `src/features/database/DatabaseView.tsx:894` | 2 rows as written, 1 group; see M075 | 180 to 420 |
| New | Button in DatabaseToolbar | menu | Menu | `src/features/database/DatabaseView.tsx:948` | 4 rows as written, 3 groups; see M076 | 180 to 420 |
| Diagram menu | Right-click the diagram | context menu | showContextMenu | `src/features/database/DiagramView.tsx:368` | 6 rows as written, 1 group; see M077 | 180 to 420 |
| Schemas or tables to dump | Button in the dump dialog | menu | showContextMenu | `src/features/database/DumpDialogs.tsx:304` | 1 row as written, 1 group; see M078 | 180 to 420 |
| Dump source | Browse button in Restore | menu | showContextMenu | `src/features/database/DumpDialogs.tsx:867` | 2 rows as written, 1 group; see M079 | 180 to 420 |
| Data grid cell menu | Right-click a cell | context menu | showContextMenu | `src/features/database/Grid.tsx:1041` | 18 rows as written, 1 group; see M080 | 180 to 420 |
| Export result | Toolbar Export | menu | showContextMenu | `src/features/database/ResultsView.tsx:552` | 2 rows as written, 2 groups; see M081 | 180 to 420 |
| Result tab menu | Right-click a result tab | context menu | showContextMenu | `src/features/database/ResultsView.tsx:995` | 8 rows as written, 3 groups; see M082 | 180 to 420 |
| Result tab menu (keyboard) | Shift+F10 on a tab | menu | showContextMenu | `src/features/database/ResultsView.tsx:1021` | 8 rows as written, 3 groups; see M083 | 180 to 420 |
| Go to Related Rows | F4 in a cell | menu | showContextMenu | `src/features/database/TableEditor.tsx:604` | 1 row as written, 1 group; see M084 | 180 to 420 |
| Export table | Toolbar Export | menu | showContextMenu | `src/features/database/TableEditor.tsx:697` | 2 rows as written, 2 groups; see M085 | 180 to 420 |

#### Terminal (`src/features/terminal`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Rename terminal tab | Rename… | other | Popup | `src/features/terminal/TerminalView.tsx:336` | field Tab name | content |
| Terminal drop zone | Drag a tab over a pane | drag | own | `src/features/terminal/Terminal.module.css:53` | a wash over the half | half the pane |
| Terminal find bar | ⌘F | other | own | `src/features/terminal/FindBar.tsx:205` | field, toggles, arrows, close | floats at the top right, z 6 |
| Terminal menu | Right-click the terminal | context menu | showContextMenu | `src/features/terminal/TerminalView.tsx:177` | 12 rows as written, 4 groups; see M267 | 180 to 420 |
| Terminal tab menu | Right-click a tab | context menu | showContextMenu | `src/features/terminal/TerminalView.tsx:547` | 10 rows as written, 3 groups; see M268 | 180 to 420 |
| New Predefined Session | Button in GroupTabs | menu | Menu | `src/features/terminal/TerminalView.tsx:653` | 4 rows as written, 2 groups; see M269 | 180 to 420 |
| Command block menu | Click the exit badge of a command | menu | showContextMenu | `src/features/terminal/session.ts:1427` | 4 rows as written, 2 groups; see M270 | 180 to 420 |

#### Browser (`src/features/browser`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Still picture label | A page that is not running | tooltip | own | `src/features/browser/BrowserEditor.tsx:243` | "Still frame · live again when the popup closes" | content |
| Browser tab menu | Right-click a browser tab | context menu | showContextMenu | `src/features/browser/TabRow.tsx:101` | 4 rows as written, 2 groups; see M053 | 180 to 420 |
| Browser page menu | ⋮ in the browser bar | menu | showContextMenu | `src/features/browser/TabRow.tsx:458` | 5 rows as written, 1 group; see M054 | 180 to 420 |
| Console options | Button in the Console head | menu | showContextMenu | `src/features/browser/console/ConsoleView.tsx:49` | 3 rows as written, 1 group; see M055 | 180 to 420 |
| Network filter | Button in the Network head | menu | showContextMenu | `src/features/browser/network/NetworkView.tsx:150` | 4 rows as written, 2 groups; see M056 | 180 to 420 |
| Request menu | Right-click a request | context menu | showContextMenu | `src/features/browser/network/NetworkView.tsx:219` | 9 rows as written, 3 groups; see M057 | 180 to 420 |
| Request menu (keyboard) | Shift+F10 on a request | menu | showContextMenu | `src/features/browser/network/NetworkView.tsx:265` | 9 rows as written, 3 groups; see M058 | 180 to 420 |
| Request menu (details) | ⋮ in the details | menu | showContextMenu | `src/features/browser/network/NetworkView.tsx:829` | 9 rows as written, 3 groups; see M059 | 180 to 420 |
| Trace menu | Right-click the trace status | context menu | showContextMenu | `src/features/browser/network/TraceStatus.tsx:77` | 2 rows as written, 1 group; see M060 | 180 to 420 |

#### Services (`src/features/services`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Add Service | + in the toolbar | menu | showContextMenu | `src/features/services/ServicesTree.tsx:72` | 1 row as written, 1 group; see M238 | 180 to 420 |
| Services view options | Filter button in the toolbar | menu | showContextMenu | `src/features/services/ServicesTree.tsx:243` | 2 rows as written, 1 group; see M239 | 180 to 420 |
| Services menu (empty area) | Right-click below the tree | context menu | showContextMenu | `src/features/services/ServicesTree.tsx:329` | 1 row as written, 1 group; see M240 | 180 to 420 |
| Service menu | Right-click a service | context menu | showContextMenu | `src/features/services/ServicesTree.tsx:341` | 3 rows as written, 1 group; see M241 | 180 to 420 |

#### Maven, Gradle, sbt (`src/features/build-tools`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| More Actions | Button in MoreActions | menu | Menu | `src/features/build-tools/BuildToolView.tsx:170` | 1 row as written, 1 group; see M062 | 180 to 420 |
| Maven / Gradle node menu | Right-click a node | context menu | showContextMenu | `src/features/build-tools/BuildToolView.tsx:548` | 20 rows as written, 1 group; see M063 | 180 to 420 |
| Dependency menu | Right-click a dependency | context menu | showContextMenu | `src/features/build-tools/DependencyAnalyzer.tsx:509` | 3 rows as written, 1 group; see M064 | 180 to 420 |
| Dependency analyzer options | Eye button | menu | showContextMenu | `src/features/build-tools/DependencyAnalyzer.tsx:551` | 1 row as written, 1 group; see M065 | 180 to 420 |
| sbt node menu | Right-click a node | context menu | showContextMenu | `src/features/build-tools/SbtView.tsx:131` | 6 rows as written, 1 group; see M066 | 180 to 420 |

#### Build (`src/features/build`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Build menu | Arrow beside Build in the toolbar | menu | Menu | `src/features/build/BuildMenu.tsx:90` | 1 row as written, 1 group; see M061 | 180 to 420 |

#### Problems, Find Usages, Hierarchy (`src/features/code-insight`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Hierarchy tab menu | Right-click a tab | context menu | showContextMenu | `src/features/code-insight/HierarchyView.tsx:133` | 4 rows as written, 2 groups; see M067 | 180 to 420 |
| Problem menu | Right-click a problem | context menu | showContextMenu | `src/features/code-insight/ProblemsView.tsx:556` | 5 rows as written, 2 groups; see M068 | 180 to 420 |
| Usages tab menu | Right-click a tab | context menu | showContextMenu | `src/features/code-insight/UsagesView.tsx:124` | 4 rows as written, 2 groups; see M069 | 180 to 420 |
| Usage menu | Right-click a usage | context menu | showContextMenu | `src/features/code-insight/UsagesView.tsx:494` | 2 rows as written, 1 group; see M070 | 180 to 420 |
| Recent Find Usages | Action Recent Find Usages | menu | showContextMenu | `src/features/code-insight/index.ts:56` | 1 row as written, 1 group; see M071 | 180 to 420 |

#### Find, Structure, Bookmarks (`src/features/search`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Bookmark list menu | Right-click a list | context menu | showContextMenu | `src/features/search/bookmarks/BookmarksView.tsx:508` | 4 rows as written, 2 groups; see M227 | 180 to 420 |
| Bookmarks menu (empty area) | Right-click below the tree | context menu | showContextMenu | `src/features/search/bookmarks/BookmarksView.tsx:524` | 4 rows as written, 1 group; see M228 | 180 to 420 |
| Bookmark menu | Right-click a bookmark | context menu | showContextMenu | `src/features/search/bookmarks/BookmarksView.tsx:538` | 4 rows as written, 2 groups; see M229 | 180 to 420 |
| Find tab menu | Right-click a tab | context menu | showContextMenu | `src/features/search/find/FindToolWindow.tsx:107` | 4 rows as written, 2 groups; see M234 | 180 to 420 |
| Find result menu | Right-click a result | context menu | showContextMenu | `src/features/search/find/FindToolWindow.tsx:376` | 5 rows as written, 2 groups; see M235 | 180 to 420 |
| View Options | Button in StructureViewOptions | menu | Menu | `src/features/search/structure/StructureView.tsx:369` | 1 row as written, 1 group; see M236 | 180 to 420 |
| View Options | Button in FileStructureDialog | menu | Menu | `src/features/search/structure/StructureView.tsx:659` | 3 rows as written, 1 group; see M237 | 180 to 420 |

#### TODO (`src/features/todo`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| TODO filters | Button in TodoToolbar | menu | Menu | `src/features/todo/TodoView.tsx:557` | 3 rows as written, 1 group; see M271 | 180 to 420 |
| TODO menu | Right-click a TODO | context menu | showContextMenu | `src/features/todo/TodoView.tsx:882` | 2 rows as written, 2 groups; see M272 | 180 to 420 |

#### Logcat (`src/features/logcat`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Logcat filter history | Arrow in the filter field | menu | showContextMenu | `src/features/logcat/LogcatView.tsx:269` | 2 rows as written, 2 groups; see M175 | 180 to 420 |

#### Python Packages (`src/features/python-packages`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Add package | + in the toolbar | menu | showContextMenu | `src/features/python-packages/PackagesView.tsx:335` | 2 rows as written, 1 group; see M194 | 180 to 420 |
| Package menu | Right-click a package | context menu | showContextMenu | `src/features/python-packages/PackagesView.tsx:374` | 2 rows as written, 1 group; see M195 | 180 to 420 |

#### Profiler (`src/features/profiler`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Call tree menu | Right-click a call | context menu | showContextMenu | `src/features/profiler/ProfilerView.tsx:292` | 1 row as written, 1 group; see M187 | 180 to 420 |

#### Inspection results (`src/features/analysis`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Duplicate menu | Right-click a duplicate | context menu | showContextMenu | `src/features/analysis/DuplicatesView.tsx:159` | 1 row as written, 1 group; see M048 | 180 to 420 |
| Inspection result menu | Right-click a result | context menu | showContextMenu | `src/features/analysis/InspectionView.tsx:413` | 4 rows as written, 1 group; see M049 | 180 to 420 |

#### Remote Host (`src/features/deployment`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Remote file menu | Right-click a remote file | context menu | showContextMenu | `src/features/deployment/RemoteHostView.tsx:452` | 14 rows as written, 3 groups; see M095 | 180 to 420 |

### 2.5 Features

#### Settings (`src/features/settings`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Override File Type | Project view or tab menu | list | PickerPopup | `src/features/settings/OverrideFileTypePopup.tsx:47` | "Override File Type"; list Languages; "No languages match." | width:264px |
| Font list | Typing in a font field | completion | Popup (own rows) | `src/features/settings/components/FontPicker.tsx:145` | "No matching fonts. Enter a family name manually." | content |
| Sync with OS: themes | Gear beside Theme | popover | Popup | `src/features/settings/pages/behavior.tsx:188` | form group; row Preferred theme for light OS mode; select Preferred light theme; row Preferred theme for dark OS mode; select Preferred dark theme | content |
| Check Connection | Button | popover | Popup | `src/features/settings/pages/httpProxy.tsx:208` | "Enter any URL to check connection to:"; field; [Check]; "Connecting…" | content |
| Settings page menu | Right-click a page in the tree | context menu | showContextMenu | `src/features/settings/dialog/SettingsDialog.tsx:410` | 1 row as written, 1 group; see M243 | 180 to 420 |
| Keymap scheme menu | Gear | menu | showContextMenu | `src/features/settings/keymap/KeymapPage.tsx:463` | 7 rows as written, 1 group; see M244 | 180 to 420 |
| Keymap action menu | Double-click an action | menu | showContextMenu | `src/features/settings/keymap/KeymapPage.tsx:563` | 5 rows as written, 3 groups; see M245 | 180 to 420 |
| Keymap action menu (keyboard) | ↩ on an action | menu | showContextMenu | `src/features/settings/keymap/KeymapPage.tsx:567` | 5 rows as written, 3 groups; see M246 | 180 to 420 |
| Keymap action menu | Right-click an action | context menu | showContextMenu | `src/features/settings/keymap/KeymapPage.tsx:573` | 5 rows as written, 3 groups; see M247 | 180 to 420 |
| Module: Add | + in Modules | menu | showContextMenu | `src/features/settings/languages/ProjectStructurePage.tsx:1015` | 5 rows as written, 2 groups; see M250 | 180 to 420 |
| Library roots: Add | + in the library | menu | showContextMenu | `src/features/settings/languages/ProjectStructurePage.tsx:1321` | 4 rows as written, 1 group; see M251 | 180 to 420 |
| Library: New | + in Libraries | menu | showContextMenu | `src/features/settings/languages/ProjectStructurePage.tsx:1494` | 2 rows as written, 1 group; see M252 | 180 to 420 |
| Facet: Add | + in Facets | menu | showContextMenu | `src/features/settings/languages/ProjectStructurePage.tsx:1772` | 1 row as written, 1 group; see M253 | 180 to 420 |
| SDK: Add | + in SDKs | menu | showContextMenu | `src/features/settings/languages/ProjectStructurePage.tsx:2153` | 2 rows as written, 1 group; see M254 | 180 to 420 |
| Python package menu | Right-click a package | context menu | showContextMenu | `src/features/settings/languages/PythonInterpreterPage.tsx:232` | 2 rows as written, 1 group; see M255 | 180 to 420 |
| Interpreter menu | Right-click an interpreter | context menu | showContextMenu | `src/features/settings/languages/PythonInterpretersPage.tsx:88` | 3 rows as written, 2 groups; see M256 | 180 to 420 |
| Deployment server menu | Right-click a server | context menu | showContextMenu | `src/features/settings/pages/DeploymentBody.tsx:864` | 5 rows as written, 2 groups; see M258 | 180 to 420 |
| Deployment: Add | + in Servers | menu | showContextMenu | `src/features/settings/pages/DeploymentBody.tsx:886` | 2 rows as written, 1 group; see M259 | 180 to 420 |
| Deployment menu (empty area) | Right-click below the list | context menu | showContextMenu | `src/features/settings/pages/DeploymentBody.tsx:914` | 1 row as written, 1 group; see M260 | 180 to 420 |
| Colour scheme menu | Gear | menu | showContextMenu | `src/features/settings/pages/editor/ColorSchemeBody.tsx:2320` | 5 rows as written, 1 group; see M261 | 180 to 420 |
| Inspection profile menu | Gear | menu | showContextMenu | `src/features/settings/pages/editor/InspectionsBody.tsx:352` | 9 rows as written, 3 groups; see M262 | 180 to 420 |
| Overwrite Settings | Button in SyncNowRow | menu | Menu | `src/features/settings/pages/settingsSync.tsx:57` | 2 rows as written, 1 group; see M263 | 180 to 420 |
| Installed shells | Button in ShellPathRow | menu | Menu | `src/features/settings/pages/tools.tsx:211` | 1 row as written, 1 group; see M264 | 180 to 420 |
| Macros | Button in MacroButton | menu | Menu | `src/features/settings/pages/tools.tsx:674` | 1 row as written, 1 group; see M265 | 180 to 420 |

#### Tools (`src/features/tools`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Languages of a server | Languages button | list | Popup | `src/features/tools/ServerSettings.tsx:244` | field Filter languages; checkbox; "No languages match." | width:260px; padding:8px; gap:var(--space-1-5) |

#### Templates (`src/features/templates`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Template contexts | Change link | popover | Popup | `src/features/templates/settings/ContextPicker.tsx:64` | checkbox; "Custom contexts"; field plugin or feature ids; "For plugin and feature contexts, comma-separated." | width:300px; max-height:440px; padding:var(--space-2); gap:var(--space-2) |

#### Viewers and Markdown (`src/features/viewers`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Symbol peek in Markdown | Click a symbol in a page | hover | Popup | `src/features/viewers/markdown/SymbolPeek.tsx:134` | " <Button>["; "] <IconButton title="; " icon="; " shortcut=" | width:min(560px, calc(100vw - 32px)); padding:0; font-size:var(--fs-small) |
| Reading settings | Aa button | popover | Popup | `src/features/viewers/markdown/ReadingPopover.tsx:183` | title Reading, "Markdown and ADRs"; Typeface; Text size with − and +; Line spacing; Page width; Contents sidebar; foot: Reset to defaults, All reading settings | content |
| Rich text toolbar menus: heading, list, table, more | Toolbar buttons | menu | own | `src/features/viewers/markdown/richEditor/RichToolbar.tsx:167` | rows of 26px at 12px text; z 20 | content |
| Rich text: insert link or image | Toolbar button | popover | own | `src/features/viewers/markdown/richEditor/RichToolbar.tsx:264` | fields; Apply | content |
| Diagram full screen | Expand button on a diagram | other | own | `src/features/viewers/markdown/mermaidTools.ts:112` | the diagram; zoom buttons; close | window |
| Image viewer menu | Right-click an image file | context menu | showContextMenu | `src/features/viewers/ImageViewer.tsx:421` | 8 rows as written, 3 groups; see M328 | 180 to 420 |
| Markdown layout | Layout button (narrow) | menu | showContextMenu | `src/features/viewers/markdown/MarkdownLayoutActions.tsx:71` | 1 row as written, 1 group; see M329 | 180 to 420 |

#### HTTP Client and Endpoints (`src/features/http-client`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Pick an endpoint | Field in a flow step | list | Popup (own rows) | `src/features/http-client/api/ui/PickEndpoint.tsx:61` | field Search endpoints; button; method; "No endpoints match" | content |
| Ask Claude about a request | Ask button | popover | Popup | `src/features/http-client/api/ui/Parts.tsx:487` | field; button | content |
| Add step | + or typing in the step field | completion | own | `src/features/http-client/api/ui/AddStep.tsx:123` | rows: kind, name | content |
| Response body menu | Right-click the body | context menu | showContextMenu | `src/features/http-client/HttpClientView.tsx:154` | 4 rows as written, 1 group; see M161 | 180 to 420 |
| New Flow | Button in FlowsSection | menu | Menu | `src/features/http-client/api/ui/FlowsSection.tsx:438` | 3 rows as written, 1 group; see M162 | 180 to 420 |
| Environment menu | Environment button | menu | showContextMenu | `src/features/http-client/api/ui/HttpEditor.tsx:475` | 9 rows as written, 1 group; see M163 | 180 to 420 |
| HTTP page: More | ⋮ in the page head | menu | showContextMenu | `src/features/http-client/api/ui/HttpEditor.tsx:482` | 6 rows as written, 1 group; see M164 | 180 to 420 |
| Row menu without ask field | Right-click a flow or request row | context menu | showContextMenu | `src/features/http-client/api/ui/Parts.tsx:440` | 1 row as written, 1 group; see M165 | 180 to 420 |
| Row menu with ask field | Right-click a flow or request row (agents on) | context menu | showContextMenu | `src/features/http-client/api/ui/Parts.tsx:448` | 2 rows as written, 2 groups; see M166 | 180 to 420 |
| Request: More | ⋮ in the request head | menu | showContextMenu | `src/features/http-client/api/ui/RequestEditor.tsx:258` | 2 rows as written, 1 group; see M167 | 180 to 420 |
| Request file menu | Right-click a request file | context menu | showContextMenu | `src/features/http-client/api/ui/RequestFilesSection.tsx:74` | 2 rows as written, 1 group; see M168 | 180 to 420 |
| Pick a Request | Button in AskBanner | menu | Menu | `src/features/http-client/api/ui/SendState.tsx:192` | 1 row as written, 1 group; see M169 | 180 to 420 |
| .http toolbar menu | Button above an .http file | menu | showContextMenu | `src/features/http-client/editor.tsx:334` | 2 rows as written, 1 group; see M170 | 180 to 420 |
| Endpoints filters | Module, type and framework filters | menu | Menu | `src/features/http-client/endpointsWindow/EndpointsView.tsx:266` | 1 row as written, 1 group; see M172 | 180 to 420 |

#### Comments (`src/features/comments`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Comment + button | Hover a paragraph | floating toolbar | own | `src/features/comments/RenderedLayer.tsx:678` | one 24px round button; lingers 250 ms | 24 × 24 |
| Comment thread card | Click a mark | popover | own | `src/features/comments/ThreadCard.tsx:130` | messages; field; Send, Resolve | content |
| Comment mode banner | Comment mode | floating toolbar | own | `src/features/comments/RenderedLayer.tsx:620` | "Comment mode", "Click to pin, drag to mark an area", Esc | radius 12 |
| Rendered page menu | Right-click a rendered Markdown or HTML page | context menu | showContextMenu | `src/features/comments/RenderedLayer.tsx:462` | 6 rows as written, 2 groups; see M073 | 180 to 420 |

#### Factory (board, task, design, manage, setup, Azure) (`src/features/factory`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Add a Member | + on the team | popover | Popup | `src/features/factory/board/Team.tsx:53` | "Name"; field Accessibility; "Responsible for"; field; footer; "Works only when called, with the tools every member has."; [Add] | width:320px; padding:12px |
| Set aside | Count on the board | list | Popup | `src/features/factory/board/SetAside.tsx:44` | button; [Take Back] | width:360px; padding:6px |
| New Task | + in Planned | popover | Popup | `src/features/factory/board/NewTask.tsx:70` | "Title"; field; "What should be true when it is done"; field; "Checks, one per line"; field Left empty, the Lead writes them before w…; select Size; select Priority; [Cancel]; [Add to Planned] | width:380px; padding:12px |
| Setup plan details | Click a plan card's value | popover | Popup | `src/features/factory/setup/plan/PlanPopover.tsx:77` | head: title, [Close]; field; rows; the end of the output; one button | width:392px; max-width:calc(100vw - 16px) |
| Needs you | Badge in the task head | popover | Popup | `src/features/factory/task/Details.tsx:223` | the questions that wait for you | width:min(320px, calc(100vw - 32px)); padding:8px |
| Found work | Count link | list | Popup | `src/features/factory/task/FoundWork.tsx:107` | rows: title that opens it, state, small detail | width:min(420px, calc(100vw - 32px)); max-height:320px; padding:6px 8px 6px 12px |
| Roles of a skill | Roles link | popover | Popup | `src/features/factory/manage/Skills.tsx:185` | checkbox Everyone on the team; checkbox group Only these roles | content |
| Limits | Machine item | popover | Popup | `src/features/factory/manage/LimitsPopup.tsx:439` | head: Limits, "enforced in every worktree", [Change…] [Close]; request to raise a limit; meters for Agents, Cores, Memory, Disk with legend; [Clean Up…]; waiting starts; What uses it; Plan of each provider; Spend by day and task | content |
| @ mentions in the write box | Typing @ | completion | own | `src/features/factory/task/ActivityBox.tsx:105` | rows of 26px | 250 × 240 |
| Table in full | Expand button | other | Dialog (popup) | `src/features/factory/shared/DocTable.tsx:252` | the table | 1180 |
| Cost chart tip | Hover a bar | tooltip | own | `src/features/factory/azure/pages/CostPage.tsx:251` | day and amount; CSS :hover only | content |
| Azure confirm | 31 changing actions | confirm | Dialog | `src/features/factory/azure/parts/Confirm.tsx:41` | plan summary; what changes; field to type; Cancel, the verb | 600 |
| Design canvas card and tools | Select a frame | floating toolbar | own | `src/features/factory/design/CanvasView.tsx:106` | tools; flip; mix | literal 10px radius |
| Task details over the page | Details button when the window is narrow | popover | own | `src/features/factory/task/TaskPage.tsx:331` | the Details panel | panel |
| Design stage cue | The design stage waits for you | floating toolbar | own | `src/features/factory/design/WorkStage.tsx:90` | one line and its button | content |
| Board card menu | Right-click a card | context menu | showContextMenu | `src/features/factory/board/Board.tsx:304` | 43 rows as written, 1 group; see M097 | 180 to 420 |
| Factory browser: More | ⋮ in the bar | menu | Menu | `src/features/factory/board/BrowserView.tsx:321` | 1 row as written, 1 group; see M098 | 180 to 420 |
| Start a Task's Result | Button in Nothing | menu | Menu | `src/features/factory/board/BrowserView.tsx:463` | 1 row as written, 1 group; see M099 | 180 to 420 |
| Choose What to Watch | Button in App | menu | Menu | `src/features/factory/board/BrowserView.tsx:537` | 3 rows as written, 1 group; see M100 | 180 to 420 |
| Standup range and day | Buttons in the Standup head | menu | showContextMenu | `src/features/factory/board/Standup.tsx:83` | 3 rows as written, 2 groups; see M101 | 180 to 420 |
| Jira and Azure DevOps | Button in SyncButton | menu | Menu | `src/features/factory/board/Sync.tsx:93` | 4 rows as written, 1 group; see M102 | 180 to 420 |
| Team member menu | Right-click a member | context menu | showContextMenu | `src/features/factory/board/Team.tsx:307` | 6 rows as written, 1 group; see M103 | 180 to 420 |
| Team member menu (page) | ⋮ on the member page | menu | showContextMenu | `src/features/factory/board/Team.tsx:446` | 1 row as written, 1 group; see M104 | 180 to 420 |
| Filter by Repository | Button in RepositoryFilter | menu | Menu | `src/features/factory/board/Tools.tsx:101` | 1 row as written, 1 group; see M105 | 180 to 420 |
| Filter Cards | Button in BoardTools | menu | Menu | `src/features/factory/board/Tools.tsx:302` | 1 row as written, 1 group; see M106 | 180 to 420 |
| More Pages | Button in WorkBar | menu | Menu | `src/features/factory/board/WorkBar.tsx:193` | 7 rows as written, 1 group; see M107 | 180 to 420 |
| Design book entry menu | ⋮ on an entry | menu | showContextMenu | `src/features/factory/design/BookView.tsx:225` | 3 rows as written, 2 groups; see M108 | 180 to 420 |
| Canvas: Add | + in the canvas tools | menu | Menu | `src/features/factory/design/CanvasView.tsx:151` | 2 rows as written, 1 group; see M109 | 180 to 420 |
| Canvas: Zoom | Zoom value in the canvas tools | menu | Menu | `src/features/factory/design/CanvasView.tsx:152` | 5 rows as written, 2 groups; see M110 | 180 to 420 |
| Page canvas menu | Right-click a page canvas | context menu | showContextMenu | `src/features/factory/design/CanvasView.tsx:233` | 2 rows as written, 1 group; see M111 | 180 to 420 |
| Book canvas menu | Right-click the book canvas | context menu | showContextMenu | `src/features/factory/design/CanvasView.tsx:306` | 3 rows as written, 1 group; see M112 | 180 to 420 |
| Comments filter | Button in Comments | menu | Menu | `src/features/factory/design/CommentsPanel.tsx:61` | 2 rows as written, 1 group; see M113 | 180 to 420 |
| Model | Button in Refused | menu | Menu | `src/features/factory/follow/Note.tsx:247` | 1 row as written, 1 group; see M114 | 180 to 420 |
| More about the task or member | ⋮ on the follow page | menu | Menu | `src/features/factory/follow/Task.tsx:116` | 7 rows as written, 1 group; see M115 | 180 to 420 |
| Question: which task | Button on a question | menu | Menu | `src/features/factory/manage/Edits.tsx:330` | 1 row as written, 1 group; see M116 | 180 to 420 |
| Show Health of | Button in Period | menu | Menu | `src/features/factory/manage/Health.tsx:105` | 8 rows as written, 2 groups; see M117 | 180 to 420 |
| Set All To… | Button in SetAll | menu | Menu | `src/features/factory/manage/TeamPage.tsx:272` | 1 row as written, 1 group; see M118 | 180 to 420 |
| Rule menu | ⋮ on a rule | menu | Menu | `src/features/factory/manage/health/Rules.tsx:322` | 1 row as written, 1 group; see M119 | 180 to 420 |
| Suggestion menu | ⋮ on a suggestion | menu | Menu | `src/features/factory/manage/health/SuggestionRow.tsx:192` | 1 row as written, 1 group; see M120 | 180 to 420 |
| Repository menus | Buttons on a repository (6 menus) | menu | showContextMenu | `src/features/factory/manage/repositories/ask.ts:125` | 20 rows as written, 11 groups; see M121 | 180 to 420 |
| Setup fact menu | Click a value | menu | Menu | `src/features/factory/setup/page/Facts.tsx:176` | 1 row as written, 1 group; see M122 | 180 to 420 |
| More Actions | Button in SetupHead | menu | Menu | `src/features/factory/setup/page/SetupHead.tsx:321` | 3 rows as written, 1 group; see M123 | 180 to 420 |
| Sign In | Button when several trackers | menu | showContextMenu | `src/features/factory/setup/page/StartPage.tsx:124` | 1 row as written, 1 group; see M124 | 180 to 420 |
| Plan card menu | Right-click a plan card | context menu | showContextMenu | `src/features/factory/setup/plan/PlanBoard.tsx:150` | 6 rows as written, 4 groups; see M125 | 180 to 420 |
| Which card is the same work? | Plan card menu, Same As… | menu | showContextMenu | `src/features/factory/setup/plan/planMenus.ts:19` | 1 row as written, 1 group; see M126 | 180 to 420 |
| Comment: More | ⋮ on a comment | menu | Menu | `src/features/factory/shared/CommentCard.tsx:236` | 1 row as written, 1 group; see M127 | 180 to 420 |
| More for This Reply | Button in DraftMenu | menu | Menu | `src/features/factory/shared/CommentThread.tsx:292` | 2 rows as written, 1 group; see M128 | 180 to 420 |
| More for This Message | Button in MessageMenu | menu | Menu | `src/features/factory/shared/Message.tsx:530` | 5 rows as written, 2 groups; see M129 | 180 to 420 |
| Where this comment goes | Button in Where | menu | Menu | `src/features/factory/shared/WriteBox.tsx:154` | 1 row as written, 1 group; see M130 | 180 to 420 |
| Filter the activity | Button in ActivityFilter | menu | Menu | `src/features/factory/task/ActivityFilter.tsx:120` | 7 rows as written, 1 group; see M131 | 180 to 420 |
| Change comment menu | Right-click a comment thread | context menu | showContextMenu | `src/features/factory/task/ChangesThread.tsx:116` | 2 rows as written, 1 group; see M132 | 180 to 420 |
| Coverage row menu | Right-click a row | context menu | showContextMenu | `src/features/factory/task/CoveragePane.tsx:260` | 2 rows as written, 1 group; see M133 | 180 to 420 |
| Move It in Jira | Button in JiraStatusRow | menu | Menu | `src/features/factory/task/Details.tsx:852` | 1 row as written, 1 group; see M134 | 180 to 420 |
| Change the link | Button in Change | menu | Menu | `src/features/factory/task/LinksPage.tsx:193` | 2 rows as written, 2 groups; see M135 | 180 to 420 |
| Reword the overview, and more | Button in useWords | menu | Menu | `src/features/factory/task/OverviewText.tsx:408` | 5 rows as written, 2 groups; see M136 | 180 to 420 |
| How much it matters | Button in TagOf | menu | Menu | `src/features/factory/task/ReviewFindings.tsx:231` | 1 row as written, 1 group; see M137 | 180 to 420 |
| Your vote | Button in Foot | menu | Menu | `src/features/factory/task/ReviewFindings.tsx:477` | 1 row as written, 1 group; see M138 | 180 to 420 |
| More About This Pull Request | Button in Head | menu | Menu | `src/features/factory/task/ReviewPage.tsx:156` | 4 rows as written, 2 groups; see M139 | 180 to 420 |
| Task page: More | ⋮ in the task head | menu | Menu | `src/features/factory/task/TaskHeader.tsx:197` | 1 row as written, 1 group; see M140 | 180 to 420 |
| Show usage of | Button in Scope | menu | Menu | `src/features/factory/task/UsagePage.tsx:703` | 2 rows as written, 1 group; see M141 | 180 to 420 |
| Repository for the first work | Click the repository | menu | showContextMenu | `src/features/factory/task/firstWork/choose.ts:16` | 3 rows as written, 2 groups; see M142 | 180 to 420 |
| Copy menu of a task | Copy button | menu | showContextMenu | `src/features/factory/task/menu.ts:250` | 3 rows as written, 1 group; see M143 | 180 to 420 |

#### Game (`src/features/game`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Pin a note on a picture | Click the picture | popover | own | `src/features/game/Picture.tsx:138` | field; "⏎ keeps it, esc removes it" | 264 |
| Game view menu | ⋮ in a game view | menu | Menu | `src/features/game/parts.tsx:59` | 3 rows as written, 1 group; see M144 | 180 to 420 |

#### Plugins (`src/features/plugins`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Plugin overlay | Declared by a plugin | other | own | `src/features/plugins/views/overlay.tsx:60` | the plugin's view | set by the plugin, z above dialogs |
| Screenshot viewer | Click a screenshot | other | Dialog (popup) | `src/features/plugins/Screenshots.tsx:109` | picture; previous, next | 1100 |
| Plugin menu | Right-click a plugin | context menu | showContextMenu | `src/features/plugins/PluginsPage.tsx:271` | 6 rows as written, 2 groups; see M177 | 180 to 420 |
| Plugin: Disable options | Arrow of the Enable button | menu | showContextMenu | `src/features/plugins/PluginsPage.tsx:890` | 6 rows as written, 2 groups; see M178 | 180 to 420 |
| Plugins: Sort By | Sort link in Marketplace | menu | showContextMenu | `src/features/plugins/PluginsPage.tsx:1758` | 7 rows as written, 1 group; see M179 | 180 to 420 |
| Plugins: gear | Gear in the page head | menu | showContextMenu | `src/features/plugins/PluginsPage.tsx:1771` | 10 rows as written, 4 groups; see M180 | 180 to 420 |
| Change review: View Options | Eye button | menu | showContextMenu | `src/features/plugins/views/ChangeReview.tsx:391` | 3 rows as written, 2 groups; see M184 | 180 to 420 |
| Plugin list item menu | Right-click an item | context menu | showContextMenu | `src/features/plugins/views/PluginView.tsx:393` | 1 row as written, 1 group; see M185 | 180 to 420 |
| Plugin table row menu | Right-click a row | context menu | showContextMenu | `src/features/plugins/views/PluginView.tsx:590` | 5 rows as written, 1 group; see M186 | 180 to 420 |

#### deployment (`src/features/deployment`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Upload hint | Drag a file over a remote folder | drag | own | `src/features/deployment/RemoteHostView.tsx:474` | "Upload to ‹path›" | content |

#### Performance (`src/features/perf`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Performance overlay | Action perf.toggleOverlay | other | own | `src/features/perf/PerfOverlay.tsx:18` | the performance panel | corner |

#### .NET (`src/features/dotnet`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Assembly node menu | Right-click a node | context menu | showContextMenu | `src/features/dotnet/assembly/AssemblyView.tsx:160` | 2 rows as written, 1 group; see M096 | 180 to 420 |

#### Notebook (`src/features/notebook`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Notebook cell menu | Right-click a cell | context menu | showContextMenu | `src/features/notebook/NotebookEditor.tsx:538` | 4 rows as written, 1 group; see M176 | 180 to 420 |

#### Remote Development (`src/features/remote-dev`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Remote process menu | Right-click a process | context menu | showContextMenu | `src/features/remote-dev/RemoteResources.tsx:198` | 6 rows as written, 2 groups; see M196 | 180 to 420 |

#### Vim (`src/features/vim`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Vim action menu | Right-click a row | context menu | showContextMenu | `src/features/vim/ActionList.tsx:167` | 3 rows as written, 2 groups; see M330 | 180 to 420 |

#### Welcome (`src/features/welcome`)

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Project actions | Button in Header | menu | Menu | `src/features/welcome/FrontPage.tsx:104` | 5 rows as written, 2 groups; see M332 | 180 to 420 |
| Recent project menu | Right-click a project | context menu | showContextMenu | `src/features/welcome/ProjectRows.tsx:107` | 1 row as written, 1 group; see M333 | 180 to 420 |
| Recent project menu | ⋮ on a project | menu | showContextMenu | `src/features/welcome/ProjectRows.tsx:189` | 1 row as written, 1 group; see M334 | 180 to 420 |
| Settings | Button in WelcomeTools | menu | Menu | `src/features/welcome/WelcomeTools.tsx:40` | 7 rows as written, 3 groups; see M335 | 180 to 420 |
| More Actions | Button in ListActions | menu | Menu | `src/features/welcome/WelcomeView.tsx:177` | 6 rows as written, 3 groups; see M336 | 180 to 420 |
| Recent project menu (keyboard) | Shift+F10 | menu | showContextMenu | `src/features/welcome/useProjectList.ts:130` | 1 row as written, 1 group; see M337 | 180 to 420 |

### 2.6 Text fields and forms

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Select list | Click any Select (408 uses, listed in 2.6) | list | Select | `src/ui/Select.tsx:577` | list | trigger wide, max 320 high |
| Editable combo list | Arrow or typing (6 uses) | completion | EditableCombo | `src/ui/EditableCombo.tsx:115` | list | padding:var(--space-1-5) 0 |
| Recent Searches | ⌥↓ or the magnifier (2 uses) | menu | SearchHistoryMenu | `src/ui/SearchHistoryMenu.tsx:12` | recent texts | content |
| @ mentions in a review comment | Typing @ | completion | Popup (own rows) | `src/workbench/review/CommentEditor.tsx:273` | its own contents | content |
| Tooltip | Hover or focus a control, 600 ms | tooltip | Tooltip | `src/ui/Tooltip.tsx:114` | title and shortcut; sometimes a description | max 720 |
| Native tooltip | Hover; 839 title= in JSX and 70 set in code | tooltip | browser | `src/ui/Button.tsx:28` | text | browser |
| Text and link menu (fallback) | Right-click selected text, a field or a link anywhere | context menu | showContextMenu | `src/workbench/browserGuards.ts:45` | 3 rows as written, 1 group; see M346 | 180 to 420 |

Every `Select`, by file. A name is its label; `:12` is the line when the label is computed.

| File | Uses | Which |
| --- | --- | --- |
| `src/editor/lsp/Popups.tsx` | 1 | Definition |
| `src/editor/navigation/PythonCreateTestDialog.tsx` | 1 | Test framework: |
| `src/editor/refactor/ChangeSignatureDialog.tsx` | 1 | Visibility |
| `src/editor/refactor/ExtractInterfaceDialog.tsx` | 1 | Package for new interface |
| `src/editor/refactor/HierarchyDialog.tsx` | 1 | Destination class |
| `src/features/agents/AgentBranchPicker.tsx` | 1 | :199 |
| `src/features/agents/AgentList.tsx` | 2 | :1460; :2058 |
| `src/features/agents/AgentPluginsPage.tsx` | 6 | Filter by agent; Filter by status; Marketplace; Marketplace scope; Install scope; Target agent |
| `src/features/agents/AgentPolicyPage.tsx` | 1 | New tasks start |
| `src/features/agents/AutomationDialog.tsx` | 9 | Agent; Schedule; Workspace Target; Repository; Checkout Isolation; Base Branch; Unattended Permissions; Session Continuity; Missed Schedule Policy |
| `src/features/agents/AutomationsEditor.tsx` | 1 | Run filter |
| `src/features/agents/AutomationsSettingsPage.tsx` | 2 | Prevent system idle sleep while schedules are active; Default missed schedule policy |
| `src/features/agents/CompareModelsPopup.tsx` | 4 | Effort Level; Approval mode; Judge agent; Judge model |
| `src/features/agents/ConfigPickers.tsx` | 2 | :426; :697 |
| `src/features/agents/HermesProfilePicker.tsx` | 1 | Hermes profile |
| `src/features/agents/HomeEditor.tsx` | 3 | :520; Project; Isolation |
| `src/features/agents/ImportSessionsDialog.tsx` | 1 | Sort sessions |
| `src/features/agents/InstallSkillDialog.tsx` | 1 | Install location |
| `src/features/agents/McpRegistryBrowse.tsx` | 5 | MCP registry source; Install target scope; :786; :803; :904 |
| `src/features/agents/McpServersPage.tsx` | 3 | Filter MCP servers; Scope; Type |
| `src/features/agents/MemoryPage.tsx` | 4 | :250; Filter by source; Scope; Format |
| `src/features/agents/MemoryPicker.tsx` | 1 | Session auto-memory mode |
| `src/features/agents/ModelService.tsx` | 2 | Provider; :102 |
| `src/features/agents/ModelServicesPage.tsx` | 3 | Preset; Protocol; :573 |
| `src/features/agents/ParallelComparisonEditor.tsx` | 2 | Judge agent; Judge model |
| `src/features/agents/ProviderPicker.tsx` | 1 | Agent |
| `src/features/agents/SessionUsageInspector.tsx` | 1 | Observability scope |
| `src/features/agents/SkillsPage.tsx` | 2 | Filter by source; :373 |
| `src/features/agents/SwarmGraph.tsx` | 2 | Playback speed; Replay pacing |
| `src/features/agents/SwarmPanel.tsx` | 2 | Filter by sender; Filter by recipient |
| `src/features/agents/SwarmToggle.tsx` | 1 | Swarm |
| `src/features/agents/WorkspaceObservabilityEditor.tsx` | 2 | Time range; Task kind |
| `src/features/agents/inlineAsk/InlineAsk.tsx` | 1 | :98 |
| `src/features/agents/session/ChangesTab.tsx` | 5 | Changes to show; Diff comparison mode; Left attempt; Right attempt; Attempt |
| `src/features/agents/session/SessionComposer.tsx` | 2 | Session recovery window; :1099 |
| `src/features/agents/session/TagTicketPickers.tsx` | 1 | Tag |
| `src/features/agents/sessions/SessionsPopup.tsx` | 3 | Where it runs; Group sessions by; Show sessions tagged |
| `src/features/agents/sessions/TicketPicker.tsx` | 1 | Ticket |
| `src/features/analysis/AnalysisDialogs.tsx` | 2 | Inspection profile; Language |
| `src/features/analysis/dialogs.tsx` | 1 | Custom scope |
| `src/features/android-preview/AndroidPreviewPane.tsx` | 6 | Compose preview function; Preview device; Screen density; Font scale; Preview locale; Preview theme |
| `src/features/android-preview/AnimationPanel.tsx` | 1 | Playback speed |
| `src/features/android-preview/ImageVectorPreviewPane.tsx` | 2 | Preview background; Icon size |
| `src/features/app/TemplatePane.tsx` | 2 | :645; :669 |
| `src/features/azure-devops/cards/ReviewSendCard.tsx` | 1 | Vote |
| `src/features/build-tools/DependencyAnalyzer.tsx` | 3 | Module; Configuration; Scope |
| `src/features/build-tools/ExecutePopup.tsx` | 1 | Project to run in |
| `src/features/code-insight/FindUsagesDialog.tsx` | 1 | Scope |
| `src/features/code-insight/HierarchyView.tsx` | 1 | :255 |
| `src/features/code-insight/UsageAccessFilter.tsx` | 1 | Scope |
| `src/features/database/ChartView.tsx` | 4 | X axis; Y axis; Aggregation; Chart type |
| `src/features/database/DataDialogs.tsx` | 1 | Separator |
| `src/features/database/DataView.tsx` | 1 | Data extractor |
| `src/features/database/DatabaseOutput.tsx` | 1 | SQL client |
| `src/features/database/DumpDialogs.tsx` | 6 | Path to executable; Database; Format; Statements; Content; Content |
| `src/features/database/ExportDialog.tsx` | 1 | Extractor |
| `src/features/database/JdbcDriverProfiles.tsx` | 2 | Data source type; JDBC driver profiles |
| `src/features/database/ObjectDialogs.tsx` | 10 | :481; :1587; :1644; :1656; :1724; :1774; :1807; :1828; :1842; :1855 |
| `src/features/database/ResultsView.tsx` | 1 | Page size |
| `src/features/database/SchemaCompareDialog.tsx` | 2 | :81; :88 |
| `src/features/database/SourceDialog.tsx` | 11 | Data source type; :1130; Catalog type; SQL Server authentication; Snowflake authentication; Transaction control; SSH configuration; SSH authentication type; Connection method; SSL mode; Color |
| `src/features/database/SqlDialectsPage.tsx` | 3 | :56; Type; SQL Dialect |
| `src/features/database/SqlScopesPage.tsx` | 2 | Project data source; Data source |
| `src/features/database/TableEditor.tsx` | 1 | Page size |
| `src/features/database/WorkspaceEditor.tsx` | 1 | :796 |
| `src/features/database/console.tsx` | 7 | Transaction mode; Row limit; Data source; Schema; Database and schema; Warehouse; Role |
| `src/features/debugger/heap/editor/HeapHeader.tsx` | 1 | Compare with… |
| `src/features/debugger/ui/DebugToolWindow.tsx` | 2 | Processes; Thread |
| `src/features/debugger/ui/FlutterPropertyEditor.tsx` | 1 | :102 |
| `src/features/deployment/RemoteHostView.tsx` | 1 | Deployment server |
| `src/features/dotnet/EfDialog.tsx` | 4 | Startup project; DbContext; Target framework; Build configuration |
| `src/features/dotnet/PublishDialog.tsx` | 4 | Publish profile; Configuration; Target framework; Target runtime |
| `src/features/factory/azure/incident/IncidentPage.tsx` | 6 | Who leads; :791; Who does it; Environment it holds; Environment; Severity |
| `src/features/factory/azure/local/LocalPage.tsx` | 3 | App whose settings are compared; Local settings file; Local app |
| `src/features/factory/azure/ops/RuleDetail.tsx` | 1 | Environment |
| `src/features/factory/azure/pages/AlertsPage.tsx` | 1 | How long a silence lasts |
| `src/features/factory/azure/pages/PipelinesPage.tsx` | 1 | Branch |
| `src/features/factory/azure/pages/SettingsPage.tsx` | 3 | Subscription; :481; :503 |
| `src/features/factory/azure/resources/LogStream.tsx` | 2 | Revision; Replica |
| `src/features/factory/azure/resources/postgres.tsx` | 1 | Workspace |
| `src/features/factory/azure/resources/registry.tsx` | 1 | Repository |
| `src/features/factory/azure/system/MakeAlert.tsx` | 4 | Role; Watch; Window; Severity |
| `src/features/factory/azure/system/QueryPanel.tsx` | 2 | Saved queries; Window |
| `src/features/factory/board/NewTask.tsx` | 2 | Size; Priority |
| `src/features/factory/board/Plan.tsx` | 2 | Size; Priority |
| `src/features/factory/design/Versions.tsx` | 1 | Compare with |
| `src/features/factory/design/WorkDesign.tsx` | 1 | Screen shown |
| `src/features/factory/manage/EditDialog.tsx` | 2 | :177; :290 |
| `src/features/factory/manage/LimitsTable.tsx` | 1 | :52 |
| `src/features/factory/manage/Memory.tsx` | 4 | Task; Person; Time; Version |
| `src/features/factory/manage/ModelField.tsx` | 1 | :94 |
| `src/features/factory/manage/Retro.tsx` | 1 | Retrospective |
| `src/features/factory/manage/Skills.tsx` | 1 | :148 |
| `src/features/factory/manage/Sources.tsx` | 1 | Add a source |
| `src/features/factory/manage/TeamPage.tsx` | 3 | :122; :160; Finished work |
| `src/features/factory/manage/WhereTheyWork.tsx` | 1 | :51 |
| `src/features/factory/manage/teamFields.tsx` | 2 | :182; Review date |
| `src/features/factory/setup/NewFactory.tsx` | 2 | Kind; Kind |
| `src/features/factory/task/ChangesPage.tsx` | 1 | Compare with |
| `src/features/factory/task/FlowsPage.tsx` | 2 | Flow; Environment |
| `src/features/factory/task/LinksPage.tsx` | 2 | Kind of link; Task |
| `src/features/factory/task/brief/Brief.tsx` | 1 | How it lands |
| `src/features/game/PlayView.tsx` | 1 | Speed |
| `src/features/github/create/DirectionSelector.tsx` | 1 | Head repository |
| `src/features/github/diff/GithubSettingsPage.tsx` | 1 | GitHub account |
| `src/features/github/toolwindow/GithubConnectionGate.tsx` | 3 | GitHub account; GitHub account; Repository |
| `src/features/graphql/editor.tsx` | 1 | GraphQL endpoint |
| `src/features/http-client/api/ui/ChecksEditor.tsx` | 1 | Comparison |
| `src/features/http-client/api/ui/FieldRow.tsx` | 1 | :44 |
| `src/features/http-client/api/ui/Parts.tsx` | 1 | Signed in as |
| `src/features/http-client/api/ui/ProfilesDialog.tsx` | 2 | Sign-in request; Refresh request |
| `src/features/http-client/api/ui/SendState.tsx` | 1 | :112 |
| `src/features/http-client/api/ui/SetupEditor.tsx` | 1 | API |
| `src/features/http-client/api/ui/StepCard.tsx` | 1 | Method |
| `src/features/http-client/editor.tsx` | 2 | Environment file; Environment |
| `src/features/javadoc/JavadocDialog.tsx` | 2 | Module; Visibility level |
| `src/features/logcat/LogcatView.tsx` | 2 | :219; :227 |
| `src/features/notebook/NotebookEditor.tsx` | 2 | Notebook Python interpreter; Cell type |
| `src/features/plugins/PluginsPage.tsx` | 2 | Executable scope; Category |
| `src/features/plugins/Reviews.tsx` | 2 | Sort reviews; Reason |
| `src/features/plugins/settings.tsx` | 1 | :272 |
| `src/features/plugins/views/PluginView.tsx` | 1 | :458 |
| `src/features/profiler/ProfilerView.tsx` | 1 | Thread |
| `src/features/project-tree/AddLibraryDialog.tsx` | 1 | Library scope |
| `src/features/python-packages/PackagesView.tsx` | 1 | Version |
| `src/features/remote-dev/RemotePane.tsx` | 4 | WSL distribution; Paired P2P host; SSH configuration; Dev container configuration |
| `src/features/run/BeforeLaunchTasks.tsx` | 1 | :75 |
| `src/features/run/ConfigForm.tsx` | 4 | Run on; Debug adapter; Build; :921 |
| `src/features/run/OpensInSetting.tsx` | 1 | After launch, open the URL in |
| `src/features/run/TomcatSettings.tsx` | 3 | Application server; On 'Update' action; On frame deactivation |
| `src/features/search/everywhere/SearchEverywhere.tsx` | 1 | Search scope |
| `src/features/search/find/FindInFiles.tsx` | 2 | Module; Named scope |
| `src/features/services/dialogs.tsx` | 1 | Connection type |
| `src/features/settings/components/DockerConnectionSelect.tsx` | 1 | :47 |
| `src/features/settings/components/Form.tsx` | 1 | :607 |
| `src/features/settings/components/SshConfigSelect.tsx` | 1 | :43 |
| `src/features/settings/keymap/KeymapPage.tsx` | 1 | Keymap |
| `src/features/settings/languages/AddInterpreterDialog.tsx` | 4 | WSL distribution; Hatch environment; :448; Interpreter |
| `src/features/settings/languages/DotnetPage.tsx` | 1 | SDK version |
| `src/features/settings/languages/DownloadJdkDialog.tsx` | 2 | Version; Vendor |
| `src/features/settings/languages/FormatterPage.tsx` | 1 | Formatting provider |
| `src/features/settings/languages/LanguagePages.tsx` | 12 | Run in target; Preferred runtime; Package manager; PHP language level; Reformat with; External tool; Java language level; Build and run using; Distribution; Run tests using; tsserver memory limit; tsserver log |
| `src/features/settings/languages/MarkdownPage.tsx` | 5 | Default view mode; Preview layout; Soft line breaks; MDX component execution; Run commands from |
| `src/features/settings/languages/ProjectStructurePage.tsx` | 6 | Project language level; Module language level; Library scope; Facet framework; Deployment descriptor version; Artifact type |
| `src/features/settings/languages/components.tsx` | 1 | :153 |
| `src/features/settings/pages/DeploymentBody.tsx` | 1 | Type |
| `src/features/settings/pages/GitSigningRow.tsx` | 3 | :236; :261; :299 |
| `src/features/settings/pages/IconThemeSettings.tsx` | 1 | :108 |
| `src/features/settings/pages/ReadAloudVoice.tsx` | 1 | Read Aloud voice |
| `src/features/settings/pages/RunTargetsBody.tsx` | 4 | Service; WSL distribution; Default run target; Type |
| `src/features/settings/pages/ScopesBody.tsx` | 1 | Scope |
| `src/features/settings/pages/SshBody.tsx` | 1 | Authentication type |
| `src/features/settings/pages/behavior.tsx` | 13 | Theme; Preferred light theme; Preferred dark theme; Editor color scheme; File icon theme; Zoom; Zoom; Main menu; Bottom panel; Fill; Anchor; Apply to; :1414 |
| `src/features/settings/pages/cmake.tsx` | 1 | :363 |
| `src/features/settings/pages/editor/ColorSchemeBody.tsx` | 2 | Effect; Scheme |
| `src/features/settings/pages/editor/HoverCardSettings.tsx` | 1 | Text size |
| `src/features/settings/pages/editor/InspectionsBody.tsx` | 4 | Inspection profile; Severity filter; Group filter; Severity |
| `src/features/settings/pages/editor/codeStyle.tsx` | 7 | Semicolons; Quotes; Import paths; Import path ending; Keywords; Identifiers; Formatting profile |
| `src/features/settings/pages/editor/codeStyleScheme.tsx` | 1 | Scheme |
| `src/features/settings/pages/editor/font.tsx` | 1 | :122 |
| `src/features/settings/pages/editor/general.tsx` | 1 | Close button position |
| `src/features/settings/pages/editor/kit.tsx` | 2 | :192; :237 |
| `src/features/settings/pages/editor/pluginFormatters.tsx` | 1 | :39 |
| `src/features/settings/pages/editor/spelling.tsx` | 1 | Default dictionary |
| `src/features/settings/pages/remoteDevelopment.tsx` | 3 | Duration unit; Stop backend when idle; :271 |
| `src/features/settings/pages/toolchains.tsx` | 1 | :199 |
| `src/features/settings/pages/tools.tsx` | 1 | Cursor shape |
| `src/features/settings/pages/vcs.tsx` | 5 | :323; :339; Agent; Model; Effort |
| `src/features/templates/settings/FileTemplatesPage.tsx` | 2 | Scheme; File name style |
| `src/features/todo/TodoSettingsPage.tsx` | 1 | :170 |
| `src/features/todo/TodoView.tsx` | 2 | Changelist; Scope |
| `src/features/vcs/CommitDialog.tsx` | 1 | Changelist |
| `src/features/vcs/CommitOptions.tsx` | 1 | Test run configuration |
| `src/features/vcs/DirectoryCompare.tsx` | 1 | Compare by |
| `src/features/vcs/ImageDiff.tsx` | 1 | Compare revisions |
| `src/features/vcs/NewWorktreeDialog.tsx` | 1 | Check out |
| `src/features/vcs/PushTagOptions.tsx` | 1 | Tags to push |
| `src/features/vcs/RebasePlanDialog.tsx` | 2 | :360; :429 |
| `src/features/vcs/RepoPicker.tsx` | 1 | Repository |
| `src/features/vcs/StashesPanel.tsx` | 1 | Repository |
| `src/features/vcs/dialogs.tsx` | 1 | :291 |
| `src/features/vcs/gitMenuDialogs.tsx` | 2 | :165; Remote |
| `src/features/vcs/operations.tsx` | 1 | Reset type |
| `src/features/vcs/patches.tsx` | 2 | :465; Patch target |
| `src/features/vcs/perforce.tsx` | 2 | :176; Operation |
| `src/features/vcs/remoteUi.tsx` | 1 | :1185 |
| `src/features/vcs/svnBrowser.tsx` | 1 | Depth |
| `src/features/vcs/svnCheckout.tsx` | 1 | Depth |
| `src/features/vcs/svnIncoming.tsx` | 2 | Filter by; Group by |
| `src/features/vcs/svnPanels.tsx` | 3 | Known Branches; Known Branches; Depth |
| `src/features/vcs/svnWcOps.tsx` | 2 | :408; Property preset |
| `src/features/vim/VimSettingsPage.tsx` | 1 | :146 |
| `src/features/welcome/CustomizePage.tsx` | 3 | Color theme; IDE font size; Keymap |
| `src/workbench/modelServices.tsx` | 1 | Model |

### 2.7 Notifications, confirms and prompts

| Popup | Opens | Kind | Built on | Where | Inside | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Balloon | 97 notify calls, backend events, plugins | balloon | Balloons | `src/workbench/Notifications.tsx:153` | icon, title, body, actions, "Don't Show Again", × | 360, max 3 |
| News in the status bar | A notification when a status bar exists | other | own (inline) | `src/workbench/StatusNews.tsx:263` | icon and one line; click opens Notifications | does not float |
| Toast | Phone and windows without a workbench | balloon | Toast | `src/ui/Feedback.tsx:112` | icon, text, action | 360 |
| Confirm | 99 confirm calls | confirm | Dialog (alert) | `src/workbench/messages.tsx:117` | icon, title, message, buttons | 460 or content |
| Confirm with a checkbox | 9 confirmChecked calls | confirm | Dialog (alert) | `src/workbench/messages.tsx:100` | and "Don't ask again" or a choice | 460 |
| Error message | 33 showError calls | confirm | Dialog (alert) | `src/workbench/messages.tsx:122` | error icon, title, text, OK | content |
| Prompt for one text | 36 promptInput calls | confirm | Dialog | `src/workbench/inputDialogs.tsx:240` | label, field, error; Cancel, OK | 420 |
| Confirm (version control) | 33 confirmDialog calls | confirm | Dialog | `src/features/vcs/dialogs.tsx:340` | own copy of Confirm | content |
| Prompt (version control) | promptText calls | confirm | Dialog | `src/features/vcs/dialogs.tsx:214` | own copy of the prompt, checks the branch name | 420 or 520 |
| Prompt (services) | promptText calls | confirm | Dialog | `src/features/services/dialogs.tsx:77` | own copy of the prompt | 420 |
| Confirm and prompt (GitHub) | Actions on a pull request | confirm | Dialog | `src/features/github/ui/dialogs.tsx:102` | own copies | 360, 540 |
| MCP client wants to run | A client calls a guarded tool | confirm | Dialog | `src/features/mcp/ConfirmDialog.tsx:15` | the command; Deny, Allow | 480 |
| Open File Request | A page asks to open a file | confirm | Dialog | `src/features/web/FileApiConfirmDialog.tsx:19` | path; Cancel, Open | 480 |

### 2.8 What registers in the overlays extension point

103 calls of `registerOverlay`, 98 ids. Most hold dialogs; those that hold popups are in the tables above.

| Id | Registered at |
| --- | --- |
| `editor.gotoLine` | `src/editor/core/index.ts:142` |
| `editor.pasteHistory` | `src/editor/core/index.ts:143` |
| `editor.navigationBar` | `src/editor/core/index.ts:144` |
| `editor-lsp.popups` | `src/editor/lsp/index.ts:210`, `src/editor/lsp/index.ts:249` |
| `editor-lsp.hierarchyDialog` | `src/editor/lsp/index.ts:250` |
| `editor-lsp.changeSignatureDialog` | `src/editor/lsp/index.ts:251` |
| `editor-lsp.extractInterfaceDialog` | `src/editor/lsp/index.ts:252` |
| `editor-lsp.pythonMoveDialog` | `src/editor/lsp/index.ts:253` |
| `editor-lsp.memberChooser` | `src/editor/lsp/index.ts:254` |
| `PYTHON_CREATE_TEST_DIALOG_ID` | `src/editor/lsp/index.ts:255` |
| `editor-lsp.goTypeFromJson` | `src/editor/lsp/index.ts:256` |
| `agents.importSessions` | `src/features/agents/index.ts:372` |
| `agents.automationDialog` | `src/features/agents/index.ts:379` |
| `agents.sessions` | `src/features/agents/index.ts:575` |
| `agents.inlineAsk` | `src/features/agents/inlineAsk/index.ts:75` |
| `analysis.dialogs` | `src/features/analysis/index.ts:38` |
| `app.about` | `src/features/app/index.ts:42` |
| `app.keymapReference` | `src/features/app/index.ts:43` |
| `app.invalidateCaches` | `src/features/app/index.ts:44` |
| `app.newProject` | `src/features/app/index.ts:45` |
| `app.newModule` | `src/features/app/index.ts:46` |
| `app.termination` | `src/features/app/index.ts:57` |
| `app.workspace` | `src/features/app/index.ts:78` |
| `browser.siteData` | `src/features/browser/index.ts:420` |
| `spring.editStarters` | `src/features/build-tools/index.ts:320` |
| `build-tools.execute` | `src/features/build-tools/index.ts:324` |
| `checkRegExp` | `src/features/check-regexp/index.ts:31` |
| `code-insight.usagesPopup` | `src/features/code-insight/index.ts:157` |
| `code-insight.findUsagesSettings` | `src/features/code-insight/index.ts:158` |
| `coverage.manageReports` | `src/features/coverage/index.ts:36` |
| `coverage.generateReport` | `src/features/coverage/index.ts:37` |
| `database.dialogs` | `src/features/database/index.ts:338` |
| `debugger` | `src/features/debugger/index.ts:134` |
| `deployment.dialogs` | `src/features/deployment/index.ts:106` |
| `dotnet.publish` | `src/features/dotnet/index.ts:434` |
| `dotnet.ef` | `src/features/dotnet/index.ts:438` |
| `file.exportToHtml` | `src/features/export-html/index.ts:10` |
| `factory.azure.confirm` | `src/features/factory/azure/activate.ts:59` |
| `factory.quit` | `src/features/factory/board/activate.ts:352` |
| `MANAGE_TAB` | `src/features/factory/manage/activate.ts:176` |
| `factory.setup.new` | `src/features/factory/setup/activate.ts:59` |
| `github.dialogs` | `src/features/github/index.ts:392` |
| `graphql.environment` | `src/features/graphql/index.ts:46` |
| `http.profiles` | `src/features/http-client/api/activate.ts:199` |
| `http.moveRequests` | `src/features/http-client/index.ts:229` |
| `java.javadoc` | `src/features/javadoc/index.ts:38` |
| `macros.dialogs` | `src/features/macros/index.ts:187` |
| `mcp.confirm` | `src/features/mcp/index.ts:12` |
| `pair.id` | `src/features/mobile-pairing/index.ts:20` |
| `notebook.jupyterServer` | `src/features/notebook/index.ts:83` |
| `perf.overlay` | `src/features/perf/index.ts:13` |
| `plugins.consent` | `src/features/plugins/index.ts:56`, `src/features/plugins/settingsPages.ts:173` |
| `plugins.intellijThemes` | `src/features/plugins/index.ts:57`, `src/features/plugins/settingsPages.ts:174` |
| `plugin.${pluginId}.dialog.${decl.id}` | `src/features/plugins/views/dialog.tsx:140` |
| `plugin.${pluginId}.${decl.id}` | `src/features/plugins/views/overlay.tsx:106` |
| `project.fileRefactor` | `src/features/project-tree/index.ts:410` |
| `project.addLibrary` | `src/features/project-tree/index.ts:411` |
| `project.fileNesting` | `src/features/project-tree/index.ts:412` |
| `project.refactoringPreview` | `src/features/project-tree/index.ts:413` |
| `project.newPopup` | `src/features/project-tree/index.ts:414` |
| `project.repositories` | `src/features/project-tree/index.ts:415` |
| `lightEdit.trustDialog` | `src/features/project-trust/fileTrust.tsx:129` |
| `project.trustDialog` | `src/features/project-trust/index.tsx:354` |
| `remote.devcontainerLimits` | `src/features/remote-dev/index.ts:210` |
| `run.chooser` | `src/features/run/index.ts:907` |
| `run.editConfigs` | `src/features/run/index.ts:908` |
| `run.dialogs` | `src/features/run/index.ts:912` |
| `run.serviceImport` | `src/features/run/index.ts:913`, `src/features/run/index.ts:914` |
| `run.stackTraceDialog` | `src/features/run/stackTrace.tsx:249` |
| `runAnything.popup` | `src/features/run-anything/index.ts:12` |
| `scratch.chooser` | `src/features/scratch/index.ts:102` |
| `search.everywhere` | `src/features/search/index.ts:217` |
| `search.recent` | `src/features/search/index.ts:225` |
| `search.findInFiles` | `src/features/search/index.ts:231` |
| `search.scopes` | `src/features/search/index.ts:237` |
| `search.fileStructure` | `src/features/search/index.ts:238` |
| `search.bookmarks` | `src/features/search/index.ts:246` |
| `services.dialogs` | `src/features/services/index.ts:116` |
| `settings.overrideFileType` | `src/features/settings/fileTypesRuntime.ts:172` |
| `settings.dialog` | `src/features/settings/index.ts:92` |
| `settings.projectStructure` | `src/features/settings/index.ts:93` |
| `settings.presentationAssistant` | `src/features/settings/index.ts:94` |
| `settings.assignShortcut` | `src/features/settings/index.ts:96` |
| `ssh.askpass` | `src/features/ssh/askpassPrompts.ts:9` |
| `templates.chooser` | `src/features/templates/index.ts:231` |
| `templates.newFile` | `src/features/templates/index.ts:232` |
| `templates.newResourceBundle` | `src/features/templates/index.ts:233` |
| `templates.saveFileAsTemplate` | `src/features/templates/index.ts:234` |
| `templates.emmetAbbreviation` | `src/features/templates/index.ts:235` |
| `vcs.branches` | `src/features/vcs/index.ts:251` |
| `vcs.syncCommits` | `src/features/vcs/index.ts:252` |
| `vcs.dialogs` | `src/features/vcs/index.ts:534`, `src/newProjectWindowBoot.ts:43` |
| `vim.actionList` | `src/features/vim/index.ts:71` |
| `web.fileApiConfirm` | `src/features/web/index.ts:143` |
| `welcome.recentProjects` | `src/features/welcome/index.ts:27` |
| `workbench.customizeToolbar` | `src/workbench/activate.ts:146` |
| `workbench.backgroundTasks` | `src/workbench/activate.ts:147` |
| `workbench.projectColor` | `src/workbench/activate.ts:148` |

### 2.9 Designs that already exist for popups

"Built" means the code holds the parts the design shows. The look was not compared pixel by pixel. "Not found" means a search for its words and parts gave nothing.

| Design | Shows | State |
| --- | --- | --- |
| `design/symbol-hover-card/project/Main.dc.html` | Rich hover card on a symbol | Built, in a later form: `src/editor/lsp/HoverCard.tsx:551` |
| `design/symbol-hover-card/project/Command.dc.html` | Hover that turns into a filterable action list | Not found |
| `design/symbol-hover-card/project/Peek.dc.html` | References opened between the lines | Not found; Show Usages is a popup (`src/features/code-insight/UsagesPopup.tsx:565`) |
| `design/symbol-hover-card/project/Lens.dc.html` | Facts above the line, no popup | Partly: code lenses exist (`src/editor/core/cm/codeLens.ts`), not this content |
| `design/symbol-hover-card/project/Inspector.dc.html` | Docked inspector that follows the caret | Not found |
| `design/symbol-hover-card-scenarios` | One card for types, errors, values, settings | Built for symbols and errors, with "Full names" (`src/editor/lsp/HoverCard.tsx`) and its settings (`src/features/settings/pages/editor/HoverCardSettings.tsx`) |
| `design/symbol-hover-card-scenarios/project/MasterAgent.dc.html` | Hover on a line the agent changed, with Revert | Partly: a gutter mark says "Changed by" in a native tooltip (`src/features/agents/follow/editor.ts:300`); no card, no Revert This Change |
| `design/session-switcher/project/Switcher.dc.html` | Switch Session | Built: `src/features/agents/sessions/SessionsPopup.tsx:587`, `SessionWidget.tsx:125` |
| `design/session-switcher/project/Resume.dc.html` | Resume after the worktree is gone | Resume in built (`ResumeActions.tsx:134`, `resumeOptions.ts:49`); the "Commit and Remove" confirm not found |
| `design/recent-sessions` | Sessions window, mode chip | Built: `SessionsPopup.tsx:587`, `ConfigPickers.tsx:1173`; the notify boards were not compared |
| `design/chat-request-dock` | Requests docked in the chat | Built as a docked card: `src/workbench/ChatCard.tsx:190` |
| `design/top-and-bottom-bars/project/Popups.dc.html` | Four popups: This file, This page, In the background, This host | This file built (`src/editor/core/view/StatusItems.tsx:920`). In the background built (`src/workbench/StatusBar.tsx:532`). This page not found: its facts are still separate items (`src/features/browser/StatusItems.tsx:62`, `:99`) and a menu (`src/features/browser/TabRow.tsx:458`). This host split in two: a menu (`src/features/remote-dev/RemoteStatus.tsx:144`) and a resources popup (`RemoteResources.tsx:226`) |
| `design/run-toolbar` | Run control and its chooser | Built: `src/features/run/ConfigChooser.tsx:629`, `src/workbench/PlaceItem.tsx:205` |
| `design/browser-and-reading/project/ContextMenu.dc.html`, `ContextMenuVariants.dc.html` | Ask box at the top of context menus | Built: `src/features/agents/askBox/index.ts:77` |
| `design/browser-and-reading/project/ReadingSettings.dc.html` | Reading settings | Built: `src/features/viewers/markdown/ReadingPopover.tsx:183` |
| `design/browser-and-reading/project/CommentTriggers.dc.html` | Comment button, mode, thread card | Built: `src/features/comments/` |
| `design/browser-tabs/project/TakeOverRequest.dc.html` | The agent asks for your tab | Built in the chat: `src/features/browser/agentTools.ts:542` |
| `design/agent-workbench/project/EditorAsk.dc.html` | Ask from the code | Built: `src/features/agents/inlineAsk/InlineAsk.tsx:64` |
| `design/agent-workbench/project/Switch.dc.html` | Switch Work Item | Only its list logic (`src/features/agents/workItems.ts:199`); no popup with that name found |
| `design/agent-workbench/project/NewTask.dc.html` | New Task launcher over the editor | Built as a page, not a popup: `src/features/agents/HomeEditor.tsx` |
| Other folders (`api-testing`, `claude-live-session`, `follow-and-handover`, `game-factory-first-idea`, `game-studio`, `renew-driven-by-claude`, `software-factory`, `work-board`, `azure-view`) | Pages, with popups drawn inside them | Popups inside these pages were not compared one by one |

### 2.10 Every folder of `src/features/`

| Folder | Rows in part 2 | Menu groups it adds elsewhere | Selects | Dialogs | Hints and balloons |
| --- | --- | --- | --- | --- | --- |
| account | none |  |  |  |  |
| agents | 53 | 4 | 78 | 17 | 8 |
| analysis | 2 |  | 3 | 7 | 2 |
| android-preview | none |  | 9 |  | 3 |
| app | 1 | 1 | 2 | 8 | 1 |
| aspnet | none |  |  |  |  |
| azure-devops | 3 |  | 1 |  |  |
| browser | 9 |  |  | 1 |  |
| build | 1 | 2 |  |  |  |
| build-tools | 6 | 4 | 4 | 1 | 3 |
| check-regexp | 1 |  |  |  |  |
| code-insight | 7 | 1 | 3 | 1 | 1 |
| color-preview | 1 |  |  |  | 1 |
| comments | 4 | 1 |  |  | 1 |
| coverage | none |  |  | 2 |  |
| cron | none |  |  |  |  |
| css-ruleset | none |  |  |  |  |
| css-shorthand | none |  |  |  |  |
| cucumber | none |  |  |  |  |
| database | 25 | 1 | 54 | 28 | 4 |
| debugger | 19 | 3 | 4 | 11 | 7 |
| dependencies | none |  |  |  | 1 |
| deployment | 2 | 1 | 1 | 2 |  |
| django | none |  |  |  |  |
| dotnet | 1 | 2 | 8 | 2 |  |
| editorconfig | none |  |  |  |  |
| export-html | none | 1 |  | 2 |  |
| factory | 64 |  | 56 | 26 |  |
| game | 2 |  | 1 |  |  |
| github | 26 | 1 | 5 | 6 | 7 |
| github-expressions | none |  |  |  |  |
| github-workflows | none |  |  |  |  |
| gitlab-ci | none |  |  |  |  |
| go-playground | none | 1 |  |  | 3 |
| graphql | none |  | 1 | 1 |  |
| http-client | 18 | 4 | 10 | 3 |  |
| javadoc | none |  | 2 | 1 | 4 |
| jinja | none |  |  |  |  |
| jira | none |  |  | 1 |  |
| jni | none |  |  |  |  |
| jshell | none |  |  |  | 2 |
| libraries | none |  |  |  |  |
| logcat | 1 |  | 2 |  |  |
| lsp-messages | none |  |  |  |  |
| macros | none |  |  | 1 |  |
| makefile | none |  |  |  |  |
| mcp | 1 |  |  | 1 |  |
| mobile-pairing | none | 1 |  | 1 |  |
| notebook | 1 | 1 | 2 | 2 |  |
| perf | 2 |  |  |  |  |
| plots | none |  |  |  |  |
| plugins | 14 | 10 | 6 | 5 | 5 |
| profiler | 1 | 1 | 1 |  |  |
| project-tree | 10 | 2 | 1 | 6 |  |
| project-trust | none |  |  | 2 |  |
| pytest | none |  |  |  |  |
| python-console | none | 1 |  |  |  |
| python-packages | 2 |  | 1 | 1 |  |
| rails | none |  |  |  |  |
| remote-dev | 3 |  | 4 | 2 | 4 |
| run | 34 | 16 | 9 | 12 | 6 |
| run-anything | 1 |  |  |  |  |
| scratch | 1 | 1 |  |  |  |
| search | 20 | 3 | 3 | 10 |  |
| services | 6 |  | 1 | 5 |  |
| settings | 29 | 1 | 93 | 15 |  |
| ssh | none |  |  | 2 |  |
| templates | 4 | 5 | 2 | 5 | 1 |
| terminal | 7 | 1 |  |  |  |
| thymeleaf | none |  |  |  |  |
| todo | 2 |  | 3 | 1 |  |
| tools | 1 |  |  | 1 |  |
| unity | 2 |  |  |  |  |
| vcs | 78 | 5 | 28 | 63 | 39 |
| viewers | 7 | 1 |  | 1 | 1 |
| vim | 3 |  | 1 | 1 |  |
| web | 1 | 2 |  | 1 |  |
| welcome | 8 |  | 3 | 1 |  |
| whats-new | none |  |  |  |  |
| workflow-cards | none |  |  |  |  |
| xml-actions | none |  |  |  |  |
| xml-java | none |  |  |  | 1 |

## 3. Every context menu and drop-down menu, in full

Items in the order of the code. Each inner bullet is one group; groups are divided by a line in the menu.

- `a.b` after a label is its action. [⌘C] is its default shortcut; "fixed text" means the keys are typed into the code.
- `▸ { }` is a submenu, `✓` a row that can be checked, `!danger` a red row, `#` a heading.
- `{if x: A else B}` shows A only when x is true. `A / B` is one row with two names. `each x → y` is one row per x. A cut condition ends in "…".
- `→name` is a shared builder, listed in 3.3. `‹x›` is filled in at run time. `*` marks a label made from the action id, because the title is set elsewhere.

### 3.1 Menus by place

#### In code

- **M001 Highlighting Level** (Action Highlighting Level; `src/editor/core/actions.ts:1213`): each HIGHLIGHTING_LEVEL_ITEMS → item.label ✓
- **M002 Code lens menu** (Right-click a lens above a line; `src/editor/core/cm/codeLens.ts:149`)
  - {if kind === "usages": Hide Usages else {if kind === "author": Hide Code Author else {if kind === "inheritors": Hide Inheritors else }}} ; Hide Code Vision
  - Code Vision Settings… (from codeVisionMenuItems, src/editor/core/codeVision.ts:48)
- **M003 Editor context menu, with ask box** (Right-click in code (agents on); `src/editor/core/contextMenus.ts:277`)
  - Show Context Actions `code.showIntentions` [⌥↩] ; →menuGroupItems ; {if renderedDocItems.length: ——— ; {if renderedDoc: →menuGroupItems else }} ; {if hoverItems.length: ——— ; each hoverActionsAt(slot.model.doc,… → action.label}
  - {if hasSel: Cut [⌘X] ; Copy [⌘C]} ; Paste [⌘V] ; Copy / Paste Special ▸ { Copy Path/Reference… `editor.copyPathReference` [⌘⇧C] ; Copy Path with Line Number `editor.copyPathWithLineNumber` ; Copy Absolute Path with Line Number `editor.copyAbsolutePathWithLineNumber` ; Copy Reference `editor.copyReference` [⌘⌥⇧C] ; {if isJsonLanguage(slot.model.getMeta().language): Copy JSON Pointer `editor.copyJsonPointer`} ; {if slot.model.virtual || isVirtualUri(slot.model.path…: else Copy Agent Reference `agents.copyAgentReference`} ; {if !hasSel: else {if editorPrefs().general.richTextCopy: Copy as Plain Text `code.copyAsPlainText` else {if view.state.selection.ranges.length === 1: Copy as Rich Text `code.copyAsRichText`}}} ; Paste as Plain Text `code.pasteAsPlainText` [⌘⌥⇧V] ; Paste from History… `code.pasteFromHistory` [⌘⇧V] ; {if copyPasteSpecialItems.length: ——— ; →menuGroupItems} } ; Column Selection Mode `editor.toggleColumnSelection` [⌘⇧8]
  - {if hasSel && useProject.getState().project: Find in Files… `find.inPath` [⌘⇧F]} ; Find Usages `find.usages` [⌥F7] ; Go To ▸ { Declaration or Usages `navigate.declaration` [⌘B] ; Implementation(s) `navigate.implementation` [⌘⌥B or ⌘⌥Button1] ; Type Declaration `navigate.typeDeclaration` [⌘⇧B or ⌃⇧B] ; {if /^(java|type)script(react)?$/.test(slot.model.getM…: Source Definition `navigate.sourceDefinition`} ; Super Method `navigate.superMethod` [⌘U] ; Related Symbol… `navigate.relatedSymbol` [⌃⌘Up] ; Test `navigate.gotoTest` [⌘⇧T] ; ——— ; Call Hierarchy `navigate.callHierarchy` [⌃⌥H] ; Type Hierarchy `navigate.typeHierarchy` [⌃H] ; Method Hierarchy `navigate.methodHierarchy` [⌘⇧H] }
  - Folding ▸ { Expand `code.unfold` [⌘=] ; Collapse `code.fold` [⌘-] ; Expand All `code.unfoldAll` [⌘⇧=] ; Collapse All `code.foldAll` [⌘⇧-] ; ——— ; Fold Selection / Remove Region `code.foldSelection` [⌘.] }
  - Rename… `refactor.rename` [⇧F6] ; Refactor ▸ { Refactor This… `refactor.thisMenu` [⌃T] ; ——— ; Move… `refactor.move` [F6] ; Change Signature… `refactor.changeSignature` [⌘F6] ; Introduce Variable… `refactor.extractVariable` [⌘⌥V] ; Introduce Constant… `refactor.extractConstant` [⌘⌥C] ; Extract Method… `refactor.extractMethod` [⌘⌥M] ; Extract Interface… `refactor.extractInterface` ; Extract Type Alias… `refactor.extractTypeAlias` ; Inline… `refactor.inline` [⌘⌥N] ; Pull Members Up… `refactor.pullMembersUp` ; Push Members Down… `refactor.pushMembersDown` ; ——— ; Safe Delete… `refactor.safeDelete` [⌘⌦] ; Invert Boolean… `refactor.invertBoolean` } ; Generate… `code.generate` [⌘N]
  - →menuGroupItems ; {if slot.model.virtual: ——— ; Copy Reference else ——— ; Split Right `editor.splitRight` [⌘\] ; →openInMenu ; ——— ; →localHistoryMenu ; vcsMenuLabel([slot.model.path]) ▸ { gitMenuItems({ paths: [slot.model.path], file: true, ignore: true, edi… } ; ——— ; Compare With… `diff.compareWith` ; Compare with Clipboard `diff.compareWithClipboard`}
- **M004 Editor context menu** (Right-click in code; `src/editor/core/contextMenus.ts:278`): the items of M003
- **M005 Gutter context menu** (Right-click the gutter; `src/editor/core/model/slot.ts:307`)
  - →menuGroupItems ; Soft-Wrap ✓ ; Configure Soft Wraps… ; Render Documentation Comments ✓
  - Appearance ▸ { Show Line Numbers ; Show Gutter Icons ; Show Folding Outline ; Show Indent Guides ; Sticky Lines ; Show Whitespaces ; Show Method Separators ; Show Breadcrumbs } ; Configure Gutter Icons… (from gutterMenuItems, src/editor/core/gutterMenu.ts:104)
- **M009 Find options** (Button in FindPanel; `src/editor/core/view/FindBar.tsx:825`)
  - Open Results in Find Window [⌥F7]
  - #Multiple Cursors ; each ( [ ["code.addCaretNextOccurre… → label
  - Scroll to Results During Typing ✓
- **M010 Filter search results** (Button in FindPanel; `src/editor/core/view/FindBar.tsx:833`)
  - Search In Selection ✓ ; {if target.inChanges && !replace: Search In Changes ✓}
  - #Search Scope ; each SEARCH_CONTEXTS → c.label ✓
- **M016 More Actions** (Button in DocView; `src/editor/lsp/DocView.tsx:384`)
  - Show in Documentation Tool Window [F1 or ⌃J] ; {if externalUrl: External Documentation} ; Open quick documentation in popup ✓
  - Back [← fixed text] ; Forward [→ fixed text]
- **M017 Inlay hint menu** (Right-click an inlay hint; `src/editor/lsp/inlay.ts:157`)
  - Disable →txPart
  - Inlay Hints Settings… (from inlayMenuItems, src/editor/lsp/inlay.ts:52)
- **M072 Colour notation menu** (Pick a colour with several notations; `src/features/color-preview/providerSwatch.ts:106`): each choices → choice.label
- **M171 Endpoint gutter menu** (Click the endpoint gutter icon; `src/features/http-client/endpoints.ts:259`): {if gutterFlows()?.items(found.endpoints): } ; {if gutterFlows(): ———} ; each found.endpoints → Open in HTTP Client / ‹e.method› ‹e.url›
- **M173 Actions for URL** (⌥↩ or click on a URL; `src/features/http-client/spring/editor.ts:373`): Copy Full URL `http.copySpringUrl` ; {if endpoint: Generate Request in HTTP Client `http.generateSpringRequest`} ; {if controller!.endpoints.length: Generate Spring Controller Requests* `http.generateSpringControllerRequests`} ; Show Module Endpoints* `http.showModuleEndpoints`
- **M174 Spring gutter menu** (Click the gutter icon; `src/features/http-client/spring/editor.ts:592`): {if found.length: →gutterFlows ; ———} ; ‹mark.items(path, view.state.doc.toString())›
- **M181 Hover: More Actions** (⋮ in a plugin hover; `src/features/plugins/decorationHover.ts:79`): each actions → action.label
- **M182 Line hover actions: More** (⋮ after the plugin line buttons; `src/features/plugins/hoverActions.ts:258`): each matches → action.tooltip ?? action.label
- **M224 npm script gutter menu** (Click the run icon in package.json; `src/features/run/npmGutter.ts:349`): Run '‹script›' ; Debug '‹script›'
- **M225 Run gutter menu** (Click the run icon; `src/features/run/runGutter.ts:159`)
  - Run '‹name›' [⌃⇧R] ; {if debuggable: Debug '‹name›' [⌃⇧D]} ; each runExecutors() .filter((e) => … → e.label(name) ; →fuzzItems ; {if snapshots: Update Snapshot}
  - Modify Run Configuration… (from targetMenuItems, src/features/run/runGutter.ts:106)
- **M242 Docker gutter menu** (Click the gutter icon; `src/features/services/dockerGutter.ts:99`): each actions → title ; {if actions[0]: ——— ; Modify Run Configuration…} (from menu, src/features/services/dockerGutter.ts:53)
- **M299 Annotation menu** (Right-click the blame column; `src/features/vcs/blame.ts:671`): Close Annotations ; {if l && !isUncommitted(l): Show Diff ; Copy Revision Number ; ——— ; Annotate at Revision… ; Annotate Revision ; Annotate Previous Revision ; showCommitInLogLabel(kind) ; {if kind === "git": Ignore This Commit}} ; →optionsMenu

#### Navigation and search

- **M230 Search Everywhere result menu** (Right-click a result; `src/features/search/everywhere/SearchEverywhere.tsx:575`)
  - Open ; Open to the Side ; {if inProject: Select in Project View}
  - Copy Path ; Copy Path from Project Root ; {if row.kind === "symbol": Copy Name} ; {if (row.kind === "file" && !row.archive) || row.kind …: Find in Directory…} (from resultMenu, src/features/search/everywhere/SearchEverywhere.tsx:514)
- **M231 Search Everywhere item menu** (⇧F10 / → on a result; `src/features/search/everywhere/SearchEverywhere.tsx:933`): The same items as the result's right-click menu
- **M232 Recent file masks** (Arrow in the mask field; `src/features/search/find/FindInFiles.tsx:1096`): each recentMasks() → m ✓
- **M233 Search context** (Button in FindInFilesDialog; `src/features/search/find/FindInFiles.tsx:1109`): each SEARCH_CONTEXTS → c.label ✓
- **M266 Quick list popup** (The quick list's shortcut; `src/features/settings/quickLists.ts:142`): {if items.length && items[items.length - 1]!…: ———} ; action.title ✓ ; {if !hasActionItem: No actions available / No actions in this quick list} (from buildQuickListMenuItems, src/features/settings/quickLists.ts:91)
- **M347 Quick Switch Scheme** (⌃`; `src/workbench/quickSwitch.ts:159`): Theme ▸ { themeItems(undefined, preview) } ; Editor Color Scheme ▸ { colorSchemeItems(useProject.getState().settings?.editor?.colorScheme) } ; Keymap ▸ { keymapItems(keymapId, customs) } ; View Mode ▸ { VIEW_MODE_ITEMS } (from quickSwitchItems, src/workbench/quickSwitch.ts:140)
- **M348 Stop Background Processes** (⇧⌘F2; `src/workbench/shellActions.ts:75`)
  - each running → t.title
  - Stop All

#### Window chrome

- **M006 Editor tab menu (tab without a file)** (Right-click a tab; `src/editor/core/view/EditorArea.tsx:812`): ‹ctrl.tabMenu(paneId, tab)›
- **M007 Editor tab menu** (Right-click a tab; `src/editor/core/view/EditorArea.tsx:814`): ‹ctrl.tabMenu(paneId, tab)›
- **M008 Tab actions (⋮)** (Button at the end of the tab strip; `src/editor/core/view/EditorArea.tsx:1212`): {if editing: Undo ; Redo} ; {if phone && text: Find `find.inFile` [⌘F] ; Replace `find.replaceInFile` [⌘R] ; Find in Files… `find.inPath` [⌘⇧F] ; Replace in Files… `find.replaceInPath` [⌘⇧R] ; ———} ; {if open: ‹ctrl.tabMenu(paneId, tab)›}
- **M011 Breadcrumb file menu** (Right-click a path crumb; `src/editor/core/view/StatusItems.tsx:307`): The Project view context menu of that file or folder (contextMenu.ts:238), prepared for a place outside the tree
- **M012 Breadcrumb symbol menu** (Right-click a symbol crumb; `src/editor/core/view/StatusItems.tsx:445`): Choose Symbol…
- **M013 Line separator menu** (Status bar, click LF / CRLF; `src/editor/core/view/StatusItems.tsx:577`): each EOL_CHOICES → label ✓ (from lineEndingItems, src/editor/core/view/StatusItems.tsx:543)
- **M014 Indentation menu** (Status bar, click the indent; `src/editor/core/view/StatusItems.tsx:828`)
  - each indent size (2, 4, 8 Spaces, Tab) ✓
  - Configure Indents…
- **M015 This File** (Button in FileStatus; `src/editor/core/view/StatusItems.tsx:920`): #name ; {if getAction("code-insight.showServers"): Language Services `code-insight.showServers`} ; Line Separator ▸ { lineEndingItems(meta) } ; Encoding ; Indent ▸ { indent.items } ; {if canToggleReadOnly(meta): ——— ; Read-only ✓} ; {if getAction("vim.toggle"): Vim Keys `vim.toggle`}
- **M183 Plugin status item menu** (Click a plugin's status item; `src/features/plugins/runtimeUi.tsx:220`): ‹menu.map((entry): MenuItem => { switch (entry.kind) { case "separator"…› (from statusMenuItems, src/features/plugins/runtimeUi.tsx:234)
- **M197 Remote connection menu** (Status bar / title bar host widget; `src/features/remote-dev/RemoteStatus.tsx:144`)
  - {if transportItems.length > 0: ———} ; Remote Development… `remote.connect` ; Remote Development Settings… `remote.settings` ; {if session.target.kind === "ssh" || session.target.ki…: Pair Mobile Device with ‹session.host›… `mobile.pairRemote`} ; {if session.target.kind === "iroh" && session.serverMi…: Update Remote Server… `remote.upgradeServer`} ; {if canMonitorRemoteHost(session): Show Remote Host Resources `remote.showResources`} ; Reload Environment `remote.reloadEnvironment`
  - Disconnect from Remote Host `remote.disconnect` ; Stop Remote Backend `remote.stopBackend`
- **M198 Android build variant** (Main toolbar widget; `src/features/run/AndroidVariantChooser.tsx:118`): {if withVariants.length === 1: #Build Variant ; →variantItems else #Build Variant ; each withVariants → ‹m.path› (‹m.selected›) ▸ { variantItems(m) } ; ——— ; All Modules ▸ { allVariants(withVariants).map((name) => ({ id: all:${name}, label: n… }} ; ——— ; Android SDK Settings… `run.androidSdkSettings`
- **M201 CMake profile** (Main toolbar widget; `src/features/run/CMakeProfileChooser.tsx:96`)
  - #CMake Profile ; each (profiles ?? []) → p.name ✓ ; {if profiles === null: Loading…} ; {if problem: problem}
  - Reload CMake Project `run.cmakeReload` ; Reset Cache and Reload CMake Project `run.cmakeResetCache` ; CMake Settings… `run.cmakeSettings`
- **M202 Actions for ‹menu.name›** (Button in ConfigChooser; `src/features/run/ConfigChooser.tsx:914`)
  - Run ; Debug ; each contributed executor ("Run ‹name› with Coverage", …)
  - #Configuration ; Edit… ; Pin / Unpin ; Delete !danger
- **M206 Device** (Main toolbar widget; `src/features/run/DeviceChooser.tsx:107`)
  - #each group (Connected, Virtual, …) ; each device ✓ ; {if error: the error, disabled} ; {if none: No devices found}
  - provider rows
  - Refresh Devices / Refreshing…
- **M207 Flutter device** (Main toolbar widget; `src/features/run/FlutterDeviceChooser.tsx:102`)
  - {if pinned: #Pinned by “‹selected?.name ?? ""›”} ; each (list?.devices ?? []) → d.unavailable ? ${d.name} (${d.unavailable}) : d.name ✓ ; {if status?.kind === "ready" && !list?.devices.length: No devices connected} ; {if status?.kind === "notInstalled": Install Flutter or add it to PATH, then restart the daemon} ; {if status?.kind === "failed": status.message} ; {if list?.emulators?.length: ———} ; each (list?.emulators ?? []) → launching?.id === e.id ? txStarting ${e.name}… : flutterEm…
  - Restart Flutter Daemon `run.flutterRestartDaemon`
- **M208 iOS simulator** (Main toolbar widget; `src/features/run/IosSimulatorChooser.tsx:153`)
  - {if pinnedItems.length: #Pinned ; ‹pinnedItems›} ; {if running.length: #Booted ; ‹running.map(row)›} ; {if idle.length: #Available ; ‹idle.map(row)›} ; {if devices.length: #Devices ; ‹devices.map(device)›} ; {if error: error} ; {if list && !list.length: No simulators available}
  - Open Simulator
- **M248 JSON Schema** (Button in JsonSchemaStatus; `src/features/settings/languages/JsonSchemaStatus.tsx:221`)
  - #JSON Schema ; {if locked: #locked} ; each mappings .filter((m) => m.sche… → m.name || schemaLabel(m.schema) ✓ ; Automatic ✓
  - Select Schema File… ; Enter Schema URL…
  - Edit Schema Mappings… (from items, src/features/settings/languages/JsonSchemaStatus.tsx:149)
- **M249 PHP Language Level** (Button in PhpStatus; `src/features/settings/languages/PhpStatus.tsx:142`): #PHP Language Level ; {if name: #Set in the settings of the linked project ‹name›} ; ‹PHP_LANGUAGE_LEVELS.map((level): MenuItem => level ? { label: level, v…›
- **M257 Python Interpreter** (Button in PythonStatus; `src/features/settings/languages/PythonStatus.tsx:235`)
  - #Python Interpreter ; each choices → sdk.name ✓ ; each targets → t.label ✓
  - Add New Interpreter… `python.addInterpreter` ; Interpreter Settings… `python.interpreterSettings`
- **M273 Unity menu** (Main toolbar widget; `src/features/unity/UnityTitleItem.tsx:86`)
  - status ; each pipelineLines → label
  - Recompile Scripts `unity.recompile` ; Run Unity EditMode Tests `unity.runEditModeTests` ; Run Unity PlayMode Tests `unity.runPlayModeTests` ; Unity Console `unity.showConsole` ; Capture Unity Game View `unity.captureGameView` ; Capture Unity Scene View `unity.captureSceneView` ; Save Unity Screenshot As… `unity.saveScreenshot` ; Refresh Unity Assets `unity.refresh` ; Attach to Unity Process `debug.attachUnity` ; Add or Update OpenIDEA Package `unity.addPackage` ; Show Unity Project Model `unity.showProjectModel`
  - Unity Settings…
- **M274 Unity pipeline menu** (Main toolbar widget; `src/features/unity/UnityTitleItem.tsx:125`)
  - each lines → label
  - Recompile Scripts `unity.recompile`
- **M275 Branches Popup Options** (Button in OptionsButton; `src/features/vcs/BranchWidget.tsx:411`): Group by Prefix ✓ ; Show Recent Branches ✓ ; {if hasTags: Show Tags ✓}
- **M331 Vim** (Button in VimStatus; `src/features/vim/VimStatus.tsx:33`)
  - Enabled ✓
  - Reload .ideavimrc `vim.reloadRc` ; Action List… `vim.actionList` ; Settings… `vim.settings`
- **M338 Chat card: more answers** (Arrow beside the answers; `src/workbench/ChatCard.tsx:106`): each rest → b.label
- **M339 Project window rail menu** (Right-click a project; `src/workbench/ProjectWindowRail.tsx:75`)
  - Move Tab to New Window ; Change Project Color…
  - {if !tab.current && !tab.dormant && !remote: Hibernate Tab} ; Close Tab ; Close Other Tabs ; Close Tabs to the Left ; Close Tabs to the Right
- **M340 Status bar menu** (Right-click the status bar; `src/workbench/StatusBar.tsx:256`): →statusBarMenu(‹left› ; ‹right›)
- **M341 Project widget menu (fallback)** (Project button when Welcome is off; `src/workbench/TitleBar.tsx:174`)
  - {if actions.has("file.newProject"): New Project… `file.newProject`} ; Open… `file.openProject` [⌘⇧⌥O] ; {if actions.has("welcome.recentProjects"): Recent Projects… `welcome.recentProjects`}
  - Close Project `file.closeProject`
- **M342 Version Control** (Button in VcsFallback; `src/workbench/TitleBar.tsx:209`): each VCS_FALLBACK_ACTIONS.filter((i… → ? `action`
- **M343 IDE and Project Settings** (Button in GearButton; `src/workbench/TitleBar.tsx:342`)
  - Run Anything… `runAnything.show` [Ctrl Ctrl]
  - Project Structure… `file.projectStructure` [⌘;] ; Settings… `file.settings` [⌘ or ] ; Plugins… `plugins.settings` ; Pair Mobile Device… `mobile.pair`
  - Theme ▸ { →themeItems ; ——— ; Appearance… `settings.appearance` } ; Keymap ▸ { →keymapItems ; ——— ; Configure Keymap… `settings.keymap` } ; View Mode ▸ { VIEW_MODE_ITEMS }
  - Customize Main Toolbar ▸ { customize }
  - app.action.checkForUpdates `app.checkForUpdates` (from gearMenuItems, src/workbench/TitleBar.tsx:248)
- **M344 Title bar menu** (Right-click the title bar; `src/workbench/TitleBar.tsx:526`): Customize Toolbar… and the show or hide rows of the bar
- **M345 Project tab menu** (Right-click a project tab; `src/workbench/WindowGroupTabs.tsx:255`): the items of M339
- **M349 Stripe button menu (keyboard)** (Shift+F10; `src/workbench/toolwindows/ToolWindows.tsx:510`)
  - Hide
  - →moveToMenu ; {if openInEnabled(): →openInMenu}
  - Show Tool Window Names ✓ (from stripeButtonMenu, src/workbench/toolwindows/ToolWindows.tsx:230)
- **M350 Stripe button menu** (Right-click a stripe button; `src/workbench/toolwindows/ToolWindows.tsx:514`): the items of M349
- **M351 More tool windows: move** (Right-click …; `src/workbench/toolwindows/ToolWindows.tsx:564`): Move to Right / Move to Left `toolwindow.moveMore`
- **M352 More tool windows** (… on the stripe; `src/workbench/toolwindows/ToolWindows.tsx:577`): each [...windows] .sort((a, b) => a… → w.title
- **M353 Tool window options (⋮)** (⋮ in a tool window head; `src/workbench/toolwindows/ToolWindows.tsx:890`): {if asPage: →useHeaderMenu else →useHeaderMenu ; {if own.length: ———} ; →viewModeMenu ; →moveToMenu ; {if !isDetachedMode(viewMode): →resizeMenu} ; {if anchor === "bottom" && !isDetachedMode(viewMode): →bottomPanelItems} ; ——— ; Hide [⇧Escape]}
- **M354 Tool window title menu** (Click the title; `src/workbench/toolwindows/ToolWindows.tsx:962`): The tool window's titleMenu (Project: the views), else its headerMenu

#### Text fields

- **M346 Text and link menu (fallback)** (Right-click selected text, a field or a link anywhere; `src/workbench/browserGuards.ts:45`): Copy ; {if link: Copy Link Address} ; {if /^https?:\/\//i.test(link): Open in Browser} (from copyMenuFor, src/ui/selectableText.ts:37)

#### Project

- **M188 Project view menu (empty area)** (Right-click below the tree; `src/features/project-tree/ProjectView.tsx:1235`)
  - →menuGroupItems OR →libraryMenuItems OR →workspaceMemberItems ; →copyPathItem
  - Reload from Disk OR ‹i› ; →workspaceMemberItems ; New ▸ { newMenuItems(folder, { outsideTree }) } ; {if single && single.chain.length > 1: Show Individual Folders `project.showIndividualFolders`} ; {if single?.root: Import Module from Existing Sources `maven.importExternal`}
  - →menuGroupItems ; Cut ; Copy ; →copyPathItem ; Paste ; {if jump.length > 0: Jump to Source}
  - {if inWorkspace && singleFile: Find Usages} ; {if !!folder: Find in Files… `find.inPath` [⌘⇧F]} ; {if !!folder: Replace in Files… `find.replaceInPath` [⌘⇧R]}
  - {if nodes.length === 1: ‹nodes[0]› else ‹null›} ; Refactor ▸ { {if nodes.length === 1: ‹nodes[0]› else ‹null›} ; {if nonRoot.length > 0: Move Directory… / Move File… / Move…} ; {if nonRoot.length > 0: Copy Directory… / Copy File… / Copy…} ; {if nonRoot.length > 0: ———} ; {if nonRoot.length > 0: Safe Delete…} } ; Delete…
  - {if nodes.some((n) => !n.group) && getAction(singleFil…: Reformat Code} ; {if singleFile && getAction("code.optimizeImportsFile"…: Optimize Imports}
  - →menuGroupItems ; {if files.length > 0: →openInRightSplitItem} ; Open In ▸ { {if canRevealInFileManager(): revealLabel()} ; {if files.length > 0 && canOpenWithSystemApp(): Associated Application} ; {if folder && getAction("terminal.openAt"): Terminal else ‹null›} ; ——— ; →menuGroupItems } ; {if inWorkspace && canDownload(): Download to… `project.downloadTo`}
  - {if single: Local History ▸ { Show History `vcs.localHistory` ; Put Label… `localHistory.putLabel` }} ; {if versioned && gitEnabled() && (project?.i…: branch ▸ { →gitMenuItems }} ; Reload from Disk
  - {if compare: →delegated} ; {if single && !single.dir && !single.placeho…: Compare File with Editor `diff.compareFileWithEditor`} ; {if inProject && single && (isModuleNode(sin…: Open Module Settings `project.openModuleSettings`} ; {if inProject && single && isLibraryNode(sin…: Open Library Settings `file.projectStructure` [⌘;]}
  - {if !hasVirtualFolder && nodes.every((n) => …: →markDirectoryMenu} ; {if !hasVirtualFolder && nodes.every((n) => …: →markFileMenu} ; {if inProject && canAddAsLibrary(nodes): Add as Library…} ; {if color: ‹color›} (from contextMenuItems, src/features/project-tree/contextMenu.ts:238)
- **M189 Project group menu** (Right-click a group node; `src/features/project-tree/ProjectView.tsx:1246`): Items given by the contribution that draws the group (dotnet: Manage NuGet Packages; solution folder items; Docker)
- **M190 Solution group menu** (Right-click a solution node (.sln); `src/features/project-tree/ProjectView.tsx:1261`): {if contributed.length: Jump to Source ; ——— ; →menuGroupItems else Jump to Source}
- **M191 Project view context menu, with ask box** (Right-click a file (agents on); `src/features/project-tree/ProjectView.tsx:1279`): the items of M188
- **M192 Project view context menu** (Right-click a file or folder; `src/features/project-tree/ProjectView.tsx:1280`): the items of M188
- **M193 Select In** (⌥F1; `src/features/project-tree/actions.ts:279`): #Select In ; Project View ▸ { views } ; →menuGroupItems ; {if getAction("navigate.navigationBar") && navBarPath …: Navigation Bar `navigate.navigationBar` [⌘Up or ⌥Home]} ; {if canRevealInFileManager(): revealLabel()} ; {if getAction("terminal.openAt") && terminalDir: Terminal} (from selectInTargets, src/features/project-tree/actions.ts:196)

#### Commit, Git log, diff, merge, stash, shelf, Subversion

- **M276 Combined diff options** (Gear; `src/features/vcs/CombinedDiff.tsx:1315`)
  - Expand All Files / Collapse All Files ; Side-by-side Viewer ✓ ; Unified Viewer ✓
  - ‹phoneActions›
- **M277 TODO filters** (Button in ConfigureTodoFilter; `src/features/vcs/CommitOptions.tsx:93`)
  - →todoFilterChoices
  - Edit Filters…
- **M278 Commit view options** (Eye button; `src/features/vcs/CommitView.tsx:1329`)
  - #Group By ; Directory ✓ ; {if repos.length > 1: Repository ✓} ; {if changeModules.length > 0: Module ✓} ; {if staging: else Staging State ✓}
  - Show Unversioned Files Separately ✓ ; {if staging: Toggle Ignored Files* `vcs.toggleIgnoredFiles`} ; {if mode === "local": ——— ; Show Diff Preview ✓} ; {if mode === "dialog": else →doubleClickMenu}
- **M279 Changelist menu** (Right-click a changelist; `src/features/vcs/CommitView.tsx:1518`)
  - {if count: Commit… `vcs.changelist.commit`}
  - New Changelist… `vcs.changelist.new` ; Edit Changelist… `vcs.changelist.edit` [F2 or ⇧F6] ; {if active: else Set Active Changelist `vcs.changelist.setActive` ; Delete Changelist `vcs.changelist.delete`}
  - Rollback… `vcs.rollback` [⌘⌥Z] ; Stage ; Unstage
  - {if count: Shelve Changes… `vcs.shelve` ; Create Patch… `vcs.createPatch`}
  - vcsMenuLabel(paths) ▸ { gitMenuItems({ paths, file: count === 1 }) } ; →contributedItems (from listMenu, src/features/vcs/CommitView.tsx:446)
- **M280 Changed file menu** (Right-click a file; `src/features/vcs/CommitView.tsx:1524`)
  - Show Diff [⌘D] ; Show Diff in New Window `vcs.showDiffInNewWindow` OR {if ignoredDirectory(first): revealInFileManagerLabel() `project.revealInFinder`} ; {if ignoredDirectory(first): Jump to Source} ; {if openInAssociatedApp && associatedPaths.l…: {if canOpenWithSystemApp(): Open in Associated Application `project.openWithAssociatedApp` else ‹null›}} ; {if deletable.length: Delete…} ; Copy Path ; Copy File Name OR {if canRevertResolved(paths): Revert Resolved `vcs.revertResolved`} ; {if conflicted.length: Resolve Conflicts… `vcs.resolveConflicts` ; Accept Theirs ; Accept Yours ; ———} ; {if staging: Stage ; {if staging && untracked.length: Stage Without Content* `vcs.stageWithoutContent`} ; Unstage ; Stash Selected Files… `vcs.stashSelected` ; {if rollbackPaths.length: Rollback… `rollbackAction` else } ; {if untracked.length: Add to VCS `vcs.addToVcs` [⌘⌥A]} ; {if deletable.length: Delete…} ; {if gitToIgnore.length: Add to .gitignore ▸ { .gitignore `vcs.ignoreShared` ; .git/info/exclude `vcs.ignoreLocal` }} ; {if svnToIgnore.length: Ignore in Subversion (svn:ignore) ▸ { svnIgnoreSubmenuItems(svnToIgnore) }} else Commit File… ; {if rollbackPaths.length: Rollback… `rollbackAction` else } ; {if inChangelist: Move to Another Changelist… `vcs.changelist.move` [⌘⇧M]}}
  - {if opts?.roots && first: Show Diff [⌘D] else Show Diff `vcs.showDiff` [⌘D]} ; Show Diff in New Window `vcs.showDiffInNewWindow` ; {if staging && files.some((file) => file.unstaged !== …: Show Three Side Diff* `vcs.showThreeSideDiff`} ; Jump to Source [F4 fixed text] ; {if openInAssociatedApp: {if canOpenWithSystemApp(): Open in Associated Application `project.openWithAssociatedApp` else ‹null›}} ; Copy Path ; Copy File Name ; {if staging: else ——— ; {if untracked.length: Add to VCS `vcs.addToVcs` [⌘⌥A]} ; {if deletable.length: Delete…} ; {if gitToIgnore.length: Add to .gitignore ▸ { .gitignore `vcs.ignoreShared` ; .git/info/exclude `vcs.ignoreLocal` }} ; {if svnToIgnore.length: Ignore in Subversion (svn:ignore) ▸ { svnIgnoreSubmenuItems(svnToIgnore) }} ; Stage ; {if staging && untracked.length: Stage Without Content* `vcs.stageWithoutContent`} ; Unstage}
  - {if inChangelist: New Changelist… `vcs.changelist.new`} ; {if canExportPatch: Create Patch… `vcs.createPatch`} ; {if canExportPatch: Copy as Patch to Clipboard `vcs.copyPatch`} ; Shelve Changes… `vcs.shelve` ; {if staging: else Stash Selected Files… `vcs.stashSelected`}
  - Show History `vcs.showHistory` ; Show Local History `vcs.localHistory` ; annotateLabel(first?.path) `vcs.annotate`
  - vcsMenuLabel(paths) ▸ { gitMenuItems({ paths, file: singleFile }) } ; →contributedItems (from nodeMenu, src/features/vcs/CommitView.tsx:525)
- **M281 Comparison: folder menu** (Right-click a folder; `src/features/vcs/ComparisonTree.tsx:177`): Given by the comparison that hosts it (operations.tsx:1428, compareTool.tsx:472: Get from Branch)
- **M282 Comparison: file menu** (Right-click a file; `src/features/vcs/ComparisonTree.tsx:184`): Given by the comparison that hosts it (operations.tsx:1427, compareTool.tsx:471): Show Diff ; Show Diff in a New Tab ; Jump to Source ; … ; Copy Path ; Copy File Name
- **M283 Diff settings** (Gear in the diff toolbar; `src/features/vcs/DiffEditor.tsx:2546`)
  - Align Changes In Side-by-Side Diff ✓ ; Synchronize Scrolling ✓ ; →diffPlacementMenuItems ; {if !placementItems.length && !isReviewDiff(data) && g…: Show Diff in Separate Window}
  - #Ignore Differences ; each IGNORE_OPTIONS → o.label ✓
  - #Highlighting Differences ; each highlightOptions → o.label ✓
  - Appearance ▸ { Show Whitespaces ✓ ; Show Line Numbers ✓ ; Show Indent Guides ✓ ; Soft-Wrap ✓ ; ——— ; #Breadcrumbs ; each ( [ ["top", "Top"], ["bottom",… → label ✓ } ; {if hiddenViewerControls: ——— ; Viewer ▸ { {if !single: Side-by-side Viewer ✓ ; Unified Viewer ✓} ; Collapse Unchanged Fragments ✓ }} ; Help ; ‹contribs.flatMap((c) => { const items = c.settingsItems?.() ?? []; ret…›
- **M284 Diff context menu** (Right-click in a diff; `src/features/vcs/DiffEditor.tsx:2824`): {if hit: ‹contribs.map((c) => c.contextMenuItems?.({ side: hit.side, line }) ?? …›} ; {if originalRow: else →findUsagesItems} ; ; →blameItems ; {if canStage: Stage Change (git add hunk)} ; {if canUnstage: Unstage Change} ; Refresh ; {if input_.chain && input_.chain.length > 1 && !input_…: Show All Files in One Diff View}
- **M285 Diff line menu (review)** (Right-click a line's body in a review; `src/features/vcs/DiffEditor.tsx:2847`): Only the review items of the diff: Add Review Comment ; Add Multiline Review Comment (GitHub, agents, inline review) / Add a Note for Yourself (self review) / Ask the Team About This Line (factory)
- **M286 Changed files: View Options** (Eye button in the popup; `src/features/vcs/DiffFilesPopup.tsx:189`): #Group By ; Directory ✓ ; {if repos.length > 1: Repository ✓} ; {if modules.length > 0: Module ✓}
- **M287 Folder comparison menu** (Right-click a row; `src/features/vcs/DirectoryCompare.tsx:1040`)
  - Show Diff [⌘D] ; Jump to Source ; Compare New Files with Each Other
  - each SETTERS → label
  - Synchronize Selected ; Warn When Delete ✓
  - Copy Path
- **M288 Blocking change menu** (Right-click a file; `src/features/vcs/LocalChangesReviewDialog.tsx:272`): Show Diff [⌘D] ; Rollback… [⌘⌥Z]
- **M289 Repository file menu** (Right-click a file; `src/features/vcs/RevisionBrowser.tsx:147`): Open Revision in Editor ; Copy Path ; Show History
- **M290 Sorted commit file menu** (⋮ or right-click a file; `src/features/vcs/SortCommit.tsx:294`)
  - Show Diff
  - Leave Out / Include ; each others → Move to “‹c.subject›” ; {if own: Edit Message}
- **M291 Staged comparison** (Button in the bar above a staged file; `src/features/vcs/StagedEditor.tsx:178`): each EDITOR_COMPARISONS → ? `id` (from stagedComparisonItems, src/features/vcs/StagedEditor.tsx:257)
- **M292 Staging diff settings** (Gear; `src/features/vcs/StagingDiff.tsx:428`): Show Diff in Editor Tab / Show Diff in Separate Window (from diffPlacementMenuItems, src/features/vcs/diffPlacement.ts:59)
- **M293 Stash changes: View Options** (Eye button; `src/features/vcs/StashChanges.tsx:242`): #Group By ; Directory ✓ ; {if changeModules.length > 0: Module ✓}
- **M294 Stashed folder menu** (Right-click a folder; `src/features/vcs/StashChanges.tsx:304`): Show Diff `vcs.stash.showDiff`
- **M295 Stashed file menu** (Right-click a file; `src/features/vcs/StashChanges.tsx:307`)
  - Show Diff `vcs.stash.showDiff` ; {if target === "parent": Compare with Local `vcs.stash.compareWithLocal`} ; Compare Before with Local `vcs.log.changes.compareBeforeWithLocal`
  - Apply Selected Changes `vcs.log.changes.apply`
- **M296 Stash menu** (Right-click a stash; `src/features/vcs/StashesPanel.tsx:142`)
  - Apply Stash ; Pop Stash ; Unstash As… `vcs.unstashAs`
  - Drop Stash ; Clear Stashes… `vcs.clearStashes`
- **M297 Worktree menu** (Right-click a worktree; `src/features/vcs/WorktreesPanel.tsx:486`)
  - Open in New Window ; {if selectedReview: Open Review* `vcs.worktree.openReview`} ; {if current: Copy ▸ { Copy Name ; {if current.branch: Copy Branch Name else Copy Revision Number} ; Copy Path }} ; New Worktree…
  - lockLabel ; Move Worktree… ; removeLabel !danger ; Prune Worktrees…
- **M298 VCS Operations** (⌃V; `src/features/vcs/actions.tsx:505`): {if getContext().vcsAvailable: #Git ; Commit… `vcs.commit` [⌘K] ; Rollback… `vcs.rollback` [⌘⌥Z] ; ——— ; Show History `vcs.showHistory` ; Annotate with Git Blame `vcs.annotate` ; Show Diff `vcs.showDiff` [⌘D] ; Compare with Branch or Revision… `vcs.compareWithBranch` ; ——— ; Branches… `vcs.branches` ; Copy Branch Name `vcs.copyBranchName` ; Push… `vcs.push` [⌘⇧K] ; Stash Changes… `vcs.stash` ; Unstash Changes… `vcs.unstash` ; ——— ; Worktrees… `vcs.worktrees` ; Add to VCS `vcs.addToVcs` [⌘⌥A] ; Resolve Conflicts… `vcs.resolveConflicts` ; Revert Resolved `vcs.revertResolved` ; ——— ; Show Local History `vcs.localHistory` else Create Git Repository… `vcs.createRepository` ; ——— ; Show Local History `vcs.localHistory`}
- **M300 Tag menu** (Right-click a tag; `src/features/vcs/branchMenu.ts:462`): {if repo: →inRepo(→tagMenu) else →tagMenu} (from items, src/features/vcs/branchMenu.ts:458)
- **M301 Recent repository URLs** (Arrow in the URL field; `src/features/vcs/clone.tsx:371`): each recentUrls → item
- **M302 Comparison tab menu** (Right-click a tab; `src/features/vcs/compareTool.tsx:296`): Close Tab ; Close All Tabs ; Close Other Tabs
- **M303 Resolved file menu** (Right-click a resolved file; `src/features/vcs/conflictsUi.tsx:438`): Revert Resolved `vcs.revertResolved`
- **M304 Modify options** (Button in GitOptionMenu; `src/features/vcs/gitMenuDialogs.tsx:74`): each command flag (--no-ff, --squash, --rebase, …) ✓
- **M305 Log branches menu (read-only log)** (Right-click a branch; `src/features/vcs/log/BranchesPanel.tsx:760`): Show in Git Log ; Copy
- **M306 Log branches menu (branch of several repositories)** (Right-click a branch; `src/features/vcs/log/BranchesPanel.tsx:801`)
  - →selectionMenu OR →commonBranchMenu
  - →favoriteMenuItem ; →historyMenuItem (from mergedBranchMenu, src/features/vcs/branchMenu.ts:643)
- **M307 Log branches menu** (Right-click a branch, or a selection; `src/features/vcs/log/BranchesPanel.tsx:847`): {if repo && repo !== currentRepository: {if n?.branch: →branchMenu else {if n?.kind === "remote" || (n?.kind === "group" && n.…: Manage Remotes… else }} else {if n?.branch: →branchMenu else {if n?.kind === "remote" || (n?.kind === "group" && n.…: Manage Remotes… else }}}
- **M308 Repository column menu** (Right-click the repository column head; `src/features/vcs/log/ColumnHeaders.tsx:55`): Reset Width
- **M309 Log columns menu** (Right-click the column heads; `src/features/vcs/log/ColumnHeaders.tsx:195`): Move Left ; Move Right ; {if subject: else Reset Width ; ——— ; Hide Column}
- **M310 Changed file menu (log)** (Right-click a file; `src/features/vcs/log/CommitDetails.tsx:465`)
  - Show Diff `vcs.log.changes.showDiff` [⌘D] ; Compare with Local `vcs.log.changes.compareWithLocal` ; Compare Before with Local `vcs.log.changes.compareBeforeWithLocal`
  - Jump to Source `vcs.log.changes.jumpToSource` ; Open Repository Version `vcs.log.changes.openRepositoryVersion`
  - Create Patch… `vcs.log.changes.createPatch` ; Copy as Patch to Clipboard `vcs.log.changes.copyPatch`
  - Apply Selected Changes `vcs.log.changes.apply` ; Revert Selected Changes `vcs.log.changes.revert` ; Get from Revision `vcs.log.changes.getFromRevision` ; {if edit: Extract Selected Changes `vcs.log.changes.extract` ; Drop Selected Changes `vcs.log.changes.drop`}
  - {if one?.readOnly: Show History for File else Show History `vcs.showHistory`} ; {if contributed.length: ——— ; {if pluginPaths.length: →menuGroupItems else }} (from changesMenu, src/features/vcs/log/CommitDetails.tsx:671)
- **M311 Commit menu** (Right-click a commit; `src/features/vcs/log/CommitRow.tsx:291`)
  - Copy Revision Number `vcs.log.copyRevision` [⌘⌥⇧C] ; Maximize Commit Message `vcs.log.maximizeCommitMessage` ; Copy Commit Message `vcs.log.copyCommitMessage`
  - Show Repository at Revision ; {if fileHistoryTarget: Show File at Revision `vcs.log.showFileAtRevision`}
  - Go to Child Commit `vcs.log.goToChild` [Left] ; Go to Parent Commit `vcs.log.goToParent` [Right] OR Copy Revision Number `vcs.log.copyRevision` [⌘⌥⇧C] ; Maximize Commit Message `vcs.log.maximizeCommitMessage` ; Copy Commit Message `vcs.log.copyCommitMessage` ; Create Patch… `vcs.log.createPatch` ; Cherry-Pick `vcs.log.cherryPick`
  - {if many: else {if local.length: Checkout ▸ { each local → branch.name ; Revision '‹revision›' `vcs.log.checkoutRevision` } else Checkout Revision '‹revision›' `vcs.log.checkoutRevision`}} ; {if vcsKindOf(repo) === "git": Show Repository at Revision} ; {if fileHistoryTarget: Show File at Revision `vcs.log.showFileAtRevision`} ; {if selection.length === 2 && many: Compare Versions `vcs.log.compareVersions`} ; Compare with Local `vcs.log.compareWithLocal` ; {if fileHistoryTarget: Show in Git Log `vcs.showCommit`}
  - Reset Current Branch to Here… `vcs.log.resetToHere` ; Revert Commit `vcs.log.revert` ; {if isSvn && !many: Reverse Merge Revision `svn.revertRevision`} ; {if many: else Undo Commit… `vcs.log.undoCommit`}
  - {if many: else Edit Commit Message… `vcs.log.editMessage` [F2 or ⇧F6] ; Fixup… `vcs.log.fixup` ; Squash Into… `vcs.log.squashInto`} ; Drop Commits `vcs.log.dropCommit` ; {if many: Squash Commits… `vcs.log.squashCommits`} ; {if many: else Interactively Rebase from Here… `vcs.log.interactiveRebase`} ; Push All up to Here… `vcs.log.pushUpToHere`
  - {if branchActions.length > 2: Branches ▸ { branchActions } else {if many: else ‹branches.map((branch) => { const menu = branchMenu(branch, head, undef…›}} ; New Branch… `vcs.log.newBranch` [⌘⌥N] ; New Tag… `vcs.log.newTag` ; ——— ; Go to Child Commit `vcs.log.goToChild` [Left] ; Go to Parent Commit `vcs.log.goToParent` [Right] ; ——— ; View in Browser `vcs.log.openInBrowser` ; →gitLogContextActions (from commitMenu, src/features/vcs/log/commitMenu.ts:18)
- **M312 Paths filter** (Paths in the log filter bar; `src/features/vcs/log/FilterBar.tsx:512`): Select… ; Select in Tree… ; each recentPathSets() → recent.map(pathLabel).join(", ") ✓ ; {if paths.length: ——— ; All} (from pathsMenuItems, src/features/vcs/log/FilterBar.tsx:343)
- **M313 Log dropdowns: Branch, User, Date, options** (Filter bar and log toolbar buttons; `src/features/vcs/log/logHooks.tsx:33`): Whatever the caller gives: Branch, User, Date and Paths filters, log view options (FilterBar.tsx:169), commit details options (CommitDetails.tsx:199), commit message (CommitMessage.tsx:112), branch comparison (BranchComparisonEditor.tsx:27)
- **M314 Merge result menu** (Right-click the result pane; `src/features/vcs/mergeMenus.ts:18`)
  - Resolve Automatically* `merge.resolveAutomatically` ; Ignore* `merge.ignore`
  - Cut* `merge.cut` ; Copy* `merge.copy` ; Paste* `merge.paste` ; Select All* `merge.selectAll`
  - Soft-Wrap `editor.toggleSoftWrap`
- **M315 Merge side menu** (Right-click a side pane; `src/features/vcs/mergeMenus.ts:34`)
  - Accept* `merge.accept` ; Resolve Using Theirs* merge.resolveUsingYours / merge.resolveUsingTheirs ; Ignore* `merge.ignore`
  - Annotate* `merge.annotate` ; Soft-Wrap `editor.toggleSoftWrap`
- **M316 Merge: Compare Contents** (Toolbar button; `src/features/vcs/mergeMenus.ts:59`): each Object.keys(COMPARISONS) → title `merge.‹command›`
- **M317 Merge settings** (Gear; `src/features/vcs/mergeMenus.ts:63`)
  - Auto Apply* `merge.autoApply` ; Resolve Import Conflicts* `merge.resolveImportConflicts`
  - Use Soft Wraps ✓
- **M318 Choose Matching Directory** (Missing base in Apply Patch; `src/features/vcs/patches.tsx:839`): →directoryItems ; Select Base File…
- **M319 Patch mapping** (Button in Apply Patch; `src/features/vcs/patches.tsx:1079`)
  - {if rows.length === 1 && (first.missingBase || effecti…: Select Base File…} ; Map Directory… ▸ { candidates.length ? candidates : undefined }
  - Remove Leading Directory ; Remove All Leading Directories ; Restore Leading Directory ; Restore All Leading Directories ; Reset Path Mapping (from mappingItems, src/features/vcs/patches.tsx:845)
- **M320 Patch mapping** (Right-click a file; `src/features/vcs/patches.tsx:1120`): the items of M319
- **M321 Shelf menu** (Right-click a shelved change; `src/features/vcs/shelf.tsx:855`)
  - Unshelve…
  - Show Diff [⌘D] ; Show Diff in a New Tab ; Compare with Local
  - Create Patch… ; Copy as Patch to Clipboard ; Import Patches…
  - Rename… [F2 or ⇧F6] ; Delete… !danger (from shelfMenu, src/features/vcs/shelf.tsx:763)
- **M322 Shelf options** (Eye button; `src/features/vcs/shelf.tsx:1045`): #Group By ; Directory ✓ ; {if changeModules.length > 0: Module ✓} ; {if nonModal: else ——— ; Show Diff Preview ✓}
- **M323 Subversion entry menu** (Right-click an entry; `src/features/vcs/svnBrowser.tsx:256`)
  - Checkout… ; Export…
  - Branch or Tag… ; New Folder… ; Delete…
  - Copy URL ; Refresh
- **M324 Recent Subversion URLs** (Arrow in the URL field; `src/features/vcs/svnCheckout.tsx:141`): each [...typed].sort() → url
- **M325 Incoming change list menu** (Right-click a change list; `src/features/vcs/svnIncoming.tsx:296`): Refresh ; Show Details ✓ ; Update Project ; Copy Revision Number
- **M326 Incoming file menu** (Right-click a file; `src/features/vcs/svnIncoming.tsx:475`): Show Diff
- **M327 Updated file menu** (Right-click a file; `src/features/vcs/svnUpdateInfo.tsx:410`): Jump to Source ; Delete ; Show Diff

#### Pull Requests and Issues (GitHub)

- **M145 Changed file menu (create)** (Right-click a file; `src/features/github/create/ChangesPanel.tsx:217`): Show Diff
- **M146 Create options** (Button in CreateButton; `src/features/github/create/CreatePanel.tsx:278`): Create Draft Pull Request
- **M147 Pull request file menu** (Right-click a file; `src/features/github/details/ChangesTree.tsx:161`)
  - Show Diff ; Show Diff in a New Tab or Window ; Jump to Source ; {if hasViewedState && chosen.length: viewedToggleText(chosen.length, allViewed) `github.pullRequest.toggleViewed` [⌘⇧S]}
  - View Options ▸ { #Group By ; Directory ✓ } ; Expand All ; Collapse All
  - Refresh Pull Request `github.pullRequest.refresh` [⌘R] ; View Pull Request in Browser `github.pullRequest.openInBrowser` ; Copy Pull Request URL `github.pullRequest.copyUrl`
- **M148 Pull request details menu** (Right-click the panel; `src/features/github/details/DetailsPanel.tsx:52`): Refresh Pull Request `github.pullRequest.refresh` [⌘R] ; View Pull Request in Browser `github.pullRequest.openInBrowser` ; Copy Pull Request URL `github.pullRequest.copyUrl` (from PANEL_MENU, src/features/github/details/DetailsPanel.tsx:33)
- **M149 Review: More** (⋮ beside the review button; `src/features/github/details/ReviewActions.tsx:114`): Request Review… ; Merge Review… ▸ { each merge method } ; Close Pull Request
- **M150 Merge method** (Arrow of the merge button; `src/features/github/details/ReviewActions.tsx:155`): each methods.others → MERGE_METHOD_LABEL[m]
- **M151 Status check menu** (Right-click the checks; `src/features/github/details/StatusSection.tsx:203`): {if !isAwaitingReview(state): Re-request Review from →presentableName} ; Remove →presentableName from reviewers
- **M152 Issue menu** (Right-click an issue; `src/features/github/issues/IssuesToolWindow.tsx:234`)
  - View Issue `github.issue.show` ; Create Branch from Issue… `github.issue.createBranch` ; View Issue in Browser `github.issue.openInBrowser` ; Copy Issue URL `github.issue.copyUrl`
  - Refresh List `github.issue.refresh` [⌘R] (from contextMenu, src/features/github/issues/IssuesToolWindow.tsx:55)
- **M153 Pull request menu** (Right-click a pull request; `src/features/github/list/ListPanel.tsx:112`)
  - View Pull Request `github.pullRequest.show` ; Checkout Branch `github.pullRequest.checkoutBranch` ; Open in Worktree `github.pullRequest.openInWorktree` ; View Pull Request in Browser `github.pullRequest.openInBrowser` ; Copy Pull Request URL `github.pullRequest.copyUrl`
  - Refresh List `github.refresh` [⌘R] (from contextMenu, src/features/github/list/ListPanel.tsx:31)
- **M154 Search history (pull requests)** (Magnifier in the field; `src/features/github/list/SearchPanel.tsx:78`): {if history.length: each history → formatHistory(v) else Nothing to show}
- **M155 Quick Filters** (Button in QuickFilterButton; `src/features/github/list/SearchPanel.tsx:135`)
  - #Quick Filters ; each quickItems → q.title ✓
  - {if count > 0: Clear ‹count› Filters}
- **M156 Review mode options** (Button in the review toolbar; `src/features/github/reviewMode/Toolbar.tsx:95`): {if updateRequired: Update Branch to Enable Review Mode… ; ———} ; Disable Review Mode ✓ ; Show Unresolved Comments Only ✓ ; Show All Comments ✓
- **M157 Timeline menu** (Right-click the timeline; `src/features/github/timeline/TimelineEditor.tsx:65`): Refresh Timeline `github.pullRequest.timeline.refresh` [⌘R] ; View Pull Request in Browser `github.pullRequest.openInBrowser` ; Copy Pull Request URL `github.pullRequest.copyUrl`
- **M158 Commit suggestion** (Arrow of the split button; `src/features/github/timeline/comments/SuggestedChange.tsx:132`): Commit…
- **M159 Pull request tab menu** (Right-click a tab; `src/features/github/toolwindow/PullRequestsToolWindow.tsx:125`): Close Tab ; Close Other Tabs (from tabMenu, src/features/github/toolwindow/PullRequestsToolWindow.tsx:97)
- **M160 GitHub account menu** (Account badge; `src/features/github/toolwindow/PullRequestsToolWindow.tsx:196`): {if suggested: Use {if !status?.configuredAccount: ‹status?.suggestedAccount› else ‹null›} for this project ; ———} ; autoLabel ✓ ; each status.accounts → @‹a.login› ✓ ; {if status.ghInstalled: ——— ; Add account…}

#### Pull Requests (Azure DevOps)

- **M050 Vote menu** (Click the vote button; `src/features/azure-devops/pr/PrTab.tsx:175`): each VOTE_CHOICES → voteChoiceText(v) ✓
- **M051 Thread status menu** (Click the thread status; `src/features/azure-devops/review/ThreadInlay.tsx:121`): each THREAD_STATUSES → statusText(s) ✓
- **M052 Azure DevOps pull request menu** (Right-click a pull request; `src/features/azure-devops/toolwindow/PullRequestsToolWindow.tsx:91`)
  - Open in Browser ; Copy Link
  - Refresh List `azureDevOps.pullRequests.refresh` [⌘R] (from contextMenu, src/features/azure-devops/toolwindow/PullRequestsToolWindow.tsx:38)

#### Agents and agent chats

- **M018 Agent branch menu** (Right-click the branch chip; `src/features/agents/AgentBranchPicker.tsx:179`): Copy Branch Name ; {if !taskId: All Branches…}
- **M019 Plugin options** (Button in AgentPluginsPage; `src/features/agents/AgentPluginsPage.tsx:601`): {if backend.install: Install Plugin from Path or Repo…} ; {if backend.addMarketplace && backend.remove…: Manage Marketplaces…} ; Rescan
- **M020 Reply Actions / Message Actions (phone)** (⋮ under a message; `src/features/agents/AgentReply.tsx:106`): The actions of the reply that did not fit in the row (Copy stays outside)
- **M021 Automations page menu** (⋮ in the page head; `src/features/agents/AutomationsEditor.tsx:529`): Import .automation.md ; {if projectActiveSchedules > 0: Pause All} (from headerMoreMenu, src/features/agents/AutomationsEditor.tsx:405)
- **M022 Automation menu** (Right-click an automation; `src/features/agents/AutomationsEditor.tsx:687`)
  - Inspect
  - Run Now ; Pause Schedule / Resume Schedule
  - Edit… ; Duplicate ; Export .automation.md…
  - Delete… (from automationMenu, src/features/agents/AutomationsEditor.tsx:428)
- **M023 Automation menu** (⋮ on an automation; `src/features/agents/AutomationsEditor.tsx:797`): the items of M022
- **M024 Composer text menu** (Right-click the message box; `src/features/agents/Composer.tsx:1693`): {if hasSelection: {if !readOnly: Cut} ; Copy} ; {if !readOnly: Paste ; Paste from History… [⌘⌥⇧V] ; Paste as Plain Text} ; {if !readOnly && !props.hideStash && (view.state.doc.t…: ——— ; Stash Draft}
- **M025 Add Context** (Button in Composer; `src/features/agents/Composer.tsx:2469`): Attach File… ; {if !props.hideStash: Stash Draft} ; {if props.addMenu: }
- **M026 Image menu (preview)** (Right-click the large image; `src/features/agents/ImagePreview.tsx:163`): Copy Image `agents.copyImage`
- **M027 Image menu (thumbnail)** (Right-click a thumbnail; `src/features/agents/ImageStrip.tsx:49`): Copy Image `agents.copyImage`
- **M028 Image menu (phone thumbnail)** (Long press a thumbnail; `src/features/agents/ImageStrip.tsx:231`): Copy Image `agents.copyImage`
- **M029 Code block menu in a reply** (Right-click a code block; `src/features/agents/Markdown.tsx:1033`)
  - Run in a New Terminal `agents.codeBlock.runInTerminal` ; Paste into a New Terminal `agents.codeBlock.pasteInTerminal`
  - →copyMenuFor ; Copy Code (from codeBlockMenu, src/features/agents/Markdown.tsx:630)
- **M030 More Actions** (Button in McpServersPage; `src/features/agents/McpServersPage.tsx:977`)
  - Add Server… ; {if backend.saveJson: Add from JSON…} ; {if backend.searchRegistry: Browse MCP Registry…}
  - Import from Project Files ; Rescan
  - Learn about MCP…
- **M031 Task menu (parallel comparison)** (Right-click a column head; `src/features/agents/ParallelComparisonEditor.tsx:607`)
  - →section ; {if !comparisonBatchId && sharedBatchId: Open Model Comparison ; ———} ; {if !multiple && isBusy(task.status): Stop `agents.stopTask` [⌘F2] ; ———} ; {if interrupted.length: Resume (‹interrupted.length›) / Resume `agents.resumeTasks` ; Dismiss Interrupted State `agents.dismissInterrupted` ; ———} ; {if parentAutomation: Open Automation ; Pause Schedule / Resume Schedule ; ———} ; {if renameBatchId: Rename… `agents.renameComparison` else {if !multiple: Rename… `agents.renameTask` [⇧F6] ; Copy Session ID `agents.copySessionId`}} ; →unreadMenu ; {if extras.organize?.length: ——— ; ‹extras.organize›} ; {if !multiple && task.capabilities?.fork && task.statu…: ——— ; Fork `agents.forkTask`} ; {if !multiple && !extras.phoneActions: Show Changes ; {if !comparisonBatchId: Export as Markdown… `agents.exportMarkdown`}} ; {if worktree: ——— ; Merge Back… `agents.mergeBack` ; Remove Worktree… `agents.removeWorktree`} ; {if extras.phoneActions: }
  - {if archived: Unarchive (‹archived›) / Unarchive `agents.unarchiveTasks`} ; {if !extras.phoneActions || archivable: Archive (‹archivable›) / Archive `agents.archiveTasks` [⌘⇧E]} ; {if archivableBelow.length: Archive All Below} ; Delete (‹tasks.length›)… / Delete… `agents.deleteTasks` [⌦ or ⌘⌫] (from taskMenu, src/features/agents/taskActions.ts:656)
- **M032 Swarm member menu** (⋮ on a member; `src/features/agents/SwarmPanel.tsx:730`): Switch Model ▸ { each model ✓ } ; Switch Agent ▸ { each agent } ; Move to Another Machine ▸ { each machine ; Any Machine With Room } ; Remove from Swarm…
- **M033 Steps** (Button in StepCount; `src/features/agents/follow/StepLine.tsx:153`): each steps .filter((s) => s.turn ==… → s.title
- **M034 How Steps Turn** (Button in LineMenu; `src/features/agents/follow/StepLine.tsx:198`)
  - #Go to the Next Step ; each PACES → p.label ✓
  - {if active && !paused && canPause(task): Take the Lead [⌃⌥P]} ; Review Changes ; {if inside: else Hide the Steps}
- **M035 Conversation menu** (Right-click or ⋮ in the agents list; `src/features/agents/place/AgentList.tsx:108`): {if many.length > 1: →taskMenu else →agentSourceOf}
- **M036 Session actions** (Button in OwnTools; `src/features/agents/place/OwnConversation.tsx:157`): {if !open: else {if task: →sessionItems else ‹ownSource.menu?.(row)›}}
- **M037 Task changes: selection menu** (Right-click several files; `src/features/agents/session/ChangesTab.tsx:851`)
  - {if n.recorded.hasBefore: View Before Task} ; Open File
  - Copy Path ; Copy File Name
- **M038 Task changes: file menu** (Right-click a file; `src/features/agents/session/ChangesTab.tsx:922`)
  - {if n.recorded.hasBefore: View Before Task} ; {if targets.length === 1 && n.type === "reco…: Open File ; ——— ; Copy Path ; Copy File Name} ; {if targets.length === 1 && n.type === "file…: Show Diff [⌘D]} ; Jump to Source [F4 fixed text]
  - Copy Path ; Copy File Name ; {if workingTargets.length && (diffTask.isola…: ———} ; {if diffTask.isolation === "worktree": Accept Changes…} ; {if rollbackTargets.length > 0: Rollback…}
- **M039 Task changes: more** (⋮ in the head; `src/features/agents/session/ChangesTab.tsx:1295`): #Group By ; {if isWorktree && scope === "task": Commit ✓} ; Directory ✓
- **M040 Comparison changes: file menu** (Right-click a file; `src/features/agents/session/ChangesTab.tsx:1903`)
  - {if itemIndex >= 0: Show Diff [⌘D]} ; Jump to Source [F4 fixed text]
  - Copy Path ; Copy File Name
- **M041 Session menu** (Right-click the session head; `src/features/agents/session/SessionHeader.tsx:319`): the items of M031
- **M042 Session branch menu** (Right-click the branch; `src/features/agents/session/SessionHeader.tsx:345`): Copy Branch Name
- **M043 Conversation text menu** (Right-click the conversation; `src/features/agents/session/Stream.tsx:1545`): →copyMenuFor ; {if items.length: ———} ; {if filePath && canRevealInFileManager(): revealInFileManagerLabel()} ; {if text.trim() && task.status !== "archived…: Quote `agents.quoteReply`}
- **M044 Branch to merge into** (Button in Card; `src/features/agents/sessions/MergeBack.tsx:261`)
  - each (preview?.targets ?? []) → t ✓
  - Same branch: check out ‹branch› in your main worktree ✓
- **M045 External session menu** (Right-click a row in Switch Session; `src/features/agents/sessions/SessionsPopup.tsx:447`)
  - Fork and Open / Import and Open
  - Import Sessions… `agents.importSessions` (from externalMenu, src/features/agents/sessions/externalSessions.ts:41)
- **M046 Session row menu** (Right-click a row in Switch Session; `src/features/agents/sessions/SessionsPopup.tsx:456`): the items of M031
- **M047 Send to Agent** (Action Send to Agent with several sessions; `src/features/agents/terminalAgent.ts:98`): each sessions → →nameOf — ‹session.title› ; {if message: message.task?.title || tx("New Task")}

#### Run and tests

- **M199 Before launch: Add Task** (+ in the list; `src/features/run/BeforeLaunchTasks.tsx:264`): each BUILD_TOOLS.filter((tool) => p… → TASK_LABELS[kind] ; TASK_LABELS.run ▸ { runnable.map((c) => ({ label: c.name, verbatim: true, icon: configIcon… } ; {if tomcatBuild && !tasks.some((task) => task.kind ===…: TASK_LABELS[TOMCAT_BUILD_TASK]} ; TASK_LABELS.build ; TASK_LABELS.buildModule ; TASK_LABELS.buildArtifacts ; {if config.kind === "dotnet": TASK_LABELS.dotnetBuild} ; TASK_LABELS.tool ▸ { externalTools.map((t) => ({ label: t.name, verbatim: true, run: () => … } ; TASK_LABELS.command ; TASK_LABELS.toolWindow ▸ { [...toolWindows.values()] .map((w) => ({ label: toolWindowTitle(w), ve… }
- **M200 Task Actions** (Button in BeforeLaunchTasks; `src/features/run/BeforeLaunchTasks.tsx:266`): {if actionKind && buildToolKind(actionKind): Edit Task} ; Move Up ; Move Down
- **M203 Macros** (Button in CwdMacroButton; `src/features/run/ConfigForm.tsx:335`): each CWD_MACROS.filter((m) => m !==… → $‹m›$
- **M204 Modify options** (Link in the configuration form; `src/features/run/ConfigForm.tsx:592`): Operating System ; Logs ; Test ; Before Launch
- **M205 Run console menu** (Right-click the console; `src/features/run/ConsoleView.tsx:997`)
  - Copy [⌘C] ; Select All [⌘A] ; Copy All ; Compare with Clipboard ; Find… [⌘F] ; Search with Google
  - Fold Lines Like This ; Pause Output ✓ ; Clear All ; {if input: ——— ; Send EOF}
- **M209 Filter Levels** (Button in DefaultSessionPanel; `src/features/run/RunView.tsx:502`): each CONSOLE_LEVELS → Error / Warning / Info / Debug / Trace ✓
- **M210 More Actions** (Button in DefaultSessionPanel; `src/features/run/RunView.tsx:565`): Edit Configurations… `run.editConfigs` [⌃⌥⇧R] ; {if overflowConsoleToggles: each stackTraceActions → ? ‹?> ; Scroll to End ✓ ; Soft-Wrap ✓ ; ———}
- **M211 Run tab menu** (Right-click a run tab; `src/features/run/RunView.tsx:768`): Close Tab `run.closeTab` ; Close All Tabs `run.closeAllTabs` ; Close Other Tabs `run.closeOtherTabs` ; {if s: ——— ; Unpin Tab / Pin Tab `run.pinTab`} (from runTabMenu, src/features/run/runTabs.ts:82)
- **M212 Archived agent tabs** (Button in AgentArchive; `src/features/run/RunView.tsx:832`)
  - each sessions → s.config.name ✓
  - Close All Archived Tabs
- **M213 Test menu, with ask box** (Right-click a test (agents on); `src/features/run/TestTreeView.tsx:380`): {if onRunTests: Run '{if ids.length === 1: ‹results.get(ids[0]!)?.name› else ‹${ids.length} tests›}' ; Debug '{if ids.length === 1: ‹results.get(ids[0]!)?.name› else ‹${ids.length} tests›}' ; each (executors ?? []) → executor.label(name) ; ———} ; {if ids.length === 1 && nodeStatus(node) ===…: Show Diff} ; {if onUpdateSnapshots && canUpdateSnapshots?…: Update Snapshot} ; {if ids.length === 1 && !node.children.lengt…: Diagnose with Agent} ; Jump to Source [F4 fixed text] (from itemsFor, src/features/run/TestTreeView.tsx:332)
- **M214 Test menu** (Right-click a test; `src/features/run/TestTreeView.tsx:381`): the items of M213
- **M215 Test sort** (Sort button; `src/features/run/TestTreeView.tsx:532`): Sort Alphabetically ✓ ; Sort by Duration ✓
- **M216 Test options** (Gear button; `src/features/run/TestTreeView.tsx:556`)
  - Expand All ; Collapse All
  - Previous Failed Test `navigate.prevOccurrence` [⌘⌥Up] ; Next Failed Test `navigate.nextOccurrence` [⌘⌥Down]
  - Export Test Results… ; Import Tests from File… `run.importTestResults`
  - {if rerunAutomatically?.delayed: Set AutoTest Delay ▸ { AUTO_TEST_DELAYS.map((seconds) => ({ label: seconds === 1 ? "1 second"… }} ; Test Runner Options ▸ { Show Test Durations `run.toggleTestDurations` ; Track Running Test `run.toggleTrackRunningTest` ; Select First Failed Test When Finished `run.toggleSelectFirstFailedTest` ; Navigate with Single Click `run.toggleNavigateWithSingleClick` }
- **M217 Tomcat JRE** (Arrow in the JRE field; `src/features/run/TomcatSettings.tsx:568`): defaultJrePlaceholder ; each detectedJdks → jdk.label
- **M218 Tomcat: Add deployment** (+ in Deployment; `src/features/run/TomcatSettings.tsx:670`): {if artifacts.length > 0: ‹artifacts.map((a): MenuItem => { const itemLabel = [a.name, "war explo…›} ; each (["directory", "war"] as const… → WAR file / Exploded directory
- **M219 Unit test node menu** (Right-click a test; `src/features/run/UnitTestsView.tsx:101`)
  - Run '{if count === 1: ‹node.name› else ‹tx${count} tests›}' ; Debug '{if count === 1: ‹node.name› else ‹tx${count} tests›}' ; Run '{if count === 1: ‹node.name› else ‹tx${count} tests›}' with Coverage
  - Jump to Source [F4 fixed text]
- **M220 Update Application** (Update button / ⌘F10; `src/features/run/applicationUpdate.ts:203`): #Update Application ; each choices → label!
- **M221 Run context: choose** (⌃⇧R with several choices; `src/features/run/contextRun.ts:330`): #Choose configuration to debug / Choose configuration to run ; each choices → Debug '‹p.name›' / Run '‹p.name›' (from choiceItems, src/features/run/contextRun.ts:340)
- **M222 Stop Process (debug)** (⌘F2 with several sessions; `src/features/run/index.ts:672`): #Stop Process ; each debug → s.name
- **M223 Stop Process** (⌘F2 with several processes; `src/features/run/index.ts:683`)
  - #Stop Process ; each withoutAttachedDebug(running, … → nameInPlace(s.config.name, placeOfSession(s)) ; each awayRuns(useHostRuns.getState(… → nameInPlace(r.name, worktreeAt(r.root)) ; →menuGroupItems ; {if ctx["build.running"] && getAction("build.stop"): Build}
  - Stop All !danger
- **M226 Open service in browser** (Browser button with several URLs; `src/features/run/services.tsx:636`): each [...urls] → ‹name› — ‹url›

#### Debug

- **M086 View Options** (Button in MemoryView; `src/features/debugger/memory/MemoryView.tsx:191`): Changed only ✓
- **M087 Console history** (History button; `src/features/debugger/ui/DebugConsole.tsx:509`): {if history.current.length: each history.current.slice(0, 30) → h.length > 120 ? ${h.slice(0, 120)}… : h else No history}
- **M088 Debug console menu** (Right-click the console; `src/features/debugger/ui/DebugConsole.tsx:605`)
  - Copy [⌘C] ; Select All [⌘A] ; Copy All ; Find… [⌘F]
  - Clear All
- **M089 Debug: More** (⋮ in the debug toolbar; `src/features/debugger/ui/DebugToolWindow.tsx:136`)
  - Force Step Over `debug.forceStepOver` [⌥⇧F8] ; Force Step Into `debug.forceStepInto` [⌥⇧F7] ; Smart Step Into `debug.smartStepInto` [⇧F7]
  - Run to Cursor `debug.runToCursor` [⌥F9] ; Force Run to Cursor `debug.forceRunToCursor` [⌘⌥F9] ; Set Next Statement `debug.setNextStatement`
  - Show Execution Point `debug.showExecutionPoint` [⌥F10]
  - Evaluate Expression… `debug.evaluate` [⌥F8] ; Reset Frame `debug.resetFrame`
  - Dump Threads `debug.dumpThreads` ; Show .NET Counters `debug.dotnetCounters` ; Capture .NET Heap Snapshot `debug.dotnetHeapSnapshot` ; →pageProfileItems
- **M090 Debug tab menu** (Right-click a session tab; `src/features/debugger/ui/DebugToolWindow.tsx:206`): Close Tab `debug.closeTab` ; Close All Tabs `debug.closeAllTabs` ; Close Other Tabs `debug.closeOtherTabs` ; {if s: ——— ; Unpin Tab / Pin Tab `debug.pinTab`} (from debugTabMenu, src/features/debugger/tabActions.ts:81)
- **M091 Variables tab menu** (Right-click the Threads & Variables tab; `src/features/debugger/ui/DebugToolWindow.tsx:443`): Focus On Breakpoint ✓
- **M092 Frame menu** (Right-click a frame; `src/features/debugger/ui/DebugToolWindow.tsx:682`)
  - Jump to Source ; Reset Frame ; {if sessionSupports("disassemble", session): Show Disassembly}
  - Hide Library Frames / Show All Frames ; Copy Stack
- **M093 Breakpoint menu** (Right-click a breakpoint in the dialog; `src/features/debugger/ui/Overlays.tsx:743`): Edit Description… [F2 fixed text]
- **M094 Variable menu** (Right-click a variable; `src/features/debugger/ui/VariablesView.tsx:659`)
  - {if inlineWatch: Edit Inline Watch… ; Remove Inline Watch ; ———} ; {if node.kind === "watch": Remove Watch ; Remove All Watches ; Move Watch Up [⌥⇧Up] ; Move Watch Down [⌥⇧Down] ; ———} ; {if editable(node): Set Value… [F2 fixed text]} ; {if tableExpression && session != null && is…: View as Table} ; Copy Value ; Compare Value with Clipboard ; Copy Name ; {if expressionActions.length: ——— ; } ; {if memoryReference && sessionSupports("read…: View Memory}
  - Jump to Source ; {if typeName: Jump to Type Source [⇧F4]}

#### Database and results

- **M074 Table Coloring Options** (Button in TableColoringMenu; `src/features/database/DataView.tsx:233`)
  - #Table Color Mapping ; each TABLE_COLOR_MAPPINGS → label `action` ; #Options ; each TABLE_COLOR_MAPPING_SCOPES → label `action`
  - Color Boolean Columns `db.toggleColorBooleanColumns`
- **M075 Database node menu** (Right-click a node; `src/features/database/DatabaseView.tsx:894`): →builtinNodeMenu OR {if plugins.length: →builtinNodeMenu ; ——— ; else →builtinNodeMenu} (from nodeMenu, src/features/database/treeMenu.ts:223)
- **M076 New** (Button in DatabaseToolbar; `src/features/database/DatabaseView.tsx:948`)
  - Query Console `db.newConsole` ; Query Workspace `db.queryWorkspace`
  - →dataSourceItems
  - Folder… `db.newSourceFolder` (from newMenu, src/features/database/treeMenu.ts:112)
- **M077 Diagram menu** (Right-click the diagram; `src/features/database/DiagramView.tsx:368`): {if node: Jump to Source [F4 fixed text] ; ——— ; Expand / Collapse ; Hide} ; {if node: Show Hidden Tables ; Apply Layout ; ——— ; Export to Image…}
- **M078 Schemas or tables to dump** (Button in the dump dialog; `src/features/database/DumpDialogs.tsx:304`): each (names ?? []) → n ✓
- **M079 Dump source** (Browse button in Restore; `src/features/database/DumpDialogs.tsx:867`): Choose File… ; Choose Directory Archive…
- **M080 Data grid cell menu** (Right-click a cell; `src/features/database/Grid.tsx:1041`): Copy [⌘C] ; Copy as ▸ { TSV `db.copyAsTsv` ; CSV `db.copyAsCsv` ; One-Row `db.copyAsOneRow` ; ‹(() => { const more = props.copyAs?.(selectedRows()) ?? []; return mor…› } ; {if props.columnReference: Copy Reference `db.copyReference` [⌘⌥⇧C]} ; Copy With Header* `db.copyWithHeader` ; Copy Rows As Tsv* `db.copyRowsAsTsv` ; Copy Rows As Csv* `db.copyRowsAsCsv` ; →aggregateMenu ; {if editable && onEdit: ——— ; Edit Cell `db.editCell` ; {if props.plainText: else Set NULL `db.setCellNull` [⌘⌫] ; Set DEFAULT `db.setCellDefault` [⌘⇧⌫]}} ; {if props.onFilter: ——— ; Local Filter `db.localFilter`} ; {if extra.length: ——— ; ‹extra›}
- **M081 Export result** (Toolbar Export; `src/features/database/ResultsView.tsx:552`)
  - Export Data…
  - each EXPORT_FORMATS → Copy as →txPart (from exportMenu, src/features/database/DataView.tsx:75)
- **M082 Result tab menu** (Right-click a result tab; `src/features/database/ResultsView.tsx:995`)
  - Close `db.closeResultTab` ; Close Others `db.closeOtherResultTabs` ; Close All `db.closeAllResultTabs` ; Close All but Pinned `db.closeAllButPinnedResultTabs`
  - Unpin Tab / Pin Tab `db.pinResultTab` ; Rename Tab `db.renameResultTab`
  - Next Result Tab* `db.nextResultTab` [⌘⇧], Ctrl+Right] ; Previous Result Tab* `db.previousResultTab` [⌘⇧[ or ⌃Left] (from resultTabMenu, src/features/database/resultTabActions.ts:144)
- **M083 Result tab menu (keyboard)** (Shift+F10 on a tab; `src/features/database/ResultsView.tsx:1021`): the items of M082
- **M084 Go to Related Rows** (F4 in a cell; `src/features/database/TableEditor.tsx:604`): each related table (referenced rows, referencing rows)
- **M085 Export table** (Toolbar Export; `src/features/database/TableEditor.tsx:697`): the items of M081

#### Terminal

- **M267 Terminal menu** (Right-click the terminal; `src/features/terminal/TerminalView.tsx:177`)
  - Find in Terminal ; New Terminal Tab `terminal.new` [⌘T] ; {if exited: Restart Session} ; Close Session
  - Copy [⌘C / Ctrl+Shift+C fixed text] ; Copy Working Directory ; Paste [⌘V / Ctrl+Shift+V fixed text] ; Paste from History… [⌘⌥⇧V] ; Select All
  - Clear Buffer
  - Split Right `terminal.splitRight` ; Split Down `terminal.splitDown`
- **M268 Terminal tab menu** (Right-click a tab; `src/features/terminal/TerminalView.tsx:547`)
  - Rename Session… ; Move to Editor `terminal.moveToEditor`
  - Close Tab ; Close All Tabs ; Close Other Tabs
  - Split Right `terminal.splitRight` ; {if others: Split and Move Right `terminal.splitAndMoveRight`} ; Split Down `terminal.splitDown` ; {if others: Split and Move Down `terminal.splitAndMoveDown`} ; {if split: Unsplit `terminal.unsplit`}
- **M269 New Predefined Session** (Button in GroupTabs; `src/features/terminal/TerminalView.tsx:653`)
  - →shellItems ; →sshItems ; SSH Session… `ssh.startSession`
  - Settings `file.settings` [⌘ or ]
- **M270 Command block menu** (Click the exit badge of a command; `src/features/terminal/session.ts:1427`)
  - Ask the Agent About Command `terminal.askAgentAboutCommand`
  - Copy Command `terminal.copyCommand` ; Copy Command Output `terminal.copyCommandOutput` ; Rerun Command `terminal.rerunCommand`

#### Browser

- **M053 Browser tab menu** (Right-click a browser tab; `src/features/browser/TabRow.tsx:101`)
  - Unpin Tab / Pin Tab `browser.togglePin` ; Duplicate Tab `browser.duplicateTab`
  - Close Tab `browser.closeTab` [⌘W] ; Close Other Tabs `browser.closeOtherTabs`
- **M054 Browser page menu** (⋮ in the browser bar; `src/features/browser/TabRow.tsx:458`): tabTitleOf(tab.key) ; {if hidden.length: ———} ; {if layout.narrow && selected.request: Decline ; ———} ; {if layout.narrow && !selected.pinned: Close Tab `browser.closeTab` [⌘W] ; ———} ; →pageItems
- **M055 Console options** (Button in the Console head; `src/features/browser/console/ConsoleView.tsx:49`): All levels ✓ ; Warnings and errors ✓ ; Errors ✓ (from menu, src/features/browser/console/ConsoleView.tsx:24)
- **M056 Network filter** (Button in the Network head; `src/features/browser/network/NetworkView.tsx:150`)
  - All requests ✓ ; Fetch/XHR ✓ ; Page loads ✓
  - Hide telemetry ✓ (from filterMenu, src/features/browser/network/NetworkView.tsx:119)
- **M057 Request menu** (Right-click a request; `src/features/browser/network/NetworkView.tsx:219`)
  - Open Handler `browser.network.openHandler` [⌘B] ; Toggle Breakpoint in Handler `browser.network.toggleHandlerBreakpoint` ; Replay Request `browser.network.replay` [⌘R]
  - Open as .http `browser.network.openAsHttp` ; Copy as cURL `browser.network.copyAsCurl` ; Copy URL `browser.network.copyUrl` ; Copy Response Body `browser.network.copyResponseBody`
  - Show Server Log for This Trace `browser.network.showServerLog` ; Ask the Agent About This Request `browser.network.askAgent` (from requestMenu, src/features/browser/network/actions.ts:268)
- **M058 Request menu (keyboard)** (Shift+F10 on a request; `src/features/browser/network/NetworkView.tsx:265`): the items of M057
- **M059 Request menu (details)** (⋮ in the details; `src/features/browser/network/NetworkView.tsx:829`): the items of M057
- **M060 Trace menu** (Right-click the trace status; `src/features/browser/network/TraceStatus.tsx:77`): Show Server Log for This Trace ; Copy Trace ID

#### Services

- **M238 Add Service** (+ in the toolbar; `src/features/services/ServicesTree.tsx:72`): ‹providers.map((p) => p.addMenu?.() ?? [])› (from addServiceMenu, src/features/services/tree.ts:95)
- **M239 Services view options** (Filter button in the toolbar; `src/features/services/ServicesTree.tsx:243`): Stopped Containers ✓ ; Untagged Images ✓ (from viewFilterMenu, src/features/services/ops.ts:354)
- **M240 Services menu (empty area)** (Right-click below the tree; `src/features/services/ServicesTree.tsx:329`): the items of M238
- **M241 Service menu** (Right-click a service; `src/features/services/ServicesTree.tsx:341`): →selectionMenu ; {if moves.length: ——— ; each moves → a.title}

#### Maven, Gradle, sbt

- **M062 More Actions** (Button in MoreActions; `src/features/build-tools/BuildToolView.tsx:170`): The toolbar buttons that did not fit
- **M063 Maven / Gradle node menu** (Right-click a node; `src/features/build-tools/BuildToolView.tsx:548`): {if config: Run '‹config.name›' ; Debug '‹config.name›' ; ———} ; {if node.kind === "runConfig": Edit Configuration… `run.editConfigs` [⌃⌥⇧R]} ; {if node.kind === "runConfig": Create Run Configuration…} ; {if node.kind === "mavenProject": Unlink Maven Projects `maven.unlinkProjects`} ; {if node.kind === "mavenProject": Open pom.xml ; Reload All Maven Projects `maven.reload` ; Generate Sources and Update Folders `maven.generateSources` ; Execute Maven Goal… `maven.executeGoal` ; Analyze Dependencies… `maven.analyzeDependencies`} ; {if node.kind === "dependencies": Analyze Dependencies… `maven.analyzeDependencies`} ; {if file: Open ‹file.split("/").pop()›} ; {if node.project.path === ":": Unlink Gradle Project `gradle.unlinkProjects`} ; {if node.kind === "gradleProject": Reload Gradle Project `gradle.reload` ; Execute Gradle Task… `gradle.executeTask` ; Analyze Dependencies… `gradle.analyzeDependencies`} ; {if node.kind === "dependency": Jump to Source [F4 fixed text] ; Copy Coordinates} ; {if contributed.length: {if items.length: ———} ; {if contexts.length === nodes.length: →buildNodeMenuItems else }}
- **M064 Dependency menu** (Right-click a dependency; `src/features/build-tools/DependencyAnalyzer.tsx:509`): {if pom: Jump to Source} ; {if exclusionFor(usage): Exclude} ; Copy Coordinates
- **M065 Dependency analyzer options** (Eye button; `src/features/build-tools/DependencyAnalyzer.tsx:551`): Show GroupId ✓
- **M066 sbt node menu** (Right-click a node; `src/features/build-tools/SbtView.tsx:131`): {if config: Run '‹config.name›'} ; {if node.kind === "runConfig": Edit Configuration… `run.editConfigs` [⌃⌥⇧R]} ; {if node.kind === "runConfig": Create Run Configuration…} ; {if node.project.root: Open build.sbt} ; {if node.project.root: Unlink sbt Project `sbt.unlinkProjects`} ; {if node.kind === "project": Reload sbt Projects `sbt.reload`}

#### Build

- **M061 Build menu** (Arrow beside Build in the toolbar; `src/features/build/BuildMenu.tsx:90`): {if open: →buildMenuItems else }

#### Problems, Find Usages, Hierarchy

- **M067 Hierarchy tab menu** (Right-click a tab; `src/features/code-insight/HierarchyView.tsx:133`)
  - Close Tab ; Close All Tabs ; Close Other Tabs
  - Unpin Tab / Pin Tab
- **M068 Problem menu** (Right-click a problem; `src/features/code-insight/ProblemsView.tsx:556`)
  - Show Quick Fixes [⌥↩] ; Jump to Source [F4 fixed text]
  - Copy Problem Description [⌘C] ; →inspectionMenu ; →menuGroupItems
- **M069 Usages tab menu** (Right-click a tab; `src/features/code-insight/UsagesView.tsx:124`): the items of M067
- **M070 Usage menu** (Right-click a usage; `src/features/code-insight/UsagesView.tsx:494`): {if jumpTo: Jump to Source [F4 fixed text] ; ———} ; Include / Exclude [⌫ fixed text]
- **M071 Recent Find Usages** (Action Recent Find Usages; `src/features/code-insight/index.ts:56`): each recentUsageSearches() → search.symbol ? formatMessage(tx("Usages of '{symbol}'"), { … [→basename:‹search.line + 1› fixed text]

#### Find, Structure, Bookmarks

- **M227 Bookmark list menu** (Right-click a list; `src/features/search/bookmarks/BookmarksView.tsx:508`)
  - New List… ; Rename List… [F2 fixed text] ; Make Default
  - Delete List !danger (from listMenu, src/features/search/bookmarks/BookmarksView.tsx:419)
- **M228 Bookmarks menu (empty area)** (Right-click below the tree; `src/features/search/bookmarks/BookmarksView.tsx:524`): {if group.open && node.node.path: Jump to Source} ; {if items.length: ———} ; {if toggle: toggle.label} ; {if remove: remove.label !danger}
- **M229 Bookmark menu** (Right-click a bookmark; `src/features/search/bookmarks/BookmarksView.tsx:538`)
  - {if node.kind !== "list" && node.kind !== "folder": Jump to Source} ; {if node.kind === "mark" && targets.length === 1: Rename… [F2 fixed text]} ; {if bookmarkNodes.length: Move to Another List ▸ { moveMenu(bookmarkNodes, lists) }}
  - Delete ‹bookmarkTargets.length› Bookmarks / Delete Bookmark !danger
- **M234 Find tab menu** (Right-click a tab; `src/features/search/find/FindToolWindow.tsx:107`): the items of M067
- **M235 Find result menu** (Right-click a result; `src/features/search/find/FindToolWindow.tsx:376`)
  - {if _n?.kind === "match" && at: →menuGroupItems} ; Include / Exclude [⌫ fixed text] ; {if replaceMode: Replace Selected ; Preview Replacement}
  - Export to Text File… `find.exportToTextFile`
- **M236 View Options** (Button in StructureViewOptions; `src/features/search/structure/StructureView.tsx:369`): {if showMenu: →viewOptionItems else }
- **M237 View Options** (Button in FileStructureDialog; `src/features/search/structure/StructureView.tsx:659`): {if !markdown: Sort Alphabetically ✓ ; {if python || inheritedSupported: Methods by Defining Type ✓} ; ———} ; Narrow down on typing ✓

#### TODO

- **M271 TODO filters** (Button in TodoToolbar; `src/features/todo/TodoView.tsx:557`): →todoFilterChoices ; Filter by Keyword ▸ { patterns.map(({ id, keyword }) => ({ id, label: keyword, verbatim: tru… } ; ——— ; Edit Filters…
- **M272 TODO menu** (Right-click a TODO; `src/features/todo/TodoView.tsx:882`)
  - Jump to Source [F4 fixed text] OR Jump to Source [F4 fixed text]
  - →copyTodoActions (from todoContextMenuItems, src/features/todo/TodoView.tsx:296)

#### Logcat

- **M175 Logcat filter history** (Arrow in the filter field; `src/features/logcat/LogcatView.tsx:269`)
  - each history → entry
  - Clear History (from historyItems, src/features/logcat/LogcatView.tsx:118)

#### Python Packages

- **M194 Add package** (+ in the toolbar; `src/features/python-packages/PackagesView.tsx:335`): Install from Version Control… ; Install from Disk…
- **M195 Package menu** (Right-click a package; `src/features/python-packages/PackagesView.tsx:374`): {if r.kind === "installed": {if r.latest: Upgrade to ‹r.latest›} ; Uninstall else Install}

#### Profiler

- **M187 Call tree menu** (Right-click a call; `src/features/profiler/ProfilerView.tsx:292`): Focus on Subtree

#### Inspection results

- **M048 Duplicate menu** (Right-click a duplicate; `src/features/analysis/DuplicatesView.tsx:159`): Show Diff [⌘D]
- **M049 Inspection result menu** (Right-click a result; `src/features/analysis/InspectionView.tsx:413`): {if n.kind === "problem": Jump to Source [F4 fixed text] ; Show Quick Fixes [⌥↩] ; ———} ; Include / Exclude [⌫ fixed text] ; →inspectionMenu

#### Remote Host

- **M095 Remote file menu** (Right-click a remote file; `src/features/deployment/RemoteHostView.tsx:452`)
  - Upload Files… ; Upload Folder… ; Open ; {if target.kind === "deployment" && hasProject: Download to Project} ; Download to… ; {if canSyncWithLocal: Sync with Local… ; Compare with Local Version} ; {if sshConfigId: ——— ; Start SSH Session in Directory}
  - New Folder… ; Rename… ; Delete… !danger
  - Refresh ; Copy Path (from menuFor, src/features/deployment/RemoteHostView.tsx:249)

#### Settings

- **M243 Settings page menu** (Right-click a page in the tree; `src/features/settings/dialog/SettingsDialog.tsx:410`): Copy Settings Path
- **M244 Keymap scheme menu** (Gear; `src/features/settings/keymap/KeymapPage.tsx:463`): Duplicate… ; Import IntelliJ IDEA Keymap… ; Export Keymap as JSON… ; Rename… ; Restore Defaults ; {if isCustom: ——— ; Delete !danger} (from gearMenu, src/features/settings/keymap/KeymapPage.tsx:378)
- **M245 Keymap action menu** (Double-click an action; `src/features/settings/keymap/KeymapPage.tsx:563`)
  - Add Keyboard Shortcut ; Add Mouse Shortcut
  - {if bindings.length: each bindings → Remove →formatBinding else Remove}
  - {if shortcutParent(action.id, draft.overrides): Stop Inheriting Shortcuts} ; Reset Shortcuts (from menuFor, src/features/settings/keymap/KeymapPage.tsx:402)
- **M246 Keymap action menu (keyboard)** (↩ on an action; `src/features/settings/keymap/KeymapPage.tsx:567`): the items of M245
- **M247 Keymap action menu** (Right-click an action; `src/features/settings/keymap/KeymapPage.tsx:573`): the items of M245
- **M250 Module: Add** (+ in Modules; `src/features/settings/languages/ProjectStructurePage.tsx:1015`)
  - New Module… ; Add Module Overrides… ; Import Module from Existing Sources…
  - #Framework ; each FACET_KINDS → FACET_LABELS[kind]
- **M251 Library roots: Add** (+ in the library; `src/features/settings/languages/ProjectStructurePage.tsx:1321`): JAR or Directory… ; Add Folder… ; Attach Sources… ; Attach Source Folder…
- **M252 Library: New** (+ in Libraries; `src/features/settings/languages/ProjectStructurePage.tsx:1494`): JAR or Directory… ; Classes Folder…
- **M253 Facet: Add** (+ in Facets; `src/features/settings/languages/ProjectStructurePage.tsx:1772`): each FACET_KINDS → FACET_LABELS[kind]
- **M254 SDK: Add** (+ in SDKs; `src/features/settings/languages/ProjectStructurePage.tsx:2153`): Download JDK… ; each SDK_KINDS → Add JDK from Disk… / Add ‹SDK_TYPES[kind].name› from Disk…
- **M255 Python package menu** (Right-click a package; `src/features/settings/languages/PythonInterpreterPage.tsx:232`): Upgrade ; Uninstall
- **M256 Interpreter menu** (Right-click an interpreter; `src/features/settings/languages/PythonInterpretersPage.tsx:88`)
  - Set as Project Interpreter ; Show Paths for Selected Interpreter
  - Remove Interpreter !danger
- **M258 Deployment server menu** (Right-click a server; `src/features/settings/pages/DeploymentBody.tsx:864`)
  - Add ▸ { target?.kind === "group" ? addItemsFor(target.id) : addItems } ; {if server: Duplicate ; →defaultItem} ; {if target?.kind === "group": →defaultItem}
  - Remove
- **M259 Deployment: Add** (+ in Servers; `src/features/settings/pages/DeploymentBody.tsx:886`): Server ; Server Group (from addItemsFor, src/features/settings/pages/DeploymentBody.tsx:849)
- **M260 Deployment menu (empty area)** (Right-click below the list; `src/features/settings/pages/DeploymentBody.tsx:914`): Add ▸ { addItems }
- **M261 Colour scheme menu** (Gear; `src/features/settings/pages/editor/ColorSchemeBody.tsx:2320`): Import… ; Export… ; Restore ; {if customs[id]: ——— ; Delete… !danger} (from schemeMenu, src/features/settings/pages/editor/ColorSchemeBody.tsx:2292)
- **M262 Inspection profile menu** (Gear; `src/features/settings/pages/editor/InspectionsBody.tsx:352`)
  - Duplicate… ; Copy to Project… / Copy to IDE… ; Rename…
  - Import Profile… ; Export Profile…
  - Restore Defaults ; Reset to Empty ; {if isCopy: ——— ; Delete !danger}
- **M263 Overwrite Settings** (Button in SyncNowRow; `src/features/settings/pages/settingsSync.tsx:57`): Overwrite This Computer's Settings… `file.syncSettingsReplaceLocal` ; Overwrite Repository Settings… `file.syncSettingsReplaceRemote`
- **M264 Installed shells** (Button in ShellPathRow; `src/features/settings/pages/tools.tsx:211`): each shells → p ✓
- **M265 Macros** (Button in MacroButton; `src/features/settings/pages/tools.tsx:674`): each EXTERNAL_TOOL_MACROS → m.name

#### Viewers and Markdown

- **M328 Image viewer menu** (Right-click an image file; `src/features/viewers/ImageViewer.tsx:421`)
  - Copy Image `image.copyImage`
  - Show Chessboard `image.toggleChessboard` ; Show Grid `image.toggleGrid`
  - Zoom In `image.zoomIn` [⌘=] ; Zoom Out `image.zoomOut` [⌘-] ; Actual Size `image.actualSize` [⌘/] ; Fit Zoom to Window `image.fitToWindow` ; Show Color Picker `image.showColorPicker` (from CONTEXT_MENU, src/features/viewers/ImageViewer.tsx:43)
- **M329 Markdown layout** (Layout button (narrow); `src/features/viewers/markdown/MarkdownLayoutActions.tsx:71`): each views → ? `v.action`

#### HTTP Client and Endpoints

- **M161 Response body menu** (Right-click the body; `src/features/http-client/HttpClientView.tsx:154`): →copyMenuFor ; {if items.length: ———} ; Copy Response Body* `http.copyResponseBody` ; Save Response Body* `http.saveResponseBody`
- **M162 New Flow** (Button in FlowsSection; `src/features/http-client/api/ui/FlowsSection.tsx:438`): Empty Flow ; {if maybeBrowserTraffic(): Record in Browser} ; {if maybeAgentsService(): Ask Claude to Cover the Rest}
- **M163 Environment menu** (Environment button; `src/features/http-client/api/ui/HttpEditor.tsx:475`): {if names.length: #Environment ; No Environment ✓ ; each names → name ✓} ; {if sources.length > 1: #Environment file ; each sources → s.label ✓} ; {if names.length: ———} ; Reload Environments ; Add Environment to Public File ; Add Environment to Private File (from environmentItems, src/features/http-client/api/environmentMenu.ts:13)
- **M164 HTTP page: More** (⋮ in the page head; `src/features/http-client/api/ui/HttpEditor.tsx:482`): {if isFlow: Save as Test…} ; Show Waterfall ; {if profile: Save the Profile in the Flow} ; Convert to cURL and Copy ; {if environments.length: ——— ; →environmentItems} (from more, src/features/http-client/api/ui/HttpEditor.tsx:268)
- **M165 Row menu without ask field** (Right-click a flow or request row; `src/features/http-client/api/ui/Parts.tsx:440`): ‹items›
- **M166 Row menu with ask field** (Right-click a flow or request row (agents on); `src/features/http-client/api/ui/Parts.tsx:448`)
  - each (asking.actions ?? NO_ACTIONS) → a.label
  - ‹items›
- **M167 Request: More** (⋮ in the request head; `src/features/http-client/api/ui/RequestEditor.tsx:258`): Save as Flow ; Show Waterfall
- **M168 Request file menu** (Right-click a request file; `src/features/http-client/api/ui/RequestFilesSection.tsx:74`): Open ; Open Source
- **M169 Pick a Request** (Button in AskBanner; `src/features/http-client/api/ui/SendState.tsx:192`): each entries() .filter((e) => route… → routeName(e)
- **M170 .http toolbar menu** (Button above an .http file; `src/features/http-client/editor.tsx:334`): Add Environment to Public File `http.addPublicEnvironment` ; Add Environment to Private File `http.addPrivateEnvironment`
- **M172 Endpoints filters** (Module, type and framework filters; `src/features/http-client/endpointsWindow/EndpointsView.tsx:266`): each entries → e ✓

#### Comments

- **M073 Rendered page menu** (Right-click a rendered Markdown or HTML page; `src/features/comments/RenderedLayer.tsx:462`)
  - {if copyMenuFor(e.target): } ; {if items.length: ———} ; Comment… `comments.add` [⌘⌥M]
  - Next Comment `comments.next` [⌘⌥Down] ; Previous Comment `comments.previous` [⌘⌥Up] ; Show All Comments `comments.showAll`

#### Factory (board, task, design, manage, setup, Azure)

- **M097 Board card menu** (Right-click a card; `src/features/factory/board/Board.tsx:304`): →outsideMenu({if above: Open Parent →nameOf} ; {if below.length: Sub-tasks ▸ { below.map((c): MenuItem => ({ label: taskTitle(c), verbatim: true, run… }} ; {if refused && !(fixed && !offline): Try Again} ; {if commentCount(card): Show Comments else }) OR →reviewMenu OR Open ; {if known && isFollowable(known, card): →followItem else } ; {if above: Open Parent →nameOf} ; {if below.length: Sub-tasks ▸ { below.map((c): MenuItem => ({ label: taskTitle(c), verbatim: true, run… }} ; {if refused && !(fixed && !offline): Try Again} ; {if pr: Open Pull Request} ; {if ticket: Open →ticketOf in Jira} ; {if issue: Open ‹issue.label›} ; {if commentCount(card): Show Comments else } ; ——— ; Copy Name OR Open ; Ask the Lead About ‹nameOf(card)› [⌘L] ; {if above: Open Parent →nameOf} ; {if below.length: Sub-tasks ▸ { below.map((c): MenuItem => ({ label: taskTitle(c), verbatim: true, run… }} ; {if refused && !(fixed && !offline): Try Again} ; {if pr: Open Pull Request} ; {if ticket: Open →ticketOf in Jira} ; {if issue: Open ‹issue.label›} ; {if commentCount(card): Show Comments else } ; ——— ; Copy Name ; {if closed: Reopen else } OR Open ; each busy → Open →taskName, which holds a Builder ; {if ask && !fixed: →answers} ; {if known && isFollowable(known, card): →followItem else } ; Ask the Lead About ‹nameOf(card)› [⌘L] ; {if above: Open Parent →nameOf} ; {if below.length: Sub-tasks ▸ { below.map((c): MenuItem => ({ label: taskTitle(c), verbatim: true, run… }} ; {if refused && !(fixed && !offline): Try Again} ; {if pr: Open Pull Request} ; {if ticket: Open →ticketOf in Jira} ; {if issue: Open ‹issue.label›} ; {if commentCount(card): Show Comments else } ; ——— ; {if at ‹ 0 || planned.length ‹ 2: else Do First ; Move Up ; Move Down ; ———} ; Priority ▸ { PRIORITIES.map(([priority, label]): MenuItem => ({ label, checked: car… } ; {if isParent(card): else Size ▸ { SIZES.map(([size, label]): MenuItem => ({ label, checked: card.size ==… } ; →repositoryItem} ; Links to Other Tasks… ; ——— ; Copy Name ; →asideItem (from cardMenu, src/features/factory/board/menu.ts:176)
- **M098 Factory browser: More** (⋮ in the bar; `src/features/factory/board/BrowserView.tsx:321`): each SIZES → tx(s.name) + t("factory.comma") + s.width ✓
- **M099 Start a Task's Result** (Button in Nothing; `src/features/factory/board/BrowserView.tsx:463`): each tasks → titleOf(shown, factory, tx)
- **M100 Choose What to Watch** (Button in App; `src/features/factory/board/BrowserView.tsx:537`): each running → titleOf(one, factory, tx) ✓ ; {if startable.length: ———} ; each startable → startLabel(one, tx)
- **M101 Standup range and day** (Buttons in the Standup head; `src/features/factory/board/Standup.tsx:83`)
  - each range ✓
  - #Earlier Standups ; each day ✓
- **M102 Jira and Azure DevOps** (Button in SyncButton; `src/features/factory/board/Sync.tsx:93`): {if open: ‹outsideSources(factory).map((s): MenuItem => { const n = counts[s.id] …› ; {if outsideSources(factory).length: ———} ; Read Now ; Mark Everything as Seen else }
- **M103 Team member menu** (Right-click a member; `src/features/factory/board/Team.tsx:307`): Open ; {if to: →followItem} ; {if m.task === null: else Open →taskName} ; Ask the Lead About →personLabel ; {if m.role === "lead" || m.state === "gone": else ——— ; Replace} (from memberMenu, src/features/factory/board/Team.tsx:244)
- **M104 Team member menu (page)** (⋮ on the member page; `src/features/factory/board/Team.tsx:446`): ‹memberMenu(m, tx, factory).slice(1)›
- **M105 Filter by Repository** (Button in RepositoryFilter; `src/features/factory/board/Tools.tsx:101`): {if open: →repositoryFilterItems else }
- **M106 Filter Cards** (Button in BoardTools; `src/features/factory/board/Tools.tsx:302`): {if filtering: →filterItems else }
- **M107 More Pages** (Button in WorkBar; `src/features/factory/board/WorkBar.tsx:193`): {if more: each tabs .filter((t) => over.has(t… → t.title ; {if over.size: ———} ; Plan ; {if factory.kind.surface === "game" && getAction("game…: Game} ; ‹(more ? entries : []).flatMap(({ id }): MenuItem[] => { const itself =…› ; {if more && getAction("browser.show") && part?.view !=…: Show the Browser} ; Team else }
- **M108 Design book entry menu** (⋮ on an entry; `src/features/factory/design/BookView.tsx:225`)
  - Open on the Canvas ; Compare Versions
  - {if entry.state === "retired": Use Again else Retire} (from more, src/features/factory/design/BookView.tsx:197)
- **M109 Canvas: Add** (+ in the canvas tools; `src/features/factory/design/CanvasView.tsx:151`): Add From Files… ; {if page === WHOLE_BOOK: else Empty Frame} (from addItems, src/features/factory/design/CanvasView.tsx:63)
- **M110 Canvas: Zoom** (Zoom value in the canvas tools; `src/features/factory/design/CanvasView.tsx:152`)
  - Zoom In ; Zoom Out ; Actual Size
  - Fit Page ; Fit Selection (from zoomItems, src/features/factory/design/CanvasView.tsx:47)
- **M111 Page canvas menu** (Right-click a page canvas; `src/features/factory/design/CanvasView.tsx:233`): {if node: →frameItems else →addItems ; ——— ; →zoomItems}
- **M112 Book canvas menu** (Right-click the book canvas; `src/features/factory/design/CanvasView.tsx:306`): {if entry: Comment [C fixed text] ; Show in the Book else →addItems ; ——— ; →zoomItems}
- **M113 Comments filter** (Button in Comments; `src/features/factory/design/CommentsPanel.tsx:61`): Everyone ✓ ; each authors → tx(calledIn(a, members)) ✓
- **M114 Model** (Button in Refused; `src/features/factory/follow/Note.tsx:247`): each models → modelName(m)
- **M115 More about the task or member** (⋮ on the follow page; `src/features/factory/follow/Task.tsx:116`): {if !card: Open the Plan ; ——— ; Stop Following `factory.follow.stop` else Open the Task ; Edit There ; {if fixed || card.state === "done": else ——— ; {if canHold(member) && (member.role === "builder" || m…: Give It to Another Tester / Give It to Another Builder} ; Set the Task Aside} ; ——— ; Stop Following `factory.follow.stop`}
- **M116 Question: which task** (Button on a question; `src/features/factory/manage/Edits.tsx:330`): each tasks → taskTitle(c)
- **M117 Show Health of** (Button in Period; `src/features/factory/manage/Health.tsx:105`)
  - →itemOf ; →itemOf
  - {if retros.length > 0: #Look-backs ; ‹retros.map(backOf)› ; ——— else } ; →itemOf ; →itemOf ; →itemOf
- **M118 Set All To…** (Button in SetAll; `src/features/factory/manage/TeamPage.tsx:272`): each models → modelName(m)
- **M119 Rule menu** (⋮ on a rule; `src/features/factory/manage/health/Rules.tsx:322`): {if menu: →items else }
- **M120 Suggestion menu** (⋮ on a suggestion; `src/features/factory/manage/health/SuggestionRow.tsx:192`): Items given by the suggestion
- **M121 Repository menus** (Buttons on a repository (6 menus); `src/features/factory/manage/repositories/ask.ts:125`)
  - (1) Add a Repository: #Known, not in the list ; each known
  - By Its Name… ; …
  - (2) A repository: Open ; Ask the Architect About It
  - Change What It Is… ; Change Its Owner… ; Let the Team Work Here… / Stop Work Here
  - Not Connected With ‹home›
  - (3) Not right?: Say What It Is… ; Another Owner…
  - (4) No access: Ask Its Owner… ; Sign In With Another Account… ; Try Again
  - Leave It Out
  - (5) A link: each repository
  - Not Used Any More ; Ask the Architect to Look Closer
  - (6) Unread: Read It ; Never Read It
- **M122 Setup fact menu** (Click a value; `src/features/factory/setup/page/Facts.tsx:176`): {if menu.fact === "finish": →finishItems else →limitItems}
- **M123 More Actions** (Button in SetupHead; `src/features/factory/setup/page/SetupHead.tsx:321`): {if more: Read Again ; Show the Files It Adds… ; ——— ; Forget What Was Found… else }
- **M124 Sign In** (Button when several trackers; `src/features/factory/setup/page/StartPage.tsx:124`): each tracker that needs a sign-in
- **M125 Plan card menu** (Right-click a plan card; `src/features/factory/setup/plan/PlanBoard.tsx:150`)
  - Show Where It Came From OR Show Where It Came From
  - Take Off the Board OR Show Where It Came From
  - {if isOthers(found): else {if team: Leave It Alone else Hand to Team}} ; {if team: Do First} ; Same as Another Card…
  - Take Off the Board (from planMenu, src/features/factory/setup/plan/planMenus.ts:30)
- **M126 Which card is the same work?** (Plan card menu, Same As…; `src/features/factory/setup/plan/planMenus.ts:19`): each others → other.key ? `${other.key} ${withoutName(other.key, other.tit…
- **M127 Comment: More** (⋮ on a comment; `src/features/factory/shared/CommentCard.tsx:236`): The comment's secondary actions, given by the place that shows it
- **M128 More for This Reply** (Button in DraftMenu; `src/features/factory/shared/CommentThread.tsx:292`): {if c.source === "pullRequest" && c.thread: Post and Resolve} ; Discard !danger
- **M129 More for This Message** (Button in MessageMenu; `src/features/factory/shared/Message.tsx:530`)
  - {if message.author === "You": Edit} ; {if task === null: else Make This a Linked Task ; Add as Criterion}
  - Copy Text ; {if task === null: else Copy Link to This Message} (from useMessageItems, src/features/factory/shared/Message.tsx:472)
- **M130 Where this comment goes** (Button in Where; `src/features/factory/shared/WriteBox.tsx:154`): each all → {obj { ...d, verbatim: true, checked: d.id === to, run:…}
- **M131 Filter the activity** (Button in ActivityFilter; `src/features/factory/task/ActivityFilter.tsx:120`): #By whom ; each people → name ✓ ; {if history: ——— ; #Kind of event ; each events → KINDS[kind] ✓} ; {if on: ——— ; Show Everything}
- **M132 Change comment menu** (Right-click a comment thread; `src/features/factory/task/ChangesThread.tsx:116`): {if view.askLead: Ask the Lead About This Comment} ; ‹rest.flatMap((a): MenuItem[] => [ ...(a.separatorBefore ? [{ kind: "se…›
- **M133 Coverage row menu** (Right-click a row; `src/features/factory/task/CoveragePane.tsx:260`): Jump to Source ; Show in Editor
- **M134 Move It in Jira** (Button in JiraStatusRow; `src/features/factory/task/Details.tsx:852`): each moves → m.to?.name ?? m.name
- **M135 Change the link** (Button in Change; `src/features/factory/task/LinksPage.tsx:193`)
  - {if link.task === null: else each CHOICES.filter((k) => k !== li… → WORD[k]}
  - Remove This Link
- **M136 Reword the overview, and more** (Button in useWords; `src/features/factory/task/OverviewText.tsx:408`)
  - #off ?? tx("Ask the Lead to reword it") ; each TONES → label ✓ ; Say How It Should Read…
  - {if overview?.reworded: Put the Lead's First Wording Back} ; Copy
- **M137 How much it matters** (Button in TagOf; `src/features/factory/task/ReviewFindings.tsx:231`): each ORDER → TAGS[t].label ✓
- **M138 Your vote** (Button in Foot; `src/features/factory/task/ReviewFindings.tsx:477`): each VOTES → label ✓
- **M139 More About This Pull Request** (Button in Head; `src/features/factory/task/ReviewPage.tsx:156`)
  - Open on the Pull Request ; Open Its Changes ; Run the Pre-review Again
  - Stop Reviewing
- **M140 Task page: More** (⋮ in the task head; `src/features/factory/task/TaskHeader.tsx:197`): The board card's menu for this task, without Open
- **M141 Show usage of** (Button in Scope; `src/features/factory/task/UsagePage.tsx:703`): Whole Task ✓ ; each rows → nameIn(rows, r.member) ✓
- **M142 Repository for the first work** (Click the repository; `src/features/factory/task/firstWork/choose.ts:16`)
  - each known → name ✓
  - By Its Address… ; From a Folder… (from repositoryItems, src/features/factory/shared/repositoryMenu.ts:32)
- **M143 Copy menu of a task** (Copy button; `src/features/factory/task/menu.ts:250`): →copy ; →copy ; →files

#### Game

- **M144 Game view menu** (⋮ in a game view; `src/features/game/parts.tsx:59`): {if views.length > 1: each views → VIEWS[v] ✓} ; {if views.length > 1: ———} ; Run Saved Changes by Themselves ✓

#### Plugins

- **M177 Plugin menu** (Right-click a plugin; `src/features/plugins/PluginsPage.tsx:271`)
  - Disable Globally ; Disable for This Project
  - Enable Only for This Project OR Enable for This Project ; Disable Globally OR Disable for This Project ; Enable Globally OR Enable Globally ; Enable for This Project (from scopeMenuItems, src/features/plugins/PluginsPage.tsx:475)
- **M178 Plugin: Disable options** (Arrow of the Enable button; `src/features/plugins/PluginsPage.tsx:890`): the items of M177
- **M179 Plugins: Sort By** (Sort link in Marketplace; `src/features/plugins/PluginsPage.tsx:1758`): #Sort By ; relevance ; downloads ; name ; rating ; updatedAt ; publishedAt
- **M180 Plugins: gear** (Gear in the page head; `src/features/plugins/PluginsPage.tsx:1771`)
  - Update All Plugins (‹updates›) / Update All Plugins
  - Install Plugin from Disk… ; Install Plugin from Package File… ; Plugin Repository… ; {if actions.canImport: ——— ; Import Theme from JetBrains IDE… ; Import IntelliJ Theme from File…}
  - Disable All Downloaded Plugins ; Enable All Downloaded Plugins
  - Rescan Plugins (from gearMenu, src/features/plugins/PluginsPage.tsx:1205)
- **M184 Change review: View Options** (Eye button; `src/features/plugins/views/ChangeReview.tsx:391`)
  - #Group By ; Directory ✓
  - Show Diff Preview ✓
- **M185 Plugin list item menu** (Right-click an item; `src/features/plugins/views/PluginView.tsx:393`): Items given by the plugin
- **M186 Plugin table row menu** (Right-click a row; `src/features/plugins/views/PluginView.tsx:590`): {if table.editable: ‹contributed› ; {if contributed.length: ———} ; Insert Row Above ; Insert Row Below ; ——— ; Delete ‹rows.length› Rows / Delete Row !danger else ‹itemMenu?.(String(row))›}

#### .NET

- **M096 Assembly node menu** (Right-click a node; `src/features/dotnet/assembly/AssemblyView.tsx:160`): Decompile* `dotnet.assembly.decompile` ; Show Il* `dotnet.assembly.showIl`

#### Notebook

- **M176 Notebook cell menu** (Right-click a cell; `src/features/notebook/NotebookEditor.tsx:538`): {if text: →copyMenuFor ; ———} ; Split Cell `notebook.splitCell` ; Merge Cell Above `notebook.mergeCellAbove` ; Merge Cell Below `notebook.mergeCellBelow`

#### Remote Development

- **M196 Remote process menu** (Right-click a process; `src/features/remote-dev/RemoteResources.tsx:198`)
  - Show Remote Host Resources `remote.showResources` ; {if session.target.kind === "devContainer": Change Limits…} ; {if devLimits?.configPath: Open Dev Container Configuration} ; Reload Environment `remote.reloadEnvironment`
  - Disconnect from Remote Host `remote.disconnect` ; Stop Remote Backend `remote.stopBackend`

#### Vim

- **M330 Vim action menu** (Right-click a row; `src/features/vim/ActionList.tsx:167`)
  - Copy Action ID ; {if entry.ideaIds.length: Copy IDEA Action ID}
  - Run Action

#### Welcome

- **M332 Project actions** (Button in Header; `src/features/welcome/FrontPage.tsx:104`)
  - Open ; {if remote: Open in New Window else Open in New Window `file.openInNewWindow`} ; →projectFileMenu
  - →projectAppearanceMenu ; {if listed: →listMenu} (from recentMenu, src/features/welcome/projectMenu.tsx:217)
- **M333 Recent project menu** (Right-click a project; `src/features/welcome/ProjectRows.tsx:107`): ‹list.menu(entry)›
- **M334 Recent project menu** (⋮ on a project; `src/features/welcome/ProjectRows.tsx:189`): ‹list.menu(entry)›
- **M335 Settings** (Button in WelcomeTools; `src/features/welcome/WelcomeTools.tsx:40`)
  - Settings… `file.settings` [⌘ or ] ; Keymap… `settings.keymap` ; Install Plugin from Disk… `plugins.installFromDisk`
  - app.action.keymapReference `help.keymapReference` ; app.action.showLog `help.showLog` ; app.action.checkForUpdates `app.checkForUpdates`
  - app.action.about `app.about`
- **M336 More Actions** (Button in ListActions; `src/features/welcome/WelcomeView.tsx:177`)
  - {if actions.has("factory.setup.new"): New Factory Project `factory.setup.new` ; ———} ; New File `file.newUntitled` ; Open File `file.openFile`
  - New Workspace… `workspace.create` ; Open Workspace… `workspace.open`
  - Import Recent Projects from JetBrains IDE… `file.importJetBrainsRecentProjects`
- **M337 Recent project menu (keyboard)** (Shift+F10; `src/features/welcome/useProjectList.ts:130`): {if current: →menu else }

### 3.2 What other features add to these menus

`registerMenuGroup` puts items into a named menu; `registerMenuSlotItem` into a slot; `headerMenu` and `titleMenu` fill a tool window's ⋮ and title menu. Menu names: `editor`, `editorTab`, `editorGutter`, `projectView`, `changes`, `gitLogChanges`, `new`, `openIn`, `copyPath`, `copyPasteSpecial`, `selectIn`, `stopProcess`.

| Adds | Into | Where | Items |
| --- | --- | --- | --- |
| agents.askBox | registerContextMenuHeader | `src/features/agents/askBox/index.ts:77` | one action: given at run time |
| agents.copyAgentReference | copyPath | `src/features/agents/copyReference.ts:87` | Agent Reference |
| headerMenu | headerMenu | `src/features/agents/index.ts:364` | ‹theirs.flatMap((items): MenuItem[] => [...items, { kind: "separator" }…› ; Automations… agents.automations ; {if docked && !phone: Show Agent Session Usage agents.showUsage} ; Observability… agents.openObservability ; Automated Runs ▸ { Latest & Active agents.automatedRunsAttention ; Show All agents.automatedRunsAll ; Hide All agents.automatedRunsHidden } ; {if phone: Sort By ▸ { Created agents.sortByCreated ; Updated agents.sortByUpdated }} ; ——— ; Import Sessions… agents.importSessions ; {if phone: else ——— ; Swarm Settings file.settings [Meta+,] ; Agent Settings file.settings [⌘ or ]} (from useAgentsHeaderMenu, src/features/agents/taskActions.ts:60) |
| registerMenuSlotItem | commitMessage | `src/features/agents/index.ts:561` | one action: Generate Commit Message… |
| agents.send | editor, editorTab, projectView | `src/features/agents/index.ts:583` | {if paths.length && agentsHere() && (!paths.some(isVir…: Send to Agent agents.sendToAgent else } |
| headerMenu | headerMenu | `src/features/analysis/index.ts:48` | Group by Severity ✓ ; Autoscroll to Source ✓ (from useInspectionHeaderMenu, src/features/analysis/InspectionView.tsx:93) |
| app.newModule | new | `src/features/app/index.ts:47` | {if useProject.getState().project: Module… project.newModule else } |
| build.module | projectView | `src/features/build/index.ts:320` | {if ctx.paths.length === 1 && useProject.getState().pr…: Build Module build.buildModule else } |
| build.compileFile | editor, editorTab, projectView | `src/features/build/index.ts:331` | Recompile '→basename' build.compileFile [⌘⇧F9] |
| headerMenu | headerMenu | `src/features/build-tools/index.ts:197` | Show Basic Phases Only maven.toggleBasicPhasesOnly |
| gradle.analyzeDependencies | editor, editorTab, projectView | `src/features/build-tools/index.ts:348` | Analyze Dependencies… gradle.analyzeDependencies |
| maven.analyzeDependencies | editor, editorTab, projectView | `src/features/build-tools/index.ts:362` | Analyze Dependencies… maven.analyzeDependencies ; {if isRemoteWindow(): else Open settings.xml maven.openSettingsXml} |
| spring.editStarters | editor, editorTab, projectView | `src/features/build-tools/index.ts:378` | {if path: Edit Starters… spring.editStarters else } |
| maven.addFileAsProject | projectView | `src/features/build-tools/unlinkedPom.ts:47` | Add as Maven Project maven.addFileAsProject |
| codeInsight.eslint | editor | `src/features/code-insight/index.ts:100` | each [ ["eslint", "code.fixEslintPr… → ? action! |
| headerMenu | headerMenu | `src/features/code-insight/index.ts:124` | #Sort By ; Severity ✓ ; Name ✓ ; ——— ; Group by Inspection ✓ ; ——— ; Show Preview ✓ ; Autoscroll to Source ✓ ; ——— ; TypeScript Project Errors (tsc --watch) ✓ (from useProblemsHeaderMenu, src/features/code-insight/ProblemsView.tsx:110) |
| headerMenu | headerMenu | `src/features/code-insight/index.ts:137` | Preview Source ✓ ; Autoscroll to Source ✓ ; Open Results in New Tab ✓ (from useUsagesHeaderMenu, src/features/code-insight/UsagesView.tsx:543) |
| comments.editor | editor | `src/features/comments/index.ts:86` | {if ctx.paths.length === 1 && ctx.line !== undefined: Comment… comments.add [⌘⌥M] else } |
| headerMenu | headerMenu | `src/features/coverage/index.ts:32` | Always Select Opened File ✓ ; Navigate with Single Click ✓ (from useCoverageHeaderMenu, src/features/coverage/viewOptions.ts:34) |
| headerMenu | headerMenu | `src/features/database/index.ts:202` | Separate Procedures and Functions db.separateProceduresAndFunctions ; Show Table Comments db.showTableComments ; Show Table Sizes db.showTableSizes (from useDatabaseHeaderMenu, src/features/database/index.ts:151) |
| database.runSqlScript | projectView | `src/features/database/index.ts:441` | Run SQL Script db.runSqlScriptFile |
| debugger.evaluate | editor | `src/features/debugger/index.ts:138` | Evaluate Expression… debug.evaluate [⌥F8] ; Add Inline Watch debug.addInlineWatch ; {if canTraceStream(s): Trace Stream Chain debug.traceStreamChain} |
| debugger.hotswap | editor | `src/features/debugger/index.ts:151` | {if java && hotSwapSessions().length: Reload Changed Classes debug.reloadChangedClasses else } (from hotSwapMenuItems, src/features/debugger/hotswap.ts:76) |
| debugger.stop | stopProcess | `src/features/debugger/index.ts:157` | each Object.values(useDebug.getStat… → s.name |
| deployment | projectView, editor, editorTab, changes | `src/features/deployment/index.ts:107` | Deployment ▸ { each transferMenuEntries(workflowSe… → ? action ; Delete from Server deployment.deleteFromServer ; ——— ; {if webUrl: Open in Browser (Deployed) deployment.openInBrowser} ; Browse Remote Host deployment.browseRemoteHost ; Automatic Upload ✓ ; Configuration… deployment.configure } (from deploymentMenu, src/features/deployment/index.ts:30) |
| dotnet.project | projectView | `src/features/dotnet/index.ts:411` | Build* dotnet.build ; Clean* dotnet.clean ; {if isDotnetFormatPath(path): each (["dotnet.format", "dotnet.for… → ? action} ; {if isDotnetProjectPath(path): →projectToolItems} ; →editItems |
| dotnet.t4 | editor, editorTab, projectView | `src/features/dotnet/index.ts:443` | {if path && !isVirtualUri(path) && isT4Template(path) …: Run* dotnet.t4.run else } |
| menuItems | menuItems | `src/features/dotnet/tree.ts:160` | Manage NuGet Packages dotnet.managePackages |
| menuItems | menuItems | `src/features/dotnet/tree.ts:207` | →newProjectItem ; →newFolderItem ; ——— ; Rename… dotnet.solution.renameFolder ; Remove dotnet.solution.removeFolder (from solutionFolderItems, src/features/dotnet/edit.ts:369) |
| registerMenuGroup | registerMenuGroup | `src/features/export-html/index.ts:27` | {if paths.length: Export to HTML… else } |
| headerMenu | headerMenu | `src/features/github/index.ts:408` | ‹{ headerMenu: [] }› (from useGithubShell, src/features/github/shell.ts:5) |
| headerMenu | headerMenu | `src/features/github/index.ts:429` | ‹{ headerMenu: [] }› (from useGithubShell, src/features/github/shell.ts:5) |
| github.reviewMode | editor | `src/features/github/reviewMode/index.ts:161` | {if activeReviewFile(): Show Review Diff github.pullRequest.reviewMode.showDiff else } |
| headerMenu | headerMenu | `src/features/github/runtime.ts:118` | {if suggested: Use {if !acct?.configuredAccount: ‹acct?.suggestedAccount› else ‹null›} for this project} ; Change Repository or Account… (from headerMenu, src/features/github/toolwindow/PullRequestsToolWindow.tsx:220) |
| headerMenu | headerMenu | `src/features/github/shell.ts:5` | one action: given at run time |
| go.playground | openIn | `src/features/go-playground/index.ts:99` | Go Playground go.openInPlayground |
| http.flowFromTest | editor, editorGutter | `src/features/http-client/api/activate.ts:207` | Create Flow from ‹test.name› (from testItems, src/features/http-client/api/activate.ts:77) |
| headerMenu | headerMenu | `src/features/http-client/index.ts:193` | Group by File ✓ ; Show Details ✓ ; Autoscroll to Source ✓ ; ——— ; API Setup ; Sign-In Profiles… (from useEndpointsHeaderMenu, src/features/http-client/endpointsWindow/EndpointsView.tsx:137) |
| http.spring | editor | `src/features/http-client/index.ts:235` | →menuGroupItems ; →feignMenuItems |
| http.copyAsCurl | copyPasteSpecial | `src/features/http-client/index.ts:241` | Convert to cURL and Copy http.copyAsCurl (from copyAsCurlMenuItems, src/features/http-client/editor.tsx:116) |
| http.new | new | `src/features/http-client/index.ts:256` | {if directory: HTTP Request http.newRequest else } |
| registerMenuSlotItem | pluginTools | `src/features/mobile-pairing/index.ts:38` | one action: pair.title |
| notebook.convert | projectView | `src/features/notebook/convert.ts:93` | Convert to Python File notebook.convertToPython OR Convert to Jupyter Notebook notebook.convertToNotebook |
| registerDatabaseTableMenuProvider | registerDatabaseTableMenuProvider | `src/features/plugins/uiPoints.tsx:344` | one action: given at run time |
| registerDatabaseSourceMenuProvider | registerDatabaseSourceMenuProvider | `src/features/plugins/uiPoints.tsx:375` | one action: given at run time |
| registerDatabaseSchemaMenuProvider | registerDatabaseSchemaMenuProvider | `src/features/plugins/uiPoints.tsx:411` | one action: given at run time |
| registerDatabaseColumnMenuProvider | registerDatabaseColumnMenuProvider | `src/features/plugins/uiPoints.tsx:457` | one action: given at run time |
| registerBuildNodeMenuProvider | registerBuildNodeMenuProvider | `src/features/plugins/uiPoints.tsx:479` | one action: given at run time |
| registerMenuSlotItem | pluginTools | `src/features/plugins/uiPoints.tsx:557` | one action: title |
| registerMenuSlotItem | registerMenuSlotItem | `src/features/plugins/uiPoints.tsx:562` | one action: given at run time |
| registerMenuSlotItem | registerMenuSlotItem | `src/features/plugins/uiPoints.tsx:580` | one action: given at run time |
| registerMenuSlotItem | registerMenuSlotItem | `src/features/plugins/uiPoints.tsx:888` | one action: id |
| plugins | editor, projectView, editorTab, changes, gitLogChanges… | `src/features/plugins/uiPoints.tsx:1112` | →pluginMenuItems(‹menu›) ; {if !opensDirectly: Open With ▸ { submenu }} |
| profiler.openInProfiler | projectView, editor, editorTab | `src/features/profiler/index.ts:59` | {if paths.length && paths.every((p, i) => !dirs?.[i] &…: Open in Profiler profiler.openInProfiler else } |
| registerNativeFolderMenu | registerNativeFolderMenu | `src/features/project-tree/index.ts:365` | one action: given at run time |
| headerMenu | headerMenu | `src/features/project-tree/index.ts:407` | {if hasRepositories: each SHOWN_REPOSITORIES → label ✓ ; ——— else } ; Behavior ▸ { BEHAVIOR_OPTIONS.map(([key, label]) => option(key, label)) } ; Appearance ▸ { {if unity: →option ; →option} ; {if unityProject: →option} ; ‹APPEARANCE_OPTIONS.map(([key, label]) => // IDEA's name for the same s…› ; ——— ; File Nesting… } ; Sort By ▸ { each SORT_LABELS → label ✓ ; ——— ; →option } (from useProjectHeaderMenu, src/features/project-tree/HeaderActions.tsx:182) |
| titleMenu | titleMenu | `src/features/project-tree/index.ts:408` | mode === "scope" ? (scope ?? "Project") : (pluginPane?.title… (from useProjectTitleMenu, src/features/project-tree/HeaderActions.tsx:28) |
| menuItems | menuItems | `src/features/project-tree/model.ts:735` | ‹extra.menuItems› |
| projectTree.nativeFolder | registerMenuGroup | `src/features/project-tree/nativeFolders.ts:48` | OpenIDEA file.openProjectPath |
| pythonConsole.editor | editor | `src/features/python-console/index.ts:65` | {if getContext().editorLangId === "python": Execute Selection in Python Console python.console.executeSelection [⌥⇧E] else } |
| registerMenuSlotItem | registerMenuSlotItem | `src/features/run/cocoapodsActions.ts:197` | one action: a.title |
| cocoapods | projectView, editorTab, editor | `src/features/run/cocoapodsActions.ts:251` | each Object.values(ACTIONS) .filter… → ? a.id (from podMenu, src/features/run/cocoapodsActions.ts:177) |
| externalTools | editor, projectView | `src/features/run/externalTools.ts:271` | each [...groups] → label ▸ { submenu } (from externalToolMenuItems, src/features/run/externalTools.ts:255) |
| registerMenuSlotItem | registerMenuSlotItem | `src/features/run/flutterBuild.ts:164` | one action: given at run time |
| go.modules | projectView, editorTab, editor | `src/features/run/goActions.ts:104` | →goModuleMenu ; →goGenerateMenu |
| registerMenuSlotItem | registerMenuSlotItem | `src/features/run/index.ts:544` | one action: Install |
| registerMenuSlotItem | registerMenuSlotItem | `src/features/run/index.ts:545` | one action: Reload CMake Project |
| registerMenuSlotItem | registerMenuSlotItem | `src/features/run/index.ts:546` | one action: Reset Cache and Reload CMake Pr… |
| registerMenuSlotItem | registerMenuSlotItem | `src/features/run/index.ts:550` | one action: CMake Settings… |
| run.context | editor, projectView, editorTab | `src/features/run/index.ts:967` | →menuGroupItems OR →libraryMenuItems OR →workspaceMemberItems ; →copyPathItem ; ——— ; Reload from Disk OR ‹i› ; →workspaceMemberItems ; New ▸ { newMenuItems(folder, { outsideTree }) } ; {if single && single.chain.length > 1: Show Individual Folders project.showIndividualFolders} ; {if single?.root: Import Module from Existing Sources maven.importExternal} ; ——— ; →menuGroupItems ; Cut ; Copy ; →copyPathItem ; Paste ; {if jump.length > 0: Jump to Source} ; ——— ; {if inWorkspace && singleFile: Find Usages} ; {if !!folder: Find in Files… find.inPath [⌘⇧F]} ; {if !!folder: Replace in Files… find.replaceInPath [⌘⇧R]} ; ——— ; {if nodes.length === 1: ‹nodes[0]› else ‹null›} ; Refactor ▸ { {if nodes.length === 1: ‹nodes[0]› else ‹null›} ; {if nonRoot.length > 0: Move Directory… / Move File… / Move…} ; {if nonRoot.length > 0: Copy Directory… / Copy File… / Copy…} ; {if nonRoot.length > 0: ———} ; {if nonRoot.length > 0: Safe Delete…} } ; Delete… ; ——— ; {if nodes.some((n) => !n.group) && getAction(singleFil…: Reformat Code} ; {if singleFile && getAction("code.optimizeImportsFile"…: Optimize Imports} ; ——— ; →menuGroupItems ; {if files.length > 0: →openInRightSplitItem} ; Open In ▸ { {if canRevealInFileManager(): revealLabel()} ; {if files.length > 0 && canOpenWithSystemApp(): Associated Application} ; {if folder && getAction("terminal.openAt"): Terminal else ‹null›} ; ——— ; →menuGroupItems } ; {if inWorkspace && canDownload(): Download to… project.downloadTo} ; ——— ; {if single: Local History ▸ { Show History vcs.localHistory ; Put Label… localHistory.putLabel }} ; {if versioned && gitEnabled() && (project?.i…: branch ▸ { →gitMenuItems }} ; Reload from Disk ; ——— ; {if compare: →delegated} ; {if single && !single.dir && !single.placeho…: Compare File with Editor diff.compareFileWithEditor} ; {if inProject && single && (isModuleNode(sin…: Open Module Settings project.openModuleSettings} ; {if inProject && single && isLibraryNode(sin…: Open Library Settings file.projectStructure [⌘;]} ; ——— ; {if !hasVirtualFolder && nodes.every((n) => …: →markDirectoryMenu} ; {if !hasVirtualFolder && nodes.every((n) => …: →markFileMenu} ; {if inProject && canAddAsLibrary(nodes): Add as Library…} ; {if color: ‹color›} (from contextMenuItems, src/features/project-tree/contextMenu.ts:238) |
| run.installDependencies | projectView, editor, editorTab | `src/features/run/installDependencies.ts:183` | {if action: ? action else } (from installDependenciesMenu, src/features/run/installDependencies.ts:39) |
| swift.packages | projectView, editorTab, editor | `src/features/run/swiftpmActions.ts:92` | each Object.values(ACTIONS) → ? a.id (from swiftPackageMenu, src/features/run/swiftpmActions.ts:51) |
| registerMenuSlotItem | registerMenuSlotItem | `src/features/run/xcodeClean.ts:101` | one action: Clean Build Folder |
| registerMenuSlotItem | registerMenuSlotItem | `src/features/run/xcodeClean.ts:102` | one action: Delete DerivedData |
| xcode.clean | projectView | `src/features/run/xcodeClean.ts:141` | Clean Build Folder* xcode.cleanBuildFolder ; Delete Derived Data* xcode.deleteDerivedData |
| xcode.regenerateProject | editor, editorTab, projectView | `src/features/run/xcodeFiles.ts:150` | Regenerate Xcode Project xcode.regenerateProject |
| scratch.new | new | `src/features/scratch/index.ts:104` | Scratch File file.newScratchFile [⌘⇧N] |
| headerMenu | headerMenu | `src/features/search/index.ts:258` | Expand All ; Collapse All ; ——— ; Autoscroll to Source ✓ ; Autoscroll from Source ✓ (from useStructureHeaderMenu, src/features/search/structure/store.ts:425) |
| headerMenu | headerMenu | `src/features/search/index.ts:272` | Autoscroll to Source ✓ (from useBookmarksHeaderMenu, src/features/search/bookmarks/store.ts:444) |
| headerMenu | headerMenu | `src/features/search/index.ts:285` | #Group By ; Directory ✓ ; ——— ; Preview Source ✓ (from useFindHeaderMenu, src/features/search/find/windowStore.ts:213) |
| sear | registerMenuGroup | `src/features/search/index.ts:294` | {if path && activeEditor()?.ctx.path === path: Structure else } |
| search.bookmarks | editorGutter | `src/features/search/index.ts:309` | {if on: Rename Bookmark…} ; Delete Bookmark / Add Bookmark [F3] |
| registerMenuGroup | registerMenuGroup | `src/features/search/index.ts:335` | Remove Bookmark / Add Bookmark |
| addMenu | addMenu | `src/features/services/docker.tsx:646` | Docker Registry… ; Docker Connection… |
| settings.fileType | projectView, editorTab | `src/features/settings/fileTypesRuntime.ts:173` | {if path && !path.includes("://"): →overrideMenu else } |
| templates.new | new | `src/features/templates/index.ts:164` | each availableFileTemplates(fileTem… → t.name templates.new.‹t.id› |
| templates.newResourceBundle | new | `src/features/templates/index.ts:186` | {if fitsProject("resource-bundle", ctx.projectTypes): Resource Bundle templates.newResourceBundle else } |
| templates.newFromTemplate | new | `src/features/templates/index.ts:195` | From Template… templates.newFromTemplate |
| templates.emmet | editor | `src/features/templates/index.ts:236` | {if path && MARKUP_PATH.test(path): Update Tag with Emmet emmet.updateTag else } |
| registerNewMenuGroups | registerNewMenuGroups | `src/features/templates/index.ts:362` | one action: given at run time |
| headerMenu | headerMenu | `src/features/terminal/index.ts:239` | Split Right terminal.splitRight ; Split Down terminal.splitDown ; ——— ; Settings file.settings [⌘ or ] |
| terminal.editorTab | editorTab | `src/features/terminal/index.ts:276` | {if input?.kind === CLI_KIND: Move to Terminal terminal.moveToToolWindow else } |
| headerMenu | headerMenu | `src/features/todo/index.ts:46` | #Group By ; Directory ✓ ; ——— ; Show Preview ✓ ; {if !review: Autoscroll to Source ✓} (from useTodoHeaderMenu, src/features/todo/TodoView.tsx:229) |
| vcs.stagedVersion | editor, editorTab, projectView | `src/features/vcs/StagedEditor.tsx:348` | Show Local Version* vcs.showLocalVersion ; →stagedComparisonItems OR Show Staged Version* vcs.showStagedVersion ; {if stagingComparison(path, "local"): Compare With Staged Version* vcs.compareWithStagedVersion} ; {if stagingComparison(path, "three"): Compare Three Versions* vcs.compareThreeVersions} |
| vcs.copyRepositoryPath | copyPath | `src/features/vcs/copyRepositoryPath.ts:54` | Path From Repository Root |
| vcs.gutter | editorGutter | `src/features/vcs/index.ts:292` | shown ? "Close Annotations" : label |
| vcs.openOnRemote | openIn, copyPath | `src/features/vcs/openOnRemote.ts:141` | ‹hosting.name› Link OR hosting.name |
| vcs.perforce | projectView, editor, changes | `src/features/vcs/perforce.tsx:510` | Perforce ▸ { Open for Edit p4.edit ; Sync to Head p4.sync ; Sync to Revision… p4.syncToRevision ; ——— ; Reconcile Offline Work… p4.reconcile ; Resolve… p4.resolve ; Revert Unchanged Files p4.revertUnchanged } (from menuItems, src/features/vcs/perforce.tsx:488) |
| EXTRACT_IMAGES | editor | `src/features/viewers/index.ts:422` | {if path === activeEditor()?.ctx.path && canExtractIma…: Extract Embedded Images* markdown.extractEmbeddedImages else } |
| web.open | editor, editorTab, projectView | `src/features/web/index.ts:231` | Open '→basename' in Browser web.openInBrowser [⌃⇧R] |
| web.openIn | openIn | `src/features/web/index.ts:249` | {if paths.length === 1 && !dirs?.[0] && isWebPath(path…: →browserMenu else } |

### 3.3 Shared builders

- **phoneEditorMenu** (`src/editor/core/contextMenus.ts:522`)
  - Show Context Actions `code.showIntentions` [⌥↩] ; Quick Documentation `code.quickDocumentation` [F1 or ⌃J] ; {if hoverItems.length: ——— ; ‹hoverItems›}
  - Go to Declaration or Usages `navigate.declaration` [⌘B] ; Go to Implementation(s) `navigate.implementation` [⌘⌥B or ⌘⌥Button1] ; Go to Type Declaration `navigate.typeDeclaration` [⌘⇧B or ⌃⇧B] ; Find Usages `find.usages` [⌥F7]
  - {if hasSel: {if editing: Cut} ; Copy} ; {if editing: Paste} ; {if slot.model.virtual: Copy Reference else Copy Reference `editor.copyReference` [⌘⌥⇧C]}
  - Rename… `refactor.rename` [⇧F6] ; →menuGroupItems ; {if slot.model.virtual: else ——— ; vcsMenuLabel([slot.model.path]) ▸ { gitMenuItems({ paths: [slot.model.path], file: true, ignore: true, edi… }}
- **menuGroupItems** (`src/workbench/contributions/menus.ts:218`): {if items.length: ‹items› ; ———}
- **openInMenu** (`src/editor/core/contextMenus.ts:473`): Open In ▸ { Project View `navigate.selectIn` [⌥F1] ; {if canRevealInFileManager(): fileManagerName() `project.revealInFinder`} ; {if canOpenWithSystemApp(): Associated Application `project.openWithAssociatedApp`} ; Terminal `project.openInTerminal` ; ——— ; →menuGroupItems }
- **localHistoryMenu** (`src/editor/core/contextMenus.ts:498`): Local History ▸ { Show History `vcs.localHistory` ; {if selection: Show History for Selection `localHistory.showSelectionHistory`} ; Put Label… `localHistory.putLabel` }
- **section** (`src/features/agents/taskActions.ts:649`): {if items.length: ‹items› ; ——— else }
- **unreadMenu** (`src/features/agents/taskActions.ts:219`): Mark as Read / Mark as Unread agents.markTasksRead / agents.markTasksUnread
- **agentSourceOf** (`src/workbench/contributions/agents.ts:220`): {if key === null: ‹undefined› else ‹useAgentPlace.getState().sources.find((s) => s.owns(key))›}
- **sessionItems** (`src/features/agents/place/OwnConversation.tsx:96`)
  - →editThere ; {if there.length: ———} ; Rename… `agents.renameTask` [⇧F6] ; Session Info ; Copy Session Link `agents.copyTaskLink` ; Open in New Window `agents.moveToNewWindow`
  - Fork into New Session `agents.forkTask` ; Merge Back… `agents.mergeBack` ; Remove Worktree… `agents.removeWorktree`
  - Stop [⌘F2] !danger
- **editThere** (`src/features/agents/place/ownSource.ts:291`): {if hasLive(task): Edit There `agents.switchToSession` else }
- **inspectionMenu** (`src/features/analysis/InspectionView.tsx:195`): {if inspection: ——— ; →problemControls else }
- **problemControls** (`src/platform/inspectionControls.ts:217`): Disable Inspection '→txPart' ; Change Severity ▸ { Default ✓ ; each INSPECTION_LEVELS → l.label ✓ } ; {if rules.length: Suppressed rules ▸ { rules }} ; Edit Inspection Profile Setting…
- **pageItems** (`src/features/browser/TabRow.tsx:368`): Page size ▸ { PAGE_SIZES.map((s, i) => ({ label: s ? ${s.width} × ${s.height} : tx… } ; ——— ; Console `browser.showConsole` ; Network `browser.showNetwork` ; Open Web Inspector `browser.openInspector` [⌘⌥I] ; Open in Safari
- **buildMenuItems** (`src/features/build/BuildMenu.tsx:33`)
  - #buildSentence(mark) ; each errors → problem.message.split("\n")[0]! ; {if errors.length: ———} ; {if mark?.running || mine: Stop Build else Build Project `build.buildProject` [⌘F9] ; Rebuild Project `build.rebuildProject`}
  - {if getAction(BEFORE_RUN): Build Before Every Run `run.buildBeforeRun`} ; Open Build Window
- **buildNodeMenuItems** (`src/workbench/contributions/services.ts:904`): ‹buildNodeMenuProviders›
- **inspectionMenu** (`src/features/code-insight/ProblemsView.tsx:167`): {if inspection: ——— ; →problemControls else }
- **builtinNodeMenu** (`src/features/database/treeMenu.ts:308`)
  - New ▸ { newMenu() } OR Query Workspace `db.queryWorkspace` ; Workspace Settings… `db.queryWorkspace` OR →batchSourceMenu OR {if t: View Data `db.editData` [F4]} ; Refresh `db.refresh` [⌘R] ; Copy/Paste ▸ { Copy Reference `db.copyReference` [⌘⌥⇧C] } OR Query Console `db.newConsole` ; {if t: Edit Data `db.editData` [F4]} ; Refresh `db.refresh` [⌘R] ; Copy/Paste ▸ { Copy Reference `db.copyReference` [⌘⌥⇧C] } ; →navigation OR Refresh `db.refresh` [⌘R]
  - Rename Folder… `db.renameSourceFolder`
  - Delete Folder… `db.deleteSourceFolder` OR Properties `db.properties` [⇧↩]
  - New ▸ { Query Console `db.newConsole` ; ——— ; {if createsDatabases(n.source): Database… `db.newDatabase`} ; {if newSchemaTarget(n): Schema… `db.newSchema` else } ; {if createsDatabases(n.source) || newSchema.length: ———} ; →dataSourceItems } ; Copy/Paste ▸ { Copy Reference `db.copyReference` [⌘⌥⇧C] ; Duplicate `db.duplicateSource` [⌘D] } ; →moveSourcesMenu ; Refresh `db.refresh` [⌘R] ; {if n.source.driver === "snowflake": Introspect All Databases `db.introspect`} ; Deactivate `db.disconnect` [⌘F2]
  - Rename… `db.rename` [⇧F6]
  - Quick Documentation `db.quickDoc` [F1] ; →navigation
  - {if driver === "jdbc": Run SQL Script… `db.runSqlScript` else →sqlScripts ; Compare Structure… `db.compareSchemas`} ; →importExport
  - Remove Data Source… `db.drop` [⌦ or ⌘⌫] OR New ▸ { Query Console `db.newConsole` ; {if newSchema.length: ——— ; {if newSchemaTarget(n): Schema… `db.newSchema` else }} } ; Copy/Paste ▸ { Copy Reference `db.copyReference` [⌘⌥⇧C] } ; Refresh `db.refresh` [⌘R] ; Deactivate `db.disconnect` [⌘F2] ; {if createsDatabases(sourceById(id)): ——— ; Rename… `db.rename` [⇧F6]}
  - →navigation ; →sqlScripts ; →importExport ; {if createsDatabases(sourceById(id)): ——— ; Drop… `db.drop` [⌦ or ⌘⌫]} OR New ▸ { Query Console `db.newConsole` ; ——— ; Table `db.newTable` } ; {if n.kind === "schema": Copy/Paste ▸ { Copy Reference `db.copyReference` [⌘⌥⇧C] }} ; Refresh `db.refresh` [⌘R]
  - {if n.kind === "schema": Rename… `db.rename` [⇧F6] ; ——— ; Quick Documentation `db.quickDoc` [F1]} ; →navigation
  - →sqlScripts ; {if n.kind === "schema": Compare Structure… `db.compareSchemas`} ; →importExport ; {if n.kind === "schema" || ["tables" or "views" or "materi…: →diagrams} ; {if n.kind === "schema": ——— ; Drop… `db.drop` [⌦ or ⌘⌫]} OR New ▸ { Query Console `db.newConsole` ; ——— ; Column `db.newColumn` ; Table `db.newTable` } ; Modify Column… / Modify Table… `db.modifyTable` [⌘F6] ; Copy/Paste ▸ { Copy Reference `db.copyReference` [⌘⌥⇧C] } ; Edit Data `db.editData` [F4] ; Refresh `db.refresh` [⌘R]
  - Rename… `db.rename` [⇧F6]
  - Quick Documentation `db.quickDoc` [F1] ; →navigation(Go to DDL `db.goToDdl` [⌘B])
  - →sqlScripts ; {if n.kind === "table": →diagrams} ; {if n.kind === "table" && !view: Import/Export ▸ { Import Data from File… `db.importData` ; {if dumpItems(n, false).length: ——— ; →dumpItems} } ; Object Actions ▸ { Truncate… `db.truncate` }}
  - Drop… `db.drop` [⌦ or ⌘⌫] OR Copy/Paste ▸ { Copy Reference `db.copyReference` [⌘⌥⇧C] } ; Refresh `db.refresh` [⌘R]
  - Rename… `db.rename` [⇧F6]
  - →navigation(Go to DDL `db.goToDdl` [⌘B])
  - Drop… `db.drop` [⌦ or ⌘⌫] OR Refresh `db.refresh` [⌘R]
  - Navigation ▸ { Go to Referenced Table `db.goToReferencedTable` ; Go to DDL `db.goToDdl` [⌘B] } OR Copy/Paste ▸ { Copy Reference `db.copyReference` [⌘⌥⇧C] } ; Refresh `db.refresh` [⌘R]
  - Quick Documentation `db.quickDoc` [F1] ; →navigation(Go to DDL `db.goToDdl` [⌘B]) ; SQL Scripts ▸ { Generate DDL to Clipboard `db.ddlToClipboard` [⌘⌥⇧G] ; Generate DDL to Query Console `db.ddlToConsole` [⌘⌥⇧B] }
  - Drop… `db.drop` [⌦ or ⌘⌫] OR {if n.kind === "group" && n.group === "columns": New ▸ { Column `db.newColumn` }} ; Refresh `db.refresh` [⌘R]
  - Navigation ▸ { Go to DDL `db.goToDdl` [⌘B] }
- **batchSourceMenu** (`src/features/database/treeMenu.ts:187`)
  - Refresh ‹count› Data Sources `db.refresh` [⌘R] ; Deactivate ‹count› Data Sources `db.disconnect` [⌘F2]
  - SQL Scripts ▸ { Run SQL Script… `db.runSqlScript` }
  - →moveSourcesMenu
  - Remove ‹count› Data Sources… `db.drop` [⌦ or ⌘⌫]
- **moveSourcesMenu** (`src/features/database/treeMenu.ts:159`): Move to Folder ▸ { each folders → folder.name ; {if folders.length: ‹sep›} ; New Folder… ; Move to Root }
- **navigation** (`src/features/database/treeMenu.ts:333`): Navigation ▸ { ‹extra› ; Jump to Query Console… `db.jumpToConsole` [⌘⇧F10] }
- **dataSourceItems** (`src/features/database/treeMenu.ts:74`): Data Source ▸ { {if recent.length: #Recent ; ‹recent.map(vendorItem)› ; ———} ; ‹VENDORS.filter((v) => !recentIds.has(v.id)).map(vendorItem)› } ; Data Source from File… ; Data Source from URL… ; Import from Clipboard
- **sqlScripts** (`src/features/database/treeMenu.ts:123`): SQL Scripts ▸ { Generate DDL to Clipboard `db.ddlToClipboard` [⌘⌥⇧G] ; Generate DDL to Query Console `db.ddlToConsole` [⌘⌥⇧B] ; ‹sep› ; ‹scripts› }
- **importExport** (`src/features/database/treeMenu.ts:148`): {if items.length: Import/Export ▸ { items } else }
- **diagrams** (`src/features/database/treeMenu.ts:153`): Diagrams ▸ { Show Diagram `db.showDiagram` [⌘⌥⇧U] ; Show Diagram Popup `db.showDiagramPopup` [⌘⌥U] }
- **dumpItems** (`src/features/database/treeMenu.ts:136`): →act ; {if restore: →act}
- **aggregateMenu** (`src/features/database/Grid.tsx:1491`): Copy Aggregation Result ▸ { submenu }
- **pageProfileItems** (`src/features/debugger/js/profile.ts:64`): Start Page Profile* debug.stopPageProfile / debug.startPageProfile
- **outsideMenu** (`src/features/factory/board/menu.ts:364`)
  - ‹open› ; Hand to Team ; →repositoryItem
  - {if mirror && url: Open ‹mirror.key› in Jira} ; {if pr: Open Pull Request} ; ‹comments› ; {if away.length: ———} ; ‹copy› ; {if own: →asideItem} ; {if mirror?.kind === "following": factory.follow.stopWatching}
- **repositoryItem** (`src/features/factory/board/menu.ts:322`): Repository ▸ { repositoryItems({ factory, current: isUnplaced(card) ? null : reposito… }
- **asideItem** (`src/features/factory/board/menu.ts:339`): Set Aside
- **reviewMenu** (`src/features/factory/board/menu.ts:353`)
  - ‹open› ; ‹follow› ; {if url: Open on the Pull Request}
  - ‹copy›
- **answers** (`src/features/factory/board/menu.ts:144`)
  - #plainNames(worded(ask.question)) ; Open
  - OR
  - #plainNames(worded(ask.question)) ; each inOrder(ask.options) .filter((… → plainNames(option.label) ; Answer on Its Page
- **repositoryFilterItems** (`src/features/factory/board/Tools.tsx:51`)
  - Every Repository ✓
  - each rows → name ✓ ; {if page: ——— ; Open Repositories}
- **filterItems** (`src/features/factory/board/Tools.tsx:113`)
  - each ONLY → label ✓
  - Needs a Look ✓ ; Only Updates ✓ ; Show Done ✓ ; {if inspects: else #Size} ; each (inspects ? [] : SIZES) → label ✓ ; #Priority ; each PRIORITIES → label ✓
  - Clear Filter
- **frameItems** (`src/features/factory/design/CanvasView.tsx:171`)
  - Comment [C fixed text] ; {if entry: Show in the Book ; Earlier Versions}
  - {if frame.holder === "You": Let Go of the Frame else Hold the Frame} ; Remove Frame !danger
- **itemOf** (`src/features/factory/manage/Health.tsx:58`): RANGE_NAMES[r] ✓
- **items** (`src/features/factory/manage/health/Rules.tsx:245`)
  - Ask the Lead About It [⌘L] ; Change the Wording… ; Copy Text
  - Remove This Rule
- **finishItems** (`src/features/factory/setup/page/Facts.tsx:30`): pullRequest ; merge ; ask
- **limitItems** (`src/features/factory/setup/page/Facts.tsx:54`)
  - each PRESETS → limitsSaid(preset) ✓
  - Set Each Limit…
- **files** (`src/features/factory/task/menu.ts:65`): Bring Its Files Back OR Edit There OR {if usePlace.getState().from: Back to Your Files else }
- **presentableName** (`src/features/github/details/model.ts:167`): ‹r.teamName› OR ‹r.name›
- **libraryMenuItems** (`src/features/project-tree/contextMenu.ts:561`)
  - Copy ; →copyPathItem
  - {if !!folder: Find in Files… `find.inPath` [⌘⇧F]} ; {if !!folder: ———} ; {if nodes.every((n) => !n.dir): →openInRightSplitItem} ; Open In ▸ { {if canRevealInFileManager(): revealLabel()} ; {if nodes.every((n) => !n.dir) && canOpenWithSystemApp…: Associated Application} } ; {if single && !single.dir: Compare With… `diff.compareWith`}
- **copyPathItem** (`src/features/project-tree/contextMenu.ts:606`): Copy Path/Reference…
- **openInRightSplitItem** (`src/features/project-tree/contextMenu.ts:550`): Open in Right Split
- **workspaceMemberItems** (`src/features/project-tree/contextMenu.ts:210`): Remove Project* project.detach / workspace.removeProject
- **gitMenuItems** (`src/workbench/contributions/menus.ts:317`)
  - {if single && !dirs?.[0]: Commit File… `vcs.commit` [⌘K] else Commit… `vcs.commit` [⌘K]} ; Add `vcs.addToVcs` [⌘⌥A] ; Update Directory / Update File / Update Directories / Update Files `svn.updateFiles` ; {if ignoreSubmenu.length: Ignore in Subversion (svn:ignore) / Add to .gitignore ▸ { ignoreSubmenu }}
  - {if file: Annotate / Annotate with Git Blame `vcs.annotate`} ; Show Diff `vcs.showDiff` [⌘D] ; {if some: Compare with Branch… `vcs.compareWithBranch`} ; {if file: Compare with Revision… `vcs.compareWithRevision`} ; {if some: Show History `vcs.showHistory`} ; {if file: Show Current Revision `vcs.showCurrentRevision`} ; {if editorSelection: Show History for Selection `vcs.showHistoryForSelection`} ; Rollback… `vcs.rollback` [⌘⌥Z]
  - Push… `vcs.push` [⌘⇧K] ; Pull… `vcs.pull` ; Fetch `vcs.fetch`
  - Merge… `vcs.merge` ; Rebase… `vcs.rebase`
  - Branches… `vcs.branches` ; New Branch… `vcs.newBranch` [⌘⌥N] ; New Tag… `vcs.newTag` ; Reset HEAD… `vcs.resetHead`
  - Stash Changes… `vcs.stash` ; Unstash Changes… `vcs.unstash`
  - {if svn: Merge From… `svn.merge` ; Update Directory… `svn.updateOptions` ; Browse Repository… `svn.browseRepository` ; Export… `svn.export` ; Switch to URL… `svn.switchUrl` ; Compare with Branch… `svn.compareWithBranch` ; Configure Branches… `svn.configureBranches` ; ——— ; Lock… `svn.lock` ; Unlock `svn.unlock` ; Properties… `svn.properties` ; Cleanup `svn.cleanup` ; Relocate… `svn.relocate` ; Copy URL `svn.copyUrl` ; ———} ; {if github.length && !svn: GitHub ▸ { github }} ; Manage Remotes… `vcs.manageRemotes` ; Get from Version Control… `vcs.clone`
- **markDirectoryMenu** (`src/features/project-tree/markDirectory.ts:62`): {if items.length: Mark Directory as ▸ { items } else ‹null›}
- **markFileMenu** (`src/features/project-tree/markDirectory.ts:102`): Mark File as ▸ { ‹item› }
- **ownRoot** (`src/features/project-tree/store.ts:604`): ‹model.roots.find((n) => !roots.some((r) => r.path === n.path))›
- **variantItems** (`src/features/run/AndroidVariantChooser.tsx:50`): each module.variants → v.name ✓
- **fuzzItems** (`src/features/run/contextRun.ts:391`): {if p: Run '‹p.name›' with Fuzzing else }
- **viewOptionItems** (`src/features/search/structure/StructureView.tsx:58`): {if filters.length: #Sort ; Alphabetically / Sort Alphabetically ✓ ; ——— ; #Show ; else #Sort ; Alphabetically / Sort Alphabetically ✓ ; {if visibility: Sort by Visibility ✓} ; {if python || inheritedSupported: Methods by Defining Type ✓}}
- **selectionMenu** (`src/features/services/selection.ts:115`): {if extra.length: {if groups.length === 1: ‹groups[0]› else ‹commonMenu(groups).map((item) => { const key = menuKey(item); return (…›} ; {if own.length: ———} ; →contributed else {if groups.length === 1: ‹groups[0]› else ‹commonMenu(groups).map((item) => { const key = menuKey(item); return (…›}}
- **contributed** (`src/features/services/selection.ts:41`): →serviceSelectionContributions
- **serviceSelectionContributions** (`src/workbench/contributions/services.ts:132`): ‹[...serviceSelectionItems.values()].sort((a, b) => a.id.localeCompare(…›
- **formatBinding** (`src/platform/keymap.ts:603`): {if mac: ‹parts.map((p) => SYMBOLS[p] ?? p).join("")› else ‹[...parts, label].join("+")›} OR ‹normalizeBinding(binding) .split(" ") .map((stroke) => stroke.replace(…› OR ‹SYMBOLS[double.modifier]!.repeat(2)› OR ‹normalizeBinding(binding) .split(" ") .map((stroke) => { const parts =…›
- **defaultItem** (`src/features/settings/pages/DeploymentBody.tsx:860`): {if id === effectiveDefault: Stop Using as Default else Use as Default}
- **shellItems** (`src/features/terminal/TerminalView.tsx:444`): each paths → paths.filter((q) => name(q) === name(p)).length > … `terminal.newPredefinedSession`
- **sshItems** (`src/features/terminal/TerminalView.tsx:431`): each configs .filter((c) => c.host.… → sshSessionName(c) `ssh.startSession`
- **todoFilterChoices** (`src/workbench/todoFilterMenu.ts:5`): Show All ✓ ; each settings.filters → name ✓
- **copyTodoActions** (`src/features/todo/TodoView.tsx:288`): Copy `todo.copyText` ; Copy Location `todo.copyLocation`
- **doubleClickMenu** (`src/features/vcs/CommitView.tsx:422`): Show on Double-Click ▸ { Follow the Interface ✓ ; ——— ; Diff ✓ ; Source ✓ }
- **contributedItems** (`src/features/vcs/CommitView.tsx:440`): {if items.length: ——— ; →menuGroupItems else }
- **findUsagesItems** (`src/features/vcs/DiffEditor.tsx:2704`): Find Usages [⌥F7]
- **blameItems** (`src/features/vcs/DiffEditor.tsx:2689`): annotationsShown(target.view) ? "Close Annotations" : annota…
- **optionsMenu** (`src/features/vcs/blame.ts:320`): Options ▸ { each COLUMNS → COLUMN_LABELS[k] ✓ ; Colors ▸ { COLOR_MODES.map((m) => ({ label: COLOR_LABELS[m], checked: colors === … } ; Names ▸ { NAME_TYPES.map((t) => ({ label: NAME_LABELS[t], checked: names === t, … } ; ——— ; Ignore Whitespaces ✓ ; Detect Movements Within File ✓ ; Detect Movements Across Files ✓ }
- **inRepo** (`src/features/vcs/branchMenu.ts:612`): ‹items.map((item): MenuItem => { if (item.kind === "separator" || item.…›
- **tagMenu** (`src/features/vcs/branchMenu.ts:406`)
  - Checkout ; New Branch from '‹tag›'… ; New Worktree from '‹tag›'…
  - Compare with Current ; →worktreeDiffItem ; Show History ; Merge '‹tag›' into Current
  - Delete !danger ; {if pushes.length: ——— ; {if remotes === undefined: Loading… else {if pushItems.length >= 6: Push Tag ▸ { pushItems } else each (remotes ?? []) → Push to ‹remote›}}}
- **worktreeDiffItem** (`src/features/vcs/branchMenu.ts:110`): Show Diff with Working Tree
- **selectionMenu** (`src/features/vcs/branchMenu.ts:209`)
  - →compareSelectedItems ; →fileDifferencesItems ; {if update.length: ——— ; {if local.length > 1: Update Selected else }} ; {if copyNames.length: ——— ; →copyBranchNameItem}
  - Delete !danger
- **compareSelectedItems** (`src/features/vcs/branchMenu.ts:148`): Compare Branches
- **fileDifferencesItems** (`src/features/vcs/branchMenu.ts:175`): Show File Differences OR Show File Differences ▸ { repositories.map((repo) => ({ label: repoName(repo), verbatim: true, r… }
- **copyBranchNameItem** (`src/features/vcs/branchMenu.ts:50`): Copy Branch Name `vcs.copySelectedBranchName`
- **commonBranchMenu** (`src/features/vcs/branchMenu.ts:475`)
  - →selectionMenu OR New Branch from '‹b.name›'… ; →worktreeMenuItem
  - →compareSelectedItems ; →worktreeDiffItem
  - Update ; →pushBranchItem
  - Rename… ; →copyBranchNameItem ; →gitBranchContextActions OR Checkout ; {if b.remote: else Checkout and Update} ; New Branch from '‹b.name›'… ; →worktreeMenuItem ; {if bases.every(Boolean): Checkout and Rebase onto '‹base›' / Checkout and Rebase onto Current}
  - Compare with '‹base›' / Compare with Current ; →compareSelectedItems ; {if current || roots.length === 1: →worktreeDiffItem} ; Rebase Current onto '‹b.name›' ; Merge '‹b.name›' into Current ; →gitBranchContextActions
- **worktreeMenuItem** (`src/features/vcs/branchMenu.ts:246`): New Worktree from '‹branch.name›'…
- **gitBranchContextActions** (`src/features/vcs/gitPluginActions.ts:58`): each actions → ? `id`
- **favoriteMenuItem** (`src/features/vcs/branchMenu.ts:92`): Remove from Favorites / Add to Favorites
- **historyMenuItem** (`src/features/vcs/branchMenu.ts:106`): Show History
- **branchMenu** (`src/features/vcs/branchMenu.ts:257`)
  - {if b.current: →favoriteMenuItem(‹repo›) else Switch ; →favoriteMenuItem(‹repo›)} OR →selectionMenu OR New Branch from '‹b.name›'… ; →worktreeMenuItem
  - →compareSelectedItems ; →worktreeDiffItem
  - {if selected.filter((t) => t.branch && !t.branch.remot…: Update Selected else Update} ; →pushBranchItem ; {if upstream: Tracked Branch '‹upstream.name›' ▸ { branchMenu(upstream, current, done, { branches: repoBranches, repo }) } else }
  - Rename… ; →copyBranchNameItem ; →favoriteMenuItem(‹repo›) ; →historyMenuItem ; →gitBranchContextActions OR Checkout ; {if b.remote: else Checkout and Update} ; {if existingWorktree && !b.remote: Open Existing Worktree} ; New Branch from '‹b.name›'… ; →worktreeMenuItem ; {if rebaseBase: Checkout and Rebase onto '‹rebaseBase›'}
  - Compare with '‹cur›' ; →compareSelectedItems ; →worktreeDiffItem ; →historyMenuItem
  - Rebase '‹cur›' onto '‹b.name›' ; Merge '‹b.name›' into '‹cur›' ; →gitBranchContextActions
- **gitLogContextActions** (`src/features/vcs/gitPluginActions.ts:87`): ‹items›
- **directoryItems** (`src/features/vcs/patches.tsx:806`)
  - each candidates → displayPath(candidate.source, root) ✓
  - Choose Directory…
- **projectFileMenu** (`src/features/welcome/projectMenu.tsx:106`): {if !parseRemoteLocation(project.path): showInFileManagerLabel()} ; Copy Path
- **projectAppearanceMenu** (`src/features/welcome/projectMenu.tsx:94`): Change Project Color… ; Change Project Icon… ; {if hasCustomProjectIcon(project.path): Reset Project Icon}
- **listMenu** (`src/features/welcome/projectMenu.tsx:250`): {if remote: else →moveToGroupMenu ; ———} ; Remove from Recent Projects… !danger
- **moveToGroupMenu** (`src/features/welcome/projectMenu.tsx:147`): Move to Group ▸ { submenu }
- **menu** (`src/features/welcome/useProjectList.ts:99`): →groupMenu OR →openProjectMenu OR →recentMenu
- **groupMenu** (`src/features/welcome/projectMenu.tsx:181`)
  - {if group.paths.length: Open All Projects in Group ; ———} ; Rename Group… ; New Project Group…
  - Remove Group !danger
- **openProjectMenu** (`src/features/welcome/projectMenu.tsx:126`)
  - →projectFileMenu
  - →projectAppearanceMenu
- **menuItems** (`src/workbench/MainMenu.tsx:62`): ‹nodes.map((n): MenuItem => { switch (n.kind) { case "separator": retur…›
- **statusBarMenu** (`src/workbench/statusBarWidgets.ts:64`): each statusWidgetRows(items, overri… → row.title ✓
- **themeItems** (`src/workbench/quickSwitch.ts:64`): →themeGroups
- **themeGroups** (`src/platform/themes.ts:101`): {obj { themes: [...BUILTIN_THEMES] }} ; ‹groups›
- **keymapItems** (`src/workbench/quickSwitch.ts:79`): each [...Object.keys(PRESET_TITLES)… → PRESET_TITLES[id] ?? id ✓
- **moveToMenu** (`src/workbench/toolwindows/ToolWindows.tsx:177`): Move To ▸ { each MOVE_TARGETS → label ✓ ; ——— ; Restore Default Layout }
- **openInMenu** (`src/workbench/toolwindows/ToolWindows.tsx:211`): Open In ▸ { Where Its Button Is openInActionId(null) ; ——— ; each MOVE_TARGETS → label openInActionId(slot) }
- **useHeaderMenu** (`src/workbench/toolwindows/ToolWindows.tsx:846`): {if typeof tw.headerMenu === "function": ‹tw.headerMenu› else →staticHeaderMenu}
- **staticHeaderMenu** (`src/workbench/toolwindows/ToolWindows.tsx:678`): ‹staticMenus.get(items)›
- **viewModeMenu** (`src/workbench/toolwindows/ToolWindows.tsx:198`): View Mode ▸ { VIEW_MODES.map((mode): MenuItem => ({ kind: "action", action: `toolwin… }
- **resizeMenu** (`src/workbench/toolwindows/ToolWindows.tsx:797`): Resize ▸ { each STRETCH.filter(([dir]) => resi… → label ; ——— ; Restore Size / Maximize }
- **bottomPanelItems** (`src/workbench/toolwindows/ToolWindows.tsx:818`): Bottom Panel Under Editor* `toolwindow.bottomPanelUnderEditor` ; Bottom Panel Full Width* `toolwindow.bottomPanelFullWidth`
- **projectToolItems** (`src/features/dotnet/index.ts:81`): Manage NuGet Packages `dotnet.managePackages` ; Publish .NET Project… `dotnet.publish` ; Entity Framework Core ▸ { EF_ACTIONS.map(([command, , label]): MenuItem => ({ kind: "action", ac… } ; Manage User Secrets `dotnet.userSecrets`
- **editItems** (`src/features/dotnet/edit.ts:377`)
  - →newProjectItem ; Add Existing Project… `dotnet.solution.addProject` ; →newFolderItem OR
  - Edit '→basename' `dotnet.project.editFile` ; Add Project Reference… `dotnet.project.addReference` ; {if references.length: Remove Project Reference ▸ { references.map((reference): MenuItem => ({ kind: "action", action: "do… }} ; each solutions → Remove from Solution '→solutionName' / Remove from Solution `dotnet.solution.removeProject`
- **newProjectItem** (`src/features/dotnet/edit.ts:354`): Add New Project… `dotnet.solution.newProject`
- **newFolderItem** (`src/features/dotnet/edit.ts:361`): New Solution Folder… `dotnet.solution.newFolder`
- **solutionName** (`src/features/dotnet/edit.ts:351`): ‹basename(path).replace(/\.slnx?$/i, "")›
- **menuGroupItems** (`src/features/http-client/spring/editor.ts:198`): →springMenuItems
- **springMenuItems** (`src/features/http-client/spring/editor.ts:182`): {if endpoint: {if endpoint.paths.length > 1: →generateRequestItem else Generate Spring Request* `http.generateSpringRequest`} ; {if framework === "spring": →findClientItems}} ; {if controller?.endpoints.length: Generate Spring Controller Requests* `http.generateSpringControllerRequests`}
- **generateRequestItem** (`src/features/http-client/spring/editor.ts:135`): {if e.paths.length > 1: Generate Request in HTTP Client ▸ { e.paths.map((p) => ({ label: ${e.httpMethod} ${p}, verbatim: true, r… } else Generate Request in HTTP Client}
- **findClientItems** (`src/features/http-client/spring/feignNavigation.ts:561`): Find Feign Clients* `http.findFeignClients`
- **feignMenuItems** (`src/features/http-client/spring/feignNavigation.ts:566`): {if feignMethods(editor.view.state.doc.toString()).som…: Go To Feign Endpoint* `http.goToFeignEndpoint` else }
- **pluginMenuItems** (`src/features/plugins/uiPoints.tsx:243`): →flattenSingleGroups
- **flattenSingleGroups** (`src/features/plugins/uiPoints.tsx:236`): ‹items.map((item) => item.kind !== "action" && "submenu" in item && ite…›
- **goModuleMenu** (`src/features/run/goActions.ts:38`): each operations → ? ACTIONS[op].id
- **goGenerateMenu** (`src/features/run/goGenerate.ts:25`): File* `go.generate.file` ; Package* `go.generate.package`
- **contextMenuItems** (`src/features/run/contextRun.ts:497`): →npmScriptItems OR Run '‹p.name›' `run.runContext` [⌃⇧R] ; {if canDebugProduced(p): Debug '‹p.name›' `run.debugContext` [⌃⇧D]} ; More Run/Debug ▸ { →executorItems ; →fuzzItems ; Modify Run Configuration… `run.modifyContext` }
- **npmScriptItems** (`src/features/run/contextRun.ts:484`): Run '‹entry.name›' ; Debug '‹entry.name›'
- **executorItems** (`src/features/run/contextRun.ts:377`): each runExecutors() .filter((e) => … → e.label(name) `run.withExecutor`
- **overrideMenu** (`src/features/settings/fileTypesRuntime.ts:103`): Override File Type ; {if current: Revert File Type Override `file.revertFileTypeOverride`}
- **browserMenu** (`src/features/web/index.ts:120`): Browser ▸ { Default Browser `web.openInBrowser` [⌃⇧R] ; ——— ; {if html: Built-in Preview} ; each useBrowsers.getState().list → b.name }

### 3.4 The main menu

Defined in `crates/ide-host/src/menu.rs:201`. macOS shows it as the native menu bar, so its popups are the system's. Windows, Linux and the browser draw it with `src/workbench/MainMenu.tsx:464` (Menu, 22px or 24px rows). `———` is a line. Rows inside `‹ ›` are filled at run time. Where macOS and the others differ, both sets are listed one after the other.

- **OpenIDEA**: About OpenIDEA ; Check for Updates… ; ——— ; Install 'openidea' Command ; Uninstall 'openidea' Command ; ——— ; Settings… ; ——— ; Services ; ——— ; Hide ; Hide Others ; Show All ; ——— ; Quit OpenIDEA
- **File**: New ▸ { Project… ; Workspace… ; Project from Version Control… ; ——— ; File… ; Scratch File ; Untitled File } ; Open… ; Open File… ; Open in New Window… ; Open Recent ▸ { ‹recent projects› ; ——— ; Manage Projects… } ; Attach Project… ; ——— ; Open Workspace… ; Manage Workspace… ; ——— ; Close Project ; Rename Project… ; ——— ; Remote Development… ; Reopen in Container ; Disconnect from Remote Host ; Stop Remote Backend ; Reload Environment ; ——— ; Save As… ; Save All ; Save File as Template… ; Export to HTML… ; Reload All from Disk ; File Properties ▸ { Line Separators ▸ { CRLF - Windows (\r\n) ; LF - Unix and macOS (\n) ; CR - Classic Mac OS (\r) } ; Make File Read-only / Writable } ; ——— ; Project Structure… ; ——— ; Invalidate Caches… ; ——— ; Manage IDE Settings ▸ { Export Settings… ; Import Settings… ; Import Settings from JetBrains IDE… ; Import Recent Projects from JetBrains IDE… ; Sync Settings Now } ; New Projects Setup ▸ { Settings for New Projects… } ; ——— ; Power Save Mode ✓ ; ——— ; Settings… ; ——— ; Exit
- **Edit**: Undo ; Redo ; ——— ; Cut ; Copy ; Paste ; Paste from History… ; Paste as Plain Text ; Select All ; ——— ; Find ▸ { Find… ; Replace… ; ——— ; Find in Files… ; Replace in Files… ; Search Structurally… ; Replace Structurally… ; ——— ; Find Usages ; Show Usages ; Find Usages Settings… } ; ——— ; Copy Path ; Copy Reference ; ——— ; Sort Lines ; Reverse Lines ; ——— ; Column Selection Mode ; Macros ▸ { Start Macro Recording ; Stop Macro Recording ; Play Back Last Macro ; ——— ; Play Saved Macros… ; Edit Macros… } ; Bookmarks ▸ { Toggle Bookmark ; Toggle Bookmark with Mnemonic ; ——— ; Show All Bookmarks… ; Next Bookmark ; Previous Bookmark } (Find, Macros and Bookmarks are inserted submenus; their exact place among the lines was read from the order of the code)
- **View**: Tool Windows ▸ { ‹tool windows› ; ——— ; Hide All Tool Windows } ; Appearance ▸ { Enter Presentation Mode ; Enter Distraction Free Mode ; Enter Zen Mode ; Toggle Full Screen ; Compact Mode ✓ ; Presentation Assistant ✓ ; ——— ; Zoom In IDE ; Zoom Out IDE ; Reset IDE Zoom ; ——— ; Toggle Light/Dark Theme ; Customize Main Toolbar… ; ——— ; Toolbar ✓ ; Tool Window Bars ✓ ; Navigation Bar ▸ { Top ✓ ; Status Bar ✓ ; Don't Show ✓ } ; Status Bar ✓ ; Status Bar Widgets ▸ { ‹status bar widgets› } } ; Active Editor ▸ { Soft-Wrap ; Render Documentation Comments ; ——— ; Show Whitespaces ; Show Line Numbers ; Show Gutter Icons ; Show Indent Guides } ; ——— ; Quick Definition ; Quick Type Definition ; Show Bytecode ; ——— ; Recent Locations ; Recent Files ; Recent Changes ; ——— ; Compare with Clipboard ; ——— ; Quick Switch Scheme… ; ——— ; Reset Font Size ; Reset Font Size in All Editors ; ——— ; Notifications
- **Navigate**: Search Everywhere ; Class… ; File… ; Symbol… ; Line/Column… ; ——— ; Back ; Forward ; Last Edit Location ; Next Edit Location ; ——— ; Declaration or Usages ; Implementation(s) ; Type Declaration ; Source Definition ; Super Method ; Test ; Related Symbol… ; ——— ; File Structure ; File Path ; Call Hierarchy ; Type Hierarchy ; Method Hierarchy ; Custom Folding… ; ——— ; Next Method ; Previous Method ; ——— ; Next Highlighted Error ; Previous Highlighted Error ; ——— ; Select In…
- **Code**: Code Completion ▸ { Basic ; Smart Type ; ——— ; Cyclic Expand Word ; Cyclic Expand Word (Backward) } ; Parameter Info ; Quick Documentation ; External Documentation ; Expression Type Info ; Error Description ; Context Info ; Show Context Actions ; Generate… ; Override Methods… ; Implement Methods… ; ——— ; Insert Live Template… ; Surround With… ; Surround with Live Template… ; Unwrap/Remove… ; ——— ; Reformat Code ; Auto-Indent Lines ; Optimize Imports ; Rearrange Code ; Code Cleanup… ; ——— ; Comment with Line Comment ; Comment with Block Comment ; ——— ; Extend Selection ; Shrink Selection ; Duplicate Line or Selection ; Delete Line ; Move Statement Up ; Move Statement Down ; Move Element Left ; Move Element Right ; Move Line Up ; Move Line Down ; ——— ; Folding ▸ { Expand/Collapse ; Collapse All ; Expand All ; Expand to Level ▸ { 1 ; 2 ; 3 ; 4 ; 5 } ; Expand All to Level ▸ { 1 ; 2 ; 3 ; 4 ; 5 } ; ——— ; Expand Doc Comments ; Collapse Doc Comments ; ——— ; Fold Code Block ; Fold Selection / Remove Region } ; ——— ; Inspect Code… ; Analyze Code ▸ { Inspect Current File ; Run Inspection by Name… ; Locate Duplicates… } ; Analyze Stack Trace or Thread Dump…
- **Refactor**: Refactor This… ; ——— ; Rename… ; Change Signature… ; ——— ; Introduce Variable… ; Introduce Constant… ; Introduce Field… ; Introduce Parameter… ; Extract Method… ; Extract Interface… ; Extract Type Alias… ; Inline… ; ——— ; Pull Members Up… ; Push Members Down… ; ——— ; Move… ; Copy… ; Safe Delete… ; Invert Boolean…
- **Build**: ‹flutter build› ; ‹xcode build› ; ‹cmake build› ; Build Project ; Build Module ; Recompile ; Rebuild Project ; ——— ; Build Artifacts
- **Run**: Run ; Debug ; Run Context Configuration ; Debug Context Configuration ; Run with Coverage ; Profile ; Open Profiler Snapshot… ; Stop ; ——— ; Run… ; Debug… ; Run Anything… ; Edit Configurations… ; Update Application ; Attach to Process… ; Open Core Dump… ; ——— ; Resume Program ; Pause Program ; Step Over ; Force Step Over ; Step Into ; Force Step Into ; Smart Step Into ; Step Out ; Run to Cursor ; Force Run to Cursor ; Set Next Statement ; Show Execution Point ; Reset Frame ; Evaluate Expression… ; Quick Evaluate Expression ; Debugging Actions ▸ { Reload Changed Classes } ; ——— ; Generate Coverage Report… ; Hide Coverage ; ——— ; Toggle Line Breakpoint ; Toggle Temporary Line Breakpoint ; Toggle Method Breakpoint ; Toggle Field Watchpoint ; View Breakpoints…
- **Git**: Commit… ; Push… ; Update Project… ; Pull… ; Fetch ; Fetch Full History ; Pull LFS Objects ; ——— ; Merge… ; Abort Merge ; Rebase… ; Abort Rebase ; Continue Rebase ; Skip Commit ; Resolve Conflicts… ; ——— ; Branches… ; New Branch… ; New Tag… ; Reset HEAD… ; ——— ; New Worktree… ; Worktrees… ; Merge Back Worktree ; Submodules ▸ { Initialize Submodules ; Sync Submodule URLs } ; Subversion ▸ { Merge From… ; Update Directory… ; Browse Repository… ; Export… ; Switch to URL… ; Compare with Branch… ; Configure Branches… ; ——— ; Cleanup ; Lock… ; Unlock ; Relocate… ; Properties… ; Copy URL } ; ——— ; Show Git Log ; Patch ▸ { Create Patch… ; Apply Patch… ; Apply Patch from Clipboard… } ; Uncommitted Changes ▸ { Shelve Changes… ; Show Shelf ; Stash Changes… ; Show Stash ; Unstash Changes… ; Rollback… } ; Current File ▸ { Add to VCS ; ——— ; Annotate with Git Blame ; Show Diff ; Compare with Branch or Revision… ; Show History ; Show History for Selection ; ——— ; Local History ; Put Label… } ; ——— ; GitHub ▸ { View Pull Requests ; Create Pull Request… ; Checkout Pull Request… ; Open on GitHub ; ——— ; Create Gist… ; Share Project on GitHub ; GitHub Actions } ; Manage Remotes… ; Clone… ; ——— ; VCS Operations Popup… ; ——— ; Continue Revert ; Abort Revert ; Continue Cherry-Pick ; Abort Cherry-Pick
- **Tools**: Save as Live Template… ; ——— ; New HTTP Request ; HTTP Client ; ——— ; Database ; New Data Source… ; Open Query Console ; ——— ; Generate Javadoc… ; JShell Console ; ——— ; Export Markdown File to HTML… ; ——— ; Start SSH Session… ; SSH Configurations… ; Deployment ▸ { Upload to Default Server ; Upload to… ; Download from Default Server ; Download from… ; Sync with Deployed… ; Compare with Deployed Version ; Compare with Deployed Version on… ; Delete from Server ; ——— ; Automatic Upload ; Browse Remote Host ; Open in Browser ; Configuration… } ; ——— ; XML Actions ▸ { Generate DTD from XML File } ; ——— ; Vim ; ‹plugin tools› ; ——— ; Install 'openidea' Command ; Uninstall 'openidea' Command
- **Window**: (macOS: Minimize ; Zoom ; ———) Tool Window Layouts ▸ { Restore Default Layout ✓ ; ‹layouts› ; ——— ; Restore Current Layout ; Save Changes in Current Layout ; Save Current Layout as… } ; Active Tool Window ▸ { Hide Active Tool Window ; Hide Side Tool Windows ; Maximize Tool Window ; Close Active Tab ; Resize ▸ { Stretch to Left ; Stretch to Right ; Stretch to Top ; Stretch to Bottom } ; ——— ; Jump to Last Tool Window ; Focus Editor } ; Editor Tabs ▸ { Select Next Tab ; Select Previous Tab ; ——— ; Pin Tab ; Close Tab ; Close Other Tabs ; Close All Tabs ; Reopen Closed Tab ; ——— ; Split Right ; Split Down ; Unsplit ; Move to Opposite Group ; Open in Opposite Group ; Change Splitter Orientation ; Maximize Editor / Normalize Splits ; Unsplit All ; Go to Next Splitter ; Go to Previous Splitter } ; ——— ; New Window ; Merge All Project Windows ; Move Tab to New Window ; Next Project Tab ; Previous Project Tab ; Next Project Window ; Previous Project Window (macOS: ——— ; Bring All to Front)
- **Help**: Find Action… ; Keymap Reference ; ——— ; What's New ; Show Log ; Check for Updates… ; ——— ; About OpenIDEA

## 4. Every hover and tooltip kind

| Hover | Trigger | Opens after | Hover into it | Pin | Actions inside | Goes away | Where |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code hover card | Pointer on a symbol or problem; F1 | The setting for quick documentation, at least 100 ms | Yes | F1 again makes a Popup | Links, usages, More actions, menu | Leaving, Esc, typing | `src/editor/lsp/hover.ts:535` |
| Pinned documentation | F1 twice | At once | It has the focus | It is pinned | Links, back, menu | Esc, outside click | `src/editor/lsp/Popups.tsx:779` |
| Quick Definition | ⌥Space | At once | It has the focus | No | Previous, next, Edit Source | Esc | `src/editor/lsp/Popups.tsx:837` |
| ⌘ hover info | ⌘ and pointer | At once | No | No | None | ⌘ up | `src/editor/lsp/navigation.ts:1522` |
| Parameter Info | "(" or ⌘P | At once | No | No | None | Esc, leaving the call | `src/editor/lsp/signature.ts:45` |
| Debugger value | Pointer on an expression while paused | The debugger's own delay setting | Yes | + makes it a tree that stays | Expand, set value, menu | Esc, outside click | `src/features/debugger/editor/valueTooltip.ts:511` |
| Folded text | Pointer on a fold | 300 ms | Yes, to scroll | No | None | Esc, scroll | `src/editor/core/cm/foldPreview.ts:64` |
| Replace preview | Replace bar open | At once | No | No | None | Bar closes | `src/editor/core/cm/find.ts:533` |
| Blame column | Pointer on the annotation | 250 ms | Yes | No | Commit link, issue links | 150 ms after leaving | `src/features/vcs/BlamePopup.tsx:169` |
| Inline blame | Pointer on the text at the line end | 300 ms (CodeMirror default) | Yes | No | None, plain text | Leaving | `src/features/vcs/inlineBlame.ts:594` |
| Plugin decoration | Pointer on a plugin mark | CodeMirror hover delay | Yes, with a bridge | No; can be resized | The plugin's, More Actions | Leaving, Esc | `src/features/plugins/decorationHover.ts:79` |
| Plugin line buttons | Pointer on a line | At once | Yes | No | 16px buttons, menu | Leaving the line | `src/features/plugins/hoverActions.ts:258` |
| Image in the message box | Pointer on [Image #n] | CodeMirror hover delay | No | No | None | Leaving | `src/features/agents/composerEditor.ts:61` |
| Variable in a flow | Pointer on {{name}} | CodeMirror hover delay | Yes | No | None | Leaving | `src/features/http-client/api/source/hover.ts:54` |
| Reference chip card | Pointer on a file or image chip | 400 ms | No | No | None | Pointer down, key, scroll | `src/features/agents/ReferenceChip.tsx:300` |
| Commit hover card | Pointer on a commit | List hover delay | Yes | No | Links | 120 ms after leaving | `src/features/vcs/log/CommitRow.tsx:244` |
| Hover balloon (GitHub lists) | Pointer on an avatar, label, status | 600 ms | Yes | No | Links | 120 ms after leaving | `src/features/github/list/HoverBalloon.tsx:54` |
| Turn outline | Pointer on the rail | 100 ms | Yes | Go to Turn… pins it | Filter, jump | 200 ms after leaving | `src/features/agents/session/TurnRail.tsx:473` |
| Symbol peek in a page | Click | At once | It is open | Until closed | Open, Close | Esc, outside click | `src/features/viewers/markdown/SymbolPeek.tsx:134` |
| Comment + button | Pointer on a paragraph | At once | Yes | No | It is the action | 250 ms after leaving | `src/features/comments/RenderedLayer.tsx:678` |
| Cost chart tip | Pointer on a bar | At once (CSS) | No | No | None | Leaving; no keyboard, `aria-hidden` | `src/features/factory/azure/pages/CostPage.tsx:251` |
| Tree popout | Pointer on a cut row | At once | It is the row | No | The row's | Leaving | `src/ui/Tree.tsx:1340` |
| Tooltip | Pointer or focus on a control | 600 ms, 400 ms when warm | No | No | None | Leaving, key, press | `src/ui/Tooltip.tsx:114` |
| Stripe tooltip | Stripe button | As Tooltip | No | No | None | As Tooltip | `src/ui/Tooltip.tsx:114` |
| Native tooltip | `title=` on 839 elements, 70 more from code | The system's | No | No | None | The system's; not on focus | `src/ui/Button.tsx:28` and 5.8 |

There is no way to pin a code hover beside another one, and no way to stack them.

## 5. Inconsistencies

### 5.1 Frame: corner, border, shadow, fill

Counted over the 184 CSS rules that float something.

| Corner | Rules | Examples |
| --- | --- | --- |
| `--radius-popup` (8) | 11 | Editor tooltips, composer completion (`src/features/agents/Composer.module.css`), note on a picture (`src/features/game/Game.module.css:181`) |
| `--radius-popup-large` (10) | 9 | Popup, balloons, inline ask |
| `--radius-small` (4) | 9 | Changed lines popup, grid filter pill, drag ghosts, upload hint, run to cursor |
| 10px typed in | 3 | Design canvas card, tools and mix (`src/features/factory/design/`) |
| 12px typed in | 1 | Comment mode banner (`src/features/comments/Comments.module.css:273`) |
| 3px | 2 or more | Floating toolbar, font zoom |
| `--radius-toolbar-button` | 2 | Cost chart tip, stripe drag ghost |
| `--radius-tooltip` (6), 4 for the stripe | 2 | Tooltip |
| 8 with an inset ring | 1 | Alert dialog |

- Two corners for the same object: hover is 8, the popup it turns into when pinned is 10.
- `DESIGN.md:247` gives popups "8–10px", `DESIGN.md:292` gives 10. `DESIGN.md:237` gives the floating toolbar the popup shadow; in the code it has none.
- Fallbacks disagree: `var(--radius-popup, 10px)` in `src/features/settings/pages/editor/Editor.module.css:615`, `8px` in the rich editor; the menu row's fallback is 5px while the token is 4.
- Borders: `--border-popup` is the rule. `--border` in inline ask, grid filter pill and the add-step list. `--border-strong` in the file drag ghost, the picture note and the design canvas. A ring made of shadow in the reference card, the comment card and the canvas.
- Shadows: `--shadow-popup`, `--shadow-tooltip` (ghosts, run to cursor, cost tip), `--shadow-balloon`, `--shadow-dialog`, and none (floating toolbar, changed lines popup).
- Fills: `--bg-popup`; `--bg-tooltip` on a Popup (`src/features/github/list/HoverBalloon.tsx:54`); `--bg-floating-toolbar`; `--bg-island` on the design canvas.
- Opening: Popup slides down 2px in 80 ms; the hover card slides up 4px in 120 ms (`src/editor/lsp/HoverCard.module.css:15`); balloons slide 12px sideways; the assistant fades in 120 ms.

### 5.2 Rows, paddings and widths

- Row heights: 24 (menus, lists), 22 (menus when compact), 26 (hidden tabs, factory mentions, rich text toolbar), 30 (group rows of Search Everywhere).
- List paddings: `6px 0` (Menu, Select, most pickers), `4px 0` (`src/features/vcs/BranchWidget.tsx:862`), `4px` (SQL completion, filter history), `--space-1` (place menu, phone menu), `--space-1 0` (recipient), `--space-1-5 0` (editable combo), `8px 0 6px` (`src/features/agents/SessionPicker.tsx:160`), `6px` (set aside).
- Popover paddings: 8, 12, `--space-2`, `--space-3`, `10px 12px`, `10px 14px`, `4px 16px 12px`, `4px 8px`, `8px 10px 6px`, `8px 10px 10px 12px`, `6px 8px 6px 12px`.
- Fixed widths: more than 40 different values, from 180 to 1180. Pickers alone use 250, 260, 264, 280, 300, 304, 320, 330, 352, 356, 360, 372, 380, 400, 416, 440, 456, 460 and 480.
- Distance from the anchor: 0, 2, 3, 4 and 6 for Popups; menus opened from code add 0, 2, 4 or 8 below the button by hand (8 in `src/features/github/details/ReviewActions.tsx:114`).
- Text: menus use the UI size; the rich text toolbar menu has 12px (`src/features/viewers/markdown/richEditor/MarkdownRichEditor.module.css`).

### 5.3 The same actions in a different order

- Tab menus. Editor: Close, Close Other Tabs, Close All Tabs. Usages, Find, Hierarchy, Run, Debug and Compare: Close Tab, Close All Tabs, Close Other Tabs. Database results: Close, Others, All, then Pin and Rename. Browser: Pin first. Terminal: Rename first. GitHub: Close and Close Others only.
- Copy. The commit menu starts with Copy Revision Number (`src/features/vcs/log/CommitRow.tsx:291`). The editor menu has Cut, Copy, Paste in its third group. The project view has them in its second. Comparison trees put Copy Path after the open and diff rows.
- Open. "Jump to Source" is first in bookmarks, problems and updated files, but in the middle in the project view and after Show Diff in comparisons.
- Delete is last in most menus. In the project view it sits in the middle, before Reformat Code (`src/features/project-tree/contextMenu.ts:238`).
- Red rows: branch Delete, remote host Delete and configuration Delete are red. Project view Delete…, task Delete… and database Drop… are not.
- Icons: the editor tab menu has icons on 4 of about 30 rows, so its icon column is ragged (`src/editor/core/contextMenus.ts:297`).

### 5.4 The same action under different names or keys

| Action | Names in use |
| --- | --- |
| Close a tab | Close / Close Tab |
| Close the others | Close Other Tabs / Close Others |
| Go to the file | Jump to Source / Edit Source / Open / Open Source / Show Source / Show in Editor |
| Diff in its own tab | Show Diff in a New Tab / Show Diff in New Window / in a New Tab or Window |
| Rename | Rename… / Rename Session… / Rename Tab / Rename File… |
| Take away | Delete / Remove (Delete Bookmark in the gutter, Remove Bookmark in the project view, `src/features/search/index.ts:309` and `:335`) |
| Read again | Refresh / Refresh List / Reload from Disk / Read Now |
| Stop | Stop / Stop Build / Stop Process / Kill process (`src/features/run/PlacedRuns.tsx:122`) |
| Open outside | Open in Browser / View in Browser / View Pull Request in Browser / Open '…' in Browser |
| Copy a link | Copy Link / Copy URL / Copy Pull Request URL |
| Ask the agent | Send to Agent / Ask Agent About Selection / Ask Claude / Ask the Lead |
| Worktree or log options | View Options / Options / More / More Actions |

- Keys typed into the code instead of read from the keymap, so they are wrong after a change of keymap: "F4" (12 rows), "F2" (4), "⌫" (4), "C" (2), "⌥↑", "⌥↓", "←", "→", and "⌘↩" in the inline ask title.
- F4 means Jump to Source in trees and Go to Related Rows in the database grid.

### 5.5 Focus and keyboard

- `restoreFocus={false}` in 14 places. Ten are completions that never took the focus, and one is the rename error; that is right. The ones to look at: Show Usages (`src/features/code-insight/UsagesPopup.tsx:565`), blame details (`src/features/vcs/BlamePopup.tsx:169`), hover balloon (`src/features/github/list/HoverBalloon.tsx:54`).
- Not usable from the keyboard: Send to Agent button after a selection (`tabIndex` -1, `src/features/agents/selectionButton.ts:30`; the action has ⌥⌘I), comment + button, plugin line buttons, reference chip card, cost chart tip (`aria-hidden`), inline blame hover, blame details, image hover, run to cursor button (the action has a key).
- Two kinds of typing in menus: a Menu filters; a context menu jumps by first letter, unless it has a title or numbers.
- Roles differ for one job: `menu` (PathsFilterPopup, ResumeActions), `listbox` (mode picker, completions), `dialog` with buttons inside (stash, assets, set aside), a plain list (projects).

### 5.6 How they close

- Outside click closes all but: composer completion, rename error, New Task once something is typed (`src/features/factory/board/NewTask.tsx:70`).
- Losing the window closes all but: Check RegExp, schemas picker, New Task, expanded field, colour picker.
- "Enter or click outside to apply" in the schemas picker (`src/features/database/IntrospectionPicker.tsx:122`): elsewhere a click outside cancels.
- Scroll closes the reference card, the large image and the folded text, but not other hovers.
- Leaving: a hover goes after 0, 120, 150, 200 or 250 ms. It opens after 0, 100, 250, 300, 400 or 600 ms, or a setting.
- A × is there on some popovers only: hunk popup, submit review, limits, plan, question, symbol peek, in the background. The others close by Esc alone.
- Search windows are Dialogs: `popup` ones close on an outside click by a flag, and only 9 of 285 uses set it.

### 5.7 Parts built again by hand

- **Confirms and prompts: five sets.** `src/workbench/messages.tsx:117` and `src/workbench/inputDialogs.tsx:158`; `src/features/vcs/dialogs.tsx:106` and `:340`; `src/features/services/dialogs.tsx:42`; `src/features/github/ui/dialogs.tsx:61` and `:102`; `src/features/factory/azure/parts/Confirm.tsx:41`.
- **Completion in a text field: 13 lists.** Composer, comment mentions (`src/workbench/review/CommentEditor.tsx:273`), factory mentions (`src/features/factory/task/ActivityBox.tsx:105`), debugger expressions, SQL filter, SQL filter history, program arguments, commit message, push target, branch prefixes, font field, flow steps, EditableCombo.
- **Menus with their own rows and keys:** place item (`src/workbench/PlaceItem.tsx:205`), Resume in (`src/features/agents/sessions/ResumeActions.tsx:134`), repositories filter (`src/features/vcs/PathsFilterPopup.tsx:323`), mode picker (`src/features/agents/ConfigPickers.tsx:1173`), rich text toolbar (`src/features/viewers/markdown/richEditor/RichToolbar.tsx:167`).
- **Hover cards:** code hover, plugin hover, debugger value, blame, commit, GitHub balloon, reference chip, cost tip.
- **Drag ghosts:** the shared one, stripe, project tree, database columns.
- **Speed search bubbles:** Tree, git log, and the letters in lists.

### 5.8 Native tooltips beside ours

839 `title=` attributes on plain elements and 70 set from code show the system's tooltip: late, unstyled, not on focus. By area: agents 170, version control 100, HTTP client 71, factory 58, debugger 41, settings 37, run 34, search 25, language features 24, plugins 21, browser 19, database 17, GitHub 17, code insight 14. `Button` passes `title` to the browser (`src/ui/Button.tsx:28`), while `IconButton` uses our Tooltip, so two buttons side by side differ. Menu hints also use `title`.

### 5.9 Layers

- Values typed in, with no token: 1 (69 rules), 2 (27), 3 (9), 5 (9), 4 (3), 20 (2), 6, 10, 24, 1000 (2), 9999. About 27 rules use a token.
- 1000 typed in: the reference card (`src/features/agents/ReferenceChip.tsx:300`) and the stripe ghost (`src/workbench/toolwindows/ToolWindows.tsx:401`). Both sit level with every Popup.
- The rich text toolbar menus have z 20 and live inside the editor, so a panel can cut them off. They are not in the Esc stack.
- A plugin overlay is just above dialogs (`src/features/plugins/views/overlay.tsx:60`), below popups.
- Balloons are at 899, under dialogs. News that arrives while a dialog is open is dimmed with the rest.

### 5.10 Colours and text

- 48 hex colours in component CSS, among them `src/features/agents/Automations.module.css:351` and the GitHub palette (`src/features/github/ui/palette.css`).
- Text that is in neither catalog: `src/features/deployment/SyncPreview.tsx:55` ("Deployment content comparison"), `src/features/run/UnitTestsView.tsx:214` ("Test output"), a placeholder in `src/features/run/ConfigForm.tsx:665`, and the foot "↵ Rename · Esc Cancel" in `src/editor/lsp/Popups.tsx`. The last one shows in every name popup that gives no hint of its own.
- 11 `aria-label` texts are written on plain elements without translation, for example `src/features/settings/keymap/RecordShortcutDialog.tsx:274` and `src/editor/core/view/EditorArea.tsx:436`.
- Feet: only completion, composer, Switch Session, Run Anything and the name popup teach keys, each with its own glyphs: `<kbd>`, `Kbd`, or plain text. ↩ is drawn as "↵", "⏎" and "↩".

## 6. Counts

**631 popups** in all: 576 rows in part 2 and 55 more lists in 2.1.1. The 408 Selects count as one, and so does each family of confirms, prompts, hints and balloons. A menu that opens in two ways (pointer and keyboard, or with and without the ask box) has two rows: 25 rows repeat another row's items.

| Kind | Count |
| --- | --- |
| menu | 218 |
| context menu | 148 |
| list | 102 |
| popover | 44 |
| hover | 28 |
| other | 23 |
| search | 16 |
| completion | 14 |
| confirm | 11 |
| floating toolbar | 8 |
| drag | 8 |
| tooltip | 7 |
| balloon | 4 |

| Built on | Count |
| --- | --- |
| showContextMenu | 241 |
| Menu | 113 |
| Popup | 87 |
| Editor list popup (on Popup) | 64 |
| own (no primitive) | 39 |
| Dialog | 36 |
| CodeMirror tooltip | 16 |
| PickerPopup | 14 |
| Popup, with own rows or frame | 12 |
| FontZoomIndicator | 1 |
| ColorPicker | 1 |
| Select | 1 |
| EditableCombo | 1 |
| SearchHistoryMenu | 1 |
| Tooltip | 1 |
| browser | 1 |
| Balloons | 1 |
| Toast | 1 |

Own implementations: **39** with no primitive, and **12** that use Popup but draw their own rows or frame.

| Calls and uses | Count |
| --- | --- |
| Select | 408 |
| Dialog | 285 |
| Menu and MenuList | 128 |
| showContextMenu | 241 |
| Popup | 111 |
| PickerPopup | 9 |
| showHint | 178 |
| openPopup | 76 |
| notify | 97 |
| registerOverlay | 103 |
| confirm, confirmDialog, askFirst, confirmChecked | 172 |
| promptInput, promptText | 55 |
| Tooltips through the primitive (IconButton title, tooltipAttrs, data-tooltip) | 1397 + 428 + 21 |
| Native title= tooltips (JSX, set in code) | 839 + 70 |

## 7. Appendix: dialogs

285 uses of `Dialog` in code; one line each. Those also in part 2 (search dialogs, confirms) are marked ●.

- File picker shell, 560: `src/ui/FilePickDialog.tsx:102`
- verbatimTitle && typeof label === "string" ? ‹>{label}‹/> :…: `src/ui/PickerPopup.tsx:25`
- Vim Action List, 680: `src/features/vim/ActionList.tsx:184` ●
- Download JDK, 460: `src/features/settings/languages/DownloadJdkDialog.tsx:102`
- Add Python Interpreter, 680: `src/features/settings/languages/AddInterpreterDialog.tsx:317`
- Interpreter Paths: ‹…›, 620: `src/features/settings/languages/InterpreterPathsDialog.tsx:141`
- Project Structure, 1040: `src/features/settings/languages/ProjectStructurePage.tsx:2465`
- useSettingsTitle(), 980: `src/features/settings/dialog/SettingsDialog.tsx:273`
- Ssh Folder Dialog (title set by the caller), 520: `src/features/settings/components/SshFolderDialog.tsx:84`
- mouse ? "Mouse Shortcut" : "Keyboard Shortcut, 352: `src/features/settings/keymap/RecordShortcutDialog.tsx:84`
- Keymap Dialogs (title set by the caller), 380: `src/features/settings/keymap/KeymapDialogs.tsx:27`
- Add Action, 480: `src/features/settings/pages/QuickListsBody.tsx:101`
- isNew ? "New File Type" : "Edit File Type, 520: `src/features/settings/pages/CustomFileTypeDialog.tsx:65`
- connection.kind === "local" ? "Choose Folder" : "Choose Rem…, 520: `src/features/settings/pages/DeploymentBody.tsx:194`
- Configure GPG Signature: `src/features/settings/pages/GitSigningRow.tsx:67`
- Configure GPG Signature, 540: `src/features/settings/pages/GitSigningRow.tsx:216`
- Inspections Body (title set by the caller), 380: `src/features/settings/pages/editor/InspectionsBody.tsx:533`
- Rename, 480: `src/features/database/ObjectDialogs.tsx:217`
- Confirm Drop, 520: `src/features/database/ObjectDialogs.tsx:323`
- Truncate, 520: `src/features/database/ObjectDialogs.tsx:381`
- what === "database" ? "New Database" : "New Schema, 560: `src/features/database/ObjectDialogs.tsx:460`
- Confirm Drop, 520: `src/features/database/ObjectDialogs.tsx:562`
- Modify Table ‹…›, 440: `src/features/database/ObjectDialogs.tsx:728`
- Object Dialogs (title set by the caller), 760: `src/features/database/ObjectDialogs.tsx:1114`
- Data Source from URL, 560: `src/features/database/ObjectDialogs.tsx:1999`
- folder ? tx("Rename Data Source Folder") : tx("New Data Sou…, 480: `src/features/database/ObjectDialogs.tsx:2177`
- Export Data, 860: `src/features/database/ExportDialog.tsx:144`
- Export with 'mysqldump' (‹…›), 760: `src/features/database/MysqlDumpDialogs.tsx:154`
- Restore with 'mysql' (‹…›), 720: `src/features/database/MysqlDumpDialogs.tsx:299`
- dialogTitle, 720: `src/features/database/Grid.tsx:1138`
-  draft ? profiles.some((d) => d.id === draft.id) ? "Edit JD…, 640: `src/features/database/JdbcDriverProfiles.tsx:155`
- confirm === "trust" ? "Trust JDBC Driver?" : "Delete JDBC D…, 520: `src/features/database/JdbcDriverProfiles.tsx:347`
- ‹…› Query History, 820: `src/features/database/DataDialogs.tsx:62`
- Import Data into ‹…›.‹…›, 720: `src/features/database/DataDialogs.tsx:194`
- initial ? tx`Data Source: ‹…›` : "New Data Sour…, 760: `src/features/database/SourceDialog.tsx:2316`
- Connect to ‹…›, 400: `src/features/database/Dialogs.tsx:39`
- SSH: ‹…›, 440: `src/features/database/Dialogs.tsx:98`
- Parameters, 480: `src/features/database/Dialogs.tsx:145`
- DDL: `src/features/database/Dialogs.tsx:203`
- t("Workspace Settings"), 480: `src/features/database/WorkspaceEditor.tsx:770`
- Diagram in a popup: `src/features/database/DiagramView.tsx:638` ●
- Json Value Editor (title set by the caller), 760: `src/features/database/JsonValueEditor.tsx:253`
- Export with 'pg_dump' (‹…›), 720: `src/features/database/DumpDialogs.tsx:594`
- Restore with 'pg_restore'/'psql' (‹…›, 720: `src/features/database/DumpDialogs.tsx:807`
- Compare Structure, 1040: `src/features/database/SchemaCompareDialog.tsx:244`
- Trust and Open Project?, 600: `src/features/project-trust/index.tsx:33`
- Trust File?, 600: `src/features/project-trust/fileTrust.tsx:68`
- New Language Server, 480: `src/features/tools/ServerSettings.tsx:546`
- Specify Inspection Scope, 440: `src/features/analysis/AnalysisDialogs.tsx:89`
- Run Inspection by Name, 460: `src/features/analysis/AnalysisDialogs.tsx:150`
- Run Code Cleanup, 440: `src/features/analysis/AnalysisDialogs.tsx:239`
- Reformat Code, 440: `src/features/analysis/AnalysisDialogs.tsx:297`
- Locate Duplicates, 440: `src/features/analysis/AnalysisDialogs.tsx:371`
- replace ? "Structural Replace" : "Structural Search, 620: `src/features/analysis/AnalysisDialogs.tsx:493`
- Replace Structurally: Preview, 720: `src/features/analysis/AnalysisDialogs.tsx:578`
- Choose Projects, 640: `src/features/app/WorkspaceDialog.tsx:210`
- mode === "create" ? "New Workspace" : "Manage Workspace, 640: `src/features/app/WorkspaceDialog.tsx:287`
- termination (title set by the caller), 420: `src/features/app/termination.tsx:30`
- New Project (title set by the caller), 640: `src/features/app/NewProject.tsx:302`
- New Project (title set by the caller), 880: `src/features/app/NewProject.tsx:332`
- t("app.keymap.title"), 720: `src/features/app/KeymapReference.tsx:98` ●
- About, 520: `src/features/app/AboutDialog.tsx:73`
- Invalidate Caches, 480: `src/features/app/InvalidateCaches.tsx:57`
- End Remote Process, 460: `src/features/remote-dev/RemoteResources.tsx:788`
- Change Limits Dialog (title set by the caller), 460: `src/features/remote-dev/ChangeLimitsDialog.tsx:190`
- consent (title set by the caller), 520: `src/features/plugins/consent.tsx:149`
- Import Theme from JetBrains IDE, 640: `src/features/plugins/IntellijThemesDialog.tsx:67`
- dialog (title set by the caller), initialSize.w: `src/features/plugins/views/dialog.tsx:110`
- Report to the Moderators, 420: `src/features/plugins/Reviews.tsx:461`
- Screenshot viewer, min(1100px, 92vw): `src/features/plugins/Screenshots.tsx:109` ●
- Open File Request, 480: `src/features/web/FileApiConfirmDialog.tsx:19` ●
- Add Provider, 440: `src/features/agents/ModelServicesPage.tsx:44`
- Install Agent Skill, 680: `src/features/agents/InstallSkillDialog.tsx:179`
- Agent settings: `src/features/agents/ConfigPickers.tsx:401`
- Add Custom Agent, 560: `src/features/agents/AgentList.tsx:875`
- Duplicate ‹…›, 560: `src/features/agents/AgentList.tsx:1096`
- Add Rule or Instruction: `src/features/agents/MemoryPage.tsx:656`
- Promote Memory to AGENTS.md: `src/features/agents/MemoryPage.tsx:811`
- Import Sessions, 560: `src/features/agents/ImportSessionsDialog.tsx:274`
- Switch Session, windowSize.w: `src/features/agents/sessions/SessionsPopup.tsx:587` ●
- mode === "edit" ? tx("Configure MCP Server") : tx("Add MCP …, 580: `src/features/agents/McpServersPage.tsx:1368`
- Import .automation.md, 540: `src/features/agents/AutomationsEditor.tsx:1023`
- Export .automation.md, 540: `src/features/agents/AutomationsEditor.tsx:1072`
- formatMessage(tx("Approve Plugin Capabilities — {name}"), {…, 520: `src/features/agents/AgentPluginsPage.tsx:1007`
- Plugin Marketplaces, 520: `src/features/agents/AgentPluginsPage.tsx:1140`
- Install Agent Plugin, 520: `src/features/agents/AgentPluginsPage.tsx:1439`
- editing ? tx("Edit Automation") : tx("New Automation"), 560: `src/features/agents/AutomationDialog.tsx:766`
- formatMessage(tx("Install MCP Server — {name}"), { name: en…: `src/features/agents/McpRegistryBrowse.tsx:748`
- source === "vcs" ? "Install from Version Control" : "Instal…, 520: `src/features/python-packages/PackagesView.tsx:550`
- t`‹…› wants to run ‹…›, 480: `src/features/mcp/ConfirmDialog.tsx:15` ●
- Manage Projects / Recent Projects, 560: `src/features/welcome/RecentProjectsPopup.tsx:28` ●
- tx(filter.name ? "Edit TODO Filter" : "Add TODO Filter"), 380: `src/features/todo/TodoSettingsPage.tsx:44`
- Search Everywhere; Go to Class, File, Symbol; Find Action; Text, 700: `src/features/search/everywhere/SearchEverywhere.tsx:716` ●
- Bookmarks, 820: `src/features/search/bookmarks/BookmarkPopups.tsx:322` ●
- Edit Bookmark Description, 420: `src/features/search/bookmarks/BookmarkPopups.tsx:412`
- current ? "Rename Bookmark List" : "New Bookmark List, 420: `src/features/search/bookmarks/BookmarkPopups.tsx:469`
- Scopes, 640: `src/features/search/find/ScopesDialog.tsx:120`
- Find in Files / Replace in Files, 820: `src/features/search/find/FindInFiles.tsx:729` ●
- File Structure, 540: `src/features/search/structure/StructureView.tsx:394` ●
-  ‹span className={styles.popupTitle}> ‹span className={styl…, 540: `src/features/search/structure/StructureView.tsx:609` ●
- Recent Files; Switcher, switcher ? 560 : 720: `src/features/search/recent/RecentPopups.tsx:375` ●
- Recent Locations, 720: `src/features/search/recent/RecentPopups.tsx:704` ●
- Publish ‹…›, 480: `src/features/dotnet/PublishDialog.tsx:52`
- tx(TITLES[request.command] ?? "EF Core"), 500: `src/features/dotnet/EfDialog.tsx:61`
- Edit Macros, 620: `src/features/macros/MacrosDialog.tsx:86`
- project ? tx`Site Data · ‹…›` : tx("Site Data"), 520: `src/features/browser/SiteDataDialog.tsx:170`
- SSH, 480: `src/features/ssh/AskpassDialog.tsx:23`
- tx(askpassTitle(p)), 440: `src/features/ssh/AskpassDialog.tsx:40`
- t`Update ‹…› in Jira, 720: `src/features/jira/ticket/UpdateInJiraDialog.tsx:41`
- dialogs (title set by the caller), 540: `src/features/github/ui/dialogs.tsx:61`
- Confirm and prompt (GitHub), 360: `src/features/github/ui/dialogs.tsx:102` ●
- Create Gist, 460: `src/features/github/gist/createGist.tsx:58`
- New Remote Branch for Pull Request, 420: `src/features/github/create/RemoteBranchDialog.tsx:18`
- Share Project on GitHub, 480: `src/features/github/share/shareProject.tsx:65`
- Push to GitHub, 560: `src/features/github/share/shareProject.tsx:133`
- Find Usages, 460: `src/features/code-insight/FindUsagesDialog.tsx:92`
- Commit Message Dialog (title set by the caller), 620: `src/features/vcs/CommitMessageDialog.tsx:174`
- File Revision Chooser (title set by the caller): `src/features/vcs/FileRevisionChooser.tsx:137`
- Conflicts, 680: `src/features/vcs/conflictsUi.tsx:358`
- Configure Subversion Branches (‹…›), 540: `src/features/vcs/svnPanels.tsx:231`
- Compare with Branch (‹…›), 640: `src/features/vcs/svnPanels.tsx:362`
- Switch Working Copy URL (‹…›), 540: `src/features/vcs/svnPanels.tsx:556`
- Repository at ‹…›, 1000: `src/features/vcs/RevisionBrowser.tsx:116`
- Create Patch, 560: `src/features/vcs/patches.tsx:378`
- Apply Patch, 660: `src/features/vcs/patches.tsx:955`
- plan ? tx("Edit Git Rebase Plan") : tx("Edit Commit Message…, plan ? 780 : 520: `src/features/vcs/rebaseEditor.tsx:129`
- repo ? tx`Cleanup Working Copy (‹…›)` : tx("Cleanup Wor…, 480: `src/features/vcs/svnWcOps.tsx:235`
- paths.length === 1 ? tx("Unlock File") : tx`Unlock Files ($…, 440: `src/features/vcs/svnWcOps.tsx:287`
- repo ? tx`Update Subversion (‹…›)` : tx("Update Directo…, 500: `src/features/vcs/svnWcOps.tsx:389`
- Subversion Properties: ‹…›, 620: `src/features/vcs/svnWcOps.tsx:511`
- New Worktree, 560: `src/features/vcs/NewWorktreeDialog.tsx:350`
- New Changelist, 500: `src/features/vcs/changelistsUi.tsx:193`
- Edit Changelist, 500: `src/features/vcs/changelistsUi.tsx:232`
- changelists Ui (title set by the caller), 500: `src/features/vcs/changelistsUi.tsx:428`
- Git User Name Is Not Defined, 440: `src/features/vcs/commitIdentity.tsx:104`
- diffTitle(diff), 960: `src/features/vcs/RebasePlanChanges.tsx:21`
- svn Checkout (title set by the caller), 520: `src/features/vcs/svnCheckout.tsx:147`
- Choose Revision, 640: `src/features/vcs/svnCheckout.tsx:584`
- SVN Checkout Options, 560: `src/features/vcs/svnCheckout.tsx:674`
- Git Reset, 520: `src/features/vcs/operations.tsx:756`
- Tag, 500: `src/features/vcs/operations.tsx:941`
- operations (title set by the caller), input ? 1100 : 680: `src/features/vcs/operations.tsx:1486`
- Changed files, 520: `src/features/vcs/RebasePlanDialog.tsx:242`
- Rebase Plan Dialog (title set by the caller), 960: `src/features/vcs/RebasePlanDialog.tsx:302`
- reviewOnly ? "Local Changes Prevent Merge" : text.title, 600: `src/features/vcs/LocalChangesReviewDialog.tsx:196`
- Update Project, single ? 540 : 420: `src/features/vcs/remoteUi.tsx:172`
- Push Commits: `src/features/vcs/remoteUi.tsx:455`
- only === undefined ? "Push Commits" : tx`Push Commits to ‹…›: `src/features/vcs/remoteUi.tsx:957`
-  source && remote && !waitingForCommit ? tx`Push Commits to…: `src/features/vcs/remoteUi.tsx:1514`
- onPick ? tx("Select Subversion URL") : tx("Browse Subversio…, min(940px, calc(100vw - 48px)): `src/features/vcs/svnBrowser.tsx:293`
- Export from Subversion, 540: `src/features/vcs/svnBrowser.tsx:500`
- Select Merge Variant, 460: `src/features/vcs/svnMergeFrom.tsx:164`
- svn Merge From (title set by the caller), 680: `src/features/vcs/svnMergeFrom.tsx:327`
- svn Merge From (title set by the caller), 520: `src/features/vcs/svnMergeFrom.tsx:447`
- ‹…›, Local Changes Intersection, 620: `src/features/vcs/svnMergeFrom.tsx:470`
- perforce (title set by the caller), 420: `src/features/vcs/perforce.tsx:162`
- Log In to Perforce, 380: `src/features/vcs/perforce.tsx:291`
- Integrate, 520: `src/features/vcs/perforce.tsx:355`
- Prompt (version control), inline ? 520 : 420: `src/features/vcs/dialogs.tsx:214` ●
- Filter by Date, 360: `src/features/vcs/dialogs.tsx:498`
- tx(commits.length > 1 ? "Commit Messages" : "Commit Message…, 960: `src/features/vcs/log/CommitMessage.tsx:272`
- Shelve Changes, 540: `src/features/vcs/shelf.tsx:421`
- Unshelve Changes, 560: `src/features/vcs/shelf.tsx:559`
- diff Dialog (title set by the caller), calc(100vw - 64px): `src/features/vcs/diffDialog.tsx:112`
- Commit Changes, diff ? 1040 : 880: `src/features/vcs/CommitDialog.tsx:114`
- Compare Branches (title set by the caller), 640: `src/features/vcs/CompareBranches.tsx:114`
- Convert Working Copy Format, 440: `src/features/vcs/svnWorkingCopies.tsx:384`
- scope === "unstaged" ? "Rollback Unstaged Changes" : "Rollb…, 540: `src/features/vcs/changeOps.tsx:944`
- Stash, 440: `src/features/vcs/changeOps.tsx:1173`
- fixed && repo ? tx`Unstash Changes in ‹…›` : …, 600: `src/features/vcs/changeOps.tsx:1365`
- Filter by Paths, 432: `src/features/vcs/PathFilterDialog.tsx:193`
- Pull to ‹…›, 640: `src/features/vcs/gitMenuDialogs.tsx:324`
- head ? tx`Merge into ‹…›` : "Merge, 640: `src/features/vcs/gitMenuDialogs.tsx:626`
- head ? tx`Rebase ‹…›` : "Rebase, 640: `src/features/vcs/gitMenuDialogs.tsx:910`
- Git Remotes, 600: `src/features/vcs/gitMenuDialogs.tsx:1037`
- remote ? "Edit Remote" : "Define Remote, 460: `src/features/vcs/gitMenuDialogs.tsx:1220`
- Compare with Revision, 460: `src/features/vcs/RevisionChooser.tsx:194` ●
- Paths Affected by ‹…›: `src/features/vcs/StashChanges.tsx:29`
- Commit Chooser (title set by the caller), 520: `src/features/vcs/CommitChooser.tsx:59`
- GraphQL Environment Variables, 480: `src/features/graphql/EnvironmentDialog.tsx:43`
- prompt.ssh.startsWith("ftp:") ? "FTP Password" : "SSH Passw…, 420: `src/features/deployment/Dialogs.tsx:19`
- Open External Link?: `src/features/viewers/markdown/MdxLivePreview.tsx:576`
- Move HTTP Requests, 560: `src/features/http-client/MoveRequestsDialog.tsx:88`
- Cookies, 760: `src/features/http-client/CookiesDialog.tsx:35`
- Sign-In Profiles, 640: `src/features/http-client/api/ui/ProfilesDialog.tsx:115`
- File Nesting, 520: `src/features/project-tree/FileNestingDialog.tsx:66`
- Rename, 460: `src/features/project-tree/FileRefactorDialogs.tsx:219`
- Move, 520: `src/features/project-tree/FileRefactorDialogs.tsx:383`
- Copy, 520: `src/features/project-tree/FileRefactorDialogs.tsx:527`
- Refactoring Preview: ‹…›, 680: `src/features/project-tree/RefactoringPreview.tsx:140`
- Create Library, 460: `src/features/project-tree/AddLibraryDialog.tsx:81`
- Breakpoints, 760: `src/features/debugger/ui/Overlays.tsx:676`
- Mark Object, 380: `src/features/debugger/ui/Overlays.tsx:1142`
- Evaluate, 620: `src/features/debugger/ui/Overlays.tsx:1269`
- Debug, 420: `src/features/debugger/ui/Overlays.tsx:1423` ●
- state.mode === "unity" ? "Attach to Unity Process" : "Attac…, 780: `src/features/debugger/ui/Overlays.tsx:1493`
- Open Core Dump, 520: `src/features/debugger/ui/CoreDumpDialog.tsx:28`
- Table View Dialog (title set by the caller), 700: `src/features/debugger/ui/TableViewDialog.tsx:104`
- `‹…›‹…›}` : ""}`…, clamp(420px, 50vw, 820px): `src/features/debugger/ui/VariablesView.tsx:805` ●
- Response Overrides, 760: `src/features/debugger/js/OverridesDialog.tsx:70`
- Abort Operation: `src/features/debugger/streams/StreamAbortDialog.tsx:32`
- Choose Stream Chain, 560: `src/features/debugger/streams/StreamChainChooser.tsx:38` ●
- Abbreviation Dialog (title set by the caller), 420: `src/features/templates/emmet/AbbreviationDialog.tsx:36`
- Create Resource Bundle, 440: `src/features/templates/files/ResourceBundleDialog.tsx:96`
- Save File as Template…, 440: `src/features/templates/files/SaveFileTemplateDialog.tsx:75`
- New, 320: `src/features/templates/files/NewFileDialog.tsx:98` ●
- New ‹…›, hasVariables ? 380 : 320: `src/features/templates/files/NewFileDialog.tsx:245` ●
- Pair Dialog (title set by the caller), 460: `src/features/mobile-pairing/PairDialog.tsx:138`
- Export to HTML, 500: `src/features/export-html/ExportHtmlDialog.tsx:127`
- Export to HTML, 500: `src/features/export-html/ExportHtmlDialog.tsx:255`
- Connect to Jupyter Server, 480: `src/features/notebook/jupyterServer.tsx:75`
- Reload Notebook from Disk: `src/features/notebook/NotebookEditor.tsx:440`
- Environment Variables, 560: `src/features/run/EnvDialog.tsx:129`
- Add Service (‹…›), 420: `src/features/run/serviceImport.tsx:79`
- Export Test Results, 500: `src/features/run/ExportTestResultsDialog.tsx:158`
- Pair Devices Using Wi-Fi, 460: `src/features/run/AndroidPairDialog.tsx:73`
- TASK_LABELS[kind], 460: `src/features/run/BeforeLaunchTasks.tsx:56`
- Analyze Stack Trace, 634: `src/features/run/stackTrace.tsx:193`
- SSH Authentication, 420: `src/features/run/dialogs.tsx:82`
- dialogs (title set by the caller), 420: `src/features/run/dialogs.tsx:120`
- VM Options, 520: `src/features/run/TomcatSettings.tsx:1127`
- Application Servers, 720: `src/features/run/TomcatSettings.tsx:1262`
- Tomcat Server, 440: `src/features/run/TomcatSettings.tsx:1533`
- Run/Debug Configurations, 860: `src/features/run/EditConfigsDialog.tsx:513`
- Generate Javadoc, 520: `src/features/javadoc/JavadocDialog.tsx:50`
- Coverage Reports, 560: `src/features/coverage/reports.tsx:201`
- Generate Coverage Report, 520: `src/features/coverage/GenerateReportDialog.tsx:103`
- Quit OpenIDEA?, 680: `src/features/factory/board/Quit.tsx:57`
- Start over with a new factory?, 460: `src/features/factory/board/TurnedOff.tsx:52`
- Plan a Move, 560: `src/features/factory/board/Inspecting.tsx:109`
- Clean up ‹…›, 520: `src/features/factory/azure/resources/registry.tsx:513`
- Replay message ‹…›, 560: `src/features/factory/azure/resources/bus.tsx:259`
- Send this request to your machine?, 600: `src/features/factory/azure/local/LocalPage.tsx:657`
- Make an alert in ‹…›, 520: `src/features/factory/azure/system/MakeAlert.tsx:96`
- plan.summary, 600: `src/features/factory/azure/parts/Confirm.tsx:90`
- request.summary, 600: `src/features/factory/azure/parts/Confirm.tsx:161`
- Activate ‹…›, 520: `src/features/factory/azure/ops/PimGroups.tsx:419`
- Resolve the incident?, 480: `src/features/factory/azure/incident/IncidentPage.tsx:412`
- Move the traffic of ‹…›, 520: `src/features/factory/azure/pages/AppPage.tsx:714`
- Restart a revision of ‹…›, 480: `src/features/factory/azure/pages/AppPage.tsx:783`
- Open a console in ‹…›, 480: `src/features/factory/azure/pages/AppPage.tsx:833`
- Set ‹…› in ‹…›, 480: `src/features/factory/azure/pages/ConfigPage.tsx:513`
- Undo the start?, 440: `src/features/factory/setup/page/UndoStart.tsx:69`
- Forget what was found?, 440: `src/features/factory/setup/page/SetupHead.tsx:345`
- Files the factory will write, 820: `src/features/factory/setup/Review.tsx:405`
- The plan, 720: `src/features/factory/setup/Review.tsx:466`
- Install the runner on ‹…›, 560: `src/features/factory/setup/MissingRunner.tsx:131`
- Table in full, min(1180px, calc(100vw - 96px)): `src/features/factory/shared/DocTable.tsx:252` ●
- Restore version ‹…›?, 560: `src/features/factory/manage/Versions.tsx:334`
- Edit Dialog (title set by the caller), width: `src/features/factory/manage/EditDialog.tsx:36`
- Turn off the factory of ‹…›?, 480: `src/features/factory/manage/TurnOff.tsx:40`
- Clean up finished work?, 560: `src/features/factory/manage/Usage.tsx:680`
- Factory memory search, 1080: `src/features/factory/manage/Memory.tsx:260` ●
- Create Container, 480: `src/features/services/createContainer.tsx:84`
- Prompt (services), 420: `src/features/services/dialogs.tsx:77` ●
- Run Command in Container, 420: `src/features/services/dialogs.tsx:134`
- existing ? "Edit Docker Connection" : "New Docker Connectio…, 480: `src/features/services/dialogs.tsx:262`
- existing ? "Edit Docker Registry" : "New Docker Registry, 480: `src/features/services/dialogs.tsx:414`
- Edit Starters…: `src/features/build-tools/EditStarters.tsx:82`
- holders (title set by the caller), 880: `src/workbench/newProject/holders.tsx:77`
- Prompt for one text, 420: `src/workbench/inputDialogs.tsx:240` ●
- Choose one (chooseItem), 360: `src/workbench/inputDialogs.tsx:321` ●
- Choose several (pickItems), 420: `src/workbench/inputDialogs.tsx:480` ●
- input Dialogs (title set by the caller), 520: `src/workbench/inputDialogs.tsx:726`
- Customize Main Toolbar, 760: `src/workbench/MainToolbarDialog.tsx:103`
- Choose Action Icon, 420: `src/workbench/MainToolbarDialog.tsx:379`
- Cli Sign In Dialog (title set by the caller), 640: `src/workbench/CliSignInDialog.tsx:309`
- messages (title set by the caller), message.width ?? (message.presentation === message ? undefined : 460): `src/workbench/messages.tsx:157`
- Workspace Views (title set by the caller): `src/phone/WorkspaceViews.tsx:171`
- Change File Encoding, 384: `src/editor/core/view/StatusItems.tsx:745`
- Choose Content to Paste, 560: `src/editor/core/view/PasteHistoryDialog.tsx:217` ●
- Go to Line:Column, 340: `src/editor/core/view/GotoLineDialog.tsx:35` ●
- Python Create Test Dialog (title set by the caller), 540: `src/editor/navigation/PythonCreateTestDialog.tsx:64`
- Member Chooser Dialog (title set by the caller), 520: `src/editor/lsp/MemberChooserDialog.tsx:87`
- Rename, 440: `src/editor/lsp/Popups.tsx:693`
- rename ? "Rename" : popup.title, 560: `src/editor/lsp/Popups.tsx:967`
- Popups (title set by the caller), 400: `src/editor/lsp/Popups.tsx:1115`
- Add Imports on Paste, 460: `src/editor/lsp/Popups.tsx:1191`
- Generate Go Type from JSON, 560: `src/editor/lsp/GoTypeFromJsonDialog.tsx:40`
- Change Signature, 640: `src/editor/refactor/ChangeSignatureDialog.tsx:114`
- Extract Interface, 560: `src/editor/refactor/ExtractInterfaceDialog.tsx:70`
- Hierarchy Dialog (title set by the caller), 560: `src/editor/refactor/HierarchyDialog.tsx:62`
- Move, 560: `src/editor/refactor/PythonMoveDialog.tsx:61`

## Not verified

- The app was not run. Nothing here was seen on screen: no colour, overlap or animation was checked.
- Rows marked `‹…›` in part 3, and what plugins add at run time: menus, hovers, overlays, status popups and dialogs of a plugin depend on the plugin.
- Conditions in part 3 are cut at about 50 characters. The code has the whole test.
- The native macOS menu bar, the tray and dock menus, and the system's file panels.
- The phone shell was read, not tried. Which popups become sheets was read from `PickerPopup` and `Menu`, not from each caller.
- "Opens" for smaller menus, and "Inside" where it is in plain words, are read from the component. A trigger that comes from a caller far away may be described too narrowly.
- Counts of corners, layers and native tooltips come from a scan of the CSS and the JSX; a style set in code is counted only where named.
- Popups drawn inside the pages of the larger design folders were not compared with the code.
