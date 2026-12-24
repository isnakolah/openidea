//! The sheet as Git has it. Everything in it is read by people, so it is masked.

use super::super::git;
use super::ignore;
use super::snapshot::{Place, files_between};
use ide_core::IdeResult;
use ide_factory::commits::Changed;
use ide_factory::{
    CommitSheet, CommitState, LeftDecision, LeftFile, LeftReason, SecretKind, SheetCommit, SheetFile, secrets,
};

/// The commits of the task on its branch, oldest first.
pub(super) fn commits(place: &Place, wanted: &[String]) -> IdeResult<Vec<SheetCommit>> {
    let top = &place.top;
    let list = git::text(
        top,
        &["rev-list", "--first-parent", "--reverse", "--no-merges", "HEAD", "--not", &place.begins, &place.base],
    )?;
    let mut all = Vec::new();
    for commit in list.lines() {
        let message = git::text(top, &["log", "-1", "--format=%s%x00%b", commit])?;
        let (subject, body) = message.split_once('\0').unwrap_or((&message, ""));
        let pushed = match &place.pushed {
            Some(pushed) => git::contains(top, pushed, commit)?,
            None => false,
        };
        all.push(SheetCommit {
            commit: commit.to_owned(),
            subject: shown(subject.trim(), wanted),
            body: Some(secrets::mask(body.trim())).filter(|b| !b.is_empty()),
            files: files_between(top, &format!("{commit}^"), commit)?,
            pushed,
        });
    }
    Ok(all)
}

/// A line for `.gitignore` is known again by its subject, so that one stays letter by letter.
fn shown(subject: &str, wanted: &[String]) -> String {
    if ignore::pattern(subject).is_some_and(|p| wanted.iter().any(|w| w == p)) {
        return subject.to_owned();
    }
    secrets::mask(subject)
}

pub(super) fn of(state: CommitState, commits: Vec<SheetCommit>, left: Vec<LeftFile>, place: &Place) -> CommitSheet {
    CommitSheet {
        state,
        // The engine gives it the letter of the candidate.
        candidate: None,
        commits,
        left,
        sorting: Vec::new(),
        adding: Vec::new(),
        decision: None,
        note: None,
        undo: None,
        pushed: place.pushed.is_some(),
        at_ms: super::super::now_ms(),
    }
}

/// A file the task needs and that holds a secret.
pub(super) fn holds(file: &Changed) -> LeftFile {
    let why = match file.secrets.iter().map(|s| s.kind).find(|k| *k != SecretKind::FileName) {
        None => "Named like a file of secrets",
        Some(SecretKind::Password) => "Holds a password",
        Some(_) => "Holds a key",
    };
    LeftFile { secrets: file.secrets.clone(), ..left(&file.file, LeftReason::Secret, why, file.by_hand, false) }
}

/// A file that was in a commit until the person took it out. `has_copy`: one can be kept of it.
pub(super) fn taken_out(file: &SheetFile, by_hand: bool, has_copy: bool) -> LeftFile {
    let (reason, why) = if by_hand {
        (LeftReason::Yours, "You changed it yourself")
    } else {
        (LeftReason::NotPartOfTask, "You left it out")
    };
    LeftFile { decision: Some(LeftDecision::LeftOut), ..left(file, reason, why, by_hand, has_copy) }
}

fn left(file: &SheetFile, reason: LeftReason, why: &str, by_hand: bool, has_copy: bool) -> LeftFile {
    LeftFile {
        file: file.clone(),
        reason,
        why: why.to_owned(),
        by: by_hand.then(|| "You".to_owned()),
        secrets: Vec::new(),
        decision: None,
        // Nothing leaves the folder without a copy, and none is kept of a secret.
        can_discard: !by_hand && has_copy,
        moved_to: None,
    }
}

/// Every path a sheet leaves out, earlier names included.
pub(super) fn left_paths(sheet: Option<&CommitSheet>) -> impl Iterator<Item = String> {
    sheet.into_iter().flat_map(|s| &s.left).flat_map(|f| [Some(f.file.path.clone()), f.file.from.clone()]).flatten()
}
