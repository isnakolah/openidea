//! What the host does for a quick task: the build at the hand-over, and Drop with its Undo.

// Until the board's tools and the landing call it.
#![allow(dead_code)]

use super::resources::Places;
use super::runner::{Running, Stopped};
use ide_core::{CancellationToken, IdeResult};
use ide_factory::{Fault, TaskRecord, Workspace};
use std::path::Path;
use std::sync::Arc;

/// How the build at the hand-over went.
pub(super) enum Built {
    Yes,
    /// No build command is agreed, or it can't run on this computer.
    Skipped,
    /// `asked`: the person has the question now. `said`: for the Builder.
    No {
        asked: bool,
        said: String,
    },
}

/// Runs the project's build once in the folder of a quick task.
pub(super) async fn build(_running: &Arc<Running>, _task: u32, _cancel: &CancellationToken) -> IdeResult<Built> {
    Ok(Built::Skipped)
}

/// Where a build or a suite failed, read from its output.
pub(super) fn fault(_output: &str, _root: &Path) -> Fault {
    Fault::default()
}

/// Keeps the last commit of the task and what is in none, then removes its folder and branch. Answers both.
pub(super) fn drop_work(_places: &Places, _task: &TaskRecord) -> Result<(Option<String>, Option<String>), Stopped> {
    Err(Stopped::because("Nothing can be dropped yet"))
}

/// Makes the branch and the folder of a dropped task again.
pub(super) fn bring_back(_places: &Places, _task: &TaskRecord) -> Result<Workspace, Stopped> {
    Err(Stopped::because("Nothing can be brought back yet"))
}
