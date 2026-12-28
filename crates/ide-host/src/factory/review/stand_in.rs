//! Azure DevOps for tests: a server on this machine with a few repositories and their pull
//! requests, which writes down everything that was posted to it. Each test names an organization of
//! its own, because the client remembers the connection of a repository.

use super::*;
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};

const ME: &str = "me";

#[derive(Clone, Debug, PartialEq)]
pub struct Pr {
    pub id: u32,
    pub branch: String,
    /// `active`, `completed` or `abandoned`.
    pub status: String,
    /// The newest commit, as Azure DevOps knows it.
    pub commit: String,
    pub threads: Vec<Value>,
    /// When it was completed, and by whom.
    pub closed: Option<(String, Value)>,
    pub reviewers: Vec<Value>,
    pub author: Value,
    /// The work items it names, whole.
    pub items: Vec<Value>,
}

impl Pr {
    pub fn new(id: u32, branch: &str, commit: &str) -> Self {
        Self {
            id,
            branch: branch.into(),
            status: "active".into(),
            commit: commit.into(),
            threads: vec![],
            closed: None,
            reviewers: vec![],
            author: json!({ "id": "noor", "displayName": "Noor Bakr", "uniqueName": "" }),
            items: vec![],
        }
    }

    /// One that `who` ([`person`]) merged at `at`.
    pub fn merged(id: u32, branch: &str, at: &str, who: Value) -> Self {
        Self { status: "completed".into(), closed: Some((at.into(), who)), ..Self::new(id, branch, "c0") }
    }

    fn json(&self) -> Value {
        json!({
            "pullRequestId": self.id, "title": "Refuse late orders", "status": self.status, "description": "",
            "createdBy": self.author,
            "sourceRefName": format!("refs/heads/{}", self.branch), "targetRefName": "refs/heads/main",
            "creationDate": "2026-12-01T10:00:00Z", "lastMergeSourceCommit": { "commitId": self.commit },
            "closedDate": self.closed.as_ref().map(|(at, _)| at), "closedBy": self.closed.as_ref().map(|(_, who)| who),
            "reviewers": self.reviewers,
        })
    }
}

/// `Ida Holm`, whose sign-in is `ida.holm@example.org`.
pub fn person(name: &str) -> Value {
    let id = name.to_lowercase().replace(' ', ".");
    json!({ "id": id, "displayName": name, "uniqueName": format!("{id}@example.org") })
}

#[derive(Default)]
struct World {
    repositories: BTreeMap<String, Vec<Pr>>,
    refused: Vec<String>,
    /// Repositories the account has no right to: they are not listed, and asking for one is a 403.
    forbidden: Vec<String>,
    /// The branch policies of each repository.
    policies: BTreeMap<String, Vec<Value>>,
    /// What the search over code finds, as repository and path; `None`: there is no search.
    code: Option<Vec<(String, String)>>,
    /// `orders vote 12 10`, in the order they came.
    writes: Vec<String>,
    /// The path of every question, in the order they came.
    asked: Vec<String>,
    /// The commit branches have when a pull request is made from them.
    pushed: BTreeMap<String, String>,
    /// Somebody pushes this commit right after the next comment.
    push_after_comment: Option<String>,
}

/// Where the organizations of the tests are, for steps that find theirs by a repository's remote.
static STARTED: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());

/// The client of the stand-in that was started for `org`.
pub fn client_of(org: &str) -> Option<AdoClient> {
    let address = STARTED.lock().get(org).cloned()?;
    Some(AdoClient::for_stand_in(org, &address).unwrap())
}

pub struct StandIn {
    org: String,
    address: String,
    world: Arc<Mutex<World>>,
}

impl StandIn {
    /// The server lives as long as the test's process.
    pub fn start(org: &str) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let world = Arc::new(Mutex::new(World::default()));
        let answers = world.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                // A client that went away is no fault of the next one.
                let _ = serve(stream, &answers);
            }
        });
        STARTED.lock().insert(org.into(), address.clone());
        Self { org: org.into(), address, world }
    }

    pub fn client(&self) -> AdoClient {
        AdoClient::for_stand_in(self.org.clone(), &self.address).unwrap()
    }

    pub fn repo(&self, name: &str) -> AdoRepoRef {
        AdoRepoRef { org: self.org.clone(), project: "shop".into(), repo: name.into() }
    }

    pub fn add(&self, repo: &str, pr: Pr) {
        self.world.lock().repositories.entry(repo.into()).or_default().push(pr);
    }

    pub fn change(&self, repo: &str, id: u32, f: impl FnOnce(&mut Pr)) {
        let mut world = self.world.lock();
        f(world.repositories.get_mut(repo).unwrap().iter_mut().find(|p| p.id == id).unwrap());
    }

    /// The commit `branch` was pushed at.
    pub fn pushed(&self, branch: &str, commit: &str) {
        self.world.lock().pushed.insert(branch.into(), commit.into());
    }

    pub fn push_after_comment(&self, commit: &str) {
        self.world.lock().push_after_comment = Some(commit.into());
    }

    /// From now on every question about `repo` fails.
    pub fn refuse(&self, repo: &str) {
        self.world.lock().refused.push(repo.into());
    }

    pub fn forbid(&self, repo: &str) {
        self.world.lock().forbidden.push(repo.into());
    }

    /// Every change of `repo` needs `reviewers`, by their ids.
    pub fn require(&self, repo: &str, reviewers: &[&str]) {
        let policy = json!({
            "isBlocking": true, "isEnabled": true, "type": { "id": "fd2167ab-b0be-447a-8ec8-39368250530e" },
            "settings": { "requiredReviewerIds": reviewers },
        });
        self.world.lock().policies.entry(repo.into()).or_default().push(policy);
    }

    pub fn finds(&self, hits: &[(&str, &str)]) {
        let hits = hits.iter().map(|(repo, path)| ((*repo).to_owned(), (*path).to_owned())).collect();
        self.world.lock().code = Some(hits);
    }

    pub fn asked(&self) -> Vec<String> {
        self.world.lock().asked.clone()
    }

    pub fn writes(&self) -> Vec<String> {
        self.world.lock().writes.clone()
    }
}

/// Its names are its ids.
fn repository(org: &str, project: &str, repo: &str) -> Value {
    let page = format!("https://dev.azure.com/{org}/{project}/_git/{repo}");
    let of = json!({ "id": project, "name": project });
    json!({ "id": repo, "name": repo, "project": of, "defaultBranch": "refs/heads/main", "webUrl": page })
}

impl World {
    fn answer(&mut self, method: &str, path: &str, body: &Value) -> (u16, Value) {
        let url = reqwest::Url::parse(&format!("http://127.0.0.1{path}")).unwrap();
        let asked = |name: &str| url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned());
        let parts: Vec<&str> = url.path_segments().unwrap().collect();
        if method == "GET" {
            self.asked.push(path.to_owned());
        }
        match parts[1..] {
            ["_apis", "connectionData"] => {
                return (200, json!({ "authenticatedUser": { "id": ME, "providerDisplayName": "Ida Holm" } }));
            }
            ["_apis", "wit", "workitems"] => {
                let ids = asked("ids").unwrap();
                let all = self.repositories.values().flatten().flat_map(|p| &p.items);
                let named = all.filter(|i| ids.split(',').any(|id| id.parse::<u64>().is_ok_and(|id| i["id"] == id)));
                return (200, json!({ "value": named.collect::<Vec<_>>() }));
            }
            [_, "_apis", "policy", "evaluations"] => return (200, json!({ "value": [] })),
            [project, "_apis", "git", "repositories"] => {
                let seen = self.repositories.keys().filter(|r| !self.forbidden.contains(*r));
                let all: Vec<_> = seen.map(|r| repository(parts[0], project, r)).collect();
                return (200, json!({ "value": all }));
            }
            [_, "_apis", "git", "policy", "configurations"] => {
                let of = asked("repositoryId").unwrap();
                return (200, json!({ "value": self.policies.get(&of).cloned().unwrap_or_default() }));
            }
            [project, "_apis", "search", "codesearchresults"] => {
                let Some(code) = &self.code else { return (404, json!({ "message": "No search" })) };
                let hit = |(repo, path): &(String, String)| json!({ "path": path, "repository": { "name": repo }, "project": { "name": project } });
                return (200, json!({ "infoCode": 0, "results": code.iter().map(hit).collect::<Vec<_>>() }));
            }
            _ => {}
        }
        let [org, project, "_apis", "git", "repositories", repo, ref rest @ ..] = parts[..] else {
            panic!("{method} {path}");
        };
        if self.refused.iter().any(|r| r == repo) {
            return (500, json!({ "message": "The service is down" }));
        }
        if self.forbidden.iter().any(|r| r == repo) {
            return (403, json!({ "message": "You need the right to read it" }));
        }
        let Some(all) = self.repositories.get_mut(repo) else { return (404, json!({ "message": "No repository" })) };
        if rest.is_empty() {
            return (200, repository(org, project, repo));
        }
        if let ["pullrequests"] = rest {
            if method == "POST" {
                let branch = body["sourceRefName"].as_str().unwrap().trim_start_matches("refs/heads/").to_owned();
                let id = all.iter().map(|p| p.id).max().unwrap_or(0) + 1;
                let commit = self.pushed.get(&branch).cloned().unwrap_or_default();
                let made = Pr::new(id, &branch, &commit);
                self.writes.push(format!("{repo} open {id} {branch}"));
                all.push(made.clone());
                return (201, made.json());
            }
            let status = asked("searchCriteria.status").unwrap();
            let source = asked("searchCriteria.sourceRefName");
            let found = all.iter().filter(|p| status == "all" || p.status == status);
            let found = found.filter(|p| source.as_ref().is_none_or(|s| *s == format!("refs/heads/{}", p.branch)));
            let (creator, reviewer) = (asked("searchCriteria.creatorId"), asked("searchCriteria.reviewerId"));
            let is = |who: &Value, id: &String| who["id"] == id.as_str();
            let found = found.filter(|p| creator.as_ref().is_none_or(|id| is(&p.author, id)));
            let found = found.filter(|p| reviewer.as_ref().is_none_or(|id| p.reviewers.iter().any(|r| is(r, id))));
            return (200, json!({ "value": found.map(Pr::json).collect::<Vec<_>>() }));
        }
        let ["pullrequests", id, ref rest @ ..] = rest[..] else { panic!("{method} {path}") };
        let Some(pr) = all.iter_mut().find(|p| p.id.to_string() == id) else {
            return (404, json!({ "message": "No pull request" }));
        };
        match (method, rest) {
            ("GET", []) => (200, pr.json()),
            ("GET", ["threads"]) => (200, json!({ "value": pr.threads })),
            ("GET", ["statuses"]) => (200, json!({ "value": [] })),
            ("GET", ["workitems"]) => {
                let id = |i: &Value| json!({ "id": i["id"].to_string() });
                (200, json!({ "value": pr.items.iter().map(id).collect::<Vec<_>>() }))
            }
            ("POST", ["threads"]) => {
                let text = body["comments"][0]["content"].as_str().unwrap();
                let thread = json!({
                    "id": 70 + pr.threads.len(), "status": "active", "threadContext": body["threadContext"],
                    "comments": [{
                        "id": 1, "parentCommentId": 0, "content": text, "commentType": "text",
                        "author": { "id": ME, "displayName": "Ida Holm", "uniqueName": "" },
                    }],
                });
                pr.threads.push(thread.clone());
                self.writes.push(format!("{repo} comment {id} {text}"));
                if let Some(commit) = self.push_after_comment.take() {
                    pr.commit = commit;
                }
                (200, thread)
            }
            ("PUT", ["reviewers", ME]) => {
                self.writes.push(format!("{repo} vote {id} {}", body["vote"]));
                (200, json!({}))
            }
            _ => panic!("{method} {path}"),
        }
    }
}

fn serve(mut stream: TcpStream, world: &Mutex<World>) -> std::io::Result<()> {
    let mut read = Vec::new();
    let (head, body) = loop {
        let mut part = [0u8; 4096];
        let n = stream.read(&mut part)?;
        read.extend_from_slice(&part[..n]);
        let text = String::from_utf8_lossy(&read).into_owned();
        if let Some((head, body)) = text.split_once("\r\n\r\n") {
            let lines = head.to_ascii_lowercase();
            let length = lines.lines().find_map(|l| l.strip_prefix("content-length:")?.trim().parse().ok());
            if n == 0 || body.len() >= length.unwrap_or(0) {
                break (head.to_owned(), body.to_owned());
            }
        }
        if n == 0 {
            return Ok(());
        }
    };
    let mut first = head.split(' ');
    let (method, path) = (first.next().unwrap_or_default(), first.next().unwrap_or_default());
    let body = serde_json::from_str(&body).unwrap_or(Value::Null);
    let (code, answer) = world.lock().answer(method, path, &body);
    let answer = answer.to_string();
    let kind = "Content-Type: application/json\r\nConnection: close";
    write!(stream, "HTTP/1.1 {code} X\r\n{kind}\r\nContent-Length: {}\r\n\r\n{answer}", answer.len())
}

const BRANCH: &str = "fix/ORD-719-store-delivery-round-table";

async fn opened(there: &StandIn, known: Option<u32>, commit: &str) -> IdeResult<AdoPrSummary> {
    let (client, repo) = (there.client(), there.repo("orders"));
    open(&client, &repo, known, BRANCH, commit, "main", ("Refuse late orders", ""), &CancellationToken::new()).await
}

/// A ticket is worked on a second time: its branch has the same name, and the pull request of the
/// first time was merged and its remote branch removed.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_second_task_of_the_same_ticket_gets_a_pull_request_of_its_own() {
    let there = StandIn::start("second-task");
    let mut first = Pr::new(8768, BRANCH, "c1");
    first.status = "completed".into();
    there.add("orders", first);
    there.pushed(BRANCH, "c2");
    let pr = opened(&there, None, "c2").await.unwrap();
    assert_eq!((pr.id, pr.status), (8769, AdoPrStatus::Active), "the merged one was taken for it");
    assert_eq!(pull_request(&pr, "A", "c2", 0.0).state, PullRequestState::Open);
    assert_eq!(there.writes(), [format!("orders open 8769 {BRANCH}")]);

    // The answer was lost, or the app was closed: the same one is found, not a third.
    assert_eq!(opened(&there, None, "c2").await.unwrap().id, 8769);
    assert_eq!(there.writes().len(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_abandoned_pull_request_of_the_branch_is_not_taken() {
    let there = StandIn::start("abandoned");
    let mut first = Pr::new(5, BRANCH, "c2");
    first.status = "abandoned".into();
    there.add("orders", first);
    assert_eq!(opened(&there, None, "c2").await.unwrap().id, 6);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_open_pull_request_with_another_commit_is_refused() {
    let there = StandIn::start("another-commit");
    there.add("orders", Pr::new(123, BRANCH, "theirs"));
    let refused = opened(&there, None, "c2").await.unwrap_err();
    assert_eq!(refused.kind, ErrorKind::AlreadyExists);
    let said = format!("Another pull request is open from `{BRANCH}`: !123. Close it, or take its branch.");
    assert_eq!(refused.message, said);
    assert!(there.writes().is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_known_pull_request_is_read_whatever_became_of_it() {
    let there = StandIn::start("known");
    there.add("orders", Pr::new(40, BRANCH, "c1"));
    for (status, state) in [
        ("active", PullRequestState::Open),
        ("completed", PullRequestState::Merged),
        ("abandoned", PullRequestState::Abandoned),
    ] {
        there.change("orders", 40, |pr| pr.status = status.into());
        let pr = opened(&there, Some(40), "c2").await.unwrap();
        assert_eq!((pr.id, state_of(pr.status)), (40, state));
    }
    // One that can't be read is an error, and no reason to open another.
    assert_eq!(opened(&there, Some(41), "c2").await.unwrap_err().kind, ErrorKind::NotFound);
    assert!(there.writes().is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_same_number_in_two_repositories_is_read_in_each() {
    let there = StandIn::start("two-repositories");
    let mut merged = Pr::new(12, "fix/ORD-733-a", "c1");
    merged.status = "completed".into();
    there.add("orders", merged);
    there.add("payments", Pr::new(12, "fix/ORD-733-b", "c2"));
    let mut found = Vec::new();
    for name in ["orders", "payments"] {
        let read = read(&there.client(), &there.repo(name), 12, &CancellationToken::new()).await.unwrap();
        found.push(read.0.state);
    }
    assert_eq!(found, [PullRequestState::Merged, PullRequestState::Open]);
}
