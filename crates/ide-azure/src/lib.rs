//! A project's Azure resources for the Azure view, read with the Azure CLI's sign-in: the
//! settings file (`config`), `az` tokens and account (`auth`), requests and error mapping
//! (`client`), the types the IDE shows (`model`), and one module per area.
//!
//! Everything here only reads. Changes are `az` commands the UI shows and runs in the terminal
//! after the user confirms. Secret values are never read: Key Vault is listed by properties,
//! container app variables by name and source, and App Configuration masks what looks secret.

pub mod activity;
pub mod alerts;
pub mod appconfig;
pub mod apps;
pub mod auth;
pub mod client;
pub mod config;
pub mod cost;
mod json;
pub mod keyvault;
pub mod model;
pub mod monitor;
pub mod pim;
pub mod postgres;
pub mod registry;
pub mod resources;
pub mod servicebus;

pub use client::AzClient;
pub use config::{AzureConfig, AzureEnvironment, AzurePim};
pub use model::*;

/// `t` without its fraction of a second.
pub(crate) fn whole_seconds(t: jiff::Timestamp) -> jiff::Timestamp {
    jiff::Timestamp::from_second(t.as_second()).unwrap_or(t)
}

/// Now, as RFC 3339 to the second.
pub(crate) fn now_rfc3339() -> String {
    whole_seconds(jiff::Timestamp::now()).to_string()
}
