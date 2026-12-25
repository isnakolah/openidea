//! What the factory itself made in the person's repository and beside it: branches, and copies of
//! the project. Each is noted before Git makes it, so that undoing the start removes these and
//! nothing that only has a name like theirs.
//!
//! These functions read and write a file and block.

use super::resources::Places;
use super::{design, git, versions};
use ide_core::{IdeError, IdeResult};
use ide_factory::RepositoryId;
use ide_factory::repositories::elsewhere;
use ide_workspace::workflow;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const FILE: &str = "made.json";
/// Lanes of one factory note things side by side.
static WRITING: parking_lot::Mutex<()> = parking_lot::Mutex::new(());

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Made {
    pub branches: Vec<MadeBranch>,
    pub copies: Vec<MadeCopy>,
    /// The project had no design book when the team was started.
    pub design: bool,
    /// The folder of the copies was not there either.
    pub folder: bool,
    /// The start named the project's Jira site in its workflow file.
    pub site: Option<MadeSite>,
}

/// The workflow file as the start leaves it. Noted before the file is written.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MadeSite {
    /// What was in it; `None` when the start made the file.
    pub before: Option<String>,
    pub text: String,
}

/// Whose the workflow file is now.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum SiteNow {
    /// Nothing of the start is in it any more.
    Gone,
    /// It is as the start left it.
    Ours,
    /// The person changed it since, or gave it to Git.
    Persons,
}

impl MadeSite {
    /// Changes nothing.
    pub fn now(&self, root: &Path) -> IdeResult<SiteNow> {
        let path = root.join(workflow::FILE);
        match std::fs::symlink_metadata(&path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(SiteNow::Gone),
            Err(e) => return Err(e.into()),
            Ok(meta) if !meta.is_file() => return Ok(SiteNow::Persons),
            Ok(_) => {}
        }
        let text = std::fs::read(&path)?;
        if self.before.as_ref().is_some_and(|before| before.as_bytes() == text) {
            return Ok(SiteNow::Gone);
        }
        if text != self.text.as_bytes() {
            return Ok(SiteNow::Persons);
        }
        // In Git's hands with these lines, taking them out would be a change of the person's history.
        let tracked = !git::text(root, &["ls-files", "--", workflow::FILE])?.is_empty();
        let known = tracked
            && (self.before.is_none()
                || git::text(root, &["diff", "--name-only", "--no-ext-diff", "--", workflow::FILE])?.is_empty());
        Ok(if known { SiteNow::Persons } else { SiteNow::Ours })
    }

    /// Takes exactly that out again; `false` when the file stays as the person has it.
    pub fn take_back(&self, root: &Path) -> IdeResult<bool> {
        let path = root.join(workflow::FILE);
        match (self.now(root)?, &self.before) {
            (SiteNow::Gone, _) => {}
            (SiteNow::Persons, _) => return Ok(false),
            (SiteNow::Ours, Some(before)) => ide_vfs::write_atomic(&path, before.as_bytes()).map(drop)?,
            (SiteNow::Ours, None) => {
                std::fs::remove_file(&path)?;
                // Only an empty folder can be removed like this.
                let _ = path.parent().map(std::fs::remove_dir);
            }
        }
        Ok(true)
    }
}

/// The branch of a task, with the worktree it is worked on in.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MadeBranch {
    pub task: u32,
    pub name: String,
    /// The commit it began at.
    pub start: String,
    /// The top of its worktree.
    pub path: PathBuf,
    /// The worktree is complete, also with the change it starts from.
    pub ready: bool,
    /// The repository it is in; `None` is the factory's own project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repository: Option<RepositoryId>,
}

/// A copy of one commit, on no branch.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MadeCopy {
    pub path: PathBuf,
    /// The person works in it. What changes in any other one was made by a check.
    pub persons: bool,
    /// The repository it is a copy of; `None` is the factory's own project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repository: Option<RepositoryId>,
}

impl Made {
    /// Whether the factory made the worktree or the copy at `path`.
    pub fn has(&self, path: &Path) -> bool {
        let mut all = self.branches.iter().map(|b| &b.path).chain(self.copies.iter().map(|c| &c.path));
        all.any(|p| versions::same(p, path))
    }
}

/// What is noted; nothing for a factory that is older than the notes.
pub fn read(data: &Path) -> IdeResult<Made> {
    match std::fs::read(data.join(FILE)) {
        Ok(text) => serde_json::from_slice(&text)
            .map_err(|e| IdeError::internal(format!("The list of what the factory made can't be read: {e}"))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Made::default()),
        Err(e) => Err(e.into()),
    }
}

fn write(data: &Path, made: &Made) -> IdeResult<()> {
    let text = serde_json::to_vec_pretty(made).map_err(|e| IdeError::internal(e.to_string()))?;
    ide_vfs::write_atomic_private(&data.join(FILE), &text).map(drop)
}

fn change(data: &Path, f: impl FnOnce(&mut Made)) -> IdeResult<()> {
    let _writing = WRITING.lock();
    let before = read(data)?;
    let mut made = before.clone();
    f(&mut made);
    if made == before { Ok(()) } else { write(data, &made) }
}

fn is_free(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
}

/// A new factory is about to begin, before anything of it is there. The site its start noted stays
/// noted. Only a start calls this: a factory that is opened or turned on again has its list.
pub fn begin(places: &Places) -> IdeResult<()> {
    let _writing = WRITING.lock();
    let site = read(&places.data).map(|made| made.site).unwrap_or_default();
    let made = Made {
        site,
        design: is_free(&places.root.join(design::FOLDER)),
        folder: is_free(&places.worktrees),
        ..Made::default()
    };
    write(&places.data, &made)
}

/// The project's workflow file; `None` when there is none.
pub fn workflow_file(root: &Path) -> IdeResult<Option<String>> {
    match std::fs::read_to_string(root.join(workflow::FILE)) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// [`copy_in`], of a commit of home.
#[cfg(test)]
pub fn copy(data: &Path, path: &Path, persons: bool) -> IdeResult<()> {
    copy_in(data, path, persons, None)
}

/// Notes the copy of a commit of `repository` that is about to be made at `path`. A folder that is there
/// already is not ours to note.
pub fn copy_in(data: &Path, path: &Path, persons: bool, repository: Option<&str>) -> IdeResult<()> {
    if !is_free(path) {
        return Ok(());
    }
    change(data, |made| {
        made.copies.retain(|c| c.path != path);
        let repository = elsewhere(repository).map(str::to_owned);
        made.copies.push(MadeCopy { path: path.to_path_buf(), persons, repository });
    })
}

pub fn branch(data: &Path, branch: MadeBranch) -> IdeResult<()> {
    change(data, |made| {
        // Two repositories may each have a branch of that name.
        made.branches.retain(|b| (&b.name, &b.repository) != (&branch.name, &branch.repository));
        made.branches.push(branch);
    })
}

#[cfg(test)]
pub(super) mod tests {
    use super::super::versions::tests::{Project, commit, git_in, project};
    use super::*;

    const SITE: &str = "\n\n[jira]\nbase_url = \"https://jira.example.org\"\nproject = \"CRT\"\n";

    /// Notes, as a start does it, that the workflow file is about to become `text`.
    pub fn note(data: &Path, before: Option<&str>, text: &str) {
        let site = MadeSite { before: before.map(str::to_owned), text: text.to_owned() };
        change(data, |made| made.site = Some(site)).unwrap();
    }

    /// A project whose workflow file is `before`, and what a start noted that it will be.
    fn noted(before: Option<&str>) -> (Project, Places, String) {
        let p = project();
        let places = Places {
            root: p.root.clone(),
            data: p.dir.path().join("data"),
            worktrees: p.worktrees.clone(),
            tag: String::new(),
        };
        std::fs::create_dir_all(&places.data).unwrap();
        if let Some(before) = before {
            std::fs::write(p.root.join(workflow::FILE), before).unwrap();
            commit(&p.root, "Our workflow");
        }
        assert_eq!(text(&p).as_deref(), before);
        let wanted = format!("{}{SITE}", before.map_or("version = 1", str::trim_end));
        note(&places.data, before, &wanted);
        (p, places, wanted)
    }

    /// The same after the whole start.
    fn named(before: Option<&str>) -> (Project, MadeSite) {
        let (p, places, wanted) = noted(before);
        begin(&places).unwrap();
        std::fs::write(p.root.join(workflow::FILE), wanted).unwrap();
        let made = read(&places.data).unwrap().site.expect("it is noted");
        (p, made)
    }

    fn text(p: &Project) -> Option<String> {
        workflow_file(&p.root).unwrap()
    }

    const OWN: &str = "# Ours\nversion = 1\n\n[[stage]]\nid = \"build\"\nlabel = \"Build\"\n\n";

    #[test]
    fn a_workflow_file_the_start_made_goes_again() {
        let (p, made) = named(None);
        assert_eq!((made.before.as_ref(), made.now(&p.root).unwrap()), (None, SiteNow::Ours));
        // Once more after a cut-off.
        assert!(made.take_back(&p.root).unwrap() && made.take_back(&p.root).unwrap());
        assert_eq!(text(&p), None);
        assert!(p.root.join(".openidea/factory/plan.md").exists());
    }

    #[test]
    fn a_site_the_start_added_goes_and_the_persons_text_is_as_before() {
        let (p, made) = named(Some(OWN));
        assert!(made.take_back(&p.root).unwrap() && made.take_back(&p.root).unwrap());
        assert_eq!(text(&p).as_deref(), Some(OWN), "to the last line end");
        assert_eq!(git_in(&p.root, &["status", "--porcelain"]), "");
    }

    #[test]
    fn a_workflow_file_the_person_changed_since_stays() {
        for before in [None, Some(OWN)] {
            let (p, made) = named(before);
            let mine = format!("{}\n[worktree]\nauto = true\n", made.text);
            std::fs::write(p.root.join(workflow::FILE), &mine).unwrap();
            assert!(!made.take_back(&p.root).unwrap());
            assert_eq!(text(&p), Some(mine));

            // Unchanged, but committed by the person.
            let (p, made) = named(before);
            commit(&p.root, "The team's site");
            assert!(!made.take_back(&p.root).unwrap());
            assert_eq!(text(&p), Some(made.text));
        }
    }

    #[test]
    fn a_stop_anywhere_in_the_start_leaves_a_note_that_is_true() {
        for before in [None, Some(OWN)] {
            // Before the file is written.
            let (p, places, wanted) = noted(before);
            let site = || read(&places.data).unwrap().site.expect("it is noted");
            assert_eq!(site().now(&p.root).unwrap(), SiteNow::Gone);
            assert!(site().take_back(&p.root).unwrap());
            assert_eq!(text(&p).as_deref(), before);

            // After the list was begun: it is new, and still has the note.
            let stale = MadeCopy { path: places.worktrees.join("check-9"), persons: false, repository: None };
            change(&places.data, |made| made.copies.push(stale)).unwrap();
            let earlier = site();
            begin(&places).unwrap();
            assert_eq!(site(), earlier);
            assert!(read(&places.data).unwrap().copies.is_empty());
            assert_eq!(site().now(&p.root).unwrap(), SiteNow::Gone);

            // After the file.
            std::fs::write(p.root.join(workflow::FILE), &wanted).unwrap();
            assert_eq!(site().now(&p.root).unwrap(), SiteNow::Ours);
            assert!(site().take_back(&p.root).unwrap());
            assert_eq!(text(&p).as_deref(), before, "to the last line end");
        }
    }

    #[test]
    fn only_what_was_not_there_is_noted() {
        let dir = tempfile::tempdir().unwrap();
        let places = Places {
            root: dir.path().join("orders"),
            data: dir.path().join("data"),
            worktrees: dir.path().join("orders.worktrees"),
            tag: String::new(),
        };
        std::fs::create_dir_all(places.root.join(design::FOLDER)).unwrap();
        std::fs::create_dir_all(&places.data).unwrap();
        assert_eq!(read(&places.data).unwrap(), Made::default());
        begin(&places).unwrap();
        let persons = places.worktrees.join("check-1");
        std::fs::create_dir_all(&persons).unwrap();
        copy(&places.data, &persons, false).unwrap();
        copy(&places.data, &places.worktrees.join("check-2"), false).unwrap();
        copy(&places.data, &places.worktrees.join("check-2"), false).unwrap();
        let made = read(&places.data).unwrap();
        assert_eq!((made.design, made.folder), (false, true));
        assert_eq!(
            made.copies,
            [MadeCopy { path: places.worktrees.join("check-2"), persons: false, repository: None }]
        );

        std::fs::write(places.data.join(FILE), "{").unwrap();
        assert!(read(&places.data).is_err(), "what can't be read is not nothing");
        assert!(copy(&places.data, &places.worktrees.join("check-3"), false).is_err());
    }

    #[test]
    fn a_branch_name_is_noted_once_in_each_repository() {
        let dir = tempfile::tempdir().unwrap();
        // As it was written before there was more than one repository.
        let old = r#"{"branches":[{"task":1,"name":"feature/CRT-840","start":"a","path":"/w/1","ready":true}],
            "copies":[{"path":"/w/check-1","persons":false}]}"#;
        std::fs::write(dir.path().join(FILE), old).unwrap();
        let there = MadeBranch {
            task: 2,
            name: "feature/CRT-840".into(),
            start: "b".into(),
            path: "/p/2".into(),
            ready: false,
            repository: Some("payments".into()),
        };
        branch(dir.path(), there.clone()).unwrap();
        branch(dir.path(), MadeBranch { ready: true, ..there }).unwrap();
        copy_in(dir.path(), &dir.path().join("check-orders-2"), false, Some("payments")).unwrap();
        copy_in(dir.path(), &dir.path().join("check-3"), false, Some("home")).unwrap();
        let made = read(dir.path()).unwrap();
        let noted: Vec<_> = made.branches.iter().map(|b| (b.task, b.repository.as_deref(), b.ready)).collect();
        assert_eq!(noted, [(1, None, true), (2, Some("payments"), true)]);
        let copies: Vec<_> = made.copies.iter().map(|c| c.repository.as_deref()).collect();
        assert_eq!(copies, [None, Some("payments"), None]);
        assert!(made.has(Path::new("/p/2")) && !made.has(Path::new("/p/3")));
    }
}
