//! The project's ticket-to-PR workflow (`.openidea/workflow.toml`, `ide-workspace::workflow`).

use super::blocking;
use crate::Host;
use ide_command::command;
use ide_core::IdeResult;
use ide_workspace::workflow::Workflow;

/// The workflow of the window's project, read from its file each time (the UI asks again
/// when the file changes); `None` when the project has no workflow file.
#[command(trust = always)]
pub async fn workflow_get(host: &Host, window: &str) -> IdeResult<Option<Workflow>> {
    let root = host.project(window)?.root.clone();
    blocking(move || Workflow::load(&root)).await
}

ide_command::domain!(
    workflow:
    workflow_get,
);
