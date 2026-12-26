//! Who changed what in an environment: administrative events of the activity log
//! (`2015-04-01`).

use crate::client::{AzClient, all, gather};
use crate::config::{AzureConfig, AzureEnvironment};
use crate::json::{last_segment, opt_text, text};
use crate::model::AzActivity;
use ide_core::{CancellationToken, IdeError, IdeResult};
use jiff::{SignedDuration, Timestamp};
use serde_json::Value;

const API: &str = "2015-04-01";
/// The most events returned.
const MAX_EVENTS: usize = 300;
const SELECT: &str = "eventTimestamp,caller,operationName,status,resourceId,resourceType,level,category";

/// An administrative event; `None` for other categories (policy, alerts, autoscale…).
pub fn parse_event(v: &Value) -> Option<AzActivity> {
    let category = opt_text(v, "/category/value");
    if category.as_deref().is_some_and(|c| !c.eq_ignore_ascii_case("Administrative")) {
        return None;
    }
    let localized =
        |ptr: &str| opt_text(v, &format!("{ptr}/localizedValue")).unwrap_or_else(|| text(v, &format!("{ptr}/value")));
    Some(AzActivity {
        at: text(v, "/eventTimestamp"),
        caller: text(v, "/caller"),
        operation: localized("/operationName"),
        status: localized("/status"),
        resource: last_segment(&text(v, "/resourceId")),
        resource_type: text(v, "/resourceType/value"),
        level: text(v, "/level"),
    })
}

/// The environment's administrative events of the last `hours`, newest first.
pub async fn activity(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    hours: u32,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzActivity>> {
    let end = crate::whole_seconds(Timestamp::now());
    let start = end
        .checked_sub(SignedDuration::from_hours(i64::from(hours.clamp(1, 90 * 24))))
        .map_err(|e| IdeError::invalid(e.to_string()))?;
    let subscription = config.subscription_of(env).to_owned();
    let reads = env
        .resource_groups
        .iter()
        .map(|group| {
            let (client, cancel) = (client.clone(), cancel.clone());
            let path =
                format!("/subscriptions/{subscription}/providers/Microsoft.Insights/eventtypes/management/values");
            let filter =
                format!("eventTimestamp ge '{start}' and eventTimestamp le '{end}' and resourceGroupName eq '{group}'");
            async move {
                let events =
                    client.arm_list(&path, API, &[("$filter", filter.as_str()), ("$select", SELECT)], &cancel).await?;
                IdeResult::Ok(events.iter().filter_map(parse_event).collect::<Vec<_>>())
            }
        })
        .collect();
    let mut out = gather("the activity log", all(reads).await)?;
    out.sort_by(|a, b| b.at.cmp(&a.at));
    out.truncate(MAX_EVENTS);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_administrative_events() {
        let v = json!({
            "caller": "dev@example.com",
            "category": {"value": "Administrative", "localizedValue": "Administrative"},
            "eventTimestamp": "2026-12-26T09:12:00.123Z",
            "level": "Informational",
            "operationName": {"value": "Microsoft.App/containerApps/write", "localizedValue": "Create or Update Container App"},
            "resourceId": "/subscriptions/s/resourceGroups/rg/providers/Microsoft.App/containerApps/ca-shop-api",
            "resourceType": {"value": "Microsoft.App/containerApps", "localizedValue": "Microsoft.App/containerApps"},
            "status": {"value": "Succeeded", "localizedValue": "Succeeded"}
        });
        let a = parse_event(&v).unwrap();
        assert_eq!(a.operation, "Create or Update Container App");
        assert_eq!(a.resource, "ca-shop-api");
        assert_eq!(a.status, "Succeeded");
        let mut policy = v.clone();
        policy["category"] = json!({"value": "Policy"});
        assert!(parse_event(&policy).is_none());
        let bare = json!({"operationName": {"value": "x/write"}, "status": {"value": "Started"}});
        assert_eq!(parse_event(&bare).unwrap().operation, "x/write");
    }
}
