//! The person's machine beside an environment: what the project runs locally (its .NET projects,
//! their launch profiles and `appsettings*.json`, and the resources of an Aspire AppHost), which of
//! its local addresses answer, and a request of an environment rebuilt to send it again here.
//!
//! Secret values are never returned: a setting whose key or value looks secret comes back masked,
//! and a request's dimensions and query keep nothing that looks like a credential.

use crate::appconfig::{looks_secret, value_looks_secret};
use crate::client::AzClient;
use crate::json::{as_number, cell_text};
use crate::model::AzKv;
use crate::monitor::{self, KqlTable};
use ide_core::{CancellationToken, IdeError, IdeResult};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// How deep the project is searched for .NET projects.
const MAX_DEPTH: usize = 6;
/// Folder entries looked at, at most, while searching.
const MAX_ENTRIES: usize = 20_000;
const MAX_PROJECTS: usize = 100;
/// Settings files of one project, and keys of one file.
const MAX_SETTINGS_FILES: usize = 12;
const MAX_KEYS: usize = 2000;
const MAX_VALUE: usize = 300;
const MAX_FILE_BYTES: u64 = 512 * 1024;
const MAX_APPHOST_FILES: usize = 20;
const MAX_PROBES: usize = 24;
const PROBE_TIMEOUT: Duration = Duration::from_millis(400);
const MAX_DIMENSIONS: usize = 30;
/// Folders that hold build output or packages, never a project of its own.
const SKIPPED: &[&str] =
    &["bin", "obj", "node_modules", ".git", "target", ".idea", ".vs", "dist", "packages", ".openidea"];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzLocalSetup {
    pub projects: Vec<LocalProject>,
    /// The AppHost's resources, when the project has an Aspire AppHost.
    pub aspire: Option<LocalAspire>,
    /// The search stopped at a limit: some projects or settings may be missing.
    pub truncated: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LocalProject {
    /// The project file's name without its extension: `Orders.Api`.
    pub name: String,
    /// The project file, relative to the project's root, with `/`.
    pub path: String,
    /// The short name that says what it is (`api`, `bff`), to match an app of Azure.
    pub role: String,
    /// It uses the web SDK: it serves HTTP.
    pub web: bool,
    pub aspire_host: bool,
    pub profiles: Vec<LocalProfile>,
    /// From its `appsettings*.json`; `source` names the file.
    pub settings: Vec<LocalSetting>,
}

/// A launch profile of `Properties/launchSettings.json`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LocalProfile {
    pub name: String,
    /// Its `applicationUrl`s.
    pub urls: Vec<String>,
    pub environment: Vec<LocalSetting>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LocalSetting {
    /// With `:` between sections, as .NET configuration reads it.
    pub key: String,
    /// `None` when masked or not a plain value.
    pub value: Option<String>,
    pub masked: bool,
    pub source: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LocalAspire {
    /// The AppHost project's name.
    pub project: String,
    pub resources: Vec<LocalResource>,
    /// Variables the AppHost sets on a resource (`WithEnvironment`), by name only.
    pub environment: Vec<LocalAspireEnv>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LocalResource {
    pub name: String,
    /// `project`, `container`, `postgres`, `database`, `redis`, `serviceBus`, `storage`,
    /// `keyVault`, `appConfiguration`, `appInsights`, `connectionString` or `other`.
    pub kind: String,
    /// The image of a container, the project path of a project.
    pub detail: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LocalAspireEnv {
    pub resource: String,
    pub key: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzLocalProbe {
    pub url: String,
    /// Something accepts connections at its host and port.
    pub answers: bool,
}

/// The outermost request of an operation, as Application Insights recorded it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzReplayRequest {
    pub operation_id: String,
    pub timestamp: String,
    /// `GET /api/v1/certificates`.
    pub name: String,
    pub method: String,
    /// With credentials in the query replaced by `***`.
    pub url: String,
    pub role: String,
    pub result_code: Option<String>,
    pub duration_ms: f64,
    /// Custom dimensions without anything that looks secret.
    pub dimensions: Vec<AzKv>,
}

// The local setup

fn is_project_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| ["csproj", "fsproj", "vbproj"].iter().any(|x| e.eq_ignore_ascii_case(x)))
}

/// The project files under `root`, nearest first; true when the search stopped at a limit.
fn project_files(root: &Path) -> (Vec<PathBuf>, bool) {
    let mut out = Vec::new();
    let mut seen = 0usize;
    let mut level = vec![root.to_path_buf()];
    for _ in 0..=MAX_DEPTH {
        let mut next = Vec::new();
        for dir in level {
            let Ok(entries) = std::fs::read_dir(&dir) else { continue };
            let mut entries: Vec<_> = entries.flatten().collect();
            entries.sort_by_key(|e| e.file_name());
            for entry in entries {
                seen += 1;
                if seen > MAX_ENTRIES || out.len() >= MAX_PROJECTS {
                    return (out, true);
                }
                let path = entry.path();
                let Ok(kind) = entry.file_type() else { continue };
                if kind.is_dir() {
                    let name = entry.file_name().to_string_lossy().into_owned();
                    if !SKIPPED.iter().any(|s| name.eq_ignore_ascii_case(s)) {
                        next.push(path);
                    }
                } else if kind.is_file() && is_project_file(&path) {
                    out.push(path);
                }
            }
        }
        level = next;
        if level.is_empty() {
            break;
        }
    }
    (out, false)
}

fn read_small(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if meta.len() > MAX_FILE_BYTES {
        return None;
    }
    std::fs::read_to_string(path).ok()
}

/// `Orders.Api` → `api`, `orders-bff` → `bff`.
pub fn role_of(name: &str) -> String {
    name.rsplit(['.', '-', '_']).next().unwrap_or(name).to_lowercase()
}

fn clip(text: &str) -> String {
    if text.chars().count() <= MAX_VALUE {
        return text.to_owned();
    }
    let mut out: String = text.chars().take(MAX_VALUE).collect();
    out.push('…');
    out
}

/// A setting as it may be shown: masked when its key or value looks secret.
pub fn setting(key: &str, value: Option<&str>, source: &str) -> LocalSetting {
    let masked = looks_secret(key) || value.is_some_and(value_looks_secret);
    LocalSetting {
        key: key.to_owned(),
        value: if masked { None } else { value.map(clip) },
        masked,
        source: source.to_owned(),
    }
}

/// The keys of a JSON settings file as .NET configuration reads them (`A:B:0`), at most
/// [`MAX_KEYS`]; true when there were more.
pub fn flatten(json: &Value, source: &str) -> (Vec<LocalSetting>, bool) {
    fn walk(v: &Value, prefix: &str, source: &str, out: &mut Vec<LocalSetting>) -> bool {
        let join = |k: &str| if prefix.is_empty() { k.to_owned() } else { format!("{prefix}:{k}") };
        match v {
            Value::Object(map) => {
                for (k, child) in map {
                    if k == "$schema" && prefix.is_empty() {
                        continue;
                    }
                    if !walk(child, &join(k), source, out) {
                        return false;
                    }
                }
                true
            }
            Value::Array(list) => {
                for (i, child) in list.iter().enumerate() {
                    if !walk(child, &join(&i.to_string()), source, out) {
                        return false;
                    }
                }
                true
            }
            _ => {
                if out.len() >= MAX_KEYS {
                    return false;
                }
                let value = match v {
                    Value::Null => None,
                    other => Some(cell_text(other)),
                };
                out.push(setting(prefix, value.as_deref(), source));
                true
            }
        }
    }
    let mut out = Vec::new();
    let complete = walk(json, "", source, &mut out);
    (out, !complete)
}

fn parse_json(text: &str) -> Option<Value> {
    serde_json::from_str(&ide_core::jsonc::strip(text)).ok()
}

/// The profiles of a `launchSettings.json` that run the project.
pub fn parse_profiles(text: &str) -> Vec<LocalProfile> {
    let Some(json) = parse_json(text) else { return Vec::new() };
    let Some(profiles) = json.get("profiles").and_then(Value::as_object) else { return Vec::new() };
    profiles
        .iter()
        .filter(|(_, p)| p.get("commandName").and_then(Value::as_str).is_some_and(|c| c == "Project"))
        .map(|(name, p)| LocalProfile {
            name: name.clone(),
            urls: p
                .get("applicationUrl")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .split(';')
                .map(str::trim)
                .filter(|u| !u.is_empty())
                .map(str::to_owned)
                .collect(),
            environment: p
                .get("environmentVariables")
                .and_then(Value::as_object)
                .into_iter()
                .flatten()
                .take(MAX_KEYS)
                .map(|(k, v)| setting(k, Some(&cell_text(v)), "launchSettings.json"))
                .collect(),
        })
        .collect()
}

/// What a project file says about itself: the web SDK, an Aspire AppHost.
fn project_kind(xml: &str) -> (bool, bool) {
    let web = xml.contains("Microsoft.NET.Sdk.Web");
    let aspire = xml.contains("Aspire.AppHost.Sdk")
        || xml.contains("\"Aspire.Hosting.AppHost\"")
        || xml.contains("<IsAspireHost>true</IsAspireHost>");
    (web, aspire)
}

fn relative(root: &Path, path: &Path) -> String {
    path.strip_prefix(root).unwrap_or(path).to_string_lossy().replace('\\', "/")
}

fn settings_of(dir: &Path) -> (Vec<LocalSetting>, bool) {
    let Ok(entries) = std::fs::read_dir(dir) else { return (Vec::new(), false) };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.file_name().and_then(|n| n.to_str()).is_some_and(|n| {
                let lower = n.to_ascii_lowercase();
                lower.starts_with("appsettings") && lower.ends_with(".json")
            })
        })
        .collect();
    files.sort();
    let mut truncated = files.len() > MAX_SETTINGS_FILES;
    let mut out = Vec::new();
    for file in files.into_iter().take(MAX_SETTINGS_FILES) {
        let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let Some(json) = read_small(&file).and_then(|t| parse_json(&t)) else { continue };
        let (keys, more) = flatten(&json, &name);
        truncated |= more;
        out.extend(keys);
    }
    (out, truncated)
}

/// Reads what the project at `root` runs locally.
pub fn setup(root: &Path) -> AzLocalSetup {
    let (files, mut truncated) = project_files(root);
    let mut projects = Vec::new();
    let mut aspire = None;
    for file in files {
        let Some(xml) = read_small(&file) else { continue };
        let (web, aspire_host) = project_kind(&xml);
        let name = file.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let dir = file.parent().unwrap_or(root);
        let profiles = ["Properties", "My Project"]
            .iter()
            .find_map(|folder| read_small(&dir.join(folder).join("launchSettings.json")))
            .map(|t| parse_profiles(&t))
            .unwrap_or_default();
        let (settings, more) = settings_of(dir);
        truncated |= more;
        if aspire_host && aspire.is_none() {
            aspire = Some(apphost(dir, &name));
        }
        projects.push(LocalProject {
            role: role_of(&name),
            name,
            path: relative(root, &file),
            web,
            aspire_host,
            profiles,
            settings,
        });
    }
    AzLocalSetup { projects, aspire, truncated }
}

// The Aspire AppHost, read from its C# without building it

/// The kind of resource an `Add…` method of the AppHost adds; `None` for what is not one.
fn kind_of_method(method: &str) -> Option<&'static str> {
    Some(match method {
        "AddProject" | "AddDotnetProject" | "AddCSharpApp" => "project",
        "AddNpmApp" | "AddNodeApp" | "AddJavaScriptApp" | "AddViteApp" | "AddPythonApp" | "AddExecutable" => "project",
        "AddContainer" | "AddDockerfile" => "container",
        "AddPostgres" | "AddAzurePostgresFlexibleServer" => "postgres",
        "AddDatabase" => "database",
        "AddRedis" | "AddAzureRedis" | "AddAzureManagedRedis" => "redis",
        "AddAzureServiceBus" | "AddServiceBus" => "serviceBus",
        "AddAzureStorage" | "AddBlobs" | "AddQueues" | "AddTables" => "storage",
        "AddAzureKeyVault" => "keyVault",
        "AddAzureAppConfiguration" => "appConfiguration",
        "AddAzureApplicationInsights" => "appInsights",
        "AddConnectionString" => "connectionString",
        "AddServiceBusTopic" | "AddServiceBusQueue" | "AddServiceBusSubscription" => "serviceBus",
        // Parameters may be secrets; their names say nothing about what runs.
        "AddParameter" => return None,
        m if m.starts_with("AddAzure") => "other",
        _ => return None,
    })
}

/// The string literals of a call's arguments, from just after its `(`.
fn literals(args: &str) -> Vec<String> {
    let mut out = Vec::new();
    let bytes = args.as_bytes();
    let mut depth = 0i32;
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'(' => depth += 1,
            b')' => {
                if depth == 0 {
                    break;
                }
                depth -= 1;
            }
            b'"' if depth == 0 => {
                let verbatim = i > 0 && bytes[i - 1] == b'@';
                let mut s = String::new();
                let mut j = i + 1;
                while j < bytes.len() {
                    let c = bytes[j];
                    if c == b'"' {
                        if verbatim && bytes.get(j + 1) == Some(&b'"') {
                            s.push('"');
                            j += 2;
                            continue;
                        }
                        break;
                    }
                    if c == b'\\' && !verbatim && j + 1 < bytes.len() {
                        j += 1;
                    }
                    s.push(char::from(bytes[j]));
                    j += 1;
                }
                if s.is_ascii() {
                    out.push(s);
                }
                i = j;
            }
            _ => {}
        }
        i += 1;
    }
    out
}

/// The calls `.<Name>(` or `.<Name><T>(` in a statement, with what follows their `(`.
fn calls(statement: &str) -> Vec<(&str, &str)> {
    let mut out = Vec::new();
    let mut rest = statement;
    while let Some(at) = rest.find('.') {
        rest = &rest[at + 1..];
        let end = rest.find(|c: char| !(c.is_ascii_alphanumeric() || c == '_')).unwrap_or(rest.len());
        let name = &rest[..end];
        let mut after = rest[end..].trim_start();
        if after.starts_with('<') {
            // A generic argument: `AddProject<Projects.Api>(`.
            let Some(close) = after.find('>') else { continue };
            after = after[close + 1..].trim_start();
        }
        if let Some(args) = after.strip_prefix('(')
            && !name.is_empty()
        {
            out.push((name, args));
        }
    }
    out
}

/// `var api = …` → `api`.
fn assigned(statement: &str) -> Option<&str> {
    let s = statement.trim_start();
    let s = match s.strip_prefix("var ") {
        Some(rest) => rest,
        // `IResourceBuilder<ProjectResource> api = …`
        None => {
            let typed = s.strip_prefix("IResourceBuilder<")?;
            &typed[typed.find('>')? + 1..]
        }
    };
    let (name, rest) = s.trim_start().split_once('=')?;
    let name = name.trim();
    (!rest.starts_with('=') && !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
        .then_some(name)
}

/// The resources and variables an AppHost's C# adds, as far as plain reading can tell.
pub fn parse_apphost(sources: &[String]) -> (Vec<LocalResource>, Vec<LocalAspireEnv>) {
    let mut resources: Vec<LocalResource> = Vec::new();
    let mut environment: Vec<LocalAspireEnv> = Vec::new();
    let mut names: Vec<(String, String)> = Vec::new();
    for source in sources {
        // Line comments go, so a commented-out resource is not read.
        let code: String = source
            .lines()
            .map(|l| l.split_once("//").map_or(l, |(code, _)| if code.contains('"') { l } else { code }))
            .collect::<Vec<_>>()
            .join("\n");
        for statement in code.split(';') {
            let mut current: Option<String> = None;
            let trimmed = statement.trim_start();
            if let Some((var, _)) = trimmed.split_once('.')
                && let Some((_, resource)) = names.iter().find(|(v, _)| v == var.trim())
            {
                current = Some(resource.clone());
            }
            for (method, args) in calls(statement) {
                if method == "WithEnvironment" {
                    if let (Some(resource), Some(key)) = (&current, literals(args).into_iter().next())
                        && !environment.iter().any(|e| &e.resource == resource && e.key == key)
                    {
                        environment.push(LocalAspireEnv { resource: resource.clone(), key });
                    }
                    continue;
                }
                let Some(kind) = kind_of_method(method) else { continue };
                let found = literals(args);
                let Some(name) = found.first().cloned() else { continue };
                let detail = match kind {
                    "container" | "project" => found.get(1).cloned(),
                    _ => None,
                };
                if !resources.iter().any(|r| r.name == name) {
                    resources.push(LocalResource { name: name.clone(), kind: kind.to_owned(), detail });
                }
                current = Some(name);
            }
            if let (Some(var), Some(resource)) = (assigned(statement), &current) {
                names.push((var.to_owned(), resource.clone()));
            }
        }
    }
    (resources, environment)
}

fn apphost(dir: &Path, name: &str) -> LocalAspire {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("cs"))
                .collect()
        })
        .unwrap_or_default();
    files.sort();
    let sources: Vec<String> = files.iter().take(MAX_APPHOST_FILES).filter_map(|f| read_small(f)).collect();
    let (resources, environment) = parse_apphost(&sources);
    LocalAspire { project: name.to_owned(), resources, environment }
}

// Local addresses

/// The address of a local URL; `None` for one that is not on this machine.
pub fn local_address(url: &str) -> Option<SocketAddr> {
    let url = Url::parse(url).ok()?;
    let host = url.host_str()?.trim_start_matches('[').trim_end_matches(']').to_ascii_lowercase();
    if !matches!(host.as_str(), "localhost" | "127.0.0.1" | "::1" | "0.0.0.0") {
        return None;
    }
    let port = url.port_or_known_default()?;
    let host = if host == "0.0.0.0" || host == "localhost" { "127.0.0.1" } else { host.as_str() };
    (host, port).to_socket_addrs().ok()?.next()
}

/// Which of `urls` answer on this machine. Blocking: call it off the async threads.
pub fn probe(urls: &[String]) -> Vec<AzLocalProbe> {
    urls.iter()
        .take(MAX_PROBES)
        .map(|url| AzLocalProbe {
            url: url.clone(),
            answers: local_address(url).is_some_and(|a| TcpStream::connect_timeout(&a, PROBE_TIMEOUT).is_ok()),
        })
        .collect()
}

// A request to replay

const METHODS: &[&str] = &["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

/// `GET /api/v1/x` → `GET`; a name without a method is a GET.
pub fn method_of(name: &str) -> String {
    let first = name.split_whitespace().next().unwrap_or_default().to_ascii_uppercase();
    if METHODS.contains(&first.as_str()) { first } else { "GET".to_owned() }
}

/// Custom dimensions that may be shown: nothing whose name or value looks secret.
pub fn safe_dimensions(text: &str) -> Vec<AzKv> {
    let Ok(Value::Object(map)) = serde_json::from_str::<Value>(text) else { return Vec::new() };
    map.iter()
        .filter_map(|(k, v)| {
            let value = cell_text(v);
            let lower = k.to_ascii_lowercase();
            let secret = looks_secret(k)
                || value_looks_secret(&value)
                || ["authorization", "cookie", "api-key", "x-api-key", "bearer"].iter().any(|n| lower.contains(n))
                || value.to_ascii_lowercase().starts_with("bearer ");
            (!secret).then(|| AzKv { key: k.clone(), value: clip(&value) })
        })
        .take(MAX_DIMENSIONS)
        .collect()
}

fn column<'a>(table: &'a KqlTable, row: &'a [Value], name: &str) -> &'a Value {
    static NULL: Value = Value::Null;
    table.columns.iter().position(|(n, _)| n == name).and_then(|i| row.get(i)).unwrap_or(&NULL)
}

/// The outermost request among an operation's requests: the one whose parent is the operation
/// itself (or none), else the first.
pub fn parse_replay(operation_id: &str, table: &KqlTable) -> Option<AzReplayRequest> {
    let rows: Vec<&Vec<Value>> = table.rows.iter().collect();
    let root = rows
        .iter()
        .find(|r| {
            let parent = cell_text(column(table, r, "operation_ParentId"));
            parent.is_empty() || parent == operation_id
        })
        .or_else(|| rows.first())?;
    let text = |name: &str| cell_text(column(table, root, name));
    let name = text("name");
    Some(AzReplayRequest {
        operation_id: operation_id.to_owned(),
        timestamp: text("timestamp"),
        method: method_of(&name),
        name,
        url: monitor::redact_url_secrets(&text("url")),
        role: text("cloud_RoleName"),
        result_code: Some(text("resultCode")).filter(|c| !c.is_empty()),
        duration_ms: as_number(column(table, root, "duration")).unwrap_or(0.0),
        dimensions: safe_dimensions(&text("customDimensions")),
    })
}

/// The request that started operation `operation_id`, from the component's last 7 days.
pub async fn replay_request(
    client: &AzClient,
    component_id: &str,
    operation_id: &str,
    cancel: &CancellationToken,
) -> IdeResult<AzReplayRequest> {
    let operation_id = operation_id.trim();
    if !monitor::is_operation_id(operation_id) {
        return Err(IdeError::invalid(format!("\"{operation_id}\" is not an operation id")));
    }
    let kql = format!(
        r#"requests
| where operation_Id == "{operation_id}"
| project timestamp, name, url, resultCode, duration, cloud_RoleName, operation_ParentId, customDimensions
| order by timestamp asc
| take 10"#
    );
    let table = monitor::query(client, component_id, &kql, 7 * 24 * 60, cancel).await?;
    parse_replay(operation_id, &table)
        .ok_or_else(|| IdeError::not_found(format!("No request of operation {operation_id} in the last 7 days")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn flattens_settings_as_dotnet_reads_them_and_masks_secrets() {
        let json = json!({
            "$schema": "x",
            "Certificates": {"Issuer": "CN=Local", "Days": 30},
            "ConnectionStrings": {"Db": "Host=db;Password=hunter2"},
            "Hosts": ["a", "b"],
            "Empty": null
        });
        let (keys, truncated) = flatten(&json, "appsettings.json");
        assert!(!truncated);
        let find = |k: &str| keys.iter().find(|s| s.key == k).unwrap();
        assert_eq!(find("Certificates:Issuer").value.as_deref(), Some("CN=Local"));
        assert_eq!(find("Certificates:Days").value.as_deref(), Some("30"));
        assert!(find("ConnectionStrings:Db").masked);
        assert_eq!(find("ConnectionStrings:Db").value, None);
        assert_eq!(find("Hosts:1").value.as_deref(), Some("b"));
        assert_eq!(find("Empty").value, None);
        assert!(keys.iter().all(|k| k.key != "$schema"));
    }

    #[test]
    fn caps_the_keys_of_a_file() {
        let map: serde_json::Map<String, Value> = (0..MAX_KEYS + 5).map(|i| (format!("K{i}"), json!(i))).collect();
        let (keys, truncated) = flatten(&Value::Object(map), "appsettings.json");
        assert_eq!(keys.len(), MAX_KEYS);
        assert!(truncated);
    }

    #[test]
    fn reads_launch_profiles() {
        let text = r#"{
          // comment
          "profiles": {
            "http": {"commandName": "Project", "applicationUrl": "https://localhost:7116;http://localhost:5139",
                     "environmentVariables": {"ASPNETCORE_ENVIRONMENT": "Development", "Api__Token": "abc"}},
            "docker": {"commandName": "Docker"}
          }
        }"#;
        let profiles = parse_profiles(text);
        assert_eq!(profiles.len(), 1);
        assert_eq!(profiles[0].urls, vec!["https://localhost:7116", "http://localhost:5139"]);
        let token = profiles[0].environment.iter().find(|s| s.key == "Api__Token").unwrap();
        assert!(token.masked && token.value.is_none());
    }

    #[test]
    fn reads_the_resources_of_an_apphost() {
        let source = r#"
var builder = DistributedApplication.CreateBuilder(args);
var pg = builder.AddPostgres("postgres").WithDataVolume();
var db = pg.AddDatabase("certdb");
var secret = builder.AddParameter("issuer-secret", secret: true);
// builder.AddRedis("old-cache");
var bus = builder.AddAzureServiceBus("servicebus").RunAsEmulator();
var api = builder.AddProject<Projects.Orders_Api>("api")
    .WithReference(db)
    .WithEnvironment("Certificates__Issuer", "CN=Local");
api.WithEnvironment("Feature__X", "on");
builder.AddContainer("mail", "mailhog/mailhog");
builder.AddDotnetProject("bff", "../Bff/Bff.csproj");
builder.Build().Run();
"#;
        let (resources, environment) = parse_apphost(&[source.to_owned()]);
        let names: Vec<(&str, &str)> = resources.iter().map(|r| (r.name.as_str(), r.kind.as_str())).collect();
        assert_eq!(
            names,
            vec![
                ("postgres", "postgres"),
                ("certdb", "database"),
                ("servicebus", "serviceBus"),
                ("api", "project"),
                ("mail", "container"),
                ("bff", "project"),
            ]
        );
        assert_eq!(resources[4].detail.as_deref(), Some("mailhog/mailhog"));
        assert_eq!(
            environment,
            vec![
                LocalAspireEnv { resource: "api".into(), key: "Certificates__Issuer".into() },
                LocalAspireEnv { resource: "api".into(), key: "Feature__X".into() },
            ]
        );
    }

    #[test]
    fn finds_projects_and_their_settings() {
        let root = tempfile::tempdir().unwrap();
        let api = root.path().join("src/Shop.Api");
        std::fs::create_dir_all(api.join("Properties")).unwrap();
        std::fs::create_dir_all(root.path().join("src/Shop.Api/bin/Debug")).unwrap();
        std::fs::write(api.join("Shop.Api.csproj"), r#"<Project Sdk="Microsoft.NET.Sdk.Web"></Project>"#).unwrap();
        std::fs::write(root.path().join("src/Shop.Api/bin/Debug/Copy.csproj"), "<Project/>").unwrap();
        std::fs::write(api.join("appsettings.json"), r#"{"A": {"B": "1"}}"#).unwrap();
        std::fs::write(api.join("appsettings.Development.json"), r#"{"A": {"B": "2"}}"#).unwrap();
        std::fs::write(
            api.join("Properties/launchSettings.json"),
            r#"{"profiles": {"http": {"commandName": "Project", "applicationUrl": "http://localhost:5080"}}}"#,
        )
        .unwrap();
        let setup = setup(root.path());
        assert_eq!(setup.projects.len(), 1);
        let p = &setup.projects[0];
        assert_eq!((p.name.as_str(), p.role.as_str(), p.web), ("Shop.Api", "api", true));
        assert_eq!(p.path, "src/Shop.Api/Shop.Api.csproj");
        assert_eq!(p.profiles[0].urls, vec!["http://localhost:5080"]);
        assert_eq!(p.settings.len(), 2);
        assert_eq!(p.settings[1].source, "appsettings.json");
        assert!(setup.aspire.is_none());
    }

    #[test]
    fn probes_only_this_machine() {
        assert!(local_address("http://localhost:5080").is_some());
        assert!(local_address("https://127.0.0.1").is_some());
        assert!(local_address("https://example.com:5080").is_none());
        assert!(local_address("not a url").is_none());
    }

    #[test]
    fn rebuilds_the_outermost_request_without_secrets() {
        let table = KqlTable {
            columns: [
                "timestamp",
                "name",
                "url",
                "resultCode",
                "duration",
                "cloud_RoleName",
                "operation_ParentId",
                "customDimensions",
            ]
            .iter()
            .map(|c| ((*c).to_owned(), "string".to_owned()))
            .collect(),
            rows: vec![
                vec![
                    json!("2026-12-26T10:46:12Z"),
                    json!("GET /api/v1/certificates"),
                    json!("https://bff.example/api/v1/certificates?expiringWithin=30&code=abc"),
                    json!("500"),
                    json!(1920.5),
                    json!("ca-orders-np-eus-bff"),
                    json!("4bf92f35"),
                    json!(r#"{"X-OrganizationId":"org-1","Authorization":"Bearer x","Db:Password":"p"}"#),
                ],
                vec![
                    json!("2026-12-26T10:46:12Z"),
                    json!("GET Certificates/List"),
                    json!("http://api/x"),
                    json!("500"),
                    json!(1800),
                    json!("ca-orders-np-eus-api"),
                    json!("abc123"),
                    json!(""),
                ],
            ],
        };
        let r = parse_replay("4bf92f35", &table).unwrap();
        assert_eq!(r.method, "GET");
        assert_eq!(r.role, "ca-orders-np-eus-bff");
        assert_eq!(r.url, "https://bff.example/api/v1/certificates?expiringWithin=30&code=***");
        assert_eq!(r.dimensions, vec![AzKv { key: "X-OrganizationId".into(), value: "org-1".into() }]);
        assert_eq!(r.duration_ms, 1920.5);
        assert!(parse_replay("x", &KqlTable::default()).is_none());
        assert_eq!(method_of("delete /x"), "DELETE");
        assert_eq!(method_of("Certificates/List"), "GET");
    }
}
