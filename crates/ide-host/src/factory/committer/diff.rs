//! Diffs for the page and for the question to the agent. Nothing is written into the repository for
//! them, and everything is masked.

use super::super::git;
use super::snapshot::{self, OnDisk, Place, on_disk};
use ide_core::{IdeError, IdeResult};
use ide_factory::{CommitFileState, CommitSheet, LeftDecision, SheetFile, secrets};
use std::path::Path;

/// Files asked about at once.
const TOGETHER: usize = 200;

fn header(file: &SheetFile) -> String {
    let (old, new) = (file.from.as_deref().unwrap_or(&file.path), file.path.as_str());
    let start = format!("diff --git a/{old} b/{new}\n");
    match file.state {
        CommitFileState::Added => format!("{start}new file mode 100644\n--- /dev/null\n+++ b/{new}\n"),
        CommitFileState::Deleted => format!("{start}deleted file mode 100644\n--- a/{old}\n+++ /dev/null\n"),
        CommitFileState::Renamed => format!("{start}rename from {old}\nrename to {new}\n--- a/{old}\n+++ b/{new}\n"),
        CommitFileState::Modified => format!("{start}--- a/{old}\n+++ b/{new}\n"),
    }
}

/// `args` name what is compared. Files that `is_large` have a header only, as binary ones do.
fn of(
    top: &Path,
    args: &[&str],
    index: Option<&Path>,
    files: &[SheetFile],
    is_large: impl Fn(&SheetFile) -> IdeResult<bool>,
) -> IdeResult<String> {
    let (mut out, mut small) = (String::new(), Vec::new());
    for file in files {
        if is_large(file)? {
            out.push_str(&header(file));
        } else {
            small.extend(file.from.as_deref());
            small.push(file.path.as_str());
        }
    }
    for some in small.chunks(TOGETHER) {
        let mut all = vec!["--literal-pathspecs", "diff", "-M", "--no-ext-diff", "--no-textconv", "--no-color"];
        all.extend(args);
        all.push("--");
        all.extend(some);
        let diff = git::bytes(top, &all, index, None)?;
        let diff = String::from_utf8_lossy(&diff);
        let lines = diff
            .split_inclusive('\n')
            .filter(|l| !(l.starts_with("Binary files ") && l.trim_end().ends_with(" differ")));
        out.extend(lines);
    }
    Ok(secrets::mask_diff(&out))
}

/// What the folder has at `files` other than `base`, new files included.
pub(super) fn from_disk(top: &Path, base: &str, files: &[SheetFile], limit: u64) -> IdeResult<String> {
    let large = |file: &SheetFile| Ok(matches!(on_disk(top, &file.path), OnDisk::File(size) if size > limit));
    let temp = tempfile::tempdir()?;
    let index = temp.path().join("index");
    git::bytes(top, &["read-tree", base], Some(&index), None)?;
    let mut there: Vec<&str> = Vec::new();
    for file in files {
        if on_disk(top, &file.path) != OnDisk::Gone && !large(file)? {
            there.push(&file.path);
        }
    }
    for some in there.chunks(TOGETHER) {
        // Only their names go into this index: nothing of them is stored.
        let mut args = vec!["--literal-pathspecs", "add", "--intent-to-add", "--force", "--"];
        args.extend(some);
        git::bytes(top, &args, Some(&index), None)?;
    }
    of(top, &[base], Some(&index), files, large)
}

fn between(top: &Path, from: &str, to: &str, files: &[SheetFile], limit: u64) -> IdeResult<String> {
    let large = |file: &SheetFile| -> IdeResult<bool> {
        let new = snapshot::entry_at(top, to, &file.path)?;
        let entry = if new.is_there() { new } else { snapshot::entry_at(top, from, &file.path)? };
        if !entry.is_there() || entry.mode == git::MODULE {
            return Ok(false);
        }
        Ok(git::text(top, &["cat-file", "-s", &entry.object])?.parse::<u64>().is_ok_and(|size| size > limit))
    };
    of(top, &[from, to], None, files, large)
}

/// One commit of the sheet.
pub(super) fn of_commit(top: &Path, sheet: &CommitSheet, commit: &str, limit: u64) -> IdeResult<String> {
    let known = sheet.commits.iter().find(|k| k.commit == commit);
    let known = known.ok_or_else(|| IdeError::not_found("This commit is not in the last hand-over."))?;
    between(top, &format!("{commit}^"), commit, &known.files, limit)
}

/// Everything that is in no commit: left out, on its way in, or not sorted yet.
pub(super) fn of_rest(place: &Place, task: u32, sheet: &CommitSheet, limit: u64) -> IdeResult<String> {
    let top = &place.top;
    let base = if git::contains(top, &place.fixed, &place.base)? { &place.fixed } else { &place.base };
    let mut files: Vec<SheetFile> = Vec::new();
    let mut gone: Vec<SheetFile> = Vec::new();
    for left in &sheet.left {
        let away = matches!(left.decision, Some(LeftDecision::Discarded | LeftDecision::Moved));
        let list = if away { &mut gone } else { &mut files };
        list.push(left.file.clone());
    }
    for file in &sheet.sorting {
        if !files.iter().chain(&gone).any(|f| f.path == file.path) {
            files.push(file.clone());
        }
    }
    let mut out = from_disk(top, base, &files, limit)?;
    // These are out of the folder. The copy that was made before still has them.
    let copies = if gone.is_empty() { Vec::new() } else { snapshot::copies(top, task)? };
    for file in gone {
        let had = |copy: &&String| -> IdeResult<bool> {
            Ok(snapshot::entry_at(top, copy, &file.path)? != snapshot::entry_at(top, base, &file.path)?)
        };
        for copy in &copies {
            if had(&copy)? {
                out.push_str(&between(top, base, copy, std::slice::from_ref(&file), limit)?);
                break;
            }
        }
    }
    Ok(out)
}
