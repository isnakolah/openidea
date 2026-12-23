//! Reads the work there is on the board's Jira tickets outside the team: conversations with agents
//! in this project (of any window, automation or terminal), branches, commits and pull requests.
//! Which ticket each is for is decided in [`ide_factory::engine::worked`].

use super::{discovery, git};
use ide_agent::{AgentManager, AgentStatus, AgentTask};
use ide_azure_devops::{AdoPrStatus, AdoPrSummary};
use ide_core::IdeResult;
use ide_factory::TicketWorkState;
use ide_factory::engine::worked::{Seen, SeenBranch, SeenCommit, SeenConversation, SeenPullRequest, time_ms};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Commits are read this far back, of every branch.
const SINCE: &str = "--since=180.days";
const MOST_COMMITS: &str = "--max-count=3000";
/// Only messages with something like a key are read.
const KEY: &str = "--grep=[A-Za-z][A-Za-z0-9]*-[0-9]";

/// What there is now. A source that can't be read is left out, and the others still count.
pub async fn read(
    root: &Path,
    agents: IdeResult<Arc<AgentManager>>,
    prs: Option<Vec<AdoPrSummary>>,
) -> IdeResult<Seen> {
    let root = root.to_path_buf();
    super::blocking(move || {
        let trees = noted("worktrees", worktrees(&root)).unwrap_or_default();
        Ok(Seen {
            conversations: noted("conversations", agents.map(|a| conversations(&a, &root, &trees))),
            branches: noted("branches", branches(&root, &trees)),
            commits: noted("commits", commits(&root)),
            pull_requests: prs.map(|all| all.iter().map(pull_request).collect()),
        })
    })
    .await
}

fn noted<T>(what: &str, read: IdeResult<T>) -> Option<T> {
    read.inspect_err(|e| tracing::info!("factory: reading the {what} for Jira tickets: {}", e.message)).ok()
}

/// A linked worktree. The project's first checkout is none: its branch changes under the work.
#[derive(Debug, PartialEq)]
struct Tree {
    path: PathBuf,
    branch: Option<String>,
}

fn worktrees(root: &Path) -> IdeResult<Vec<Tree>> {
    let list = git::text(root, &["worktree", "list", "--porcelain"])?;
    let tree = |block: &str| {
        let field = |key: &str| block.lines().find_map(|l| l.strip_prefix(key)).map(str::trim);
        let branch = field("branch ").map(|b| b.trim_start_matches("refs/heads/").to_owned());
        Some(Tree { path: PathBuf::from(field("worktree ")?), branch })
    };
    Ok(list.replace("\r\n", "\n").split("\n\n").skip(1).filter_map(tree).collect())
}

fn text(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

/// The linked worktree `at` is in.
fn tree_of<'a>(trees: &'a [Tree], at: &Path) -> Option<&'a Tree> {
    let real = |p: &Path| dunce::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let at = real(at);
    trees.iter().filter(|t| at.starts_with(real(&t.path))).max_by_key(|t| t.path.as_os_str().len())
}

fn conversations(agents: &AgentManager, root: &Path, trees: &[Tree]) -> Vec<SeenConversation> {
    let own = discovery::own_tasks(agents).into_iter().filter(|t| t.factory.is_none());
    let mut out: Vec<SeenConversation> =
        own.map(|t| conversation(&t, agents.base_provider_id(&t.provider), trees)).collect();
    for talk in &mut out {
        talk.agent = agents.provider_name(&talk.provider);
    }
    let roots: Vec<PathBuf> = std::iter::once(root.to_path_buf()).chain(trees.iter().map(|t| t.path.clone())).collect();
    out.extend(agents.external_sessions_in(&roots).into_iter().map(|s| {
        let tree = s.cwd.as_deref().and_then(|cwd| tree_of(trees, Path::new(cwd)));
        SeenConversation {
            agent: agents.provider_name(&s.provider),
            id: s.session_id,
            provider: s.provider,
            title: s.title,
            ticket: None,
            branch: tree.and_then(|t| t.branch.clone()),
            worktree: tree.map(|t| text(&t.path)),
            outside: true,
            // Whether an agent is at work there can't be seen.
            state: None,
            at_ms: s.updated_ms,
        }
    }));
    out
}

fn conversation(task: &AgentTask, provider: String, trees: &[Tree]) -> SeenConversation {
    let tree = tree_of(trees, &task.cwd.0);
    let own = task.isolation == ide_agent::Isolation::Worktree;
    SeenConversation {
        id: task.id.clone(),
        agent: provider.clone(),
        provider,
        title: task.title.clone(),
        ticket: task.workflow.as_ref().and_then(|w| w.ticket_key.clone()),
        branch: task.branch.clone().or_else(|| tree?.branch.clone()),
        worktree: tree.map(|t| text(&t.path)).or_else(|| own.then(|| text(&task.cwd.0))),
        outside: false,
        state: Some(match task.status {
            AgentStatus::Starting | AgentStatus::Running => TicketWorkState::Working,
            AgentStatus::NeedsInput => TicketWorkState::Waiting,
            AgentStatus::Ready | AgentStatus::Failed | AgentStatus::Limited | AgentStatus::Archived => {
                TicketWorkState::Resting
            }
        }),
        at_ms: task.updated_ms,
    }
}

/// Local branches, and those of the remotes that are not here, as they were last fetched.
fn branches(root: &Path, trees: &[Tree]) -> IdeResult<Vec<SeenBranch>> {
    let format = "--format=%(refname)%1f%(symref)%1f%(authorname)%1f%(committerdate:unix)";
    let list = git::text(root, &["for-each-ref", format, "refs/heads", "refs/remotes"])?;
    let mut here: HashSet<&str> = HashSet::new();
    let mut out = Vec::new();
    // `refs/heads` comes first.
    for line in list.lines() {
        let mut f = line.split('\u{1f}');
        let (Some(name), Some(""), Some(who), Some(at)) = (f.next(), f.next(), f.next(), f.next()) else { continue };
        let name = if let Some(name) = name.strip_prefix("refs/heads/") {
            here.insert(name);
            name
        } else if let Some(name) = name.strip_prefix("refs/remotes/")
            && !name.split_once('/').is_some_and(|(_, n)| here.contains(n))
        {
            name
        } else {
            continue;
        };
        out.push(SeenBranch {
            name: name.to_owned(),
            worktree: trees.iter().find(|t| t.branch.as_deref() == Some(name)).map(|t| text(&t.path)),
            who: Some(who.to_owned()).filter(|w| !w.is_empty()),
            at_ms: at.trim().parse::<f64>().unwrap_or_default() * 1000.0,
        });
    }
    Ok(out)
}

fn commits(root: &Path) -> IdeResult<Vec<SeenCommit>> {
    let args = [
        "log",
        "--branches",
        "--remotes",
        "--no-merges",
        "-E",
        KEY,
        SINCE,
        MOST_COMMITS,
        "--format=%x1e%H%x1f%an%x1f%at%x1f%B",
    ];
    let log = git::text(root, &args)?;
    let mut same = HashSet::new();
    let commit = |record: &str| {
        let mut f = record.splitn(4, '\u{1f}');
        let (id, who, at, message) = (f.next()?, f.next()?, f.next()?, f.next()?.trim());
        let commit = SeenCommit {
            id: id.to_owned(),
            who: who.to_owned(),
            at_ms: at.parse::<f64>().ok()? * 1000.0,
            // It is shown, and stands in the goal of a ticket that is handed to the team.
            message: ide_factory::secrets::mask(message),
        };
        // A rebased or picked commit is one piece of work.
        let first = message.lines().next().unwrap_or_default().to_owned();
        same.insert((who.to_owned(), at.to_owned(), first)).then_some(commit)
    };
    Ok(log.split('\u{1e}').skip(1).filter_map(commit).collect())
}

fn pull_request(pr: &AdoPrSummary) -> SeenPullRequest {
    SeenPullRequest {
        id: pr.id,
        title: pr.title.clone(),
        url: pr.web_url.clone(),
        source: pr.source_branch.clone(),
        who: pr.author.display_name.clone(),
        state: match pr.status {
            AdoPrStatus::Completed => TicketWorkState::Merged,
            AdoPrStatus::Abandoned => TicketWorkState::Abandoned,
            _ if pr.is_draft => TicketWorkState::Draft,
            _ => TicketWorkState::Open,
        },
        at_ms: pr.closed_at.as_deref().and_then(time_ms).or_else(|| time_ms(&pr.created_at)).unwrap_or_default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let root = base.join("orders");
        std::fs::create_dir(&root).unwrap();
        for args in [
            &["init", "-q", "-b", "main"][..],
            &["config", "user.email", "ana@example.com"],
            &["config", "user.name", "Ana"],
            &["commit", "-q", "--allow-empty", "-m", "first"],
        ] {
            git::text(&root, args).unwrap();
        }
        (dir, root)
    }

    #[test]
    fn branches_worktrees_and_commits_are_read_from_git() {
        let (_dir, root) = repo();
        let run = |args: &[&str]| git::text(&root, args).unwrap();
        run(&["commit", "-q", "--allow-empty", "-m", "CRT-1 one", "-m", "Refs: CRT-2"]);
        run(&["branch", "feature/CRT-3-x"]);
        let at = root.with_file_name("CRT-4");
        run(&["worktree", "add", "-q", "-b", "spike", at.to_str().unwrap()]);
        git::text(&at, &["commit", "-q", "--allow-empty", "-m", "fix(CRT-4): two"]).unwrap();
        run(&["update-ref", "refs/remotes/origin/main", "main"]);
        run(&["update-ref", "refs/remotes/origin/CRT-5", "main"]);
        run(&["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);

        let trees = worktrees(&root).unwrap();
        assert_eq!(trees, [Tree { path: at.clone(), branch: Some("spike".into()) }]);
        let found = branches(&root, &trees).unwrap();
        let names: Vec<_> = found.iter().map(|b| (b.name.as_str(), b.worktree.is_some())).collect();
        assert_eq!(names, [("feature/CRT-3-x", false), ("main", false), ("spike", true), ("origin/CRT-5", false)]);
        assert_eq!(found[0].who.as_deref(), Some("Ana"));
        assert!(found[0].at_ms > 1.6e12);

        let mut said: Vec<String> = commits(&root).unwrap().into_iter().map(|c| c.message).collect();
        said.sort();
        assert_eq!(said, ["CRT-1 one\n\nRefs: CRT-2", "fix(CRT-4): two"], "only what names something like a key");

        assert_eq!(tree_of(&trees, &at.join("src")), Some(&trees[0]));
        assert_eq!(tree_of(&trees, &root), None, "the project's own checkout is no worktree of one piece of work");
    }

    #[test]
    fn a_secret_in_the_message_of_a_commit_is_masked() {
        let (_dir, root) = repo();
        let value = format!("ghp_{}", "4Kd9Xz2Lq7Rm5Tn8Vb3W");
        git::text(&root, &["commit", "-q", "--allow-empty", "-m", &format!("CRT-1 clone with {value}")]).unwrap();
        assert_eq!(commits(&root).unwrap()[0].message, "CRT-1 clone with ghp_••••••••");
    }

    #[test]
    fn a_pull_request_keeps_who_when_and_how_it_ended() {
        let pr: AdoPrSummary = serde_json::from_value(serde_json::json!({
            "id": 8, "title": "[CRT-1] x", "author": { "id": "a", "displayName": "Ana", "uniqueName": "" },
            "sourceBranch": "feature/CRT-1", "targetBranch": "main", "status": "completed", "isDraft": false,
            "mergeStatus": null, "createdAt": "2026-01-01T00:00:00Z", "closedAt": "2026-01-02T00:00:00.5Z",
            "reviewers": [], "labels": [], "webUrl": "u"
        }))
        .unwrap();
        let seen = pull_request(&pr);
        assert_eq!((seen.who.as_str(), seen.state), ("Ana", TicketWorkState::Merged));
        assert_eq!(seen.at_ms, 1_767_312_000_500.0);
    }
}
