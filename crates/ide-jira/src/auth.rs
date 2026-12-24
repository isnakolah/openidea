//! The personal access token a Jira Server / Data Center site is read with: the one saved in
//! the IDE's credential store for the site (Settings › Version Control › Jira), else the
//! `JIRA_PAT` environment variable. It goes as `Authorization: Bearer <token>`.
//!
//! A token kept in another keychain item (such as one a script reads) can be imported once
//! ([`read_keychain_item`]); after that only the IDE's own copy is read.

use crate::remote::JiraSite;
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use std::sync::Arc;

/// What the UI tells the user to do when no token works.
pub const SIGN_IN_HINT: &str = "Set a personal access token in Settings › Version Control › Jira";

/// The keychain item the token is imported from by default (`security add-generic-password -s …`).
pub const DEFAULT_KEYCHAIN_ITEM: &str = "openidea-jira-pat";

/// Looks up the PAT saved for a site ([`JiraSite::pat_key`]); may block on the OS keychain.
pub type PatLookup = Arc<dyn Fn(&str) -> Option<String> + Send + Sync>;

/// The `Authorization` header of a request; never printed.
#[derive(Clone)]
pub struct Credential {
    header: String,
}

impl Credential {
    pub fn bearer(token: &str) -> Self {
        Self { header: format!("Bearer {}", token.trim()) }
    }

    pub fn header(&self) -> &str {
        &self.header
    }
}

impl std::fmt::Debug for Credential {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Credential(..)")
    }
}

/// How the token is found: the saved-PAT lookup comes from the host, so this crate does not
/// depend on the credential store.
#[derive(Clone)]
pub struct Auth {
    saved_pat: PatLookup,
    use_env: bool,
}

impl Auth {
    pub fn new(saved_pat: PatLookup) -> Self {
        Self { saved_pat, use_env: true }
    }

    /// Only `pat`: to check a token before it is saved.
    pub fn only_pat(pat: String) -> Self {
        Self { saved_pat: Arc::new(move |_| Some(pat.clone())), use_env: false }
    }

    /// No saved tokens (tests, or a host without a credential store).
    pub fn without_saved_pats() -> Self {
        Self::new(Arc::new(|_| None))
    }

    /// The token for `site`; `Unavailable` when there is none.
    pub async fn credential(&self, site: &JiraSite) -> IdeResult<Credential> {
        if let Some(pat) = self.saved_pat(site).await {
            return Ok(Credential::bearer(&pat));
        }
        if self.use_env
            && let Some(pat) = env_pat()
        {
            return Ok(Credential::bearer(&pat));
        }
        Err(IdeError::unavailable(format!(
            "No Jira personal access token is set for {}. {SIGN_IN_HINT}",
            site.base_url()
        )))
    }

    pub async fn saved_pat(&self, site: &JiraSite) -> Option<String> {
        let lookup = self.saved_pat.clone();
        let key = site.pat_key();
        tokio::task::spawn_blocking(move || lookup(&key)).await.ok().flatten().filter(|p| !p.trim().is_empty())
    }
}

/// `JIRA_PAT`, as a process started by the IDE would see it.
pub fn env_pat() -> Option<String> {
    ide_core::process::host_var_os("JIRA_PAT")
        .and_then(|v| v.into_string().ok())
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

/// Reads the generic password kept under service `item` (blocking; macOS may ask the user to
/// allow it). On macOS through `security find-generic-password -s <item> -w`, which is allowed to
/// read items that `security add-generic-password` created; elsewhere, or when that fails,
/// through the OS credential store with the user's name as the account.
pub fn read_keychain_item(item: &str) -> IdeResult<String> {
    let item = item.trim();
    if item.is_empty() || item.chars().any(char::is_control) {
        return Err(IdeError::invalid("Enter the name of the keychain item"));
    }
    #[cfg(target_os = "macos")]
    if let Some(secret) = read_with_security_cli(item) {
        return Ok(secret);
    }
    let user = ide_core::process::host_var_os("USER")
        .or_else(|| ide_core::process::host_var_os("USERNAME"))
        .and_then(|v| v.into_string().ok())
        .unwrap_or_default();
    let entry = keyring::Entry::new(item, &user)
        .map_err(|e| IdeError::new(ErrorKind::Unavailable, format!("The keychain can't be read: {e}")))?;
    match entry.get_password() {
        Ok(secret) if !secret.trim().is_empty() => Ok(secret.trim().to_owned()),
        Ok(_) => Err(IdeError::not_found(format!("The keychain item \"{item}\" is empty"))),
        Err(keyring::Error::NoEntry) => Err(IdeError::not_found(format!("There is no keychain item \"{item}\""))),
        Err(e) => {
            Err(IdeError::new(ErrorKind::Unavailable, format!("The keychain item \"{item}\" can't be read: {e}")))
        }
    }
}

#[cfg(target_os = "macos")]
fn read_with_security_cli(item: &str) -> Option<String> {
    let out = std::process::Command::new("/usr/bin/security")
        .args(["find-generic-password", "-s", item, "-w"])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let secret = String::from_utf8(out.stdout).ok()?.trim().to_owned();
    (!secret.is_empty()).then_some(secret)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sends_the_token_as_a_bearer_header_and_never_prints_it() {
        let c = Credential::bearer(" secret-token \n");
        assert_eq!(c.header(), "Bearer secret-token");
        assert!(!format!("{c:?}").contains("secret"));
    }

    #[tokio::test]
    async fn uses_the_token_saved_for_the_site() {
        let auth = Auth::new(Arc::new(|key| (key == "jira.example.org").then(|| "pat".to_owned())));
        let site = JiraSite::parse("https://JIRA.example.org/").unwrap();
        assert_eq!(auth.credential(&site).await.unwrap().header(), "Bearer pat");
        if env_pat().is_none() {
            let other = JiraSite::parse("https://other.example.org").unwrap();
            let e = auth.credential(&other).await.unwrap_err();
            assert_eq!(e.kind, ErrorKind::Unavailable);
            assert!(e.message.contains("Settings › Version Control › Jira"), "{}", e.message);
        }
        let only = Auth::only_pat("typed".into());
        assert_eq!(only.credential(&site).await.unwrap().header(), "Bearer typed");
    }

    #[test]
    fn rejects_bad_keychain_item_names() {
        assert_eq!(read_keychain_item(" ").unwrap_err().kind, ErrorKind::InvalidInput);
        assert_eq!(read_keychain_item("a\nb").unwrap_err().kind, ErrorKind::InvalidInput);
    }
}
