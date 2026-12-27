//! Finding a project's environments across every subscription `az` can read: the subscriptions
//! whose names share a word with the project's (`sub-orders-dev` for `IntegrationOrders`),
//! each one's resource groups, and the environment each subscription or group name suggests.

use crate::auth;
use crate::client::{AzClient, all};
use crate::config::{AzureConfig, AzureEnvironment, AzurePim};
use crate::model::{AzResourceGroup, AzSubscription};
use crate::resources::{resource_groups, suggest_env};
use ide_core::{CancellationToken, IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use specta::Type;

/// Environments in promotion order; others follow, by name.
const ORDER: &[&str] = &["dev", "test", "staging", "uat", "nonprod", "prod"];
/// Name parts that never name a project.
const NOT_A_PROJECT: &[&str] = &[
    "sub",
    "subscription",
    "rg",
    "eus",
    "weu",
    "neu",
    "eus2",
    "wus",
    "shared",
    "platform",
    "prod",
    "nonprod",
    "dev",
    "test",
    "uat",
    "staging",
    "sandbox",
    "core",
    "hub",
    "spoke",
    "landing",
    "zone",
    "azure",
    "microsoft",
];
/// Groups Azure makes on its own; they hold nothing of the project's.
fn is_azure_made(group: &str) -> bool {
    let g = group.to_ascii_lowercase();
    g == "networkwatcherrg" || g.starts_with("defaultresourcegroup-") || g.starts_with("cloud-shell-storage-")
}

/// What was found: a configuration to start from, and the subscriptions it came from.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzDiscovery {
    /// The name part the subscriptions share with the project, such as `orders`.
    pub word: Option<String>,
    pub config: Option<AzureConfig>,
    /// The subscriptions the environments are in, by id with their names.
    pub subscriptions: Vec<AzSubscription>,
}

/// The name parts of a subscription that could name a project.
fn words(name: &str) -> Vec<String> {
    name.to_ascii_lowercase()
        .split(['-', '_', '.', ' '])
        .filter(|w| w.len() >= 4 && !NOT_A_PROJECT.contains(w) && !w.chars().all(|c| c.is_ascii_digit()))
        .map(str::to_owned)
        .collect()
}

/// The word most subscriptions share with one of `hints` (the project's folder and repository
/// names), and those subscriptions.
pub fn matching<'a>(subs: &'a [AzSubscription], hints: &[String]) -> Option<(String, Vec<&'a AzSubscription>)> {
    let hints: Vec<String> = hints.iter().map(|h| h.to_ascii_lowercase()).filter(|h| !h.is_empty()).collect();
    let mut best: Option<(String, Vec<&AzSubscription>)> = None;
    for sub in subs {
        for word in words(&sub.name) {
            if !hints.iter().any(|h| h.contains(&word)) {
                continue;
            }
            let with: Vec<&AzSubscription> = subs.iter().filter(|s| words(&s.name).contains(&word)).collect();
            if best.as_ref().is_none_or(|(_, b)| with.len() > b.len()) {
                best = Some((word, with));
            }
        }
    }
    best
}

/// The environments of `found` (a subscription and its groups each), in promotion order. A
/// subscription whose name names an environment holds only that one; otherwise each group's
/// name says which it belongs to.
pub fn environments(found: &[(&AzSubscription, Vec<AzResourceGroup>)]) -> Vec<AzureEnvironment> {
    let mut envs: Vec<AzureEnvironment> = Vec::new();
    for (sub, groups) in found {
        let whole = suggest_env(&sub.name);
        for g in groups.iter().filter(|g| g.resources > 0 && !is_azure_made(&g.name)) {
            let Some(name) = whole.clone().or_else(|| g.suggested_env.clone()) else { continue };
            let at = envs.iter().position(|e| e.name == name && e.subscription.as_deref() == Some(sub.id.as_str()));
            let env = match at {
                Some(i) => &mut envs[i],
                None => {
                    envs.push(AzureEnvironment {
                        prod: name == "prod",
                        name,
                        label: None,
                        resource_groups: Vec::new(),
                        subscription: Some(sub.id.clone()),
                    });
                    envs.last_mut().expect("just pushed")
                }
            };
            env.resource_groups.push(g.name.clone());
        }
    }
    let rank = |n: &str| ORDER.iter().position(|o| *o == n).unwrap_or(ORDER.len());
    envs.sort_by(|a, b| rank(&a.name).cmp(&rank(&b.name)).then_with(|| a.name.cmp(&b.name)));
    // Two subscriptions for one environment: names stay unique, labels name the subscription.
    for i in 0..envs.len() {
        let twins = envs[..i].iter().filter(|e| e.name == envs[i].name).count();
        if twins > 0 || envs[i + 1..].iter().any(|e| e.name == envs[i].name) {
            let sub = found.iter().find(|(s, _)| Some(s.id.as_str()) == envs[i].subscription.as_deref());
            envs[i].label = sub.map(|(s, _)| format!("{} ({})", envs[i].name, s.name));
        }
        if twins > 0 {
            envs[i].name = format!("{}-{}", envs[i].name, twins + 1);
        }
    }
    for e in &mut envs {
        e.resource_groups.sort_by_key(|g| g.to_ascii_lowercase());
    }
    envs
}

/// The project's environments across the subscriptions `az` can read, for `hints` such as the
/// project's folder and repository names. `config` is `None` when no subscription matched.
pub async fn discover(client: &AzClient, hints: &[String], cancel: &CancellationToken) -> IdeResult<AzDiscovery> {
    let subs = auth::subscriptions(cancel).await?;
    let Some((word, matched)) = matching(&subs, hints) else {
        return Ok(AzDiscovery { word: None, config: None, subscriptions: Vec::new() });
    };
    let groups = all(matched.iter().map(|s| resource_groups(client, &s.id, cancel)).collect()).await;
    let mut found = Vec::new();
    for (sub, groups) in matched.iter().zip(groups) {
        match groups {
            Ok(g) => found.push((*sub, g)),
            Err(e) if e.kind == ide_core::error::ErrorKind::Cancelled => return Err(e),
            Err(e) => tracing::warn!("reading the resource groups of {}: {}", sub.name, e.message),
        }
    }
    let mut envs = environments(&found);
    let Some(first) = envs.first().and_then(|e| e.subscription.clone()) else {
        return Err(IdeError::not_found(format!("No resource groups found in the {word} subscriptions")));
    };
    for e in &mut envs {
        if e.subscription.as_deref() == Some(first.as_str()) {
            e.subscription = None;
        }
    }
    let tenant = matched.iter().find(|s| s.id == first).map(|s| s.tenant_id.clone()).filter(|t| !t.is_empty());
    let used: Vec<AzSubscription> =
        matched.iter().filter(|s| found.iter().any(|(f, _)| f.id == s.id)).map(|s| (*s).clone()).collect();
    let config = AzureConfig {
        version: 1,
        subscription: first,
        tenant,
        environments: envs,
        registries: Vec::new(),
        pim: AzurePim::default(),
        refresh_seconds: 30,
    };
    Ok(AzDiscovery { word: Some(word), config: Some(config), subscriptions: used })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sub(id: &str, name: &str) -> AzSubscription {
        AzSubscription { id: id.to_owned(), name: name.to_owned(), tenant_id: "t".to_owned(), is_default: false }
    }

    fn group(name: &str, resources: u32) -> AzResourceGroup {
        AzResourceGroup {
            name: name.to_owned(),
            location: "eastus".to_owned(),
            resources,
            suggested_env: suggest_env(name),
        }
    }

    #[test]
    fn finds_the_subscriptions_named_like_the_project() {
        let subs = vec![
            sub("1", "sub-orders-dev"),
            sub("2", "sub-orders-prod"),
            sub("3", "sub-commgct-prod"),
            sub("4", "sub-orders-nonprod"),
        ];
        let (word, with) = matching(&subs, &["IntegrationOrders".to_owned()]).expect("a match");
        assert_eq!(word, "orders");
        assert_eq!(with.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["1", "2", "4"]);
        assert!(matching(&subs, &["Other".to_owned()]).is_none());
    }

    #[test]
    fn a_subscription_named_for_an_environment_holds_only_that_one() {
        let dev = sub("1", "sub-orders-dev");
        let np = sub("2", "sub-orders-nonprod");
        let prod = sub("3", "sub-orders-prod");
        let found = vec![
            (&prod, vec![group("rg-orders-prod-eus-001", 4), group("NetworkWatcherRG", 1)]),
            (
                &dev,
                vec![group("rg-orders-dev-eus-001", 9), group("rg-alerting-prod-eus-001", 3), group("rg-empty", 0)],
            ),
            (&np, vec![group("ME_cae-orders-np-eus_rg-x_eastus", 2), group("rg-orders-db-nonprod-eus-001", 1)]),
        ];
        let envs = environments(&found);
        let names: Vec<&str> = envs.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["dev", "nonprod", "prod"]);
        assert_eq!(envs[0].resource_groups, ["rg-alerting-prod-eus-001", "rg-orders-dev-eus-001"]);
        assert_eq!(envs[1].resource_groups.len(), 2);
        assert!(envs[2].prod && !envs[0].prod);
        assert_eq!(envs[2].resource_groups, ["rg-orders-prod-eus-001"]);
    }

    #[test]
    fn groups_say_their_environment_in_a_shared_subscription() {
        let shared = sub("1", "sub-orders");
        let found = vec![(&shared, vec![group("rg-orders-test-001", 2), group("rg-orders-dev-001", 2)])];
        let envs = environments(&found);
        assert_eq!(envs.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), ["dev", "test"]);
    }

    #[test]
    fn two_subscriptions_of_one_environment_keep_their_names_apart() {
        let a = sub("1", "sub-shop-prod");
        let b = sub("2", "sub-shopdata-prod");
        let found = vec![(&a, vec![group("rg-shop-001", 1)]), (&b, vec![group("rg-shopdata-001", 1)])];
        let envs = environments(&found);
        assert_eq!(envs.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), ["prod", "prod-2"]);
        assert_eq!(envs[1].label.as_deref(), Some("prod (sub-shopdata-prod)"));
    }
}
