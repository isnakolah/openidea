//! Diffs for the page and for the question to the agent. Nothing is written into the repository for
//! them, and everything is masked.

use super::super::git;
use super::snapshot::{self, OnDisk, Place, on_disk};
use ide_core::{IdeError, IdeResult};
use ide_factory::{CommitFileState, CommitSheet, LeftDecision, SheetFile, secrets};
use std::path::Path;

/// Files asked about at once.
const TOGETHER: usize = 200;
/// Files read whole at once.
const WHOLE: usize = 32;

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
    masked(top, &out)
}

/// What a diff says about one file: its two objects, and the name the new one has.
struct Sides<'a> {
    old: &'a str,
    new: &'a str,
    name: &'a str,
}

fn sides(diff: &str) -> Vec<Sides<'_>> {
    let (mut all, mut objects, mut in_header) = (Vec::new(), None, false);
    for line in diff.lines() {
        // A line of a file never begins like these: it has a sign before it.
        if line.starts_with("diff --git ") {
            (in_header, objects) = (true, None);
        } else if line.starts_with("@@ ") {
            in_header = false;
        } else if in_header {
            if let Some((old, new)) = line.strip_prefix("index ").and_then(|l| l.split_once("..")) {
                objects = Some((old, new.split(' ').next().unwrap_or_default()));
            } else if let (Some(name), Some((old, new))) = (line.strip_prefix("+++ "), objects) {
                // Git ends a name with spaces in it with a tab.
                all.push(Sides { old, new, name: name.trim_end_matches('\t') });
            }
        }
    }
    all
}

/// A name as it is, when Git had to put it in quotes.
fn unquoted(name: &str) -> String {
    let Some(name) = name.strip_prefix('"').and_then(|n| n.strip_suffix('"')) else { return name.to_owned() };
    let (mut out, mut chars) = (String::new(), name.chars());
    while let Some(c) = chars.next() {
        out.push(match (c, chars.as_str().chars().next()) {
            ('\\', Some(next)) => {
                chars.next();
                match next {
                    't' => '\t',
                    'n' => '\n',
                    'r' => '\r',
                    other => other,
                }
            }
            _ => c,
        });
    }
    out
}

/// The file on the disk that `name` can mean. The names begin in `dir` or at the top of its
/// repository, with a letter before them or without: that is up to the settings of Git.
fn found(dir: &Path, top: &Path, name: &str) -> Vec<Vec<u8>> {
    let name = unquoted(name);
    let short = name.split_once('/').map(|(_, rest)| rest);
    let mut out = Vec::new();
    for at in [Some(dir), Some(top).filter(|top| *top != dir)].into_iter().flatten() {
        for path in [Some(name.as_str()), short].into_iter().flatten() {
            if matches!(on_disk(at, path), OnDisk::File(_)) {
                out.extend(std::fs::read(at.join(path)));
            }
        }
    }
    out
}

/// A diff of the checkout at `dir` without its secrets. A hunk may lack what tells one, such as the
/// first line of a private key, so both sides of every file in it are read whole.
pub(crate) fn masked(dir: &Path, diff: &str) -> IdeResult<String> {
    without_secrets(dir, diff, Vec::new())
}

/// [`masked`] for a change somebody proposes. It need not name any object, and nothing has its new
/// side yet: that is worked out from the file in the folder.
pub(crate) fn masked_proposal(dir: &Path, diff: &str) -> IdeResult<String> {
    let changes = changes(diff);
    if changes.is_empty() {
        return without_secrets(dir, diff, Vec::new());
    }
    let top = git::top(dir)?;
    let mut texts = Vec::new();
    for change in &changes {
        for old in found(dir, &top, change.name) {
            let old = String::from_utf8_lossy(&old).into_owned();
            texts.extend([change.applied(&old), old]);
        }
    }
    without_secrets(dir, diff, texts)
}

/// What a diff does to one file. Each hunk has the lines from before it and from after it.
struct Change<'a> {
    /// The earlier name.
    name: &'a str,
    hunks: Vec<(Vec<&'a str>, Vec<&'a str>)>,
}

impl Change<'_> {
    /// `text` with every hunk whose lines are in it. Their numbers may be wrong.
    fn applied(&self, text: &str) -> String {
        let mut lines: Vec<&str> = text.lines().collect();
        for (before, after) in self.hunks.iter().filter(|(before, _)| !before.is_empty()) {
            if let Some(at) = lines.windows(before.len()).position(|some| some == before.as_slice()) {
                lines.splice(at..at + before.len(), after.iter().copied());
            }
        }
        lines.join("\n")
    }
}

fn changes(diff: &str) -> Vec<Change<'_>> {
    let mut all: Vec<Change<'_>> = Vec::new();
    let mut lines = diff.lines().peekable();
    while let Some(line) = lines.next() {
        if let Some(name) = line.strip_prefix("--- ")
            && lines.next_if(|next| next.starts_with("+++ ")).is_some()
        {
            // A time may follow, after a tab.
            all.push(Change { name: name.split('\t').next().unwrap_or(name), hunks: Vec::new() });
            continue;
        }
        let Some(change) = all.last_mut() else { continue };
        if line.starts_with("@@") {
            change.hunks.push(Default::default());
        } else if let Some((before, after)) = change.hunks.last_mut() {
            match line.as_bytes().first() {
                Some(b'-') => before.push(&line[1..]),
                Some(b'+') => after.push(&line[1..]),
                Some(b' ') => {
                    before.push(&line[1..]);
                    after.push(&line[1..]);
                }
                None => {
                    before.push("");
                    after.push("");
                }
                _ => {}
            }
        }
    }
    all
}

/// `diff` without the secrets that it, `texts` or the files in it have.
fn without_secrets(dir: &Path, diff: &str, mut texts: Vec<String>) -> IdeResult<String> {
    let mut top = None;
    for some in sides(diff).chunks(WHOLE) {
        let objects: Vec<&str> = some.iter().flat_map(|s| [s.old, s.new]).collect();
        let mut read = git::contents(dir, &objects)?.into_iter();
        for side in some {
            let mut whole: Vec<Vec<u8>> = read.next().flatten().into_iter().collect();
            match read.next().flatten() {
                Some(new) => whole.push(new),
                None if side.name == "/dev/null" => {}
                // It is only in the folder.
                None => {
                    if top.is_none() {
                        top = Some(git::top(dir)?);
                    }
                    whole.extend(top.iter().flat_map(|top| found(dir, top, side.name)));
                }
            }
            let whole = whole.iter().map(|bytes| String::from_utf8_lossy(bytes).into_owned());
            texts.extend(whole.filter(|text| !secrets::scan("", text).is_empty()));
        }
    }
    let texts: Vec<&str> = texts.iter().map(String::as_str).collect();
    Ok(secrets::mask_diff_knowing(diff, &texts))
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
    let copies = if gone.is_empty() { Vec::new() } else { snapshot::copies(top, &place.work, task)? };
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

#[cfg(test)]
mod tests {
    use super::super::tests::{git_in, write};
    use super::*;

    #[test]
    fn both_sides_of_each_file_are_found() {
        let diff = "diff --git a/src/a.ts b/src/a.ts\nindex 11aa..22bb 100644\n--- a/src/a.ts\n+++ b/src/a.ts\n\
                    @@ -1 +1 @@\n-index 1..2\n+++ b/no.ts\n\
                    diff --git a/b.bin b/b.bin\nindex 33..44 100644\nBinary files a/b.bin and b/b.bin differ\n\
                    diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n\
                    diff --git a/my file b/my file\nnew file mode 100644\nindex 00..55\n\
                    --- /dev/null\n+++ b/my file\t\n\
                    @@ -0,0 +1 @@\n+one\n";
        let all: Vec<_> = sides(diff).into_iter().map(|s| (s.old, s.new, s.name)).collect();
        assert_eq!(all, [("11aa", "22bb", "b/src/a.ts"), ("00", "55", "b/my file")]);
        assert_eq!(unquoted(r#""b/say \"one\"\t\\two""#), "b/say \"one\"\t\\two");
        assert_eq!(unquoted("b/plain"), "b/plain");
    }

    /// A project in a folder of its repository: Git may write the names from there or from the top.
    #[test]
    fn a_file_that_git_has_not_stored_is_read_from_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        let top = ide_core::canonicalize(dir.path()).unwrap();
        git_in(&top, &["init", "-q"]);
        write(&top, "web/a.ts", "one\n");
        let project = top.join("web");
        for name in ["b/web/a.ts", "web/a.ts", "b/a.ts", "a.ts"] {
            let all = found(&project, &top, name);
            assert!(!all.is_empty() && all.iter().all(|text| text == b"one\n"), "{name}");
        }
        assert!(found(&project, &top, "b/gone.ts").is_empty());
    }
}
