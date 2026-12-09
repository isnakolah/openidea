//! Azure DevOps pull requests through the REST API: which remotes are Azure DevOps
//! repositories (`remote`), credentials from `az` or a PAT (`auth`), requests and error
//! mapping (`client`), the types the IDE shows (`model`) and the endpoints (`api`).

pub mod api;
pub mod auth;
pub mod client;
pub mod model;
pub mod remote;

pub use auth::{AdoAuthSource, AdoAzStatus, Auth, PatLookup};
pub use client::AdoClient;
pub use model::{
    AdoAuthStatus, AdoAvailability, AdoConnection, AdoIdentity, AdoPrQuery, AdoPrScope, AdoPrStatus, AdoPrSummary,
    AdoRemote, AdoReviewer,
};
pub use remote::{AdoRepoRef, parse_remote};
