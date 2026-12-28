# `base`: fields, news, questions and the Factory

82 rows of 82 drawn. Boards are in `design/azure-view/project/`.

## Bold variants, the bet of each

- `PopNewsIdea`: nothing that time can give back asks first. It happens, the row stays struck through, and the status bar line runs down with Undo.
- `PopBoardIdea`: the card menu is one line. You say what should happen; likely actions are offered as you type.

## Boards

| Board | Height | Holds |
| --- | --- | --- |
| `PopFields` | 1747 | Select in every state, short and long; the one completion list; recent searches; tooltips; the text menu |
| `PopNews` | 1328 | News as a card in the status bar: Undo, information, warning, error, fixing, fixed; two, three and twelve as pages; a narrow window; Welcome; past news in its tool window |
| `PopAsk` | 1220 | The eleven forms of the one confirm |
| `PopBoard` | 1812 | Card menu in six situations; New Task; Needs You; filters; standup; Set aside; found work; the Browser's menus |
| `PopTask` | 1995 | Task, message, comment, reply, diff, pull request and link menus; mentions; votes; filter; Jira; usage; table in full |
| `PopTeam` | 1156 | Add a specialist; Limits; who uses a skill; member, model, health, rule and suggestion menus; cost tip; Azure confirm |
| `PopSetup` | 1832 | Added, so that `PopTeam` stays under 2,000: repositories, setup facts, plan cards, the design canvas and book |
| `PopNewsIdea` | 702 | Undo in the row and the status bar line; a reply that waits; the Undo list; the one question left |
| `PopBoardIdea` | 1116 | At rest; two letters; several cards; own words; the result; the keys |

## Checks

`check.mjs --strict` gives 0 problems and 0 warnings on all nine boards: the default state, every submenu and every
other state flag, each in both themes. Popup heights and widths are added up by the generator
against their surfaces; label widths are an estimate, since nobody has seen a render.

State flags: `sub` (submenus), `select`, `q` / `sevOpen` (`PopFields`), `past`, `gone`, `A` to `K` and `N` (`PopNews`), `branch` / `nb` / `db` (`PopAsk`),
`del` / `reply` (`PopNewsIdea`), `say` / `said` (`PopBoardIdea`), `pr` (`PopTeam`).

## Coverage

### Factory, 62 rows

| Row | Board | Cell |
| --- | --- | --- |
| Add a Member | PopTeam | Add a specialist (the product's own title) |
| Set aside | PopBoard | Set aside |
| New Task | PopBoard | New Task |
| Setup plan details | PopSetup | What a card found |
| Needs you | PopBoard | Needs you |
| Found work | PopBoard | Found work |
| Roles of a skill | PopTeam | Who uses a skill |
| Limits | PopTeam | Limits |
| @ mentions in the write box | PopTask | A message, and a mention |
| Table in full | PopTask | A table in full |
| Cost chart tip | PopTeam | A bar of the cost chart |
| Azure confirm | PopTeam, PopAsk | A change in Azure; With a command |
| Design canvas card and tools | PopSetup | A frame on the canvas; Three designs to compare |
| Task details over the page | PopTask | Details in a narrow window |
| Design stage cue | PopSetup | A frame on the canvas, top right |
| M097 Board card | PopBoard | A card; A question waits; A Jira ticket; A teammate's review; Done; Offline |
| M098 Factory browser | PopBoard | How wide |
| M099 Start a Task's Result | PopBoard | Start a result |
| M100 What to Watch | PopBoard | What to watch |
| M101 Standup | PopBoard | Standup (range and day in one menu) |
| M102 Jira and Azure DevOps | PopBoard | Jira and Azure DevOps |
| M103 Team member | PopTeam | A member |
| M104 Team member, page | PopTeam | A member (the same menu without Open) |
| M105 Filter by Repository | PopBoard | By repository |
| M106 Filter Cards | PopBoard | Filter cards |
| M107 More Pages | PopBoard | More pages |
| M108 Design book entry | PopSetup | In the design book |
| M109 Canvas: Add | PopSetup | Add, or an empty place |
| M110 Canvas: Zoom | PopSetup | Zoom |
| M111 Page canvas | PopSetup | A frame on the canvas; the empty place has Add and Zoom |
| M112 Book canvas | PopSetup | An entry on the book's canvas |
| M113 Comments filter | PopSetup | Whose comments |
| M114 Model | PopTask | Go on with another model |
| M115 Follow: More | PopTask | A task you follow |
| M116 Which task | PopTask | Which task is meant |
| M117 Show Health of | PopTeam | Health of which days |
| M118 Set All To | PopTeam | One model for all |
| M119 Rule | PopTeam | A rule |
| M120 Suggestion | PopTeam | A suggestion |
| M121 Repository, 6 menus | PopSetup | Add a repository; A repository; It was read wrong; No access; A link between two; A repository nobody read |
| M122 Setup fact | PopSetup | How work finishes; What it may use at once |
| M123 More Actions | PopSetup | More about the setup |
| M124 Sign In | PopSetup | Sign in |
| M125 Plan card | PopSetup | A card of the plan |
| M126 Same work | PopSetup | Which card is the same |
| M127 Comment: More | PopTask | A comment |
| M128 Reply | PopTask | A reply not sent |
| M129 Message | PopTask | A message, and a mention |
| M130 Where a comment goes | PopTask | Where a comment goes |
| M131 Activity filter | PopTask | What to show |
| M132 Change comment | PopTask | A comment in the diff |
| M133 Coverage row | PopTask | A line without a test |
| M134 Move It in Jira | PopTask | Move it in Jira |
| M135 Change the link | PopTask | A link to a task |
| M136 Overview | PopTask | Its overview |
| M137 How much it matters | PopTask | How much it matters |
| M138 Your vote | PopTask | Your vote |
| M139 Pull request | PopTask | A pull request |
| M140 Task page: More | PopTask | A task |
| M141 Show usage of | PopTask | Whose usage |
| M142 First work's repository | PopSetup | Where the first work goes |
| M143 Copy menu of a task | PopTask | Its branch |

### Text fields and forms, 7 rows

| Row | Board | Cell |
| --- | --- | --- |
| Select list | PopFields | Select; Its states; Facts in the rows; Long select; Typing in it; Nothing found; Nothing there; Loading; It failed |
| Editable combo list | PopFields | Type or choose |
| Recent Searches | PopFields | Recent searches |
| @ mentions in a review comment | PopFields | Mention someone |
| Tooltip | PopFields | A button; A clipped text; A greyed control; A status mark; A button with words |
| Native tooltip | PopFields | the same five |
| M346 Text and link menu | PopFields | Text in a field; Selected text; A link |

The other completion lists share "One list everywhere": a branch, a command, a filter, an expression.

### Notifications, confirms and prompts, 13 rows

| Row | Board | Cell |
| --- | --- | --- |
| Balloon | PopNews | all of it |
| News in the status bar | PopNews | all of it |
| Toast | PopNews | Welcome |
| Confirm | PopAsk | It reaches others; Something is lost; What cannot come back |
| Confirm with a checkbox | PopAsk | With a check |
| Error message | PopAsk | It failed and you must know |
| Prompt for one text | PopAsk | One text |
| Confirm (version control) | PopAsk | It reaches others; Something is lost |
| Prompt (version control) | PopAsk | A text that is wrong |
| Prompt (services) | PopAsk | One text |
| Confirm and prompt (GitHub) | PopAsk | A third way; One text |
| MCP client wants to run | PopAsk | An agent asks |
| Open File Request | PopAsk | Another program asks |

## Ideas beyond the plan, drawn

1. A Select tries the row you are on at once; Esc puts the old value back (`PopFields`, Try before you choose).
2. A wrong text offers the right one: "Use ‘release-2’" (`PopAsk`, A text that is wrong).
3. A confirm lists what will be lost, and each item can be looked at first (`PopAsk`, Something is lost).
4. News that waits shows as pages beside the card in the status bar (`PopNews`, Three wait).
5. The edge of each page has the colour of its level, so an error behind is seen (`PopNews`, Twelve wait).
6. What reaches others can wait 10 seconds in place of a question (`PopNewsIdea`).
7. One Undo list in the status bar, with the reason when something can no longer be undone (`PopNewsIdea`).

## Renames for the owner to confirm

He addresses only the Lead, so these rows changed their words. The action behind some of them changes too: the Lead gets the request.

| Today | Drawn |
| --- | --- |
| Give It to Another Builder / Tester (M115) | Let the Lead Swap the Builder |
| Replace (M103, M104) | Let the Lead Replace It… |
| Hand to Team (M097, M125) | Give to the Lead |
| Send to the Team (M127, M132) | Let the Lead Fix It |
| Run the Pre-review Again (M139) | Let the Lead Review Again |
| Ask the Architect About It / to Look Closer (M121) | the Ask line: Ask the Lead about this repository / this link |
| Ask the Lead to reword it (M136) | Let the Lead reword it (heading) |
| @ mentions | the Lead, teammates, files and tasks; no Builder, Tester, Reviewer or Designer |

Other names: Read Again from Jira → Refresh from Jira; Read Now → Refresh; Edit There → Its Own Files, Open Its Files;
Not Connected With ‹home› → Remove from orders; Not Used Any More → Remove Link; Remove This Rule → Remove Rule; Show in Editor joins Jump to Source.
New rows, not in the product today: Let the Lead Cover It and Copy Path/Reference… (M133), Copy Text (M128), Copy Link (M139).

## Where the standard did not fit

- **M097 ends in a red Delete… in 6.3. The product cannot delete a task**, only set it aside, which loses nothing. I drew Set Aside last, not red, and did not invent Delete. This departs from the standard.
- The Azure confirm asks for a typed name on prod, but a Confirm is defined as a question or one text. I drew both together (also Drop database), since the text is the answer.
- A Picker of size S is 320, but a Select's list is as wide as its field. I followed the Select's row in 6.1.
- The first-work and card repository lists mix a choice with two ways to add one. The adding rows keep an empty check column.

## Parts added to the kit's manner

`.sel` (a Select's field), `.pgs`, `.eg` and `.pge` (news, in `NEWSBAR.md`), `.cd` (the countdown of `PopNewsIdea`), `.lose` (what is lost), `.fx` (rows of a confirm), `.er1` (error under a field), `.mt` (a meter row), `.lanes` and `.kc` (the board as a surface).

## Open questions

1. Is `PopSetup` welcome as a seventh board? `layout.py` does not list it in the `pop_base` row, so it lands in the last row until it does.
2. May a reply wait 10 seconds before it goes out, or should only local actions wait?
3. "Let the Team Work Here… / Stop Work Here…" (M121) is a permission for a repository, not an order, so I kept it. Is that right?

## News in the status bar

The rule, the sizes and the block to paste are in `../NEWSBAR.md`. Nothing leaves the bar.

Kept from the product: the order, the one action with Undo first, the place of an error, Fix with Claude, Claude is fixing and Fixed, the "1 of 3" button, Dismiss, the times, turning with the wheel, the click on the words, and that news never takes the focus. The Notifications tool window is drawn as it is: Timeline, Clear All, newest first, opened from the right stripe.

| Departure from the product | Reason |
| --- | --- |
| Pages behind the card, five edges at most | The owner asked to see that more waits |
| The card is 24 high, not 22 | The bar less 4 above and below, as the owner asked |
| It is at the right end, not where the path is | The owner's first comment: "hug the right side completely". The path then stays |
| Always 480 wide, not as wide as its words | "They all have a similar width" |
| The border is `--border-strong` | In dark the edges must be seen on the frame |
| A window without a status bar shows the bar while there is news | The product uses balloons there, and nothing may leave the bar |

Departures from STANDARD 3.10 as it stands: 480 wide, not 400, or an error with its place, its action and the count has no room for words. The count is back. The bell leaves the status bar, since it is in the stripe. The ← → keys, the right-click menu, the page for progress and the count of repeats are out, because the product has none of them.

Open: the phone has no status bar, and none is drawn for it here.
