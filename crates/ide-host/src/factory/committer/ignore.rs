//! Lines the person wants in `.gitignore`: each is a commit of its own, made once.

use super::super::git::{self, Entry};
use super::snapshot::{self, Taken};
use super::{Case, IGNORE_FILE, Style};
use ide_core::IdeResult;
use ide_factory::commits::{self, Grouped};
use ide_factory::{CommitFileState, PlannedCommit, SheetCommit, SheetFile};
use std::collections::BTreeSet;
use std::path::Path;

const SUBJECT: &str = "Ignore ";

/// The pattern the subject of such a commit ends with. A ticket or a type may stand before it.
pub(super) fn pattern(subject: &str) -> Option<&str> {
    let at = subject.find(SUBJECT).filter(|at| *at == 0 || subject[..*at].ends_with(' '))?;
    Some(&subject[at + SUBJECT.len()..]).filter(|p| !p.is_empty())
}

/// The patterns these commits brought.
pub(super) fn made(commits: &[SheetCommit]) -> BTreeSet<String> {
    let only = |k: &&SheetCommit| matches!(k.files.as_slice(), [file] if file.path == IGNORE_FILE);
    commits.iter().filter(only).filter_map(|k| pattern(&k.subject)).map(str::to_owned).collect()
}

pub(super) fn message(pattern: &str, case: &Case, style: &Style) -> String {
    let file =
        SheetFile { path: IGNORE_FILE.to_owned(), from: None, state: CommitFileState::Modified, added: 1, removed: 0 };
    let commit = PlannedCommit {
        id: "ignore".to_owned(),
        subject: format!("{SUBJECT}{pattern}"),
        body: None,
        files: vec![file],
    };
    let grouped = commits::with_key(Grouped { commits: vec![commit], left: Vec::new() }, case.key(), &style.history);
    grouped.commits.iter().map(|c| commits::message(c, &case.rules, &style.person, &case.author)).collect()
}

fn has(text: &str, pattern: &str) -> bool {
    text.lines().any(|l| l.trim_end() == pattern.trim_end())
}

fn with(text: &str, patterns: &[String]) -> String {
    let end = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut out = text.to_owned();
    for pattern in patterns.iter().filter(|p| !has(text, p)) {
        if !out.is_empty() && !out.ends_with('\n') {
            out.push_str(end);
        }
        out.push_str(pattern);
        out.push_str(end);
    }
    out
}

fn without(text: &str, patterns: &[String]) -> Vec<String> {
    let ours = |line: &&str| patterns.iter().any(|p| p.trim_end() == line.trim_end());
    text.lines().filter(|l| !ours(l)).map(str::to_owned).collect()
}

#[derive(Default)]
pub(super) struct Ignore {
    /// Each new line, with the file as it is after its commit.
    pub commits: Vec<(String, Entry)>,
    /// The folder's own version, and that with the lines.
    pub folder: Option<(Entry, Entry)>,
    /// The folder's version is the floor's with such lines: an earlier hand-over wrote them.
    pub ours: bool,
}

impl Ignore {
    pub fn read(top: &Path, taken: &Taken, case: &Case) -> IdeResult<Self> {
        let old = snapshot::entry_at(top, &taken.floor, IGNORE_FILE)?;
        let own = taken.entries.get(IGNORE_FILE).unwrap_or(&old).clone();
        let apart = taken.held.contains(IGNORE_FILE) || taken.unread.contains(IGNORE_FILE);
        if case.wanted.is_empty() || [&old, &own].iter().any(|e| [git::LINK, git::MODULE].contains(&e.mode.as_str())) {
            return Ok(Self::default());
        }
        let (Some(before), Some(now)) = (text(top, &old)?, text(top, &own)?) else { return Ok(Self::default()) };
        let new = case.wanted.iter().filter(|p| !p.trim().is_empty() && !has(&before, p));
        let new = new.filter(|p| !case.elsewhere.contains(*p) || has(&now, p));
        let new: Vec<String> = new.cloned().collect();
        let store = |text: &str, like: &Entry| -> IdeResult<Entry> {
            let object = git::bytes(top, &["hash-object", "-w", "--stdin"], None, Some(text.as_bytes()))?;
            let mode = if like.is_there() { like.mode.clone() } else { "100644".to_owned() };
            Ok(Entry { mode, object: String::from_utf8_lossy(&object).trim().to_owned() })
        };
        let mut commits = Vec::new();
        for n in 1..=new.len() {
            commits.push((new[n - 1].clone(), store(&with(&before, &new[..n]), &old)?));
        }
        let folder = if new.is_empty() || apart { None } else { Some((own.clone(), store(&with(&now, &new), &own)?)) };
        let ours = !apart
            && own != old
            && before.lines().all(|l| has(&now, l))
            && without(&now, &case.wanted) == without(&before, &case.wanted);
        Ok(Self { commits, folder, ours })
    }
}

fn text(top: &Path, entry: &Entry) -> IdeResult<Option<String>> {
    if !entry.is_there() {
        return Ok(Some(String::new()));
    }
    let bytes = git::contents(top, &[&entry.object])?.pop().flatten().unwrap_or_default();
    // A file in another encoding is not for us to write.
    Ok(String::from_utf8(bytes).ok())
}

/// Whether two commits differ in `.gitignore`, and only by lines that were wanted.
pub(super) fn only_ours(top: &Path, from: &str, to: &str, wanted: &[String]) -> IdeResult<bool> {
    let (old, new) = (snapshot::entry_at(top, from, IGNORE_FILE)?, snapshot::entry_at(top, to, IGNORE_FILE)?);
    if old == new {
        return Ok(false);
    }
    Ok(match (text(top, &old)?, text(top, &new)?) {
        (Some(old), Some(new)) => without(&old, wanted) == without(&new, wanted) && old.lines().all(|l| has(&new, l)),
        _ => false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_is_added_once_and_known_by_its_subject() {
        let two = ["test-results/".to_owned(), "tmp/".to_owned()];
        assert_eq!(with("dist", &two), "dist\ntest-results/\ntmp/\n");
        assert_eq!(with("tmp/\r\n", &two), "tmp/\r\ntest-results/\r\n");
        assert_eq!(with("", &[]), "");
        assert_eq!(without("dist\ntmp/\n", &two), ["dist"]);
        for subject in ["Ignore test-results/", "CRT-7 Ignore test-results/", "chore: Ignore test-results/"] {
            assert_eq!(pattern(subject), Some("test-results/"));
        }
        assert_eq!(pattern("Say when orders end"), None);
    }
}
