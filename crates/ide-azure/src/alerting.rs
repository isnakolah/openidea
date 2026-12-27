//! What decides who hears about an alert: alert processing rules (`Microsoft.AlertsManagement/
//! actionRules`, `2021-08-08`), which silence alerts for a while, and one alert rule in full, with
//! its condition, scopes, action groups (by name only: their receivers are never read) and its
//! last firings.
//!
//! Silencing is a change: the UI builds the `az monitor alert-processing-rule` command and runs it
//! in the terminal after the person said yes. This module only reads.

use crate::client::{AzClient, all};
use crate::config::{AzureConfig, subscription_and_group};
use crate::json::{flag, items, last_segment, number, opt_text, text};
use crate::model::AzResourceKind;
use crate::resources::{classify, type_of_id};
use ide_core::{CancellationToken, IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;

const PROCESSING_API: &str = "2021-08-08";
const ALERTS_API: &str = "2019-05-05-preview";
const LOG_RULES_API: &str = "2023-03-15-preview";
const METRIC_RULES_API: &str = "2018-03-01";
const ACTIVITY_RULES_API: &str = "2020-10-01";
const SMART_RULES_API: &str = "2021-04-01";
/// The firings of a rule that are returned, newest first.
const MAX_FIRINGS: usize = 20;
/// The processing rules that are returned, the ones that matter now first.
const MAX_SILENCES: usize = 200;

/// An alert processing rule: during its schedule it removes (or adds) action groups of the alerts
/// in its scopes that match its conditions.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzSilence {
    pub id: String,
    pub name: String,
    pub subscription: String,
    pub resource_group: String,
    /// `RemoveAllActionGroups` (a silence) or `AddActionGroups`.
    pub action: String,
    pub enabled: bool,
    pub scopes: Vec<String>,
    pub conditions: Vec<AzSilenceCondition>,
    /// When it starts and ends, RFC 3339 when its time zone is UTC; as Azure wrote it otherwise.
    pub starts_at: Option<String>,
    pub ends_at: Option<String>,
    pub time_zone: Option<String>,
    /// It repeats (daily, weekly…) within its dates.
    pub recurring: bool,
    pub description: Option<String>,
    pub created_by: Option<String>,
    pub created_at: Option<String>,
    /// The environment its scopes are in; `None` when they span several or none.
    pub environment: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzSilenceCondition {
    pub field: String,
    pub operator: String,
    pub values: Vec<String>,
}

/// The processing rules of the environments' subscriptions that concern them.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzSilences {
    pub rules: Vec<AzSilence>,
    /// More rules than [`MAX_SILENCES`] were found.
    pub more: bool,
    /// Subscriptions that could not be read, with why.
    pub errors: Vec<String>,
}

/// A scope of a rule, with what the view knows of it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzScopeRef {
    pub id: String,
    pub name: String,
    pub kind: AzResourceKind,
    /// `microsoft.operationalinsights/workspaces`; empty for a subscription or resource group.
    #[serde(rename = "type")]
    pub type_: String,
    pub environment: Option<String>,
}

/// One time a rule fired.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzRuleFiring {
    pub id: String,
    pub started_at: String,
    pub resolved_at: Option<String>,
    /// `fired` or `resolved`.
    pub condition: String,
    /// `new`, `acknowledged` or `closed`.
    pub state: String,
    pub target: String,
    pub severity: String,
}

/// An alert rule in full.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzAlertRuleDetail {
    pub id: String,
    pub name: String,
    /// `log`, `metric`, `activity` or `smart` (smart detection, such as failure anomalies).
    pub kind: String,
    pub enabled: bool,
    pub severity: String,
    pub description: Option<String>,
    /// The query of a log search rule.
    pub query: Option<String>,
    /// What makes it fire, one line per criterion: "Count > 10, split by role".
    pub condition: Vec<String>,
    pub scopes: Vec<AzScopeRef>,
    pub frequency: Option<String>,
    pub window: Option<String>,
    /// It resolves by itself when the condition no longer holds.
    pub auto_mitigate: Option<bool>,
    /// The names of the action groups it notifies; never their receivers.
    pub action_groups: Vec<String>,
    pub environment: Option<String>,
    /// The newest firings of the last 30 days.
    pub firings: Vec<AzRuleFiring>,
    /// How many times it fired in the last 30 days (also past the ones listed).
    pub fired_30d: u64,
    /// `Microsoft.Insights/scheduledQueryRules`: what a copy of it is created as.
    pub resource_type: String,
    pub api_version: String,
    /// The rule as a JSON body to create a copy with (location, kind, tags, properties), without
    /// what Azure fills in; `None` when the rule cannot be copied.
    pub template: Option<String>,
}

/// `2026-12-26T10:58:00` in UTC as RFC 3339; anything else as it is.
fn schedule_time(raw: Option<String>, utc: bool) -> Option<String> {
    let raw = raw?;
    if !utc || raw.ends_with('Z') || raw.contains('+') {
        return Some(raw);
    }
    Some(format!("{}Z", raw.trim_end_matches('Z')))
}

/// The environment the scopes are in: the one of a resource group, else the only environment of a
/// subscription; `None` when they name several or none.
fn env_of_scopes<'a>(config: &'a AzureConfig, scopes: &[String]) -> Option<&'a str> {
    let mut found: Option<&str> = None;
    for scope in scopes {
        let env = match config.env_of(scope) {
            Some(env) => Some(env.name.as_str()),
            None => {
                let sub = subscription_of(scope)?;
                let mut envs =
                    config.environments.iter().filter(|e| config.subscription_of(e).eq_ignore_ascii_case(sub));
                match (envs.next(), envs.next()) {
                    (Some(only), None) => Some(only.name.as_str()),
                    _ => None,
                }
            }
        };
        match (found, env) {
            (_, None) => return None,
            (None, Some(e)) => found = Some(e),
            (Some(f), Some(e)) if f.eq_ignore_ascii_case(e) => {}
            _ => return None,
        }
    }
    found
}

/// The subscription of an ARM id or scope.
fn subscription_of(id: &str) -> Option<&str> {
    let mut parts = id.split('/').filter(|p| !p.is_empty());
    while let Some(p) = parts.next() {
        if p.eq_ignore_ascii_case("subscriptions") {
            return parts.next();
        }
    }
    None
}

/// Whether `scope` is in, or contains, one of the environments: a subscription of the config, or a
/// resource group (or resource) of an environment.
fn concerns(config: &AzureConfig, scope: &str) -> bool {
    if config.env_of(scope).is_some() {
        return true;
    }
    subscription_and_group(scope).is_none()
        && subscription_of(scope).is_some_and(|s| config.subscriptions().iter().any(|c| c.eq_ignore_ascii_case(s)))
}

/// A processing rule; `None` when none of its scopes concerns the environments.
pub fn parse_silence(v: &Value, config: &AzureConfig) -> Option<AzSilence> {
    let scopes: Vec<String> =
        items(v, "/properties/scopes").iter().filter_map(Value::as_str).map(str::to_owned).collect();
    if !scopes.iter().any(|s| concerns(config, s)) {
        return None;
    }
    let id = text(v, "/id");
    let (subscription, resource_group) =
        subscription_and_group(&id).map(|(s, g)| (s.to_owned(), g.to_owned())).unwrap_or_default();
    let time_zone = opt_text(v, "/properties/schedule/timeZone");
    let utc = time_zone.as_deref().is_none_or(|z| z.eq_ignore_ascii_case("UTC"));
    let conditions = items(v, "/properties/conditions")
        .iter()
        .map(|c| AzSilenceCondition {
            field: text(c, "/field"),
            operator: text(c, "/operator"),
            values: items(c, "/values").iter().filter_map(Value::as_str).map(str::to_owned).collect(),
        })
        .collect();
    Some(AzSilence {
        name: text(v, "/name"),
        subscription,
        resource_group,
        action: items(v, "/properties/actions").iter().find_map(|a| opt_text(a, "/actionType")).unwrap_or_default(),
        enabled: flag(v, "/properties/enabled").unwrap_or(true),
        environment: env_of_scopes(config, &scopes).map(str::to_owned),
        scopes,
        conditions,
        starts_at: schedule_time(opt_text(v, "/properties/schedule/effectiveFrom"), utc),
        ends_at: schedule_time(opt_text(v, "/properties/schedule/effectiveUntil"), utc),
        time_zone,
        recurring: !items(v, "/properties/schedule/recurrences").is_empty(),
        description: opt_text(v, "/properties/description"),
        created_by: opt_text(v, "/systemData/createdBy"),
        created_at: opt_text(v, "/systemData/createdAt"),
        id,
    })
}

/// Rules that silence first, then by when they end (the soonest first), then by name.
fn silence_order(rules: &mut [AzSilence]) {
    rules.sort_by(|a, b| {
        let silencing = |r: &AzSilence| !r.action.eq_ignore_ascii_case("RemoveAllActionGroups");
        (silencing(a), a.ends_at.is_none(), &a.ends_at, a.name.to_lowercase()).cmp(&(
            silencing(b),
            b.ends_at.is_none(),
            &b.ends_at,
            b.name.to_lowercase(),
        ))
    });
}

/// The processing rules of every subscription of the environments that concern them.
pub async fn silences(client: &AzClient, config: &AzureConfig, cancel: &CancellationToken) -> IdeResult<AzSilences> {
    let subscriptions = config.subscriptions();
    let reads = subscriptions
        .iter()
        .map(|s| {
            let (client, s, cancel) = (client.clone(), s.clone(), cancel.clone());
            async move {
                let path = format!("/subscriptions/{s}/providers/Microsoft.AlertsManagement/actionRules");
                (s, client.arm_list(&path, PROCESSING_API, &[], &cancel).await)
            }
        })
        .collect();
    let mut rules = Vec::new();
    let mut errors = Vec::new();
    let mut any_ok = false;
    let mut first_error = None;
    for (s, found) in all(reads).await {
        match found {
            Ok(list) => {
                any_ok = true;
                rules.extend(list.iter().filter_map(|v| parse_silence(v, config)));
            }
            Err(e) => {
                errors.push(format!("{s}: {}", e.message));
                first_error.get_or_insert(e);
            }
        }
    }
    if let (false, Some(e)) = (any_ok, first_error) {
        return Err(e);
    }
    silence_order(&mut rules);
    let more = rules.len() > MAX_SILENCES;
    rules.truncate(MAX_SILENCES);
    Ok(AzSilences { rules, more, errors })
}

/// The kind of rule an id names, its api-version and its ARM type; `None` for anything else.
pub fn rule_type(id: &str) -> Option<(&'static str, &'static str, &'static str)> {
    match type_of_id(id).to_ascii_lowercase().as_str() {
        "microsoft.insights/scheduledqueryrules" => {
            Some(("log", LOG_RULES_API, "Microsoft.Insights/scheduledQueryRules"))
        }
        "microsoft.insights/metricalerts" => Some(("metric", METRIC_RULES_API, "Microsoft.Insights/metricAlerts")),
        "microsoft.insights/activitylogalerts" => {
            Some(("activity", ACTIVITY_RULES_API, "Microsoft.Insights/activityLogAlerts"))
        }
        "microsoft.alertsmanagement/smartdetectoralertrules" => {
            Some(("smart", SMART_RULES_API, "Microsoft.AlertsManagement/smartDetectorAlertRules"))
        }
        _ => None,
    }
}

/// `Sev3` for a number or a string severity.
fn severity(v: &Value, ptr: &str) -> String {
    match v.pointer(ptr) {
        Some(Value::Number(n)) => n.as_u64().map(|n| format!("Sev{n}")).unwrap_or_default(),
        Some(Value::String(s)) if s.starts_with("Sev") => s.clone(),
        Some(Value::String(s)) if s.parse::<u8>().is_ok() => format!("Sev{s}"),
        _ => String::new(),
    }
}

/// `>` for `GreaterThan`.
fn operator(op: &str) -> &str {
    match op {
        "GreaterThan" => ">",
        "GreaterThanOrEqual" => "≥",
        "LessThan" => "<",
        "LessThanOrEqual" => "≤",
        "Equals" | "Equal" => "=",
        "NotEquals" => "≠",
        other => other,
    }
}

fn threshold(v: &Value) -> String {
    match v.get("threshold") {
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::String(s)) => s.clone(),
        _ => String::new(),
    }
}

/// ", split by role" / ", where role = api, bff".
fn dimensions_text(c: &Value) -> String {
    let mut out = String::new();
    for d in items(c, "/dimensions") {
        let name = text(d, "/name");
        let values: Vec<&str> = items(d, "/values").iter().filter_map(Value::as_str).collect();
        if name.is_empty() {
            continue;
        }
        if values.is_empty() || values == ["*"] {
            out.push_str(&format!(", split by {name}"));
        } else {
            let op = if text(d, "/operator").eq_ignore_ascii_case("Exclude") { "≠" } else { "=" };
            out.push_str(&format!(", where {name} {op} {}", values.join(", ")));
        }
    }
    out
}

/// What makes a rule fire, one line per criterion, and the query of a log search rule.
pub fn condition_of(kind: &str, v: &Value) -> (Vec<String>, Option<String>) {
    let mut lines = Vec::new();
    let mut query = None;
    match kind {
        "log" => {
            for c in items(v, "/properties/criteria/allOf") {
                if query.is_none() {
                    query = opt_text(c, "/query");
                }
                let measure = match opt_text(c, "/metricMeasureColumn") {
                    Some(col) => format!("{} of {col}", text(c, "/timeAggregation")),
                    None => opt_text(c, "/timeAggregation").unwrap_or_else(|| "Count".to_owned()),
                };
                let mut line = format!("{measure} {} {}", operator(&text(c, "/operator")), threshold(c));
                line.push_str(&dimensions_text(c));
                if let (Some(n), Some(min)) = (
                    number(c, "/failingPeriods/numberOfEvaluationPeriods"),
                    number(c, "/failingPeriods/minFailingPeriodsToAlert"),
                ) && n > 1.0
                {
                    line.push_str(&format!(", in {min} of {n} periods"));
                }
                lines.push(line.trim().to_owned());
            }
        }
        "metric" => {
            for c in items(v, "/properties/criteria/allOf") {
                let metric = text(c, "/metricName");
                let aggregation = text(c, "/timeAggregation");
                let mut line = if text(c, "/criterionType").eq_ignore_ascii_case("DynamicThresholdCriterion") {
                    format!(
                        "{aggregation} {metric} {} a dynamic threshold ({} sensitivity)",
                        operator(&text(c, "/operator")),
                        text(c, "/alertSensitivity")
                    )
                } else {
                    format!("{aggregation} {metric} {} {}", operator(&text(c, "/operator")), threshold(c))
                };
                line.push_str(&dimensions_text(c));
                lines.push(line.trim().to_owned());
            }
        }
        "activity" => {
            for c in items(v, "/properties/condition/allOf") {
                let field = text(c, "/field");
                if let Some(eq) = opt_text(c, "/equals") {
                    lines.push(format!("{field} = {eq}"));
                } else if let Some(like) = opt_text(c, "/containsAny/0") {
                    lines.push(format!("{field} contains {like}"));
                } else {
                    let any: Vec<String> = items(c, "/anyOf")
                        .iter()
                        .map(|a| format!("{} = {}", text(a, "/field"), text(a, "/equals")))
                        .collect();
                    if !any.is_empty() {
                        lines.push(any.join(" or "));
                    }
                }
            }
        }
        "smart" => {
            if let Some(detector) = opt_text(v, "/properties/detector/id") {
                lines.push(format!("Smart detection: {detector}"));
            }
        }
        _ => {}
    }
    (lines, query)
}

/// The action group ids of a rule of `kind`.
pub fn action_group_ids(kind: &str, v: &Value) -> Vec<String> {
    let strings =
        |ptr: &str| -> Vec<String> { items(v, ptr).iter().filter_map(Value::as_str).map(str::to_owned).collect() };
    let mut ids = match kind {
        "log" => strings("/properties/actions/actionGroups"),
        "metric" => items(v, "/properties/actions").iter().filter_map(|a| opt_text(a, "/actionGroupId")).collect(),
        "activity" => {
            items(v, "/properties/actions/actionGroups").iter().filter_map(|a| opt_text(a, "/actionGroupId")).collect()
        }
        "smart" => strings("/properties/actionGroups/groupIds"),
        _ => Vec::new(),
    };
    ids.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
    ids
}

/// The properties Azure fills in, left out of a copy.
const READ_ONLY: &[&str] = &[
    "provisioningState",
    "createdWithApiVersion",
    "isLegacyLogAnalyticsRule",
    "isWorkspaceAlertsStorageConfigured",
    "lastUpdatedTime",
];

/// A rule as the body of a PUT that creates a copy: location, kind, tags and properties.
pub fn template_of(v: &Value) -> Option<String> {
    let mut properties = v.get("properties")?.clone();
    if let Some(map) = properties.as_object_mut() {
        for key in READ_ONLY {
            map.remove(*key);
        }
    }
    let mut body = serde_json::Map::new();
    for key in ["location", "kind", "tags"] {
        if let Some(x) = v.get(key).filter(|x| !x.is_null()) {
            body.insert(key.to_owned(), x.clone());
        }
    }
    body.insert("properties".to_owned(), properties);
    serde_json::to_string(&Value::Object(body)).ok()
}

fn scope_ref(id: &str, config: &AzureConfig) -> AzScopeRef {
    let type_ = type_of_id(id);
    AzScopeRef {
        name: last_segment(id),
        kind: classify(&type_),
        type_: type_.to_ascii_lowercase(),
        environment: config.env_of(id).map(|e| e.name.clone()),
        id: id.to_owned(),
    }
}

/// A firing of a rule from Alerts Management.
pub fn parse_firing(v: &Value) -> AzRuleFiring {
    let null = Value::Null;
    let e = v.pointer("/properties/essentials").unwrap_or(&null);
    let target_id = text(e, "/targetResource");
    AzRuleFiring {
        id: text(v, "/id"),
        started_at: text(e, "/startDateTime"),
        resolved_at: opt_text(e, "/monitorConditionResolvedDateTime"),
        condition: text(e, "/monitorCondition").to_ascii_lowercase(),
        state: text(e, "/alertState").to_ascii_lowercase(),
        target: opt_text(e, "/targetResourceName").unwrap_or_else(|| last_segment(&target_id)),
        severity: severity(e, "/severity"),
    }
}

/// A rule read from ARM, without its firings.
pub fn parse_rule_detail(v: &Value, config: &AzureConfig) -> IdeResult<AzAlertRuleDetail> {
    let id = text(v, "/id");
    let (kind, api_version, resource_type) =
        rule_type(&id).ok_or_else(|| IdeError::invalid(format!("not an alert rule: {id}")))?;
    let scope_ptr = if kind == "smart" { "/properties/scope" } else { "/properties/scopes" };
    let scopes: Vec<AzScopeRef> =
        items(v, scope_ptr).iter().filter_map(Value::as_str).map(|s| scope_ref(s, config)).collect();
    let scope_ids: Vec<String> = scopes.iter().map(|s| s.id.clone()).collect();
    let (condition, query) = condition_of(kind, v);
    let enabled = match kind {
        "smart" => !text(v, "/properties/state").eq_ignore_ascii_case("Disabled"),
        _ => flag(v, "/properties/enabled").unwrap_or(true),
    };
    let (frequency, window) = match kind {
        "activity" => (None, None),
        "smart" => (opt_text(v, "/properties/frequency"), None),
        _ => (opt_text(v, "/properties/evaluationFrequency"), opt_text(v, "/properties/windowSize")),
    };
    Ok(AzAlertRuleDetail {
        name: text(v, "/name"),
        kind: kind.to_owned(),
        enabled,
        severity: if kind == "activity" { String::new() } else { severity(v, "/properties/severity") },
        description: opt_text(v, "/properties/description"),
        query,
        condition,
        environment: env_of_scopes(config, &scope_ids)
            .map(str::to_owned)
            .or_else(|| config.env_of(&id).map(|e| e.name.clone())),
        scopes,
        frequency,
        window,
        auto_mitigate: flag(v, "/properties/autoMitigate"),
        action_groups: action_group_ids(kind, v).iter().map(|g| last_segment(g)).collect(),
        firings: Vec::new(),
        fired_30d: 0,
        resource_type: resource_type.to_owned(),
        api_version: api_version.to_owned(),
        template: template_of(v),
        id,
    })
}

/// One alert rule in full, with its firings of the last 30 days.
pub async fn rule(
    client: &AzClient,
    config: &AzureConfig,
    rule_id: &str,
    cancel: &CancellationToken,
) -> IdeResult<AzAlertRuleDetail> {
    let rule_id = rule_id.trim();
    let (_, api_version, _) =
        rule_type(rule_id).ok_or_else(|| IdeError::invalid(format!("not an alert rule: {rule_id}")))?;
    let subscription =
        subscription_of(rule_id).ok_or_else(|| IdeError::invalid(format!("not an alert rule: {rule_id}")))?.to_owned();
    let alerts_path = format!("/subscriptions/{subscription}/providers/Microsoft.AlertsManagement/alerts");
    let alerts_query = [("alertRule", rule_id), ("timeRange", "30d"), ("includeContext", "false")];
    let (found, fired) = futures::join!(
        client.arm_get(rule_id, api_version, cancel),
        client.arm_list(&alerts_path, ALERTS_API, &alerts_query, cancel),
    );
    let mut detail = parse_rule_detail(&found?, config)?;
    // The rule is worth showing without its firings.
    match fired {
        Ok(list) => {
            let mut firings: Vec<AzRuleFiring> = list.iter().map(parse_firing).collect();
            firings.sort_by(|a, b| b.started_at.cmp(&a.started_at));
            detail.fired_30d = firings.len() as u64;
            firings.truncate(MAX_FIRINGS);
            detail.firings = firings;
        }
        Err(e) => tracing::info!("firings of {rule_id}: {}", e.message),
    }
    Ok(detail)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const SUB: &str = "00000000-0000-0000-0000-000000000001";
    const OTHER: &str = "00000000-0000-0000-0000-000000000009";

    fn config() -> AzureConfig {
        crate::config::parse(&format!(
            "version = 1\nsubscription = \"{SUB}\"\n[[environment]]\nname = \"dev\"\nresource_groups = [\"rg-dev\"]\n"
        ))
        .unwrap()
    }

    #[test]
    fn reads_a_silence_of_an_environment() {
        let v = json!({
            "id": format!("/subscriptions/{SUB}/resourceGroups/rg-dev/providers/Microsoft.AlertsManagement/actionRules/silence-5xx"),
            "name": "silence-5xx",
            "properties": {
                "scopes": [format!("/subscriptions/{SUB}/resourceGroups/rg-dev")],
                "conditions": [{"field": "AlertRuleId", "operator": "Equals", "values": ["/x/rule"]}],
                "schedule": {"effectiveFrom": "2026-12-26T10:58:00", "effectiveUntil": "2026-12-26T11:58:00", "timeZone": "UTC"},
                "actions": [{"actionType": "RemoveAllActionGroups"}],
                "enabled": true,
                "description": "ORD-812"
            },
            "systemData": {"createdBy": "dev@example.org", "createdAt": "2026-12-26T10:58:03Z"}
        });
        let s = parse_silence(&v, &config()).unwrap();
        assert_eq!((s.resource_group.as_str(), s.action.as_str()), ("rg-dev", "RemoveAllActionGroups"));
        assert_eq!(s.starts_at.as_deref(), Some("2026-12-26T10:58:00Z"));
        assert_eq!(s.ends_at.as_deref(), Some("2026-12-26T11:58:00Z"));
        assert_eq!(s.environment.as_deref(), Some("dev"));
        assert_eq!(s.conditions[0].values, ["/x/rule"]);
        assert!(!s.recurring);

        let mut local = v.clone();
        local["properties"]["schedule"]["timeZone"] = json!("Pacific Standard Time");
        assert_eq!(parse_silence(&local, &config()).unwrap().ends_at.as_deref(), Some("2026-12-26T11:58:00"));

        let mut whole = v.clone();
        whole["properties"]["scopes"] = json!([format!("/subscriptions/{SUB}")]);
        assert_eq!(parse_silence(&whole, &config()).unwrap().environment.as_deref(), Some("dev"));

        let mut elsewhere = v;
        elsewhere["properties"]["scopes"] = json!([format!("/subscriptions/{OTHER}/resourceGroups/rg-x")]);
        assert!(parse_silence(&elsewhere, &config()).is_none());
    }

    #[test]
    fn orders_silences_that_end_first() {
        let mk = |name: &str, action: &str, ends: Option<&str>| AzSilence {
            id: name.into(),
            name: name.into(),
            subscription: String::new(),
            resource_group: String::new(),
            action: action.into(),
            enabled: true,
            scopes: vec![],
            conditions: vec![],
            starts_at: None,
            ends_at: ends.map(str::to_owned),
            time_zone: None,
            recurring: false,
            description: None,
            created_by: None,
            created_at: None,
            environment: None,
        };
        let mut rules = vec![
            mk("add", "AddActionGroups", None),
            mk("forever", "RemoveAllActionGroups", None),
            mk("late", "RemoveAllActionGroups", Some("2026-12-27T00:00:00Z")),
            mk("soon", "RemoveAllActionGroups", Some("2026-12-26T12:00:00Z")),
        ];
        silence_order(&mut rules);
        let names: Vec<&str> = rules.iter().map(|r| r.name.as_str()).collect();
        assert_eq!(names, ["soon", "late", "forever", "add"]);
    }

    fn log_rule() -> Value {
        json!({
            "id": format!("/subscriptions/{SUB}/resourceGroups/rg-dev/providers/microsoft.insights/scheduledqueryrules/http-5xx"),
            "name": "http-5xx",
            "location": "eastus",
            "kind": "LogAlert",
            "tags": {},
            "properties": {
                "severity": 1,
                "enabled": true,
                "description": "One container answers with 5xx",
                "evaluationFrequency": "PT5M",
                "windowSize": "PT1H",
                "scopes": [format!("/subscriptions/{SUB}/resourceGroups/rg-dev/providers/Microsoft.OperationalInsights/workspaces/log-dev")],
                "criteria": {"allOf": [{
                    "query": "AppRequests | where toint(ResultCode) >= 500",
                    "timeAggregation": "Count",
                    "operator": "GreaterThanOrEqual",
                    "threshold": 10,
                    "dimensions": [{"name": "AppRoleName", "operator": "Include", "values": ["*"]}],
                    "failingPeriods": {"numberOfEvaluationPeriods": 1, "minFailingPeriodsToAlert": 1}
                }]},
                "autoMitigate": true,
                "actions": {"actionGroups": [format!("/subscriptions/{OTHER}/resourceGroups/rg-shared/providers/microsoft.insights/actionGroups/ag-team")]},
                "provisioningState": "Succeeded",
                "createdWithApiVersion": "2021-08-01"
            }
        })
    }

    #[test]
    fn reads_a_log_rule_in_full() {
        let d = parse_rule_detail(&log_rule(), &config()).unwrap();
        assert_eq!((d.kind.as_str(), d.severity.as_str()), ("log", "Sev1"));
        assert_eq!(d.condition, ["Count ≥ 10, split by AppRoleName"]);
        assert!(d.query.as_deref().is_some_and(|q| q.contains("ResultCode")));
        assert_eq!(d.action_groups, ["ag-team"]);
        assert_eq!(d.scopes[0].kind, AzResourceKind::LogAnalytics);
        assert_eq!(d.scopes[0].environment.as_deref(), Some("dev"));
        assert_eq!(d.environment.as_deref(), Some("dev"));
        assert_eq!((d.frequency.as_deref(), d.window.as_deref()), (Some("PT5M"), Some("PT1H")));
        assert_eq!(d.resource_type, "Microsoft.Insights/scheduledQueryRules");
        let template: Value = serde_json::from_str(d.template.as_deref().unwrap()).unwrap();
        assert_eq!(template["kind"], "LogAlert");
        assert!(template["properties"].get("provisioningState").is_none());
        assert!(template["properties"].get("createdWithApiVersion").is_none());
        assert!(template.get("id").is_none());
    }

    #[test]
    fn reads_metric_activity_and_smart_rules() {
        let metric = json!({"id": format!("/subscriptions/{SUB}/resourceGroups/rg-dev/providers/Microsoft.Insights/metricAlerts/cpu"),
            "properties": {"severity": 2, "scopes": [], "criteria": {"allOf": [
                {"metricName": "CpuPercentage", "timeAggregation": "Average", "operator": "GreaterThan", "threshold": 80,
                 "dimensions": [{"name": "revisionName", "operator": "Include", "values": ["r1", "r2"]}]}]},
                "actions": [{"actionGroupId": "/x/actionGroups/ag-1"}, {"actionGroupId": "/x/actionGroups/AG-1"}]}});
        let d = parse_rule_detail(&metric, &config()).unwrap();
        assert_eq!(d.condition, ["Average CpuPercentage > 80, where revisionName = r1, r2"]);
        assert_eq!(d.action_groups, ["ag-1"]);

        let activity = json!({"id": format!("/subscriptions/{SUB}/resourceGroups/rg-dev/providers/Microsoft.Insights/activityLogAlerts/deleted"),
            "properties": {"enabled": false, "scopes": [format!("/subscriptions/{SUB}")], "condition": {"allOf": [
                {"field": "category", "equals": "Administrative"},
                {"anyOf": [{"field": "operationName", "equals": "Microsoft.App/containerApps/delete"}]}]},
                "actions": {"actionGroups": [{"actionGroupId": "/x/actionGroups/ag-2"}]}}});
        let d = parse_rule_detail(&activity, &config()).unwrap();
        assert!(!d.enabled);
        assert_eq!(d.condition, ["category = Administrative", "operationName = Microsoft.App/containerApps/delete"]);
        assert_eq!(d.severity, "");
        assert_eq!(d.action_groups, ["ag-2"]);

        let smart = json!({"id": format!("/subscriptions/{SUB}/resourceGroups/rg-dev/providers/microsoft.alertsmanagement/smartDetectorAlertRules/failure-anomalies"),
            "properties": {"state": "Enabled", "severity": "Sev3", "frequency": "PT1M", "detector": {"id": "FailureAnomaliesDetector"},
                "scope": [format!("/subscriptions/{SUB}/resourceGroups/rg-dev/providers/microsoft.insights/components/appi-dev")],
                "actionGroups": {"groupIds": ["/x/actionGroups/ag-3"]}}});
        let d = parse_rule_detail(&smart, &config()).unwrap();
        assert_eq!((d.kind.as_str(), d.enabled), ("smart", true));
        assert_eq!(d.scopes[0].kind, AzResourceKind::AppInsights);
        assert_eq!(d.action_groups, ["ag-3"]);

        let bad = json!({"id": "/subscriptions/s/resourceGroups/rg/providers/Microsoft.Web/sites/x"});
        assert!(parse_rule_detail(&bad, &config()).is_err());
    }

    #[test]
    fn reads_firings() {
        let f = parse_firing(&json!({"id": "a", "properties": {"essentials": {
            "startDateTime": "2026-12-26T10:44:00Z", "monitorCondition": "Resolved", "alertState": "Closed",
            "monitorConditionResolvedDateTime": "2026-12-26T11:20:00Z",
            "targetResource": "/s/x/providers/y/z/log-dev", "severity": "Sev1"}}}));
        assert_eq!((f.condition.as_str(), f.state.as_str(), f.target.as_str()), ("resolved", "closed", "log-dev"));
        assert_eq!(f.resolved_at.as_deref(), Some("2026-12-26T11:20:00Z"));
    }
}
