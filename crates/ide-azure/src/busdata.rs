//! Service Bus messages: dead letters read through the data plane
//! (`https://{namespace}.servicebus.windows.net`, an Entra token for `https://servicebus.azure.net`)
//! and replayed, and the messages the apps sent and received as Application Insights recorded them,
//! for a namespace this sign-in cannot read.
//!
//! The REST data plane has no browse: a dead letter is read by locking it (peek-lock) and then
//! unlocked at once, which adds one to its delivery count and changes nothing else. Replaying is
//! the one write in this crate, as `az` has no command for it: a copy of the dead letter is sent
//! to its queue or topic, and only once that was accepted is the dead letter completed.

use crate::auth::Resource;
use crate::client::{AzClient, RawReply, all};
use crate::loganalytics::Row;
use crate::model::AzKv;
use crate::monitor::KqlTable;
use crate::now_rfc3339;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use reqwest::{Method, Url};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use specta::Type;

const SERVICE: &str = "Service Bus";
/// The most dead letters one read locks.
const MAX_PEEK: u32 = 50;
/// How many dead letters a replay looks through for the one asked for.
const REPLAY_SCAN: usize = 100;
/// The longest body shown; the rest is cut.
const MAX_BODY: usize = 64 * 1024;
/// Response headers that are not the message's own properties.
const NOT_PROPERTIES: &[&str] = &[
    "brokerproperties",
    "connection",
    "content-length",
    "content-type",
    "date",
    "location",
    "server",
    "strict-transport-security",
    "transfer-encoding",
    "x-ms-request-id",
    "x-content-type-options",
];
/// Properties Service Bus sets on a dead letter; a replayed copy goes without them.
const DEAD_LETTER_PROPERTIES: &[&str] = &["deadletterreason", "deadlettererrordescription"];

/// A queue, or a subscription of a topic, of a namespace.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzBusEntity {
    pub namespace: String,
    /// The topic of a subscription; `None` for a queue.
    pub topic: Option<String>,
    /// The queue's or the subscription's name.
    pub name: String,
}

impl AzBusEntity {
    fn check(&self) -> IdeResult<()> {
        let ns_ok = !self.namespace.is_empty()
            && self.namespace.len() <= 50
            && self.namespace.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
        let entity_ok = |s: &str| {
            !s.is_empty()
                && s.len() <= 260
                && !s.contains("..")
                && !s.starts_with('/')
                && s.chars().all(|c| c.is_ascii_alphanumeric() || "-._/~".contains(c))
        };
        if !ns_ok {
            return Err(IdeError::invalid(format!("\"{}\" is not a Service Bus namespace name", self.namespace)));
        }
        if !entity_ok(&self.name) || self.topic.as_deref().is_some_and(|t| !entity_ok(t)) {
            return Err(IdeError::invalid(format!("\"{}\" is not a queue or subscription name", self.path())));
        }
        Ok(())
    }

    /// `queue` or `topic/subscriptions/subscription`.
    pub fn path(&self) -> String {
        match &self.topic {
            Some(t) => format!("{t}/subscriptions/{}", self.name),
            None => self.name.clone(),
        }
    }

    /// Where a message to this entity is sent: the queue, or the subscription's topic.
    pub fn send_path(&self) -> &str {
        self.topic.as_deref().unwrap_or(&self.name)
    }

    fn host(&self) -> String {
        format!("{}.servicebus.windows.net", self.namespace.to_ascii_lowercase())
    }

    fn url(&self, path: &str) -> IdeResult<Url> {
        Url::parse(&format!("https://{}/{path}", self.host())).map_err(|e| IdeError::internal(e.to_string()))
    }
}

/// One dead letter. Its body and property values are only read when asked for: they may hold
/// personal data.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzDeadLetter {
    pub sequence_number: u64,
    pub message_id: String,
    pub enqueued_at: Option<String>,
    pub delivery_count: u32,
    /// Why it was dead-lettered (`MaxDeliveryCountExceeded`, or what the app said).
    pub reason: Option<String>,
    pub description: Option<String>,
    pub label: Option<String>,
    pub correlation_id: Option<String>,
    pub content_type: Option<String>,
    /// The body's size in bytes.
    pub size: u64,
    /// The body as text, cut at 64 KiB; only when bodies were asked for.
    pub body: Option<String>,
    pub body_cut: bool,
    /// The application properties' names.
    pub property_names: Vec<String>,
    /// Their values; only when bodies were asked for.
    pub properties: Vec<AzKv>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzDeadLetters {
    pub entity: AzBusEntity,
    /// The first dead letters, oldest first.
    pub messages: Vec<AzDeadLetter>,
    /// There are more than were read.
    pub more: bool,
    pub read_at: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzReplayResult {
    pub sequence_number: u64,
    /// The queue or topic the copy was sent to.
    pub sent_to: String,
    /// The dead letter was completed (removed) after the copy was accepted.
    pub completed: bool,
}

/// A dead letter under a lock.
struct Locked {
    location: Url,
    broker: Map<String, Value>,
    reply: RawReply,
}

impl Locked {
    fn sequence(&self) -> u64 {
        self.broker.get("SequenceNumber").and_then(crate::json::as_number).map_or(0, |n| n.max(0.0) as u64)
    }
}

/// The value of a property header: Service Bus sends a string property JSON-quoted.
pub fn property_value(raw: &str) -> String {
    serde_json::from_str::<String>(raw.trim()).unwrap_or_else(|_| raw.trim().to_owned())
}

/// `Wed, 02 Jul 2014 01:32:27 GMT` as RFC 3339; as it is when it is not that.
pub fn http_time(raw: &str) -> String {
    jiff::fmt::rfc2822::parse(raw.trim()).map(|z| z.timestamp().to_string()).unwrap_or_else(|_| raw.trim().to_owned())
}

fn broker_text(broker: &Map<String, Value>, key: &str) -> Option<String> {
    broker.get(key).map(crate::json::cell_text).map(|s| s.trim().to_owned()).filter(|s| !s.is_empty())
}

/// A locked message as a dead letter; with `bodies`, its body and property values too.
pub fn dead_letter(broker: &Map<String, Value>, reply: &RawReply, bodies: bool) -> AzDeadLetter {
    let properties: Vec<(String, String)> = reply
        .headers
        .iter()
        .filter(|(k, _)| {
            let k = k.to_ascii_lowercase();
            !NOT_PROPERTIES.contains(&k.as_str()) && !k.starts_with("x-ms-") && !k.starts_with("access-control-")
        })
        .map(|(k, v)| (k.clone(), property_value(v)))
        .collect();
    let find = |name: &str| properties.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.clone());
    let shown: Vec<&(String, String)> =
        properties.iter().filter(|(k, _)| !DEAD_LETTER_PROPERTIES.contains(&k.to_ascii_lowercase().as_str())).collect();
    let (body, body_cut) = if bodies {
        let cut = reply.body.len() > MAX_BODY;
        (Some(String::from_utf8_lossy(&reply.body[..reply.body.len().min(MAX_BODY)]).into_owned()), cut)
    } else {
        (None, false)
    };
    AzDeadLetter {
        sequence_number: broker.get("SequenceNumber").and_then(crate::json::as_number).map_or(0, |n| n.max(0.0) as u64),
        message_id: broker_text(broker, "MessageId").unwrap_or_default(),
        enqueued_at: broker_text(broker, "EnqueuedTimeUtc").map(|t| http_time(&t)),
        // The read itself counted as a delivery.
        delivery_count: broker
            .get("DeliveryCount")
            .and_then(crate::json::as_number)
            .map_or(0, |n| (n.max(1.0) as u32).saturating_sub(1)),
        reason: find("DeadLetterReason"),
        description: find("DeadLetterErrorDescription"),
        label: broker_text(broker, "Label"),
        correlation_id: broker_text(broker, "CorrelationId"),
        content_type: reply.header("content-type").map(str::to_owned),
        size: reply.body.len() as u64,
        body,
        body_cut,
        property_names: shown.iter().map(|(k, _)| k.clone()).collect(),
        properties: if bodies {
            shown.iter().map(|(k, v)| AzKv { key: k.clone(), value: v.clone() }).collect()
        } else {
            Vec::new()
        },
    }
}

/// Locks the next dead letter of `entity` that nobody holds; `None` when there is none.
async fn lock_next(client: &AzClient, entity: &AzBusEntity, cancel: &CancellationToken) -> IdeResult<Option<Locked>> {
    let url = entity.url(&format!("{}/$DeadLetterQueue/messages/head?timeout=1", entity.path()))?;
    let reply = client.raw(Resource::ServiceBus, Method::POST, url, &[], Some(Vec::new()), cancel).await?;
    match reply.status {
        201 => {}
        204 => return Ok(None),
        410 => return Err(IdeError::not_found(format!("{} no longer exists", entity.path()))),
        _ => return Err(reply.error(SERVICE)),
    }
    let location = reply
        .header("location")
        .and_then(|l| Url::parse(l).ok())
        .filter(|l| l.host_str().is_some_and(|h| h.eq_ignore_ascii_case(&entity.host())) && l.scheme() == "https")
        .ok_or_else(|| IdeError::new(ErrorKind::Protocol, "Service Bus did not say where the locked message is"))?;
    let broker = reply
        .header("brokerproperties")
        .and_then(|b| serde_json::from_str::<Map<String, Value>>(b).ok())
        .unwrap_or_default();
    Ok(Some(Locked { location, broker, reply }))
}

/// Releases locks; a lock that cannot be released runs out by itself within the entity's lock time.
async fn unlock_all(client: &AzClient, held: Vec<Locked>) {
    // Even when the read was stopped: a lock left behind hides the message from the app until it runs out.
    let cancel = CancellationToken::new();
    let unlocks = held
        .into_iter()
        .map(|m| {
            let (client, cancel) = (client.clone(), cancel.clone());
            async move {
                match client.raw(Resource::ServiceBus, Method::PUT, m.location, &[], Some(Vec::new()), &cancel).await {
                    Ok(r) if (200..300).contains(&r.status) => {}
                    Ok(r) => tracing::warn!("unlocking a dead letter: Service Bus answered {}", r.status),
                    Err(e) => tracing::warn!("unlocking a dead letter: {}", e.message),
                }
            }
        })
        .collect();
    all(unlocks).await;
}

/// The first `max` dead letters of `entity`, oldest first. Each is locked for a moment and
/// unlocked again. With `bodies`, their bodies and property values come too.
pub async fn dead_letters(
    client: &AzClient,
    entity: &AzBusEntity,
    max: u32,
    bodies: bool,
    cancel: &CancellationToken,
) -> IdeResult<AzDeadLetters> {
    entity.check()?;
    let max = max.clamp(1, MAX_PEEK) as usize;
    let mut held: Vec<Locked> = Vec::new();
    let mut more = false;
    loop {
        match lock_next(client, entity, cancel).await {
            Ok(Some(m)) if held.len() < max => held.push(m),
            Ok(Some(extra)) => {
                more = true;
                held.push(extra);
                break;
            }
            Ok(None) => break,
            Err(e) => {
                unlock_all(client, held).await;
                return Err(e);
            }
        }
    }
    let mut messages: Vec<AzDeadLetter> =
        held.iter().take(max).map(|m| dead_letter(&m.broker, &m.reply, bodies)).collect();
    messages.sort_by_key(|m| m.sequence_number);
    unlock_all(client, held).await;
    Ok(AzDeadLetters { entity: entity.clone(), messages, more, read_at: now_rfc3339() })
}

/// The headers of a copy of `m` to send: its content type, its broker properties that a sender
/// may set, its application properties without the dead-letter ones, and where it came from.
pub fn copy_headers(m: &Map<String, Value>, reply: &RawReply) -> Vec<(String, String)> {
    const KEPT: &[&str] =
        &["MessageId", "CorrelationId", "Label", "SessionId", "PartitionKey", "ReplyTo", "ReplyToSessionId", "To"];
    let broker: Map<String, Value> =
        KEPT.iter().filter_map(|k| m.get(*k).filter(|v| !v.is_null()).map(|v| ((*k).to_owned(), v.clone()))).collect();
    let mut out = vec![
        ("Content-Type".to_owned(), reply.header("content-type").unwrap_or("application/octet-stream").to_owned()),
        ("BrokerProperties".to_owned(), Value::Object(broker).to_string()),
    ];
    for (k, v) in &reply.headers {
        let lower = k.to_ascii_lowercase();
        if NOT_PROPERTIES.contains(&lower.as_str())
            || DEAD_LETTER_PROPERTIES.contains(&lower.as_str())
            || lower.starts_with("x-ms-")
            || lower.starts_with("access-control-")
        {
            continue;
        }
        out.push((k.clone(), v.clone()));
    }
    let sequence = m.get("SequenceNumber").map(crate::json::cell_text).unwrap_or_default();
    out.push(("ReplayedFromDeadLetter".to_owned(), Value::String(sequence).to_string()));
    out
}

/// Sends a copy of the dead letter `sequence_number` of `entity` to the entity's queue, or to its
/// subscription's topic (every subscription whose rules match receives it), and completes the dead
/// letter once the copy was accepted. The other dead letters looked through are unlocked.
pub async fn replay(
    client: &AzClient,
    entity: &AzBusEntity,
    sequence_number: u64,
    cancel: &CancellationToken,
) -> IdeResult<AzReplayResult> {
    entity.check()?;
    let mut held: Vec<Locked> = Vec::new();
    let mut target: Option<Locked> = None;
    for _ in 0..REPLAY_SCAN {
        match lock_next(client, entity, cancel).await {
            Ok(Some(m)) if m.sequence() == sequence_number => {
                target = Some(m);
                break;
            }
            Ok(Some(m)) => held.push(m),
            Ok(None) => break,
            Err(e) => {
                unlock_all(client, held).await;
                return Err(e);
            }
        }
    }
    let Some(m) = target else {
        unlock_all(client, held).await;
        return Err(IdeError::not_found(format!(
            "Dead letter {sequence_number} is no longer among the first {REPLAY_SCAN} of {}",
            entity.path()
        )));
    };
    let headers = copy_headers(&m.broker, &m.reply);
    let headers: Vec<(&str, String)> = headers.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
    let send_url = entity.url(&format!("{}/messages", entity.send_path()))?;
    let sent =
        client.raw(Resource::ServiceBus, Method::POST, send_url, &headers, Some(m.reply.body.clone()), cancel).await;
    let sent = match sent {
        Ok(r) if (200..300).contains(&r.status) => Ok(()),
        Ok(r) => Err(r.error(SERVICE)),
        Err(e) => Err(e),
    };
    if let Err(e) = sent {
        held.push(m);
        unlock_all(client, held).await;
        return Err(e);
    }
    // The copy is in: complete the dead letter. Should that fail, it stays and unlocks by itself.
    let done = client
        .raw(Resource::ServiceBus, Method::DELETE, m.location.clone(), &[], None, &CancellationToken::new())
        .await
        .map(|r| (200..300).contains(&r.status))
        .unwrap_or(false);
    unlock_all(client, held).await;
    Ok(AzReplayResult { sequence_number, sent_to: entity.send_path().to_owned(), completed: done })
}

// What the apps sent and received, from Application Insights

/// Messages of one entity and operation, as one app recorded them.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzBusFlow {
    /// The namespace's name (`sbns-shared-d-eus`); empty when the target does not say.
    pub namespace: String,
    /// The queue or topic.
    pub entity: String,
    pub subscription: Option<String>,
    /// `send`, `receive`, `process` or `other`.
    pub operation: String,
    /// As recorded: `ServiceBusSender.Send`, `ServiceBusProcessor.ProcessMessage`…
    pub name: String,
    pub role: String,
    pub count: u64,
    pub failed: u64,
    pub avg_ms: f64,
    pub p95_ms: f64,
    pub last_at: String,
    pub sample_operation_id: Option<String>,
    pub failed_operation_id: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzBusTraffic {
    pub minutes: u32,
    /// The busiest first.
    pub flows: Vec<AzBusFlow>,
    pub read_at: String,
}

/// The most flows returned.
const MAX_FLOWS: usize = 200;

/// Service Bus calls and message handling of the last `minutes`, by target, name and role.
pub const TRAFFIC_QUERY: &str = r#"union
  (dependencies
   | where name startswith "ServiceBusSender." or name startswith "ServiceBusReceiver."
       or name startswith "ServiceBusProcessor." or name startswith "ServiceBusSessionProcessor."
       or type =~ "Azure Service Bus"
   | project timestamp, name, target, success, duration, cloud_RoleName, operation_Id),
  (requests
   | where name startswith "ServiceBusProcessor." or name startswith "ServiceBusSessionProcessor."
   | project timestamp, name, target = source, success, duration, cloud_RoleName, operation_Id)
| extend failed = tostring(success) =~ "false"
| summarize n = count(), failed_n = countif(failed), avg_ms = avg(duration), p95 = percentile(duration, 95),
    last_at = max(timestamp), example = take_any(operation_Id), failed_example = take_anyif(operation_Id, failed)
    by target, name, role = cloud_RoleName
| order by n desc
| take 200"#;

/// The namespace, queue or topic, and subscription a recorded target names. Targets come as
/// `ns.servicebus.windows.net/topic/Subscriptions/sub`, `ns.servicebus.windows.net/queue`, or the
/// older `sb://ns.servicebus.windows.net/ | entity`.
pub fn parse_target(target: &str) -> (String, String, Option<String>) {
    let normal = target.replace(" | ", "/").replace('|', "/");
    let rest = normal.trim().trim_start_matches("sb://").trim_start_matches("https://").trim_start_matches("amqps://");
    let parts: Vec<&str> = rest.split('/').map(str::trim).filter(|p| !p.is_empty()).collect();
    let Some(first) = parts.first() else { return (String::new(), String::new(), None) };
    let (namespace, path) = if first.contains('.') {
        (first.split('.').next().unwrap_or_default().to_owned(), &parts[1..])
    } else {
        (String::new(), &parts[..])
    };
    if path.len() >= 3 && path[1].eq_ignore_ascii_case("subscriptions") {
        return (namespace, path[0].to_owned(), Some(path[2..].join("/")));
    }
    (namespace, path.join("/"), None)
}

/// The kind of a recorded Service Bus operation.
pub fn operation_of(name: &str) -> &'static str {
    let n = name.to_ascii_lowercase();
    if n.contains("sender") || n.ends_with(".send") || n.contains("schedule") {
        "send"
    } else if n.contains("processor") || n.contains("process") {
        "process"
    } else if n.contains("receiver") || n.contains("receive") || n.contains("complete") || n.contains("abandon") {
        "receive"
    } else {
        "other"
    }
}

pub fn parse_flows(table: &KqlTable) -> Vec<AzBusFlow> {
    Row::all(table)
        .map(|r| {
            let (namespace, entity, subscription) = parse_target(&r.text("target"));
            let name = r.text("name");
            AzBusFlow {
                namespace,
                entity,
                subscription,
                operation: operation_of(&name).to_owned(),
                name,
                role: r.text("role"),
                count: r.count("n"),
                failed: r.count("failed_n"),
                avg_ms: r.number("avg_ms"),
                p95_ms: r.number("p95"),
                last_at: r.text("last_at"),
                sample_operation_id: r.opt_text("example"),
                failed_operation_id: r.opt_text("failed_example"),
            }
        })
        .collect()
}

/// What the apps exchanged over the last `minutes`, from every component's answer.
pub fn traffic(minutes: u32, tables: &[KqlTable]) -> AzBusTraffic {
    AzBusTraffic { minutes, flows: merge_flows(tables), read_at: now_rfc3339() }
}

/// Flows from every component, the busiest first.
pub fn merge_flows(tables: &[KqlTable]) -> Vec<AzBusFlow> {
    let mut flows: Vec<AzBusFlow> = tables.iter().flat_map(parse_flows).collect();
    flows.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.entity.cmp(&b.entity)));
    flows.truncate(MAX_FLOWS);
    flows
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_targets_into_namespace_entity_and_subscription() {
        assert_eq!(
            parse_target("sbns-shared-d-eus.servicebus.windows.net/sbt-fulfilment/Subscriptions/sbts-orders"),
            ("sbns-shared-d-eus".into(), "sbt-fulfilment".into(), Some("sbts-orders".into()))
        );
        assert_eq!(
            parse_target("sbns-shop.servicebus.windows.net/emails"),
            ("sbns-shop".into(), "emails".into(), None)
        );
        assert_eq!(
            parse_target("sb://sbns-shop.servicebus.windows.net/ | orders/subscriptions/billing"),
            ("sbns-shop".into(), "orders".into(), Some("billing".into()))
        );
        assert_eq!(parse_target("orders"), (String::new(), "orders".into(), None));
        assert_eq!(parse_target(""), (String::new(), String::new(), None));
    }

    #[test]
    fn names_operations() {
        assert_eq!(operation_of("ServiceBusSender.Send"), "send");
        assert_eq!(operation_of("ServiceBusProcessor.ProcessMessage"), "process");
        assert_eq!(operation_of("ServiceBusReceiver.Complete"), "receive");
        assert_eq!(operation_of("Message"), "other");
    }

    #[test]
    fn parses_and_merges_flows() {
        let cols = ["target", "name", "role", "n", "failed_n", "avg_ms", "p95", "last_at", "example", "failed_example"];
        let table = |rows: Value| {
            KqlTable::parse(&json!({"tables": [{
                "columns": cols.iter().map(|c| json!({"name": c, "type": "string"})).collect::<Vec<_>>(),
                "rows": rows
            }]}))
        };
        let api = table(json!([[
            "sbns-shared-d-eus.servicebus.windows.net/sbt-fulfilment/Subscriptions/sbts-orders",
            "ServiceBusProcessor.ProcessMessage",
            "ca-orders-d-eus-api",
            12,
            2,
            40.5,
            90.0,
            "2026-12-27T09:00:00Z",
            "op1",
            "op2"
        ]]));
        let bff = table(json!([[
            "sbns-shared-d-eus.servicebus.windows.net/sbt-fulfilment",
            "ServiceBusSender.Send",
            "ca-orders-d-eus-bff",
            30,
            0,
            5.0,
            9.0,
            "2026-12-27T09:01:00Z",
            "op3",
            null
        ]]));
        let flows = merge_flows(&[api, bff]);
        assert_eq!(flows.len(), 2);
        assert_eq!(flows[0].operation, "send");
        assert_eq!(flows[0].failed_operation_id, None);
        assert_eq!(flows[1].subscription.as_deref(), Some("sbts-orders"));
        assert_eq!((flows[1].count, flows[1].failed), (12, 2));
    }

    fn reply(headers: &[(&str, &str)], body: &str) -> RawReply {
        RawReply {
            status: 201,
            headers: headers.iter().map(|(k, v)| ((*k).to_owned(), (*v).to_owned())).collect(),
            body: body.as_bytes().to_vec(),
        }
    }

    #[test]
    fn reads_a_dead_letter_without_its_body_unless_asked() {
        let broker: Map<String, Value> = serde_json::from_value(json!({
            "DeliveryCount": 11, "SequenceNumber": 42, "MessageId": "m-1", "Label": "certificate.renewed",
            "EnqueuedTimeUtc": "Wed, 02 Jul 2014 01:32:27 GMT", "LockToken": "t"
        }))
        .unwrap();
        let r = reply(
            &[
                ("content-type", "application/json"),
                ("brokerproperties", "{}"),
                ("deadletterreason", "\"MaxDeliveryCountExceeded\""),
                ("holder", "\"a@b.c\""),
                ("date", "x"),
            ],
            "{\"holder\":\"a@b.c\"}",
        );
        let quiet = dead_letter(&broker, &r, false);
        assert_eq!(quiet.sequence_number, 42);
        assert_eq!(quiet.delivery_count, 10);
        assert_eq!(quiet.enqueued_at.as_deref(), Some("2014-07-02T01:32:27Z"));
        assert_eq!(quiet.reason.as_deref(), Some("MaxDeliveryCountExceeded"));
        assert_eq!(quiet.property_names, ["holder"]);
        assert!(quiet.body.is_none() && quiet.properties.is_empty());
        assert_eq!(quiet.size, 18);
        let open = dead_letter(&broker, &r, true);
        assert_eq!(open.body.as_deref(), Some("{\"holder\":\"a@b.c\"}"));
        assert_eq!(open.properties, [AzKv { key: "holder".into(), value: "a@b.c".into() }]);
    }

    #[test]
    fn copies_a_dead_letter_without_its_dead_letter_properties() {
        let broker: Map<String, Value> = serde_json::from_value(
            json!({"SequenceNumber": 42, "MessageId": "m-1", "LockToken": "t", "DeliveryCount": 10}),
        )
        .unwrap();
        let r =
            reply(&[("content-type", "application/json"), ("deadletterreason", "\"x\""), ("holder", "\"h\"")], "{}");
        let headers = copy_headers(&broker, &r);
        assert_eq!(headers[0], ("Content-Type".to_owned(), "application/json".to_owned()));
        assert_eq!(headers[1], ("BrokerProperties".to_owned(), "{\"MessageId\":\"m-1\"}".to_owned()));
        assert!(headers.iter().any(|(k, v)| k == "holder" && v == "\"h\""));
        assert!(!headers.iter().any(|(k, _)| k == "deadletterreason"));
        assert_eq!(headers.last().unwrap(), &("ReplayedFromDeadLetter".to_owned(), "\"42\"".to_owned()));
    }

    #[test]
    fn builds_entity_paths() {
        let sub = AzBusEntity { namespace: "sbns-shop".into(), topic: Some("orders".into()), name: "billing".into() };
        assert_eq!(sub.path(), "orders/subscriptions/billing");
        assert_eq!(sub.send_path(), "orders");
        assert!(sub.check().is_ok());
        let bad = AzBusEntity { namespace: "x.evil.com/".into(), topic: None, name: "q".into() };
        assert!(bad.check().is_err());
        let up = AzBusEntity { namespace: "ns".into(), topic: None, name: "../q".into() };
        assert!(up.check().is_err());
    }
}
