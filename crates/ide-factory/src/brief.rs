//! The brief of a ticket: which repositories it needs, and why. The Architect writes it before work
//! begins, and [`decide`] says whether the work may start by itself.

use crate::model::{DecisionOption, HOME, Num, RepositoryId, RepositoryWork, ipc};
use crate::network::CodePlace;
use crate::repositories::elsewhere;
use crate::state::State;
use serde::{Deserialize, Serialize};
use specta::Type;

ipc! {
    /// `Reading`: the Architect is at it. `Started`: the work began by itself. `Failed`: there is no
    /// usable brief, and the person chooses the repository.
    enum BriefState { Reading, Waits, Started, Approved, Failed }
}
ipc! {
    /// One word for each repository. `Unread`: it could not be read. `NoOwner`: something the change
    /// uses belongs to a repository nobody found.
    enum Verdict { Changes, Affected, Reuse, NotAffected, Unread, NoOwner }
}
ipc! {
    /// How several changes land. `InOrder`: as the steps say, one after the other.
    enum LandingWay { InOrder, OnTheirOwn, Together }
}
ipc! { enum BriefEvidenceKind { File, Jira, Past } }
ipc! {
    struct BriefEvidence {
        kind: BriefEvidenceKind,
        text: String,
        /// Whose file it is.
        repository: Option<RepositoryId>,
        /// The line. Its commit and digest are filled in by the host alone, once it found the line in
        /// its own copy: without both it proves nothing ([`BriefEvidence::found`]).
        at: Option<CodePlace>,
        /// `CRT-719`.
        ticket: Option<String>,
        task: Option<u32>,
    }
}
ipc! {
    struct BriefRow {
        /// `home` for home. For `NoOwner` a name of its own, until somebody says whose it is.
        repository: RepositoryId,
        name: String,
        verdict: Verdict,
        text: String,
        /// The part's title and goal, for `Changes`.
        title: Option<String>,
        goal: Option<String>,
        evidence: Vec<BriefEvidence>,
        /// The change depends on it.
        needed: bool,
        /// The person said "Go On Without".
        without: bool,
        by_you: bool,
    }
}
ipc! {
    struct BriefQuestion {
        id: String,
        text: String,
        options: Vec<DecisionOption>,
        /// The id of the option, or the person's own words.
        answer: Option<String>,
    }
}
ipc! {
    /// A part, in the order they land. `text`: what it is there for, in a few words.
    struct BriefStep { repository: RepositoryId, after: Vec<RepositoryId>, text: String }
}
ipc! {
    /// Something the factory did by itself on the way: "loyalty joined Repositories, read only". `id`
    /// is the [`crate::network::NetworkChange`] whose undo takes it back.
    struct BriefKept { id: String, text: String, undone: bool }
}
ipc! {
    struct Brief {
        state: BriefState,
        rows: Vec<BriefRow>,
        questions: Vec<BriefQuestion>,
        landing: LandingWay,
        steps: Vec<BriefStep>,
        /// The line of a brief that started by itself, with its reason.
        why: Option<String>,
        kept: Vec<BriefKept>,
        /// How many repositories were looked at for it.
        read: u32,
        #[specta(type = Num)]
        took_ms: f64,
        #[specta(type = Num)]
        at_ms: f64,
        #[specta(type = Option<Num>)]
        approved_ms: Option<f64>,
        /// Why there is none, or why the last answer to it was not possible.
        trouble: Option<String>,
        /// An answer to an older one is refused.
        revision: u32,
    }
}
ipc! {
    /// What the Architect answers: a [`Brief`] without what the engine decides.
    struct NewBrief {
        rows: Vec<BriefRow>,
        questions: Vec<BriefQuestion>,
        landing: LandingWay,
        steps: Vec<BriefStep>,
        why: Option<String>,
        read: u32,
        #[specta(type = Num)]
        took_ms: f64,
    }
}

/// What the person changes in one row of a brief.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum BriefChange {
    Verdict {
        verdict: Verdict,
    },
    /// Whose it is, for a row without an owner.
    Owner {
        repository: RepositoryId,
    },
    /// Nobody uses it any more.
    Nobody,
    /// Go on without what could not be read or found.
    Without,
    /// Another repository, as one to check.
    Add,
    TakeOut,
}

/// Why the work of a brief does not start by itself.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WhyWaits {
    /// Not one repository changes, but this many.
    Several(u32),
    /// The change depends on repositories that could not be read, by their names.
    Unread(Vec<String>),
    /// It depends on something nobody is known to own, by its name.
    NoOwner(Vec<String>),
    /// Questions without an answer.
    Questions(u32),
    /// The team does not work there yet. Alone it needs no answer about the brief: the question about the
    /// first work there is asked in its place.
    FirstWork(RepositoryId),
    /// The host found none of the lines that say it is this repository.
    NoEvidence,
}

/// What stands in the way of starting without the person. Only when it is empty the work starts by itself:
/// one repository changes, the host itself found a line in it that says so, the team works there, and
/// nothing the change depends on is open.
pub fn decide(state: &State, brief: &Brief) -> Vec<WhyWaits> {
    let mut out = Vec::new();
    let changes: Vec<&BriefRow> = brief.changes().collect();
    if changes.len() != 1 {
        out.push(WhyWaits::Several(changes.len() as u32));
    }
    let names = |verdict| brief.open_rows(verdict).map(|r| r.name.clone()).collect::<Vec<_>>();
    let (unread, no_owner) = (names(Verdict::Unread), names(Verdict::NoOwner));
    if !unread.is_empty() {
        out.push(WhyWaits::Unread(unread));
    }
    if !no_owner.is_empty() {
        out.push(WhyWaits::NoOwner(no_owner));
    }
    let questions = brief.questions.iter().filter(|q| q.answer.is_none()).count() as u32;
    if questions > 0 {
        out.push(WhyWaits::Questions(questions));
    }
    if let [row] = changes[..] {
        let works = match elsewhere(Some(&row.repository)) {
            None => true,
            Some(id) => state.repository(Some(id)).is_some_and(|r| r.work == RepositoryWork::Works),
        };
        if !works {
            out.push(WhyWaits::FirstWork(row.repository.clone()));
        }
        if !row.evidence.iter().any(|e| e.found_in(&row.repository)) {
            out.push(WhyWaits::NoEvidence);
        }
    }
    out
}

impl BriefEvidence {
    /// A line of this repository the host found in its own copy.
    pub fn found_in(&self, repository: &str) -> bool {
        self.kind == BriefEvidenceKind::File
            && self.repository.as_deref() == Some(repository)
            && self.at.as_ref().is_some_and(|at| !at.commit.is_empty() && !at.digest.is_empty())
    }
}

impl BriefQuestion {
    /// The answer in words: the option's label, or what the person wrote.
    pub fn answered(&self) -> Option<&str> {
        let answer = self.answer.as_deref()?;
        Some(self.options.iter().find(|o| o.id == answer).map_or(answer, |o| o.label.as_str()))
    }
}

impl Brief {
    /// One the Architect has yet to write.
    pub(crate) fn asked(now_ms: f64) -> Self {
        Self {
            state: BriefState::Reading,
            rows: Vec::new(),
            questions: Vec::new(),
            landing: LandingWay::InOrder,
            steps: Vec::new(),
            why: None,
            kept: Vec::new(),
            read: 0,
            took_ms: 0.0,
            at_ms: now_ms,
            approved_ms: None,
            trouble: None,
            revision: 1,
        }
    }

    /// The repositories that change.
    pub fn changes(&self) -> impl Iterator<Item = &BriefRow> {
        self.rows.iter().filter(|r| r.verdict == Verdict::Changes)
    }

    /// Those with this verdict the change depends on, and which the person has not settled.
    pub(crate) fn open_rows(&self, verdict: Verdict) -> impl Iterator<Item = &BriefRow> {
        self.rows.iter().filter(move |r| r.verdict == verdict && r.needed && !r.without)
    }

    /// Whether it still says nothing the ticket can go by.
    pub fn is_open(&self) -> bool {
        matches!(self.state, BriefState::Reading | BriefState::Waits | BriefState::Failed)
    }

    /// One step for each repository that changes, and none for another. One without a step lands last.
    pub(crate) fn put_steps_in_line(&mut self) {
        let changes: Vec<(RepositoryId, String)> =
            self.changes().map(|r| (r.repository.clone(), r.title.clone().unwrap_or_default())).collect();
        let is_one = |id: &RepositoryId| changes.iter().any(|(c, _)| c == id);
        self.steps.retain(|s| is_one(&s.repository));
        for step in &mut self.steps {
            step.after.retain(is_one);
        }
        for (repository, text) in changes {
            if self.steps.iter().any(|s| s.repository == repository) {
                continue;
            }
            let after = self.steps.iter().map(|s| s.repository.clone()).collect();
            self.steps.push(BriefStep { repository, after, text });
        }
    }

    /// Whether the steps wait for each other in a circle.
    pub(crate) fn goes_round(&self) -> bool {
        let mut left: Vec<&BriefStep> = self.steps.iter().collect();
        loop {
            let waits = |s: &&BriefStep| s.after.iter().any(|a| left.iter().any(|o| o.repository == *a));
            let next: Vec<&BriefStep> = left.iter().copied().filter(|s| waits(s)).collect();
            if next.is_empty() || next.len() == left.len() {
                return !next.is_empty();
            }
            left = next;
        }
    }
}

/// What it is called in a sentence.
pub(crate) fn name_of(state: &State, id: &str) -> String {
    let known = state.network.iter().find(|n| n.id == id && id != HOME).map(|n| n.name.clone());
    known.unwrap_or_else(|| state.repository_name(Some(id)))
}
