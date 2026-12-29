//! A quick task: one Builder, no checks, and the person looks at the result before it lands.

use crate::change::Change;
use crate::model::*;
use ide_core::IdeResult;

/// The tokens so far. Asks at the cap. Called by the host with every look and at each end of a turn.
pub fn used(_c: &mut Change<'_>, _task: u32, _tokens: f64) {}

/// A build that failed at the hand-over. `true`: the person is asked now.
pub fn build_failed(_c: &mut Change<'_>, _task: u32, _fault: Fault, _proof: Proof) -> IdeResult<bool> {
    Ok(false)
}

pub fn build_passed(_c: &mut Change<'_>, _task: u32) {}

/// How far the whole suite is while the task is being kept.
pub fn suite_at(_c: &mut Change<'_>, _task: u32, _progress: Option<SuiteProgress>) {}

/// The cleanup took what a Drop had kept.
pub fn forgotten(_c: &mut Change<'_>, _tasks: &[u32]) {}

/// Takes a Drop back.
pub(super) fn bring_back(_c: &mut Change<'_>, _task: u32) -> IdeResult<()> {
    Ok(())
}
