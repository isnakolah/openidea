//! The software factory of one project: a durable record of tasks, the team that works on them,
//! the checks that let work through, the decisions that wait for the person, versions, limits and
//! the design book.
//!
//! One writer ([`Factory`]) owns the record. Every client changes it through
//! [`Factory::act`], which decides who may do what ([`policy`]), applies the change to the
//! [`state::State`] ([`engine`]) and stores it with its events and the work it causes
//! ([`Effect`]) in one transaction ([`store`]). The host runs the effects and reports back, so a
//! crash at any point loses at most the step that was running.
//!
//! This crate knows nothing about games, web pages or services: see [`model::FactoryKind`].

pub mod brief;
mod briefing;
pub mod change;
pub mod commits;
pub mod design;
pub mod engine;
mod factory;
pub mod files;
pub mod health;
pub mod kinds;
pub mod limits;
pub mod line;
pub mod memory;
pub mod model;
pub mod models;
pub mod network;
pub mod policy;
pub mod repositories;
pub mod retro;
pub mod secrets;
pub mod setup;
pub mod skills;
pub mod standup;
pub mod state;
pub mod store;
pub mod usage;

pub use brief::{
    Brief, BriefChange, BriefEvidence, BriefEvidenceKind, BriefKept, BriefQuestion, BriefRow, BriefState, BriefStep,
    LandingWay, NewBrief, Verdict, WhyWaits,
};
pub use change::{CandidateFacts, Change, FileChange, KeptProof};
pub use factory::{Factory, FactoryPaths, KeptRecord};
pub use model::*;
pub use network::*;
pub use state::{Actor, Effect, EffectKind, EffectOutcome, KeptOverview, SheetMove, State, TaskRecord};
