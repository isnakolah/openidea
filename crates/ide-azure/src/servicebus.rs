//! Service Bus namespaces of an environment through ARM (`2022-10-01-preview`): topics with their
//! subscriptions, and queues, with message counts.

use crate::client::{AzClient, all, gather};
use crate::config::{AzureConfig, AzureEnvironment};
use crate::json::{count, opt_text, text};
use crate::model::{AzBusNamespace, AzBusSubscription, AzQueue, AzResource, AzResourceKind, AzTopic};
use crate::resources;
use ide_core::{CancellationToken, IdeResult};
use serde_json::Value;

const API: &str = "2022-10-01-preview";

/// When an entity was last used; Service Bus writes `0001-01-01…` for never.
fn accessed_at(v: &Value) -> Option<String> {
    opt_text(v, "/properties/accessedAt").filter(|t| !t.starts_with("0001-"))
}

pub fn parse_subscription(v: &Value) -> AzBusSubscription {
    AzBusSubscription {
        name: text(v, "/name"),
        active: count(v, "/properties/countDetails/activeMessageCount"),
        dead_letter: count(v, "/properties/countDetails/deadLetterMessageCount"),
        transfer_dead_letter: count(v, "/properties/countDetails/transferDeadLetterMessageCount"),
        scheduled: count(v, "/properties/countDetails/scheduledMessageCount"),
        status: text(v, "/properties/status"),
        accessed_at: accessed_at(v),
    }
}

pub fn parse_queue(v: &Value) -> AzQueue {
    AzQueue {
        name: text(v, "/name"),
        active: count(v, "/properties/countDetails/activeMessageCount"),
        dead_letter: count(v, "/properties/countDetails/deadLetterMessageCount"),
        status: text(v, "/properties/status"),
    }
}

async fn topic(client: &AzClient, topic: &Value, cancel: &CancellationToken) -> IdeResult<AzTopic> {
    let subscriptions = client.arm_list(&format!("{}/subscriptions", text(topic, "/id")), API, &[], cancel).await?;
    let mut subscriptions: Vec<AzBusSubscription> = subscriptions.iter().map(parse_subscription).collect();
    subscriptions.sort_by_key(|s| s.name.to_lowercase());
    Ok(AzTopic { name: text(topic, "/name"), subscriptions })
}

async fn namespace(client: &AzClient, ns: &AzResource, cancel: &CancellationToken) -> IdeResult<AzBusNamespace> {
    let (topics_path, queues_path) = (format!("{}/topics", ns.id), format!("{}/queues", ns.id));
    let (topics, queues) = futures::join!(
        client.arm_list(&topics_path, API, &[], cancel),
        client.arm_list(&queues_path, API, &[], cancel),
    );
    let reads = topics?
        .into_iter()
        .map(|t| {
            let (client, cancel) = (client.clone(), cancel.clone());
            async move { topic(&client, &t, &cancel).await }
        })
        .collect();
    let mut topics = all(reads).await.into_iter().collect::<IdeResult<Vec<_>>>()?;
    topics.sort_by_key(|t| t.name.to_lowercase());
    let mut queues: Vec<AzQueue> = queues?.iter().map(parse_queue).collect();
    queues.sort_by_key(|q| q.name.to_lowercase());
    Ok(AzBusNamespace { id: ns.id.clone(), name: ns.name.clone(), topics, queues })
}

/// Every Service Bus namespace of `env`. A namespace that can't be read is left out, unless
/// none can be.
pub async fn namespaces(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzBusNamespace>> {
    let found = resources::of_kind(client, config, env, AzResourceKind::ServiceBus, cancel).await?;
    let reads = found
        .into_iter()
        .map(|ns| {
            let (client, cancel) = (client.clone(), cancel.clone());
            async move { namespace(&client, &ns, &cancel).await.map(|n| vec![n]) }
        })
        .collect();
    gather("Service Bus namespaces", all(reads).await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_message_counts() {
        let sub = parse_subscription(&json!({
            "name": "billing",
            "properties": {
                "status": "Active",
                "accessedAt": "0001-01-01T00:00:00Z",
                "messageCount": 12,
                "countDetails": {"activeMessageCount": 10, "deadLetterMessageCount": 2, "scheduledMessageCount": 0,
                    "transferMessageCount": 0, "transferDeadLetterMessageCount": 1}
            }
        }));
        assert_eq!((sub.active, sub.dead_letter, sub.transfer_dead_letter, sub.scheduled), (10, 2, 1, 0));
        assert_eq!(sub.accessed_at, None);
        let queue = parse_queue(&json!({"name": "emails", "properties": {"status": "Active",
            "countDetails": {"activeMessageCount": 3, "deadLetterMessageCount": 0}}}));
        assert_eq!((queue.active, queue.dead_letter, queue.status.as_str()), (3, 0, "Active"));
    }
}
