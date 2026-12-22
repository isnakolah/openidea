//! The ticket tab's local copy of an issue, kept in the IDE's data (never in a project):
//! `<tickets>/<KEY>.md` is the issue as Markdown (`# summary`, then the description), the file
//! the comments layer anchors on and the agent edits; `<bases>/<KEY>.md` is that Markdown as
//! Jira last had it, so local edits show until "Update in Jira" sends them, and
//! `<bases>/<KEY>.json` keeps the issue for the tab when Jira can't be reached;
//! `<bases>/<KEY>.dossier.json` keeps the same with its conversation for the board's ticket page.

use crate::dossier::JiraDossier;
use crate::model::JiraIssue;
use crate::remote::normalize_issue_key;
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::{Path, PathBuf};

/// The ticket tab's copy of an issue (`jira_ticket_file`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraTicketFile {
    /// The Markdown file's absolute path.
    pub path: String,
    /// The file's text now, local edits included.
    pub text: String,
    /// The Markdown as Jira has it (last read, or last sent from the IDE).
    pub base: String,
    pub issue: JiraIssue,
    /// Why Jira could not be read; the issue is the one read last.
    pub offline: Option<String>,
    /// Jira changed the issue while local edits waited: the file kept the edits.
    pub jira_changed: bool,
}

/// Where the ticket files go: the working files and Jira's copies, in two folders so a tool
/// that may edit the first never reaches the second.
#[derive(Clone, Debug)]
pub struct TicketDirs {
    pub tickets: PathBuf,
    pub bases: PathBuf,
}

impl TicketDirs {
    pub fn under(data_dir: &Path) -> Self {
        Self { tickets: data_dir.join("tickets"), bases: data_dir.join("tickets-jira") }
    }

    fn file(&self, key: &str) -> IdeResult<PathBuf> {
        Ok(self.tickets.join(format!("{}.md", normalize_issue_key(key)?)))
    }

    fn base(&self, key: &str) -> IdeResult<PathBuf> {
        Ok(self.bases.join(format!("{}.md", normalize_issue_key(key)?)))
    }

    fn issue(&self, key: &str) -> IdeResult<PathBuf> {
        Ok(self.bases.join(format!("{}.json", normalize_issue_key(key)?)))
    }

    fn dossier(&self, key: &str) -> IdeResult<PathBuf> {
        Ok(self.bases.join(format!("{}.dossier.json", normalize_issue_key(key)?)))
    }
}

/// The issue as the ticket file holds it: its summary as the title, then the description.
pub fn ticket_markdown(issue: &JiraIssue) -> String {
    let summary = issue.summary.trim();
    let body = issue.description.as_deref().unwrap_or("").trim();
    if body.is_empty() { format!("# {summary}\n") } else { format!("# {summary}\n\n{body}\n") }
}

/// The title and the body of a ticket file: the first `# ` heading, and the text after it.
pub fn split_ticket_markdown(text: &str) -> (Option<String>, String) {
    let trimmed = text.trim_start_matches('\u{feff}').trim_start();
    let (first, rest) = trimmed.split_once('\n').unwrap_or((trimmed, ""));
    match first.strip_prefix("# ") {
        Some(title) => (Some(title.trim().to_owned()), rest.trim().to_owned()),
        None => (None, trimmed.trim().to_owned()),
    }
}

fn read(path: &Path) -> IdeResult<Option<String>> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

fn write(path: &Path, text: &str) -> IdeResult<()> {
    let dir = path.parent().ok_or_else(|| IdeError::invalid("no folder"))?;
    std::fs::create_dir_all(dir)?;
    let tmp = dir.join(format!(".{}.tmp", path.file_name().and_then(|n| n.to_str()).unwrap_or("ticket")));
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, path)?;
    Ok(())
}

/// Stores a freshly read issue: Jira's copy is replaced, and so is the working file unless it
/// holds local edits (it differs from Jira's previous copy), which it keeps.
pub fn store_issue(dirs: &TicketDirs, issue: JiraIssue) -> IdeResult<JiraTicketFile> {
    let (file, base_path, issue_path) = (dirs.file(&issue.key)?, dirs.base(&issue.key)?, dirs.issue(&issue.key)?);
    let fresh = ticket_markdown(&issue);
    let old_base = read(&base_path)?;
    let current = read(&file)?;
    let edited = matches!((&current, &old_base), (Some(c), Some(b)) if c != b)
        || (current.is_some() && old_base.is_none() && current.as_deref() != Some(fresh.as_str()));
    let json = serde_json::to_string(&issue).map_err(|e| IdeError::internal(e.to_string()))?;
    write(&issue_path, &json)?;
    if edited {
        // Keep the base the edits were made against, so the diff shows only the edits.
        let base = old_base.unwrap_or_else(|| fresh.clone());
        if !base_path.exists() {
            write(&base_path, &base)?;
        }
        let jira_changed = base != fresh;
        return Ok(JiraTicketFile {
            path: file.to_string_lossy().into_owned(),
            text: current.unwrap_or_default(),
            base,
            issue,
            offline: None,
            jira_changed,
        });
    }
    write(&base_path, &fresh)?;
    write(&file, &fresh)?;
    Ok(JiraTicketFile {
        path: file.to_string_lossy().into_owned(),
        text: fresh.clone(),
        base: fresh,
        issue,
        offline: None,
        jira_changed: false,
    })
}

/// The copy read last, for when Jira can't be reached; none before the first read.
pub fn cached(dirs: &TicketDirs, key: &str, offline: String) -> IdeResult<Option<JiraTicketFile>> {
    let Some(json) = read(&dirs.issue(key)?)? else { return Ok(None) };
    let issue: JiraIssue = serde_json::from_str(&json).map_err(|e| IdeError::internal(e.to_string()))?;
    let base = read(&dirs.base(key)?)?.unwrap_or_else(|| ticket_markdown(&issue));
    let file = dirs.file(key)?;
    let text = read(&file)?.unwrap_or_else(|| base.clone());
    Ok(Some(JiraTicketFile {
        path: file.to_string_lossy().into_owned(),
        text,
        base,
        issue,
        offline: Some(offline),
        jira_changed: false,
    }))
}

/// Keeps a dossier as it was read, for when Jira can't be reached.
pub fn store_dossier(dirs: &TicketDirs, dossier: &JiraDossier) -> IdeResult<()> {
    let json = serde_json::to_string(dossier).map_err(|e| IdeError::internal(e.to_string()))?;
    write(&dirs.dossier(&dossier.issue.key)?, &json)
}

/// The dossier read last, saying why it is not today's; none before the first read, or when an
/// earlier version of the IDE kept it in another form.
pub fn cached_dossier(dirs: &TicketDirs, key: &str, offline: String) -> IdeResult<Option<JiraDossier>> {
    let Some(json) = read(&dirs.dossier(key)?)? else { return Ok(None) };
    let kept: Option<JiraDossier> = serde_json::from_str(&json).ok();
    Ok(kept.map(|d| JiraDossier { offline: Some(offline), ..d }))
}

/// Writes the working file (Undo, Discard) and, after "Update in Jira" sent it, Jira's copy.
pub fn write_ticket(dirs: &TicketDirs, key: &str, text: &str, base: Option<&str>) -> IdeResult<String> {
    let file = dirs.file(key)?;
    write(&file, text)?;
    if let Some(base) = base {
        write(&dirs.base(key)?, base)?;
    }
    Ok(file.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn issue(summary: &str, description: &str) -> JiraIssue {
        JiraIssue {
            key: "CRT-7".into(),
            id: "1".into(),
            url: "https://jira.example.org/browse/CRT-7".into(),
            summary: summary.into(),
            issue_type: None,
            status: None,
            priority: None,
            components: vec![],
            labels: vec![],
            assignee: None,
            reporter: None,
            parent: None,
            epic: None,
            description: Some(description.into()),
            description_wiki: None,
            description_lossy: vec![],
            what_and_why: None,
            acceptance: vec![],
            questions: vec![],
            sections: vec![],
            transitions: vec![],
            sprint: None,
            created: None,
            updated: None,
        }
    }

    #[test]
    fn writes_the_issue_as_markdown_and_keeps_local_edits_on_the_next_read() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = TicketDirs::under(tmp.path());
        let first = store_issue(&dirs, issue("Store rounds", "## What and why\nText")).unwrap();
        assert_eq!(first.text, "# Store rounds\n\n## What and why\nText\n");
        assert_eq!(first.text, first.base);
        assert!(first.path.ends_with("tickets/CRT-7.md"));

        write_ticket(&dirs, "CRT-7", "# Store rounds\n\nEdited\n", None).unwrap();
        let again = store_issue(&dirs, issue("Store rounds", "## What and why\nText")).unwrap();
        assert_eq!(again.text, "# Store rounds\n\nEdited\n");
        assert_eq!(again.base, first.base);
        assert!(!again.jira_changed);

        let changed = store_issue(&dirs, issue("Store rounds", "New in Jira")).unwrap();
        assert!(changed.jira_changed);
        assert_eq!(changed.text, "# Store rounds\n\nEdited\n");

        // Sent: Jira's copy is the text now, so the next read replaces the file again.
        write_ticket(&dirs, "CRT-7", "# Store rounds\n\nEdited\n", Some("# Store rounds\n\nEdited\n")).unwrap();
        let after = store_issue(&dirs, issue("Store rounds", "Edited")).unwrap();
        assert_eq!(after.text, after.base);
    }

    #[test]
    fn falls_back_to_the_copy_read_last() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = TicketDirs::under(tmp.path());
        assert!(cached(&dirs, "CRT-7", "offline".into()).unwrap().is_none());
        store_issue(&dirs, issue("A", "B")).unwrap();
        let copy = cached(&dirs, "crt-7", "offline".into()).unwrap().unwrap();
        assert_eq!(copy.offline.as_deref(), Some("offline"));
        assert_eq!(copy.issue.summary, "A");
    }

    #[test]
    fn keeps_the_dossier_read_last() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = TicketDirs::under(tmp.path());
        assert!(cached_dossier(&dirs, "CRT-7", "down".into()).unwrap().is_none());
        let read = JiraDossier {
            issue: issue("A", "B"),
            comments: vec![],
            links: vec![],
            web_links: vec![],
            attachments: vec![],
            me: Some("dan".into()),
            read_ms: 5,
            offline: None,
        };
        store_dossier(&dirs, &read).unwrap();
        let kept = cached_dossier(&dirs, "crt-7", "down".into()).unwrap().unwrap();
        assert_eq!(kept, JiraDossier { offline: Some("down".into()), ..read });
        // The ticket tab's own copy is another file.
        assert!(cached(&dirs, "CRT-7", "down".into()).unwrap().is_none());
        std::fs::write(dirs.dossier("CRT-7").unwrap(), "{}").unwrap();
        assert!(cached_dossier(&dirs, "CRT-7", "down".into()).unwrap().is_none());
    }

    #[test]
    fn rejects_paths_that_are_not_issue_keys() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = TicketDirs::under(tmp.path());
        assert!(write_ticket(&dirs, "../x", "", None).is_err());
    }

    #[test]
    fn splits_the_title_from_the_body() {
        assert_eq!(split_ticket_markdown("# T\n\nBody\n"), (Some("T".into()), "Body".into()));
        assert_eq!(split_ticket_markdown("Body"), (None, "Body".into()));
    }
}
