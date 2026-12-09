//! `.openidea/workflow.toml`: a project's ticket-to-PR workflow, checked in with the project.
//! It names the stages a session goes through, the skills that drive them, the Jira and Azure
//! DevOps settings, and how a ticket's worktree and branch are named. A project without the
//! file keeps the plain agent chat.

use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::{BTreeMap, HashSet};
use std::path::Path;

pub const FILE: &str = ".openidea/workflow.toml";

/// The only version of the file's format so far.
pub const VERSION: u32 = 1;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"), deny_unknown_fields)]
pub struct Workflow {
    pub version: u32,
    #[serde(default)]
    pub jira: Option<WorkflowJira>,
    #[serde(default)]
    pub azure_devops: Option<WorkflowAzureDevOps>,
    #[serde(default)]
    pub worktree: WorkflowWorktree,
    /// In order; `[[stage]]` in the file.
    #[serde(default, rename(deserialize = "stage"))]
    pub stages: Vec<WorkflowStage>,
    #[serde(default)]
    pub review: Option<WorkflowReview>,
    /// The project's layers, in order, which group the files of Changes to push; a file goes
    /// to the first layer one of whose globs matches its repository-relative path.
    #[serde(default)]
    pub layers: Vec<WorkflowLayer>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"), deny_unknown_fields)]
pub struct WorkflowJira {
    /// Such as `https://jira.example.org`.
    pub base_url: String,
    /// The project key, such as `CRT`.
    pub project: String,
    /// The status a ticket moves to at each step (`start`, `review`, `merged`…), by step.
    #[serde(default)]
    pub transitions: BTreeMap<String, String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"), deny_unknown_fields)]
pub struct WorkflowAzureDevOps {
    pub org: String,
    pub project: String,
    pub repo: String,
}

/// How a session started from a ticket gets its worktree. `{repo}`, `{key}`, `{type}` and
/// `{slug}` stand for the repository's folder name, the ticket key, the change type and a
/// short form of the ticket's summary.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"), default, deny_unknown_fields)]
pub struct WorkflowWorktree {
    /// Create the worktree when the session starts from a ticket.
    pub auto: bool,
    /// Relative to the project root.
    pub path: String,
    pub branch: String,
    /// What the branch starts from.
    pub base: String,
}

impl Default for WorkflowWorktree {
    fn default() -> Self {
        Self {
            auto: true,
            path: "../{repo}.worktrees/{key}".into(),
            branch: "{type}/{key}-{slug}".into(),
            base: "origin/main".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"), deny_unknown_fields)]
pub struct WorkflowStage {
    pub id: String,
    pub label: String,
    /// The skill that drives the stage.
    #[serde(default)]
    pub skill: Option<String>,
    /// Check ids the stage runs (`build`, `unit`…).
    #[serde(default)]
    pub checks: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"), deny_unknown_fields)]
pub struct WorkflowReview {
    /// The steps of reviewing someone else's pull request, in order.
    #[serde(default)]
    pub stages: Vec<String>,
    /// The group review sessions without a ticket are listed under in Sessions and named in the
    /// session header's ticket slot, such as `PR Reviews`.
    #[serde(default)]
    pub group: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"), deny_unknown_fields)]
pub struct WorkflowLayer {
    /// Such as `Domain`.
    pub name: String,
    /// Globs of repository-relative paths: `*` within a folder, `**` across folders.
    pub paths: Vec<String>,
}

impl Workflow {
    /// Parses and checks the file's text.
    pub fn parse(text: &str) -> IdeResult<Self> {
        let w: Self = toml::from_str(text).map_err(|e| IdeError::invalid(format!("{FILE}: {}", e.message())))?;
        w.check()?;
        Ok(w)
    }

    fn check(&self) -> IdeResult<()> {
        let bad = |why: String| Err(IdeError::invalid(format!("{FILE}: {why}")));
        if self.version != VERSION {
            return bad(format!("version {} is not supported (expected {VERSION})", self.version));
        }
        let mut ids = HashSet::new();
        for stage in &self.stages {
            let id = stage.id.trim();
            if id.is_empty() || id.chars().any(char::is_whitespace) {
                return bad(format!("stage id \"{}\" must be one word", stage.id));
            }
            if stage.label.trim().is_empty() {
                return bad(format!("stage \"{id}\" has no label"));
            }
            if !ids.insert(id) {
                return bad(format!("stage \"{id}\" is listed twice"));
            }
        }
        if let Some(jira) = &self.jira
            && !jira.base_url.starts_with("https://")
            && !jira.base_url.starts_with("http://")
        {
            return bad(format!("jira.base_url \"{}\" is not an http(s) address", jira.base_url));
        }
        let mut names = HashSet::new();
        for layer in &self.layers {
            let name = layer.name.trim();
            if name.is_empty() {
                return bad("a layer has no name".into());
            }
            if !names.insert(name.to_lowercase()) {
                return bad(format!("layer \"{name}\" is listed twice"));
            }
            if layer.paths.iter().all(|p| p.trim().is_empty()) {
                return bad(format!("layer \"{name}\" has no paths"));
            }
        }
        if self.review.as_ref().and_then(|r| r.group.as_deref()).is_some_and(|g| g.trim().is_empty()) {
            return bad("review.group must not be empty".into());
        }
        let w = &self.worktree;
        if w.path.trim().is_empty() || w.branch.trim().is_empty() || w.base.trim().is_empty() {
            return bad("worktree.path, worktree.branch and worktree.base must not be empty".into());
        }
        Ok(())
    }

    /// The workflow of the project at `root`; `None` when it has no workflow file.
    pub fn load(root: &Path) -> IdeResult<Option<Self>> {
        match std::fs::read_to_string(root.join(FILE)) {
            Ok(text) => Self::parse(&text).map(Some),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(IdeError::invalid(format!("{FILE}: {e}"))),
        }
    }
}

/// The worktree folder (inside the project's managed worktrees folder), branch and base of a
/// session started from a ticket.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TicketWorktreeNames {
    pub folder: String,
    pub branch: String,
    pub base: String,
}

/// The change type of a branch for an issue type: `fix` for bugs, `docs`, `chore`, else `feature`.
pub fn branch_type(issue_type: Option<&str>) -> &'static str {
    let t = issue_type.unwrap_or_default().to_ascii_lowercase();
    if t.contains("bug") || t.contains("defect") || t.contains("incident") {
        "fix"
    } else if t.contains("doc") {
        "docs"
    } else if t.contains("chore") || t.contains("maintenance") || t.contains("tech debt") {
        "chore"
    } else {
        "feature"
    }
}

const SLUG_WORDS: usize = 4;
const STOP_WORDS: &[&str] = &[
    "a", "an", "the", "of", "in", "on", "at", "to", "for", "and", "or", "with", "by", "from", "as", "is", "be", "its",
    "it", "own", "instead", "into", "that", "this", "when", "so",
];

/// A short branch description from a summary: up to four words that carry meaning, lower case,
/// joined by hyphens.
pub fn slug(summary: &str) -> String {
    let words: Vec<String> = summary
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_ascii_lowercase)
        .collect();
    let meaningful: Vec<&String> = words.iter().filter(|w| !STOP_WORDS.contains(&w.as_str())).collect();
    let chosen: Vec<&str> = if meaningful.is_empty() { words.iter().collect::<Vec<_>>() } else { meaningful }
        .into_iter()
        .take(SLUG_WORDS)
        .map(String::as_str)
        .collect();
    chosen.join("-")
}

fn valid_ref_part(s: &str) -> bool {
    !s.is_empty()
        && !s.starts_with(['-', '.', '/'])
        && !s.ends_with(['/', '.'])
        && !s.contains("..")
        && !s.contains("//")
        && !s.ends_with(".lock")
        && s.chars().all(|c| !c.is_control() && !" ~^:?*[\\".contains(c))
}

impl WorkflowWorktree {
    /// The folder, branch and base for ticket `key` of the repository `repo`: `path`'s last part
    /// names the folder (inside the managed worktrees folder), `branch` the branch.
    pub fn names(
        &self,
        repo: &str,
        key: &str,
        issue_type: Option<&str>,
        summary: &str,
    ) -> IdeResult<TicketWorktreeNames> {
        let kind = branch_type(issue_type);
        let mut slug = slug(summary);
        if slug.is_empty() {
            slug = "work".into();
        }
        let render =
            |t: &str| t.replace("{repo}", repo).replace("{key}", key).replace("{type}", kind).replace("{slug}", &slug);
        let path = render(&self.path);
        let folder = path.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().unwrap_or("").to_owned();
        if folder.is_empty() || folder == "." || folder == ".." || !valid_ref_part(&folder) {
            return Err(IdeError::invalid(format!("{FILE}: worktree.path \"{}\" gives no folder name", self.path)));
        }
        let branch = render(&self.branch);
        if !valid_ref_part(&branch) {
            return Err(IdeError::invalid(format!("{FILE}: \"{branch}\" is not a valid branch name")));
        }
        Ok(TicketWorktreeNames { folder, branch, base: self.base.trim().to_owned() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FULL: &str = r#"
version = 1

[jira]
base_url = "https://jira.example.org"
project = "CRT"
transitions = { start = "In Progress", review = "Review", merged = "Testing" }

[azure_devops]
org = "Org"
project = "Proj"
repo = "Repo"

[worktree]
auto = true
path = "../{repo}.worktrees/{key}"
branch = "{type}/{key}-{slug}"
base = "origin/main"

[[stage]]
id = "ticket"
label = "Ticket"
skill = "start-task"

[[stage]]
id = "build"
label = "Build"
skill = "pre-review"
checks = ["build", "unit", "api", "lint"]

[review]
stages = ["intro", "worktree", "prereview", "comments", "send"]
group = "PR Reviews"

[[layers]]
name = "Domain"
paths = ["**/*.Domain/**"]

[[layers]]
name = "Tests"
paths = ["**/*.Tests/**", "**/*Tests/**"]
"#;

    #[test]
    fn reads_the_whole_file() {
        let w = Workflow::parse(FULL).unwrap();
        assert_eq!(w.jira.as_ref().unwrap().transitions["merged"], "Testing");
        assert_eq!(w.azure_devops.as_ref().unwrap().repo, "Repo");
        assert_eq!(w.stages.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["ticket", "build"]);
        assert_eq!(w.stages[1].checks, ["build", "unit", "api", "lint"]);
        let review = w.review.as_ref().unwrap();
        assert_eq!(review.stages.len(), 5);
        assert_eq!(review.group.as_deref(), Some("PR Reviews"));
        assert_eq!(w.layers.iter().map(|l| l.name.as_str()).collect::<Vec<_>>(), ["Domain", "Tests"]);
        assert_eq!(w.layers[1].paths, ["**/*.Tests/**", "**/*Tests/**"]);
        let json = serde_json::to_value(Workflow::parse(FULL).unwrap()).unwrap();
        assert_eq!(json["azureDevops"]["org"], "Org", "the UI reads camelCase");
        assert_eq!(json["jira"]["baseUrl"], "https://jira.example.org");
    }

    #[test]
    fn a_minimal_file_takes_the_defaults() {
        let w = Workflow::parse("version = 1\n").unwrap();
        assert_eq!(w.worktree, WorkflowWorktree::default());
        assert_eq!(w.worktree.path, "../{repo}.worktrees/{key}");
        assert!(w.stages.is_empty() && w.jira.is_none() && w.layers.is_empty());
    }

    #[test]
    fn rejects_invalid_files() {
        for (text, why) in [
            ("", "version"),
            ("version = 2\n", "not supported"),
            ("version = 1\n[[stage]]\nid = \"a\"\nlabel = \"A\"\n[[stage]]\nid = \"a\"\nlabel = \"B\"\n", "twice"),
            ("version = 1\n[[stage]]\nid = \"a b\"\nlabel = \"A\"\n", "one word"),
            ("version = 1\n[[stage]]\nid = \"a\"\nlabel = \" \"\n", "no label"),
            ("version = 1\n[jira]\nbase_url = \"jira.example.org\"\nproject = \"X\"\n", "http"),
            ("version = 1\nstages = []\n", "unknown field"),
            ("version = 1\n[worktree]\npath = \"\"\n", "must not be empty"),
            ("version = = 1", "workflow.toml"),
            ("version = 1\nlayers = [{ name = \" \", paths = [\"a/**\"] }]\n", "no name"),
            ("version = 1\nlayers = [{ name = \"A\", paths = [] }]\n", "no paths"),
            ("version = 1\nlayers = [{ name = \"A\", paths = [\"a\"] }, { name = \"a\", paths = [\"b\"] }]\n", "twice"),
            ("version = 1\nlayers = [{ name = \"A\", glob = [\"a\"] }]\n", "unknown field"),
        ] {
            let e = Workflow::parse(text).unwrap_err();
            assert!(e.message.contains(why), "{text:?}: {}", e.message);
        }
    }

    #[test]
    fn the_sample_file_is_valid() {
        let w = Workflow::parse(include_str!("../tests/fixtures/workflow.toml")).unwrap();
        let ids: Vec<&str> = w.stages.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["ticket", "plan", "build", "prereview", "pr", "review"]);
        assert_eq!(w.jira.unwrap().transitions["start"], "In Progress");
        assert_eq!(w.worktree, WorkflowWorktree::default());
    }

    #[test]
    fn names_a_tickets_worktree_and_branch() {
        let names = WorkflowWorktree::default()
            .names(
                "Repo",
                "CRT-719",
                Some("Story"),
                "Store the certification round in its own table instead of a scope column",
            )
            .unwrap();
        assert_eq!(names.folder, "CRT-719");
        assert_eq!(names.branch, "feature/CRT-719-store-certification-round-table");
        assert_eq!(names.base, "origin/main");
        let bug = WorkflowWorktree::default().names("Repo", "CRT-2", Some("Bug"), "  ").unwrap();
        assert_eq!(bug.branch, "fix/CRT-2-work");
        let custom = WorkflowWorktree { path: "../{repo}-{key}".into(), ..Default::default() };
        assert_eq!(custom.names("Repo", "CRT-3", None, "x").unwrap().folder, "Repo-CRT-3");
        let bad = WorkflowWorktree { branch: "{type} {key}".into(), ..Default::default() };
        assert!(bad.names("Repo", "CRT-4", None, "x").is_err());
        assert_eq!(branch_type(Some("Documentation")), "docs");
        assert_eq!(slug("Add pagination to the scope list"), "add-pagination-scope-list");
    }

    #[test]
    fn loads_from_the_project_root() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(Workflow::load(dir.path()).unwrap(), None);
        std::fs::create_dir_all(dir.path().join(".openidea")).unwrap();
        std::fs::write(dir.path().join(FILE), FULL).unwrap();
        assert_eq!(Workflow::load(dir.path()).unwrap().unwrap().stages.len(), 2);
        std::fs::write(dir.path().join(FILE), "version = 3\n").unwrap();
        assert!(Workflow::load(dir.path()).is_err());
    }
}
