//! The steps on disk, in the factory's private folder and never in a repository:
//!
//! ```text
//! steps/<task>/log.jsonl      one line per version of a step; the last line of an id counts
//! steps/<task>/<id>.json      its body
//! steps/<task>/<id>.jpg|png   its picture
//! steps/lead/…                the same for the Lead
//! ```
//!
//! Only the process that runs the agents writes. The log belongs to the task and not to a session,
//! so the next member writes on in it.

use super::model::{MaskedText, StepBody, StepBodyState, StepEnd, StepPage, StepPicture, StepTexts, WorkStep};
use super::words::Picture;
use base64::Engine as _;
use ide_core::{IdeError, IdeResult};
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{File, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

/// The folder of all steps in the factory's private folder.
pub(in crate::factory) const FOLDER: &str = "steps";
const LOG: &str = "log.jsonl";
const LEAD: &str = "lead";

/// Steps kept of a task. Then the oldest go.
pub(super) const STEPS: usize = 2_000;
/// One body as JSON.
pub(super) const BODY: usize = 64 * 1024;
/// The kept end of an output, and a diff.
pub(super) const OUTPUT: usize = 48 * 1024;
pub(super) const OUTPUT_LINES: usize = 400;
/// A larger picture is not kept.
pub(super) const PICTURE: usize = 1024 * 1024;
/// Bodies and pictures of one task. Then the oldest steps lose theirs.
pub(super) const TASK: u64 = 40 * 1024 * 1024;
/// Bodies and pictures of the factory. Then the tasks that were finished first lose theirs.
pub(super) const ALL: u64 = 1024 * 1024 * 1024;
/// The light part of a step as JSON.
pub(super) const LIGHT: usize = 2 * 1024;
/// The Lead has no worktree that ends, so its list ends by age and number.
pub(super) const LEAD_STEPS: usize = 500;
pub(super) const LEAD_AGE_MS: f64 = 7.0 * 24.0 * 3_600_000.0;
/// Lines a short log may have beyond two for each step before it is written anew.
const SLACK: usize = 32;

/// Whose list: a task's, or the Lead's.
pub(super) type Of = Option<u32>;

fn name_of(of: Of) -> String {
    of.map_or_else(|| LEAD.to_owned(), |task| task.to_string())
}

/// The folder of a list, when it is there. A link is never followed: it could lead anywhere.
fn folder(data: &Path, of: Of) -> IdeResult<Option<PathBuf>> {
    let all = data.join(FOLDER);
    let own = all.join(name_of(of));
    for path in [&all, &own] {
        match std::fs::symlink_metadata(path) {
            Ok(found) if found.is_dir() => {}
            Ok(_) => return Err(IdeError::invalid(format!("{} is not a folder of the factory", path.display()))),
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e.into()),
        }
    }
    Ok(Some(own))
}

fn make_folder(data: &Path, of: Of) -> IdeResult<PathBuf> {
    if folder(data, of)?.is_none() {
        let mut make = std::fs::DirBuilder::new();
        make.recursive(true);
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut make, 0o700);
        make.create(data.join(FOLDER).join(name_of(of)))?;
    }
    folder(data, of)?.ok_or_else(|| IdeError::internal("the folder of the steps is gone"))
}

/// Removes the steps of `task`. Only for a task whose worktree was just recorded as gone.
pub(in crate::factory) fn forget(data: &Path, task: u32) -> IdeResult<()> {
    match folder(data, Some(task))? {
        Some(own) => Ok(std::fs::remove_dir_all(own)?),
        None => Ok(()),
    }
}

/// The lists that have steps.
pub(super) fn lists(data: &Path) -> Vec<Of> {
    let names = std::fs::read_dir(data.join(FOLDER)).into_iter().flatten().flatten();
    let of = |name: &str| if name == LEAD { Some(None) } else { name.parse().ok().map(Some) };
    names.filter_map(|e| of(&e.file_name().to_string_lossy())).collect()
}

/// How the log of a list looks from outside: another one when a step was added.
pub(super) fn stamp(data: &Path, of: Of) -> Option<(u64, std::time::SystemTime)> {
    let found = std::fs::metadata(folder(data, of).ok()??.join(LOG)).ok()?;
    Some((found.len(), found.modified().ok()?))
}

// ---------------------------------------------------------------------------------------------
// Reading

/// The steps of a list by their numbers, the number of lines, and whether the last one is whole.
fn read_log(folder: &Path) -> IdeResult<(BTreeMap<u32, WorkStep>, usize, bool)> {
    let bytes = match std::fs::read(folder.join(LOG)) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok((BTreeMap::new(), 0, true)),
        Err(e) => return Err(e.into()),
    };
    let mut last: BTreeMap<u32, &[u8]> = BTreeMap::new();
    let mut lines = 0;
    for line in bytes.split(|b| *b == b'\n').filter(|l| !l.is_empty()) {
        lines += 1;
        // Only the version that counts is read in full. A line cut off by a crash is none.
        #[derive(serde::Deserialize)]
        struct Id {
            id: u32,
        }
        if let Ok(Id { id }) = serde_json::from_slice(line) {
            last.insert(id, line);
        }
    }
    let steps = last.into_iter().filter_map(|(id, line)| Some((id, serde_json::from_slice(line).ok()?))).collect();
    Ok((steps, lines, bytes.last().is_none_or(|b| *b == b'\n')))
}

/// Every step of a list, oldest first.
pub(super) fn read(data: &Path, of: Of) -> IdeResult<Vec<WorkStep>> {
    let Some(folder) = folder(data, of)? else { return Ok(Vec::new()) };
    let (mut steps, ..) = read_log(&folder)?;
    trim(&mut steps, of, None);
    Ok(steps.into_values().collect())
}

/// The last `limit` steps before `before`.
pub(super) fn page(data: &Path, of: Of, before: Option<u32>, limit: usize) -> IdeResult<StepPage> {
    let mut steps = read(data, of)?;
    let total = steps.len() as u32;
    steps.retain(|s| before.is_none_or(|b| s.id < b));
    let first = steps.len().saturating_sub(limit);
    Ok(StepPage { steps: steps.split_off(first), total, more: first > 0 })
}

/// The body of a step; an empty one when it has none.
pub(super) fn body(data: &Path, of: Of, id: u32) -> IdeResult<StepBody> {
    let gone = || IdeError::not_found("This step is no longer on this computer");
    let folder = folder(data, of)?.ok_or_else(gone)?;
    match std::fs::read(folder.join(format!("{id}.json"))) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| gone()),
        Err(e) if e.kind() == ErrorKind::NotFound => {
            let (steps, ..) = read_log(&folder)?;
            steps.contains_key(&id).then(StepBody::default).ok_or_else(gone)
        }
        Err(e) => Err(e.into()),
    }
}

pub(super) fn picture(data: &Path, of: Of, id: u32) -> IdeResult<Option<StepPicture>> {
    let Some(folder) = folder(data, of)? else { return Ok(None) };
    for (ending, mime) in [("jpg", "image/jpeg"), ("png", "image/png")] {
        match std::fs::read(folder.join(format!("{id}.{ending}"))) {
            Ok(bytes) => {
                let base64 = base64::engine::general_purpose::STANDARD.encode(bytes);
                return Ok(Some(StepPicture { mime: mime.into(), base64 }));
            }
            Err(e) if e.kind() == ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
    }
    Ok(None)
}

/// Takes the steps that are over the limits out of `steps`; `now_ms` counts for the Lead's age.
fn trim(steps: &mut BTreeMap<u32, WorkStep>, of: Of, now_ms: Option<f64>) -> Vec<u32> {
    let most = if of.is_none() { LEAD_STEPS } else { STEPS };
    let mut gone = Vec::new();
    while let Some((_, step)) = steps.first_key_value() {
        let is_old = of.is_none() && now_ms.is_some_and(|now| now - step.started_ms > LEAD_AGE_MS);
        // The newest one stays: the next number comes from it.
        if steps.len() > most || (is_old && steps.len() > 1) {
            gone.extend(steps.pop_first().map(|(id, _)| id));
        } else {
            break;
        }
    }
    gone
}

// ---------------------------------------------------------------------------------------------
// Writing

/// The open log of one list. There is one for each list, in the process that runs the agents.
pub(super) struct Log {
    of: Of,
    folder: PathBuf,
    file: File,
    lines: usize,
    steps: BTreeMap<u32, WorkStep>,
    /// Bytes of the files of each step.
    sizes: BTreeMap<u32, u64>,
}

impl Log {
    /// Opens the log to go on with it. A step that was still running when the last process ended
    /// was stopped by that, at the time of the last line.
    pub fn open(data: &Path, of: Of, now_ms: f64) -> IdeResult<Self> {
        let folder = make_folder(data, of)?;
        let (steps, lines, is_whole) = read_log(&folder)?;
        let mut file = append_to(&folder.join(LOG))?;
        if !is_whole {
            file.write_all(b"\n")?;
        }
        let sizes = sizes(&folder);
        let mut log = Self { of, folder, file, lines, steps, sizes };
        let last = log.steps.values().map(|s| s.ended_ms.unwrap_or(s.started_ms)).fold(0.0, f64::max);
        let cut_off: Vec<WorkStep> =
            log.steps.values().filter(|s| s.end.is_none() || s.texts == StepTexts::Waiting).cloned().collect();
        for step in cut_off {
            let ended_ms = step.ended_ms.or(Some(last.max(step.started_ms)));
            // Texts that waited went with that process.
            let texts = if step.texts == StepTexts::Waiting { StepTexts::NotKept } else { step.texts };
            log.append(&WorkStep { end: step.end.or(Some(StepEnd::Stopped)), ended_ms, texts, ..step }, now_ms)?;
        }
        Ok(log)
    }

    /// Whether its folder is still there: a cleanup takes it with the worktree.
    pub fn is_there(&self) -> bool {
        self.folder.join(LOG).is_file()
    }

    pub fn next_id(&self) -> u32 {
        self.steps.last_key_value().map_or(1, |(id, _)| id + 1)
    }

    /// The last `most` steps, oldest first.
    pub fn last(&self, most: usize) -> impl Iterator<Item = &WorkStep> {
        self.steps.values().skip(self.steps.len().saturating_sub(most))
    }

    /// Adds a step, or another version of it.
    pub fn append(&mut self, step: &WorkStep, now_ms: f64) -> IdeResult<()> {
        let mut line = to_json(step)?;
        line.push(b'\n');
        // One write, so that a reader never sees two halves of a line that belong to two steps.
        self.file.write_all(&line)?;
        self.lines += 1;
        self.steps.insert(step.id, step.clone());
        for id in trim(&mut self.steps, self.of, Some(now_ms)) {
            self.remove_files(id);
        }
        if self.lines > 2 * self.steps.len() + SLACK { self.write_anew() } else { Ok(()) }
    }

    fn write_anew(&mut self) -> IdeResult<()> {
        let mut all = Vec::new();
        for step in self.steps.values() {
            all.extend(to_json(step)?);
            all.push(b'\n');
        }
        let path = self.folder.join(LOG);
        ide_vfs::write_atomic_private(&path, &all)?;
        // The open file is the one that was replaced.
        self.file = append_to(&path)?;
        self.lines = self.steps.len();
        Ok(())
    }

    pub fn put_body(&mut self, id: u32, body: &StepBody) -> IdeResult<()> {
        let bytes = to_json(body)?;
        ide_vfs::write_atomic_private(&self.folder.join(format!("{id}.json")), &bytes)?;
        self.weigh(id);
        Ok(())
    }

    pub fn put_picture(&mut self, id: u32, picture: &Picture) -> IdeResult<()> {
        if picture.bytes.len() > PICTURE {
            return Err(IdeError::invalid("The picture is too large to be kept"));
        }
        ide_vfs::write_atomic_private(&self.folder.join(format!("{id}.{}", picture.ending)), &picture.bytes)?;
        self.weigh(id);
        Ok(())
    }

    fn weigh(&mut self, id: u32) {
        let size = |ending| std::fs::metadata(self.folder.join(format!("{id}.{ending}"))).map_or(0, |m| m.len());
        let all = ["json", "jpg", "png"].into_iter().map(size).sum();
        self.sizes.insert(id, all);
    }

    pub fn size(&self) -> u64 {
        self.sizes.values().sum()
    }

    /// Makes room: the oldest steps lose their bodies and pictures until those left are at most
    /// `most` bytes. Returns the steps that changed. `spared` keeps its own.
    pub fn drop_bodies(&mut self, most: u64, spared: Option<u32>, now_ms: f64) -> IdeResult<Vec<WorkStep>> {
        let mut changed = Vec::new();
        while self.size() > most {
            let Some(id) = self.sizes.keys().copied().find(|id| Some(*id) != spared) else { break };
            self.remove_files(id);
            let Some(step) = self.steps.get(&id) else { continue };
            let step = WorkStep { body: StepBodyState::Dropped, picture: false, ..step.clone() };
            self.append(&step, now_ms)?;
            changed.push(step);
        }
        Ok(changed)
    }

    /// Only files of a step, by the names this module gave them.
    fn remove_files(&mut self, id: u32) {
        self.sizes.remove(&id);
        for ending in ["json", "jpg", "png"] {
            if let Err(e) = std::fs::remove_file(self.folder.join(format!("{id}.{ending}")))
                && e.kind() != ErrorKind::NotFound
            {
                tracing::warn!("factory: a file of step {id} stays: {e}");
            }
        }
    }
}

/// Takes the bodies of finished tasks, the first finished first, until all steps are at most
/// `most` bytes. `open` are tasks that are still written to.
pub(super) fn make_room(data: &Path, finished: &[u32], open: &BTreeSet<u32>, most: u64, now_ms: f64) -> IdeResult<()> {
    let of_list = |of: Of| folder(data, of).ok().flatten().map_or(0, |f| sizes(&f).values().sum::<u64>());
    let mut all: u64 = lists(data).into_iter().map(of_list).sum();
    for task in finished.iter().filter(|t| !open.contains(t)) {
        if all <= most {
            break;
        }
        if folder(data, Some(*task))?.is_none() {
            continue;
        }
        let mut log = Log::open(data, Some(*task), now_ms)?;
        let before = log.size();
        log.drop_bodies(before.saturating_sub(all - most), None, now_ms)?;
        all -= before - log.size();
    }
    Ok(())
}

fn sizes(folder: &Path) -> BTreeMap<u32, u64> {
    let mut sizes = BTreeMap::new();
    for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let id = name.split_once('.').filter(|(_, ending)| ["json", "jpg", "png"].contains(ending));
        if let Some(id) = id.and_then(|(id, _)| id.parse::<u32>().ok()) {
            *sizes.entry(id).or_default() += entry.metadata().map_or(0, |m| m.len());
        }
    }
    sizes
}

fn append_to(path: &Path) -> IdeResult<File> {
    let mut options = OpenOptions::new();
    options.create(true).append(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    Ok(options.open(path)?)
}

fn to_json(of: &impl serde::Serialize) -> IdeResult<Vec<u8>> {
    serde_json::to_vec(of).map_err(|e| IdeError::internal(e.to_string()))
}

// ---------------------------------------------------------------------------------------------
// Limits of one step

/// The end of an output that is kept, and how many lines are before it.
pub(super) fn cut_output(text: &str) -> (&str, usize) {
    let mut from = 0;
    if text.len() > OUTPUT {
        let mut at = text.len() - OUTPUT;
        while !text.is_char_boundary(at) {
            at += 1;
        }
        // Whole lines, but for one that is longer than all there is room for.
        from = text[at..].find('\n').map_or(at, |n| at + n + 1);
    }
    let lines = text[from..].split('\n').count();
    if lines > OUTPUT_LINES {
        from += text[from..].split_inclusive('\n').take(lines - OUTPUT_LINES).map(str::len).sum::<usize>();
    }
    (&text[from..], text[..from].matches('\n').count())
}

/// The first hunks of a diff that are together at most `most` bytes. Of a single hunk that is
/// longer its first lines.
pub(super) fn cut_diff(diff: &str, most: usize) -> String {
    if diff.len() <= most {
        return diff.to_owned();
    }
    let (mut at, mut between, mut line_end) = (0, 0, 0);
    let mut hunks = 0;
    for line in diff.split_inclusive('\n') {
        if line.starts_with("@@") {
            hunks += 1;
            if hunks > 1 {
                between = at;
            }
        }
        at += line.len();
        if at > most {
            break;
        }
        line_end = at;
    }
    diff[..if between > 0 { between } else { line_end }].to_owned()
}

/// Makes a body small enough to be kept: its lists end earlier, and at last its texts go.
pub(super) fn fit(body: &mut StepBody) {
    let size = |body: &StepBody| to_json(body).map_or(usize::MAX, |json| json.len());
    while size(body) > BODY {
        let longest = [body.rows.len(), body.notes.len(), body.commits.len(), body.left.len(), body.files.len()]
            .into_iter()
            .max()
            .unwrap_or_default();
        if let (Some(diff), Some(_)) = (&body.diff, &body.output) {
            let half = diff.as_str().len() / 2;
            body.diff = Some(diff.part(|d| cut_diff(d, half))).filter(|d| d.as_str().len() > 1024);
        } else if longest > 1 {
            let most = longest / 2;
            body.rows.truncate(most);
            body.notes.truncate(most);
            body.commits.truncate(most);
            body.left.truncate(most);
            body.files.truncate(most);
        } else if let Some(text) = body.output.take().filter(|t| t.as_str().len() > 1024) {
            // JSON writes some characters in six.
            let lines = text.as_str().split('\n').count();
            let mut from = text.as_str().len() / 2;
            while !text.as_str().is_char_boundary(from) {
                from += 1;
            }
            let from = text.as_str()[from..].find('\n').map_or(from, |n| from + n + 1);
            let kept = text.part(|t| t[from..].to_owned());
            let gone = (lines - kept.as_str().split('\n').count()) as u32;
            body.earlier_lines += gone;
            body.hidden_lines = body.hidden_lines.iter().filter_map(|n| n.checked_sub(gone)).collect();
            body.output = Some(kept);
        } else if let Some(diff) = body.diff.take().filter(|d| d.as_str().len() > 1024) {
            let half = diff.as_str().len() / 2;
            body.diff = Some(diff.part(|d| cut_diff(d, half)));
        } else {
            // One entry alone is too long.
            *body = StepBody { files: std::mem::take(&mut body.files), ..StepBody::default() };
            if size(body) > BODY {
                body.files.clear();
            }
        }
    }
}

/// Keeps the light part of a step light: first the member's words go, then the rest.
pub(super) fn light(step: &mut WorkStep) {
    let is_heavy = |step: &WorkStep| to_json(step).map_or(true, |json| json.len() > LIGHT);
    let shorter = |text: &mut Option<MaskedText>| *text = text.as_ref().map(|t| t.short(60));
    if is_heavy(step) {
        shorter(&mut step.say);
        shorter(&mut step.next);
    }
    if is_heavy(step) {
        (step.say, step.next) = (None, None);
        shorter(&mut step.object);
    }
    if is_heavy(step) {
        // Its folder and its path are longer than anyone reads.
        step.path = None;
    }
}
