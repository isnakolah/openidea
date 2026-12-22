//! The live game view: starts the project's Godot game, shows it over the Game tab's placeholder,
//! and passes it input. The native side lives in `crate::game`; compiling the game and asking it
//! anything are commands of `ide-host` (`mcp::game::commands`), which know it by the same id.

use crate::browser::BrowserFrame;
use crate::game::native;
use crate::state::AppState;
use base64::Engine as _;
use ide_command::desktop_command;
use ide_core::{IdeError, IdeResult};
use ide_game::registry::{self, Kept, Who, games};
use ide_game::{GameEvent, GameInput, Mode, Run, build};
use tauri::ipc::Channel;
use tauri::{AppHandle, State, WebviewWindow};

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> IdeResult<T> + Send + 'static) -> IdeResult<T> {
    tokio::task::spawn_blocking(f).await.map_err(|e| IdeError::internal(e.to_string()))?
}

/// A game that started in the Game tab.
#[derive(Clone, Debug, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GameStarted {
    pub game: u32,
    /// What came along from the version it takes over from.
    pub kept: Option<Kept>,
}

/// Starts the window's game (built already) and answers its view's id. The view stays hidden
/// until `game_set_frame` places it. `from` is the game it takes over from: its state comes along
/// and it goes on showing until `game_stop`; the window's other games end.
#[desktop_command(trust = trusted)]
#[tauri::command]
#[specta::specta]
pub async fn game_start(
    window: WebviewWindow,
    state: State<'_, AppState>,
    width: u32,
    height: u32,
    from: Option<u32>,
    events: Channel<GameEvent>,
) -> IdeResult<GameStarted> {
    if !cfg!(target_os = "macos") {
        return Err(IdeError::unavailable("A game's live picture shows on macOS only."));
    }
    let root = state.host.project(window.label())?.root.clone();
    let game = build::find_game(&root)
        .ok_or_else(|| IdeError::not_found("This project has no Godot game (no project.godot in it)."))?;
    let label = window.label().to_owned();
    let app = tauri::Manager::app_handle(&window).clone();
    for old in games().remove_window_but(&label, from) {
        native::close_later(&app, old.id);
        std::thread::spawn(move || old.session.stop());
    }
    let size = (width.clamp(64, 8192), height.clamp(64, 8192));
    let run = Run { mode: Mode::Embedded, size, sound: true, ..Run::default() };
    let opened = blocking(move || {
        registry::open(&game, &Who::person(&label), &run, from, move |event| {
            let _ = events.send(event);
        })
    })
    .await?;
    let id = opened.game.id;
    let shown = match opened.context {
        Some(context) => native::open(&window, id, context).await,
        None => Err(IdeError::internal("the game has no picture to show")),
    };
    if let Err(error) = shown {
        blocking(move || {
            games().stop(id);
            Ok(())
        })
        .await?;
        return Err(error);
    }
    Ok(GameStarted { game: id, kept: opened.kept })
}

#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn game_stop(app: AppHandle, game: u32) -> IdeResult<()> {
    native::close_later(&app, game);
    blocking(move || {
        games().stop(game);
        Ok(())
    })
    .await
}

/// Lays the game over its placeholder (CSS pixels of the IDE's page), or hides it.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn game_set_frame(app: AppHandle, game: u32, frame: BrowserFrame, visible: bool) -> IdeResult<()> {
    let session = games().get(game)?.session.clone();
    if let Some(placed) = native::set_frame(&app, game, frame, visible).await? {
        session.set_display(placed.scale, placed.display)?;
        session.resize(placed.width, placed.height)?;
    }
    Ok(())
}

#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn game_input(game: u32, input: GameInput) -> IdeResult<()> {
    games().get(game)?.session.input(&input)
}

#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn game_focus(game: u32, focused: bool) -> IdeResult<()> {
    games().get(game)?.session.focus(focused)
}

/// The game's current frame, as a base64 PNG.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn game_screenshot(game: u32) -> IdeResult<String> {
    let session = games().get(game)?.session.clone();
    let picture = blocking(move || session.screenshot()).await?;
    Ok(base64::engine::general_purpose::STANDARD.encode(picture))
}

ide_command::desktop_domain!(game_focus, game_input, game_screenshot, game_set_frame, game_start, game_stop);
