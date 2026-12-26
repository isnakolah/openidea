//! The signed-in user's Privileged Identity Management roles on the project's subscriptions
//! (`2020-10-01`, `$filter=asTarget()`): eligible ones and active ones.

use crate::client::{AzClient, all};
use crate::config::AzureConfig;
use crate::json::{opt_text, text};
use crate::model::{AzPim, AzRole};
use ide_core::{CancellationToken, IdeResult};
use serde_json::Value;
use std::collections::HashSet;

const API: &str = "2020-10-01";

fn role(v: &Value, eligibility_ptr: &str) -> AzRole {
    let scope = text(v, "/properties/scope");
    AzRole {
        id: text(v, "/id"),
        scope_name: opt_text(v, "/properties/expandedProperties/scope/displayName")
            .unwrap_or_else(|| crate::json::last_segment(&scope)),
        scope,
        role_definition_id: text(v, "/properties/roleDefinitionId"),
        role_name: text(v, "/properties/expandedProperties/roleDefinition/displayName"),
        principal_id: text(v, "/properties/principalId"),
        eligibility_schedule_id: opt_text(v, eligibility_ptr),
        start_at: opt_text(v, "/properties/startDateTime"),
        end_at: opt_text(v, "/properties/endDateTime"),
        member_type: text(v, "/properties/memberType"),
    }
}

/// A `roleEligibilityScheduleInstances` item.
pub fn parse_eligible(v: &Value) -> AzRole {
    role(v, "/properties/roleEligibilityScheduleId")
}

/// A `roleAssignmentScheduleInstances` item.
pub fn parse_active(v: &Value) -> AzRole {
    role(v, "/properties/linkedRoleEligibilityScheduleId")
}

fn sorted(mut roles: Vec<AzRole>) -> Vec<AzRole> {
    let mut seen = HashSet::new();
    roles.retain(|r| seen.insert(r.id.to_lowercase()));
    roles.sort_by(|a, b| (&a.role_name, &a.scope_name).cmp(&(&b.role_name, &b.scope_name)));
    roles
}

/// The roles the user may activate, and those active now, on every subscription of the config.
pub async fn roles(client: &AzClient, config: &AzureConfig, cancel: &CancellationToken) -> IdeResult<AzPim> {
    let reads = config
        .subscriptions()
        .into_iter()
        .map(|s| {
            let (client, cancel) = (client.clone(), cancel.clone());
            async move {
                let base = format!("/subscriptions/{s}/providers/Microsoft.Authorization");
                let filter = [("$filter", "asTarget()")];
                let eligible = format!("{base}/roleEligibilityScheduleInstances");
                let active = format!("{base}/roleAssignmentScheduleInstances");
                futures::join!(
                    client.arm_list(&eligible, API, &filter, &cancel),
                    client.arm_list(&active, API, &filter, &cancel),
                )
            }
        })
        .collect();
    let mut eligible = Vec::new();
    let mut active = Vec::new();
    for (e, a) in all(reads).await {
        eligible.extend(e?.iter().map(parse_eligible));
        active.extend(a?.iter().map(parse_active));
    }
    Ok(AzPim { eligible: sorted(eligible), active: sorted(active) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn instance(id: &str, link: &str) -> Value {
        json!({
            "id": id,
            "properties": {
                "scope": "/subscriptions/00000000-0000-0000-0000-000000000001",
                "roleDefinitionId": "/subscriptions/00000000-0000-0000-0000-000000000001/providers/Microsoft.Authorization/roleDefinitions/b24988ac",
                "principalId": "p1",
                "principalType": "User",
                link: "/subscriptions/00000000-0000-0000-0000-000000000001/providers/Microsoft.Authorization/roleEligibilitySchedules/e1",
                "startDateTime": "2026-12-26T08:00:00Z",
                "endDateTime": "2026-12-26T10:00:00Z",
                "memberType": "Direct",
                "expandedProperties": {
                    "scope": {"displayName": "Shop Dev", "type": "subscription"},
                    "roleDefinition": {"displayName": "Contributor", "type": "BuiltInRole"},
                    "principal": {"displayName": "Dev", "type": "User"}
                }
            }
        })
    }

    #[test]
    fn parses_eligible_and_active_roles() {
        let e = parse_eligible(&instance("i1", "roleEligibilityScheduleId"));
        assert_eq!(
            (e.role_name.as_str(), e.scope_name.as_str(), e.member_type.as_str()),
            ("Contributor", "Shop Dev", "Direct")
        );
        assert!(e.eligibility_schedule_id.as_deref().is_some_and(|id| id.ends_with("/e1")));
        let a = parse_active(&instance("i2", "linkedRoleEligibilityScheduleId"));
        assert_eq!(a.end_at.as_deref(), Some("2026-12-26T10:00:00Z"));
        assert!(a.eligibility_schedule_id.is_some());
        let permanent = parse_active(&instance("i3", "roleAssignmentScheduleId"));
        assert_eq!(permanent.eligibility_schedule_id, None);
    }

    #[test]
    fn drops_duplicates() {
        let roles = sorted(vec![parse_eligible(&instance("A", "x")), parse_eligible(&instance("a", "x"))]);
        assert_eq!(roles.len(), 1);
    }
}
