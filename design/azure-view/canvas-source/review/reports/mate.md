# Mate: a teammate's pull request

Nobody has seen a render. Drawn with Revision 2 of the kit. Checked with `check.mjs --strict` in dark in the default state and in 106 states, the colour check of the landing script, and a Node script that pressed the handlers.

| Board | Size | Holds |
| --- | --- | --- |
| `PrAzure` | 1440 × 980 | PR 8849, reading: Noor Bakr's words, the Lead's reading marked as such, three drafts to add, Ida Holm's thread, reviewers, proof, what is left to merge |
| `PrGitHub` | 1440 × 1300 | orders-tools #214 open at the line: a draft with a suggested change, Noor Bakr's suggestion, Request Changes chosen. Overview with Esc |
| `PrVote` | 1440 × 1130 | Six feet: the vote on both hosts, three comments and a vote, approving over a Must fix, sent, a push that came first |
| `PrFollow` | 1440 × 1396 | Two of three answered, each with the line as it is now; below, approved, and merged with a comment he had not sent: Post on PR 8849, or Keep as Note to Self |
| `PrMateIdea` | 1440 × 940 | A private word first: what holds becomes a comment |

## State flags

| Flag | Values |
| --- | --- |
| `stage` | `read` `push` `sent` `asked` `answered` `approved` `merged` |
| `vote`, `sure` | a vote in the host's words; the question about a Must fix |
| `keep` | by draft: `key` `two` `rep` (Azure DevOps), `full` `num` (GitHub) |
| `float` | `more` `queue` `rounds` `vote` `goes` `file`, `thm:<id>` |
| `file`, `at`, `text`, `to`, `notes`, `thr`, `say`, `st`, `view`, `by`, `walk`, `pic` | as in the kit; `to` is 0 the pull request, 1 the Lead, 2 himself |
| `cells` | the same flags by cell: `PrVote` `a` to `f`, `PrFollow` `p` and `m` (`left`: `post` or `keep`, what became of the unsent comment) |
| `got`, `over`, `plain`, `words`, `more` | `PrMateIdea`: the second try is back; what crossed; without its test; his wording; more questions |

## Ideas of my own

- **Meets your work** (`PrAzure`): where this change touches his own open task. An empty issuer would stay cached five minutes after his fix.
- **The line now** (`PrFollow`): an answer shows the changed line under it, so he can judge without opening the diff.
- **Missing proof becomes a comment** (`PrAzure`, `PrGitHub`): Ask Noor for It.
- **What goes with Send** (all): the count opens the list of what will be posted.
- **A comment carries its proof** (`PrMateIdea`): the test that shows it goes along, or not.

## Parts that are not in the kit's table

| Part | Why |
| --- | --- |
| Vote, beside Send | The product's vote is a button with a menu; it had to stand in `.dec`. The menu's last line names the branch's policy |
| The host's mark after a teammate's name | `.ms` has a name and a time only; this says the words are on Azure DevOps or GitHub |
| A suggested change in a message (`.dif.sg`) | The product shows it on GitHub; built from POPKIT's `.dif`. Long lines scroll sideways |
| The kind on a thread and a draft (Must fix, Suggestion, Question) | A `.tag`; the kit's finding has no kind |

## Where the kit or the design did not fit

- The kit's `core` had the Lead as first addressee and one finding written in. Here the first choice is the pull request, and drafts are data. Ask Now is gone: a question to the Lead is always sent at once.
- `lead` keeps one text for the whole board. Boards with several windows need one each, so it takes `st` and `put`.
- The kit's `.cdb` hides what is too long. Here it scrolls, as the newest rule asks; the kit should change too.
- At 688 wide the decision stands under the box, as `DESIGN.md` 1 says; the kit has no block for that.
- "Goes with Send" on a draft is a toggle; the design named only Add to My Review.
- The product says "With suggestions" and "Wait for author" in the Azure DevOps tab, and the longer words in the Factory. The brief's words are used.
- A suggested change keeps the product's Apply Locally; its second choice, Commit…, is not drawn.
- `PrFollow` shows only what push 4 changed; the line of the unanswered thread does not open.
- While he types a suggestion it is plain text in the box, and wraps there; it is coloured once added.

## New facts

- PR 8849: branch `noor/cache-certificates`, +88 −4, pushes at 10:44, 11:02, 11:20, 12:18; answers 12:20, 12:21, 12:29; he approves 12:31; merged 14:05. Its files, commits and findings.
- orders-tools #214: branch `batch-replay`, +82 −9, 2 pushes; its files, commits, checks and findings.
- Policy of main in the orders service: 2 reviewers; a wait or a reject holds the merge. Ruleset of main in orders-tools: 1 approval; changes requested hold the merge.
- Ida Holm approves PR 8849 at 13:52.

## Open questions

None.
