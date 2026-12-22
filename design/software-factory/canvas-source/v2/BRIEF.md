# Design brief for every screen of the OpenIDEA Software Factory prototype

You are designing screens, not building software. Each screen is a static picture of the IDE at one moment,
written as a Python function that returns HTML built from `kit.py`. Read this file, then `kit.py`, then the two
reference modules `s_task.py` (function `testing`) and `s_work.py` (function `work`), and look at the two
reference pictures `shots/TaskTesting.png` and `shots/Board.png`. Match them.

## 1. The product in ten lines

OpenIDEA is a desktop IDE in the JetBrains "Islands" style. The Software Factory is an opt-in mode in which a
team of agents runs a whole project: a **Lead** plans and coordinates; **Builders**, **Testers** and specialists
(**Designer**, **Architect**, **Reviewer**) each own an assignment. The **owner** (the person at the IDE, "You")
gives an outcome and limits, can close the IDE, and comes back to progress. The factory runs on one host, local
or a server; the IDE and a command line are two clients of it.

The feeling to design for: working with a very competent engineering team. Few interruptions, no paperwork,
nothing to configure for ordinary work. A newcomer must know what is happening and what is needed from them
within five seconds of opening any screen.

## 2. The model: what lives where (settled, do not redesign)

- **The board is home.** Tab row of the main area: **Work**, **Plan**, the result tab (**Browser** for a web
  app, **Game** for a game), then file tabs, and the stage marker at the right end. Same row on every project.
- **Columns, always:** Planned, Building, Testing, Needs you, Done. Limits: Building has as many places as
  Builders, Testing as Testers, Needs you has 3.
- **A task is a place.** Clicking a card switches the window to that task's worktree, exactly as selecting an
  agent session in another checkout does today: the frame swaps instantly, and each checkout keeps its own tabs,
  terminals, runs, browser, unsaved edits and focus. The title bar shows it: the project widget gets a
  "worktree" tag, the branch widget shows the task's branch, and the title bar's existing **session control** names the task
  (state mark, "#42 Finish mobile checkout", chevron). Next to it sit up to three recent sessions as the existing
  small icon-only state buttons (running, needs you, finished unread, finished, failed), then +. Nothing here is new:
  it is SessionWidget and SessionButtons as they are today, and a task is a session. Use `place(label, state, on=True)`
  for the current one and `place(label, state)` for the others; never draw labelled tabs.
- **Board cards**: columns are lanes, cards are white. `kcard` draws the check bar, the footer and the attention edge
  (failed check red, sent back amber, waits for the owner accent) by itself; do not restyle cards per screen.
- **Where a click took you**: on a screen with an address bar or game bar, never a banner under it. Use
  `browser_bar(..., tail=where("few words", "full sentence") + BACK)`. Only editor screens keep the one-line `here()` note.
- **Extra access** a worker asks the Lead for is one record under the asking message: `access(state, who, what, steps)`.
  Colour follows state: asked amber, open green, ended neutral, declined and revoked red. Later messages that change
  it get `access_line(...)`; tables use `access_tag(state)`. Do not draw separate grey cards per step.
- **What a card opens**, by column: Planned → the brief (no worktree yet). Building → the Builder's worktree,
  editor and live activity. Testing → the exact candidate under test, with its Tester. Needs you → the question
  with recommendation, proof and affected work. Done → the accepted version and its history; "Recreate the
  workspace" if it was cleaned.
- **Three places to talk**, all in the right tool window:
  1. **Lead** (right stripe "Lead", shown on Work and Plan): one ongoing conversation with the Lead, with the
     rolling update at the top (Now, Since, Next, Watch, Needs you). Asking never pauses the team.
  2. **Task** (right stripe "Task"): one shared conversation per task, across rounds, people and worktrees.
     Everyone on the task reads and writes it. **A handoff is a message with a mention.** No assignment form,
     no inbox.
  3. **Follow**: pick one person in the task's people bar. The panel then shows that person's live work
     (folded tool activity, their transcript) and the message box addresses them. The existing Follow step line
     (`stepline()`) sits under the work area. Follow never takes keyboard focus and never moves the user's caret.
- **Mentions.** `@Builder-1` targets one person. `@Tester` (a role) picks one eligible person; the delivery line
  says who and why ("Tester 2 is busy on #45"). Under a message that asks someone for something there is one
  delivery line (`delivery()`): Queued, Picked up, Answered, Blocked, Passed on, For information, Not
  delivered. It updates in place. A message with no mention wakes nobody.
- **Detail on demand.** Tool calls are folded into one line (`activity()`: "Builder 1 worked 46 min · Edited 6
  files · Ran 14 commands", link "Show Trail"). The factory's own events are thin lines (`event()`). Proof is an
  attachment (`attach()`): a recording, a screenshot, a diff, a run.
- **Permissions.** Each role has standing access. For more, the worker asks the Lead **in the task**
  ("@Lead I need to edit one shared file"). The Lead approves, narrows, declines, revokes or escalates. The
  owner sees a quiet record in the thread (a `card()`): what was asked, what was granted, for how long, what
  was used, when it ended. No buttons for the owner on a routine grant. Only what is outside the owner's
  delegation reaches the owner.
- **Owner decisions** use the existing request dock (`dock()`): one at a time, just above the message box,
  "Needs you · 1 of 2". Main button first with the return key hint, decline last with esc. At three pending
  decisions new work stops starting. The evidence for the decision is in the main area.
- **Proof is independent.** Only a Tester can pass a check, on the exact candidate, and the factory records the
  run. A Builder cannot verify their own work. The Lead cannot certify the team's work.
- **Cost** appears on a card only when it is built and tested (Needs you, Done). Size (Small green, Medium
  amber, Large red, always with the word) is not priority (an arrow and the word, only High or Low is shown).
- **Arrival and Back.** When a click took the user into a task, a one-line `note(..., "info")` under the tab
  row says where they are ("You are in Builder 1's worktree for #42.") with the action
  `btn("Back to Work", "gh", href="Board.dc.html", key="⌘[", small=True)` at its right. Back returns to exactly
  what was left: same scroll, same selection, drafts and unsaved edits kept. The Work tab does the same.
- **Panel widths.** Task conversation `panel(..., width=400)`; Lead `width=360`; never wider than 460.
- **Status bar.** Pass `factory=` and `res=` to `app()` so the counts match the moment your screen shows.
- **Every change is traceable**: a comment, a round, or a linked task; from the request through the diff and
  the checks to the version.

## 3. Facts about the IDE as it is today (reuse these, word for word where a label is given)

- Window: title bar 40 px, tab bar 38 px (tabs 28), tool window header 41, status bar 32, islands 10 px
  corners 6 px apart, rows 24, buttons and fields 28 (small 24). Sizes 11, 12, 13, 15 px only. One accent.
  No shadows on docked things. No emoji. No pills, no big rounded cards, no gradients.
- Session states today: "Needs you", "Failed", "Running", "Finished, unread", "Finished", "Worktree removed".
- Switching checkout: instant on desktop, no confirmation. If slow, the status bar says "Switching to
  {target}…". A notice appears only if something was pulled: "Switched to {branch} (worktree) · pulled N
  commits" with "Undo". There is no general Back today; the design adds Back to the previous task or the board
  with the IDE's Navigate Back shortcut (⌘[).
- Follow today: a 60 px island under the work area: Previous Step (⌃⌥[), Next Step (⌃⌥]), "{n} of {m}",
  title over reason, progress ("1 step ahead", "Working on this step"), main button (Hold / Continue / Go Back
  / Give It Back / Review Changes), menu "How Steps Turn". When the user opens another file: "You opened
  {file}" · "Your place is kept: {step}" with Go Back. When the user types in a file the agent is working in:
  "{file} is yours" · "Claude works around it until you give it back." with Give It Back. ⌃⌥F toggles Follow.
- Requests today (the dock): header "{a} of {n} answered"; waiting rows "Next" and "+{n} more"; keys: return
  for the main button, esc declines, 1–9 pick options. Permission labels today: "Allow Once", "Always Allow",
  "Allow for This Session", "Decline", "Always Decline", "Decline and Stop".
- Side question today: `/btw <question>`; card "Answering on the side…", then the answer, "Not in the chat",
  [Ask in Chat], Dismiss.
- Tool activity today: "Edited 2 files · Ran 3 commands · {n} other actions", finished "Worked {duration}";
  "Show Trail" opens one row per call.
- Comments today: right tool window "Comments"; anchors are text, pin, area or code lines; buttons Add as
  criterion, Resolve, Reply, Send to Claude; status chips "Comment", "Sent to Claude", "Claude replied",
  "Resolved"; "Send {n} drafts to Claude".
- Remote today: status bar left "SSH: {host}"; lost: "Lost the connection to {host}. Click to reconnect.";
  "Reconnecting to {host}…"; banner buttons "Update Remote Server", "Reconnect via SSH"; "Another window took
  over this remote session".
- Welcome today: "Welcome to OpenIDEA": New Project, Open, Clone Repository, Remote Development.
- Settings pages for agents today: Providers, Coding Agents, Swarm, Permissions, Rules & Memory, Skills, MCP,
  Agent Plugins, Automations, Observability. Skills page: list and details; modes "Auto" / "Slash only" /
  "Off"; sources Workspace, User, Agent Plugins, Agent Folders; "Install Skill…", "Open SKILL.md".
- Swarm member row today: avatar, name, then "agent · model · effort {x} · branch", what it owns, latest post.
- All user-visible text is plain, short, factual English, sentence case. Menu and button names in title case
  only where the IDE already does so (Follow's buttons, Settings).

## 4. The continuity bible (use these exact names, numbers and times)

### Table for Two (a restaurant booking web app). Project colour teal, initials TT. `use(TFT)`.

- Host: **atlas**, a Linux server (8 cores, 16 GB). Status bar "SSH: atlas". Stage: Build, stage 5 of 9.
- Team: Lead (model Fable), Builder 1, Builder 2, Builder 3, Tester 1, Tester 2, Designer, Architect, Reviewer.
  Keys for `av()`, `msg()`, `delivery()`: L, B1, B2, B3, T1, T2, D, A, R, You, F (the factory itself).
- Goal the owner delegated: **"Usable mobile checkout"**. Allowed areas `src/checkout/**`, `src/layout/**` by
  request, tests. Protected: `src/payments/rules/**`. Limits: 3 Builders, 2 Testers, **$60**, memory 16 GB,
  disk 40 GB. Review date: Friday 8 January. Spent so far at 10:10: $21.
- The board at 10:10 is exactly what `s_work.py` draws. Tasks: #38 Home page (Done, Version 4, $2.10),
  #40 Menu page (Done, Version 5, $4.05), #41 Booking form (Done, Version 6, $3.20), #42 Finish mobile
  checkout, #43 Table plan drag (Builder 3), #44 Payment recovery copy (Builder 2), #45 Menu photos load fast
  (Tester 2), #46 Phone layout polish (Builder 1), #47 Email confirmation (Next), #48 Regression test: Pay
  stays visible with the keyboard open (linked child of #42, approved by the Lead, Small), #50 Authorise the
  card when the table is held (payment rule change, Needs you), #51 Single-page checkout (made a task by the Lead
  at 10:33, Large, Planned for after the release; never "needs you"), #52 Staff view of the day, #53 Opening hours editor.
- **#42 Finish mobile checkout.** Medium, High. Branch `factory/42-mobile-checkout`, worktree `tft-42`.
  Six checks, locked when the plan was approved (the list `C42` in `s_task.py`):
  1 Order summary shows items, total and time · 2 Pay is visible and reachable at 375 px · 3 Declined card:
  message shown, table kept · 4 Retry after a decline charges once · 5 Keyboard reaches every field, focus is
  visible · 6 No layout jump when the keyboard opens.
- **Timeline of #42** (one day):
  - 09:12 Lead: "@Builder-1 Please implement mobile checkout using the approved layout." Picked up 09:12.
  - 09:58 Builder 1: "@Tester Candidate A is ready. Please verify the narrow layout and payment recovery."
    Candidate A = `a3f9c1e`, 6 files, +212 −38. Tester 1 picked up 09:59 (Tester 2 busy on #45). Card moves to
    Testing 09:59. Builder 1 moves on to #46.
  - 10:09 You ask Tester 1 why check 2 failed; answered on the side; the run continues.
  - 10:14 Tester 1: "Five of six passed. @Builder-1 The footer covers Pay at 375 px. Recording attached."
    (recording 0:52, screenshot at 0:41). Queued while Builder 1 finishes a step on #46; picked up 10:16. Card
    moves back to Building, marked "Sent back 1×".
  - 10:18 Builder 1: "@Designer Can you confirm where the payment action belongs?" Designer picked up 10:19.
  - 10:24 Designer: "Keep it below the order summary. Here is the annotated narrow layout."
    (`checkout-375-annotated.png`; `checkout("annot")` draws it). Builder 1 stays the owner of #42.
  - 10:26 Builder 1: "@Lead I need to edit the shared keyboard inset helper. The checkout component alone
    cannot keep Pay visible. One file, this attempt only." File: `src/layout/keyboardInset.ts`.
    10:26 Lead: "Approved for this attempt. Run the shared layout tests before handing it back."
    Factory record: access used for 1 file; diff and tests attached; access ended at handoff 10:41.
    Zero clicks by the owner.
  - 10:31 You (following Builder 1): "Could we redesign the whole checkout as one page?" The question goes to
    the Lead. 10:33 Lead: it is a different outcome from #42; the Lead makes it linked task **#51 Single-page checkout**
    (Large, would redo #44's copy) and plans it for after the release, with Undo; the footer fix continues.
    RULE (owner, 22 Dec): the Lead decides everything inside its delegation and records it with Undo. Only a
    protected action, raising an owner limit, or a result only a person can judge reaches the owner.
  - 10:41 Builder 1: "@Tester-1 Candidate B is ready for another run." Candidate B = `c81d4b7`, 3 files,
    +41 −17.
  - 10:55 Tester 1: "Six of six passed. Here is the proof." (recording 0:38, measurements: layout shift 0.02).
  - 10:58 Factory: integrated on `main` at `e2b7a90`; the six checks and the 41 suite tests pass on the
    integrated tree; **Version 7**; recovery point kept. Card moves to Done. Actual cost **$4.10**; 1 h 46 min
    from request to done; sent back once.
  - Next day 02:10: worktree `tft-42` reclaimed, 1.3 GB freed; the conversation, proof and transcripts kept.
  - Retro at the milestone: proposal "Run a 375 px check on every checkout change" (would have caught this
    before Testing).
- The owner exception: **#50 Authorise the card when the table is held** changes a payment rule
  (`src/payments/rules/**`), which the owner did not delegate. It waits in Needs you; other work continues.
- The page itself: `checkout("A")` (footer covers Pay), `checkout("B")` (fixed), `checkout("annot")`,
  `checkout("declined")`, `checkout("keyboard")`. URL `atlas:5173/checkout`, viewport 375 × 812.

### Coin Run (a small Godot C# platform game). Project colour brown, initials CR. `use(COIN)`.

- Runs on this Mac (the Game tab is macOS only). Stage: Prototype, stage 3 of 9. Team: Lead, Builder 1,
  Tester 1. Inside the Game tab the Tester may be called "Playtester"; on the board it is always Tester.
- Task **#7 Score 10 per coin** (Small). Seeded failure: candidate A scores 10 on the first coin and 1 on the
  rest; Tester 1 sends it back with a clip. Candidate B passes 3 of 3 checks. Version 3.
- Follow-up by pin on the paused game: "Make it 20 per coin" → round 2 of #7 → Version 4, ready 6 minutes
  after asking. Before / After compare. Then the owner restores Version 3 (10 per coin); restoring makes
  Version 5 with the earlier behaviour, nothing is lost.
- The game itself: `coinrun(score, coins, per, paused)`.

## 5. How to work

- Files are in `/Users/isnakolah/dev/game-factory-notes/canvas-source/v2/`. You own exactly one module file
  (named in your task). **Do not edit `kit.py`, `build.py`, this brief, or another module.** Do not touch
  anything outside `v2/`. Do not touch `/Users/isnakolah/dev/openidea` or any other repository. No git
  commands. Nothing is to be published or uploaded: the lead does that.
- Do not import from another module: copy the few constants you need (for example `C42`, `BR42`, `facts()`,
  `title42()` from `s_task.py`) so that an unfinished edit elsewhere never breaks your build.
- Every screen function takes `**kw` and passes it on to `app()`, so the lead can render the same screen in
  the dark theme (`theme="dark"`) or the small window (`small=True`).
- A module defines `SCREENS = [S(name, title, html, row), ...]` (see `kit.S`). Screens are 1440 × 900 unless
  your task says otherwise. Names and rows are given in your task; use them exactly, because other screens link
  to them. Link between screens with `href="Name.dc.html"`; every name in `build.py`'s `PLANNED` is valid.
- If you need a part the kit lacks, write it as a helper in your module with inline styles that use tokens
  (`var(--fg)`, `var(--f2)`, `var(--ce)`, `var(--el)`, `var(--ac)`, `var(--lk)`, `var(--ok)`, `var(--wn)`,
  `var(--dg)`, `var(--bwn)`, `var(--bok)`, `var(--bdg)`, `var(--tb)`, `var(--sel)`, `var(--bd)`, `var(--is)`).
  For new classes define `EXTRA_CSS = "..."` in your module with a prefix unique to your module. Tell the lead
  in your report which helpers should move into the kit.
- Build and look at your own screens, never anyone else's:
  `python3 build.py --module s_yourmodule shots` builds only your module, checks it and writes
  `shots/<Name>.png`. Then **Read each PNG and look at it.** Fix what you see: text cut off or overflowing,
  overlaps, empty areas that should hold content, wrapped labels, misaligned rows, anything unlike the two
  reference pictures. Repeat until every screen is clean. `0 problems` from the build is required.
- Quality bar:
  - One clear subject per screen. The thing the screen is about must be findable in five seconds.
  - Quiet. Most of each screen is ordinary IDE. Add the least that shows the point.
  - Real content, consistent with the bible. No lorem ipsum, no invented statistics beyond the bible; where you
    must invent a detail (a file name, a line of code, a sentence of a message) keep it plausible and small.
  - Sample values are samples: the status bar already says "Sample project · design idea, not built".
    Never present an idea as something that already works.
  - Text meets WCAG AA; state is never colour alone (always a word or icon with it).
  - Every interactive thing is a real `<button>` or `<a href>`. Icon-only buttons go through `ib()`.
    Never nest a button or link inside another. Say in the screen (a `kbd()` hint, a tooltip) how the main
    action is done from the keyboard where that is part of the point.
  - Empty, loading, interrupted, failed and recovered states are part of the design where your task names them.
- Writing: plain words a new programmer understands. Short sentences. Sentence case. No "seamless",
  "robust", "leverage", "powerful". Say what happened and what is next. Use the same word for the same thing
  everywhere (task, card, candidate, check, round, version, worktree, Lead, Builder, Tester).

## 6. Your report (keep it under 250 words)

List each screen name with one line on what it shows. Then: which screens you looked at as pictures and what
you fixed; anything that still looks wrong; helpers that should move into the kit; any product question you had
to decide yourself, with the choice you made. No other text.

## Added 22 December, late
- **Bars**: follow the owner's canvas "OpenIDEA top and bottom bars". Top acts (Checkout, Run, Session capsules), bottom tells (path, news, factory, limits, file). No sentences in a bar: a mark and two words, the rest in the tooltip or popup.
- **Design book**: the Design tab is in every window. A design is Proposed, Approved, Being built, Checked, In use. Tasks build from the book page.
- **Durable work**: every step is saved before it starts and when it ends. After any crash the factory resumes by itself; at most one step is redone; outside effects are looked up before they are repeated.
- **Design canvas**: all design work and design comments happen in Design > Canvas. One agent draws a frame at a time; everyone else comments. Builders build from the same frames.
- **Design tab shows only designs** (owner): no build stage, checks, file reports or Lead chat there. Questions are comment pins on the design.
- **Choosing a design**: options are shown side by side with the same content, each with its own Choose button. The choice is made on the design, not in a chat message.
