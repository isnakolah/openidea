# Game Factory — a critical review

24 December 2026 · OpenIDEA `dogfood` at `c9fdbe349`

**Do we have the full game development workflow? No.** OpenIDEA has a capable foundation for
building, running, inspecting and iterating on Godot games. The biggest gap is creative production.
We have thought carefully about how agents deliver software changes. We have much less support for
deciding what the game should feel like, producing the art and sound, and keeping those decisions
intact as the game changes.

Consider a simple request in *Lantern Tide*. Move the warning bell closer to the crossing, make it
look older, and make sure the player notices it before the tide comes in. That one request touches
level design, modelling, materials, sound, accessibility and player behaviour. Each specialist could
finish their task and the player could still miss the warning.

**The factory needs to follow a creative decision all the way into the player's experience.**

## 1. Where we stand

This review covers the [original Lantern Tide screens](project/canvas.json), the
[Software Factory designs](../software-factory/README.md), the
[implementation plan](../software-factory/implementation-plan.md), recorded development notes and
the Rust, Godot and frontend implementation. It is a static review. No tests, builds or app sessions
were run for it. The screens contain illustrative data. The proposals below are recommendations
for discussion, with no changes to navigation or defaults implied.

The [recorded Firefly Jar run](https://github.com/isnakolah/game-factory-notes/blob/HEAD/build-status.md)
is encouraging. The factory produced a small Godot game from one request. Four tasks landed, four
playtests passed on a fresh clone, and the reported project cost was $4.62. One task came back
because of the Tester's own script. That is useful evidence for a small game. It leaves most
questions about sustained production unanswered.

The assessments below are qualitative. “Missing” means I found no dedicated workflow. A person or
agent might still accomplish parts of the work using general tools or an external application.

| Discipline | Coverage | What I found |
| --- | --- | --- |
| Idea and creative direction | Partial | General planning, goals and decisions |
| Game design | Weak | No dedicated process for mechanics, progression or the core loop |
| Concept art | Weak | Generic design and image review capabilities |
| Storyboarding | Missing | No shot sequencing or animatic workflow |
| Narrative and worldbuilding | Missing | Documents could carry the writing |
| 3D modelling | Missing | Asset import and runtime inspection exist |
| 2D art and sprites | Weak | No dedicated production pipeline |
| Rigging and animation | Missing | Some runtime animation state is available |
| Level design | Partial | Agents can construct and inspect Godot scenes |
| Gameplay programming | Strong | One of the best-developed areas |
| Game UI and HUD | Partial | The existing design book can help |
| Sound design and music | Weak | Import and playback foundations |
| Physics and interactions | Good | Meaningful engine access |
| Automated playtesting | Good | Real infrastructure, limited demonstrated scope |
| Human playtesting | Weak | Mostly planned |
| Game balancing | Weak | No dedicated experimentation workflow |
| Performance profiling | Partial | Measurements on the running machine |
| Asset management | Weak | No game-specific production tracking |
| Team coordination | Strong | Benefits substantially from Software Factory |
| Versioning and feedback | Good | Candidate trials, recordings, comparisons and pins |
| Distribution and publishing | Weak | Local debug export exists |
| Post-launch operations | Missing | Primarily conceptual |

## 2. The fundamental problem with the workflow

The [game kind](../../crates/ide-host/src/factory/game.rs#L12) defines nine stages.

```text
Idea → Plan → Prototype → First playable → Production → Playtest → Polish → Release → Live
```

That's a reasonable executive summary. Look at what sits inside **Production** alone.

```text
Production
 ├── Gameplay systems
 ├── Environment design
 │    ├── Terrain, architecture and props
 │    ├── Lighting
 │    └── Environmental storytelling
 ├── Character production
 │    ├── Concept sheets
 │    ├── Modelling and texturing
 │    ├── Rigging
 │    └── Animation
 ├── Level design
 ├── Narrative and cinematics
 ├── Visual effects
 ├── Audio
 ├── Interface design and accessibility
 ├── Progression and balance
 └── Optimisation
```

Each discipline has its own dependencies, tools, reviews and definition of completion. The game
kind supplies a runner, a playtesting mechanism, terminology and stage names. Much of the production
process is left to the general-purpose Lead, Builders, Designers and Testers to work out.

**That's too much to leave to agent improvisation.** One agent might figure it out. Another might
take an entirely different approach on the next project. A factory should retain what it learns
about producing games consistently.

### A single stage hides concurrent work

While a programmer implements combat, an animator may still be adjusting attack timing, a level
designer may be blocking out the third environment and a composer may be experimenting with the
first encounter. Playtesting should be happening throughout.

The [stage representation](../../crates/ide-factory/src/engine/view.rs#L356) derives progress from
a single stage index. I found no substantial game-specific criteria for deciding when each
discipline is ready to advance. The original [game plan](project/Main.dc.html) already shows the
need for overlap. Production waits for a decision while playtesting proceeds on accepted islands.

Keep a headline milestone, but track readiness separately for each playable section and its
dependencies. An animation can return to review while the rest of the island stays approved.

## 3. Game design — what happens after the pitch?

Imagine a person asks for a third-person survival game where they explore abandoned floating
islands, build an airship and escape a collapsing world.

Before spending heavily on production, the factory should establish who the game is for, what the
player should feel, what they do every few seconds, why they keep playing after ten minutes, and
what they are working towards after two hours. It also needs to understand controls, failure,
progression, target hardware, scope and what makes this game distinctive.

The [setup fallback](../../crates/ide-factory/src/setup.rs#L1242) asks whether the game uses a
keyboard, mouse or controller. The setup agent can ask additional questions. I found no structured
game design process ensuring that the other subjects are addressed.

I would give the team a **living game design document**. A first draft could be this short.

| Design area | Floating islands example |
| --- | --- |
| Player fantasy | Survive through ingenuity and exploration |
| Core loop | Explore → salvage → improve ship → travel |
| Main tension | Islands collapse while the player searches |
| Design pillars | Freedom, vulnerability, discovery |
| Progression | Increasing airship range unlocks new regions |
| Failure | Lose carried cargo, retain ship upgrades |
| Session length | 20–30 minutes |
| Exclusions | Multiplayer, base building, procedural worlds |

Every significant task should connect to this document. If an agent proposes enemies, the Lead
should explain how combat affects the intended experience and what new production work it creates.
The existing goal and rule systems are useful foundations.

### Can the player feel the difference?

The [Lead instructions](../../crates/ide-host/src/factory/prompts.rs#L153) reserve subjective
judgments for the person through `person_judges`. The quality of that decision depends on the
alternatives the person can experience.

| Movement option | Characteristics |
| --- | --- |
| A | Heavy movement, gradual acceleration |
| B | Responsive movement, immediate turning |
| C | Momentum-based movement, longer stopping distance |

The person should be able to play each alternative in the same environment, from the same
starting position, within seconds. They should be able to say “Keep B's acceleration, use A's
landing weight, and make turning slightly slower.” The decision should become part of the design.

The original [Prototype screen](project/Prototype.dc.html) understood this well. It offered two
tide speeds in a cheap greybox while the game's central question was still open. Would waiting for
the tide feel tense or dull? Carry that approach into every expensive creative decision.

## 4. 3D modelling — the largest production gap

Ask the factory to create a rowing boat. What does that involve?

```text
Asset brief → References → Concept alternatives → Approved concept
    ↓
Blockout and scale → Modelling → Topology and UVs → Materials and textures
    ↓
Moving parts → Collision geometry → Levels of detail → Engine import
    ↓
Lighting and gameplay review → Performance validation → Approved asset
```

The [Godot importer](../../crates/ide-game/src/build.rs#L87) recognises formats including
`.blend`, `.glb`, `.gltf`, `.fbx` and `.obj`. The engine bridge supports 3D raycasting, picking,
transforms and camera inspection. The creative work leading up to import is largely missing.

### A character is a harder case

A character needs consistent reference views, proportions, silhouette, clothing, equipment, mesh
quality, deformation, skeleton conventions, facial expressions, skin weights, animation compatibility,
hair and cloth behaviour, materials and performance budgets.

A mesh can look beautiful in a still image and deform badly when the character climbs. A new
skeleton can invalidate every existing animation. A character that looks good in Blender can
disappear against the game's backgrounds. The factory needs a systematic way to catch these
problems before producing more content.

### What an asset review should show

The following example is illustrative.

```text
Rowing boat                                      Revision 7

[ Concept ] [ Model ] [ Materials ] [ In game ]

                  Interactive 3D preview

Source          Boat.blend
Game asset      Boat.glb
Used in         Home Rock, Gull Steps, Old Chapel
Triangles       4,820 / 6,000
Textures        2 × 1024
Collision       Approved
Materials       3
Licence         Original
Status          Awaiting art review
```

A reviewer should be able to rotate the model, inspect wireframes and collision, switch lighting,
preview animations, compare revisions, see every use, pin feedback to geometry, open the source in
Blender and review the result back in the game.

I would start with **Blender integration** through an agent-accessible bridge and background
processing. OpenIDEA can coordinate production, review and integration while Blender handles
specialist editing. A complete modelling application inside the IDE would consume enormous resources.

### An immediate gap in the handoff

The backend recognises `.blend`, `.fbx` and `.obj` during import. The frontend's
[game file filter](../../src/features/game/model.ts#L134) omits those extensions. The
[automatic refresh path](../../src/features/game/store.ts#L233) uses that filter. A modelling
change alone may therefore leave the preview stale. Artists need to know which source revision
they are looking at and whether reimport succeeded.

## 5. Storyboarding, narrative and cinematics

The [design model](../../crates/ide-factory/src/model.rs#L2905) represents colours, typography,
spacing, components, screens and assets. Frames are self-contained HTML. The
[Designer instructions](../../crates/ide-host/src/factory/prompts.rs#L273) focus on screens,
components, HTML and CSS. That's useful for menus, inventory screens and HUDs.

Game storytelling needs additional capabilities. Take an opening airship crash.

| Shot | Duration | Visual | Sound | Transition |
| --- | --- | --- | --- | --- |
| 01 | 4s | Airship emerging from clouds | Distant wind | Fade in |
| 02 | 2s | Engine starts shaking | Metal rattling | Cut |
| 03 | 3s | Pilot reaches for controls | Warning alarm | Cut |
| 04 | 5s | Wing tears away | Impact | Camera shake |
| 05 | 3s | Island rapidly approaching | Music stops | Fade to black |
| 06 | Interactive | Player wakes among wreckage | Birds and fire | Player control |

Each shot needs an illustrated frame, camera position and movement, cast, props, dialogue,
subtitles, sound cues, duration, required assets and a link to its engine implementation.

The director should be able to play rough timed frames with temporary audio as an **animatic**
before spending time on a finished cinematic. Static frames can be arranged on the existing canvas.
I found no dedicated workflow for sequencing, timing or connecting them to animation and cameras.

The handoff to player control is especially easy to miss. What happens if the player skips the
sequence, reloads halfway through it, or enters from a different story branch? The storyboard
should specify the world state the next playable moment requires.

### Interactive narrative

```text
Discover the stranded pilot
          │
    ┌─────┴────────┐
    │              │
Rescue pilot    Take supplies
    │              │
Unlock mechanic    Pilot disappears
    │              │
Repair engine      Find another route
    └──────┬───────┘
           │
      Reach island 2
```

Writers need to see dialogue branches, quest conditions, character knowledge, inventory
requirements, consequences, mutually exclusive events, unreachable paths, continuity and
localisation. A task board alone cannot meaningfully represent this.

I would link a narrative graph to game state so a person can choose a branch and start playing
from it. A puzzle game might require no cinematic storyboarding. A narrative adventure might
require hundreds of shots. The factory should select the relevant workflows for each project.

## 6. Level design — what does the player see and learn?

An agent can edit a Godot scene, run it, inspect it and take pictures. A level designer also needs
to understand what the level teaches, where the player looks, how tension rises and how the player
recovers after a mistake.

Consider the third island in *Lantern Tide*. Before modelling it, I would want a playable greybox
and a map showing a teaching moment, a safe place to experiment, a difficult crossing, a visible
destination, a recovery route and an intentional increase in difficulty.

```text
                 Lighthouse
                     ▲
                     │
             Final crossing
                     │
         ┌────── Safe rock ──────┐
         │                       │
    Risky shortcut          Longer route
         │                       │
         └──── Warning bell ─────┘
                     │
              Teaching area
                     │
                  Arrival
```

Can players reach every required destination? Can they see where to go? Where do they get lost
or spend too much time? Are jumps possible, sightlines clear and checkpoints fair? Does a shortcut
undermine the intended challenge?

The engine tools support some of the underlying queries. I would add top-down maps, navigation and
collision overlays, gameplay routes, failure locations and movement heatmaps. The original
[Playtest screen](project/Playtest.dc.html) puts the finding on the map and lets the person follow
the run. That's a particularly good direction.

## 7. Art direction and consistency

Imagine five agents independently producing a forest, castle, character, sword and village. Each
asset could be excellent while the combined game looks like a collection of unrelated asset packs.

We need an **art bible** with approved references, rejected directions and reasons.

| Area | Example direction |
| --- | --- |
| Shape language | Broad silhouettes, softened corners |
| Proportions | Slightly exaggerated hands and heads |
| Palette | Muted blues, warm amber highlights |
| Materials | Hand-painted, limited surface noise |
| Lighting | Cool ambient light, warm local sources |
| Detail | Concentrated around interactive areas |
| Camera | Three-quarter perspective |
| Animation | Deliberate anticipation, quick recovery |
| UI | Illustrated icons, restrained ornamentation |

Every artist agent should inherit it. A reference scene with representative characters, props,
materials, environments and lighting would let reviewers see new work alongside accepted assets.
The design book already has useful versioning, choices and comments.

### Generated artwork can be deceptive

A convincing concept image says little about the cost of maintaining the same character across
twenty environments, twelve animations and multiple camera angles. The factory needs to distinguish
concept artwork, temporary placeholders, generated drafts, technically validated assets,
artist-approved work and assets ready for production.

A beautiful image of the intended game can easily make a person think the project is much closer
to completion than it is. Show the [chosen visual direction](project/Slice.dc.html) beside the
current playable result and make the remaining work visible.

## 8. Animation and game feel

A sword attack involves anticipation, wind-up, active attack frames, hit detection, impact effects,
hit reactions, camera response, sound, recovery, input buffering and cancellation rules. Timing
across all of these determines how satisfying the attack feels.

The engine bridge can inspect some animation state, pause the game and step through physics ticks.
I would use that foundation for a coordinated timeline.

```text
Time        0ms       100       200       300       400

Animation   ├─Wind-up──┼──Strike──┼──Recovery────────┤
Hitbox                 ├─────────┤
Sound               ●       ●
Particles                     ●
Camera shake                  ├───┤
Input lock  ├──────────────────────────┤
```

A person should be able to ask “The hit feels disconnected. Show me when the sword makes contact
compared with when the enemy reacts.” The agent should show the relationship, propose a timing
change and let the person experience it. A code diff changing a timer from 0.25 to 0.18 seconds
leaves the essential question unanswered.

## 9. Sound design and music

A complete game may need composition, adaptive music transitions, ambience, spatial audio, character
sounds, footstep variations, interface sounds, voice acting, mixing, captions and subtitles.

The warning bell in *Lantern Tide* is a gameplay mechanic. Can the player hear it over waves,
music and footsteps? Can a player who cannot hear it recognise the danger another way?

There is a concrete limitation here. The [automated runner](../../crates/ide-game/src/play.rs#L538)
disables sound. The [clip format](../../crates/ide-game/src/clip.rs) contains JPEG frames, inputs,
markers and checks, with no audio track. The [embedded macOS game](../../src-tauri/src/commands/game.rs#L56)
can play sound. The automated evidence cannot demonstrate what the player heard.

We could verify that the bell event fired, the resource existed and the player entered the expected
audio state, and still ship a game where the warning is inaudible.

I would add audio-inclusive recordings, a mixer, channel isolation, sound-event markers and the
ability to compare variations in context. A sound review should include the full mix and the
alternative visual or haptic cue.

## 10. Playtesting — promising, with a dangerous blind spot

The [game MCP tools](../../crates/ide-host/src/mcp/game.rs) and
[Godot bridge](../../crates/ide-game/src/bridge.gd) support scene and property inspection, physics
queries, input simulation, camera inspection, time manipulation, recording, performance measurements,
scripted playtests and repeatability checks. Candidate versions, evidence and feedback make this
one of the most promising parts of the product.

Different kinds of testing answer very different questions.

| Type | Question |
| --- | --- |
| Functional | Does collecting a coin increase the score? |
| Mechanical | Can the player complete this jump? |
| Regression | Did the change break another level? |
| Exploratory | What happens if the player does something unexpected? |
| Balance | Is this weapon disproportionately powerful? |
| Usability | Can a new player understand the controls? |
| Experience | Is this encounter enjoyable? |
| Accessibility | Can someone play without relying on colour or sound? |
| Performance | Does this remain smooth on target hardware? |

The implementation is strongest towards the top of this table. The
[Coin Run fixture](../../fixtures/godot-csharp/playtests/three-coins.play.json) shows timed inputs
and assertions on score, HUD text and restart behaviour. That is a useful example of a clearly
measurable mechanic.

### Keep three kinds of evidence separate

An agent with access to the scene tree can discover that a hidden lever opens a door. A player
might wander for twenty minutes because the lever looks like part of the wall. Reachability and
discoverability require different evidence.

| Playtester | Access | Best use |
| --- | --- | --- |
| Engine-aware agent | Internal state and engine tools | Debug failures, reproduce conditions, validate mechanics |
| Player-perspective agent | Only what a player sees, hears and controls | Explore discoverability and ordinary interaction without hidden knowledge |
| Human participant | An exported build without coaching | Observe comprehension, enjoyment, frustration and unexpected behaviour |

Twenty successful agent runs should never be presented as evidence that twenty people understood
the game. The original Playtest concept already distinguishes simulated runs from the judgment
real people can provide.

### Gameplay analytics should lead to decisions

Here is an illustrative report, with invented numbers.

```text
The Narrows

First-time participants      12
Completed unassisted          7
Abandoned                     3
Needed assistance             2

Most common failure
Players miss the tide warning near the second post.

Suggested experiments
A. Add a visible water marker
B. Move the warning bell earlier
C. Raise the middle platform
```

Each finding should lead back to the build, route and moment that support it. The designer should
be able to compare the experiments and see whether the warning became clearer without erasing
the intended tension.

## 11. Technical risks in the current implementation

These are findings from static inspection. Their runtime impact remains unverified. Severity is a
judgment about potential consequences for a game creator.

| Severity | Finding | Consequence |
| --- | --- | --- |
| High | The merge playtest path extracts explicit failures only | A check marked `NotRun` can disappear from the merge failure calculation |
| High | The merge path tolerates an unavailable game runner | Game-specific verification can be skipped at that point |
| High | State restoration is incomplete | A resumed game can behave differently from the original |
| High | State capture stops after 4,000 nodes | Larger scenes can lose substantial state |
| High | Automated recordings contain no audio | Sound-related changes lack audible evidence |
| Medium | Automatic refresh omits several recognised model formats | An artist may continue reviewing an old model |
| Medium | [Historical picture pins](../../src/features/game/PlayView.tsx#L146) cannot inspect the object in that earlier frame | A comment can lack the object identity needed to act on it |
| Medium | [Native embedded gameplay](../../src-tauri/src/commands/game.rs#L43) is macOS-specific | Other platforms use a different picture-based experience |
| Medium | The [export tool](../../crates/ide-host/src/mcp/game.rs#L675) produces local debug builds | Release readiness remains largely outside the workflow |

### Incomplete verification can look successful

The [merge playtest suite](../../crates/ide-host/src/factory/game.rs#L119) looks for
`Outcome::Failed`. An [unavailable image comparison](../../crates/ide-game/src/play.rs#L616)
can produce `Outcome::NotRun`. The [landing logic](../../crates/ide-host/src/factory/landing.rs#L519)
then evaluates the failures it receives. The [caller](../../crates/ide-host/src/factory/landing.rs#L165)
also continues past `Plays::NotHere`.

The product must distinguish four outcomes.

1. Every required check passed.
2. Everything that ran passed, with optional checks omitted.
3. Some required checks could not run.
4. Nothing was available to run.

This is particularly important when visual changes are evaluated on a machine without a display.
The concern here is the merge path. Individual candidate checks can record missing evidence.

### Rewind has more than one meaning

The [flight recorder](../../crates/ide-game/src/bridge.gd#L791) captures pictures periodically
and saves state approximately every one to ten seconds, depending on inspection cost. The
[state restoration code](../../crates/ide-game/src/bridge.gd#L902) handles a selection of node and
script properties. The [node limit](../../crates/ide-game/src/bridge.gd#L10) and unsupported state
matter as scenes grow.

Selecting a picture can restore an earlier saved state. Sounds, tweens and random behaviour can
restart. For casual inspection this can be useful. For diagnosing a precise animation or physics
failure, make the distinction clear between watching a recording, restoring an approximate
checkpoint and faithfully replaying a recorded sequence.

### Automatic state transfer could conceal edits

The game [carries state into a new run](../../crates/ide-game/src/registry.rs#L399) to keep
iteration smooth. That state includes transforms and script properties. If a level designer moves
an object in the source scene, restoring the previous transform onto the same node could hide the
edit. This is a risk to investigate.

Give the person explicit choices to continue from here, restart the scene, replay the same actions
or start a clean game. Show which state the current preview inherited.

## 12. Parallel agents can make the combined game worse

Worktree isolation is useful, but game content creates coordination problems that isolated branches
alone cannot solve. Imagine five assignments proceeding together.

| Agent | Assignment |
| --- | --- |
| Character artist | Change character proportions |
| Animator | Create a climbing animation |
| Gameplay programmer | Implement ledge detection |
| Level designer | Place climbable walls |
| Environment artist | Replace placeholder rocks |

Every task might pass its individual checks. When assembled, hands float above ledges, feet
penetrate the floor, the collision shape is wrong, rocks obscure climbable surfaces and the
animation carries the character past the ledge. Git might merge everything cleanly.

**The game is still broken.** The factory needs to understand relationships between game content.

```text
Character
 ├── Skeleton
 │    ├── Walk animation
 │    ├── Climb animation
 │    └── Combat animations
 ├── Collision capsule
 ├── Camera height
 ├── Equipment attachment points
 └── Traversal dimensions
      ├── Door heights
      ├── Jump distances
      └── Climbable ledges
```

Changing the character should identify which assets, mechanics and levels need another review.
This is one of the most important architectural additions I would make.

### Binary assets need different coordination

Ordinary text conflict resolution cannot reliably combine independent edits to a Blender file,
texture source or audio project. We need asset ownership and locking, relationships between source
files and exports, large-file storage policies, safe cache reuse, provenance, dependency tracking,
revision previews and controlled replacement and deletion. Otherwise multiple worktrees containing
large game projects could become expensive in disk space and import time.

## 13. The team structure is too generic for production

The factory [supports](../../crates/ide-factory/src/model.rs#L47) the Lead, Builder, Tester,
Designer, Architect, Reviewer, Committer and generic specialists. That is a good coordination
foundation. For games, I would give the Lead a library of specialist responsibilities.

| Role | Responsibility |
| --- | --- |
| Creative director | Protect the vision and intended experience |
| Producer | Manage scope, dependencies, costs and scheduling |
| Game designer | Define mechanics, progression and balance |
| Art director | Maintain visual coherence |
| Concept artist | Explore alternatives and produce reference sheets |
| Character artist | Build characters and equipment |
| Environment artist | Build worlds, props and materials |
| Technical artist | Handle shaders, asset integration and performance |
| Animator | Produce rigs, movement and reactions |
| Level designer | Create spatial layouts, pacing and encounters |
| Gameplay programmer | Implement mechanics and interactions |
| Narrative designer | Write story, dialogue and quests |
| Cinematic designer | Plan storyboards, cameras and sequences |
| Sound designer | Create effects, ambience and mixes |
| Composer | Produce music and adaptive scoring |
| UX designer | Design HUDs, controls and onboarding |
| QA specialist | Investigate regressions and explore unusual behaviour |
| Balance designer | Evaluate difficulty, economy and simulations |
| Release engineer | Prepare packaging and platform readiness |

Running nineteen agents continuously would be expensive and create unnecessary coordination
overhead. Activate these capabilities when the work requires them. One agent can cover several
responsibilities on a small project. Each specialisation needs tools, references, standards and
review criteria. A title alone adds little.

## 14. Different games need different workflows

| Game type | Particularly important workflows |
| --- | --- |
| 2D platformer | Movement, tilemaps, sprites, jump analysis |
| 3D action game | Rigging, combat, camera, animation timing |
| RPG | Quests, dialogue, inventory, progression |
| Racing | Vehicle physics, tracks, handling and lap analysis |
| Strategy | Economy, simulation, AI and balancing |
| Puzzle | Solvability, difficulty progression, hints |
| Horror | Lighting, audio, tension and scripted events |
| Visual novel | Dialogue graphs, expressions, storyboards |
| Multiplayer | Synchronisation, latency, matchmaking and sessions |
| Open world | Streaming, terrain, navigation and world persistence |

A factory that works beautifully for Coin Run might struggle immediately with a farming simulator
or a dialogue-heavy RPG. The Lead should assemble the production plan from the game's needs.
A 2D narrative game should prioritise storyboarding, character expression sheets, dialogue and
localisation. It should be able to skip 3D modelling entirely.

## 15. What the product experience should feel like

Keep the shared Software Factory foundation. Give game projects richer creative workspaces.
These are areas to explore. They do not all need permanent tabs.

| Workspace | Purpose |
| --- | --- |
| Work | Team activity, assignments, issues and decisions |
| Game | Play, direct, inspect, rewind and compare |
| Design | Creative vision, concept art, mechanics and storyboards |
| World | Levels, maps, environments and spatial relationships |
| Assets | Models, sprites, textures, characters and sounds |
| Sequences | Animation, cinematics and timed events |
| Playtests | Recordings, findings, routes and balancing |
| Release | Builds, platform verification and publishing preparation |

The task should open the right context. “Design the lighthouse” should lead to concept alternatives
or the model. “The warning bell is too quiet” should open the affected gameplay moment with audio.
“Players keep getting lost on the second island” should open a map with routes and recordings.

### The game should remain central

The board-first approach has a weakness for creative projects. A creator will often want to open
a project and immediately experience the latest game. The original designs kept the game prominent.
Some of that experience gets diluted when everything appears as an ordinary software task.

Imagine the following interaction.

1. I open my game and play for a few minutes.
2. I pause beside a building and point at its entrance.
3. I say, “This looks too modern. Make it feel abandoned for thirty years.”
4. The factory presents two or three art directions.
5. I choose one.
6. An artist updates the model and materials.
7. The factory checks collision, lighting and performance.
8. I return to the same location and compare the result.

The team can coordinate underneath. The creator's attention stays on the game and the decision.

## 16. A full production workflow

These milestones describe decisions about investment and readiness. Disciplines can work in
parallel, experiments can reopen earlier decisions and playtesting begins with the first prototype.

| Phase | Work and evidence | Decision |
| --- | --- | --- |
| 1. Discovery | Concept, creative pillars, audience, platforms, scope and feasibility | Is this worth exploring? |
| 2. Creative exploration | Visual alternatives, reference boards, narrative concepts, mechanics and technical risks | Which direction are we pursuing? |
| 3. Playable experimentation | Disposable prototypes for movement, combat, controls, camera and the core loop | Is the experience enjoyable enough to justify production? |
| 4. Pre-production | Design document, art bible, world layout, asset list, animation and audio requirements, storyboards and budgets | Do we understand how to make it? |
| 5. Vertical slice | One representative section at intended final quality, including art, lighting, audio, interface, gameplay, saving and performance | Can we repeat this quality within our constraints? |
| 6. Full production | Concurrent work using the slice's standards, continuous playable sections and dependency reviews | Is the remaining scope still affordable? |
| 7. Alpha | A complete beginning-to-end journey, with gaps, broken progression and fundamental design problems identified | Can someone finish it? |
| 8. Beta | Balance, bugs, accessibility, onboarding, compatibility, external feedback and optimisation | Can the intended audience play it successfully? |
| 9. Release candidate | Distribution builds on target hardware, save compatibility, credits, asset provenance and store materials | Is this particular build ready to ship? |
| 10. Live operations | Player reports, crash grouping, patches, save migrations, balancing and updates | What should change next and how do we protect existing players? |

**The vertical slice is the most important investment decision.** A first playable can prove a
mechanic. A finished island should also reveal how much time, money, asset work and manual
intervention the next four islands will demand. Record the cost of getting the slice right and
what can actually be reused.

The [implementation plan](../software-factory/implementation-plan.md#L533) already recognises
human playtesting, release and post-launch work. The current export tool still produces a local
debug build. Keep plans and demonstrated capability clearly separated.

## 17. What I would prioritise

### Priority 0 — Make the existing foundation trustworthy

- Distinguish passed, failed, skipped and unavailable verification.
- Improve replay accuracy and communicate restoration limitations.
- Record audible gameplay evidence.
- Close the gap between asset imports and automatic refresh.
- Improve candidate comparison and establish game-specific completion criteria.

### Priority 1 — Establish the creative workflow

- Maintain a living game design document, art bible and reference boards.
- Let people choose between playable alternatives.
- Plan by genre and track the asset inventory and dependencies.
- Require a meaningful vertical-slice decision before scaling production.

### Priority 2 — Build the art production pipeline

- Integrate Blender and provide interactive 3D previews.
- Connect concepts, models, materials, textures, rigs and animation reviews.
- Track asset budgets, provenance and ownership.
- Provide equivalent workflows for 2D art, including sprite sheets and animation previews.

### Priority 3 — Build world and narrative tools

- Support level maps, greyboxing and narrative graphs.
- Connect storyboards and animatics to cameras and cinematic timelines.
- Coordinate animation events, audio mixing and event review.

### Priority 4 — Validate the player experience

- Separate player-perspective agents from engine-aware agents.
- Package human playtests and connect feedback to gameplay evidence.
- Support analytics, difficulty and balance experiments, target hardware profiling and accessibility evaluation.

### Priority 5 — Complete the shipping lifecycle

- Produce release builds and verify them on target platforms.
- Prepare distribution materials and retain human control over publishing.
- Collect crashes and player reports, manage patches and protect saved games.

## 18. The project I would use to prove all of this

Return to **Lantern Tide**. Coin Run is useful for proving automation. Lantern Tide will expose
more production weaknesses. I would deliberately reduce the original five-island plan to three
distinct islands for this exercise.

The proposed small, stylised 3D game would have one animated playable character, a rowing boat,
a dynamic tide, a lighthouse with an interior, a lantern with changing light, a short opening
cinematic, environmental storytelling, adaptive music, spatial warning sounds, saving and loading,
controller support and an ending.

I would judge the factory by whether a creator can do the following.

1. Choose the visual direction.
2. Choose how the character moves.
3. Review the proposed world layout.
4. Storyboard the opening and preview the handoff to gameplay.
5. Inspect the character and boat models, then see them in the game.
6. Play a rough island.
7. Turn that island into a finished-quality environment.
8. Repeat the production process on the remaining islands.
9. Collect feedback from people who have never seen the game.
10. Deliver a distributable game.

Keep a record of every occasion where someone had to leave the workflow to solve a problem
manually. Record the time, cost, reason and whether the same problem recurred. Those interruptions
would tell us exactly where the factory remains incomplete.

## Overall verdict

These scores reflect subjective product judgments.

| Capability | Assessment |
| --- | --- |
| Agent-based software development | 8/10 |
| Godot gameplay programming assistant | 8/10 |
| Automated game inspection | 7/10 |
| Gameplay iteration environment | 7/10 |
| Autonomous small-game creation | 5/10 |
| Game design studio | 3/10 |
| Creative asset production | 2/10 |
| 3D production pipeline | 2/10 |
| Narrative and cinematic production | 1/10 |
| Complete game development lifecycle | 3/10 |

Keep the Software Factory architecture. Work isolation, permissions, proof, versions, comments and
persistent decisions are valuable infrastructure.

**The biggest missing piece is an understanding of the game being made.** The factory understands
tasks, files, commits and checks reasonably well. It needs to understand characters, environments,
mechanics, animations, story beats, visual direction, sound, player experiences and the relationships
between them.

The risk is that we keep improving the speed at which agents finish tasks while the creative process
remains underdeveloped. We could end up producing technically functional, visually inconsistent,
uninteresting games very efficiently.

The standard I would design for is a creator who can sit in OpenIDEA as a creative director,
experience the game as it develops, make meaningful decisions and see a coordinated team carry
those decisions through to a coherent, finished product.
