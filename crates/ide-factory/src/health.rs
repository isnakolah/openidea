//! What keeps going wrong in the project, what the factory put right by itself, and the one change
//! that could end each of it.
//!
//! Everything here is counted from the record and only reads it. The engine keeps the few things
//! the rest of the record does not ([`Incident`]) and carries out what the person agrees to.

use crate::engine::view::listed;
use crate::engine::{ASKED, faultless};
use crate::files::digest;
use crate::limits::day;
use crate::model::*;
use crate::policy::{self, word};
use crate::retro::{self, Span, duration, given, short, times};
use crate::state::{State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};
use std::collections::{BTreeMap, BTreeSet};

const MINUTE: f64 = 60_000.0;
const DAY: f64 = 24.0 * 60.0 * MINUTE;

/// How far back a pattern is looked for. A shorter time misses what happens twice a week; in a
/// longer one half of it has been repaired since.
const WINDOW: f64 = 14.0 * DAY;
/// Tasks that fail for the same reason. Two may be chance: neighbours often share a bug.
const SAME_FAILURE: usize = 3;
/// Failures of one task that are more than a first try that missed something.
const OFTEN_BACK: usize = 2;
/// Tasks that came back that often. With one it is the task, not the way of working.
const BACK_TASKS: usize = 2;
/// Agents that fell silent or got stuck, and in how many tasks: a hard task alone reaches three.
const STOPS: usize = 3;
const STOPPED_TASKS: usize = 2;
/// Tasks that waited for a free member, and for how long on average. Starting an agent takes a few
/// minutes, and another member costs memory and money: a shorter wait is not worth it.
const WAITED_TASKS: usize = 3;
const LONG_WAIT: f64 = 15.0 * MINUTE;
/// More of one role than this is a plan for the person to make, not a repair.
const MOST_OF_A_ROLE: u32 = 6;
/// The person allowed the same thing this often: the next answer is known.
const SAME_ACCESS: usize = 3;
/// Declined this often: whoever asks does not know of it.
const REFUSED: usize = 3;
/// Runs that failed for the same cause outside the product.
const TOOL_FAILURES: usize = 3;
/// Tasks the Committer left the same files out of, or hand-overs when it is always the same few.
const LEFT_TASKS: usize = 3;
const LEFT_OFTEN: usize = 5;
/// It costs little each time, so it is looked for longer than the rest.
const LEFT_WINDOW: f64 = 30.0 * DAY;
/// Files of one hand-over that are remembered: a trial may leave hundreds.
const LEFT_FILES: usize = 200;
/// First-time passes that are enough to say what the tasks that came back had and they had not.
const ENOUGH_PASSED: usize = 3;
/// A suggestion the person put off comes back by itself after a week: by then there is another
/// week of record.
const PUT_OFF: f64 = 7.0 * DAY;
/// What they do not want is left alone for longer than the window, so the same record can't bring
/// it back.
const NOT_WANTED: f64 = 30.0 * DAY;

/// Incidents that are kept; the book is stored with every change.
const INCIDENTS: usize = 200;
/// Lines of evidence a suggestion shows.
const LINES: usize = 5;
/// Paths a check or rule is bound to; with more it applies everywhere.
const PATHS: usize = 6;
/// Characters of a rule's name.
pub(crate) const NAME: usize = 60;

/// Where people read what was agreed, below `.openidea/factory/`.
pub const FILE: &str = "learned.md";
/// What the Lead's message about new suggestions carries as its change: the window links to Health.
pub const MESSAGE: &str = "health";
/// What the record says about an access that was given because the person agreed to it here.
pub(crate) const AGREED: &str = "You agreed to it in Health.";

// ---------------------------------------------------------------------------------------------
// What is kept

/// What the engine keeps about the health of the project.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Kept {
    /// What went wrong and was dealt with on the spot, oldest first.
    pub incidents: Vec<Incident>,
    /// Incidents and hand-overs ever noted: grows when old ones are dropped.
    pub noted: u32,
    /// What the person agreed to, oldest first.
    #[serde(deserialize_with = "readable")]
    pub rules: Vec<Rule>,
    /// What they agreed to and removed again: it can be put back as it was.
    #[serde(deserialize_with = "readable")]
    pub removed: Vec<Rule>,
    /// What they put off or did not want.
    #[serde(deserialize_with = "readable")]
    pub answers: Vec<Answer>,
    /// Patterns the Lead has told about.
    #[serde(deserialize_with = "readable")]
    pub told: Vec<Pattern>,
    /// How much of the record was looked at last: without anything new there is no new pattern.
    pub seen: u64,
    /// Rules and wordings of the Lead that wait for the person, oldest first.
    #[serde(deserialize_with = "readable")]
    pub proposals: Vec<RuleProposal>,
    /// The last ones they answered: the answer can be taken back.
    #[serde(deserialize_with = "readable")]
    pub settled: Vec<Settled>,
    /// Names and wordings of the rules in effect.
    #[serde(deserialize_with = "readable")]
    pub words: Vec<Words>,
    /// Lines the person wants in `.gitignore`.
    pub ignore: Vec<String>,
    /// What was left out of the hand-overs of the last weeks, oldest first.
    #[serde(deserialize_with = "readable")]
    pub left: Vec<LeftBehind>,
}

/// What another version wrote differently is left out: one rule less, or a suggestion that is made
/// again, is better than a record that does not open.
fn readable<'de, D: Deserializer<'de>, T: DeserializeOwned>(from: D) -> Result<Vec<T>, D::Error> {
    let all = Vec::<serde_json::Value>::deserialize(from)?;
    Ok(all.into_iter().filter_map(|a| serde_json::from_value(a).ok()).collect())
}

/// How a rule is called and worded. A change, a proposal of a look back and a lesson each keep their
/// own text; this is the same for all of them.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Words {
    /// [`HealthRule::id`].
    pub rule: String,
    pub name: Option<String>,
    pub group: Option<RuleGroup>,
    /// The words since they were changed.
    pub text: Option<String>,
    /// The newest last.
    pub earlier: Vec<RuleWording>,
    pub reworded_ms: Option<f64>,
    /// When the person or the Lead approved it, for what a look back proposed.
    pub decided_ms: Option<f64>,
    /// The Lead thought of it: the person had not asked for it.
    pub suggested: bool,
}

/// A proposed rule that was answered, with what it takes to have it wait again.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settled {
    pub proposal: RuleProposal,
    pub accepted: bool,
    /// Where it stood among those that waited.
    pub place: usize,
    /// The words the rule had, when it got new ones.
    pub before: Option<Words>,
}

/// Files the team or a tool had made, left out of one hand-over.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeftBehind {
    pub task: u32,
    pub candidate: String,
    pub at_ms: f64,
    pub files: Vec<String>,
}

/// What keeps going wrong, by the pattern that shows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HealthKind {
    SameFailure,
    SentBack,
    Stopped,
    Waiting,
    Asked,
    Refused,
    Tool,
    LeftOut,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum IncidentKind {
    /// A member gave no sign of life and was started again.
    Silent,
    /// The factory went down without warning and the member was started again.
    Crashed,
    /// A member said it could not go on.
    Stuck,
    /// A check could not be run: this computer or a tool failed, not the product.
    Environment,
    /// An agent could not be started; it was tried again.
    NotStarted,
    /// A merge could not be carried out; it was tried again.
    NotMerged,
    /// A task's workspace was gone and made anew.
    Recreated,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Incident {
    pub at_ms: f64,
    pub kind: IncidentKind,
    pub task: u32,
    pub member: Option<String>,
    /// The step it was in, the reason it gave or what the tool said.
    pub what: String,
}

/// What a suggestion is about: the same thing found again has another text and the same pattern.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pattern {
    pub kind: HealthKind,
    /// The failure in words, or `Builder|edit|flows/**`.
    pub subject: String,
}

/// The one change a suggestion makes.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Fix {
    /// Every new task that touches one of `paths` gets this check.
    Check {
        text: String,
        paths: Vec<String>,
    },
    /// Whoever starts work there is told.
    Rule {
        text: String,
        paths: Vec<String>,
    },
    Member {
        role: Role,
        count: u32,
    },
    /// Members of `role` do this without asking the person.
    Access {
        role: Role,
        action: String,
        target: String,
    },
    /// The skill is not used any more.
    Skill {
        skill: String,
        name: String,
    },
    /// Git does not see what matches this line any more.
    Ignore {
        pattern: String,
    },
}

/// A suggestion the person agreed to.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    /// The id of its [`LeadChange`].
    pub id: String,
    pub pattern: Pattern,
    pub fix: Fix,
    #[serde(default)]
    pub about: Option<HealthAbout>,
    /// The lesson that carries a [`Fix::Rule`].
    pub lesson: Option<String>,
    pub title: String,
    pub at_ms: f64,
    pub tasks: Vec<u32>,
    pub before: HealthMeasure,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Answer {
    pub pattern: Pattern,
    /// Not wanted, rather than put off.
    pub refused: bool,
    pub at_ms: f64,
    /// What was suggested, in the words of the record.
    pub proposal: String,
    pub suggestion: HealthSuggestion,
}

impl Answer {
    fn holds(&self, now: f64) -> bool {
        now - self.at_ms < if self.refused { NOT_WANTED } else { PUT_OFF }
    }
}

/// Notes what went wrong and was dealt with on the spot.
pub(crate) fn note(state: &mut State, now: f64, kind: IncidentKind, task: u32, member: Option<&str>, what: &str) {
    let kept = &mut state.book.health;
    kept.noted += 1;
    kept.incidents.push(Incident { at_ms: now, kind, task, member: member.map(Into::into), what: short(what) });
    if kept.incidents.len() > INCIDENTS {
        kept.incidents.remove(0);
    }
}

/// Grows with everything a pattern can be made of.
pub(crate) fn mark(state: &State) -> u64 {
    let judged = |k: &&Candidate| !matches!(k.state, CandidateState::Testing);
    let tasks: usize =
        state.tasks.values().map(|t| t.candidates.len() + t.candidates.iter().filter(judged).count()).sum();
    let answered = state.grants.iter().filter(|g| g.answered_ms.is_some()).count();
    tasks as u64 + answered as u64 + u64::from(state.book.health.noted)
}

// ---------------------------------------------------------------------------------------------
// Alike

/// Words that say nothing about what failed.
const EMPTY_WORDS: &[&str] = &[
    "the", "and", "for", "with", "that", "this", "not", "was", "were", "are", "has", "have", "had", "from", "into",
    "its", "does", "did", "than", "then", "when", "still", "can", "could", "will", "check", "test", "failed", "fail",
    "error",
];

fn words(text: &str) -> BTreeSet<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() > 2 || !w.is_empty() && !w.is_ascii())
        .filter(|w| !EMPTY_WORDS.contains(w))
        .map(|w| if w.len() > 3 { w.strip_suffix('s').unwrap_or(w).to_owned() } else { w.to_owned() })
        .collect()
}

/// Whether two failures are the same one, worded or listed differently: most words of the shorter
/// are in the other.
fn alike(a: &BTreeSet<String>, b: &BTreeSet<String>) -> bool {
    match a.len().min(b.len()) {
        0 => false,
        1 => a == b,
        least => a.intersection(b).count() * 10 >= least * 7,
    }
}

/// Texts that say the same, as lists of their indexes; the shortest names each group.
fn groups(texts: &[&str]) -> Vec<Vec<usize>> {
    let all: Vec<BTreeSet<String>> = texts.iter().map(|t| words(t)).collect();
    let mut order: Vec<usize> = (0..all.len()).collect();
    order.sort_by_key(|i| (all[*i].len(), *i));
    let mut out: Vec<Vec<usize>> = Vec::new();
    for i in order {
        match out.iter_mut().find(|g| alike(&all[g[0]], &all[i])) {
            Some(group) => group.push(i),
            None => out.push(vec![i]),
        }
    }
    out
}

impl Pattern {
    fn new(kind: HealthKind, subject: impl Into<String>) -> Self {
        Self { kind, subject: subject.into() }
    }

    pub(crate) fn is(&self, other: &Self) -> bool {
        self.kind == other.kind
            && (self.subject == other.subject
                || matches!(self.kind, HealthKind::SameFailure | HealthKind::Tool)
                    && alike(&words(&self.subject), &words(&other.subject)))
    }

    fn id(&self) -> String {
        let kind = format!("{:?}", self.kind).to_lowercase();
        format!("{kind}-{}", &digest(&self.subject)[..12])
    }
}

// ---------------------------------------------------------------------------------------------
// Reading the record

pub(crate) fn role_of(state: &State, name: &str) -> Option<Role> {
    let roles =
        [Role::Lead, Role::Builder, Role::Committer, Role::Tester, Role::Designer, Role::Architect, Role::Reviewer];
    state.member(name).map(|m| m.role).or_else(|| roles.into_iter().find(|r| name.starts_with(word(*r))))
}

/// Tasks of this team that build something: an answer that was incomplete says nothing about the
/// next change.
fn builds(state: &State) -> impl Iterator<Item = &TaskRecord> {
    state.tasks.values().filter(|t| !t.finds && !t.is_mirror())
}

fn judged_at(state: &State, task: &TaskRecord, k: &Candidate) -> f64 {
    retro::verdict(state, task.card.id, &k.letter).map_or(k.at_ms, |m| m.at_ms.max(k.at_ms))
}

struct Failure<'a> {
    task: u32,
    what: &'a str,
    at_ms: f64,
}

/// What sent work back from `from` until before `to`, oldest first.
fn failures(state: &State, from: f64, to: f64) -> Vec<Failure<'_>> {
    let mut out: Vec<Failure> = Vec::new();
    for task in builds(state) {
        for k in task.candidates.iter().filter(|k| k.state == CandidateState::Returned) {
            let Some(what) = k.note.as_deref().filter(|n| *n != ASKED && !faultless(n)) else { continue };
            let at_ms = judged_at(state, task, k);
            if at_ms >= from && at_ms < to {
                out.push(Failure { task: task.card.id, what, at_ms });
            }
        }
    }
    out.sort_by(|a, b| a.at_ms.total_cmp(&b.at_ms));
    out
}

/// Tasks a candidate of which was judged in this time.
fn judged(state: &State, from: f64, to: f64) -> BTreeSet<u32> {
    let done = |k: &&Candidate| {
        matches!(k.state, CandidateState::Returned | CandidateState::Passed | CandidateState::Integrated)
    };
    builds(state)
        .filter(|t| t.candidates.iter().filter(done).any(|k| (from..to).contains(&judged_at(state, t, k))))
        .map(|t| t.card.id)
        .collect()
}

/// Tasks somebody worked on in this time.
fn worked(state: &State, from: f64, to: f64) -> BTreeSet<u32> {
    let at_work = |t: &&TaskRecord| {
        t.started_ms.is_some_and(|s| s < to) && t.ended_ms().is_none_or(|d| d >= from) && !t.is_mirror()
    };
    state.tasks.values().filter(at_work).map(|t| t.card.id).collect()
}

fn incidents(state: &State, kinds: &[IncidentKind], from: f64, to: f64) -> Vec<Incident> {
    let wanted = |i: &&Incident| kinds.contains(&i.kind) && i.at_ms >= from && i.at_ms < to;
    state.book.health.incidents.iter().filter(wanted).cloned().collect()
}

/// Requests for access the person was asked about, with the role that asked and the place in
/// question. What they gave along with another decision was never a request.
fn asked_person(state: &State, from: f64, to: f64) -> BTreeMap<(Role, String, String), Vec<&Grant>> {
    let mut out: BTreeMap<_, Vec<&Grant>> = BTreeMap::new();
    let wanted = |g: &&Grant| {
        g.answered_by.as_deref() == Some("You")
            && g.answered_ms != Some(g.asked_ms)
            && g.asked_ms >= from
            && g.asked_ms < to
    };
    for g in state.grants.iter().filter(wanted) {
        if let Some(role) = role_of(state, &g.by) {
            out.entry((role, g.action.to_lowercase(), place(g))).or_default().push(g);
        }
    }
    out
}

/// Edits belong together by their top folder; everything else only when it is the same.
fn place(g: &Grant) -> String {
    let path = policy::is_edit(&g.action).then(|| policy::plain_path(&g.target)).flatten();
    match path.as_deref().and_then(|p| p.split_once('/')) {
        Some((top, _)) if !top.contains(['*', '?', '[', '{']) => format!("{top}/"),
        _ => g.target.clone(),
    }
}

/// The smallest pattern that names all of these files.
fn covering(targets: &BTreeSet<String>) -> Option<String> {
    let mut all = targets.iter();
    let first = all.next()?;
    if targets.len() == 1 {
        return Some(first.clone());
    }
    let folder = |p: &str| -> Vec<String> {
        let mut parts: Vec<String> =
            p.split('/').take_while(|part| !part.contains(['*', '?', '[', '{'])).map(Into::into).collect();
        if parts.len() == p.split('/').count() {
            parts.pop();
        }
        parts
    };
    let mut common = folder(first);
    for target in all {
        let other = folder(target);
        common.truncate(common.iter().zip(&other).take_while(|(a, b)| a == b).count());
    }
    (!common.is_empty()).then(|| format!("{}/**", common.join("/")))
}

/// Whether the person may give this once and for all. What is protected keeps coming to them,
/// also a command that is asked for under another name than running it.
fn may_stand(state: &State, action: &str, target: &str) -> bool {
    policy::protected(state, action, target).is_none()
        && if policy::is_edit(action) {
            policy::plain_path(target).is_some() && !policy::overlap(policy::AGREEMENT, target)
        } else {
            policy::protected(state, "run", target).is_none()
        }
}

impl Fix {
    /// What agents read about it.
    fn words(&self) -> String {
        match self {
            Self::Check { text, .. } | Self::Rule { text, .. } => text.clone(),
            Self::Member { role, count } => format!("{count} {}s can work at once.", word(*role)),
            Self::Access { role, action, target } => {
                let rest = if policy::is_edit(action) {
                    " Everything else outside the task still needs an answer."
                } else {
                    ""
                };
                format!("{}s may {} `{target}` without asking.{rest}", word(*role), action.to_lowercase())
            }
            Self::Skill { name, .. } => format!("The skill `{name}` is not used any more."),
            Self::Ignore { pattern } => {
                format!("`{pattern}` is never committed. The factory adds it to `.gitignore` by itself.")
            }
        }
    }

    /// What a setting is called; words somebody wrote have the name they were given.
    fn name(&self) -> Option<String> {
        let name = match self {
            Self::Check { .. } | Self::Rule { .. } => return None,
            Self::Member { role, count } => format!("{count} {}s", word(*role)),
            Self::Access { role, action, target } => {
                format!("{}s {} {target} without asking", word(*role), action.to_lowercase())
            }
            Self::Skill { name, .. } => format!("Without the skill {name}"),
            Self::Ignore { pattern } => format!("Ignore {pattern}"),
        };
        (name.chars().count() <= NAME).then_some(name)
    }

    /// Whether this gives a member of `asks` exactly this: the same action on a part of the place
    /// that was named, or the very same command.
    pub(crate) fn gives(&self, asks: Role, action: &str, target: &str) -> bool {
        let Fix::Access { role, action: may, target: at } = self else { return false };
        *role == asks
            && may.eq_ignore_ascii_case(action)
            && if policy::is_edit(action) { policy::within(target, at) } else { target == at }
    }
}

/// Whether the person agreed that members of this role do this without asking.
pub(crate) fn allowed(state: &State, member: &str, task: u32, action: &str, target: &str) -> bool {
    // Who is on the team counts, not what somebody is called.
    let Some(asks) = state.member(member).map(|m| m.role) else { return false };
    let Some(record) = state.tasks.get(&task) else { return false };
    let edits = policy::is_edit(action);
    let given = state.book.health.rules.iter().any(|r| r.fix.gives(asks, action, target));
    // The place was opened, not the secret in it nor what this task agreed to leave alone.
    let kept_out = edits && record.must_not_touch.iter().any(|p| policy::overlap(p, target));
    given && !kept_out && may_stand(state, action, target)
}

/// Where all of these tasks work; everywhere when one of them says nothing.
fn common_paths(state: &State, tasks: &BTreeSet<u32>) -> Vec<String> {
    let mut out = BTreeSet::new();
    for task in tasks.iter().filter_map(|t| state.tasks.get(t)) {
        if task.may_touch.is_empty() {
            return Vec::new();
        }
        out.extend(task.may_touch.iter().cloned());
    }
    if out.len() > PATHS { Vec::new() } else { out.into_iter().collect() }
}

fn refs(tasks: &BTreeSet<u32>) -> String {
    listed(&tasks.iter().map(|t| format!("#{t}")).collect::<Vec<_>>())
}

fn part(hits: usize, of: usize) -> HealthMeasure {
    HealthMeasure { hits: hits as u32, of: of as u32, ms: None }
}

fn average(spans: &[(u32, Span)]) -> f64 {
    spans.iter().map(|(_, s)| s.1 - s.0).sum::<f64>() / spans.len().max(1) as f64
}

// ---------------------------------------------------------------------------------------------
// Patterns

/// A pattern the record shows, with what the person is told and the change it leads to.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Found {
    pub pattern: Pattern,
    pub fix: Fix,
    pub suggestion: HealthSuggestion,
    /// The same in the words of the record, which agents read: why, what is suggested, and the
    /// change itself.
    pub cause: String,
    pub proposal: String,
    pub change: String,
}

struct Told {
    about: HealthAbout,
    times: usize,
    since_ms: f64,
    average_ms: Option<f64>,
    tasks: BTreeSet<u32>,
    evidence: Vec<HealthEvidence>,
    counted: HealthMeasure,
    cause: String,
    proposal: String,
}

fn found(pattern: Pattern, fix: Fix, told: Told) -> Found {
    let (kind, change) = match &fix {
        Fix::Check { text, .. } => (HealthFixKind::Check, format!("check: {text}")),
        Fix::Rule { text, .. } => (HealthFixKind::Rule, text.clone()),
        Fix::Member { role, count } => (HealthFixKind::Member, format!("{}s: {count}", word(*role))),
        Fix::Access { role, action, target } => {
            (HealthFixKind::Access, format!("allow {} {action} {target}", word(*role)))
        }
        Fix::Skill { name, .. } => (HealthFixKind::Skill, format!("{name}: off")),
        Fix::Ignore { pattern } => (HealthFixKind::Ignore, format!(".gitignore: {pattern}")),
    };
    let suggestion = HealthSuggestion {
        id: pattern.id(),
        about: told.about,
        fix: kind,
        times: told.times as u32,
        since_ms: told.since_ms,
        average_ms: told.average_ms,
        tasks: told.tasks.into_iter().collect(),
        evidence: told.evidence,
        counted: told.counted,
        told: matches!(fix, Fix::Rule { .. }).then(|| change.clone()),
        put_off_ms: None,
    };
    Found { pattern, fix, suggestion, cause: told.cause, proposal: told.proposal, change }
}

fn first(times: impl Iterator<Item = f64>) -> f64 {
    times.fold(f64::INFINITY, f64::min)
}

fn failed_lines(failures: &[&Failure<'_>]) -> Vec<HealthEvidence> {
    let line = |f: &&Failure<'_>| HealthEvidence {
        text: short(f.what),
        task: Some(f.task),
        at_ms: f.at_ms,
        failed: true,
        ms: None,
    };
    failures.iter().rev().take(LINES).map(line).collect()
}

fn incident_lines(incidents: &[&Incident]) -> Vec<HealthEvidence> {
    let line = |i: &&Incident| HealthEvidence {
        text: i.what.clone(),
        task: Some(i.task),
        at_ms: i.at_ms,
        failed: true,
        ms: None,
    };
    incidents.iter().rev().take(LINES).map(line).collect()
}

fn grant_lines(grants: &[&Grant]) -> Vec<HealthEvidence> {
    let line = |g: &&Grant| HealthEvidence {
        text: format!("{} {}", g.action, g.target),
        task: Some(g.task),
        at_ms: g.asked_ms,
        failed: g.state == GrantState::Denied,
        ms: None,
    };
    grants.iter().rev().take(LINES).map(line).collect()
}

/// The same check or cause fails again in one task after another.
fn same_failure(state: &State, from: f64, now: f64) -> Vec<Found> {
    let failures = failures(state, from, now);
    let of = judged(state, from, now).len();
    let texts: Vec<&str> = failures.iter().map(|f| f.what).collect();
    let mut out = Vec::new();
    for mut group in groups(&texts) {
        let named = short(failures[group[0]].what);
        // The fullest account of it says the most about why.
        let said = short(group.iter().map(|i| failures[*i].what).max_by_key(|w| w.len()).unwrap_or_default());
        group.sort_unstable();
        let those: Vec<&Failure> = group.iter().map(|i| &failures[*i]).collect();
        let tasks: BTreeSet<u32> = those.iter().map(|f| f.task).collect();
        if tasks.len() < SAME_FAILURE {
            continue;
        }
        let paths = common_paths(state, &tasks);
        let known = state.ledger.checks.iter().any(|c| alike(&words(&c.text), &words(&named)));
        let at = if paths.is_empty() { String::new() } else { format!(" in {}", listed(&paths)) };
        // A check they already have was seen too late: then it is said before the work begins.
        let (fix, proposal) = if known {
            let text = format!("Before you hand over, make sure of this. It sent {} back: {named}", refs(&tasks));
            let proposal = format!("Tell whoever starts a task{at} to make sure of it before handing over.");
            (Fix::Rule { text, paths: paths.clone() }, proposal)
        } else {
            let proposal = format!("Add a check to every new task{at}: “{named}”.");
            (Fix::Check { text: named.clone(), paths: paths.clone() }, proposal)
        };
        out.push(found(
            Pattern::new(HealthKind::SameFailure, named.clone()),
            fix,
            Told {
                times: those.len(),
                since_ms: first(those.iter().map(|f| f.at_ms)),
                average_ms: None,
                cause: format!("{} were handed over and came back for it: {named}.", refs(&tasks)),
                proposal,
                evidence: failed_lines(&those),
                counted: part(tasks.len(), of),
                about: HealthAbout::SameFailure { check: named, said, paths, known },
                tasks,
            },
        ));
    }
    out
}

/// Tasks that come back again and again, for one reason or another.
fn sent_back(state: &State, from: f64, now: f64) -> Option<Found> {
    let failures = failures(state, from, now);
    let mut by_task: BTreeMap<u32, usize> = BTreeMap::new();
    for f in &failures {
        *by_task.entry(f.task).or_default() += 1;
    }
    let tasks: BTreeSet<u32> = by_task.iter().filter(|(_, n)| **n >= OFTEN_BACK).map(|(t, _)| *t).collect();
    if tasks.len() < BACK_TASKS {
        return None;
    }
    let judged = judged(state, from, now);
    let passed: Vec<u32> = judged.iter().copied().filter(|t| !by_task.contains_key(t)).collect();
    let those: Vec<&Failure> = failures.iter().filter(|f| tasks.contains(&f.task)).collect();
    // A skill all of them worked with and none of those that passed at once.
    let skill = state.skills.iter().find(|s| {
        s.enabled
            && passed.len() >= ENOUGH_PASSED
            && tasks.iter().all(|t| s.used_by.contains(t))
            && !passed.iter().any(|t| s.used_by.contains(t))
    });
    let (subject, fix, proposal) = match skill {
        Some(s) => (
            format!("skill {}", s.id),
            Fix::Skill { skill: s.id.clone(), name: s.name.clone() },
            format!(
                "Turn off the skill `{}`: all of them worked with it, and none of the {} that passed at once did.",
                s.name,
                passed.len()
            ),
        ),
        None => (
            "again".to_owned(),
            Fix::Rule {
                text: "Run every check of the task yourself before you hand over, and read each result. When work \
                       comes back, go through all of the checks again and not only the one that failed."
                    .into(),
                paths: common_paths(state, &tasks),
            },
            "Tell whoever builds to run every check before handing over, also after a repair.".to_owned(),
        ),
    };
    Some(found(
        Pattern::new(HealthKind::SentBack, subject),
        fix,
        Told {
            about: HealthAbout::SentBack { skill: skill.map(|s| s.name.clone()), passed: passed.len() as u32 },
            times: those.len(),
            since_ms: first(those.iter().map(|f| f.at_ms)),
            average_ms: None,
            cause: format!("{} each came back at least twice. Repairing one thing left another.", refs(&tasks)),
            proposal,
            evidence: failed_lines(&those),
            counted: part(tasks.len(), judged.len()),
            tasks,
        },
    ))
}

/// Agents that fall silent or say they can't go on.
fn stopped(state: &State, from: f64, now: f64) -> Option<Found> {
    let all = incidents(state, &[IncidentKind::Silent, IncidentKind::Stuck], from, now);
    let silent: Vec<&Incident> = all.iter().filter(|i| i.kind == IncidentKind::Silent).collect();
    let stuck: Vec<&Incident> = all.iter().filter(|i| i.kind == IncidentKind::Stuck).collect();
    let tasks: BTreeSet<u32> = all.iter().map(|i| i.task).collect();
    if all.len() < STOPS || tasks.len() < STOPPED_TASKS {
        return None;
    }
    let mostly_stuck = stuck.last().filter(|_| stuck.len() > silent.len());
    let about = HealthAbout::Stopped {
        silent: silent.len() as u32,
        stuck: stuck.len() as u32,
        last: mostly_stuck.map(|i| i.task),
    };
    let (text, proposal) = match mostly_stuck {
        None => (
            "Keep every command under 20 minutes: run a long build or test run in parts, and say what you do before \
             each. Whoever is silent for half an hour is started again and loses the step."
                .to_owned(),
            "Tell every agent to run long builds and tests in parts.".to_owned(),
        ),
        Some(last) => (
            format!(
                "Others got stuck before, last in #{}: {}. Read there how it went on before you try the same.",
                last.task,
                last.what.trim_end_matches('.')
            ),
            format!("Tell whoever starts a task what the others got stuck on, and that #{} shows a way.", last.task),
        ),
    };
    let mut parts = Vec::new();
    if !silent.is_empty() {
        parts.push(format!("fell silent and was started again {}", times(silent.len())));
    }
    if !stuck.is_empty() {
        parts.push(format!("got stuck {}", times(stuck.len())));
    }
    let evidence: Vec<&Incident> = all.iter().collect();
    Some(found(
        Pattern::new(HealthKind::Stopped, if mostly_stuck.is_some() { "stuck" } else { "silent" }),
        Fix::Rule { text, paths: Vec::new() },
        Told {
            about,
            times: all.len(),
            since_ms: first(all.iter().map(|i| i.at_ms)),
            average_ms: None,
            cause: format!("An agent {}.", listed(&parts)),
            proposal,
            evidence: incident_lines(&evidence),
            counted: part(tasks.len(), worked(state, from, now).len()),
            tasks,
        },
    ))
}

/// Work that waits until somebody of a role is free.
fn waiting(state: &State, from: f64, now: f64) -> Vec<Found> {
    let mut out = Vec::new();
    // There is one Lead and one Committer, never more.
    let more =
        |s: &&RoleSetup| !matches!(s.role, Role::Lead | Role::Committer) && (1..MOST_OF_A_ROLE).contains(&s.count);
    for setup in state.team.iter().filter(more) {
        let (role, count) = (setup.role, setup.count);
        let waits = retro::waits_for(state, role, None, from, now);
        let tasks: BTreeSet<u32> = waits.iter().map(|(t, _)| *t).collect();
        let took = average(&waits);
        if tasks.len() < WAITED_TASKS || took < LONG_WAIT {
            continue;
        }
        let mut days: BTreeMap<String, Vec<(u32, Span)>> = BTreeMap::new();
        for wait in &waits {
            days.entry(day(wait.1.0)).or_default().push(*wait);
        }
        let evidence = days
            .values()
            .rev()
            .take(LINES)
            .rev()
            .map(|waits| HealthEvidence {
                text: String::new(),
                task: None,
                at_ms: waits[0].1.0,
                failed: false,
                ms: Some(average(waits)),
            })
            .collect();
        let name = word(role);
        let (most, on) = at_once(&waits);
        let are = if count == 1 { format!("There is one {name}") } else { format!("There are {count} {name}s") };
        let cause = format!("{are}, and {} waited until one was free, {} on average.", refs(&tasks), duration(took));
        out.push(found(
            Pattern::new(HealthKind::Waiting, name),
            Fix::Member { role, count: count + 1 },
            Told {
                about: HealthAbout::Waiting { role, count, days: on, most },
                times: waits.len(),
                since_ms: first(waits.iter().map(|(_, s)| s.0)),
                average_ms: Some(took),
                cause,
                proposal: format!("Have {} {name}s instead of {count}.", count + 1),
                evidence,
                counted: HealthMeasure { hits: tasks.len() as u32, of: waits.len() as u32, ms: Some(took) },
                tasks,
            },
        ));
    }
    out
}

/// The most tasks that waited at the same moment, and on how many days it came to that.
fn at_once(waits: &[(u32, Span)]) -> (u32, u32) {
    let mut by_day: BTreeMap<String, u32> = BTreeMap::new();
    for (_, (began, _)) in waits {
        let with = waits.iter().filter(|(_, (from, to))| from <= began && began < to).count() as u32;
        let most = by_day.entry(day(*began)).or_default();
        *most = with.max(*most);
    }
    let most = by_day.values().copied().max().unwrap_or_default();
    (most, by_day.values().filter(|n| **n == most).count() as u32)
}

/// The person is asked for the same thing and always says yes.
fn asked(state: &State, from: f64, now: f64) -> Vec<Found> {
    let mut out = Vec::new();
    for ((role, action, _), grants) in asked_person(state, from, now) {
        if grants.len() < SAME_ACCESS || !grants.iter().all(|g| given(g)) {
            continue;
        }
        let targets: BTreeSet<String> = grants.iter().map(|g| g.target.trim().to_owned()).collect();
        let Some(target) = covering(&targets).filter(|t| may_stand(state, &action, t)) else { continue };
        // Every single one of them must have been free to give, too: the folder may hide a protected file.
        if !targets.iter().all(|t| may_stand(state, &action, t)) {
            continue;
        }
        let name = word(role);
        let (tasks, n) = (grants.iter().map(|g| g.task).collect(), grants.len());
        out.push(found(
            Pattern::new(HealthKind::Asked, format!("{name}|{action}|{target}")),
            Fix::Access { role, action: grants[0].action.clone(), target: target.clone() },
            Told {
                about: HealthAbout::Asked { role, action: grants[0].action.clone(), target: target.clone() },
                times: n,
                since_ms: first(grants.iter().map(|g| g.asked_ms)),
                average_ms: None,
                tasks,
                cause: format!("To {action} `{target}`. You allowed it every time."),
                proposal: format!("Let every {name} {action} `{target}` without asking."),
                evidence: grant_lines(&grants),
                counted: part(n, n),
            },
        ));
    }
    out
}

/// Access that is asked for again although it is always declined.
fn refused(state: &State, from: f64, now: f64) -> Vec<Found> {
    let mut by_place: BTreeMap<(String, String), Vec<&Grant>> = BTreeMap::new();
    for g in state.grants.iter().filter(|g| g.asked_ms >= from && g.asked_ms < now) {
        by_place.entry((g.action.to_lowercase(), place(g))).or_default().push(g);
    }
    let mut out = Vec::new();
    for ((action, _), grants) in by_place {
        let declined: Vec<&Grant> = grants.iter().copied().filter(|g| g.state == GrantState::Denied).collect();
        // Where it was given as well, the answer depends on the task.
        if declined.len() < REFUSED || grants.iter().any(|g| given(g)) {
            continue;
        }
        let targets: BTreeSet<String> = declined.iter().map(|g| g.target.trim().to_owned()).collect();
        let Some(target) = covering(&targets) else { continue };
        let last = declined[declined.len() - 1];
        let instead = last.note.as_deref().map(|n| format!(" {}", n.trim())).unwrap_or_default();
        let tasks: BTreeSet<u32> = declined.iter().map(|g| g.task).collect();
        out.push(found(
            Pattern::new(HealthKind::Refused, format!("|{action}|{target}")),
            Fix::Rule {
                text: format!("Do not ask to {action} {target}: it was declined {}.{instead}", times(declined.len())),
                paths: Vec::new(),
            },
            Told {
                about: HealthAbout::Refused { action: last.action.clone(), target: target.clone() },
                times: declined.len(),
                since_ms: first(declined.iter().map(|g| g.asked_ms)),
                average_ms: None,
                cause: format!("To {action} `{target}`. It was declined every time, and each new agent asks again."),
                proposal: "Tell every agent when it starts, so that it takes another way at once.".into(),
                evidence: grant_lines(&declined),
                counted: part(0, grants.len()),
                tasks,
            },
        ));
    }
    out
}

/// A tool or this computer fails the same way again and again.
fn tool(state: &State, from: f64, now: f64) -> Vec<Found> {
    let all = incidents(state, &[IncidentKind::Environment], from, now);
    let texts: Vec<&str> = all.iter().map(|i| i.what.as_str()).collect();
    let mut out = Vec::new();
    for mut group in groups(&texts) {
        if group.len() < TOOL_FAILURES {
            continue;
        }
        let named = all[group[0]].what.trim_end_matches('.').to_owned();
        group.sort_unstable();
        let those: Vec<&Incident> = group.iter().map(|i| &all[*i]).collect();
        let tasks: BTreeSet<u32> = those.iter().map(|i| i.task).collect();
        out.push(found(
            Pattern::new(HealthKind::Tool, named.clone()),
            Fix::Rule {
                text: format!(
                    "Before you run a check here, make sure this does not stop it. It did {}: {named}.",
                    times(those.len())
                ),
                paths: common_paths(state, &tasks),
            },
            Told {
                about: HealthAbout::Tool { what: named.clone() },
                times: those.len(),
                since_ms: first(those.iter().map(|i| i.at_ms)),
                average_ms: None,
                cause: format!("Checks could not be run, although nothing was wrong with the work: {named}."),
                proposal: "Tell whoever starts a task to look at this first.".into(),
                evidence: incident_lines(&those),
                counted: part(tasks.len(), worked(state, from, now).len()),
                tasks,
            },
        ));
    }
    out
}

/// Folders that trials, tests and builds write to.
const MADE_IN: &[&str] = &[
    "test-results",
    "playwright-report",
    "screenshots",
    "coverage",
    "tmp",
    "temp",
    "logs",
    "dist",
    "build",
    "out",
    "obj",
    "bin",
    "target",
    "node_modules",
    "__pycache__",
    ".cache",
];
/// Endings nobody gives a file they want to keep.
const MADE_AS: &[&str] = &["log", "tmp", "bak", "orig", "pyc", "tsbuildinfo", "hprof"];

/// The line of `.gitignore` that covers `path` and nothing the team commits or works on. `left`:
/// everything that was left out, which shows what a folder with another name is for.
fn ignorable(state: &State, committed: &BTreeSet<&str>, left: &BTreeSet<&str>, path: &str) -> Option<String> {
    // Signs with a meaning of their own there.
    if path.contains(['*', '?', '[', ']', '\\', '\n']) || path.starts_with(['#', '!']) || path.ends_with(' ') {
        return None;
    }
    let free = |folder: &str| !committed.iter().any(|c| c.starts_with(folder));
    let (folder, name) = path.rsplit_once('/').map_or(("", path), |(f, n)| (f, n));
    let parts: Vec<&str> = folder.split('/').collect();
    if let Some(at) = parts.iter().position(|p| MADE_IN.contains(&p.to_lowercase().as_str())) {
        let top = format!("{}/", parts[..=at].join("/"));
        if free(&top) {
            return Some(top);
        }
    }
    let ending = name.rsplit_once('.').map(|(_, e)| e.to_lowercase()).filter(|e| MADE_AS.contains(&e.as_str()));
    if let Some(ending) = ending.map(|e| format!(".{e}"))
        && !committed.iter().any(|c| c.ends_with(&ending))
    {
        return Some(format!("*{ending}"));
    }
    if folder.is_empty() {
        return Some(format!("/{path}"));
    }
    let own = format!("{folder}/");
    let worked_on = || {
        let mut places = state.tasks.values().flat_map(|t| &t.may_touch).filter(|p| !p.starts_with('*'));
        places.any(|p| policy::overlap(p, &format!("{own}**")))
    };
    let only_made = left.iter().filter(|l| l.starts_with(&own)).count() >= LEFT_TASKS;
    Some(if only_made && free(&own) && !worked_on() { own } else { format!("/{path}") })
}

fn covers(line: &str, path: &str) -> bool {
    match line.strip_prefix('*') {
        Some(ending) => path.ends_with(ending),
        None if line.ends_with('/') => path.starts_with(line),
        None => path == line.trim_start_matches('/'),
    }
}

/// Remembers what the Committer left out: a task only keeps the sheet of its last hand-over.
pub(crate) fn note_left(state: &mut State, now: f64) {
    let mut found = Vec::new();
    for task in builds(state) {
        let recent = |s: &&CommitSheet| s.state != CommitState::Sorting && now - s.at_ms < LEFT_WINDOW;
        let Some(sheet) = task.sheet.as_ref().filter(recent) else { continue };
        let last = || task.candidate().filter(|k| k.at_ms >= sheet.at_ms).map(|k| k.letter.clone());
        // Nothing was handed over yet.
        let Some(candidate) = sheet.candidate.clone().or_else(last) else { continue };
        let made = |f: &&LeftFile| {
            matches!(f.reason, LeftReason::Made | LeftReason::Generated)
                && matches!(f.decision, None | Some(LeftDecision::LeftOut))
        };
        let files = sheet.left.iter().filter(made).take(LEFT_FILES).map(|f| f.file.path.clone()).collect();
        found.push(LeftBehind { task: task.card.id, candidate, at_ms: sheet.at_ms, files });
    }
    let kept = &mut state.book.health;
    kept.left.retain(|l| now - l.at_ms < LEFT_WINDOW);
    for new in found {
        match kept.left.iter_mut().find(|l| l.task == new.task && l.candidate == new.candidate) {
            // The person may have decided about some of them since.
            Some(known) => known.files = new.files,
            None if new.files.is_empty() => {}
            None => {
                kept.noted += 1;
                kept.left.push(new);
            }
        }
    }
}

/// The Committer leaves the same files out again and again.
fn left_out(state: &State, now: f64) -> Vec<Found> {
    let sheets = state.tasks.values().filter_map(|t| t.sheet.as_ref());
    let committed: BTreeSet<&str> =
        sheets.flat_map(|s| &s.commits).flat_map(|k| &k.files).map(|f| f.path.as_str()).collect();
    let recent = || state.book.health.left.iter().filter(|l| now - l.at_ms < LEFT_WINDOW);
    let every: BTreeSet<&str> = recent().flat_map(|l| &l.files).map(String::as_str).collect();
    let mut by_line: BTreeMap<String, Vec<(&LeftBehind, Vec<&str>)>> = BTreeMap::new();
    for left in recent() {
        let mut lines: BTreeMap<String, Vec<&str>> = BTreeMap::new();
        for file in &left.files {
            if let Some(line) = ignorable(state, &committed, &every, file) {
                lines.entry(line).or_default().push(file);
            }
        }
        for (line, files) in lines {
            by_line.entry(line).or_default().push((left, files));
        }
    }
    let mut out = Vec::new();
    for (pattern, mut all) in by_line {
        let tasks: BTreeSet<u32> = all.iter().map(|(l, _)| l.task).collect();
        if tasks.len() < LEFT_TASKS && all.len() < LEFT_OFTEN {
            continue;
        }
        all.sort_by(|a, b| b.0.at_ms.total_cmp(&a.0.at_ms));
        // One line for each task, with what its last hand-over left.
        let mut told = BTreeSet::new();
        let last = all.iter().filter(|(l, _)| told.insert(l.task)).take(LINES);
        let evidence = last
            .map(|(l, files)| {
                let name = files[0].rsplit('/').next().unwrap_or(files[0]);
                let more = if files.len() > 1 { format!(" and {} more", files.len() - 1) } else { String::new() };
                HealthEvidence {
                    text: format!("Left out `{name}`{more}"),
                    task: Some(l.task),
                    at_ms: l.at_ms,
                    failed: false,
                    ms: None,
                }
            })
            .collect();
        out.push(found(
            Pattern::new(HealthKind::LeftOut, pattern.clone()),
            Fix::Ignore { pattern: pattern.clone() },
            Told {
                about: HealthAbout::LeftOut { pattern: pattern.clone(), times: all.len() as u32 },
                times: all.len(),
                since_ms: first(all.iter().map(|(l, _)| l.at_ms)),
                average_ms: None,
                evidence,
                counted: part(tasks.len(), all.len()),
                cause: format!(
                    "Files like `{pattern}` are left out of each commit, and they show as changes in every worktree."
                ),
                proposal: format!("Add `{pattern}` to `.gitignore`, as its own commit with the next task."),
                tasks,
            },
        ));
    }
    out
}

/// Whether a task has the commit that adds `pattern` to `.gitignore`; with `landed`, whether that
/// task is done.
pub(crate) fn ignored(state: &State, pattern: &str, landed: bool) -> bool {
    let subject = format!("Ignore {pattern}");
    let there = |t: &&TaskRecord| !t.is_aside() && (!landed || t.card.state == TaskState::Done);
    let sheets = state.tasks.values().filter(there).filter_map(|t| t.sheet.as_ref());
    sheets.flat_map(|s| &s.commits).any(|k| k.subject.ends_with(&subject))
}

/// Every pattern the record shows now, also those that were answered. What costs the most work
/// comes first.
pub(crate) fn patterns(state: &State, now: f64) -> Vec<Found> {
    // The moment itself belongs to it.
    let (from, to) = (now - WINDOW, now + 1.0);
    let mut out = same_failure(state, from, to);
    out.extend(sent_back(state, from, to));
    out.extend(tool(state, from, to));
    out.extend(stopped(state, from, to));
    out.extend(asked(state, from, to));
    out.extend(waiting(state, from, to));
    out.extend(refused(state, from, to));
    out.extend(left_out(state, now));
    out
}

/// The patterns nobody has answered: what waits in Health, for its page and for whoever counts it.
pub(crate) fn open(state: &State, now: f64) -> Vec<Found> {
    let kept = &state.book.health;
    let mut out = patterns(state, now);
    out.retain(|f| {
        !kept.answers.iter().any(|a| a.holds(now) && a.pattern.is(&f.pattern))
            && !kept.rules.iter().any(|r| in_effect(state, r) && r.pattern.is(&f.pattern))
    });
    out
}

pub(crate) fn known(told: &[Pattern], pattern: &Pattern) -> bool {
    told.iter().any(|p| p.is(pattern))
}

pub(crate) fn put_off(state: &State, now: f64) -> impl Iterator<Item = &Answer> {
    state.book.health.answers.iter().filter(move |a| !a.refused && a.holds(now))
}

// ---------------------------------------------------------------------------------------------
// Before and since

/// Whether what was agreed still is as it was agreed: somebody may have changed it elsewhere.
pub(crate) fn in_effect(state: &State, rule: &Rule) -> bool {
    match &rule.fix {
        Fix::Check { .. } => state.ledger.checks.iter().any(|c| c.id == rule.id),
        Fix::Rule { .. } => state.book.lessons.iter().any(|l| Some(&l.id) == rule.lesson.as_ref() && !l.retired),
        Fix::Member { role, count } => state.team.iter().any(|s| s.role == *role && s.count >= *count),
        Fix::Access { .. } => true,
        Fix::Skill { skill, .. } => state.skills.iter().any(|s| s.id == *skill && !s.enabled),
        Fix::Ignore { pattern } => state.book.health.ignore.contains(pattern),
    }
}

/// Counts a pattern in a stretch of time. `new`: only in tasks that began in it, for what is told
/// or added when a task begins.
pub(crate) fn measure(state: &State, pattern: &Pattern, from: f64, to: f64, new: bool) -> HealthMeasure {
    let counts = |t: &u32| !new || state.tasks.get(t).and_then(|t| t.started_ms).is_some_and(|s| s >= from);
    let of_tasks = |hits: BTreeSet<u32>, of: BTreeSet<u32>| {
        let hits = hits.iter().filter(|t| counts(t)).count() as u32;
        HealthMeasure { hits, of: (of.iter().filter(|t| counts(t)).count() as u32).max(hits), ms: None }
    };
    let stops = |kinds: &[IncidentKind]| incidents(state, kinds, from, to);
    match pattern.kind {
        HealthKind::SameFailure => {
            let named = words(&pattern.subject);
            let all = failures(state, from, to);
            let hits = all.iter().filter(|f| alike(&named, &words(f.what))).map(|f| f.task).collect();
            of_tasks(hits, judged(state, from, to))
        }
        HealthKind::SentBack => {
            let mut by_task: BTreeMap<u32, usize> = BTreeMap::new();
            for f in failures(state, from, to) {
                *by_task.entry(f.task).or_default() += 1;
            }
            let hits = by_task.into_iter().filter(|(_, n)| *n >= OFTEN_BACK).map(|(t, _)| t);
            of_tasks(hits.collect(), judged(state, from, to))
        }
        HealthKind::Stopped => {
            let hits = stops(&[IncidentKind::Silent, IncidentKind::Stuck]).iter().map(|i| i.task).collect();
            of_tasks(hits, worked(state, from, to))
        }
        HealthKind::Tool => {
            let named = words(&pattern.subject);
            let all = stops(&[IncidentKind::Environment]);
            let hits = all.iter().filter(|i| alike(&named, &words(&i.what))).map(|i| i.task).collect();
            of_tasks(hits, worked(state, from, to))
        }
        HealthKind::LeftOut => {
            let there = |l: &&LeftBehind| l.at_ms >= from && l.at_ms < to;
            let all = state.book.health.left.iter().filter(there);
            let hits = all.filter(|l| l.files.iter().any(|f| covers(&pattern.subject, f))).map(|l| l.task).collect();
            of_tasks(hits, worked(state, from, to))
        }
        HealthKind::Waiting => {
            let role = state.team.iter().map(|s| s.role).find(|r| word(*r) == pattern.subject);
            let waits = role.map(|r| retro::waits_for(state, r, None, from, to)).unwrap_or_default();
            let ms = (!waits.is_empty()).then(|| average(&waits));
            HealthMeasure { hits: waits.len() as u32, of: waits.len() as u32, ms }
        }
        HealthKind::Asked | HealthKind::Refused => {
            let mut parts = pattern.subject.splitn(3, '|');
            let (role, action, target) =
                (parts.next().unwrap_or_default(), parts.next().unwrap_or_default(), parts.next().unwrap_or_default());
            let same = |g: &&Grant| {
                g.asked_ms >= from
                    && g.asked_ms < to
                    && g.answered_ms != Some(g.asked_ms)
                    && g.action.eq_ignore_ascii_case(action)
                    && (g.target == target || policy::is_edit(action) && policy::within(&g.target, target))
                    && (role.is_empty() || role_of(state, &g.by).is_some_and(|r| word(r) == role))
            };
            if pattern.kind == HealthKind::Refused {
                let hits = state.grants.iter().filter(same).map(|g| g.task).collect();
                return of_tasks(hits, worked(state, from, to));
            }
            let person = |g: &&Grant| g.answered_by.as_deref() == Some("You") || g.state == GrantState::Escalated;
            let asked = state.grants.iter().filter(same).filter(person).count() as u32;
            // Given at once under what was agreed: needed, and nobody was asked.
            let needed = state.grants.iter().filter(|g| {
                g.answered_by.as_deref() == Some("Factory")
                    && g.asked_ms >= from
                    && g.asked_ms < to
                    && g.action.eq_ignore_ascii_case(action)
                    && (g.target == target || policy::is_edit(action) && policy::within(&g.target, target))
                    && role_of(state, &g.by).is_some_and(|r| word(r) == role)
            });
            HealthMeasure { hits: asked, of: asked + needed.count() as u32, ms: None }
        }
    }
}

/// How a pattern stood before it is answered.
pub(crate) fn before(state: &State, pattern: &Pattern, now: f64) -> HealthMeasure {
    measure(state, pattern, now - WINDOW, now + 1.0, false)
}

/// Finished tasks that began in this time, and how many of them were sent back.
fn finished(state: &State, from: f64, to: f64, paths: &[String]) -> HealthMeasure {
    let there = |t: &&TaskRecord| {
        t.done_ms.is_some()
            && t.started_ms.is_some_and(|s| s >= from && s < to)
            && (paths.is_empty() || paths.iter().any(|a| t.may_touch.iter().any(|b| policy::overlap(a, b))))
    };
    let all: Vec<&TaskRecord> = builds(state).filter(there).collect();
    HealthMeasure { hits: all.iter().filter(|t| retro::came_back(t)).count() as u32, of: all.len() as u32, ms: None }
}

/// Where something in effect is kept.
#[derive(Clone, Copy)]
pub(crate) enum Origin<'a> {
    Change(&'a Rule),
    Proposal(&'a RetroProposal),
    Lesson(&'a Lesson),
}

/// Something in effect, without what came of it.
pub(crate) struct InEffect<'a> {
    /// [`HealthRule::id`].
    pub id: &'a str,
    pub origin: Origin<'a>,
    /// Exactly what agents read.
    pub text: String,
    pub by: &'a str,
    pub at_ms: f64,
    pub words: Option<&'a Words>,
}

impl InEffect<'_> {
    pub fn name(&self) -> Option<String> {
        let given = self.words.and_then(|w| w.name.clone());
        given.or_else(|| match self.origin {
            Origin::Change(r) => r.fix.name(),
            _ => None,
        })
    }

    pub fn group(&self) -> RuleGroup {
        let permits = match self.origin {
            Origin::Change(r) => matches!(r.fix, Fix::Access { .. }),
            Origin::Proposal(p) => retro::permits(&p.id),
            Origin::Lesson(_) => false,
        };
        let usual = if permits { RuleGroup::Hands } else { RuleGroup::Work };
        self.words.and_then(|w| w.group).unwrap_or(usual)
    }

    /// Since when it has the words it has now.
    pub fn since(&self) -> f64 {
        self.words.and_then(|w| w.reworded_ms).unwrap_or(self.at_ms)
    }

    /// Where it applies; everywhere when empty.
    pub fn paths(&self) -> &[String] {
        match self.origin {
            Origin::Change(r) => match &r.fix {
                Fix::Check { paths, .. } | Fix::Rule { paths, .. } => paths,
                _ => &[],
            },
            Origin::Proposal(_) => &[],
            Origin::Lesson(l) => &l.paths,
        }
    }

    fn tasks(&self) -> BTreeSet<u32> {
        match self.origin {
            Origin::Change(r) => r.tasks.iter().copied().collect(),
            Origin::Proposal(p) => p.from.iter().copied().collect(),
            Origin::Lesson(l) => l.task.into_iter().collect(),
        }
    }
}

/// Everything in effect, the newest first.
pub(crate) fn in_force(state: &State) -> Vec<InEffect<'_>> {
    let kept = &state.book.health;
    let words = |id: &str| kept.words.iter().find(|w| w.rule == id);
    let said = |words: Option<&Words>| words.and_then(|w| w.text.clone());
    let mut out: Vec<InEffect<'_>> = Vec::new();
    for r in kept.rules.iter().filter(|r| in_effect(state, r)) {
        let words = words(&r.id);
        let text = said(words).unwrap_or_else(|| r.fix.words());
        out.push(InEffect { id: &r.id, origin: Origin::Change(r), text, by: "You", at_ms: r.at_ms, words });
    }
    for look_back in &state.retros {
        for p in look_back.proposals.iter().filter(|p| p.approved == Some(true)) {
            let words = words(&p.id);
            out.push(InEffect {
                id: &p.id,
                origin: Origin::Proposal(p),
                text: said(words).or_else(|| retro::told(state, &p.id)).unwrap_or_else(|| p.title.clone()),
                by: if state.changes.iter().any(|c| c.id == p.id) { "Lead" } else { "You" },
                at_ms: words.and_then(|w| w.decided_ms).unwrap_or(look_back.to_ms),
                words,
            });
        }
    }
    let agreed: BTreeSet<&String> = kept.rules.iter().filter_map(|r| r.lesson.as_ref()).collect();
    for l in state.book.lessons.iter().filter(|l| !l.retired && l.by != "Factory" && !agreed.contains(&l.id)) {
        let words = words(&l.id);
        out.push(InEffect {
            id: &l.id,
            origin: Origin::Lesson(l),
            text: l.text.clone(),
            by: &l.by,
            at_ms: l.at_ms,
            words,
        });
    }
    out.sort_by(|a, b| b.at_ms.total_cmp(&a.at_ms));
    out
}

/// The name and wordings of a rule, to change them.
pub(crate) fn words_mut<'a>(state: &'a mut State, rule: &str) -> &'a mut Words {
    let all = &mut state.book.health.words;
    let at = all.iter().position(|w| w.rule == rule).unwrap_or_else(|| {
        all.push(Words { rule: rule.into(), ..Words::default() });
        all.len() - 1
    });
    &mut all[at]
}

/// What waits for the person, the newest first, with the words each rule has now.
pub(crate) fn proposals(state: &State) -> Vec<RuleProposal> {
    let waiting = &state.book.health.proposals;
    if waiting.is_empty() {
        return Vec::new();
    }
    let now = in_force(state);
    let shown = |p: &RuleProposal| match &p.rule {
        None => Some(p.clone()),
        Some(rule) => {
            let rule = now.iter().find(|e| e.id == rule)?;
            Some(RuleProposal { before: Some(rule.text.clone()), ..p.clone() })
        }
    };
    waiting.iter().rev().filter_map(shown).collect()
}

/// Everything in effect with what came of it, the newest first.
pub(crate) fn rules(state: &State, now: f64) -> Vec<HealthRule> {
    let to = now + 1.0;
    let ran = |from: f64| {
        let began = |t: &&TaskRecord| !t.is_mirror() && t.started_ms.is_some_and(|s| s >= from);
        state.tasks.values().filter(began).count() as u32
    };
    let shown = |e: InEffect<'_>| {
        let from = e.since();
        let suggested = !matches!(e.origin, Origin::Lesson(_)) || e.words.is_some_and(|w| w.suggested);
        let (source, about, title, before, since) = match e.origin {
            Origin::Change(r) => {
                // Another member and an access help the work that has begun as well.
                let new = !matches!(r.fix, Fix::Member { .. } | Fix::Access { .. });
                let since = measure(state, &r.pattern, from, to, new);
                (HealthSource::Change, r.about.clone(), r.title.clone(), r.before.clone(), since)
            }
            Origin::Proposal(p) => {
                let before = finished(state, e.at_ms - WINDOW, e.at_ms, &[]);
                (HealthSource::Proposal, None, p.title.clone(), before, finished(state, from, to, &[]))
            }
            Origin::Lesson(l) => {
                let since = if e.words.is_some_and(|w| w.name.is_some()) {
                    // It is told to everybody, so nobody notes who was.
                    finished(state, from, to, &l.paths)
                } else {
                    let reworded = e.words.and_then(|w| w.reworded_ms);
                    let began = |t: &&u32| {
                        let started = state.tasks.get(*t).and_then(|t| t.started_ms);
                        reworded.is_none_or(|at| started.is_some_and(|s| s >= at))
                    };
                    part(l.came_back.iter().filter(began).count(), l.given.iter().filter(began).count())
                };
                let before = finished(state, l.at_ms - WINDOW, l.at_ms, &l.paths);
                (HealthSource::Lesson, None, l.text.clone(), before, since)
            }
        };
        HealthRule {
            id: e.id.to_owned(),
            source,
            about,
            title,
            by: e.by.to_owned(),
            at_ms: e.at_ms,
            tasks: e.tasks().into_iter().collect(),
            before,
            since,
            name: e.name(),
            group: Some(e.group()),
            suggested_by: suggested.then(|| "Lead".into()),
            ran_under: Some(ran(from)),
            reworded_ms: e.words.and_then(|w| w.reworded_ms),
            earlier: e.words.map(|w| w.earlier.clone()).unwrap_or_default(),
            text: Some(e.text),
        }
    };
    in_force(state).into_iter().map(shown).collect()
}

// ---------------------------------------------------------------------------------------------
// Put right without asking

/// Whether what went wrong in this incident is over.
fn recovered(state: &State, i: &Incident) -> bool {
    let Some(task) = state.tasks.get(&i.task) else { return false };
    let held = task.card.hold.as_ref().map(|h| h.reason);
    match i.kind {
        IncidentKind::Silent | IncidentKind::Crashed => {
            held != Some(HoldReason::FailedRestarts) && task.failed_restarts == 0
        }
        IncidentKind::Environment => {
            held != Some(HoldReason::MissingRunner) && task.checks.iter().all(|c| c.state != CheckState::NoRunner)
        }
        IncidentKind::NotStarted | IncidentKind::NotMerged => {
            held != Some(HoldReason::FailedRestarts)
                && !state.book.trouble.contains_key(&i.task)
                && match i.kind {
                    IncidentKind::NotMerged => task.landing.as_ref().is_some_and(|l| l.at_ms >= i.at_ms),
                    _ => task.workspace.state != WorkspaceState::None || !task.candidates.is_empty(),
                }
        }
        IncidentKind::Recreated => task.workspace.state == WorkspaceState::Ready,
        // Somebody had to help.
        IncidentKind::Stuck => false,
    }
}

fn repairs(state: &State, from: f64, to: f64) -> Vec<HealthRepair> {
    use HealthRepairKind as R;
    use IncidentKind as K;
    let mut out = Vec::new();
    for (kind, shown) in [
        (K::Silent, R::Silent),
        (K::Crashed, R::Crashed),
        (K::Environment, R::Environment),
        (K::NotStarted, R::NotStarted),
        (K::NotMerged, R::NotMerged),
        (K::Recreated, R::Recreated),
    ] {
        let mut all = incidents(state, &[kind], from, to);
        all.retain(|i| recovered(state, i));
        let texts: Vec<&str> = all.iter().map(|i| i.what.as_str()).collect();
        // The causes are told apart where a tool gave them; the rest is one thing.
        let groups = match kind {
            K::Environment | K::NotStarted | K::NotMerged => groups(&texts),
            _ => vec![(0..all.len()).collect()],
        };
        for mut group in groups.into_iter().filter(|g| !g.is_empty()) {
            group.sort_unstable();
            let those: Vec<&Incident> = group.iter().map(|i| &all[*i]).collect();
            let last = those[those.len() - 1];
            let role = |i: &Incident| i.member.as_deref().and_then(|m| role_of(state, m));
            let tasks: BTreeSet<u32> = those.iter().map(|i| i.task).collect();
            out.push(HealthRepair {
                id: format!("{kind:?}-{}", &digest(&last.what)[..12]).to_lowercase(),
                kind: shown,
                role: role(last).filter(|r| those.iter().all(|i| role(i) == Some(*r))),
                at_ms: those.iter().map(|i| i.at_ms).collect(),
                tasks: tasks.into_iter().collect(),
                detail: last.what.clone(),
                lesson: None,
            });
        }
    }
    // What it drew itself is told until it is forgotten, whenever that was.
    for l in state.book.lessons.iter().filter(|l| l.by == "Factory" && !l.retired) {
        out.push(HealthRepair {
            id: l.id.clone(),
            kind: R::Learned,
            role: None,
            at_ms: vec![l.at_ms],
            tasks: l.task.into_iter().collect(),
            detail: l.paths.join(", "),
            lesson: Some(HealthLesson {
                id: l.id.clone(),
                text: l.text.clone(),
                given: l.given.len() as u32,
                came_back: l.came_back.len() as u32,
            }),
        });
    }
    let last = |r: &HealthRepair| r.at_ms.last().copied().unwrap_or_default();
    out.sort_by(|a, b| last(b).total_cmp(&last(a)));
    out
}

// ---------------------------------------------------------------------------------------------
// The view

fn numbers(state: &State, from: f64, to: f64) -> HealthNumbers {
    let within = |at: f64| at >= from && at < to;
    let done: Vec<&TaskRecord> =
        state.tasks.values().filter(|t| !t.is_mirror() && t.done_ms.is_some_and(within)).collect();
    let failures = failures(state, from, to);
    let texts: Vec<&str> = failures.iter().map(|f| f.what).collect();
    let tasks_of = |group: &Vec<usize>| group.iter().map(|i| failures[*i].task).collect::<BTreeSet<_>>().len();
    let restarts = incidents(state, &[IncidentKind::Silent, IncidentKind::Crashed], from, to);
    let waits = retro::waits_for(state, Role::Tester, None, from, to);
    let asked = |d: &&Decision| within(d.asked_ms) && d.kind != DecisionKind::Plan;
    HealthNumbers {
        done: done.len() as u32,
        first_time: done.iter().filter(|t| !retro::came_back(t)).count() as u32,
        judged: judged(state, from, to).len() as u32,
        sent_back: failures.iter().map(|f| f.task).collect::<BTreeSet<_>>().len() as u32,
        same_reason: groups(&texts).iter().map(tasks_of).max().unwrap_or(0) as u32,
        restarts: restarts.len() as u32,
        restarted: restarts.iter().map(|i| i.task).collect::<BTreeSet<_>>().len() as u32,
        waits: waits.len() as u32,
        wait_ms: average(&waits),
        longest_wait_ms: waits.iter().map(|(_, s)| s.1 - s.0).fold(0.0, f64::max),
        asked: state.decisions.iter().filter(asked).count() as u32,
        same_access: asked_person(state, from, to).values().map(Vec::len).max().unwrap_or(0) as u32,
    }
}

/// Health as the window shows it. `edges`: the borders of the parts the numbers are wanted for,
/// oldest first; suggestions and what is in effect do not depend on them.
pub fn look(state: &State, edges: &[f64], now: f64) -> IdeResult<Health> {
    let ordered = edges.windows(2).all(|w| w[0] < w[1]) && edges.iter().all(|e| e.is_finite());
    if !(2..=32).contains(&edges.len()) || !ordered {
        return Err(IdeError::invalid("The parts of the time must follow each other"));
    }
    let (from, to) = (edges[0], edges[edges.len() - 1]);
    // What still waits has waited until now, not until the end of the week.
    let part = |a: f64, b: f64| numbers(state, a, b.min(now + 1.0).max(a));
    Ok(Health {
        total: part(from, to),
        parts: edges.windows(2).map(|w| part(w[0], w[1])).collect(),
        suggestions: open(state, now).into_iter().map(|f| f.suggestion).collect(),
        repairs: repairs(state, from, to),
        rules: rules(state, now),
        put_off: put_off(state, now)
            .map(|a| HealthSuggestion { put_off_ms: Some(a.at_ms), ..a.suggestion.clone() })
            .collect(),
        kept_in: format!("{}/{FILE}", policy::AGREEMENT),
        kept: learned(state).is_some(),
        proposals: proposals(state),
        spent: crate::limits::spend_by_role(state, from, to),
    })
}

/// `learned.md`: what holds in this project because of what happened in it. Numbers stay out of
/// it, so that the file changes only with what was agreed. `None` while there is nothing.
pub(crate) fn learned(state: &State) -> Option<String> {
    let place = |paths: &[String]| if paths.is_empty() { String::new() } else { format!(" In {}.", paths.join(", ")) };
    let (mut agreed, mut written) = (Vec::new(), Vec::new());
    for e in in_force(state).iter().rev() {
        let name = e.name().map(|n| format!("**{n}**: ")).unwrap_or_default();
        let tasks = e.tasks();
        let from = if tasks.is_empty() { String::new() } else { format!(" Because of {}.", refs(&tasks)) };
        let line = format!("{name}{}{} ({}){from}", e.text, place(e.paths()), day(e.at_ms));
        let of_team = matches!(e.origin, Origin::Lesson(_)) && e.by != "You";
        if of_team { written.push(line) } else { agreed.push(line) }
    }
    let drawn = state.book.lessons.iter().filter(|l| !l.retired && l.by == "Factory");
    let drawn: Vec<String> = drawn.map(|l| format!("{}{}", l.text, place(&l.paths))).collect();
    let not_wanted: Vec<String> =
        state.book.health.answers.iter().filter(|a| a.refused).map(|a| a.proposal.clone()).collect();
    let parts = [
        ("Agreed", agreed),
        ("Written down by the team", written),
        ("Drawn from work that came back", drawn),
        ("Not wanted", not_wanted),
    ];
    if parts.iter().all(|(_, lines)| lines.is_empty()) {
        return None;
    }
    let mut out = String::from(
        "# What this project learned\n\nOpenIDEA writes this file; change it in Health. Every agent reads the \
         rules when it starts, and what was drawn from work that came back where it applies.\n",
    );
    for (title, lines) in parts.into_iter().filter(|(_, lines)| !lines.is_empty()) {
        out.push_str(&format!("\n## {title}\n"));
        for line in lines {
            // One line each: a change shows what was learned.
            out.push_str(&format!("- {}\n", line.split_whitespace().collect::<Vec<_>>().join(" ")));
        }
    }
    Some(out)
}

/// The suggestion to have one more of a role, for tests of what comes of it.
#[cfg(test)]
pub(crate) fn one_more(state: &State, role: Role, now: f64) -> Found {
    let count = state.team.iter().find(|s| s.role == role).map_or(0, |s| s.count);
    let told = Told {
        about: HealthAbout::Waiting { role, count, days: 1, most: 1 },
        times: 0,
        since_ms: now,
        average_ms: None,
        tasks: BTreeSet::new(),
        evidence: Vec::new(),
        counted: part(0, 0),
        cause: String::new(),
        proposal: "One more".into(),
    };
    found(Pattern::new(HealthKind::Waiting, word(role)), Fix::Member { role, count: count + 1 }, told)
}

#[cfg(test)]
mod tests;
