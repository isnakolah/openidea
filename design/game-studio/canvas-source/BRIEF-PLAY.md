# Play, point, say: the round after the Simple page

Read `BRIEF-GAME.md` first for the game (Lantern Tide), the facts and the kit. This file replaces `ref/BRIEF-SIMPLE.md`.

## What the owner said, in order (24 Dec)

1. Of the 58 screens: "overwhelming … more visual, like a way I can simply understand what is happening". "I am not very savvy in game dev but I would want to learn from an overarching view."
2. Of the Simple page (six picture-only screens on their own page): "basically unusable", "too plain".
3. "I like the simple idea, just cut it across the other ones, not too much wording."
4. "Incorporate parts of the simple into our detail so that I can just play the game, pause and click something for the agent to fix or I have an opinion on. Simple enough when needed and complex when needed, so from that we can link these other pages."
5. "Every part of the detail is interactable with AI: I can click and ask questions, or click and do things."
6. "Have native things, like we integrate our UIs, so that we don't have to manually interact with these controls. I just want to view what is going on and chat with the agent to do this and this."
7. "We are building for Claude, so optimise these flows for Opus 5.6. It should have everything it needs."
8. "It is not limited to what I have just said. You are the steward: find the best thing, explore ideas, challenge things."

## What went wrong twice

- The 58 screens are a back office. He has to read them and operate them.
- The Simple page was six posters. Nothing could be done on them, and they stood apart from the real screens.

So the answer is not a layer and not a page. It is one way of working that runs through every real screen.

## The idea: he directs, the team's hands do the work

Five rules. Each can be checked on a screen.

1. **The thing itself is in front.** The running game, the model, the picture, the sound: not a description of it. Where a screen is about a thing, the thing takes most of the room.
2. **Anything he can see, he can hand to Claude.** Point at it and it is in the conversation, with everything Claude needs to know about it. He asks about it or says what he wants. This holds for a rock in the game, a card on the board, a cell, a check, a number, a word he does not know.
3. **He watches and says; the agents work the tools.** Blender, Krita, the Godot editor and the sound tools run behind. He sees what they are making in a view drawn in our own style, with no tool chrome. "Take the Controls" opens the tool itself when he wants his own hands.
4. **Few words. He asks for the rest.** A caption that only explains is cut, because rule 2 gives the explanation on demand. Marks, pictures and icons with tooltips before sentences.
5. **Depth is where the thing is.** No "simple mode". Every thing opens its own page, and those pages are the screens we already have. Simple when he only looks, complete when he goes in.

Kept from before, because he asked to keep the important things: Play; what waits for him (three at most); how far each place is (the four-step mark); who is doing what now; the truth about checks (did not run is never shown as passed); cost as one number in the status bar; undo.

## The conversation

One conversation with the Lead, in the place the app already has it: the Lead panel on the right. Closed, it is one line under the stage. Open, it is the thread. Use the kit's existing chat parts; add only these:

- **Chip**: a pointed thing in the composer, with its small picture and name. Opening it shows what Claude gets (see `GamePack`).
- **Three suggestions**, written for this thing now: one decision, one change, one question. Never generic.
- **The reading**: before work starts the Lead says in one line how it read him: a change, a question, or a note for later, who takes it, and about how long and how much. A small change is done at once and can be undone; a large one waits for a yes. An opinion said in passing must never start costly work unseen.
- **Live tile**: a small moving picture of the work in progress with one line of what the agent is doing now.
- **One knob**: when a number is what is being talked about, the Lead brings that one control into the conversation, with what it does to the game. Never a panel of knobs.
- **Before and after on the thing itself**: press and hold to see it as it was.

## Pointing

- Hover: a thin outline and a name tag.
- Click: the thing is ringed and a small card sits beside it: name, four-step mark, one line of news ("New today, 3D artist"), the three suggestions, a one-line "Say what you think" with a microphone, and a row of icon links to its pages (its asset, its place in the world, its sound, its task).
- Things with news carry a small dot: amber waits for him, blue changed since he last looked.
- The same outline, ring and chip work on any element of any screen. Draw them so they can be lifted into the kit.

## The stage (rule 3)

A view of work in progress in our own style: the thing large on a quiet ground; the agent's face and one line of what it is doing now; a strip of the steps so far as small pictures, with an eye mark on those the agent rendered and looked at itself; what it is working from (his words, the reference colour); "Say Something" (he can speak while it works, and it takes that in), "Take the Controls" (opens the tool), and back to the game. No toolbars, no property panels.

## Wave 1: the loop, first row on the canvas

Module `s_loop.py`, row `loop`, class prefix `lp`. Seven screens that play as one flow by clicking: on each, the one thing he would click next links to the next screen.

| Screen | He sees | He clicks next |
|---|---|---|
| `Game` | The Narrows running, tide coming in. One line from the Lead. Faces of who is working, small. One amber pin on the bell post. | Pause |
| `GamePaused` | The frame held. The cursor on the bell post: outline and name. The last 30 seconds as a strip he can drag back through. | The bell post |
| `GamePointed` | The bell post ringed, its card beside it. | The chip, or Send |
| `GamePack` | The chip open: what Claude gets. | Send |
| `GameSaid` | "Warmer, closer to the lantern." The Lead's reading in one line. A live tile. The post in the game carries the artist's face. | Watch |
| `GameWatch` | The stage: the bell, the 3D artist at work. | Back to the game |
| `GameKeep` | The game again with the warmer bell. Press and hold for before. What was checked, as marks. | Keep It (back to `Game`) |

`Game` exists in `s_game.py` today: take it out of there (leave that module's other screens building) and make the new one here. Reuse what worked in `ref/s_simple.py` (full picture, ring joined to its bubble, faces on the picture, the bottom line) and `s_game.py` (the game view, pins).

### `GamePack`: what Claude gets (rule 2, and "everything it needs")

When he points, this goes with his words. Show it as a small open card with pictures and icons, not a list of paths:

- **The picture**: this frame, his click marked on it.
- **The moment**: the place, the tide's second, where the Keeper stands; the last 30 seconds can be played again exactly.
- **The thing**: its model and revision, its script, its sound.
- **What is known**: the look book colour it should match, the request it belongs to, its last two changes.
- **Who can act**: the crafts that can change it and the tool each drives.
- **After**: the checks that will run, and that the agent will take a picture and look at it before it says done.

At most 45 words. Real names from the game's facts; nothing invented that contradicts another screen.

## Limits for the loop screens

- With the conversation closed: at most 45 words outside the app's own frame, at most 3 numbers. Open: at most 90 words.
- Exactly one filled button. At most three things waiting for him.
- No tables. No tool chrome. Icons with tooltips, never emoji.
- The game picture is sharp and looks like the game. Do not soften it.
- `python3 build.py --module s_loop shots` ends with 0 problems; `python3 build.py align --module s_loop` finds nothing.

## Wave 2: every other area, in the same way

The owner said "finish all" (25 Dec). The loop (`s_loop.py`, row `loop`) and "more ways to direct" (`s_game.py`, row `direct`) are drawn: look at their pictures in `shots/` before you draw anything (`Game`, `GamePaused`, `GamePointed`, `GamePack`, `GameSaid`, `GameWatch`, `GameKeep`, `GameNotes`, `GameFeel`, `GameCompare`, `GameXray`, `GameCatchUp`, `GameGoal`). Your area must feel like the same product.

### Rules for every screen

1. **Use the loop's parts, do not redraw them.** `s_loop.py` lists its shared parts at the top: the game picture, the hover outline and ring, the thing card with its three suggestions, the chip, the moment card (one card per thing he said: picture, his words, the Lead's reading, progress, proof, Keep and Undo), the live tile, the bottom line with "Say something". Import them (`from s_loop import ...`). Do not edit `s_loop.py`, `s_game.py`, `kit.py` or `build.py`. Parts of the rejected Simple page that are still good (the map with faces and pins, the rough island in grey blocks, the five steps, the seven parts) are in `ref/s_simple.py`: copy what you need into your module.
2. **The thing in front.** On a screen about a thing, the thing (picture, model, level, wave, board) takes at least half of the main area.
3. **Word budgets**, counted by `python3 build.py words --module s_x` (outside the app's own frame):
   - a thing or a stage: 90 words, 12 numbers;
   - a wall, list or board: 150 words, 30 numbers;
   - a decision: 140 words;
   - a document (the brief, the bible, the story): 180 words;
   - setup: 150 words;
   - a tool with its controls taken: 40 words around the tool; the tool's own chrome is not ours to cut.
   The cut is real: today's median is 233 words. What goes: captions that explain, repeated labels, sentences that an icon with a tooltip can carry, numbers nobody decides on. What stays: his own words, names, the Lead's one line, the truth about checks.
4. **Pointing on every element.** Everything can be hovered and clicked as in the loop. Draw it once per area: on one screen, one typical element of your area is pointed at, with its card and three suggestions written for that element (one decision, one change, one question a newcomer would ask). Not on every screen.
5. **The conversation** is closed by default: the loop's bottom line with "Say something". Open it only where the exchange is the point.
6. **Agents work the tools.** A screen that shows a tool for him to operate becomes a stage: the thing large in our own style, who is at work and one line of what they are doing, the steps so far as small pictures, "Take the Controls". Keep at most one screen per tool with its controls taken, as the place that button leads to.
7. **Never lost:** what waits for him (three at most), the four-step mark, who is doing what, did-not-run never shown as passed, cost as one number in the status bar, undo.
8. **A screen exists only if he looks at it or decides on it.** What only agents need becomes a mark, a line on a card, or goes. The lists below name screens to retire or merge: do it, or argue in your report why not. When you retire a screen, remove it from your SCREENS and tell me which screen its inbound links should go to; someone else repoints links in other modules.
9. Facts from `BRIEF-GAME.md` and the other screens only. Estimates say "about". Icons with tooltips, never emoji. One filled button a screen.
10. Finish with `python3 build.py --module s_x shots` at 0 problems, `python3 build.py align --module s_x` at nothing, and the word counts within budget. Look at every screen at full and half size. Report: a table of screen, kind, words, numbers, filled button; what you retired or merged; what you changed against this brief and why; what you are least sure of.

The owner asked us to explore and to challenge. Where this brief is timid or wrong for your area, do the better thing and say why.

### Work (`s_work.py`)

- `Main`: the board. Its cards are the same moment cards as in the Lead panel (picture of what changes, his words or the Lead's title, who, the mark), so there is nothing new to learn. Fewer columns if fewer serve him: what is being worked on, what waits for him, what is kept.
- `Request`: one request across crafts, as the row of small windows showing what each craft is making for it.
- `ArtTask`: the stage for one task (the bell post), not a form.
- `Team`: each role in four plain columns: sees, does, knows, checks, with its gaps shown honestly (see "For Opus 5.6" below), its model and effort as one plain word, and its window of what it is making now.
- `Landing`: the honest landing as a decision: three choices as pictures of what each one means. It has 432 words today.
- Retire `Ownership` (a mark on the thing and a line on `Team` say who holds it; `GameHands` shows the agent waiting when he takes the controls) and `Affected` (what a change touches is part of the Lead's reading and a row of small pictures on `Request`).

### Plan (`s_plan.py`)

- `PlanReadiness` becomes the front of Plan: the map of the game with each place's mark, the five steps with "you are here", the seven parts as one strip, and the next decision. The grid of places by craft is what pointing at a place opens.
- `PlanBrief`: one page: the game in one line, its pillars as pictures, where it runs as icons, what it is not. Every line can be pointed at ("Why this?").
- `PlanSlice`: what "finished" means for one place, as pictures to tick.
- Merge `PlanLive` into `PlanRelease`: out to players as five steps in pictures, and the live numbers as one small strip.

### Design (`s_design.py`)

- `DesignBible` is the one source every agent reads: the look as swatches, the sizes shown against the Keeper, the rules ("one flame"), the budgets. Each line shows which crafts read it. Pointing at a rule and changing it makes the Lead say what it touches.
- `DesignLooks`, `DesignBoard`: stages. He points at a swatch or a picture and says it. His own hands: painting over a game picture ("Paint how it should feel; the team builds toward this picture") is where "Take the Controls" leads on `DesignBoard`.
- `DesignStory`, `DesignStoryboard`, `DesignHud`: cut the words; frames and interface parts can be pointed at; the interface is shown on the game, not beside it.
- The owner once commented "so in design there's nothing I can do": after this round that must be visibly untrue on every Design screen.

### Game: playtests and evidence (`s_play.py`)

- `GamePlaytests`: evidence as pictures and short clips first; the loop's designer is drawing `GameRuns` (the runs as figures in the paused game) as the front, so yours is the depth behind it.
- `GamePeople`: people who had never seen the game, as clips at the moment each got stuck.
- `GameDecision`: a decision card with its evidence as pictures.
- `GameExperiments`: an experiment is the one knob (`GameFeel`) tried at several values by agents while he is away: show it as that knob with results at each stop.

### World (`s_world.py`)

- `World` becomes the map: the places, the faces where agents are working, amber pins where something waits, each place opening the game there.
- `WorldAgent` becomes the default stage of a level: the level designer at work, in our own view; he points at a spot ("a rock here"). `WorldEditor` is where "Take the Controls" leads (the Godot editor).
- `WorldGreybox`, `WorldLight`, `WorldRoutes`: the same place seen differently. Give them one shell with the ways of seeing as a row of toggles (looks, blocks, light, routes, how it works), so they read as one stage, not three tools.

### Assets (`s_assets.py`)

- `Assets`: a wall of pictures with marks and dots; the table is a toggle.
- `AssetBoat`: the thing's page: the boat large, its revisions as a strip, where it is used as pictures, who is on it; he points at a part ("the oar is too long").
- `AssetKeeper`: the Keeper moving, its animations as a strip; walk speed links to the one knob.
- `AssetBlender` and `Asset2D` stay as the two tools with controls taken.
- `AssetLibrary`, `AssetGenerate`: getting a new thing by asking for it ("a mossy rock like the ones on Home Rock") and choosing among pictures.

### Sound (`s_sound.py`)

- Agents cannot hear: their runs are muted. Say so plainly where it matters, and make his ears the instrument: large play buttons, waves as pictures, versions to hear in the game at the moment (as `GameCompare` does for the bell's look).
- `Sound`: a wall of waves. `SoundBell`: the bell's page with versions to hear. `SoundMusic`: a stage. `SoundMix`: one knob brought by the Lead ("the bell is lost under the waves"), not a mixing desk. `SoundClip`: the editor with controls taken.

### Setting up (`s_setup.py`)

- `NewGame`: a game starts by saying it: one line, then three directions as pictures to choose from. Not a form.
- `SetEngine`, `SetTools`, `SetGenerators`: the engines behind the stages. Each as a tile: connected or missing, and what the agents can see and do through it. Merge where two screens say the same kind of thing.
- `SetLibraries`: pictures first.

### States (`s_states.py`), after the areas are done

- Redo the dark, small-window and failure screens on the new screens, and add: `Game` in dark; pointing in a small window; an agent that failed twice and stopped to ask; a stage whose engine is missing.

## For Opus 5.6: what it needs, what it has today, what the designs add

From a reading of the model's documentation and of the app's code (24 Dec; code was read, nothing was run).

How this model works best:
- Give it the whole task at once with everything attached; it then works for a long time on its own. One clear ask beats many small steps with gates.
- It sees pictures up to about 2,500 px on the long side, and it can answer with exact points and boxes in pixels. So it can take his click, and it can mark its own answer on a picture ("here").
- It notes what it is doing between steps. That is the one line on the live tile and the stage.
- It can be told a budget and paces itself to it. The budget is something it knows about, not a wall.
- It can be spoken to while it works.
- It keeps notes in files from one session to the next.

What an agent in the app has today: it sees the current frame of the running game and can move a free camera; it runs the game out of sight, presses inputs, inspects it, and runs play tests with a fixed seed that compare pictures; it reads the goal, the task, the checks, the agreed rules and the design book; it gets lessons from earlier tasks.

What is missing, and the design's answer:

| Missing today | In the designs |
|---|---|
| A clip reaches it as data, not as pictures | The pack sends the last seconds as a row of frames with their times. The same row is his rewind strip: he and Claude look at the same thing. |
| No picture of a model or painting it is working on | The stage: each step is a render the agent took and looked at (the eye mark). |
| No hands for 3D, 2D or sound | The engines behind the stages, driven by script, Blender first. The setup pages show which are connected. |
| No bible of the game that agents read (look, sizes, rules, budgets) | Design's bible is the one source. The pack carries the part that applies ("what is known"). |
| It cannot hear (agents' runs are muted) and cannot judge feel | Sound is shown to it as a picture. Feel stays with him: notes while playing, one knob, kept moments. Say so plainly on the screen where it matters: Claude cannot hear this, he can. |
| His words wait in line behind the running turn | "Say Something" reaches the agent at its next step, and the tile shows that it was heard. |
| No budget is handed to the model | The Lead's reading gives time and cost as "about". Something large gets a budget he sets. |

For the Team and setup pages in Wave 2: each role in four plain columns (sees, does, knows, checks) with its gaps shown, and its model and effort as one plain word. Today: Lead Opus 5.6 at high, Builders Opus 5.6 at low, Tester Sonnet 5.6; the documentation says to start at medium and test.

## From how others do it (read 24 Dec; products were read about, not tried)

Worth taking:
- **The moment, not the chat, is the unit.** One card per thing he said: the frame or short clip, the thing pointed at, his words, the agents' progress, the proof, Keep and Undo. The Lead panel is a short stack of these cards, newest first, not a wall of bubbles.
- **The seconds before the note come with it** (the last 10 to 30 seconds, the frame, the game's state), so the agent can stand in the same moment and nobody has to ask "where was that?".
- **The finished change reopens at his moment.** He flips between old and new there, plays on from it, then keeps or undoes.
- **Proof, not "done".** A picture or a short clip of the game with the change, taken by the agent, with passed, failed or did not run.
- **Undo belongs to one note** and says what it will take back. An undo can itself be undone.
- **A plan he can change** before anything large starts.

What users of such tools complain about, and our answer:
- The agent says it fixed something that it did not, then repeats the same failing step: proof on every card; after two failed tries the agent stops and asks.
- It changes things when he only wanted to talk: the Lead's reading (a change, a question, a note for later) comes before work.
- Undo wipes out far too much: undo per note.
- It goes quiet and nobody knows if it is working: the live tile always moves or says why not.
- It runs but feels wrong: return to the same moment and offer two or three versions to feel, not one.

For Wave 2: **kept things become promises.** Each Keep stores its moment as a check. After later work the agents play those moments again and show him only what broke: "The crossing you liked has changed."
