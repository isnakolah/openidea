//! Site data kept in a project's browsing profile, per site, as the Site data view lists it.

use serde::Serialize;
use specta::Type;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SiteDataKind {
    Cookies,
    LocalStorage,
    SessionStorage,
    IndexedDb,
    Cache,
    ServiceWorkers,
    Other,
}

/// The kind of a `WKWebsiteDataType…` constant's value.
pub fn kind_of(webkit_type: &str) -> SiteDataKind {
    match webkit_type {
        "WKWebsiteDataTypeCookies" => SiteDataKind::Cookies,
        "WKWebsiteDataTypeLocalStorage" => SiteDataKind::LocalStorage,
        "WKWebsiteDataTypeSessionStorage" => SiteDataKind::SessionStorage,
        "WKWebsiteDataTypeIndexedDBDatabases" | "WKWebsiteDataTypeWebSQLDatabases" => SiteDataKind::IndexedDb,
        "WKWebsiteDataTypeDiskCache"
        | "WKWebsiteDataTypeMemoryCache"
        | "WKWebsiteDataTypeOfflineWebApplicationCache"
        | "WKWebsiteDataTypeFetchCache" => SiteDataKind::Cache,
        "WKWebsiteDataTypeServiceWorkerRegistrations" => SiteDataKind::ServiceWorkers,
        _ => SiteDataKind::Other,
    }
}

/// One site's data in the project's profile.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SiteDataRecord {
    /// WebKit's name for the site: its registrable domain (`localhost`, `stripe.com`).
    pub name: String,
    /// Sorted, without repeats.
    pub kinds: Vec<SiteDataKind>,
}

impl SiteDataRecord {
    pub fn new(name: String, webkit_types: impl IntoIterator<Item = String>) -> Self {
        let mut kinds: Vec<SiteDataKind> = webkit_types.into_iter().map(|t| kind_of(&t)).collect();
        kinds.sort();
        kinds.dedup();
        Self { name, kinds }
    }
}

/// Records sorted by name, the project's own `localhost` first.
pub fn sorted(mut records: Vec<SiteDataRecord>) -> Vec<SiteDataRecord> {
    records.sort_by(|a, b| (a.name != "localhost", &a.name).cmp(&(b.name != "localhost", &b.name)));
    records
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_webkit_types() {
        let r = SiteDataRecord::new(
            "localhost".into(),
            [
                "WKWebsiteDataTypeLocalStorage",
                "WKWebsiteDataTypeCookies",
                "WKWebsiteDataTypeDiskCache",
                "WKWebsiteDataTypeMemoryCache",
            ]
            .map(String::from),
        );
        assert_eq!(r.kinds, vec![SiteDataKind::Cookies, SiteDataKind::LocalStorage, SiteDataKind::Cache]);
        let list = sorted(vec![
            SiteDataRecord::new("stripe.com".into(), []),
            SiteDataRecord::new("auth0.com".into(), []),
            SiteDataRecord::new("localhost".into(), []),
        ]);
        assert_eq!(list.iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), ["localhost", "auth0.com", "stripe.com"]);
    }
}
