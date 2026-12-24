//! What the person changed in the workspaces of the tasks. What they save through the IDE is noted at
//! once: an agent may be at work beside them, and only a look at the folder after its turn would come
//! too late to tell their files from its own. What a look finds is noted too.
//!
//! The list is a file beside the factory's record, so it is there again after the host was started
//! anew. A file counts as the person's as long as it is as they left it.
//!
//! These functions read and write files and block.

use super::{git, versions};
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

pub const FILE: &str = "by-hand.json";
/// Two files can be saved at the same time.
static WRITING: parking_lot::Mutex<()> = parking_lot::Mutex::new(());

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Save {
    task: u32,
    /// The project's folder in the workspace.
    folder: PathBuf,
    /// The file as a path in the project.
    file: String,
    /// None when they deleted it.
    hash: Option<String>,
}

impl Save {
    fn stands(&self) -> bool {
        // One that can't be read may still be as they left it.
        !hash_of(&self.folder.join(&self.file)).is_ok_and(|now| now != self.hash)
    }
}

/// What the file at `path` holds, as a hash; `None` when it is not there. A link is not followed.
pub fn hash_of(path: &Path) -> IdeResult<Option<String>> {
    use std::io::ErrorKind::{NotADirectory, NotFound};
    let meta = match std::fs::symlink_metadata(path) {
        Err(e) if matches!(e.kind(), NotFound | NotADirectory) => return Ok(None),
        read => read?,
    };
    let mut hash = blake3::Hasher::new();
    if meta.is_symlink() {
        hash.update(b"link\0").update(std::fs::read_link(path)?.as_os_str().as_encoded_bytes());
    } else {
        std::io::copy(&mut std::fs::File::open(path)?, &mut hash)?;
    }
    Ok(Some(hash.finalize().to_hex().to_string()))
}

fn read(data: &Path) -> IdeResult<Vec<Save>> {
    match std::fs::read(data.join(FILE)) {
        Ok(text) => serde_json::from_slice(&text).map_err(|e| IdeError::internal(e.to_string())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(e.into()),
    }
}

/// When the list with this file name was set aside, in ms; `None` for any other file.
fn set_aside_at(name: &str) -> Option<u64> {
    name.strip_prefix("by-hand.unreadable-")?.strip_suffix(".json")?.parse().ok()
}

/// Whether a file of this name is a list that could not be read.
pub fn is_set_aside(name: &str) -> bool {
    set_aside_at(name).is_some()
}

/// The lists that could not be read, each with the moment it was set aside.
fn set_aside(data: &Path) -> IdeResult<Vec<(u64, PathBuf)>> {
    let entries = match std::fs::read_dir(data) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        read => read?,
    };
    let mut all = Vec::new();
    for entry in entries {
        let entry = entry?;
        if let Some(at) = set_aside_at(&entry.file_name().to_string_lossy()) {
            all.push((at, entry.path()));
        }
    }
    Ok(all)
}

/// Keeps a list that can't be read beside the new one.
fn put_aside(data: &Path) -> IdeResult<()> {
    let mut at = super::now_ms() as u64;
    let to = loop {
        let to = data.join(format!("by-hand.unreadable-{at}.json"));
        if !to.exists() {
            break to;
        }
        at += 1;
    };
    Ok(std::fs::rename(data.join(FILE), to)?)
}

/// Whether nobody can tell whose one of `paths` is, because a list was damaged. A file that changed
/// after its list was set aside is known again: the person's saves are noted since.
pub fn unsure(data: &Path, paths: impl IntoIterator<Item = PathBuf>) -> bool {
    let (Ok(_), Ok(aside)) = (read(data), set_aside(data)) else { return true };
    let Some(newest) = aside.into_iter().map(|(at, _)| at).max() else { return false };
    let changed_at = |path: &Path| {
        let changed = std::fs::symlink_metadata(path).and_then(|m| m.modified()).ok()?;
        Some(changed.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis())
    };
    paths.into_iter().any(|path| changed_at(&path).is_none_or(|at| at <= u128::from(newest)))
}

/// Notes the file at `path`, which the person has just saved, when it is in one of the `workspaces`.
pub fn note(data: &Path, workspaces: &[(u32, PathBuf)], path: &Path) -> IdeResult<()> {
    let (Some(dir), Some(name)) = (path.parent(), path.file_name()) else { return Ok(()) };
    let path = ide_core::canonicalize(dir)?.join(name);
    let Some(top) = path.ancestors().skip(1).find(|dir| dir.join(".git").exists()) else { return Ok(()) };
    let of = workspaces.iter().find_map(|(task, folder)| {
        let project = ide_core::canonicalize(folder).ok()?.strip_prefix(top).ok()?.to_path_buf();
        Some((*task, folder, slashed(&project)))
    });
    let (Some((task, folder, project)), Ok(rel)) = (of, path.strip_prefix(top)) else { return Ok(()) };
    let file = git::in_project(&slashed(rel), &project);
    keep(data, vec![Save { task, folder: folder.clone(), file, hash: hash_of(&path)? }])
}

/// Notes `files` of the workspace at `folder`, paths in the project, as the person's.
pub fn add(data: &Path, task: u32, folder: &Path, files: &BTreeSet<String>) -> IdeResult<()> {
    let save = |file: &String| {
        let hash = hash_of(&folder.join(file))?;
        Ok(Save { task, folder: folder.to_path_buf(), file: file.clone(), hash })
    };
    keep(data, files.iter().map(save).collect::<IdeResult<_>>()?)
}

fn keep(data: &Path, saves: Vec<Save>) -> IdeResult<()> {
    let _one = WRITING.lock();
    let mut all = match read(data) {
        Ok(all) => all,
        Err(e) => {
            tracing::warn!("factory: reading what the person saved: {}", e.message);
            put_aside(data)?;
            Vec::new()
        }
    };
    if saves.iter().all(|s| all.contains(s)) {
        return Ok(());
    }
    let again = |s: &Save| saves.iter().any(|n| n.file == s.file && versions::same(&n.folder, &s.folder));
    all.retain(|s| s.folder.is_dir() && !again(s));
    all.extend(saves);
    let text = serde_json::to_vec(&all).map_err(|e| IdeError::internal(e.to_string()))?;
    ide_vfs::write_atomic_private(&data.join(FILE), &text).map(drop)
}

fn slashed(path: &Path) -> String {
    path.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/")
}

fn standing(data: &Path, of: impl Fn(&Save) -> bool) -> BTreeSet<String> {
    let all = read(data).unwrap_or_else(|e| {
        tracing::warn!("factory: reading what the person saved: {}", e.message);
        Vec::new()
    });
    all.into_iter().filter(|s| of(s) && s.stands()).map(|s| s.file).collect()
}

/// The files of `task` that are still as the person left them, as paths in the project.
pub fn of_task(data: &Path, task: u32) -> BTreeSet<String> {
    standing(data, |s| s.task == task)
}

/// Those in the workspace at `folder`.
pub fn in_folder(data: &Path, folder: &Path) -> BTreeSet<String> {
    standing(data, |s| versions::same(&s.folder, folder))
}

/// A new factory counts its tasks from one again.
pub fn forget(data: &Path) -> IdeResult<()> {
    let aside = set_aside(data)?.into_iter().map(|(_, path)| path);
    for path in std::iter::once(data.join(FILE)).chain(aside) {
        match std::fs::remove_file(path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
            _ => {}
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A checkout with the project in its folder `api`, and the factory's private folder.
    fn workspace() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let (data, folder) = (dir.path().join("data"), dir.path().join("factory-4/api"));
        for made in [&data, &folder.join("src")] {
            std::fs::create_dir_all(made).unwrap();
        }
        std::fs::write(dir.path().join("factory-4/.git"), "gitdir: elsewhere\n").unwrap();
        (dir, data, folder)
    }

    fn set(files: &[&str]) -> BTreeSet<String> {
        files.iter().map(|f| (*f).to_owned()).collect()
    }

    #[test]
    fn a_file_is_the_persons_while_it_is_as_they_saved_it() {
        let (_dir, data, folder) = workspace();
        let all = [(4, folder.clone())];
        let clock = folder.join("src/clock.ts");
        std::fs::write(&clock, "mine\n").unwrap();
        note(&data, &all, &clock).unwrap();
        let readme = folder.with_file_name("README.md");
        std::fs::write(&readme, "beside the project\n").unwrap();
        note(&data, &all, &readme).unwrap();
        assert_eq!(of_task(&data, 4), set(&["../README.md", "src/clock.ts"]));
        assert_eq!(in_folder(&data, &folder), of_task(&data, 4));
        assert!(of_task(&data, 5).is_empty() && in_folder(&data, &data).is_empty());

        // An agent went on in it: nobody can call that the person's any more.
        std::fs::write(&clock, "mine and more\n").unwrap();
        assert_eq!(of_task(&data, 4), set(&["../README.md"]));
        // They save it again, which replaces what was known.
        note(&data, &all, &clock).unwrap();
        assert!(of_task(&data, 4).contains("src/clock.ts"));
        assert_eq!(read(&data).unwrap().len(), 2);

        forget(&data).unwrap();
        forget(&data).unwrap();
        assert!(of_task(&data, 4).is_empty());
    }

    #[test]
    fn a_deleted_file_and_a_list_from_before_are_read() {
        let (_dir, data, folder) = workspace();
        let clock = folder.join("src/clock.ts");
        std::fs::write(&clock, "mine\n").unwrap();
        let hash = blake3::hash(b"mine\n").to_hex().to_string();
        let before = serde_json::json!([{ "task": 4, "folder": folder, "file": "src/clock.ts", "hash": hash }]);
        std::fs::write(data.join(FILE), before.to_string()).unwrap();
        assert_eq!(of_task(&data, 4), set(&["src/clock.ts"]));

        std::fs::remove_file(&clock).unwrap();
        assert!(of_task(&data, 4).is_empty());
        add(&data, 4, &folder, &set(&["src/clock.ts"])).unwrap();
        assert_eq!(of_task(&data, 4), set(&["src/clock.ts"]));
        std::fs::write(&clock, "by an agent\n").unwrap();
        assert!(of_task(&data, 4).is_empty());
    }

    #[test]
    fn a_file_that_cannot_be_read_stays_the_persons() {
        let (_dir, data, folder) = workspace();
        let clock = folder.join("src/clock.ts");
        std::fs::write(&clock, "mine\n").unwrap();
        add(&data, 4, &folder, &set(&["src/clock.ts"])).unwrap();
        // A folder has no bytes to read.
        std::fs::remove_file(&clock).unwrap();
        std::fs::create_dir(&clock).unwrap();
        assert!(hash_of(&clock).is_err());
        assert_eq!(of_task(&data, 4), set(&["src/clock.ts"]));
    }

    #[test]
    fn a_damaged_list_is_set_aside_and_files_from_before_are_unsure() {
        use std::time::{Duration, UNIX_EPOCH};
        let (_dir, data, folder) = workspace();
        let (clock, menu) = (folder.join("src/clock.ts"), folder.join("src/menu.ts"));
        for path in [&clock, &menu] {
            std::fs::write(path, "mine\n").unwrap();
        }
        let unsure_of = |path: &Path| unsure(&data, [path.to_path_buf()]);
        assert!(!unsure_of(&clock));
        let damaged = b"[{\"task\":4,\"fold\xff";
        std::fs::write(data.join(FILE), damaged).unwrap();
        assert!(unsure_of(&clock));

        add(&data, 4, &folder, &set(&["src/menu.ts"])).unwrap();
        assert_eq!(of_task(&data, 4), set(&["src/menu.ts"]));
        let aside = set_aside(&data).unwrap();
        assert_eq!(aside.len(), 1);
        assert_eq!(std::fs::read(&aside[0].1).unwrap(), damaged);

        let changed = |ms: u64| {
            let file = std::fs::File::options().write(true).open(&clock).unwrap();
            file.set_modified(UNIX_EPOCH + Duration::from_millis(ms)).unwrap();
        };
        changed(aside[0].0);
        assert!(unsure_of(&clock));
        changed(aside[0].0 + 1000);
        assert!(!unsure_of(&clock));
        std::fs::remove_file(&clock).unwrap();
        assert!(unsure_of(&clock));

        forget(&data).unwrap();
        assert!(set_aside(&data).unwrap().is_empty() && !data.join(FILE).exists());
        assert!(!unsure_of(&clock));
    }

    #[test]
    fn a_file_outside_the_workspaces_is_not_noted() {
        let (dir, data, folder) = workspace();
        let other = dir.path().join("orders");
        std::fs::create_dir_all(other.join(".git")).unwrap();
        for path in [other.join("a.ts"), dir.path().join("loose.ts")] {
            std::fs::write(&path, "mine\n").unwrap();
            note(&data, &[(4, folder.clone())], &path).unwrap();
        }
        assert!(!data.join(FILE).exists());
    }
}
