//! Who follows the steps, and how often they hear of them. There is no queue: a follower looks at
//! how the steps are now, so a slow one misses what was in between and never falls behind.

use super::model::{FollowEvent, FollowTarget, StepBody, StepPage, WorkStep};
use super::store::{self, Of};
use ide_core::IdeResult;
use parking_lot::Mutex;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::watch;

/// The steps a follower begins with.
pub(super) const FIRST: usize = 200;
/// The newest steps of each list that are kept here. Whoever missed more reads the list again.
pub(super) const RECENT: usize = 50;
/// A body and a step are sent at most four times a second.
const PACE: Duration = Duration::from_millis(250);
/// Everyone's newest steps: once a second.
const PACE_NOW: Duration = Duration::from_secs(1);
/// Bytes of bodies in a second for one follower.
const BYTES: f64 = 64.0 * 1024.0;

/// The newest steps of the factory, in memory.
pub(super) struct Hub {
    now: Mutex<Now>,
    tick: watch::Sender<u64>,
    /// This process runs the agents and tells of the steps itself. Else they are read from the disk.
    own: AtomicBool,
}

#[derive(Default)]
struct Now {
    /// Counts the changes.
    at: u64,
    lists: BTreeMap<Of, Recent>,
}

#[derive(Default)]
struct Recent {
    steps: BTreeMap<u32, (u64, WorkStep)>,
    /// The body of the newest step that has one, as it is now.
    body: Option<(u32, u64, StepBody)>,
    /// The last change of a step that is no longer here.
    lost: u64,
    /// The log as it was read last, by a process that only reads.
    stamp: Option<(u64, SystemTime)>,
}

impl Hub {
    pub fn new() -> Self {
        Self { now: Mutex::default(), tick: watch::Sender::new(0), own: AtomicBool::new(false) }
    }

    pub fn is_own(&self) -> bool {
        self.own.load(Ordering::Acquire)
    }

    pub fn set_own(&self) {
        self.own.store(true, Ordering::Release);
    }

    pub fn ticks(&self) -> watch::Receiver<u64> {
        self.tick.subscribe()
    }

    /// How the steps are at this moment, for [`Follower::new`].
    pub fn at(&self) -> u64 {
        self.now.lock().at
    }

    pub fn step(&self, step: &WorkStep) {
        let at = {
            let mut now = self.now.lock();
            let at = now.at + 1;
            let list = now.lists.entry(step.task).or_default();
            if list.steps.get(&step.id).is_some_and(|(_, known)| known == step) {
                return;
            }
            list.steps.insert(step.id, (at, step.clone()));
            while list.steps.len() > RECENT {
                if let Some((_, (gone, _))) = list.steps.pop_first() {
                    list.lost = list.lost.max(gone);
                }
            }
            now.at = at;
            at
        };
        self.tick.send_replace(at);
    }

    pub fn body(&self, of: Of, id: u32, body: &StepBody) {
        let at = {
            let mut now = self.now.lock();
            let at = now.at + 1;
            let list = now.lists.entry(of).or_default();
            match &list.body {
                Some((known, _, _)) if *known > id => return,
                Some((known, _, old)) if *known == id && old == body => return,
                _ => list.body = Some((id, at, body.clone())),
            }
            now.at = at;
            at
        };
        self.tick.send_replace(at);
    }

    /// The body of a step that is in memory; that of a running one is newer than on the disk.
    pub fn body_of(&self, of: Of, id: u32) -> Option<StepBody> {
        let now = self.now.lock();
        now.lists.get(&of)?.body.as_ref().filter(|(known, ..)| *known == id).map(|(_, _, body)| body.clone())
    }

    /// Nobody works on this list any more.
    pub fn forget(&self, of: Of) {
        self.now.lock().lists.remove(&of);
    }

    /// Reads what another process wrote. Only logs that changed are read.
    pub fn read(&self, data: &Path, target: FollowTarget) -> IdeResult<()> {
        let lists = match target {
            FollowTarget::Everyone => store::lists(data),
            FollowTarget::Lead => vec![None],
            FollowTarget::Task { task } => vec![Some(task)],
        };
        for of in lists {
            let stamp = store::stamp(data, of);
            let newest = {
                let mut now = self.now.lock();
                let list = now.lists.entry(of).or_default();
                let is_same = stamp.is_some() && list.stamp == stamp;
                list.stamp = stamp;
                // The body of a running step grows without a line in the log.
                let running = list.steps.last_key_value().filter(|(_, (_, s))| s.end.is_none()).map(|(id, _)| *id);
                if is_same { Some(running) } else { None }
            };
            let newest = match newest {
                Some(running) => running,
                None => {
                    let steps = store::read(data, of)?;
                    for step in steps.iter().skip(steps.len().saturating_sub(RECENT)) {
                        self.step(step);
                    }
                    steps.last().map(|s| s.id)
                }
            };
            if target != FollowTarget::Everyone
                && let Some(id) = newest
                && let Ok(body) = store::body(data, of, id)
            {
                self.body(of, id, &body);
            }
        }
        Ok(())
    }
}

/// Who works on what, as the record has it.
#[derive(Clone, Debug, Default)]
pub(super) struct Team {
    /// Members other than the Lead and the Committer, with their tasks.
    pub members: BTreeMap<String, Of>,
    pub finished: BTreeSet<u32>,
}

impl Team {
    /// Whether the step tells what its member does now.
    fn is_at_work(&self, step: &WorkStep) -> bool {
        step.task.is_none_or(|task| !self.finished.contains(&task))
            && self.members.get(&step.member).is_none_or(|at| *at == step.task)
    }
}

/// What one follower has heard.
pub(super) struct Follower {
    target: FollowTarget,
    /// Everything up to this change is known to it.
    heard: u64,
    steps: HashMap<u32, (u64, Instant)>,
    /// The body it has: of which step, as of which change.
    body: Option<(u32, u64)>,
    body_from: Option<Instant>,
    now: Option<(Instant, Vec<WorkStep>)>,
}

/// What a follower hears now.
#[derive(Default)]
pub(super) struct Due {
    pub events: Vec<FollowEvent>,
    /// It missed too much: it gets the list anew, with [`Follower::begin`].
    pub gap: bool,
    /// There is more, but not before this time has passed.
    pub wait: Option<Duration>,
}

impl Follower {
    /// Take `at` from [`Hub::at`] before the page is read, so that nothing is lost between them.
    pub fn new(target: FollowTarget, at: u64) -> Self {
        Self { target, heard: at, steps: HashMap::new(), body: None, body_from: None, now: None }
    }

    fn list(&self) -> Option<Of> {
        match self.target {
            FollowTarget::Everyone => None,
            FollowTarget::Lead => Some(None),
            FollowTarget::Task { task } => Some(Some(task)),
        }
    }

    /// The whole list, at the start and after a gap.
    pub fn begin(&mut self, hub: &Hub, data: &Path) -> IdeResult<Option<FollowEvent>> {
        let Some(of) = self.list() else { return Ok(None) };
        self.heard = hub.at();
        self.steps.clear();
        self.body = None;
        let page: StepPage = store::page(data, of, None, FIRST)?;
        let newest = page.steps.last().map(|s| s.id);
        let body = newest.and_then(|id| hub.body_of(of, id).or_else(|| store::body(data, of, id).ok()));
        if let Some(id) = newest.filter(|_| body.is_some()) {
            self.body = Some((id, self.heard));
        }
        Ok(Some(FollowEvent::Steps { page, body }))
    }

    pub fn due(&mut self, hub: &Hub, team: &Team, at: Instant) -> Due {
        let mut due = Due::default();
        let now = hub.now.lock();
        let Some(of) = self.list() else {
            self.due_now(&now, team, at, &mut due);
            return due;
        };
        let Some(list) = now.lists.get(&of) else { return due };
        if list.lost > self.heard {
            due.gap = true;
            return due;
        }
        let later = |due: &mut Due, wait: Duration| due.wait = Some(due.wait.map_or(wait, |w| w.min(wait)));
        let mut is_all = true;
        for (id, (changed, step)) in &list.steps {
            let known = self.steps.get(id);
            if *changed <= known.map_or(self.heard, |(c, _)| *c).max(self.heard) {
                continue;
            }
            let since = known.map(|(_, sent)| at.saturating_duration_since(*sent));
            if let Some(since) = since.filter(|s| *s < PACE) {
                later(&mut due, PACE - since);
                is_all = false;
                continue;
            }
            self.steps.insert(*id, (*changed, at));
            due.events.push(FollowEvent::Step { step: step.clone() });
        }
        if let Some((id, changed, body)) = &list.body
            && self.body.is_none_or(|(known, c)| *id > known || (*id == known && *changed > c))
            && (*changed > self.heard || self.body.is_some_and(|(known, _)| known == *id))
        {
            match self.body_from.filter(|from| *from > at) {
                Some(from) => {
                    later(&mut due, from - at);
                    is_all = false;
                }
                None => {
                    self.body = Some((*id, *changed));
                    let bytes = serde_json::to_vec(body).map_or(0, |json| json.len());
                    self.body_from = Some(at + PACE.max(Duration::from_secs_f64(bytes as f64 / BYTES)));
                    due.events.push(FollowEvent::Body { task: of, step: *id, body: body.clone() });
                }
            }
        }
        if is_all {
            self.heard = now.at;
            // Their times still count for the pace.
            self.steps.retain(|_, (_, sent)| at.saturating_duration_since(*sent) < PACE);
        }
        due
    }

    fn due_now(&mut self, now: &Now, team: &Team, at: Instant, due: &mut Due) {
        if let Some((sent, _)) = &self.now {
            let since = at.saturating_duration_since(*sent);
            if since < PACE_NOW {
                due.wait = Some(PACE_NOW - since);
                return;
            }
        }
        let mut newest: BTreeMap<&str, &WorkStep> = BTreeMap::new();
        for (_, step) in now.lists.values().flat_map(|l| l.steps.values()).filter(|(_, s)| team.is_at_work(s)) {
            let known = newest.entry(step.member.as_str()).or_insert(step);
            if (step.started_ms, step.id) > (known.started_ms, known.id) {
                *known = step;
            }
        }
        let steps: Vec<WorkStep> = newest.into_values().cloned().collect();
        if self.now.as_ref().is_none_or(|(_, known)| *known != steps) {
            self.now = Some((at, steps.clone()));
            due.events.push(FollowEvent::Now { steps });
        }
    }
}
