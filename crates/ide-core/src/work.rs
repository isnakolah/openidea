//! The work a backend has going on, which a computer that goes to sleep would stop.

use serde::{Deserialize, Serialize};
use specta::Type;

/// Which kinds of work go on now. Indexing and other short work of the IDE itself is not among them.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(default, rename_all = "camelCase")]
pub struct Work {
    /// An agent answers or works, a member of a software factory included.
    pub agents: bool,
    /// A run or a test session.
    pub runs: bool,
    /// A debug session that is not suspended.
    pub debugging: bool,
    pub builds: bool,
}

impl Work {
    pub fn any(self) -> bool {
        self.agents || self.runs || self.debugging || self.builds
    }
}
