//! `.worktreeinclude`: local files (git-ignored settings, SDK pins) a new worktree gets a copy of,
//! together with the dependency folders of [`crate::worktree_deps`].

use crate::Repo;
use crate::cli::run;
use crate::ignore::is_link;
use crate::repo::{gx, tree_of};
use ::ignore::gitignore::{Gitignore, GitignoreBuilder};
use gix::bstr::BStr;
use ide_core::{IdeError, IdeResult};
use std::collections::HashSet;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Component, Path, PathBuf};

const INCLUDE: &str = ".worktreeinclude";
/// Bounds for one file-by-file copy: an include pattern that matches a build tree must not stall
/// a checkout. A listed ignored folder that can be cloned whole is not counted.
const MAX_FILES: usize = 1000;
const MAX_BYTES: u64 = 256 << 20;
const MAX_VISITED: usize = 200_000;

/// Copies the local files `<main_checkout>/.worktreeinclude` lists into `worktree`: files that
/// match its gitignore-style patterns, exist in the main checkout and are not committed there.
/// With [`crate::copy_worktree_dependencies_enabled`], the main checkout's dependency folders
/// are cloned too. Files already in `worktree` are kept. Returns what was copied (absolute, in
/// `worktree`; a cloned folder as itself); what could not be copied is logged.
pub fn copy_worktree_includes(main_checkout: &Path, worktree: &Path) -> IdeResult<Vec<PathBuf>> {
    copy_into_worktree(main_checkout, worktree, crate::copy_worktree_dependencies_enabled())
}

fn copy_into_worktree(main_checkout: &Path, worktree: &Path, dependencies: bool) -> IdeResult<Vec<PathBuf>> {
    let Some(repo) = Repo::discover(main_checkout)? else { return Ok(Vec::new()) };
    if same_dir(repo.root(), worktree) {
        return Ok(Vec::new());
    }
    let (copied, failures) = repo.copy_local(worktree, dependencies)?;
    for failure in failures {
        tracing::warn!("{INCLUDE}: {failure}");
    }
    Ok(copied)
}

/// [`copy_worktree_includes`] from the main checkout of the linked worktree `worktree` is in;
/// nothing for a main checkout or a folder outside Git.
pub fn copy_worktree_includes_from_main(worktree: &Path) -> IdeResult<Vec<PathBuf>> {
    let Some(main) = crate::ref_state::main_worktree(worktree) else { return Ok(Vec::new()) };
    let Some(repo) = Repo::discover(worktree)? else { return Ok(Vec::new()) };
    copy_worktree_includes(&main, repo.root())
}

fn same_dir(a: &Path, b: &Path) -> bool {
    match (dunce::canonicalize(a), dunce::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

impl Repo {
    /// The worktree's include file path and whether it is a regular file on disk.
    pub fn worktree_include(&self) -> IdeResult<(PathBuf, bool)> {
        let path = self.root().join(INCLUDE);
        match fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_file() && !is_link(&meta) => Ok((path, true)),
            Ok(_) => Err(IdeError::invalid(".worktreeinclude is not a regular file")),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok((path, false)),
            Err(error) => Err(error.into()),
        }
    }

    /// After checkout: copies the local files listed in the source worktree's .worktreeinclude
    /// and, with `dependencies`, clones its dependency folders.
    pub fn copy_worktree_config(&self, target: &Path, dependencies: bool) -> IdeResult<()> {
        let (_, failures) = self.copy_local(&self.root().join(target), dependencies)?;
        if failures.is_empty() { Ok(()) } else { Err(IdeError::invalid(failures.join("\n"))) }
    }

    /// [`Self::copy_includes`] when there is a .worktreeinclude, then
    /// [`Self::clone_dependencies`] with `dependencies`.
    fn copy_local(&self, target: &Path, dependencies: bool) -> IdeResult<(Vec<PathBuf>, Vec<String>)> {
        let (mut copied, mut failures) =
            if self.worktree_include()?.1 { self.copy_includes(target)? } else { Default::default() };
        if dependencies {
            let deps = self.clone_dependencies(target)?;
            if !deps.cloned.is_empty() {
                tracing::info!("cloned {} dependency folder(s) into {}", deps.cloned.len(), target.display());
            }
            copied.extend(deps.cloned);
            failures.extend(deps.warning);
        }
        Ok((copied, failures))
    }

    /// Copies what [`Self::local_includes`] finds into `target`; the copied files and the
    /// failures (one line each). A listed ignored folder is cloned whole when the file system
    /// can and `target` has none yet; otherwise it is copied file by file, within the bounds.
    fn copy_includes(&self, target: &Path) -> IdeResult<(Vec<PathBuf>, Vec<String>)> {
        let meta = fs::symlink_metadata(target)?;
        if !meta.is_dir() || is_link(&meta) {
            return Err(IdeError::invalid("worktree location is not a regular directory"));
        }
        let (mut files, folders, mut failures) = self.local_includes()?;
        let root = self.root();
        let mut copied = Vec::new();
        let mut by_file = Vec::new();
        for rel in folders {
            match crate::worktree_deps::clone_into(root, target, Path::new(&rel)) {
                Ok(Some(path)) => copied.push(path),
                Ok(None) => by_file.push(rel),
                Err(error) if error.kind() == ErrorKind::Unsupported => by_file.push(rel),
                Err(error) => failures.push(format!("{rel}: {error}")),
            }
        }
        if !by_file.is_empty() {
            let include = Include::read(&root.join(INCLUDE))?;
            let ignored: HashSet<String> = by_file.iter().map(|rel| format!("{rel}/")).collect();
            let mut walk = Walk::new(root, &include, &ignored, false);
            for rel in &by_file {
                walk.dir(rel);
            }
            files.extend(walk.found.iter().map(PathBuf::from));
            files.sort();
            files.dedup();
        }
        let mut bytes = 0u64;
        let cloned = copied.len();
        for rel in files {
            if copied.len() - cloned >= MAX_FILES || bytes >= MAX_BYTES {
                failures.push(format!("stopped after {} files ({} MiB)", copied.len() - cloned, bytes >> 20));
                break;
            }
            match copy_local_file(root, target, &rel, MAX_BYTES - bytes) {
                Ok(Some(size)) => {
                    bytes += size;
                    copied.push(target.join(&rel));
                }
                Ok(None) => {}
                Err(error) => failures.push(format!("{}: {error}", rel.display())),
            }
        }
        Ok((copied, failures))
    }

    /// The files of this worktree its .worktreeinclude matches that are not in HEAD: untracked
    /// files and staged additions. Folders git leaves untracked as a whole are walked only where
    /// a pattern can match inside them, so an ignored `node_modules` or `target` costs nothing.
    /// An ignored folder a pattern matches as a whole is returned as a folder, not walked.
    fn local_includes(&self) -> IdeResult<(Vec<PathBuf>, Vec<String>, Vec<String>)> {
        let root = self.root();
        let _scope = self.execution_scope();
        let include = Include::read(&root.join(INCLUDE))?;
        let list = |args: &[&str]| -> IdeResult<Vec<String>> {
            let out = run(root, args, None)?;
            Ok(out
                .stdout
                .split(|&byte| byte == 0)
                .filter(|path| !path.is_empty())
                .map(|path| String::from_utf8_lossy(path).into_owned())
                .collect())
        };
        let untracked = list(&["ls-files", "-z", "--others", "--directory", "--no-empty-directory"])?;
        let ignored_dirs: HashSet<String> =
            list(&["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"])?
                .into_iter()
                .filter(|path| path.ends_with('/'))
                .collect();
        let staged =
            list(&["diff", "--cached", "--name-only", "--diff-filter=A", "--no-renames", "--no-ext-diff", "-z"])?;

        let mut walk = Walk::new(root, &include, &ignored_dirs, true);
        for entry in untracked.iter().chain(&staged) {
            match entry.strip_suffix('/') {
                Some(dir) => walk.dir(dir),
                None => walk.file(entry),
            }
        }
        let mut failures = Vec::new();
        if walk.visited >= MAX_VISITED {
            failures.push(format!("stopped looking after {MAX_VISITED} entries"));
        }
        let repo = self.gix()?;
        let head = tree_of(&repo, "HEAD")?;
        let mut files = Vec::new();
        for rel in walk.found {
            let rel = gix::path::from_bstr(BStr::new(rel.as_bytes())).map_err(gx)?.into_owned();
            if let Some(tree) = &head
                && tree.lookup_entry_by_path(&rel).map_err(gx)?.is_some()
            {
                continue;
            }
            files.push(rel);
        }
        files.sort();
        files.dedup();
        Ok((files, walk.folders, failures))
    }
}

/// A parsed .worktreeinclude: the matcher, and where its patterns can reach.
struct Include {
    matcher: Gitignore,
    /// The literal leading folders of each pattern with a `/` (`/.openidea/workflow.toml` →
    /// `.openidea/workflow.toml`, `config/*/local.json` → `config`).
    prefixes: Vec<String>,
    /// A pattern without a literal folder part (`.env`, `*.local.json`, `**/x`) matches at any
    /// depth; it is looked for in folders git does not ignore.
    anywhere: bool,
}

impl Include {
    fn read(path: &Path) -> IdeResult<Self> {
        let text = fs::read_to_string(path)?;
        let mut builder = GitignoreBuilder::new("");
        let (mut prefixes, mut anywhere) = (Vec::new(), false);
        for line in text.lines() {
            let line = line.trim_end();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            builder.add_line(None, line).map_err(|e| IdeError::invalid(format!("{INCLUDE}: {e}")))?;
            if line.starts_with('!') {
                continue;
            }
            let pattern = line.strip_prefix('\\').unwrap_or(line);
            let body = pattern.strip_suffix('/').unwrap_or(pattern);
            if !body.contains('/') || body.starts_with("**/") {
                anywhere = true;
                continue;
            }
            let literal: Vec<&str> = body
                .trim_start_matches('/')
                .split('/')
                .take_while(|part| !part.contains(['*', '?', '[', '\\']))
                .collect();
            if literal.is_empty() {
                anywhere = true;
            } else {
                prefixes.push(literal.join("/"));
            }
        }
        let matcher = builder.build().map_err(|e| IdeError::invalid(format!("{INCLUDE}: {e}")))?;
        Ok(Self { matcher, prefixes, anywhere })
    }

    fn matches(&self, rel: &str, is_dir: bool) -> bool {
        self.matcher.matched_path_or_any_parents(rel, is_dir).is_ignore()
    }

    /// Whether a pattern can match below the folder `dir`; `ignored`: git ignores it.
    fn reaches(&self, dir: &str, ignored: bool) -> bool {
        let under = |a: &str, b: &str| a == b || a.strip_prefix(b).is_some_and(|rest| rest.starts_with('/'));
        (self.anywhere && !ignored)
            || self.matches(dir, true)
            || self.prefixes.iter().any(|prefix| under(prefix, dir) || under(dir, prefix))
    }
}

struct Walk<'a> {
    root: &'a Path,
    include: &'a Include,
    ignored_dirs: &'a HashSet<String>,
    visited: usize,
    found: Vec<String>,
    /// Whether an ignored folder a pattern matches as a whole goes to `folders` (to be cloned)
    /// instead of being walked.
    whole: bool,
    folders: Vec<String>,
}

impl<'a> Walk<'a> {
    fn new(root: &'a Path, include: &'a Include, ignored_dirs: &'a HashSet<String>, whole: bool) -> Self {
        Walk { root, include, ignored_dirs, visited: 0, found: Vec::new(), whole, folders: Vec::new() }
    }

    fn in_ignored(&self, rel: &str) -> bool {
        let dir = format!("{rel}/");
        self.ignored_dirs.iter().any(|ignored| dir.starts_with(ignored.as_str()))
    }

    fn file(&mut self, rel: &str) {
        if self.include.matches(rel, false) && rel.split('/').all(|part| !part.eq_ignore_ascii_case(".git")) {
            self.found.push(rel.to_owned());
        }
    }

    fn dir(&mut self, rel: &str) {
        if self.visited >= MAX_VISITED
            || !self.include.reaches(rel, self.ignored_dirs.contains(&format!("{rel}/")))
            || rel.rsplit('/').next().is_some_and(|name| name.eq_ignore_ascii_case(".git"))
        {
            return;
        }
        let dir = self.root.join(rel);
        // A nested repository keeps its own files.
        if is_nested_repo(&dir) {
            return;
        }
        if self.whole && self.include.matches(rel, true) && self.in_ignored(rel) {
            self.folders.push(rel.to_owned());
            return;
        }
        let Ok(entries) = fs::read_dir(&dir) else { return };
        for entry in entries.flatten() {
            self.visited += 1;
            if self.visited >= MAX_VISITED {
                return;
            }
            let Ok(meta) = fs::symlink_metadata(entry.path()) else { continue };
            if is_link(&meta) {
                continue;
            }
            let Some(name) = entry.file_name().to_str().map(str::to_owned) else { continue };
            let child = format!("{rel}/{name}");
            if meta.is_dir() {
                self.dir(&child);
            } else if meta.is_file() {
                self.file(&child);
            }
        }
    }
}

fn is_nested_repo(dir: &Path) -> bool {
    fs::symlink_metadata(dir.join(".git")).is_ok()
}

fn ordinary_directories(root: &Path, relative: &Path, create: bool) -> io::Result<PathBuf> {
    let mut path = root.to_path_buf();
    for part in relative.components() {
        path.push(part);
        match fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_dir() && !is_link(&meta) => {}
            Ok(_) => return Err(io::Error::new(ErrorKind::AlreadyExists, "path is not a regular directory")),
            Err(error) if create && error.kind() == ErrorKind::NotFound => fs::create_dir(&path)?,
            Err(error) => return Err(error),
        }
    }
    Ok(path)
}

/// Copies `relative` from `source` to `target` unless it is there already, keeping its
/// permissions; the bytes copied, or `None` when nothing was.
fn copy_local_file(source: &Path, target: &Path, relative: &Path, budget: u64) -> io::Result<Option<u64>> {
    if relative.components().any(|part| !matches!(part, Component::Normal(_))) {
        return Ok(None);
    }
    let source_file = source.join(relative);
    let meta = match fs::symlink_metadata(&source_file) {
        Ok(meta) if meta.is_file() && !is_link(&meta) => meta,
        Ok(_) => return Ok(None),
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    if meta.len() > budget {
        return Err(io::Error::new(ErrorKind::FileTooLarge, format!("larger than {} MiB", budget >> 20)));
    }
    let dir = relative.parent().unwrap_or(Path::new(""));
    ordinary_directories(source, dir, false)?;
    let destination = target.join(relative);
    match fs::symlink_metadata(&destination) {
        Ok(_) => return Ok(None),
        Err(error) if error.kind() == ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    let mut temporary = tempfile::NamedTempFile::new_in(ordinary_directories(target, dir, true)?)?;
    io::copy(&mut fs::File::open(source_file)?, &mut temporary)?;
    temporary.as_file().set_permissions(meta.permissions())?;
    match temporary.persist_noclobber(destination) {
        Ok(_) => Ok(Some(meta.len())),
        Err(error) if error.error.kind() == ErrorKind::AlreadyExists => Ok(None),
        Err(error) => Err(error.error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn git(dir: &Path, args: &[&str]) {
        let out = Command::new("git")
            .current_dir(dir)
            .args(["-c", "user.name=a", "-c", "user.email=a@b", "-c", "commit.gpgsign=false"])
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    }

    fn write(root: &Path, rel: &str, text: &str) {
        let path = root.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    /// A main checkout with ignored local files and a linked worktree made before they matter.
    fn fixture() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(tmp.path()).unwrap();
        let main = base.join("main");
        fs::create_dir(&main).unwrap();
        git(&main, &["init", "-q", "-b", "main"]);
        write(&main, ".gitignore", "/global.json\n/.openidea/workflow.toml\n.env\nnode_modules/\ntarget/\n");
        write(&main, "tracked.txt", "committed\n");
        git(&main, &["add", "."]);
        git(&main, &["commit", "-q", "-m", "init"]);
        let wt = base.join("wt");
        git(&main, &["worktree", "add", "-q", "-b", "topic", wt.to_str().unwrap()]);
        (tmp, main, wt)
    }

    fn rels(root: &Path, copied: &[PathBuf]) -> Vec<String> {
        let mut out: Vec<String> =
            copied.iter().map(|p| p.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/")).collect();
        out.sort();
        out
    }

    #[test]
    fn copies_listed_ignored_files_into_a_worktree() {
        let (_tmp, main, wt) = fixture();
        write(&main, ".worktreeinclude", "/global.json\n/.openidea/workflow.toml\n");
        write(&main, "global.json", "{\"sdk\":{\"version\":\"8.0.100\"}}");
        write(&main, ".openidea/workflow.toml", "version = 1\n");
        write(&main, ".env", "not listed");
        let copied = copy_worktree_includes(&main, &wt).unwrap();
        assert_eq!(rels(&wt, &copied), [".openidea/workflow.toml", "global.json"]);
        assert_eq!(fs::read_to_string(wt.join("global.json")).unwrap(), "{\"sdk\":{\"version\":\"8.0.100\"}}");
        assert!(!wt.join(".env").exists());
        // Again: nothing is missing any more.
        assert!(copy_worktree_includes(&main, &wt).unwrap().is_empty());
        // From the worktree itself, through its main checkout.
        fs::remove_file(wt.join("global.json")).unwrap();
        assert_eq!(rels(&wt, &copy_worktree_includes_from_main(&wt).unwrap()), ["global.json"]);
        assert!(copy_worktree_includes_from_main(&main).unwrap().is_empty(), "the main checkout is the source");
    }

    #[test]
    fn keeps_existing_and_committed_files() {
        let (_tmp, main, wt) = fixture();
        write(&main, ".worktreeinclude", "/global.json\ntracked.txt\n");
        write(&main, "global.json", "main");
        write(&wt, "global.json", "own");
        write(&main, "tracked.txt", "local edit");
        assert!(copy_worktree_includes(&main, &wt).unwrap().is_empty());
        assert_eq!(fs::read_to_string(wt.join("global.json")).unwrap(), "own");
        assert_eq!(fs::read_to_string(wt.join("tracked.txt")).unwrap(), "committed\n");
    }

    #[test]
    fn without_an_include_file_nothing_is_copied() {
        let (_tmp, main, wt) = fixture();
        write(&main, "global.json", "main");
        assert!(copy_worktree_includes(&main, &wt).unwrap().is_empty());
        assert!(!wt.join("global.json").exists());
    }

    #[test]
    fn unanchored_patterns_skip_ignored_build_trees_and_honour_negation() {
        let (_tmp, main, wt) = fixture();
        write(&main, ".worktreeinclude", ".env\n*.local.json\n!secret.local.json\n");
        write(&main, ".env", "root");
        write(&main, "app/.env", "nested");
        write(&main, "app/appsettings.local.json", "{}");
        write(&main, "app/secret.local.json", "{}");
        write(&main, "node_modules/pkg/.env", "dependency");
        write(&main, "target/debug/.env", "build output");
        let copied = copy_into_worktree(&main, &wt, false).unwrap();
        assert_eq!(rels(&wt, &copied), [".env", "app/.env", "app/appsettings.local.json"]);
    }

    #[test]
    fn dependency_folders_come_with_the_listed_files_unless_turned_off() {
        let (_tmp, main, wt) = fixture();
        write(&main, ".worktreeinclude", "/global.json\n");
        write(&main, "global.json", "{}");
        write(&main, "node_modules/pkg/index.js", "pkg");
        let copied = copy_into_worktree(&main, &wt, true).unwrap();
        if !wt.join("node_modules").exists() {
            // A file system without clones: the listed files still come.
            assert_eq!(rels(&wt, &copied), ["global.json"]);
            return;
        }
        assert_eq!(rels(&wt, &copied), ["global.json", "node_modules"]);
        assert_eq!(fs::read_to_string(wt.join("node_modules/pkg/index.js")).unwrap(), "pkg");
        // Without an include file the dependencies still come; turned off, nothing does.
        let (_tmp, main, wt) = fixture();
        write(&main, "node_modules/pkg/index.js", "pkg");
        assert!(copy_into_worktree(&main, &wt, false).unwrap().is_empty());
        assert_eq!(rels(&wt, &copy_into_worktree(&main, &wt, true).unwrap()), ["node_modules"]);
    }

    #[test]
    fn a_listed_ignored_folder_is_cloned_whole_beyond_the_file_bounds() {
        let (_tmp, main, wt) = fixture();
        write(&main, ".gitignore", "cache/\n");
        write(&main, "app/keep.txt", "tracked");
        git(&main, &["add", "."]);
        git(&main, &["commit", "-q", "-m", "app"]);
        git(&wt, &["merge", "-q", "main"]);
        write(&main, ".worktreeinclude", "/app/cache/\n");
        for i in 0..MAX_FILES + 5 {
            write(&main, &format!("app/cache/{i}.bin"), "x");
        }
        let copied = copy_into_worktree(&main, &wt, false).unwrap();
        if copied.len() == 1 {
            assert_eq!(rels(&wt, &copied), ["app/cache"]);
            assert_eq!(fs::read_dir(wt.join("app/cache")).unwrap().count(), MAX_FILES + 5);
        } else {
            // A file system without clones: file by file, within the bounds.
            assert_eq!(copied.len(), MAX_FILES);
        }
    }

    #[test]
    fn a_listed_folder_is_copied_whole_and_symlinks_are_skipped() {
        let (_tmp, main, wt) = fixture();
        write(&main, ".worktreeinclude", "/target/config/\n");
        write(&main, "target/config/a.toml", "a");
        write(&main, "target/config/deep/b.toml", "b");
        write(&main, "target/other.txt", "not listed");
        #[cfg(unix)]
        std::os::unix::fs::symlink("/etc/hosts", main.join("target/config/link")).unwrap();
        let copied = copy_worktree_includes(&main, &wt).unwrap();
        assert_eq!(rels(&wt, &copied), ["target/config/a.toml", "target/config/deep/b.toml"]);
        assert!(fs::symlink_metadata(wt.join("target/config/link")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn keeps_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let (_tmp, main, wt) = fixture();
        write(&main, ".worktreeinclude", "/tool.sh\n");
        write(&main, "tool.sh", "#!/bin/sh\n");
        fs::set_permissions(main.join("tool.sh"), fs::Permissions::from_mode(0o750)).unwrap();
        copy_worktree_includes(&main, &wt).unwrap();
        assert_eq!(fs::metadata(wt.join("tool.sh")).unwrap().permissions().mode() & 0o777, 0o750);
    }
}
