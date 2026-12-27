//! More of a container registry than its first page: repositories and tags page by page, what
//! Microsoft Defender for Cloud found in its images (Azure Resource Graph, kept 15 minutes), and the
//! artifacts attached to an image (SBOMs, signatures) through the OCI referrers API.

use crate::client::{ARM, AzClient};
use crate::config::AzureConfig;
use crate::json::{as_number, items, opt_text, text};
use crate::model::AzTag;
use crate::registry::{access_token, find, is_repository, parse_tag, refresh_token, registry_url};
use crate::{auth::Resource, now_rfc3339};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use specta::Type;
use std::collections::HashMap;
use std::sync::LazyLock;
use std::time::{Duration, Instant};

const REPOSITORIES_PER_PAGE: u32 = 100;
const TAGS_PER_PAGE: u32 = 50;
const GRAPH_API: &str = "2022-10-01";
/// The most findings read, and kept per image.
const MAX_FINDINGS: u64 = 1000;
const FINDINGS_PER_IMAGE: usize = 10;
const KEEP_SCANS: Duration = Duration::from_secs(15 * 60);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzRepositoryPage {
    pub names: Vec<String>,
    /// Pass back as `last` for the next page; `None` on the last page.
    pub next: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzTagPage {
    pub repository: String,
    /// Newest first.
    pub tags: Vec<AzTag>,
    pub next: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzFinding {
    /// A CVE id, or Defender's id.
    pub id: String,
    pub title: String,
    /// `critical`, `high`, `medium` or `low`.
    pub severity: String,
    pub package: Option<String>,
    pub fixed_in: Option<String>,
}

/// What Defender found in one image.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzImageScan {
    pub repository: String,
    pub digest: String,
    pub critical: u64,
    pub high: u64,
    pub medium: u64,
    pub low: u64,
    /// The worst first, at most 10.
    pub findings: Vec<AzFinding>,
    pub scanned_at: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzImageScans {
    pub registry: String,
    /// Images with findings, the worst first. Images without findings are not listed: Defender
    /// only reports what is to fix.
    pub images: Vec<AzImageScan>,
    /// More findings exist than were read.
    pub more: bool,
    pub read_at: String,
}

/// An artifact attached to an image: an SBOM, a signature, a scan report.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzReferrer {
    pub artifact_type: String,
    pub digest: String,
    pub size: u64,
    /// It is a software bill of materials (SPDX or CycloneDX).
    pub sbom: bool,
    pub created: Option<String>,
}

static SCANS: LazyLock<parking_lot::Mutex<HashMap<String, (Instant, AzImageScans)>>> = LazyLock::new(Default::default);

fn check_registry(name: &str) -> IdeResult<()> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(IdeError::invalid(format!("\"{name}\" is not a registry name")));
    }
    Ok(())
}

fn check_repository(name: &str) -> IdeResult<()> {
    if is_repository(name) { Ok(()) } else { Err(IdeError::invalid(format!("\"{name}\" is not a repository name"))) }
}

/// A tag or repository name to continue after.
fn check_cursor(last: &str) -> IdeResult<()> {
    if !last.is_empty() && last.len() <= 256 && last.chars().all(|c| c.is_ascii_alphanumeric() || "-_./".contains(c)) {
        Ok(())
    } else {
        Err(IdeError::invalid(format!("\"{last}\" is not a name to continue after")))
    }
}

/// The registry's ARM record and login server.
async fn login(
    client: &AzClient,
    config: &AzureConfig,
    name: &str,
    cancel: &CancellationToken,
) -> IdeResult<(Value, String)> {
    check_registry(name)?;
    let found = find(client, config, name, cancel).await?;
    let login =
        opt_text(&found, "/properties/loginServer").unwrap_or_else(|| format!("{}.azurecr.io", name.to_lowercase()));
    if !login.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-') {
        return Err(IdeError::new(ErrorKind::Protocol, format!("unexpected login server \"{login}\"")));
    }
    Ok((found, login))
}

/// The next page of `n`: the last name read when the page is full.
pub fn next_of(names: &[String], n: u32) -> Option<String> {
    (names.len() as u32 >= n).then(|| names.last().cloned()).flatten()
}

/// A page of the registry's repositories, after `last`.
pub async fn repositories(
    client: &AzClient,
    config: &AzureConfig,
    name: &str,
    last: Option<&str>,
    cancel: &CancellationToken,
) -> IdeResult<AzRepositoryPage> {
    let (_, login) = login(client, config, name, cancel).await?;
    let mut path = format!("/v2/_catalog?n={REPOSITORIES_PER_PAGE}");
    if let Some(l) = last {
        check_cursor(l)?;
        path.push_str(&format!("&last={l}"));
    }
    let refresh = refresh_token(client, &login, cancel).await?;
    let token = access_token(client, &login, &refresh, "registry:catalog:*", cancel).await?;
    let answer = client.get_with(registry_url(&login, &path)?, &token, &login, cancel).await?;
    let names: Vec<String> = items(&answer, "/repositories")
        .iter()
        .filter_map(Value::as_str)
        .filter(|n| is_repository(n))
        .map(str::to_owned)
        .collect();
    let next = next_of(&names, REPOSITORIES_PER_PAGE);
    Ok(AzRepositoryPage { names, next })
}

/// A page of a repository's tags, newest first, after the tag `last`.
pub async fn tags(
    client: &AzClient,
    config: &AzureConfig,
    name: &str,
    repository: &str,
    last: Option<&str>,
    cancel: &CancellationToken,
) -> IdeResult<AzTagPage> {
    check_repository(repository)?;
    let (_, login) = login(client, config, name, cancel).await?;
    let mut path = format!("/acr/v1/{repository}/_tags?orderby=timedesc&n={TAGS_PER_PAGE}");
    if let Some(l) = last {
        check_cursor(l)?;
        path.push_str(&format!("&last={l}"));
    }
    let refresh = refresh_token(client, &login, cancel).await?;
    let token =
        access_token(client, &login, &refresh, &format!("repository:{repository}:metadata_read"), cancel).await?;
    let answer = client.get_with(registry_url(&login, &path)?, &token, &login, cancel).await?;
    let tags: Vec<AzTag> = items(&answer, "/tags").iter().map(parse_tag).collect();
    let names: Vec<String> = tags.iter().map(|t| t.name.clone()).collect();
    let next = next_of(&names, TAGS_PER_PAGE);
    Ok(AzTagPage { repository: repository.to_owned(), tags, next })
}

/// The artifacts attached to `digest` of `repository`.
pub async fn referrers(
    client: &AzClient,
    config: &AzureConfig,
    name: &str,
    repository: &str,
    digest: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzReferrer>> {
    check_repository(repository)?;
    if !digest.contains(':') || !digest.chars().all(|c| c.is_ascii_alphanumeric() || c == ':') {
        return Err(IdeError::invalid(format!("\"{digest}\" is not an image digest")));
    }
    let (_, login) = login(client, config, name, cancel).await?;
    let refresh = refresh_token(client, &login, cancel).await?;
    let token = access_token(client, &login, &refresh, &format!("repository:{repository}:pull"), cancel).await?;
    let url = registry_url(&login, &format!("/v2/{repository}/referrers/{digest}"))?;
    Ok(parse_referrers(&client.get_with(url, &token, &login, cancel).await?))
}

pub fn parse_referrers(index: &Value) -> Vec<AzReferrer> {
    items(index, "/manifests")
        .iter()
        .map(|m| {
            let artifact_type = opt_text(m, "/artifactType").unwrap_or_else(|| text(m, "/mediaType"));
            let lower = artifact_type.to_ascii_lowercase();
            AzReferrer {
                sbom: lower.contains("spdx") || lower.contains("cyclonedx") || lower.contains("sbom"),
                artifact_type,
                digest: text(m, "/digest"),
                size: m.get("size").and_then(as_number).map_or(0, |n| n.max(0.0) as u64),
                created: opt_text(m, "/annotations/org.opencontainers.image.created"),
            }
        })
        .collect()
}

/// Defender's open findings for images of the registry with ARM id `registry_id`.
pub fn findings_query(registry_id: &str) -> String {
    let id = registry_id.trim_end_matches('/').to_lowercase().replace('"', "");
    format!(
        r#"securityresources
| where type =~ "microsoft.security/assessments/subassessments"
| where tolower(id) startswith "{id}/"
| extend p = properties, ad = properties.additionalData
| where tostring(p.status.code) =~ "Unhealthy"
| project repository = tostring(coalesce(ad.artifactDetails.repositoryName, ad.repositoryName)),
    digest = tostring(coalesce(ad.artifactDetails.digest, ad.imageDigest)),
    severity = tostring(coalesce(ad.vulnerabilityDetails.severity, p.status.severity)),
    cve = tostring(coalesce(ad.vulnerabilityDetails.cveId, p.id)),
    title = tostring(p.displayName),
    package = tostring(coalesce(ad.softwareDetails.packageName, ad.vulnerabilityDetails.packageName)),
    fixed = tostring(coalesce(ad.softwareDetails.fixedVersion, ad.vulnerabilityDetails.fixedVersion)),
    at = tostring(p.timeGenerated)
| take {MAX_FINDINGS}"#
    )
}

fn severity_rank(s: &str) -> u8 {
    match s {
        "critical" => 0,
        "high" => 1,
        "medium" => 2,
        _ => 3,
    }
}

/// The findings, one entry per image, the worst image first.
pub fn summarize_findings(rows: &[Value]) -> Vec<AzImageScan> {
    let mut by_image: HashMap<(String, String), AzImageScan> = HashMap::new();
    for r in rows {
        let repository = text(r, "/repository");
        let digest = text(r, "/digest");
        if repository.is_empty() && digest.is_empty() {
            continue;
        }
        let severity = text(r, "/severity").trim().to_ascii_lowercase();
        let image = by_image.entry((repository.clone(), digest.clone())).or_insert_with(|| AzImageScan {
            repository,
            digest,
            critical: 0,
            high: 0,
            medium: 0,
            low: 0,
            findings: Vec::new(),
            scanned_at: None,
        });
        match severity.as_str() {
            "critical" => image.critical += 1,
            "high" => image.high += 1,
            "medium" => image.medium += 1,
            _ => image.low += 1,
        }
        if let Some(at) = opt_text(r, "/at")
            && image.scanned_at.as_ref().is_none_or(|known| at > *known)
        {
            image.scanned_at = Some(at);
        }
        image.findings.push(AzFinding {
            id: text(r, "/cve"),
            title: text(r, "/title"),
            severity: if ["critical", "high", "medium"].contains(&severity.as_str()) { severity } else { "low".into() },
            package: opt_text(r, "/package"),
            fixed_in: opt_text(r, "/fixed"),
        });
    }
    let mut out: Vec<AzImageScan> = by_image
        .into_values()
        .map(|mut i| {
            i.findings
                .sort_by(|a, b| severity_rank(&a.severity).cmp(&severity_rank(&b.severity)).then(a.id.cmp(&b.id)));
            i.findings.dedup_by(|a, b| a.id == b.id && a.package == b.package);
            i.findings.truncate(FINDINGS_PER_IMAGE);
            i
        })
        .collect();
    out.sort_by(|a, b| {
        (b.critical, b.high, b.medium, b.low)
            .cmp(&(a.critical, a.high, a.medium, a.low))
            .then_with(|| a.repository.cmp(&b.repository))
    });
    out
}

/// What Defender for Cloud found in the registry's images, as far as this sign-in can see.
pub async fn scans(
    client: &AzClient,
    config: &AzureConfig,
    name: &str,
    refresh: bool,
    cancel: &CancellationToken,
) -> IdeResult<AzImageScans> {
    check_registry(name)?;
    let key = name.to_lowercase();
    if !refresh {
        let kept = SCANS.lock().get(&key).filter(|(at, _)| at.elapsed() < KEEP_SCANS).map(|(_, v)| v.clone());
        if let Some(v) = kept {
            return Ok(v);
        }
    }
    let (found, _) = login(client, config, name, cancel).await?;
    let id = text(&found, "/id");
    let url = Url::parse(&format!("{ARM}/providers/Microsoft.ResourceGraph/resources?api-version={GRAPH_API}"))
        .map_err(|e| IdeError::internal(e.to_string()))?;
    let subscription = crate::config::subscription_and_group(&id).map(|(s, _)| s.to_owned());
    let mut subscriptions: Vec<String> =
        subscription.into_iter().chain(config.subscriptions()).map(|s| s.to_lowercase()).collect();
    subscriptions.sort();
    subscriptions.dedup();
    let body = json!({
        "subscriptions": subscriptions,
        "query": findings_query(&id),
        "options": {"resultFormat": "objectArray", "$top": MAX_FINDINGS}
    });
    let answer = client.query(Resource::Arm, url, &body, cancel).await?;
    let rows = items(&answer, "/data");
    let total = answer.get("totalRecords").and_then(as_number).unwrap_or(0.0);
    let out = AzImageScans {
        registry: text(&found, "/name"),
        images: summarize_findings(rows),
        more: total as u64 > rows.len() as u64,
        read_at: now_rfc3339(),
    };
    SCANS.lock().insert(key, (Instant::now(), out.clone()));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_by_the_last_name() {
        let full: Vec<String> = (0..3).map(|i| format!("r{i}")).collect();
        assert_eq!(next_of(&full, 3).as_deref(), Some("r2"));
        assert_eq!(next_of(&full, 4), None);
        assert_eq!(next_of(&[], 0), None);
        assert!(check_cursor("shop/api").is_ok());
        assert!(check_cursor("a&n=1").is_err());
    }

    #[test]
    fn summarizes_findings_per_image() {
        let rows = vec![
            json!({"repository": "orders-api", "digest": "sha256:a", "severity": "High", "cve": "CVE-2", "title": "t2",
                "package": "openssl", "fixed": "3.0.9", "at": "2026-12-26T06:00:00Z"}),
            json!({"repository": "orders-api", "digest": "sha256:a", "severity": "Critical", "cve": "CVE-1", "title": "t1",
                "package": "", "fixed": "", "at": "2026-12-27T06:00:00Z"}),
            json!({"repository": "orders-bff", "digest": "sha256:b", "severity": "Low", "cve": "CVE-3", "title": "t3"}),
            json!({"repository": "", "digest": "", "severity": "High"}),
        ];
        let scans = summarize_findings(&rows);
        assert_eq!(scans.len(), 2);
        assert_eq!(scans[0].repository, "orders-api");
        assert_eq!((scans[0].critical, scans[0].high), (1, 1));
        assert_eq!(scans[0].findings[0].id, "CVE-1");
        assert_eq!(scans[0].findings[0].package, None);
        assert_eq!(scans[0].findings[1].fixed_in.as_deref(), Some("3.0.9"));
        assert_eq!(scans[0].scanned_at.as_deref(), Some("2026-12-27T06:00:00Z"));
        assert_eq!(scans[1].low, 1);
    }

    #[test]
    fn reads_referrers_and_tells_an_sbom() {
        let index = json!({"manifests": [
            {"mediaType": "application/vnd.oci.image.manifest.v1+json", "digest": "sha256:s", "size": 512,
             "artifactType": "application/spdx+json",
             "annotations": {"org.opencontainers.image.created": "2026-12-26T10:00:00Z"}},
            {"mediaType": "application/vnd.oci.image.manifest.v1+json", "digest": "sha256:g", "size": 100,
             "artifactType": "application/vnd.cncf.notary.signature"}
        ]});
        let found = parse_referrers(&index);
        assert!(found[0].sbom);
        assert_eq!(found[0].created.as_deref(), Some("2026-12-26T10:00:00Z"));
        assert!(!found[1].sbom);
    }

    #[test]
    fn scopes_the_findings_query_to_the_registry() {
        let q =
            findings_query("/subscriptions/S/resourceGroups/RG/providers/Microsoft.ContainerRegistry/registries/ACR");
        assert!(q.contains(
            "startswith \"/subscriptions/s/resourcegroups/rg/providers/microsoft.containerregistry/registries/acr/\""
        ));
        assert!(q.ends_with("| take 1000"));
    }
}
