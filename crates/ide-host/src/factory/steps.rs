//! The steps of the members, for whoever follows them: what each did, in plain words, with every
//! secret hidden before it is stored and again before it is sent.
//!
//! The hooks only put into a channel what they were called with. One worker reads it, on blocking
//! threads, and is the only one that writes; when it hangs, no agent waits for it.

mod join;
mod model;
mod store;
#[cfg(test)]
mod tests;
mod watch;
pub(super) mod words;

pub use model::{
    FollowEvent, FollowTarget, MaskedText, StepBody, StepBodyState, StepCommit, StepEnd, StepFile, StepLeft, StepLines,
    StepNote, StepOf, StepPage, StepPicture, StepRow, StepRowState, StepTests, StepTexts, StepVerb, WorkStep,
    WorkStepKind,
};
pub(super) use store::{FOLDER, forget};

use super::checks;
use super::resources::Places;
use super::runner::Running;
use crate::ops::Channel;
use ide_agent::{AgentEntry, AgentEvent, AgentManager, AgentStatus, AgentTask, AgentTaskFactory, AgentToolStatus};
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath};
use ide_factory::secrets::{self, Hidden};
use ide_factory::{CommitSheet, Factory, Role, TaskState};
use parking_lot::Mutex;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};
use store::{Log, Of};
use tokio::sync::mpsc;
use watch::{Follower, Hub, Team};
use words::{Checked, Draft, Facts, Ground};

/// A running step is looked at again this often, and its body stored this often.
const LOOK: Duration = Duration::from_millis(250);
const STORE: Duration = Duration::from_secs(5);
/// What the record says of a task is asked again after this time.
const FACTS: Duration = Duration::from_secs(20);
/// How long the texts of a session's steps wait for its secret files to be read. Then they are
/// given up: what was done stays, and its content is never shown.
const SECRETS: Duration = Duration::from_secs(10);
/// A list nobody writes to is closed after this time.
const CLOSE: Duration = Duration::from_secs(600);
/// So much is written between two looks at the size of all steps.
const WEIGH: u64 = 16 * 1024 * 1024;
const BATCH: usize = 1024;
/// Another process's steps are read again this often.
const READ: Duration = Duration::from_secs(2);
const SAY: usize = 240;
const NEXT: usize = 120;
const PAGE: u32 = 500;

/// The values to hide in what the members show.
type HiddenBy = Arc<Mutex<Known>>;

/// What is known of the secret files where the sessions work. Conversations ask it too, while the
/// agents hold locks of theirs: whoever has this lock reads no file and calls no `AgentManager`.
#[derive(Default)]
struct Known {
    /// By session.
    folders: HashMap<String, Folder>,
    /// Sessions whose files are to be read, the newest last. It is read first.
    queue: Vec<String>,
    readers: usize,
}

struct Folder {
    place: PathBuf,
    member: String,
    /// `None` until its files were read.
    hidden: Option<Hidden>,
    /// One of them was changed while they were read, so they are read once more.
    again: bool,
}

/// Folders read at the same time: a window that opens asks for every session there ever was.
const READERS: usize = 4;

/// The values where `session` works; `None` while they are being read, which this begins. The worker
/// hears when it is done.
fn ask(
    known: &HiddenBy,
    said: &mpsc::WeakUnboundedSender<Said>,
    session: &str,
    member: &str,
    place: &Path,
) -> Option<Hidden> {
    let mut all = known.lock();
    if let Some(folder) = all.folders.get(session).filter(|f| f.place == *place) {
        return folder.hidden.clone();
    }
    let folder = Folder { place: place.to_path_buf(), member: member.to_owned(), hidden: None, again: false };
    all.folders.insert(session.to_owned(), folder);
    all.queue.push(session.to_owned());
    if all.readers >= READERS {
        return None;
    }
    let (theirs, said) = (known.clone(), said.clone());
    let reader = std::thread::Builder::new().name("factory-secrets".into());
    if reader.spawn(move || read_folders(&theirs, &said)).is_ok() {
        all.readers += 1;
    } else if all.readers == 0 {
        // A read that fails counts as one: nothing waits for ever.
        tracing::warn!("factory: the secret files of {member} can't be read");
        all.queue.retain(|id| id != session);
        let hidden = Hidden::default();
        if let Some(folder) = all.folders.get_mut(session) {
            folder.hidden = Some(hidden.clone());
        }
        return Some(hidden);
    }
    None
}

fn read_folders(known: &HiddenBy, said: &mpsc::WeakUnboundedSender<Said>) {
    loop {
        let (session, place) = {
            let mut all = known.lock();
            let Some(session) = all.queue.pop() else {
                all.readers -= 1;
                return;
            };
            let Some(place) = all.folders.get(&session).map(|f| f.place.clone()) else { continue };
            (session, place)
        };
        let read = catch_unwind(AssertUnwindSafe(|| Hidden::of_folder(&place)));
        let hidden = read.unwrap_or_else(|_| {
            tracing::warn!("factory: the secret files in {} can't be read", place.display());
            Hidden::default()
        });
        {
            let mut all = known.lock();
            let Some(folder) = all.folders.get_mut(&session).filter(|f| f.place == place) else { continue };
            if std::mem::take(&mut folder.again) {
                all.queue.push(session);
                continue;
            }
            folder.hidden = Some(hidden.clone());
        }
        if let Some(said) = said.upgrade() {
            let _ = said.send(Said::Secrets { session, place, hidden });
        }
    }
}

pub struct Steps {
    said: mpsc::UnboundedSender<Said>,
    hub: Arc<Hub>,
    hidden: HiddenBy,
    data: PathBuf,
    /// This run among the subscribers of the agents.
    name: String,
    calls: AtomicU64,
}

/// What the worker hears.
enum Said {
    Attached {
        record: Arc<dyn Record>,
        agents: Weak<AgentManager>,
    },
    Detached,
    Agent(Box<AgentEvent>),
    /// The secret files in the folder of a session were read.
    Secrets {
        session: String,
        place: PathBuf,
        hidden: Hidden,
    },
    Called {
        call: u64,
        session: String,
        seat: AgentTaskFactory,
        name: String,
        args: Value,
    },
    Ended {
        call: u64,
        error: Option<String>,
    },
    /// The call was given up without an answer.
    Dropped {
        call: u64,
    },
    Checked {
        task: u32,
        runs: Vec<checks::Run>,
    },
    Sorted {
        task: u32,
        sheet: Box<CommitSheet>,
    },
}

/// A call of a board tool that is under way.
pub(super) struct Called(Option<(mpsc::UnboundedSender<Said>, u64)>);

impl Called {
    pub(super) fn ended(mut self, answer: &IdeResult<String>) {
        if let Some((said, call)) = self.0.take() {
            let _ = said.send(Said::Ended { call, error: answer.as_ref().err().map(|e| e.message.clone()) });
        }
    }
}

impl Drop for Called {
    fn drop(&mut self) {
        if let Some((said, call)) = self.0.take() {
            let _ = said.send(Said::Dropped { call });
        }
    }
}

impl Steps {
    /// Does nothing on the disk: another process may have these steps.
    pub(super) fn open(runtime: &tokio::runtime::Handle, places: &Places) -> Self {
        let (said, heard) = mpsc::unbounded_channel();
        let (hub, hidden) = (Arc::new(Hub::new()), HiddenBy::default());
        let worker = Worker::new(places.data.clone(), hub.clone(), hidden.clone(), said.downgrade());
        super::spawn(runtime, work(worker, heard));
        let name = format!("__factory_steps__{}", uuid::Uuid::new_v4().simple());
        Self { said, hub, hidden, data: places.data.clone(), name, calls: AtomicU64::new(1) }
    }

    pub(super) fn attach(&self, running: &Arc<Running>, agents: &Arc<AgentManager>) {
        let record = Arc::new(OfRunning(Arc::downgrade(running), running.runtime().clone()));
        self.listen(record, agents);
    }

    fn listen(&self, record: Arc<dyn Record>, agents: &Arc<AgentManager>) {
        let _ = self.said.send(Said::Attached { record, agents: Arc::downgrade(agents) });
        agents.subscribe_as(&self.name, self.sink());
    }

    /// Runs where the agents' output is read: it only passes on.
    fn sink(&self) -> Arc<dyn Fn(AgentEvent) + Send + Sync> {
        let said = self.said.clone();
        Arc::new(move |event| {
            if concerns(&event) {
                let _ = said.send(Said::Agent(Box::new(event)));
            }
        })
    }

    pub(super) fn detach(&self, agents: &AgentManager) {
        agents.unsubscribe(&self.name);
        let _ = self.said.send(Said::Detached);
    }

    /// A member calls a tool of the board. Tell the answer to what this returns.
    pub(super) fn called(&self, session: &str, seat: &AgentTaskFactory, name: &str, args: &Value) -> Called {
        let call = self.calls.fetch_add(1, Ordering::Relaxed);
        let (session, seat, name, args) = (session.to_owned(), seat.clone(), name.to_owned(), args.clone());
        let _ = self.said.send(Said::Called { call, session, seat, name, args });
        Called(Some((self.said.clone(), call)))
    }

    /// The host ran checks of `task`.
    pub(super) fn checked(&self, task: u32, runs: &[checks::Run]) {
        let _ = self.said.send(Said::Checked { task, runs: runs.to_vec() });
    }

    /// The Committer sorted a hand-over of `task`.
    pub(super) fn sorted(&self, task: u32, sheet: &CommitSheet) {
        let _ = self.said.send(Said::Sorted { task, sheet: Box::new(sheet.clone()) });
    }

    /// Whether the secret files in `cwd`, where `session` works, were read. Asking begins it.
    /// Until then [`Self::hide`] knows only what looks like a secret.
    pub(super) fn knows(&self, session: &str, seat: &AgentTaskFactory, cwd: &Path) -> bool {
        ask(&self.hidden, &self.said.downgrade(), session, &seat.member, cwd).is_some()
    }

    /// `text` as people may read it; `None` when it can be shown as it is. Reads no file.
    pub(super) fn hide(&self, seat: &AgentTaskFactory, text: &str) -> Option<String> {
        let hidden = {
            let known = self.hidden.lock();
            let own = known.folders.values().filter(|f| f.member == seat.member).filter_map(|f| f.hidden.as_ref());
            own.fold(Hidden::default(), |all, hidden| all.and(hidden))
        };
        secrets::hide(text, &hidden)
    }
}

/// Whether the worker has a use for an event. The other sessions of the project are many.
fn concerns(event: &AgentEvent) -> bool {
    match event {
        AgentEvent::Task { task } => task.factory.is_some(),
        AgentEvent::Entry { subagent: None, entry, .. } => {
            matches!(entry, AgentEntry::Agent { .. } | AgentEntry::Tool { .. } | AgentEntry::Plan { .. })
        }
        AgentEvent::Append { subagent: None, .. }
        | AgentEvent::ToolOutput { subagent: None, .. }
        | AgentEvent::Truncated { .. }
        | AgentEvent::Removed { .. } => true,
        _ => false,
    }
}

// ---------------------------------------------------------------------------------------------
// The record

/// What the worker asks the factory's record. Called on blocking threads.
trait Record: Send + Sync {
    /// Whether this process has the record: only then it may write.
    fn is_ours(&self) -> bool;
    fn facts(&self, task: u32) -> Option<Facts>;
    /// The folder a task is worked on in.
    fn place(&self, task: u32) -> Option<PathBuf>;
    /// Tasks that are not finished.
    fn open(&self) -> Vec<u32>;
    /// Finished tasks, the first finished first.
    fn finished(&self) -> Vec<u32>;
}

struct OfRunning(Weak<Running>, tokio::runtime::Handle);

impl Record for OfRunning {
    fn is_ours(&self) -> bool {
        let Some(running) = self.0.upgrade() else { return false };
        !running.is_stopped() && self.1.block_on(running.factory.is_writer())
    }

    fn facts(&self, task: u32) -> Option<Facts> {
        let running = self.0.upgrade()?;
        let work = async {
            let read = running.factory.read(|s| {
                let record = s.tasks.get(&task)?;
                let commits = record.sheet.as_ref().map(|s| s.commits.as_slice()).unwrap_or_default();
                let files: BTreeSet<&String> = commits.iter().flat_map(|c| &c.files).map(|f| &f.path).collect();
                Some(Facts {
                    repository: ide_factory::repositories::elsewhere(record.card.repository.as_deref())
                        .map(str::to_owned),
                    build: None,
                    tests: None,
                    checks: record.checks.iter().map(|c| (c.id.clone(), c.text.clone())).collect(),
                    files: files.into_iter().cloned().collect(),
                    commits: commits.first().zip(commits.last()).map(|(a, b)| (a.commit.clone(), b.commit.clone())),
                })
            });
            let mut facts = read.await.ok()??;
            if let Ok(commands) = running.commands_of(task).await {
                (facts.build, facts.tests) = (commands.build, commands.tests);
            }
            Some(facts)
        };
        self.1.block_on(super::erase(work))
    }

    fn place(&self, task: u32) -> Option<PathBuf> {
        let running = self.0.upgrade()?;
        let read = running.factory.read(|s| Some(s.tasks.get(&task)?.workspace.path.as_ref()?.0.clone()));
        self.1.block_on(read).ok().flatten()
    }

    fn open(&self) -> Vec<u32> {
        let Some(running) = self.0.upgrade() else { return Vec::new() };
        let open = |s: &ide_factory::State| {
            s.tasks.values().filter(|t| t.card.state != TaskState::Done).map(|t| t.card.id).collect()
        };
        self.1.block_on(running.factory.read(open)).unwrap_or_default()
    }

    fn finished(&self) -> Vec<u32> {
        let Some(running) = self.0.upgrade() else { return Vec::new() };
        let done = |s: &ide_factory::State| {
            let mut done: Vec<(f64, u32)> = s
                .tasks
                .values()
                .filter(|t| t.card.state == TaskState::Done)
                .map(|t| (t.done_ms.unwrap_or_default(), t.card.id))
                .collect();
            done.sort_by(|a, b| a.0.total_cmp(&b.0));
            done.into_iter().map(|(_, id)| id).collect()
        };
        self.1.block_on(running.factory.read(done)).unwrap_or_default()
    }
}

// ---------------------------------------------------------------------------------------------
// The worker

#[derive(Clone)]
struct Who {
    member: String,
    role: Role,
    task: Of,
}

impl Who {
    fn of(seat: &AgentTaskFactory) -> Option<Self> {
        let role = serde_json::from_value(Value::String(seat.role.clone())).ok()?;
        Some(Self { member: seat.member.clone(), role, task: seat.task })
    }
}

/// A session of a member.
struct Session {
    who: Who,
    place: PathBuf,
    real: PathBuf,
    hidden: Hidden,
    /// Since when its secret files are being read. Until then `hidden` is empty and no text of this
    /// session goes anywhere.
    unread: Option<Instant>,
    /// Reading them took too long ([`SECRETS`]).
    is_late: bool,
    /// It ended before they were read, or is no session at all but the folder of a task nobody sits
    /// in. It goes when what waits for the files is done.
    is_gone: bool,
    /// The member's words, as entry and text.
    said: Option<(u32, String)>,
    next: Option<String>,
    /// Calls that run, by their entries, with their raw outputs. In memory only.
    tools: HashMap<u32, Tool>,
    /// Entries whose calls have ended.
    ended: HashSet<u32>,
    page: Option<String>,
}

struct Tool {
    entry: AgentEntry,
    /// UTF-16 units that were cut off at the start of its output.
    cut: usize,
    /// Something is new since it was looked at.
    is_new: bool,
    who: Who,
}

/// What a part of a step came from.
#[derive(Clone, Debug, PartialEq)]
enum Key {
    Tool(String, u32),
    Call(u64),
    /// Something the host did itself.
    Host,
}

/// A step that may still change or be gone on with.
struct Open {
    id: u32,
    member: String,
    parts: Vec<(Key, Draft)>,
    /// When its body was stored last.
    stored: Option<Instant>,
    say: Option<MaskedText>,
    next: Option<MaskedText>,
    place: Option<IpcPath>,
    role: Role,
}

impl Open {
    fn is_over(&self) -> bool {
        self.parts.iter().all(|(_, part)| part.step.end.is_some())
    }
}

/// The steps of one task, or of the Lead.
struct List {
    log: Log,
    open: Vec<Open>,
    facts: Facts,
    facts_at: Option<Instant>,
    /// The criteria of the candidate that is tested, as far as they were looked at.
    candidate: String,
    criteria: BTreeMap<String, Checked>,
    /// Files of the change a Reviewer has read.
    reviewed: BTreeSet<String>,
    used: Instant,
}

struct Call {
    who: Who,
    draft: Draft,
}

struct Worker {
    data: PathBuf,
    hub: Arc<Hub>,
    hidden: HiddenBy,
    record: Option<Arc<dyn Record>>,
    agents: Weak<AgentManager>,
    /// This process may write.
    writes: bool,
    sessions: HashMap<String, Session>,
    lists: BTreeMap<Of, List>,
    calls: HashMap<u64, Call>,
    /// Calls of the board that wait until the values to hide are known.
    held: Vec<Said>,
    /// To itself. It must not keep the channel open.
    said: mpsc::WeakUnboundedSender<Said>,
    looked: Instant,
    /// Bytes written since the size of all steps was looked at.
    written: u64,
    /// Older calls are repeated when a session is opened again: they have their steps.
    since_ms: f64,
}

async fn work(mut worker: Worker, mut heard: mpsc::UnboundedReceiver<Said>) {
    loop {
        let mut said = Vec::new();
        let got = match worker.waits() {
            Some(wait) => tokio::time::timeout(wait, heard.recv_many(&mut said, BATCH)).await.ok(),
            None => Some(heard.recv_many(&mut said, BATCH).await),
        };
        if got == Some(0) {
            return;
        }
        let turn = tokio::task::spawn_blocking(move || {
            for said in said {
                // One call nobody can make sense of must not end the steps of the others.
                if catch_unwind(AssertUnwindSafe(|| worker.hear(said))).is_err() {
                    tracing::warn!("factory: a step could not be read");
                }
            }
            if catch_unwind(AssertUnwindSafe(|| worker.look(Instant::now()))).is_err() {
                tracing::warn!("factory: the running steps could not be read");
            }
            worker
        });
        worker = match turn.await {
            Ok(worker) => worker,
            Err(_) => return,
        };
    }
}

impl Worker {
    fn new(data: PathBuf, hub: Arc<Hub>, hidden: HiddenBy, said: mpsc::WeakUnboundedSender<Said>) -> Self {
        Self {
            data,
            hub,
            hidden,
            record: None,
            agents: Weak::new(),
            writes: false,
            sessions: HashMap::new(),
            lists: BTreeMap::new(),
            calls: HashMap::new(),
            held: Vec::new(),
            said,
            looked: Instant::now(),
            written: 0,
            since_ms: super::now_ms(),
        }
    }

    /// How long nothing has to be done when nobody says anything.
    fn waits(&self) -> Option<Duration> {
        let is_new = self.sessions.values().flat_map(|s| s.tools.values()).any(|t| t.is_new);
        let is_read = self.sessions.values().all(|s| s.unread.is_none() || s.is_late);
        if is_new || !is_read {
            return Some(LOOK.saturating_sub(self.looked.elapsed()));
        }
        (!self.lists.is_empty()).then_some(CLOSE)
    }

    fn hear(&mut self, said: Said) {
        if self.must_wait(&said) {
            self.held.push(said);
            return;
        }
        match said {
            Said::Attached { record, agents } => {
                (self.record, self.agents) = (Some(record), agents);
                self.may_write();
            }
            Said::Detached => self.stop_all(),
            Said::Agent(event) => self.event(*event),
            Said::Secrets { session, place, hidden } => self.secrets_read(&session, &place, hidden),
            Said::Called { call, session, seat, name, args } => self.called(call, &session, &seat, &name, &args),
            Said::Ended { call, error } => {
                let end = if error.is_some() { StepEnd::Failed } else { StepEnd::Done };
                self.call_ended(call, end, error);
            }
            Said::Dropped { call } => self.call_ended(call, StepEnd::Stopped, None),
            Said::Checked { task, runs } => self.checked(task, &runs),
            Said::Sorted { task, sheet } => self.sorted(task, &sheet),
        }
    }

    /// Whether a call of the board comes before the secret files of whoever made it were read.
    fn must_wait(&mut self, said: &Said) -> bool {
        let of = match said {
            Said::Called { session, seat, .. } => {
                // Its folder and the values to hide are asked for with this.
                self.session(session);
                seat.task
            }
            Said::Checked { task, .. } | Said::Sorted { task, .. } => {
                self.look_into(*task);
                Some(*task)
            }
            Said::Ended { call, .. } | Said::Dropped { call } => {
                return self.held.iter().any(|h| matches!(h, Said::Called { call: known, .. } if known == call));
            }
            _ => return false,
        };
        self.sessions.values().any(|s| s.who.task == of && s.unread.is_some() && !s.is_late)
    }

    /// Whether some values to hide in the texts of a task are not known. Without a session nobody
    /// has read them.
    fn is_unread(&self, of: Of) -> bool {
        let mut own = self.sessions.values().filter(|s| s.who.task == of).peekable();
        own.peek().is_none() || own.any(|s| s.unread.is_some())
    }

    /// Has the secret files of `task` read when nobody sits in it: after a restart the person may
    /// have its commits sorted again.
    fn look_into(&mut self, task: u32) {
        if self.sessions.values().any(|s| s.who.task == Some(task)) {
            return;
        }
        let Some(place) = self.record.as_ref().and_then(|r| r.place(task)) else { return };
        let id = format!("__folder__{task}");
        // They may be others than the last time.
        self.hidden.lock().folders.remove(&id);
        let who = Who { member: "Committer".into(), role: Role::Committer, task: Some(task) };
        self.sit(&id, who, &place);
        if let Some(folder) = self.sessions.get_mut(&id) {
            folder.is_gone = true;
        }
    }

    /// What waited goes on; what still has to wait is held again.
    fn release(&mut self) {
        for said in std::mem::take(&mut self.held) {
            self.hear(said);
        }
    }

    fn secrets_read(&mut self, id: &str, place: &Path, hidden: Hidden) {
        let Some(session) = self.sessions.get_mut(id).filter(|s| s.place == *place) else { return };
        session.hidden = hidden.and(&session.hidden);
        (session.unread, session.is_late) = (None, false);
        let mut calls: BTreeSet<u32> = session.tools.keys().copied().collect();
        // The agents sent these entries without their texts. Now they have them.
        let entries = self.agents.upgrade().filter(|_| !calls.is_empty()).and_then(|a| a.entries(id, None).ok());
        for (index, entry) in (0u32..).zip(entries.unwrap_or_default()) {
            if !matches!(entry, AgentEntry::Tool { .. }) {
                self.entry(id, index, entry);
                continue;
            }
            let tool = self.sessions.get_mut(id).and_then(|s| s.tools.get_mut(&index));
            if let Some(tool) = tool.filter(|_| !entry.is_withheld()) {
                (tool.entry, tool.cut) = (entry, 0);
                tool.keep_end();
                calls.remove(&index);
                self.tool(id, index);
            }
        }
        for index in calls {
            self.tool(id, index);
        }
        self.release();
        if self.sessions.get(id).is_some_and(|s| s.is_gone) {
            self.leave(id);
        }
    }

    /// Nobody needs what is known of a session any more.
    fn leave(&mut self, id: &str) {
        self.sessions.remove(id);
        self.hidden.lock().folders.remove(id);
    }

    /// Gives up the texts of steps whose secret files could not be read in time. They are not shown
    /// by the patterns alone: a value that only its file tells would come through.
    fn give_up(&mut self) {
        let mut late = Vec::new();
        for (id, session) in &mut self.sessions {
            if !session.is_late && session.unread.is_some_and(|since| since.elapsed() >= SECRETS) {
                session.is_late = true;
                let Session { tools, ended, .. } = session;
                tools.retain(|index, _| !ended.contains(index));
                tracing::warn!(
                    "factory: the secret files of {} are still being read; the content of its steps stays hidden",
                    session.who.member
                );
                late.push(id.clone());
            }
        }
        if late.is_empty() {
            return;
        }
        let mut changed = Vec::new();
        for (of, list) in &mut self.lists {
            for (at, open) in list.open.iter_mut().enumerate() {
                for (key, part) in &mut open.parts {
                    let is_late = matches!(&*key, Key::Tool(id, _) if late.contains(id));
                    if is_late && part.withheld && part.step.end.is_some() {
                        part.withhold(false);
                        changed.push((*of, at));
                    }
                }
            }
        }
        changed.dedup();
        for (of, at) in changed {
            self.write(of, at);
        }
    }

    /// Whether this process has the record. When it gets it, the steps the last one left running
    /// are over.
    fn may_write(&mut self) -> bool {
        if self.writes {
            return true;
        }
        let Some(record) = self.record.clone().filter(|r| r.is_ours()) else { return false };
        self.writes = true;
        self.hub.set_own();
        let there: BTreeSet<Of> = store::lists(&self.data).into_iter().collect();
        for of in record.open().into_iter().map(Some).chain([None]).filter(|of| there.contains(of)) {
            self.list(of);
        }
        true
    }

    /// The list of a task, opened when it is not.
    fn list(&mut self, of: Of) -> Option<&mut List> {
        if self.lists.get(&of).is_some_and(|l| !l.log.is_there()) {
            // A cleanup took it. Whoever works on the task again begins a new one.
            self.lists.remove(&of);
            self.hub.forget(of);
        }
        if !self.lists.contains_key(&of) {
            let log = match Log::open(&self.data, of, super::now_ms()) {
                Ok(log) => log,
                Err(e) => {
                    tracing::warn!("factory: the steps of {of:?} can't be kept: {}", e.message);
                    return None;
                }
            };
            for step in log.last(watch::RECENT) {
                self.hub.step(step);
            }
            self.lists.insert(
                of,
                List {
                    log,
                    open: Vec::new(),
                    facts: Facts::default(),
                    facts_at: None,
                    candidate: String::new(),
                    criteria: BTreeMap::new(),
                    reviewed: BTreeSet::new(),
                    used: Instant::now(),
                },
            );
        }
        let list = self.lists.get_mut(&of)?;
        list.used = Instant::now();
        if let (Some(task), Some(record)) = (of, &self.record)
            && list.facts_at.is_none_or(|at| at.elapsed() >= FACTS)
        {
            list.facts_at = Some(Instant::now());
            if let Some(facts) = record.facts(task) {
                list.facts = facts;
            }
        }
        Some(list)
    }

    // -----------------------------------------------------------------------------------------
    // Sessions

    fn session(&mut self, id: &str) -> Option<&mut Session> {
        if !self.sessions.contains_key(id) {
            let task = self.agents.upgrade()?.task_snapshot(id)?;
            self.seated(&task);
        }
        self.sessions.get_mut(id)
    }

    /// A session began, or its member goes on with another task.
    fn seated(&mut self, task: &AgentTask) {
        let Some(who) = task.factory.as_deref().and_then(Who::of) else { return };
        let place = &task.cwd.0;
        if let Some(known) = self.sessions.get_mut(&task.id)
            && known.place == *place
        {
            (known.who, known.is_gone) = (who, false);
        } else {
            self.sit(&task.id, who, place);
        }
        let runs = matches!(task.status, AgentStatus::Starting | AgentStatus::Running | AgentStatus::NeedsInput);
        if !runs {
            // One that is over may still wait for its texts.
            let ended = self.sessions.get(&task.id).map(|s| s.ended.clone()).unwrap_or_default();
            self.stop_tools(&task.id, |index| !ended.contains(&index));
        }
    }

    /// `who` works in `place` from now on.
    fn sit(&mut self, id: &str, who: Who, place: &Path) {
        // A folder can be large and its disk slow: the steps of the others don't wait for it.
        let hidden = ask(&self.hidden, &self.said, id, &who.member, place);
        let session = Session {
            who,
            place: place.to_path_buf(),
            real: ide_core::canonical::canonicalize(place).unwrap_or_else(|_| place.to_path_buf()),
            unread: hidden.is_none().then(Instant::now),
            hidden: hidden.unwrap_or_default(),
            is_late: false,
            is_gone: false,
            said: None,
            next: None,
            tools: HashMap::new(),
            ended: HashSet::new(),
            page: None,
        };
        self.sessions.insert(id.to_owned(), session);
    }

    fn event(&mut self, event: AgentEvent) {
        match event {
            AgentEvent::Task { task } => self.seated(&task),
            AgentEvent::Removed { id } => {
                self.stop_tools(&id, |_| true);
                match self.sessions.get_mut(&id) {
                    Some(session) if session.unread.is_some() => session.is_gone = true,
                    _ => self.leave(&id),
                }
            }
            AgentEvent::Truncated { task, length } => {
                self.stop_tools(&task, |index| index >= length);
                if let Some(session) = self.sessions.get_mut(&task) {
                    // These numbers are given again.
                    session.ended.retain(|index| *index < length);
                }
            }
            AgentEvent::Entry { task, subagent: None, index, entry } => self.entry(&task, index, entry),
            AgentEvent::Append { task, subagent: None, index, from, text } => {
                let said = self.sessions.get_mut(&task).and_then(|s| s.said.as_mut());
                if let Some((_, said)) = said.filter(|(at, _)| *at == index) {
                    put_at(said, from as usize, &text);
                }
            }
            AgentEvent::ToolOutput { task, subagent: None, index, from, text } => {
                let Some(tool) = self.sessions.get_mut(&task).and_then(|s| s.tools.get_mut(&index)) else { return };
                tool.append(from as usize, &text);
            }
            _ => {}
        }
    }

    fn entry(&mut self, id: &str, index: u32, entry: AgentEntry) {
        let since_ms = self.since_ms;
        let key = Key::Tool(id.to_owned(), index);
        let mut open = self.lists.values().flat_map(|l| &l.open).flat_map(|o| &o.parts);
        let is_open = open.any(|(k, _)| *k == key);
        let Some(session) = self.session(id) else { return };
        if entry.is_withheld() && session.unread.is_none() {
            // It was sent before the files were read, and comes again with its texts.
            return;
        }
        match entry {
            AgentEntry::Agent { text, .. } => session.said = Some((index, text)),
            AgentEntry::Plan { items, .. } => {
                let now = items.iter().position(|i| i.status == "in_progress").map_or(0, |at| at + 1);
                let next = items.iter().skip(now).find(|i| i.status == "pending");
                session.next = next.map(|i| i.content.clone());
            }
            entry @ AgentEntry::Tool { .. } => {
                let AgentEntry::Tool { status, ended_ms, .. } = &entry else { return };
                let is_over = matches!(status, AgentToolStatus::Completed | AgentToolStatus::Failed);
                // One that is over may still get its diff, as long as its step is at hand.
                if (session.ended.contains(&index) && !is_open) || ended_ms.is_some_and(|at| at < since_ms) {
                    return;
                }
                // The first look says what began; while it goes on, the looks are paced.
                let is_first = !session.tools.contains_key(&index);
                let who = session.tools.remove(&index).map_or_else(|| session.who.clone(), |known| known.who);
                let mut tool = Tool { entry, cut: 0, is_new: true, who };
                tool.keep_end();
                session.tools.insert(index, tool);
                if is_over {
                    session.ended.insert(index);
                }
                if is_over || is_first {
                    self.tool(id, index);
                }
            }
            _ => {}
        }
    }

    /// Makes the step of a call as it is now.
    fn tool(&mut self, id: &str, index: u32) {
        let Some(tool) = self.sessions.get_mut(id).and_then(|s| s.tools.get_mut(&index)) else { return };
        tool.is_new = false;
        let who = tool.who.clone();
        let is_over = self.sessions.get(id).is_some_and(|s| s.ended.contains(&index));
        if !self.may_write() {
            self.done_with(id, index, is_over);
            return;
        }
        if is_over {
            self.know_secrets(id, index);
        }
        let withheld = self.sessions.get(id).and_then(|s| s.tools.get(&index)).is_some_and(|tool| {
            matches!(&tool.entry, AgentEntry::Tool { kind, .. } if matches!(kind.as_str(), "other" | ""))
                && tool.entry.is_withheld()
        });
        if withheld {
            // Only its title says what it is; it may be a tool of the board.
            let is_late = self.sessions.get(id).is_some_and(|s| s.is_late);
            self.done_with(id, index, is_over && is_late);
            return;
        }
        let facts = match who.task {
            Some(_) => self.list(who.task).map(|l| l.facts.clone()).unwrap_or_default(),
            None => Facts::default(),
        };
        let Some(session) = self.sessions.get_mut(id) else { return };
        let Some(tool) = session.tools.get(&index) else { return };
        let ground = Ground {
            place: &session.place,
            real: &session.real,
            hidden: &session.hidden,
            role: who.role,
            facts: &facts,
            page: session.page.as_deref(),
            now_ms: super::now_ms(),
        };
        let Some(mut draft) = words::of_tool(&tool.entry, &ground) else {
            self.done_with(id, index, is_over);
            return;
        };
        let reviews = who.role == Role::Reviewer && draft.step.kind == WorkStepKind::Read;
        let changed = draft.step.path.as_deref().filter(|_| reviews).and_then(|path| {
            facts.files.iter().find(|file| *file == path || file.ends_with(&format!("/{path}"))).cloned()
        });
        if let Some(file) = &changed {
            (draft.step.kind, draft.step.verb) = (WorkStepKind::Review, StepVerb::Review);
            if is_over {
                words::show_change(&mut draft, file, &ground);
            }
        }
        if draft.page.is_some() {
            session.page.clone_from(&draft.page);
        }
        if let Some(file) = changed
            && let Some(list) = self.list(who.task)
        {
            list.reviewed.insert(file);
            draft.step.of = Some(StepOf { done: list.reviewed.len() as u32, all: facts.files.len() as u32 });
        }
        let (is_unread, is_late) = self.sessions.get(id).map_or((true, true), |s| (s.unread.is_some(), s.is_late));
        if is_unread {
            // One that still runs is made again with them, however late they come.
            draft.withhold(!(is_late && is_over));
        }
        self.put(&who, Key::Tool(id.to_owned(), index), draft, Some(id));
        // One without its texts is made again when they can be shown.
        self.done_with(id, index, is_over && (!is_unread || is_late));
    }

    fn done_with(&mut self, id: &str, index: u32, is_over: bool) {
        if is_over && let Some(session) = self.sessions.get_mut(id) {
            session.tools.remove(&index);
        }
    }

    /// Reads the values to hide again when a call changed a file that has some.
    fn know_secrets(&mut self, id: &str, index: u32) {
        let Some(session) = self.sessions.get_mut(id) else { return };
        let Some(Tool { entry: AgentEntry::Tool { diffs, .. }, .. }) = session.tools.get(&index) else { return };
        if !diffs.iter().any(|d| secrets::by_name(&d.path.0.to_string_lossy())) {
            return;
        }
        if let Some(folder) = self.hidden.lock().folders.get_mut(id).filter(|f| f.hidden.is_none()) {
            folder.again = true;
            return;
        }
        // The old values may still stand in what is shown.
        session.hidden = Hidden::of_folder(&session.place).and(&session.hidden);
        if let Some(folder) = self.hidden.lock().folders.get_mut(id).filter(|f| f.place == session.place) {
            folder.hidden = Some(session.hidden.clone());
        }
    }

    fn stop_tools(&mut self, id: &str, which: impl Fn(u32) -> bool) {
        let Some(session) = self.sessions.get_mut(id) else { return };
        let stopped: Vec<u32> = session.tools.keys().copied().filter(|index| which(*index)).collect();
        for index in stopped {
            let who = self.sessions.get_mut(id).and_then(|s| s.tools.remove(&index)).map(|t| t.who);
            if let Some(who) = who {
                self.stop(who.task, &Key::Tool(id.to_owned(), index));
            }
        }
    }

    /// The call behind a part ended without a result.
    fn stop(&mut self, of: Of, key: &Key) {
        let Some(list) = self.lists.get_mut(&of) else { return };
        let Some(at) = list.open.iter().position(|o| o.parts.iter().any(|(k, _)| k == key)) else { return };
        for (_, part) in list.open[at].parts.iter_mut().filter(|(k, _)| k == key) {
            if part.step.end.is_none() {
                part.step.end = Some(StepEnd::Stopped);
                part.step.ended_ms = Some(super::now_ms().max(part.step.started_ms));
            }
            if part.withheld {
                part.withhold(false);
            }
        }
        self.write(of, at);
    }

    fn stop_all(&mut self) {
        let sessions: Vec<String> = self.sessions.keys().cloned().collect();
        for id in sessions {
            self.stop_tools(&id, |_| true);
        }
        // Nobody will wait for these files any more.
        for session in self.sessions.values_mut() {
            session.is_late = session.unread.is_some();
        }
        self.release();
        let calls: Vec<u64> = self.calls.keys().copied().collect();
        for call in calls {
            self.call_ended(call, StepEnd::Stopped, None);
        }
    }

    // -----------------------------------------------------------------------------------------
    // What the host itself does

    /// Runs `f` with what is known where `id` works; without a session, where the task's others do.
    fn on_ground<R>(&mut self, id: Option<&str>, who: &Who, f: impl FnOnce(&Ground<'_>) -> R) -> R {
        let facts = self.list(who.task).map(|l| l.facts.clone()).unwrap_or_default();
        let own = id.and_then(|id| self.sessions.get(id));
        let session = own.or_else(|| self.sessions.values().find(|s| s.who.task == who.task));
        let nowhere = PathBuf::new();
        // Everyone who works on the task may have values of their own.
        let same = self.sessions.values().filter(|s| s.who.task == who.task);
        let hidden = same.fold(Hidden::default(), |all, s| all.and(&s.hidden));
        f(&Ground {
            place: session.map_or(&nowhere, |s| &s.place),
            real: session.map_or(&nowhere, |s| &s.real),
            hidden: &hidden,
            role: who.role,
            facts: &facts,
            page: None,
            now_ms: super::now_ms(),
        })
    }

    fn called(&mut self, call: u64, session: &str, seat: &AgentTaskFactory, name: &str, args: &Value) {
        let Some(who) = Who::of(seat) else { return };
        if !self.may_write() {
            return;
        }
        let Some(mut draft) = self.on_ground(Some(session), &who, |ground| words::of_board(name, args, ground)) else {
            return;
        };
        if draft.step.kind == WorkStepKind::Criteria
            && let Some(list) = self.list(who.task)
        {
            let all = list.facts.checks.len() as u32;
            let done = list.criteria.len() as u32;
            draft.step.of = draft.step.of.or((all > 0).then_some(StepOf { done: done.min(all), all }));
        }
        self.withhold(&who, &mut draft);
        self.put(&who, Key::Call(call), draft.clone(), Some(session));
        self.calls.insert(call, Call { who, draft });
    }

    /// A step of the board gets no second look, so it stays without what can't be shown now.
    fn withhold(&self, who: &Who, draft: &mut Draft) {
        if self.is_unread(who.task) {
            draft.withhold(false);
        }
    }

    fn call_ended(&mut self, call: u64, end: StepEnd, error: Option<String>) {
        let Some(Call { who, mut draft }) = self.calls.remove(&call) else { return };
        draft.step.end = Some(end);
        draft.step.ended_ms = Some(super::now_ms().max(draft.step.started_ms));
        if let Some(error) = error {
            if self.is_unread(who.task) {
                (draft.step.hidden, draft.step.texts) = (true, StepTexts::NotKept);
            } else {
                draft.body.output = Some(self.on_ground(None, &who, |ground| MaskedText::of(&error, ground.hidden)));
            }
        }
        self.put(&who, Key::Call(call), draft, None);
    }

    fn checked(&mut self, task: u32, runs: &[checks::Run]) {
        if runs.is_empty() || !self.may_write() {
            return;
        }
        let call = self.calls.iter().filter(|(_, c)| c.who.task == Some(task));
        let call = call.filter(|(_, c)| c.draft.step.kind == WorkStepKind::Criteria).map(|(id, _)| *id).max();
        let by = runs[0].by.clone();
        let who = match call.and_then(|id| self.calls.get(&id)) {
            Some(call) => call.who.clone(),
            None => {
                let role = self.sessions.values().find(|s| s.who.member == by).map_or(Role::Tester, |s| s.who.role);
                Who { member: by, role, task: Some(task) }
            }
        };
        let Some(list) = self.list(Some(task)) else { return };
        if list.candidate != runs[0].candidate {
            list.candidate.clone_from(&runs[0].candidate);
            list.criteria.clear();
        }
        let mut states = list.criteria.clone();
        let titles = self.on_ground(None, &who, |ground| {
            runs.iter().map(|run| MaskedText::of(&run.title, ground.hidden)).collect::<Vec<_>>()
        });
        for (run, title) in runs.iter().zip(titles) {
            // A file that a run left says nothing about a criterion.
            let Some(passed) = run.passed else { continue };
            let state = if passed { StepRowState::Passed } else { StepRowState::Failed };
            for id in &run.checks {
                let message = (!passed).then(|| title.clone());
                states.insert(id.clone(), Checked { state, message, ms: Some(run.duration_ms) });
            }
        }
        let started = runs.iter().map(|r| r.at_ms - r.duration_ms).fold(f64::INFINITY, f64::min);
        let ended = runs.iter().map(|r| r.at_ms).fold(0.0, f64::max);
        let draft = call.and_then(|id| self.calls.get(&id)).map(|c| c.draft.clone());
        let is_own = draft.is_none();
        let mut draft = draft.unwrap_or_else(|| Draft::new(WorkStepKind::Criteria, StepVerb::Check));
        if is_own {
            (draft.step.started_ms, draft.step.ended_ms) = (started, Some(ended.max(started)));
            draft.step.end = Some(StepEnd::Done);
        }
        self.on_ground(None, &who, |ground| words::put_criteria(&mut draft, &states, ground));
        if let Some(list) = self.list(Some(task)) {
            list.criteria = states;
        }
        self.withhold(&who, &mut draft);
        if let Some(call) = call.and_then(|id| self.calls.get_mut(&id)) {
            call.draft = draft.clone();
        }
        self.put(&who, call.map_or(Key::Host, Key::Call), draft, None);
    }

    fn sorted(&mut self, task: u32, sheet: &CommitSheet) {
        if !self.may_write() {
            return;
        }
        let who = Who { member: "Committer".into(), role: Role::Committer, task: Some(task) };
        let mut draft = self.on_ground(None, &who, |ground| words::of_sheet(sheet, ground.hidden, ground.now_ms));
        self.withhold(&who, &mut draft);
        if let Some(list) = self.list(Some(task)) {
            // The change is another one now.
            list.facts_at = None;
            list.reviewed.clear();
        }
        self.put(&who, Key::Host, draft, None);
    }

    // -----------------------------------------------------------------------------------------
    // Lists

    /// Adds what `key` is now to the list: to the step it belongs to, or as a new one.
    fn put(&mut self, who: &Who, key: Key, draft: Draft, session: Option<&str>) {
        let session = session.and_then(|id| self.sessions.get(id));
        let session = session.or_else(|| self.sessions.values().find(|s| s.who.member == who.member));
        let known = session.filter(|s| s.unread.is_none());
        let any = session.or_else(|| self.sessions.values().find(|s| s.who.task == who.task));
        let place = any.map(|s| IpcPath(s.place.clone()));
        // Its words before this call; they are whole, because something came after them.
        let index = if let Key::Tool(_, index) = &key { *index } else { u32::MAX };
        let said = known.and_then(|s| Some((s, s.said.as_ref().filter(|(at, _)| *at < index)?)));
        let say = said.map(|(s, (_, text))| MaskedText::of(text, &s.hidden).short(SAY));
        let next = known.and_then(|s| Some(MaskedText::of(s.next.as_deref()?, &s.hidden).short(NEXT)));
        let say = say.filter(|text| !text.as_str().is_empty());

        let of = who.task;
        let Some(list) = self.list(of) else { return };
        let known = match key {
            // Each thing the host did is a step of its own.
            Key::Host => None,
            _ => list.open.iter().position(|o| o.parts.iter().any(|(k, _)| *k == key)),
        };
        let at = if let Some(at) = known {
            for (_, part) in list.open[at].parts.iter_mut().filter(|(k, _)| *k == key) {
                *part = draft.clone();
            }
            at
        } else {
            let last = list.open.last().filter(|o| o.member == who.member && o.id + 1 == list.log.next_id());
            let goes_on = last.is_some_and(|o| {
                let parts: Vec<Draft> = o.parts.iter().map(|(_, part)| part.clone()).collect();
                join::goes_on(&parts, &draft.step)
            });
            if goes_on {
                let at = list.open.len() - 1;
                list.open[at].parts.push((key, draft));
                at
            } else {
                // What is over can only be gone on with while it is the last.
                list.open.retain(|o| !o.is_over() || o.parts.iter().any(|(_, part)| part.withheld));
                list.open.push(Open {
                    id: list.log.next_id(),
                    member: who.member.clone(),
                    parts: vec![(key, draft)],
                    stored: None,
                    say: say.clone(),
                    next: next.clone(),
                    place,
                    role: who.role,
                });
                list.open.len() - 1
            }
        };
        if list.open[at].parts.len() == 1 && say.is_some() {
            // The rest of the words may have come after the call.
            list.open[at].say = say;
        }
        if list.open[at].next.is_none() {
            list.open[at].next = next;
        }
        self.write(of, at);
    }

    /// Stores and tells how the step at `at` of the open ones is now.
    fn write(&mut self, of: Of, at: usize) {
        let now_ms = super::now_ms();
        let Some(list) = self.lists.get_mut(&of) else { return };
        let Some(open) = list.open.get_mut(at) else { return };
        let parts: Vec<Draft> = open.parts.iter().map(|(_, part)| part.clone()).collect();
        let Draft { mut step, mut body, picture, .. } = join::together(&parts);
        let is_new = open.id == list.log.next_id();
        step.id = open.id;
        step.task = of;
        step.repository.clone_from(&list.facts.repository);
        step.place.clone_from(&open.place);
        step.member.clone_from(&open.member);
        step.role = open.role;
        step.say.clone_from(&open.say);
        step.next.clone_from(&open.next);
        let is_over = step.end.is_some();
        let kept = || -> IdeResult<()> {
            if body != StepBody::default() {
                store::fit(&mut body);
                if is_over || open.stored.is_none_or(|at| at.elapsed() >= STORE) {
                    list.log.put_body(step.id, &body)?;
                    open.stored = Some(Instant::now());
                }
                step.body = StepBodyState::Kept;
            }
            if let Some(picture) = picture.filter(|_| is_over) {
                step.picture = list.log.put_picture(step.id, &picture).is_ok();
            }
            store::light(&mut step);
            if is_new || is_over {
                list.log.append(&step, now_ms)?;
            }
            Ok(())
        };
        if let Err(e) = kept() {
            tracing::warn!("factory: step {} of {of:?} can't be kept: {}", step.id, e.message);
        }
        let dropped = list.log.drop_bodies(store::TASK, Some(step.id), now_ms).unwrap_or_default();
        self.written += list.log.size().min(store::BODY as u64);
        for step in dropped.iter().chain([&step]) {
            self.hub.step(step);
        }
        if step.body == StepBodyState::Kept {
            self.hub.body(of, step.id, &body);
        }
        if is_over && self.written >= WEIGH {
            self.make_room();
        }
    }

    fn make_room(&mut self) {
        self.written = 0;
        let Some(record) = &self.record else { return };
        let open: BTreeSet<u32> =
            self.lists.iter().filter(|(_, l)| l.open.iter().any(|o| !o.is_over())).filter_map(|(of, _)| *of).collect();
        let finished = record.finished();
        // Their logs are written to: whoever has one open must read it again.
        self.lists.retain(|of, _| of.is_none_or(|task| open.contains(&task) || !finished.contains(&task)));
        if let Err(e) = store::make_room(&self.data, &finished, &open, store::ALL, super::now_ms()) {
            tracing::warn!("factory: no room is made for steps: {}", e.message);
        }
    }

    /// Looks at the calls that run, and closes what is not used.
    fn look(&mut self, at: Instant) {
        if at.saturating_duration_since(self.looked) < LOOK {
            return;
        }
        self.looked = at;
        self.give_up();
        self.release();
        let gone = self.sessions.iter().filter(|(_, s)| s.is_gone && s.unread.is_none());
        for id in gone.map(|(id, _)| id.clone()).collect::<Vec<_>>() {
            self.leave(&id);
        }
        let new = self.sessions.iter().flat_map(|(id, s)| {
            s.tools.iter().filter(|(_, tool)| tool.is_new).map(move |(index, _)| (id.clone(), *index))
        });
        for (id, index) in new.collect::<Vec<_>>() {
            self.tool(&id, index);
        }
        self.lists.retain(|_, l| l.used.elapsed() < CLOSE || l.open.iter().any(|o| !o.is_over()));
    }
}

impl Tool {
    /// The output reads `text` from the UTF-16 unit `from` on.
    fn append(&mut self, from: usize, text: &str) {
        let AgentEntry::Tool { output, .. } = &mut self.entry else { return };
        let output = output.get_or_insert_default();
        if from < self.cut {
            // What it goes on from is no longer here.
            output.clear();
            self.cut = from;
        }
        put_at(output, from - self.cut, text);
        self.keep_end();
        self.is_new = true;
    }

    /// Keeps the end of the raw output only. It is cut at a line, because a secret whose beginning
    /// is missing is not known as one.
    fn keep_end(&mut self) {
        let AgentEntry::Tool { output: Some(output), .. } = &mut self.entry else { return };
        if output.len() <= words::RAW {
            return;
        }
        let (end, _) = words::end_of(output, words::RAW / 4 * 3);
        let from = output.len() - end.len();
        let from = end.find('\n').map_or(output.len(), |n| from + n + 1);
        self.cut += output[..from].encode_utf16().count();
        output.drain(..from);
    }
}

/// Replaces what stands in `text` from the UTF-16 unit `from` on.
fn put_at(text: &mut String, from: usize, new: &str) {
    let mut units = 0;
    let at = text.char_indices().find(|(_, c)| {
        let is_here = units >= from;
        units += c.len_utf16();
        is_here
    });
    if let Some((at, _)) = at {
        text.truncate(at);
    }
    text.push_str(new);
}

// ---------------------------------------------------------------------------------------------
// The window's calls

async fn team(factory: &Factory) -> IdeResult<Team> {
    factory
        .read(|s| Team {
            members: s
                .members
                .iter()
                .filter(|m| !matches!(m.role, Role::Lead | Role::Committer))
                .map(|m| (m.name.clone(), m.task))
                .collect(),
            finished: s.tasks.values().filter(|t| t.card.state == TaskState::Done).map(|t| t.card.id).collect(),
        })
        .await
}

async fn is_known(factory: &Factory, task: Of) -> IdeResult<()> {
    let Some(task) = task else { return Ok(()) };
    match factory.read(|s| s.tasks.contains_key(&task)).await? {
        true => Ok(()),
        false => Err(IdeError::not_found(format!("There is no task #{task}."))),
    }
}

impl Running {
    /// Up to `limit` steps before `before`, oldest first.
    pub(crate) async fn step_page(&self, task: Of, before: Option<u32>, limit: u32) -> IdeResult<StepPage> {
        is_known(&self.factory, task).await?;
        let data = self.steps.data.clone();
        super::blocking(move || store::page(&data, task, before, limit.min(PAGE) as usize)).await
    }

    pub(crate) async fn step_body(&self, task: Of, step: u32) -> IdeResult<StepBody> {
        is_known(&self.factory, task).await?;
        if let Some(body) = self.steps.hub.body_of(task, step) {
            return Ok(body);
        }
        let data = self.steps.data.clone();
        super::blocking(move || store::body(&data, task, step)).await
    }

    pub(crate) async fn step_picture(&self, task: Of, step: u32) -> IdeResult<Option<StepPicture>> {
        is_known(&self.factory, task).await?;
        let data = self.steps.data.clone();
        super::blocking(move || store::picture(&data, task, step)).await
    }

    /// Tells `on_event` of the steps until `cancel`. Ends without an error when the factory stops:
    /// then whoever follows asks again.
    pub(crate) async fn follow(
        self: Arc<Self>,
        target: FollowTarget,
        cancel: CancellationToken,
        on_event: Channel<FollowEvent>,
    ) -> IdeResult<()> {
        if let FollowTarget::Task { task } = target {
            is_known(&self.factory, Some(task)).await?;
        }
        let (hub, data) = (self.steps.hub.clone(), self.steps.data.clone());
        let factory = self.factory.clone();
        // Following keeps no factory open.
        let running = Arc::downgrade(&self);
        drop(self);
        let is_over = move || running.upgrade().is_none_or(|r| r.is_stopped());
        follow(
            hub,
            data,
            target,
            cancel,
            is_over,
            || team(&factory),
            |event| {
                let _ = on_event.send(event);
            },
        )
        .await
    }
}

async fn follow<T: Future<Output = IdeResult<Team>>>(
    hub: Arc<Hub>,
    data: PathBuf,
    target: FollowTarget,
    cancel: CancellationToken,
    is_over: impl Fn() -> bool,
    team: impl Fn() -> T,
    tell: impl Fn(FollowEvent),
) -> IdeResult<()> {
    let mut ticks = hub.ticks();
    let mut read_at: Option<Instant> = None;
    let mut follower = Follower::new(target, hub.at());
    let mut begins = true;
    loop {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        if is_over() {
            return Ok(());
        }
        ticks.borrow_and_update();
        if !hub.is_own() && read_at.is_none_or(|at| at.elapsed() >= READ) {
            read_at = Some(Instant::now());
            let (hub, data) = (hub.clone(), data.clone());
            super::blocking(move || hub.read(&data, target)).await?;
        }
        if begins {
            let (hub, data) = (hub.clone(), data.clone());
            let (back, first) = super::blocking(move || {
                let first = follower.begin(&hub, &data)?;
                Ok((follower, first))
            })
            .await?;
            follower = back;
            first.into_iter().for_each(&tell);
            begins = false;
        }
        let team = if target == FollowTarget::Everyone { team().await? } else { Team::default() };
        let due = follower.due(&hub, &team, Instant::now());
        due.events.into_iter().for_each(&tell);
        if due.gap {
            begins = true;
            continue;
        }
        // The factory may stop without a word.
        let wait = due.wait.unwrap_or(READ).min(READ);
        if due.wait.is_some() {
            // Only its pace holds it back: what comes meanwhile is told with it.
            tokio::select! {
                () = cancel.cancelled() => {}
                () = tokio::time::sleep(wait) => {}
            }
        } else {
            tokio::select! {
                () = cancel.cancelled() => {}
                () = tokio::time::sleep(wait) => {}
                _ = ticks.changed() => {}
            }
        }
    }
}
