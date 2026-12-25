//! Jira Server / Data Center issues through the REST API (v2): the site and issue keys
//! (`remote`), the personal access token (`auth`), requests and error mapping (`client`), the
//! types the IDE shows (`model`), the endpoints (`api`), Jira wiki markup ↔ Markdown (`wiki`)
//! and the ticket tab's local copy of an issue (`ticket`).
//!
//! Reads go through any caller; writes (`api::transition`, `api::update_fields`,
//! `api::watch`, `comment`) are meant to run only from a user's click, never from an agent tool.
//! Two exceptions: `api::transition` also runs when the user told the factory's Lead to move a ticket,
//! and when the work on it begins or lands; and the factory makes the sub-tasks of a brief the user
//! approved (`api::create_sub_task`).

pub mod activity;
pub mod api;
pub mod auth;
pub mod client;
pub mod comment;
pub mod dossier;
pub mod model;
pub mod remote;
pub mod ticket;
pub mod wiki;

pub use activity::{JiraActivity, JiraActivityKind};
pub use auth::{Auth, PatLookup};
pub use client::JiraClient;
pub use dossier::{JiraAttachment, JiraComment, JiraDossier, JiraIssueLink, JiraWebLink};
pub use model::{
    JiraAuthStatus, JiraConversion, JiraFieldsUpdate, JiraIssue, JiraIssueRef, JiraIssueSummary, JiraLastComment,
    JiraSearchResult, JiraSection, JiraStatus, JiraSubTaskUse, JiraTransition, JiraTransitionOutcome, JiraUser,
    JiraWikiTarget,
};
pub use remote::{JiraSite, is_issue_key, normalize_issue_key};
pub use ticket::JiraTicketFile;
