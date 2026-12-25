//! What the members of the window's software factory do, step by step (`crate::factory::steps`).
//! These commands only read: nothing in them starts an agent or opens a file of the project.

use super::Channel;
use crate::Host;
use crate::factory::steps::{FollowEvent, FollowTarget, StepBody, StepPage, StepPicture};
use ide_command::command;
use ide_core::{IdeError, IdeResult, RequestId};
use std::sync::Arc;

/// The factory that runs for the window's project, as `$running`.
macro_rules! running {
    ($host:ident, $window:ident) => {{
        let none = || IdeError::not_found("This project has no factory");
        $host.factory.of($host, $window).await?.ok_or_else(none)?;
        let paths = $host.factory.paths($host, $window)?;
        $host.factory.running(&paths.root).ok_or_else(none)?
    }};
}

/// Follows until `request` is cancelled. First `Steps`, then what happens. When it ends without an
/// error, the factory has stopped: ask again.
#[command(trust = always)]
pub async fn factory_follow(
    host: &Arc<Host>,
    window: &str,
    request: RequestId,
    target: FollowTarget,
    on_event: Channel<FollowEvent>,
) -> IdeResult<()> {
    let cancel = host.begin_project_read_request(window, request);
    let followed = async {
        let running = running!(host, window);
        crate::factory::erase(running.follow(target, cancel, on_event)).await
    };
    let done = followed.await;
    host.end_request(request);
    done
}

/// Earlier steps: up to `limit` (at most 500) before `before`, oldest first. No `task` is the Lead.
#[command(trust = always)]
pub async fn factory_steps(
    host: &Arc<Host>,
    window: &str,
    task: Option<u32>,
    before: Option<u32>,
    limit: u32,
) -> IdeResult<StepPage> {
    running!(host, window).step_page(task, before, limit).await
}

/// What the stage shows of one step.
#[command(trust = always)]
pub async fn factory_step(host: &Arc<Host>, window: &str, task: Option<u32>, step: u32) -> IdeResult<StepBody> {
    running!(host, window).step_body(task, step).await
}

#[command(trust = always)]
pub async fn factory_step_picture(
    host: &Arc<Host>,
    window: &str,
    task: Option<u32>,
    step: u32,
) -> IdeResult<Option<StepPicture>> {
    running!(host, window).step_picture(task, step).await
}

ide_command::domain!(
    factory_steps: factory_follow,
    factory_steps,
    factory_step,
    factory_step_picture,
);
