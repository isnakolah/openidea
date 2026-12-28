//! Parsing recorded Azure DevOps responses (names and addresses replaced by placeholders).

use ide_azure_devops::api::parse_pr_list;
use ide_azure_devops::model::wire;
use ide_azure_devops::{AdoIdentity, AdoPrStatus};

const REPO_WEB_URL: &str = "https://dev.azure.com/Acme/Orders/_git/Orders";

#[test]
fn parses_a_pull_request_list() {
    let list: wire::List<wire::PullRequest> = serde_json::from_str(include_str!("fixtures/pr_list.json")).unwrap();
    let prs = parse_pr_list(list, REPO_WEB_URL);
    assert_eq!(prs.len(), 3);

    let first = &prs[0];
    assert_eq!(first.id, 8183);
    assert_eq!(first.title, "[BE] ORD-511 Add pagination to the order list");
    assert_eq!(first.author.display_name, "Author One");
    assert_eq!(first.source_branch, "feature/ORD-511-order-pagination");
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
    assert_eq!(r.name, "Orders");
    assert_eq!(r.project.name, "Orders");
    assert_eq!(r.default_branch.as_deref(), Some("refs/heads/main"));
    assert_eq!(r.web_url.as_deref(), Some(REPO_WEB_URL));
}

const PR_WEB_URL: &str = "https://dev.azure.com/Acme/Orders/_git/Orders/pullrequest/8768";

#[test]
fn parses_a_pull_request_with_its_commits() {
    use ide_azure_devops::AdoPrDetails;
    let w: wire::PullRequestDetails = serde_json::from_str(include_str!("fixtures/pr_get.json")).unwrap();
    let pr = AdoPrDetails::from_wire(w, REPO_WEB_URL);
    assert_eq!(pr.pr.id, 8768);
    assert_eq!(pr.pr.web_url, PR_WEB_URL);
    assert_eq!(pr.pr.source_branch, "feature/ORD-719-delivery-round-table");
    assert!(pr.description.contains("How to verify"));
    assert_eq!(pr.source_commit.as_deref(), Some("216a37c53ecee2c8104d55a34898f84cd3043785"));
    assert_eq!(pr.merge_commit.as_deref(), Some("045d9b2f6e8553a62792f120d30c19ab79bb3b0b"));
    assert!(pr.pr.reviewers.iter().all(|r| !r.identity.display_name.is_empty()));
}

#[test]
fn parses_threads_with_0_based_lines_and_links() {
    use ide_azure_devops::api::parse_threads;
    use ide_azure_devops::{AdoCommentKind, AdoThreadStatus};
    let list: wire::List<wire::Thread> = serde_json::from_str(include_str!("fixtures/pr_threads.json")).unwrap();
    let threads = parse_threads(list, PR_WEB_URL);
    assert_eq!(threads.len(), 5);
    let system: Vec<u32> = threads.iter().filter(|t| t.system).map(|t| t.id).collect();
    assert_eq!(system, vec![66910, 67103]);
    assert!(threads.iter().filter(|t| t.system).all(|t| t.anchor.is_none()));

    let open = threads.iter().find(|t| t.id == 66944).unwrap();
    assert_eq!(open.status, AdoThreadStatus::Active);
    let anchor = open.anchor.as_ref().unwrap();
    assert_eq!(anchor.path, "source/backend/api/Acme.Orders.Api.Business/Extensions/OrderExtensions.cs");
    let right = anchor.right.unwrap();
    assert_eq!((right.line, right.col, right.end_line, right.end_col), (491, 0, 491, 118));
    assert!(anchor.left.is_none());
    assert_eq!(open.iterations, Some((1, 1)));
    assert_eq!(open.web_url, format!("{PR_WEB_URL}?discussionId=66944"));
    assert_eq!(open.comments.len(), 1);
    assert_eq!(open.comments[0].kind, AdoCommentKind::Text);
    assert_eq!(open.comments[0].parent_id, 0);
    assert_eq!(open.comments[0].author.unique_name, "user4@example.com");

    let fixed = threads.iter().filter(|t| t.status == AdoThreadStatus::Fixed).count();
    assert_eq!(fixed, 2);
}

#[test]
fn parses_policies_and_keeps_the_latest_status_of_each_name() {
    use ide_azure_devops::AdoCheckState;
    use ide_azure_devops::api::parse_checks;
    let policies: wire::List<wire::PolicyEvaluation> =
        serde_json::from_str(include_str!("fixtures/policy_evaluations.json")).unwrap();
    let statuses: wire::List<wire::Status> = serde_json::from_str(include_str!("fixtures/pr_statuses.json")).unwrap();
    let checks = parse_checks(policies, statuses);
    assert_eq!(checks.policies.len(), 6);
    let comments = checks.policies.iter().find(|p| p.kind == "Comment requirements").unwrap();
    assert_eq!(comments.state, AdoCheckState::Failed);
    assert!(comments.blocking);
    assert!(comments.completed_at.is_some());
    let build = checks.policies.iter().find(|p| p.kind == "Build").unwrap();
    assert_eq!(build.state, AdoCheckState::Pending);
    assert!(build.name.ends_with("Validate Pull Request"), "{}", build.name);
    assert_eq!(build.build_id, Some(49556));
    assert!(build.expired);
    assert!(!build.blocking);

    assert_eq!(checks.statuses.len(), 1);
    assert_eq!(checks.statuses[0].name, "SonarCloud/quality gate");
    assert_eq!(checks.statuses[0].iteration_id, Some(2));
    assert_eq!(checks.statuses[0].state, AdoCheckState::Succeeded);
}

#[test]
fn parses_iterations_and_changes() {
    use ide_azure_devops::{AdoChangeKind, AdoIteration, AdoPrChange};
    let list: wire::List<wire::Iteration> = serde_json::from_str(include_str!("fixtures/pr_iterations.json")).unwrap();
    let iterations: Vec<AdoIteration> = list.value.into_iter().map(AdoIteration::from_wire).collect();
    assert_eq!(iterations.iter().map(|i| i.id).collect::<Vec<_>>(), vec![1, 2]);
    assert_eq!(iterations[1].reason, "push");
    assert_eq!(iterations[1].source_commit.as_deref(), Some("216a37c53ecee2c8104d55a34898f84cd3043785"));

    let page: wire::IterationChanges = serde_json::from_str(include_str!("fixtures/pr_changes.json")).unwrap();
    let changes: Vec<AdoPrChange> = page.change_entries.into_iter().filter_map(AdoPrChange::from_wire).collect();
    assert_eq!(changes.len(), 8);
    assert_eq!(changes[0].path, "source/.eventids.md");
    assert_eq!(changes[0].kind, AdoChangeKind::Modified);
    assert_eq!(changes[5].kind, AdoChangeKind::Added);
    let renamed = &changes[6];
    assert_eq!(renamed.kind, AdoChangeKind::Renamed);
    assert_eq!(
        renamed.original_path.as_deref(),
        Some("source/backend/api/Acme.Orders.Api.Business/Services/CycleService.cs")
    );
    assert_eq!(changes[7].kind, AdoChangeKind::Deleted);
}

#[test]
fn picks_the_active_pull_request_of_a_branch() {
    use ide_azure_devops::api::pick_branch_pr;
    let list: wire::List<wire::PullRequest> =
        serde_json::from_str(include_str!("fixtures/pr_for_branch.json")).unwrap();
    let pr = pick_branch_pr(parse_pr_list(list, REPO_WEB_URL)).unwrap();
    assert_eq!(pr.id, 8768);
    assert_eq!(pick_branch_pr(Vec::new()), None);

    let list: wire::List<wire::PullRequest> = serde_json::from_str(include_str!("fixtures/pr_list.json")).unwrap();
    let mixed = parse_pr_list(list, REPO_WEB_URL);
    let picked = pick_branch_pr(mixed.clone()).unwrap();
    assert_eq!(picked.status, AdoPrStatus::Active);
    let done: Vec<_> = mixed.into_iter().filter(|p| p.status == AdoPrStatus::Completed).collect();
    assert_eq!(pick_branch_pr(done).unwrap().status, AdoPrStatus::Completed);
}

#[test]
fn lists_linked_work_items_in_order_with_what_was_read() {
    use ide_azure_devops::{AdoAuthSource, AdoConnection, api::work_items};
    let c = AdoConnection {
        org: "Acme".into(),
        project: "Orders".into(),
        project_id: "p".into(),
        repo: "Orders".into(),
        repo_id: "r".into(),
        web_url: REPO_WEB_URL.into(),
        default_branch: Some("main".into()),
        me: AdoIdentity { id: "me".into(), display_name: "Me".into(), unique_name: String::new() },
        auth: AdoAuthSource::AzCli,
    };
    let read: wire::List<Option<wire::WorkItem>> = serde_json::from_str(
        r#"{"value":[{"id":7,"fields":{"System.Title":"Store the round","System.WorkItemType":"User Story","System.State":"Active","System.AssignedTo":{"id":"ida","displayName":"Ida Holm","uniqueName":"ida@example.com"},"System.CreatedBy":"Noor Bakr <noor@example.com>"}},null]}"#,
    )
    .unwrap();
    let items = work_items(&c, &[9, 7], read.value.into_iter().flatten().collect());
    assert_eq!(items.iter().map(|w| w.id).collect::<Vec<_>>(), vec![9, 7]);
    assert_eq!((items[1].title.as_str(), items[1].kind.as_str()), ("Store the round", "User Story"));
    assert_eq!(items[1].assigned_to.as_ref().map(|p| p.unique_name.as_str()), Some("ida@example.com"));
    assert!(items[1].created_by.is_none() && items[0].assigned_to.is_none());
    assert!(items[0].title.is_empty(), "an item that couldn't be read keeps its link");
    assert_eq!(items[0].web_url, "https://dev.azure.com/Acme/Orders/_workitems/edit/9");
}

#[test]
fn reads_a_file_item() {
    let item: wire::Item =
        serde_json::from_str(r#"{"commitId":"216a","content":"a\nb","gitObjectType":"blob","path":"/x.md"}"#).unwrap();
    assert_eq!((item.content.as_deref(), item.git_object_type.as_str()), (Some("a\nb"), "blob"));
}

#[test]
fn parses_the_commits_of_a_pull_request() {
    let list: wire::List<wire::PrCommit> = serde_json::from_value(serde_json::json!({ "count": 1, "value": [{
        "commitId": "7c1e04d", "comment": "Refuse late orders\n\nThey are kept for the next day.",
        "author": { "name": "Noor Bakr", "email": "noor@example.test", "date": "2026-01-02T10:00:00Z" },
        "url": "https://example.test"
    }] }))
    .unwrap();
    let commit = list.value.into_iter().map(ide_azure_devops::AdoPrCommit::from_wire).next().unwrap();
    assert_eq!((commit.id.as_str(), commit.subject.as_str()), ("7c1e04d", "Refuse late orders"));
    assert_eq!((commit.author.as_str(), commit.at.as_str()), ("Noor Bakr", "2026-01-02T10:00:00Z"));
}
