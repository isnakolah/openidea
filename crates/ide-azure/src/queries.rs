//! The project's saved Kusto queries for the System page's query panel:
//! `.openidea/azure-queries.json`, checked in with the project. Only a local file; the queries run
//! through `azure_query`, which only reads.

use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::Path;

pub const QUERIES_FILE: &str = ".openidea/azure-queries.json";
const QUERIES_VERSION: u32 = 1;
/// The most saved queries a project keeps.
const MAX_QUERIES: usize = 200;
const MAX_QUERY_CHARS: usize = 20_000;
const MAX_NAME_CHARS: usize = 120;

/// A Kusto query the project keeps, to run again on an environment's Application Insights.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzSavedQuery {
    pub name: String,
    pub query: String,
    /// The window it looks at, in minutes.
    pub minutes: u32,
    /// The environment it was saved on; any when `None`.
    pub env: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct QueriesFile {
    version: u32,
    #[serde(default)]
    queries: Vec<AzSavedQuery>,
}

/// Trims and checks the queries; names are unique (case aside) and none is empty.
pub fn check_queries(queries: Vec<AzSavedQuery>) -> IdeResult<Vec<AzSavedQuery>> {
    if queries.len() > MAX_QUERIES {
        return Err(IdeError::invalid(format!("A project keeps at most {MAX_QUERIES} queries")));
    }
    let mut out: Vec<AzSavedQuery> = Vec::with_capacity(queries.len());
    for q in queries {
        let name = q.name.trim().to_owned();
        let query = q.query.trim().to_owned();
        if name.is_empty() {
            return Err(IdeError::invalid("A saved query needs a name"));
        }
        if name.chars().count() > MAX_NAME_CHARS {
            return Err(IdeError::invalid(format!("\"{name}\": a name has at most {MAX_NAME_CHARS} characters")));
        }
        if query.is_empty() {
            return Err(IdeError::invalid(format!("\"{name}\" has no query")));
        }
        if query.chars().count() > MAX_QUERY_CHARS {
            return Err(IdeError::invalid(format!("\"{name}\" is longer than {MAX_QUERY_CHARS} characters")));
        }
        if out.iter().any(|o| o.name.eq_ignore_ascii_case(&name)) {
            return Err(IdeError::invalid(format!("Two saved queries are called \"{name}\"")));
        }
        let env = q.env.map(|e| e.trim().to_owned()).filter(|e| !e.is_empty());
        out.push(AzSavedQuery { name, query, minutes: q.minutes.clamp(1, 90 * 24 * 60), env });
    }
    Ok(out)
}

pub fn parse_queries(text: &str) -> IdeResult<Vec<AzSavedQuery>> {
    let file: QueriesFile =
        serde_json::from_str(text).map_err(|e| IdeError::invalid(format!("{QUERIES_FILE}: {e}")))?;
    if file.version != QUERIES_VERSION {
        return Err(IdeError::invalid(format!(
            "{QUERIES_FILE}: version {} is not known (this OpenIDEA reads version {QUERIES_VERSION})",
            file.version
        )));
    }
    check_queries(file.queries)
}

/// The project's saved queries; none when it has no file.
pub fn load_queries(root: &Path) -> IdeResult<Vec<AzSavedQuery>> {
    match std::fs::read_to_string(root.join(QUERIES_FILE)) {
        Ok(text) => parse_queries(&text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(IdeError::invalid(format!("{QUERIES_FILE}: {e}"))),
    }
}

/// Checks `queries` and writes them, replacing the file in one step.
pub fn save_queries(root: &Path, queries: Vec<AzSavedQuery>) -> IdeResult<()> {
    let file = QueriesFile { version: QUERIES_VERSION, queries: check_queries(queries)? };
    let mut text = serde_json::to_string_pretty(&file).map_err(|e| IdeError::internal(e.to_string()))?;
    text.push('\n');
    let path = root.join(QUERIES_FILE);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, text)?;
    std::fs::rename(&temp, &path).inspect_err(|_| {
        let _ = std::fs::remove_file(&temp);
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query(name: &str) -> AzSavedQuery {
        AzSavedQuery { name: name.into(), query: "requests | take 10".into(), minutes: 60, env: None }
    }

    #[test]
    fn checks_saved_queries() {
        let ok = check_queries(vec![AzSavedQuery {
            name: "  5xx by revision ".into(),
            query: " requests ".into(),
            minutes: 0,
            env: Some(" ".into()),
        }])
        .unwrap();
        assert_eq!(ok[0].name, "5xx by revision");
        assert_eq!(ok[0].query, "requests");
        assert_eq!(ok[0].minutes, 1);
        assert_eq!(ok[0].env, None);
        assert!(check_queries(vec![query("a"), query("A")]).is_err());
        assert!(check_queries(vec![query(" ")]).is_err());
        assert!(check_queries(vec![AzSavedQuery { query: "".into(), ..query("x") }]).is_err());
    }

    #[test]
    fn saves_and_loads_queries() {
        let dir = tempfile::tempdir().unwrap();
        assert!(load_queries(dir.path()).unwrap().is_empty());
        save_queries(dir.path(), vec![query("slow"), query("failing")]).unwrap();
        let back = load_queries(dir.path()).unwrap();
        assert_eq!(back.len(), 2);
        assert_eq!(back[1].name, "failing");
        assert!(parse_queries(r#"{"version": 2, "queries": []}"#).is_err());
        assert!(parse_queries(r#"{"version": 1, "queries": [], "extra": 1}"#).is_err());
    }
}
