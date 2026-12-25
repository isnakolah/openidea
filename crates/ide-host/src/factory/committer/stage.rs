//! Makes the commits in a checkout of their own, beside the one of the task, with the project's
//! hooks. Until all of them are made nothing else knows about them.

use super::super::resources::Places;
use super::super::{blocking, checks, confine, git, landing, made, names, saved};
use super::folder;
use super::snapshot::{self, Asked, Place};
use ide_core::error::ErrorKind;
use ide_core::sandbox::Sandbox;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::{TaskRecord, secrets};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

/// The hooks a commit runs.
const HOOKS: &[&str] = &["pre-commit", "prepare-commit-msg", "commit-msg", "post-commit"];
/// How often a commit is tried while its hooks still change files.
const ROUNDS: usize = 3;
/// Lines of a hook's output that go back.
const OUTPUT: usize = 200;
const BY_HOOK: &str = "The project's ";
const REFUSED: &str = " hook refused the commit:";
const TOO_LONG: &str = " hook took longer than 20 minutes and was stopped:";

/// A commit to make: what each of its files is then.
#[derive(Clone, Debug)]
pub(super) struct Planned {
    pub message: String,
    pub entries: BTreeMap<String, git::Entry>,
}

/// Files a hook changed: as they were handed to it, and as they are in the commit.
pub(super) type Hooked = BTreeMap<String, (git::Entry, git::Entry)>;

pub(super) struct Stage {
    top: PathBuf,
    data: PathBuf,
    /// Those the project has.
    hooks: Vec<&'static str>,
    sandbox: Option<Sandbox>,
}

fn stage_of(places: &Places, task: u32) -> PathBuf {
    places.worktrees.join(names::commit_folder(places, task))
}

/// Whether the first line of an error says that a hook of the project refused.
pub(super) fn is_refusal(message: &str) -> bool {
    let first = message.lines().next().unwrap_or_default();
    first.starts_with(BY_HOOK) && (first.ends_with(REFUSED) || first.ends_with(TOO_LONG))
}

/// Nobody is shown this checkout, but what somebody wrote there is kept all the same.
fn keep(data: &Path, top: &Path) -> IdeResult<()> {
    // Its commits are on no branch: they are the task's own work, and the task's folder has that.
    let known: BTreeSet<String> = git::head(top).into_iter().collect();
    if let Some(kept) = saved::keep(data, top, &known, saved::Kind::Commit)? {
        tracing::info!("{}", secrets::mask(&kept.said()));
    }
    Ok(())
}

/// Takes the checkout away, also one that an interruption left. One that can't be saved file by file
/// is moved as it is, and the answer says where to. An error means that it is still there.
pub(super) fn clear(places: &Places, task: u32) -> IdeResult<Option<PathBuf>> {
    let top = stage_of(places, task);
    let Err(why) = keep(&places.data, &top) else {
        git::drop_checkout(&places.root, &top)?;
        return Ok(None);
    };
    tracing::info!("{}", secrets::mask(&why.message));
    // Git locks a checkout until it is complete, and keeps a locked one on its list for ever.
    let _ = git::run(&places.root, &["worktree", "unlock", &top.to_string_lossy()])?;
    let folder = set_aside(&places.data, &top, true).map_err(|e| {
        IdeError::invalid(format!(
            "The folder {} is left over from earlier commits and could not be moved to {}: {}. \
             Move it somewhere else yourself, then try again.",
            top.display(),
            places.data.join(saved::FOLDER).display(),
            e.message.trim_end_matches('.')
        ))
    })?;
    // It is not at its place any more, so this only takes it off Git's list.
    git::drop_checkout(&places.root, &top)?;
    Ok(Some(folder))
}

/// Keeps the whole folder beside what [`saved`] keeps: moved there, or as a copy.
fn set_aside(data: &Path, from: &Path, moves: bool) -> IdeResult<PathBuf> {
    let all = data.join(saved::FOLDER);
    ide_vfs::create_private_dir(&all)?;
    let name = from.file_name().unwrap_or_default().to_string_lossy();
    let is_free = |to: &PathBuf| std::fs::symlink_metadata(to).is_err();
    let mut names = std::iter::once(all.join(&*name)).chain((2..).map(|n: u32| all.join(format!("{name}-{n}"))));
    let to = names.find(is_free).ok_or_else(|| IdeError::internal("no free name"))?;
    if moves {
        match std::fs::rename(from, &to) {
            Ok(()) => {
                saved::mark_whole(&to, saved::Kind::Commit);
                return Ok(to);
            }
            // The project may be on another disk.
            Err(e) if e.kind() == std::io::ErrorKind::CrossesDevices => {}
            Err(e) => return Err(e.into()),
        }
    }
    // It has its name only once it is complete.
    let part = all.join(format!(".{name}.whole"));
    if !is_free(&part) {
        std::fs::remove_dir_all(&part)?;
    }
    let copied = copy_whole(from, &part).and_then(|()| Ok(std::fs::rename(&part, &to)?));
    if let Err(e) = copied {
        let _ = std::fs::remove_dir_all(&part);
        return Err(e);
    }
    if moves {
        // Somebody may have written there while it was copied.
        if !is_same(from, &to)? {
            return Err(IdeError::unavailable(format!(
                "{} changed while it was copied. Both are kept; the copy is {}",
                from.display(),
                to.display()
            )));
        }
        std::fs::remove_dir_all(from)?;
    }
    saved::mark_whole(&to, saved::Kind::Commit);
    Ok(to)
}

/// Links stay links.
fn copy_whole(from: &Path, to: &Path) -> IdeResult<()> {
    let kind = std::fs::symlink_metadata(from)?.file_type();
    if kind.is_dir() {
        std::fs::create_dir(to)?;
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            copy_whole(&entry.path(), &to.join(entry.file_name()))?;
        }
        return Ok(());
    }
    if kind.is_file() {
        std::fs::copy(from, to)?;
        return ide_vfs::sync_file(to);
    }
    #[cfg(unix)]
    if kind.is_symlink() {
        return Ok(std::os::unix::fs::symlink(std::fs::read_link(from)?, to)?);
    }
    Err(IdeError::unavailable(format!("{} can't be copied", from.display())))
}

/// Whether a copy made by [`copy_whole`] holds all of `from`, byte for byte.
fn is_same(from: &Path, to: &Path) -> IdeResult<bool> {
    let Ok(there) = std::fs::symlink_metadata(to) else { return Ok(false) };
    let kind = std::fs::symlink_metadata(from)?.file_type();
    if kind != there.file_type() {
        return Ok(false);
    }
    if kind.is_dir() {
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            if !is_same(&entry.path(), &to.join(entry.file_name()))? {
                return Ok(false);
            }
        }
        return Ok(true);
    }
    if kind.is_symlink() {
        return Ok(std::fs::read_link(from)? == std::fs::read_link(to)?);
    }
    Ok(std::fs::read(from)? == std::fs::read(to)?)
}

/// Two plans can't be made one after the other when a file goes where another one has a folder.
pub(super) fn joined(planned: Vec<Planned>) -> Vec<Planned> {
    let all = || planned.iter().flat_map(|p| &p.entries);
    let gone: BTreeSet<&str> = all().filter(|(_, e)| !e.is_there()).map(|(p, _)| p.as_str()).collect();
    let above = |path: &str| path.match_indices('/').any(|(at, _)| gone.contains(&path[..at]));
    let below = |path: &str| {
        let folder = format!("{path}/");
        gone.range(folder.as_str()..).next().is_some_and(|p| p.starts_with(&folder))
    };
    if planned.len() < 2 || !all().any(|(p, e)| e.is_there() && (above(p) || below(p))) {
        return planned;
    }
    let mut one: Option<Planned> = None;
    for next in planned {
        match &mut one {
            Some(first) => first.entries.extend(next.entries),
            None => one = Some(next),
        }
    }
    one.into_iter().collect()
}

impl Stage {
    /// A fresh checkout of `start`, where [`clear`] made room. That takes it away again too, however
    /// this ends.
    pub async fn open(
        places: &Places,
        record: &TaskRecord,
        place: &Place,
        start: &str,
        cancel: &CancellationToken,
    ) -> IdeResult<Self> {
        let top = stage_of(places, record.card.id);
        let repository = record.card.repository.clone();
        let (root, data) = (places.root.clone(), places.data.clone());
        let (at, from, start) = (top.clone(), place.top.clone(), start.to_owned());
        let hooks = blocking(move || {
            // Undoing the start removes only what is noted, so this comes before Git makes it.
            made::copy_in(&data, &at, false, repository.as_deref())?;
            git::detached(&root, &at, &start)?;
            let set = git::hooks(&from)?;
            // Tools like Husky keep their hooks in a folder of the checkout that Git ignores.
            if set.is_relative() && from.join(&set).is_dir() && !at.join(&set).exists() {
                copy(&from.join(&set), &at.join(&set))?;
            }
            Ok(HOOKS.iter().copied().filter(|hook| at.join(&set).join(hook).is_file()).collect::<Vec<_>>())
        })
        .await?;
        if !hooks.is_empty() {
            let project = top.join(&place.project);
            landing::packages(places, Some(place.top.clone()), &top, &project, cancel).await?;
        }
        let sandbox = confine::member(places, &[], &top);
        Ok(Self { top, data: places.data.clone(), hooks, sandbox })
    }

    /// Makes one commit. `None` when there is nothing in it.
    pub fn commit(
        &self,
        planned: &Planned,
        asked: &Asked<'_>,
        cancel: &CancellationToken,
    ) -> IdeResult<Option<(String, Hooked)>> {
        let made = self.make(planned, asked, cancel);
        if made.is_err()
            && let Err(e) = self.put_back(planned)
        {
            tracing::debug!("the checkout for the commits stays as it is: {}", secrets::mask(&e.message));
        }
        made
    }

    /// Takes out what was put in for a commit that failed, so that only what others wrote is kept.
    fn put_back(&self, planned: &Planned) -> IdeResult<()> {
        let staged = git::differences(&self.top, &["--cached", "--no-renames", "HEAD", "--"], None)?;
        if staged.iter().all(|d| planned.entries.get(&d.path) == Some(&d.new)) {
            // Without `--reset` Git refuses when a file is not as it was put there.
            git::text(&self.top, &["read-tree", "-m", "-u", "HEAD"])?;
        }
        Ok(())
    }

    fn make(
        &self,
        planned: &Planned,
        asked: &Asked<'_>,
        cancel: &CancellationToken,
    ) -> IdeResult<Option<(String, Hooked)>> {
        let top = &self.top;
        if let Err(e) = keep(&self.data, top) {
            let kept = set_aside(&self.data, top, false)?;
            tracing::info!("{} The whole folder is copied to {}", secrets::mask(&e.message), kept.display());
        }
        // What a hook or an installation left behind.
        git::text(top, &["read-tree", "--reset", "-u", "HEAD"])?;
        let before = git::head(top)?;
        snapshot::set_entries(top, None, &planned.entries)?;
        let (there, gone): (Vec<_>, Vec<_>) = planned.entries.iter().partition(|(_, e)| e.is_there());
        for (path, _) in gone {
            folder::remove(top, path)?;
        }
        let there = git::listed(there.iter().map(|(p, _)| p.as_str()));
        git::bytes(top, &["checkout-index", "-u", "-f", "-z", "--stdin"], None, Some(&there))?;
        if git::differences(top, &["--cached", "--no-renames", "HEAD", "--"], None)?.is_empty() {
            return Ok(None);
        }

        let message = PathBuf::from(git::text(top, &["rev-parse", "--absolute-git-dir"])?).join("factory-message");
        std::fs::write(&message, &planned.message)?;
        for round in 1..=ROUNDS {
            let ran = self.run(&message, git::head(top)? != before, cancel)?;
            if ran.timed_out {
                return Err(self.refused(TOO_LONG, &ran));
            }
            // Only files of this commit: a hook may tidy the whole project.
            let changed = git::differences(top, &["--no-renames", "--"], None)?;
            let changed: Vec<&str> =
                changed.iter().map(|d| d.path.as_str()).filter(|p| planned.entries.contains_key(*p)).collect();
            if changed.is_empty() || round == ROUNDS {
                if !ran.passed() {
                    return Err(self.refused(REFUSED, &ran));
                }
                break;
            }
            let add = ["update-index", "--add", "--remove", "--replace", "-z", "--stdin"];
            git::bytes(top, &add, None, Some(&git::listed(changed)))?;
        }

        let made = git::head(top)?;
        if made == before || git::text(top, &["rev-parse", &format!("{made}^@")])? != before {
            return Err(IdeError::unavailable("The commit was not made as it was planned."));
        }
        let hooked = self.hooked(planned, &before, &made, asked)?;
        Ok(Some((made, hooked)))
    }

    /// What is in the commit other than it was planned. A secret among it stops everything.
    fn hooked(&self, planned: &Planned, before: &str, made: &str, asked: &Asked<'_>) -> IdeResult<Hooked> {
        let top = &self.top;
        let open =
            |found: Vec<ide_factory::SecretFound>| found.into_iter().find(|f| !secrets::allowed(f, asked.not_secret));
        let mut hooked = Hooked::new();
        for d in git::differences(top, &["--no-renames", before, made, "--"], None)? {
            let given = planned.entries.get(&d.path).cloned().unwrap_or(d.old);
            if given == d.new {
                continue;
            }
            if d.new.is_there() && d.new.mode != git::MODULE {
                let read = |entry: &git::Entry| -> IdeResult<Option<Vec<u8>>> {
                    Ok(if entry.is_there() { git::contents(top, &[&entry.object])?.pop().flatten() } else { None })
                };
                let (old, new) = (read(&given)?, read(&d.new)?.unwrap_or_default());
                if let Some(found) = open(snapshot::new_secrets(&d.path, old.as_deref(), &new, &BTreeSet::new())) {
                    return Err(IdeError::invalid(format!(
                        "{}, line {} got a secret while the commit was made. Nothing was committed.",
                        d.path,
                        found.line + 1
                    )));
                }
            }
            hooked.insert(d.path, (given, d.new));
        }
        let message = git::text(top, &["log", "-1", "--format=%B", made])?;
        if open(secrets::scan("message", &message)).is_some() {
            return Err(IdeError::invalid("The message of a commit holds a secret. Nothing was committed."));
        }
        Ok(hooked)
    }

    /// Runs `git commit` as the person would: every hook runs.
    fn run(&self, message: &Path, amend: bool, cancel: &CancellationToken) -> IdeResult<checks::Ran> {
        let program = ide_vcs::detected_git_executable().unwrap_or_else(|| PathBuf::from("git"));
        let mut args = vec![program.to_string_lossy().into_owned()];
        // The person's signature is theirs, and nobody is there to unlock it.
        for set in ["commit.gpgSign=false", "maintenance.auto=false", "gc.auto=0", "core.fsmonitor=false"] {
            args.extend(["-c".to_owned(), set.to_owned()]);
        }
        args.extend(git::identity(&self.top)?);
        args.extend(["commit", "-q", "--cleanup=whitespace", "-F"].map(str::to_owned));
        args.push(message.to_string_lossy().into_owned());
        if amend {
            args.push("--amend".to_owned());
        }
        let line = args.iter().map(|a| quoted(a)).collect::<Vec<_>>().join(" ");
        checks::run(&self.top, &line, self.sandbox.as_ref(), checks::TIMEOUT, cancel)
    }

    fn refused(&self, what: &str, ran: &checks::Ran) -> IdeError {
        let output = ran.tail(OUTPUT);
        let output = if output.trim().is_empty() { ran.how() } else { output };
        let message = match self.hooks.as_slice() {
            [] => format!("The commit could not be made:\n{output}"),
            [one] => format!("{BY_HOOK}{one}{what}\n{output}"),
            _ => format!("{BY_HOOK}commit{what}\n{output}"),
        };
        IdeError::new(ErrorKind::InvalidInput, message)
    }
}

fn quoted(arg: &str) -> String {
    let plain = !arg.is_empty() && arg.chars().all(|c| c.is_ascii_alphanumeric() || "-_./=:@+,\\".contains(c));
    match (cfg!(windows), plain && (cfg!(windows) || !arg.contains('\\'))) {
        (_, true) => arg.to_owned(),
        (true, _) => format!("\"{arg}\""),
        (false, _) => format!("'{}'", arg.replace('\'', "'\\''")),
    }
}

fn copy(from: &Path, to: &Path) -> IdeResult<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let to = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy(&entry.path(), &to)?;
        } else {
            std::fs::copy(entry.path(), to)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn planned(message: &str, entries: &[(&str, bool)]) -> Planned {
        let entry = |there: bool| git::Entry {
            mode: if there { "100644" } else { git::NOTHING }.to_owned(),
            object: if there { "1" } else { "0" }.repeat(40),
        };
        let entries = entries.iter().map(|(p, there)| ((*p).to_owned(), entry(*there))).collect();
        Planned { message: message.to_owned(), entries }
    }

    #[test]
    fn a_copy_is_only_the_same_when_every_file_is() {
        let dir = tempfile::tempdir().unwrap();
        let (from, to) = (dir.path().join("from"), dir.path().join("to"));
        std::fs::create_dir_all(from.join("src")).unwrap();
        std::fs::write(from.join("src/a.ts"), "one").unwrap();
        copy_whole(&from, &to).unwrap();
        assert!(is_same(&from, &to).unwrap());
        std::fs::write(from.join("src/a.ts"), "two").unwrap();
        assert!(!is_same(&from, &to).unwrap());
        copy_whole(&from.join("src/a.ts"), &to.join("src/a.ts")).unwrap();
        std::fs::write(from.join("late.ts"), "late").unwrap();
        assert!(!is_same(&from, &to).unwrap());
    }

    #[test]
    fn a_folder_in_place_of_a_file_is_one_commit() {
        let apart = joined(vec![planned("one", &[("a.ts", true)]), planned("two", &[("a", false), ("a-b/c", true)])]);
        assert_eq!(apart.len(), 2);
        let above = joined(vec![planned("one", &[("a/b.ts", true)]), planned("two", &[("a", false)])]);
        assert_eq!((above.len(), above[0].message.as_str(), above[0].entries.len()), (1, "one", 2));
        let below = joined(vec![planned("one", &[("a", true)]), planned("two", &[("a/b/c.ts", false)])]);
        assert_eq!(below.len(), 1);
    }

    #[test]
    fn only_a_hook_says_that_it_was_one() {
        assert!(is_refusal("The project's pre-commit hook refused the commit:\nno"));
        assert!(!is_refusal("src/hooks.ts, line 1 holds a secret.\nThe project's commit hook refused the commit:"));
    }

    #[cfg(not(windows))]
    #[test]
    fn words_with_spaces_stay_together() {
        assert_eq!(quoted("user.name=OpenIDEA Factory"), "'user.name=OpenIDEA Factory'");
        assert_eq!(quoted("it's"), "'it'\\''s'");
        assert_eq!(quoted("/a/b.txt"), "/a/b.txt");
    }
}
