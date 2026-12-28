# Agents, followed: the brief

A fourth piece of work on the same canvas, on its own page ("Agents, followed"). Its boards are
`../../project/Follow*.dc.html`; its documents are in this folder. `EXPLORE.md` holds how it was
arrived at; `CONTEXT.md` says what the product has today, with file paths. Use its words.

## The owner, in his words

"and with this things we have build its the mechanisms our agents will be interacting with azure
as well, and we can follow them as well, and we highlight what they are looking at."

"for the curl for az, I would want to keep track of what the agents have done, so stop the curl,
we have one optimized path, you can optimize for the agents."

"lets avoid reinventing the wheel, we need a user experience that is standard so that users
don't have to relearn things, so please have that in mind" (27 Dec 2026, on the review window).

"also have a dedicated follow mode, where when I click it, I can follow, agents don't have to use follow all the time, coz of token usage, we need to optmize token usage" (28 Dec 2026).

And as standing rules: "I always interact with the lead, the builder is the lead who
orchastrates"; "don't worry about light mode, I use dark mode exclusively"; "anywhere there's
code ... they should be color coeded"; news comes in the status bar line; a thread minimizes and
is never resolved away; few words, the thing in front, aligned; nothing drawn as "before".

## Decided by him (27 Dec 2026)

1. **One path.** An agent reaches a place only through the IDE's own tools. A side path (`az`,
   `curl`, a database client, a script that calls out by itself) is stopped and the agent is sent
   to the IDE's tool. That path is shaped for agents (see aim 1), and every use of it is recorded.
2. **Agents read; changes ask him.** Agents read freely within the rules (never a secret's value,
   never a dead-letter body). Every change comes to him as a confirm on the thing itself, with
   the exact command, and nothing in prod happens without his own PIM activation.
3. **Quiet, plus an offer.** While an agent reads and he is not following: a small face in the
   agent's colour on the tab and on the thing it reads; his view never moves by itself. When the
   Lead finds something it thinks matters, one line in the status bar offers to take him there,
   and he decides each time. Follow is his to press. The trail is there afterwards.
4. **Everywhere at once.** Azure, the database, the browser, API requests and the terminal are
   drawn in this round as one rule (code and files already have Follow: they are brought to the
   same parts, not redesigned).

## Start from what exists

This round extends parts the product already has. It does not replace them.

- **Follow** is the product's Follow (`src/features/agents/follow/`): its step line, step page,
  pacing, keys and words. Azure, the database, the browser, API requests and the terminal get the
  same Follow, with a highlight that fits the thing. Nothing about Follow in code is redrawn.
- **The offer and all news** are the status bar's news as `PopNews` has it after his ruling: a
  card inside the bar, several lying as pages side by side. Nothing leaves the bar.
- **A change that asks** is the product's existing confirm and permission question, placed on
  the thing. **The record** is the task's Activity and the conversation's tool entries, gathered.
  **Talk** is the task window's chat. **Events** are the task window's event rows.
- A new part is drawn only where the product has none (the quiet mark on a thing, the trail's
  replay, a cited sentence, the gap). Each new part carries its reason in `DESIGN.md`, in a table
  of parts: "the product's" with its path, or "new" with why.

`CONTEXT.md` lists what exists, place by place.

## What it is

One rule for the whole IDE: what an agent does, it does through the same mechanisms he uses, in
the same places, so he can see where it is, go along, look back, and say yes or no to a change
where the thing is. He only ever addresses the Lead; Builders and Testers appear as the Lead's
workers, in their own colour, and cannot be addressed.

## Aims

1. **The path, shaped for agents.** What a tool call asks and what it gives back: a compact
   answer, the exact target it read (this revision, these 50 of 2,140 lines, this key, this row
   set, this request), shared reads so he and the agents see the same facts as read at the same
   minute, a budget so an agent cannot hammer a service, and the rules built in (what is never
   returned). `DESIGN.md` gives the list of tools per place with their targets; the boards show
   what he sees of a call, not its JSON.
2. **A stopped side path is a designed moment**, for him and for the agent: what was tried, why
   it was stopped, the tool to use instead, and that it is on the record.
3. **Presence that never fights him.** The quiet mark on a tab, a tool window stripe, a row, a
   line, a cell, a chart span; several agents on one thing; an agent in a place he has not open.
4. **The offer.** One news card in the status bar ("The Lead found …", one action that takes
   him there with the thing highlighted). Never a popup over his work, never outside the bar. What makes the Lead offer,
   and how often at most.
5. **Follow.** His view goes with the agent, paced so it can be read; pause, step back, stop,
   and take over. What is highlighted is exactly what the tool returned. Following across places
   (the Lead goes from an alert to a log query to a config key to a file).
6. **The trail.** Afterwards: the path in order, folded where it is long, each step opening the
   place as it was at that minute; replay with the time control the Azure pages have; per agent,
   per task, per day.
7. **The read with its links.** Every sentence of the Lead's read cites what was looked at; a
   click lands on it, highlighted, as it was then. A claim without a source is marked as such.
8. **The gap.** What nobody looked at, said plainly, with one action to have the Lead look.
9. **Pointing both ways.** He points at a thing and tells the Lead; the Lead points and he lands
   on it.
10. **A change asks on the thing.** The confirm stands where the thing is, says who asks, as whom
    it would run and until when that access lasts, shows the exact command (colour coded), and
    what follows. In prod it first needs his own PIM activation. Several waiting changes.
11. **The record.** "I would want to keep track of what the agents have done": a page that
    answers it for a task, an agent, a day: reads folded and counted, changes and stopped side
    paths in full, each leading to its place and time. It is also in Activity.
12. **A lot is expected.** Four agents at once, thirty reads a minute, a trail of four hundred
    steps, ten offers in an hour, six changes waiting.
13. **Each place keeps its nature.** A log query, a table's rows, a web page, a request and its
    answer, a command and its output are different things to look at; the parts are the same,
    the highlight fits the thing.
14. **Explore.** Seeds, to take, change or drop: the Lead's attention as a heat on the map of the
    system; a split view where his half and the agent's half show the same place; "show me how
    you got there" as a short film of the trail; an agent's question pinned to the thing it is
    about; a watch left on a thing ("keep an eye on this") with who watches and what trips it;
    the budget as something he can raise for one investigation. Bold variants go in
    `Follow<Name>Idea.dc.html`.

## Decided by the director

`CONTEXT.md` found two Follows, eight contradictions and three questions. These settle them; the
owner can overrule any, and each is named in `DESIGN.md` under "For the owner".

1. **Two Follows, neither redrawn.** Session Follow shows a session in the real places; Team
   Follow shows the Lead and tasks in its own tab, with a trail on disk that can go to a time.
   Their parts (step line, Follow line, rail, stage, foot, pacer, the caret's flag, the
   spotlight, keys, words) are used as they are. This round adds: the places they lack (Azure for
   both; database, API request and terminal as kinds where Team Follow has none), a highlight
   that is exact in every place, the quiet mark, the offer, the record, and a change that asks on
   the thing.
2. **Live, the real place.** His words: "we highlight what they are looking at". While it
   happens, the thing is lit in its own window. Looking back, the place is shown as it was at
   that minute where it can go to a time (the Azure pages' time control, Team Follow's trail);
   otherwise today's Step page with its copy.
3. **Files stay free.** An agent's reads of the project's own files are not paced steps, as
   today, and are joined ("Read 4 files"). Reads of every other place (Azure, database, API,
   browser, terminal) go only through the IDE's tools. The record counts all of them.
4. **A plain web read is not a side path.** Reading documentation is recorded as a read. A side
   path is a way around a place the IDE has a tool for.
5. **Only the Lead is addressed.** While he follows a worker, the message box writes to the
   Lead, about that worker's step. Team Follow's `M`, which writes to the followed member today,
   changes to this.
6. **The offer obeys his notification rules.** It has its own row there (default: in the bar).
   One offer from agents shows at a time; more lie behind it as pages.
7. **One question, two places.** A change that asks stands on the thing and is the same question
   as in the request dock over the message box: one count, answered in either.
8. **"Follow" means going along with an agent.** The Azure trace page's "Follow a request" gets
   another name; the lead proposes it.
9. **Every agent gets the one path.** Today the Lead and members are refused SQL, API requests
   and the IDE's terminal and told to use their own shell: the reverse of his decision. The
   design assumes every agent uses the IDE's tools; this stands first under what the product
   must change, with the Azure tools and a common target.
10. **Commands and code are coloured**, also in the confirm and the permission prompt.
11. **A Builder's worktree** uses what the product gives it today. Nothing new is drawn for it;
    it stays an open question for the owner.

12. **A hold the IDE puts on its own next step** needs no asking; a hold written to Azure
    DevOps is a change and asks. Releasing either is his.
13. **A GET through the Endpoints window is a read**: free in dev and nonprod inside the budget;
    in prod it asks, since the answer can carry customers' data.
14. **Names**: Take Over for "Take the Lead"; Trace a Request for the Azure page's "Follow a
    request".
15. **Budgets** are defaults in Settings: 4 offers an hour, 600 reads an hour.

**28 Dec 2026, after his words on a follow mode and on tokens**

16. **Follow is a mode**, off until he clicks. One switch, in the same place everywhere, an icon
    button with a tooltip; ⌃⌥F and `agents.toggleFollow` stay. On: his view goes with the agent.
    Off: nothing of his moves. On is unmistakable (the frame and the step line). It stays on
    until he switches it off; looking around holds the pace as the product does now.
17. **Following costs an agent nothing.** No tool, argument, result field, prompt line or extra
    call exists so that he can follow. What he sees while following, the trail and the record are
    made by the IDE from the calls an agent makes for its own work. An agent is not told whether
    it is followed (Take Over excepted).
18. **An agent never waits for his view.** The pace belongs to the view: it lags, joins steps and
    catches up. The one wait the product has today (an edit staged before it runs, while a window
    follows) stays as it is; nothing new waits.
19. **The record and the quiet marks are always kept**: they are the IDE's, and cost no tokens.
20. **The one path stays, at a cost that is counted and capped.** The tools of a place are not in
    an agent's context until it needs that place; each place has a limit in characters; a result
    carries only what the agent needs to go on (the facts, n of m, more). `target` and `read at`
    are kept by the IDE with the call and are not sent back to the agent.
21. **What costs tokens for his reading happens on his click**, and says what it costs. Sources
    by default are free: the steps of that answer, listed under it. Naming a step per sentence is
    asked for per answer and costs the Lead one turn. `write_answer` goes; `point_at` only if
    nothing else can do it; `offer_finding` stays, for the Lead only, inside the limit.
22. **Tokens are shown where reads are counted**, only where the product already has the number.

## What is delivered

- `DESIGN.md`: the rule, the parts with their sizes and words, the tools per place with their
  targets, actions with names, ids and keys, what the backend and the IDE must gain.
- `FOLLOWKIT.md`: the blocks designers paste (the mark, the offer, the Follow line, the
  highlight per kind of thing, the trail, a cited sentence, the gap, the confirm on the thing,
  the stopped side path, the record's rows).
- On the canvas page "Agents, followed": the parts once, each place (Azure, database, browser,
  API requests, terminal, and code brought in line), the flows (an investigation across places;
  a change asked and answered; a side path stopped), the record, states and a lot, and how it
  shows in the rest of the IDE (the board card, the task's page, the review window, the Lead's
  window).

The format, checker and working rules are those of the earlier rounds (`../BRIEF.md` "Hard
rules", `../DESIGNER.md`). Tokens: `../KIT.md` 1a. Floating parts: `../popups/STANDARD.md` and
`../popups/POPKIT.md`. The story continues `../FACTS.md` (26 Dec 2026, the Lead investigating the
3.1% failures in nonprod, then the fix). Dark only. Sample data only.
