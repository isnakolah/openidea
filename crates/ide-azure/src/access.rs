//! Who and what can do what in the environments: the managed identities the container apps run
//! as and their role assignments, the signed-in user's Privileged Identity Management roles at
//! every scope (subscription, resource group, resource, and those that come through a group), and
//! the access changes of the last days from the activity log.
//!
//! Only reads. Role names come from the role definitions of each subscription, cached for an hour.

use crate::client::{AzClient, all};
use crate::config::{AzureConfig, subscription_and_group};
use crate::json::{last_segment, opt_text, text};
use crate::model::AzRole;
use crate::{apps, pim, whole_seconds};
use ide_core::{CancellationToken, IdeError, IdeResult};
use jiff::{SignedDuration, Timestamp};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;
use std::time::{Duration, Instant};

const AUTH_API: &str = "2022-04-01";
const PIM_API: &str = "2020-10-01";
const IDENTITY_API: &str = "2023-01-31";
const ACTIVITY_API: &str = "2015-04-01";
/// Role definitions change rarely.
const DEFINITIONS_FOR: Duration = Duration::from_secs(60 * 60);
/// The most access events returned.
const MAX_EVENTS: usize = 500;
/// The most days the audit looks back.
const MAX_AUDIT_DAYS: u32 = 30;

/// Role names by the GUID of their definition, per subscription and when they were read.
type RoleNames = (Instant, HashMap<String, String>);
static DEFINITIONS: LazyLock<Mutex<HashMap<String, RoleNames>>> = LazyLock::new(Default::default);

/// One role assignment: a role on a scope.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzRoleAssignment {
    pub id: String,
    pub role_name: String,
    pub role_definition_id: String,
    pub scope: String,
    pub scope_name: String,
    /// `root`, `managementGroup`, `subscription`, `resourceGroup` or `resource`.
    pub scope_level: String,
    pub environment: Option<String>,
}

/// A managed identity a container app runs as.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzIdentity {
    /// The identity's resource id; an app's id for its system-assigned identity.
    pub id: String,
    pub name: String,
    /// `systemAssigned` or `userAssigned`.
    pub kind: String,
    pub principal_id: String,
    pub client_id: Option<String>,
    pub environment: Option<String>,
    /// The container apps that run as it.
    pub used_by: Vec<String>,
    pub roles: Vec<AzRoleAssignment>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzIdentities {
    pub identities: Vec<AzIdentity>,
    /// What could not be read; roles in subscriptions this sign-in cannot read are missing.
    pub errors: Vec<String>,
}

/// The signed-in user's PIM roles at every scope of the project.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzAccessRoles {
    pub eligible: Vec<AzRole>,
    pub active: Vec<AzRole>,
    /// Roles on scopes outside the project's subscriptions, not listed.
    pub outside_eligible: u32,
    pub outside_active: u32,
    pub errors: Vec<String>,
}

/// One change to access.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzAccessEvent {
    pub at: String,
    /// Who did it, as the activity log names them.
    pub caller: String,
    /// `grant`, `remove`, `activate`, `eligible` or `other`.
    pub action: String,
    pub operation: String,
    pub status: String,
    pub scope: String,
    pub scope_name: String,
    pub environment: Option<String>,
    pub role_name: Option<String>,
    /// To whom: a known identity's name, else the principal id.
    pub principal: Option<String>,
    pub principal_type: Option<String>,
    /// It went through Privileged Identity Management.
    pub through_pim: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzAccessAudit {
    pub events: Vec<AzAccessEvent>,
    pub days: u32,
    /// More events than were returned.
    pub more: bool,
    pub errors: Vec<String>,
}

/// The GUID at the end of a role definition id, in lower case.
pub fn definition_key(id: &str) -> String {
    last_segment(id).to_ascii_lowercase()
}

/// The level of a scope.
pub fn scope_level(scope: &str) -> &'static str {
    let lower = scope.trim().to_ascii_lowercase();
    if lower.is_empty() || lower == "/" {
        "root"
    } else if lower.starts_with("/providers/microsoft.management/managementgroups/") {
        "managementGroup"
    } else if lower.contains("/providers/") {
        "resource"
    } else if lower.contains("/resourcegroups/") {
        "resourceGroup"
    } else {
        "subscription"
    }
}

/// The scope of an assignment id (`{scope}/providers/Microsoft.Authorization/roleAssignments/{id}`).
pub fn scope_of_assignment(id: &str) -> String {
    let lower = id.to_ascii_lowercase();
    match lower.rfind("/providers/microsoft.authorization/") {
        Some(at) => id[..at].to_owned(),
        None => id.to_owned(),
    }
}

/// Whether `scope` is one of the project's subscriptions or inside one.
fn in_project(config: &AzureConfig, scope: &str) -> bool {
    let mut parts = scope.split('/').filter(|p| !p.is_empty());
    let sub = match (parts.next(), parts.next()) {
        (Some(s), Some(id)) if s.eq_ignore_ascii_case("subscriptions") => id,
        _ => return false,
    };
    config.subscriptions().iter().any(|s| s.eq_ignore_ascii_case(sub))
}

/// The environment of a scope: the one whose resource group holds it, else the only environment of
/// its subscription.
fn env_of_scope(config: &AzureConfig, scope: &str) -> Option<String> {
    if let Some(env) = config.env_of(scope) {
        return Some(env.name.clone());
    }
    if subscription_and_group(scope).is_some() {
        return None;
    }
    let sub = scope.split('/').filter(|p| !p.is_empty()).nth(1)?;
    let mut envs = config.environments.iter().filter(|e| config.subscription_of(e).eq_ignore_ascii_case(sub));
    match (envs.next(), envs.next()) {
        (Some(only), None) => Some(only.name.clone()),
        _ => None,
    }
}

/// A role assignment as ARM lists it, named with `names`.
pub fn parse_assignment(v: &Value, names: &HashMap<String, String>, config: &AzureConfig) -> AzRoleAssignment {
    let scope = text(v, "/properties/scope");
    let role_definition_id = text(v, "/properties/roleDefinitionId");
    AzRoleAssignment {
        id: text(v, "/id"),
        role_name: names
            .get(&definition_key(&role_definition_id))
            .cloned()
            .unwrap_or_else(|| definition_key(&role_definition_id)),
        role_definition_id,
        scope_name: if scope_level(&scope) == "root" { "/".to_owned() } else { last_segment(&scope) },
        scope_level: scope_level(&scope).to_owned(),
        environment: env_of_scope(config, &scope),
        scope,
    }
}

/// Role names of a subscription's role definitions (built-in and custom), cached for an hour.
async fn role_names(client: &AzClient, subscription: &str, cancel: &CancellationToken) -> HashMap<String, String> {
    let key = subscription.to_ascii_lowercase();
    if let Some((at, names)) = DEFINITIONS.lock().get(&key)
        && at.elapsed() < DEFINITIONS_FOR
    {
        return names.clone();
    }
    let path = format!("/subscriptions/{subscription}/providers/Microsoft.Authorization/roleDefinitions");
    match client.arm_list(&path, AUTH_API, &[], cancel).await {
        Ok(list) => {
            let names: HashMap<String, String> = list
                .iter()
                .filter_map(|d| Some((definition_key(&text(d, "/id")), opt_text(d, "/properties/roleName")?)))
                .collect();
            DEFINITIONS.lock().insert(key, (Instant::now(), names.clone()));
            names
        }
        Err(e) => {
            tracing::info!("role definitions of {subscription}: {}", e.message);
            HashMap::new()
        }
    }
}

/// Every role name of the project's subscriptions.
async fn all_role_names(
    client: &AzClient,
    config: &AzureConfig,
    cancel: &CancellationToken,
) -> HashMap<String, String> {
    let reads = config
        .subscriptions()
        .into_iter()
        .map(|s| {
            let (client, cancel) = (client.clone(), cancel.clone());
            async move { role_names(&client, &s, &cancel).await }
        })
        .collect();
    let mut names = HashMap::new();
    for found in all(reads).await {
        names.extend(found);
    }
    names
}

/// Every role assignment of the project's subscriptions (at, above and below them).
async fn assignments(client: &AzClient, config: &AzureConfig, cancel: &CancellationToken) -> (Vec<Value>, Vec<String>) {
    let reads = config
        .subscriptions()
        .into_iter()
        .map(|s| {
            let (client, cancel) = (client.clone(), cancel.clone());
            async move {
                let path = format!("/subscriptions/{s}/providers/Microsoft.Authorization/roleAssignments");
                (s, client.arm_list(&path, AUTH_API, &[], &cancel).await)
            }
        })
        .collect();
    let mut out = Vec::new();
    let mut errors = Vec::new();
    for (s, found) in all(reads).await {
        match found {
            Ok(list) => out.extend(list),
            Err(e) => errors.push(format!("Role assignments of {s}: {}", e.message)),
        }
    }
    (out, errors)
}

/// The identities of the apps (`(env, app json)`) and of the user-assigned identities
/// (`(env, identity json)`), merged by principal.
pub fn identities_of(apps: &[(String, Value)], user_assigned: &[(String, Value)]) -> Vec<AzIdentity> {
    let mut out: Vec<AzIdentity> = Vec::new();
    for (env, v) in user_assigned {
        out.push(AzIdentity {
            id: text(v, "/id"),
            name: text(v, "/name"),
            kind: "userAssigned".to_owned(),
            principal_id: text(v, "/properties/principalId"),
            client_id: opt_text(v, "/properties/clientId"),
            environment: Some(env.clone()),
            used_by: Vec::new(),
            roles: Vec::new(),
        });
    }
    for (env, app) in apps {
        let name = text(app, "/name");
        if let Some(principal) = opt_text(app, "/identity/principalId") {
            out.push(AzIdentity {
                id: text(app, "/id"),
                name: name.clone(),
                kind: "systemAssigned".to_owned(),
                principal_id: principal,
                client_id: None,
                environment: Some(env.clone()),
                used_by: vec![name.clone()],
                roles: Vec::new(),
            });
        }
        if let Some(Value::Object(assigned)) = app.pointer("/identity/userAssignedIdentities") {
            for (id, props) in assigned {
                let known = out.iter_mut().find(|i| i.id.eq_ignore_ascii_case(id));
                match known {
                    Some(i) => {
                        if !i.used_by.contains(&name) {
                            i.used_by.push(name.clone());
                        }
                    }
                    // An identity in a group outside the environments.
                    None => out.push(AzIdentity {
                        id: id.clone(),
                        name: last_segment(id),
                        kind: "userAssigned".to_owned(),
                        principal_id: text(props, "/principalId"),
                        client_id: opt_text(props, "/clientId"),
                        environment: Some(env.clone()),
                        used_by: vec![name.clone()],
                        roles: Vec::new(),
                    }),
                }
            }
        }
    }
    out
}

/// The managed identities of the environments' container apps and resource groups, with their
/// role assignments in the project's subscriptions.
pub async fn identities(
    client: &AzClient,
    config: &AzureConfig,
    cancel: &CancellationToken,
) -> IdeResult<AzIdentities> {
    let groups: Vec<(String, String, String)> = config
        .environments
        .iter()
        .flat_map(|e| {
            let sub = config.subscription_of(e).to_owned();
            e.resource_groups.iter().map(move |g| (e.name.clone(), sub.clone(), g.clone()))
        })
        .collect();
    let reads = groups
        .iter()
        .map(|(env, sub, group)| {
            let (client, cancel) = (client.clone(), cancel.clone());
            let (env, sub, group) = (env.clone(), sub.clone(), group.clone());
            async move {
                let path = format!(
                    "/subscriptions/{sub}/resourceGroups/{group}/providers/Microsoft.ManagedIdentity/userAssignedIdentities"
                );
                let (found_apps, found_ids) = futures::join!(
                    apps::in_group(&client, &sub, &group, &cancel),
                    client.arm_list(&path, IDENTITY_API, &[], &cancel),
                );
                (env, group, found_apps, found_ids)
            }
        })
        .collect();
    let mut app_list = Vec::new();
    let mut identity_list = Vec::new();
    let mut errors = Vec::new();
    let mut any_ok = false;
    for (env, group, found_apps, found_ids) in all(reads).await {
        match found_apps {
            Ok(list) => {
                any_ok = true;
                app_list.extend(list.into_iter().map(|a| (env.clone(), a)));
            }
            Err(e) => errors.push(format!("Container apps of {group}: {}", e.message)),
        }
        match found_ids {
            Ok(list) => identity_list.extend(list.into_iter().map(|i| (env.clone(), i))),
            Err(e) => errors.push(format!("Managed identities of {group}: {}", e.message)),
        }
    }
    if !any_ok && !groups.is_empty() {
        return Err(IdeError::unavailable(errors.first().cloned().unwrap_or_default()));
    }
    let mut found = identities_of(&app_list, &identity_list);
    let ((raw, assignment_errors), names) =
        futures::join!(assignments(client, config, cancel), all_role_names(client, config, cancel));
    errors.extend(assignment_errors);
    attach_roles(&mut found, &raw, &names, config);
    found.sort_by(|a, b| (&a.environment, a.name.to_lowercase()).cmp(&(&b.environment, b.name.to_lowercase())));
    Ok(AzIdentities { identities: found, errors })
}

/// Gives each identity the assignments of its principal, the widest scope first.
pub fn attach_roles(found: &mut [AzIdentity], raw: &[Value], names: &HashMap<String, String>, config: &AzureConfig) {
    let level_rank = |l: &str| match l {
        "root" => 0,
        "managementGroup" => 1,
        "subscription" => 2,
        "resourceGroup" => 3,
        _ => 4,
    };
    for identity in found.iter_mut() {
        if identity.principal_id.is_empty() {
            continue;
        }
        let mut seen = HashSet::new();
        let mut roles: Vec<AzRoleAssignment> = raw
            .iter()
            .filter(|v| text(v, "/properties/principalId").eq_ignore_ascii_case(&identity.principal_id))
            .filter(|v| seen.insert(text(v, "/id").to_ascii_lowercase()))
            .map(|v| parse_assignment(v, names, config))
            .collect();
        roles.sort_by(|a, b| {
            (level_rank(&a.scope_level), &a.role_name, &a.scope_name).cmp(&(
                level_rank(&b.scope_level),
                &b.role_name,
                &b.scope_name,
            ))
        });
        identity.roles = roles;
    }
}

/// Roles without duplicates, by role then scope.
fn sorted_roles(mut roles: Vec<AzRole>) -> Vec<AzRole> {
    let mut seen = HashSet::new();
    roles.retain(|r| seen.insert(r.id.to_lowercase()));
    roles.sort_by(|a, b| (&a.role_name, &a.scope_name).cmp(&(&b.role_name, &b.scope_name)));
    roles
}

/// Splits roles into those of the project and a count of the rest.
fn of_project(config: &AzureConfig, roles: Vec<AzRole>) -> (Vec<AzRole>, u32) {
    let roles = sorted_roles(roles);
    let (mine, outside): (Vec<AzRole>, Vec<AzRole>) = roles.into_iter().partition(|r| in_project(config, &r.scope));
    (mine, outside.len() as u32)
}

/// The user's eligible and active roles: asked at the tenant root (every scope, also through a
/// group), at each subscription and at each resource group of the environments.
pub async fn roles(client: &AzClient, config: &AzureConfig, cancel: &CancellationToken) -> IdeResult<AzAccessRoles> {
    let mut scopes = vec![String::new()];
    scopes.extend(config.subscriptions().into_iter().map(|s| format!("/subscriptions/{s}")));
    for env in &config.environments {
        let sub = config.subscription_of(env);
        scopes.extend(env.resource_groups.iter().map(|g| format!("/subscriptions/{sub}/resourceGroups/{g}")));
    }
    let reads = scopes
        .iter()
        .map(|scope| {
            let (client, cancel, scope) = (client.clone(), cancel.clone(), scope.clone());
            async move {
                let base = format!("{scope}/providers/Microsoft.Authorization");
                let filter = [("$filter", "asTarget()")];
                let eligible = format!("{base}/roleEligibilityScheduleInstances");
                let active = format!("{base}/roleAssignmentScheduleInstances");
                let (e, a) = futures::join!(
                    client.arm_list(&eligible, PIM_API, &filter, &cancel),
                    client.arm_list(&active, PIM_API, &filter, &cancel),
                );
                (scope, e, a)
            }
        })
        .collect();
    let mut eligible = Vec::new();
    let mut active = Vec::new();
    let mut errors = Vec::new();
    let mut any_ok = false;
    let mut first_error = None;
    for (scope, e, a) in all(reads).await {
        let at = if scope.is_empty() { "/".to_owned() } else { last_segment(&scope) };
        for (found, into, what) in [(e, &mut eligible, "eligible"), (a, &mut active, "active")] {
            match found {
                Ok(list) => {
                    any_ok = true;
                    let parse = if what == "eligible" { pim::parse_eligible } else { pim::parse_active };
                    into.extend(list.iter().map(parse));
                }
                // The tenant root is often not readable; the subscriptions still are.
                Err(e) if scope.is_empty() => tracing::info!("PIM {what} roles at the root: {}", e.message),
                Err(e) => {
                    errors.push(format!("{what} roles at {at}: {}", e.message));
                    first_error.get_or_insert(e);
                }
            }
        }
    }
    if let (false, Some(e)) = (any_ok, first_error) {
        return Err(e);
    }
    as_caller(&mut eligible, &mut active);
    let (eligible, outside_eligible) = of_project(config, eligible);
    let (active, outside_active) = of_project(config, active);
    Ok(AzAccessRoles { eligible, active, outside_eligible, outside_active, errors })
}

/// A role held through a group names the group as its principal, but a request is the person's
/// own: such roles carry the person's principal, learnt from a role they hold directly. Without
/// one they stay as read.
fn as_caller(eligible: &mut [AzRole], active: &mut [AzRole]) {
    let me = eligible
        .iter()
        .chain(active.iter())
        .find(|r| r.member_type.eq_ignore_ascii_case("direct") && !r.principal_id.is_empty())
        .map(|r| r.principal_id.clone());
    let Some(me) = me else { return };
    for r in eligible.iter_mut().chain(active.iter_mut()) {
        if r.member_type.eq_ignore_ascii_case("group") {
            r.principal_id.clone_from(&me);
        }
    }
}

/// A field of a JSON object by keys in any case (`Properties` / `properties`).
fn field_ci<'a>(v: &'a Value, path: &[&str]) -> Option<&'a Value> {
    let mut at = v;
    for key in path {
        let map = at.as_object()?;
        at = map.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, x)| x)?;
    }
    Some(at)
}

/// The role assignment a request or response body of the activity log describes.
fn assignment_body(v: &Value) -> Option<Value> {
    ["/properties/requestbody", "/properties/responseBody", "/properties/responsebody"].iter().find_map(|ptr| {
        let raw = v.pointer(ptr)?.as_str()?;
        let body: Value = serde_json::from_str(raw).ok()?;
        let has = field_ci(&body, &["properties"]).is_some();
        has.then_some(body)
    })
}

/// What kind of change an operation is.
fn action_of(operation: &str) -> &'static str {
    let op = operation.to_ascii_lowercase();
    if op.contains("roleassignmentschedulerequests") {
        "activate"
    } else if op.contains("roleeligibilityschedule") {
        "eligible"
    } else if op.contains("roleassignments/write") {
        "grant"
    } else if op.contains("roleassignments/delete") {
        "remove"
    } else {
        "other"
    }
}

/// An access event of the activity log; `None` for one that is not about access.
pub fn parse_access_event(
    v: &Value,
    names: &HashMap<String, String>,
    principals: &HashMap<String, String>,
    config: &AzureConfig,
) -> Option<AzAccessEvent> {
    let operation_id = text(v, "/operationName/value");
    let action = action_of(&operation_id);
    if action == "other" && !operation_id.to_ascii_lowercase().contains("microsoft.authorization/") {
        return None;
    }
    let localized =
        |ptr: &str| opt_text(v, &format!("{ptr}/localizedValue")).unwrap_or_else(|| text(v, &format!("{ptr}/value")));
    let body = assignment_body(v);
    let prop = |key: &str| -> Option<String> {
        body.as_ref().and_then(|b| field_ci(b, &["properties", key])).and_then(Value::as_str).map(str::to_owned)
    };
    let resource = text(v, "/resourceId");
    let scope = prop("scope").unwrap_or_else(|| scope_of_assignment(&resource));
    let principal_id = prop("principalId");
    let caller = text(v, "/caller");
    Some(AzAccessEvent {
        at: text(v, "/eventTimestamp"),
        through_pim: caller.eq_ignore_ascii_case("MS-PIM") || matches!(action, "activate" | "eligible"),
        caller,
        action: action.to_owned(),
        operation: localized("/operationName"),
        status: localized("/status"),
        scope_name: if scope.is_empty() { String::new() } else { last_segment(&scope) },
        environment: env_of_scope(config, &scope),
        scope,
        role_name: prop("roleDefinitionId")
            .map(|id| names.get(&definition_key(&id)).cloned().unwrap_or_else(|| definition_key(&id))),
        principal: principal_id.map(|id| principals.get(&id.to_ascii_lowercase()).cloned().unwrap_or(id)),
        principal_type: prop("principalType"),
    })
}

/// One event per operation (the activity log writes Started and Succeeded): the latest of each
/// correlation, newest first.
pub fn latest_per_operation(events: Vec<(String, AzAccessEvent)>) -> Vec<AzAccessEvent> {
    let mut by: HashMap<String, AzAccessEvent> = HashMap::new();
    let mut lone = Vec::new();
    for (correlation, e) in events {
        if correlation.is_empty() {
            lone.push(e);
            continue;
        }
        let newer = by.get(&correlation).is_none_or(|was| was.at < e.at);
        if newer {
            by.insert(correlation, e);
        }
    }
    let mut out: Vec<AzAccessEvent> = by.into_values().chain(lone).collect();
    out.sort_by(|a, b| b.at.cmp(&a.at));
    out
}

/// The access changes of the last `days` in the project's subscriptions: role assignments given
/// and removed, and PIM activations and eligibilities.
pub async fn audit(
    client: &AzClient,
    config: &AzureConfig,
    days: u32,
    principals: &HashMap<String, String>,
    cancel: &CancellationToken,
) -> IdeResult<AzAccessAudit> {
    let days = days.clamp(1, MAX_AUDIT_DAYS);
    let end = whole_seconds(Timestamp::now());
    let start = end
        .checked_sub(SignedDuration::from_hours(i64::from(days) * 24))
        .map_err(|e| IdeError::invalid(e.to_string()))?;
    let filter = format!(
        "eventTimestamp ge '{start}' and eventTimestamp le '{end}' and resourceProvider eq 'Microsoft.Authorization'"
    );
    let select = "eventTimestamp,caller,operationName,status,resourceId,properties,correlationId,category";
    let reads = config
        .subscriptions()
        .into_iter()
        .map(|s| {
            let (client, cancel, filter) = (client.clone(), cancel.clone(), filter.clone());
            async move {
                let path = format!("/subscriptions/{s}/providers/Microsoft.Insights/eventtypes/management/values");
                let found = client
                    .arm_list(&path, ACTIVITY_API, &[("$filter", filter.as_str()), ("$select", select)], &cancel)
                    .await;
                (s, found)
            }
        })
        .collect();
    let names = all_role_names(client, config, cancel).await;
    let mut raw = Vec::new();
    let mut errors = Vec::new();
    let mut any_ok = false;
    let mut first_error = None;
    for (s, found) in all(reads).await {
        match found {
            Ok(list) => {
                any_ok = true;
                raw.extend(list);
            }
            Err(e) => {
                errors.push(format!("Activity log of {s}: {}", e.message));
                first_error.get_or_insert(e);
            }
        }
    }
    if let (false, Some(e)) = (any_ok, first_error) {
        return Err(e);
    }
    let events = raw
        .iter()
        .filter_map(|v| Some((text(v, "/correlationId"), parse_access_event(v, &names, principals, config)?)))
        .collect();
    let mut events = latest_per_operation(events);
    let more = events.len() > MAX_EVENTS;
    events.truncate(MAX_EVENTS);
    Ok(AzAccessAudit { events, days, more, errors })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const SUB: &str = "00000000-0000-0000-0000-000000000001";

    fn role(principal: &str, member: &str) -> AzRole {
        AzRole {
            id: format!("{principal}-{member}"),
            scope: format!("/subscriptions/{SUB}"),
            scope_name: "sub".into(),
            role_definition_id: "rd".into(),
            role_name: "Reader".into(),
            principal_id: principal.into(),
            eligibility_schedule_id: None,
            start_at: None,
            end_at: None,
            member_type: member.into(),
        }
    }

    #[test]
    fn group_roles_are_requested_as_the_person() {
        let mut eligible = vec![role("group-1", "Group"), role("me", "Direct")];
        let mut active = vec![role("group-2", "Group")];
        as_caller(&mut eligible, &mut active);
        assert_eq!(eligible[0].principal_id, "me");
        assert_eq!(active[0].principal_id, "me");
        // Without a direct role nothing is guessed.
        let mut only_group = vec![role("group-1", "Group")];
        as_caller(&mut only_group, &mut []);
        assert_eq!(only_group[0].principal_id, "group-1");
    }

    fn config() -> AzureConfig {
        crate::config::parse(&format!(
            "version = 1\nsubscription = \"{SUB}\"\n[[environment]]\nname = \"dev\"\nresource_groups = [\"rg-dev\"]\n"
        ))
        .unwrap()
    }

    #[test]
    fn names_scope_levels() {
        assert_eq!(scope_level("/"), "root");
        assert_eq!(scope_level("/providers/Microsoft.Management/managementGroups/mg"), "managementGroup");
        assert_eq!(scope_level(&format!("/subscriptions/{SUB}")), "subscription");
        assert_eq!(scope_level(&format!("/subscriptions/{SUB}/resourceGroups/rg")), "resourceGroup");
        assert_eq!(
            scope_level(&format!("/subscriptions/{SUB}/resourceGroups/rg/providers/Microsoft.KeyVault/vaults/kv")),
            "resource"
        );
        assert_eq!(
            scope_of_assignment(&format!(
                "/subscriptions/{SUB}/resourceGroups/rg/providers/Microsoft.Authorization/roleAssignments/g"
            )),
            format!("/subscriptions/{SUB}/resourceGroups/rg")
        );
    }

    #[test]
    fn merges_identities_of_apps_and_groups() {
        let uai = format!(
            "/subscriptions/{SUB}/resourceGroups/rg-dev/providers/Microsoft.ManagedIdentity/userAssignedIdentities/id-api"
        );
        let apps = vec![(
            "dev".to_owned(),
            json!({"id": "/apps/ca-api", "name": "ca-api", "identity": {
            "type": "SystemAssigned, UserAssigned", "principalId": "p-sys",
            "userAssignedIdentities": {
                uai.clone(): {"principalId": "p-uai", "clientId": "c-uai"},
                "/subscriptions/x/resourceGroups/rg-shared/providers/Microsoft.ManagedIdentity/userAssignedIdentities/id-shared": {"principalId": "p-sh"}
            }}}),
        )];
        let ids = vec![(
            "dev".to_owned(),
            json!({"id": uai, "name": "id-api", "properties": {"principalId": "p-uai", "clientId": "c-uai"}}),
        )];
        let found = identities_of(&apps, &ids);
        assert_eq!(found.len(), 3);
        let user = found.iter().find(|i| i.name == "id-api").unwrap();
        assert_eq!((user.kind.as_str(), user.used_by.as_slice()), ("userAssigned", ["ca-api".to_owned()].as_slice()));
        let system = found.iter().find(|i| i.kind == "systemAssigned").unwrap();
        assert_eq!((system.name.as_str(), system.principal_id.as_str()), ("ca-api", "p-sys"));
        assert!(found.iter().any(|i| i.name == "id-shared" && i.principal_id == "p-sh"));
    }

    #[test]
    fn attaches_named_roles_widest_first() {
        let mut found = identities_of(
            &[],
            &[("dev".to_owned(), json!({"id": "/i", "name": "id-api", "properties": {"principalId": "P1"}}))],
        );
        let def = |g: &str| format!("/subscriptions/{SUB}/providers/Microsoft.Authorization/roleDefinitions/{g}");
        let raw = vec![
            json!({"id": "a1", "properties": {"principalId": "p1", "roleDefinitionId": def("G-READER"),
                "scope": format!("/subscriptions/{SUB}/resourceGroups/rg-dev/providers/Microsoft.KeyVault/vaults/kv")}}),
            json!({"id": "a2", "properties": {"principalId": "p1", "roleDefinitionId": def("g-acr"), "scope": format!("/subscriptions/{SUB}")}}),
            json!({"id": "A2", "properties": {"principalId": "p1", "roleDefinitionId": def("g-acr"), "scope": format!("/subscriptions/{SUB}")}}),
            json!({"id": "a3", "properties": {"principalId": "p2", "roleDefinitionId": def("g-acr"), "scope": "/"}}),
        ];
        let names = HashMap::from([
            ("g-reader".to_owned(), "Key Vault Secrets User".to_owned()),
            ("g-acr".to_owned(), "AcrPull".to_owned()),
        ]);
        attach_roles(&mut found, &raw, &names, &config());
        let roles = &found[0].roles;
        assert_eq!(roles.len(), 2);
        assert_eq!((roles[0].role_name.as_str(), roles[0].scope_level.as_str()), ("AcrPull", "subscription"));
        assert_eq!((roles[1].role_name.as_str(), roles[1].scope_name.as_str()), ("Key Vault Secrets User", "kv"));
        assert_eq!(roles[1].environment.as_deref(), Some("dev"));
    }

    #[test]
    fn keeps_roles_of_the_project() {
        let role = |id: &str, scope: &str| AzRole {
            id: id.into(),
            scope: scope.into(),
            scope_name: String::new(),
            role_definition_id: String::new(),
            role_name: "Contributor".into(),
            principal_id: String::new(),
            eligibility_schedule_id: None,
            start_at: None,
            end_at: None,
            member_type: "Group".into(),
        };
        let (mine, outside) = of_project(
            &config(),
            vec![
                role("1", &format!("/subscriptions/{SUB}/resourceGroups/rg-dev")),
                role("1", &format!("/subscriptions/{SUB}/resourceGroups/rg-dev")),
                role("2", "/subscriptions/00000000-0000-0000-0000-000000000009"),
                role("3", "/providers/Microsoft.Management/managementGroups/mg"),
            ],
        );
        assert_eq!((mine.len(), outside), (1, 2));
    }

    #[test]
    fn reads_access_events_once_per_operation() {
        let def = format!("/subscriptions/{SUB}/providers/Microsoft.Authorization/roleDefinitions/g-contrib");
        let body = json!({"Id": "x", "Properties": {"PrincipalId": "P-API", "PrincipalType": "ServicePrincipal",
            "RoleDefinitionId": def, "Scope": format!("/subscriptions/{SUB}/resourceGroups/rg-dev")}})
        .to_string();
        let event = |status: &str, at: &str| {
            json!({
                "eventTimestamp": at, "caller": "MS-PIM", "correlationId": "c1",
                "operationName": {"value": "Microsoft.Authorization/roleAssignments/write", "localizedValue": "Create role assignment"},
                "status": {"value": status, "localizedValue": status},
                "resourceId": format!("/subscriptions/{SUB}/resourceGroups/rg-dev/providers/Microsoft.Authorization/roleAssignments/g1"),
                "properties": {"requestbody": body}
            })
        };
        let names = HashMap::from([("g-contrib".to_owned(), "Contributor".to_owned())]);
        let principals = HashMap::from([("p-api".to_owned(), "id-api".to_owned())]);
        let parsed: Vec<(String, AzAccessEvent)> =
            [event("Started", "2026-12-26T10:40:00Z"), event("Succeeded", "2026-12-26T10:40:02Z")]
                .iter()
                .filter_map(|v| Some(("c1".to_owned(), parse_access_event(v, &names, &principals, &config())?)))
                .collect();
        let events = latest_per_operation(parsed);
        assert_eq!(events.len(), 1);
        let e = &events[0];
        assert_eq!((e.action.as_str(), e.status.as_str()), ("grant", "Succeeded"));
        assert_eq!(e.role_name.as_deref(), Some("Contributor"));
        assert_eq!(e.principal.as_deref(), Some("id-api"));
        assert_eq!((e.scope_name.as_str(), e.environment.as_deref()), ("rg-dev", Some("dev")));
        assert!(e.through_pim);

        let other = json!({"operationName": {"value": "Microsoft.Web/sites/write"}});
        assert!(parse_access_event(&other, &names, &principals, &config()).is_none());
    }
}
