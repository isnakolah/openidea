//! What the runs of a candidate's checks covered: kept with each run when it left a report, and
//! set beside the lines the candidate changes.

use super::resources::Places;
use super::{checks, git, versions};
use crate::ops::factory::{FactoryChangedLines, FactoryCoverage};
use ide_core::{IdeError, IdeResult, IpcPath};
use ide_coverage::CoverageSuite;
use ide_factory::state::State;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// The coverage a run left in the checkout `dir` since `begun`, its paths from the top of the
/// repository. Files outside it are nobody's change.
pub fn left(dir: &Path, begun: SystemTime) -> Option<Vec<u8>> {
    let top = ide_core::canonicalize(dir).ok()?;
    let mut suite = ide_coverage::left_since(&top, begun)?;
    suite.files.retain_mut(|file| {
        let path: &Path = file.path.as_ref();
        match path.strip_prefix(&top).or_else(|_| path.strip_prefix(dir)).map(Path::to_path_buf) {
            Ok(inside) => {
                file.path = IpcPath(inside);
                true
            }
            Err(_) => false,
        }
    });
    if suite.files.is_empty() { None } else { serde_json::to_vec(&suite).ok() }
}

/// The coverage of candidate `letter` of `task` with the lines it changes; `None` when no run of
/// it left a report. `kept` finds the file of a digest.
pub fn of_candidate(
    places: &Places,
    state: &State,
    task: u32,
    letter: &str,
    kept: impl Fn(&str) -> Option<PathBuf>,
) -> IdeResult<Option<FactoryCoverage>> {
    let record = state.tasks.get(&task).ok_or_else(|| IdeError::not_found(format!("#{task} does not exist")))?;
    let tree = record.trees.get(letter).filter(|t| !t.is_empty());
    let runs: Vec<checks::Run> = checks::runs(&places.data, task)?
        .into_iter()
        // What ran on the same files under another letter covered the same.
        .filter(|r| r.coverage.is_some() && (r.candidate == letter || tree == Some(&r.tree)))
        .collect();
    let read = |run: &checks::Run| -> Option<CoverageSuite> {
        let path = kept(run.coverage.as_deref()?)?;
        serde_json::from_slice(&std::fs::read(path).ok()?).ok()
    };
    let (Some(suite), Some(last)) = (ide_coverage::merge(runs.iter().filter_map(read)), runs.last()) else {
        return Ok(None);
    };
    let diff = versions::candidate_diff(places, state, task, letter, None)?;
    let changed = added_lines(&diff).into_iter().map(|(path, lines)| FactoryChangedLines { path, lines }).collect();
    Ok(Some(FactoryCoverage {
        suite,
        changed,
        folder: git::project_folder(&places.root)?,
        by: last.by.clone(),
        at_ms: last.at_ms,
    }))
}

/// The lines a unified diff adds, by the new path of their file; 0-based.
fn added_lines(diff: &str) -> BTreeMap<String, Vec<u32>> {
    let mut out: BTreeMap<String, Vec<u32>> = BTreeMap::new();
    let mut path: Option<String> = None;
    let mut at = 0u32;
    // What is left of the hunk, so that a line that looks like a header is not taken for one.
    let (mut old, mut new) = (0u32, 0u32);
    for line in diff.lines() {
        if old == 0 && new == 0 {
            if let Some(name) = line.strip_prefix("+++ ") {
                let name = name.trim_end_matches('\t').trim_matches('"');
                path = (name != "/dev/null").then(|| name.strip_prefix("b/").unwrap_or(name).to_owned());
            } else if let Some((from, to)) = hunk(line) {
                (old, new) = (from, to.1);
                at = to.0;
            }
            continue;
        }
        match line.as_bytes().first() {
            Some(b'+') => {
                if let Some(path) = &path {
                    out.entry(path.clone()).or_default().push(at);
                }
                at += 1;
                new = new.saturating_sub(1);
            }
            Some(b'-') => old = old.saturating_sub(1),
            Some(b'\\') => {}
            _ => {
                at += 1;
                new = new.saturating_sub(1);
                old = old.saturating_sub(1);
            }
        }
    }
    out
}

/// `@@ -1,3 +2,4 @@`: how many old lines, then the first new line (0-based) and how many.
fn hunk(line: &str) -> Option<(u32, (u32, u32))> {
    let mut parts = line.strip_prefix("@@ -")?.split_whitespace();
    let span = |text: &str| -> Option<(u32, u32)> {
        match text.split_once(',') {
            Some((from, count)) => Some((from.parse().ok()?, count.parse().ok()?)),
            None => Some((text.parse().ok()?, 1)),
        }
    };
    let old = span(parts.next()?)?;
    let new = span(parts.next()?.strip_prefix('+')?)?;
    Some((old.1, (new.0.saturating_sub(1), new.1)))
}

#[cfg(test)]
mod tests {
    use super::super::versions::tests::{commit, git_in, project};
    use super::*;
    use ide_factory::{Candidate, CandidateState, ProofKind};
    use std::time::Duration;

    #[test]
    fn a_diff_says_which_lines_are_new() {
        let diff = "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,3 +1,4 @@\n one\n-two\n+2\n+++ b/not a header\n \
                    three\n@@ -9 +10 @@\n-x\n+y\n\\ No newline at end of file\ndiff --git a/gone b/gone\n--- a/gone\n+++ \
                    /dev/null\n@@ -1 +0,0 @@\n-x\ndiff --git a/new b/new\n--- /dev/null\n+++ b/new \
                    file\t\n@@ -0,0 +1,2 @@\n+a\n+b";
        let lines = added_lines(diff);
        assert_eq!(lines.get("a.ts"), Some(&vec![1, 2, 9]));
        assert_eq!(lines.get("new file"), Some(&vec![0, 1]));
        assert_eq!(lines.len(), 2);
    }

    #[test]
    fn the_runs_of_a_candidate_say_what_of_its_change_is_covered() {
        let mut p = project();
        let before = git_in(&p.root, &["rev-parse", "HEAD"]);
        let tree = p.worktree(1);
        let begun = SystemTime::now() - Duration::from_secs(5);
        std::fs::write(tree.join("a.txt"), "one\ntwo\nthree\n").unwrap();
        let tip = commit(&tree, "more");
        std::fs::create_dir_all(tree.join("coverage")).unwrap();
        std::fs::write(tree.join("coverage/lcov.info"), "SF:a.txt\nDA:1,1\nDA:2,4\nDA:3,0\nend_of_record\n").unwrap();
        let left = left(&tree, begun).unwrap();
        let data = p.dir.path().join("data");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::write(data.join("digest"), left).unwrap();
        p.state.tasks.get_mut(&1).unwrap().candidates.push(Candidate {
            letter: "A".into(),
            round: 1,
            commit: tip.clone(),
            base: before,
            branch: "factory/1".into(),
            by: "Builder-1".into(),
            at_ms: 0.0,
            files: 1,
            added: 2,
            removed: 0,
            state: CandidateState::Testing,
            note: None,
        });
        let places =
            Places { root: p.root.clone(), data: data.clone(), worktrees: p.worktrees.clone(), tag: String::new() };
        let kept = |digest: &str| Some(data.join(digest));
        assert!(of_candidate(&places, &p.state, 1, "A", kept).unwrap().is_none());
        let run = checks::Run {
            digest: "log".into(),
            task: 1,
            candidate: "A".into(),
            commit: tip,
            by: "Tester-1".into(),
            checks: vec!["c1".into()],
            kind: ProofKind::Log,
            title: "npm test".into(),
            command: Some("npm test".into()),
            passed: Some(true),
            at_ms: 7.0,
            duration_ms: 1.0,
            bytes: 1.0,
            tree: String::new(),
            coverage: Some("digest".into()),
        };
        checks::record(&data, &run).unwrap();
        let found = of_candidate(&places, &p.state, 1, "A", kept).unwrap().unwrap();
        assert_eq!((found.by.as_str(), found.at_ms, found.folder.as_str()), ("Tester-1", 7.0, ""));
        assert_eq!(found.changed.len(), 1);
        assert_eq!((found.changed[0].path.as_str(), &found.changed[0].lines), ("a.txt", &vec![1, 2]));
        let file = &found.suite.files[0];
        assert_eq!(file.path.as_ref() as &Path, Path::new("a.txt"));
        assert_eq!((file.lines_total, file.lines_covered), (3, 2));
        assert!(of_candidate(&places, &p.state, 1, "B", kept).unwrap().is_none());
    }
}
