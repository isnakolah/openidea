//! The live game view's domain. A Godot game runs as a child process in its `--embedded` mode:
//! it draws into a Core Animation layer that another process may show, and names that layer over
//! its debugger connection, which also carries input, the view's size, screenshots and output.
//! The native view that shows the layer lives in `src-tauri` (`game_macos`).
//!
//! Inside the game runs a bridge (`bridge.gd`) that reads and changes what the game's own code can:
//! nodes, signals, physics, time, input, pictures and state. It speaks over the same connection,
//! which only this computer reaches, with a secret made for the run. On it stand the agents'
//! tools, the flight recorder and the play tests ([`play`]).

pub mod build;
mod carry;
pub mod clip;
pub mod input;
pub mod play;
pub mod registry;
pub mod session;
pub mod wire;

pub use input::GameInput;
pub use session::{Answer, GameEvent, LogLine, Mode, Run, Sent, Session};
