# vcs: Project, version control, reviews

`PopLogIdea` bets on one idea: **the commit card stays, and takes a second one.** It holds the whole story of a commit
(task, files with the change of the selected one, checks); ⇧ click on another commit stacks it as B, and what differs
between B and A is worked out at once. `two:false` shows it with one card.

Three planned boards were too tall for about 2,000 and are split: `PopCommitMessage` from `PopCommit`, `PopLogFilter` from
`PopLog`, `PopReviewMore` from `PopReview`. `canvas.json` needs these three as well.

| Board | Height | Holds |
| --- | --- | --- |
| `PopProject` | 1699 | Folder, three files, module, host away, solution, solution folder, empty area, Select In, rename error, clipped row, typing in the tree (found, not found), drag (lands, cannot) |
| `PopCommit` | 1375 | Changed file in seven states, three files, changelist, ignored folder |
| `PopCommitMessage` | 1358 | Commit Options with the Add Co-authored-by switch (also in Settings, and what a Committer's commit looks like), message history, amend, view options, target changelist, completion |
| `PopLog` | 1800 | Commit: one, two, three, during a rebase; file in a commit; branch: local, remote, several repositories, two, read only; remote; tag |
| `PopLogFilter` | 1377 | Commit card, incoming and outgoing (and failed), the four filters, paths by hand, choose several, columns, view options |
| `PopDiff` | 1877 | Diff, merge, comparison and staging menus and settings; changed files; next file; TODO filter |
| `PopStash` | 1873 | VCS Operations, worktree, shelf, stash, patch, Subversion, push target, branch prefixes, recent addresses |
| `PopReview` | 1303 | Pull request, merged one, file, issue; submit review, reviewers (and loading), labels, person, checks, base branch |
| `PopReviewMore` | 1249 | Create, reactions, not created, suggestion, branch, merge, commits, filters, account; Azure DevOps vote, thread, row |
| `PopLogIdea` | 645 | The bold variant |

Flags: the tweak or state `sub` with `id:Label` opens any submenu (`fol:New`, `chg:Git`, `one:More Changes`, `set:Ignore`, `mp:Map Directory`; the tweak lists all 56).

**Checked:** `check.mjs --strict`, 0 problems and 0 warnings on all ten boards in both themes, by default, and with every one of
the 56 submenus open in both themes (112 runs). `PopLogIdea` also with `two:false` and other files selected. Nobody has seen a render.
Text widths were worked out from the system font's metrics plus 2 %, not from Inter. Menu heights, group sizes (at most 5), row counts (at most 20) and where a
submenu flips are computed by the script that wrote the boards; heights of cards and popovers are sums by hand.

## Coverage: 104 of 104 rows

| Row | Board: cell |
| --- | --- |
| **Project (10)** | |
| Rename error | PopProject: Rename in the tree |
| File drag ghost | PopProject: Drag; Cannot land here |
| Full row popout | PopProject: A clipped row |
| Tree speed search | PopProject: Type in the tree; Nothing in what is open |
| M188 empty area | PopProject: Empty area |
| M189 group | PopProject: Solution folder |
| M190 solution | PopProject: Solution |
| M191, M192 (one menu) | PopProject: Folder; Three files; Module; Host is away. One file is in the anchor `PopMenu` |
| M193 Select In | PopProject: Select In |
| **Commit and Git (66)** | |
| Commit options | PopCommitMessage: Commit Options |
| Commit message history | PopCommitMessage: Commit Message History; No message yet |
| Choose Commit to Amend | PopCommitMessage: Choose Commit to Amend |
| Target changelist | PopCommitMessage: Target changelist |
| Changed files | PopDiff: Changed files |
| Push target branch | PopStash: Push target |
| Repositories filter | PopLogFilter: Paths |
| Paths editor | PopLogFilter: Type paths |
| Branch filter | PopLogFilter: Branch |
| Choose several | PopLogFilter: Choose several |
| Branch name prefixes | PopStash: Branch name |
| Commit hover card | PopLogFilter: Commit card; PopLogIdea |
| Incoming and Outgoing Commits | PopLogFilter: Incoming and outgoing |
| Commit message completion | PopCommitMessage: Completion: a trailer; Completion: a task |
| Diff: next file hint | PopDiff: Past the last change |
| M276 combined diff options | PopDiff: Many files in one diff |
| M277 TODO filters | PopDiff: TODO filter |
| M278 commit view options | PopCommitMessage: View Options |
| M279 changelist | PopCommit: Changelist |
| M280 changed file | PopCommit: Changed file (changelists; staging area), Unversioned file, File in conflict, Three files, Deleted file, Ignored folder, Resolved file |
| M281 comparison folder | PopDiff: Folder compared |
| M282 comparison file | PopDiff: Two branches compared |
| M283 diff settings | PopDiff: Diff settings |
| M284 in a diff | PopDiff: In a diff |
| M285 line of a review | PopDiff: Line of a review |
| M286 changed files, options | PopDiff: Changed files (open at its eye) |
| M287 folder comparison | PopDiff: Two folders compared |
| M288 blocking change | PopDiff: Change that blocks |
| M289 repository file | PopDiff: Repository at a revision |
| M290 sorted commit file | PopDiff: Sort into commits |
| M291 staged comparison | PopDiff: Staged version |
| M292 staging diff settings | PopDiff: Staging |
| M293 stash view options | PopStash: View Options (one menu with M322) |
| M294 stashed folder | PopDiff: Folder compared (its Show Diff alone) |
| M295 stashed file | PopStash: Stashed file |
| M296 stash | PopStash: Stash |
| M297 worktree | PopStash: Worktree |
| M298 VCS Operations | PopStash: VCS Operations |
| M300 tag | PopLog: Tag |
| M301 recent repository URLs | PopStash: Recent addresses, of repositories |
| M302 comparison tab | PopDiff: Tab of a comparison |
| M303 resolved file | PopDiff: Resolved file |
| M304 modify options | PopStash: Modify Options |
| M305 read-only log | PopLog: Log that only reads |
| M306 several repositories | PopLog: In several repositories |
| M307 log branches | PopLog: Local branch; Remote branch; Two branches; Remote |
| M308 repository column | PopLogFilter: Column (its Reset Width alone) |
| M309 columns | PopLogFilter: Column |
| M310 file in a commit | PopLog: A file in a commit |
| M311 commit | PopLog: One commit; Two commits; Three commits; During a rebase |
| M312 paths filter | PopLogFilter: Paths |
| M313 log drop-downs | PopLogFilter: Branch, User, Date, View Options (log; files) |
| M314 merge result | PopDiff: Merge: the result |
| M315 merge side | PopDiff: Merge: a side |
| M316 compare contents | PopDiff: Compare contents |
| M317 merge settings | PopDiff: Merge settings |
| M318 matching directory | PopStash: Patch: base is missing |
| M319, M320 patch mapping (one menu) | PopStash: Patch: where it goes |
| M321 shelf | PopStash: Shelved change |
| M322 shelf options | PopStash: View Options |
| M323 Subversion entry | PopStash: Subversion: repository |
| M324 recent Subversion URLs | PopStash: Recent addresses, of Subversion |
| M325 incoming list | PopStash: Subversion: incoming |
| M326 incoming file | PopStash: Subversion: incoming file |
| M327 updated file | PopStash: Subversion: updated file |
| **GitHub (25)** | |
| Reviewers, assignees, labels, filters | PopReview: Reviewers; Labels; People, not here yet |
| Submit Review | PopReview: Submit Review |
| Pull request branch | PopReviewMore: Branch of a pull request |
| Commits of the pull request | PopReviewMore: Commits |
| Hover balloon on a row | PopReview: Person; Checks |
| Reactions | PopReviewMore: Reactions |
| Commit suggestion | PopReviewMore: Commit Suggestion |
| Creation error | PopReviewMore: Not created |
| Head and base branch | PopReview: Base branch |
| M145 changed file (create) | PopReview: File of a pull request (its Show Diff alone) |
| M146 create options | PopReviewMore: Create |
| M147 pull request file | PopReview: File of a pull request |
| M148 details, M157 timeline (one menu) | PopReviewMore: Page and timeline |
| M149 More | PopReviewMore: More |
| M150 merge method | PopReviewMore: Merge |
| M151 status check | PopReview: Reviewer in the checks |
| M152 issue | PopReview: Issue |
| M153 pull request | PopReview: Pull request; Pull request, merged |
| M154 search history | PopReviewMore: Recent searches |
| M155 Quick Filters | PopReviewMore: Quick filters |
| M156 review mode options | PopReviewMore: Review options |
| M158 suggestion, arrow | PopReviewMore: Suggestion |
| M159 tab | PopReviewMore: Tab |
| M160 account | PopReviewMore: Account |
| **Azure DevOps (3)** | |
| M050 vote | PopReviewMore: Azure DevOps: vote |
| M051 thread status | PopReviewMore: Azure DevOps: thread |
| M052 pull request | PopReviewMore: Azure DevOps: a row |

## My own ideas, all drawn

| Idea | Where |
| --- | --- |
| **A red row says what you lose**, before you click: "Rollback… 12 lines", "Delete… 4 commits only here", "for everyone" | every menu that removes |
| **What is going on takes the first group**: during a rebase the commit menu starts with Continue Rebase, 2 of 4, and ends with Abort | PopLog: During a rebase |
| **The drag mark says what follows** ("to Reports, 5 usages follow"), or why it cannot land | PopProject: Drag |
| **Speed search that finds nothing offers the next step** with the letters already typed | PopProject: Nothing in what is open |
| **The push target counts first**: 3 to push, apart by 41, new branch | PopStash: Push target |
| **The checks card shows the line that failed**, with a link to it | PopReview: Checks |
| Submit Review lists its comments; each leads to its line | PopReview: Submit Review |
| Reviewers who know the files come first, with the reason | PopReview: Reviewers |
| A diff setting shows its value beside it, so its submenu need not be opened | PopDiff: Diff settings |

The first, third, fifth, sixth and eighth need facts the backend does not hand to these popups today.

## Ideas that need the backend

- **Add Co-authored-by** (the owner's wish): `vcs.commit.addCoAuthoredBy`, off by default, in Commit Options and in Settings, Version Control, Commit. Flag on the board: `co:true` or the tweak `coauthored`.
  Off, no message gets the line: the Committer's prompt, every agent that commits, Generate Commit Message and the completion of trailers must all honour it, and a line an agent wrote anyway is taken out before the commit.
  On, the line names the agent that helped. The Committer's rule for its last line (`CommitRules`, `lastLine: coAuthored`) gives way to the switch when it is off.

## Where the standard did not fit

Drawn to the standard anyway, except where the row says otherwise.

1. **"The submenu is the last row of its group" against "Configure… last"** (3.1, 3.2). In Module, Import ▸ stands before Module Settings….
2. **One submenu a group.** The commit menu needs two in Change (Checkout ▸ holds branches, More Changes ▸ the overflow), and History often has three. Two were drawn.
3. **Commit Options has 11 controls** under three headings (Message, Before the commit, The commit): within the twelve of rule 8 in 3.9.
4. **VCS Operations has 16 rows and ten digits.** Rows after 9 have a letter, so the column is full. The order of 3.1 moves the numbers people know from IDEA: Commit stays 1, the others change.
5. **Checks in a menu of actions** (Warn Before Delete, Show Details) make a leading column that is empty on the other rows.
6. **Git ▸ has 22 rows.** 3.2 limits the top level and the group, not a submenu. It starts with the anchor's rows in the anchor's order.
7. **Nested submenus went flat:** Add to .gitignore ▸ left Git ▸ (it is Ignore In ▸ on an unversioned file), Tracked Branch ▸ has five rows, View Options ▸ left the pull request file menu because the eye button has them.
8. **Remove Changelist** is not red: its files stay, in Changes.
9. **Rollback… on a deleted file** is not red either: it brings the file back.

## Names I had to choose

Not in part 4: Show Full Message (was Maximize Commit Message), More Changes ▸, Ignore In ▸, On Synchronize ▸ (was seven Set … rows), Merge ‘x’ into Current and Rebase Current onto ‘x’
(were written with both branch names), Remove Reviewer, Copy Tag Name.

## Parts the kit lacks

- `.fly.up`: a submenu that opens upward near the bottom edge. `list()` now also takes a submenu's width and side (`w`, `f`).
- Row options `tick` (check at the right, for pickers with faces), `c` (colour of the leading icon), `rad` (role `menuitemradio`). Rows of a picker keep the role `option` when they have a check.
- `.po label.ck`: a check with its label, and a link at its right, for checks in sections.
- Icons: dot, commit, tag, user, pull request, up, down, smile, repository, worktree.

## Open questions

1. Is it right that VCS Operations gives up IDEA's numbers for the one order?
2. The eight reactions are GitHub's own emoji: they are content, not icons. Is that accepted?
3. ⇧ click in the log selects a range today. `PopLogIdea` uses it to stack a second commit while a card is pinned; the compare button on the card does the same. Which stays?
4. M146 (Create Draft Pull Request) is one row behind an arrow. Could it be a check in the form instead?
