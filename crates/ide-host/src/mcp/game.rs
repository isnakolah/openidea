//! The live game view, for Claude to build a game with: compile and run it in the IDE's Game tab,
//! hold keys, look at a frame, read what it printed. The window runs each call
//! (`McpUiRequest::Game`): it owns the running game and shows the user what Claude does in it.

use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_core::event::McpUiRequest;
use ide_core::{IdeError, IdeResult};
use serde_json::{Map, Value, json};
use std::time::Duration;

/// Covers a cold C# build and the game's first start.
const WAIT: Duration = Duration::from_secs(300);

pub fn tools() -> Vec<Tool> {
    vec![run_game(), stop(), press(), screenshot(), output()]
}

async fn run(call: Call, keys: &[&str]) -> IdeResult<Output> {
    call.needs_window()?;
    let mut args = Map::new();
    for key in keys {
        if let Some(value) = call.args.get(*key).filter(|v| !v.is_null()) {
            args.insert((*key).to_owned(), value.clone());
        }
    }
    let request = McpUiRequest::Game { tool: call.tool.clone(), args: Value::Object(args) };
    match call.host.mcp_requests.ask_value_within(&call, request, WAIT).await? {
        Some(Some(answer)) => Ok(Output::text(answer)),
        Some(None) => Err(IdeError::internal("the game did not answer")),
        None => Err(IdeError::unavailable("The game did not answer in time: check it with game_output.")),
    }
}

fn run_game() -> Tool {
    Tool::new(
        "game_run",
        "Compiles the project's Godot game (its C#, when it has any) and runs it live in the IDE's Game tab, where the \
user watches and plays it; a game already running restarts with your changes. Call it after each change to the game's \
code or scenes. A build that fails answers with the compiler's errors: fix them and call it again. Then check the \
result with game_screenshot and game_output.",
        |call| async move {
            call.confirm("Run the game", None).await?;
            run(call, &[]).await
        },
    )
    .write()
}

fn stop() -> Tool {
    Tool::new("game_stop", "Stops the game running in the IDE's Game tab.", |call| run(call, &[])).write()
}

fn press() -> Tool {
    Tool::new(
        "game_press",
        "Plays the running game: holds keys down for a time, one step after another, then lets go. Use it to try what \
you built, then look with game_screenshot.",
        |call| run(call, &["steps"]),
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

fn screenshot() -> Tool {
    Tool::new("game_screenshot", "The running game's current frame, as the user sees it.", |call| run(call, &[]))
}

fn output() -> Tool {
    Tool::new(
        "game_output",
        "Whether the game runs, and what it printed (GD.Print) and the errors it raised since it last started, oldest \
first.",
        |call| run(call, &["limit"]),
    )
    .param(Param::optional("limit", ParamType::Integer, "How many recent lines (default 50)"))
}
