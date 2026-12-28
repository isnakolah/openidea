# The design book: brief

The Factory's Design page becomes the place where this project's design lives. This file says what
the owner asked for, what he decided, and what the director decided from that. `MAP.md` says how
the Design page is built today. `INVENTORY.md` lists every design the project has.

## The owner's words

> so openidea this ide we are building has a design page in their factory, can we move every
> freaking design we have starting with what we have to what will come forwards to be compatible
> with it, and, any agent that builds, it can have its canvas and all, but it should also provide
> the openidea way of doing designs, make sure it has all the functionality(the design view and
> all) start the migration of all desings this has ever had, and it should be accurate to what is
> built, this is the source controlled cannonical design that everything grows from and mutates.

## Decided by him (28 Dec 2026)

| # | Question | His answer |
| --- | --- | --- |
| 1 | The Design page cannot hold our designs today. How far do we go? | Change the product too |
| 2 | What does the book show for a screen that exists in the product? | "only what is built goes in, and we have a screeen for what is coming next" |
| 3 | How do built screens get into the book? | Captured from the product |
| 4 | Which model writes the code? | Opus 5.6 low for everything |
| 5 | Are comments on designs committed with the book, in a public repository? | Committed with the book |

Added by him while the plan was being written: "and we make sure agents can build it, alright? and
pick up the designs as tasks". And: "we make sure future designs have an easy way, cheap token
efficient way to be added to our design book". And: "we have openidea have this setup whenever
a project is made to a factory".

## What follows from that

Decided by the director. He can overrule each one.

1. **One book, in git, and it leads.** `.openidea/design/` is committed. The app reads it when it
   starts and when it changes on disk (a pull, a merge, a switch of branch). What a person or an
   agent changes in the app is written there at once. When both sides changed the same thing, both
   are kept and the page says so. Nothing is ever written over a book that could not be read.
2. **Two shelves.**
   - **Built**: what the product looks like now. Only the capture writes there. Nobody draws on
     it, so it cannot be wrong for longer than one run of the capture.
   - **Coming Next**: what is designed and not built. Agents and designers draw there, offer
     options, take comments. A design starts as a copy of the built frame it changes.
   - When a design is built, the next capture shows it on the Built shelf, and the proposal
     leaves Coming Next with a line in the history that says which task built it.
3. **A frame is a still picture in HTML and has states.** No script runs in a frame: agents write
   them. One frame can hold several named states (empty, loading, error, narrow, a moment of a
   story). The page shows one and a switch on the frame chooses another.
4. **The book is made for git.** One small file per page and one file per drawing, no counters or
   timestamps that change with every save, so two branches can change two pages and merge.
   Earlier versions are git's job; the app's own copies of earlier drawings are not committed.
5. **It holds 1,500 frames.** Drawings are not part of the factory's state and reach the screen
   only when they are shown.
6. **The old designs.** The boards on the Claude Design canvases and in `design/` are sorted once:
   - built: nothing to carry over, the capture is the truth. The folder stays in `design/` as the
     record of how the screen came to be.
   - not built and still wanted: its boards become frames on the Coming Next shelf, one page per
     canvas page, with the board's switches as states.
   - replaced by a later round, or dropped: stays in `design/`. Not in the book.
   The director proposes the sorting from the inventory. The owner overrules.
7. **Any agent, the OpenIDEA way.**
   - Inside the factory an agent uses the design tools. They work on one page at a time, on Coming
     Next only.
   - Outside the factory an agent writes the book's files and runs one check that says whether
     the app will take them. A skill in `.agents/skills/` says how.
   - A Claude Design canvas stays allowed. It is a view: boards are made from the book's frames
     to show a round, and what is decided there comes back into the book. The book is the source.
8. **Dark.** Captures and frames are in Islands Dark. He uses nothing else. Light is one more
   state the capture can add later.
9. **The page gets what it lacks** (`MAP.md` 3 and 8): pages can be grouped, ordered, renamed and
   removed; a row of frames can have a title and a frame a caption; a drawn frame can become an
   entry of the book; earlier versions show; a page without a task shows where it should.
10. **Until this lands, no factory is started on this repository.** A factory that starts without
    a book takes in up to 40 raw boards from `design/`, and from then on the real book never
    loads. The project search must also stop taking board templates (`*.dc.html`) as screens.

11. **A design is picked up as a task, and agents can build it.** A page on Coming Next can be made
    a task on the Work board, by him or by the Lead, in one step. The task carries the design: its
    frames and states, the comments, the choice that was made, and the built frames it started
    from. What a Builder gets is exact enough to build from: the proposal is the product's own
    HTML and CSS changed, so the difference to the built frame names what to change, with the
    tokens and components of the book. The Tester holds the built screen beside the design. When
    the task lands, the capture runs, the screen shows on the Built shelf, and the page leaves
    Coming Next. A page says at every moment where it stands: drawn, offered, chosen, a task,
    being built, built.

12. **Adding a design is easy and costs few tokens.** An agent never has to read or write a whole
    screen to propose a change.
    - A proposal starts as a copy of a built frame, made by the tool or a command. The content
      does not pass through the agent.
    - A frame holds only its own markup. Styles the product's screens share (tokens, components)
      live once in the book and every frame refers to them, so a frame is small to read, small to
      write and small in git.
    - An agent reads a frame in parts: an outline first, then the piece it asks for by a selector
      or by its text. It changes a frame by naming the piece and what replaces it, not by sending
      the page again.
    - A new state is another state plus a small change.
    - The capture, the converter and the check are scripts. They cost no tokens.
    - One short skill says all of it, with the three or four commands an agent needs.

13. **Every factory gets this.** Nothing here is a thing of the OpenIDEA repository alone. When any
    project is made a factory it gets the book, committed and made for git, both shelves, design
    to task, the agents' tools, and a way to fill the Built shelf without writing anything itself:
    - a product that shows in a browser is captured by the IDE's own browser from a list of
      screens the agents keep;
    - a product that does not (a command line tool, a native app, a game) gets the Tester's
      pictures on Built;
    - a project with its own capture command keeps it. OpenIDEA's repository is that case.
    The command line that copies, changes and checks comes with the app, so the same few commands
    work in any project.

14. **A design is approved, and then it is in the factory's pipeline.** His words: "for the designs, I
    hope we have a way to approve designs, and they are added to the factory pipeline". Approving is
    one act of the person on a Coming Next page (the plan's "Make It a Task", shown to him as
    **Approve**): it becomes a task on the Work board with the design attached, and leaves Coming
    Next by itself when it is built and the capture shows it. Several can be approved at once. The
    unit he approves is the page, so a page is one design small enough to build: each old board is
    migrated as its own page, in groups, not as seven pages of dozens of frames. The Lead may do it
    only where it may add tasks.

## Reuse

The owner's standing rule: draw and build with the product's own parts, invent only where nothing
exists. The Design page keeps its three views, its canvas, its comments, its choices. New things
are the two shelves, states on a frame, groups and rows, and the capture. Each new control comes
from `src/ui/`.

## Order of work

His standing order for a large round:

1. One architect writes the plan: exact formats, behaviours, and packages of files that no two
   coders share.
2. Coders write all code and tests, in waves, and run nothing.
3. One agent merges, builds, tests and cleans up.
4. The capture runs and fills the Built shelf. The converter fills Coming Next.
5. The app is tried by hand like a user would.
6. One push, when he says so.

## Privacy

The repository is public. Captured screens show only the sample project. Converted boards are
scanned before they enter the book. No real names, hosts, ticket keys, tenant ids or local paths.
