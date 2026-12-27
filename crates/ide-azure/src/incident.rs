//! Incidents of a project, for the Azure view's incident mode: one JSON file each in
//! `.openidea/incidents/<id>.json`, beside the project's other settings, and its write-up as
//! `<id>.md` next to it. These are local project files, never a write to Azure.
//!
//! Also the App Configuration changes of an environment since a time, for an incident's timeline:
//! values are shown unless they look secret, and a Key Vault reference shows its URI only.

use crate::appconfig::parse_revision;
use crate::auth::Resource;
use crate::client::{AzClient, encode_pairs};
use crate::config::{AzureConfig, AzureEnvironment};
use crate::json::{opt_text, text};
use crate::model::AzResourceKind;
use crate::resources;
use ide_core::{CancellationToken, IdeError, IdeResult};
use jiff::Timestamp;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::{Path, PathBuf};

/// Where a project keeps its incidents.
pub const DIR: &str = ".openidea/incidents";
const VERSION: u32 = 1;
/// The newest incidents listed; older ones stay on disk.
const MAX_LISTED: usize = 200;
/// What one incident keeps at most of each list, the newest kept.
const MAX_ENTRIES: usize = 2000;
const MAX_TITLE: usize = 200;
const MAX_TEXT: usize = 4000;
const MAX_WRITE_UP: usize = 1024 * 1024;
/// App Configuration revisions read for a timeline: 100 a page.
const CONFIG_PAGES: usize = 3;
const MAX_CONFIG_CHANGES: usize = 200;

/// An incident: what is broken, since when, who leads, and what was done about it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Incident {
    pub version: u32,
    /// The file's name without `.json`: `20261226-1055-nonprod-api-5xx`.
    pub id: String,
    pub title: String,
    /// The environment it happens in, by its name in `azure.toml`.
    pub env: String,
    /// The container app it is about (its cloud role name), when it is about one.
    #[serde(default)]
    pub app: Option<String>,
    /// `Sev0` to `Sev4`, as Azure Monitor says it.
    #[serde(default)]
    pub severity: Option<String>,
    /// The fired alert it was started from.
    #[serde(default)]
    pub alert_id: Option<String>,
    pub started_at: String,
    /// The Azure CLI account that started it.
    #[serde(default)]
    pub started_by: Option<String>,
    /// Who leads: `person` (whoever directs the board) or a team role (`lead`, `builder`…).
    pub lead: String,
    #[serde(default)]
    pub resolved_at: Option<String>,
    /// The log: what people wrote, oldest first.
    #[serde(default)]
    pub notes: Vec<IncidentNote>,
    #[serde(default)]
    pub actions: Vec<IncidentAction>,
    #[serde(default)]
    pub holds: Vec<IncidentHold>,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct IncidentNote {
    pub id: String,
    pub at: String,
    /// `person` or a team role.
    pub who: String,
    pub text: String,
}

/// Something to do, with the one who does it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct IncidentAction {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub detail: Option<String>,
    /// `person` or a team role.
    pub owner: String,
    pub created_at: String,
    #[serde(default)]
    pub done_at: Option<String>,
}

/// Something the factory holds while the incident is open ("deploys to prod"). Azure DevOps
/// settings stay as they are: the hold is a wait on the board.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct IncidentHold {
    pub id: String,
    pub what: String,
    /// The environment it holds, when it holds one.
    #[serde(default)]
    pub env: Option<String>,
    /// `person` or a team role.
    pub by: String,
    pub since: String,
    #[serde(default)]
    pub released_at: Option<String>,
}

/// What an incident starts from: an alert, or a person's words.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct IncidentSeed {
    pub title: String,
    pub env: String,
    #[serde(default)]
    pub app: Option<String>,
    #[serde(default)]
    pub severity: Option<String>,
    #[serde(default)]
    pub alert_id: Option<String>,
    #[serde(default)]
    pub started_by: Option<String>,
}

/// The project's incidents, the newest first.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct IncidentList {
    pub incidents: Vec<Incident>,
    /// How many there are on disk; more than `incidents` when older ones were left out.
    pub total: u32,
}

/// A key-value written in App Configuration.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzConfigChange {
    pub at: String,
    pub key: String,
    pub label: Option<String>,
    /// `None` when masked, a Key Vault reference, or deleted.
    pub value: Option<String>,
    pub masked: bool,
    pub key_vault_ref: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzConfigChanges {
    /// Newest first.
    pub changes: Vec<AzConfigChange>,
    /// There were more than were read or returned.
    pub more: bool,
    /// The environment has an App Configuration store.
    pub has_store: bool,
}

/// Now, as RFC 3339 to the second: an incident's times.
pub fn now() -> String {
    crate::now_rfc3339()
}

// Files

fn dir(root: &Path) -> PathBuf {
    root.join(DIR)
}

/// An id is a file name the IDE made: lower-case letters, digits and dashes.
pub fn is_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn file(root: &Path, id: &str, extension: &str) -> IdeResult<PathBuf> {
    if !is_id(id) {
        return Err(IdeError::invalid(format!("\"{id}\" is not an incident id")));
    }
    Ok(dir(root).join(format!("{id}.{extension}")))
}

/// The path of an incident's write-up.
pub fn write_up_path(root: &Path, id: &str) -> IdeResult<PathBuf> {
    file(root, id, "md")
}

/// `Nonprod api 5xx!` → `nonprod-api-5xx`, at most 40 characters.
pub fn slug(title: &str) -> String {
    let mut out = String::new();
    for c in title.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
        if out.len() >= 40 {
            break;
        }
    }
    let out = out.trim_end_matches('-').to_owned();
    if out.is_empty() { "incident".to_owned() } else { out }
}

/// `2026-12-26T10:55:03Z` and a title → `20261226-1055-<slug>`.
pub fn id_of(started_at: &str, title: &str) -> String {
    let digits: String = started_at.chars().filter(char::is_ascii_digit).take(12).collect();
    let stamp = if digits.len() == 12 { format!("{}-{}", &digits[..8], &digits[8..]) } else { digits };
    format!("{stamp}-{}", slug(title))
}

fn clip(text: &str, max: usize) -> String {
    let text = text.trim();
    if text.chars().count() <= max {
        return text.to_owned();
    }
    text.chars().take(max).collect()
}

fn clip_opt(text: Option<String>, max: usize) -> Option<String> {
    text.map(|t| clip(&t, max)).filter(|t| !t.is_empty())
}

/// Keeps the newest `max` of a list kept oldest first.
fn keep_newest<T>(list: &mut Vec<T>, max: usize) {
    if list.len() > max {
        list.drain(..list.len() - max);
    }
}

/// Trims and caps what a person wrote, so a file stays small and readable.
pub fn normalize(mut incident: Incident) -> IdeResult<Incident> {
    incident.title = clip(&incident.title, MAX_TITLE);
    if incident.title.is_empty() {
        return Err(IdeError::invalid("An incident needs a title"));
    }
    if incident.env.trim().is_empty() {
        return Err(IdeError::invalid("An incident needs an environment"));
    }
    incident.version = VERSION;
    incident.app = clip_opt(incident.app, MAX_TITLE);
    incident.severity = clip_opt(incident.severity, 16);
    incident.lead = clip(&incident.lead, 40);
    if incident.lead.is_empty() {
        incident.lead = "person".to_owned();
    }
    for note in &mut incident.notes {
        note.text = clip(&note.text, MAX_TEXT);
    }
    incident.notes.retain(|n| !n.text.is_empty());
    for action in &mut incident.actions {
        action.title = clip(&action.title, MAX_TITLE);
        action.detail = clip_opt(action.detail.take(), MAX_TEXT);
    }
    incident.actions.retain(|a| !a.title.is_empty());
    for hold in &mut incident.holds {
        hold.what = clip(&hold.what, MAX_TITLE);
    }
    incident.holds.retain(|h| !h.what.is_empty());
    keep_newest(&mut incident.notes, MAX_ENTRIES);
    keep_newest(&mut incident.actions, MAX_ENTRIES);
    keep_newest(&mut incident.holds, MAX_ENTRIES);
    Ok(incident)
}

fn write_atomic(path: &Path, text: &str) -> IdeResult<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let temp = path.with_extension("tmp");
    std::fs::write(&temp, text)?;
    std::fs::rename(&temp, path).inspect_err(|_| {
        let _ = std::fs::remove_file(&temp);
    })?;
    Ok(())
}

fn write(root: &Path, incident: &Incident) -> IdeResult<()> {
    let text = serde_json::to_string_pretty(incident).map_err(|e| IdeError::internal(e.to_string()))?;
    write_atomic(&file(root, &incident.id, "json")?, &format!("{text}\n"))
}

/// Starts an incident from `seed` at `now` (RFC 3339) and writes its file.
pub fn start(root: &Path, seed: IncidentSeed, now: &str) -> IdeResult<Incident> {
    let base = id_of(now, &seed.title);
    let mut id = base.clone();
    let mut n = 2;
    while file(root, &id, "json")?.exists() {
        id = format!("{base}-{n}");
        n += 1;
    }
    let incident = normalize(Incident {
        version: VERSION,
        id,
        title: seed.title,
        env: seed.env.trim().to_owned(),
        app: seed.app,
        severity: seed.severity,
        alert_id: seed.alert_id,
        started_at: now.to_owned(),
        started_by: seed.started_by,
        lead: "person".to_owned(),
        resolved_at: None,
        notes: Vec::new(),
        actions: Vec::new(),
        holds: Vec::new(),
        updated_at: now.to_owned(),
    })?;
    write(root, &incident)?;
    Ok(incident)
}

/// Writes a changed incident over its file; it must have been started.
pub fn update(root: &Path, incident: Incident, now: &str) -> IdeResult<Incident> {
    let path = file(root, &incident.id, "json")?;
    if !path.exists() {
        return Err(IdeError::not_found(format!("No incident {}", incident.id)));
    }
    let mut incident = normalize(incident)?;
    incident.updated_at = now.to_owned();
    write(root, &incident)?;
    Ok(incident)
}

pub fn parse(text: &str) -> IdeResult<Incident> {
    serde_json::from_str(text).map_err(|e| IdeError::invalid(format!("Not an incident: {e}")))
}

pub fn read(root: &Path, id: &str) -> IdeResult<Incident> {
    let path = file(root, id, "json")?;
    let text = std::fs::read_to_string(&path).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => IdeError::not_found(format!("No incident {id}")),
        _ => IdeError::from(e),
    })?;
    parse(&text)
}

/// The newest [`MAX_LISTED`] incidents; files that do not read are left out.
pub fn list(root: &Path) -> IdeResult<IncidentList> {
    let entries = match std::fs::read_dir(dir(root)) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Ok(IncidentList { incidents: Vec::new(), total: 0 });
        }
        Err(e) => return Err(e.into()),
    };
    let mut incidents = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(id) = path.file_stem().and_then(|s| s.to_str()) else { continue };
        if path.extension().and_then(|e| e.to_str()) != Some("json") || !is_id(id) {
            continue;
        }
        match std::fs::read_to_string(&path).map_err(IdeError::from).and_then(|t| parse(&t)) {
            Ok(incident) if incident.id == id => incidents.push(incident),
            Ok(_) => tracing::warn!("{} names another incident; left out", path.display()),
            Err(e) => tracing::warn!("{} is left out: {}", path.display(), e.message),
        }
    }
    let total = u32::try_from(incidents.len()).unwrap_or(u32::MAX);
    incidents.sort_by(|a, b| b.started_at.cmp(&a.started_at).then_with(|| b.id.cmp(&a.id)));
    incidents.truncate(MAX_LISTED);
    Ok(IncidentList { incidents, total })
}

/// Writes the write-up of a started incident and returns its path.
pub fn save_write_up(root: &Path, id: &str, markdown: &str) -> IdeResult<PathBuf> {
    if !file(root, id, "json")?.exists() {
        return Err(IdeError::not_found(format!("No incident {id}")));
    }
    if markdown.len() > MAX_WRITE_UP {
        return Err(IdeError::invalid("The write-up is too long"));
    }
    let path = write_up_path(root, id)?;
    write_atomic(&path, markdown)?;
    Ok(path)
}

// App Configuration changes

fn is_since(at: &str, since: Timestamp) -> bool {
    at.parse::<Timestamp>().is_ok_and(|t| t >= since)
}

/// The changes among `items` (revisions, any order) made at or after `since`, newest first, and
/// whether more were cut.
pub fn changes_since(items: &[serde_json::Value], since: Timestamp, read_all: bool) -> AzConfigChanges {
    let mut changes: Vec<AzConfigChange> = items
        .iter()
        .filter(|item| is_since(&text(item, "/last_modified"), since))
        .map(|item| {
            let revision = parse_revision(item);
            AzConfigChange {
                at: revision.at,
                key: text(item, "/key"),
                label: opt_text(item, "/label"),
                value: revision.value,
                masked: revision.masked,
                key_vault_ref: revision.key_vault_ref,
            }
        })
        .collect();
    changes.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| a.key.cmp(&b.key)));
    // Every revision read was new enough: older pages may hold more of them.
    let oldest_is_new = !items.is_empty() && items.iter().all(|i| is_since(&text(i, "/last_modified"), since));
    let more = changes.len() > MAX_CONFIG_CHANGES || (!read_all && oldest_is_new);
    changes.truncate(MAX_CONFIG_CHANGES);
    AzConfigChanges { changes, more, has_store: true }
}

/// The key-values written in the environment's App Configuration store since `since`
/// (RFC 3339), newest first, at most [`MAX_CONFIG_CHANGES`].
pub async fn config_changes(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    since: &str,
    cancel: &CancellationToken,
) -> IdeResult<AzConfigChanges> {
    let since: Timestamp = since.trim().parse().map_err(|_| IdeError::invalid(format!("\"{since}\" is not a time")))?;
    let stores = resources::of_kind(client, config, env, AzResourceKind::AppConfiguration, cancel).await?;
    let Some(store) = stores.first() else {
        return Ok(AzConfigChanges { changes: Vec::new(), more: false, has_store: false });
    };
    let query = encode_pairs(&[("api-version", "1.0"), ("key", "*"), ("label", "*")]);
    let url = Url::parse(&format!("https://{}.azconfig.io/revisions?{query}", store.name.to_lowercase()))
        .map_err(|e| IdeError::internal(e.to_string()))?;
    let items = client.list(Resource::AppConfig, url, "items", "@nextLink", CONFIG_PAGES, cancel).await?;
    let read_all = items.len() < CONFIG_PAGES * 100;
    Ok(changes_since(&items, since, read_all))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn seed(title: &str) -> IncidentSeed {
        IncidentSeed {
            title: title.to_owned(),
            env: "nonprod".to_owned(),
            app: Some("ca-orders-np-eus-api".to_owned()),
            severity: Some("Sev3".to_owned()),
            alert_id: None,
            started_by: None,
        }
    }

    #[test]
    fn names_an_incident_by_its_start_and_title() {
        assert_eq!(id_of("2026-12-26T10:55:03Z", "Nonprod api 5xx!"), "20261226-1055-nonprod-api-5xx");
        assert_eq!(slug("  ¡¡  "), "incident");
        assert!(slug(&"word ".repeat(30)).len() <= 40);
        assert!(is_id("20261226-1055-nonprod-api-5xx"));
        assert!(!is_id("../secrets"));
        assert!(!is_id("A"));
    }

    #[test]
    fn starts_updates_reads_and_lists() {
        let root = tempfile::tempdir().unwrap();
        let first = start(root.path(), seed("Nonprod api 5xx"), "2026-12-26T10:55:00Z").unwrap();
        let second = start(root.path(), seed("Nonprod api 5xx"), "2026-12-26T10:55:00Z").unwrap();
        assert_eq!(first.id, "20261226-1055-nonprod-api-5xx");
        assert_eq!(second.id, "20261226-1055-nonprod-api-5xx-2");
        assert_eq!(first.lead, "person");

        let mut changed = first.clone();
        changed.notes.push(IncidentNote {
            id: "n1".into(),
            at: "2026-12-26T10:56:00Z".into(),
            who: "person".into(),
            text: "  Held deploys  ".into(),
        });
        changed.notes.push(IncidentNote { id: "n2".into(), at: "x".into(), who: "person".into(), text: " ".into() });
        let saved = update(root.path(), changed, "2026-12-26T10:57:00Z").unwrap();
        assert_eq!(saved.notes.len(), 1);
        assert_eq!(saved.notes[0].text, "Held deploys");
        assert_eq!(saved.updated_at, "2026-12-26T10:57:00Z");
        assert_eq!(read(root.path(), &first.id).unwrap(), saved);

        let listed = list(root.path()).unwrap();
        assert_eq!(listed.total, 2);
        assert_eq!(listed.incidents[0].id, second.id);

        let mut unknown = first.clone();
        unknown.id = "20990101-0000-nothing".into();
        assert!(update(root.path(), unknown, "2026-12-26T10:57:00Z").is_err());
        assert!(read(root.path(), "../x").is_err());
    }

    #[test]
    fn refuses_an_incident_without_a_title() {
        let root = tempfile::tempdir().unwrap();
        assert!(start(root.path(), seed("   "), "2026-12-26T10:55:00Z").is_err());
    }

    #[test]
    fn lists_nothing_without_a_folder_and_skips_broken_files() {
        let root = tempfile::tempdir().unwrap();
        assert_eq!(list(root.path()).unwrap().total, 0);
        std::fs::create_dir_all(root.path().join(DIR)).unwrap();
        std::fs::write(root.path().join(DIR).join("broken.json"), "{").unwrap();
        assert_eq!(list(root.path()).unwrap().total, 0);
    }

    #[test]
    fn writes_the_write_up_beside_the_incident() {
        let root = tempfile::tempdir().unwrap();
        let incident = start(root.path(), seed("Api down"), "2026-12-26T10:55:00Z").unwrap();
        let path = save_write_up(root.path(), &incident.id, "# Api down\n").unwrap();
        assert!(path.ends_with(format!("{}.md", incident.id)));
        assert_eq!(std::fs::read_to_string(path).unwrap(), "# Api down\n");
        assert!(save_write_up(root.path(), "20990101-0000-none", "x").is_err());
    }

    #[test]
    fn keeps_the_newest_entries() {
        let mut list: Vec<u32> = (0..10).collect();
        keep_newest(&mut list, 3);
        assert_eq!(list, vec![7, 8, 9]);
    }

    #[test]
    fn reads_config_changes_since_a_time_and_masks_secrets() {
        let since: Timestamp = "2026-12-26T10:30:00Z".parse().unwrap();
        let items = [
            json!({"key": "Certificates:Issuer", "label": "nonprod", "value": "", "last_modified": "2026-12-26T10:37:00+00:00"}),
            json!({"key": "Db:Password", "value": "hunter2", "last_modified": "2026-12-26T10:38:00+00:00"}),
            json!({"key": "Old", "value": "1", "last_modified": "2026-12-26T09:00:00+00:00"}),
        ];
        let c = changes_since(&items, since, false);
        assert_eq!(c.changes.len(), 2);
        assert_eq!(c.changes[0].key, "Db:Password");
        assert!(c.changes[0].masked);
        assert_eq!(c.changes[0].value, None);
        assert_eq!(c.changes[1].label.as_deref(), Some("nonprod"));
        // An older revision was read, so nothing newer can be missing.
        assert!(!c.more);
        let all_new = &items[..2];
        assert!(changes_since(all_new, since, false).more);
        assert!(!changes_since(all_new, since, true).more);
    }
}
