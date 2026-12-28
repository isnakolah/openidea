# code: everything that pops up in code

`PopHoverIdea` bets that a card you pin belongs beside its line, not over the code. `PopFixesIdea` bets that the change itself is a better list than a list of names.

## Boards

| Board | Height | Holds | Flags |
| --- | --- | --- | --- |
| `PopComplete` | 1434 | Completion with documentation; Parameter Info; both together; rename; loading; nothing found; workspace file; three name popovers | `sort:true`, `doc:false`, `cur:{"cpl":n}` |
| `PopFixes` | 1388 | Context actions with preview; a submenu; Refactor This, Generate, Unwrap, Surround With; import hint and list; live template; Smart Step Into; occurrences; expressions; computing; nothing | tweak `sub`; `cur:{"fix"/"liv"/"sst"/"occ"/"exp":n}` |
| `PopTargets` | 1526 | Show Usages; Quick Definition; targets; Quick Preview; searching; folding regions; SSH hosts; navigation bar; breadcrumb; no usages | `q:2`, `cur:{"usg":n}` |
| `PopHoverMore` | 1551 | Value and its members; blame; changed lines; plugin mark; request variable; column; ⌘ hover; type; fold; replace; image; macro; a value that fails | `tree:false`, `hunk:"staged"`, `mac:2`, tweak `sub` |
| `PopGutter` | 1379 | Gutter and blame menus; breakpoint; ten small menus; three strips; three hints | tweak `sub`; `bp:false`, `thread:true` |
| `PopEditorTools` | 1176 | Find options and filter; highlighting level; Paste from History; Ask; colour; Check RegExp; Go to Line | `smp:"ORD-"`, `prb:false`, `cur:{"clp":n}` |
| `PopHoverIdea` | 1119 | Cards in the margin; how one gets there; no room; the thing is gone | `margin:false`, `c1`/`c2`/`c3`: `shut`, `off`; `lit` |
| `PopFixesIdea` | 798 | Four fixes stepped through in the text; the count; wider scope; a name to give; nothing; looking; after | tweak `fix`; `n`, `taken:true` |

All pass `check.mjs --strict` with 0 problems and 0 warnings, in both themes, by default and with the flags above (every submenu too).
**Nobody has seen a render.** Widths and heights are sums and estimates of text width, not measurements.

## Ideas of our own

| Idea | Where |
| --- | --- |
| The line itself shows what ↩ will write, in hint ink, as you move through the names | `PopComplete`, While you type |
| Parameter Info above the line and names under it, together; names that fit the argument's type come first | `PopComplete`, Both at once |
| Nothing found offers the nearest name and creating the missing one | `PopComplete`, Nothing found |
| Each choice lights its own part of the text: occurrences, expressions, calls to step into | `PopFixes` |
| A fix that applies elsewhere carries the counts for file, project and solution in its submenu | `PopFixes`, With a choice inside |
| A null value says which line set it | `PopHoverMore`, A value, while paused |
| Paste from History puts the text at the caret before you take it; 1 to 9 paste at once | `PopEditorTools` |
| Go to Line lights the line before you go | `PopEditorTools` |
| A pinned card can hold your own note, and says when its thing was removed and what replaced it | `PopHoverIdea` |
| ← → widen a fix from here to the file to the project | `PopFixesIdea` |

## Where the standard did not fit

- **Parameter Info** has no foot in part 6. The task asked for keys in the foot, so the full card has one; the short form in Both at once has none.
- **Hover delays.** One rule for all: `PopHoverMore` states it in its head and gives each card its time (300 ms by pointer, at once by key). What was 0, 100, 250, 400 or 600 ms in code is one number.
- **Plugin card.** Its actions carry icons because a Card's fixes do; the submenu for the rest is a Menu inside a Card, which the standard does not mention.
- **Gutter menu.** Soft-Wrap and Rendered Documentation moved into Appearance ▸: as checks at the top level they would leave a ragged leading column. The submenu has eleven rows.
- **Find options** mixes checks and actions, so its leading column is empty on the action rows.
- **Completion documentation** is a column of the same frame, not a second card. It closes with its foot icon.
- **Quick Preview** is 90 % of its slice (778), standing in for 90 % of a window.
- **Foot in a narrow menu.** At about 255 wide the Ask line only fits a short name ("this file", not the image's name).

## Built beside the kit

`.cv` (code body with diff lines and line numbers), `.two` (list and preview in one frame), `.seg` (segmented choice), `.crb` (crumbs in a head), and `tick()` in the script, which keeps checks and radio choices.

## Open questions

1. The two bold boards need new keys or reuse: is F1 right for "pin in the margin", and may ↑ ↓ be taken from the caret while a fix is previewed?
2. Values "set in ‹file:line›" need the debugger to keep a history of writes. Not every debugger can: hide the line, or say nothing is known?
3. Only the Selected code strip appears with a selection. Should Copy be on it, or only Ask and the plugins' buttons?
4. Names I chose where the inventory had only an action id or a longer label: Follow Moved Lines ▸, Write It into the Code, Jump to Parameter, Except Both. They need a check against the text catalog.

## Coverage: 2.1

A pointer and keyboard pair is one drawing. Rows drawn on the anchors are named as such and not redrawn.

| Row | Drawn |
| --- | --- |
| Code completion | PopComplete: While you type, Both at once, While it loads, Nothing found |
| Parameter Info | PopComplete: Parameter Info, Both at once |
| Code hover card (Quick Documentation) | PopHover (anchor): A symbol, An error; pinned later in PopHoverIdea |
| Problem hover / Error Description | PopHover (anchor): An error |
| Quick Documentation, pinned; Macro Expansion; type of expression | PopHover (anchor): Pinned; PopHoverMore: What a macro becomes, Type of a selection |
| Quick Definition / Quick Type Definition | PopTargets: Quick Definition |
| Quick Preview of a file | PopTargets: Quick Preview |
| Editor list popup (shell of 53 lists, see 2.1.1) | PopTargets: Choose a target; PopFixes: every picker |
| Show Context Actions (intentions, quick fixes) | PopFixes: Show Context Actions, Still computing, Nothing applies |
| Intention submenu | PopFixes: With a choice inside |
| Import class hint, then Import list | PopFixes: A missing name, Import |
| Rename in place | PopComplete: Rename |
| Name popup (new variable, constant, move to package, class or file) | PopComplete: Extract Variable, Move to Package, Move to a New File |
| Refactor This | PopFixes: Refactor This |
| Generate | PopFixes: Generate |
| Unwrap/Remove | PopFixes: Unwrap/Remove |
| Surround With, Insert Live Template, From Template | PopFixes: Surround With, Insert Live Template |
| Editor hint | PopGutter: A word from the editor, With something to press, With a key |
| ⌘ hover info (what the link opens) | PopHoverMore: Hold ⌘ |
| Folded text preview | PopHoverMore: Folded code |
| Replace preview | PopHoverMore: What Replace will write |
| Navigation bar popup | PopTargets: Navigation bar |
| Navigation bar: children of a crumb | PopTargets: Navigation bar (lower list) |
| Breadcrumb children | PopTargets: Breadcrumb |
| Ask Agent About Selection | PopEditorTools: Ask about a selection |
| Send to Agent button | PopGutter: Selected code |
| Value hover while debugging | PopHoverMore: A value, while paused; A value that cannot be read |
| Run to Cursor button | PopGutter: While paused |
| Breakpoint popover | PopGutter: Breakpoint |
| Smart Step Into | PopFixes: Smart Step Into |
| Changed lines popup | PopHoverMore: Changed lines (state `hunk`) |
| Blame details | PopHoverMore: Who changed this line |
| Inline blame hover | PopHoverMore: Who changed this line (the same card) |
| Plugin hover card | PopHoverMore: A mark from a plugin |
| Plugin line buttons | PopGutter: Selected code, While paused (one strip) |
| Variable hover in a flow | PopHoverMore: A request variable |
| Column hint in INSERT values | PopHoverMore: A value without a name |
| Completion in the workspace file | PopComplete: In the workspace file |
| Image hover in the message box | PopHoverMore: A picture in a message |
| Show Usages | PopTargets: Show Usages, No usages |
| Font zoom indicator | PopGutter: Text size |
| Check RegExp | PopEditorTools: Check RegExp |
| Paste from History | PopEditorTools: Paste from History |
| Go to Line:Column | PopEditorTools: Go to Line |
| Colour picker | PopEditorTools: Colour |
| Highlighting Level | M001 → PopEditorTools: Highlighting level |
| Code lens menu | M002 → PopGutter: Line above code |
| Editor context menu, with ask box | M003, M004 → PopMenu (anchor): Editor |
| Editor context menu | M003, M004 → PopMenu (anchor): Editor |
| Gutter context menu | M005 → PopGutter: Line number |
| Find options | M009 → PopEditorTools: Find options |
| Filter search results | M010 → PopEditorTools: Find filter |
| More Actions | M016 → gone by the standard; its rows are the foot of every card (PopHover, PopTargets: Quick Definition) |
| Inlay hint menu | M017 → PopGutter: Hint in the line |
| Colour notation menu | M072 → PopGutter: Colour written as |
| Endpoint gutter menu | M171 → PopGutter: Endpoint |
| Actions for URL | M173 → PopGutter: Address in code |
| Spring gutter menu | M174 → PopGutter: Spring bean |
| Hover: More Actions | M181 → PopHoverMore: A mark from a plugin, row More from Coverage ▸ |
| Line hover actions: More | M182 → PopGutter: Plugin, more |
| npm script gutter menu | M224 → PopGutter: Run a script |
| Run gutter menu | M225 → PopGutter: Run a test |
| Docker gutter menu | M242 → PopGutter: Dockerfile |
| Annotation menu | M299 → PopGutter: Blame column |

## Coverage: 2.1.1

All 76 calls: 12 are dialogs, 9 are also rows of 2.1 or of `find`, the rest are the 55. A family is drawn as its example, not call by call.

| Call | Title | Drawn |
| --- | --- | --- |
| `src/editor/core/actions.ts:646` | Custom Folding Regions | PopTargets: A place in the file |
| `src/editor/core/actions.ts:861` | Copy Path/Reference | PopTargets: A place in the file |
| `src/editor/core/cm/injectLanguage.ts:154` | Inject Language | PopFixes: Which expression (choose how) |
| `src/editor/core/copyPathChooser.ts:51` | Copy Path/Reference | PopTargets: A place in the file |
| `src/editor/core/extras.ts:85` | Choose the Statement to Unwrap/Remove | PopFixes: Unwrap/Remove |
| `src/editor/core/index.ts:100` | chooserTitle("declaration", name, targets.length | PopTargets: Choose a target |
| `src/editor/lsp/actions.ts:651` | Generate | PopFixes: Generate |
| `src/editor/lsp/format.ts:571` | Reformat File: ‹name› | a dialog, not a popup (standard 6.2) |
| `src/editor/lsp/hover.ts:420` | Copy Path/Reference | PopHover: Pinned; PopHoverMore: macro and type cards |
| `src/editor/lsp/hover.ts:603` | Copy Path/Reference | PopHover: Pinned; PopHoverMore: macro and type cards |
| `src/editor/lsp/hover.ts:826` | Copy Path/Reference | PopTargets: Quick Definition |
| `src/editor/lsp/importPopup.ts:348` | Import | PopFixes: Import |
| `src/editor/lsp/importsOnPaste.ts:357` | Copy Path/Reference | PopFixes: Which expression (choose how) |
| `src/editor/lsp/intentions.ts:634` | Intentions | PopFixes: Show Context Actions |
| `src/editor/lsp/intentions.ts:739` | opts.label | PopFixes: With a choice inside |
| `src/editor/lsp/macroExpansion.ts:45` | Copy Path/Reference | PopHover: Pinned; PopHoverMore: macro and type cards |
| `src/editor/lsp/navigation.ts:448` | searchingTitle(name, first.length | PopTargets: While it searches |
| `src/editor/lsp/navigation.ts:977` | Choose Declaration | PopTargets: Choose a target |
| `src/editor/lsp/navigation.ts:1179` | chooserTitle(kind, propertyKey.key, keys.length | PopTargets: Choose a target |
| `src/editor/lsp/navigation.ts:1217` | chooserTitle(kind, name, targets.length | PopTargets: Choose a target |
| `src/editor/lsp/navigation.ts:1238` | chooserTitle(kind, keys.name, keys.limitHit ? ‹name›+ : count, true | PopTargets: Choose a target |
| `src/editor/lsp/navigation.ts:1293` | chooserTitle(kind, name, others.length | PopTargets: Choose a target |
| `src/editor/lsp/navigation.ts:1313` | chooserTitle(kind, name, locs.length, fromSyntax | PopTargets: Choose a target |
| `src/editor/lsp/navigation.ts:1372` | Choose Declaration of '‹name›' (‹name› found) | PopTargets: Choose a target |
| `src/editor/lsp/rename.ts:120` | Rename '‹name›' | a dialog, not a popup (standard 6.2) |
| `src/editor/lsp/rename.ts:172` | Rename '‹name›' | a dialog, not a popup (standard 6.2) |
| `src/editor/lsp/rename.ts:444` | Rename '‹name›' to '‹name›' | a dialog, not a popup (standard 6.2) |
| `src/editor/lsp/rename.ts:532` | Rename '‹name›' | a dialog, not a popup (standard 6.2) |
| `src/editor/lsp/rename.ts:588` | Rename '‹name›' to '‹name›' | a dialog, not a popup (standard 6.2) |
| `src/editor/lsp/roslynActions.ts:52` | parent.title | PopFixes: Which expression (choose how) |
| `src/editor/lsp/roslynActions.ts:92` | action.title | PopFixes: Which expression (choose how) |
| `src/editor/lsp/semantic/go/tagStyle.ts:145` | Change field name style in tags | PopFixes: Which expression (choose how) |
| `src/editor/lsp/spelling.ts:176` | rename | PopFixes: Which expression (choose how) |
| `src/editor/lsp/typeInfo.ts:406` | Copy Path/Reference | PopHover: Pinned; PopHoverMore: macro and type cards |
| `src/editor/lsp/typescriptCommands.ts:54` | Choose Source Definition | PopTargets: Choose a target |
| `src/editor/lsp/typescriptCommands.ts:138` | Move to File | PopTargets: Choose a target |
| `src/editor/navigation/implementationGutter.ts:809` | Copy Path/Reference | PopTargets: Choose a target |
| `src/editor/navigation/index.ts:183` | method | PopTargets: Choose a target |
| `src/editor/navigation/index.ts:212` | Copy Path/Reference | PopTargets: Choose a target |
| `src/editor/navigation/index.ts:319` | Choose Target | PopTargets: Choose a target |
| `src/editor/refactor/expressionChooser.ts:23` | Expressions | PopFixes: Which expression (choose how) |
| `src/editor/refactor/extractInterface.ts:183` | Extract Interface from '‹name›' | a dialog, not a popup (standard 6.2) |
| `src/editor/refactor/hierarchy.ts:191` | kind | a dialog, not a popup (standard 6.2) |
| `src/editor/refactor/introduce.ts:658` | Multiple occurrences found | PopFixes: Which occurrences |
| `src/editor/refactor/introduce.ts:733` | p.kind | PopComplete: Extract Variable, Move to Package or Move to a New File (name popover) |
| `src/editor/refactor/javaMove.ts:152` | Copy Path/Reference | PopTargets: Choose a target |
| `src/editor/refactor/javaMove.ts:353` | Move ‹name› to Package | PopComplete: Extract Variable, Move to Package or Move to a New File (name popover) |
| `src/editor/refactor/javaMove.ts:370` | Move ‹name› to Class | PopComplete: Extract Variable, Move to Package or Move to a New File (name popover) |
| `src/editor/refactor/javaMove.ts:419` | Move ‹name› to a new file | PopComplete: Extract Variable, Move to Package or Move to a New File (name popover) |
| `src/editor/refactor/pythonMove.ts:131` | Move | a dialog, not a popup (standard 6.2) |
| `src/editor/refactor/refactorThis.ts:143` | Copy Path/Reference | PopFixes: Which expression (choose how) |
| `src/editor/refactor/refactorThis.ts:477` | Refactor This | PopFixes: Refactor This |
| `src/editor/refactor/refactorThis.ts:491` | Refactor This | PopFixes: Refactor This, Nothing applies |
| `src/editor/refactor/safeDelete.ts:379` | Safe Delete ‹name› '‹name›' | a dialog, not a popup (standard 6.2) |
| `src/editor/refactor/serverIntroduce.ts:152` | Multiple occurrences found | PopFixes: Which occurrences |
| `src/editor/refactor/serverIntroduce.ts:485` | Rename '‹name›' | PopComplete: Extract Variable, Move to Package or Move to a New File (name popover) |
| `src/editor/refactor/signature.ts:473` | Change Signature of '‹name›' | a dialog, not a popup (standard 6.2) |
| `src/editor/refactor/signature.ts:538` | Change Signature of '‹name›' | a dialog, not a popup (standard 6.2) |
| `src/features/code-insight/targetFiles.ts:7` | Choose Target File | PopTargets: Choose a target |
| `src/features/django/templateGutter.ts:126` | Copy Path/Reference | PopTargets: Choose a target |
| `src/features/http-client/spring/feignNavigation.ts:542` | direction | PopTargets: While it searches |
| `src/features/jni/index.ts:92` | Choose Declaration | PopTargets: Choose a target |
| `src/features/logcat/MessageText.tsx:44` | Choose Target File | PopTargets: Choose a target |
| `src/features/plugins/navigationButton.ts:13` | Choose Mapping Target | PopTargets: Choose a target |
| `src/features/plugins/runtimeUi.tsx:1010` | prompt.title | PopTargets: A place in the file |
| `src/features/project-tree/ProjectView.tsx:294` | Copy Path/Reference | PopTargets: Quick Preview |
| `src/features/project-tree/filePath.ts:45` | File Path | drawn by `find` (PopChoose, PopRecent) |
| `src/features/remote-dev/index.ts:487` | Browse P2P Host | PopTargets: A host |
| `src/features/ssh/session.ts:166` | Start SSH Session | PopTargets: A host |
| `src/features/ssh/session.ts:184` | Browse SSH Host | PopTargets: A host |
| `src/features/vcs/recentChanges.ts:58` | Recent Changes | drawn by `find` (PopChoose, PopRecent) |
| `src/features/vcs/svnMergeFrom.tsx:98` | Select Branch | PopTargets: A host |
| `src/features/vcs/svnMergeFrom.tsx:123` | urlTail(location | PopTargets: A host |
| `src/features/viewers/markdown/tableEdits.ts:232` | Set column alignment | PopFixes: Which expression (choose how) |
| `src/features/xml-java/index.ts:90` | Choose Declaration | PopTargets: Choose a target |
| `src/features/xml-java/index.ts:98` | Choose Declaration | PopTargets: Choose a target |
