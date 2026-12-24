//! What the factory uses on this machine, keeping it inside its limits, and cleaning up.
//!
//! Measuring reads one process listing and the working folder of our own child processes; the
//! folders are measured less often. Everything the project needs is counted: the IDE with its
//! language servers, the person's checkout and every worktree. Nothing here caps a process: a limit
//! is kept by what [`super::gate`] lets start, by telling builds how many cores to take and by a
//! lower priority. Only processes this host started are ever stopped.
//!
//! Cleaning removes what can be made again. A folder is checked right before it goes, moved aside
//! in one step and deleted from there, with a journal in the factory's private folder, so a
//! cleanup that was cut off is finished by the next one. A worktree is deleted only after a check of
//! the folder that was moved aside said that nothing in it would be lost. A check that fails says
//! nothing, so the worktree stays.

use super::versions::{self, same};
use super::{gate, git, saved};
use crate::Host;
use ide_core::{IdeError, IdeResult, IpcPath};
use ide_factory::limits::{self, Sample};
use ide_factory::state::TaskRecord;
use ide_factory::{
    CleanupLine, CleanupReceipt, Factory, HostSize, Limits, Member, MemberState, Role, State, TaskState, UsagePart,
    UsagePlace, WorkspaceState,
};
use ide_vcs::Repo;
use ide_workspace::memory::{self, CpuSampler, ProcEntry, ProcessTable};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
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
/// In a folder of [`saved::FOLDER`]: the kind of checkout it was saved from.
const CAME_FROM: &str = "from";
/// The factory's own short-lived copies. What was saved from anything else may be a person's work.
const TEMPORARY: &[&str] = &["land", "check", "pr", "commit", "setup"];
const OLD_TEMPORARY: Duration = Duration::from_secs(14 * 24 * 3600);
const OLD_SAVED: Duration = Duration::from_secs(30 * 24 * 3600);
const TEMPORARY_GOES: &str = "Mostly build and test output, saved more than 14 days ago";
const DISK_EVERY: Duration = Duration::from_secs(600);
const LIST_EVERY: Duration = Duration::from_secs(60);
/// Ignored folders that a build or an install makes again.
pub(super) const OUTPUT: &[&str] = &[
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
    listed: Option<(Instant, Vec<PathBuf>)>,
    sizes_at: Option<Instant>,
    sizing: bool,
    /// Measured since the last look, which takes it along.
    fresh: Option<Sizes>,
    /// By folder, as last measured.
    sizes: HashMap<PathBuf, f64>,
}

/// What the folders take on the disk. `total` is `None` when one that exists can't be read.
#[derive(Clone, Debug, Default, PartialEq)]
struct Sizes {
    total: Option<f64>,
    folders: HashMap<PathBuf, f64>,
    /// The workspaces, by their task.
    tasks: Vec<(u32, f64)>,
}

/// A checkout of the project that is counted on its own.
#[derive(Clone, Debug, PartialEq)]
struct Folder {
    path: PathBuf,
    place: UsagePlace,
    task: Option<u32>,
    member: Option<String>,
    role: Option<Role>,
}

/// What of the IDE works for this project, and what doesn't.
#[derive(Clone, Debug, Default)]
pub struct Around {
    /// The project's language servers.
    pub servers: Vec<u32>,
    /// Other projects that are open here: what runs in them is not this one's.
    pub others: Vec<PathBuf>,
}

/// What this machine has, with the whole disk that `root` is on.
pub fn machine(root: &Path) -> HostSize {
    HostSize {
        cores: std::thread::available_parallelism().ok().and_then(|n| u32::try_from(n.get()).ok()),
        memory_gb: ide_workspace::process::total_memory_bytes().map(|b| b as f64 / limits::MEMORY_GB),
        disk_gb: crate::ops::host_metrics::disk_space(root).map(|(_, total)| total as f64 / limits::DISK_GB),
    }
}

impl Around {
    pub fn of(host: &Host, root: &Path) -> Self {
        let mut out = Self::default();
        for project in host.projects() {
            if same(&super::home(&project), root) {
                out.servers.extend(project.lsp.servers().iter().filter_map(|s| s.pid));
            } else {
                out.others.push(ide_core::canonicalize(&project.root).unwrap_or_else(|_| project.root.clone()));
            }
        }
        out
    }
}

/// Our own descendants that work for the factory: the trees of `roots` (a member's name, or none
/// for a build or run) and whatever works inside one of its worktrees.
fn processes(table: &ProcessTable, places: &Places, state: &State, roots: &[(Option<String>, u32)]) -> BTreeSet<u32> {
    let ours: HashSet<u32> = table.tree(std::process::id()).into_iter().skip(1).collect();
    let folders: Vec<PathBuf> =
        folders(places, state, &[]).into_iter().filter(|f| f.place == UsagePlace::Worktree).map(|f| f.path).collect();
    let here = |pid: &u32| {
        ide_terminal::process_cwd(*pid).is_some_and(|cwd| folders.iter().any(|folder| cwd.starts_with(folder)))
    };
    let tops = roots.iter().map(|(_, pid)| *pid).chain(ours.iter().copied().filter(here));
    tops.flat_map(|pid| table.tree(pid)).filter(|pid| ours.contains(pid)).collect()
}

/// The person's checkout first, then every worktree: those Git lists and those the record names.
fn folders(places: &Places, state: &State, listed: &[PathBuf]) -> Vec<Folder> {
    let canon = |p: &Path| ide_core::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let main = canon(&places.root);
    let mut out = vec![Folder { path: main.clone(), place: UsagePlace::Main, task: None, member: None, role: None }];
    let worktree = |path| Folder { path, place: UsagePlace::Worktree, task: None, member: None, role: None };
    // The project may be a folder inside its repository: then the main checkout holds it.
    let listed = listed.iter().map(|p| canon(p)).filter(|p| !main.starts_with(p));
    out.extend(listed.map(worktree));
    // One Git was not asked about yet is added.
    let mut at = |path: &IpcPath| {
        let path = Some(canon(&path.0)).filter(|p| *p != main && p.is_dir())?;
        let known = place_of(&out, &path).filter(|i| *i > 0);
        Some(known.unwrap_or_else(|| {
            out.push(worktree(path));
            out.len() - 1
        }))
    };
    let named = |t: &TaskRecord| Some((t.workspace.path.clone()?, t.card.id));
    let tasks: Vec<(usize, u32)> =
        state.tasks.values().filter_map(named).filter_map(|(path, id)| Some((at(&path)?, id))).collect();
    let there = state.members.iter().filter(|m| m.state != MemberState::Gone && m.task.is_some());
    let members: Vec<(usize, &Member)> = there.filter_map(|m| Some((at(m.worktree.as_ref()?)?, m))).collect();
    for (i, m) in members {
        (out[i].member, out[i].role, out[i].task) = (Some(m.name.clone()), Some(m.role), m.task);
    }
    for (i, id) in tasks {
        out[i].task.get_or_insert(id);
    }
    out
}

/// The innermost folder that holds `path`: a worktree may lie inside the main checkout.
fn place_of(folders: &[Folder], path: &Path) -> Option<usize> {
    let holds = folders.iter().enumerate().filter(|(_, f)| path.starts_with(&f.path));
    holds.max_by_key(|(_, f)| f.path.components().count()).map(|(i, _)| i)
}

/// Whose a process is: the IDE's, or that of a folder by its place in the list.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Owner {
    Ide,
    Folder(usize),
    /// Another project's.
    Other,
}

/// Everything this host runs, each process once. A process belongs where its working folder is,
/// one without a folder of the project to whoever started it.
fn owners(
    table: &ProcessTable,
    me: u32,
    helpers: &[u32],
    around: &Around,
    folders: &[Folder],
    members: &[(Option<usize>, u32)],
    cwd: impl Fn(u32) -> Option<PathBuf>,
) -> BTreeMap<u32, Owner> {
    let mut out = BTreeMap::from([(me, Owner::Ide)]);
    let ours = table.tree(me);
    let mine: HashSet<u32> = ours.iter().copied().collect();
    for pid in helpers {
        out.insert(*pid, Owner::Ide);
    }
    for (folder, pid) in members {
        for pid in table.tree(*pid).into_iter().filter(|p| mine.contains(p) && *p != me) {
            out.entry(pid).or_insert(folder.map_or(Owner::Ide, Owner::Folder));
        }
    }
    for pid in &around.servers {
        for pid in table.tree(*pid).into_iter().filter(|p| mine.contains(p) && *p != me) {
            out.entry(pid).or_insert(Owner::Ide);
        }
    }
    // Parents come first.
    for pid in ours {
        if out.contains_key(&pid) {
            continue;
        }
        let at = cwd(pid);
        let folder = at.as_ref().and_then(|at| place_of(folders, at));
        let parent = table.get(pid).map(|p| p.ppid).filter(|p| *p != me).and_then(|p| out.get(&p).copied());
        let owner = match (folder, parent) {
            (Some(i), _) => Owner::Folder(i),
            (None, Some(parent)) => parent,
            (None, None) if at.as_ref().is_some_and(|at| around.others.iter().any(|o| at.starts_with(o))) => {
                Owner::Other
            }
            (None, None) => Owner::Ide,
        };
        out.insert(pid, owner);
    }
    out
}

/// The agents and the helpers they started for themselves, such as MCP servers. A process that may
/// be a build, a test or a run is the project's, with all it started.
fn own_of_agents(table: &ProcessTable, agents: &[u32], helps: impl Fn(&ProcEntry) -> bool) -> HashSet<u32> {
    let mut own = HashSet::new();
    let mut next: Vec<u32> = agents.iter().copied().filter(|pid| table.get(*pid).is_some()).collect();
    while let Some(pid) = next.pop() {
        if own.insert(pid) {
            let children = table.children(pid).iter().copied();
            next.extend(children.filter(|child| table.get(*child).is_some_and(&helps)));
        }
    }
    own
}

/// Programs that run what they are told, so what they are for is not known without that.
const RUNNERS: &[&str] = &["node", "nodejs", "bun", "deno", "python", "python3", "ruby", "perl", "php", "npm exec"];
/// What agents run their commands in, and programs whose label never says what they run.
const COMMANDS: &[&str] = &[
    "sh",
    "bash",
    "zsh",
    "dash",
    "ash",
    "ksh",
    "fish",
    "cmd",
    "powershell",
    "pwsh",
    "env",
    "sudo",
    "sandbox-exec",
    "bwrap",
    "codex-linux-sandbox",
    "java",
    "javaw",
    "uv",
    "uvx",
    "npx",
];

/// Whether a child of an agent is a helper of its own. In doubt it is not.
fn is_helper(program: &str, runs: Option<&str>) -> bool {
    let name = program.trim_start_matches('-').to_ascii_lowercase();
    let name = name.strip_suffix(".exe").unwrap_or(&name);
    !(name.is_empty()
        || COMMANDS.contains(&name)
        || runs.is_none() && (RUNNERS.contains(&name) || name.starts_with("python3."))
        || gate::may_build(name, runs))
}

/// Adds up what every process takes, as (cores, bytes), into the part of its owner: the IDE's first,
/// then one for each folder. Returns the sum of all of them. What agents take for themselves (`own`)
/// is told apart within a folder's part; in the IDE's own part everything is the IDE's.
fn add_up(
    parts: &mut [UsagePart],
    owners: &BTreeMap<u32, Owner>,
    own: &HashSet<u32>,
    mut takes: impl FnMut(u32) -> (f64, f64),
) -> (f64, f64) {
    let (mut cores, mut bytes) = (0.0, 0.0);
    for (pid, owner) in owners {
        let part = match owner {
            Owner::Ide => &mut parts[0],
            Owner::Folder(i) => &mut parts[i + 1],
            Owner::Other => continue,
        };
        let (load, memory) = takes(*pid);
        (cores, bytes) = (cores + load, bytes + memory);
        part.cpu_cores += load;
        part.memory_gb += memory / limits::MEMORY_GB;
        if part.place != UsagePlace::Ide && own.contains(pid) {
            *part.agents_cpu.get_or_insert(0.0) += load;
            *part.agents_memory_gb.get_or_insert(0.0) += memory / limits::MEMORY_GB;
        }
    }
    (cores, bytes)
}

impl Sampler {
    /// One look at the processes. Blocks for a moment.
    pub fn look(&mut self, places: &Places, state: &State, roots: &[(Option<String>, u32)], around: &Around) -> Sample {
        let me = std::process::id();
        let table = ProcessTable::snapshot();
        let mut folders = folders(places, state, &self.worktrees(places));
        // Who has no worktree works in the main checkout, beside the person.
        let working =
            |m: &&Member| m.role == Role::Lead && roots.iter().any(|(name, _)| name.as_ref() == Some(&m.name));
        if let Some(lead) = state.members.iter().find(working) {
            (folders[0].member, folders[0].role) = (Some(lead.name.clone()), Some(lead.role));
        }
        let home = |name: &Option<String>, pid: u32| {
            let known = folders.iter().position(|f| f.member.is_some() && f.member == *name);
            known.or_else(|| place_of(&folders, &ide_terminal::process_cwd(pid)?))
        };
        let members: Vec<(Option<usize>, u32)> = roots.iter().map(|(name, pid)| (home(name, *pid), *pid)).collect();
        let helpers: Vec<u32> =
            memory::responsible_webkit_helpers(&table, me).into_iter().map(|(pid, _)| pid).collect();
        let owners = owners(&table, me, &helpers, around, &folders, &members, ide_terminal::process_cwd);
        let agents: Vec<u32> = roots.iter().filter(|(name, _)| name.is_some()).map(|(_, pid)| *pid).collect();
        let own = own_of_agents(&table, &agents, |p| {
            let (program, runs) = memory::process_label(p.pid, &p.name);
            is_helper(&program, runs.as_deref())
        });
        self.cpu.retain(&table);

        let part = |place, name: String, size: Option<&f64>| UsagePart {
            place,
            name,
            task: None,
            member: None,
            role: None,
            cpu_cores: 0.0,
            memory_gb: 0.0,
            disk_gb: size.map(|b| b / limits::DISK_GB),
            agents_cpu: None,
            agents_memory_gb: None,
        };
        let mut parts = vec![part(UsagePlace::Ide, "OpenIDEA".into(), self.sizes.get(&places.data))];
        parts.extend(folders.iter().map(|f| UsagePart {
            task: f.task,
            member: f.member.clone(),
            role: f.role,
            ..part(
                f.place,
                f.path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
                self.sizes.get(&f.path),
            )
        }));
        let mut seen = false;
        let mut memory_of: BTreeMap<u32, f64> = BTreeMap::new();
        let (cores, bytes) = add_up(&mut parts, &owners, &own, |pid| {
            // The first look at a process only starts its counter.
            let load = self.cpu.percent(pid).map_or(0.0, |p| f64::from(p) / 100.0);
            let memory = memory::footprint_bytes(pid);
            seen |= memory.is_some();
            let memory = memory.unwrap_or(0) as f64;
            memory_of.insert(pid, memory);
            (load, memory)
        });
        let mut workers: BTreeMap<String, f64> = BTreeMap::new();
        for part in parts.iter().filter(|p| p.place == UsagePlace::Worktree) {
            if let Some(member) = &part.member {
                *workers.entry(member.clone()).or_default() += part.memory_gb * limits::MEMORY_GB;
            }
        }
        for (name, pid) in roots {
            if let Some(name) = name.as_ref().filter(|n| !workers.contains_key(*n)) {
                let own = table.tree(*pid).iter().filter_map(|p| memory_of.get(p)).sum();
                workers.insert(name.clone(), own);
            }
        }
        for part in &mut parts {
            part.cpu_cores = limits::round(part.cpu_cores);
            part.memory_gb = limits::round(part.memory_gb);
            part.disk_gb = part.disk_gb.map(limits::round);
            part.agents_cpu = part.agents_cpu.map(limits::round);
            part.agents_memory_gb = part.agents_memory_gb.map(limits::round);
        }
        // Checkouts nobody uses and nobody has measured say nothing.
        let says = |p: &UsagePart| {
            p.place != UsagePlace::Worktree || p.member.is_some() || p.memory_gb > 0.0 || p.disk_gb.is_some()
        };
        parts.retain(says);
        let known = table.get(me).is_some();
        let sizes = self.fresh.take();
        Sample {
            cpu_cores: known.then_some(cores),
            memory_bytes: (known && seen).then_some(bytes),
            disk_bytes: sizes.as_ref().map(|s| s.total),
            workers: workers.into_iter().collect(),
            worktrees: sizes.map(|s| s.tasks).unwrap_or_default(),
            parts,
            machine: Some(machine(&places.root)),
        }
    }

    /// The worktrees Git knows, asked again after a minute.
    fn worktrees(&mut self, places: &Places) -> Vec<PathBuf> {
        if let Some((at, known)) = &self.listed
            && at.elapsed() < LIST_EVERY
        {
            return known.clone();
        }
        let known = worktrees_of(places);
        self.listed = Some((Instant::now(), known.clone()));
        known
    }

    /// The folders are measured again soon: after a landing or a cleanup.
    pub fn disk_changed(&mut self) {
        self.sizes_at = None;
    }

    pub fn sizes_due(&self) -> bool {
        !self.sizing && self.sizes_at.is_none_or(|at| at.elapsed() >= DISK_EVERY)
    }
}

fn worktrees_of(places: &Places) -> Vec<PathBuf> {
    let listed = main_repository(places).and_then(|main| main.worktrees()).unwrap_or_default();
    listed.into_iter().filter(|w| !w.main && !w.prunable).map(|w| w.path.0).collect()
}

/// The factory's private folder, the project and every worktree of it.
fn sizes(places: &Places, folders: &[Folder]) -> Sizes {
    let mut out = Sizes { total: Some(0.0), ..Sizes::default() };
    let data = ide_core::canonicalize(&places.data).unwrap_or_else(|_| places.data.clone());
    let all: Vec<PathBuf> = folders.iter().map(|f| f.path.clone()).chain([data]).collect();
    for (i, path) in all.iter().enumerate().filter(|(_, path)| path.is_dir()) {
        // What lies inside another one is counted there.
        let inside: Vec<PathBuf> = all.iter().filter(|p| *p != path && p.starts_with(path)).cloned().collect();
        let size = size_without(path, &inside).map(|b| b as f64);
        out.total = out.total.zip(size).map(|(a, b)| a + b);
        let Some(size) = size else { continue };
        out.folders.insert(folders.get(i).map_or(&places.data, |f| &f.path).clone(), size);
        // A Tester's copy is not what a task needs for itself.
        if let Some(f) = folders.get(i).filter(|f| f.role != Some(Role::Tester))
            && let Some(task) = f.task
        {
            out.tasks.push((task, size));
        }
    }
    out
}

/// Bytes a folder takes on the disk; a file with several links counts once, a link itself does
/// not. Copy-on-write clones count in full: the system does not say what they share.
pub fn size_of(path: &Path) -> Option<u64> {
    size_without(path, &[])
}

fn size_without(path: &Path, inside: &[PathBuf]) -> Option<u64> {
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
            if meta.is_dir() && inside.contains(&entry.path()) {
                continue;
            }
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

/// What each task's worktree takes now, as (cores, GB of memory).
pub type TaskLooks = BTreeMap<u32, (f64, f64)>;

fn by_task(sample: &Sample) -> TaskLooks {
    let mut out = TaskLooks::new();
    for part in sample.parts.iter().filter(|p| p.place == UsagePlace::Worktree) {
        if let Some(task) = part.task {
            let look = out.entry(task).or_default();
            (look.0, look.1) = (look.0 + part.cpu_cores, look.1 + part.memory_gb);
        }
    }
    out
}

/// Measures and records it when it says something new. Returns what each task takes, which is
/// the same look by task.
pub async fn measure(
    host: &Host,
    factory: &Factory,
    sampler: &Arc<Mutex<Sampler>>,
    places: &Places,
    roots: Vec<(Option<String>, u32)>,
) -> IdeResult<TaskLooks> {
    let state = factory.read(State::clone).await?;
    let (sampler, places, around) = (sampler.clone(), places.clone(), Around::of(host, &places.root));
    let (state, sample) = host
        .blocking(move || {
            let sample = sampler.lock().look(&places, &state, &roots, &around);
            Ok((state, sample))
        })
        .await?;
    let looks = by_task(&sample);
    if !limits::worth_recording(&state, &sample) {
        return Ok(looks);
    }
    factory
        .record(move |change| {
            limits::measured(change, sample);
            Ok(())
        })
        .await?;
    Ok(looks)
}

/// Measures the folders; the next look takes the result along. Takes as long as they are large, and
/// the counters stay free meanwhile.
pub async fn measure_folders(factory: &Factory, sampler: &Arc<Mutex<Sampler>>, places: &Places) -> IdeResult<()> {
    let state = factory.read(State::clone).await?;
    {
        let mut sampler = sampler.lock();
        (sampler.sizing, sampler.sizes_at) = (true, Some(Instant::now()));
    }
    let at = places.clone();
    let measured = super::blocking(move || {
        let folders = folders(&at, &state, &worktrees_of(&at));
        Ok(sizes(&at, &folders))
    });
    let measured = measured.await;
    let mut sampler = sampler.lock();
    sampler.sizing = false;
    let sizes = measured?;
    sampler.sizes.clone_from(&sizes.folders);
    sampler.fresh = Some(sizes);
    Ok(())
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
    processes(&table, places, state, roots).contains(&pid) && memory::end_process_tree(std::process::id(), pid, grace)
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
    /// Nothing in it would be lost. From then on it may be there in part only.
    #[serde(default)]
    checked: bool,
    /// Why it is still there.
    #[serde(default)]
    stopped: Option<String>,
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
    /// Sizes of what only goes when the person chooses it ([`Wanted::old_saved`]).
    old_saved: Vec<Option<u64>>,
}

/// What a cleanup is for.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Wanted {
    /// One finished task; everything when `None`.
    pub task: Option<u32>,
    /// Also the uncommitted files that were saved more than 30 days ago and may be a person's work.
    /// Only the person chooses this, each time anew.
    pub old_saved: bool,
}

impl From<Option<u32>> for Wanted {
    fn from(task: Option<u32>) -> Self {
        Self { task, old_saved: false }
    }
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
    let mut plan = plan(places, state, task.into(), open)?;
    plan.left.extend(stopped(&read_journal(places)));
    let gone: Vec<u32> = plan
        .items
        .iter()
        .filter_map(|i| if let Kind::Worktree { task } = i.kind { Some(task) } else { None })
        .collect();
    let old_saved_bytes = plan.old_saved.iter().flatten().copied().reduce(|a, b| a + b).map(|b| b as f64);
    let reclaimed: Vec<CleanupLine> = plan.items.into_iter().map(|i| i.line).collect();
    Ok(CleanupReceipt { old_saved_bytes, ..receipt(state, &gone, reclaimed, plan.left) })
}

/// Removes what can go, for one finished task or everywhere, and says what happened. `open` are
/// folders the person has open. The same `request` again returns the same receipt.
pub fn clean(
    places: &Places,
    state: &State,
    wanted: Wanted,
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

    let mut plan = plan(places, state, wanted, open)?;
    plan.left.extend(stopped(&journal));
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
    let receipt = receipt(state, &without_workspace(places, state), journal.reclaimed.clone(), plan.left);
    journal.finished = Some(receipt.clone());
    write_journal(places, &journal)?;
    Ok(receipt)
}

/// Runs [`clean`] for an effect of the factory. The receipt goes back as the effect's outcome.
pub async fn clean_up(
    host: &Host,
    factory: &Factory,
    places: &Places,
    wanted: impl Into<Wanted>,
    request: &str,
) -> IdeResult<CleanupReceipt> {
    let wanted = wanted.into();
    let state = factory.read(State::clone).await?;
    let open: Vec<PathBuf> =
        host.projects().iter().map(|p| p.root.clone()).filter(|r| !same(r, &places.root)).collect();
    let (places, request) = (places.clone(), request.to_owned());
    let (receipt, builds, workspaces) = host
        .blocking(move || {
            let receipt = clean(&places, &state, wanted, &open, &request)?;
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
    (builds, without_workspace(places, state))
}

/// Finished tasks whose folder is gone although the record still has it.
fn without_workspace(places: &Places, state: &State) -> Vec<u32> {
    if !in_reach(places) {
        return Vec::new();
    }
    let missing = |t: &&TaskRecord| {
        t.card.state == TaskState::Done
            && t.workspace.state == WorkspaceState::Ready
            && t.workspace.path.as_ref().is_some_and(|p| is_gone(&p.0))
    };
    state.tasks.values().filter(missing).map(|t| t.card.id).collect()
}

/// Whether nothing is at `path`. What can't be looked at may be there.
fn is_gone(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
}

/// Whether a missing worktree is really gone: its disk may not be connected now.
fn in_reach(places: &Places) -> bool {
    places.worktrees.parent().is_some_and(Path::is_dir)
}

fn build_name(version: u32) -> String {
    format!("Runnable copy of version {version}")
}

/// Everything that may go, in the order it goes: build output, caches, worktrees, transcripts,
/// saved copies.
fn plan(places: &Places, state: &State, wanted: Wanted, open: &[PathBuf]) -> IdeResult<Plan> {
    let only = wanted.task;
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
        saved_copies(places, state, wanted.old_saved, open, &mut plan);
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
    if has_uncommitted(places, path)? {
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
        return Ok(Some(only_here(&file)));
    }
    Ok(None)
}

fn only_here(file: &str) -> String {
    format!("It holds a file that Git ignores and exists nowhere else: {file}")
}

/// Whether something in the checkout is in no commit. An error when Git can't tell, also where it was
/// told not to look or answers for another checkout.
fn has_uncommitted(places: &Places, path: &Path) -> IdeResult<bool> {
    Ok(saved::needed(&places.data, path, &[])?.is_some())
}

/// What would be lost with the worktree that was moved to `aside`; `None` only when that is known to
/// be nothing.
fn lost_with(places: &Places, aside: &Path) -> IdeResult<Option<String>> {
    if has_uncommitted(places, aside)? {
        return Ok(Some("It has uncommitted work".into()));
    }
    // Asked in the project: a worktree has refs of its own, which go with it.
    if !saved::is_on_a_ref(&places.root, &git::head(aside)?, &[])? {
        return Ok(Some("It holds commits that are on no branch".into()));
    }
    Ok(own_ignored_file(&places.root, aside)?.map(|file| only_here(&file)))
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
    let meta = match std::fs::symlink_metadata(b) {
        Ok(meta) => meta,
        Err(e) => return e.kind() == std::io::ErrorKind::NotFound,
    };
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

/// What was saved before a checkout went. Copies of the factory's own temporary checkouts go when
/// they are old; anything else stays, unless the person chose to remove what is old (`old_saved`).
fn saved_copies(places: &Places, state: &State, old_saved: bool, open: &[PathBuf], plan: &mut Plan) {
    let all = places.data.join(saved::FOLDER);
    let mut folders: Vec<PathBuf> = std::fs::read_dir(&all)
        .into_iter()
        .flatten()
        .flatten()
        // A dot: a copy that is being written, or one a cleanup moved aside.
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()) && !e.file_name().to_string_lossy().starts_with('.'))
        .map(|e| e.path())
        .collect();
    folders.sort();
    let (mut theirs, mut temporary) = (Vec::new(), Vec::new());
    for path in folders {
        let bytes = size_of(&path);
        let is_temporary = is_temporary(&path);
        let age = saved_ago(&path);
        let goes = if is_temporary { age >= OLD_TEMPORARY } else { old_saved && age >= OLD_SAVED };
        if !goes {
            if !is_temporary && age >= OLD_SAVED && occupied(state, &path, open).is_none() {
                plan.old_saved.push(bytes);
            }
            if is_temporary {
                temporary.push(bytes)
            } else {
                theirs.push(bytes)
            }
            continue;
        }
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let (what, why) = if is_temporary {
            (format!("Saved temporary copy {name}"), TEMPORARY_GOES)
        } else {
            (format!("Saved uncommitted files {name}"), "You chose to remove what was saved more than 30 days ago")
        };
        match occupied(state, &path, open) {
            Some(why) => plan.left.push(line(what, why, bytes)),
            None => plan.items.push(Item { path, kind: Kind::Folder, line: line(what, why, bytes) }),
        }
    }
    let sum = |sizes: &[Option<u64>]| sizes.iter().flatten().copied().reduce(|a, b| a + b);
    if !theirs.is_empty() {
        let why = format!("They may be your work, so only you remove them: {}", all.display());
        plan.left.push(line("Saved uncommitted files", why, sum(&theirs)));
    }
    if !temporary.is_empty() {
        let why = format!("Removed by a cleanup once older than 14 days: {}", all.display());
        plan.left.push(line(temporary_copies(temporary.len()), why, sum(&temporary)));
    }
}

/// Without a readable mark that says so, it is not one.
fn is_temporary(folder: &Path) -> bool {
    std::fs::read_to_string(folder.join(CAME_FROM)).is_ok_and(|kind| TEMPORARY.contains(&kind.trim()))
}

/// How long ago it was saved, by the newest of the files that describe the copy: the copied files
/// have times of their own. What can't be read counts as new.
fn saved_ago(folder: &Path) -> Duration {
    let mut newest: Option<SystemTime> = None;
    for entry in std::fs::read_dir(folder).into_iter().flatten() {
        let Ok(meta) = entry.and_then(|e| e.metadata()) else { return Duration::ZERO };
        if meta.is_file() {
            let Ok(at) = meta.modified() else { return Duration::ZERO };
            newest = newest.max(Some(at));
        }
    }
    newest.and_then(|at| SystemTime::now().duration_since(at).ok()).unwrap_or_default()
}

fn temporary_copies(n: usize) -> String {
    if n == 1 { "1 saved temporary copy".to_owned() } else { format!("{n} saved temporary copies") }
}

/// The saved temporary copies that went as one line: how many and how much.
fn together(lines: Vec<CleanupLine>) -> Vec<CleanupLine> {
    let (copies, mut lines): (Vec<_>, Vec<_>) = lines.into_iter().partition(|l| l.why == TEMPORARY_GOES);
    if !copies.is_empty() {
        let bytes = copies.iter().filter_map(|l| l.bytes).reduce(|a, b| a + b);
        lines.push(CleanupLine { what: temporary_copies(copies.len()), why: TEMPORARY_GOES.to_owned(), bytes });
    }
    lines
}

const ASIDE: &str = ".openidea-reclaim-";

/// Moves a folder aside in one step, then deletes it.
fn put_aside(places: &Places, journal: &mut Journal, item: &Item, worktree: bool) -> IdeResult<()> {
    let parent = item.path.parent().ok_or_else(|| IdeError::internal("a folder without a parent"))?;
    let moving = Moving {
        from: item.path.clone(),
        aside: parent.join(format!("{ASIDE}{}", uuid::Uuid::new_v4().simple())),
        worktree,
        checked: false,
        stopped: None,
        line: item.line.clone(),
    };
    let at = journal.moving.len();
    journal.moving.push(moving.clone());
    write_journal(places, journal)?;
    let result = std::fs::rename(&moving.from, &moving.aside).map_err(IdeError::from);
    let result = result.and_then(|()| finish_move(places, journal, at));
    settle(journal, at, &result);
    result
}

/// Notes how it ended for one entry. What is still aside stays listed for the next cleanup; returns
/// whether it does.
fn settle(journal: &mut Journal, at: usize, result: &IdeResult<()>) -> bool {
    let moving = &mut journal.moving[at];
    if let Err(e) = result {
        // Back at its place. A worktree at neither place still has Git's entry.
        let is_over = is_gone(&moving.aside) && !(moving.worktree && is_gone(&moving.from));
        if !is_over {
            moving.stopped = Some(e.message.clone());
            return true;
        }
    }
    let moving = journal.moving.remove(at);
    if result.is_ok() {
        journal.reclaimed.push(moving.line);
    }
    false
}

/// What an earlier cleanup moved aside and could neither delete nor bring back.
fn stopped(journal: &Journal) -> Vec<CleanupLine> {
    let why = |m: &Moving| m.stopped.as_ref().map(|why| line(m.line.what.clone(), why.clone(), None));
    journal.moving.iter().filter_map(why).collect()
}

/// Carries on where a cleanup stopped. A folder that was not moved yet is left as it is.
fn finish_moves(places: &Places, journal: &mut Journal) -> IdeResult<()> {
    let mut at = 0;
    while let Some(moving) = journal.moving.get(at) {
        let named = moving.aside.file_name().is_some_and(|n| n.to_string_lossy().starts_with(ASIDE));
        // Neither place has it: it was deleted, only the note was missing.
        if !named || (is_gone(&moving.aside) && !is_gone(&moving.from)) {
            journal.moving.remove(at);
            continue;
        }
        let aside = moving.aside.clone();
        let result = finish_move(places, journal, at);
        if let Err(e) = &result {
            tracing::warn!("cleaning up {}: {}", aside.display(), e.message);
        }
        if settle(journal, at, &result) {
            at += 1;
        }
    }
    write_journal(places, journal)
}

/// Deletes what was moved aside. A worktree goes only once a look at it there said that nothing would
/// be lost: what was written into it between the check and the move brings it back, and so does a look
/// that failed.
fn finish_move(places: &Places, journal: &mut Journal, at: usize) -> IdeResult<()> {
    let moving = journal.moving[at].clone();
    if !moving.worktree {
        return remove_all(&moving.aside);
    }
    if !in_reach(places) {
        return Err(IdeError::unavailable("The folder of the worktrees can't be reached"));
    }
    if !moving.checked && !is_gone(&moving.aside) {
        let looked = lost_with(places, &moving.aside);
        let why = looked.unwrap_or_else(|e| Some(format!("It could not be checked: {}", e.message)));
        if let Some(why) = why {
            return Err(bring_back(places, &moving, why));
        }
        journal.moving[at].checked = true;
        if let Err(e) = write_journal(places, journal) {
            return Err(bring_back(places, &moving, e.message));
        }
    }
    remove_all(&moving.aside)?;
    forget_worktree(places, &moving)
}

/// Puts a worktree back where it was, and says why. Where something else is there by now, or it can't
/// be moved, it stays aside and the reason says where.
fn bring_back(places: &Places, moving: &Moving, why: String) -> IdeError {
    let stays =
        |because: String| IdeError::unavailable(format!("{why}. It is in {}: {because}", moving.aside.display()));
    if !is_gone(&moving.from) {
        return stays(format!("{} is another folder now", moving.from.display()));
    }
    if let Err(e) = std::fs::rename(&moving.aside, &moving.from) {
        return stays(e.to_string());
    }
    if let Err(e) = git::text(&places.root, &["worktree", "repair", &moving.from.to_string_lossy()]) {
        tracing::warn!("bringing back {}: {}", moving.from.display(), e.message);
    }
    IdeError::unavailable(why)
}

/// Ends Git's entry for a worktree whose folder was moved aside, and no other entry.
fn forget_worktree(places: &Places, moving: &Moving) -> IdeResult<()> {
    let main = main_repository(places)?;
    let is = |w: &Path, p: &Path| w == p || (w.file_name() == p.file_name() && same_parent(w, p));
    let listed = main.worktrees()?.into_iter().filter(|w| !w.main);
    for w in listed {
        // Git may have noticed the move. Only the entry goes: neither folder is there.
        if [&moving.from, &moving.aside].iter().any(|p| is(&w.path.0, p) && is_gone(p)) {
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
    if std::fs::read(path)? != bytes {
        std::fs::remove_file(&part)?;
        return Err(IdeError::unavailable("it was written to meanwhile"));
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
    let reclaimed = together(reclaimed);
    let freed_bytes = reclaimed.iter().filter_map(|l| l.bytes).sum();
    let at_ms = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default().as_millis() as f64;
    CleanupReceipt { at_ms, freed_bytes, reclaimed, kept, left_alone, old_saved_bytes: None }
}

#[cfg(test)]
mod tests {
    use super::super::versions::tests::{Project, commit, git_in, landed, project};
    use super::*;

    fn clean(
        places: &Places,
        state: &State,
        task: Option<u32>,
        open: &[PathBuf],
        request: &str,
    ) -> IdeResult<CleanupReceipt> {
        super::clean(places, state, task.into(), open, request)
    }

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

    #[test]
    fn the_machine_has_a_size() {
        let has = machine(&std::env::temp_dir());
        assert!(has.cores.is_some_and(|n| n > 0));
        assert!(has.memory_gb.is_some_and(|gb| gb > 0.5) && has.disk_gb.is_some_and(|gb| gb > 0.5), "{has:?}");
    }

    /// The limits and a task's Usage page read one look: what a task takes is the sum of the
    /// worktree rows the popup shows for it.
    #[test]
    fn a_task_takes_what_its_worktrees_take_in_the_same_look() {
        let part = |place, task, cpu_cores, memory_gb| UsagePart {
            place,
            name: String::new(),
            task,
            member: None,
            role: None,
            cpu_cores,
            memory_gb,
            disk_gb: None,
            agents_cpu: None,
            agents_memory_gb: None,
        };
        let sample = Sample {
            parts: vec![
                part(UsagePlace::Ide, None, 0.4, 0.7),
                part(UsagePlace::Main, None, 0.2, 0.3),
                part(UsagePlace::Worktree, Some(7), 1.0, 0.5),
                part(UsagePlace::Worktree, Some(7), 0.5, 0.25),
                part(UsagePlace::Worktree, Some(9), 0.0, 0.0),
                // A worktree the factory did not make for a task.
                part(UsagePlace::Worktree, None, 2.0, 2.0),
            ],
            ..Sample::default()
        };
        assert_eq!(by_task(&sample), TaskLooks::from([(7, (1.5, 0.75)), (9, (0.0, 0.0))]));
        assert!(by_task(&Sample::default()).is_empty());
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
        let moving = moving(&path, &aside);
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

    /// The journal's note of a worktree that is on its way out.
    fn moving(from: &Path, aside: &Path) -> Moving {
        Moving {
            from: from.to_path_buf(),
            aside: aside.to_path_buf(),
            worktree: true,
            checked: false,
            stopped: None,
            line: line("Worktree 1", "", Some(5)),
        }
    }

    /// A finished worktree that a cleanup had found clean and moved aside when it was cut off.
    fn cut_off() -> (Project, Places, PathBuf, PathBuf) {
        let (p, places, path) = finished();
        std::fs::create_dir_all(&places.data).unwrap();
        let aside = path.with_file_name(format!("{ASIDE}x"));
        write_journal(&places, &Journal { moving: vec![moving(&path, &aside)], ..Journal::default() }).unwrap();
        std::fs::rename(&path, &aside).unwrap();
        (p, places, path, aside)
    }

    /// Git's own folder for the worktree at `path`.
    fn entry_of(path: &Path) -> PathBuf {
        PathBuf::from(git_in(path, &["rev-parse", "--absolute-git-dir"]))
    }

    type Break = fn(&Path) -> (PathBuf, Vec<u8>);

    /// Ways to make Git fail in the worktree at a path, each with the file it spoiled as it was.
    const BREAKS: [(&str, Break); 3] = [
        ("a broken index", |at| spoil(entry_of(at).join("index"), Some("no index"))),
        ("no .git file", |at| spoil(at.join(".git"), None)),
        ("a .git file that leads nowhere", |at| spoil(at.join(".git"), Some("gitdir: /nowhere/at/all\n"))),
    ];

    fn spoil(file: PathBuf, with: Option<&str>) -> (PathBuf, Vec<u8>) {
        let was = std::fs::read(&file).unwrap();
        match with {
            Some(text) => std::fs::write(&file, text).unwrap(),
            None => std::fs::remove_file(&file).unwrap(),
        }
        (file, was)
    }

    #[test]
    fn a_worktree_that_can_not_be_checked_stays_and_is_tried_again() {
        for (what, spoil) in BREAKS {
            // The check right before the deletion fails.
            let (p, places, path, aside) = cut_off();
            std::fs::write(aside.join("late.txt"), "mine\n").unwrap();
            let (file, was) = spoil(&aside);
            let done = clean(&places, &p.state, None, &[], "e1").unwrap();
            assert!(done.reclaimed.is_empty() && !why(&done).is_empty(), "{what}: {done:?}");
            assert_eq!(std::fs::read_to_string(path.join("late.txt")).unwrap(), "mine\n", "{what}");
            assert!(!aside.exists() && read_journal(&places).moving.is_empty(), "{what}");
            assert!(!cleanup_preview(&places, &p.state, None, &[]).unwrap().left_alone.is_empty(), "{what}");

            // Git can tell again: first there is work in it, then there is none.
            let file = file.strip_prefix(&aside).map_or(file.clone(), |rel| path.join(rel));
            std::fs::write(&file, was).unwrap();
            assert!(why(&clean(&places, &p.state, None, &[], "e2").unwrap()).contains("uncommitted"), "{what}");
            std::fs::remove_file(path.join("late.txt")).unwrap();
            let done = clean(&places, &p.state, None, &[], "e3").unwrap();
            assert!(!path.exists() && done.reclaimed.len() == 1, "{what}: {done:?}");
        }
    }

    #[test]
    fn the_last_check_says_why_a_worktree_stays() {
        let put = |spoil: &dyn Fn(&Path)| {
            let (_p, places, path) = finished();
            std::fs::create_dir_all(&places.data).unwrap();
            // As right after the plan found it clean.
            spoil(&path);
            let item =
                Item { path: path.clone(), kind: Kind::Worktree { task: 1 }, line: line("Worktree t-1", "", None) };
            let mut journal = Journal::default();
            let result = put_aside(&places, &mut journal, &item, true);
            assert_eq!(path.exists(), result.is_err());
            assert!(journal.moving.is_empty() && journal.reclaimed.len() == usize::from(result.is_ok()));
            result.map_err(|e| e.message)
        };
        for (what, spoil) in BREAKS {
            let why = put(&|at| drop(spoil(at))).unwrap_err();
            assert!(why.contains("could not be checked"), "{what}: {why}");
        }
        let late = |file: &'static str| put(&move |at| std::fs::write(at.join(file), "mine\n").unwrap());
        assert!(late("new.txt").unwrap_err().contains("uncommitted"));
        assert!(late("a.txt").unwrap_err().contains("uncommitted"));
        assert!(late(".env.local").unwrap_err().contains(".env.local"));
        let hidden = put(&|at| {
            git_in(at, &["update-index", "--assume-unchanged", "a.txt"]);
            std::fs::write(at.join("a.txt"), "mine\n").unwrap();
        });
        assert!(hidden.unwrap_err().contains("told not to look"));
        let commit_on_nothing = put(&|at| {
            git_in(at, &["checkout", "-q", "--detach"]);
            std::fs::write(at.join("a.txt"), "three\n").unwrap();
            commit(at, "late");
        });
        assert!(commit_on_nothing.unwrap_err().contains("on no branch"));
        // Build output is no work.
        put(&|at| {
            std::fs::create_dir_all(at.join("node_modules/x")).unwrap();
            std::fs::write(at.join("node_modules/x/i.js"), "1").unwrap();
        })
        .unwrap();
    }

    #[test]
    fn a_deletion_that_began_after_the_check_is_finished() {
        let (p, places, path, aside) = cut_off();
        // Git can say nothing about what is left of it, and need not.
        std::fs::remove_file(aside.join(".git")).unwrap();
        let begun = Moving { checked: true, ..moving(&path, &aside) };
        write_journal(&places, &Journal { moving: vec![begun], ..Journal::default() }).unwrap();
        let done = clean(&places, &p.state, None, &[], "e1").unwrap();
        assert!(!aside.exists() && !path.exists() && done.freed_bytes == 5.0, "{done:?}");
        assert!(!git_in(&p.root, &["worktree", "list"]).contains("factory/1"));
    }

    #[test]
    fn a_worktree_that_can_not_go_back_stays_aside_and_is_named() {
        let (p, places, path, aside) = cut_off();
        std::fs::write(aside.join("late.txt"), "mine\n").unwrap();
        std::fs::create_dir(&path).unwrap();
        let named = |r: &CleanupReceipt| r.left_alone.iter().any(|l| l.why.contains(&aside.display().to_string()));
        let done = clean(&places, &p.state, None, &[], "e1").unwrap();
        assert!(done.reclaimed.is_empty() && named(&done), "{done:?}");
        assert!(named(&cleanup_preview(&places, &p.state, None, &[]).unwrap()));
        assert_eq!(std::fs::read_to_string(aside.join("late.txt")).unwrap(), "mine\n");
        // The place is free again: the next cleanup brings it back.
        std::fs::remove_dir(&path).unwrap();
        assert!(!named(&clean(&places, &p.state, None, &[], "e2").unwrap()));
        assert_eq!(std::fs::read_to_string(path.join("late.txt")).unwrap(), "mine\n");
    }

    #[test]
    fn a_worktree_out_of_reach_is_not_gone() {
        let (mut p, places, _) = finished();
        let away = p.dir.path().join("disk/shop.worktrees");
        p.state.tasks.get_mut(&1).unwrap().workspace.path = Some(IpcPath(away.join("t-1")));
        let places = Places { worktrees: away.clone(), ..places };
        assert!(without_workspace(&places, &p.state).is_empty());
        std::fs::create_dir_all(&away).unwrap();
        assert_eq!(without_workspace(&places, &p.state), [1]);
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

    /// A saved copy of `days` ago, named like everything a cleanup takes elsewhere.
    fn saved_copy(places: &Places, name: &str, from: Option<&str>, days: u64) -> PathBuf {
        let folder = places.data.join(saved::FOLDER).join(name);
        let mut files = vec!["about.json", "files/a.txt", "files/node_modules/x/i.js", "files/caches/npm/x"];
        files.extend(from.map(|_| CAME_FROM));
        let then = SystemTime::now() - Duration::from_secs(days * 24 * 3600 + 60);
        for file in files {
            let path = folder.join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, if file == CAME_FROM { from.unwrap() } else { "mine\n" }).unwrap();
            std::fs::File::options().write(true).open(&path).unwrap().set_modified(then).unwrap();
        }
        folder
    }

    fn is_whole(folder: &Path) -> bool {
        ["about.json", "files/a.txt", "files/node_modules/x/i.js", "files/caches/npm/x"]
            .iter()
            .all(|file| std::fs::read_to_string(folder.join(file)).is_ok_and(|text| text == "mine\n"))
    }

    #[test]
    fn saved_files_stay_and_only_old_temporary_copies_go() {
        let (p, places, path) = finished();
        let stay = [
            saved_copy(&places, "CRT-733", Some("task"), 400),
            saved_copy(&places, "CRT-734", None, 400),
            // Its name alone says nothing.
            saved_copy(&places, "land-9", None, 400),
            saved_copy(&places, "check-3", Some("check"), 13),
            // The person tried a candidate in it: what they changed there is theirs.
            saved_copy(&places, "try-2", Some("try"), 400),
        ];
        let go =
            [saved_copy(&places, "land-1", Some("land\n"), 14), saved_copy(&places, "commit-2", Some("commit"), 90)];
        let writing = saved_copy(&places, ".land-4.part", Some("land"), 90);
        let folder = places.data.join(saved::FOLDER).display().to_string();

        let told = |receipt: &CleanupReceipt| {
            let left = |what: &str| receipt.left_alone.iter().find(|l| l.what == what).cloned().unwrap();
            let (theirs, young) = (left("Saved uncommitted files"), left("1 saved temporary copy"));
            assert!(theirs.why.contains(&folder) && theirs.why.contains("only you remove them"), "{theirs:?}");
            assert!(young.why.contains(&folder) && young.why.contains("14 days"), "{young:?}");
            assert!(theirs.bytes > young.bytes && young.bytes > Some(0.0), "{receipt:?}");
            let gone: Vec<_> = receipt.reclaimed.iter().filter(|l| l.why == TEMPORARY_GOES).collect();
            assert_eq!(gone.len(), 1, "{receipt:?}");
            assert_eq!(gone[0].what, "2 saved temporary copies");
            assert!(gone[0].bytes > Some(0.0) && receipt.freed_bytes >= gone[0].bytes.unwrap());
        };
        told(&cleanup_preview(&places, &p.state, None, &[]).unwrap());
        assert!(go.iter().all(|f| is_whole(f)), "a preview removes nothing");
        // The cleanup of one task has nothing to do with them.
        let one = cleanup_preview(&places, &p.state, Some(1), &[]).unwrap();
        assert!(
            !one.left_alone.iter().chain(&one.reclaimed).any(|l| l.what.to_lowercase().contains("saved")),
            "{one:?}"
        );

        told(&clean(&places, &p.state, None, &[], "e1").unwrap());
        assert!(!path.exists(), "the cleanup did its work");
        assert!(stay.iter().all(|f| is_whole(f)) && is_whole(&writing));
        assert!(!go.iter().any(|f| f.exists()));
    }

    #[test]
    fn the_choice_removes_old_saved_files_and_nothing_else_that_was_saved() {
        let (p, places, _) = finished();
        let (old, open) = (saved_copy(&places, "CRT-733", Some("task"), 31), saved_copy(&places, "CRT-735", None, 31));
        let stay = [saved_copy(&places, "CRT-734", None, 29), saved_copy(&places, "pr-5", Some("pr"), 13)];

        let offered = |opened: &[PathBuf]| cleanup_preview(&places, &p.state, None, opened).unwrap().old_saved_bytes;
        assert_eq!(offered(std::slice::from_ref(&open)), size_of(&old).map(|b| b as f64));
        assert_eq!(offered(&[old.clone(), open.clone()]), None);
        assert!(is_whole(&old), "an offer removes nothing");

        let wanted = Wanted { task: None, old_saved: true };
        let done = super::clean(&places, &p.state, wanted, std::slice::from_ref(&open), "e1").unwrap();
        let gone: Vec<_> = done.reclaimed.iter().filter(|l| l.what.starts_with("Saved")).collect();
        assert_eq!(gone.len(), 1, "{done:?}");
        assert_eq!(gone[0].what, "Saved uncommitted files CRT-733");
        assert!(gone[0].bytes > Some(0.0));
        assert!(!old.exists() && stay.iter().all(|f| is_whole(f)));
        assert!(is_whole(&open), "the person has it open");
        assert!(done.left_alone.iter().any(|l| l.what.ends_with("CRT-735") && l.why == "You have it open"));

        // The next cleanup is without it again.
        clean(&places, &p.state, None, &[], "e2").unwrap();
        assert!(is_whole(&open));
    }

    fn member(name: &str, role: Role, task: u32, worktree: &Path) -> Member {
        let mut m: Member = serde_json::from_value(serde_json::json!({
            "name": name, "label": name, "short": name, "role": role, "state": "working", "task": task, "queued": 0,
            "responsibility": "", "tools": [], "addedByLead": false,
        }))
        .unwrap();
        m.worktree = Some(IpcPath(worktree.to_path_buf()));
        m
    }

    #[test]
    fn every_worktree_is_counted_on_its_own() {
        let mut p = project();
        let (one, two) = (p.worktree(1), p.worktree(2));
        // The person's own, inside the project: only Git knows it.
        let inner = p.root.join("trees/mine");
        git_in(&p.root, &["worktree", "add", "-q", "-b", "mine", inner.to_str().unwrap()]);
        p.state.members = vec![member("Builder-1", Role::Builder, 1, &one), member("Tester-1", Role::Tester, 2, &two)];
        std::fs::write(inner.join("big.bin"), vec![1u8; 200_000]).unwrap();

        let places = Places { root: p.root.clone(), data: p.dir.path().join("data"), worktrees: p.worktrees.clone() };
        let all = folders(&places, &p.state, &worktrees_of(&places));
        let at = |path: &Path| all.iter().find(|f| same(&f.path, path)).unwrap();
        assert_eq!((all.len(), all[0].place), (4, UsagePlace::Main));
        assert_eq!((at(&one).member.as_deref(), at(&one).task), (Some("Builder-1"), Some(1)));
        assert_eq!((at(&two).role, at(&two).task), (Some(Role::Tester), Some(2)));
        assert_eq!(at(&inner).member, None);
        assert_eq!(place_of(&all, &at(&inner).path.join("src")), all.iter().position(|f| same(&f.path, &inner)));
        // Without Git's list, the record's own are there all the same.
        assert_eq!(folders(&places, &p.state, &[]).len(), 3);

        let sizes = sizes(&places, &all);
        assert!(sizes.folders[&at(&inner).path] >= 200_000.0);
        assert!(sizes.folders[&all[0].path] < sizes.total.unwrap() - 200_000.0, "each folder counts once");
        assert_eq!(sizes.tasks.iter().map(|t| t.0).collect::<Vec<_>>(), [1], "a Tester's copy is not the task's need");
    }

    #[test]
    fn a_process_belongs_to_the_ide_or_to_a_worktree() {
        let entry = |pid, ppid| ProcEntry { pid, ppid, name: format!("p{pid}") };
        // 1 the IDE; 2 a language server with its child 3; 4 an agent with its build 5; 6 a terminal
        // in the project; 7 a terminal in a worktree with 8, which works elsewhere; 9 another
        // project's; 10 not ours; 11 a helper of the window.
        let parents = [(1, 0), (2, 1), (3, 2), (4, 1), (5, 4), (6, 1), (7, 1), (8, 7), (9, 1), (10, 0), (11, 0)];
        let table = ProcessTable::from_entries(parents.map(|(pid, ppid)| entry(pid, ppid)));
        let folder = |path: &str, place| Folder { path: path.into(), place, task: None, member: None, role: None };
        let folders = [folder("/p", UsagePlace::Main), folder("/p/trees/a", UsagePlace::Worktree)];
        let around = Around { servers: vec![2], others: vec!["/other".into()] };
        let cwd = |pid: u32| {
            let at = match pid {
                2 | 3 | 6 => "/p",
                7 => "/p/trees/a/src",
                5 | 8 => "/tmp",
                9 => "/other/src",
                _ => return None,
            };
            Some(PathBuf::from(at))
        };
        let owners = owners(&table, 1, &[11], &around, &folders, &[(Some(1), 4)], cwd);
        let of = |pid: u32| owners.get(&pid).copied();
        for pid in [1, 2, 3, 11] {
            assert_eq!(of(pid), Some(Owner::Ide), "{pid}");
        }
        for pid in [4, 5, 7, 8] {
            assert_eq!(of(pid), Some(Owner::Folder(1)), "{pid}");
        }
        assert_eq!((of(6), of(9), of(10)), (Some(Owner::Folder(0)), Some(Owner::Other), None));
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
    #[test]
    fn what_agents_take_for_themselves_and_what_the_project_takes_make_the_total() {
        // 1 the IDE; 2 an agent in a worktree with its MCP server 3 and that one's own child 4, and a
        // shell 5 with a build 6; 7 a test run it started without a shell; 8 the Lead in the main
        // checkout; 9 a routed run in the worktree, started by the host.
        let programs = [
            (1, 0, "openidea"),
            (2, 1, "claude"),
            (3, 2, "notes-mcp"),
            (4, 3, "notes-index"),
            (5, 2, "zsh"),
            (6, 5, "cargo"),
            (7, 2, "vitest"),
            (8, 1, "claude"),
            (9, 1, "orders-api"),
        ];
        let entry = |(pid, ppid, name): (u32, u32, &str)| ProcEntry { pid, ppid, name: name.into() };
        let table = ProcessTable::from_entries(programs.map(entry));
        let own = own_of_agents(&table, &[2, 8, 99], |p| is_helper(&p.name, None));
        assert_eq!(own, HashSet::from([2, 3, 4, 8]));

        let folder = |path: &str, place| Folder { path: path.into(), place, task: None, member: None, role: None };
        let folders = [folder("/orders", UsagePlace::Main), folder("/trees/a", UsagePlace::Worktree)];
        let cwd = |pid: u32| (pid == 9).then(|| PathBuf::from("/trees/a"));
        let owners = owners(&table, 1, &[], &Around::default(), &folders, &[(Some(1), 2), (Some(0), 8)], cwd);
        let part = |place| UsagePart {
            place,
            name: String::new(),
            task: None,
            member: None,
            role: None,
            cpu_cores: 0.0,
            memory_gb: 0.0,
            disk_gb: None,
            agents_cpu: None,
            agents_memory_gb: None,
        };
        let mut parts = [UsagePlace::Ide, UsagePlace::Main, UsagePlace::Worktree].map(part);
        // Each takes as many cores and GB as its number.
        let (cores, bytes) =
            add_up(&mut parts, &owners, &own, |pid| (f64::from(pid), f64::from(pid) * limits::MEMORY_GB));
        assert_eq!((cores, bytes / limits::MEMORY_GB), (45.0, 45.0));
        assert_eq!(parts.each_ref().map(|p| p.cpu_cores), [1.0, 8.0, 36.0]);
        assert_eq!(parts.each_ref().map(|p| p.agents_cpu), [None, Some(8.0), Some(9.0)]);
        assert_eq!(parts.each_ref().map(|p| p.agents_memory_gb), [None, Some(8.0), Some(9.0)]);
        let ide = parts[0].cpu_cores + parts.iter().filter_map(|p| p.agents_cpu).sum::<f64>();
        let project: f64 = parts[1..].iter().map(|p| p.cpu_cores - p.agents_cpu.unwrap_or(0.0)).sum();
        assert_eq!((ide, project, ide + project), (18.0, 27.0, cores));
    }

    #[test]
    fn a_child_of_an_agent_is_its_helper_only_when_that_is_plain() {
        for (program, runs) in [
            ("claude", None),
            ("openidea", Some("MCP")),
            ("npm exec", Some("@acme/notes-mcp")),
            ("node", Some("notes-mcp")),
            ("mcp-remote", None),
        ] {
            assert!(is_helper(program, runs), "{program} {runs:?}");
        }
        for (program, runs) in [
            ("zsh", None),
            ("-zsh", None),
            ("bash.exe", None),
            ("node", None),
            ("node", Some("vitest")),
            ("npm exec", None),
            ("python3.12", None),
            ("java", Some("server.jar")),
            ("uv", Some("run")),
            ("cargo", Some("test")),
            ("", None),
        ] {
            assert!(!is_helper(program, runs), "{program} {runs:?}");
        }
    }
}
