//! The one writer of a project's factory.
//!
//! The record is kept in memory and in the [`Store`]; a change is worked out on a copy, stored in
//! one transaction and only then shown. The host does what the changes cause: it takes the open
//! effects ([`Factory::take_effects`]), does them and tells how each ended
//! ([`Factory::finish_effect`]). An effect that was handed out and never came back is handed out
//! again as [`Effect::interrupted`]: the host looks up whether it happened before doing it again.

#[cfg(test)]
mod tests;

use crate::change::{CandidateFacts, Change, KeptProof};
use crate::drawings::Drawings;
use crate::engine::{self, view};
use crate::files::{self, Commands, Files};
use crate::kinds::{self, Kinds};
use crate::model::*;
use crate::state::{Actor, Effect, EffectKind, EffectOutcome, State, TaskRecord};
use crate::store::{Commit, EffectEnd, Event, Loaded, PastEvent, ProofStore, Receipt, Store, WriterLock};
use crate::{design, policy};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::sync::{Mutex, MutexGuard, broadcast};

/// Failures of one effect before it is given up.
const TRIES: u32 = 3;
/// Starting work and merging it depend on things that come back by themselves: the network, the
/// agent's provider, a file somebody is about to commit. They are given up after about eight hours.
const PATIENT_TRIES: u32 = 10;
/// Waits before the next try; the last one repeats.
const BACKOFF_MS: [f64; 7] =
    [10_000.0, 60_000.0, 5.0 * 60_000.0, 15.0 * 60_000.0, 30.0 * 60_000.0, 60.0 * 60_000.0, 90.0 * 60_000.0];

pub(crate) fn tries(kind: &EffectKind) -> u32 {
    if matches!(kind, EffectKind::StartWork { .. } | EffectKind::Integrate { .. }) { PATIENT_TRIES } else { TRIES }
}
/// How often the agreement's files are compared with the record.
const LOOK_MS: f64 = 30_000.0;
/// A longer request is stored in the history by its beginning only.
const DETAIL: usize = 16 * 1024;

/// Marks a factory that was turned off, beside its record.
const OFF: &str = "off";
/// The project's own commands ([`Commands`]), beside the record.
const COMMANDS: &str = "commands.json";
/// The design's files as this record's factory last read or wrote them. The host keeps it; it goes with
/// the record it belongs to.
pub const DESIGN_FILES: &str = "design-files.json";

pub(crate) fn now_ms() -> f64 {
    jiff::Timestamp::now().as_millisecond() as f64
}

/// Where a project's factory lives.
#[derive(Clone, Debug)]
pub struct FactoryPaths {
    /// The project's main checkout; `.openidea/factory/` in it holds the versioned agreement.
    pub root: PathBuf,
    /// This host's private folder of the project, outside every worktree: the database, proof
    /// and transcripts.
    pub data: PathBuf,
}

/// The record of a factory that was turned off, for the offer to go on with it.
#[derive(Clone, Debug, PartialEq)]
pub struct KeptRecord {
    pub title: String,
    pub tasks: u32,
    pub done: u32,
    pub versions: u32,
    /// When it was last at work.
    pub last_ms: f64,
}

/// The open factory of one project. Clones share it.
#[derive(Clone)]
pub struct Factory {
    inner: Arc<Inner>,
}

struct Inner {
    paths: FactoryPaths,
    proof: ProofStore,
    drawings: Drawings,
    core: Mutex<Core>,
    changed: broadcast::Sender<(u32, Vec<u32>)>,
    clock: Clock,
}

type Clock = Arc<dyn Fn() -> f64 + Send + Sync>;

struct Core {
    store: Store,
    state: State,
    /// Effects that have not ended, in order.
    effects: Vec<Effect>,
    proof: Arc<HashMap<String, KeptProof>>,
    /// Held by the one process that writes. The others show what it stored.
    lock: Option<WriterLock>,
    /// A change was being stored when it was cut off: what is stored counts, not what is here.
    stale: bool,
    kinds: Kinds,
    /// The agreement's files as they were last brought in line.
    files: Files,
    written: HashMap<String, Vec<String>>,
    /// How the project is built and tested, for its agreement.
    commands: Commands,
    looked_ms: f64,
}

/// What a change needs besides the change itself.
struct Ask<'a> {
    actor: &'a Actor,
    what: &'a str,
    detail: Option<String>,
    /// Id and digest of the request it answers.
    request: Option<(String, String)>,
    facts: Option<CandidateFacts>,
    ticket: Option<Ticket>,
    /// See [`Change::drawn`].
    drawn: bool,
    end: Option<EffectEnd>,
}

impl<'a> Ask<'a> {
    fn host(what: &'a str) -> Self {
        Self {
            actor: &Actor::Host,
            what,
            detail: None,
            request: None,
            facts: None,
            ticket: None,
            drawn: false,
            end: None,
        }
    }
}

async fn blocking<R: Send + 'static>(f: impl FnOnce() -> R + Send + 'static) -> IdeResult<R> {
    tokio::task::spawn_blocking(f).await.map_err(|e| IdeError::internal(e.to_string()))
}

fn json<T: serde::Serialize>(value: &T) -> IdeResult<String> {
    serde_json::to_string(value).map_err(|e| IdeError::internal(e.to_string()))
}

/// The history keeps what was asked, not whole drawings.
fn detail(text: String) -> String {
    if text.len() <= DETAIL {
        return text;
    }
    let mut end = DETAIL;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", &text[..end])
}

/// Whether two records of a task differ in something an editor of it has to know about.
pub(crate) fn differs(before: &TaskRecord, after: &TaskRecord) -> bool {
    let mut same = after.clone();
    same.step.clone_from(&before.step);
    same.steps.clone_from(&before.steps);
    same.lease.clone_from(&before.lease);
    same.spent_usd = before.spent_usd;
    same.failed_restarts = before.failed_restarts;
    same.workspace.clone_from(&before.workspace);
    same.comments.clone_from(&before.comments);
    same.card.revision = before.card.revision;
    same != *before
}

fn effect_of(task: Option<u32>, kind: EffectKind, now: f64) -> Effect {
    Effect {
        id: uuid::Uuid::new_v4().simple().to_string(),
        kind,
        task,
        at_ms: now,
        attempts: 0,
        started_ms: None,
        interrupted: false,
        due_ms: 0.0,
    }
}

impl Core {
    async fn load(&mut self) -> IdeResult<bool> {
        let loaded = self.store.load().await?;
        let elsewhere = std::mem::take(&mut self.state.elsewhere);
        let turn_designs = std::mem::take(&mut self.state.turn_designs);
        self.state = loaded.state;
        self.state.elsewhere = elsewhere;
        self.state.turn_designs = turn_designs;
        self.effects = loaded.effects;
        self.proof = Arc::new(loaded.proof);
        self.stale = false;
        Ok(loaded.closed)
    }

    /// Reads the record again when it moved on without this process.
    async fn fresh(&mut self) -> IdeResult<bool> {
        let behind = self.stale || self.lock.is_none() && self.store.revision().await? != self.state.revision;
        if behind {
            self.load().await?;
        }
        Ok(behind)
    }

    /// Applies `f`, lets the board flow and stores all of it, or nothing. Returns the cards it
    /// was about; `None` when it changed nothing.
    async fn change<R>(
        &mut self,
        ask: Ask<'_>,
        now: f64,
        f: impl FnOnce(&mut Change<'_>) -> IdeResult<R>,
    ) -> IdeResult<(R, FactoryReceipt, Option<Vec<u32>>)> {
        if self.lock.is_none() {
            return Err(IdeError::unavailable(
                "Another OpenIDEA runs this factory. This window follows it; make changes there, or close it first.",
            ));
        }
        let mut after = self.state.clone();
        if ask.what != "resume" {
            after.alive_ms = now;
            // Being alive is no change of the record.
            self.state.alive_ms = now;
        }
        let mut c = Change::new(&mut after, ask.actor, now);
        c.proof = self.proof.clone();
        c.facts = ask.facts;
        if let Some(facts) = &mut c.facts {
            c.contents = std::mem::take(&mut facts.contents);
        }
        c.ticket = ask.ticket;
        c.drawn = ask.drawn;
        c.kinds = &self.kinds.kinds;
        c.open.clone_from(&self.effects);
        let result = f(&mut c)?;
        engine::settle(&mut c);
        let Change { mut tasks, effects, message, made, next, task, dropped, .. } = c;

        let idle = ask.request.is_none() && ask.end.is_none() && effects.is_empty() && dropped.is_empty();
        if idle && after == self.state {
            let receipt = FactoryReceipt { revision: after.revision, task, message, made, next, repeated: false };
            return Ok((result, receipt, None));
        }
        for (id, record) in &mut after.tasks {
            match self.state.tasks.get(id) {
                Some(before) if before == record => {}
                Some(before) => {
                    tasks.insert(*id);
                    record.card.revision = before.card.revision + u32::from(differs(before, record));
                }
                None => {
                    tasks.insert(*id);
                }
            }
        }
        after.revision = self.state.revision + 1;
        let receipt = FactoryReceipt { revision: after.revision, task, message, made, next, repeated: false };
        let effects: Vec<Effect> = effects.into_iter().map(|(task, kind)| effect_of(task, kind, now)).collect();
        let tasks: Vec<u32> = tasks.into_iter().collect();
        let ended = match &ask.end {
            Some(EffectEnd::Ended { id, .. }) => Some((id.clone(), None)),
            Some(EffectEnd::Again { id, due_ms, .. }) => Some((id.clone(), Some(*due_ms))),
            None => None,
        };
        let commit = Commit {
            before: Some(&self.state),
            after: &mut after,
            event: Event {
                at_ms: now,
                actor: ask.actor.clone(),
                what: ask.what.into(),
                detail: ask.detail,
                tasks: tasks.clone(),
            },
            effects: &effects,
            dropped: &dropped,
            end: ask.end,
            receipt: ask.request.map(|(id, digest)| Receipt { id, digest, receipt: receipt.clone() }),
        };
        // Whoever waits for this may give up in the middle: then the store tells what happened.
        self.stale = true;
        self.store.commit(commit).await?;
        self.state = after;
        self.effects.retain(|e| !(dropped.contains(&e.id) && e.started_ms.is_none()));
        if let Some((id, due)) = ended {
            match due {
                None => self.effects.retain(|e| e.id != id),
                Some(due) => {
                    for e in self.effects.iter_mut().filter(|e| e.id == id) {
                        e.started_ms = None;
                        e.interrupted = true;
                        e.due_ms = due;
                    }
                }
            }
        }
        self.effects.extend(effects);
        self.stale = false;
        Ok((result, receipt, Some(tasks)))
    }

    /// Works out the first change on a record of an earlier format and stores nothing. If it can't
    /// be made or kept, the record stays as the OpenIDEA that wrote it can read it.
    async fn rehearse(&mut self, now: f64) -> IdeResult<()> {
        let Loaded { state: before, mut effects, proof, closed } = self.store.load().await?;
        for effect in effects.iter_mut().filter(|e| e.started_ms.is_some()) {
            effect.started_ms = None;
            effect.interrupted = true;
        }
        let mut after = before.clone();
        let mut c = Change::new(&mut after, &Actor::Host, now);
        c.proof = Arc::new(proof);
        c.open = effects;
        engine::resume(&mut c, closed);
        engine::settle(&mut c);
        crate::store::storable(&before, &mut after).map_err(|e| {
            let why = e.message;
            IdeError::new(
                e.kind,
                format!(
                    "The factory can't go on, because its record can't be brought up to date ({why}). Nothing was \
                     changed, and the project's files open as usual."
                ),
            )
        })
    }

    /// The first change of a process that writes: it takes up what the last one left.
    async fn take_over(&mut self, lock: WriterLock, now: f64) -> IdeResult<Option<Vec<u32>>> {
        if self.store.is_older().await? {
            self.rehearse(now).await?;
            self.store.migrate().await?;
        }
        self.store.cut_off().await?;
        let closed = self.load().await?;
        self.lock = Some(lock);
        let resumed = self
            .change(Ask::host("resume"), now, |c| {
                engine::resume(c, closed);
                Ok(())
            })
            .await?;
        self.state.alive_ms = now;
        self.store.alive(now, false).await?;
        Ok(resumed.2)
    }
}

impl Factory {
    /// The project's factory, or `None` when it has none or was turned off.
    ///
    /// The first process to open it writes. Another one gets a factory that shows the same record,
    /// refuses changes and takes over when the first one is gone.
    pub async fn open(paths: FactoryPaths) -> IdeResult<Option<Self>> {
        Self::open_at(paths, Arc::new(now_ms)).await
    }

    async fn open_at(paths: FactoryPaths, clock: Clock) -> IdeResult<Option<Self>> {
        if is_off(&paths.data) {
            return Ok(None);
        }
        let Some(store) = Store::open(&paths.data).await? else { return Ok(None) };
        let data = paths.data.clone();
        let lock = blocking(move || WriterLock::take(&data)).await??;
        // It may have been turned off until the lock was free.
        if is_off(&paths.data) {
            return Ok(None);
        }
        let now = clock();
        let mut core = Core {
            store,
            state: State::new("", "", ""),
            effects: Vec::new(),
            proof: Arc::default(),
            lock: None,
            stale: true,
            kinds: load_kinds(&paths.root).await?,
            files: Files::new(),
            written: HashMap::new(),
            commands: load_commands(&paths.data).await?,
            looked_ms: 0.0,
        };
        match lock {
            Some(lock) => {
                core.take_over(lock, now).await?;
                // Now, while nobody has a drawing in hand that no change names yet.
                let (drawings, wanted) = (Drawings::new(&paths.data), design::kept(&core.state));
                if let Err(e) = blocking(move || drawings.keep_only(&wanted)).await? {
                    tracing::warn!("factory: clearing earlier drawings: {}", e.message);
                }
            }
            None => {
                core.load().await?;
            }
        }
        let factory = Self::of(paths, core, clock);
        let mut core = factory.inner.core.lock().await;
        factory.look_at_files(&mut core, now).await;
        drop(core);
        Ok(Some(factory))
    }

    fn of(paths: FactoryPaths, core: Core, clock: Clock) -> Self {
        let (proof, drawings) = (ProofStore::new(&paths.data), Drawings::new(&paths.data));
        let changed = broadcast::channel(256).0;
        Self { inner: Arc::new(Inner { paths, proof, drawings, core: Mutex::new(core), changed, clock }) }
    }

    /// Turns the project's factory off: [`Self::open`] finds none from then on. The record, its
    /// proof and the agreement's files stay. Work that runs has to be paused first, which saves
    /// where it is, and every open [`Factory`] of the project dropped.
    pub async fn turn_off(paths: FactoryPaths) -> IdeResult<()> {
        Self::turn_off_at(paths, Arc::new(now_ms)).await
    }

    async fn turn_off_at(paths: FactoryPaths, clock: Clock) -> IdeResult<()> {
        if is_off(&paths.data) {
            return Ok(());
        }
        let none = || IdeError::not_found("This project has no factory");
        // Looking for one leaves no folder behind.
        let Some(mut store) = Store::open(&paths.data).await? else { return Err(none()) };
        let data = paths.data.clone();
        let _lock = blocking(move || WriterLock::take(&data)).await??.ok_or_else(|| {
            IdeError::unavailable("The factory is still open. Pause it and close it, then turn it off.")
        })?;
        store.migrate().await?;
        let state = store.load().await?.state;
        let at_work: Vec<String> =
            state.tasks.values().filter(|t| t.lease.is_some()).map(|t| format!("#{}", t.card.id)).collect();
        if !state.paused && !at_work.is_empty() {
            return Err(IdeError::invalid(format!(
                "Work is under way on {}. Pause the factory first, so that it is saved.",
                at_work.join(", ")
            )));
        }
        let now = clock();
        let mut after = state.clone();
        after.revision += 1;
        after.alive_ms = now;
        let event = Event { at_ms: now, actor: Actor::Person, what: "turnOff".into(), detail: None, tasks: Vec::new() };
        store
            .commit(Commit {
                before: Some(&state),
                after: &mut after,
                event,
                effects: &[],
                dropped: &BTreeSet::new(),
                end: None,
                receipt: None,
            })
            .await?;
        store.alive(now, true).await?;
        // Last: until it is there the factory is on, with a whole record.
        blocking(move || ide_vfs::write_atomic_strict(&paths.data.join(OFF), b"").map(drop)).await?
    }

    /// The record as it is now, without opening the factory: for a project that is not open. Takes
    /// no lock, upgrades nothing and writes nothing. `None` when there is no factory or it is off.
    pub async fn look(paths: &FactoryPaths) -> IdeResult<Option<State>> {
        let data = paths.data.clone();
        if blocking(move || is_off(&data)).await? {
            return Ok(None);
        }
        Store::look(&paths.data).await
    }

    /// What a factory that was turned off left here. The person is offered to go on with it
    /// ([`Self::turn_on`]) before a new one is set up ([`Self::start_over`]).
    pub async fn kept(paths: &FactoryPaths) -> IdeResult<Option<KeptRecord>> {
        if !is_off(&paths.data) {
            return Ok(None);
        }
        let Some(mut store) = Store::open(&paths.data).await? else { return Ok(None) };
        let state = store.load().await?.state;
        Ok(Some(KeptRecord {
            tasks: state.tasks.len() as u32,
            done: state.tasks.values().filter(|t| t.card.state == TaskState::Done).count() as u32,
            versions: state.versions.len() as u32,
            last_ms: state.alive_ms,
            title: state.title,
        }))
    }

    /// Goes on with the record of a factory that was turned off. It is still paused when it was
    /// paused for that; [`FactoryAction::Resume`] starts the work again.
    pub async fn turn_on(paths: FactoryPaths) -> IdeResult<Self> {
        Self::turn_on_at(paths, Arc::new(now_ms)).await
    }

    async fn turn_on_at(paths: FactoryPaths, clock: Clock) -> IdeResult<Self> {
        let data = paths.data.clone();
        blocking(move || clear_off(&data)).await??;
        Self::open_at(paths, clock).await?.ok_or_else(|| IdeError::not_found("No earlier factory is kept here"))
    }

    /// Sets a turned-off factory's record aside, so that [`Self::activate`] begins a new one. The
    /// old one stays under `replaced/` in the data folder. Moves files.
    pub async fn start_over(paths: &FactoryPaths) -> IdeResult<()> {
        let data = paths.data.clone();
        blocking(move || {
            if !is_off(&data) {
                return Err(IdeError::invalid("Only the record of a factory that was turned off is set aside"));
            }
            let Some(_lock) = WriterLock::take(&data)? else {
                return Err(IdeError::unavailable("The factory is still open"));
            };
            let to = data.join("replaced").join(format!("{}", now_ms()));
            std::fs::create_dir_all(&to)?;
            // The journal first: a database never stays behind without what it still needs.
            for end in ["-wal", "-shm", ""] {
                let name = format!("{}{end}", crate::store::DATABASE);
                match std::fs::rename(data.join(&name), to.join(&name)) {
                    Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
                    _ => {}
                }
            }
            // Runs and test results of its tasks: the new one has a #1 of its own. Its earlier drawings, which
            // only its record names, and what it knew of the design's files: the new one reads them anew.
            for entry in std::fs::read_dir(&data)?.flatten() {
                let name = entry.file_name();
                let text = name.to_string_lossy();
                let of_it = ["landing-", "factory.format"].iter().any(|start| text.starts_with(start));
                let whole = ["runs.jsonl", "suites.json", crate::drawings::FOLDER, DESIGN_FILES].contains(&&*text);
                if whole || of_it {
                    std::fs::rename(entry.path(), to.join(&name))?;
                }
            }
            clear_off(&data)
        })
        .await?
    }

    /// Writes the accepted setup and opens the factory. Refused while the record of one that was
    /// turned off is kept: see [`Self::kept`].
    pub async fn activate(paths: FactoryPaths, setup: Setup) -> IdeResult<Self> {
        Self::activate_at(paths, setup, false, Arc::new(now_ms)).await
    }

    /// [`Self::activate`] that starts nothing: the open cards stay with the person, and the Lead is asked
    /// for nothing before they choose or create a task.
    pub async fn activate_without_tasks(paths: FactoryPaths, setup: Setup) -> IdeResult<Self> {
        Self::activate_at(paths, setup, true, Arc::new(now_ms)).await
    }

    async fn activate_at(paths: FactoryPaths, setup: Setup, without_tasks: bool, clock: Clock) -> IdeResult<Self> {
        let exists = || IdeError::new(ErrorKind::AlreadyExists, "This project already has a factory");
        let data = paths.data.clone();
        let lock = blocking(move || WriterLock::take(&data)).await??.ok_or_else(exists)?;
        if let Some(kept) = Self::kept(&paths).await? {
            return Err(IdeError::new(
                ErrorKind::AlreadyExists,
                format!(
                    "The factory of {} was turned off here and its record is kept: {} of {} tasks done. \
                     Go on with it, or set it aside to start over.",
                    kept.title, kept.done, kept.tasks
                ),
            ));
        }
        if Store::open(&paths.data).await?.is_some() {
            return Err(exists());
        }
        let commands = Commands::of(&setup);
        let (data, text) = (paths.data.clone(), json(&commands)?);
        blocking(move || {
            clear_off(&data)?;
            files::forget_before(&data)?;
            ide_vfs::write_atomic(&data.join(COMMANDS), text.as_bytes()).map(drop)
        })
        .await??;
        let now = clock();
        let mut state = engine::begin(&files::title_of(&paths.root), &setup, without_tasks, now);
        let mut c = Change::new(&mut state, &Actor::Person, now);
        engine::activated(&mut c, &setup, without_tasks);
        engine::settle(&mut c);
        let Change { effects, .. } = c;
        state.revision = 1;
        let effects: Vec<Effect> = effects.into_iter().map(|(task, kind)| effect_of(task, kind, now)).collect();
        // Files beside the agreement; the agreement itself is written from the record.
        let beside: Vec<(String, String)> = setup
            .files
            .into_iter()
            .filter_map(|f| Some((policy::plain_path(&f.path)?, f.text)))
            .filter(|(path, _)| !policy::covers(policy::AGREEMENT, path))
            .collect();
        let commit = Commit {
            before: None,
            event: Event {
                at_ms: now,
                actor: Actor::Person,
                what: "activate".into(),
                detail: None,
                tasks: state.tasks.keys().copied().collect(),
            },
            after: &mut state,
            effects: &effects,
            dropped: &BTreeSet::new(),
            end: None,
            receipt: None,
        };
        let store = Store::create(&paths.data, commit, &beside).await?;
        let core = Core {
            store,
            state,
            effects,
            proof: Arc::default(),
            lock: Some(lock),
            stale: false,
            kinds: load_kinds(&paths.root).await?,
            files: Files::new(),
            written: HashMap::new(),
            commands,
            looked_ms: 0.0,
        };
        let factory = Self::of(paths, core, clock);
        let mut core = factory.inner.core.lock().await;
        core.store.alive(now, false).await?;
        factory.look_at_files(&mut core, now).await;
        drop(core);
        Ok(factory)
    }

    fn now(&self) -> f64 {
        (self.inner.clock)()
    }

    fn tell(&self, core: &Core, tasks: Option<Vec<u32>>) {
        if let Some(tasks) = tasks {
            let _ = self.inner.changed.send((core.state.revision, tasks));
        }
    }

    /// The record, as new as it is stored. A process that only follows takes over here when the
    /// writer is gone.
    async fn core(&self) -> IdeResult<MutexGuard<'_, Core>> {
        let mut core = self.inner.core.lock().await;
        core.fresh().await?;
        Ok(core)
    }

    /// [`Self::core`] of the process that writes, taking over from one that is gone.
    async fn writer(&self) -> IdeResult<MutexGuard<'_, Core>> {
        let mut core = self.core().await?;
        if core.lock.is_none() {
            let data = self.inner.paths.data.clone();
            let free = blocking(move || {
                let lock = WriterLock::take(&data)?;
                // Turning off holds the lock until the marker is there, so this can't miss it.
                if lock.is_some() && is_off(&data) {
                    return Err(IdeError::unavailable("This project has no factory"));
                }
                Ok(lock)
            });
            if let Some(lock) = free.await?? {
                let now = self.now();
                let tasks = core.take_over(lock, now).await?;
                self.tell(&core, tasks);
                self.look_at_files(&mut core, now).await;
            }
        }
        Ok(core)
    }

    /// Whether this process changes the factory; otherwise another one does and this one follows.
    pub async fn is_writer(&self) -> bool {
        self.inner.core.lock().await.lock.is_some()
    }

    /// Whether the project's factory was turned off since, by another process: nothing is left to
    /// follow or to take over.
    pub async fn was_turned_off(&self) -> bool {
        let data = self.inner.paths.data.clone();
        blocking(move || is_off(&data)).await.unwrap_or_default()
    }

    /// The copy of the record from before this OpenIDEA brought it up to its own format. Only the
    /// first one that asks after that gets it; a factory that began in this format has none.
    pub async fn take_upgrade(&self) -> IdeResult<Option<PathBuf>> {
        let mut core = self.writer().await?;
        if core.lock.is_none() {
            return Ok(None);
        }
        core.store.take_upgrade().await
    }

    pub async fn snapshot(&self, host: FactoryHost) -> IdeResult<FactorySnapshot> {
        let core = self.core().await?;
        let kind = kinds::find(&core.kinds.kinds, &core.state.kind);
        Ok(view::snapshot(&core.state, kind, host, self.now()))
    }

    pub async fn task(&self, id: u32) -> IdeResult<TaskDetail> {
        view::task(&self.core().await?.state, id)
    }

    /// Carries out what `actor` asks. A request that already ran gets its first answer again.
    pub async fn act(&self, actor: Actor, request: FactoryRequest) -> IdeResult<FactoryReceipt> {
        self.run(actor, request, None, None, false).await
    }

    /// [`Self::act`] for what only the host can say of a design: a [`FactoryAction::DesignDraw`] whose
    /// drawings are in [`Self::drawings`], the ones they take the place of too, or a
    /// [`FactoryAction::DesignCompare`] with the frames it compared.
    pub async fn draw(&self, actor: Actor, request: FactoryRequest) -> IdeResult<FactoryReceipt> {
        self.run(actor, request, None, None, true).await
    }

    /// [`Self::act`] for [`FactoryAction::LinkTicket`], with the ticket as the host read it in the
    /// tracker. A link to a ticket nobody read is refused.
    pub async fn link_ticket(
        &self,
        actor: Actor,
        request: FactoryRequest,
        ticket: Ticket,
    ) -> IdeResult<FactoryReceipt> {
        self.run(actor, request, None, Some(ticket), false).await
    }

    /// [`Self::act`] for [`FactoryAction::Handover`], with what Git says about the work. The host
    /// reads that itself; nobody hands over by describing it.
    pub async fn hand_over(
        &self,
        actor: Actor,
        request: FactoryRequest,
        facts: CandidateFacts,
    ) -> IdeResult<FactoryReceipt> {
        self.run(actor, request, Some(facts), None, false).await
    }

    async fn run(
        &self,
        actor: Actor,
        request: FactoryRequest,
        facts: Option<CandidateFacts>,
        ticket: Option<Ticket>,
        drawn: bool,
    ) -> IdeResult<FactoryReceipt> {
        let FactoryRequest { id, action } = request;
        if id.trim().is_empty() || id.len() > 200 {
            return Err(IdeError::invalid("A request needs an id of its own"));
        }
        let text = json(&action)?;
        let digest = files::digest(&text);
        let mut core = self.writer().await?;
        if let Some((by, asked, receipt)) = core.store.receipt(&id).await? {
            if by != actor || asked != digest {
                return Err(IdeError::new(
                    ErrorKind::AlreadyExists,
                    "This request id was used for something else. Nothing was changed.",
                ));
            }
            return Ok(FactoryReceipt { repeated: true, ..receipt });
        }
        policy::check(&core.state, &actor, &action)?;
        if let FactoryAction::DesignEntrySave { entry, .. } = &action
            && let Some(value) = entry.value.clone()
        {
            // The entry's version names it.
            let drawings = self.inner.drawings.clone();
            blocking(move || drawings.put(&value)).await??;
        }
        if let FactoryAction::SetKind { kind } = &action {
            if core.state.kind == *kind {
                let revision = core.state.revision;
                return Ok(FactoryReceipt {
                    revision,
                    task: None,
                    message: None,
                    made: None,
                    next: None,
                    repeated: false,
                });
            }
            // The project may have described one of its own since the last look.
            core.kinds = load_kinds(&self.inner.paths.root).await?;
        }
        let what = serde_json::to_value(&action)
            .ok()
            .and_then(|v| v.get("type")?.as_str().map(str::to_owned))
            .unwrap_or_else(|| "act".into());
        let now = self.now();
        let ask = Ask {
            actor: &actor,
            what: &what,
            detail: Some(detail(text)),
            request: Some((id, digest)),
            facts,
            ticket,
            drawn,
            end: None,
        };
        let ((), receipt, tasks) = core.change(ask, now, |c| engine::apply(c, action)).await?;
        self.tell(&core, tasks);
        self.write_files(&mut core, false).await;
        Ok(receipt)
    }

    /// Effects that are due, in order, marked as started. Call again after [`Self::changed`] and
    /// after [`Self::tick`]: a failed one becomes due again later. One that is
    /// [`Effect::interrupted`] may already have happened.
    pub async fn take_effects(&self) -> IdeResult<Vec<Effect>> {
        let mut core = self.core().await?;
        let now = self.now();
        if core.lock.is_none() {
            return Ok(Vec::new());
        }
        let mut out = Vec::new();
        for effect in core.effects.iter().filter(|e| e.started_ms.is_none() && e.due_ms <= now) {
            out.push(Effect { started_ms: Some(now), attempts: effect.attempts + 1, ..effect.clone() });
        }
        if out.is_empty() {
            return Ok(out);
        }
        core.stale = true;
        core.store.hand_out(&out).await?;
        for effect in &mut core.effects {
            if let Some(taken) = out.iter().find(|o| o.id == effect.id) {
                effect.clone_from(taken);
            }
        }
        core.stale = false;
        Ok(out)
    }

    /// Records how an effect ended. A failure is handed out again later, see [`tries`]. An effect
    /// that has already ended changes nothing.
    pub async fn finish_effect(&self, id: &str, outcome: EffectOutcome) -> IdeResult<()> {
        self.end_effect(id, outcome, false).await
    }

    /// Records that an effect failed for a reason that trying again can't change. It is given up at
    /// once, so whoever can do something about it hears of it now.
    pub async fn refuse_effect(&self, id: &str, reason: String) -> IdeResult<()> {
        self.end_effect(id, EffectOutcome::Failed { reason }, true).await
    }

    async fn end_effect(&self, id: &str, outcome: EffectOutcome, for_good: bool) -> IdeResult<()> {
        let mut core = self.core().await?;
        let Some(effect) = core.effects.iter().find(|e| e.id == id).cloned() else { return Ok(()) };
        let now = self.now();
        let failed = matches!(outcome, EffectOutcome::Failed { .. });
        let again = failed && !for_good && effect.attempts < tries(&effect.kind);
        let end = |outcome: &EffectOutcome| {
            let (id, outcome) = (effect.id.clone(), outcome.clone());
            if again {
                let wait = BACKOFF_MS[(effect.attempts.max(1) as usize - 1).min(BACKOFF_MS.len() - 1)];
                EffectEnd::Again { id, due_ms: now + wait, outcome }
            } else {
                EffectEnd::Ended { id, outcome }
            }
        };
        let ask = |outcome: &EffectOutcome| Ask { end: Some(end(outcome)), ..Ask::host("effect") };
        let taken = {
            let (effect, outcome) = (&effect, outcome.clone());
            core.change(Ask { detail: Some(detail(json(&outcome)?)), ..ask(&outcome) }, now, move |c| {
                engine::outcome(c, effect, outcome, failed && !again)
            })
            .await
        };
        let tasks = match taken {
            Ok((_, _, tasks)) => tasks,
            // What it was about is gone. It still ended, and must not run for ever.
            Err(e) if matches!(e.kind, ErrorKind::NotFound | ErrorKind::InvalidInput | ErrorKind::OutOfSync) => {
                tracing::warn!("factory: the end of {:?}: {}", effect.kind, e.message);
                core.change(ask(&outcome), now, |_| Ok(())).await?.2
            }
            Err(e) => return Err(e),
        };
        self.tell(&core, tasks);
        self.write_files(&mut core, false).await;
        Ok(())
    }

    /// Reads the record.
    pub async fn read<R: Send>(&self, f: impl FnOnce(&State) -> R + Send) -> IdeResult<R> {
        Ok(f(&self.core().await?.state))
    }

    /// Records what the host itself found out (measurements, skills, sources, a landing), stored
    /// like any other change. Nothing is stored when nothing changed.
    pub async fn record<R: Send>(&self, f: impl FnOnce(&mut Change<'_>) -> IdeResult<R> + Send) -> IdeResult<R> {
        let mut core = self.writer().await?;
        let now = self.now();
        let (result, _, tasks) = core.change(Ask::host("record"), now, f).await?;
        self.tell(&core, tasks);
        self.write_files(&mut core, false).await;
        Ok(result)
    }

    /// What the other open factories of this machine use changed: what waited for a place may go on. Kept
    /// in memory only. A process that follows takes it in too, for when it takes over.
    pub async fn elsewhere(&self, elsewhere: crate::limits::Elsewhere) -> IdeResult<()> {
        let mut core = self.writer().await?;
        if core.state.elsewhere == elsewhere {
            return Ok(());
        }
        let before = std::mem::replace(&mut core.state.elsewhere, elsewhere);
        if core.lock.is_none() {
            return Ok(());
        }
        let now = self.now();
        // It is on both sides of the comparison, so only what follows from it is stored.
        let settled = core.change(Ask::host("elsewhere"), now, |_| Ok(())).await;
        if settled.is_err() {
            // Told again, it is news again.
            core.state.elsewhere = before;
        }
        let (_, _, tasks) = settled?;
        self.tell(&core, tasks);
        self.write_files(&mut core, false).await;
        Ok(())
    }

    /// What time brings: lost leases, requests nobody picked up, limits that are reached. Call it
    /// every few seconds.
    pub async fn tick(&self) -> IdeResult<()> {
        let before = self.inner.core.lock().await.state.revision;
        let mut core = self.writer().await?;
        let now = self.now();
        if core.lock.is_none() {
            // The writer's process tells its own clients; this one tells the ones here.
            if core.state.revision != before {
                self.tell(&core, Some(Vec::new()));
            }
            return Ok(());
        }
        let (_, _, tasks) = core
            .change(Ask::host("tick"), now, |c| {
                engine::tick(c);
                Ok(())
            })
            .await?;
        self.tell(&core, tasks);
        core.store.alive(now, false).await?;
        if now - core.looked_ms >= LOOK_MS || now < core.looked_ms {
            self.look_at_files(&mut core, now).await;
        }
        Ok(())
    }

    /// The host stops on purpose: the next start says so instead of reporting a crash. Work that
    /// is under way is taken up there.
    pub async fn close(&self) -> IdeResult<()> {
        let mut core = self.inner.core.lock().await;
        if core.lock.is_some() {
            let now = self.now();
            core.store.alive(now, true).await?;
        }
        Ok(())
    }

    /// The history of changes, newest first.
    pub async fn events(&self, limit: u32) -> IdeResult<Vec<PastEvent>> {
        self.core().await?.store.events(limit).await
    }

    /// Keeps `bytes` as proof, named by their digest.
    pub async fn keep_proof(&self, bytes: Vec<u8>, mime: &str) -> IdeResult<String> {
        let (store, size) = (self.inner.proof.clone(), bytes.len() as f64);
        // The file first: the record never names proof that isn't there.
        let digest = blocking(move || store.keep(&bytes)).await??;
        let mut core = self.writer().await?;
        if core.lock.is_none() {
            return Err(IdeError::unavailable("Another OpenIDEA runs this factory and records its proof."));
        }
        let kept = KeptProof { mime: mime.into(), bytes: size, at_ms: self.now() };
        core.store.keep_proof(&digest, &kept).await?;
        Arc::make_mut(&mut core.proof).insert(digest.clone(), kept);
        Ok(digest)
    }

    /// Drawings by their digest: what the record names as earlier ones, and what is about to be drawn.
    /// Reads and writes files.
    pub fn drawings(&self) -> &Drawings {
        &self.inner.drawings
    }

    pub fn proof_path(&self, digest: &str) -> Option<PathBuf> {
        self.inner.proof.path(digest)
    }

    /// Type, size and time of a recorded file.
    pub async fn proof_info(&self, digest: &str) -> IdeResult<Option<KeptProof>> {
        Ok(self.core().await?.proof.get(digest).cloned())
    }

    /// Every digest the factory wrote of each file of its agreement: anything else is somebody's edit.
    pub async fn written(&self) -> IdeResult<HashMap<String, Vec<String>>> {
        self.core().await?.store.written().await
    }

    /// What the host was asked to do and has not told the end of. One with
    /// [`Effect::attempts`] may have happened.
    pub async fn unfinished(&self) -> IdeResult<Vec<Effect>> {
        Ok(self.core().await?.effects.clone())
    }

    /// Deletes the record of a factory whose start is undone, with its proof. Every open [`Factory`] of
    /// the project has to be dropped before. What a factory before it left under `replaced/` stays, and
    /// then so does the proof, which both share. `_lock` says that nobody else writes it. It can run
    /// again after it was cut off. Deletes files.
    pub async fn erase(paths: &FactoryPaths, _lock: &WriterLock) -> IdeResult<()> {
        let data = paths.data.clone();
        blocking(move || {
            let earlier = std::fs::read_dir(data.join("replaced")).into_iter().flatten().flatten();
            let shared = earlier.map(|e| e.path().join(crate::store::DATABASE)).any(|p| p.exists());
            if !shared
                && let Err(e) = std::fs::remove_dir_all(data.join("proof"))
                && e.kind() != std::io::ErrorKind::NotFound
            {
                return Err(e.into());
            }
            // An earlier factory's drawings went aside with its record.
            if let Err(e) = std::fs::remove_dir_all(data.join(crate::drawings::FOLDER))
                && e.kind() != std::io::ErrorKind::NotFound
            {
                return Err(e.into());
            }
            // The database goes before its journal: the journal alone is no record.
            let database = ["", "-wal", "-shm"].map(|end| format!("{}{end}", crate::store::DATABASE));
            for name in database.iter().map(String::as_str).chain([OFF, COMMANDS, DESIGN_FILES, files::SET_BY]) {
                match std::fs::remove_file(data.join(name)) {
                    Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
                    _ => {}
                }
            }
            Ok(())
        })
        .await?
    }

    /// Cards of every change, with its revision.
    pub fn changed(&self) -> broadcast::Receiver<(u32, Vec<u32>)> {
        self.inner.changed.subscribe()
    }

    // -----------------------------------------------------------------------------------------
    // The agreement's files

    /// Reads the kinds again, finishes the files of the setup and compares every file with the
    /// record. A folder that can't be written doesn't stop the factory: it is tried again.
    async fn look_at_files(&self, core: &mut Core, now: f64) {
        core.looked_ms = now;
        match load_kinds(&self.inner.paths.root).await {
            Ok(kinds) => core.kinds = kinds,
            Err(e) => tracing::warn!("factory: reading the kinds: {}", e.message),
        }
        if core.lock.is_none() {
            return;
        }
        if let Err(e) = self.setup_files(core).await {
            tracing::warn!("factory: writing the files of the setup: {}", e.message);
        }
        for problem in core.kinds.problems.clone() {
            let said = core
                .change(Ask::host("kinds"), now, |c| {
                    engine::say_once(c, &problem, &problem);
                    Ok(())
                })
                .await;
            if let Ok((_, _, tasks)) = said {
                self.tell(core, tasks);
            }
        }
        self.write_files(core, true).await;
    }

    /// Files the accepted setup puts beside the agreement. What is there by now stays.
    async fn setup_files(&self, core: &mut Core) -> IdeResult<()> {
        for (path, text) in core.store.pending_files().await? {
            let file = self.inner.paths.root.join(&path);
            blocking(move || {
                if file.exists() {
                    return Ok(());
                }
                if let Some(folder) = file.parent() {
                    std::fs::create_dir_all(folder)?;
                }
                ide_vfs::write_atomic(&file, text.as_bytes()).map(drop)
            })
            .await??;
            core.store.file_done(&path).await?;
        }
        Ok(())
    }

    /// Brings the files in line with the record: all of them, or only those the last change was
    /// about.
    async fn write_files(&self, core: &mut Core, all: bool) {
        if core.state.external == ExternalMode::Inspect || core.lock.is_none() {
            return;
        }
        if let Err(e) = self.try_write_files(core, all).await {
            tracing::warn!("factory: writing {}: {}", policy::AGREEMENT, e.message);
        }
    }

    async fn try_write_files(&self, core: &mut Core, all: bool) -> IdeResult<()> {
        if core.written.is_empty() {
            core.written = core.store.written().await?;
        }
        if core.written.is_empty() {
            // An agreement of an earlier factory: kept, but no part of this one.
            let paths = self.inner.paths.clone();
            blocking(move || files::set_by(&paths.root, &paths.data)).await??;
        }
        // Taking over a hand edit changes the record, so there may be a second round.
        for _ in 0..2 {
            let wanted = files::agreement(&core.state, &core.written, &core.commands);
            let subject: Files = wanted
                .iter()
                .filter(|(path, text)| all || core.files.get(*path) != Some(*text))
                .map(|(p, t)| (p.clone(), t.clone()))
                .collect();
            if subject.is_empty() {
                core.files = wanted;
                return Ok(());
            }
            let (root, written) = (self.inner.paths.root.clone(), core.written.clone());
            let looked = blocking(move || files::look(&root, &subject, &written)).await?;
            for (path, text) in looked.write {
                self.write_file(core, &path, text).await?;
            }
            core.files = wanted;
            let mut adopted = false;
            for (path, disk) in looked.edited {
                adopted |= self.hand_edit(core, &path, disk).await?;
            }
            if !adopted {
                return Ok(());
            }
        }
        Ok(())
    }

    async fn write_file(&self, core: &mut Core, path: &str, text: String) -> IdeResult<()> {
        // Noted first: a crash in between leaves a known digest, never an unknown file.
        let digest = files::digest(&text);
        core.store.note_written(path, &digest).await?;
        core.written.entry(path.into()).or_default().push(digest);
        let (root, path) = (self.inner.paths.root.clone(), path.to_owned());
        blocking(move || files::write(&root, &path, &text)).await?
    }

    /// Returns whether the edit is part of the record now.
    async fn hand_edit(&self, core: &mut Core, path: &str, disk: String) -> IdeResult<bool> {
        let now = self.now();
        let digest = files::digest(&disk);
        let card = path.starts_with("cards/").then(|| files::parse_card(&disk).ok()).flatten();
        let (adopted, _, tasks) = core
            .change(Ask::host("handEdit"), now, |c| {
                let adopted = if path.starts_with("repositories/") {
                    engine::network::adopt_file(c, path, &disk)
                } else {
                    card.as_ref().is_some_and(|card| engine::adopt(c, card))
                };
                if !adopted {
                    engine::edited_by_hand(c, path, &digest);
                }
                Ok(adopted)
            })
            .await?;
        self.tell(core, tasks);
        if adopted {
            // The record has it, so the file may be written over.
            core.store.note_written(path, &digest).await?;
            core.written.entry(path.into()).or_default().push(digest);
        }
        Ok(adopted)
    }
}

fn is_off(data: &Path) -> bool {
    data.join(OFF).exists()
}

fn clear_off(data: &Path) -> IdeResult<()> {
    match std::fs::remove_file(data.join(OFF)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// `None` of them is known in a factory that is older than the file.
async fn load_commands(data: &Path) -> IdeResult<Commands> {
    let file = data.join(COMMANDS);
    let read = blocking(move || std::fs::read(file)).await?;
    Ok(read.ok().and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default())
}

async fn load_kinds(root: &Path) -> IdeResult<Kinds> {
    let root = root.to_owned();
    blocking(move || kinds::load(&root)).await
}
