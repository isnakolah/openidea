# The boards of the review window

49 boards, in the order of the Review page. "Added" was not in the first plan. Drawn by the lead designer and six others (`reports/`); the closing pass made them one hand.
Rules and facts: `DESIGN.md`, `REVKIT.md`, `../FACTS.md`. The rows are `PR_ROWS` in `../layout.py`.

## The review window

| Board | Shows |
| --- | --- |
| `PrWindow` | A finished task: what it does, proof, what is open, and the decision |
| `PrRead` | The same window while he reads code and writes a comment |
| `PrDesk` | The window beside the task's page; a round sent and back |

## From approved to delivered

| Board | Shows |
| --- | --- |
| `PrApproved` | Ten seconds to undo, then the pull request opens |
| `PrChecks` | The host's checks run; Merge When Ready |
| `PrMerge` | Ready: Merge… with its options and the exact command |
| `PrMergeHosts` | Added. The merge on Azure DevOps and on GitHub, and what holds it back. Samples |
| `PrMerged` | Merged, the hold released by him, dev, nonprod, prod |
| `PrFailed` | What if: a check fails on the host |
| `PrConflict` | What if: main moved and the change is in conflict |
| `PrEachPush` | What if: a fourth round, with and without Ask Before Each Push |

## Reading the change

| Board | Shows |
| --- | --- |
| `PrMeaning` | By meaning, by file, by commit; why a file needs care; moving a file to another part |
| `PrNative` | The IDE in the diff: usages, declaration, problems, coverage, live values, Run Against main |
| `PrLarge` | 312 files, 9 that matter, 80 comments |
| `PrRounds` | Nine rounds, any two compared |

## Comments and proof

| Board | Shows |
| --- | --- |
| `PrComment` | Writing one: to whom, on what, unsent, asked at once |
| `PrThread` | Added. What becomes of one: minimized, unread, long, its line gone |
| `PrSend` | Several collected and sent with Ask for Changes |
| `PrUnderWay` | Added. The round under way; one comment waits for the Lead |
| `PrBack` | Round 3: two done, one not, with the reason |
| `PrProof` | Every kind of proof, opened; a missing one asked for |

## A teammate's pull request

| Board | Shows |
| --- | --- |
| `PrAzure` | PR 8849 on Azure DevOps, with drafts for his review |
| `PrGitHub` | orders-tools #214 on GitHub, with a suggested change |
| `PrVote` | Vote, then Send, on both hosts; a Must fix asks once |
| `PrFollow` | The answers, then merged with a comment not sent |

## In the rest of the IDE

| Board | Shows |
| --- | --- |
| `PrEntry` | Every way in |
| `PrTask` | The task's page at each stage |
| `PrNotice` | Its news in the status bar |
| `PrLists` | The pull request lists of both hosts |
| `PrQueue` | What waits, one after the other |

## States and forms

| Board | Shows |
| --- | --- |
| `PrDocked` | As an editor tab |
| `PrDockedSplit` | Added. The tab beside the code |
| `PrDockedOut` | Added. The tab moved out to its own window |
| `PrNarrow` | 1040 and 760 wide |
| `PrNarrowSmall` | Added. 720 wide |
| `PrKeys` | A whole review by keyboard |
| `PrSession` | A plain agent session |
| `PrSessionTicket` | Added. The same, from a ticket |
| `PrStates` | Loading, first reading, nothing needs you, no changes. Samples |
| `PrStatesChanged` | Added. It changed while he was away. Samples |
| `PrStatesStuck` | Added. Signed out, no access, offline, gone. Samples |

## Explorations

None is part of the window until the owner says so.

| Board | Bets on |
| --- | --- |
| `PrMateIdea` | A private word with the Lead before a public comment |
| `PrMergeIdea` | What happens if I merge now, tried in a worktree |
| `PrPartIdea` | Approving a part |
| `PrPartWaitIdea` | Added. The smaller change is checked before the push |
| `PrQueueIdea` | One page of questions, answered in place, with one press |
| `PrRippleIdea` | Who feels the change, as a picture |
| `PrTourIdea` | Following one request through the change |
| `PrTryIdea` | main and the change running side by side |
