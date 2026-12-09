//! What the commands return (camelCase, `specta::Type`), and the Azure DevOps JSON they are
//! read from (`wire`).

use crate::auth::{AdoAuthSource, AdoAzStatus};
use crate::remote::AdoRepoRef;
use serde::{Deserialize, Serialize};
use specta::Type;

/// A person or group on Azure DevOps.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoIdentity {
    pub id: String,
    pub display_name: String,
    /// The sign-in name (usually an email address); empty when Azure DevOps sends none.
    pub unique_name: String,
}

/// An Azure DevOps remote of a project repository.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoRemote {
    /// Root of the project's git repository the remote belongs to.
    pub root: String,
    /// Git remote name (`origin`).
    pub remote: String,
    pub url: String,
    pub repo: AdoRepoRef,
}

/// The repository pull requests are listed for, and who is signed in.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoConnection {
    pub org: String,
    pub project: String,
    pub project_id: String,
    pub repo: String,
    pub repo_id: String,
    /// The repository's page (`https://dev.azure.com/{org}/{project}/_git/{repo}`).
    pub web_url: String,
    /// `main`, without `refs/heads/`.
    pub default_branch: Option<String>,
    pub me: AdoIdentity,
    pub auth: AdoAuthSource,
}

/// Whether pull requests can be shown for the project, and why not.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AdoAvailability {
    Ready {
        connection: Box<AdoConnection>,
    },
    /// The repository has no Azure DevOps remote.
    NoRemote,
    /// Neither `az` nor a PAT can supply a credential.
    NoAuth {
        message: String,
    },
    /// Azure DevOps rejected the credential.
    Unauthorized {
        message: String,
    },
    Error {
        message: String,
    },
}

/// The credentials available for an organization (Settings › Version Control › Azure DevOps).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoAuthStatus {
    pub az: AdoAzStatus,
    pub pat_saved: bool,
    /// `AZURE_DEVOPS_EXT_PAT` is set.
    pub env_pat: bool,
}

/// Which pull requests a list shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoPrScope {
    /// Active, created by the signed-in user.
    Mine,
    /// Active, with the signed-in user as a reviewer.
    ReviewRequested,
    Active,
    Completed,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoPrQuery {
    pub scope: AdoPrScope,
    pub skip: u32,
    pub top: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoPrStatus {
    Active,
    Completed,
    Abandoned,
    NotSet,
}

/// A reviewer and their vote: 10 approved, 5 approved with suggestions, 0 no vote,
/// -5 waiting for the author, -10 rejected.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoReviewer {
    pub identity: AdoIdentity,
    pub vote: i8,
    pub is_required: bool,
    pub has_declined: bool,
    /// A group (a team) rather than a person.
    pub is_container: bool,
}

/// A pull request as lists show it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoPrSummary {
    pub id: u32,
    pub title: String,
    pub author: AdoIdentity,
    /// Without `refs/heads/`.
    pub source_branch: String,
    pub target_branch: String,
    pub status: AdoPrStatus,
    pub is_draft: bool,
    pub merge_status: Option<String>,
    pub created_at: String,
    pub closed_at: Option<String>,
    pub reviewers: Vec<AdoReviewer>,
    pub labels: Vec<String>,
    /// The pull request's page.
    pub web_url: String,
}

/// The branch name of `refs/heads/{name}`; other refs as they are.
pub fn branch_name(r: &str) -> String {
    r.strip_prefix("refs/heads/").unwrap_or(r).to_owned()
}

/// Azure DevOps' JSON.
pub mod wire {
    use serde::Deserialize;

    #[derive(Deserialize)]
    pub struct List<T> {
        pub value: Vec<T>,
    }

    #[derive(Clone, Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct IdentityRef {
        pub id: String,
        pub display_name: String,
        pub unique_name: String,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct Reviewer {
        pub id: String,
        pub display_name: String,
        pub unique_name: String,
        pub vote: i32,
        pub is_required: bool,
        pub has_declined: bool,
        pub is_container: bool,
    }

    #[derive(Deserialize, Default)]
    #[serde(default)]
    pub struct Label {
        pub name: String,
        pub active: Option<bool>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct PullRequest {
        pub pull_request_id: u32,
        #[serde(default)]
        pub title: String,
        #[serde(default)]
        pub created_by: IdentityRef,
        #[serde(default)]
        pub source_ref_name: String,
        #[serde(default)]
        pub target_ref_name: String,
        #[serde(default)]
        pub status: String,
        #[serde(default)]
        pub is_draft: bool,
        pub merge_status: Option<String>,
        #[serde(default)]
        pub creation_date: String,
        pub closed_date: Option<String>,
        #[serde(default)]
        pub reviewers: Vec<Reviewer>,
        #[serde(default)]
        pub labels: Vec<Label>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct ProjectRef {
        pub id: String,
        pub name: String,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct Repository {
        pub id: String,
        pub name: String,
        pub project: ProjectRef,
        pub default_branch: Option<String>,
        pub web_url: Option<String>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct ConnectionData {
        pub authenticated_user: ConnectionUser,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct ConnectionUser {
        pub id: String,
        #[serde(default)]
        pub provider_display_name: String,
        #[serde(default)]
        pub custom_display_name: Option<String>,
        #[serde(default)]
        pub properties: serde_json::Value,
    }
}

impl From<wire::IdentityRef> for AdoIdentity {
    fn from(w: wire::IdentityRef) -> Self {
        Self { id: w.id, display_name: w.display_name, unique_name: w.unique_name }
    }
}

impl From<wire::ConnectionUser> for AdoIdentity {
    fn from(w: wire::ConnectionUser) -> Self {
        // `properties.Account.$value` is the sign-in name.
        let unique_name =
            w.properties.pointer("/Account/$value").and_then(|v| v.as_str()).unwrap_or_default().to_owned();
        let display_name = w.custom_display_name.filter(|n| !n.is_empty()).unwrap_or(w.provider_display_name);
        Self { id: w.id, display_name, unique_name }
    }
}

impl AdoPrStatus {
    fn parse(s: &str) -> Self {
        match s {
            "active" => Self::Active,
            "completed" => Self::Completed,
            "abandoned" => Self::Abandoned,
            _ => Self::NotSet,
        }
    }
}

impl AdoPrSummary {
    /// `repo_web_url`: the repository's page, which pull request pages hang off.
    pub fn from_wire(w: wire::PullRequest, repo_web_url: &str) -> Self {
        Self {
            id: w.pull_request_id,
            web_url: format!("{}/pullrequest/{}", repo_web_url.trim_end_matches('/'), w.pull_request_id),
            title: w.title,
            author: w.created_by.into(),
            source_branch: branch_name(&w.source_ref_name),
            target_branch: branch_name(&w.target_ref_name),
            status: AdoPrStatus::parse(&w.status),
            is_draft: w.is_draft,
            merge_status: w.merge_status,
            created_at: w.creation_date,
            closed_at: w.closed_date,
            reviewers: w
                .reviewers
                .into_iter()
                .map(|r| AdoReviewer {
                    identity: AdoIdentity { id: r.id, display_name: r.display_name, unique_name: r.unique_name },
                    vote: r.vote.clamp(-10, 10) as i8,
                    is_required: r.is_required,
                    has_declined: r.has_declined,
                    is_container: r.is_container,
                })
                .collect(),
            labels: w.labels.into_iter().filter(|l| l.active != Some(false)).map(|l| l.name).collect(),
        }
    }
}
