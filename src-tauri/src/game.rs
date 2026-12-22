//! Window glue of the live game view: one running game per window and the native view that shows
//! its picture over the Game tab's placeholder (`game_macos`, on the AppKit main thread). The
//! game process and its protocol are `ide-game`'s.

use ide_core::{IdeError, IdeResult};
use ide_game::Session;
use parking_lot::Mutex;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};

#[cfg(not(target_os = "macos"))]
pub(crate) use self::unsupported as native;
#[cfg(target_os = "macos")]
pub(crate) use crate::game_macos as native;

pub struct RunningGame {
    window: String,
    pub session: Arc<Session>,
}

#[derive(Default)]
pub struct GameState {
    games: Mutex<HashMap<u32, RunningGame>>,
    next: AtomicU32,
}

impl GameState {
    pub fn add(&self, window: &str, session: Arc<Session>) -> u32 {
        let id = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        self.games.lock().insert(id, RunningGame { window: window.to_owned(), session });
        id
    }
    pub fn session(&self, id: u32) -> IdeResult<Arc<Session>> {
        self.games
            .lock()
            .get(&id)
            .map(|g| g.session.clone())
            .ok_or_else(|| IdeError::not_found("The game isn't running."))
    }
    pub fn remove(&self, id: u32) -> Option<Arc<Session>> {
        self.games.lock().remove(&id).map(|g| g.session)
    }
    /// The games of `window`, removed.
    pub fn remove_window(&self, window: &str) -> Vec<(u32, Arc<Session>)> {
        let mut games = self.games.lock();
        let ids: Vec<u32> = games.iter().filter(|(_, g)| g.window == window).map(|(id, _)| *id).collect();
        ids.into_iter().filter_map(|id| games.remove(&id).map(|g| (id, g.session))).collect()
    }
    /// Ends every game (the app quits).
    pub fn stop_all(&self) {
        let games = std::mem::take(&mut *self.games.lock());
        games.values().for_each(|g| g.session.stop());
    }
}

/// Ends the games of a window that closed or loads its page again.
pub fn close_window(app: &tauri::AppHandle, state: &GameState, window: &str) {
    for (id, session) in state.remove_window(window) {
        native::close_later(app, id);
        std::thread::spawn(move || session.stop());
    }
}

/// The game of a project: `project.godot` in its root, else in one of the root's folders.
pub fn find_game(root: &Path) -> Option<PathBuf> {
    if ide_sdk::godot::is_project(root) {
        return Some(root.to_owned());
    }
    let mut dirs: Vec<PathBuf> = std::fs::read_dir(root).ok()?.flatten().map(|e| e.path()).collect();
    dirs.sort();
    dirs.into_iter().find(|d| ide_sdk::godot::is_project(d))
}

/// Off macOS a game can't share its picture with another process this way.
#[cfg(not(target_os = "macos"))]
pub mod unsupported {
    use super::*;
    use crate::browser::BrowserFrame;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_game_is_found_in_the_root_or_one_folder_down() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(find_game(dir.path()), None);
        let game = dir.path().join("game");
        std::fs::create_dir(&game).unwrap();
        std::fs::write(game.join("project.godot"), "").unwrap();
        assert_eq!(find_game(dir.path()), Some(game));
        std::fs::write(dir.path().join("project.godot"), "").unwrap();
        assert_eq!(find_game(dir.path()), Some(dir.path().to_owned()));
    }
}
