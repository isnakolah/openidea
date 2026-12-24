//! Jira Server / Data Center issues (`ide-jira`, REST API v2 with a personal access token).
//!
//! The site is the one a command names, else the project's `.openidea/workflow.toml`
//! (`[jira] base_url`), else the one a token is saved for. Reads run for the UI and for the
//! agent's read-only `jira_read_issue` tool; `jira_transition` and `jira_update_fields` write
//! and are called only from a button the user clicks, never from an agent tool. The factory's Lead
//! moves a ticket only on the user's own message (`crate::factory::on_word`).

use super::blocking;
use crate::Host;
use ide_command::command;
use ide_core::{CancellationToken, IdeError, IdeResult, RequestId};
use ide_jira::auth::{self, DEFAULT_KEYCHAIN_ITEM};
use ide_jira::ticket::{self, TicketDirs};
use ide_jira::{
    Auth, JiraActivity, JiraAuthStatus, JiraClient, JiraComment, JiraConversion, JiraFieldsUpdate, JiraIssue,
    JiraSearchResult, JiraSite, JiraTicketFile, JiraTransition, JiraTransitionOutcome, JiraUser, JiraWikiTarget, api,
    wiki,
};
use ide_workspace::workflow::Workflow;
use std::sync::Arc;

/// Where a site came from, for the settings page.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SiteSource {
    Given,
    Workflow,
    Saved,
}

impl SiteSource {
    fn as_str(self) -> &'static str {
        match self {
            Self::Given => "given",
            Self::Workflow => "workflow",
            Self::Saved => "saved",
        }
    }
}

fn auth(host: &Host) -> Auth {
    let pats = host.jira_pats.clone();
    Auth::new(Arc::new(move |key| pats.get(key)))
}

/// The site `base_url` names, else the window's workflow's, else the one a token is saved for.
pub(crate) async fn site_for(
    host: &Host,
    window: Option<&str>,
    base_url: Option<String>,
) -> IdeResult<Option<(JiraSite, SiteSource)>> {
    if let Some(url) = base_url.as_deref().map(str::trim).filter(|u| !u.is_empty()) {
        return Ok(Some((JiraSite::parse(url)?, SiteSource::Given)));
    }
    if let Some(project) = window.and_then(|w| host.project(w).ok()) {
        let root = project.root.clone();
        let workflow = blocking(move || Ok(Workflow::load(&root).ok().flatten())).await?;
        if let Some(jira) = workflow.and_then(|w| w.jira) {
            return Ok(Some((JiraSite::parse(&jira.base_url)?, SiteSource::Workflow)));
        }
    }
    let pats = host.jira_pats.clone();
    let saved = blocking(move || Ok(pats.keys())).await?;
    Ok(saved.first().and_then(|k| JiraSite::from_pat_key(k).ok()).map(|s| (s, SiteSource::Saved)))
}

/// A client for the site [`site_for`] finds; fails when there is none.
pub(crate) async fn client_for(host: &Host, window: Option<&str>, base_url: Option<String>) -> IdeResult<JiraClient> {
    let (site, _) = site_for(host, window, base_url).await?.ok_or_else(|| {
        IdeError::unavailable(
            "No Jira site is set: add [jira] base_url to .openidea/workflow.toml or set a token in Settings › Version Control › Jira",
        )
    })?;
    Ok(JiraClient::new(site, auth(host)))
}

/// One issue: its fields, its description as Markdown with the acceptance criteria and open
/// questions picked out, and the transitions its workflow allows now.
#[command(trust = outside_restricted)]
pub async fn jira_issue(host: &Host, window: &str, base_url: Option<String>, key: String) -> IdeResult<JiraIssue> {
    let client = client_for(host, Some(window), base_url).await?;
    api::issue(&client, &key, &CancellationToken::new()).await
}

/// The issue's latest events (when it was created, status moves, priority, assignee, fix version,
/// sprint, description and criteria edits, attachments, links, comments), newest first, at most
/// `limit` (5 when left out, never more than 200). Read-only.
#[command(trust = outside_restricted)]
pub async fn jira_activity(
    host: &Host,
    window: &str,
    base_url: Option<String>,
    key: String,
    limit: Option<u32>,
) -> IdeResult<Vec<JiraActivity>> {
    let client = client_for(host, Some(window), base_url).await?;
    api::activity(&client, &key, limit.unwrap_or(5) as usize, &CancellationToken::new()).await
}

/// One page of the issues a JQL query finds.
#[command(trust = outside_restricted)]
pub async fn jira_search(
    host: &Host,
    window: &str,
    base_url: Option<String>,
    request: RequestId,
    jql: String,
    start_at: Option<u32>,
    max_results: Option<u32>,
) -> IdeResult<JiraSearchResult> {
    let client = client_for(host, Some(window), base_url).await?;
    let cancel = host.begin_request(request);
    let result = api::search(&client, &jql, start_at.unwrap_or(0), max_results.unwrap_or(50), &cancel).await;
    host.end_request(request);
    result
}

/// An issue with its whole conversation, linked issues, sub-tasks, attachments and web pages
/// (Confluence and others). Changes nothing in Jira. When Jira can't be read, what was read last
/// comes back with `offline` set.
#[command(trust = outside_restricted)]
pub async fn jira_dossier(
    host: &Host,
    window: &str,
    base_url: Option<String>,
    key: String,
) -> IdeResult<ide_jira::JiraDossier> {
    let key = ide_jira::normalize_issue_key(&key)?;
    let dirs = ticket_dirs(host);
    let read = match client_for(host, Some(window), base_url).await {
        Ok(client) => api::dossier(&client, &key, &CancellationToken::new()).await,
        Err(e) => Err(e),
    };
    match read {
        Ok(dossier) => {
            blocking(move || {
                // The copy is for later: without it this read still counts.
                if let Err(e) = ticket::store_dossier(&dirs, &dossier) {
                    tracing::warn!("keeping {key} for later: {}", e.message);
                }
                Ok(dossier)
            })
            .await
        }
        Err(e) => {
            let message = e.message.clone();
            blocking(move || ticket::cached_dossier(&dirs, &key, message)).await?.ok_or(e)
        }
    }
}

/// Follows the issue (its watchers in Jira) or stops following it. Writes to Jira: only from a
/// button the user clicked.
#[command(trust = outside_restricted)]
pub async fn jira_watch(
    host: &Host,
    window: &str,
    base_url: Option<String>,
    key: String,
    watch: bool,
) -> IdeResult<()> {
    let client = client_for(host, Some(window), base_url).await?;
    api::watch(&client, &key, watch, &CancellationToken::new()).await
}

/// Adds a comment written in Markdown, converted to wiki markup, and answers it as Jira keeps it.
/// Writes to Jira: only from a button the user clicked.
#[command(trust = outside_restricted)]
pub async fn jira_add_comment(
    host: &Host,
    window: &str,
    base_url: Option<String>,
    key: String,
    markdown: String,
) -> IdeResult<JiraComment> {
    let client = client_for(host, Some(window), base_url).await?;
    let wiki = wiki::markdown_to_wiki(&markdown).text;
    ide_jira::comment::post(&client, &key, &wiki, &CancellationToken::new()).await
}

/// Deletes a comment of the user's own. Writes to Jira: only from a button the user clicked.
#[command(trust = outside_restricted)]
pub async fn jira_delete_comment(
    host: &Host,
    window: &str,
    base_url: Option<String>,
    key: String,
    id: String,
) -> IdeResult<()> {
    let client = client_for(host, Some(window), base_url).await?;
    ide_jira::comment::delete(&client, &key, &id, &CancellationToken::new()).await
}

#[command(trust = outside_restricted)]
pub async fn jira_transitions(
    host: &Host,
    window: &str,
    base_url: Option<String>,
    key: String,
) -> IdeResult<Vec<JiraTransition>> {
    let client = client_for(host, Some(window), base_url).await?;
    api::issue_transitions(&client, &key, &CancellationToken::new()).await
}

/// Moves the issue to `target` (a transition id or name, or a status name). Writes to Jira:
/// only from a button the user clicked. The project's board shows the ticket's new status at once.
#[command(trust = outside_restricted)]
pub async fn jira_transition(
    host: &Arc<Host>,
    window: &str,
    base_url: Option<String>,
    key: String,
    target: String,
) -> IdeResult<JiraTransitionOutcome> {
    let own = base_url.is_none();
    let client = client_for(host, Some(window), base_url).await?;
    let outcome = api::transition(&client, &key, &target, &CancellationToken::new()).await?;
    if own && outcome.moved {
        crate::factory::mirror::moved(host, window, &key, &outcome).await;
    }
    Ok(outcome)
}

/// Changes the issue's summary, description (wiki markup) or labels. Writes to Jira: only from
/// a button the user clicked, after showing the change.
#[command(trust = outside_restricted)]
pub async fn jira_update_fields(
    host: &Host,
    window: &str,
    base_url: Option<String>,
    key: String,
    fields: JiraFieldsUpdate,
) -> IdeResult<()> {
    let client = client_for(host, Some(window), base_url).await?;
    api::update_fields(&client, &key, &fields, &CancellationToken::new()).await
}

/// Which site the window's Jira commands use and whether a token is saved for it.
#[command(trust = outside_restricted)]
pub async fn jira_auth_status(host: &Host, window: &str, base_url: Option<String>) -> IdeResult<JiraAuthStatus> {
    let found = site_for(host, Some(window), base_url).await?;
    let pat_saved = match &found {
        Some((site, _)) => auth(host).saved_pat(site).await.is_some(),
        None => false,
    };
    Ok(JiraAuthStatus {
        base_url: found.as_ref().map(|(s, _)| s.base_url()),
        base_url_source: found.map(|(_, src)| src.as_str().to_owned()),
        pat_saved,
        env_pat: auth::env_pat().is_some(),
        keychain_item: DEFAULT_KEYCHAIN_ITEM.to_owned(),
    })
}

/// Checks `pat` against the site (who it signs in as), then saves it in the OS credential store.
async fn check_and_save(host: &Host, base_url: &str, pat: String) -> IdeResult<JiraUser> {
    let pat = pat.trim().to_owned();
    if pat.is_empty() {
        return Err(IdeError::invalid("Enter a personal access token"));
    }
    let site = JiraSite::parse(base_url)?;
    let client = JiraClient::new(site.clone(), Auth::only_pat(pat.clone()));
    let me = api::myself(&client, &CancellationToken::new()).await?;
    let pats = host.jira_pats.clone();
    let key = site.pat_key();
    blocking(move || pats.set(&key, &pat)).await?;
    Ok(me)
}

#[command(trust = outside_restricted)]
pub async fn jira_set_pat(host: &Host, base_url: String, pat: String) -> IdeResult<JiraUser> {
    check_and_save(host, &base_url, pat).await
}

#[command(trust = outside_restricted)]
pub async fn jira_clear_pat(host: &Host, base_url: String) -> IdeResult<()> {
    let key = JiraSite::parse(&base_url)?.pat_key();
    let pats = host.jira_pats.clone();
    blocking(move || {
        pats.delete(&key);
        Ok(())
    })
    .await
}

/// Copies the token kept in keychain item `item` (by default `openidea-jira-pat`) into the IDE's own
/// store for the site, once; afterwards only the IDE's copy is read. The token is checked first.
#[command(trust = outside_restricted)]
pub async fn jira_import_keychain_pat(host: &Host, base_url: String, item: Option<String>) -> IdeResult<JiraUser> {
    let item = item.filter(|i| !i.trim().is_empty()).unwrap_or_else(|| DEFAULT_KEYCHAIN_ITEM.to_owned());
    let pat = blocking(move || auth::read_keychain_item(&item)).await?;
    check_and_save(host, &base_url, pat).await
}

/// Converts between Jira wiki markup and Markdown; `lossy` names what did not convert cleanly.
#[command(trust = always)]
pub fn jira_convert(text: String, to: JiraWikiTarget) -> IdeResult<JiraConversion> {
    Ok(match to {
        JiraWikiTarget::Markdown => wiki::wiki_to_markdown(&text),
        JiraWikiTarget::Wiki => wiki::markdown_to_wiki(&text),
    })
}

/// The folders of the ticket tab's local copies, in the IDE's local data.
pub(crate) fn ticket_dirs(host: &Host) -> TicketDirs {
    TicketDirs::under(&host.local_data_dir)
}

/// Reads the issue and writes it as Markdown to the IDE's data (`tickets/<KEY>.md`, outside every
/// project) for the ticket tab, keeping local edits not sent to Jira yet. When Jira can't be
/// reached, the copy read last comes back with `offline` set.
#[command(trust = outside_restricted)]
pub async fn jira_ticket_file(
    host: &Host,
    window: &str,
    base_url: Option<String>,
    key: String,
) -> IdeResult<JiraTicketFile> {
    let key = ide_jira::normalize_issue_key(&key)?;
    let dirs = ticket_dirs(host);
    let read = match client_for(host, Some(window), base_url).await {
        Ok(client) => api::issue(&client, &key, &CancellationToken::new()).await,
        Err(e) => Err(e),
    };
    match read {
        Ok(issue) => blocking(move || ticket::store_issue(&dirs, issue)).await,
        Err(e) => {
            let message = e.message.clone();
            blocking(move || ticket::cached(&dirs, &key, message)).await?.ok_or(e)
        }
    }
}

/// Writes the ticket file's `text` (Undo, Discard local edits) and, once "Update in Jira" sent
/// it, `base`: the Markdown Jira has now. Returns the file's path. Changes nothing in Jira.
#[command(trust = outside_restricted)]
pub async fn jira_ticket_write(host: &Host, key: String, text: String, base: Option<String>) -> IdeResult<String> {
    let dirs = ticket_dirs(host);
    blocking(move || ticket::write_ticket(&dirs, &key, &text, base.as_deref())).await
}

ide_command::domain!(
    jira:
    jira_activity,
    jira_add_comment,
    jira_auth_status,
    jira_clear_pat,
    jira_convert,
    jira_delete_comment,
    jira_dossier,
    jira_import_keychain_pat,
    jira_issue,
    jira_search,
    jira_set_pat,
    jira_ticket_file,
    jira_ticket_write,
    jira_transition,
    jira_transitions,
    jira_update_fields,
    jira_watch,
);

#[cfg(test)]
mod tests {
    use crate::catalogue::TrustClass;
    use crate::rpc::Dispatcher;

    #[test]
    fn registers_jira_commands_on_the_remote_rpc_dispatcher() {
        let dispatcher = Dispatcher::standard();
        for name in [
            "jira_activity",
            "jira_add_comment",
            "jira_auth_status",
            "jira_delete_comment",
            "jira_dossier",
            "jira_clear_pat",
            "jira_import_keychain_pat",
            "jira_issue",
            "jira_search",
            "jira_set_pat",
            "jira_ticket_file",
            "jira_ticket_write",
            "jira_transition",
            "jira_transitions",
            "jira_update_fields",
            "jira_watch",
        ] {
            assert_eq!(dispatcher.trust(name), Some(TrustClass::OutsideRestricted), "{name}");
        }
        assert_eq!(dispatcher.trust("jira_convert"), Some(TrustClass::Always));
    }
}
