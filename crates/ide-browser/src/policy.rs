//! Which sites Claude may open in a project's browser.
//!
//! The project's own localhost (the ports its run configurations and the user's own pages use)
//! runs freely. Any other site is asked about first: allowed once (for this browser session),
//! always in this project (persisted), or not at all. The user browses anywhere; the policy only
//! applies to what Claude opens, navigates to or clicks through to.

use crate::origin::Origin;
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

/// What the policy says about a URL Claude wants to open.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Access {
    /// The project's own localhost, or `about:blank`.
    Free,
    /// A site the user allowed in this project, or once in this session.
    Approved,
    /// Ask the user first; `site` is what the question names (`docs.stripe.com`, `localhost:9000`).
    NeedsApproval { site: String },
    /// Never opened for Claude (`file:`, `javascript:`, `data:`…).
    Refused { reason: String },
}

/// The site an approval names: the host, with the port for this machine's servers (one
/// localhost port is not another app's).
pub fn site_of(origin: &Origin) -> String {
    if origin.is_loopback() { format!("{}:{}", origin.host, origin.effective_port()) } else { origin.host.clone() }
}

#[derive(Clone, Debug, Default)]
pub struct SitePolicy {
    project_ports: BTreeSet<u16>,
    always: BTreeSet<String>,
    once: BTreeSet<String>,
}

impl SitePolicy {
    pub fn new(always: impl IntoIterator<Item = String>) -> Self {
        Self { always: always.into_iter().map(|s| s.to_ascii_lowercase()).collect(), ..Self::default() }
    }

    /// The localhost ports the project serves on (its run configurations' URLs).
    pub fn set_project_ports(&mut self, ports: impl IntoIterator<Item = u16>) {
        self.project_ports = ports.into_iter().collect();
    }

    /// A localhost port the user opened themselves (or a run configuration opened) counts as
    /// the project's for the rest of the session.
    pub fn add_project_port(&mut self, port: u16) {
        self.project_ports.insert(port);
    }

    pub fn project_ports(&self) -> impl Iterator<Item = u16> + '_ {
        self.project_ports.iter().copied()
    }

    /// The sites allowed always in this project, sorted.
    pub fn always(&self) -> Vec<String> {
        self.always.iter().cloned().collect()
    }

    pub fn allow_once(&mut self, site: &str) {
        self.once.insert(site.to_ascii_lowercase());
    }

    /// Returns whether the persisted list changed.
    pub fn allow_always(&mut self, site: &str) -> bool {
        self.always.insert(site.to_ascii_lowercase())
    }

    /// Returns whether the persisted list changed.
    pub fn forget(&mut self, site: &str) -> bool {
        self.once.remove(&site.to_ascii_lowercase());
        self.always.remove(&site.to_ascii_lowercase())
    }

    pub fn check(&self, url: &str) -> Access {
        let trimmed = url.trim();
        if trimmed.eq_ignore_ascii_case("about:blank") {
            return Access::Free;
        }
        let Some(origin) = Origin::parse(trimmed) else {
            let scheme = trimmed.split(':').next().unwrap_or_default();
            return Access::Refused {
                reason: format!("The browser opens http and https pages for you, not `{scheme}:` URLs."),
            };
        };
        if origin.is_loopback() && self.project_ports.contains(&origin.effective_port()) {
            return Access::Free;
        }
        let site = site_of(&origin);
        if self.always.contains(&site) || self.once.contains(&site) {
            return Access::Approved;
        }
        Access::NeedsApproval { site }
    }
}

/// The sites a project allows always, kept in the IDE's data folder (never in the repository).
#[derive(Debug, Default, Serialize, Deserialize)]
struct ApprovalFile {
    #[serde(default)]
    always: Vec<String>,
}

/// Where a project's approvals are kept: `<dir>/<profile id>.json`.
pub fn approvals_path(dir: &Path, project_key: &str) -> PathBuf {
    dir.join(format!("{}.json", crate::profile::profile_hex(project_key)))
}

pub fn load_approvals(path: &Path) -> Vec<String> {
    std::fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<ApprovalFile>(&bytes).ok())
        .map(|f| f.always)
        .unwrap_or_default()
}

pub fn save_approvals(path: &Path, always: &[String]) -> IdeResult<()> {
    let io = |e: std::io::Error| IdeError::internal(format!("could not save the browser's site approvals: {e}"));
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(io)?;
    }
    let json = serde_json::to_vec_pretty(&ApprovalFile { always: always.to_vec() })
        .map_err(|e| IdeError::internal(e.to_string()))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(io)?;
    std::fs::rename(tmp, path).map_err(io)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_localhost_is_free_and_other_sites_ask() {
        let mut p = SitePolicy::new([]);
        p.set_project_ports([57293, 5173]);
        assert_eq!(p.check("https://localhost:57293/swagger"), Access::Free);
        assert_eq!(p.check("http://127.0.0.1:5173/"), Access::Free);
        assert_eq!(p.check("about:blank"), Access::Free);
        assert_eq!(
            p.check("http://localhost:9000/admin"),
            Access::NeedsApproval { site: "localhost:9000".into() },
            "another app on this machine is not the project's"
        );
        assert_eq!(
            p.check("https://docs.stripe.com/webhooks"),
            Access::NeedsApproval { site: "docs.stripe.com".into() }
        );
        assert!(matches!(p.check("file:///etc/passwd"), Access::Refused { .. }));
        assert!(matches!(p.check("javascript:alert(1)"), Access::Refused { .. }));
    }

    #[test]
    fn approvals_once_and_always() {
        let mut p = SitePolicy::new(["Docs.Stripe.com".to_owned()]);
        assert_eq!(p.check("https://docs.stripe.com/x"), Access::Approved);
        p.allow_once("example.com");
        assert_eq!(p.check("https://example.com/"), Access::Approved);
        assert_eq!(p.check("https://sub.example.com/"), Access::NeedsApproval { site: "sub.example.com".into() });
        assert!(p.allow_always("github.com"));
        assert!(!p.allow_always("github.com"));
        assert_eq!(p.always(), vec!["docs.stripe.com".to_owned(), "github.com".to_owned()]);
        assert!(p.forget("github.com"));
        assert_eq!(p.check("https://github.com"), Access::NeedsApproval { site: "github.com".into() });
        p.add_project_port(3000);
        assert_eq!(p.check("http://localhost:3000"), Access::Free);
    }

    #[test]
    fn approvals_persist_per_project() {
        let dir = tempfile::tempdir().unwrap();
        let a = approvals_path(dir.path(), "/work/a");
        let b = approvals_path(dir.path(), "/work/b");
        assert_ne!(a, b);
        assert!(load_approvals(&a).is_empty());
        save_approvals(&a, &["docs.stripe.com".to_owned()]).unwrap();
        assert_eq!(load_approvals(&a), vec!["docs.stripe.com".to_owned()]);
        assert!(load_approvals(&b).is_empty());
    }
}
