//! The built-in browser's domain, independent of the native web view that shows it.
//!
//! The browser is a native WebKit view inside a project window (`src-tauri` owns the view).
//! Everything that decides something lives here: which sites Claude may open in a project
//! ([`policy`]), how a page reads as elements with refs ([`elements`]), which fields only the
//! user types into ([`secrets`]), the capped console and network logs ([`buffers`]), W3C trace
//! ids ([`trace`]), when a page is ready ([`load`]), the project's private browsing profile ([`profile`]), site data
//! ([`site_data`]), the scripts the view runs ([`scripts`]) and those that capture a page for the
//! design book ([`capture`]).

pub mod buffers;
pub mod capture;
pub mod elements;
pub mod events;
pub mod load;
pub mod messages;
pub mod origin;
pub mod policy;
pub mod profile;
pub mod scripts;
pub mod secrets;
pub mod site_data;
pub mod trace;

pub use buffers::{Buffers, ConsoleEntry, ConsoleLevel, NetworkBody, NetworkEntry, ResponseInfo};
pub use elements::{Element, PageRead, Resolved};
pub use events::{BrowserEvent, NewTabPlace};
pub use load::{LoadPhase, LoadReport, LoadRequest, LoadTracker};
pub use origin::Origin;
pub use policy::{Access, SitePolicy};
