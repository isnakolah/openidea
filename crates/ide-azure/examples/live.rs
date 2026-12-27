//! Reads everything the Azure view shows for one project, against live Azure, and prints a short
//! line per read: `cargo run -p ide-azure --example live -- <project root>`. Secret values are never
//! read, as in the view.

use ide_azure::{
    AzClient, AzResourceKind, activity, alerts, apps, auth, config, cost, keyvault, monitor, pim, postgres, registry,
    resources, servicebus,
};
use ide_core::{CancellationToken, IdeResult};
use serde::Serialize;
use std::path::PathBuf;
use std::time::Instant;

fn show<T: Serialize>(what: &str, started: Instant, result: &IdeResult<T>) {
    let ms = started.elapsed().as_millis();
    match result {
        Ok(v) => {
            let text = serde_json::to_string(v).unwrap_or_default();
            let cut: String = text.chars().take(700).collect();
            println!("OK   {what} ({ms} ms, {} bytes): {cut}", text.len());
        }
        Err(e) => println!("FAIL {what} ({ms} ms): {e:?}"),
    }
}

#[tokio::main]
async fn main() {
    let root = PathBuf::from(std::env::args().nth(1).expect("the project root"));
    if std::env::args().any(|a| a == "--round2") {
        round2(&root).await;
        return;
    }
    if let Some(at) = std::env::args().position(|a| a == "--kql") {
        // `--kql <env> <file>...`: runs each query file on the environment's App Insights over a day.
        let args: Vec<String> = std::env::args().collect();
        let config = config::load(&root).expect("azure.toml").expect("azure.toml is there");
        let client = AzClient::new(config.tenant.clone());
        let cancel = CancellationToken::new();
        let env = config.env(&args[at + 1]).expect("env");
        let all = resources::in_env(&client, &config, env, &cancel).await.unwrap_or_default();
        let ai = all.iter().find(|r| r.kind == AzResourceKind::AppInsights).expect("app insights");
        for file in &args[at + 2..] {
            let q = std::fs::read_to_string(file).expect("query file");
            let t = Instant::now();
            show(file, t, &monitor::table(&client, &ai.id, &q, 24 * 60, &cancel).await);
        }
        return;
    }
    if std::env::args().any(|a| a == "--discover") {
        let hints: Vec<String> =
            root.ancestors().take(2).filter_map(|p| p.file_name()).map(|n| n.to_string_lossy().into_owned()).collect();
        let found = ide_azure::discover::discover(&AzClient::new(None), &hints, &CancellationToken::new()).await;
        match found {
            Ok(d) => {
                println!(
                    "word {:?}, subscriptions {:?}",
                    d.word,
                    d.subscriptions.iter().map(|s| &s.name).collect::<Vec<_>>()
                );
                if let Some(c) = d.config {
                    println!("{}", config::to_text(&c).expect("toml"));
                }
            }
            Err(e) => println!("FAIL discover: {e:?}"),
        }
        return;
    }
    let config = config::load(&root).expect("azure.toml").expect("azure.toml is there");
    let client = AzClient::new(config.tenant.clone());
    let cancel = CancellationToken::new();

    let t = Instant::now();
    let status = auth::status(config.tenant.as_deref(), &cancel).await;
    println!(
        "status ({} ms): signed in {}",
        t.elapsed().as_millis(),
        matches!(status, ide_azure::AzStatus::SignedIn { .. })
    );

    let t = Instant::now();
    let overview = resources::overview(&client, &config, &cancel).await;
    show("overview", t, &overview);
    if let Ok(o) = &overview {
        for e in &o.environments {
            println!(
                "     env {}: {} resources, {} apps, health {}, errors {:?}",
                e.name,
                e.resources.len(),
                e.apps.len(),
                e.health.is_some(),
                e.errors
            );
            let mut kinds: Vec<String> = e.resources.iter().map(|r| format!("{:?}", r.kind)).collect();
            kinds.sort();
            kinds.dedup();
            println!("     kinds: {kinds:?}");
        }
    }

    let t = Instant::now();
    show("alerts", t, &alerts::alerts(&client, &config, &cancel).await);
    let t = Instant::now();
    show("pim", t, &pim::roles(&client, &config, &cancel).await);
    let t = Instant::now();
    show("cost", t, &cost::cost(&client, &config, None, &cancel).await);

    for env in &config.environments {
        println!("== {}", env.name);
        let t = Instant::now();
        show("activity", t, &activity::activity(&client, &config, env, 24, &cancel).await);
        let t = Instant::now();
        show("secrets", t, &keyvault::secrets(&client, &config, env, &cancel).await);
        let t = Instant::now();
        show("service bus", t, &servicebus::namespaces(&client, &config, env, &cancel).await);
        let t = Instant::now();
        show("postgres", t, &postgres::servers(&client, &config, env, &cancel).await);
        let t = Instant::now();
        show(
            "config keys",
            t,
            &ide_azure::appconfig::keys(&client, &config, std::slice::from_ref(&env.name), &cancel).await,
        );

        let all = resources::in_env(&client, &config, env, &cancel).await.unwrap_or_default();
        if let Some(app) = all.iter().find(|r| r.kind == AzResourceKind::ContainerApp) {
            let t = Instant::now();
            show(&format!("app {}", app.name), t, &apps::detail(&client, &config, env, &app.name, &cancel).await);
            let t = Instant::now();
            let names = vec!["Requests".to_owned(), "Replicas".to_owned(), "CpuPercentage".to_owned()];
            show("app metrics", t, &monitor::metrics(&client, &app.id, &names, 60, 5, None, &cancel).await);
        }
        if let Some(acr) = all.iter().find(|r| r.kind == AzResourceKind::Registry) {
            let t = Instant::now();
            show(&format!("registry {}", acr.name), t, &registry::registry(&client, &config, &acr.name, &cancel).await);
        }
        if let Some(ai) = all.iter().find(|r| r.kind == AzResourceKind::AppInsights) {
            let t = Instant::now();
            show("health", t, &monitor::health(&client, &ai.id, &cancel).await);
            let t = Instant::now();
            let failures = monitor::failures(&client, &ai.id, 24 * 60, &cancel).await;
            show("failures", t, &failures);
            let t = Instant::now();
            let q = "requests | top 1 by timestamp desc | project operation_Id";
            let one = monitor::table(&client, &ai.id, q, 24 * 60, &cancel).await;
            show("query", t, &one);
            if let Some(id) = one.ok().and_then(|t| t.rows.first().and_then(|r| r.first().cloned())) {
                let t = Instant::now();
                show("trace", t, &monitor::trace(&client, &ai.id, &id, &cancel).await);
            }
        }
    }

    if let (Some(org), Some(project)) = (std::env::args().nth(2), std::env::args().nth(3)) {
        println!("== Azure DevOps {org}/{project}");
        use ide_azure_devops::{auth::Auth, client::AdoClient, pipelines};
        let ado = AdoClient::new(org, Auth::new(std::sync::Arc::new(|_: &str| None)));
        let t = Instant::now();
        let runs = pipelines::runs(&ado, &project, 20, Some("main"), None, &cancel).await;
        show("runs", t, &runs);
        if let Some(run) = runs.ok().and_then(|r| r.into_iter().next()) {
            let t = Instant::now();
            let records = pipelines::timeline(&ado, &project, run.id, &cancel).await;
            show("timeline", t, &records);
            if let Some(log) = records.ok().and_then(|r| r.iter().rev().find_map(|x| x.log_id)) {
                let t = Instant::now();
                let lines = pipelines::run_log(&ado, &project, run.id, log, &cancel).await;
                show("log (line count)", t, &lines.map(|l| l.len()));
                let t = Instant::now();
                let page =
                    ide_azure_devops::run_detail::log_page(&ado, &project, run.id, log, None, None, 20, &cancel).await;
                show("log page (tail 20)", t, &page);
            }
        }
        let t = Instant::now();
        show("approvals", t, &pipelines::approvals(&ado, &project, &cancel).await);
        let t = Instant::now();
        show("service connections", t, &ide_azure_devops::endpoints::connections(&ado, &project, &cancel).await);
        let all = pipelines::runs(&ado, &project, 30, None, None, &cancel).await.unwrap_or_default();
        if let Some(run) = all.first() {
            let t = Instant::now();
            show("attempts", t, &ide_azure_devops::run_detail::attempts(&ado, &project, run.id, &cancel).await);
        }
    }
}

/// The reads added in round 2, against every environment that has them.
async fn round2(root: &std::path::Path) {
    use ide_azure::{access, acr, applogs, busdata, datastores, idle, incident, insights, pgstats, spend};
    let config = config::load(root).expect("azure.toml").expect("azure.toml is there");
    let client = AzClient::new(config.tenant.clone());
    let cancel = CancellationToken::new();
    let t = Instant::now();
    show("silences", t, &ide_azure::alerting::silences(&client, &config, &cancel).await);
    let alerts = alerts::alerts(&client, &config, &cancel).await;
    if let Some(rule) = alerts.as_ref().ok().and_then(|a| a.rules.first()) {
        let t = Instant::now();
        show("alert rule", t, &ide_azure::alerting::rule(&client, &config, &rule.id, &cancel).await);
    }
    let t = Instant::now();
    show("identities", t, &access::identities(&client, &config, &cancel).await);
    let t = Instant::now();
    show("access roles", t, &access::roles(&client, &config, &cancel).await);
    let t = Instant::now();
    show("audit", t, &access::audit(&client, &config, 7, &Default::default(), &cancel).await);
    let t = Instant::now();
    show("cost report", t, &spend::report(&client, &config, None, false, &cancel).await);
    let t = Instant::now();
    show("idle", t, &idle::idle(&client, &config, false, &cancel).await);
    let t = Instant::now();
    show("local setup", t, &Ok::<_, ide_core::IdeError>(ide_azure::local::setup(root)));
    for env in &config.environments {
        println!("== {}", env.name);
        let all = resources::in_env(&client, &config, env, &cancel).await.unwrap_or_default();
        let since = jiff::Timestamp::now().checked_sub(jiff::SignedDuration::from_hours(48)).unwrap().to_string();
        let t = Instant::now();
        show("config changes", t, &incident::config_changes(&client, &config, env, &since, &cancel).await);
        if let Some(app) = all.iter().find(|r| r.kind == AzResourceKind::ContainerApp) {
            let t = Instant::now();
            let req = applogs::LogRequest { app: &app.name, since: None, revision: None, replica: None };
            show("app logs", t, &applogs::batch(&client, &config, env, req, &cancel).await);
        }
        if let Some(pg) = all.iter().find(|r| r.kind == AzResourceKind::Postgres) {
            let t = Instant::now();
            show("pg insights", t, &pgstats::insights(&client, &config, env, &pg.name, false, &cancel).await);
        }
        if let Some(r) = all.iter().find(|r| r.kind == AzResourceKind::Redis) {
            let t = Instant::now();
            show("redis", t, &datastores::redis(&client, &config, env, &r.name, &cancel).await);
        }
        if let Some(r) = all.iter().find(|r| r.kind == AzResourceKind::Storage) {
            let t = Instant::now();
            show("storage", t, &datastores::storage(&client, &config, env, &r.name, &cancel).await);
        }
        let comps = insights::components(&client, &config, env, &cancel).await.unwrap_or_default();
        if !comps.is_empty() {
            let t = Instant::now();
            let tables = insights::query_all(&client, &comps, busdata::TRAFFIC_QUERY, 24 * 60, &cancel).await;
            show("bus traffic", t, &tables.map(|t| busdata::traffic(24 * 60, &t)));
        }
    }
    let t = Instant::now();
    show("acr repositories", t, &acr::repositories(&client, &config, "acrshareddeus", None, &cancel).await);
}
