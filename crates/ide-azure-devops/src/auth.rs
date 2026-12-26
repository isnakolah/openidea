//! Credentials for Azure DevOps, in this order: the `AZURE_DEVOPS_EXT_PAT` environment
//! variable, the PAT `az devops login` keeps in the OS credential store, the PAT saved for the
//! organization (Settings › Version Control › Azure DevOps), then a token from the Azure CLI
//! (`az`). When Azure DevOps rejects one (an expired PAT, an `az` token refused with AADSTS or
//! 401), the request is tried once with each later source.

use base64::Engine;
use ide_core::cli_process::{CliTool, Decoding};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// The Azure DevOps application id, the resource `az` issues tokens for.
pub const AZURE_DEVOPS_RESOURCE: &str = "499b84ac-1321-427f-aa17-267ca6975798";

/// What a PAT-saving UI tells the user to do when no credential works.
pub const SIGN_IN_HINT: &str =
    "Run `az devops login` or `az login`, or set a PAT in Settings › Version Control › Azure DevOps";

/// The account name the Azure DevOps CLI extension stores its PAT under.
pub const CLI_PAT_ACCOUNT: &str = "Personal Access Token";

const AZ_TIMEOUT: Duration = Duration::from_secs(30);
/// A cached `az` token is used until this long before it expires.
const EXPIRY_MARGIN: i64 = 5 * 60;
/// When `az` does not say when its token expires.
const DEFAULT_LIFETIME: i64 = 50 * 60;

const AZ_FALLBACK_PATHS: &[&str] = if cfg!(windows) {
    &[r"C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd"]
} else {
    &["/opt/homebrew/bin/az", "/usr/local/bin/az"]
};

/// Where the credential of a request came from.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoAuthSource {
    /// `AZURE_DEVOPS_EXT_PAT`.
    EnvPat,
    /// The PAT `az devops login` stored in the OS credential store.
    CliPat,
    /// The PAT saved in Settings › Version Control › Azure DevOps.
    KeychainPat,
    /// A Microsoft Entra token from `az account get-access-token`.
    AzCli,
}

/// The order credentials are tried in.
pub const SOURCE_ORDER: [AdoAuthSource; 4] =
    [AdoAuthSource::EnvPat, AdoAuthSource::CliPat, AdoAuthSource::KeychainPat, AdoAuthSource::AzCli];

/// The `Authorization` header of a request and where it came from.
#[derive(Clone)]
pub struct Credential {
    pub source: AdoAuthSource,
    header: String,
}

impl Credential {
    pub fn bearer(source: AdoAuthSource, token: &str) -> Self {
        Self { source, header: format!("Bearer {token}") }
    }

    /// A PAT goes as Basic auth with an empty user name.
    pub fn pat(source: AdoAuthSource, pat: &str) -> Self {
        let encoded = base64::engine::general_purpose::STANDARD.encode(format!(":{pat}"));
        Self { source, header: format!("Basic {encoded}") }
    }

    pub fn header(&self) -> &str {
        &self.header
    }
}

impl std::fmt::Debug for Credential {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Credential").field("source", &self.source).finish_non_exhaustive()
    }
}

/// Looks up the PAT saved for an organization (lower-case name); may block on the OS keychain.
pub type PatLookup = Arc<dyn Fn(&str) -> Option<String> + Send + Sync>;

/// Where PATs are read from. Every method may block (the OS credential store may prompt).
pub trait SecretSource: Send + Sync {
    /// `AZURE_DEVOPS_EXT_PAT`.
    fn env_pat(&self) -> Option<String>;
    /// The Azure DevOps CLI extension's PAT for `org` (its organization entry, then its default).
    fn cli_pat(&self, org: &str) -> Option<String>;
    /// The PAT saved in the IDE for `org` (lower-case name).
    fn saved_pat(&self, org: &str) -> Option<String>;
}

/// The machine's secrets: the environment, the OS credential store, and the host's saved PATs.
pub struct SystemSecrets {
    saved: PatLookup,
}

impl SecretSource for SystemSecrets {
    fn env_pat(&self) -> Option<String> {
        env_pat()
    }

    fn cli_pat(&self, org: &str) -> Option<String> {
        cli_pat_services(org).iter().find_map(|service| read_os_secret(service, CLI_PAT_ACCOUNT))
    }

    fn saved_pat(&self, org: &str) -> Option<String> {
        (self.saved)(org)
    }
}

/// The credential-store services the Azure DevOps CLI extension keeps PATs under, in the order
/// it reads them: the organization's, then the default one `az devops login` writes without
/// `--organization`.
pub fn cli_pat_services(org: &str) -> Vec<String> {
    let org = org.trim();
    let mut out = Vec::new();
    if !org.is_empty() {
        out.push(format!("azdevops-cli: https://dev.azure.com/{org}"));
    }
    out.push("azdevops-cli: default".to_owned());
    out
}

/// Secrets read from the OS credential store in this process, found or not: macOS asks the user
/// each time an app reads a keychain item it may not read silently, so each is read once.
type SecretCache = std::sync::Mutex<HashMap<(String, String), Option<String>>>;
static OS_SECRETS: std::sync::LazyLock<SecretCache> = std::sync::LazyLock::new(Default::default);

/// Forgets the secrets read so far (Azure DevOps rejected one: it may have been replaced).
pub fn forget_os_secrets() {
    OS_SECRETS.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
}

/// A generic password from the OS credential store, read once per process; never logged.
fn read_os_secret(service: &str, account: &str) -> Option<String> {
    let id = (service.to_owned(), account.to_owned());
    if let Some(known) = OS_SECRETS.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(&id) {
        return known.clone();
    }
    let secret = read_os_secret_now(service, account);
    OS_SECRETS.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(id, secret.clone());
    secret
}

fn read_os_secret_now(service: &str, account: &str) -> Option<String> {
    // Through Apple's tool, a new build of the app reads it without asking again.
    #[cfg(target_os = "macos")]
    match ide_core::apple_keychain::get(service, account) {
        ide_core::apple_keychain::Read::Found(secret) => {
            return Some(secret.trim().to_owned()).filter(|s| !s.is_empty());
        }
        ide_core::apple_keychain::Read::Missing => return None,
        ide_core::apple_keychain::Read::Failed => {}
    }
    let read = || keyring::Entry::new(service, account).ok()?.get_password().ok();
    // The Linux Secret Service client starts a runtime of its own: never on a runtime thread.
    let secret = if tokio::runtime::Handle::try_current().is_ok() {
        std::thread::scope(|s| s.spawn(read).join().ok().flatten())
    } else {
        read()
    };
    secret.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty())
}

/// How `az` tokens are obtained: by running `az`, not at all, or (in tests) from a function.
#[derive(Clone)]
enum AzMode {
    Run,
    Off,
    Fake(Arc<dyn Fn() -> IdeResult<String> + Send + Sync>),
}

/// How credentials are found: the saved-PAT lookup comes from the host, so this crate does
/// not depend on the IDE's credential store.
#[derive(Clone)]
pub struct Auth {
    secrets: Arc<dyn SecretSource>,
    az: AzMode,
}

/// A PAT given directly (checking one before it is saved).
struct OnlyPat(String);

impl SecretSource for OnlyPat {
    fn env_pat(&self) -> Option<String> {
        None
    }
    fn cli_pat(&self, _: &str) -> Option<String> {
        None
    }
    fn saved_pat(&self, _: &str) -> Option<String> {
        Some(self.0.clone())
    }
}

impl Auth {
    pub fn new(saved_pat: PatLookup) -> Self {
        Self { secrets: Arc::new(SystemSecrets { saved: saved_pat }), az: AzMode::Run }
    }

    /// Credentials from `secrets`, and `az` tokens from `az` (`None`: no `az`). For tests.
    pub fn with_sources(
        secrets: Arc<dyn SecretSource>,
        az: Option<Arc<dyn Fn() -> IdeResult<String> + Send + Sync>>,
    ) -> Self {
        Self { secrets, az: az.map_or(AzMode::Off, AzMode::Fake) }
    }

    /// Only `pat`: to check a PAT before it is saved.
    pub fn only_pat(pat: String) -> Self {
        Self { secrets: Arc::new(OnlyPat(pat)), az: AzMode::Off }
    }

    /// No saved PATs (tests, or a host without a credential store).
    pub fn without_saved_pats() -> Self {
        Self::new(Arc::new(|_| None))
    }

    /// The first credential available for `org`.
    ///
    /// Fails with `Unavailable` when there is none, saying why `az` could not help.
    pub async fn credential(&self, org: &str, cancel: &CancellationToken) -> IdeResult<Credential> {
        self.credential_after(org, None, cancel).await
    }

    /// The first credential available for `org` from a source after `after` in [`SOURCE_ORDER`]
    /// (all sources when `None`): what to try once Azure DevOps rejected the one from `after`.
    pub async fn credential_after(
        &self,
        org: &str,
        after: Option<AdoAuthSource>,
        cancel: &CancellationToken,
    ) -> IdeResult<Credential> {
        let start = after.and_then(|a| SOURCE_ORDER.iter().position(|s| *s == a)).map_or(0, |i| i + 1);
        let mut az_problem = None;
        for source in &SOURCE_ORDER[start..] {
            if cancel.is_cancelled() {
                return Err(IdeError::cancelled());
            }
            match source {
                AdoAuthSource::AzCli => match self.az_token(cancel).await {
                    Ok(Some(token)) => return Ok(Credential::bearer(AdoAuthSource::AzCli, &token)),
                    Ok(None) => {}
                    Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
                    Err(e) => az_problem = Some(e),
                },
                pat_source => {
                    if let Some(pat) = self.pat(*pat_source, org).await {
                        return Ok(Credential::pat(*pat_source, &pat));
                    }
                }
            }
        }
        Err(match az_problem {
            Some(e) if e.kind == ErrorKind::NotFound => {
                IdeError::unavailable(format!("Azure CLI (az) is not installed. {SIGN_IN_HINT}")).with_tool("az")
            }
            Some(e) => IdeError::unavailable(format!("{}. {SIGN_IN_HINT}", e.message)).with_tool("az"),
            None if after.is_some() => IdeError::new(
                ErrorKind::PermissionDenied,
                format!("Azure DevOps rejected the credentials. {SIGN_IN_HINT}"),
            ),
            None => IdeError::unavailable(format!("No Azure DevOps PAT is set. {SIGN_IN_HINT}")),
        })
    }

    async fn az_token(&self, cancel: &CancellationToken) -> IdeResult<Option<String>> {
        match &self.az {
            AzMode::Off => Ok(None),
            AzMode::Run => az_token(cancel).await.map(Some),
            AzMode::Fake(f) => f().map(Some),
        }
    }

    /// The PAT of a PAT source, read off the async runtime.
    async fn pat(&self, source: AdoAuthSource, org: &str) -> Option<String> {
        let secrets = self.secrets.clone();
        let org = org.to_owned();
        tokio::task::spawn_blocking(move || match source {
            AdoAuthSource::EnvPat => secrets.env_pat(),
            AdoAuthSource::CliPat => secrets.cli_pat(&org),
            AdoAuthSource::KeychainPat => secrets.saved_pat(&pat_key(&org)),
            AdoAuthSource::AzCli => None,
        })
        .await
        .ok()
        .flatten()
        .map(|p| p.trim().to_owned())
        .filter(|p| !p.is_empty())
    }

    pub async fn saved_pat(&self, org: &str) -> Option<String> {
        self.pat(AdoAuthSource::KeychainPat, org).await
    }

    /// Whether the Azure DevOps CLI extension has a PAT for `org`.
    pub async fn cli_pat(&self, org: &str) -> Option<String> {
        self.pat(AdoAuthSource::CliPat, org).await
    }
}

/// The key a PAT is saved under: the organization's name, lower-case.
pub fn pat_key(org: &str) -> String {
    org.trim().to_ascii_lowercase()
}

/// `AZURE_DEVOPS_EXT_PAT`, as a process started by the IDE would see it.
pub fn env_pat() -> Option<String> {
    ide_core::process::host_var_os("AZURE_DEVOPS_EXT_PAT")
        .and_then(|v| v.into_string().ok())
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

/// The `az` executable: the IDE's tool search path (with the login shell's `PATH`), then the
/// usual install locations.
pub fn find_az() -> Option<PathBuf> {
    ide_core::tool_path::find_command("az", &ide_core::tool_path::search_path(), Path::new(""))
        .or_else(|| AZ_FALLBACK_PATHS.iter().map(PathBuf::from).find(|p| p.is_file()))
}

/// A token from `az account get-access-token`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AzToken {
    pub token: String,
    /// Unix seconds.
    pub expires_on: i64,
}

/// Parses `az account get-access-token -o json`: `accessToken` and `expires_on` (Unix
/// seconds, a number or a string; older versions only print a local `expiresOn`).
pub fn parse_az_token(json: &str, now: i64) -> IdeResult<AzToken> {
    let value: serde_json::Value = serde_json::from_str(json)
        .map_err(|e| IdeError::new(ErrorKind::Protocol, format!("unexpected output from az: {e}")))?;
    let token = value
        .get("accessToken")
        .and_then(|t| t.as_str())
        .filter(|t| !t.is_empty())
        .ok_or_else(|| IdeError::new(ErrorKind::Protocol, "az printed no accessToken"))?;
    let expires_on = match value.get("expires_on") {
        Some(serde_json::Value::Number(n)) => n.as_i64(),
        Some(serde_json::Value::String(s)) => s.trim().parse().ok(),
        _ => None,
    }
    .unwrap_or(now + DEFAULT_LIFETIME);
    Ok(AzToken { token: token.to_owned(), expires_on })
}

/// The first meaningful line of az's error output, without its `ERROR: ` prefix.
pub fn az_error_line(stderr: &str) -> String {
    stderr
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty() && !l.starts_with("WARNING"))
        .map(|l| l.strip_prefix("ERROR:").unwrap_or(l).trim().to_owned())
        .unwrap_or_else(|| "az could not get a token".to_owned())
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

/// The cached `az` token; parallel callers wait for one `az` run instead of starting several.
static AZ_CACHE: tokio::sync::Mutex<Option<AzToken>> = tokio::sync::Mutex::const_new(None);

/// A token from `az`, cached until shortly before it expires.
pub async fn az_token(cancel: &CancellationToken) -> IdeResult<String> {
    let mut cached = AZ_CACHE.lock().await;
    if let Some(t) = cached.as_ref()
        && t.expires_on - EXPIRY_MARGIN > now()
    {
        return Ok(t.token.clone());
    }
    let cancel = cancel.clone();
    let fresh = tokio::task::spawn_blocking(move || run_az_token(&cancel))
        .await
        .map_err(|e| IdeError::internal(e.to_string()))??;
    let token = fresh.token.clone();
    *cached = Some(fresh);
    Ok(token)
}

/// Drops the cached `az` token (after Azure DevOps rejected it).
pub async fn forget_az_token() {
    *AZ_CACHE.lock().await = None;
}

fn run_az_token(cancel: &CancellationToken) -> IdeResult<AzToken> {
    let az = find_az().ok_or_else(|| IdeError::missing_tool("az"))?;
    let mut cmd = Command::new(az);
    cmd.args(["account", "get-access-token", "--resource", AZURE_DEVOPS_RESOURCE, "-o", "json"]);
    let out = CliTool::new("az", Decoding::Utf8Lossy).run(cmd, AZ_TIMEOUT, Some(cancel))?;
    if !out.success {
        return Err(IdeError::new(ErrorKind::PermissionDenied, az_error_line(&out.stderr)).with_tool("az"));
    }
    parse_az_token(&out.stdout, now())
}

/// Whether `az` is installed and can issue a token now (Settings › Azure DevOps).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AdoAzStatus {
    Missing,
    SignedIn,
    NotSignedIn { message: String },
}

pub async fn az_status(cancel: &CancellationToken) -> AdoAzStatus {
    match az_token(cancel).await {
        Ok(_) => AdoAzStatus::SignedIn,
        Err(e) if e.kind == ErrorKind::NotFound => AdoAzStatus::Missing,
        Err(e) => AdoAzStatus::NotSignedIn { message: e.message },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_az_token_json() {
        let json = r#"{
          "accessToken": "eyJ0eXAi.secret",
          "expiresOn": "2026-12-09 10:00:00.000000",
          "expires_on": 1797840000,
          "subscription": "00000000-0000-0000-0000-000000000000",
          "tenant": "00000000-0000-0000-0000-000000000001",
          "tokenType": "Bearer"
        }"#;
        assert_eq!(
            parse_az_token(json, 0).unwrap(),
            AzToken { token: "eyJ0eXAi.secret".into(), expires_on: 1797840000 }
        );
        let string_expiry = r#"{"accessToken":"t","expires_on":"1797840000"}"#;
        assert_eq!(parse_az_token(string_expiry, 0).unwrap().expires_on, 1797840000);
        let old = r#"{"accessToken":"t","expiresOn":"2026-12-09 10:00:00.000000"}"#;
        assert_eq!(parse_az_token(old, 100).unwrap().expires_on, 100 + DEFAULT_LIFETIME);
    }

    #[test]
    fn rejects_az_output_without_a_token() {
        assert_eq!(parse_az_token("{}", 0).unwrap_err().kind, ErrorKind::Protocol);
        assert_eq!(parse_az_token(r#"{"accessToken":""}"#, 0).unwrap_err().kind, ErrorKind::Protocol);
        assert_eq!(parse_az_token("Please run 'az login'", 0).unwrap_err().kind, ErrorKind::Protocol);
    }

    #[test]
    fn keeps_the_first_az_error_line() {
        let stderr = "WARNING: something\nERROR: AADSTS70043: The refresh token has expired.\nRun az login\n";
        assert_eq!(az_error_line(stderr), "AADSTS70043: The refresh token has expired.");
        assert_eq!(az_error_line(""), "az could not get a token");
    }

    #[test]
    fn encodes_a_pat_as_basic_auth_with_an_empty_user() {
        let c = Credential::pat(AdoAuthSource::KeychainPat, "abc");
        assert_eq!(c.header(), "Basic OmFiYw==");
        assert_eq!(Credential::bearer(AdoAuthSource::AzCli, "t").header(), "Bearer t");
        assert!(!format!("{c:?}").contains("OmFiYw"));
    }

    struct FakeSecrets {
        env: Option<&'static str>,
        cli: Option<&'static str>,
        saved: Option<&'static str>,
    }

    impl SecretSource for FakeSecrets {
        fn env_pat(&self) -> Option<String> {
            self.env.map(str::to_owned)
        }
        fn cli_pat(&self, org: &str) -> Option<String> {
            (org == "Acme").then(|| self.cli.map(str::to_owned)).flatten()
        }
        fn saved_pat(&self, org: &str) -> Option<String> {
            (org == "acme").then(|| self.saved.map(str::to_owned)).flatten()
        }
    }

    fn auth(env: Option<&'static str>, cli: Option<&'static str>, saved: Option<&'static str>, az: bool) -> Auth {
        let az: Option<Arc<dyn Fn() -> IdeResult<String> + Send + Sync>> = if az {
            Some(Arc::new(|| Ok("entra".to_owned())))
        } else {
            Some(Arc::new(|| Err(IdeError::new(ErrorKind::PermissionDenied, "AADSTS70043: sign in again"))))
        };
        Auth::with_sources(Arc::new(FakeSecrets { env, cli, saved }), az)
    }

    async fn source(auth: &Auth, after: Option<AdoAuthSource>) -> IdeResult<AdoAuthSource> {
        auth.credential_after("Acme", after, &CancellationToken::new()).await.map(|c| c.source)
    }

    #[tokio::test]
    async fn tries_the_env_pat_then_the_cli_pat_then_the_saved_pat_then_az() {
        let all = auth(Some("e"), Some("c"), Some("s"), true);
        assert_eq!(source(&all, None).await.unwrap(), AdoAuthSource::EnvPat);
        assert_eq!(source(&auth(None, Some("c"), Some("s"), true), None).await.unwrap(), AdoAuthSource::CliPat);
        assert_eq!(source(&auth(None, None, Some("s"), true), None).await.unwrap(), AdoAuthSource::KeychainPat);
        assert_eq!(source(&auth(None, None, None, true), None).await.unwrap(), AdoAuthSource::AzCli);
        // Blank secrets don't count.
        assert_eq!(source(&auth(Some("  "), None, None, true), None).await.unwrap(), AdoAuthSource::AzCli);
    }

    #[tokio::test]
    async fn moves_on_to_the_next_source_after_a_rejection() {
        let all = auth(Some("e"), Some("c"), Some("s"), true);
        assert_eq!(source(&all, Some(AdoAuthSource::EnvPat)).await.unwrap(), AdoAuthSource::CliPat);
        assert_eq!(source(&all, Some(AdoAuthSource::CliPat)).await.unwrap(), AdoAuthSource::KeychainPat);
        assert_eq!(source(&all, Some(AdoAuthSource::KeychainPat)).await.unwrap(), AdoAuthSource::AzCli);
        let e = source(&all, Some(AdoAuthSource::AzCli)).await.unwrap_err();
        assert_eq!(e.kind, ErrorKind::PermissionDenied);
    }

    #[tokio::test]
    async fn explains_why_az_could_not_help_when_nothing_else_is_there() {
        let e = source(&auth(None, None, None, false), None).await.unwrap_err();
        assert_eq!(e.kind, ErrorKind::Unavailable);
        assert!(e.message.contains("AADSTS70043"), "{}", e.message);
        assert!(e.message.contains("az devops login"), "{}", e.message);
        // An az failure still leaves the PATs.
        assert_eq!(source(&auth(None, Some("c"), None, false), None).await.unwrap(), AdoAuthSource::CliPat);
    }

    #[test]
    fn reads_the_cli_pat_of_the_organization_before_the_default() {
        assert_eq!(
            cli_pat_services("Acme"),
            vec!["azdevops-cli: https://dev.azure.com/Acme".to_owned(), "azdevops-cli: default".to_owned()]
        );
        assert_eq!(cli_pat_services(""), vec!["azdevops-cli: default".to_owned()]);
    }

    #[tokio::test]
    async fn only_pat_uses_nothing_else() {
        let c = Auth::only_pat("p".into()).credential("acme", &CancellationToken::new()).await.unwrap();
        assert_eq!(c.source, AdoAuthSource::KeychainPat);
        assert_eq!(c.header(), Credential::pat(AdoAuthSource::KeychainPat, "p").header());
    }
}
