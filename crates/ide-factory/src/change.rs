//! One change being applied: the state it edits and what it causes. Nothing is visible to anyone
//! until [`crate::Factory`] has stored it as a whole; an error drops all of it.

use crate::model::*;
use crate::state::{Actor, Effect, EffectKind, State};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Arc;

/// A file the host recorded as proof.
#[derive(Clone, Debug, PartialEq)]
pub struct KeptProof {
    pub mime: String,
    pub bytes: f64,
    /// Last recorded. A candidate made after this can't be proven by it.
    pub at_ms: f64,
}

/// What Git says about the work a Builder hands over, read by the host, never told by the agent.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CandidateFacts {
    pub commit: String,
    /// The Git tree of that commit.
    pub tree: String,
    /// The commit of the project's branch the work left from.
    pub base: String,
    pub branch: String,
    pub files: Vec<FileChange>,
    /// Changed files that are in no commit.
    pub uncommitted: Vec<String>,
    /// See [`Change::contents`], which has them from here.
    pub contents: BTreeMap<String, String>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct FileChange {
    /// Relative to the project, with `/`.
    pub path: String,
    /// Its earlier name, when it was renamed.
    pub old_path: Option<String>,
    pub added: u32,
    pub removed: u32,
}

pub struct Change<'a> {
    pub state: &'a mut State,
    pub actor: &'a Actor,
    pub now_ms: f64,
    /// Cards it was about, for the clients.
    pub tasks: BTreeSet<u32>,
    pub effects: Vec<(Option<u32>, EffectKind)>,
    pub message: Option<String>,
    pub made: Option<String>,
    pub next: Option<String>,
    /// The card the receipt names.
    pub task: Option<u32>,
    /// Proof the host has recorded, by digest.
    pub proof: Arc<HashMap<String, KeptProof>>,
    /// The candidate a handover is about.
    pub facts: Option<CandidateFacts>,
    /// A digest of each changed file as it is now, by its path from the top of the repository. Told
    /// with a hand-over and when the commits are sorted; "" for a deleted one.
    pub contents: BTreeMap<String, String>,
    /// The ticket a linking answer names, as the host read it in the tracker.
    pub ticket: Option<Ticket>,
    /// The host stored the drawings this change names, or compared the frames in it ([`crate::Factory::draw`]).
    pub drawn: bool,
    /// The kinds the project can have.
    pub kinds: &'a [FactoryKind],
    /// Effects that have not ended yet.
    pub open: Vec<Effect>,
    /// Open effects that lost their point and need not run.
    pub dropped: BTreeSet<String>,
    /// The move of the Committer this change is the result of: its effect ends right after it.
    pub(crate) recommitted: Option<String>,
    /// Members whose task ended in this change; who gets no other one is released.
    pub(crate) freed: BTreeSet<String>,
}

impl<'a> Change<'a> {
    pub fn new(state: &'a mut State, actor: &'a Actor, now_ms: f64) -> Self {
        Self {
            state,
            actor,
            now_ms,
            tasks: BTreeSet::new(),
            effects: Vec::new(),
            message: None,
            made: None,
            next: None,
            task: None,
            proof: Arc::default(),
            facts: None,
            contents: BTreeMap::new(),
            ticket: None,
            drawn: false,
            kinds: &[],
            open: Vec::new(),
            dropped: BTreeSet::new(),
            recommitted: None,
            freed: BTreeSet::new(),
        }
    }

    pub fn touch(&mut self, task: u32) {
        self.tasks.insert(task);
    }

    /// Work for the host, stored with the change.
    pub fn effect(&mut self, task: Option<u32>, kind: EffectKind) {
        self.effects.push((task, kind));
    }

    /// Whether the host already has, or is about to get, an effect like this for `task`.
    pub fn pending(&self, task: Option<u32>, like: impl Fn(&EffectKind) -> bool) -> bool {
        self.effects.iter().any(|(t, k)| *t == task && like(k))
            || self.open.iter().any(|e| e.task == task && !self.dropped.contains(&e.id) && like(&e.kind))
    }

    /// Takes back effects of `task` that no longer make sense and were not handed out yet. One that
    /// was cut off may have moved the branch: it stays until the host has looked.
    pub fn drop_pending(&mut self, task: Option<u32>, like: impl Fn(&EffectKind) -> bool) {
        self.effects.retain(|(t, k)| *t != task || !like(k));
        for effect in &self.open {
            if effect.task == task && effect.started_ms.is_none() && !may_have_landed(effect) && like(&effect.kind) {
                self.dropped.insert(effect.id.clone());
            }
        }
    }

    /// Who acts, by the name the record shows.
    pub fn author(&self) -> String {
        match self.actor {
            Actor::Person => "You".into(),
            Actor::Member { name, .. } => name.clone(),
            Actor::Host => "Factory".into(),
        }
    }

    pub fn is_lead(&self) -> bool {
        matches!(self.actor, Actor::Member { role: Role::Lead, .. })
    }

    pub fn is_person(&self) -> bool {
        matches!(self.actor, Actor::Person)
    }
}

/// Also a push or a pull request: they may have reached the remote.
fn may_have_landed(effect: &Effect) -> bool {
    effect.interrupted
        && matches!(
            effect.kind,
            EffectKind::Integrate { .. }
                | EffectKind::RestoreVersion { .. }
                | EffectKind::OpenPullRequest { .. }
                | EffectKind::PushUpdate { .. }
                | EffectKind::Recommit { .. }
        )
}
