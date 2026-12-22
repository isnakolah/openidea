//! The live game view: builds and starts the project's Godot game, shows it over the Game tab's
//! placeholder, and passes it input. The native side lives in `crate::game`.

use crate::browser::BrowserFrame;
use crate::game::{GameState, find_game, native};
use crate::state::AppState;
use base64::Engine as _;
use ide_command::desktop_command;
use ide_core::{IdeError, IdeResult};
use ide_game::{GameEvent, GameInput, Session};
use tauri::ipc::Channel;
use tauri::{AppHandle, State, WebviewWindow};

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> IdeResult<T> + Send + 'static) -> IdeResult<T> {
    tokio::task::spawn_blocking(f).await.map_err(|e| IdeError::internal(e.to_string()))?
}

/// Compiles the C# of the window's game; answers whether there was any. A build that fails is an
/// error listing the compiler's errors.
#[desktop_command(trust = trusted)]
#[tauri::command]
#[specta::specta]
pub async fn game_build(window: WebviewWindow, state: State<'_, AppState>) -> IdeResult<bool> {
    let game = game_of(&state, window.label())?;
    blocking(move || match ide_game::build::csharp_project(&game) {
        Some(project) => ide_game::build::build(&game, &project).map(|()| true),
        None => Ok(false),
    })
    .await
}

fn game_of(state: &AppState, window: &str) -> IdeResult<std::path::PathBuf> {
    let project = state.host.project(window)?;
    find_game(&project.root)
        .ok_or_else(|| IdeError::not_found("This project has no Godot game (no project.godot in it)."))
}

/// Starts the window's game, replacing the one it runs, and answers its view's id. The view stays
/// hidden until `game_set_frame` places it.
#[desktop_command(trust = trusted)]
#[tauri::command]
#[specta::specta]
pub async fn game_start(
    window: WebviewWindow,
    state: State<'_, AppState>,
    games: State<'_, GameState>,
    width: u32,
    height: u32,
    events: Channel<GameEvent>,
) -> IdeResult<u32> {
    let game = game_of(&state, window.label())?;
    let csharp = ide_game::build::csharp_project(&game).is_some();
    let godot = ide_sdk::godot::find_for(csharp).ok_or_else(|| {
        IdeError::unavailable(if csharp { ide_sdk::godot::DOTNET_NOT_FOUND } else { ide_sdk::godot::NOT_FOUND })
    })?;
    crate::game::close_window(&tauri::Manager::app_handle(&window).clone(), &games, window.label());
    let size = (width.clamp(64, 8192), height.clamp(64, 8192));
    let (session, context) = blocking(move || {
        Session::start(&godot, &game, size, move |event| {
            let _ = events.send(event);
        })
    })
    .await?;
    let id = games.add(window.label(), session.clone());
    if let Err(error) = native::open(&window, id, context).await {
        games.remove(id);
        blocking(move || {
            session.stop();
            Ok(())
        })
        .await?;
        return Err(error);
    }
    Ok(id)
}

#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn game_stop(app: AppHandle, games: State<'_, GameState>, game: u32) -> IdeResult<()> {
    native::close_later(&app, game);
    match games.remove(game) {
        Some(session) => {
            blocking(move || {
                session.stop();
                Ok(())
            })
            .await
        }
        None => Ok(()),
    }
}

/// Lays the game over its placeholder (CSS pixels of the IDE's page), or hides it.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn game_set_frame(
    app: AppHandle,
    games: State<'_, GameState>,
    game: u32,
    frame: BrowserFrame,
    visible: bool,
) -> IdeResult<()> {
    let session = games.session(game)?;
    if let Some(placed) = native::set_frame(&app, game, frame, visible).await? {
        session.set_display(placed.scale, placed.display)?;
        session.resize(placed.width, placed.height)?;
    }
    Ok(())
}

#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn game_input(games: State<'_, GameState>, game: u32, input: GameInput) -> IdeResult<()> {
    games.session(game)?.input(&input)
}

#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn game_focus(games: State<'_, GameState>, game: u32, focused: bool) -> IdeResult<()> {
    games.session(game)?.focus(focused)
}

/// The game's current frame, as a base64 PNG.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn game_screenshot(games: State<'_, GameState>, game: u32) -> IdeResult<String> {
    let session = games.session(game)?;
    let picture = blocking(move || session.screenshot()).await?;
    Ok(base64::engine::general_purpose::STANDARD.encode(picture))
}

ide_command::desktop_domain!(
    game_build,
    game_focus,
    game_input,
    game_screenshot,
    game_set_frame,
    game_start,
    game_stop
);
