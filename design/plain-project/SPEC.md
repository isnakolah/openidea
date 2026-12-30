# A plain project: quick tasks and one workflow

Build spec for the four pages `plain-*` in `.openidea/design/next/`. A heading names page / frame / state.
The drawings were checked as files and never seen rendered: where a drawing and the product's own part differ in
spacing or colour, the product's part wins. **[D]** marks a rule no drawing shows, settled here.
Sample values stand for data: `#56`, "Opening hours on the home page" (`{title}`), 312 tests, Version 8, 64k, `main`.

**Not to build** (rejected options): `plain-quick-new/each`, `plain-workflow/two`.

**Words.** Every text below is word for word and goes into `en.json` and `zh.json`. Buttons with a detail show it as
their tooltip (`DecisionOption.detail`). Icons on cards have an `aria-label` and a tooltip with the same words.

## 1. The model

- **Quick task**: one Builder in its own folder and branch. No checks are written, and **no Lead, Committer or Tester
  session is woken**. Lines about it are written by the host, never by a model.
- One commit, titled as the task, made by the host when the Builder hands over. After Ask for Changes it is
  still one commit when it lands. **[D]** Secret and file rules of the commit apply as today.
- **Full task**: everything as today.
- A task is quick or full; it can go from quick to full, never back.
- Tasks the Lead writes follow the project's Workflow too: where that is Quick they are quick. The Lead may make a task
  With Checks when it writes it, for a change the person cannot judge by looking.
- **Hand to Team** follows the project's Workflow too: in a Quick project it makes a quick task, and checks drafted for the card are left out. Its tooltip there is
  "One Builder builds it. You see it before it lands." Elsewhere it stays "The team plans and builds it like any task, starting with its checks."
- It waits in Planned until a Builder is free and starts by itself, in the order of the list.
- It may touch what any Builder may touch. A protected file asks the person, as today. **[D]**
- **Token cap**: `Limits` gets one number, tokens of a quick task, 150,000 when absent. It counts new tokens only, fresh
  input and output, over all of the task's Builder sessions. Reads from the cache are not in it; Usage shows both. While a turn runs
  the count is an estimate, so every text says "about" and a task can go a little past its cap.
- **Three waiting decisions**: no question of a quick task's result, cap, build or suite counts in
  `policy::holding_starts`. Other questions (a protected file) count as today.
- Quick is offered where work lands in the project's own branch. It is **not offered where a ticket is required**. Landing by
  pull request requires a ticket today (`LandingMode::PullRequest`), so quick is off in
  every project that lands by pull request.

### Where a quick task goes

| From | Event | To |
| --- | --- | --- |
| Planned | a Builder is free | Building |
| Building | hands over, it builds | Ready: asks "Keep it?" |
| Building | the build fails twice | asks "Try again?" |
| Building | cap reached | the Builder stops, asks "Go on?" |
| Ready | Keep | Keeping: merged aside, whole suite once on the result |
| Keeping | suite passes | Done, landed as the next version |
| Keeping | suite fails | nothing landed, asks "What now?" |
| any question | Ask for Changes, Try Again, Go On | Building, same Builder, same folder |
| any question | Test It Properly | full task, section 6 |
| any question | Drop | gone, section 5 |

The card stays in **Building** through all of these, also while it asks and while it is being kept.

## 2. Board on a plain project

`plain-board/board`. The built board, with these differences.

- **usual**: three columns, Planned, Building, Testing, then Done. No "In review". The branch mark on a card says
  "In a folder and branch of its own", without a pull request.
- **by-pull-request**: "In review" stands after Testing when work lands by pull request **or** a card is in it.
- **nothing**: the columns stay, empty; `+` in the head of Planned is the way on. No text is put in them.
- **narrow** (760, Agents hidden): the three columns share the width; each card wraps its own text. Below that the columns
  scroll sideways, as today.

`plain-board/details/usual`: in "Where the work is", when the project does not land by pull request:

| Row | Text before | While it runs | After |
| --- | --- | --- | --- |
| Whole suite (was Build) | Runs before it lands | Running: 211 of 312 **[D]** | 312 pass / 1 of 312 fails **[D]** |
| In main (was Merged) | Not yet | | Version 8 **[D]** |

"Pull request" is not shown. "In main" uses the name of the branch. Nowhere is there "No pull request yet" or "not in Jira".

A **quick task's page** is the same page without "Acceptance criteria", without the Checks view and without the rows "Checks" and
"Flows". Under the title its question stands as on any task. **[D]**

## 3. Start a quick task

`plain-quick-new/start`. Popup of `+` (New Task) in Planned, 380 wide.

**usual**, when the project's Workflow is Quick:

- Field, label "What do you want?". Focus is here.
- Line: "1 agent. You see it before it lands."
- "With Checks…" (ghost, left) and "Build It" (primary, right).

Build It, or ⌘↵, or ↵ in the field, adds the quick task, closes the popup and puts the focus on the new card. Off while the field is empty.
The title is what was written; a long text is cut at a word, at 80 characters at most, and kept whole as the goal.

**with-checks**: the popup grows in place and keeps what was written. Below the first field come "What should be true when it is
done", "Checks, one per line" (placeholder "Left empty, the Lead writes them before work starts"), Size, Priority, "Cancel" and
"Add to Planned". Focus goes to "What should be true when it is done". **[D]** This is today's form with a new first label; it adds a full task.

Where the Workflow is not Quick, `+` opens this second form at once; there is no way to a quick task from it. **[D]**

Escape or a click outside with nothing written closes it and returns the focus to `+`. What was written is kept, as today.
If adding fails, the popup stays open with the text and the product's usual notice says why.

## 4. A quick task on the board

`plain-quick/on-the-board`. The parts of a card, from the top: number, branch mark, the actions, the title, the
badge or the line, then the foot: face, "Quick", time and tokens. "Quick" stands where a full task has its size; there is no check ring.

| State | Badge | Line | Foot |
| --- | --- | --- | --- |
| usual | | what the Builder does | Builder · Quick · 4 min · about 38k |
| ready | Needs your go-ahead | | Quick · 11 min · about 64k |
| build-fails | Needs your decision | The build fails after 2 tries (red) | Quick · 16 min · about 97k |
| suite-fails | Needs your decision | 1 test fails with it in main. Nothing landed. (red) | Quick · 14 min · about 64k |
| at-its-limit | Needs your go-ahead | Stopped at about 150k tokens | Quick · 32 min · about 150k |
| keeping **[D]** | | Running the whole suite: 211 of 312 | Quick |

- Tooltip of "Quick": title "Quick", note "One Builder. No checks, no Tester. You see it before it lands. About 38k new tokens so far; it stops and asks at about 150k. Reads from the cache are not counted; Usage shows both."
- Where the foot is too narrow the time goes first; "Quick" and the count stay. **[D]**
- **The suite's number** ("211 of 312") stands only where the test runner prints as it goes. Otherwise the text ends before the
  colon: "Running the whole suite" on the card, "The whole suite runs" in the result, "Running" on the task's page. With a count but no known total: "Running the whole suite: 211 so far".
- **ready** and **at-its-limit** have the icon button `run`, "See It Running", before the ⋯ menu.
- The card's menu offers the answers under the question, as today. "Set Aside" stays; it keeps everything.
- **narrow**: the same card. Its badge opens the question, as today.

### The questions

They stand in "Needs you" in Agents, first answer primary. On the board, "ready" and "at-its-limit" also have the button
"See It Running" (`run`) above the answers; in the result view it is left out, since it runs there.

| State | Question | Why | Answers |
| --- | --- | --- | --- |
| ready | {title} is ready. Keep it? | One Builder built it. Nobody has tested it. | Keep · Ask for Changes · Test It Properly · Drop |
| build-fails | It does not build. Try again? | {file:line} {what is wrong, one sentence} | Try Again · Ask for Changes · Drop |
| suite-fails | 1 of 312 tests fails with it in main. What now? | Nothing has landed. {file:line} {what it checks} | Ask for Changes · Test It Properly · Drop |
| at-its-limit | It has used about 150k tokens. Go on? | The Builder stopped there. What is built so far is kept. | Go On · Test It Properly · Drop |

Details: Keep "The whole suite runs once, then it lands in main." · Ask for Changes "The same Builder goes on." (after a
failed suite "The same Builder goes on, with the failure in front of it.") · Test It Properly "It becomes a full task:
checks, then a Tester." · Drop "Its branch and folder go. You can undo it." · Try Again "One more try, with the error in front of
it." · Go On "About 150k more, then it asks again."

- `{file:line}` opens the file of the task's folder at that line. The sentence comes from the tool's output or the Builder's hand-over; no other session is asked. Without one, only the link stands. **[D]**
- Several tests: "3 of 312 tests fail with it in main. What now?", the first one named. **[D]**
- After an answer the focus goes to the next question, else to the card, as today.

### The badge's popup

The product's own popup of a question, over the badge, for all four questions. From the top: the head as today (bell, number, title, how long it waits, close);
the question; the why, with `{file:line}` as a link in **build-fails** and **suite-fails**; "See It Running" in **ready** and **at-its-limit** ("See the Changes" where nothing runs);
then the card's answers in the order of the table, the first one primary.

- The failing line itself is not here, only its link. The line stands in the result view.
- The link and "See It Running" close the popup and answer nothing. The link opens the file at the line; See It Running puts the focus on the question's first answer beside the result.
- Ask for Changes opens the words field in the popup, placeholder "Say what should change."
- Escape and close answer nothing and return the focus to the badge. After an answer the focus goes to the card's name.

### What the board says after an answer

One notice after an answer in the popup or the card's menu, in place of "The Lead has it." In Agents nothing is said, as today: the question goes and the card shows the rest.

| Answer | Notice |
| --- | --- |
| Keep | {ref}: Keep. It is on its way into {branch}. |
| Ask for Changes | {ref}: Ask for Changes. The Builder goes on with it. |
| Try Again | {ref}: Try Again. The Builder goes on with it. |
| Go On | {ref}: Go On. The Builder goes on with it. |
| Test It Properly | {ref}: Test It Properly. The Lead writes its checks first. |
| Drop | none of its own: "{title} is dropped." with Undo follows when the folder is gone |

Keep says no more than that because the notice of section 5 tells how it ended. Only Test It Properly names the Lead: it is the only answer that wakes it.

## 5. See it and decide

`plain-quick/result`. The Browser view of Work, with Agents beside it.

- **See It Running** starts the result from the task's own folder and opens this view. The bar has one new control after the
  size: `branch` icon and `#56`, tooltip "#56, in its own folder. Choose main to compare." Its accessible name is "Which copy runs: {name}". Its menu lists `#56` and "Main checkout", the running one
  ticked. No "Tried here" column: nobody tried anything.
- The action's description, in the keymap and in Search Everywhere: "Runs what the open quick task built, from its own folder. Where nothing runs, its changes open."
- While it starts, and when it does not start, the view says what it says today. The question can be answered either way.
- **usual**: the running page, and the question "ready" beside it. The focus goes to the first answer when he came by the question, else to the page. **[D]**
- **ask-for-changes**: the answers make way for the words field, placeholder "Say what should change.", with "Send" and
  "Cancel". The focus is in the field; Escape or Cancel returns it to Ask for Changes; what was written is kept. Send: the Builder goes on and
  the page stays as it is until the next hand-over, then reloads.
- **keeping**: the question goes. The bar shows a live dot and "The whole suite runs: 211 of 312". Nothing can be pressed for it. He may leave the view.
- **suite-fails**: the question of section 4, and under its "Why" the failing line, coloured as code. It never wraps; it is cut and scrolls sideways, also from the keyboard. Its accessible name is "The line that failed".
- **at-its-limit**: what is built so far runs, if it builds; else the view says that it did not start.
- **narrow** (760, Agents hidden): the page alone. The status bar says "{title} is ready." "Nobody has tested it." with the action "Keep It?", which
  opens Agents on the question with the focus on its first answer.

### Keep

1. `main` with the task's commit is made aside, as today; `main` has not moved.
2. The project's whole test command runs once on it.
3. It passes: `main` moves and the task is Done. The notice (**kept**): "{title} landed as Version 8." "312 tests pass." ("1 test passes." for one) with "Restore Version 7", the product's own restore. Folder and branch are cleaned as after any landing.
4. It fails: **suite-fails**, on the card and in the result. `main` never moved.
5. The same lines changed in `main`: the product's merge question, as for any task. **[D]**
6. The project has no tests: it is built once in their place; the notice's second line is "It builds." With neither tests nor a build command, Keep merges and the notice has no second line.
7. `main` moved while the suite ran: once more from 1. **[D]**

### Drop

At once, no dialog. The app stops, the card leaves the board, branch and folder go. The notice (**dropped**): "{title} is dropped." "Its branch and folder
are gone." with "Undo", also ⌘Z on the board. The last commit, with unsaved work of the Builder in it, stays under the task's hidden ref until the next cleanup.

Undo works while the notice stands. It makes the branch and the folder again and puts the card back with the question it had; the focus goes to the card.
If it cannot, a warning says "{title} could not be brought back." and why. **[D]** It then stays dropped and Undo can be pressed again while the notice stands.
If the work cannot be saved first, nothing is removed: the card is back with its question, and a warning says "{title} is not dropped." and why.

### A project without a page

Nothing new is drawn. "See It Running" does what the product does for the project's kind:

| Kind runs in | See It Running opens |
| --- | --- |
| Browser | the view above |
| HTTP, Terminal, Game | that tab, started from the task's folder |
| none, or it has no run configuration | the task's Changes view. The button is then "See the Changes" (`diff`) |

In each the question stands in Agents, in the same states and words. The "Quick" tooltip and the texts do not change.

## 6. Test It Properly

`plain-quick/on-the-board/tested-properly`. The task becomes a full one and keeps branch, folder and what was built.

- The card goes to Testing: the Lead's face, its size where "Quick" was, line "Writing its checks from what is built", ring `0/3` once the checks are there.
- The Lead is woken now, for the first time, and writes the checks. Then the Tester and the rest, as for any task; a failure goes to a Builder. The build is not started over.
- The token cap no longer applies. At a cap with half the work done the Lead writes the checks and the task goes to Building first.
- No undo. When every check has passed the product asks "{title} is ready. Keep it?" as today.
- What the Lead is told: "The person wants #{id} “{title}” tested properly. Read what is on its branch and write its checks."

## 7. The workflow of a project

### The setup head: `plain-workflow/one`

One fact **Workflow** replaces "Finished work", at its place. Accessible name "Workflow: {value}, {rest}".

| Set to | Value | Rest |
| --- | --- | --- |
| Quick (**usual**) | Quick | you look, into main |
| With Checks | With checks | you look, into main |
| With Checks, You look off **[D]** | With checks | into main by itself |
| by pull request (**jira-and-pull-requests**) | With checks | by pull request to main |
| any other mix, not by pull request **[D]** | Your own steps | you look, into main |

Pressing it opens a dialog under it, 460 wide (**open**, **open-with-checks**, **ticket-required**), title for readers "Workflow".
Top: the choice "Quick" / "With Checks" and "1 agent for a task" or "4 agents for a task" (Lead if Checks first, Builder, Committer, Tester: those that are on).
Then the steps:

| Step | Note | Quick | With Checks |
| --- | --- | --- | --- |
| You ask | On the board (or "A ticket in Jira" where one is required) | no tick box | no tick box |
| Checks first | The Lead writes what must be true | off | on |
| Build | A Builder, in a folder and branch of its own | on, fixed | on, fixed |
| Clean commits | A Committer | off | on |
| Test | A Tester, in another copy | off | on |
| You look | It runs in front of you | on, fixed | on |
| Whole suite | `npm test`, once, with it in main (see below) | on, fixed | on, fixed |
| Lands | | menu: "In main", "Pull request to main" | same menu |

- Quick / With Checks sets all ticks as in the table and keeps where it lands. Changing a tick so that neither fits leaves both unchosen. **[D]**
- Test on puts Checks first on. Checks first off puts Test off and You look on. **[D]**
- You look is fixed on while Test is off, with the tooltip "Nobody else looks at a quick task". **It cannot be switched off for a quick task.**
- A task is quick when Checks first, Clean commits and Test are all off.
- "Pull request to main" is off while the workflow is Quick: "Each task needs a ticket there. Choose With Checks first." Off as today where pull requests cannot be opened, with today's words. **[D]**
- **By pull request every step is fixed on**: Checks first, Clean commits, Test and You look, in the dialog and in the Team page's
  edit, whatever is stored. The four have one tooltip: "A pull request needs every step." It is the only reason given there, also for You look.
  "With Checks" stays chosen, with 4 agents, and the fact reads "With checks". Choosing "Pull request to main" turns all of them on;
  going back to "In main" leaves them on and changeable.
- **ticket-required** shows that. "Quick" is off, tooltip "Each task needs a ticket here, so none is quick." Only where it lands can be changed.
- The note of Whole suite is "{command}, once, with it in {branch}"; "Once, with it in {branch}" while the command is not known; "A build, once, with it in {branch}" where there are no tests.
- The menu of Lands has the accessible name "Where it lands".
- Focus: on the chosen one of Quick / With Checks. Arrows move in it, Tab goes down the steps, Escape closes and returns to the fact. A change is saved at once, as for other facts; if it is refused, the tick goes back and the usual notice says why.
- Narrow: the dialog keeps 12 px to the window's edges and its notes are cut, whole in their tooltip. **[D]**

A new project with Git, no tracker and no pull requests starts with **Quick**. One where a ticket is required starts with With Checks. The host says in the plan's talk "It has Git and nothing else: no tracker, no pull requests. So a task is built, you look, and it lands in main." or "It has Jira and pull requests, so I use both."
The tasks in the plan have no check ring when the project is Quick.

### The Team page: `plain-workflow/team`

A part "Workflow" stands above the team; the row "Finished work" goes. At its right the same "1 agent for a task".

**Edit moves nothing**: reading and editing have the same rows, places and heights, in the part and below it.

- All eight steps stand in both, in order, in a grid of columns of at least 180 px that fills the page: a slot of 18 px, the name, and the note under it. The cell is at least 52 px high, its note at least 22. There are no arrows. A step that is off is faint, name, note and face.
- **usual**, **with-checks**, **jira-and-pull-requests**, **narrow**: the slot has the face of who does it (or the step's icon). The part's head says "Quick", "With Checks" or "Your own steps", then "1 agent for a task". Names and notes as in the table above, except Lands: note "In main". By pull request the last step is "Pull request", note "To main, reviewed by people", and You ask has "On the board, or a ticket in Jira".
- **edit**, **narrow-edit**: the tick stands in the slot, in place of the face; the whole cell presses it. You ask and Lands keep theirs. The menu of where it lands (22 px) stands in place of the note of Lands, and the choice Quick / With Checks in place of the word in the head. The ties of the steps are those of the setup head. Saved with Save, dropped with Cancel, as the rest of the page.
- **edit-by-pull-request**: Checks first, Clean commits, Test and You look are ticked and fixed, each with the tooltip "A pull request needs every step."; Build and Whole suite are fixed as everywhere.
- With Quick, the Committer's "Works on" is "Full tasks". "Comes to you" has "Work that is ready to land", while You look is on, in place of "Opening a pull request", and "Push fixes to an open pull request" is not listed, unless it lands by pull request.

A change applies to tasks made after it. Tasks on the board keep the way they started. **[D]**

### Its limit: `plain-quick/limit`

- **usual**: row "Quick task" after "Testers", limit "150k tokens", no bar. The line of the head: "New starts wait at a limit. Nothing that runs is stopped, but a quick task asks at its own."
- **edit**: a number field "150" with the unit "k tokens", accessible name "Tokens for a quick task, in thousands". Whole numbers from 10; empty is refused, there is always a cap. **[D]** Its tooltip and help: "A quick task that needs more asks you." Below 10, or empty: "Type {n} or more: a quick task always has a limit". Too much: "Type {n} or less". It applies at once, also to a task that runs.

- The notice after changing the limits: "The limits are changed." Nothing follows it.
- The help of the limits: "Everything the project needs is counted: the IDE with its language servers and index, and in every worktree the agents, runs, tests, builds and terminals. At a limit, new starts wait in line. Nothing that runs is stopped, but a quick task asks at its own."

### Two more texts

- A mixed workflow without a Tester asks "{title} is ready. Keep it?" with the why "Nobody has tested it." and today's answers.
- The Lead gives checks to a task in a Quick project without asking for a full one: refused with "Tasks here are quick and have no checks. Say with_checks when the person can't judge it by looking."

## 8. Data from the version before

- A factory without the new fields is **With Checks**, and nothing about it changes: "Ask Me Each Time" is You look on, "Merge Into main When Every Check Passes" is You look off, a pull request is a pull request.
- `autoLand` stays the stored form of "You look off"; the three ticks Checks first, Clean commits, Test are new. A task without the quick mark is full.
- `Limits` without the number reads as 150,000.

## 9. To prove

1. Quick from `+` to landed: one Builder session and no other; one commit with the task's title; the suite ran once; no Lead turn.
2. A failing suite leaves `main` where it was, and the three answers each work.
3. At the cap the Builder has stopped, and Go On gives as much again.
4. Drop then Undo gives the same commit, branch, folder and question; after a cleanup nothing is left.
5. Three waiting "Keep it?" do not stop a new start; three other questions do.
6. Test It Properly keeps the commit and wakes Lead and Tester.
7. A project by pull request shows no way to a quick task; an old project behaves as before.
