//! Credentials for Azure DevOps, in this order: a token from the Azure CLI (`az`), the PAT
//! saved for the organization (Settings › Version Control › Azure DevOps), then the
//! `AZURE_DEVOPS_EXT_PAT` environment variable the Azure DevOps CLI extension reads too.

use base64::Engine;
use ide_core::cli_process::{CliTool, Decoding};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// The Azure DevOps application id, the resource `az` issues tokens for.
pub const AZURE_DEVOPS_RESOURCE: &str = "499b84ac-1321-427f-aa17-267ca6975798";

/// What a PAT-saving UI tells the user to do when no credential works.
pub const SIGN_IN_HINT: &str = "Run `az login` or set a PAT in Settings › Version Control › Azure DevOps";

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
    AzCli,
    KeychainPat,
    EnvPat,
}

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

/// How credentials are found: the saved-PAT lookup comes from the host, so this crate does
/// not depend on the credential store.
#[derive(Clone)]
pub struct Auth {
    saved_pat: PatLookup,
    use_az: bool,
}

impl Auth {
    pub fn new(saved_pat: PatLookup) -> Self {
        Self { saved_pat, use_az: true }
    }

    /// Only `pat`: to check a PAT before it is saved.
    pub fn only_pat(pat: String) -> Self {
        Self { saved_pat: Arc::new(move |_| Some(pat.clone())), use_az: false }
    }

    /// No saved PATs (tests, or a host without a credential store).
    pub fn without_saved_pats() -> Self {
        Self::new(Arc::new(|_| None))
    }

    /// The first credential available for `org`; with `skip_az`, only PATs.
    ///
    /// Fails with `Unavailable` when there is none, saying why `az` could not help.
    pub async fn credential(&self, org: &str, skip_az: bool, cancel: &CancellationToken) -> IdeResult<Credential> {
        let az_problem = if skip_az || !self.use_az {
            None
        } else {
            match az_token(cancel).await {
                Ok(token) => return Ok(Credential::bearer(AdoAuthSource::AzCli, &token)),
                Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
                Err(e) => Some(e),
            }
        };
        if let Some(pat) = self.saved_pat(org).await {
            return Ok(Credential::pat(AdoAuthSource::KeychainPat, &pat));
        }
        if let Some(pat) = env_pat() {
            return Ok(Credential::pat(AdoAuthSource::EnvPat, &pat));
        }
        Err(match az_problem {
            Some(e) if e.kind == ErrorKind::NotFound => {
                IdeError::unavailable(format!("Azure CLI (az) is not installed. {SIGN_IN_HINT}")).with_tool("az")
            }
            Some(e) => IdeError::unavailable(format!("{}. {SIGN_IN_HINT}", e.message)).with_tool("az"),
            None => IdeError::unavailable(format!("No Azure DevOps PAT is set. {SIGN_IN_HINT}")),
        })
    }

    pub async fn saved_pat(&self, org: &str) -> Option<String> {
        let lookup = self.saved_pat.clone();
        let key = pat_key(org);
        tokio::task::spawn_blocking(move || lookup(&key)).await.ok().flatten().filter(|p| !p.trim().is_empty())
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

    #[tokio::test]
    async fn uses_the_saved_pat_of_the_organization() {
        let auth = Auth::new(Arc::new(|org| (org == "acme").then(|| "pat".to_owned())));
        let c = auth.credential("ACME", true, &CancellationToken::new()).await.unwrap();
        assert_eq!(c.source, AdoAuthSource::KeychainPat);
        if env_pat().is_none() {
            let e = auth.credential("other", true, &CancellationToken::new()).await.unwrap_err();
            assert_eq!(e.kind, ErrorKind::Unavailable);
            assert!(e.message.contains("az login"), "{}", e.message);
        }
    }
}
