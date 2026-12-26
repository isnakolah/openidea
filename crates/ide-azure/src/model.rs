//! The types the Azure view shows. Times are RFC 3339 strings; secret values never appear in
//! any of them.

use serde::{Deserialize, Serialize};
use specta::Type;

/// Whether `az` is installed and signed in.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AzStatus {
    Missing,
    NotSignedIn { message: String },
    SignedIn { account: AzAccount, subscriptions: Vec<AzSubscription> },
}

/// The account `az` is signed in with and its current subscription.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzAccount {
    pub user: String,
    pub tenant_id: String,
    pub subscription_id: String,
    pub subscription_name: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzSubscription {
    pub id: String,
    pub name: String,
    pub tenant_id: String,
    pub is_default: bool,
}

/// A resource group of a subscription, for setting up environments.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzResourceGroup {
    pub name: String,
    pub location: String,
    pub resources: u32,
    /// The environment its name suggests (`dev`, `test`, `uat`, `staging`, `prod`).
    pub suggested_env: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzOverview {
    /// In promotion order.
    pub environments: Vec<AzEnvOverview>,
    pub fetched_at: String,
}

/// One environment: its resources, container apps and request health. What could not be read
/// is in `errors`; the rest is still there.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzEnvOverview {
    pub name: String,
    /// The label, else the name.
    pub label: String,
    pub prod: bool,
    pub resource_groups: Vec<String>,
    pub resources: Vec<AzResource>,
    pub apps: Vec<AzAppSummary>,
    /// From the environment's Application Insights; `None` when it has none.
    pub health: Option<AzHealth>,
    pub errors: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzResource {
    pub id: String,
    pub name: String,
    pub kind: AzResourceKind,
    /// The ARM type, such as `Microsoft.App/containerApps`.
    #[serde(rename = "type")]
    pub type_: String,
    pub location: String,
    pub resource_group: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AzResourceKind {
    ContainerApp,
    ContainerAppEnvironment,
    AppInsights,
    LogAnalytics,
    AppConfiguration,
    KeyVault,
    ServiceBus,
    Postgres,
    Registry,
    Redis,
    Storage,
    Other,
}

/// A container app as the overview shows it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzAppSummary {
    pub id: String,
    pub name: String,
    /// The short part of the name that says what the app is (`fe`, `bff`, `api`…).
    pub role: String,
    pub latest_revision: String,
    pub running_status: String,
    pub fqdn: Option<String>,
    /// The active revisions, newest first.
    pub revisions: Vec<AzRevision>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzRevision {
    pub name: String,
    pub active: bool,
    /// Percent of the app's traffic.
    pub traffic_weight: u32,
    /// The first container's image.
    pub image: String,
    pub created_time: String,
    pub health_state: String,
    pub provisioning_state: String,
    pub running_state: String,
    pub replicas: u32,
}

/// Requests of the last hour, from Application Insights. Failed means a result code of 500 or more.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzHealth {
    pub window_minutes: u32,
    pub requests: u64,
    pub failed: u64,
    pub p95_ms: f64,
    /// One point a minute for the last 30 minutes, oldest first.
    pub per_minute: Vec<AzHealthPoint>,
    /// By cloud role name (usually the app's name), busiest first.
    pub by_role: Vec<AzRoleHealth>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzHealthPoint {
    pub t: String,
    pub requests: u64,
    pub failed: u64,
    pub p95_ms: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzRoleHealth {
    pub role: String,
    pub requests: u64,
    pub failed: u64,
    pub p95_ms: f64,
}

/// A container app in full. Environment variables carry their name and source, never a value.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzAppDetail {
    pub summary: AzAppSummary,
    /// Every revision, newest first.
    pub revisions: Vec<AzRevision>,
    /// The replicas of the active revisions.
    pub replicas: Vec<AzReplica>,
    pub scale: AzScale,
    pub ingress: Option<AzIngress>,
    pub env: Vec<AzEnvVar>,
    pub secrets: Vec<AzSecretRef>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzReplica {
    pub name: String,
    pub revision: String,
    pub created_time: String,
    pub running_state: String,
    pub containers: Vec<AzReplicaContainer>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzReplicaContainer {
    pub name: String,
    pub ready: bool,
    pub restart_count: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzScale {
    pub min: u32,
    pub max: u32,
    pub rules: Vec<AzScaleRule>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzScaleRule {
    pub name: String,
    /// `http`, `tcp`, `azureQueue`, or the custom scaler's type (`azure-servicebus`…).
    pub kind: String,
    /// Without entries whose key looks secret.
    pub metadata: Vec<AzKv>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzKv {
    pub key: String,
    pub value: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzIngress {
    pub external: bool,
    pub fqdn: String,
    pub target_port: u32,
    pub transport: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzEnvVar {
    pub container: String,
    pub name: String,
    pub source: AzEnvSource,
}

/// Where an environment variable's value comes from; the value itself is never read.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AzEnvSource {
    Value,
    Secret { name: String },
}

/// A secret of a container app: its name and, for a Key Vault reference, where it comes from.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzSecretRef {
    pub name: String,
    pub key_vault_url: Option<String>,
    pub identity: Option<String>,
}

/// One metric, or one metric and dimension value when a filter splits it (`name` is then
/// `metric · value`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzMetricSeries {
    pub name: String,
    pub unit: String,
    pub points: Vec<AzMetricPoint>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzMetricPoint {
    pub t: String,
    pub total: Option<f64>,
    pub average: Option<f64>,
    pub maximum: Option<f64>,
}

/// A query result: every cell as text (empty for null).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzTable {
    pub columns: Vec<AzColumn>,
    pub rows: Vec<Vec<String>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzColumn {
    pub name: String,
    /// The Kusto type: `string`, `datetime`, `long`, `real`, `bool`, `dynamic`…
    #[serde(rename = "type")]
    pub type_: String,
}

/// Failed requests of one operation, result code and role, with the exception seen most often
/// in that operation.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzFailure {
    pub operation_name: String,
    pub result_code: String,
    pub role: String,
    pub count: u64,
    pub last_at: String,
    pub sample_operation_id: String,
    pub problem: Option<String>,
    pub problem_count: u64,
}

/// The telemetry of one operation, in time order.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzTrace {
    pub operation_id: String,
    pub started_at: String,
    pub spans: Vec<AzSpan>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzSpan {
    pub id: String,
    pub parent_id: Option<String>,
    pub kind: AzSpanKind,
    pub name: String,
    pub role: String,
    pub target: Option<String>,
    /// Since the operation's first item.
    pub start_ms: f64,
    pub duration_ms: f64,
    pub success: Option<bool>,
    pub result_code: Option<String>,
    pub detail: Option<String>,
    pub timestamp: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AzSpanKind {
    Request,
    Dependency,
    Exception,
    Trace,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzAlerts {
    /// Fired in the last 7 days on resources of the environments, newest first.
    pub fired: Vec<AzFiredAlert>,
    /// Rules scoped to the environments' resource groups.
    pub rules: Vec<AzAlertRule>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzFiredAlert {
    pub id: String,
    pub name: String,
    /// `Sev0` (critical) to `Sev4` (verbose).
    pub severity: String,
    /// `new`, `acknowledged` or `closed`.
    pub state: String,
    /// `fired` or `resolved`.
    pub condition: String,
    pub started_at: String,
    pub target: String,
    pub target_type: String,
    pub environment: Option<String>,
    pub description: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzAlertRule {
    pub id: String,
    pub name: String,
    pub kind: AzAlertRuleKind,
    pub enabled: bool,
    /// `Sev0` to `Sev4`; empty for activity log rules, which have none.
    pub severity: String,
    pub description: Option<String>,
    pub scopes: Vec<String>,
    pub environment: Option<String>,
    /// ISO 8601 durations, such as `PT5M`.
    pub frequency: Option<String>,
    pub window: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AzAlertRuleKind {
    Metric,
    Log,
    Activity,
}

/// A change to a resource, from the activity log.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzActivity {
    pub at: String,
    pub caller: String,
    pub operation: String,
    pub status: String,
    /// The resource's name.
    pub resource: String,
    pub resource_type: String,
    pub level: String,
}

/// App Configuration keys side by side across environments.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzConfigCompare {
    pub envs: Vec<String>,
    /// By key, then label.
    pub keys: Vec<AzConfigKeyRow>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzConfigKeyRow {
    pub key: String,
    pub label: Option<String>,
    /// One per environment, in the order of `envs`.
    pub cells: Vec<AzConfigCell>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzConfigCell {
    pub env: String,
    pub present: bool,
    /// `None` when masked, a Key Vault reference, or missing.
    pub value: Option<String>,
    pub masked: bool,
    /// The secret's URI, for a Key Vault reference.
    pub key_vault_ref: Option<String>,
    pub content_type: Option<String>,
    pub last_modified: Option<String>,
    pub locked: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzConfigRevision {
    pub at: String,
    pub value: Option<String>,
    pub masked: bool,
    pub key_vault_ref: Option<String>,
    pub content_type: Option<String>,
}

/// A Key Vault secret's properties; its value is never read.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzSecretMeta {
    pub vault: String,
    pub name: String,
    pub enabled: bool,
    pub expires: Option<String>,
    pub updated: Option<String>,
    pub content_type: Option<String>,
    /// Kept by Key Vault for a certificate.
    pub managed: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzBusNamespace {
    pub id: String,
    pub name: String,
    pub topics: Vec<AzTopic>,
    pub queues: Vec<AzQueue>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzTopic {
    pub name: String,
    pub subscriptions: Vec<AzBusSubscription>,
}

/// A topic subscription and its message counts.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzBusSubscription {
    pub name: String,
    pub active: u64,
    pub dead_letter: u64,
    pub transfer_dead_letter: u64,
    pub scheduled: u64,
    pub status: String,
    pub accessed_at: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzQueue {
    pub name: String,
    pub active: u64,
    pub dead_letter: u64,
    pub status: String,
}

/// An Azure Database for PostgreSQL flexible server.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzPostgresServer {
    pub id: String,
    pub name: String,
    pub version: String,
    pub sku: String,
    pub tier: String,
    pub state: String,
    pub ha_mode: String,
    pub storage_gb: u64,
    pub backup_retention_days: u32,
    pub fqdn: String,
    /// Microsoft Entra authentication is enabled.
    pub entra_auth: bool,
    pub password_auth: bool,
    /// Without the server's own `azure_maintenance` and `azure_sys`.
    pub databases: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzRegistry {
    pub name: String,
    pub login_server: String,
    pub sku: String,
    pub repositories: Vec<AzRepository>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzRepository {
    pub name: String,
    /// Newest first.
    pub tags: Vec<AzTag>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzTag {
    pub name: String,
    pub digest: String,
    pub created_time: String,
    pub updated_time: String,
}

/// The signed-in user's Privileged Identity Management roles.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzPim {
    pub eligible: Vec<AzRole>,
    /// Activated and permanently assigned roles.
    pub active: Vec<AzRole>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzRole {
    pub id: String,
    pub scope: String,
    pub scope_name: String,
    pub role_definition_id: String,
    pub role_name: String,
    pub principal_id: String,
    /// The eligibility an activation is made from (`linkedRoleEligibilityScheduleId` of a
    /// `roleAssignmentScheduleRequests` body); `None` for a permanent assignment.
    pub eligibility_schedule_id: Option<String>,
    pub start_at: Option<String>,
    /// `None` when it does not end.
    pub end_at: Option<String>,
    /// `Direct`, `Group` or `Inherited`.
    pub member_type: String,
}

/// Cost of the month so far, from Cost Management (actual cost).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzCost {
    pub currency: String,
    pub month_to_date: f64,
    /// The month's total projected from the daily average of the complete days so far.
    pub forecast: Option<f64>,
    /// By day (`YYYY-MM-DD`), oldest first.
    pub daily: Vec<AzCostPoint>,
    /// The most expensive resources first.
    pub by_resource: Vec<AzCostItem>,
    pub by_service: Vec<AzCostItem>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzCostPoint {
    pub date: String,
    pub amount: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzCostItem {
    pub name: String,
    /// The resource id, or the service name.
    pub id: String,
    /// `other` for a service.
    pub kind: AzResourceKind,
    pub amount: f64,
}
