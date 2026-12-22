//! Window glue of the live game view: the native view that shows a game's picture over the Game
//! tab's placeholder (`game_macos`, on the AppKit main thread). The game process, its protocol
//! and the list of running games are `ide-game`'s.

use ide_game::registry::games;

#[cfg(not(target_os = "macos"))]
pub(crate) use self::unsupported as native;
#[cfg(target_os = "macos")]
pub(crate) use crate::game_macos as native;

/// Ends the games of this app when it quits.
#[derive(Default)]
pub struct GameState;

impl GameState {
    pub fn stop_all(&self) {
        games().stop_all();
    }
}

/// Ends the games of a window that closed or loads its page again.
pub fn close_window(app: &tauri::AppHandle, _: &GameState, window: &str) {
    for game in games().remove_window(window) {
        native::close_later(app, game.id);
        std::thread::spawn(move || game.session.stop());
    }
}

/// Off macOS a game can't share its picture with another process this way: the tab asks the host
/// to run it out of sight and shows its pictures instead (`game_open` in `ide-host`).
#[cfg(not(target_os = "macos"))]
pub mod unsupported {
    use super::*;
    use crate::browser::BrowserFrame;
    use ide_core::{IdeError, IdeResult};
    use tauri::{AppHandle, WebviewWindow};

    pub async fn open(_: &WebviewWindow, _: u32, _: u32) -> IdeResult<()> {
        Err(IdeError::unavailable("The live game view is available on macOS only."))
    }
    pub fn close_later(_: &AppHandle, _: u32) {}
    pub async fn set_frame(_: &AppHandle, _: u32, _: BrowserFrame, _: bool) -> IdeResult<Option<Placed>> {
        Ok(None)
    }
}

/// Where the view ended up: its size in pixels and the screen it is on.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Placed {
    pub width: i32,
    pub height: i32,
    pub scale: f32,
    pub display: u32,
}
