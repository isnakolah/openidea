//! What the factory uses on this machine, keeping it inside its limits, and cleaning up.
//!
//! Measuring reads one process listing and the working folder of our own child processes; the
//! folders are measured less often. Nothing here caps a process: a limit is kept by not starting
//! more, by telling builds how many cores to take and by a lower priority. Only processes this
//! host started are ever stopped.
//!
//! Cleaning removes what can be made again. A folder is checked right before it goes, moved aside
//! in one step and deleted from there, with a journal in the factory's private folder, so a
//! cleanup that was cut off is finished by the next one.

use super::git;
use super::versions::{self, same};
use crate::Host;
use ide_core::{IdeError, IdeResult};
use ide_factory::limits::{self, Sample};
use ide_factory::state::TaskRecord;
use ide_factory::{CleanupLine, CleanupReceipt, Factory, Limits, MemberState, State, TaskState, WorkspaceState};
use ide_vcs::Repo;
use ide_workspace::memory::{self, CpuSampler, ProcessTable};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

/// Folders inside the factory's private folder.
pub const BUILDS: &str = "builds";
pub const CACHES: &str = "caches";
pub const TRANSCRIPTS: &str = "transcripts";
const JOURNAL: &str = "cleanup.json";
/// Runnable copies kept besides the current version.
const RECENT_BUILDS: usize = 3;
const OLD_TRANSCRIPT: Duration = Duration::from_secs(30 * 24 * 3600);
const DISK_EVERY: Duration = Duration::from_secs(600);
/// Ignored folders that a build or an install makes again.
const OUTPUT: &[&str] = &[
    "node_modules",
    "target",
    "dist",
    "build",
    "out",
    "bin",
    "obj",
    ".next",
    ".nuxt",
    ".svelte-kit",
    ".turbo",
    ".vite",
    ".parcel-cache",
    ".cache",
    ".gradle",
    ".godot",
    ".import",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    "coverage",
    "DerivedData",
    ".dart_tool",
    "test-results",
    "playwright-report",
];

/// Where one project's factory keeps things.
#[derive(Clone, Debug)]
pub struct Places {
    /// The project's main checkout.
    pub root: PathBuf,
    /// The factory's private folder ([`ide_factory::FactoryPaths::data`]).
    pub data: PathBuf,
    /// The folder the project's agent worktrees are made in.
    pub worktrees: PathBuf,
}

// ---------------------------------------------------------------------------------------------
// Measuring

/// Keeps the counters between two looks.
#[derive(Default)]
pub struct Sampler {
    cpu: CpuSampler,
    disk_at: Option<Instant>,
}

/// The processes of a factory: by member where that is known, and all of them.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Processes {
    pub members: BTreeMap<String, Vec<u32>>,
    pub all: BTreeSet<u32>,
}

/// Our own descendants that work for the factory: the trees of `roots` (a member's name, or none
/// for a build or run) and whatever works inside one of its worktrees.
pub fn processes(table: &ProcessTable, places: &Places, state: &State, roots: &[(Option<String>, u32)]) -> Processes {
    let ours: HashSet<u32> = table.tree(std::process::id()).into_iter().skip(1).collect();
    let folders: Vec<(PathBuf, Option<String>)> = state
        .members
        .iter()
        .filter(|m| m.state != MemberState::Gone)
        .filter_map(|m| Some((m.worktree.as_ref()?.0.clone(), Some(m.name.clone()))))
        .chain(state.tasks.values().filter_map(|t| Some((t.workspace.path.as_ref()?.0.clone(), None))))
        .filter(|(path, _)| !same(path, &places.root))
        .map(|(path, name)| (ide_core::canonicalize(&path).unwrap_or(path), name))
        .collect();
    let mut out = Processes::default();
    let mut add = |member: Option<&String>, pid: u32| {
        for pid in table.tree(pid) {
            if ours.contains(&pid)
                && out.all.insert(pid)
                && let Some(member) = member
            {
                out.members.entry(member.clone()).or_default().push(pid);
            }
        }
    };
    for (member, pid) in roots {
        add(member.as_ref(), *pid);
    }
    if !folders.is_empty() {
        let mut pids: Vec<u32> = ours.iter().copied().collect();
        pids.sort_unstable();
        for pid in pids {
            let Some(cwd) = ide_terminal::process_cwd(pid) else { continue };
            if let Some((_, member)) = folders.iter().find(|(folder, _)| cwd.starts_with(folder)) {
                add(member.as_ref(), pid);
            }
        }
    }
    out
}

impl Sampler {
    /// One look. Blocks, longest when it is time to measure the folders again.
    pub fn look(&mut self, places: &Places, state: &State, roots: &[(Option<String>, u32)]) -> Sample {
        let table = ProcessTable::snapshot();
        // Where the system doesn't tell a process's folder, only `roots` are found: nothing is not zero.
        let finds = cfg!(any(target_os = "macos", target_os = "linux")) || !roots.is_empty();
        let known = finds && table.get(std::process::id()).is_some();
        let found = processes(&table, places, state, roots);
        self.cpu.retain(&table);
        let bytes = |pids: &[u32]| pids.iter().filter_map(|p| memory::footprint_bytes(*p)).sum::<u64>() as f64;
        let all: Vec<u32> = found.all.iter().copied().collect();
        let load: Vec<Option<f32>> = all.iter().map(|p| self.cpu.percent(*p)).collect();
        // The first look at a process only starts its counter.
        let cores = load.iter().flatten().map(|p| f64::from(*p) / 100.0).sum::<f64>();
        let measured = known && (all.is_empty() || all.iter().any(|p| memory::footprint_bytes(*p).is_some()));
        let (disk_bytes, worktrees) = if self.disk_at.is_none_or(|at| at.elapsed() >= DISK_EVERY) {
            self.disk_at = Some(Instant::now());
            let (total, worktrees) = disk(places, state);
            (Some(total), worktrees)
        } else {
            (None, Vec::new())
        };
        Sample {
            cpu_cores: known.then_some(cores),
            memory_bytes: measured.then(|| bytes(&all)),
            disk_bytes,
            workers: found.members.iter().map(|(name, pids)| (name.clone(), bytes(pids))).collect(),
            worktrees,
        }
    }

    /// The folders are measured again at the next look: after a landing or a cleanup.
    pub fn disk_changed(&mut self) {
        self.disk_at = None;
    }
}

/// The private folder and every worktree of a task; `None` when a folder that exists can't be read.
fn disk(places: &Places, state: &State) -> (Option<f64>, Vec<(u32, f64)>) {
    let mut total = if places.data.exists() { size_of(&places.data) } else { Some(0) };
    let mut worktrees = Vec::new();
    let mut seen = Vec::new();
    for (id, task) in &state.tasks {
        let Some(path) = task.workspace.path.as_ref().map(|p| &p.0) else { continue };
        if !path.is_dir() || same(path, &places.root) || seen.iter().any(|p: &PathBuf| same(p, path)) {
            continue;
        }
        seen.push(path.clone());
        let size = size_of(path);
        if let Some(size) = size {
            worktrees.push((*id, size as f64));
        }
        total = total.zip(size).map(|(a, b)| a + b);
    }
    (total.map(|t| t as f64), worktrees)
}

/// Bytes a folder takes on the disk; a file with several links counts once, a link itself does
/// not. Copy-on-write clones count in full: the system does not say what they share.
pub fn size_of(path: &Path) -> Option<u64> {
    let mut links = HashSet::new();
    let mut total = on_disk(&std::fs::symlink_metadata(path).ok()?, &mut links);
    let mut folders = vec![path.to_path_buf()];
    let mut first = true;
    while let Some(folder) = folders.pop() {
        let entries = match std::fs::read_dir(&folder) {
            Ok(entries) => entries,
            Err(_) if first => return None,
            // Gone or closed while we look.
            Err(_) => continue,
        };
        first = false;
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            total += on_disk(&meta, &mut links);
            if meta.is_dir() {
                folders.push(entry.path());
            }
        }
    }
    Some(total)
}

#[cfg(unix)]
fn on_disk(meta: &std::fs::Metadata, links: &mut HashSet<(u64, u64)>) -> u64 {
    use std::os::unix::fs::MetadataExt;
    if meta.is_file() && meta.nlink() > 1 && !links.insert((meta.dev(), meta.ino())) {
        return 0;
    }
    meta.blocks() * 512
}

#[cfg(not(unix))]
fn on_disk(meta: &std::fs::Metadata, _links: &mut HashSet<(u64, u64)>) -> u64 {
    if meta.is_file() { meta.len() } else { 0 }
}

/// Measures and records it when it says something new.
pub async fn measure(
    host: &Host,
    factory: &Factory,
    sampler: &Arc<Mutex<Sampler>>,
    places: &Places,
    roots: Vec<(Option<String>, u32)>,
) -> IdeResult<()> {
    let state = factory.read(State::clone).await?;
    let (sampler, places) = (sampler.clone(), places.clone());
    let (state, sample) = host
        .blocking(move || {
            let sample = sampler.lock().look(&places, &state, &roots);
            Ok((state, sample))
        })
        .await?;
    if !limits::worth_recording(&state, &sample) {
        return Ok(());
    }
    factory
        .record(move |change| {
            limits::measured(change, sample);
            Ok(())
        })
        .await
}

// ---------------------------------------------------------------------------------------------
// Staying inside

/// What a member's process gets so that its builds share the allowed cores.
pub fn build_env(limits: &Limits, workers: u32) -> Vec<(String, String)> {
    let Some(cores) = limits.cpu_cores else { return Vec::new() };
    let each = (cores / workers.max(1)).max(1);
    let mut env: Vec<(String, String)> = [
        "CARGO_BUILD_JOBS",
        "CMAKE_BUILD_PARALLEL_LEVEL",
        "GOMAXPROCS",
        "DOTNET_PROCESSOR_COUNT",
        "RAYON_NUM_THREADS",
        "VITEST_MAX_FORKS",
        "VITEST_MAX_THREADS",
        "PYTEST_XDIST_AUTO_NUM_WORKERS",
    ]
    .into_iter()
    .map(|name| (name.to_owned(), each.to_string()))
    .collect();
    env.push(("MAKEFLAGS".into(), format!("-j{each}")));
    env
}

/// Lets the person's own work go first. Returns `false` where the system offers no way.
pub fn step_back(pid: u32) -> bool {
    #[cfg(unix)]
    {
        let lower = |pid: u32| {
            rustix::process::Pid::from_raw(pid as i32)
                .is_some_and(|pid| rustix::process::setpriority_process(Some(pid), 10).is_ok())
        };
        // Children it starts from now on inherit it; those it has already are lowered one by one.
        ProcessTable::snapshot().tree(pid).into_iter().map(lower).fold(false, |any, ok| any | ok)
    }
    #[cfg(not(unix))]
    {
        let _ = pid;
        false
    }
}

/// Ends the tree of `pid` if it is one of this factory's own processes. Blocks up to `grace`.
pub fn stop(places: &Places, state: &State, roots: &[(Option<String>, u32)], pid: u32, grace: Duration) -> bool {
    let table = ProcessTable::snapshot();
    processes(&table, places, state, roots).all.contains(&pid)
        && memory::end_process_tree(std::process::id(), pid, grace)
}

// ---------------------------------------------------------------------------------------------
// Cleaning

pub use self::cleanup_preview as preview;

/// What is on the way out. Written before anything moves.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Journal {
    /// The effect this run belongs to; asked again, it gets the same receipt.
    request: String,
    moving: Vec<Moving>,
    reclaimed: Vec<CleanupLine>,
    finished: Option<CleanupReceipt>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Moving {
    from: PathBuf,
    /// Where it lies until it is deleted.
    aside: PathBuf,
    /// Git lists it as a worktree: that entry goes too.
    worktree: bool,
    line: CleanupLine,
}

/// Something that may go.
#[derive(Clone, Debug, PartialEq)]
struct Item {
    path: PathBuf,
    kind: Kind,
    line: CleanupLine,
}

#[derive(Clone, Debug, PartialEq)]
enum Kind {
    Folder,
    Worktree { task: u32 },
    Transcript,
}

#[derive(Default)]
struct Plan {
    items: Vec<Item>,
    left: Vec<CleanupLine>,
}

fn line(what: impl Into<String>, why: impl Into<String>, bytes: Option<u64>) -> CleanupLine {
    CleanupLine { what: what.into(), why: why.into(), bytes: bytes.map(|b| b as f64) }
}

/// What a cleanup would do, with sizes: what goes, what is kept of it, and what is left alone and
/// why. Deletes and records nothing.
pub fn cleanup_preview(
    places: &Places,
    state: &State,
    task: Option<u32>,
    open: &[PathBuf],
) -> IdeResult<CleanupReceipt> {
    let plan = plan(places, state, task, open)?;
    let gone: Vec<u32> = plan
        .items
        .iter()
        .filter_map(|i| if let Kind::Worktree { task } = i.kind { Some(task) } else { None })
        .collect();
    let reclaimed: Vec<CleanupLine> = plan.items.into_iter().map(|i| i.line).collect();
    Ok(receipt(state, &gone, reclaimed, plan.left))
}

/// Removes what can go, for one finished task or everywhere, and says what happened. `open` are
/// folders the person has open. The same `request` again returns the same receipt.
pub fn clean(
    places: &Places,
    state: &State,
    task: Option<u32>,
    open: &[PathBuf],
    request: &str,
) -> IdeResult<CleanupReceipt> {
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    let _one = ONE_AT_A_TIME.lock();
    std::fs::create_dir_all(&places.data)?;
    let mut journal = read_journal(places);
    if journal.request == request
        && let Some(done) = &journal.finished
    {
        return Ok(done.clone());
    }
    finish_moves(places, &mut journal)?;
    if journal.request != request {
        // What another run had moved already is part of this receipt, as nobody was told yet.
        let carried = if journal.finished.is_some() { Vec::new() } else { std::mem::take(&mut journal.reclaimed) };
        journal = Journal {
            request: request.to_owned(),
            moving: std::mem::take(&mut journal.moving),
            reclaimed: carried,
            finished: None,
        };
    }
    write_journal(places, &journal)?;

    let mut plan = plan(places, state, task, open)?;
    for item in std::mem::take(&mut plan.items) {
        // Time has passed since the plan: look again.
        let why = match &item.kind {
            Kind::Worktree { task } => why_kept(places, state, &state.tasks[task], &item.path, open),
            _ => None,
        };
        if let Some(why) = why {
            plan.left.push(line(item.line.what, why, None));
            continue;
        }
        let result = match item.kind {
            Kind::Transcript => compress(&item.path).map(|freed| {
                let mut line = item.line.clone();
                line.bytes = Some(freed as f64);
                journal.reclaimed.push(line);
            }),
            Kind::Folder => put_aside(places, &mut journal, &item, false),
            Kind::Worktree { .. } => put_aside(places, &mut journal, &item, true),
        };
        if let Err(e) = result {
            // A file in it is open (Windows), or it can't be written: it stays, and the rest goes on.
            plan.left.push(line(item.line.what, format!("It can't be removed now: {}", e.message), None));
        }
        write_journal(places, &journal)?;
    }
    let receipt = receipt(state, &without_workspace(state), journal.reclaimed.clone(), plan.left);
    journal.finished = Some(receipt.clone());
    write_journal(places, &journal)?;
    Ok(receipt)
}

/// Runs [`clean`] for an effect of the factory. The receipt goes back as the effect's outcome.
pub async fn clean_up(
    host: &Host,
    factory: &Factory,
    places: &Places,
    task: Option<u32>,
    request: &str,
) -> IdeResult<CleanupReceipt> {
    let state = factory.read(State::clone).await?;
    let open: Vec<PathBuf> =
        host.projects().iter().map(|p| p.root.clone()).filter(|r| !same(r, &places.root)).collect();
    let (places, request) = (places.clone(), request.to_owned());
    let (receipt, builds, workspaces) = host
        .blocking(move || {
            let receipt = clean(&places, &state, task, &open, &request)?;
            let (builds, workspaces) = gone(&places, &state, &receipt);
            Ok((receipt, builds, workspaces))
        })
        .await?;
    if !builds.is_empty() || !workspaces.is_empty() {
        factory
            .record(move |change| {
                for v in change.state.versions.iter_mut().filter(|v| builds.contains(&v.number)) {
                    v.playable = false;
                }
                for id in workspaces {
                    if let Some(t) = change.state.tasks.get_mut(&id) {
                        t.workspace.state = WorkspaceState::Reclaimed;
                        t.workspace.running = None;
                        change.touch(id);
                    }
                }
                Ok(())
            })
            .await?;
    }
    Ok(receipt)
}

/// What the record still claims and the disk no longer has: runnable copies this cleanup took,
/// and workspaces of finished tasks. Read from the disk, so a cleanup that was cut off counts too.
fn gone(places: &Places, state: &State, receipt: &CleanupReceipt) -> (Vec<u32>, Vec<u32>) {
    let taken = |n: u32| {
        receipt.reclaimed.iter().any(|l| l.what == build_name(n))
            && !places.data.join(BUILDS).join(format!("v{n}")).exists()
    };
    let builds = state.versions.iter().filter(|v| v.playable && taken(v.number)).map(|v| v.number).collect();
    (builds, without_workspace(state))
}

/// Finished tasks whose folder is gone although the record still has it.
fn without_workspace(state: &State) -> Vec<u32> {
    let missing = |t: &&TaskRecord| {
        t.card.state == TaskState::Done
            && t.workspace.state == WorkspaceState::Ready
            && t.workspace.path.as_ref().is_some_and(|p| !p.0.exists())
    };
    state.tasks.values().filter(missing).map(|t| t.card.id).collect()
}

fn build_name(version: u32) -> String {
    format!("Runnable copy of version {version}")
}

/// Everything that may go, in the order it goes: build output, caches, worktrees, transcripts.
fn plan(places: &Places, state: &State, only: Option<u32>, open: &[PathBuf]) -> IdeResult<Plan> {
    let mut plan = Plan::default();
    let folder = git::project_folder(&places.root)?;
    let mut worktrees = Vec::new();
    let mut outputs = Vec::new();
    let mut seen: Vec<PathBuf> = Vec::new();
    for (id, task) in state.tasks.iter().filter(|(id, _)| only.is_none_or(|o| o == **id)) {
        let Some(path) = task.workspace.path.as_ref().map(|p| versions::checkout_root(&p.0, &folder)) else { continue };
        let path = path.as_path();
        if task.workspace.state != WorkspaceState::Ready || !path.is_dir() || seen.iter().any(|s| same(s, path)) {
            continue;
        }
        seen.push(path.to_path_buf());
        let name = path.file_name().map_or_else(|| path.display().to_string(), |n| n.to_string_lossy().into_owned());
        let what = format!("Worktree {name}");
        if task.card.state != TaskState::Done {
            if only.is_some() || !is_clean(path) {
                let why = if is_clean(path) { format!("#{id} is not done") } else { "It has uncommitted work".into() };
                plan.left.push(line(what, why, None));
            }
            continue;
        }
        match why_kept(places, state, task, path, open) {
            None => {
                let version = task.landing.as_ref().map_or(0, |l| l.version);
                worktrees.push(Item {
                    path: path.to_path_buf(),
                    kind: Kind::Worktree { task: *id },
                    line: line(
                        what,
                        format!("#{id} is done and version {version} holds all of its files"),
                        size_of(path),
                    ),
                });
            }
            Some(why) => {
                if ours(places, path) && !busy(state, path, open) {
                    outputs.extend(outputs_of(path, &name));
                }
                plan.left.push(line(what, why, None));
            }
        }
    }

    if only.is_none() {
        plan.items.extend(old_builds(places, state));
    }
    plan.items.extend(outputs);
    if only.is_none() {
        caches(places, state, &mut plan);
    }
    plan.items.extend(worktrees);
    if only.is_none() {
        plan.items.extend(old_transcripts(places));
    }
    Ok(plan)
}

fn is_clean(path: &Path) -> bool {
    git::changed(path, "", git::says_nothing).is_ok_and(|files| files.is_empty())
}

/// Whether `path` is a folder of its own inside the folder of agent worktrees.
fn ours(places: &Places, path: &Path) -> bool {
    let (Ok(path), Ok(worktrees)) = (ide_core::canonicalize(path), ide_core::canonicalize(&places.worktrees)) else {
        return false;
    };
    path != worktrees && path.starts_with(&worktrees) && !same(&path, &places.root) && !places.root.starts_with(&path)
}

/// Somebody works there: a member, the person, or a program.
fn busy(state: &State, path: &Path, open: &[PathBuf]) -> bool {
    occupied(state, path, open).is_some()
}

fn occupied(state: &State, path: &Path, open: &[PathBuf]) -> Option<String> {
    let at = |p: &Path| same(p, path) || p.starts_with(path);
    let working = |s| !matches!(s, MemberState::Gone | MemberState::Idle);
    if let Some(m) = state.members.iter().find(|m| working(m.state) && m.worktree.as_ref().is_some_and(|w| at(&w.0))) {
        return Some(format!("{} works in it", m.label));
    }
    if open.iter().any(|o| at(o)) {
        return Some("You have it open".into());
    }
    let canon = ide_core::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let table = ProcessTable::snapshot();
    table
        .entries()
        .find(|p| ide_terminal::process_cwd(p.pid).is_some_and(|cwd| cwd.starts_with(&canon)))
        .map(|p| format!("{} runs in it", p.name))
}

/// Why the worktree of a finished task has to stay; `None` when nothing in it would be lost.
/// What can't be found out is a reason too.
fn why_kept(places: &Places, state: &State, task: &TaskRecord, path: &Path, open: &[PathBuf]) -> Option<String> {
    in_use(places, state, task, path, open).unwrap_or_else(|e| Some(format!("It could not be checked: {}", e.message)))
}

fn in_use(
    places: &Places,
    state: &State,
    task: &TaskRecord,
    path: &Path,
    open: &[PathBuf],
) -> IdeResult<Option<String>> {
    let id = task.card.id;
    if task.card.state != TaskState::Done {
        return Ok(Some(format!("#{id} is not done")));
    }
    if !ours(places, path) {
        return Ok(Some("It is not one of the factory's own folders".into()));
    }
    let Some(landing) = &task.landing else {
        return Ok(Some(format!("#{id} did not become a version")));
    };
    let shares = |t: &&TaskRecord| {
        t.card.id != id && t.workspace.path.as_ref().is_some_and(|p| same(&p.0, path) || p.0.starts_with(path))
    };
    if let Some(other) = state.tasks.values().find(shares) {
        return Ok(Some(format!("#{} uses it too", other.card.id)));
    }
    if let Some(why) = occupied(state, path, open) {
        return Ok(Some(why));
    }
    let root = &places.root;
    let main = main_repository(places)?;
    let Some(listed) = main.worktrees()?.into_iter().find(|w| same(&w.path.0, path)) else {
        return Ok(Some("Git does not know it as a worktree of this project".into()));
    };
    if listed.main || listed.submodule {
        return Ok(Some("It is a checkout of its own".into()));
    }
    if listed.locked {
        return Ok(Some("It is locked in Git".into()));
    }
    let repo = Repo::discover(path)?.ok_or_else(|| IdeError::unavailable("The worktree can't be read"))?;
    if !same(repo.root(), path) {
        return Ok(Some("Git does not know it as a worktree of this project".into()));
    }
    if repo.operation()?.is_some() {
        return Ok(Some("A merge or rebase in it is not finished".into()));
    }
    if !git::changed(path, "", git::says_nothing)?.is_empty() {
        let builder = state.members.iter().find(|m| m.worktree.as_ref().is_some_and(|w| w.0.starts_with(path)));
        return Ok(Some(match builder {
            Some(m) => format!("It has uncommitted work ({} worked in it)", m.label),
            None => "It has uncommitted work".into(),
        }));
    }
    // A submodule has commits and files of its own.
    if path.join(".gitmodules").exists()
        && git::text(path, &["submodule", "status"])?.lines().any(|l| !l.starts_with('-'))
    {
        return Ok(Some("It has submodules checked out".into()));
    }
    // The way back: the version's own reference, still naming the landed commit.
    let kept = versions::commit_of(root, &versions::version_ref(landing.version));
    if kept.is_none() || kept != versions::commit_of(root, &landing.commit) {
        return Ok(Some(format!("Version {} is not kept in the repository yet", landing.version)));
    }
    let head = listed.head.unwrap_or_default();
    let on_branch = listed.branch.is_some() || git::contains(root, &landing.commit, &head)?;
    if head.is_empty() || !on_branch {
        return Ok(Some("It holds commits that are on no branch".into()));
    }
    if let Some(file) = own_ignored_file(root, path)? {
        return Ok(Some(format!("It holds a file that Git ignores and exists nowhere else: {file}")));
    }
    Ok(None)
}

/// Ignored files and folders, whole folders as one (`node_modules/`).
fn ignored(path: &Path) -> IdeResult<Vec<String>> {
    versions::listing(path, &["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"])
}

fn is_output(rel: &str) -> bool {
    rel.split('/').any(|part| OUTPUT.contains(&part))
}

/// The first ignored file that no build makes and the main checkout does not have the same of.
fn own_ignored_file(root: &Path, path: &Path) -> IdeResult<Option<String>> {
    let top = versions::checkout_root(root, &git::project_folder(root)?);
    const JUNK: &[&str] = &[".DS_Store", "Thumbs.db", "desktop.ini"];
    for rel in ignored(path)?.into_iter().filter(|rel| !is_output(rel)) {
        let name = rel.trim_end_matches('/').rsplit('/').next().unwrap_or_default();
        if JUNK.contains(&name) || git::says_nothing(&rel) || name.ends_with(".tsbuildinfo") || name.ends_with(".log") {
            continue;
        }
        if !same_content(&top.join(&rel), &path.join(&rel)) {
            return Ok(Some(rel));
        }
    }
    Ok(None)
}

fn same_content(a: &Path, b: &Path) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(b) else { return true };
    if meta.is_symlink() {
        // The link goes, not what it names.
        return true;
    }
    if meta.is_dir() {
        return std::fs::read_dir(b).is_ok_and(|entries| {
            entries.into_iter().all(|e| e.is_ok_and(|e| same_content(&a.join(e.file_name()), &e.path())))
        });
    }
    // Larger files are not compared: they count as the person's.
    meta.len() <= 16 << 20
        && std::fs::metadata(a).is_ok_and(|m| m.len() == meta.len())
        && matches!((std::fs::read(a), std::fs::read(b)), (Ok(a), Ok(b)) if a == b)
}

/// Build output of a finished task's worktree that itself has to stay.
fn outputs_of(path: &Path, name: &str) -> Vec<Item> {
    let Ok(ignored) = ignored(path) else { return Vec::new() };
    ignored
        .into_iter()
        .filter_map(|rel| rel.strip_suffix('/').map(str::to_owned))
        .filter(|rel| rel.rsplit('/').next().is_some_and(|last| OUTPUT.contains(&last)))
        .map(|rel| {
            let folder = path.join(&rel);
            let bytes = size_of(&folder);
            Item {
                path: folder,
                kind: Kind::Folder,
                line: line(format!("{rel} in {name}"), "Made again by the next build or install", bytes),
            }
        })
        .collect()
}

fn old_builds(places: &Places, state: &State) -> Vec<Item> {
    let mut numbers: Vec<u32> = state.versions.iter().filter(|v| !v.current).map(|v| v.number).collect();
    numbers.sort_unstable_by(|a, b| b.cmp(a));
    numbers
        .into_iter()
        .skip(RECENT_BUILDS)
        // Without the way back in Git the copy may be all there is.
        .filter(|n| versions::commit_of(&places.root, &versions::version_ref(*n)).is_some())
        .map(|n| (n, places.data.join(BUILDS).join(format!("v{n}"))))
        .filter(|(_, path)| path.is_dir())
        .map(|(n, path)| {
            let bytes = size_of(&path);
            Item { path, kind: Kind::Folder, line: line(build_name(n), "It can be built again from its commit", bytes) }
        })
        .collect()
}

fn caches(places: &Places, state: &State, plan: &mut Plan) {
    let Ok(entries) = std::fs::read_dir(places.data.join(CACHES)) else { return };
    let active =
        state.tasks.values().filter(|t| matches!(t.card.state, TaskState::Building | TaskState::Testing)).count();
    let mut folders: Vec<PathBuf> =
        entries.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).map(|e| e.path()).collect();
    folders.sort();
    for path in folders {
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        // Left from a cleanup; the journal has it.
        if name.starts_with(ASIDE) {
            continue;
        }
        let what = format!("Cache {name}");
        if active > 0 {
            let in_use = if active == 1 { "1 worktree".to_owned() } else { format!("{active} worktrees") };
            plan.left.push(line(what, format!("In use by {in_use}"), None));
            continue;
        }
        let bytes = size_of(&path);
        plan.items.push(Item { path, kind: Kind::Folder, line: line(what, "Filled again when it is needed", bytes) });
    }
}

fn old_transcripts(places: &Places) -> Vec<Item> {
    let mut found = Vec::new();
    let mut folders = vec![places.data.join(TRANSCRIPTS)];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            let (path, Ok(meta)) = (entry.path(), entry.metadata()) else { continue };
            if meta.is_dir() {
                folders.push(path);
                continue;
            }
            let age = meta.modified().ok().and_then(|m| SystemTime::now().duration_since(m).ok()).unwrap_or_default();
            let done = path.extension().is_some_and(|e| e == "gz" || e == "part");
            if meta.is_file() && !done && age >= OLD_TRANSCRIPT {
                let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                let line = line(format!("Transcript {name}"), "Compressed. Nothing of it is lost", None);
                found.push(Item { path, kind: Kind::Transcript, line });
            }
        }
    }
    found.sort_by(|a, b| a.path.cmp(&b.path));
    found
}

const ASIDE: &str = ".openidea-reclaim-";

/// Moves a folder aside in one step, then deletes it.
fn put_aside(places: &Places, journal: &mut Journal, item: &Item, worktree: bool) -> IdeResult<()> {
    let parent = item.path.parent().ok_or_else(|| IdeError::internal("a folder without a parent"))?;
    let moving = Moving {
        from: item.path.clone(),
        aside: parent.join(format!("{ASIDE}{}", uuid::Uuid::new_v4().simple())),
        worktree,
        line: item.line.clone(),
    };
    journal.moving.push(moving.clone());
    write_journal(places, journal)?;
    let result = std::fs::rename(&moving.from, &moving.aside).map_err(IdeError::from);
    let result = result.and_then(|()| finish_move(places, &moving));
    if result.is_ok() {
        journal.reclaimed.push(moving.line);
    }
    // What could not be deleted stays listed for the next cleanup.
    if !moving.aside.exists() {
        journal.moving.pop();
    }
    result
}

/// Carries on where a cleanup stopped. A folder that was not moved yet is left as it is.
fn finish_moves(places: &Places, journal: &mut Journal) -> IdeResult<()> {
    for moving in std::mem::take(&mut journal.moving) {
        let named = moving.aside.file_name().is_some_and(|n| n.to_string_lossy().starts_with(ASIDE));
        // Neither place has it: it was deleted, only the note was missing.
        if !named || (!moving.aside.exists() && moving.from.exists()) {
            continue;
        }
        match finish_move(places, &moving) {
            Ok(()) => journal.reclaimed.push(moving.line),
            Err(e) => {
                tracing::warn!("cleaning up {}: {}", moving.aside.display(), e.message);
                if moving.aside.exists() {
                    journal.moving.push(moving);
                }
            }
        }
    }
    write_journal(places, journal)
}

/// Deletes what was moved aside. A worktree is looked at once more: what was written into it
/// between the check and the move brings it back.
fn finish_move(places: &Places, moving: &Moving) -> IdeResult<()> {
    if moving.worktree && moving.aside.exists() {
        let changed = git::changed(&moving.aside, "", git::says_nothing);
        if changed.is_ok_and(|files| !files.is_empty()) && !moving.from.exists() {
            std::fs::rename(&moving.aside, &moving.from)?;
            git::run(&places.root, &["worktree", "repair", &moving.from.to_string_lossy()])?;
            return Err(IdeError::unavailable("It has uncommitted work"));
        }
    }
    if moving.worktree {
        forget_worktree(places, moving)?;
    }
    if moving.aside.exists() { remove_all(&moving.aside) } else { Ok(()) }
}

/// Ends Git's entry for a worktree whose folder was moved aside, and no other entry.
fn forget_worktree(places: &Places, moving: &Moving) -> IdeResult<()> {
    let main = main_repository(places)?;
    let is = |w: &Path, p: &Path| w == p || (w.file_name() == p.file_name() && same_parent(w, p));
    let listed = main.worktrees()?.into_iter().filter(|w| !w.main);
    for w in listed {
        // Git may have noticed the move.
        let gone = is(&w.path.0, &moving.from) && !moving.from.exists();
        if gone || is(&w.path.0, &moving.aside) {
            main.remove_worktree(&w.path.0, true)?;
        }
    }
    Ok(())
}

fn main_repository(places: &Places) -> IdeResult<Repo> {
    let main =
        Repo::discover(&places.root)?.ok_or_else(|| IdeError::unavailable("The project is not in a Git repository"))?;
    main.set_execution_allowed(true);
    Ok(main)
}

fn same_parent(a: &Path, b: &Path) -> bool {
    matches!((a.parent(), b.parent()), (Some(a), Some(b)) if same(a, b))
}

/// Deletes a folder, also one with read-only folders in it (a module cache).
fn remove_all(path: &Path) -> IdeResult<()> {
    if std::fs::remove_dir_all(path).is_ok() {
        return Ok(());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut folders = vec![path.to_path_buf()];
        while let Some(folder) = folders.pop() {
            let _ = std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o700));
            for entry in std::fs::read_dir(&folder).into_iter().flatten().flatten() {
                if entry.file_type().is_ok_and(|t| t.is_dir()) {
                    folders.push(entry.path());
                }
            }
        }
    }
    match std::fs::remove_dir_all(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

fn read_journal(places: &Places) -> Journal {
    std::fs::read(places.data.join(JOURNAL)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn write_journal(places: &Places, journal: &Journal) -> IdeResult<()> {
    let bytes = serde_json::to_vec_pretty(journal).map_err(|e| IdeError::internal(e.to_string()))?;
    ide_vfs::write_atomic(&places.data.join(JOURNAL), &bytes).map(drop)
}

/// Replaces a file by `<name>.gz`, once that was read back and found the same. Returns what it saved.
fn compress(path: &Path) -> IdeResult<u64> {
    use std::io::Write;
    let bytes = std::fs::read(path)?;
    let with = |ending: &str| {
        let mut name = path.as_os_str().to_owned();
        name.push(ending);
        PathBuf::from(name)
    };
    let (part, packed) = (with(".gz.part"), with(".gz"));
    let mut file = flate2::write::GzEncoder::new(std::fs::File::create(&part)?, flate2::Compression::default());
    file.write_all(&bytes)?;
    file.finish()?.sync_all()?;
    if unpack(&part)? != bytes {
        std::fs::remove_file(&part)?;
        return Err(IdeError::internal("the compressed copy differs"));
    }
    std::fs::rename(&part, &packed)?;
    std::fs::remove_file(path)?;
    let now = std::fs::metadata(&packed)?.len();
    Ok((bytes.len() as u64).saturating_sub(now))
}

fn unpack(path: &Path) -> IdeResult<Vec<u8>> {
    use std::io::Read;
    let mut out = Vec::new();
    flate2::read::GzDecoder::new(std::fs::File::open(path)?).read_to_end(&mut out)?;
    Ok(out)
}

/// A transcript, whether it was compressed in the meantime or not.
pub fn read_transcript(path: &Path) -> IdeResult<Vec<u8>> {
    if path.exists() {
        return Ok(std::fs::read(path)?);
    }
    let mut packed = path.as_os_str().to_owned();
    packed.push(".gz");
    unpack(Path::new(&packed))
}

/// What happened, with what was kept of the tasks whose worktree went.
fn receipt(state: &State, tasks: &[u32], reclaimed: Vec<CleanupLine>, left_alone: Vec<CleanupLine>) -> CleanupReceipt {
    let mut kept = Vec::new();
    for task in tasks.iter().filter_map(|id| state.tasks.get(id)) {
        let id = task.card.id;
        let messages: Vec<_> = state.messages.iter().filter(|m| m.task == Some(id)).collect();
        let of = if tasks.len() > 1 { format!(" of #{id}") } else { String::new() };
        if !messages.is_empty() {
            kept.push(line(format!("Conversation{of}"), format!("Every message, {} in all", messages.len()), None));
        }
        let proof: BTreeSet<&str> = messages
            .iter()
            .flat_map(|m| &m.proof)
            .chain(task.checks.iter().flat_map(|c| &c.proof))
            .filter(|p| p.available)
            .map(|p| p.digest.as_str())
            .collect();
        if !proof.is_empty() {
            let files = if proof.len() == 1 { "1 file".to_owned() } else { format!("{} files", proof.len()) };
            kept.push(line(format!("Proof{of}"), files, None));
        }
        if let Some(landing) = &task.landing {
            kept.push(line(
                format!("Version {}", landing.version),
                format!("The recovery point on {}", landing.branch),
                None,
            ));
        }
        if let Some(branch) = &task.workspace.branch {
            kept.push(line(format!("Branch {branch}"), "With every commit on it", None));
        }
    }
    let freed_bytes = reclaimed.iter().filter_map(|l| l.bytes).sum();
    let at_ms = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default().as_millis() as f64;
    CleanupReceipt { at_ms, freed_bytes, reclaimed, kept, left_alone }
}

#[cfg(test)]
mod tests {
    use super::super::versions::tests::{Project, commit, git_in, landed, project};
    use super::*;
    use ide_core::IpcPath;

    /// Task 1 landed as version 1 from its worktree, which is clean.
    fn finished() -> (Project, Places, PathBuf) {
        let mut p = project();
        let path = p.worktree(1);
        std::fs::write(path.join("a.txt"), "two\n").unwrap();
        commit(&path, "work");
        landed(&mut p, 1, &path);
        let places = Places { root: p.root.clone(), data: p.dir.path().join("data"), worktrees: p.worktrees.clone() };
        (p, places, path)
    }

    fn why(receipt: &CleanupReceipt) -> &str {
        receipt.left_alone.first().map_or("", |l| l.why.as_str())
    }

    #[test]
    fn a_finished_worktree_goes_and_everything_else_stays() {
        let (p, places, path) = finished();
        let planned = cleanup_preview(&places, &p.state, None, &[]).unwrap();
        assert_eq!(planned.reclaimed.len(), 1);
        assert!(path.exists(), "a preview changes nothing");

        let done = clean(&places, &p.state, None, &[], "e1").unwrap();
        assert!(!path.exists() && done.freed_bytes > 0.0, "{done:?}");
        assert!(done.kept.iter().any(|l| l.what == "Version 1"));
        let listed = git_in(&p.root, &["worktree", "list", "--porcelain"]);
        assert_eq!(listed.matches("worktree ").count(), 1, "{listed}");
        // Branch, version and product are where they were.
        git_in(&p.root, &["rev-parse", "--verify", "refs/heads/factory/1"]);
        git_in(&p.root, &["rev-parse", "--verify", "refs/openidea/factory/v1"]);
        assert_eq!(gone(&places, &p.state, &done).1, [1]);
        // The same request again, the same answer.
        assert_eq!(clean(&places, &p.state, None, &[], "e1").unwrap(), done);
    }

    #[test]
    fn uncommitted_work_is_never_removed() {
        for (file, text) in [("a.txt", "mine\n"), ("new.txt", "mine\n")] {
            let (p, places, path) = finished();
            std::fs::write(path.join(file), text).unwrap();
            let done = clean(&places, &p.state, None, &[], "e").unwrap();
            assert!(done.reclaimed.is_empty() && why(&done).contains("uncommitted"), "{done:?}");
            assert_eq!(std::fs::read_to_string(path.join(file)).unwrap(), text);
        }
        // Staged only.
        let (p, places, path) = finished();
        std::fs::write(path.join("a.txt"), "staged\n").unwrap();
        git_in(&path, &["add", "a.txt"]);
        assert!(clean(&places, &p.state, None, &[], "e").unwrap().reclaimed.is_empty());
    }

    #[test]
    fn what_the_ide_writes_by_itself_keeps_no_worktree() {
        let (p, places, path) = finished();
        std::fs::create_dir_all(path.join(".openidea")).unwrap();
        std::fs::write(path.join(".openidea/.gitignore"), "/shelf/\n/changelists.json\n").unwrap();
        std::fs::write(path.join(".openidea/changelists.json"), "{}").unwrap();
        let done = clean(&places, &p.state, None, &[], "e").unwrap();
        assert!(!path.exists(), "{done:?}");
    }

    #[test]
    fn a_file_only_git_ignores_is_work_too() {
        let (p, places, path) = finished();
        std::fs::write(path.join(".env.local"), "KEY=1\n").unwrap();
        std::fs::create_dir_all(path.join("node_modules/x")).unwrap();
        std::fs::write(path.join("node_modules/x/i.js"), "1").unwrap();
        let done = clean(&places, &p.state, None, &[], "e1").unwrap();
        assert!(why(&done).contains(".env.local"), "{done:?}");
        // What an install makes again went, the file did not.
        assert!(path.join(".env.local").exists() && !path.join("node_modules").exists());
        // The same file in the main checkout: a copy, so nothing is lost.
        std::fs::write(p.root.join(".env.local"), "KEY=1\n").unwrap();
        clean(&places, &p.state, None, &[], "e2").unwrap();
        assert!(!path.exists());
    }

    #[test]
    fn nothing_goes_without_a_way_back() {
        let (p, places, path) = finished();
        git_in(&p.root, &["update-ref", "-d", "refs/openidea/factory/v1"]);
        assert!(why(&clean(&places, &p.state, None, &[], "e").unwrap()).contains("not kept"));
        assert!(path.exists());

        let (p, places, path) = finished();
        git_in(&path, &["checkout", "-q", "--detach"]);
        std::fs::write(path.join("a.txt"), "three\n").unwrap();
        commit(&path, "on no branch");
        assert!(why(&clean(&places, &p.state, None, &[], "e").unwrap()).contains("on no branch"));
        assert!(path.exists());
    }

    #[test]
    fn folders_in_use_open_or_not_ours_stay() {
        let (p, places, path) = finished();
        assert_eq!(
            why(&clean(&places, &p.state, None, std::slice::from_ref(&path), "e1").unwrap()),
            "You have it open"
        );

        // The record names a folder outside the factory's own.
        let mut other = p.state.clone();
        let outside = p.dir.path().join("elsewhere");
        git_in(&p.root, &["worktree", "add", "-q", "-b", "mine", outside.to_str().unwrap()]);
        other.tasks.get_mut(&1).unwrap().workspace.path = Some(IpcPath(outside.clone()));
        assert!(why(&clean(&places, &other, None, &[], "e2").unwrap()).contains("factory's own"));
        // Or the project itself.
        other.tasks.get_mut(&1).unwrap().workspace.path = Some(IpcPath(p.root.clone()));
        clean(&places, &other, None, &[], "e3").unwrap();
        assert!(outside.exists() && p.root.join("a.txt").exists());

        let mut unfinished = p.state.clone();
        unfinished.tasks.get_mut(&1).unwrap().card.state = TaskState::Testing;
        clean(&places, &unfinished, Some(1), &[], "e4").unwrap();
        assert!(path.exists());
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_program_in_the_folder_keeps_it() {
        let (p, places, path) = finished();
        let mut child = std::process::Command::new("sleep").arg("30").current_dir(&path).spawn().unwrap();
        let done = clean(&places, &p.state, None, &[], "e").unwrap();
        child.kill().unwrap();
        child.wait().unwrap();
        assert!(why(&done).contains("runs in it"), "{done:?}");
        assert!(path.exists());
    }

    #[test]
    fn a_cleanup_that_was_cut_off_is_finished() {
        // After the folder was moved aside, before anything was deleted.
        let (p, places, path) = finished();
        std::fs::create_dir_all(&places.data).unwrap();
        let aside = path.with_file_name(format!("{ASIDE}x"));
        let moving =
            Moving { from: path.clone(), aside: aside.clone(), worktree: true, line: line("Worktree 1", "", Some(5)) };
        let journal = Journal { request: "e1".into(), moving: vec![moving.clone()], ..Journal::default() };
        write_journal(&places, &journal).unwrap();
        std::fs::rename(&path, &aside).unwrap();
        let done = clean(&places, &p.state, None, &[], "e1").unwrap();
        assert_eq!(done.freed_bytes, 5.0);
        assert!(!aside.exists());
        assert!(!git_in(&p.root, &["worktree", "list"]).contains("factory/1"));

        // Written into after the check, before the move: it comes back.
        let (p, places, path) = finished();
        std::fs::create_dir_all(&places.data).unwrap();
        let aside = path.with_file_name(format!("{ASIDE}z"));
        let late = Moving { from: path.clone(), aside: aside.clone(), ..moving.clone() };
        write_journal(&places, &Journal { moving: vec![late], ..Journal::default() }).unwrap();
        std::fs::write(path.join("late.txt"), "mine\n").unwrap();
        std::fs::rename(&path, &aside).unwrap();
        assert!(clean(&places, &p.state, None, &[], "e3").unwrap().reclaimed.is_empty());
        assert_eq!(std::fs::read_to_string(path.join("late.txt")).unwrap(), "mine\n");
        assert_eq!(git_in(&path, &["branch", "--show-current"]), "factory/1");

        // Before it was moved: checked again from the start, and now there is work in it.
        let (p, places, path) = finished();
        std::fs::create_dir_all(&places.data).unwrap();
        let moving = Moving { from: path.clone(), aside: path.with_file_name(format!("{ASIDE}y")), ..moving };
        write_journal(&places, &Journal { moving: vec![moving], ..Journal::default() }).unwrap();
        std::fs::write(path.join("a.txt"), "mine\n").unwrap();
        assert!(clean(&places, &p.state, None, &[], "e2").unwrap().reclaimed.is_empty());
        assert_eq!(std::fs::read_to_string(path.join("a.txt")).unwrap(), "mine\n");
    }

    #[test]
    fn caches_wait_for_running_work_and_transcripts_are_only_packed() {
        let (mut p, places, _) = finished();
        let cache = places.data.join(CACHES).join("npm");
        std::fs::create_dir_all(&cache).unwrap();
        std::fs::write(cache.join("x"), "x").unwrap();
        let transcripts = places.data.join(TRANSCRIPTS);
        std::fs::create_dir_all(&transcripts).unwrap();
        let (old, new) = (transcripts.join("old.jsonl"), transcripts.join("new.jsonl"));
        let text = "line\n".repeat(5000);
        std::fs::write(&old, &text).unwrap();
        std::fs::write(&new, &text).unwrap();
        let long_ago = SystemTime::now() - OLD_TRANSCRIPT - Duration::from_secs(60);
        std::fs::File::options().write(true).open(&old).unwrap().set_modified(long_ago).unwrap();

        p.state.tasks.get_mut(&1).unwrap().card.state = TaskState::Building;
        clean(&places, &p.state, None, &[], "e1").unwrap();
        assert!(cache.exists());
        p.state.tasks.get_mut(&1).unwrap().card.state = TaskState::Done;
        clean(&places, &p.state, None, &[], "e2").unwrap();
        assert!(!cache.exists() && !old.exists() && new.exists());
        assert_eq!(read_transcript(&old).unwrap(), text.as_bytes());
        assert_eq!(read_transcript(&new).unwrap(), text.as_bytes());
    }

    #[test]
    fn builds_share_the_allowed_cores() {
        let limits = Limits {
            spend_usd: None,
            cpu_cores: Some(8),
            memory_gb: None,
            disk_gb: None,
            builders: 3,
            testers: 2,
            review_ms: None,
        };
        assert!(build_env(&limits, 3).contains(&("CARGO_BUILD_JOBS".into(), "2".into())));
        assert!(build_env(&limits, 20).contains(&("MAKEFLAGS".into(), "-j1".into())));
        assert!(build_env(&Limits { cpu_cores: None, ..limits }, 3).is_empty());
    }
}
