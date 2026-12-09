//! Parsing recorded Azure DevOps responses (names and addresses replaced by placeholders).

use ide_azure_devops::api::parse_pr_list;
use ide_azure_devops::model::wire;
use ide_azure_devops::{AdoIdentity, AdoPrStatus};

const REPO_WEB_URL: &str = "https://dev.azure.com/RALandingZone/IntegrationCertmngr/_git/IntegrationCertmngr";

#[test]
fn parses_a_pull_request_list() {
    let list: wire::List<wire::PullRequest> = serde_json::from_str(include_str!("fixtures/pr_list.json")).unwrap();
    let prs = parse_pr_list(list, REPO_WEB_URL);
    assert_eq!(prs.len(), 3);

    let first = &prs[0];
    assert_eq!(first.id, 8183);
    assert_eq!(first.title, "[BE] CRT-511 Add pagination to the scope list");
    assert_eq!(first.author.display_name, "Author One");
    assert_eq!(first.source_branch, "feature/CRT-511-scope-pagination");
    assert_eq!(first.target_branch, "main");
    assert_eq!(first.status, AdoPrStatus::Active);
    assert!(!first.is_draft);
    assert_eq!(first.merge_status.as_deref(), Some("succeeded"));
    assert_eq!(first.created_at, "2026-12-03T14:21:07.4413921Z");
    assert_eq!(first.web_url, format!("{REPO_WEB_URL}/pullrequest/8183"));
    assert_eq!(first.labels, vec!["backend"]);
    assert_eq!(first.reviewers.len(), 2);
    assert_eq!(first.reviewers[0].vote, 10);
    assert!(first.reviewers[0].is_required);
    assert!(first.reviewers[1].is_container);
    assert!(!first.reviewers[1].is_required);

    let draft = &prs[1];
    assert!(draft.is_draft);
    assert_eq!(draft.merge_status.as_deref(), Some("conflicts"));
    assert_eq!(draft.reviewers.iter().map(|r| r.vote).collect::<Vec<_>>(), vec![-5, 5]);
    assert!(draft.labels.is_empty());

    let done = &prs[2];
    assert_eq!(done.status, AdoPrStatus::Completed);
    assert_eq!(done.closed_at.as_deref(), Some("2026-11-21T10:03:12.517Z"));
    assert!(done.reviewers[0].has_declined);
}

#[test]
fn parses_the_signed_in_user_from_connection_data() {
    let data: wire::ConnectionData = serde_json::from_str(include_str!("fixtures/connection_data.json")).unwrap();
    let me: AdoIdentity = data.authenticated_user.into();
    assert_eq!(
        me,
        AdoIdentity {
            id: "6f1c2a7e-0000-4000-8000-000000000001".into(),
            display_name: "Reviewer One".into(),
            unique_name: "user@example.com".into(),
        }
    );
}

#[test]
fn parses_a_repository() {
    let r: wire::Repository = serde_json::from_str(include_str!("fixtures/repository.json")).unwrap();
    assert_eq!(r.name, "IntegrationCertmngr");
    assert_eq!(r.project.name, "IntegrationCertmngr");
    assert_eq!(r.default_branch.as_deref(), Some("refs/heads/main"));
    assert_eq!(r.web_url.as_deref(), Some(REPO_WEB_URL));
}
