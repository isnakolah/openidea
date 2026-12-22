//! The live game view's domain. A Godot game runs as a child process in its `--embedded` mode:
//! it draws into a Core Animation layer that another process may show, and names that layer over
//! its debugger connection, which also carries input, the view's size, screenshots and output.
//! The native view that shows the layer lives in `src-tauri` (`game_macos`).

pub mod build;
pub mod input;
pub mod session;
pub mod wire;

pub use input::GameInput;
pub use session::{GameEvent, Session};
