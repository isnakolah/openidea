//! Reads the work there is on the board's Jira tickets outside the team: conversations with agents
//! in this project (of any window, automation or terminal), branches, commits and pull requests.
//! Which ticket each is for is decided in [`ide_factory::engine::worked`].

use super::{discovery, git, review};
use crate::Host;
use ide_agent::{AgentManager, AgentStatus, AgentTask};
use ide_azure_devops::{AdoPrStatus, AdoPrSummary, api};
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::engine::worked::{Seen, SeenBranch, SeenCommit, SeenConversation, SeenPullRequest, time_ms};
use ide_factory::repositories::elsewhere;
use ide_factory::{RepositoryId, State, TaskRecord, TaskState, TicketWorkState};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Commits are read this far back, of every branch.
const SINCE: &str = "--since=180.days";
const MOST_COMMITS: &str = "--max-count=3000";
/// The folder of the factory's own files in the project.
const AGREEMENT: &str = ".openidea/factory/";
/// Only messages with something like a key are read.
const KEY: &str = "--grep=[A-Za-z][A-Za-z0-9]*-[0-9]";

/// What is on the board of the person's own work in one repository: only for that more is read than
/// what a ticket needs.
#[derive(Debug, Default)]
pub struct Own {
    /// `None` is home.
    repository: Option<RepositoryId>,
    /// The branch work lands on there.
    main: String,
    /// Its branches, each with the files in no commit that its card counts.
    branches: HashMap<String, u32>,
    pull_requests: HashSet<u32>,
}

impl Own {
    /// The open cards of it in home, or only the one of `task` in that one's repository.
    pub fn of(state: &State, task: Option<u32>) -> Self {
        let of_task = task.and_then(|id| state.tasks.get(&id)?.card.repository.as_deref());
        let repository = elsewhere(of_task).map(str::to_owned);
        let mut own =
            Self { main: state.terms(repository.as_deref()).branch, repository: repository.clone(), ..Self::default() };
        let here = |t: &&TaskRecord| elsewhere(t.card.repository.as_deref()) == repository.as_deref();
        let open = state.tasks.values().filter(|t| t.card.state != TaskState::Done).filter(here);
        for work in open.filter(|t| task.is_none_or(|id| id == t.card.id)).filter_map(|t| t.card.own.as_ref()) {
            own.branches.extend(work.branch.clone().map(|name| (name, work.uncommitted)));
            own.pull_requests.extend(work.pull_request);
        }
        own
    }

    /// The repository it is in: the root [`only_branches`], [`threads`] and [`read`] get is that one's.
    pub fn repository(&self) -> Option<&str> {
        self.repository.as_deref()
    }

    pub fn has_branches(&self) -> bool {
        !self.branches.is_empty()
    }

    /// What the card of the branch `name` counts, here or on a remote (`origin/…`).
    fn counted(&self, name: &str) -> Option<u32> {
        let on_a_remote = || self.branches.get(name.split_once('/')?.1);
        self.branches.get(name).or_else(on_a_remote).copied()
    }
}

/// How many comments wait for an answer on each open pull request of the person's own work. One that
/// can't be read is left out.
pub async fn threads(
    host: &Arc<Host>,
    root: &Path,
    prs: &[AdoPrSummary],
    own: &Own,
    cancel: &CancellationToken,
) -> HashMap<u32, u32> {
    let open = |pr: &&AdoPrSummary| !matches!(pr.status, AdoPrStatus::Completed | AdoPrStatus::Abandoned);
    let wanted: Vec<u32> =
        prs.iter().filter(open).map(|pr| pr.id).filter(|id| own.pull_requests.contains(id)).collect();
    let mut out = HashMap::new();
    if wanted.is_empty() {
        return out;
    }
    let connected = async {
        let (host, root) = (host.clone(), root.to_path_buf());
        let (client, repo) = super::blocking(move || review::ado(&host, &root)).await?;
        let me = api::connection(&client, &repo, cancel).await?.me.id;
        Ok::<_, IdeError>((client, repo, me))
    };
    let Some((client, repo, me)) = noted("sign-in", connected.await) else { return out };
    for id in wanted.into_iter().take(discovery::MOST_OWN_PULLS) {
        let read = api::pr_threads(&client, &repo, id, None, cancel).await;
        out.extend(noted("comments", read).map(|all| (id, discovery::unanswered(&all, &me))));
    }
    out
}

/// The branches as they are now and nothing else.
pub fn only_branches(root: &Path, own: &Own) -> Seen {
    let all = noted("worktrees", checkouts(root)).unwrap_or_default();
    Seen { branches: noted("branches", branches(root, &all, own)), ..Seen::default() }
}

/// What there is now. A source that can't be read is left out, and the others still count.
pub async fn read(
    root: &Path,
    agents: IdeResult<Arc<AgentManager>>,
    prs: Option<Vec<AdoPrSummary>>,
    threads: HashMap<u32, u32>,
    own: Own,
) -> IdeResult<Seen> {
    let root = root.to_path_buf();
    super::blocking(move || {
        let all = noted("worktrees", checkouts(&root)).unwrap_or_default();
        let trees = linked(&all);
        let pull_request =
            |pr: &AdoPrSummary| SeenPullRequest { threads: threads.get(&pr.id).copied(), ..pull_request(pr) };
        Ok(Seen {
            conversations: noted("conversations", agents.map(|a| conversations(&a, &root, trees))),
            branches: noted("branches", branches(&root, &all, &own)),
            commits: noted("commits", commits(&root)),
            pull_requests: prs.map(|prs| prs.iter().map(pull_request).collect()),
        })
    })
    .await
}

fn noted<T>(what: &str, read: IdeResult<T>) -> Option<T> {
    read.inspect_err(|e| tracing::info!("factory: reading the {what} for the board: {}", e.message)).ok()
}

/// A checkout of the repository.
#[derive(Debug, PartialEq)]
struct Tree {
    path: PathBuf,
    branch: Option<String>,
}

/// All of them, the first one first. Git always names that one.
fn checkouts(root: &Path) -> IdeResult<Vec<Tree>> {
    let list = git::text(root, &["worktree", "list", "--porcelain"])?;
    let tree = |block: &str| {
        let field = |key: &str| block.lines().find_map(|l| l.strip_prefix(key)).map(str::trim);
        let branch = field("branch ").map(|b| b.trim_start_matches("refs/heads/").to_owned());
        Some(Tree { path: PathBuf::from(field("worktree ")?), branch })
    };
    Ok(list.replace("\r\n", "\n").split("\n\n").filter_map(tree).collect())
}

/// The linked worktrees. The first checkout is none: its branch changes under the work.
fn linked(all: &[Tree]) -> &[Tree] {
    all.get(1..).unwrap_or_default()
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
/// Those of the person's `own` work with their commits and open files.
fn branches(root: &Path, all: &[Tree], own: &Own) -> IdeResult<Vec<SeenBranch>> {
    let format = "--format=%(refname)%1f%(symref)%1f%(authorname)%1f%(committerdate:unix)%1f%(objectname)";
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
        let counted = own.counted(name);
        let tip = f.next().map(str::trim).filter(|_| counted.is_some());
        let ahead = tip.and_then(|tip| noted("commits of a branch", ahead(root, &own.main, tip)));
        out.push(SeenBranch {
            name: name.to_owned(),
            worktree: linked(all).iter().find(|t| t.branch.as_deref() == Some(name)).map(|t| text(&t.path)),
            who: Some(who.to_owned()).filter(|w| !w.is_empty()),
            at_ms: at.trim().parse::<f64>().unwrap_or_default() * 1000.0,
            commit: tip.filter(|_| ahead.is_some()).map(str::to_owned),
            ahead: ahead.unwrap_or_default(),
            uncommitted: counted.map_or(0, |before| open_files(all, name, before)),
        });
    }
    Ok(out)
}

/// The commits up to `tip` that the project's branch does not have.
fn ahead(root: &Path, main: &str, tip: &str) -> IdeResult<u32> {
    let range = format!("{}..{tip}", git::branch_ref(main));
    let count = git::text(root, &["rev-list", "--count", &range, "--"])?;
    count.trim().parse().map_err(|_| IdeError::internal(format!("Git counted {count:?} commits")))
}

/// The factory writes these, not the person.
fn is_agreement(file: &str) -> bool {
    file.starts_with(AGREEMENT) || file.contains(&format!("/{AGREEMENT}"))
}

/// The files in no commit where `branch` is checked out, also in the project's own folder. What was
/// `counted` before stands when that can't be read.
fn open_files(all: &[Tree], branch: &str, counted: u32) -> u32 {
    if all.is_empty() {
        return counted;
    }
    let Some(tree) = all.iter().find(|t| t.branch.as_deref() == Some(branch)) else { return 0 };
    let Some(files) = noted("open files", git::uncommitted(&tree.path, "")) else { return counted };
    files.iter().filter(|file| !is_agreement(file)).count() as u32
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
        threads: None,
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

        let all = checkouts(&root).unwrap();
        let trees = linked(&all);
        assert_eq!(trees, [Tree { path: at.clone(), branch: Some("spike".into()) }]);
        let found = branches(&root, &all, &Own::default()).unwrap();
        let names: Vec<_> = found.iter().map(|b| (b.name.as_str(), b.worktree.is_some())).collect();
        assert_eq!(names, [("feature/CRT-3-x", false), ("main", false), ("spike", true), ("origin/CRT-5", false)]);
        assert_eq!(found[0].who.as_deref(), Some("Ana"));
        assert!(found[0].at_ms > 1.6e12);
        assert!(found.iter().all(|b| b.commit.is_none()), "only the person's own work needs it");

        let mut said: Vec<String> = commits(&root).unwrap().into_iter().map(|c| c.message).collect();
        said.sort();
        assert_eq!(said, ["CRT-1 one\n\nRefs: CRT-2", "fix(CRT-4): two"], "only what names something like a key");

        assert_eq!(tree_of(trees, &at.join("src")), Some(&trees[0]));
        assert_eq!(tree_of(trees, &root), None, "the project's own checkout is no worktree of one piece of work");
    }

    fn own(branches: &[(&str, u32)]) -> Own {
        let branches = branches.iter().map(|(name, count)| ((*name).to_owned(), *count)).collect();
        Own { main: "main".into(), branches, ..Own::default() }
    }

    #[test]
    fn own_work_is_read_with_its_newest_commit_and_its_open_files() {
        let (_dir, root) = repo();
        let at = root.with_file_name("deposits");
        git::text(&root, &["worktree", "add", "-q", "-b", "feature/deposits", at.to_str().unwrap()]).unwrap();
        let saw = |own: &Own| {
            let seen = only_branches(&root, own);
            assert!(seen.commits.is_none() && seen.pull_requests.is_none() && seen.conversations.is_none());
            let all = seen.branches.unwrap().into_iter();
            all.map(|b| (b.name, (b.commit, b.ahead, b.uncommitted))).collect::<HashMap<_, _>>()
        };
        let deposits = own(&[("feature/deposits", 7)]);
        let first = git::head(&root).unwrap();
        assert_eq!(saw(&deposits)["feature/deposits"], (Some(first.clone()), 0, 0));

        for message in ["one", "two"] {
            git::text(&at, &["commit", "-q", "--allow-empty", "-m", message]).unwrap();
        }
        std::fs::create_dir(at.join("src")).unwrap();
        for file in ["src/a.ts", "src/b.ts", "c.ts"] {
            std::fs::write(at.join(file), "open\n").unwrap();
        }
        // The project's branch went on, too: those commits are not the person's.
        git::text(&root, &["commit", "-q", "--allow-empty", "-m", "other work"]).unwrap();
        let tip = git::head(&at).unwrap();
        let now = saw(&deposits);
        assert_eq!(now["feature/deposits"], (Some(tip.clone()), 2, 3));
        assert_eq!(now["main"], (None, 0, 0), "nobody asked about that one");

        // Only a remote has it any more.
        git::text(&root, &["worktree", "remove", "--force", at.to_str().unwrap()]).unwrap();
        git::text(&root, &["update-ref", "refs/remotes/origin/feature/deposits", &tip]).unwrap();
        git::text(&root, &["branch", "-q", "-D", "feature/deposits"]).unwrap();
        assert_eq!(saw(&deposits)["origin/feature/deposits"], (Some(tip), 2, 0));
    }

    #[test]
    fn open_files_in_the_projects_own_folder_count() {
        let (_dir, root) = repo();
        git::text(&root, &["switch", "-q", "-c", "csv-export"]).unwrap();
        git::text(&root, &["commit", "-q", "--allow-empty", "-m", "Begin the export"]).unwrap();
        std::fs::write(root.join("export.ts"), "half\n").unwrap();
        std::fs::create_dir_all(root.join(AGREEMENT)).unwrap();
        std::fs::write(root.join(AGREEMENT).join("plan.md"), "the factory's\n").unwrap();
        let export = |own: &Own| {
            let all = checkouts(&root).unwrap();
            branches(&root, &all, own).unwrap().into_iter().find(|b| b.name == "csv-export").unwrap()
        };
        let seen = export(&own(&[("csv-export", 0)]));
        assert_eq!((seen.ahead, seen.uncommitted, seen.worktree), (1, 1, None));

        // What can't be read says so, or stays as the card has it.
        let unknown = export(&Own { main: "trunk".into(), ..own(&[("csv-export", 0)]) });
        assert_eq!((unknown.commit, unknown.uncommitted), (None, 1));
        assert_eq!(open_files(&[], "csv-export", 4), 4);
        let gone = Tree { path: root.join("not-there"), branch: Some("csv-export".into()) };
        assert_eq!(open_files(&[gone], "csv-export", 4), 4);
    }

    #[test]
    fn only_open_cards_of_own_work_are_asked_about() {
        let mut state = State::new("p", "Orders", "web");
        for (id, branch, done) in [(1, "feature/deposits", false), (2, "csv-export", false), (3, "old", true)] {
            let mut task = ide_factory::state::TaskRecord::new(id, "Own", 0.0);
            task.card.state = if done { TaskState::Done } else { TaskState::Review };
            task.card.own = Some(ide_factory::OwnWork {
                kind: ide_factory::OwnWorkKind::PullRequest,
                label: format!("PR {id}"),
                branch: Some(branch.into()),
                commit: None,
                commits: 0,
                uncommitted: id,
                last_ms: None,
                session: None,
                agent: None,
                pull_request: Some(8800 + id),
                url: None,
                threads: 0,
                author: None,
                asks_review: false,
            });
            state.tasks.insert(id, task);
        }
        let all = Own::of(&state, None);
        assert_eq!(all.pull_requests, HashSet::from([8801, 8802]));
        assert_eq!((all.counted("feature/deposits"), all.counted("origin/csv-export")), (Some(1), Some(2)));
        assert_eq!((all.counted("old"), all.counted("deposits")), (None, None));
        let one = Own::of(&state, Some(2));
        assert_eq!((one.branches.len(), one.counted("csv-export")), (1, Some(2)));
        assert!(!Own::of(&state, Some(3)).has_branches());

        // Number 8801 of another repository is another pull request.
        state.tasks.get_mut(&1).unwrap().card.repository = Some("payments".into());
        state.repositories.push(super::super::review::tests::payments(None));
        let home = Own::of(&state, None);
        assert_eq!((home.pull_requests, home.repository), (HashSet::from([8802]), None));
        let there = Own::of(&state, Some(1));
        assert_eq!((there.repository(), there.main.as_str()), (Some("payments"), "develop"));
        assert_eq!(there.pull_requests, HashSet::from([8801]));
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
