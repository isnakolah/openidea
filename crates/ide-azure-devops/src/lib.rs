//! Azure DevOps pull requests through the REST API: which remotes are Azure DevOps
//! repositories (`remote`), credentials from `az` or a PAT (`auth`), requests and error
//! mapping (`client`), the types the IDE shows (`model`), the endpoints (`api`) and the local
//! git work for pull requests (`git`).

pub mod api;
pub mod auth;
pub mod client;
pub mod git;
pub mod model;
pub mod remote;

pub use auth::{AdoAuthSource, AdoAzStatus, Auth, PatLookup, SecretSource};
pub use client::AdoClient;
pub use model::{
    AdoAuthStatus, AdoAvailability, AdoChangeKind, AdoCheckState, AdoComment, AdoCommentKind, AdoConnection,
    AdoIdentity, AdoIteration, AdoLineRange, AdoNewPr, AdoNewThread, AdoPolicyCheck, AdoPrChange, AdoPrChecks,
    AdoPrCommit, AdoPrDetails, AdoPrQuery, AdoPrScope, AdoPrStatus, AdoPrSummary, AdoRemote, AdoReviewer,
    AdoStatusCheck, AdoThread, AdoThreadAnchor, AdoThreadStatus, AdoWorkItem,
};
pub use remote::{AdoRepoRef, parse_remote};
