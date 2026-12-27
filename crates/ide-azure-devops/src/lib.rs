//! Azure DevOps pull requests through the REST API: which remotes are Azure DevOps
//! repositories (`remote`), credentials from `az` or a PAT (`auth`), requests and error
//! mapping (`client`), the types the IDE shows (`model`), the endpoints (`api`), pipeline runs
//! and approvals (`pipelines`) and the local git work for pull requests (`git`). Debug builds
//! can talk to a stand-in on this machine (`stand_in`).

pub mod api;
pub mod auth;
pub mod client;
pub mod endpoints;
pub mod git;
pub mod model;
pub mod pipelines;
pub mod remote;
pub mod run_detail;
mod stand_in;

pub use auth::{AdoAuthSource, AdoAzStatus, Auth, PatLookup, SecretSource};
pub use client::AdoClient;
pub use model::{
    AdoApproval, AdoAuthStatus, AdoAvailability, AdoChangeKind, AdoCheckState, AdoComment, AdoCommentKind,
    AdoConnection, AdoIdentity, AdoIteration, AdoLineRange, AdoNewPr, AdoNewThread, AdoPolicyCheck, AdoPrChange,
    AdoPrChecks, AdoPrCommit, AdoPrDetails, AdoPrQuery, AdoPrScope, AdoPrStatus, AdoPrSummary, AdoRecordKind,
    AdoRecordState, AdoRemote, AdoReviewer, AdoRun, AdoRunResult, AdoRunStatus, AdoStatusCheck, AdoThread,
    AdoThreadAnchor, AdoThreadStatus, AdoTimelineRecord, AdoWorkItem,
};
pub use remote::{AdoRepoRef, parse_remote};
