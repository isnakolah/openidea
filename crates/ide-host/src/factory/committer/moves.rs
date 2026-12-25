//! Carries out what the person decided about a file or a message. Each way can be gone again from the
//! start: what an interruption left half done is recognised in Git and in the folder.
//!
//! A file goes out of the folder in this order: its copy on a hidden ref that names the move, the patch
//! for its new task, then the project's version in its place. The record hears of it last.

use super::super::{blocking, by_hand, git};
use super::snapshot::{self, Place};
use super::stage::{Hooked, Planned};
use super::{Bench, Case, Check, Step, Style, Watch, Whose, advance, bring, facts_of, folder, folder_of, sheet, shown};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::commits::{self, Grouped};
use ide_factory::engine::commits::{Recommitted, patch_file};
use ide_factory::{CommitFileState, CommitSheet, LeftDecision, PlannedCommit, SheetFile, SheetMove};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::sync::Arc;

const UNDO: &str = "undo-";
/// Names the copy that is made before a file goes in. The one [`put_away`] makes has the plain id.
const INCLUDE: &str = "include-";

enum Way {
    /// Git is as it should be.
    Stay,
    /// To commits that were there before.
    Back(String),
    Anew {
        start: String,
        planned: Vec<Planned>,
        except: BTreeSet<String>,
    },
}

/// A file of the move with the names it has or had.
struct Named {
    file: SheetFile,
    decision: LeftDecision,
}

impl Named {
    fn paths(&self) -> impl Iterator<Item = &String> {
        [Some(&self.file.path), self.file.from.as_ref()].into_iter().flatten()
    }
}

fn find<'a>(sheet: &'a CommitSheet, path: &str) -> Option<&'a SheetFile> {
    let committed = sheet.commits.iter().flat_map(|k| &k.files);
    sheet.left.iter().map(|l| &l.file).chain(committed).find(|f| f.path == path)
}

fn name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

pub(super) async fn carry_out(
    bench: &Bench,
    case: &Arc<Case>,
    moves: Vec<SheetMove>,
    cancel: &CancellationToken,
) -> IdeResult<(Recommitted, BTreeMap<String, String>)> {
    let sheet = case.record.sheet.clone().ok_or_else(|| IdeError::not_found("There is no hand-over any more."))?;
    let first = moves.first().ok_or_else(|| IdeError::not_found("There is no such move any more."))?;
    let (id, decision, before) = (first.id.clone(), first.decision, first.before.clone());
    let worded = sheet.commits.iter().position(|k| k.commit == first.path);
    let named: Vec<Named> = moves
        .iter()
        .map(|m| {
            let known = find(&sheet, &m.path).or_else(|| find(m.before.as_ref()?, &m.path)).cloned();
            let bare = || SheetFile {
                path: m.path.clone(),
                from: None,
                state: CommitFileState::Modified,
                added: 0,
                removed: 0,
            };
            Named { file: known.unwrap_or_else(bare), decision: m.decision }
        })
        .collect();

    let (c, places, watch, whose) = (case.clone(), bench.places.clone(), bench.watch.clone(), bench.whose.clone());
    let old = sheet.clone();
    let (place, way, named) = blocking(move || {
        let place = c.place(&places, &folder_of(&c.record)?)?;
        let undone = id.strip_prefix(UNDO);
        let way = if let Some(at) = worded {
            reword(&place, &old, at)?
        } else if matches!(decision, LeftDecision::Discarded | LeftDecision::Moved) {
            put_away(&place, &c, &id, &named, &places.data, &watch, &whose)?;
            Way::Stay
        } else if decision == LeftDecision::LeftOut
            && let Some(undone) = undone
            && let Some(copy) = snapshot::saved_before(&place.top, &place.work, c.task, undone)?
        {
            bring_back(&place, &copy, &named)?;
            Way::Stay
        } else {
            match undone.and(before).map(|b| back_to(&place, &b, &named)).transpose()?.flatten() {
                Some(commit) => Way::Back(commit),
                None if decision == LeftDecision::Included => include(&place, &c, &id, &named)?,
                None => leave_out(&place, &named)?,
            }
        };
        Ok((place, way, named))
    })
    .await?;

    let place = match way {
        Way::Stay => {
            let away = matches!(decision, LeftDecision::Discarded | LeftDecision::Moved);
            // The commits are there from before an interruption, and the index may not have followed.
            if !away && case.record.candidates.last().is_some_and(|k| k.commit != place.head) {
                let (at, task) = (place.clone(), case.task);
                blocking(move || folder::follow(&at, task, &at.head).map(drop)).await?;
            }
            place
        }
        Way::Back(commit) => {
            let (watch, task) = (bench.watch.clone(), case.task);
            blocking(move || {
                let check = Check { tree: commit.clone(), except: BTreeSet::new() };
                advance(&place, task, &commit, &check, &watch)?;
                Ok(Place { head: commit, ..place })
            })
            .await?
        }
        Way::Anew { start, planned, except } => {
            bench.saw(Step::Saved).await?;
            let check = Check { tree: place.head.clone(), except };
            bench.build(case, &place, &start, planned, check, Hooked::new(), cancel).await?
        }
    };

    let c = case.clone();
    blocking(move || finish(&c, &place, sheet, &named)).await
}

/// The sheet and the facts after a move, and the digests of the files when the commits are others.
fn finish(
    case: &Case,
    place: &Place,
    old: CommitSheet,
    named: &[Named],
) -> IdeResult<(Recommitted, BTreeMap<String, String>)> {
    let commits = sheet::commits(place, &case.wanted)?;
    let is_in = |path: &str| commits.iter().flat_map(|k| &k.files).any(|f| f.path == path);
    let mut left = old.left;
    left.retain(|f| !is_in(&f.file.path));
    let by_hand = case.by_hand(place);
    for one in named.iter().filter(|n| n.decision == LeftDecision::LeftOut && !is_in(&n.file.path)) {
        if !left.iter().any(|f| f.file.path == one.file.path) {
            let own = one.paths().any(|p| by_hand.contains(p));
            left.push(sheet::taken_out(&one.file, own, snapshot::has_copy(&place.top, &one.file.path)));
        }
    }
    let sheet = sheet::of(old.state, commits, left, place);

    let away = named.iter().any(|n| matches!(n.decision, LeftDecision::Discarded | LeftDecision::Moved));
    let last = case.record.candidates.last();
    if away || last.is_none_or(|k| k.commit == place.head) {
        // The commits are those that were handed over. Only the folder has changed.
        return Ok((Recommitted { sheet, facts: None, same_tree: true }, BTreeMap::new()));
    }
    let quiet: BTreeSet<String> = sheet::left_paths(Some(&sheet)).collect();
    let facts = facts_of(case, place, &folder_of(&case.record)?, &quiet)?;
    let same_tree = last.and_then(|k| case.record.trees.get(&k.letter)).is_some_and(|tree| *tree == facts.tree);
    let contents = shown(&case.record.sheet_contents, &sheet, &facts.contents);
    Ok((Recommitted { sheet, facts: Some(facts), same_tree }, contents))
}

// ---------------------------------------------------------------------------------------------
// Commits

struct Made {
    commit: String,
    parent: String,
    merge: bool,
}

/// The commits that may be written anew, oldest first.
fn open_commits(place: &Place) -> IdeResult<Vec<Made>> {
    let args = ["log", "--first-parent", "--reverse", "--format=%H %P", "HEAD", "--not", &place.fixed];
    let list = git::text(&place.top, &args)?;
    let made = list.lines().filter_map(|line| {
        let mut ids = line.split(' ');
        let (commit, parent) = (ids.next()?.to_owned(), ids.next()?.to_owned());
        Some(Made { commit, parent, merge: ids.next().is_some() })
    });
    Ok(made.collect())
}

fn entries_of(top: &Path, made: &Made) -> IdeResult<BTreeMap<String, git::Entry>> {
    let all = git::differences(top, &["--no-renames", &made.parent, &made.commit, "--"], None)?;
    Ok(all.into_iter().map(|d| (d.path, d.new)).collect())
}

/// The commits from `at` on once more, without some files or with other words.
fn again(
    place: &Place,
    all: &[Made],
    at: usize,
    except: BTreeSet<String>,
    mut words: Option<String>,
) -> IdeResult<Way> {
    let Some(first) = all.get(at) else { return Ok(Way::Stay) };
    if all[at..].iter().any(|m| m.merge) {
        return Err(IdeError::invalid("A merge came after these commits, so they can't be made anew."));
    }
    let mut planned = Vec::new();
    for made in &all[at..] {
        let mut entries = entries_of(&place.top, made)?;
        entries.retain(|path, _| !except.contains(path));
        let message = match words.take() {
            Some(words) => words,
            None => git::text(&place.top, &["log", "-1", "--format=%B", &made.commit])?,
        };
        if !entries.is_empty() {
            planned.push(Planned { message, entries });
        }
    }
    Ok(Way::Anew { start: first.parent.clone(), planned, except })
}

fn reword(place: &Place, sheet: &CommitSheet, at: usize) -> IdeResult<Way> {
    let wanted = &sheet.commits[at];
    let words = match &wanted.body {
        Some(body) => format!("{}\n\n{body}", wanted.subject),
        None => wanted.subject.clone(),
    };
    let all = open_commits(place)?;
    if let Some(at) = all.iter().position(|m| m.commit == wanted.commit) {
        return again(place, &all, at, BTreeSet::new(), Some(words));
    }
    if place.pushed.is_some() && git::contains(&place.top, &place.fixed, &wanted.commit)? {
        return Err(IdeError::invalid("This commit is pushed and stays as it is."));
    }
    // It was done, and the record did not hear of it.
    let now = super::sheet::commits(place, &[])?;
    let same = |n: usize| now[n].commit == sheet.commits[n].commit;
    let done = now.len() == sheet.commits.len() && (0..at).all(same) && now[at].files == wanted.files;
    if done { Ok(Way::Stay) } else { Err(stale()) }
}

fn stale() -> IdeError {
    IdeError::new(ErrorKind::OutOfSync, "These commits have changed since you read them. Look again.")
}

fn leave_out(place: &Place, named: &[Named]) -> IdeResult<Way> {
    let paths: BTreeSet<String> = named.iter().flat_map(Named::paths).cloned().collect();
    let all = open_commits(place)?;
    for (at, made) in all.iter().enumerate().filter(|(_, m)| !m.merge) {
        if entries_of(&place.top, made)?.keys().any(|p| paths.contains(p)) {
            return again(place, &all, at, paths, None);
        }
    }
    let from = if git::contains(&place.top, &place.begins, &place.base)? { &place.begins } else { &place.base };
    let changed = git::differences(&place.top, &["--no-renames", from, "HEAD", "--"], None)?;
    match changed.iter().find(|d| paths.contains(&d.path)) {
        Some(d) => Err(IdeError::invalid(format!("{} is in a pushed commit, which stays as it is.", name(&d.path)))),
        None => Ok(Way::Stay),
    }
}

/// Whether the commit of this move is there already. It stopped before the folder had what a hook
/// made of its files, so they are written now, each over exactly the version that was handed in.
fn is_included(place: &Place, case: &Case, copy: &str, named: &[Named]) -> IdeResult<bool> {
    let (top, head) = (&place.top, &place.head);
    let Some(last) = case.record.candidates.last().filter(|k| k.commit != *head) else { return Ok(false) };
    let parent = git::commit_of(top, &format!("{head}^"))?;
    if parent.as_ref() != Some(&last.commit) {
        return Ok(false);
    }
    let paths: BTreeSet<&String> = named.iter().flat_map(Named::paths).collect();
    let made = git::differences(top, &["--no-renames", &last.commit, head, "--"], None)?;
    if made.is_empty() || !made.iter().all(|d| paths.contains(&d.path)) {
        return Ok(false);
    }
    for d in &made {
        bring(top, &d.path, &snapshot::entry_at(top, copy, &d.path)?, &d.new)?;
    }
    Ok(true)
}

/// One more commit with files of the folder.
fn include(place: &Place, case: &Case, id: &str, named: &[Named]) -> IdeResult<Way> {
    let id = format!("{INCLUDE}{id}");
    if let Some(copy) = snapshot::saved_before(&place.top, &place.work, case.task, &id)?
        && is_included(place, case, &copy, named)?
    {
        return Ok(Way::Stay);
    }
    let by_hand = case.by_hand(place);
    let mut decided = case.decided(&place.top)?;
    // What the person wrote themselves they have seen.
    let own = |n: &Named| n.paths().any(|p| by_hand.contains(p));
    decided.extend(named.iter().filter(|n| own(n)).map(|n| (n.file.path.clone(), LeftDecision::Included)));
    let taken = snapshot::take(place, &case.asked(&by_hand, &decided, Some(&id)))?;
    for path in named.iter().filter(|n| !own(n)).map(|n| &n.file.path) {
        if let (Some(seen), Some(now)) = (case.record.sheet_included.get(path), taken.contents.get(path))
            && seen != now
        {
            return Err(IdeError::invalid(format!(
                "{} was changed since it was shown to you. Decide about it again after the next hand-over.",
                name(path)
            )));
        }
    }
    let mut entries = BTreeMap::new();
    for one in named {
        let path = &one.file.path;
        if taken.held.contains(path) {
            return Err(IdeError::invalid(format!("{} holds a secret.", name(path))));
        }
        if taken.unread.contains(path) {
            return Err(IdeError::invalid(format!("{} is too large to be read.", name(path))));
        }
        for path in one.paths() {
            let now = match taken.entries.get(path) {
                Some(entry) => entry.clone(),
                None => snapshot::entry_at(&place.top, &taken.floor, path)?,
            };
            if now != snapshot::entry_at(&place.top, &place.head, path)? {
                entries.insert(path.clone(), now);
            }
        }
    }
    if entries.is_empty() {
        let there = snapshot::files_between(&place.top, &taken.floor, &place.head)?;
        return match named.iter().find(|n| !there.iter().any(|f| f.path == n.file.path)) {
            Some(n) => Err(IdeError::invalid(format!("{} has no change any more.", name(&n.file.path)))),
            None => Ok(Way::Stay),
        };
    }
    let style = Style::read(&place.top, &place.base)?;
    let files: Vec<SheetFile> = named.iter().map(|n| n.file.clone()).collect();
    let commit = PlannedCommit { id: "1".to_owned(), subject: subject_of(&files), body: None, files };
    let grouped = commits::with_key(Grouped { commits: vec![commit], left: Vec::new() }, case.key(), &style.history);
    let message =
        grouped.commits.iter().map(|c| commits::message(c, &case.rules, &style.person, &case.author)).collect();
    let except = entries.keys().cloned().collect();
    Ok(Way::Anew { start: place.head.clone(), planned: vec![Planned { message, entries }], except })
}

fn subject_of(files: &[SheetFile]) -> String {
    let same = |state| files.iter().all(|f| f.state == state);
    let verb =
        [(CommitFileState::Added, "Add"), (CommitFileState::Deleted, "Delete"), (CommitFileState::Renamed, "Rename")];
    let verb = verb.into_iter().find(|(state, _)| same(*state)).map_or("Change", |(_, verb)| verb);
    match files {
        [one] => format!("{verb} {}", ide_factory::secrets::mask(name(&one.path))),
        _ => format!("{verb} {} files", files.len()),
    }
}

/// The commits a move is taken back to, when they are still there and differ only in its files.
fn back_to(place: &Place, before: &CommitSheet, named: &[Named]) -> IdeResult<Option<String>> {
    let top = &place.top;
    let Some(last) = before.commits.last() else { return Ok(None) };
    let Some(old) = git::commit_of(top, &last.commit)?.filter(|c| *c != place.head) else { return Ok(None) };
    if !git::contains(top, &old, &place.fixed)? || !git::contains(top, &old, &place.base)? {
        return Ok(None);
    }
    let paths: BTreeSet<&String> = named.iter().flat_map(Named::paths).collect();
    let all = git::differences(top, &["--no-renames", &place.head, &old, "--"], None)?;
    Ok((!all.is_empty() && all.iter().all(|d| paths.contains(&d.path))).then_some(old))
}

// ---------------------------------------------------------------------------------------------
// The folder

/// Takes files out of the folder. Nothing of them is touched before their copy is there.
fn put_away(
    place: &Place,
    case: &Case,
    id: &str,
    named: &[Named],
    data: &Path,
    watch: &Watch,
    whose: &Whose,
) -> IdeResult<()> {
    let top = &place.top;
    // Not what the move began with: they may have saved a file since.
    let by_hand = whose.own_in(place, case.task);
    let own = |n: &Named| n.paths().any(|p| by_hand.contains(p));
    let moved = named.iter().any(|n| n.decision == LeftDecision::Moved);
    // One that is there is from before an interruption. The folder may be half done by now.
    let before = snapshot::saved_before(top, &place.work, case.task, id)?;
    if let Some(n) = named.iter().find(|n| !moved && own(n)) {
        if let Some(copy) = &before {
            for path in named.iter().flat_map(Named::paths) {
                // One that was changed since stays as it is now.
                if folder::is(top, path, &snapshot::entry_at(top, &format!("{copy}^"), path)?)? {
                    folder::write(top, path, &snapshot::entry_at(top, copy, path)?)?;
                }
            }
        }
        return Err(IdeError::invalid(format!(
            "You changed {} yourself. The factory never discards that.",
            name(&n.file.path)
        )));
    }
    // It was known when that copy was made, and only what the copy has is taken away.
    if !moved && before.is_none() && !(whose.is_known)(&folder_of(&case.record)?) {
        let name = named.first().map(|n| name(&n.file.path)).unwrap_or_default();
        return Err(IdeError::invalid(format!(
            "The factory can't tell now whether you changed {name} yourself, so it is not discarded. \
             It can again once an agent has finished a turn in this task's folder."
        )));
    }
    let unsure = |n: &&Named| by_hand::unsure(data, n.paths().map(|p| top.join(p)));
    if !moved
        && before.is_none()
        && let Some(n) = named.iter().find(unsure)
    {
        let name = name(&n.file.path);
        return Err(IdeError::invalid(format!(
            "The factory can't tell any more whether you changed {name} yourself, so it is not discarded: \
             its list of your edits was damaged."
        )));
    }
    let copy = match before {
        Some(copy) => copy,
        None => snapshot::take(place, &case.asked(&by_hand, &case.decided(top)?, Some(id)))?.commit,
    };
    // What the project has, without what the Builder has committed since.
    let base = format!("{copy}^");
    for path in named.iter().flat_map(Named::paths) {
        let theirs = snapshot::entry_at(top, &base, path)?;
        if snapshot::entry_at(top, &copy, path)? == theirs && !folder::is(top, path, &theirs)? {
            return Err(IdeError::invalid(format!(
                "No copy of {} can be kept: it holds a secret, or it is too large.",
                name(path)
            )));
        }
    }
    watch(Step::Saved)?;

    if moved {
        let mut args = vec!["--literal-pathspecs", "diff", "--binary", "--full-index", "-M", "--no-ext-diff"];
        args.extend(["--no-textconv", "--no-color", &base, &copy, "--"]);
        args.extend(named.iter().flat_map(Named::paths).map(String::as_str));
        let patch = git::bytes(top, &args, None, None)?;
        if patch.is_empty() {
            return Err(IdeError::invalid("There is no change any more that could be moved."));
        }
        let at = data.join(patch_file(id));
        if let Some(parent) = at.parent() {
            std::fs::create_dir_all(parent)?;
        }
        // On the disk before anything goes on.
        ide_vfs::write_atomic(&at, &patch)?;
    }
    watch(Step::Kept)?;

    let mut done: Vec<(&String, git::Entry)> = Vec::new();
    let mut put_back = || -> IdeResult<()> {
        // The person's own edit stays in the folder, also when its change goes to another task.
        for path in named.iter().filter(|n| !own(n)).flat_map(Named::paths) {
            let saved = snapshot::entry_at(top, &copy, path)?;
            // One that was edited since stays: only what the copy has goes away.
            if folder::is(top, path, &saved)? {
                folder::write(top, path, &snapshot::entry_at(top, &base, path)?)?;
                done.push((path, saved));
            }
        }
        Ok(())
    };
    let result = put_back();
    if result.is_err() {
        for (path, saved) in &done {
            if let Err(e) = folder::write(top, path, saved) {
                tracing::warn!("putting a file back: {}", ide_factory::secrets::mask(&e.message));
            }
        }
        return result;
    }
    watch(Step::Written)
}

/// Brings files back into the folder from the copy that was made before the move.
fn bring_back(place: &Place, copy: &str, named: &[Named]) -> IdeResult<()> {
    let top = &place.top;
    let mut write = Vec::new();
    for path in named.iter().flat_map(Named::paths) {
        let saved = snapshot::entry_at(top, copy, path)?;
        if folder::is(top, path, &saved)? {
            continue;
        }
        if !folder::is(top, path, &snapshot::entry_at(top, &format!("{copy}^"), path)?)? {
            return Err(IdeError::invalid(format!(
                "{} was changed since, and that is not written over. The copy is kept.",
                name(path)
            )));
        }
        write.push((path, saved));
    }
    for (path, saved) in write {
        folder::write(top, path, &saved)?;
    }
    Ok(())
}
