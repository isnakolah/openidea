//! Azure DevOps repositories named by git remote URLs.

use crate::stand_in;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use specta::Type;

/// An Azure DevOps repository: organization, project and repository names as the URL spells them.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoRepoRef {
    pub org: String,
    pub project: String,
    pub repo: String,
}

impl AdoRepoRef {
    /// The organization's API root; every call goes to `dev.azure.com`, also for `*.visualstudio.com` remotes.
    pub fn org_url(&self) -> String {
        match stand_in::address() {
            Some(address) => format!("{address}{}", self.org),
            None => format!("https://dev.azure.com/{}", self.org),
        }
    }
}

/// The repository a remote URL points at, or `None` when it is not an Azure DevOps remote.
///
/// Accepts `https://[user@]dev.azure.com/{org}/{project}/_git/{repo}`,
/// `https://{org}.visualstudio.com[/DefaultCollection]/{project}/_git/{repo}` (and
/// `/_git/{repo}`, where the project is named like the repository),
/// `git@ssh.dev.azure.com:v3/{org}/{project}/{repo}` and `{org}@vs-ssh.visualstudio.com:v3/…`.
/// With a stand-in ([`stand_in`]) also `http://127.0.0.1:{port}/{org}/{project}/_git/{repo}`.
pub fn parse_remote(url: &str) -> Option<AdoRepoRef> {
    parse(url, stand_in::address())
}

fn parse(url: &str, stand_in: Option<&Url>) -> Option<AdoRepoRef> {
    let url = url.trim();
    if let Some(rest) = ssh_path(url) {
        let mut parts = rest.trim_matches('/').split('/');
        let (org, project, repo) = (parts.next()?, parts.next()?, parts.next()?);
        if parts.next().is_some() {
            return None;
        }
        return make(org, project, repo);
    }
    let rest = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://"))?;
    let (authority, path) = rest.split_once('/')?;
    let host = authority.rsplit_once('@').map_or(authority, |(_, h)| h);
    let there = url.starts_with("http://") && stand_in.is_some_and(|a| stand_in::host_and_port(a) == host);
    let host = host.split_once(':').map_or(host, |(h, _)| h).to_ascii_lowercase();
    let path = path.split(['?', '#']).next().unwrap_or_default();
    let segments: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    let git = segments.iter().position(|s| s.eq_ignore_ascii_case("_git"))?;
    // `_git/_optimized/{repo}` and `_git/_full/{repo}` are clone variants of `_git/{repo}`.
    let at = if matches!(segments.get(git + 1), Some(&("_optimized" | "_full"))) { git + 2 } else { git + 1 };
    let repo = *segments.get(at)?;
    if segments.len() > at + 1 {
        return None;
    }
    if there || host == "dev.azure.com" {
        return match &segments[..git] {
            [org, project] => make(org, project, repo),
            [org] => make(org, repo, repo),
            _ => None,
        };
    }
    let org = host.strip_suffix(".visualstudio.com")?;
    let before: Vec<&str> =
        segments[..git].iter().copied().filter(|s| !s.eq_ignore_ascii_case("DefaultCollection")).collect();
    match before[..] {
        [project] => make(org, project, repo),
        [] => make(org, repo, repo),
        _ => None,
    }
}

/// The `{org}/{project}/{repo}` after `v3/` in an SSH remote.
fn ssh_path(url: &str) -> Option<&str> {
    let rest = url.strip_prefix("ssh://").unwrap_or(url);
    let (user_host, path) = rest.split_once(':').or_else(|| rest.split_once('/'))?;
    let host = user_host.rsplit_once('@').map_or(user_host, |(_, h)| h).to_ascii_lowercase();
    if host != "ssh.dev.azure.com" && host != "vs-ssh.visualstudio.com" {
        return None;
    }
    let path = path.trim_start_matches(|c: char| c.is_ascii_digit()).trim_start_matches('/');
    path.strip_prefix("v3/")
}

fn make(org: &str, project: &str, repo: &str) -> Option<AdoRepoRef> {
    let repo = repo.strip_suffix(".git").unwrap_or(repo);
    let [org, project, repo] = [org, project, repo].map(decode);
    if [&org, &project, &repo].iter().any(|s| s.is_empty() || s.starts_with('_')) {
        return None;
    }
    Some(AdoRepoRef { org, project, repo })
}

/// Percent-decodes a path segment (`My%20Project` → `My Project`).
fn decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && let Some(hex) = s.get(i + 1..i + 3)
            && let Ok(b) = u8::from_str_radix(hex, 16)
        {
            out.push(b);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(org: &str, project: &str, repo: &str) -> Option<AdoRepoRef> {
        Some(AdoRepoRef { org: org.into(), project: project.into(), repo: repo.into() })
    }

    #[test]
    fn parses_dev_azure_com_https_with_and_without_user() {
        assert_eq!(parse_remote("https://Acme@dev.azure.com/Acme/Orders/_git/Orders"), r("Acme", "Orders", "Orders"));
        assert_eq!(parse_remote("https://dev.azure.com/acme/Web/_git/app"), r("acme", "Web", "app"));
        assert_eq!(parse_remote("https://user:pw@dev.azure.com/acme/Web/_git/app.git"), r("acme", "Web", "app"));
        assert_eq!(parse_remote("https://dev.azure.com/acme/_git/app"), r("acme", "app", "app"));
    }

    #[test]
    fn decodes_spaces_and_strips_optimized_suffixes() {
        assert_eq!(
            parse_remote("https://dev.azure.com/acme/My%20Project/_git/My%20Repo"),
            r("acme", "My Project", "My Repo")
        );
        assert_eq!(parse_remote("https://dev.azure.com/acme/Web/_git/_optimized/app"), r("acme", "Web", "app"));
        assert_eq!(
            parse_remote("https://acme.visualstudio.com/DefaultCollection/Web/_git/_full/app"),
            r("acme", "Web", "app")
        );
        assert_eq!(parse_remote("https://dev.azure.com/acme/Web/_git/app/extra"), None);
    }

    #[test]
    fn parses_visualstudio_com() {
        assert_eq!(parse_remote("https://acme.visualstudio.com/Web/_git/app"), r("acme", "Web", "app"));
        assert_eq!(
            parse_remote("https://acme.visualstudio.com/DefaultCollection/Web/_git/app"),
            r("acme", "Web", "app")
        );
        assert_eq!(parse_remote("https://acme.visualstudio.com/_git/app"), r("acme", "app", "app"));
        assert_eq!(parse_remote("https://user@acme.visualstudio.com/Web/_git/app"), r("acme", "Web", "app"));
    }

    #[test]
    fn parses_ssh() {
        assert_eq!(parse_remote("git@ssh.dev.azure.com:v3/acme/Web/app"), r("acme", "Web", "app"));
        assert_eq!(
            parse_remote("ssh://git@ssh.dev.azure.com/v3/acme/My%20Project/app"),
            r("acme", "My Project", "app")
        );
        assert_eq!(parse_remote("acme@vs-ssh.visualstudio.com:v3/acme/Web/app"), r("acme", "Web", "app"));
        assert_eq!(parse_remote("ssh://acme@vs-ssh.visualstudio.com:22/v3/acme/Web/app"), r("acme", "Web", "app"));
    }

    #[test]
    fn a_remote_of_the_stand_in_is_read_only_while_there_is_one() {
        let address = Url::parse("http://127.0.0.1:4000").unwrap();
        let with = |url: &str| parse(url, Some(&address));
        assert_eq!(with("http://127.0.0.1:4000/acme/shop/_git/orders"), r("acme", "shop", "orders"));
        assert_eq!(with("http://me@127.0.0.1:4000/acme/shop/_git/orders.git"), r("acme", "shop", "orders"));
        assert_eq!(with("https://dev.azure.com/acme/shop/_git/orders"), r("acme", "shop", "orders"));
        assert_eq!(with("http://127.0.0.1:4001/acme/shop/_git/orders"), None);
        assert_eq!(with("https://127.0.0.1:4000/acme/shop/_git/orders"), None);
        assert_eq!(parse("http://127.0.0.1:4000/acme/shop/_git/orders", None), None);
    }

    #[test]
    fn rejects_other_urls() {
        for url in [
            "",
            "not a url",
            "https://github.com/acme/app.git",
            "git@github.com:acme/app.git",
            "https://dev.azure.com/acme/Web/app",
            "https://dev.azure.com/acme/Web/_git/",
            "https://dev.azure.com/a/b/c/_git/app",
            "https://example.com/acme/Web/_git/app",
            "git@ssh.dev.azure.com:v3/acme/Web",
            "git@ssh.dev.azure.com:v3/acme/Web/app/extra",
        ] {
            assert_eq!(parse_remote(url), None, "{url}");
        }
    }
}
