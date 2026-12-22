//! Reports a run left behind when nothing was launched for coverage: a project whose test command
//! measures it by itself leaves them where its tools put them.

use crate::{CoverageSuite, FileCoverage, LineCoverage, import};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// The names coverage tools give their reports.
const NAMES: &[&str] = &[
    "lcov.info",
    "cobertura-coverage.xml",
    "coverage.cobertura.xml",
    "cobertura.xml",
    "coverage.xml",
    "jacoco.xml",
    "jacocoTestReport.xml",
    "coverage.out",
    "cover.out",
    "coverage.txt",
    ".resultset.json",
];
/// Large folders no report is put in.
const SKIPPED: &[&str] =
    &[".git", ".hg", ".svn", "node_modules", ".venv", "venv", "deps", "incremental", ".fingerprint", ".gradle"];
const DEPTH: usize = 8;
const MOST_FOLDERS: usize = 20_000;
const MOST_REPORTS: usize = 200;

/// What the reports below `root` that were written after `since` say together; `None` when a run
/// left none that can be read. Blocking.
pub fn left_since(root: &Path, since: SystemTime) -> Option<CoverageSuite> {
    let mut reports = Vec::new();
    // File systems keep times to the second at worst.
    let since = since.checked_sub(Duration::from_secs(1)).unwrap_or(since);
    find(root, since, 0, &mut 0, &mut reports);
    reports.sort();
    merge(reports.iter().filter_map(|report| read(report, root)))
}

fn find(dir: &Path, since: SystemTime, depth: usize, folders: &mut usize, out: &mut Vec<PathBuf>) {
    *folders += 1;
    if depth > DEPTH || *folders > MOST_FOLDERS {
        return;
    }
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let Ok(kind) = entry.file_type() else { continue };
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if kind.is_dir() {
            if !SKIPPED.contains(&name.as_ref()) {
                find(&entry.path(), since, depth + 1, folders, out);
            }
        } else if kind.is_file()
            && out.len() < MOST_REPORTS
            && (NAMES.contains(&name.as_ref()) || name.ends_with(".lcov"))
            && entry.metadata().and_then(|m| m.modified()).is_ok_and(|at| at >= since)
        {
            out.push(entry.path());
        }
    }
}

/// Paths in a report are relative to the module it was made for: the nearest folder above the
/// report they lead somewhere from.
fn read(report: &Path, root: &Path) -> Option<CoverageSuite> {
    let bases = report.ancestors().skip(1).take_while(|base| base.starts_with(root));
    for base in bases {
        let suite = import(report, base).ok()?;
        if suite.files.iter().any(|f| f.path.is_file()) {
            return Some(suite);
        }
    }
    None
}

/// The suites as one: a line counts as covered when any of them covered it.
pub fn merge(suites: impl IntoIterator<Item = CoverageSuite>) -> Option<CoverageSuite> {
    let mut runners: Vec<String> = Vec::new();
    let mut has_branches = false;
    let mut files: BTreeMap<PathBuf, BTreeMap<u32, LineCoverage>> = BTreeMap::new();
    for suite in suites {
        has_branches |= suite.has_branches;
        if !runners.contains(&suite.runner) {
            runners.push(suite.runner);
        }
        for file in suite.files {
            let lines = files.entry(file.path.into_path_buf()).or_default();
            for line in file.lines {
                lines
                    .entry(line.line)
                    .and_modify(|known| {
                        known.hits = known.hits.saturating_add(line.hits);
                        known.branches_total = known.branches_total.max(line.branches_total);
                        known.branches_covered = known.branches_covered.max(line.branches_covered);
                    })
                    .or_insert(line);
            }
        }
    }
    let files = files
        .into_iter()
        .map(|(path, lines)| {
            let lines: Vec<LineCoverage> = lines.into_values().collect();
            FileCoverage {
                path: path.into(),
                lines_total: lines.len() as u32,
                lines_covered: lines.iter().filter(|l| l.hits > 0).count() as u32,
                branches_total: lines.iter().map(|l| l.branches_total).sum(),
                branches_covered: lines.iter().map(|l| l.branches_covered).sum(),
                lines,
            }
        })
        .collect();
    (!runners.is_empty()).then(|| CoverageSuite { runner: runners.join(", "), has_branches, files })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(at: &Path, text: &str) {
        std::fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::fs::write(at, text).unwrap();
    }

    fn of<'a>(suite: &'a CoverageSuite, path: &Path) -> &'a FileCoverage {
        suite.files.iter().find(|f| f.path.as_ref() as &Path == path).unwrap()
    }

    #[test]
    fn the_reports_of_every_module_are_read_together() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        write(&root.join("web/src/a.ts"), "one\ntwo\n");
        write(&root.join("api/a.go"), "package api\n");
        write(&root.join("api/go.mod"), "module example.com/api\n");
        write(&root.join("web/coverage/lcov.info"), "SF:src/a.ts\nDA:1,3\nDA:2,0\nend_of_record\n");
        write(&root.join("api/coverage.out"), "mode: set\nexample.com/api/a.go:1.1,1.9 1 1\n");
        // What a dependency brought along is no report of this run.
        write(&root.join("web/node_modules/x/coverage/lcov.info"), "SF:src/a.ts\nDA:2,1\nend_of_record\n");
        let suite = left_since(root, SystemTime::now() - Duration::from_secs(60)).unwrap();
        let web = of(&suite, &root.join("web/src/a.ts"));
        assert_eq!((web.lines_total, web.lines_covered), (2, 1));
        assert_eq!(of(&suite, &root.join("api/a.go")).lines_covered, 1);
        assert_eq!(suite.files.len(), 2);
    }

    #[test]
    fn a_report_from_before_the_run_says_nothing_about_it() {
        let tmp = tempfile::tempdir().unwrap();
        write(&tmp.path().join("a.ts"), "one\n");
        let report = tmp.path().join("coverage/lcov.info");
        write(&report, "SF:a.ts\nDA:1,1\nend_of_record\n");
        let then = SystemTime::now() - Duration::from_secs(600);
        std::fs::File::options().write(true).open(&report).unwrap().set_modified(then).unwrap();
        assert!(left_since(tmp.path(), SystemTime::now()).is_none());
        assert!(left_since(tmp.path(), then).is_some());
    }

    #[test]
    fn a_line_any_run_covered_is_covered() {
        let line = |line, hits, covered| LineCoverage { line, hits, branches_total: 2, branches_covered: covered };
        let suite = |lines: Vec<LineCoverage>| CoverageSuite {
            runner: "lcov".into(),
            has_branches: true,
            files: vec![FileCoverage {
                path: PathBuf::from("a.ts").into(),
                lines_total: 0,
                lines_covered: 0,
                branches_total: 0,
                branches_covered: 0,
                lines,
            }],
        };
        let both =
            merge([suite(vec![line(0, 1, 1), line(1, 0, 0)]), suite(vec![line(1, 2, 2), line(4, 0, 0)])]).unwrap();
        assert_eq!(both.runner, "lcov");
        assert_eq!(both.files[0].lines, [line(0, 1, 1), line(1, 2, 2), line(4, 0, 0)]);
        assert_eq!((both.files[0].lines_total, both.files[0].lines_covered), (3, 2));
        assert_eq!((both.files[0].branches_total, both.files[0].branches_covered), (6, 3));
        assert!(merge([]).is_none());
    }
}
