//! `.openidea/azure.toml`: the project's Azure environments, checked in with the project. A file
//! of its own, not a `[azure]` section of `workflow.toml`, whose loader refuses keys it doesn't
//! know.
//!
//! The file is snake_case (`resource_groups`, `[[environment]]`); the IPC types are camelCase both
//! ways, so the UI reads and saves the same shape.

use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::HashSet;
use std::path::Path;

pub const FILE: &str = ".openidea/azure.toml";

/// The only version of the file's format so far.
pub const VERSION: u32 = 1;

const DEFAULT_REFRESH_SECONDS: u32 = 30;
const DEFAULT_PIM_HOURS: u32 = 2;
const DEFAULT_PIM_REASON: &str = "{ticket} · {action}";

const HEADER: &str = "\
# The Azure view of OpenIDEA reads this file: the project's environments in promotion order and
# the resource groups each one owns. OpenIDEA only reads from Azure; every change asks first and
# runs an `az` command you can see.
";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzureConfig {
    pub version: u32,
    /// The subscription id environments are in unless they name their own.
    pub subscription: String,
    pub tenant: Option<String>,
    /// In promotion order; `[[environment]]` in the file.
    pub environments: Vec<AzureEnvironment>,
    /// Container registries to show that are outside the environments' resource groups, by name.
    pub registries: Vec<String>,
    pub pim: AzurePim,
    /// How often the view refreshes while it is visible.
    pub refresh_seconds: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzureEnvironment {
    /// Such as `dev`, `test`, `prod`.
    pub name: String,
    pub label: Option<String>,
    pub resource_groups: Vec<String>,
    /// When not the config's subscription.
    pub subscription: Option<String>,
    pub prod: bool,
}

/// Defaults for Privileged Identity Management activations.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzurePim {
    pub default_hours: u32,
    /// The justification; `{ticket}` and `{action}` are filled in.
    pub reason: String,
    /// The public client the sign-in for PIM for Groups uses, when not Microsoft Graph Command
    /// Line Tools ([`crate::pimgroups::DEFAULT_CLIENT_ID`]).
    #[serde(default)]
    pub client_id: Option<String>,
}

impl Default for AzurePim {
    fn default() -> Self {
        Self { default_hours: DEFAULT_PIM_HOURS, reason: DEFAULT_PIM_REASON.to_owned(), client_id: None }
    }
}

impl AzureEnvironment {
    /// The label, else the name.
    pub fn title(&self) -> &str {
        self.label.as_deref().map(str::trim).filter(|l| !l.is_empty()).unwrap_or(&self.name)
    }
}

impl AzureConfig {
    /// The environment named `name`.
    pub fn env(&self, name: &str) -> IdeResult<&AzureEnvironment> {
        self.environments
            .iter()
            .find(|e| e.name.eq_ignore_ascii_case(name.trim()))
            .ok_or_else(|| IdeError::not_found(format!("No environment \"{name}\" in {FILE}")))
    }

    /// The subscription `env` is in.
    pub fn subscription_of<'a>(&'a self, env: &'a AzureEnvironment) -> &'a str {
        env.subscription.as_deref().unwrap_or(&self.subscription)
    }

    /// Every subscription the environments are in, the config's first.
    pub fn subscriptions(&self) -> Vec<String> {
        let mut out = vec![self.subscription.clone()];
        for env in &self.environments {
            let s = self.subscription_of(env);
            if !out.iter().any(|o| o.eq_ignore_ascii_case(s)) {
                out.push(s.to_owned());
            }
        }
        out
    }

    /// The environment whose resource groups hold the resource or scope `id`
    /// (`/subscriptions/{s}/resourceGroups/{rg}/…`).
    pub fn env_of(&self, id: &str) -> Option<&AzureEnvironment> {
        let (sub, rg) = subscription_and_group(id)?;
        self.environments.iter().find(|env| {
            self.subscription_of(env).eq_ignore_ascii_case(sub)
                && env.resource_groups.iter().any(|g| g.eq_ignore_ascii_case(rg))
        })
    }
}

/// The subscription and resource group of an ARM id; `None` above resource group level.
pub fn subscription_and_group(id: &str) -> Option<(&str, &str)> {
    let mut parts = id.split('/').filter(|p| !p.is_empty());
    let mut sub = None;
    while let Some(p) = parts.next() {
        if p.eq_ignore_ascii_case("subscriptions") {
            sub = parts.next();
        } else if p.eq_ignore_ascii_case("resourceGroups") {
            return Some((sub?, parts.next()?));
        }
    }
    None
}

/// What commands say when the project has no Azure settings.
pub fn missing() -> IdeError {
    IdeError::unavailable(format!("The project has no Azure settings: set them up in Azure › Settings or add {FILE}"))
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    version: u32,
    subscription: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tenant: Option<String>,
    #[serde(default = "default_refresh")]
    refresh_seconds: u32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    registries: Vec<String>,
    #[serde(default, rename = "environment")]
    environments: Vec<FileEnvironment>,
    #[serde(default)]
    pim: FilePim,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct FileEnvironment {
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    label: Option<String>,
    resource_groups: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    subscription: Option<String>,
    #[serde(default)]
    prod: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields, default)]
struct FilePim {
    default_hours: u32,
    reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    client_id: Option<String>,
}

impl Default for FilePim {
    fn default() -> Self {
        let pim = AzurePim::default();
        Self { default_hours: pim.default_hours, reason: pim.reason, client_id: None }
    }
}

fn default_refresh() -> u32 {
    DEFAULT_REFRESH_SECONDS
}

impl From<File> for AzureConfig {
    fn from(f: File) -> Self {
        Self {
            version: f.version,
            subscription: f.subscription,
            tenant: f.tenant,
            environments: f
                .environments
                .into_iter()
                .map(|e| AzureEnvironment {
                    name: e.name,
                    label: e.label,
                    resource_groups: e.resource_groups,
                    subscription: e.subscription,
                    prod: e.prod,
                })
                .collect(),
            registries: f.registries,
            pim: AzurePim { default_hours: f.pim.default_hours, reason: f.pim.reason, client_id: f.pim.client_id },
            refresh_seconds: f.refresh_seconds,
        }
    }
}

impl From<&AzureConfig> for File {
    fn from(c: &AzureConfig) -> Self {
        let blank_none = |s: &Option<String>| s.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned);
        Self {
            version: c.version,
            subscription: c.subscription.trim().to_owned(),
            tenant: blank_none(&c.tenant),
            refresh_seconds: c.refresh_seconds,
            registries: c.registries.iter().map(|r| r.trim().to_owned()).collect(),
            environments: c
                .environments
                .iter()
                .map(|e| FileEnvironment {
                    name: e.name.trim().to_owned(),
                    label: blank_none(&e.label),
                    resource_groups: e.resource_groups.iter().map(|g| g.trim().to_owned()).collect(),
                    subscription: blank_none(&e.subscription),
                    prod: e.prod,
                })
                .collect(),
            pim: FilePim {
                default_hours: c.pim.default_hours,
                reason: c.pim.reason.clone(),
                client_id: blank_none(&c.pim.client_id),
            },
        }
    }
}

/// Parses and checks the file's text.
pub fn parse(text: &str) -> IdeResult<AzureConfig> {
    let file: File = toml::from_str(text).map_err(|e| IdeError::invalid(format!("{FILE}: {}", e.message())))?;
    let config = AzureConfig::from(file);
    validate(&config)?;
    Ok(config)
}

/// The text [`save`] writes: a header comment, then the settings.
pub fn to_text(config: &AzureConfig) -> IdeResult<String> {
    validate(config)?;
    let body = toml::to_string(&File::from(config)).map_err(|e| IdeError::internal(format!("{FILE}: {e}")))?;
    Ok(format!("{HEADER}\n{body}"))
}

/// The Azure settings of the project at `root`; `None` when it has no file.
pub fn load(root: &Path) -> IdeResult<Option<AzureConfig>> {
    match std::fs::read_to_string(root.join(FILE)) {
        Ok(text) => parse(&text).map(Some),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(IdeError::invalid(format!("{FILE}: {e}"))),
    }
}

/// Checks `config` and writes it to the project at `root`, replacing the file in one step. The
/// settings page does not edit `pim.client_id`: a config without one keeps the file's.
pub fn save(root: &Path, config: &AzureConfig) -> IdeResult<()> {
    let kept;
    let config = match (&config.pim.client_id, load(root).ok().flatten()) {
        (None, Some(AzureConfig { pim: AzurePim { client_id: Some(id), .. }, .. })) => {
            kept = AzureConfig { pim: AzurePim { client_id: Some(id), ..config.pim.clone() }, ..config.clone() };
            &kept
        }
        _ => config,
    };
    let text = to_text(config)?;
    let path = root.join(FILE);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let temp = path.with_extension("toml.tmp");
    std::fs::write(&temp, text)?;
    std::fs::rename(&temp, &path).inspect_err(|_| {
        let _ = std::fs::remove_file(&temp);
    })?;
    Ok(())
}

/// A subscription or tenant id.
pub fn is_guid(s: &str) -> bool {
    let groups: Vec<&str> = s.split('-').collect();
    groups.len() == 5
        && groups.iter().zip([8, 4, 4, 4, 12]).all(|(g, n)| g.len() == n && g.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// A name that may go into an Azure resource path as it is: letters, digits and `-_.()`.
pub fn is_resource_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= 260 && s.chars().all(|c| c.is_alphanumeric() || "-_.()".contains(c))
}

/// Checks a name given to a command before it goes into a path.
pub fn check_name(what: &str, s: &str) -> IdeResult<()> {
    if is_resource_name(s) { Ok(()) } else { Err(IdeError::invalid(format!("\"{s}\" is not a valid {what} name"))) }
}

/// Checks what the file and the settings page may hold.
pub fn validate(c: &AzureConfig) -> IdeResult<()> {
    let bad = |why: String| Err(IdeError::invalid(format!("{FILE}: {why}")));
    if c.version != VERSION {
        return bad(format!("version {} is not supported (expected {VERSION})", c.version));
    }
    if !is_guid(c.subscription.trim()) {
        return bad(format!("subscription \"{}\" is not a subscription id", c.subscription));
    }
    if c.tenant.as_deref().is_some_and(|t| t.trim().is_empty() || t.contains(char::is_whitespace)) {
        return bad("tenant must be a tenant id or domain".into());
    }
    if c.refresh_seconds < 10 {
        return bad(format!("refresh_seconds must be at least 10 (it is {})", c.refresh_seconds));
    }
    if !(1..=24).contains(&c.pim.default_hours) {
        return bad(format!("pim.default_hours must be from 1 to 24 (it is {})", c.pim.default_hours));
    }
    if let Some(id) = c.pim.client_id.as_deref().map(str::trim).filter(|id| !id.is_empty())
        && !is_guid(id)
    {
        return bad(format!("pim.client_id \"{id}\" is not an application (client) id"));
    }
    for r in &c.registries {
        if r.trim().is_empty() || !r.trim().chars().all(|ch| ch.is_ascii_alphanumeric()) {
            return bad(format!("registry \"{r}\" is not a registry name"));
        }
    }
    let mut names = HashSet::new();
    for env in &c.environments {
        let name = env.name.trim();
        if name.is_empty() || !name.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_') {
            return bad(format!("environment name \"{}\" must be letters, digits, - or _", env.name));
        }
        if !names.insert(name.to_ascii_lowercase()) {
            return bad(format!("environment \"{name}\" is listed twice"));
        }
        if env.resource_groups.is_empty() {
            return bad(format!("environment \"{name}\" has no resource groups"));
        }
        let mut groups = HashSet::new();
        for g in &env.resource_groups {
            if !is_resource_name(g.trim()) || g.trim().ends_with('.') {
                return bad(format!("\"{g}\" in environment \"{name}\" is not a resource group name"));
            }
            if !groups.insert(g.trim().to_lowercase()) {
                return bad(format!("resource group \"{g}\" is listed twice in environment \"{name}\""));
            }
        }
        if let Some(s) = &env.subscription
            && !s.trim().is_empty()
            && !is_guid(s.trim())
        {
            return bad(format!("subscription \"{s}\" of environment \"{name}\" is not a subscription id"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ide_core::error::ErrorKind;

    const SUB: &str = "00000000-0000-0000-0000-000000000001";

    const FULL: &str = r#"
version = 1
subscription = "00000000-0000-0000-0000-000000000001"
tenant = "contoso.onmicrosoft.com"
refresh_seconds = 60
registries = ["acrshared"]

[[environment]]
name = "dev"
label = "Development"
resource_groups = ["rg-shop-dev", "rg-shop-dev-data"]

[[environment]]
name = "prod"
resource_groups = ["rg-shop-prod"]
subscription = "00000000-0000-0000-0000-000000000002"
prod = true

[pim]
default_hours = 4
reason = "{ticket}: {action}"
"#;

    fn config() -> AzureConfig {
        parse(FULL).unwrap()
    }

    #[test]
    fn parses_the_whole_file() {
        let c = config();
        assert_eq!(c.subscription, SUB);
        assert_eq!(c.tenant.as_deref(), Some("contoso.onmicrosoft.com"));
        assert_eq!(c.refresh_seconds, 60);
        assert_eq!(c.registries, ["acrshared"]);
        assert_eq!(c.environments.len(), 2);
        assert_eq!(c.environments[0].title(), "Development");
        assert_eq!(c.environments[1].title(), "prod");
        assert!(c.environments[1].prod);
        assert_eq!(c.pim, AzurePim { default_hours: 4, reason: "{ticket}: {action}".into(), client_id: None });
    }

    #[test]
    fn fills_in_defaults() {
        let c = parse(&format!(
            "version = 1\nsubscription = \"{SUB}\"\n[[environment]]\nname = \"dev\"\nresource_groups = [\"rg\"]\n"
        ))
        .unwrap();
        assert_eq!(c.refresh_seconds, 30);
        assert_eq!(c.pim, AzurePim::default());
        assert!(c.registries.is_empty());
        assert!(c.tenant.is_none());
        assert!(!c.environments[0].prod);
    }

    #[test]
    fn refuses_unknown_keys_and_bad_values() {
        let cases = [
            format!("version = 1\nsubscription = \"{SUB}\"\ncolour = \"blue\"\n"),
            format!("version = 2\nsubscription = \"{SUB}\"\n"),
            "version = 1\nsubscription = \"Shop Dev\"\n".to_owned(),
            format!("version = 1\nsubscription = \"{SUB}\"\nrefresh_seconds = 2\n"),
            format!("version = 1\nsubscription = \"{SUB}\"\n[[environment]]\nname = \"dev\"\nresource_groups = []\n"),
            format!(
                "version = 1\nsubscription = \"{SUB}\"\n[[environment]]\nname = \"d e v\"\nresource_groups = [\"rg\"]\n"
            ),
            format!(
                "version = 1\nsubscription = \"{SUB}\"\n[[environment]]\nname = \"dev\"\nresource_groups = [\"rg/x\"]\n"
            ),
            format!(
                "version = 1\nsubscription = \"{SUB}\"\n[[environment]]\nname = \"dev\"\nresource_groups = [\"a\"]\n[[environment]]\nname = \"DEV\"\nresource_groups = [\"b\"]\n"
            ),
            format!("version = 1\nsubscription = \"{SUB}\"\n[pim]\ndefault_hours = 0\n"),
        ];
        for text in cases {
            let e = parse(&text).unwrap_err();
            assert_eq!(e.kind, ErrorKind::InvalidInput, "{text}");
            assert!(e.message.starts_with(FILE), "{}", e.message);
        }
    }

    #[test]
    fn writes_what_it_reads_with_a_header() {
        let c = config();
        let text = to_text(&c).unwrap();
        assert!(text.starts_with("# The Azure view"), "{text}");
        assert!(text.contains("[[environment]]"), "{text}");
        assert!(text.contains("resource_groups = ["), "{text}");
        assert_eq!(parse(&text).unwrap(), c);
    }

    #[test]
    fn saves_and_loads_the_file() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(load(dir.path()).unwrap(), None);
        save(dir.path(), &config()).unwrap();
        assert_eq!(load(dir.path()).unwrap(), Some(config()));
        let mut bad = config();
        bad.version = 3;
        assert_eq!(save(dir.path(), &bad).unwrap_err().kind, ErrorKind::InvalidInput);
        assert_eq!(load(dir.path()).unwrap(), Some(config()));
    }

    #[test]
    fn finds_the_environment_of_a_resource() {
        let c = config();
        let id = format!("/subscriptions/{SUB}/resourceGroups/RG-SHOP-DEV-DATA/providers/Microsoft.KeyVault/vaults/kv");
        assert_eq!(c.env_of(&id).map(|e| e.name.as_str()), Some("dev"));
        let prod = "/subscriptions/00000000-0000-0000-0000-000000000002/resourcegroups/rg-shop-prod";
        assert_eq!(c.env_of(prod).map(|e| e.name.as_str()), Some("prod"));
        // The right group in the wrong subscription is not the environment's.
        let elsewhere = "/subscriptions/00000000-0000-0000-0000-000000000009/resourceGroups/rg-shop-prod/x";
        assert!(c.env_of(elsewhere).is_none());
        assert!(c.env_of(&format!("/subscriptions/{SUB}")).is_none());
        assert_eq!(c.subscriptions(), [SUB, "00000000-0000-0000-0000-000000000002"]);
        assert_eq!(c.env("PROD").unwrap().name, "prod");
        assert_eq!(c.env("qa").unwrap_err().kind, ErrorKind::NotFound);
    }

    #[test]
    fn reads_and_keeps_the_pim_client_id() {
        let client = "11111111-2222-3333-4444-555555555555";
        let c = parse(&format!("{FULL}client_id = \"{client}\"\n")).unwrap();
        assert_eq!(c.pim.client_id.as_deref(), Some(client));
        assert_eq!(parse(&to_text(&c).unwrap()).unwrap(), c);
        assert!(!to_text(&config()).unwrap().contains("client_id"));
        let bad = parse(&format!("{FULL}client_id = \"graph tools\"\n")).unwrap_err();
        assert_eq!(bad.kind, ErrorKind::InvalidInput);
        // The settings page sends no client id: saving keeps the file's.
        let dir = tempfile::tempdir().unwrap();
        save(dir.path(), &c).unwrap();
        save(dir.path(), &config()).unwrap();
        assert_eq!(load(dir.path()).unwrap().unwrap().pim.client_id.as_deref(), Some(client));
    }

    #[test]
    fn tells_ids_and_names_apart() {
        assert!(is_guid(SUB));
        assert!(!is_guid("0000-0000"));
        assert!(is_resource_name("rg-shop_(eu).1"));
        assert!(!is_resource_name("rg/../x"));
        assert!(!is_resource_name(""));
        assert!(check_name("app", "ca shop").is_err());
    }
}
