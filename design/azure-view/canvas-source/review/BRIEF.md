# The review window: the brief

A third piece of work on the same canvas, on its own page ("Review"). Its boards are
`../../project/Pr*.dc.html`; its documents are in this folder. `CONTEXT.md` here says what the
product has today (the task flow, the task's main window, the comments flow, pull requests, the
diff viewers), with file paths. Use its words for things; do not invent a second name.

## The owner, in his words

"design the shit out for our pr window and review and heavily intergrated into our flow and
native here, including the way it is already in the comments flow we can have a window to view a
pr, or when we have finsiehd a taks before pushing this is the window where I approve the
changes, its still part of a task flow, and the main window of task we have right now doesn't
go away"

And, of design work in general: "explore, be creative and play around with things"; "more user
friendly with more context actions"; "align things well"; "not too much wording"; "icons with
tooltips are preferred"; "when things are a lot in ui, we should anticipate those"; "don't show
me this is before, just replace it".

On the head of `PrWindow` (27 Dec 2026): "the way we have events and chats in the task window, it
should follow the same design, and please for future reference, lets avoid reinventing the wheel,
we need a user experience that is standard so that users don't have to relearn things, so please
have that in mind"

On news (27 Dec 2026): "we go with just at the bottom bar, nothing goes out of it, but they are
like pages horizontally, not vertically ... so that I can see there's someting else. and height to
be top to bottom of the it, the card to be top and bottom margin"

## Who he talks to

He only ever addresses the Lead. The Lead orchestrates: it puts Builders, Testers and Reviewers
on the work. So every comment, request and go-ahead from him in this window goes to the Lead,
and what comes back comes from the Lead (a status may say which Builder is on it). His words:
"I always interact with the lead, the builder is the lead who orchastrates".

## What it is

One window for looking at a change and deciding on it. It has two ways in and they are the same
window:

1. **A task is finished.** Before anything is pushed, this is where he reads what was done and
   approves it. Approving is what lets the push (and the pull request) happen.
2. **A pull request exists.** His own, a teammate's or an agent's: he opens it here, reads it,
   comments, approves or asks for changes, and follows it to merged.

A task that is approved and pushed becomes a pull request in the same window: nothing closes,
nothing is re-opened, the window just moves on to its next stage. It is a stage of the task's
flow, not a tool beside it.

It is a window of its own. The task's main window stays where it is, alive, while this one is
open; the two know about each other (what is selected here can show there, what the Lead's Builders do
there shows here as it lands).

## Aims

1. **A decision, not a diff viewer.** The window answers "can this go?" first: what was asked,
   what was done, what proves it works, what is risky, what is still open. The one filled button
   is the decision that is his to make now (see "Decided by the director" for its names), and
   the line beside it says what it will do before he presses it. Reading the code is the way to the decision, and it is one click away at every point.
2. **Review by meaning, then by file.** A change is shown first as the few things it does, each
   with the files and lines that do it, in the order a person would explain it; then, for who
   wants it, the plain file tree. Risky things come first (a migration, a deleted test, a
   setting that is live, a public interface), trivial things fold (renames, formatting, generated files).
3. **The comments flow is the review flow.** Commenting here is the same gesture, the same card
   and the same thread as everywhere else in the product. A comment on a finished task goes to
   the Lead (he only ever addresses the Lead, who puts Builders on the work); the Lead answers
   or has it fixed, and the change shows up in the same window as a new round, marked as
   "since you last looked". A comment on a teammate's pull
   request goes to the teammate. He always sees which it is before he sends.
4. **Native.** The code in this window is the IDE's code: the same editor, colours and font;
   hover, go to declaration, find usages and problems work inside the diff; a file opens in the
   main window at the line; tests and run configurations run from here; the terminal, the
   debugger and the HTTP client take hand-offs. Nothing looks like a web page of a code host put in a frame.
5. **Proof beside the change.** What shows that it works sits with the change: tests that ran
   (and the ones that did not), checks, before and after screenshots or a recording, numbers
   for a performance change, the fixture used. Missing proof is said plainly and can be asked
   for with one click (the Lead has it produced). The project's own rule for pull request evidence is the model.
6. **The whole life of the change in one place.** Finished, in review with him, approved,
   pushed, checks running, reviewed by others, merged, delivered (and from there to where it
   runs). He can always see where the change is, what waits on whom, and what he can do next.
   A change that went back to the Lead, a conflict, a failed check, a stale approval are all designed.
7. **A lot is expected.** 3 files and 300 files; 2 comments and 80; 1 round and 9; several
   tasks waiting for his review at once (a queue he can work through without leaving the
   window); long paths and titles. Folded, grouped, counted, with the worst first.
8. **Keyboard first, calm, both themes.** Everything he does in a review has a key (next and
   previous change, next unread, comment, approve a part, mark viewed, send back). Focus is
   always visible and returns sensibly. Dark is what he uses; colours come from tokens.
9. **Context actions on everything.** A file, a hunk, a line, a comment, a check, a commit, a
   round, a reviewer: each has its menu in the one shape (see `../popups/STANDARD.md` when it
   exists, `../INTEGRATION.md` 3.1 until then) and can be pointed at and told to the Lead.
10. **Explore.** Bring ideas that make this better than any code host's review page and better
    than the IntelliJ pull request tool window, not a tidier copy. Seeds, to take, change or
    drop: the Lead walks him through the change as a short tour he can interrupt; approve a
    part and send the rest back; "what did not change but should have" (callers, tests, docs,
    translations); try the change (run it, or the one test that matters) without leaving;
    compare this round with the last; a risk reading he can question; the review of a change
    that touches something live shows its state in the environments; the description of the
    pull request writes itself from what he approved; the Reviewer agent's findings as
    comments he can accept, dismiss or hand to the Lead to fix (Let the Lead Fix It); a queue mode for clearing several
    reviews; a quiet "nothing here needs you" state. Bold variants go in `Pr<Name>Idea.dc.html`.

## What is delivered

- `DESIGN.md` (this folder): the window's structure, its stages and what each shows, the
  actions with their names, ids and keys, how it talks to the task's main window, what is
  needed from the backend.
- On the canvas page "Review": the window at each stage and entry, its parts in detail, the
  flows (a comment round with the Lead; approve and push; a teammate's pull request; failed
  checks; a conflict), its states (loading, empty, a lot, narrow, signed out, no access), how
  it shows in the rest of the IDE (the board's card, the task's main window, notifications,
  the status bar, Search Everywhere), and both themes.

The format, the checker and the working rules are those of the Azure round (`../BRIEF.md`
"Hard rules", `../DESIGNER.md` "Checking" and "Rules"). The shared tokens and base styles are
`../KIT.md` section 1a; its parts (menu, popover, confirm, the Lead's line and window, tables,
marks) are reused where they fit. Sample content: an orders service, ticket ORD-812, generic
people ("a teammate"); no real person, organisation, email or id. Every board shows only the
new design: nothing is drawn as "before".

## Decided by the director

`CONTEXT.md` ends with questions and contradictions. These are settled so the design can go on;
each goes to the owner as a call he can overrule, so `DESIGN.md` lists them in one table.

1. **"Task" is the Software Factory's task** (a card on the board Work). The window also takes
   a plain agent session and work from a ticket, as a smaller case: one board, not a second design.
2. **"The comments flow" is the Comments feature**: the card under a line or passage, the "+"
   in the gutter, Comment Mode, drafts. A thread has no Resolve and no Reopen (the owner: "we don't need to
   resolve"): it is open, or minimized in place to one quiet line that a click opens again with
   the caret in the reply. On a code host its status there (Active, Resolved) is a small state
   changed from the thread's menu. In this window it is that
   same card and gesture. What changes is who it goes to, and the box always says so before he
   sends: **To the Lead** (a finished task, or a private question about a teammate's change),
   **On the pull request** (posted as him, with Undo), **Note to self** (never leaves).
   Comments to the Lead may be collected and sent together with Ask for Changes.
3. **It is an OS window of its own** (a new window kind, several at once, one per change, its
   place and size remembered). It can be docked into the project window as an editor tab and
   moved out again; docked is a state of the same thing, not another design. The task's page
   (the editor tab) and its conversation stay open and alive beside it; at least one board
   draws both windows together and what passes between them.
4. **It replaces** the approval popover's job of deciding (the popover becomes a short notice
   that opens the window), the factory's review page for a teammate's pull request, and the
   pull request tab of Azure DevOps and the details pane of GitHub as the place where a pull
   request is read. The lists of pull requests stay where they are and open this window.
5. **Words.** The product's own words are kept and no second name is made:
   - A finished task that lands by pull request: **Approve and Open Pull Request** (his word
     "approve", the product's "Open Pull Request"). One that lands by merge: **Approve and Keep**.
   - Sending it back, always to the Lead: **Ask for Changes**, with the count of comments it carries.
   - **Stop** lives in the More menu, never beside the decision.
   - A vote on a teammate's pull request uses the code host's words (Azure DevOps: Approve,
     Approve with Suggestions, Wait for the Author, Reject; GitHub: Approve, Request Changes,
     Comment) and goes out with Send, together with the comments.
   - "Approve and Push" and anything addressed to a Builder are not used.
6. **Later pushes.** As today, fixes for review comments go out without asking again; the
   window shows each as a round, marked as pushed after his approval, and unread until he has
   looked. A switch per task, "Ask Before Each Push", turns the question back on. Both are drawn.
7. **Merge is a button here** (Merge…, with the code host's options and auto-complete where it
   has it), pressed by him: the factory still never merges by itself. It needs backend work for
   Azure DevOps; `DESIGN.md` says so.
8. **The browser** is one row in the More menu (Open in Browser). Nothing else leaves the IDE.
9. **Theme.** The owner uses dark only ("don't worry about light mode, I use dark mode
   exclusively"). Islands Dark is the default of every board; light is not designed or checked.
10. **Floating parts** (menus, cards, popovers, pickers, tooltips, balloons, confirms) follow
    `../popups/STANDARD.md` and are pasted from `../popups/POPKIT.md`. The Ask line in a foot
    reads "Ask the Lead".
11. **One story across the canvas.** The sample change continues the Azure pages' story
    (`../FACTS.md`): after "Let the Lead Fix It" at 10:58 on 26 Dec 2026, the fix on ORD-812
    is built, tested and now waits for his approval; once merged, Delivery shows where it
    runs. People: Noor Bakr and Ida Holm (made up) for teammates.
