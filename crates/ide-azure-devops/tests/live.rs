//! Against the real organization of IntegrationCertmngr's remote, with the machine's `az`
//! sign-in or `AZURE_DEVOPS_EXT_PAT`. Read-only. Run with
//! `cargo test -p ide-azure-devops --test live -- --ignored --nocapture`;
//! `OPENIDEA_ADO_LIVE_REPO` names another checkout.

use ide_azure_devops::api;
use ide_azure_devops::{AdoClient, AdoPrQuery, AdoPrScope, Auth, parse_remote};
use ide_core::CancellationToken;
use std::process::Command;

#[tokio::test]
#[ignore = "needs network and an Azure DevOps sign-in"]
async fn connects_and_lists_pull_requests() {
    let dir = std::env::var("OPENIDEA_ADO_LIVE_REPO")
        .unwrap_or_else(|_| format!("{}/dev/CertMngr/IntegrationCertmngr", std::env::var("HOME").unwrap_or_default()));
    let out = Command::new("git").args(["-C", &dir, "remote", "get-url", "origin"]).output().expect("git");
    let url = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    let repo = parse_remote(&url).unwrap_or_else(|| panic!("not an Azure DevOps remote: {url:?}"));
    println!("remote: {}/{}/{}", repo.org, repo.project, repo.repo);

    let client = AdoClient::new(repo.org.clone(), Auth::without_saved_pats());
    let cancel = CancellationToken::new();
    let connection = api::connect(&client, &repo, &cancel).await.unwrap_or_else(|e| panic!("connect: {e:?}"));
    println!(
        "connected as {} via {:?}; repo id {}, default branch {:?}",
        connection.me.display_name, connection.auth, connection.repo_id, connection.default_branch
    );
    for scope in [AdoPrScope::Mine, AdoPrScope::ReviewRequested, AdoPrScope::Active, AdoPrScope::Completed] {
        let prs = api::pr_list(&client, &repo, &AdoPrQuery { scope, skip: 0, top: 50 }, &cancel)
            .await
            .unwrap_or_else(|e| panic!("{scope:?}: {e:?}"));
        println!("{scope:?}: {} pull requests (first page of 50)", prs.len());
    }
}
