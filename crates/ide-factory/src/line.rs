//! The line in front of the limits. Whatever the host is about to start for a task joins it and
//! goes when [`crate::limits::room`] has room, first come first served: nobody overtakes the one
//! in front, or a large start would wait for ever. It holds nothing that runs. A start of the
//! person ([`Line::join_yours`]) stands before those of the agents, and [`Line::start_now`] lets a
//! single one past the limits.
//!
//! Builders and Testers are counted over all factories of this machine, by the host: it is asked
//! for a place when nothing else holds the start ([`Line::admit`]).
//!
//! What was let in counts as [`Coming`] until a look at the machine that began afterwards has seen
//! it, so that several starts at once don't all find the same free room.

use crate::limits::{self, Coming};
use crate::model::*;
use crate::state::State;
use std::collections::BTreeSet;

/// A start needs this long before a look shows what it really takes.
const SETTLES_MS: f64 = 30_000.0;
/// The place of a start that is asked for again and again is kept this long after the last time.
const KEPT_MS: f64 = 180_000.0;

#[derive(Clone, Debug, PartialEq)]
pub struct Start {
    pub kind: StartKind,
    pub task: Option<u32>,
    pub member: Option<String>,
    /// The command, where it is one.
    pub what: Option<String>,
}

/// What only a start of the person has.
#[derive(Clone, Debug, PartialEq)]
pub struct Yours {
    /// The name of its configuration.
    pub config: String,
    /// The project's folder, or a task as `#52`.
    pub place: String,
}

/// What became of the wish to start one now.
#[derive(Clone, Debug, PartialEq)]
pub enum StartNow {
    /// It goes with the next [`Line::admit`], or did a moment ago.
    Goes,
    /// Money or an open decision holds it, and this is why; room on the machine would not help.
    Held(String),
    /// It is not in line.
    Unknown,
}

#[derive(Clone, Debug)]
struct Waiting {
    id: u64,
    start: Start,
    yours: Option<Yours>,
    /// The person let it past the limits of the machine.
    past: bool,
    since_ms: f64,
    asked_ms: f64,
    /// Whoever wants it waits for the answer. Without, its place is kept and nobody waits for it.
    attended: bool,
    /// Its member was told that there is room.
    called: bool,
    why: (HoldReason, String),
    state: WaitingStartState,
}

#[derive(Clone, Debug)]
struct Going {
    id: u64,
    start: Start,
    at_ms: f64,
    /// Looks that had begun when it was let in.
    look: u64,
    /// It has ended or the host doesn't hear when it does: it only counts until it was seen.
    loose: bool,
}

#[derive(Debug, Default)]
pub struct Line {
    waiting: Vec<Waiting>,
    going: Vec<Going>,
    last: u64,
    looks: u64,
    /// The last look that has ended; nothing goes before the first.
    seen: u64,
}

/// Why a member's session waits while the machine has as many of its role at work as it may.
pub fn all_at_work(role: Role, used: u32, most: u32) -> (HoldReason, String) {
    let name = if role == Role::Tester { "Tester" } else { "Builder" };
    (HoldReason::Capacity, format!("Waits for a {name}: {used} of {most} on this machine are at work."))
}

impl Line {
    /// Takes a place at the end. The same start that still has one keeps it.
    pub fn join(&mut self, start: Start, now_ms: f64) -> u64 {
        if let Some(known) = self.waiting.iter_mut().find(|w| !w.attended && w.start == start) {
            (known.attended, known.asked_ms) = (true, now_ms);
            return known.id;
        }
        self.place(self.waiting.len(), start, None, now_ms)
    }

    /// Takes a place for a start of the person: behind their earlier ones, before everyone else's.
    pub fn join_yours(&mut self, start: Start, yours: Yours, now_ms: f64) -> u64 {
        let at = self.waiting.iter().position(|w| w.yours.is_none()).unwrap_or(self.waiting.len());
        self.place(at, start, Some(yours), now_ms)
    }

    fn place(&mut self, at: usize, start: Start, yours: Option<Yours>, now_ms: f64) -> u64 {
        self.last += 1;
        let waiting = Waiting {
            id: self.last,
            start,
            yours,
            past: false,
            since_ms: now_ms,
            asked_ms: now_ms,
            attended: true,
            called: false,
            why: (HoldReason::Capacity, "What is in use is being looked at.".to_owned()),
            state: WaitingStartState::Looking,
        };
        self.waiting.insert(at, waiting);
        self.last
    }

    /// Lets this one past the limits of the machine, once. Whoever stands before or behind it waits
    /// on.
    pub fn start_now(&mut self, id: u64) -> StartNow {
        if self.went(id) {
            return StartNow::Goes;
        }
        let Some(w) = self.waiting.iter_mut().find(|w| w.id == id) else { return StartNow::Unknown };
        if matches!(w.why.0, HoldReason::Spend | HoldReason::Decision) {
            return StartNow::Held(w.why.1.clone());
        }
        w.past = true;
        StartNow::Goes
    }

    /// Lets in whom the limits have room for, in order; whether anybody went. `place` is asked last,
    /// for a start that nothing else holds, and with `true` for one the person let past the limits:
    /// it takes the place on this machine, or says why there is none.
    pub fn admit(
        &mut self,
        state: &State,
        now_ms: f64,
        mut place: impl FnMut(&Start, bool) -> Option<(HoldReason, String)>,
    ) -> bool {
        let mut full: Option<(HoldReason, String)> = None;
        let mut went = false;
        for mut w in std::mem::take(&mut self.waiting) {
            let session = w.start.kind == StartKind::Session;
            let cost = if session { limits::costs_too_much(state, w.start.task) } else { None };
            // Before the first look nobody knows that there is no room, so the person is not kept.
            let unlooked = self.seen == 0;
            let looking = unlooked && !w.past && w.yours.is_none();
            let why = if looking {
                Some(w.why.clone())
            } else if cost.is_some() {
                // Money is short for this one; whoever has some kept goes on.
                cost
            } else if unlooked || w.past {
                None
            } else {
                full.clone().or_else(|| limits::room(state, session, self.coming(now_ms)))
            };
            match why {
                Some(why) => {
                    // The place of one that nobody waits for is kept, and it keeps nobody waiting.
                    if w.attended && !matches!(why.0, HoldReason::Spend | HoldReason::Decision) {
                        full.get_or_insert_with(|| why.clone());
                    }
                    if !looking {
                        w.state = limits::kind_of_wait(state, &why);
                    }
                    w.why = why;
                    self.waiting.push(w);
                }
                None if !w.attended => self.waiting.push(w),
                None => {
                    // Whoever stands behind it may be what ends the work it waits for, so it keeps
                    // nobody waiting.
                    if let Some(why) = place(&w.start, w.past) {
                        (w.why, w.state) = (why, WaitingStartState::Held);
                        self.waiting.push(w);
                        continue;
                    }
                    let loose = matches!(w.start.kind, StartKind::Build | StartKind::Server);
                    self.going.push(Going { id: w.id, start: w.start, at_ms: now_ms, look: self.looks, loose });
                    went = true;
                }
            }
        }
        went
    }

    fn coming(&self, now_ms: f64) -> Coming {
        let fresh = self.going.iter().filter(|g| self.unseen(g, now_ms));
        fresh.fold(Coming::default(), |all, g| Coming {
            starts: all.starts + 1,
            workers: all.workers + u32::from(g.start.kind == StartKind::Session),
        })
    }

    fn unseen(&self, g: &Going, now_ms: f64) -> bool {
        g.look >= self.seen || now_ms - g.at_ms < SETTLES_MS
    }

    pub fn went(&self, id: u64) -> bool {
        self.going.iter().any(|g| g.id == id)
    }

    /// Why this one still waits.
    pub fn why(&self, id: u64) -> Option<(HoldReason, String)> {
        self.waiting.iter().find(|w| w.id == id).map(|w| w.why.clone())
    }

    /// How many stand before it.
    pub fn before(&self, id: u64) -> usize {
        self.waiting.iter().position(|w| w.id == id).unwrap_or_default()
    }

    /// The same start was let in a moment ago: the agent asks twice for one call.
    pub fn just_went(&self, start: &Start, now_ms: f64) -> bool {
        self.going.iter().any(|g| g.start == *start && now_ms - g.at_ms < SETTLES_MS)
    }

    /// Whoever asked for it stops waiting; its place is kept for a while.
    pub fn step_aside(&mut self, id: u64, now_ms: f64) {
        if let Some(w) = self.waiting.iter_mut().find(|w| w.id == id) {
            (w.attended, w.called, w.asked_ms) = (false, false, now_ms);
        }
    }

    /// It ended, or nobody wants it any more. A session goes on after its start is over, so that
    /// one counts until it was seen.
    pub fn leave(&mut self, id: u64) {
        self.waiting.retain(|w| w.id != id);
        self.going.retain(|g| g.id != id || g.start.kind == StartKind::Session);
        if let Some(g) = self.going.iter_mut().find(|g| g.id == id) {
            g.loose = true;
        }
    }

    /// A look at the machine begins; its number is given back to [`Self::looked`].
    pub fn look(&mut self) -> u64 {
        self.looks += 1;
        self.looks
    }

    pub fn looked(&mut self, look: u64) {
        self.seen = self.seen.max(look);
    }

    /// Forgets what was seen by now, and places nobody came back for. A member whose turn has
    /// ended (`idle`) is called instead ([`Self::to_call`]).
    pub fn tidy(&mut self, idle: &BTreeSet<String>, now_ms: f64) {
        let going = std::mem::take(&mut self.going);
        self.going = going.into_iter().filter(|g| !g.loose || self.unseen(g, now_ms)).collect();
        self.waiting.retain(|w| {
            let waits = !w.called && w.start.member.as_ref().is_some_and(|m| idle.contains(m));
            w.attended || waits || now_ms - w.asked_ms < KEPT_MS
        });
    }

    /// Members whose turn ended while their start had to wait, and that have room for it now.
    pub fn to_call(&mut self, state: &State, idle: &BTreeSet<String>, now_ms: f64) -> Vec<String> {
        let room = self.seen > 0
            && !self.waiting.iter().any(|w| w.attended)
            && limits::room(state, false, self.coming(now_ms)).is_none();
        // One at a time: the next look says whether there is room for another.
        let next = self
            .waiting
            .iter_mut()
            .find(|w| (room || w.past) && !w.called && w.start.member.as_ref().is_some_and(|m| idle.contains(m)));
        next.map(|w| {
            (w.called, w.asked_ms) = (true, now_ms);
            w.start.member.clone().unwrap_or_default()
        })
        .into_iter()
        .collect()
    }

    pub fn is_waiting(&self) -> bool {
        !self.waiting.is_empty()
    }

    /// The next session of this task stands in line.
    pub fn has_session_of(&self, task: u32) -> bool {
        self.waiting.iter().any(|w| w.start.kind == StartKind::Session && w.start.task == Some(task))
    }

    /// A check that runs now: its task, and whether it is a play test. Only those have no command.
    pub fn proving(&self) -> Option<(u32, bool)> {
        let checks = self.going.iter().filter(|g| g.start.kind == StartKind::Check && !g.loose);
        checks.filter_map(|g| Some((g.start.task?, g.start.what.is_none()))).next()
    }

    /// Nothing that was let in still runs or is on its way.
    pub fn is_quiet(&self) -> bool {
        self.going.is_empty()
    }

    /// The members that wait, for whom silence is no failure.
    pub fn members(&self) -> BTreeSet<String> {
        self.waiting.iter().filter_map(|w| w.start.member.clone()).collect()
    }

    /// The line as everyone sees it.
    pub fn shown(&self) -> Vec<WaitingStart> {
        self.waiting
            .iter()
            .map(|w| WaitingStart {
                kind: w.start.kind,
                task: w.start.task,
                member: w.start.member.clone(),
                what: w.start.what.clone(),
                reason: w.why.0,
                text: w.why.1.clone(),
                since_ms: w.since_ms,
                id: Some(w.id.to_string()),
                yours: w.yours.is_some(),
                config: w.yours.as_ref().map(|y| y.config.clone()),
                place: w.yours.as_ref().map(|y| y.place.clone()),
                state: w.state,
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::limits::Resource;
    use crate::limits::fixture::{T0, state};

    impl Line {
        /// With a place on the machine for everybody.
        fn let_in(&mut self, state: &State, now_ms: f64) -> bool {
            self.admit(state, now_ms, |_, _| None)
        }
    }

    /// Later than a start needs to be seen.
    const LATER: f64 = SETTLES_MS + 1.0;

    fn start(kind: StartKind, task: u32) -> Start {
        Start { kind, task: Some(task), member: Some(format!("Builder-{task}")), what: None }
    }

    fn line() -> Line {
        let mut line = Line::default();
        let look = line.look();
        line.looked(look);
        line
    }

    fn tasks(line: &Line) -> Vec<u32> {
        line.shown().iter().filter_map(|w| w.task).collect()
    }

    #[test]
    fn nothing_goes_before_the_first_look() {
        let s = state();
        let mut line = Line::default();
        let id = line.join(start(StartKind::Check, 1), T0);
        assert!(!line.let_in(&s, T0));
        assert_eq!(line.shown()[0].text, "What is in use is being looked at.");
        let look = line.look();
        line.looked(look);
        assert!(line.let_in(&s, T0) && line.went(id));
    }

    #[test]
    fn a_start_in_line_says_whether_it_is_held_or_the_use_is_not_known() {
        use WaitingStartState::{Held, Looking, Unmeasured};
        let mut s = state();
        let mut line = Line::default();
        line.join(start(StartKind::Check, 1), T0);
        line.join(start(StartKind::Check, 2), T0);
        let states = |line: &Line| line.shown().iter().map(|w| w.state).collect::<Vec<_>>();
        assert!(!line.let_in(&s, T0));
        assert_eq!(states(&line), [Looking, Looking]);
        let look = line.look();
        line.looked(look);
        s.ledger.unmeasured = vec![Resource::Memory];
        assert!(!line.let_in(&s, T0));
        assert_eq!(states(&line), [Unmeasured, Unmeasured]);
        s.ledger.unmeasured.clear();
        s.usage.memory_gb.used = 16.0;
        assert!(!line.let_in(&s, T0));
        assert_eq!(states(&line), [Held, Held]);
    }

    #[test]
    fn a_check_is_proving_from_its_start_to_its_end() {
        let s = state();
        let mut line = line();
        line.join(start(StartKind::Build, 7), T0);
        let play = line.join(start(StartKind::Check, 1), T0);
        assert_eq!(line.proving(), None, "it waits");
        assert!(line.let_in(&s, T0));
        assert_eq!(line.proving(), Some((1, true)));
        line.leave(play);
        assert_eq!(line.proving(), None, "it has ended");
        let suite = Start { what: Some("npm test".into()), ..start(StartKind::Check, 2) };
        line.join(suite, T0);
        assert!(line.let_in(&s, T0));
        assert_eq!(line.proving(), Some((2, false)));
    }

    #[test]
    fn at_a_limit_everything_waits_and_goes_in_order() {
        let mut s = state();
        s.usage.memory_gb.used = 16.0;
        let mut line = line();
        let ids: Vec<u64> = [StartKind::Session, StartKind::Check, StartKind::Landing]
            .into_iter()
            .zip(1..)
            .map(|(kind, task)| line.join(start(kind, task), T0))
            .collect();
        assert!(!line.let_in(&s, T0));
        assert_eq!(tasks(&line), [1, 2, 3]);
        assert!(line.shown().iter().all(|w| w.reason == HoldReason::Memory && w.text.contains("16 of 16 GB")));
        assert_eq!((line.before(ids[2]), line.why(ids[2]).unwrap().0), (2, HoldReason::Memory));

        s.usage.memory_gb.used = 4.0;
        s.usage.memory_gb.reserved = 4.0;
        assert!(line.let_in(&s, T0));
        assert!(ids.iter().all(|id| line.went(*id)) && !line.is_waiting());
    }

    #[test]
    fn nobody_overtakes_the_first() {
        let mut s = state();
        // A session needs 4 GB, a run needs only that the limit is not reached.
        s.ledger.worker_memory_gb.insert("Builder-9".into(), 4.0);
        s.usage.memory_gb.used = 13.0;
        s.usage.memory_gb.reserved = 13.0;
        let mut line = line();
        line.join(start(StartKind::Session, 1), T0);
        let check = line.join(start(StartKind::Check, 2), T0);
        assert!(!line.let_in(&s, T0));
        assert_eq!(tasks(&line), [1, 2]);
        // On its own the run has room.
        let first = line.waiting[0].id;
        line.leave(first);
        assert!(line.let_in(&s, T0) && line.went(check));
    }

    #[test]
    fn what_was_just_let_in_counts_until_a_look_has_seen_it() {
        let mut s = state();
        s.limits.cpu_cores = Some(1);
        let mut line = line();
        let one = line.join(start(StartKind::Check, 1), T0);
        let two = line.join(start(StartKind::Check, 2), T0);
        line.let_in(&s, T0);
        assert!(line.went(one) && !line.went(two), "the only core was just given out");
        // A look right after it says nothing yet.
        let look = line.look();
        line.looked(look);
        assert!(!line.let_in(&s, T0 + 1.0));
        assert!(line.let_in(&s, T0 + LATER) && line.went(two));
    }

    #[test]
    fn an_end_makes_room() {
        let mut s = state();
        s.limits.cpu_cores = Some(1);
        let mut line = line();
        let one = line.join(start(StartKind::Check, 1), T0);
        let two = line.join(start(StartKind::Check, 2), T0);
        line.let_in(&s, T0);
        line.leave(one);
        assert!(line.let_in(&s, T0) && line.went(two));
        line.leave(two);
        assert!(line.is_quiet());
        // A session runs on when its start is over.
        let three = line.join(start(StartKind::Session, 3), T0);
        line.let_in(&s, T0);
        line.leave(three);
        assert!(!line.is_quiet());
        let look = line.look();
        line.looked(look);
        line.tidy(&BTreeSet::new(), T0 + LATER);
        assert!(line.is_quiet());
    }

    #[test]
    fn a_limit_on_money_holds_only_new_sessions_without_some_kept() {
        let mut s = state();
        s.usage.spend_usd.reserved = 60.0;
        s.ledger.reservations.insert(2, limits::Reservation { usd: Some(5.0), disk_gb: None, at_ms: T0 });
        let mut line = line();
        let [one, two, three] = [(StartKind::Session, 1), (StartKind::Session, 2), (StartKind::Check, 1)]
            .map(|(kind, task)| line.join(start(kind, task), T0));
        assert!(line.let_in(&s, T0));
        assert!(!line.went(one) && line.went(two) && line.went(three));
        assert_eq!(line.why(one).unwrap().0, HoldReason::Spend);
    }

    /// A start of the person in the project's own folder.
    fn yours(line: &mut Line, config: &str) -> u64 {
        let start = Start { kind: StartKind::Server, task: None, member: None, what: None };
        line.join_yours(start, Yours { config: config.into(), place: "orders".into() }, T0)
    }

    fn ids(line: &Line) -> Vec<u64> {
        line.waiting.iter().map(|w| w.id).collect()
    }

    #[test]
    fn the_persons_start_stands_before_the_agents_and_behind_their_own() {
        let mut s = state();
        s.usage.memory_gb.used = 16.0;
        let mut line = line();
        let agents = [1, 2, 3].map(|task| line.join(start(StartKind::Check, task), T0));
        assert!(!line.let_in(&s, T0));
        let api = yours(&mut line, "Orders API");
        let web = yours(&mut line, "Shop Web");
        assert!(!line.let_in(&s, T0));
        assert_eq!(ids(&line), [api, web, agents[0], agents[1], agents[2]]);
        assert_eq!((line.before(api), line.before(web), line.before(agents[0])), (0, 1, 2));
        let shown = line.shown();
        assert_eq!((shown[0].id.clone(), shown[0].yours), (Some(api.to_string()), true));
        assert_eq!((shown[0].config.as_deref(), shown[0].place.as_deref()), (Some("Orders API"), Some("orders")));
        assert_eq!((shown[2].yours, shown[2].config.as_deref(), shown[2].place.as_deref()), (false, None, None));

        // With room for two, the two of the person go.
        s.usage.memory_gb.used = 4.0;
        s.limits.cpu_cores = Some(2);
        assert!(line.let_in(&s, T0) && line.went(api) && line.went(web));
        assert_eq!(ids(&line), agents);
        // One that is not wanted any more is gone.
        s.usage.memory_gb.used = 16.0;
        let again = yours(&mut line, "Orders API");
        line.leave(again);
        assert_eq!(ids(&line), agents);
    }

    #[test]
    fn the_persons_start_is_not_kept_before_the_first_look() {
        let mut line = Line::default();
        let check = line.join(start(StartKind::Check, 1), T0);
        let api = yours(&mut line, "Orders API");
        assert!(line.let_in(&state(), T0));
        assert!(line.went(api) && !line.went(check));
    }

    #[test]
    fn one_goes_past_the_limit_once_and_nobody_with_it() {
        let mut s = state();
        s.usage.memory_gb.used = 16.0;
        let mut line = line();
        let check = line.join(start(StartKind::Check, 1), T0);
        let api = yours(&mut line, "Orders API");
        let web = yours(&mut line, "Shop Web");
        line.let_in(&s, T0);
        assert_eq!(line.start_now(99), StartNow::Unknown);
        assert_eq!([line.start_now(web), line.start_now(web)], [StartNow::Goes, StartNow::Goes]);
        assert!(line.let_in(&s, T0) && line.went(web));
        assert_eq!(ids(&line), [api, check]);
        // It has gone: asking again changes nothing for the others.
        assert_eq!(line.start_now(web), StartNow::Goes);
        assert!(!line.let_in(&s, T0));
        assert_eq!(ids(&line), [api, check]);
        // It has ended, and the next one of the same configuration waits like any other.
        line.leave(web);
        assert_eq!(line.start_now(web), StartNow::Unknown);
        let next = yours(&mut line, "Shop Web");
        assert!(!line.let_in(&s, T0) && !line.went(next));
        // An agent's start can be let past too.
        assert_eq!(line.start_now(check), StartNow::Goes);
        assert!(line.let_in(&s, T0) && line.went(check));
    }

    #[test]
    fn a_kept_place_that_may_pass_is_called_and_goes_when_it_is_asked_again() {
        let mut s = state();
        s.usage.memory_gb.used = 16.0;
        let mut line = line();
        let build = line.join(start(StartKind::Build, 1), T0);
        line.let_in(&s, T0);
        line.step_aside(build, T0);
        let idle = BTreeSet::from(["Builder-1".to_owned()]);
        assert!(line.to_call(&s, &idle, T0).is_empty());
        line.start_now(build);
        assert!(!line.let_in(&s, T0), "nobody waits for it now");
        assert_eq!(line.to_call(&s, &idle, T0), ["Builder-1"]);
        assert_eq!(line.join(start(StartKind::Build, 1), T0), build);
        assert!(line.let_in(&s, T0) && line.went(build));
    }

    #[test]
    fn a_session_without_money_does_not_start_now() {
        let mut s = state();
        s.usage.spend_usd.reserved = 60.0;
        let mut line = line();
        let session = line.join(start(StartKind::Session, 1), T0);
        line.let_in(&s, T0);
        assert!(matches!(line.start_now(session), StartNow::Held(_)));
        assert!(!line.let_in(&s, T0) && !line.went(session));
    }

    #[test]
    fn a_session_without_a_place_on_the_machine_keeps_nobody_waiting() {
        let s = state();
        let mut line = line();
        let session = line.join(start(StartKind::Session, 1), T0);
        let check = line.join(start(StartKind::Check, 2), T0);
        let full =
            |start: &Start, _: bool| (start.kind == StartKind::Session).then(|| all_at_work(Role::Builder, 3, 3));
        assert!(line.admit(&s, T0, full), "the check goes");
        assert!(!line.went(session) && line.went(check));
        let shown = &line.shown()[0];
        assert_eq!((shown.reason, shown.state), (HoldReason::Capacity, WaitingStartState::Held));
        assert_eq!(shown.text, "Waits for a Builder: 3 of 3 on this machine are at work.");
        assert!(line.has_session_of(1) && !line.has_session_of(2));
        assert!(!line.admit(&s, T0 + 1.0, full));
        assert!(line.admit(&s, T0 + 2.0, |_, _| None) && line.went(session));
        assert!(!line.has_session_of(1));
    }

    #[test]
    fn a_place_is_asked_for_only_when_nothing_else_holds_the_start() {
        let mut s = state();
        s.usage.memory_gb.used = 16.0;
        let mut line = line();
        let session = line.join(start(StartKind::Session, 1), T0);
        let mut asked = Vec::new();
        line.admit(&s, T0, |_, past| {
            asked.push(past);
            None
        });
        assert!(asked.is_empty() && !line.went(session));
        line.start_now(session);
        line.admit(&s, T0, |_, past| {
            asked.push(past);
            None
        });
        assert!(line.went(session));
        assert_eq!(asked, [true], "the person let it past");
    }

    #[test]
    fn what_the_other_factories_take_holds_a_start() {
        let mut s = state();
        s.usage.cpu_cores.used = 3.0;
        s.elsewhere = crate::limits::Elsewhere { cpu_cores: 5.0, ..Default::default() };
        let mut line = line();
        let check = line.join(start(StartKind::Check, 1), T0);
        assert!(!line.let_in(&s, T0), "3 here and 5 there are all 8 cores");
        s.elsewhere.cpu_cores = 1.0;
        assert!(line.let_in(&s, T0) && line.went(check));
    }

    #[test]
    fn a_place_is_kept_for_a_command_that_is_asked_again() {
        let mut s = state();
        s.usage.memory_gb.used = 16.0;
        let mut line = line();
        let build = line.join(start(StartKind::Build, 1), T0);
        line.let_in(&s, T0);
        line.step_aside(build, T0);
        let check = line.join(start(StartKind::Check, 2), T0);
        s.usage.memory_gb.used = 1.0;
        // Nobody waits for the build now, so it keeps nobody waiting and does not start by itself.
        assert!(line.let_in(&s, T0) && line.went(check) && !line.went(build));
        assert_eq!(line.join(start(StartKind::Build, 1), T0 + 60_000.0), build);
        assert!(line.let_in(&s, T0 + 60_000.0) && line.went(build));
        assert!(line.just_went(&start(StartKind::Build, 1), T0 + 60_000.0));

        // One that nobody comes back for leaves the line, unless its member only waits.
        let gone = line.join(start(StartKind::Build, 3), T0);
        line.step_aside(gone, T0);
        let idle = BTreeSet::from(["Builder-3".to_owned()]);
        line.tidy(&idle, T0 + KEPT_MS);
        assert_eq!(line.to_call(&s, &idle, T0 + KEPT_MS + LATER), ["Builder-3"]);
        assert!(line.to_call(&s, &idle, T0 + KEPT_MS + LATER).is_empty(), "called once");
        line.tidy(&idle, T0 + 3.0 * KEPT_MS);
        assert!(!line.is_waiting());
    }
}
