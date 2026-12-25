# The game studio round — brief for every designer

Read `BRIEF.md` first: its rules on look, words, parts and quality all hold here. This file adds what is
new for a game project. Where the two disagree, this file wins.

## What we are drawing

OpenIDEA already has a Software Factory: a Lead and a team of agents that build a product while the
owner directs. A review of the first game idea found that a game was treated as ordinary software
with play tests added. A game needs more: a look, a world, models, movement, sound, story, people
who play it, and a release. This round draws that.

Owner's decisions, 24 December. They are fixed.

1. **The owner is the creative director of a full production.** They decide and review; the team makes.
   Every screen answers "what do I decide here, and on what evidence?"
2. **Nothing leaves the app.** Modelling, painting, level editing, music, sound, story and release all
   happen inside OpenIDEA. No "Open in ..." that leaves the window, no "export and upload elsewhere".
3. **Adopt, do not rebuild.** Each job is done by an established open-source tool, shown inside the app
   and named plainly (table below). We draw the tool in place, with the app around it.
4. **Licences are recorded, never a filter.** The owner is the only user and nothing is sold. Show the
   licence as a fact on an asset or tool. Never draw a licence warning or a blocked state.
5. **A game project has six tabs: Game, Work, Plan, Design, World, Assets.** Exactly these, in this order.
   Sound is a section of Assets. Story and storyboards are sections of Design. Playtests are a section
   of Game. Release is a section of Plan. No seventh tab, no stage rail (see "What goes").
6. **This Mac is the machine**: Apple silicon, 24 GB memory. What does not fit says so and offers the
   owner's other machine `atlas` (Linux, NVIDIA 24 GB), which is still inside the app.

## What goes, what stays

- The **stage rail is gone** for game projects (Idea → Brief → Prototype → ... → After launch). Crafts
  work at the same time and one stage hid that. Its place is taken by **Readiness** in Plan: every part
  of the game against every craft.
- The **board stays home**. Work is the first tab. The board of a game carries the newest playable
  build at the top, so playing is one click from home.
- **One voice stays**: the Lead speaks to the owner. Specialists are seen working, they do not ask.
- The right stripe stays: Lead, Task, Team, Comments.
- A check that did not run is **never** shown as passed. Three words only: Passed, Failed, Did not run.

## The tabs and their sections

`kit.tabs(on)` draws the six tabs. `kit.sections(tab, on, tools="")` draws the section row under them.
Always use both; never hand-draw either. Section lists are fixed:

| Tab | Sections (first is where the tab opens) | Screens |
| --- | --- | --- |
| Work | (none: the board) | Main, Request, ArtTask, Team, Ownership, Landing, Affected |
| Plan | Readiness, Brief, Slice, Release | PlanReadiness, PlanBrief, PlanSlice, PlanRelease, PlanLive |
| Design | Direction, Boards, Story, Storyboards, Interface | DesignBible, DesignLooks, DesignBoard, DesignStory, DesignStoryboard, DesignHud |
| Game | Play, Feel, Playtests, Experiments | Game, GameCompare, GameTimeline, GameFeel, GamePlaytests, GamePeople, GameDecision, GameExperiments |
| World | Map, Levels, Routes | World, WorldEditor, WorldAgent, WorldGreybox, WorldLight, WorldRoutes |
| Assets | All, Models, Characters, 2D, Sound, Library, Generate | Assets, AssetBoat, AssetBlender, AssetKeeper, Asset2D, Sound, SoundBell, SoundMusic, SoundMix, SoundClip, AssetLibrary, AssetGenerate |

Settings pages (the `settings()` part): SetEngine, SetTools, SetLibraries, SetGenerators. New project: NewGame.
States: MainDark, AssetBoatDark, AssetsSmall, ToolMissing, ToolCrashed, TooBig, ImportFailed, EmptyGame, OtherPlatform.

Link freely between screens with these names (`Name.dc.html`). A link to a name not in this list fails the build.

## The sample game: Lantern Tide (continuity bible)

Use these facts exactly. Do not invent other islands, characters, numbers or file names when one here fits.

- **Pitch.** A keeper walks from island to island at dusk, carrying the one flame that can relight the
  lighthouses. The sandbars between them are only dry at low tide. **The one rule: water puts the lantern out.**
- **Pillars.** Quiet tension. Read the water. One flame.
- **Scope.** Three islands, about 25 minutes. Out of scope: combat, inventory, multiplayer, a fourth island.
- **Made with.** Godot 4.8 .NET, C#. Project folder `lantern-tide`. Runs on this Mac.
- **Islands.**
  - **Home Rock** — the finished island (the slice). Accepted 18 December. Lighthouse with an interior, the rowing boat.
  - **The Narrows** — finished look, in playtest. Long sandbar with four posts; the second half floods first.
  - **Gull Steps** — rough (grey boxes), playable end to end. Four small islands that rise like stairs to a lighthouse.
- **The Keeper.** Yellow coat, carries the lantern in the right hand. 1.7 m tall, capsule 0.4 m wide.
  Movement chosen: **Steady walk** (walk 2.4 m/s, no run, turns in 0.25 s). The other two that were tried: Light step, Heavy boots.
- **Look.** Chosen: **Last light** (warm low sun, long shadows, soft fog). Not chosen: Blue hour, Morning fog.
- **Tide.** One cycle is 90 s. The Narrows bar is dry for 38 s; crossing at walk speed takes 31 s.
- **Rowing boat.** `boat.blend` → `boat.glb`. Revision 3. 4,820 of 6,000 triangles, 2 textures of 1024, 3 materials,
  collision approved. Used on Home Rock and Gull Steps. Made here by the 3D artist.
- **Sound.** `tide_rising.ogg` (gets closer as the bar floods). Music "Dusk walk" in three layers: calm, rising, danger.
  New: `bell_warning.wav`.
- **Opening.** 40 seconds, 8 storyboard frames: the keeper lights the lantern on Home Rock and steps out; the last
  frame is the first frame of play.
- **The story of this round (use it as the thread).**
  1. Playtest of The Narrows. Agents playing as players: 24 runs, 15 reached the lighthouse, 9 drowned on the second half.
     People who had never seen the game: 5 played, 3 finished without help, 1 gave up, 1 needed help. Most missed the tide
     warning near the second post.
  2. The Lead put a decision to the owner with three experiments, each playable: **A. Add a warning bell**,
     **B. 10 more seconds dry**, **C. Leave it**. The owner chose A: B removed the tension.
  3. That became request **#31 A warning bell before the bar floods**, one request across crafts:
     #32 Bell sound (Sound designer) · #33 Bell post on the second post (Level designer, 3D artist) ·
     #34 Ring 10 s before the bar floods (Builder) · #35 A hint the first time it rings (Designer) ·
     #36 Play it again: 24 runs and 5 people (Tester).
  4. After: 21 of 24 runs reached the lighthouse. People: 4 of 5 without help. Tension kept: the average margin
     at the far side is still under 5 s.
  5. One thing went wrong on the way and is shown honestly: at landing of #34, 3 play tests passed and 1 did not
     run (no picture could be taken on the build machine). It is listed as "Did not run", and the task waits.
- **Team on today.** Lead (L), Game designer (GD), Level designer (LV), 3D artist (AR), Sound designer (SO),
  Builder (B1), Tester (T1), Designer (D). Available but off: Animator (AN), Writer (WR), Composer (CO),
  Release engineer (RE). Keys in `kit.PEOPLE`.
- **Money and time today.** $38 of $120 this week. Factory line: "Factory running · 4 making · 1 testing · 1 needs you".
- **Status bar** always carries "Sample project · design idea, not built".

## Pictures

There are ten real pictures of the game. Use `kit.pic(key, alt, style="")`; it returns an `<img>`.
Never write an image address yourself. Use `object-fit:cover` and `object-position` to frame a detail.

| key | What it shows |
| --- | --- |
| `narrows` | The keeper in a yellow coat crosses a sandbar between two islands at dusk |
| `home` | Home Rock at sunset: green hill, red and white lighthouse, orange rowing boat |
| `night` | Home Rock at night: blue island, glowing lighthouse, bright lantern |
| `gull` | Gull Steps: four islands rise like stairs to a lighthouse |
| `gullfar` | Gull Steps again, with no shadows on the far islands |
| `grey` | Grey-box prototype: a blue capsule crosses a narrow bar between two grey blocks, water below |
| `greyhigh` | The same grey box with the water almost level with the bar |
| `deeplit` | The keeper stands in deep water and the lantern still glows (a bug) |
| `deepout` | The keeper stands in the same water and the lantern is out (fixed) |
| `playtest` | A playtest view of The Narrows |

For things with no picture, draw with the kit: `kit.lt_map()` (the world from above), `kit.wave()` (a sound),
`kit.frame3d()` (a 3D view with its grid and gizmo around a picture), `kit.sketch(key)` (a picture turned into a
storyboard pencil frame), `kit.look(key, name)` (a picture graded as one of the three looks). Colours of the
game world come from the `--g-*` tokens. Never write a colour literal; the build refuses it.
Do not draw people's faces, and do not try to paint new game art with boxes: a wrong picture is worse than a plain one.

## How an adopted tool is drawn

Use `kit.tool(name, file, body, *, who="you", waits="", state="", tools="", dark=True, h=None)`. It draws the tool's own strip (name, version,
the open file, who is editing) and the tool's surface in `body`. Rules:

- The strip names the real tool and version from the table. Never "3D editor" when it is Blender.
- **One writer at a time.** `who="you", waits="AR"`: "You are editing · the 3D artist waits". `who="AR"`: "3D artist is editing ·
  Take Over". Never both.
- Draw the tool's surface simply and honestly: its panes, its main view, a few of its real controls. Do not copy
  its artwork or logo. A dark tool (Blender, Godot, Krita) stays dark inside a light app.
- Saving in the tool is saving in the project. After a save the app shows the chain **Saved → Exported → Checked →
  Imported → In the game**, each step with Passed, Failed or Did not run (`kit.chain()`).

| Job | Tool | How it is shown |
| --- | --- | --- |
| Levels, scenes, world | Godot editor 4.8 .NET | the program in the tab |
| Models, rigs, animation | Blender 5.3 | the program in the tab; agents work through its bridge |
| Quick low-poly models | Blockbench 5.2 | in the tab |
| Materials | Material Maker 1.8 | in the tab |
| Painting and textures | Krita 6.0 | the program in the tab |
| Pixel art, icons, sprites | Pixelorama 1.2 | in the tab |
| Vector art | SVG-Edit 7.5 | in the tab |
| Reference boards | Excalidraw 0.18 | in the tab |
| Storyboards | Storyboard Viewer | in the tab |
| Story and dialogue | Dialogue Manager 4.3 | graph in the tab, lines saved as its files |
| Music | Signal 0.5 | in the tab |
| Cutting and cleaning sound | AudioMass | in the tab |
| Effects from scratch | jsfxr | in the tab |
| Temporary voices | Kokoro | no surface: a field and a Play button |
| Pictures and textures from words | FLUX.2 klein (5 GB, fits this Mac) | Generate section |
| Rough model from a picture | TripoSR (fits this Mac); TripoSG, TRELLIS.2 (need `atlas`) | Generate section |
| Music from words | ACE-Step 1.5 (10 GB, fits this Mac alone) | Generate section |
| Effects from words | MOSS-SoundEffect 2 (11 GB) | Generate section |
| Free libraries, one search | Kenney, Quaternius, KayKit, Poly Haven, Poly Pizza, ambientCG, OpenGameArt, Freesound, Sonniss | Library section |
| Movement | Quaternius Universal Animation Library, KayKit Adventurers, Rokoko free clips, Mixamo (sign in), MediaPipe (movement from a video) | Characters section |
| Addons, pinned | ggg 0.6 with `ggg.lock` | Settings › Game studio |
| Addons in Lantern Tide | Maaack Game Template 1.8, Phantom Camera, G.U.I.D.E 0.15, Dialogue Manager 4.3, Sky3D 2.1, Bounded Buoyancy 2.8, Sound Manager, LimboConsole, Debug Draw 3D, gdUnit4 | Settings › Game studio |
| Model pipeline, no surface | glTF-Transform 4.5, meshoptimizer 1.3, glTF-Validator | the chain after a save |
| Loudness | ebur128 | numbers in Sound |
| Experiments | Optuna 5.1 | Game › Experiments |
| Crash and player reports | GlitchTip 7 | Plan › Release, after launch |
| Release | Godot export, rcodesign 0.29, Jsign 7.7, butler 15 | Plan › Release |

## What every screen must show, wherever it applies

- **What am I looking at, and is it current?** An asset view names its revision and whether the game has it:
  "Revision 3 · in the game" or "Revision 3 · the game still has revision 2".
- **Three kinds of playtest evidence, never mixed.** *Agent with engine access* (can see inside: proves a thing is
  possible), *Agent playing as a player* (only sees, hears and presses: hints at what is findable), *People* (the only
  proof of understanding and enjoyment). Twenty agent runs are never shown as twenty people.
- **Sound is part of the evidence.** A clip of a run has a sound track. A claim about hearing has a measured number.
- **A change names what else it touches.** The Keeper's size, the tide length, the look: each has things that depend
  on it, and a change lists them as "Needs another look".
- **One request, many crafts.** The owner says one thing once; the board shows it as one request with a task per craft.
- **Proof fits the craft.** Code: tests and play tests. A model: turntable, budget, collision, in the game. A level:
  walk time, tide window, a recorded walk. A sound: loudness, heard at the place it matters.
- **Row and card actions are icon buttons with a tooltip** (`kit.ib`), never words. Words are for the one main
  button of a decision.
- **Plain words.** Rough, not "greybox" (except once, explained). Finished, not "final-quality". Look, not "art direction".
  Movement, not "locomotion". Did not run, not "skipped". No "pipeline", "asset pipeline" or "workflow" on a screen.

## How to work

- One module each: `s_<name>.py`, listed in your task. Do not edit `kit.py`, `build.py` or either brief. If the kit
  lacks a part you need twice, write it in your own module; tell me in your report so it can move to the kit.
- Module CSS goes in `EXTRA_CSS` in your module, with class names that start with your module's two-letter prefix.
- `ref/` holds last round's modules: read one or two for how screens are composed. They are not built.
- Build only yours: `python3 build.py --module s_<name> shots`. It must print `0 problems`.
- **Look at every picture you made** (`shots/<Name>.png`) with the Read tool, at full size. Fix what you see: clipped
  text, an empty half, two things fighting for attention, a list that ends in a hole, anything that looks like a
  wireframe. Then look again. A screen you have not looked at is not done.
- 1440 × 900 unless your task says otherwise. Nothing scrolls out of sight that matters.
- Report in under 250 words: screens made, what you chose and why, what you could not do, any kit part you wanted.

## Kit parts added for this round

See them all in `shots/KitParts.png`; `s_work.py` (`shots/Main.png`) is the standard for a finished screen. The project is
Lantern Tide unless you call `use()`; its status line (`factory`, `res`) is filled in by `app()`.

- `tabs(on, files=())`: the six tabs. `on`: game, work, plan, design, world, assets, or a file name from `files`.
- `sections(tab, on, tools="")`: the views of one tab. `on`: the section's lower-case word ("readiness", "2d"). A wrong word stops the build.
- `pic(key, alt=None, style="", cls="")`: fills the width it gets; give a height in `style`.
- `sketch(key, alt=None, n=None, note="", style="")`: a 16:9 pencil frame with its number and note. `style` (a width, `object-position`) goes on the figure.
- `look(key, name, alt=None, style="")`: `name` is "last", "blue" or "fog". Give a height in `style`.
- `lt_map(w=640, h=400, *, tide=.3, focus=None, routes=False, heat=(), pins=(), labels=True, extra="")`: `focus`: "narrows", "home", "gull".
  `tide`: .3 all dry, .6 second half of The Narrows gone, 1 all gone. `routes`: True, or your own list of time marks. `heat`: (x%, y%, count).
  `pins`: (x%, y%, label) or (x%, y%, label, "left"). `extra`: SVG in pixels of w by h. Draw it at the size it is shown; do not scale it with CSS.
- `wave(w=320, h=48, seed=1, marks=(), played=None)`: seed 1, 4, 7 a struck bell; 2, 5, 8 a swell (the tide); 3, 6, 9 a short effect. `marks` add 16 px of height.
- `frame3d(inner, *, stats="", tools="", grid=True, gizmo=True, h=None)`: without `h` it fills its parent, which must be a flex column or have a height.
- `tool(name, file, body, *, who="you", waits="", state="", tools="", dark=True, h=None)`: `waits`: a people key or words. Give the strip 600 px or more.
  Inside `body` the normal tokens (`var(--fg)`, `var(--el)`) already have the tool's own dark or light values.
- `chain([(label, state, note), ...])`: state is pass, fail, none, run or wait; the note may be left out.
- `verdict(state, text=None)`: pass, fail, none. `text` only to add to the word ("Passed, 3 of 3").
- `ib(..., href=None)`: an icon button that is a link.
- `S(..., draft=False)`: a draft is built, checked and shot, but not put on the canvas.
- People: GD, LV, AR, SO, AN, WR, CO, RE. Colours: `--g-sea --g-deep --g-sand --g-wet --g-grass --g-rock --g-light --g-flame --g-fog --g-route --g-heat`.
- Icons: map cube music speaker bone brush layers grid sun moon download sliders walk compare waveform wand library key minus image mic turn (and, from before, film eye bell flag link pin cpu).
- The local copies of `greyhigh` and `deepout` in `pics/` are stand-ins made from `grey` and `deeplit`; the published pictures may frame the scene differently.
- The times 9 and 17 min on the whole route, and the seconds at the posts, are the kit's own sample values. 25 min and 31 s are from this brief.
- `state(word, words=True)`: Stand-in, Rough, Finished or Accepted as four small steps and the word. `words=False`: the steps alone, the word as tooltip.
- `lines(rows, w=None, gap=5)`: lines that begin with a chip or mark, `(mark, words)` or `(mark, words, right)`. The words start at the same x on every line.
  Give lists that stand side by side in different cards the same `w` (pixels), and they agree with each other.
- `results(rows, w=None)`: the same for results: `(state, words)`, `(state, words, "Passed, 41")` or with a fourth part at the right. `w=84` fits every plain chip, `w=96` also "Passed, 41".
- `icon_lines(rows, w=None)`: the same for icons: `(icon, words)`, `(icon, words, "var(--ok)")` or with a fourth part at the right.
- `marks(items, words=False, reasons="beside", label="Where it runs")`: a row of small icons that answer yes, no or not yet:
  `marks([("macos", "macOS", "yes"), ("web", "The web", "no", "C# games cannot be built for the web"), ("handheld", "Handheld", "not yet")])`.
  The state and the reason are in the tooltip and the accessible name; `reasons` also writes the reason "beside" or "below" the icons, or not ("").
- Platform and device icons: macos windows linux web handheld tv monitor laptop keyboard mouse controller (`web` is `globe`, `controller` is `pad`, `phone` was there).
- A small avatar or number beside words goes in `lines()` too: `lines([(av("L"), "Lead keeps the five tasks")])`. The mark then sits on the middle of the first line.

### Rows and pages of the canvas

`ROWS` in `build.py` is a list of `(row id, page id, title)`, `PAGES` a list of `(page id, name)`. A screen names its row in `S(...)`, the row names its page, and every page
is laid out from 0,0. A new page: one line in `PAGES`, and its id in its rows. `LAUNCH` is the page the canvas opens on (the first page while that one has no screen).

### The alignment checker

```
python3 build.py align                      every screen (a few minutes)
python3 build.py align --module s_work      one module
python3 build.py align Landing Main         only these; -v also lists what was silenced, and why
```

It measures the built pages in headless Chrome and changes nothing. Each finding has its kind, where it is, the first words and the numbers (pixels on the screen):

- `ragged`: lines of one kind in a stack whose n-th part starts at a different x on each line. Use `results()`, `icon_lines()`, `lines()`, or a grid with fixed columns.
- `near`: edges 1 to 3 px apart that look meant to be one line. `page edge` is the same for a page that starts or ends up to 12 px away from the section row above it:
  the first section word is 20 px inside the island (x 84), so give the page 20 px as well.
- `likes`: cards or columns side by side whose heights, inner blocks or buttons are not level.
- `mark`: an icon, chip, number or avatar more than 1.5 px off the middle of the first line of its words.
- `gaps`: three or more equal siblings with unequal space between them.

If it is meant, say so on the container: `f'<div {free("a tree, its steps are meant")}>'` writes `data-al="free: …"`. Silenced findings are counted in the summary, with the reason under `-v`.
It does not see: overlaps, text that is cut, whether space is well shared, colour, anything inside pictures, maps, waves and icons, or text inside one paragraph. Look at the picture too.

### A window with every panel closed

`app(main, right_on=None, needs=1)` without `right`: the main island takes the whole width, and the Lead's rail button carries `needs`, the number of things that wait for the owner.
`needs=0` shows no count. There is no other mode; the tabs stay the same six.

### Playing a flow by clicking

A plain link is all the canvas needs: `<a href="GamePaused.dc.html">`, or the `href=` of `btn()` and `ib()`. In Play it opens that screen in place; while the canvas is being edited it does nothing.

- `<canvas address>#play-Game` opens the canvas playing, from `Game` on (`#artboard-Game` only shows the screen). The name is the file name without `.dc.html`.
- The link itself is the button. Never put a link in a button or a button in a link: the inner one swallows the click (the build refuses it).
- To make a place in a picture clickable, lay a link over it: `<a href="GamePointed.dc.html" aria-label="Bell post" title="Bell post" style="position:absolute;left:…;top:…;width:…;height:…"></a>`.
- Each screen starts afresh. What was typed or opened on one is not known on the next, so draw it there.
- Press and hold (before and after) can be CSS alone, with `:active` on a link or button. A `<button>` without a link does nothing in Play.

### The word counter

```
python3 build.py words                      every screen, most words first, with the median
python3 build.py words --module s_loop      one module
python3 build.py words Game GamePack -v     only these; -v lists the words that were counted
```

It counts the text that is really drawn, outside the app's own frame (title bar, tab row, rails, status bar). Left out: tooltips, accessible names, avatar initials, paths, file names and
revisions in code style, and whatever lies under a dialog. Numbers are counted apart. `filled` is the number of filled buttons, `panel` the words in the right panel, already part of `words`.
The section row counts: it is 3 to 7 words on its own.
