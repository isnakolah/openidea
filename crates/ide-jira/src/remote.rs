//! A Jira site (its base URL) and issue keys.

use ide_core::{IdeError, IdeResult};
use reqwest::Url;

/// A Jira Server / Data Center site, such as `https://jira.example.org` (a context path like
/// `https://example.org/jira` is kept).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct JiraSite {
    base: Url,
}

impl JiraSite {
    /// Reads an http(s) base URL; a trailing `/` and a pasted `/browse/KEY` are dropped.
    pub fn parse(base_url: &str) -> IdeResult<Self> {
        let raw = base_url.trim();
        if raw.is_empty() {
            return Err(IdeError::invalid("Enter the Jira address, such as https://jira.example.org"));
        }
        let mut url = Url::parse(raw).map_err(|_| IdeError::invalid(format!("\"{raw}\" is not a web address")))?;
        if !matches!(url.scheme(), "https" | "http") || url.host_str().is_none_or(str::is_empty) {
            return Err(IdeError::invalid(format!("\"{raw}\" is not an http(s) address")));
        }
        url.set_query(None);
        url.set_fragment(None);
        let _ = url.set_username("");
        let _ = url.set_password(None);
        let mut path = url.path().trim_end_matches('/').to_owned();
        if let Some(at) = path.find("/browse/") {
            path.truncate(at);
        }
        url.set_path(&path);
        Ok(Self { base: url })
    }

    /// The base URL without a trailing `/`.
    pub fn base_url(&self) -> String {
        self.base.as_str().trim_end_matches('/').to_owned()
    }

    /// The key the site's PAT is saved under: host, port and context path, lower-case.
    pub fn pat_key(&self) -> String {
        let host = self.base.host_str().unwrap_or_default().to_ascii_lowercase();
        let port = self.base.port().map(|p| format!(":{p}")).unwrap_or_default();
        let path = self.base.path().trim_end_matches('/').to_ascii_lowercase();
        format!("{host}{port}{path}")
    }

    /// The site of a saved PAT's key (always https).
    pub fn from_pat_key(key: &str) -> IdeResult<Self> {
        Self::parse(&format!("https://{key}"))
    }

    /// `{base}/browse/{key}`: the issue's page.
    pub fn browse_url(&self, key: &str) -> String {
        format!("{}/browse/{key}", self.base_url())
    }

    /// `{base}/rest/api/2/{segments…}?{query}`; segments are encoded.
    pub fn api_url(&self, segments: &[&str], query: &[(&str, String)]) -> IdeResult<Url> {
        let mut url = self.base.clone();
        url.path_segments_mut()
            .map_err(|()| IdeError::internal("the Jira URL has no path"))?
            .pop_if_empty()
            .extend(["rest", "api", "2"])
            .extend(segments);
        if !query.is_empty() {
            let mut pairs = url.query_pairs_mut();
            for (k, v) in query {
                pairs.append_pair(k, v);
            }
        }
        Ok(url)
    }
}

/// `CRT-123`: a project key (a letter, then letters, digits or `_`) and a number.
pub fn is_issue_key(s: &str) -> bool {
    let Some((project, number)) = s.split_once('-') else { return false };
    let mut chars = project.chars();
    chars.next().is_some_and(|c| c.is_ascii_uppercase())
        && chars.all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
        && !number.is_empty()
        && number.chars().all(|c| c.is_ascii_digit())
}

/// `key` trimmed and upper-cased, when it is an issue key.
pub fn normalize_issue_key(key: &str) -> IdeResult<String> {
    let key = key.trim().to_ascii_uppercase();
    if is_issue_key(&key) {
        Ok(key)
    } else {
        Err(IdeError::invalid(format!("\"{}\" is not a Jira issue key, such as ABC-123", key.trim())))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_base_urls() {
        let site = JiraSite::parse(" https://jira.example.org/ ").unwrap();
        assert_eq!(site.base_url(), "https://jira.example.org");
        assert_eq!(site.pat_key(), "jira.example.org");
        assert_eq!(site.browse_url("CRT-1"), "https://jira.example.org/browse/CRT-1");
        let pasted = JiraSite::parse("https://Jira.Example.org/browse/CRT-719?focused=1").unwrap();
        assert_eq!(pasted.base_url(), "https://jira.example.org");
        let ctx = JiraSite::parse("http://example.org:8080/jira/").unwrap();
        assert_eq!(ctx.pat_key(), "example.org:8080/jira");
        assert_eq!(JiraSite::from_pat_key("jira.example.org").unwrap().base_url(), "https://jira.example.org");
        for bad in ["", "jira.example.org", "ftp://jira.example.org", "https://"] {
            assert!(JiraSite::parse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn builds_encoded_api_urls() {
        let site = JiraSite::parse("https://example.org/jira").unwrap();
        let url = site.api_url(&["issue", "CRT-1"], &[("expand", "names,transitions".into())]).unwrap();
        assert_eq!(url.as_str(), "https://example.org/jira/rest/api/2/issue/CRT-1?expand=names%2Ctransitions");
        let root = JiraSite::parse("https://jira.example.org").unwrap();
        let search = root.api_url(&["search"], &[("jql", "key = \"CRT-1\"".into())]).unwrap();
        assert_eq!(search.as_str(), "https://jira.example.org/rest/api/2/search?jql=key+%3D+%22CRT-1%22");
    }

    #[test]
    fn recognises_issue_keys() {
        assert!(is_issue_key("CRT-719"));
        assert!(is_issue_key("A1_B-2"));
        for bad in ["crt-1", "CRT", "CRT-", "-1", "1A-2", "CRT-1a", "CRT 1"] {
            assert!(!is_issue_key(bad), "{bad}");
        }
        assert_eq!(normalize_issue_key(" crt-719 ").unwrap(), "CRT-719");
        assert!(normalize_issue_key("../etc").is_err());
    }
}
