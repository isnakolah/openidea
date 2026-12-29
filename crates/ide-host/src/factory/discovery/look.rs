//! A quick look at a project before anything is read, and forgetting what was read.

use super::*;
use ide_factory::SetupLook;
use std::io::ErrorKind as Io;

/// Each part of a look has this long. One that takes longer is left out.
const PATIENCE: Duration = Duration::from_millis(1_800);
/// Stopping a build takes a moment.
pub(super) const STOPPING: Duration = Duration::from_secs(10);

/// What is there, in under two seconds. Asks no tracker anything.
pub(crate) async fn look(host: &Arc<Host>, window: &str) -> IdeResult<SetupLook> {
    let project = host.project(window)?;
    let paths = host.factory.paths(host, window)?;
    let cancel = CancellationToken::new();
    let git = async {
        let (root, program, stop) = (paths.root.clone(), project.git_executable(), cancel.clone());
        let read = host.blocking(move || {
            let main = history::proposed_branch(&root, program.as_deref(), &stop)?;
            let state = git_state(&root, main.is_some());
            let branches = match &main {
                Some(main) => {
                    let here = history::here(&root, program.as_deref(), main, &stop)?;
                    history::count_unmerged(&root, program.as_deref(), &history::bases(main, &here), &stop)?
                }
                None => 0,
            };
            let first = if state == GitState::Ready { None } else { Some(repository::counted(&root, &stop)?) };
            Ok((state, branches, first))
        });
        tokio::time::timeout(PATIENCE, read).await
    };
    let stacks = async {
        let (root, stop) = (paths.root.clone(), cancel.clone());
        let read = host.blocking(move || files::languages(&root, &stop));
        tokio::time::timeout(PATIENCE, read).await.ok().and_then(Result::ok).unwrap_or_default()
    };
    let connected = async {
        let root = paths.root.clone();
        let read =
            host.blocking(move || Ok((trackers(&root), azure_organization(&root), !named_in_git(&root).is_empty())));
        let (mut names, azure, tickets) = read.await?;
        // The person's own Jira site, when the project's history names tickets.
        if tickets
            && !names.iter().any(|n| n == "Jira")
            && matches!(super::trackers::jira_site(host, window).await, Ok(Some(_)))
        {
            names.insert(0, "Jira".to_owned());
        }
        let known = signed_in(host, window, &names, azure);
        let known = tokio::time::timeout(PATIENCE, known).await.unwrap_or(false);
        Ok::<_, IdeError>((names, known))
    };
    let agent = async {
        let agents = project.agents.clone();
        let read = host.blocking(move || Ok(agents.providers().into_iter().find(|p| p.id == "claude")));
        tokio::time::timeout(PATIENCE, read).await.ok().and_then(Result::ok).flatten()
    };
    let (git, stacks, connected, agent) = tokio::join!(git, stacks, connected, agent);
    // What is still counting has nobody to tell.
    cancel.cancel();
    let (git, branches, first) = match git {
        Ok(read) => read?,
        // Too much history or too many files to count: there is a repository or there is none.
        Err(_) => {
            let root = paths.root.clone();
            let state = host.blocking(move || {
                Ok(git_state(&root, git::commit_of(&root, "HEAD").is_ok_and(|commit| commit.is_some())))
            });
            (state.await?, 0, None)
        }
    };
    let (first_commit_files, left_out) = first.unwrap_or_default();
    let (trackers, trackers_signed_in) = connected?;
    let installed = agent.as_ref().is_some_and(|a| a.installed);
    Ok(SetupLook {
        stacks,
        branches,
        can_open_pull_requests: trackers.iter().any(|t| t == "Azure DevOps"),
        trackers,
        trackers_signed_in,
        agent_install: agent.as_ref().filter(|_| !installed).and_then(|a| a.cli_install_command.clone()),
        agent: agent.map(|a| a.name),
        agent_installed: installed,
        git,
        first_commit_files,
        left_out,
        host: (!host.local_desktop).then(|| this_host(host).name),
    })
}

/// Whether the project can be copied and built. `commit`: its branch has one.
pub(super) fn git_state(root: &Path, commit: bool) -> GitState {
    match ide_vcs::Repo::discover(root) {
        Ok(None) => GitState::NoRepository,
        _ if commit => GitState::Ready,
        _ => GitState::NoCommit,
    }
}

/// The trackers the project itself names: its workflow file and where `origin` is.
pub(super) fn trackers(root: &Path) -> Vec<String> {
    let workflow = ide_workspace::workflow::Workflow::load(root).ok().flatten();
    let mut out = Vec::new();
    if workflow.is_some_and(|w| w.jira.is_some()) {
        out.push("Jira".to_owned());
    }
    if files::by_pull_request(root) {
        out.push("Azure DevOps".to_owned());
    }
    if github_server(&origin(root)).is_some() {
        out.push("GitHub".to_owned());
    }
    out
}

/// The Jira tickets the newest commits and the branches name, also those on a remote.
pub(super) fn named_in_git(root: &Path) -> Vec<String> {
    let said = git::text(root, &["log", "-n", "200", "--format=%B"]).unwrap_or_default();
    let branches = git::text(root, &["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"]);
    let mut keys = ide_factory::setup::refs(&said);
    keys.retain(|key| ide_jira::is_issue_key(key));
    keys.extend(branches.unwrap_or_default().lines().flat_map(super::trackers::branch_keys));
    keys
}

pub(super) fn origin(root: &Path) -> String {
    git::text(root, &["config", "--get", "remote.origin.url"]).unwrap_or_default().trim().to_owned()
}

/// The repositories on GitHub of the project's other remotes, in small letters: tickets there are not
/// read. None when `origin` is not known to be another one.
pub(super) fn other_repositories(root: &Path) -> Vec<String> {
    other_remotes(root).into_iter().map(|(_, repo)| repo).collect()
}

/// The names of the remotes that are not `origin` and are not `login`'s own.
pub(super) fn remotes_of_others(root: &Path, login: &str) -> Vec<String> {
    let is_theirs = |repo: &str| repo.split('/').nth(1) == Some(login);
    other_remotes(root).into_iter().filter(|(_, repo)| !is_theirs(repo)).map(|(name, _)| name).collect()
}

/// Each remote on GitHub that is another repository than `origin`: its name and `github.com/acme/orders`.
fn other_remotes(root: &Path) -> Vec<(String, String)> {
    let repo = |url: &str| github_repository(url).map(|(server, repo)| format!("{server}/{repo}").to_lowercase());
    let Some(own) = repo(&origin(root)) else { return Vec::new() };
    let all = git::text(root, &["config", "--get-regexp", r"^remote\..*\.url$"]).unwrap_or_default();
    let remotes = all.lines().filter_map(|line| {
        let (key, url) = line.rsplit_once(' ')?;
        let name = key.strip_prefix("remote.")?.strip_suffix(".url")?;
        Some((name.to_owned(), repo(url.trim())?))
    });
    remotes.filter(|(_, other)| *other != own).collect()
}

/// `github.com` of `git@github.com:ida/orders.git`, or a company's own `github.` server.
fn github_server(url: &str) -> Option<String> {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    let server = rest.split(['/', ':']).next()?.rsplit('@').next()?.to_lowercase();
    // `github.com-work` is what people with two accounts call it in their SSH settings.
    if server == "ssh.github.com" || server.starts_with("github.com-") {
        return Some("github.com".into());
    }
    server.starts_with("github.").then_some(server)
}

/// The server and `ida/orders` of a remote on GitHub.
pub(super) fn github_repository(url: &str) -> Option<(String, String)> {
    let server = github_server(url)?;
    let path = match url.split_once("://") {
        Some((_, rest)) => rest.split_once('/')?.1,
        None => url.split_once([':', '/'])?.1,
    };
    let path = path.trim_matches('/');
    let (owner, name) = path.strip_suffix(".git").unwrap_or(path).split_once('/')?;
    // It goes into a search, where anything else would ask for something else.
    let is_name = |part: &str| {
        !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    };
    (is_name(owner) && is_name(name)).then(|| (server, format!("{owner}/{name}")))
}

fn azure_organization(root: &Path) -> Option<String> {
    let workflow = ide_workspace::workflow::Workflow::load(root).ok().flatten();
    let named = workflow.and_then(|w| w.azure_devops).map(|a| a.org);
    named.or_else(|| ide_azure_devops::parse_remote(&origin(root)).map(|r| r.org))
}

/// Whether this computer has a sign-in for every one of the trackers. No tracker is asked whether
/// it still counts, and no key is read that the system would ask the person about.
async fn signed_in(host: &Arc<Host>, window: &str, trackers: &[String], azure: Option<String>) -> bool {
    for tracker in trackers {
        let known = match tracker.as_str() {
            "Jira" => crate::ops::jira::jira_auth_status(host, window, None)
                .await
                .is_ok_and(|status| status.pat_saved || status.env_pat),
            "Azure DevOps" => {
                let pats = host.ado_pats.clone();
                let azure = azure.clone();
                let read = host.blocking(move || {
                    let saved = azure.and_then(|org| pats.get(&ide_azure_devops::auth::pat_key(&org)));
                    Ok(saved.is_some() || ide_azure_devops::auth::env_pat().is_some() || azure_cli())
                });
                read.await.unwrap_or(false)
            }
            _ => {
                let Ok(paths) = host.factory.paths(host, window) else { return false };
                let read = host.blocking(move || {
                    let token = ["GH_TOKEN", "GITHUB_TOKEN"]
                        .iter()
                        .any(|name| std::env::var(name).is_ok_and(|token| !token.trim().is_empty()));
                    Ok(token || github_server(&origin(&paths.root)).is_some_and(|server| github_cli(&server)))
                });
                read.await.unwrap_or(false)
            }
        };
        if !known {
            return false;
        }
    }
    !trackers.is_empty()
}

/// Whether somebody signed in with `az login`.
fn azure_cli() -> bool {
    let own = std::env::var_os("AZURE_CONFIG_DIR").map(PathBuf::from);
    let Some(dir) = own.or_else(|| Some(dirs::home_dir()?.join(".azure"))) else { return false };
    std::fs::read_to_string(dir.join("azureProfile.json")).is_ok_and(|text| has_subscription(&text))
}

fn has_subscription(profile: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(profile.trim_start_matches('\u{feff}'))
        .is_ok_and(|p| p["subscriptions"].as_array().is_some_and(|all| !all.is_empty()))
}

/// Whether `gh` knows an account on `server`.
fn github_cli(server: &str) -> bool {
    let set = |name: &str| std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from);
    let dir = set("GH_CONFIG_DIR")
        .or_else(|| Some(set("XDG_CONFIG_HOME")?.join("gh")))
        .or_else(|| if cfg!(windows) { Some(set("APPDATA")?.join("GitHub CLI")) } else { None })
        .or_else(|| Some(dirs::home_dir()?.join(".config").join("gh")));
    let hosts = dir.and_then(|dir| std::fs::read_to_string(dir.join("hosts.yml")).ok());
    hosts.is_some_and(|text| names_server(&text, server))
}

fn names_server(hosts: &str, server: &str) -> bool {
    hosts.lines().any(|l| l.trim_end().strip_suffix(':').is_some_and(|l| l.trim_matches('"') == server))
}

/// Forgets what was read, as long as nothing was started from it.
pub(crate) async fn forget(host: &Arc<Host>, window: &str) -> IdeResult<()> {
    let project = host.project(window)?;
    let paths = host.factory.paths(host, window)?;
    if host.factory.of(host, window).await?.is_some() {
        return Err(IdeError::new(ErrorKind::OutOfSync, "The factory has started already"));
    }
    let open = host.factory.discovery().open(&paths)?;
    forget_review(&open).await?;
    told(&project.sink);
    Ok(())
}

/// Waits for what was stopped to end.
pub(super) async fn until_free(busy: impl Fn() -> bool) -> IdeResult<()> {
    let until = tokio::time::Instant::now() + STOPPING;
    while busy() {
        if tokio::time::Instant::now() > until {
            return Err(IdeError::unavailable("The reading is still being stopped. Try again in a moment"));
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    Ok(())
}

pub(super) async fn forget_review(open: &Open) -> IdeResult<()> {
    if open.setup().is_none() {
        return Ok(());
    }
    open.unaccepted()?;
    open.stop();
    until_free(|| open.reading.lock().is_some() || open.copy.try_lock().is_err() || open.answer.try_lock().is_err())
        .await?;
    let mut slot = open.review.lock();
    if slot.as_ref().is_some_and(|r| r.accepted_ms.is_some()) {
        return Err(IdeError::new(ErrorKind::OutOfSync, "The factory has started already"));
    }
    match std::fs::remove_file(&open.file) {
        Err(e) if e.kind() != Io::NotFound => return Err(e.into()),
        _ => *slot = None,
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_github_server_is_known_by_its_address() {
        for url in
            ["git@github.com:ida/orders.git", "https://github.com/ida/orders", "ssh://git@github.com:22/ida/orders"]
        {
            assert_eq!(github_server(url).as_deref(), Some("github.com"), "{url}");
        }
        assert_eq!(github_server("https://github.example.org/ida/orders").as_deref(), Some("github.example.org"));
        for url in ["", "../orders", "https://example.org/github.com/orders"] {
            assert_eq!(github_server(url), None, "{url}");
        }
    }

    #[test]
    fn a_github_repository_is_the_one_origin_names() {
        for url in [
            "git@github.com:ida/orders.git",
            "https://github.com/ida/orders",
            "https://ida@github.com/ida/orders.git/",
            "ssh://git@github.com:22/ida/orders.git",
            "ssh://git@ssh.github.com:443/ida/orders.git",
            "git@github.com-work:ida/orders.git",
        ] {
            let found = github_repository(url);
            assert_eq!(found, Some(("github.com".into(), "ida/orders".into())), "{url}");
        }
        assert_eq!(
            github_repository("https://github.example.org/ida/web.shop"),
            Some(("github.example.org".into(), "ida/web.shop".into()))
        );
        for url in [
            "",
            "https://github.com/ida",
            "https://github.com/ida/orders/tree/main",
            "https://github.com/ida/orders+is:open",
            "https://dev.azure.com/example/orders/_git/orders",
        ] {
            assert_eq!(github_repository(url), None, "{url}");
        }
    }

    #[test]
    fn a_sign_in_is_known_from_the_tools_own_files() {
        let hosts = "github.com:\n    users:\n        ida-holm:\n    user: ida-holm\n";
        assert!(names_server(hosts, "github.com"));
        assert!(!names_server(hosts, "github.example.org"));
        assert!(has_subscription("\u{feff}{\"subscriptions\":[{\"name\":\"orders\"}]}"));
        assert!(!has_subscription("{\"subscriptions\":[]}") && !has_subscription("no json"));
    }

    #[test]
    fn a_project_names_its_trackers() {
        let dir = tempfile::tempdir().unwrap();
        assert!(trackers(dir.path()).is_empty());
        assert_eq!(git_state(dir.path(), false), GitState::NoRepository);
        ide_vcs::init(dir.path()).unwrap();
        assert_eq!(git_state(dir.path(), false), GitState::NoCommit);
        git::text(dir.path(), &["remote", "add", "origin", "https://dev.azure.com/example/orders/_git/orders"])
            .unwrap();
        assert_eq!(trackers(dir.path()), ["Azure DevOps"]);
        assert_eq!(azure_organization(dir.path()).as_deref(), Some("example"));
        git::text(dir.path(), &["remote", "set-url", "origin", "git@github.com:ida/orders.git"]).unwrap();
        assert_eq!(trackers(dir.path()), ["GitHub"]);

        assert!(named_in_git(dir.path()).is_empty());
        for (key, value) in [("user.name", "Ida Holm"), ("user.email", "ida@example.org"), ("commit.gpgsign", "false")]
        {
            git::text(dir.path(), &["config", key, value]).unwrap();
        }
        git::text(dir.path(), &["commit", "-q", "--allow-empty", "-m", "Show the menu (#12)"]).unwrap();
        assert!(named_in_git(dir.path()).is_empty(), "a number is GitHub's");
        for name in ["fix-22", "pr-18", "layout-418", "fix/gaps-24"] {
            git::text(dir.path(), &["branch", name]).unwrap();
        }
        assert!(named_in_git(dir.path()).is_empty(), "two words with a number are no ticket");
        git::text(dir.path(), &["branch", "feature/ORD-815-allergens"]).unwrap();
        assert_eq!(named_in_git(dir.path()), ["ORD-815"]);
    }
}
