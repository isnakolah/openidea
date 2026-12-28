//! The running game, for agents: compile and run it, play it, read and change everything inside
//! it, and test it the same way twice.
//!
//! An agent that works in the project's own folder shares the game of the window's Game tab
//! (`McpUiRequest::Game` runs and stops it, so the user sees what happens). One that works in a
//! worktree, or without a window, gets a game of its own out of sight, so testers and builders
//! never disturb each other or the person. Both kinds are in `ide_game::registry`.

use crate::factory::game::length;
use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use base64::Engine as _;
use ide_core::event::McpUiRequest;
use ide_core::{IdeError, IdeResult};
use ide_factory::ProofKind;
use ide_game::play::{self, How, PlayTest};
use ide_game::registry::{self, Game, Who, games};
use ide_game::{Answer, build};
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

/// Covers a cold C# build and the game's first start.
const WAIT: Duration = Duration::from_secs(300);
const NOT_RUNNING: &str =
    "The game isn't running here: start it with game_run (there is no project window that shows it).";

pub fn tools() -> Vec<Tool> {
    vec![
        run_game(),
        stop(),
        press(),
        screenshot(),
        output(),
        tree(),
        node(),
        set(),
        call_method(),
        eval(),
        signals(),
        physics(),
        input(),
        time(),
        wait(),
        scene(),
        record(),
        performance(),
        test(),
        export(),
    ]
}

/// The game's tools go by the caller's own folder ([`folder`]), whatever project serves the call.
pub fn works_in_session_folder(tool: &str) -> bool {
    tool.starts_with("game_")
}

/// Whether `folder` is in a game's project, so that its agents get the game's tools up front.
pub fn is_game(folder: &Path) -> bool {
    // A session can start in a folder inside its checkout.
    let top = folder.ancestors().find(|dir| dir.join(".git").exists());
    std::iter::once(folder).chain(top).any(|dir| build::find_game(dir).is_some())
}

/// The folder the caller works in: its worktree, else the project.
fn folder(call: &Call) -> &Path {
    call.caller_session.as_ref().map_or(call.root(), |c| &c.cwd)
}

fn game_dir(call: &Call) -> IdeResult<PathBuf> {
    // A session can start in a folder inside its checkout.
    folder(call)
        .ancestors()
        .find_map(build::find_game)
        .filter(|dir| registry::same_repository(dir, call.root()))
        .ok_or_else(|| IdeError::not_found("This project has no Godot game (no project.godot in it)."))
}

/// Whether the window's Game tab is the caller's game.
fn in_tab(call: &Call) -> bool {
    call.has_window() && (folder(call) == call.root() || !call.root().join(".git").exists())
}

fn owner(call: &Call) -> Who {
    match &call.caller_session {
        Some(session) => Who { owner: session.task_id.clone(), by: session.title.clone(), window: None },
        None => Who { owner: format!("mcp:{}", call.client), by: call.client.clone(), window: None },
    }
}

async fn blocking<T: Send + 'static>(call: &Call, f: impl FnOnce() -> IdeResult<T> + Send + 'static) -> IdeResult<T> {
    call.host.blocking(f).await
}

fn running(call: &Call) -> IdeResult<Arc<Game>> {
    let dir = game_dir(call).map_err(|_| IdeError::unavailable(NOT_RUNNING))?;
    games()
        .find(&dir, &owner(call).owner)
        .filter(|g| g.session.running())
        .ok_or_else(|| IdeError::unavailable(NOT_RUNNING))
}

/// Runs the tool in the window, which owns the game of the Game tab.
async fn in_window(call: &Call, keys: &[&str]) -> IdeResult<Output> {
    let mut args = Map::new();
    for key in keys {
        if let Some(value) = call.args.get(*key).filter(|v| !v.is_null()) {
            args.insert((*key).to_owned(), value.clone());
        }
    }
    let request = McpUiRequest::Game { tool: call.tool.clone(), args: Value::Object(args) };
    match call.host.mcp_requests.ask_value_within(call, request, WAIT).await? {
        Some(Some(answer)) => Ok(Output::text(answer)),
        Some(None) => Err(IdeError::internal("the game did not answer")),
        None => Err(IdeError::unavailable("The game did not answer in time: check it with game_output.")),
    }
}

async fn drive(call: &Call, method: &'static str, args: Value) -> IdeResult<Answer> {
    let game = running(call)?;
    blocking(call, move || game.drive(method, &args)).await
}

/// The call's arguments without the ones that are not for the game.
fn arguments(call: &Call) -> Value {
    let mut args = call.args.as_object().cloned().unwrap_or_default();
    args.retain(|key, value| !matches!(key.as_str(), "projectPath" | "proof") && !value.is_null());
    Value::Object(args)
}

fn picture(mime: &str, bytes: &[u8]) -> Value {
    json!({ "data": base64::engine::general_purpose::STANDARD.encode(bytes), "mimeType": mime })
}

/// Keeps `bytes` as the factory's proof when the call names it, and tells the caller how to use it.
async fn keep(
    call: &Call,
    kind: ProofKind,
    mime: &str,
    bytes: Vec<u8>,
    detail: Option<String>,
) -> IdeResult<Option<Value>> {
    let Some(title) = call.opt_str("proof")?.filter(|t| !t.trim().is_empty()) else { return Ok(None) };
    let factory = call
        .host
        .factory
        .of(&call.host, &call.window)
        .await?
        .ok_or_else(|| IdeError::invalid("This project has no factory to keep proof in: leave out `proof`."))?;
    crate::factory::game::keep(&factory, kind, title, mime, bytes, detail).await.map(|proof| Some(json!(proof)))
}

/// The answer of the game as text, with what was kept of it.
async fn told(call: &Call, answer: Answer, kind: ProofKind) -> IdeResult<Output> {
    let record = json!({ "tool": call.tool, "arguments": arguments(call), "answer": answer.value });
    let bytes = serde_json::to_vec_pretty(&record).unwrap_or_default();
    match keep(call, kind, "application/json", bytes, None).await? {
        Some(proof) => Output::json(json!({ "answer": answer.value, "proof": proof })),
        None => Output::json(answer.value),
    }
}

trait Provable {
    fn provable(self) -> Self;
}
impl Provable for Tool {
    /// The host itself keeps what the call showed.
    fn provable(self) -> Self {
        self.param(Param::optional(
            "proof",
            ParamType::String,
            "In a factory project: keep the result as recorded proof under this title; the answer has the proof to report",
        ))
    }
}

const PATH: &str =
    "The node's path from the scene's root, e.g. Player/Sprite; its name alone finds the first one; . is the root";

fn run_game() -> Tool {
    Tool::new(
        "game_run",
        "Compiles the project's Godot game (its C#, when it has any), imports new assets and runs it. In the project's \
own folder it runs in the IDE's Game tab; in a worktree it runs out of sight, on \
your copy only. A running game is replaced by the new version: what play had changed goes on, everything else, and all \
you edited, is the new version's. The answer says what did not come along; game_stop first gives a fresh start. A build that fails answers with the compiler's errors, and the last version that worked goes on \
running. Then check your change with game_screenshot, game_output and game_test.",
        |call| async move {
            call.confirm("Run the game", None).await?;
            if in_tab(&call) {
                return in_window(&call, &[]).await;
            }
            let (dir, who) = (game_dir(&call)?, owner(&call));
            let kept = blocking(&call, move || {
                build::prepare(&build::godot(&dir)?, &dir)?;
                let old = games().find(&dir, &who.owner).filter(|g| g.owner == who.owner).map(|g| g.id);
                let opened = registry::open(&dir, &who, &registry::hidden((1280, 720)), old, |_| {})?;
                if let Some(old) = old {
                    games().stop(old);
                }
                Ok(opened.kept)
            })
            .await?;
            Ok(Output::text(match kept {
                Some(kept) => format!("The new version is running out of sight. {}", describe(&kept)),
                None => "The game is running out of sight, on your copy.".to_owned(),
            }))
        },
    )
    .write()
}

/// What a new version took over, in words.
fn describe(kept: &registry::Kept) -> String {
    let mut out = format!(
        "It goes on where the last one was: what play had changed in {} nodes came along, everything else is as in your files.",
        kept.restored
    );
    if !kept.replaced.is_empty() {
        out.push_str(&format!(
            " Play and your edit both changed these, and your edit counts: {}.",
            kept.replaced.join(", ")
        ));
    }
    if !kept.unseen.is_empty() {
        out.push_str(&format!(
            " You changed these, but play had taken them away, so they are not there: {}. Use game_stop and then game_run to see them.",
            kept.unseen.join(", ")
        ));
    }
    if !kept.missing.is_empty() {
        out.push_str(&format!(" Not in this version, or not made again: {}.", kept.missing.join(", ")));
    }
    if !kept.lost.is_empty() {
        out.push_str(&format!(" Started again: {}.", kept.lost.join(", ")));
    }
    out.push_str(" Tweens, sounds and random numbers always start again.");
    out
}

fn stop() -> Tool {
    Tool::new("game_stop", "Stops the game: your own one, or the one in the IDE's Game tab.", |call| async move {
        if in_tab(&call) {
            return in_window(&call, &[]).await;
        }
        let game = running(&call)?;
        if game.owner != owner(&call).owner {
            return Err(IdeError::invalid("This is the user's own game: only they stop it."));
        }
        blocking(&call, move || {
            games().stop(game.id);
            Ok(())
        })
        .await?;
        Ok(Output::text("Stopped."))
    })
    .write()
}

fn press() -> Tool {
    Tool::new(
        "game_press",
        "Plays the running game: holds keys down for a time, one step after another, then lets go. For exact timing, \
mouse and controller use game_input. Then look with game_screenshot.",
        |call| async move {
            if in_tab(&call) {
                return in_window(&call, &["steps"]).await;
            }
            let input = steps_to_input(&call.args["steps"], 60)?;
            drive(&call, "press", input).await?;
            Ok(Output::text("Done. Look at the result with game_screenshot."))
        },
    )
    .write()
    .schema_param(
        "steps",
        true,
        json!({
            "type": "array",
            "minItems": 1,
            "maxItems": 20,
            "description": "What to hold, in order, e.g. [{\"keys\": [\"KeyW\", \"Space\"], \"ms\": 500}]",
            "items": {
                "type": "object",
                "properties": {
                    "keys": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "Physical keys by their web names: KeyA, ArrowLeft, Space, ShiftLeft, Digit1. \
Empty to wait"
                    },
                    "ms": { "type": "integer", "minimum": 1, "maximum": 10000, "description": "How long, in milliseconds" }
                },
                "required": ["keys", "ms"]
            }
        }),
    )
}

/// `game_press`'s steps as input by tick.
fn steps_to_input(steps: &Value, ticks_per_second: u64) -> IdeResult<Value> {
    let steps = steps
        .as_array()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| IdeError::invalid("`steps` is a list like [{\"keys\": [\"KeyW\"], \"ms\": 500}]"))?;
    let mut at = 0;
    let mut input = Vec::new();
    for step in steps {
        let ms = step["ms"].as_u64().filter(|ms| (1..=10_000).contains(ms));
        let ms = ms.ok_or_else(|| IdeError::invalid("`ms` is a time from 1 to 10000"))?;
        let ticks = (ms * ticks_per_second).div_ceil(1000);
        for key in step["keys"].as_array().into_iter().flatten() {
            input.push(json!({ "at": at, "for": ticks, "key": key }));
        }
        at += ticks;
    }
    Ok(json!({ "input": input, "ticks": at + 2 }))
}

fn screenshot() -> Tool {
    Tool::new(
        "game_screenshot",
        "The running game's current frame. `camera` looks through another 3D camera; `from` with `look_at` puts a free \
camera anywhere, for a view the player would not get.",
        |call| async move {
            let plain = ["camera", "from", "look_at", "width", "proof"].iter().all(|k| call.args.get(*k).is_none());
            if plain && in_tab(&call) {
                return in_window(&call, &[]).await;
            }
            let answer = drive(&call, "shot", arguments(&call)).await?;
            let png = answer.picture.ok_or_else(|| IdeError::internal("the game sent no picture"))?;
            let tick = answer.value["tick"].clone();
            let detail = Some(format!("Tick {tick}"));
            let proof = keep(&call, ProofKind::Screenshot, "image/png", png.clone(), detail).await?;
            Output::json(json!({ "summary": format!("The game at tick {tick}"), "proof": proof, "$image": picture("image/png", &png) }))
        },
    )
    .param(Param::optional("camera", ParamType::String, "The path of another Camera3D"))
    .schema_param("from", false, json!({ "type": "array", "items": { "type": "number" }, "minItems": 3, "maxItems": 3, "description": "Where the free camera stands: [x, y, z]" }))
    .schema_param("look_at", false, json!({ "type": "array", "items": { "type": "number" }, "minItems": 3, "maxItems": 3, "description": "What it looks at: [x, y, z]" }))
    .param(Param::optional("width", ParamType::Integer, "Scale the picture down to this width"))
    .provable()
}

fn output() -> Tool {
    Tool::new(
        "game_output",
        "Whether the game runs, and what it printed (GD.Print) and the errors it raised since it last started, oldest \
first.",
        |call| async move {
            if call.args.get("proof").is_none() && in_tab(&call) {
                return in_window(&call, &["limit"]).await;
            }
            let answer = drive(&call, "log", arguments(&call)).await?;
            told(&call, answer, ProofKind::Log).await
        },
    )
    .param(Param::optional("limit", ParamType::Integer, "How many recent lines (default 50)"))
    .provable()
}

fn tree() -> Tool {
    Tool::new(
        "game_tree",
        "The nodes of the running game: paths, types, scripts, groups. Use it to find what to look at with game_node.",
        |call| async move { told(&call, drive(&call, "tree", arguments(&call)).await?, ProofKind::Log).await },
    )
    .param(Param::optional(
        "path",
        ParamType::String,
        "Start at this node (default: the scene's root; /root has autoloads too)",
    ))
    .param(Param::optional("group", ParamType::String, "Only the nodes of this group"))
    .param(Param::optional("depth", ParamType::Integer, "How deep to go (default 6)"))
    .param(Param::optional("limit", ParamType::Integer, "At most this many nodes (default 300)"))
    .provable()
}

fn node() -> Tool {
    Tool::new(
        "game_node",
        "One node of the running game: changed properties, its script's own values (private C# fields too), groups, \
connected signals, methods, and for bodies and areas the velocity, floor contact and what it touches.",
        |call| async move { told(&call, drive(&call, "node", arguments(&call)).await?, ProofKind::Measurement).await },
    )
    .param(Param::required("path", ParamType::String, PATH))
    .param(Param::optional("properties", ParamType::StringList, "Only these properties"))
    .provable()
}

fn set() -> Tool {
    Tool::new(
        "game_set",
        "Changes a property of a node in the running game, to try something: nothing is written to the project. A result \
reached this way is not a player's: say so when you report it.",
        |call| async move { Output::json(drive(&call, "set", arguments(&call)).await?.value) },
    )
    .write()
    .param(Param::required("path", ParamType::String, PATH))
    .param(Param::required("property", ParamType::String, "Its name; position:x reaches one part"))
    .schema_param("value", true, json!({ "description": "The new value: a number, text, true, [x, y, z] for vectors, \"#rrggbb\" for colours" }))
}

fn call_method() -> Tool {
    Tool::new(
        "game_call",
        "Calls a method of a node in the running game, or emits one of its signals.",
        |call| async move {
            if call.opt_str("method")?.is_some() == call.opt_str("emit")?.is_some() {
                return Err(IdeError::invalid("Give either `method` or `emit`."));
            }
            Output::json(drive(&call, "call", arguments(&call)).await?.value)
        },
    )
    .write()
    .param(Param::required("path", ParamType::String, PATH))
    .param(Param::optional("method", ParamType::String, "The method to call"))
    .param(Param::optional("emit", ParamType::String, "The signal to emit"))
    .schema_param("args", false, json!({ "type": "array", "description": "Its arguments, in order" }))
}

fn eval() -> Tool {
    Tool::new(
        "game_eval",
        "Runs GDScript inside the running game (a debug run of this project only): one line is an expression, several \
lines are a function's body with `return`. `scene`, `tree` and `root` are there; the node at `path` is `self` in an \
expression and `node` in a body.",
        |call| async move {
            call.confirm("Run code in the game", Some(call.str("code")?)).await?;
            told(&call, drive(&call, "eval", arguments(&call)).await?, ProofKind::Measurement).await
        },
    )
    .write()
    .param(Param::required("code", ParamType::String, "e.g. scene.Score, or tree.get_nodes_in_group('coins').size()"))
    .param(Param::optional("path", ParamType::String, PATH))
    .provable()
}

fn signals() -> Tool {
    Tool::new(
        "game_signals",
        "Listens to signals of the running game. With `path` and `signal` it starts listening to one; without, it answers \
what was emitted since the last look, with ticks and values.",
        |call| async move {
            let method = if call.args.get("signal").is_some() { "signal" } else { "signals" };
            told(&call, drive(&call, method, arguments(&call)).await?, ProofKind::Log).await
        },
    )
    .param(Param::optional("path", ParamType::String, PATH))
    .param(Param::optional("signal", ParamType::String, "The signal to listen to"))
    .provable()
}

fn physics() -> Tool {
    let point = |what: &str| json!({ "type": "array", "items": { "type": "number" }, "minItems": 2, "maxItems": 3, "description": what });
    Tool::new(
        "game_physics",
        "What is where: with `from` and `to` the first body a ray hits in the running game (3 numbers for 3D, 2 for 2D); \
with `x` and `y` (0 to 1 of the picture) what the player sees there.",
        |call| async move {
            let method = if call.args.get("from").is_some() && call.args.get("to").is_some() {
                "ray"
            } else if call.args.get("x").is_some() && call.args.get("y").is_some() {
                "pick"
            } else {
                return Err(IdeError::invalid("Give `from` and `to`, or `x` and `y`."));
            };
            told(&call, drive(&call, method, arguments(&call)).await?, ProofKind::Measurement).await
        },
    )
    .schema_param("from", false, point("Where the ray starts"))
    .schema_param("to", false, point("Where it ends"))
    .param(Param::optional("areas", ParamType::Boolean, "Also hit areas, such as triggers"))
    .schema_param("x", false, json!({ "type": "number", "minimum": 0, "maximum": 1, "description": "From the left" }))
    .schema_param("y", false, json!({ "type": "number", "minimum": 0, "maximum": 1, "description": "From the top" }))
    .provable()
}

/// The words of a play test's `input`.
fn input_schema() -> Value {
    json!({
        "type": "array",
        "minItems": 1,
        "maxItems": 500,
        "description": "e.g. [{\"at\": 0, \"key\": \"KeyD\", \"for\": 40}, {\"at\": 20, \"action\": \"jump\"}, \
    {\"at\": 60, \"mouse\": \"left\", \"to\": [0.5, 0.5]}, {\"at\": 80, \"stick\": \"leftX\", \"value\": -1, \"for\": 30}]",
        "items": {
            "type": "object",
            "properties": {
                "at": { "type": "integer", "minimum": 0, "description": "The physics tick it starts, from now" },
                "for": { "type": "integer", "minimum": 1, "description": "Ticks to hold it (default 3)" },
                "key": { "type": "string", "description": "A physical key: KeyW, Space, ArrowLeft, ShiftLeft" },
                "action": { "type": "string", "description": "An action of the project's input map" },
                "mouse": { "type": "string", "enum": ["left", "right", "middle"] },
                "wheel": { "type": "string", "enum": ["up", "down"] },
                "to": { "type": "array", "items": { "type": "number" }, "minItems": 2, "maxItems": 2, "description": "The mouse's place, 0 to 1 of the picture; alone it only moves" },
                "pad": { "type": "string", "description": "A controller button: a, b, x, y, start, back, up, down, left, right, leftShoulder, rightShoulder, leftStick, rightStick" },
                "stick": { "type": "string", "description": "leftX, leftY, rightX, rightY, leftTrigger, rightTrigger" },
                "value": { "type": "number", "description": "How far the stick goes, -1 to 1" },
                "text": { "type": "string", "description": "Text to type" }
            },
            "required": ["at"]
        }
    })
}

fn input() -> Tool {
    Tool::new(
        "game_input",
        "Plays the running game as a player would, timed by physics ticks (60 a second unless the project says \
otherwise): keys, input actions, mouse and controller. Answers once it was played, with the tick reached.",
        |call| async move { Output::json(drive(&call, "press", arguments(&call)).await?.value) },
    )
    .write()
    .schema_param("input", true, input_schema())
    .param(Param::optional("ticks", ParamType::Integer, "Play this long in all (default: until the last release)"))
}

fn time() -> Tool {
    Tool::new(
        "game_time",
        "Controls the running game's time: pause, step a number of ticks, go on, change the speed, seed the random \
numbers, or go back to a tick of the last 60 seconds (the game's state is put back and it stands still).",
        |call| async move {
            let method = match call.str("do")?.as_str() {
                "pause" => ("pause", json!({ "on": true })),
                "resume" => ("pause", json!({ "on": false })),
                "step" => ("step", json!({ "ticks": call.opt_i64("ticks")?.unwrap_or(1) })),
                "rewind" => ("rewind", json!({ "tick": call.opt_i64("tick")? })),
                "set" => ("time", arguments(&call)),
                "history" => ("flight", json!({})),
                _ => return Err(IdeError::invalid("`do` is pause, resume, step, set, rewind or history")),
            };
            Output::json(drive(&call, method.0, method.1).await?.value)
        },
    )
    .write()
    .schema_param("do", true, json!({ "type": "string", "enum": ["pause", "resume", "step", "set", "rewind", "history"], "description": "`set` changes speed and seed; `history` lists what the flight recorder has" }))
    .param(Param::optional("ticks", ParamType::Integer, "step: how many physics ticks (default 1, at most 600)"))
    .schema_param("speed", false, json!({ "type": "number", "minimum": 0.05, "maximum": 20, "description": "set: 1 is normal" }))
    .param(Param::optional("seed", ParamType::Integer, "set: seeds the engine's random numbers"))
    .param(Param::optional("tick", ParamType::Integer, "rewind: the tick to go back to"))
}

fn wait() -> Tool {
    Tool::new(
        "game_wait",
        "Waits until something is true in the running game, such as scene.Score >= 30, instead of for a guessed time.",
        |call| async move { told(&call, drive(&call, "wait", arguments(&call)).await?, ProofKind::Measurement).await },
    )
    .param(Param::required("expression", ParamType::String, "A GDScript expression over scene, tree and root"))
    .param(Param::optional("ticks", ParamType::Integer, "Give up after this many ticks (default 600)"))
    .provable()
}

fn scene() -> Tool {
    Tool::new(
        "game_scene",
        "Opens a scene in the running game, or starts the current one again, with a seed for the random numbers.",
        |call| async move { Output::json(drive(&call, "scene", arguments(&call)).await?.value) },
    )
    .write()
    .param(Param::optional("path", ParamType::String, "e.g. res://levels/two.tscn (default: the scene that runs)"))
    .param(Param::optional(
        "seed",
        ParamType::Integer,
        "Seeds the engine's random numbers before the scene is made",
    ))
}

fn record() -> Tool {
    Tool::new(
        "game_record",
        "Records the running game: `start`, play, `stop`. The clip shows pictures and input; `save_test` also writes the \
input as a play test, to which you add what must hold.",
        |call| async move {
            match call.str("do")?.as_str() {
                "start" => Output::json(drive(&call, "recordStart", json!({})).await?.value),
                "stop" => {
                    let name = call.opt_str("proof")?.unwrap_or_else(|| "Recording".into());
                    let done = drive(&call, "recordStop", json!({ "name": name })).await?.value;
                    let (frames, ms) = (done["clip"]["frames"].as_array().map_or(0, Vec::len), &done["clip"]["durationMs"]);
                    let bytes = serde_json::to_vec(&done["clip"]).unwrap_or_default();
                    let detail = ms.as_f64().map(length);
                    let proof = keep(&call, ProofKind::Recording, ide_game::clip::MIME, bytes, detail).await?;
                    let mut saved = None;
                    if let Some(path) = call.opt_str("save_test")? {
                        if !path.ends_with(play::EXTENSION) {
                            return Err(IdeError::invalid(format!("A play test's name ends with {}", play::EXTENSION)));
                        }
                        let to = inside(folder(&call), &path)?;
                        let text = serde_json::to_string_pretty(&done["test"]).unwrap_or_default();
                        blocking(&call, move || {
                            if let Some(dir) = to.parent() {
                                std::fs::create_dir_all(dir)?;
                            }
                            Ok(std::fs::write(to, text)?)
                        })
                        .await?;
                        saved = Some(path);
                    }
                    Output::json(json!({ "frames": frames, "durationMs": ms, "input": done["test"]["input"], "savedTest": saved, "proof": proof }))
                }
                _ => Err(IdeError::invalid("`do` is start or stop")),
            }
        },
    )
    .write()
    .schema_param("do", true, json!({ "type": "string", "enum": ["start", "stop"] }))
    .param(Param::optional("save_test", ParamType::String, "stop: write the input as a play test, e.g. playtests/jump.play.json"))
    .provable()
}

/// `path` inside the caller's own checkout.
fn inside(root: &Path, path: &str) -> IdeResult<PathBuf> {
    crate::mcp::tool::resolve_inside(root, path)
}

fn performance() -> Tool {
    Tool::new(
        "game_performance",
        "How well the running game runs on this machine: frames a second, typical and slowest frame times of the last \
seconds, memory, nodes, draw calls. Measure while it plays, not while it stands still.",
        |call| async move { told(&call, drive(&call, "perf", json!({})).await?, ProofKind::Measurement).await },
    )
    .provable()
}

fn test() -> Tool {
    Tool::new(
        "game_test",
        "Runs play tests (*.play.json): input by tick, a seed and what must hold, in a run of its own with fixed ticks, \
so it gives the same result each time. It compiles and imports first. `repeat` tells whether several runs end alike. A \
test file: {\"name\", \"ticks\", \"seed\", \"scene\"?, \"input\": [as in game_input], \"expect\": [{\"check\": \"what must \
hold, in the task's words\", \"at\" or \"by\": tick, \"node\" with \"property\", or \"expression\", or \"picture\": file, \
\"equals\" | \"atLeast\" | \"atMost\" | \"contains\", \"tolerance\"}]}.",
        |call| async move {
            call.confirm("Run the game's play tests", None).await?;
            let dir = game_dir(&call)?;
            let named = call.str_list("tests")?;
            let files = if named.is_empty() {
                play::tests(&dir)
            } else {
                named.iter().map(|n| inside(folder(&call), n)).collect::<IdeResult<_>>()?
            };
            if files.is_empty() {
                return Err(IdeError::not_found("The game has no play tests (*.play.json) yet."));
            }
            let how = How { clip: call.flag("clip", false)? || call.args.get("proof").is_some(), update: call.flag("update_pictures", false)? };
            let repeat = call.opt_i64("repeat")?.unwrap_or(1).clamp(1, 20);
            let (cancel, who) = (call.cancel.clone(), owner(&call));
            let (from, runs) = (dir.clone(), files.clone());
            let reports = blocking(&call, move || {
                let godot = build::godot(&from)?;
                build::prepare(&godot, &from)?;
                let mut out = Vec::new();
                for file in runs {
                    let test = PlayTest::read(&file)?;
                    let first = play::run(&godot, &from, &test, how, Some(&who), &cancel)?;
                    let mut alike = true;
                    for _ in 1..repeat {
                        let next = play::run(&godot, &from, &test, How { clip: false, update: false }, Some(&who), &cancel)?;
                        alike &= next.end_state == first.end_state && next.checks == first.checks;
                    }
                    out.push((file, first, alike));
                }
                Ok(out)
            })
            .await?;
            let mut said = Vec::new();
            for (file, report, alike) in reports {
                let mut line = json!({
                    "test": call.display(&file), "passed": report.passed(), "checks": report.checks, "ticks": report.ticks,
                    "noClip": report.no_clip, "errors": report.log.iter().filter(|l| l.error).collect::<Vec<_>>(),
                });
                if repeat > 1 {
                    line["runs"] = repeat.into();
                    line["endedAlike"] = alike.into();
                }
                if let Some(clip) = &report.clip {
                    let detail = Some(length(clip.duration_ms));
                    line["proof"] = json!(keep(&call, ProofKind::Recording, ide_game::clip::MIME, clip.to_bytes(), detail).await?);
                }
                said.push(line);
            }
            Output::json(said)
        },
    )
    .write()
    .param(Param::optional("tests", ParamType::StringList, "Files to run (default: all of the game's)"))
    .param(Param::optional("repeat", ParamType::Integer, "Run each this many times, at most 20"))
    .param(Param::optional("clip", ParamType::Boolean, "Record a clip of the first run"))
    .param(Param::optional("update_pictures", ParamType::Boolean, "Keep this run's pictures as the ones to compare with"))
    .provable()
}

fn export() -> Tool {
    Tool::new(
        "game_export",
        "Exports a debug build of the game with one of the project's export presets. It is not a release and goes \
nowhere: the file stays on this machine.",
        |call| async move {
            let (dir, preset) = (game_dir(&call)?, call.str("preset")?);
            let path = call.str("path")?;
            let to = inside(folder(&call), &path)?;
            call.confirm("Export a debug build", Some(format!("{preset} to {path}"))).await?;
            blocking(&call, move || {
                let godot = build::godot(&dir)?;
                build::prepare(&godot, &dir)?;
                build::export_debug(&godot, &dir, &preset, &to)
            })
            .await?;
            Ok(Output::text(format!("Exported a debug build to {path}.")))
        },
    )
    .write()
    .param(Param::required("preset", ParamType::String, "The preset's name in export_presets.cfg"))
    .param(Param::required(
        "path",
        ParamType::String,
        "Where to write it, inside the project, e.g. build/game.zip",
    ))
}

/// What the Game tab asks of the games of its project, wherever that lives: the team's games as
/// pictures, and its own game where the operating system can't show another program's picture.
pub mod commands {
    use super::*;
    use crate::Host;
    use ide_command::command;
    use ide_game::registry::{GameInfo, Kept};
    use serde::{Deserialize, Serialize};
    use specta::Type;

    /// What a method of the bridge takes.
    #[derive(Clone, Debug, Serialize, Deserialize, Type)]
    #[serde(transparent)]
    pub struct GameArgs(#[specta(type = specta_typescript::Unknown)] pub Value);

    /// What a game answered; `picture` is base64 (JPEG when asked for, else PNG).
    #[derive(Clone, Debug, Serialize, Deserialize, Type)]
    #[serde(rename_all = "camelCase")]
    pub struct GameAnswer {
        #[specta(type = specta_typescript::Unknown)]
        pub value: Value,
        pub picture: Option<String>,
    }

    #[derive(Clone, Debug, Serialize, Deserialize, Type)]
    #[serde(rename_all = "camelCase")]
    pub struct GameOpened {
        pub game: u32,
        /// What came along from the version it took over from.
        pub kept: Option<Kept>,
        /// False on a machine without a display: the game runs, but nothing can be seen.
        pub pictures: bool,
    }

    fn mine(host: &Host, window: &str, game: u32) -> IdeResult<Arc<Game>> {
        let root = host.project(window)?.root.clone();
        games()
            .get(game)
            .ok()
            .filter(|g| registry::same_repository(&g.dir, &root))
            .ok_or_else(|| IdeError::not_found("The game isn't running."))
    }

    /// The running games of the window's project and its worktrees.
    #[command(trust = trusted)]
    pub async fn game_list(host: &Host, window: &str) -> IdeResult<Vec<GameInfo>> {
        let root = host.project(window)?.root.clone();
        host.blocking(move || {
            Ok(games().list().into_iter().filter(|g| registry::same_repository(g.dir.as_ref(), &root)).collect())
        })
        .await
    }

    /// A candidate of a factory's task, to be played in place of the project's own game.
    #[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
    #[serde(rename_all = "camelCase")]
    pub struct GameCandidate {
        pub task: u32,
        pub letter: String,
    }

    /// Compiles and imports the window's game, or a candidate's in a copy made for it; answers
    /// whether it has C#. A build that fails is an error listing the compiler's errors.
    #[command(trust = trusted)]
    pub async fn game_prepare(host: &Host, window: &str, candidate: Option<GameCandidate>) -> IdeResult<bool> {
        if let Some(c) = &candidate {
            let plays = |copy: &Path| games().list().iter().any(|g| within(g.dir.as_ref(), copy));
            host.factory.try_candidate(host, window, c.task, &c.letter, plays).await?;
        }
        let dir = game_folder(host, window, candidate.as_ref()).await?;
        host.blocking(move || {
            build::prepare(&build::godot(&dir)?, &dir)?;
            Ok(build::csharp_project(&dir).is_some())
        })
        .await
    }

    fn within(dir: &Path, folder: &Path) -> bool {
        matches!((ide_core::canonicalize(dir), ide_core::canonicalize(folder)), (Ok(d), Ok(f)) if d.starts_with(&f))
    }

    /// The folder of the game the window plays: its project's, or the copy of a candidate that
    /// `game_prepare` made.
    pub async fn game_folder(host: &Host, window: &str, candidate: Option<&GameCandidate>) -> IdeResult<PathBuf> {
        let root = match candidate {
            Some(c) => host.factory.trial(host, window, c.task, &c.letter).await?,
            None => host.project(window)?.root.clone(),
        };
        host.blocking(move || {
            build::find_game(&root)
                .ok_or_else(|| IdeError::not_found("This project has no Godot game (no project.godot in it)."))
        })
        .await
    }

    /// Starts the window's game out of sight, to be shown as pictures; `from` is the one it takes
    /// over from, which ends.
    #[command(trust = trusted)]
    pub async fn game_open(
        host: &Host,
        window: &str,
        width: u32,
        height: u32,
        from: Option<u32>,
        candidate: Option<GameCandidate>,
    ) -> IdeResult<GameOpened> {
        let dir = game_folder(host, window, candidate.as_ref()).await?;
        let who = Who::person(window);
        host.blocking(move || {
            let run = registry::hidden((width.clamp(64, 3840), height.clamp(64, 2160)));
            let opened = registry::open(&dir, &who, &run, from, |_| {})?;
            if let Some(old) = from {
                games().stop(old);
            }
            Ok(GameOpened { game: opened.game.id, kept: opened.kept, pictures: play::draws() })
        })
        .await
    }

    #[command(trust = trusted)]
    pub async fn game_close(host: &Host, window: &str, game: u32) -> IdeResult<()> {
        let game = mine(host, window, game)?;
        if game.window.as_deref() != Some(window) {
            return Err(IdeError::invalid("This game belongs to a teammate."));
        }
        host.blocking(move || {
            games().stop(game.id);
            Ok(())
        })
        .await
    }

    /// Asks a running game (`ide_game::registry::Game::drive`). A teammate's game can be looked
    /// at, never steered.
    #[command(trust = trusted)]
    pub async fn game_ask(
        host: &Host,
        window: &str,
        game: u32,
        method: String,
        args: GameArgs,
    ) -> IdeResult<GameAnswer> {
        let game = mine(host, window, game)?;
        if game.window.as_deref() != Some(window) && !LOOKS.contains(&method.as_str()) {
            return Err(IdeError::invalid("A teammate plays this game: you can watch it, not steer it."));
        }
        let answer = host.blocking(move || game.drive(&method, &args.0)).await?;
        let picture = answer.picture.map(|p| base64::engine::general_purpose::STANDARD.encode(p));
        Ok(GameAnswer { value: answer.value, picture })
    }

    /// Keeps the picture a comment is pinned on: the game's current one, or with `tick` the flight
    /// recorder's of that moment, which is gone a minute later. Answers its digest, or `None` in a
    /// project without a factory.
    #[command(trust = trusted)]
    pub async fn game_still(host: &Host, window: &str, game: u32, tick: Option<i64>) -> IdeResult<Option<String>> {
        let Some(factory) = host.factory.of(host, window).await? else { return Ok(None) };
        let game = mine(host, window, game)?;
        let (method, args, mime) = picture_at(tick);
        let answer = host.blocking(move || game.drive(method, &args)).await?;
        let Some(picture) = answer.picture else { return Ok(None) };
        let title = "What a comment was pinned on".to_owned();
        let kept = crate::factory::game::keep(&factory, ProofKind::Screenshot, title, mime, picture, None).await?;
        Ok(Some(kept.digest))
    }

    /// What to ask the game for its picture of a moment, and the kind of picture that comes.
    pub(super) fn picture_at(tick: Option<i64>) -> (&'static str, Value, &'static str) {
        match tick {
            Some(tick) => ("flightFrame", json!({ "tick": tick }), "image/jpeg"),
            None => ("shot", json!({}), "image/png"),
        }
    }

    /// Methods that change nothing in the game.
    const LOOKS: &[&str] = &["about", "tree", "node", "pick", "perf", "log", "flight", "flightFrame", "shot"];

    ide_command::domain!(game: game_ask, game_close, game_list, game_open, game_prepare, game_still);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steps_follow_each_other_in_ticks() {
        let input = steps_to_input(
            &json!([{ "keys": ["KeyW", "Space"], "ms": 500 }, { "keys": [], "ms": 100 }, { "keys": ["KeyD"], "ms": 1 }]),
            60,
        );
        assert_eq!(
            input.unwrap(),
            json!({ "input": [
                { "at": 0, "for": 30, "key": "KeyW" }, { "at": 0, "for": 30, "key": "Space" }, { "at": 36, "for": 1, "key": "KeyD" },
            ], "ticks": 39 })
        );
        assert!(
            steps_to_input(&json!([]), 60).is_err() && steps_to_input(&json!([{ "keys": [], "ms": 0 }]), 60).is_err()
        );
    }

    #[test]
    fn a_game_project_is_known_from_any_folder_of_its_checkout() {
        let tmp = tempfile::tempdir().unwrap();
        let (game, shop) = (tmp.path().join("tide"), tmp.path().join("shop"));
        for dir in [game.join(".git"), game.join("game/levels"), game.join("docs/art"), shop.join(".git")] {
            std::fs::create_dir_all(dir).unwrap();
        }
        std::fs::write(game.join("game/project.godot"), "").unwrap();
        for folder in [game.clone(), game.join("game"), game.join("docs/art")] {
            assert!(is_game(&folder), "{}", folder.display());
        }
        assert!(!is_game(&shop), "the game beside it is another project's");
    }

    #[test]
    fn a_comment_on_an_earlier_moment_keeps_the_picture_of_that_moment() {
        assert_eq!(commands::picture_at(None), ("shot", json!({}), "image/png"));
        assert_eq!(commands::picture_at(Some(240)), ("flightFrame", json!({ "tick": 240 }), "image/jpeg"));
    }

    #[test]
    fn what_was_kept_is_said_in_words() {
        let kept = registry::Kept {
            restored: 4,
            missing: vec!["Area3D".into()],
            lost: vec!["_label in Main.cs".into()],
            replaced: vec!["speed in Player".into()],
            unseen: vec!["Coin".into()],
        };
        let said = describe(&kept);
        for part in [
            "Not in this version, or not made again: Area3D.",
            "Started again: _label in Main.cs.",
            "your edit counts: speed in Player.",
            "so they are not there: Coin.",
        ] {
            assert!(said.contains(part), "{said}");
        }
        assert_eq!((length(14_200.0).as_str(), length(61_000.0).as_str()), ("0:14", "1:01"));
    }
}
