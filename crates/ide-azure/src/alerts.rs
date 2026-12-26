//! Alerts on the environments' resources: fired ones from Alerts Management
//! (`2019-05-05-preview`), and the rules that fire them (log search, metric and activity log
//! alert rules).

use crate::client::{AzClient, all};
use crate::config::AzureConfig;
use crate::json::{flag, items, opt_text, text};
use crate::model::{AzAlertRule, AzAlertRuleKind, AzAlerts, AzFiredAlert};
use ide_core::{CancellationToken, IdeResult};
use serde_json::Value;

const ALERTS_API: &str = "2019-05-05-preview";
const LOG_RULES_API: &str = "2023-03-15-preview";
const METRIC_RULES_API: &str = "2018-03-01";
const ACTIVITY_RULES_API: &str = "2020-10-01";

/// `Sev3` for a number or a string severity.
fn severity(v: &Value, ptr: &str) -> String {
    match v.pointer(ptr) {
        Some(Value::Number(n)) => n.as_u64().map(|n| format!("Sev{n}")).unwrap_or_default(),
        Some(Value::String(s)) if s.starts_with("Sev") => s.clone(),
        Some(Value::String(s)) if s.parse::<u8>().is_ok() => format!("Sev{s}"),
        _ => String::new(),
    }
}

/// A fired alert; `None` when its target is not in one of the environments.
pub fn parse_fired(v: &Value, config: &AzureConfig) -> Option<AzFiredAlert> {
    let e = v.pointer("/properties/essentials")?;
    let target_id = text(e, "/targetResource");
    let environment = config.env_of(&target_id).map(|env| env.name.clone())?;
    Some(AzFiredAlert {
        id: text(v, "/id"),
        name: text(v, "/name"),
        severity: severity(e, "/severity"),
        state: text(e, "/alertState").to_ascii_lowercase(),
        condition: text(e, "/monitorCondition").to_ascii_lowercase(),
        started_at: text(e, "/startDateTime"),
        target: opt_text(e, "/targetResourceName").unwrap_or_else(|| crate::json::last_segment(&target_id)),
        target_type: text(e, "/targetResourceType"),
        environment: Some(environment),
        description: opt_text(e, "/description"),
    })
}

/// A rule; `None` when none of its scopes is in one of the environments.
pub fn parse_rule(v: &Value, kind: AzAlertRuleKind, config: &AzureConfig) -> Option<AzAlertRule> {
    let scopes: Vec<String> =
        items(v, "/properties/scopes").iter().filter_map(Value::as_str).map(str::to_owned).collect();
    let environment = scopes.iter().find_map(|s| config.env_of(s)).map(|env| env.name.clone())?;
    let (frequency, window) = match kind {
        AzAlertRuleKind::Activity => (None, None),
        _ => (opt_text(v, "/properties/evaluationFrequency"), opt_text(v, "/properties/windowSize")),
    };
    Some(AzAlertRule {
        id: text(v, "/id"),
        name: text(v, "/name"),
        kind,
        enabled: flag(v, "/properties/enabled").unwrap_or(true),
        severity: if kind == AzAlertRuleKind::Activity { String::new() } else { severity(v, "/properties/severity") },
        description: opt_text(v, "/properties/description"),
        scopes,
        environment: Some(environment),
        frequency,
        window,
    })
}

/// Alerts fired in the last 7 days and the alert rules of every subscription of the
/// environments, kept when they concern the environments' resource groups.
pub async fn alerts(client: &AzClient, config: &AzureConfig, cancel: &CancellationToken) -> IdeResult<AzAlerts> {
    let subscriptions = config.subscriptions();
    let reads = subscriptions
        .iter()
        .map(|s| {
            let (client, s, cancel) = (client.clone(), s.clone(), cancel.clone());
            async move {
                let base = format!("/subscriptions/{s}/providers");
                let fired = client
                    .arm_list(
                        &format!("{base}/Microsoft.AlertsManagement/alerts"),
                        ALERTS_API,
                        &[("timeRange", "7d"), ("includeContext", "false")],
                        &cancel,
                    )
                    .await;
                let log_rules = format!("{base}/Microsoft.Insights/scheduledQueryRules");
                let metric_rules = format!("{base}/Microsoft.Insights/metricAlerts");
                let activity_rules = format!("{base}/Microsoft.Insights/activityLogAlerts");
                let (log, metric, activity) = futures::join!(
                    client.arm_list(&log_rules, LOG_RULES_API, &[], &cancel),
                    client.arm_list(&metric_rules, METRIC_RULES_API, &[], &cancel),
                    client.arm_list(&activity_rules, ACTIVITY_RULES_API, &[], &cancel),
                );
                (fired, log, metric, activity)
            }
        })
        .collect();
    let mut fired: Vec<AzFiredAlert> = Vec::new();
    let mut rules: Vec<AzAlertRule> = Vec::new();
    for (f, log, metric, activity) in all(reads).await {
        fired.extend(f?.iter().filter_map(|v| parse_fired(v, config)));
        for (found, kind) in
            [(log, AzAlertRuleKind::Log), (metric, AzAlertRuleKind::Metric), (activity, AzAlertRuleKind::Activity)]
        {
            rules.extend(found?.iter().filter_map(|v| parse_rule(v, kind, config)));
        }
    }
    fired.sort_by(|a, b| b.started_at.cmp(&a.started_at));
    rules.sort_by_key(|r| r.name.to_lowercase());
    Ok(AzAlerts { fired, rules })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const SUB: &str = "00000000-0000-0000-0000-000000000001";

    fn config() -> AzureConfig {
        crate::config::parse(&format!(
            "version = 1\nsubscription = \"{SUB}\"\n[[environment]]\nname = \"dev\"\nresource_groups = [\"rg-shop-dev\"]\n"
        ))
        .unwrap()
    }

    #[test]
    fn parses_a_fired_alert_of_an_environment() {
        let v = json!({
            "id": format!("/subscriptions/{SUB}/providers/Microsoft.AlertsManagement/alerts/a1"),
            "name": "Failed requests > 5",
            "properties": {"essentials": {
                "severity": "Sev1", "alertState": "New", "monitorCondition": "Fired",
                "targetResource": format!("/subscriptions/{SUB}/resourcegroups/rg-shop-dev/providers/microsoft.insights/components/ai-shop-dev"),
                "targetResourceName": "ai-shop-dev", "targetResourceType": "microsoft.insights/components",
                "startDateTime": "2026-12-26T09:00:00Z", "description": "More than 5 failures"
            }}
        });
        let a = parse_fired(&v, &config()).unwrap();
        assert_eq!((a.severity.as_str(), a.state.as_str(), a.condition.as_str()), ("Sev1", "new", "fired"));
        assert_eq!(a.environment.as_deref(), Some("dev"));
        assert_eq!(a.target, "ai-shop-dev");
        let mut elsewhere = v.clone();
        elsewhere["properties"]["essentials"]["targetResource"] =
            json!(format!("/subscriptions/{SUB}/resourcegroups/rg-other/providers/x/y/z"));
        assert!(parse_fired(&elsewhere, &config()).is_none());
    }

    #[test]
    fn parses_rules_of_each_kind() {
        let scope = format!("/subscriptions/{SUB}/resourceGroups/rg-shop-dev");
        let log = json!({"id": "l", "name": "Errors", "properties": {"severity": 2, "enabled": true, "scopes": [scope],
            "evaluationFrequency": "PT5M", "windowSize": "PT15M", "description": "d"}});
        let r = parse_rule(&log, AzAlertRuleKind::Log, &config()).unwrap();
        assert_eq!(
            (r.severity.as_str(), r.frequency.as_deref(), r.window.as_deref()),
            ("Sev2", Some("PT5M"), Some("PT15M"))
        );
        let activity = json!({"id": "a", "name": "Deleted", "properties": {"enabled": false, "scopes": [scope]}});
        let r = parse_rule(&activity, AzAlertRuleKind::Activity, &config()).unwrap();
        assert!(!r.enabled);
        assert_eq!(r.severity, "");
        let unrelated = json!({"id": "u", "name": "x", "properties": {"scopes": [format!("/subscriptions/{SUB}")]}});
        assert!(parse_rule(&unrelated, AzAlertRuleKind::Metric, &config()).is_none());
    }

    #[test]
    fn reads_severities_as_numbers_or_strings() {
        assert_eq!(severity(&json!({"s": 3}), "/s"), "Sev3");
        assert_eq!(severity(&json!({"s": "4"}), "/s"), "Sev4");
        assert_eq!(severity(&json!({"s": "Sev0"}), "/s"), "Sev0");
        assert_eq!(severity(&json!({}), "/s"), "");
    }
}
