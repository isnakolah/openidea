//! Which copy of the files a session works with, for debuggers that find a breakpoint by the name of
//! its class or module: every worktree of a repository has the same names. java-debug also answers
//! with the project's files, since the language server it runs in has imported only the project.

use ide_core::project_roots::worktree_common_dir;
use serde::Deserialize;
use serde_json::Value;
use std::path::{Path, PathBuf};

/// `extra_json` key naming the copy a session belongs to; IDE-side, never sent to the adapter.
const KEY: &str = "__openideaPlace";

#[derive(Debug, Deserialize)]
pub(crate) struct SourcePlace {
    project: PathBuf,
    /// The project itself for a session of the project.
    worktree: PathBuf,
    /// `project` with its links resolved, as a debugger may name it.
    #[serde(skip)]
    resolved_project: Option<PathBuf>,
    #[serde(skip)]
    checkout: Option<Checkout>,
}

/// A working tree of a Git repository.
#[derive(Debug, PartialEq)]
struct Checkout {
    root: PathBuf,
    repository: PathBuf,
}

impl Checkout {
    fn of(path: &Path) -> Option<Self> {
        // `jdt://…` and other addresses that are no files.
        if !path.is_absolute() {
            return None;
        }
        let root = path.ancestors().find(|dir| dir.join(".git").exists())?;
        let git = root.join(".git");
        let repository = if git.is_dir() { git } else { worktree_common_dir(root)? };
        Some(Self { root: ide_core::canonicalize(root).ok()?, repository: ide_core::canonicalize(repository).ok()? })
    }
}

impl SourcePlace {
    pub fn take(arguments: &mut Value) -> Option<Self> {
        let place = arguments.as_object_mut()?.remove(KEY)?;
        let mut place: Self = serde_json::from_value(place).ok()?;
        place.resolved_project = ide_core::canonicalize(&place.project).ok().filter(|p| *p != place.project);
        place.checkout = Checkout::of(&place.worktree);
        Some(place)
    }

    pub fn is_worktree(&self) -> bool {
        self.worktree != self.project
    }

    /// Whether a breakpoint in `path` is for this session: not when it is in another copy of these
    /// files. Asked each time, as worktrees come while a session runs.
    pub fn takes(&self, path: &Path) -> bool {
        if path.starts_with(&self.project) && !path.starts_with(&self.worktree) {
            return false;
        }
        match (&self.checkout, Checkout::of(path)) {
            (Some(own), Some(at)) => at.repository != own.repository || at.root == own.root,
            _ => true,
        }
    }

    /// The worktree's own copy of the project's file `path`, when it has one.
    pub fn own(&self, path: &Path) -> Option<PathBuf> {
        if !self.is_worktree() || path.starts_with(&self.worktree) {
            return None;
        }
        let relative = path
            .strip_prefix(&self.project)
            .ok()
            .or_else(|| path.strip_prefix(self.resolved_project.as_ref()?).ok())?;
        Some(self.worktree.join(relative)).filter(|own| own.is_file())
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use serde_json::json;

    /// `.git` of a project and of a worktree of it, as Git writes them.
    pub(crate) fn link_worktree(project: &Path, worktree: &Path) {
        let own = project.join(".git/worktrees").join(worktree.file_name().unwrap());
        std::fs::create_dir_all(&own).unwrap();
        std::fs::create_dir_all(worktree).unwrap();
        std::fs::write(own.join("commondir"), "../..\n").unwrap();
        std::fs::write(worktree.join(".git"), format!("gitdir: {}\n", own.display())).unwrap();
    }

    fn place(project: &Path, worktree: &Path) -> SourcePlace {
        let roots = json!({ "project": project, "worktree": worktree });
        let mut arguments = json!({ KEY: roots, "port": 5005 });
        let place = SourcePlace::take(&mut arguments).unwrap();
        assert_eq!(arguments, json!({ "port": 5005 }), "never sent to the adapter");
        place
    }

    #[test]
    fn a_file_of_the_project_becomes_the_worktrees_copy_of_it() {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("orders");
        let inside = project.join(".worktrees/CRT-733");
        let beside = dir.path().join("CRT-734");
        for root in [&project, &inside, &beside] {
            std::fs::create_dir_all(root.join("src")).unwrap();
            std::fs::write(root.join("src/Order.java"), "class Order {}").unwrap();
        }
        std::fs::write(project.join("src/Old.java"), "class Old {}").unwrap();
        for worktree in [&inside, &beside] {
            let place = place(&project, worktree);
            let own = worktree.join("src/Order.java");
            assert_eq!(place.own(&project.join("src/Order.java")), Some(own.clone()));
            assert_eq!(place.own(&own), None, "already there");
            assert_eq!(place.own(&project.join("src/Old.java")), None, "the worktree has no such file");
            assert_eq!(place.own(Path::new("jdt://contents/java.base/java.util/List.class")), None);
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_project_named_through_a_link_is_known_by_its_real_path_too() {
        let dir = tempfile::tempdir().unwrap();
        let real = ide_core::canonicalize(dir.path()).unwrap().join("real");
        let (link, worktree) = (dir.path().join("orders"), dir.path().join("CRT-733"));
        for root in [&real, &worktree] {
            std::fs::create_dir_all(root).unwrap();
            std::fs::write(root.join("Order.java"), "class Order {}").unwrap();
        }
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let place = place(&link, &worktree);
        assert_eq!(place.own(&real.join("Order.java")), Some(worktree.join("Order.java")));
    }

    #[test]
    fn each_copy_takes_only_its_own_breakpoints() {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("orders");
        let (inside, beside) = (project.join(".worktrees/CRT-733"), dir.path().join("CRT-734"));
        let copies = [&project, &inside, &beside];
        for worktree in [&inside, &beside] {
            link_worktree(&project, worktree);
        }
        for own in copies {
            let place = place(&project, own);
            for copy in copies {
                assert_eq!(place.takes(&copy.join("src/Order.java")), copy == own, "{copy:?} in {own:?}");
            }
            assert!(place.takes(&dir.path().join("prices/Price.java")), "a file of no copy");
            assert!(place.takes(Path::new("jdt://contents/java.base/java.util/List.class")));
        }
        assert_eq!(place(&project, &project).own(&project.join("src/Order.java")), None);
    }

    #[test]
    fn a_worktree_that_comes_later_and_another_repository_are_told_apart() {
        let dir = tempfile::tempdir().unwrap();
        let (project, prices) = (dir.path().join("orders"), dir.path().join("prices"));
        for repository in [&project, &prices] {
            std::fs::create_dir_all(repository.join(".git")).unwrap();
        }
        let place = place(&project, &project);
        let (late, theirs) = (dir.path().join("CRT-735"), dir.path().join("prices-2"));
        link_worktree(&project, &late);
        link_worktree(&prices, &theirs);
        assert!(!place.takes(&late.join("src/Order.java")));
        assert!(place.takes(&prices.join("src/Price.java")));
        assert!(place.takes(&theirs.join("src/Price.java")), "a worktree of another repository is no copy");
    }

    #[test]
    fn without_git_a_worktree_still_leaves_the_projects_breakpoints() {
        let place = place(Path::new("/work/orders"), Path::new("/work/CRT-733"));
        assert!(place.takes(Path::new("/work/CRT-733/src/Order.java")));
        assert!(!place.takes(Path::new("/work/orders/src/Order.java")));
    }
}
