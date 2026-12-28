# Coverage: every popup, and where it is drawn

Built from the tables of the eight reports, matched row by row with the inventory by a script. Each cell name was looked up on its board. Updated on 27 Dec 2026 for `PopSearchKinds`, `PopThread` and the new `PopNews`.
Boards are in `design/azure-view/project/`. A number like M075 is the menu of the inventory's part 3.

## Count

| Group | Inventory rows | Drawn on their own | One drawing for several | Gone |
| --- | --- | --- | --- | --- |
| `code` In code | 119 | 73 | 45 | 1 |
| `find` Navigation and search | 36 | 35 | 1 | 0 |
| `chrome` The window's chrome | 62 | 58 | 4 | 0 |
| `vcs` Project, version control, reviews | 104 | 96 | 8 | 0 |
| `run` Agents, run, debug, build | 90 | 82 | 7 | 1 |
| `data` Data and the other tool windows | 64 | 55 | 9 | 0 |
| `feat` Features | 74 | 66 | 8 | 0 |
| `base` Factory, fields, news, questions | 82 | 78 | 4 | 0 |
| **All** | **631** | **543** | **86** | **2** |

## Not drawn separately, and why

### Gone

| Menu | Why |
| --- | --- |
| M016 | On a pinned card, ⋮ (PopHover: Pinned); an open card has its rows in the foot |
| M047 | With one session the Ask line does it; with several the menu stays; choosing a session is `PopComposer`: Who gets this |

### One drawing for several rows

| Rows | Drawing | Why |
| --- | --- | --- |
| M003 Editor context menu, with ask box; M004 Editor context menu | PopMenu (anchor): Editor | One menu: the Ask line goes when agents are off |
| M191 Project view context menu, with ask box; M192 Project view context menu | PopProject: Folder; Three files; Module; Host is away. One file is in the anchor PopMenu | One menu: the Ask line goes when agents are off |
| Repositories filter; M312 Paths filter | PopLogFilter: Paths | One cell holds both |
| M319 Patch mapping; M320 Patch mapping | PopStash: Patch: where it goes | One menu, opened from several places |
| M148 Pull request details menu; M157 Timeline menu | PopReviewMore: Page and timeline | One menu, opened from several places |
| M031 Task menu (parallel comparison); M035 Conversation menu | PopSession: A session; Three sessions | One menu, opened from several places |
| M041 Session menu; M046 Session row menu | PopSession: A session | One menu, opened from several places |
| Diagram in a popup; M077 Diagram menu | PopData: Diagram, and the menu of a table in it | One cell holds both |
| M081 Export result; M085 Export table | PopGrid: Export | One menu, opened from several places |
| M082 Result tab menu; M083 Result tab menu (keyboard) | PopGrid: Result tab | One menu: pointer and keyboard open the same |
| M057 Request menu; M058 Request menu (keyboard); M059 Request menu (details) | PopTerminal: Request | One menu: pointer and keyboard open the same |
| M238 Add Service; M240 Services menu (empty area) | PopLists: Add a service | One cell holds the row menu and the one of the empty area |
| M067 Hierarchy tab menu; M069 Usages tab menu; M234 Find tab menu | PopLists: Tab of results | One menu, opened from several places |
| M227 Bookmark list menu; M228 Bookmarks menu (empty area) | PopLists: A list of bookmarks, and the empty area | One cell holds the row menu and the one of the empty area |
| M245 Keymap action menu; M246 Keymap action menu (keyboard); M247 Keymap action menu | PopSettings: A shortcut (one menu, three ways to open it) | One menu: pointer and keyboard open the same |
| M259 Deployment: Add; M260 Deployment menu (empty area) | PopSettings: Add a server (one menu: M260's only row was a submenu with the same two rows) | One cell holds the row menu and the one of the empty area |
| M165 Row menu without ask field; M166 Row menu with ask field | PopHttp: A flow or request in the list (one menu; the Ask line goes when agents are off) | One menu: the Ask line goes when agents are off |
| M177 Plugin menu; M178 Plugin: Disable options | PopPlugins: A plugin (one menu) | One menu, opened from several places |
| Upload hint; Performance overlay | PopPlugins: Dropping files; performance | One cell holds both |
| M333 Recent project menu; M334 Recent project menu; M337 Recent project menu (keyboard) | PopWelcome: A recent project; A group; Its folder is gone | One menu: pointer and keyboard open the same |
| @ mentions in the write box; M129 More for This Message | PopTask: A message, and a mention | One cell holds both |
| Prompt for one text; Prompt (services) | PopAsk: One text | One cell holds both |
| Inline blame hover | PopHoverMore: Who changed this line (the same card) | The same popup, opened from another place |
| M231 Search Everywhere item menu | PopSearch: The same menu: → and right-click give one | The same popup, opened from another place |
| Branches popup | PopTitle: Branch: the same picker, it has no head | The same popup, opened from another place |
| M008 Tab actions (⋮) | PopTabs: Editor tab: the same menu, drawn once | The same popup, opened from another place |
| M339 Project window rail menu | PopTabs: Project tab: one menu for both | The same popup, opened from another place |
| M349 Stripe button menu (keyboard) | PopStripe: Stripe button: drawn once | The same popup, opened from another place |
| M293 Stash changes: View Options | PopStash: View Options (one menu with M322) | The same popup, opened from another place |
| M294 Stashed folder menu | PopDiff: Folder compared (its Show Diff alone) | Here the menu is just that one row |
| M308 Repository column menu | PopLogFilter: Column (its Reset Width alone) | Here the menu is just that one row |
| M145 Changed file menu (create) | PopReview: File of a pull request (its Show Diff alone) | Here the menu is just that one row |
| M023 Automation menu | PopSession: An automation (same menu) | The same popup, opened from another place |
| M027 Image menu (thumbnail) | PopSession: An image (same menu) | The same popup, opened from another place |
| M028 Image menu (phone thumbnail) | PopSession: An image (same menu, a sheet) | The same popup, opened from another place |
| M214 Test menu | PopRun: A failed test (same menu; no foot when agents are off) | The same popup, opened from another place |
| Watch field: history | PopDebug: Recent expressions (same picker) | The same popup, opened from another place |
| M104 Team member menu (page) | PopTeam: A member (the same menu without Open) | The same popup, opened from another place |
| Native tooltip | PopFields: the same five | The same popup, opened from another place |

### The 55 lists of the editor's popup shell

They share one shell and differ in title and rows, so each family is drawn as 12 examples in all. The table at the end names every call.
The inventory lists 76 calls: 9 are rows of the first table too, 12 open dialogs. Neither is counted here.

## Every row

### `code` In code: 64 and 55

| Menu | Popup | Board: cell |
| --- | --- | --- |
| – | Code completion | PopComplete: While you type, Both at once, While it loads, Nothing found |
| – | Parameter Info | PopComplete: Parameter Info, Both at once |
| – | Code hover card (Quick Documentation) | PopHover (anchor): A symbol, An error; pinned later in PopHoverIdea |
| – | Problem hover / Error Description | PopHover (anchor): An error |
| – | Quick Documentation, pinned; Macro Expansion; type of expression | PopHover (anchor): Pinned; PopHoverMore: What a macro becomes, Type of a selection |
| – | Quick Definition / Quick Type Definition | PopTargets: Quick Definition |
| – | Quick Preview of a file | PopTargets: Quick Preview |
| – | Editor list popup (shell of 53 lists, see 2.1.1) | PopTargets: Choose a target; PopFixes: every picker |
| – | Show Context Actions (intentions, quick fixes) | PopFixes: Show Context Actions, Still computing, Nothing applies |
| – | Intention submenu | PopFixes: With a choice inside |
| – | Import class hint, then Import list | PopFixes: A missing name, Import |
| – | Rename in place | PopComplete: Rename |
| – | Name popup (new variable, constant, move to package, class or file) | PopComplete: Extract Variable, Move to Package, Move to a New File |
| – | Refactor This | PopFixes: Refactor This |
| – | Generate | PopFixes: Generate |
| – | Unwrap/Remove | PopFixes: Unwrap/Remove |
| – | Surround With, Insert Live Template, From Template | PopFixes: Surround With, Insert Live Template |
| – | Editor hint | PopGutter: A word from the editor, With something to press, With a key |
| – | ⌘ hover info (what the link opens) | PopHoverMore: Hold ⌘ |
| – | Folded text preview | PopHoverMore: Folded code |
| – | Replace preview | PopHoverMore: What Replace will write |
| – | Navigation bar popup | PopTargets: Navigation bar |
| – | Navigation bar: children of a crumb | PopTargets: Navigation bar (lower list) |
| – | Breadcrumb children | PopTargets: Breadcrumb |
| – | Ask Agent About Selection | PopEditorTools: Ask about a selection |
| – | Send to Agent button | PopGutter: Selected code |
| – | Value hover while debugging | PopHoverMore: A value, while paused; A value that cannot be read |
| – | Run to Cursor button | PopGutter: While paused |
| – | Breakpoint popover | PopGutter: Breakpoint |
| – | Smart Step Into | PopFixes: Smart Step Into |
| – | Changed lines popup | PopHoverMore: Changed lines (state hunk) |
| – | Blame details | PopHoverMore: Who changed this line |
| – | Inline blame hover | PopHoverMore: Who changed this line (the same card) |
| – | Plugin hover card | PopHoverMore: A mark from a plugin |
| – | Plugin line buttons | PopGutter: Selected code, While paused (one strip) |
| – | Variable hover in a flow | PopHoverMore: A request variable |
| – | Column hint in INSERT values | PopHoverMore: A value without a name |
| – | Completion in the workspace file | PopComplete: In the workspace file |
| – | Image hover in the message box | PopHoverMore: A picture in a message |
| – | Show Usages | PopTargets: Show Usages, No usages |
| – | Font zoom indicator | PopGutter: Text size |
| – | Check RegExp | PopEditorTools: Check RegExp |
| – | Paste from History | PopEditorTools: Paste from History |
| – | Go to Line:Column | PopEditorTools: Go to Line |
| – | Colour picker | PopEditorTools: Colour |
| M001 | Highlighting Level | PopEditorTools: Highlighting level |
| M002 | Code lens menu | PopGutter: Line above code |
| M003 | Editor context menu, with ask box | PopMenu (anchor): Editor |
| M004 | Editor context menu | PopMenu (anchor): Editor |
| M005 | Gutter context menu | PopGutter: Line number |
| M009 | Find options | PopEditorTools: Find options |
| M010 | Filter search results | PopEditorTools: Find filter |
| M016 | More Actions | PopHover: Pinned (⋮); its first rows are also the foot of every card |
| M017 | Inlay hint menu | PopGutter: Hint in the line |
| M072 | Colour notation menu | PopGutter: Colour written as |
| M171 | Endpoint gutter menu | PopGutter: Endpoint |
| M173 | Actions for URL | PopGutter: Address in code |
| M174 | Spring gutter menu | PopGutter: Spring bean |
| M181 | Hover: More Actions | PopHoverMore: A mark from a plugin, row More from Coverage ▸ |
| M182 | Line hover actions: More | PopGutter: Plugin, more |
| M224 | npm script gutter menu | PopGutter: Run a script |
| M225 | Run gutter menu | PopGutter: Run a test |
| M242 | Docker gutter menu | PopGutter: Dockerfile |
| M299 | Annotation menu | PopGutter: Blame column |

### `find` Navigation and search: 36

| Menu | Popup | Board: cell |
| --- | --- | --- |
| – | Search Everywhere; Go to Class, File, Symbol; Find Action; Text | PopSearch: Search Everywhere; All, every kind mixed; Symbols, filter open; Text, with the preview; Still looking; Classes, nothing found. PopSearchKinds: Actions; Files, a long list; Endpoints |
| – | Search Everywhere filter | PopSearch: Symbols, filter open (Kinds, Languages); Filter of Text (mask). File Types of the Files tab is the same popover with only its Languages part: not drawn apart |
| – | Recent Files; Switcher | PopRecent: Recent Files; Switcher |
| – | Recent Locations | PopRecent: Recent Locations |
| – | Find in Files / Replace in Files | PopFind: Find in Files; Replace in Files; Nothing found; A mistake in the pattern; Pinned; Scope; Module |
| – | File Structure | PopRecent: File Structure, with View Options (options) |
| – | File Structure while it loads | PopRecent: File Structure, still reading |
| – | Show Bookmarks | PopRecent: Show Bookmarks |
| – | Choose bookmark mnemonic | PopRecent: Bookmark with a letter |
| – | Switch Session | PopSearchKinds: Sessions; Start a session |
| – | Manage Projects / Recent Projects | PopSearchKinds: Projects |
| – | Run Anything | PopSearchKinds: Commands |
| – | Execute Maven Goal / Gradle Task | PopSearchKinds: Commands |
| – | Vim Action List | PopSearchKinds: Actions |
| – | Keyboard Shortcuts | PopSearchKinds: Actions |
| – | Compare with Revision | PopChoose: Compare with Revision; Nothing found, and a failure |
| – | Debug…: choose configuration | PopChoose: Debug… |
| – | Choose Stream Chain | PopChoose: Choose Stream Chain |
| – | Factory memory search | PopSearchKinds: History |
| – | New: choose a template | PopChoose: New File… (section Your templates) |
| – | New file: name | PopChoose: Its name |
| – | New File… chooser | PopChoose: New File… |
| – | New Scratch File | PopChoose: New Scratch File |
| – | Choose Declaration, Implementation, Type, Super Method, Test | PopChoose: Choose a target (one example; the family is in PopTargets) |
| – | Copy Path/Reference | PopChoose: Copy Path/Reference |
| – | File Path | PopChoose: File Path |
| – | Recent Changes | PopRecent: Recent Changes |
| – | Choose one (chooseItem) | PopChoose: Choose one; Choose one, nothing there |
| – | Choose several (pickItems) | PopChoose: Choose several |
| M230 | Search Everywhere result menu | PopSearch: All, every kind mixed (the menu beside the row) |
| M231 | Search Everywhere item menu | PopSearch: The same menu: → and right-click give one |
| M232 | Recent file masks | PopFind: File masks; in place with open:"masks" |
| M233 | Search context | PopFind: Context; in place with open:"context" |
| M266 | Quick list popup | PopChoose: Quick list. The empty list is not drawn: it follows Choose one, nothing there |
| M347 | Quick Switch Scheme | PopChoose: Quick Switch Scheme, each submenu by sub |
| M348 | Stop Background Processes | PopChoose: Stop Background Processes |

### `chrome` The window's chrome: 62

| Menu | Popup | Board: cell |
| --- | --- | --- |
| – | Project widget popup | PopTitle: Project |
| – | Branch widget popup (Place) | PopTitle: Branch |
| – | Branches popup | PopTitle: Branch: the same picker, it has no head |
| – | Branch submenu | PopTitle: Branch, menu of ‘main’ |
| – | Which place the tools follow | PopTitle: Place |
| – | Run configuration chooser | PopTitle: Run configuration |
| – | Session widget popup | PopTitle: Session |
| – | Main menu drop-down | PopTitle: Main menu |
| – | In the Background | PopStatus: In the Background; No tasks |
| – | Status bar: items that did not fit | PopStatus: What did not fit |
| – | Memory details | PopStatus: Memory |
| – | Language servers | PopStatus: Language servers; No language server |
| – | File encoding | PopStatus: Encoding |
| – | Scheduler status | PopStatus: Automations |
| – | Agents popup | PopTabs: Agents |
| – | Remote host resources | PopStatus: Remote host resources |
| – | Hidden tabs | PopTabs: Hidden tabs |
| – | Project Color | PopTabs: Project color |
| – | Stripe button drag ghost | PopStripe: Dragging a button |
| – | Editor drop zones | PopStripe: Dragging a tab |
| – | Drag ghost (rows, tabs) | PopStripe: Dragging a tab; Dragging files |
| – | Presentation Assistant | PopStripe: Presentation Assistant |
| – | Question from the team | PopStripe: Question from the team |
| – | Phone quick menu | PopStripe: Phone |
| – | Request card over the workbench | PopTabs: Request card (docked, not a popup) |
| M006 | Editor tab menu (tab without a file) | PopTabs: Tab without a file |
| M007 | Editor tab menu | PopTabs: Editor tab |
| M008 | Tab actions (⋮) | PopTabs: Editor tab: the same menu, drawn once |
| M011 | Breadcrumb file menu | PopTabs: Folder crumb |
| M012 | Breadcrumb symbol menu | PopTabs: Symbol crumb |
| M013 | Line separator menu | PopStatus: Line separator |
| M014 | Indentation menu | PopStatus: Indent |
| M015 | This File | PopStatus: This File |
| M183 | Plugin status item menu | PopStatus: A plugin's item |
| M197 | Remote connection menu | PopStatus: Remote connection |
| M198 | Android build variant | PopTargetsRun: Android variant |
| M201 | CMake profile | PopTargetsRun: CMake profile |
| M202 | Actions for ‹menu.name› | PopTitle: Run configuration, menu of ‘OrderTests’ |
| M206 | Device | PopTargetsRun: Device; Loading; Nothing there |
| M207 | Flutter device | PopTargetsRun: Flutter device; Failed |
| M208 | iOS simulator | PopTargetsRun: iOS |
| M248 | JSON Schema | PopTargetsRun: JSON Schema |
| M249 | PHP Language Level | PopTargetsRun: PHP level |
| M257 | Python Interpreter | PopTargetsRun: Python interpreter |
| M273 | Unity menu | PopTargetsRun: Unity |
| M274 | Unity pipeline menu | PopTargetsRun: Unity pipeline |
| M275 | Branches Popup Options | PopTitle: Branch view options |
| M331 | Vim | PopStatus: Vim |
| M338 | Chat card: more answers | PopTabs: Request card |
| M339 | Project window rail menu | PopTabs: Project tab: one menu for both |
| M340 | Status bar menu | PopStripe: Status bar |
| M341 | Project widget menu (fallback) | PopTitle: Project without Welcome |
| M342 | Version Control | PopTitle: No repository yet |
| M343 | IDE and Project Settings | PopTitle: Gear |
| M344 | Title bar menu | PopStripe: Title bar |
| M345 | Project tab menu | PopTabs: Project tab |
| M349 | Stripe button menu (keyboard) | PopStripe: Stripe button: drawn once |
| M350 | Stripe button menu | PopStripe: Stripe button |
| M351 | More tool windows: move | PopStripe: Stripe button, the … button below it |
| M352 | More tool windows | PopStripe: More tool windows |
| M353 | Tool window options (⋮) | PopStripe: Tool window ⋮ |
| M354 | Tool window title menu | PopStripe: Its title |

### `vcs` Project, version control, reviews: 104

| Menu | Popup | Board: cell |
| --- | --- | --- |
| – | Rename error | PopProject: Rename in the tree |
| – | File drag ghost | PopProject: Drag; Cannot land here |
| – | Full row popout | PopProject: A clipped row |
| – | Tree speed search | PopProject: Type in the tree; Nothing in what is open |
| M188 | Project view menu (empty area) | PopProject: Empty area |
| M189 | Project group menu | PopProject: Solution folder |
| M190 | Solution group menu | PopProject: Solution |
| M191 | Project view context menu, with ask box | PopProject: Folder; Three files; Module; Host is away. One file is in the anchor PopMenu |
| M192 | Project view context menu | PopProject: Folder; Three files; Module; Host is away. One file is in the anchor PopMenu |
| M193 | Select In | PopProject: Select In |
| – | Commit options | PopCommitMessage: Commit Options |
| – | Commit message history | PopCommitMessage: Commit Message History; No message yet |
| – | Choose Commit to Amend | PopCommitMessage: Choose Commit to Amend |
| – | Target changelist | PopCommitMessage: Target changelist |
| – | Changed files | PopDiff: Changed files |
| – | Push target branch | PopStash: Push target |
| – | Repositories filter | PopLogFilter: Paths |
| – | Paths editor | PopLogFilter: Type paths |
| – | Branch filter | PopLogFilter: Branch |
| – | Choose several | PopLogFilter: Choose several |
| – | Branch name prefixes | PopStash: Branch name |
| – | Commit hover card | PopLogFilter: Commit card; PopLogIdea |
| – | Incoming and Outgoing Commits | PopLogFilter: Incoming and outgoing |
| – | Commit message completion | PopCommitMessage: Completion: a trailer; Completion: a task |
| – | Diff: next file hint | PopDiff: Past the last change |
| M276 | Combined diff options | PopDiff: Many files in one diff |
| M277 | TODO filters | PopDiff: TODO filter |
| M278 | Commit view options | PopCommitMessage: View Options |
| M279 | Changelist menu | PopCommit: Changelist |
| M280 | Changed file menu | PopCommit: Changed file (changelists; staging area), Unversioned file, File in conflict, Three files, Deleted file, Ignored folder, Resolved file |
| M281 | Comparison: folder menu | PopDiff: Folder compared |
| M282 | Comparison: file menu | PopDiff: Two branches compared |
| M283 | Diff settings | PopDiff: Diff settings |
| M284 | Diff context menu | PopDiff: In a diff |
| M285 | Diff line menu (review) | PopDiff: Line of a review |
| M286 | Changed files: View Options | PopDiff: Changed files (open at its eye) |
| M287 | Folder comparison menu | PopDiff: Two folders compared |
| M288 | Blocking change menu | PopDiff: Change that blocks |
| M289 | Repository file menu | PopDiff: Repository at a revision |
| M290 | Sorted commit file menu | PopDiff: Sort into commits |
| M291 | Staged comparison | PopDiff: Staged version |
| M292 | Staging diff settings | PopDiff: Staging |
| M293 | Stash changes: View Options | PopStash: View Options (one menu with M322) |
| M294 | Stashed folder menu | PopDiff: Folder compared (its Show Diff alone) |
| M295 | Stashed file menu | PopStash: Stashed file |
| M296 | Stash menu | PopStash: Stash |
| M297 | Worktree menu | PopStash: Worktree |
| M298 | VCS Operations | PopStash: VCS Operations |
| M300 | Tag menu | PopLog: Tag |
| M301 | Recent repository URLs | PopStash: Recent addresses, of repositories |
| M302 | Comparison tab menu | PopDiff: Tab of a comparison |
| M303 | Resolved file menu | PopDiff: Resolved file |
| M304 | Modify options | PopStash: Modify Options |
| M305 | Log branches menu (read-only log) | PopLog: Log that only reads |
| M306 | Log branches menu (branch of several repositories) | PopLog: In several repositories |
| M307 | Log branches menu | PopLog: Local branch; Remote branch; Two branches; Remote |
| M308 | Repository column menu | PopLogFilter: Column (its Reset Width alone) |
| M309 | Log columns menu | PopLogFilter: Column |
| M310 | Changed file menu (log) | PopLog: A file in a commit |
| M311 | Commit menu | PopLog: One commit; Two commits; Three commits; During a rebase |
| M312 | Paths filter | PopLogFilter: Paths |
| M313 | Log dropdowns: Branch, User, Date, options | PopLogFilter: Branch, User, Date, View Options (log; files) |
| M314 | Merge result menu | PopDiff: Merge: the result |
| M315 | Merge side menu | PopDiff: Merge: a side |
| M316 | Merge: Compare Contents | PopDiff: Compare contents |
| M317 | Merge settings | PopDiff: Merge settings |
| M318 | Choose Matching Directory | PopStash: Patch: base is missing |
| M319 | Patch mapping | PopStash: Patch: where it goes |
| M320 | Patch mapping | PopStash: Patch: where it goes |
| M321 | Shelf menu | PopStash: Shelved change |
| M322 | Shelf options | PopStash: View Options |
| M323 | Subversion entry menu | PopStash: Subversion: repository |
| M324 | Recent Subversion URLs | PopStash: Recent addresses, of Subversion |
| M325 | Incoming change list menu | PopStash: Subversion: incoming |
| M326 | Incoming file menu | PopStash: Subversion: incoming file |
| M327 | Updated file menu | PopStash: Subversion: updated file |
| – | Reviewers, assignees, labels, filters | PopReview: Reviewers; Labels; People, not here yet |
| – | Submit Review | PopReview: Submit Review |
| – | Pull request branch | PopReviewMore: Branch of a pull request |
| – | Commits of the pull request | PopReviewMore: Commits |
| – | Hover balloon on a list row | PopReview: Person; Checks |
| – | Reactions | PopReviewMore: Reactions |
| – | Commit suggestion | PopReviewMore: Commit Suggestion |
| – | Creation error | PopReviewMore: Not created |
| – | Head and base branch | PopReview: Base branch |
| M145 | Changed file menu (create) | PopReview: File of a pull request (its Show Diff alone) |
| M146 | Create options | PopReviewMore: Create |
| M147 | Pull request file menu | PopReview: File of a pull request |
| M148 | Pull request details menu | PopReviewMore: Page and timeline |
| M149 | Review: More | PopReviewMore: More |
| M150 | Merge method | PopReviewMore: Merge |
| M151 | Status check menu | PopReview: Reviewer in the checks |
| M152 | Issue menu | PopReview: Issue |
| M153 | Pull request menu | PopReview: Pull request; Pull request, merged |
| M154 | Search history (pull requests) | PopReviewMore: Recent searches |
| M155 | Quick Filters | PopReviewMore: Quick filters |
| M156 | Review mode options | PopReviewMore: Review options |
| M157 | Timeline menu | PopReviewMore: Page and timeline |
| M158 | Commit suggestion | PopReviewMore: Suggestion |
| M159 | Pull request tab menu | PopReviewMore: Tab |
| M160 | GitHub account menu | PopReviewMore: Account |
| M050 | Vote menu | PopReviewMore: Azure DevOps: vote |
| M051 | Thread status menu | PopReviewMore: Azure DevOps: thread |
| M052 | Azure DevOps pull request menu | PopReviewMore: Azure DevOps: a row |

### `run` Agents, run, debug, build: 90

| Menu | Popup | Board: cell |
| --- | --- | --- |
| – | Composer completion: / commands, @ files, # pull requests, shell | PopComposer: /, @, # and ! cells; Still loading; Nothing found |
| – | Stashed Prompts | PopComposer: Stashed prompts |
| – | Session settings | PopSessionCards: Session settings |
| – | Model and effort | PopComposer: Model and effort |
| – | Permission mode | PopComposer: Permission mode |
| – | Tools and skills of the session | PopComposer: Tools and skills |
| – | Session files and links | PopSessionCards: Files and links; No files yet |
| – | Context and usage | PopSessionCards: Context and usage; Usage did not load |
| – | Compare Models | PopSessionCards: Compare models; Reading the models |
| – | Who gets this | PopComposer: Who gets this |
| – | Resume in | PopSessionCards: Resume in |
| – | Ticket | PopComposer: Ticket (tweak ticket: list, loading, failed) |
| – | Turn outline | PopSessionCards: Turns; No such turn |
| – | File or image reference card | PopSessionCards: A file in a message; An image in a message |
| – | Large image | PopSessionCards: Large image |
| – | Composer drop overlay | PopComposer: Dropping a file |
| M018 | Agent branch menu | PopComposer: Its branch |
| M019 | Plugin options | PopSession: Agent plugins |
| M020 | Reply Actions / Message Actions (phone) | PopSession: A reply (a sheet on the phone) |
| M021 | Automations page menu | PopSession: Automations |
| M022 | Automation menu | PopSession: An automation |
| M023 | Automation menu | PopSession: An automation (same menu) |
| M024 | Composer text menu | PopComposer: Text in the box |
| M025 | Add Context | PopComposer: Add context |
| M026 | Image menu (preview) | PopSession: An image |
| M027 | Image menu (thumbnail) | PopSession: An image (same menu) |
| M028 | Image menu (phone thumbnail) | PopSession: An image (same menu, a sheet) |
| M029 | Code block menu in a reply | PopSession: Code in a reply |
| M030 | More Actions | PopSession: Tool servers |
| M031 | Task menu (parallel comparison) | PopSession: A session; Three sessions |
| M032 | Swarm member menu | PopSession: A swarm member (sub) |
| M033 | Steps | PopSession: Steps |
| M034 | How Steps Turn | PopSession: Step pace |
| M035 | Conversation menu | PopSession: A session; Three sessions |
| M036 | Session actions | PopSession: Own conversation |
| M037 | Task changes: selection menu | PopSession: A changed file (several: head with the count, rows for one greyed) |
| M038 | Task changes: file menu | PopSession: A changed file |
| M039 | Task changes: more | PopSession: Changes |
| M040 | Comparison changes: file menu | PopSession: A changed file (its first two groups) |
| M041 | Session menu | PopSession: A session |
| M042 | Session branch menu | PopSession: Branch in the head |
| M043 | Conversation text menu | PopSession: Text in a conversation |
| M044 | Branch to merge into | PopComposer: Branch to merge into |
| M045 | External session menu | PopSession: Another tool’s session |
| M046 | Session row menu | PopSession: A session |
| M047 | Send to Agent | PopComposer: Who gets this, with several sessions; with one, the Ask line |
| – | Add a configuration to run together | PopRun: Run together; No configuration matches |
| – | Add New Configuration | PopRun: Add New Configuration |
| – | Expanded field | PopRun: The whole field |
| – | Argument completion | PopRun: Arguments |
| M199 | Before launch: Add Task | PopRun: Before launch (sub) |
| M200 | Task Actions | PopRun: A task in it |
| M203 | Macros | PopRun: Folder macros |
| M204 | Modify options | PopRun: Modify Options |
| M205 | Run console menu | PopRun: Run console |
| M209 | Filter Levels | PopRun: Filter levels |
| M210 | More Actions | PopRun: More, when the bar is narrow |
| M211 | Run tab menu | PopRun: A run tab |
| M212 | Archived agent tabs | PopRun: Archived agent runs |
| M213 | Test menu, with ask box | PopRun: A failed test (sub) |
| M214 | Test menu | PopRun: A failed test (same menu; no foot when agents are off) |
| M215 | Test sort | PopRun: Test sort |
| M216 | Test options | PopRun: Test options (sub) |
| M217 | Tomcat JRE | PopRun: Tomcat JRE |
| M218 | Tomcat: Add deployment | PopRun: Tomcat deployment |
| M219 | Unit test node menu | PopRun: A unit test |
| M220 | Update Application | PopRun: Update a running app |
| M221 | Run context: choose | PopRun: What to run |
| M222 | Stop Process (debug) | PopRun: Stop (debug sessions are rows in it) |
| M223 | Stop Process | PopRun: Stop |
| M226 | Open service in browser | PopRun: Open in browser |
| – | Evaluate: history | PopDebug: Recent expressions |
| – | Watch field: history | PopDebug: Recent expressions (same picker) |
| – | Expression completion | PopDebug: Completion in an expression; Nothing found; Not now |
| – | View value | PopDebug: The whole value |
| M086 | View Options | PopDebug: Memory |
| M087 | Console history | PopDebug: Console history |
| M088 | Debug console menu | PopDebug: Debug console |
| M089 | Debug: More | PopDebug: More (sub) |
| M090 | Debug tab menu | PopDebug: A debug tab |
| M091 | Variables tab menu | PopDebug: The Variables tab |
| M092 | Frame menu | PopDebug: A frame |
| M093 | Breakpoint menu | PopDebug: A breakpoint |
| M094 | Variable menu | PopDebug: A variable; A watch |
| M062 | More Actions | PopBuild: What did not fit |
| M063 | Maven / Gradle node menu | PopBuild: A Maven project; A Gradle project; A goal or task; Dependencies; A dependency |
| M064 | Dependency menu | PopBuild: A dependency |
| M065 | Dependency analyzer options | PopBuild: Analyzer options |
| M066 | sbt node menu | PopBuild: An sbt project; A goal or task |
| M061 | Build menu | PopBuild: Build, three times: passed, failed, running |

### `data` Data and the other tool windows: 64

| Menu | Popup | Board: cell |
| --- | --- | --- |
| – | Column filter | PopGrid: Column filter |
| – | Columns | PopGrid: Columns |
| – | Quick Documentation of a table | PopData: Table card |
| – | Aggregate function | PopGrid: Aggregate |
| – | WHERE / ORDER BY history | PopGrid: Filter history |
| – | WHERE / ORDER BY completion | PopGrid: Filter completion |
| – | Schemas to show | PopData: Schemas to show (sch: list, loading, failed) |
| – | Diagram in a popup | PopData: Diagram, and the menu of a table in it |
| – | Column drag ghost and drop mark | PopGrid: Dragging columns |
| – | Grid filter pill | PopGrid: Column filter, bottom right |
| – | Result pager | PopGrid: A cell, bottom right |
| M074 | Table Coloring Options | PopData: Table coloring |
| M075 | Database node menu | PopData: Data source, Schema, Table, Column; Several; Folder; Query Workspace; Index, view, routine, sequence; Foreign key, other database |
| M076 | New | PopData: New |
| M077 | Diagram menu | PopData: Diagram, and the menu of a table in it |
| M078 | Schemas or tables to dump | PopData: Export and restore, upper |
| M079 | Dump source | PopData: Export and restore, lower |
| M080 | Data grid cell menu | PopGrid: A cell |
| M081 | Export result | PopGrid: Export |
| M082 | Result tab menu | PopGrid: Result tab |
| M083 | Result tab menu (keyboard) | PopGrid: Result tab |
| M084 | Go to Related Rows | PopGrid: Go to Related Rows |
| M085 | Export table | PopGrid: Export |
| – | Rename terminal tab | PopTerminal: Rename a tab |
| – | Terminal drop zone | PopTerminal: Drop a tab |
| – | Terminal find bar | PopTerminal: Find |
| M267 | Terminal menu | PopTerminal: Terminal |
| M268 | Terminal tab menu | PopTerminal: Terminal tab |
| M269 | New Predefined Session | PopTerminal: New session |
| M270 | Command block menu | PopTerminal: A finished command |
| – | Still picture label | PopTerminal: A page that stands still |
| M053 | Browser tab menu | PopTerminal: Browser tab |
| M054 | Browser page menu | PopTerminal: Page; Page, in a narrow pane |
| M055 | Console options | PopTerminal: Console and Network, upper |
| M056 | Network filter | PopTerminal: Console and Network, lower |
| M057 | Request menu | PopTerminal: Request |
| M058 | Request menu (keyboard) | PopTerminal: Request |
| M059 | Request menu (details) | PopTerminal: Request |
| M060 | Trace menu | PopTerminal: Trace |
| M238 | Add Service | PopLists: Add a service |
| M239 | Services view options | PopLists: Services |
| M240 | Services menu (empty area) | PopLists: Add a service |
| M241 | Service menu | PopLists: A service |
| M067 | Hierarchy tab menu | PopLists: Tab of results |
| M068 | Problem menu | PopLists: Problem |
| M069 | Usages tab menu | PopLists: Tab of results |
| M070 | Usage menu | PopLists: Usage; Several usages |
| M071 | Recent Find Usages | PopLists: Recent Find Usages |
| M227 | Bookmark list menu | PopLists: A list of bookmarks, and the empty area |
| M228 | Bookmarks menu (empty area) | PopLists: A list of bookmarks, and the empty area |
| M229 | Bookmark menu | PopLists: Bookmark |
| M234 | Find tab menu | PopLists: Tab of results |
| M235 | Find result menu | PopLists: Find result |
| M236 | View Options | PopLists: Structure |
| M237 | View Options | PopLists: File Structure |
| M271 | TODO filters | PopLists: TODO, in the band of view options |
| M272 | TODO menu | PopLists: TODO, in the first band |
| M175 | Logcat filter history | PopLists: Logcat filter history |
| M194 | Add package | PopLists: Add a package |
| M195 | Package menu | PopLists: A package, installed and not |
| M187 | Call tree menu | PopLists: Call |
| M048 | Duplicate menu | PopLists: Duplicate |
| M049 | Inspection result menu | PopLists: Inspection result |
| M095 | Remote file menu | PopLists: A remote file |

### `feat` Features: 74

| Menu | Popup | Board: cell |
| --- | --- | --- |
| – | Override File Type | PopSettings: File type |
| – | Font list | PopSettings: Font (with nothing found) |
| – | Sync with OS: themes | PopSettings: Themes for day and night |
| – | Check Connection | PopSettings: Check connection |
| M243 | Settings page menu | PopSettings: A page in the tree |
| M244 | Keymap scheme menu | PopSettings: A popup over a dialog over the workbench |
| M245 | Keymap action menu | PopSettings: A shortcut (one menu, three ways to open it) |
| M246 | Keymap action menu (keyboard) | PopSettings: A shortcut (one menu, three ways to open it) |
| M247 | Keymap action menu | PopSettings: A shortcut (one menu, three ways to open it) |
| M250 | Module: Add | PopSettings: Add a module |
| M251 | Library roots: Add | PopSettings: Add to a library |
| M252 | Library: New | PopSettings: New library |
| M253 | Facet: Add | PopSettings: Add a facet |
| M254 | SDK: Add | PopSettings: Add an SDK |
| M255 | Python package menu | PopSettings: A Python package |
| M256 | Interpreter menu | PopSettings: An interpreter |
| M258 | Deployment server menu | PopSettings: A deployment server |
| M259 | Deployment: Add | PopSettings: Add a server (one menu: M260's only row was a submenu with the same two rows) |
| M260 | Deployment menu (empty area) | PopSettings: Add a server (one menu: M260's only row was a submenu with the same two rows) |
| M261 | Colour scheme menu | PopSettings: A colour scheme |
| M262 | Inspection profile menu | PopSettings: An inspection profile |
| M263 | Overwrite Settings | PopSettings: Overwrite settings |
| M264 | Installed shells | PopSettings: An installed shell |
| M265 | Macros | PopSettings: Macros |
| – | Languages of a server | PopSettings: Languages of a server |
| – | Template contexts | PopSettings: Where a template applies |
| – | Symbol peek in Markdown | PopReading: A symbol named in a page |
| – | Reading settings | PopReading: Reading settings |
| – | Rich text toolbar menus: heading, list, table, more | PopReading: Writing in the page; List; Table; More |
| – | Rich text: insert link or image | PopReading: Writing in the page (rt: l); Insert an image. The link popover is open by default in PopReadingIdea, A page you write |
| – | Diagram full screen | PopReading: A diagram or an image, large |
| M328 | Image viewer menu | PopReading: An image file |
| M329 | Markdown layout | PopReading: Markdown view |
| – | Pick an endpoint | PopHttp: Pick an endpoint; Loading; Nothing found; It failed |
| – | Ask Claude about a request | PopHttp: Ask about a request |
| – | Add step | PopHttp: Add a step |
| M161 | Response body menu | PopHttp: A response body |
| M162 | New Flow | PopHttp: New flow |
| M163 | Environment menu | PopHttp: Environment |
| M164 | HTTP page: More | PopHttp: A flow page |
| M165 | Row menu without ask field | PopHttp: A flow or request in the list (one menu; the Ask line goes when agents are off) |
| M166 | Row menu with ask field | PopHttp: A flow or request in the list (one menu; the Ask line goes when agents are off) |
| M167 | Request: More | PopHttp: A request page |
| M168 | Request file menu | PopHttp: A request file |
| M169 | Pick a Request | PopHttp: Pick the request that gives a value |
| M170 | .http toolbar menu | PopHttp: Above an .http file |
| M172 | Endpoints filters | PopHttp: Endpoint filters (Module open; Type and Framework on click) |
| – | Comment + button | PopThread: Say something |
| – | Comment thread card | PopThread: The thread; Minimized; A long one; In code, on a pull request; The Comments window; A thread’s ⋯ |
| – | Comment mode banner | PopThread: Comment Mode |
| M073 | Rendered page menu | PopThread: The page |
| – | Pin a note on a picture | PopPlugins: A note on a picture |
| M144 | Game view menu | PopPlugins: A game view |
| – | Plugin overlay | PopPlugins: What a plugin floats |
| – | Screenshot viewer | PopPlugins: A screenshot, large |
| M177 | Plugin menu | PopPlugins: A plugin (one menu) |
| M178 | Plugin: Disable options | PopPlugins: A plugin (one menu) |
| M179 | Plugins: Sort By | PopPlugins: Sort by |
| M180 | Plugins: gear | PopPlugins: The gear |
| M184 | Change review: View Options | PopPlugins: A plugin's changes |
| M185 | Plugin list item menu | PopPlugins: An item a plugin lists |
| M186 | Plugin table row menu | PopPlugins: A row a plugin lets you edit |
| – | Upload hint | PopPlugins: Dropping files; performance |
| – | Performance overlay | PopPlugins: Dropping files; performance |
| M096 | Assembly node menu | PopPlugins: An assembly |
| M176 | Notebook cell menu | PopPlugins: A notebook cell |
| M196 | Remote process menu | PopPlugins: A remote host |
| M330 | Vim action menu | PopPlugins: A Vim action |
| M332 | Project actions | PopWelcome: A recent project (click ⋮, or wel: head) |
| M333 | Recent project menu | PopWelcome: A recent project; A group; Its folder is gone |
| M334 | Recent project menu | PopWelcome: A recent project; A group; Its folder is gone |
| M335 | Settings | PopWelcome: Settings |
| M336 | More Actions | PopWelcome: More actions |
| M337 | Recent project menu (keyboard) | PopWelcome: A recent project; A group; Its folder is gone |

### `base` Factory, fields, news, questions: 82

| Menu | Popup | Board: cell |
| --- | --- | --- |
| – | Add a Member | PopTeam: Add a specialist (the product's own title) |
| – | Set aside | PopBoard: Set aside |
| – | New Task | PopBoard: New Task |
| – | Setup plan details | PopSetup: What a card found |
| – | Needs you | PopBoard: Needs you |
| – | Found work | PopBoard: Found work |
| – | Roles of a skill | PopTeam: Who uses a skill |
| – | Limits | PopTeam: Limits |
| – | @ mentions in the write box | PopTask: A message, and a mention |
| – | Table in full | PopTask: A table in full |
| – | Cost chart tip | PopTeam: A bar of the cost chart |
| – | Azure confirm | PopTeam: PopAsk: A change in Azure; With a command |
| – | Design canvas card and tools | PopSetup: A frame on the canvas; Three designs to compare |
| – | Task details over the page | PopTask: Details in a narrow window |
| – | Design stage cue | PopSetup: A frame on the canvas, top right |
| M097 | Board card menu | PopBoard: A card; A question waits; A Jira ticket; A teammate's review; Done; Offline |
| M098 | Factory browser: More | PopBoard: How wide |
| M099 | Start a Task's Result | PopBoard: Start a result |
| M100 | Choose What to Watch | PopBoard: What to watch |
| M101 | Standup range and day | PopBoard: Standup (range and day in one menu) |
| M102 | Jira and Azure DevOps | PopBoard: Jira and Azure DevOps |
| M103 | Team member menu | PopTeam: A member |
| M104 | Team member menu (page) | PopTeam: A member (the same menu without Open) |
| M105 | Filter by Repository | PopBoard: By repository |
| M106 | Filter Cards | PopBoard: Filter cards |
| M107 | More Pages | PopBoard: More pages |
| M108 | Design book entry menu | PopSetup: In the design book |
| M109 | Canvas: Add | PopSetup: Add, or an empty place |
| M110 | Canvas: Zoom | PopSetup: Zoom |
| M111 | Page canvas menu | PopSetup: A frame on the canvas; the empty place has Add and Zoom |
| M112 | Book canvas menu | PopSetup: An entry on the book's canvas |
| M113 | Comments filter | PopSetup: Whose comments |
| M114 | Model | PopTask: Go on with another model |
| M115 | More about the task or member | PopTask: A task you follow |
| M116 | Question: which task | PopTask: Which task is meant |
| M117 | Show Health of | PopTeam: Health of which days |
| M118 | Set All To… | PopTeam: One model for all |
| M119 | Rule menu | PopTeam: A rule |
| M120 | Suggestion menu | PopTeam: A suggestion |
| M121 | Repository menus | PopSetup: Add a repository; A repository; It was read wrong; No access; A link between two; A repository nobody read |
| M122 | Setup fact menu | PopSetup: How work finishes; What it may use at once |
| M123 | More Actions | PopSetup: More about the setup |
| M124 | Sign In | PopSetup: Sign in |
| M125 | Plan card menu | PopSetup: A card of the plan |
| M126 | Which card is the same work? | PopSetup: Which card is the same |
| M127 | Comment: More | PopTask: A comment |
| M128 | More for This Reply | PopTask: A reply not sent |
| M129 | More for This Message | PopTask: A message, and a mention |
| M130 | Where this comment goes | PopTask: Where a comment goes |
| M131 | Filter the activity | PopTask: What to show |
| M132 | Change comment menu | PopTask: A comment in the diff |
| M133 | Coverage row menu | PopTask: A line without a test |
| M134 | Move It in Jira | PopTask: Move it in Jira |
| M135 | Change the link | PopTask: A link to a task |
| M136 | Reword the overview, and more | PopTask: Its overview |
| M137 | How much it matters | PopTask: How much it matters |
| M138 | Your vote | PopTask: Your vote |
| M139 | More About This Pull Request | PopTask: A pull request |
| M140 | Task page: More | PopTask: A task |
| M141 | Show usage of | PopTask: Whose usage |
| M142 | Repository for the first work | PopSetup: Where the first work goes |
| M143 | Copy menu of a task | PopTask: Its branch |
| – | Select list | PopFields: Select; Its states; Facts in the rows; Long select; Typing in it; Nothing found; Nothing there; Loading; It failed |
| – | Editable combo list | PopFields: Type or choose |
| – | Recent Searches | PopFields: Recent searches |
| – | @ mentions in a review comment | PopFields: Mention someone |
| – | Tooltip | PopFields: A button; A clipped text; A greyed control; A status mark; A button with words |
| – | Native tooltip | PopFields: the same five |
| M346 | Text and link menu (fallback) | PopFields: Text in a field; Selected text; A link |
| – | Balloon | PopNews: the whole board, one form for all three |
| – | News in the status bar | PopNews: the whole board, one form for all three |
| – | Toast | PopNews: the whole board, one form for all three |
| – | Confirm | PopAsk: It reaches others; Something is lost; What cannot come back |
| – | Confirm with a checkbox | PopAsk: With a check |
| – | Error message | PopAsk: It failed and you must know |
| – | Prompt for one text | PopAsk: One text |
| – | Confirm (version control) | PopAsk: It reaches others; Something is lost |
| – | Prompt (version control) | PopAsk: A text that is wrong |
| – | Prompt (services) | PopAsk: One text |
| – | Confirm and prompt (GitHub) | PopAsk: A third way; One text |
| – | MCP client wants to run | PopAsk: An agent asks |
| – | Open File Request | PopAsk: Another program asks |

### `code`, the 55 lists

| Call | Title | Board: cell |
| --- | --- | --- |
| `src/editor/core/actions.ts:646` | Custom Folding Regions | PopTargets: A place in the file |
| `src/editor/core/actions.ts:861` | Copy Path/Reference | PopTargets: A place in the file |
| `src/editor/core/cm/injectLanguage.ts:154` | Inject Language | PopFixes: Which expression (choose how) |
| `src/editor/core/index.ts:100` | chooserTitle("declaration", name, targets.length | PopTargets: Choose a target |
| `src/editor/lsp/hover.ts:420` | Copy Path/Reference | PopHover: Pinned; PopHoverMore: macro and type cards |
| `src/editor/lsp/hover.ts:603` | Copy Path/Reference | PopHover: Pinned; PopHoverMore: macro and type cards |
| `src/editor/lsp/hover.ts:826` | Copy Path/Reference | PopTargets: Quick Definition |
| `src/editor/lsp/importsOnPaste.ts:357` | Copy Path/Reference | PopFixes: Which expression (choose how) |
| `src/editor/lsp/intentions.ts:739` | opts.label | PopFixes: With a choice inside |
| `src/editor/lsp/macroExpansion.ts:45` | Copy Path/Reference | PopHover: Pinned; PopHoverMore: macro and type cards |
| `src/editor/lsp/navigation.ts:448` | searchingTitle(name, first.length | PopTargets: While it searches |
| `src/editor/lsp/navigation.ts:977` | Choose Declaration | PopTargets: Choose a target |
| `src/editor/lsp/navigation.ts:1179` | chooserTitle(kind, propertyKey.key, keys.length | PopTargets: Choose a target |
| `src/editor/lsp/navigation.ts:1217` | chooserTitle(kind, name, targets.length | PopTargets: Choose a target |
| `src/editor/lsp/navigation.ts:1238` | chooserTitle(kind, keys.name, keys.limitHit ? ‹name›+ : count, true | PopTargets: Choose a target |
| `src/editor/lsp/navigation.ts:1293` | chooserTitle(kind, name, others.length | PopTargets: Choose a target |
| `src/editor/lsp/navigation.ts:1372` | Choose Declaration of '‹name›' (‹name› found) | PopTargets: Choose a target |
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
| `src/editor/refactor/introduce.ts:658` | Multiple occurrences found | PopFixes: Which occurrences |
| `src/editor/refactor/introduce.ts:733` | p.kind | PopComplete: Extract Variable, Move to Package or Move to a New File (name popover) |
| `src/editor/refactor/javaMove.ts:152` | Copy Path/Reference | PopTargets: Choose a target |
| `src/editor/refactor/javaMove.ts:353` | Move ‹name› to Package | PopComplete: Extract Variable, Move to Package or Move to a New File (name popover) |
| `src/editor/refactor/javaMove.ts:370` | Move ‹name› to Class | PopComplete: Extract Variable, Move to Package or Move to a New File (name popover) |
| `src/editor/refactor/javaMove.ts:419` | Move ‹name› to a new file | PopComplete: Extract Variable, Move to Package or Move to a New File (name popover) |
| `src/editor/refactor/refactorThis.ts:143` | Copy Path/Reference | PopFixes: Which expression (choose how) |
| `src/editor/refactor/refactorThis.ts:491` | Refactor This | PopFixes: Refactor This, Nothing applies |
| `src/editor/refactor/serverIntroduce.ts:152` | Multiple occurrences found | PopFixes: Which occurrences |
| `src/editor/refactor/serverIntroduce.ts:485` | Rename '‹name›' | PopComplete: Extract Variable, Move to Package or Move to a New File (name popover) |
| `src/features/code-insight/targetFiles.ts:7` | Choose Target File | PopTargets: Choose a target |
| `src/features/django/templateGutter.ts:126` | Copy Path/Reference | PopTargets: Choose a target |
| `src/features/http-client/spring/feignNavigation.ts:542` | direction | PopTargets: While it searches |
| `src/features/jni/index.ts:92` | Choose Declaration | PopTargets: Choose a target |
| `src/features/logcat/MessageText.tsx:44` | Choose Target File | PopTargets: Choose a target |
| `src/features/plugins/navigationButton.ts:13` | Choose Mapping Target | PopTargets: Choose a target |
| `src/features/plugins/runtimeUi.tsx:1010` | prompt.title | PopTargets: A place in the file |
| `src/features/project-tree/ProjectView.tsx:294` | Copy Path/Reference | PopTargets: Quick Preview |
| `src/features/remote-dev/index.ts:487` | Browse P2P Host | PopTargets: A host |
| `src/features/ssh/session.ts:166` | Start SSH Session | PopTargets: A host |
| `src/features/ssh/session.ts:184` | Browse SSH Host | PopTargets: A host |
| `src/features/vcs/svnMergeFrom.tsx:98` | Select Branch | PopTargets: A host |
| `src/features/vcs/svnMergeFrom.tsx:123` | urlTail(location | PopTargets: A host |
| `src/features/viewers/markdown/tableEdits.ts:232` | Set column alignment | PopFixes: Which expression (choose how) |
| `src/features/xml-java/index.ts:90` | Choose Declaration | PopTargets: Choose a target |
| `src/features/xml-java/index.ts:98` | Choose Declaration | PopTargets: Choose a target |
