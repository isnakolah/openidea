//! What agents left uncommitted in the workspace of a task, noted when a turn ends there. No agent
//! runs while the host is down, so after a restart it tells the person's edits from the agents' work.
//!
//! The notes are a file beside the factory's record. Each file has the hash of what the agents left:
//! one that differs from it was changed by somebody else since. A turn that was cut off leaves its
//! mark, and what it wrote is not taken for the person's.
//!
//! These functions read and write files, ask Git and block.

use super::{by_hand, committer, git, versions};
use ide_core::{IdeError, IdeResult};
use ide_factory::State;
use ide_factory::state::TaskRecord;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

pub const FILE: &str = "left-by-agents.json";
/// The turns of two members can end at the same time.
static WRITING: parking_lot::Mutex<()> = parking_lot::Mutex::new(());

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Look {
    /// The project's folder in the workspace.
    folder: PathBuf,
    /// What agents left there, as paths in the project; no hash for a file they deleted. One that was
    /// committed or put away since stays: it may come back as it was.
    files: BTreeMap<String, Option<String>>,
    /// Members whose turn has not ended.
    at_work: BTreeSet<String>,
}

/// What the record says about the workspace of a task.
#[derive(Clone, Debug)]
pub struct Workspace {
    pub task: u32,
    /// The project's folder in it.
    pub folder: PathBuf,
    /// Where each candidate of the task begins, and its commit.
    pub handed: Vec<(String, String)>,
    /// Files the person is known to have edited.
    pub edited: BTreeSet<String>,
}

impl Workspace {
    pub fn of(state: &State, record: &TaskRecord) -> Option<Self> {
        let folder = record.workspace.path.as_ref()?.0.clone();
        let start = |base: &String| record.start_commit.clone().unwrap_or_else(|| base.clone());
        Some(Self {
            task: record.card.id,
            handed: record.candidates.iter().map(|k| (start(&k.base), k.commit.clone())).collect(),
            edited: edited_in(state, &folder),
            folder,
        })
    }
}

/// The files at `folder` that the record has as edited by hand.
pub fn edited_in(state: &State, folder: &Path) -> BTreeSet<String> {
    let here = state.edits.iter().filter(|e| versions::same(&e.worktree.0, folder));
    here.flat_map(|e| e.files.iter().cloned()).collect()
}

fn read(data: &Path) -> Vec<Look> {
    let read = match std::fs::read(data.join(FILE)) {
        Ok(text) => serde_json::from_slice(&text).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(e.to_string()),
    };
    read.unwrap_or_else(|e| {
        tracing::warn!("factory: reading what agents left: {e}");
        Vec::new()
    })
}

fn look_at(data: &Path, folder: &Path) -> Option<Look> {
    read(data).into_iter().find(|l| versions::same(&l.folder, folder))
}

/// Has `change` make the new look at `folder` out of the last one; `None` forgets it.
fn write(data: &Path, folder: &Path, change: impl FnOnce(Option<Look>) -> Option<Look>) -> IdeResult<()> {
    let _one = WRITING.lock();
    let before = read(data);
    let (here, mut all): (Vec<Look>, Vec<Look>) =
        before.iter().filter(|l| l.folder.is_dir()).cloned().partition(|l| versions::same(&l.folder, folder));
    all.extend(change(here.into_iter().next()));
    all.sort_by(|a, b| a.folder.cmp(&b.folder));
    if all == before {
        return Ok(());
    }
    let text = serde_json::to_vec(&all).map_err(|e| IdeError::internal(e.to_string()))?;
    ide_vfs::write_atomic_private(&data.join(FILE), &text).map(drop)
}

fn or_new(look: Option<Look>, folder: &Path) -> Look {
    look.unwrap_or_else(|| Look { folder: folder.to_path_buf(), files: BTreeMap::new(), at_work: BTreeSet::new() })
}

/// The files with what they hold now. One that can't be read is left out: it is nobody's then.
fn hashed(folder: &Path, files: &BTreeSet<String>) -> BTreeMap<String, Option<String>> {
    files.iter().filter_map(|f| Some((f.clone(), by_hand::hash_of(&folder.join(f)).ok()?))).collect()
}

/// `member` begins a turn at `folder`.
pub fn began(data: &Path, folder: &Path, member: &str) -> IdeResult<()> {
    write(data, folder, |look| {
        let mut look = or_new(look, folder);
        look.at_work.insert(member.to_owned());
        Some(look)
    })
}

/// The turn of `member` at `folder` has ended, and agents have left the files `left`.
pub fn ended(data: &Path, folder: &Path, member: &str, left: &BTreeSet<String>) -> IdeResult<()> {
    let files = hashed(folder, left);
    write(data, folder, |look| {
        let mut look = or_new(look, folder);
        look.at_work.remove(member);
        look.files.extend(files);
        Some(look)
    })
}

/// Those of `files` that are as agents left them, or as a candidate of the task has them: taking a
/// file out of a commit does not change it.
fn by_agents(look: Option<&Look>, at: &Workspace, files: &BTreeSet<String>) -> IdeResult<BTreeSet<String>> {
    let left = |f: &&String| {
        let was = look.and_then(|l| l.files.get(*f));
        was.is_some_and(|was| by_hand::hash_of(&at.folder.join(f)).is_ok_and(|now| now == *was))
    };
    let mut found: BTreeSet<String> = files.iter().filter(left).cloned().collect();
    if found.len() == files.len() {
        return Ok(found);
    }
    let (top, project) = (git::top(&at.folder)?, git::project_folder(&at.folder)?);
    for (base, commit) in at.handed.iter().rev() {
        if git::commit_of(&top, base)?.is_none() || git::commit_of(&top, commit)?.is_none() {
            continue;
        }
        // Only what the candidate changed: the rest of its files were there before the task.
        for d in git::differences(&top, &["--no-renames", base, commit, "--"], None)? {
            let file = git::in_project(&d.path, &project);
            if files.contains(&file) && !found.contains(&file) && committer::has_exactly(&top, &d.path, &d.new)? {
                found.insert(file);
            }
        }
        if found.len() == files.len() {
            break;
        }
    }
    Ok(found)
}

/// Open files at the workspace that are neither in `left` nor known as the person's, but the work of
/// agents all the same.
pub fn also_by_agents(data: &Path, at: &Workspace, left: &BTreeSet<String>) -> IdeResult<BTreeSet<String>> {
    let theirs = by_hand::in_folder(data, &at.folder);
    let mut open: BTreeSet<String> =
        git::uncommitted(&at.folder, &git::project_folder(&at.folder)?)?.into_iter().collect();
    open.retain(|f| !left.contains(f) && !at.edited.contains(f) && !theirs.contains(f));
    if open.is_empty() {
        return Ok(open);
    }
    by_agents(look_at(data, &at.folder).as_ref(), at, &open)
}

/// Settles whose the open files of a workspace are while no agent runs: what differs from the last
/// look is the person's and is noted as that. Returns the files of agents, or `None` when it can't be
/// told: there was no look yet, or a turn was cut off and may have written what is new.
pub fn settle(data: &Path, at: &Workspace) -> IdeResult<Option<BTreeSet<String>>> {
    let look = look_at(data, &at.folder);
    let theirs = by_hand::in_folder(data, &at.folder);
    let open = git::uncommitted(&at.folder, &git::project_folder(&at.folder)?)?;
    let open = open.into_iter().filter(|f| !at.edited.contains(f) && !theirs.contains(f));
    let (mut left, open): (BTreeSet<String>, BTreeSet<String>) = open.partition(|f| versions::is_agreement(f));
    let known = by_agents(look.as_ref(), at, &open)?;
    let new: BTreeSet<String> = open.difference(&known).cloned().collect();
    if !new.is_empty() {
        if look.is_none_or(|l| !l.at_work.is_empty()) {
            write(data, &at.folder, |_| None)?;
            return Ok(None);
        }
        by_hand::add(data, at.task, &at.folder, &new)?;
    }
    left.extend(known);
    let files = hashed(&at.folder, &left);
    write(data, &at.folder, |look| {
        let mut look = or_new(look, &at.folder);
        look.at_work.clear();
        look.files.extend(files);
        Some(look)
    })?;
    Ok(Some(left))
}

/// Files at `folder` that somebody changed after agents left them. Nothing can be said while an agent
/// is at work there.
pub fn changed_since(data: &Path, folder: &Path) -> BTreeSet<String> {
    let Some(look) = look_at(data, folder).filter(|l| l.at_work.is_empty()) else { return BTreeSet::new() };
    let is_other =
        |(file, was): &(String, Option<String>)| !by_hand::hash_of(&folder.join(file)).is_ok_and(|now| now == *was);
    look.files.into_iter().filter(is_other).map(|(file, _)| file).collect()
}

/// A new factory makes its workspaces anew.
pub fn forget(data: &Path) -> IdeResult<()> {
    match std::fs::remove_file(data.join(FILE)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::super::versions::tests::{commit, git_in, project};
    use super::*;

    fn set(files: &[&str]) -> BTreeSet<String> {
        files.iter().map(|f| (*f).to_owned()).collect()
    }

    /// A workspace of task 1 on a branch of its own, and the factory's private folder.
    fn workspace(p: &super::super::versions::tests::Project) -> (PathBuf, Workspace) {
        let (data, folder) = (p.dir.path().join("looks"), p.worktrees.join("factory-1"));
        std::fs::create_dir_all(&data).unwrap();
        git_in(&p.root, &["worktree", "add", "-q", "-b", "factory/1", folder.to_str().unwrap(), "main"]);
        (data, Workspace { task: 1, folder, handed: Vec::new(), edited: BTreeSet::new() })
    }

    #[test]
    fn what_differs_from_the_last_look_is_the_persons() {
        let p = project();
        let (data, at) = workspace(&p);
        for file in ["menu.ts", "order.ts"] {
            std::fs::write(at.folder.join(file), "by an agent\n").unwrap();
        }
        std::fs::remove_file(at.folder.join("a.txt")).unwrap();
        began(&data, &at.folder, "Builder").unwrap();
        ended(&data, &at.folder, "Builder", &set(&["a.txt", "menu.ts", "order.ts"])).unwrap();
        assert_eq!(settle(&data, &at).unwrap(), Some(set(&["a.txt", "menu.ts", "order.ts"])));
        assert!(by_hand::of_task(&data, 1).is_empty() && changed_since(&data, &at.folder).is_empty());

        // Changed, new, and deleted by the person.
        std::fs::write(at.folder.join("menu.ts"), "mine\n").unwrap();
        std::fs::write(at.folder.join("clock.ts"), "mine\n").unwrap();
        assert_eq!(changed_since(&data, &at.folder), set(&["menu.ts"]));
        for _ in 0..2 {
            assert_eq!(settle(&data, &at).unwrap(), Some(set(&["a.txt", "order.ts"])));
            assert_eq!(by_hand::of_task(&data, 1), set(&["clock.ts", "menu.ts"]));
        }

        forget(&data).unwrap();
        forget(&data).unwrap();
        assert!(!data.join(FILE).exists());
    }

    #[test]
    fn a_file_the_person_deleted_is_theirs() {
        let p = project();
        let (data, at) = workspace(&p);
        ended(&data, &at.folder, "Builder", &set(&[])).unwrap();
        std::fs::remove_file(at.folder.join("a.txt")).unwrap();
        assert_eq!(settle(&data, &at).unwrap(), Some(set(&[])));
        assert_eq!(by_hand::of_task(&data, 1), set(&["a.txt"]));
    }

    #[test]
    fn what_a_turn_that_was_cut_off_wrote_is_nobodys() {
        let p = project();
        let (data, at) = workspace(&p);
        std::fs::write(at.folder.join("menu.ts"), "by an agent\n").unwrap();
        assert_eq!(settle(&data, &at).unwrap(), None, "there was no look yet");

        ended(&data, &at.folder, "Builder", &set(&["menu.ts"])).unwrap();
        began(&data, &at.folder, "Tester").unwrap();
        began(&data, &at.folder, "Builder").unwrap();
        ended(&data, &at.folder, "Builder", &set(&["menu.ts"])).unwrap();
        std::fs::write(at.folder.join("order.ts"), "by whom?\n").unwrap();
        for _ in 0..2 {
            assert_eq!(settle(&data, &at).unwrap(), None);
            assert!(by_hand::of_task(&data, 1).is_empty());
        }

        // One that wrote nothing new leaves nothing to ask.
        ended(&data, &at.folder, "Builder", &set(&["menu.ts", "order.ts"])).unwrap();
        began(&data, &at.folder, "Builder").unwrap();
        assert_eq!(settle(&data, &at).unwrap(), Some(set(&["menu.ts", "order.ts"])));
        std::fs::write(at.folder.join("order.ts"), "mine\n").unwrap();
        assert_eq!(settle(&data, &at).unwrap(), Some(set(&["menu.ts"])), "the mark is gone");
    }

    #[test]
    fn a_file_taken_out_of_a_commit_stays_the_agents() {
        let p = project();
        let (data, mut at) = workspace(&p);
        let base = git_in(&at.folder, &["rev-parse", "HEAD"]);
        std::fs::write(at.folder.join("menu.ts"), "by an agent\n").unwrap();
        std::fs::write(at.folder.join("order.ts"), "by an agent\n").unwrap();
        let candidate = commit(&at.folder, "Refuse late orders");
        ended(&data, &at.folder, "Builder", &set(&[])).unwrap();
        git_in(&at.folder, &["reset", "-q", &base]);
        std::fs::write(at.folder.join("order.ts"), "mine\n").unwrap();
        std::fs::write(at.folder.join("a.txt"), "mine\n").unwrap();
        at.handed = vec![(base, candidate)];
        assert_eq!(also_by_agents(&data, &at, &set(&[])).unwrap(), set(&["menu.ts"]));

        // What is known as the person's stays theirs, whatever a candidate has.
        at.edited = set(&["menu.ts"]);
        assert!(also_by_agents(&data, &at, &set(&[])).unwrap().is_empty());
        at.edited.clear();
        by_hand::add(&data, 1, &at.folder, &set(&["menu.ts"])).unwrap();
        assert!(also_by_agents(&data, &at, &set(&[])).unwrap().is_empty());
        assert_eq!(settle(&data, &at).unwrap(), Some(set(&[])));
        assert_eq!(by_hand::of_task(&data, 1), set(&["a.txt", "menu.ts", "order.ts"]));
    }
}
