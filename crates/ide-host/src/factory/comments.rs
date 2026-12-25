//! Reads the comments of a task's Jira ticket and pull request, and carries out there what the
//! person does with them ([`ide_factory::engine::comments`]). Writes run only from the person's
//! click: [`carry_out`] takes the actions of their window, never an agent's.

use super::{erase, review};
use crate::Host;
use ide_azure_devops::{AdoClient, AdoCommentKind, AdoNewThread, AdoRepoRef, AdoThread, AdoThreadStatus};
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::engine::comments::{self, Found, Place, Sent, jira_id, thread_id, time_ms};
use ide_factory::{
    Actor, Factory, FactoryAction, FactoryReceipt, FactoryRequest, State, TaskCommentReply, TaskCommentSource,
    TaskCommentsRead, TaskState, TaskThreadStatus, policy,
};
use ide_jira::{JiraClient, JiraComment, wiki};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The services of one factory, signed in once for several tasks. Jira is home's; a pull request is
/// in the repository of its task.
struct Services<'a> {
    host: &'a Arc<Host>,
    /// Home's main checkout.
    root: &'a Path,
    cancel: &'a CancellationToken,
    jira: Option<IdeResult<(JiraClient, Option<String>)>>,
    /// The main checkout the pull request of the task at hand is in ([`Services::turn_to`]).
    there: IdeResult<PathBuf>,
    ado: HashMap<PathBuf, IdeResult<(AdoClient, AdoRepoRef)>>,
}

impl<'a> Services<'a> {
    fn new(host: &'a Arc<Host>, root: &'a Path, cancel: &'a CancellationToken) -> Self {
        Self { host, root, cancel, jira: None, there: Ok(root.to_path_buf()), ado: HashMap::new() }
    }

    /// From now on it is about `task`. A repository that can't be reached only fails what needs it.
    async fn turn_to(&mut self, factory: &Factory, task: u32) -> IdeResult<()> {
        let home = self.root.to_path_buf();
        self.there = factory.read(move |s| place_of(s, &home, task)).await?;
        Ok(())
    }

    /// The site's client, and who is signed in there.
    async fn jira(&mut self) -> IdeResult<(JiraClient, Option<String>)> {
        if self.jira.is_none() {
            let found = match review::jira(self.host, self.root).await {
                Ok((client, _)) => match ide_jira::api::myself(&client, self.cancel).await {
                    Ok(me) => Ok((client, me.name)),
                    Err(e) => Err(e),
                },
                Err(e) => Err(e),
            };
            self.jira = Some(found);
        }
        self.jira.clone().unwrap_or_else(|| Err(IdeError::internal("no Jira client")))
    }

    async fn ado(&mut self) -> IdeResult<(AdoClient, AdoRepoRef)> {
        let there = self.there.clone()?;
        if let Some(known) = self.ado.get(&there) {
            return known.clone();
        }
        let (host, root) = (self.host.clone(), there.clone());
        let found = super::blocking(move || review::ado(&host, &root)).await;
        self.ado.insert(there, found.clone());
        found
    }

    async fn read_jira(&mut self, key: &str) -> IdeResult<Vec<Found>> {
        let (client, me) = self.jira().await?;
        let all = ide_jira::api::comments(&client, key, self.cancel).await?;
        Ok(all.into_iter().map(|k| of_jira(k, me.as_deref())).collect())
    }

    async fn read_threads(&mut self, pull_request: u32) -> IdeResult<Vec<Found>> {
        let (client, repo) = self.ado().await?;
        let me = ide_azure_devops::api::connection(&client, &repo, self.cancel).await?.me.id;
        let threads = ide_azure_devops::api::pr_threads(&client, &repo, pull_request, None, self.cancel).await?;
        Ok(threads.into_iter().filter_map(|t| of_thread(t, pull_request, &me)).collect())
    }

    /// Reads one task's comments and records them. What can't be read is told, and the rest stays.
    async fn read(&mut self, factory: &Factory, task: u32) -> IdeResult<TaskCommentsRead> {
        let (key, pull_request) = factory
            .read(|s| s.tasks.get(&task).map(|t| (comments::ticket_of(t), comments::pull_request_of(t))))
            .await?
            .ok_or_else(|| IdeError::not_found(format!("There is no task #{task}")))?;
        self.turn_to(factory, task).await?;
        let mut out = TaskCommentsRead { jira: None, pull_request: None };
        if let Some(key) = key {
            match self.read_jira(&key).await {
                Ok(found) => record(factory, task, TaskCommentSource::Jira, found).await?,
                Err(e) => out.jira = Some(e.message),
            }
        }
        if let Some(id) = pull_request {
            match self.read_threads(id).await {
                Ok(found) => record(factory, task, TaskCommentSource::PullRequest, found).await?,
                Err(e) => out.pull_request = Some(e.message),
            }
        }
        Ok(out)
    }
}

fn place_of(state: &State, home: &Path, task: u32) -> IdeResult<PathBuf> {
    let repository = state.tasks.get(&task).and_then(|t| t.card.repository.as_deref());
    review::root_of(state, home, repository)
}

async fn record(factory: &Factory, task: u32, source: TaskCommentSource, found: Vec<Found>) -> IdeResult<()> {
    factory.record(move |c| comments::sync(c, task, source, found)).await
}

fn of_jira(k: JiraComment, me: Option<&str>) -> Found {
    let own = me.is_some() && k.author.as_ref().and_then(|a| a.name.as_deref()) == me;
    Found {
        id: jira_id(&k.id),
        author: k.author.map(|a| a.display_name).unwrap_or_else(|| "Jira".into()),
        at_ms: k.created.as_deref().and_then(time_ms),
        text: k.markdown,
        url: Some(k.url),
        own,
        names_you: me.is_some_and(|me| k.mentions.iter().any(|m| m == me)),
        ..Found::default()
    }
}

/// A thread somebody wrote; what Azure DevOps wrote itself is no comment.
fn of_thread(t: AdoThread, pull_request: u32, me: &str) -> Option<Found> {
    if t.system {
        return None;
    }
    let mut said = t.comments.into_iter().filter(|k| k.kind == AdoCommentKind::Text);
    let first = said.next()?;
    let replies = said.map(|k| TaskCommentReply {
        id: thread_id(pull_request, t.id, k.id),
        own: k.author.id == me,
        author: if k.author.id == me { "You".into() } else { k.author.display_name },
        role: None,
        at_ms: time_ms(&k.published_at),
        text: k.content,
    });
    Some(Found {
        id: thread_id(pull_request, t.id, first.id),
        replies: replies.collect(),
        own: first.author.id == me,
        liked: first.liked_by.iter().any(|p| p.id == me),
        at_ms: time_ms(&first.published_at),
        text: first.content,
        author: first.author.display_name,
        url: Some(t.web_url),
        line: t.anchor.as_ref().and_then(|a| a.right.or(a.left)).map(|r| r.line),
        path: t.anchor.map(|a| a.path),
        thread: Some(status_of(t.status)),
        names_you: false,
    })
}

pub(super) fn status_of(status: AdoThreadStatus) -> TaskThreadStatus {
    match status {
        // A thread nobody gave a status is open.
        AdoThreadStatus::Active | AdoThreadStatus::Unknown => TaskThreadStatus::Active,
        AdoThreadStatus::Pending => TaskThreadStatus::Pending,
        AdoThreadStatus::Fixed => TaskThreadStatus::Resolved,
        AdoThreadStatus::WontFix | AdoThreadStatus::ByDesign => TaskThreadStatus::WontFix,
        AdoThreadStatus::Closed => TaskThreadStatus::Closed,
    }
}

pub(super) fn wire_status(status: TaskThreadStatus) -> AdoThreadStatus {
    match status {
        TaskThreadStatus::Active => AdoThreadStatus::Active,
        TaskThreadStatus::Pending => AdoThreadStatus::Pending,
        TaskThreadStatus::Resolved => AdoThreadStatus::Fixed,
        TaskThreadStatus::WontFix => AdoThreadStatus::WontFix,
        TaskThreadStatus::Closed => AdoThreadStatus::Closed,
    }
}

/// Reads the comments of one task now, for the person who opened it. `root` is home's, whichever
/// repository the task is in.
pub async fn read(
    host: &Arc<Host>,
    root: &Path,
    factory: &Factory,
    task: u32,
    cancel: &CancellationToken,
) -> IdeResult<TaskCommentsRead> {
    Services::new(host, root, cancel).read(factory, task).await
}

/// Reads the comments of every task the team has begun and not finished; `root` is home's.
pub async fn read_all(host: &Arc<Host>, root: &Path, factory: &Factory, cancel: &CancellationToken) -> IdeResult<()> {
    let open: Vec<u32> = factory
        .read(|s| {
            let begun = s.tasks.values().filter(|t| {
                !t.is_mirror() && !t.is_aside() && !matches!(t.card.state, TaskState::Planned | TaskState::Done)
            });
            begun.map(|t| t.card.id).collect()
        })
        .await?;
    let mut services = Services::new(host, root, cancel);
    for task in open {
        let read = services.read(factory, task).await?;
        for why in [read.jira, read.pull_request].into_iter().flatten() {
            tracing::info!("factory: reading the comments of #{task}: {why}");
        }
    }
    Ok(())
}

/// The comment an action does something with outside, and the reply under it.
fn outside(action: &FactoryAction) -> Option<(u32, String, Option<String>)> {
    use FactoryAction as A;
    match action {
        A::CommentPost { task, comment, .. }
        | A::CommentThread { task, comment, .. }
        | A::CommentLike { task, comment, .. } => Some((*task, comment.clone(), None)),
        A::CommentEdit { task, comment, reply, .. } | A::CommentDelete { task, comment, reply } => {
            Some((*task, comment.clone(), reply.clone()))
        }
        _ => None,
    }
}

pub fn goes_outside(action: &FactoryAction) -> bool {
    matches!(action, FactoryAction::CommentPostNow { .. }) || outside(action).is_some()
}

/// Posts what the person wrote at once. The receipt names what is there now. When it did not work,
/// the words stay as a draft with the reason.
async fn post_now(
    services: &mut Services<'_>,
    factory: &Factory,
    task: u32,
    request: FactoryRequest,
) -> IdeResult<FactoryReceipt> {
    let mut receipt = factory.act(Actor::Person, request).await?;
    if receipt.repeated {
        return Ok(receipt);
    }
    let comment = receipt.made.clone().ok_or_else(|| IdeError::internal("a comment without an id"))?;
    let (place, text) = {
        let comment = comment.clone();
        let read = move |s: &ide_factory::State| {
            Ok::<_, IdeError>((comments::place(s, task, &comment, None)?, comments::draft_of(s, task, &comment)?))
        };
        factory.read(read).await??
    };
    let sent = erase(post(services, &place, &text)).await;
    let result = match &sent {
        Ok(sent) => Ok(sent.clone()),
        Err(e) => Err(e.message.clone()),
    };
    factory.record(move |c| comments::posted(c, task, &comment, result)).await?;
    receipt.made = Some(sent?.id);
    Ok(receipt)
}

/// Does what the person asked in Jira or on the pull request, then records it. A post is recorded
/// as begun first, so that it can't go out twice.
pub async fn carry_out(
    host: &Arc<Host>,
    root: &Path,
    factory: &Factory,
    request: FactoryRequest,
) -> IdeResult<FactoryReceipt> {
    let action = request.action.clone();
    if let FactoryAction::CommentPostNow { task, .. } = action {
        let cancel = CancellationToken::new();
        let mut services = Services::new(host, root, &cancel);
        services.turn_to(factory, task).await?;
        return post_now(&mut services, factory, task, request).await;
    }
    let Some((task, comment, reply)) = outside(&action) else { return factory.act(Actor::Person, request).await };
    let place = {
        let (action, comment) = (action.clone(), comment.clone());
        let allowed = move |s: &ide_factory::State| {
            policy::check(s, &Actor::Person, &action)?;
            if matches!(action, FactoryAction::CommentEdit { .. } | FactoryAction::CommentDelete { .. }) {
                comments::may_change(s, task, &comment, reply.as_deref())?;
            }
            comments::place(s, task, &comment, reply.as_deref())
        };
        factory.read(allowed).await??
    };
    let cancel = CancellationToken::new();
    let mut services = Services::new(host, root, &cancel);
    services.turn_to(factory, task).await?;
    if let FactoryAction::CommentPost { resolve, .. } = action {
        let receipt = factory.act(Actor::Person, request).await?;
        if receipt.repeated {
            return Ok(receipt);
        }
        let text = {
            let comment = comment.clone();
            factory.read(move |s| comments::draft_of(s, task, &comment)).await??
        };
        let sent = erase(post(&mut services, &place, &text)).await;
        let mut settled = Ok(());
        let result = match sent {
            Ok(mut sent) => {
                if resolve && let Place::PullRequest { id, thread: Some((thread, _)) } = &place {
                    let done = set_status(&mut services, *id, *thread, TaskThreadStatus::Resolved).await;
                    sent.resolved = done.is_ok();
                    settled = done.map_err(|e| {
                        IdeError::new(e.kind, format!("It is posted, but the thread is still open: {}", e.message))
                    });
                }
                Ok(sent)
            }
            Err(e) => {
                let why = e.message.clone();
                settled = Err(e);
                Err(why)
            }
        };
        factory.record(move |c| comments::posted(c, task, &comment, result)).await?;
        return settled.map(|()| receipt);
    }
    match (&action, &place) {
        (FactoryAction::CommentThread { status, .. }, Place::PullRequest { id, thread: Some((thread, _)) }) => {
            set_status(&mut services, *id, *thread, *status).await?;
        }
        (FactoryAction::CommentLike { liked, .. }, Place::PullRequest { id, thread: Some(at) }) => {
            let (client, repo) = services.ado().await?;
            ide_azure_devops::api::comment_like(&client, &repo, *id, *at, *liked, &cancel).await?;
        }
        (FactoryAction::CommentEdit { text, .. }, Place::PullRequest { id, thread: Some(at) }) => {
            let (client, repo) = services.ado().await?;
            ide_azure_devops::api::comment_edit(&client, &repo, *id, *at, text, &cancel).await?;
        }
        (FactoryAction::CommentDelete { .. }, Place::PullRequest { id, thread: Some(at) }) => {
            let (client, repo) = services.ado().await?;
            ide_azure_devops::api::comment_delete(&client, &repo, *id, *at, &cancel).await?;
        }
        (FactoryAction::CommentEdit { text, .. }, Place::Jira { key, comment: Some(id) }) => {
            let (client, _) = services.jira().await?;
            ide_jira::comment::edit(&client, key, id, &wiki::markdown_to_wiki(text).text, &cancel).await?;
        }
        (FactoryAction::CommentDelete { .. }, Place::Jira { key, comment: Some(id) }) => {
            let (client, _) = services.jira().await?;
            ide_jira::comment::delete(&client, key, id, &cancel).await?;
        }
        // The team's own notes, and what the record refuses.
        _ => {}
    }
    factory.act(Actor::Person, request).await
}

async fn set_status(services: &mut Services<'_>, id: u32, thread: u32, status: TaskThreadStatus) -> IdeResult<()> {
    let (client, repo) = services.ado().await?;
    let status = wire_status(status);
    ide_azure_devops::api::thread_set_status(&client, &repo, id, thread, status, services.cancel).await.map(drop)
}

async fn post(services: &mut Services<'_>, place: &Place, text: &str) -> IdeResult<Sent> {
    use ide_azure_devops::api;
    match place {
        Place::Jira { key, .. } => {
            let (client, _) = services.jira().await?;
            let wiki = wiki::markdown_to_wiki(text).text;
            let made = ide_jira::comment::post(&client, key, &wiki, services.cancel).await?;
            Ok(Sent { id: jira_id(&made.id), url: Some(made.url), resolved: false })
        }
        Place::PullRequest { id, thread: Some((thread, _)) } => {
            let (client, repo) = services.ado().await?;
            let made = api::thread_reply(&client, &repo, *id, *thread, text, services.cancel).await?;
            Ok(Sent { id: thread_id(*id, *thread, made.id), url: None, resolved: false })
        }
        Place::PullRequest { id, thread: None } => {
            let (client, repo) = services.ado().await?;
            let new = AdoNewThread { content: text.to_owned(), path: None, line: None, end_line: None };
            let made = api::thread_create(&client, &repo, *id, &new, services.cancel).await?;
            let first = made.comments.first().map_or(1, |k| k.id);
            Ok(Sent { id: thread_id(*id, made.id, first), url: Some(made.web_url), resolved: false })
        }
        Place::Here => Err(IdeError::invalid("The team's own notes are not posted anywhere.")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ide_azure_devops::{AdoComment, AdoIdentity, AdoLineRange, AdoThreadAnchor};
    use ide_jira::JiraUser;

    fn person(id: &str, name: &str) -> AdoIdentity {
        AdoIdentity { id: id.into(), display_name: name.into(), unique_name: String::new() }
    }

    fn comment(id: u32, by: AdoIdentity, kind: AdoCommentKind) -> AdoComment {
        AdoComment {
            id,
            parent_id: u32::from(id > 1),
            author: by,
            content: format!("Text {id}"),
            kind,
            published_at: "1970-01-01T00:00:01Z".into(),
            updated_at: String::new(),
            liked_by: vec![person("me", "D")],
        }
    }

    #[test]
    fn a_thread_is_one_comment_with_its_replies() {
        let range = AdoLineRange { line: 100, col: 0, end_line: 100, end_col: 4 };
        let thread = AdoThread {
            id: 3,
            status: AdoThreadStatus::Fixed,
            anchor: Some(AdoThreadAnchor { path: "src/a.cs".into(), right: Some(range), left: None }),
            comments: vec![
                comment(1, person("n", "Noor Bakr"), AdoCommentKind::Text),
                comment(2, person("n", "Noor Bakr"), AdoCommentKind::CodeChange),
                comment(3, person("me", "D"), AdoCommentKind::Text),
            ],
            system: false,
            published_at: String::new(),
            updated_at: String::new(),
            iterations: None,
            web_url: "https://dev.azure.com/pr/7?discussionId=3".into(),
        };
        let found = of_thread(thread.clone(), 7, "me").unwrap();
        assert_eq!((found.id.as_str(), found.author.as_str(), found.own), ("pr:7:3:1", "Noor Bakr", false));
        assert_eq!((found.path.as_deref(), found.line, found.at_ms), (Some("src/a.cs"), Some(100), Some(1000.0)));
        assert_eq!((found.thread, found.liked), (Some(TaskThreadStatus::Resolved), true));
        let replies: Vec<_> = found.replies.iter().map(|r| (r.id.as_str(), r.author.as_str(), r.own)).collect();
        assert_eq!(replies, [("pr:7:3:3", "You", true)]);
        assert_eq!(of_thread(AdoThread { system: true, ..thread }, 7, "me"), None);
    }

    #[test]
    fn a_pull_request_is_looked_for_in_the_repository_of_its_task() {
        let mut state = State::new("p", "Orders", "web");
        for (id, repository) in [(1, None), (2, Some("payments")), (3, Some("notify"))] {
            let mut task = ide_factory::state::TaskRecord::new(id, "Refuse late orders", 0.0);
            task.card.repository = repository.map(str::to_owned);
            state.tasks.insert(id, task);
        }
        state.repositories.push(review::tests::payments(Some("/work/payments")));
        let of = |task| place_of(&state, Path::new("/work/orders"), task);
        assert_eq!(of(1).unwrap(), Path::new("/work/orders"));
        assert_eq!(of(2).unwrap(), Path::new("/work/payments"));
        // One nobody knows, or without a folder, is never home.
        assert_eq!(of(3).unwrap_err().kind, ide_core::error::ErrorKind::Unavailable);
        state.repositories[0].root = None;
        assert!(place_of(&state, Path::new("/work/orders"), 2).is_err());
    }

    #[test]
    fn every_status_can_be_set_and_read_back() {
        use TaskThreadStatus as T;
        for status in [T::Active, T::Pending, T::Resolved, T::WontFix, T::Closed] {
            assert_eq!(status_of(wire_status(status)), status);
        }
    }

    #[test]
    fn a_jira_comment_knows_its_author_and_whom_it_names() {
        let k = JiraComment {
            id: "10".into(),
            author: Some(JiraUser { name: Some("ida".into()), display_name: "Ida Holm".into(), email: None }),
            created: Some("1970-01-01T01:00:01.000+0100".into()),
            updated: None,
            markdown: "When?".into(),
            mentions: vec!["dan".into()],
            url: "https://jira.example.org/browse/CRT-1#comment-10".into(),
        };
        let found = of_jira(k.clone(), Some("dan"));
        assert_eq!((found.id.as_str(), found.at_ms), ("jira:10", Some(1000.0)));
        assert!(found.names_you && !found.own);
        assert!(of_jira(k.clone(), Some("ida")).own);
        assert!(!of_jira(k, None).own, "nobody is signed in");
    }

    #[test]
    fn only_what_changes_something_outside_goes_there() {
        let comment = || "jira:10".to_owned();
        assert!(goes_outside(&FactoryAction::CommentPost { task: 1, comment: comment(), resolve: false }));
        assert!(goes_outside(&FactoryAction::CommentPostNow {
            task: 1,
            source: TaskCommentSource::Jira,
            text: "Hi".into(),
            reply_to: None,
        }));
        assert!(!goes_outside(&FactoryAction::CommentReply { task: 1, comment: comment(), text: "Hi".into() }));
        assert!(!goes_outside(&FactoryAction::CommentDiscard { task: 1, comment: comment() }));
    }
}
