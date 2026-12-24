//! The same from GitHub, through its command line tool, in the shape Azure DevOps has it.

use super::{
    MOST_BRANCHES, MOST_PULL_REQUESTS, TicketWorkHistory, WorkCommit, WorkHost, WorkPullRequest, WorkVote, is_own,
};
use crate::factory::git;
use ide_azure_devops::{
    AdoComment, AdoCommentKind, AdoIdentity, AdoLineRange, AdoPrStatus, AdoPrSummary, AdoThread, AdoThreadAnchor,
    AdoThreadStatus,
};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use ide_factory::engine::worked::{self, WorkKnown, time_ms};
use ide_factory::secrets::mask;
use ide_github::{GhApiRequest, GhAvailability};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::fmt::Write as _;
use std::path::Path;

const FIELDS: &str = "
fragment Who on Actor { login ... on User { name } }
fragment Pull on PullRequest {
  number title body url state isDraft createdAt closedAt headRefName baseRefName
  author { ...Who } mergedBy { ...Who }
  comments(last: 100) { nodes { databaseId url body createdAt updatedAt author { ...Who } } }
  reviews(last: 100) { nodes { databaseId url body state submittedAt author { ...Who } } }
  reviewThreads(last: 100) { nodes {
    isResolved path diffSide line originalLine startLine originalStartLine
    comments(first: 50) { nodes { databaseId url body state createdAt updatedAt author { ...Who } } }
  } }
  commits(last: 100) { nodes { commit { oid messageHeadline authoredDate author { name email } } } }
  timelineItems(itemTypes: [REVIEW_DISMISSED_EVENT], last: 20) { nodes { ... on ReviewDismissedEvent {
    createdAt previousReviewState review { submittedAt author { ...Who } }
  } } }
}";

struct Site<'a> {
    root: &'a Path,
    owner: String,
    name: String,
    host: Option<String>,
}

impl Site<'_> {
    fn ask(&self, query: &str, mut variables: Value) -> IdeResult<Value> {
        variables["owner"] = json!(self.owner);
        variables["name"] = json!(self.name);
        let request = GhApiRequest {
            method: "POST".into(),
            endpoint: "graphql".into(),
            body: Some(json!({ "query": query, "variables": variables }).to_string()),
            paginate: false,
            host: self.host.clone(),
        };
        let text = ide_github::api(self.root, &request)?;
        let answer: Value =
            serde_json::from_str(&text).map_err(|e| IdeError::internal(format!("GitHub's answer: {e}")))?;
        Ok(answer["data"].clone())
    }
}

/// Fills in the pull requests, and answers with the commits they had. `named`: those that merged commits name.
pub(super) fn pull_requests(
    root: &Path,
    key: &str,
    named: &BTreeSet<u32>,
    known: &WorkKnown,
    email: &str,
    out: &mut TicketWorkHistory,
) -> Vec<WorkCommit> {
    // GitHub is not asked about a project that has nothing there.
    let remotes = git::text(root, &["remote", "-v"]).unwrap_or_default().to_ascii_lowercase();
    if remotes.trim().is_empty() {
        return Vec::new();
    }
    let repo = match ide_github::availability(root) {
        GhAvailability::Ready { repo, .. } => repo,
        GhAvailability::NotGitHub { .. } => return Vec::new(),
        GhAvailability::NotInstalled if remotes.contains("github") => {
            out.missing = Some("GitHub's command line tool (gh) is not installed here".into());
            return Vec::new();
        }
        GhAvailability::NotLoggedIn { .. } if remotes.contains("github") => {
            out.missing = Some("Not signed in to GitHub here".into());
            return Vec::new();
        }
        GhAvailability::Error { message } if remotes.contains("github") => {
            out.missing = Some(message);
            return Vec::new();
        }
        _ => return Vec::new(),
    };
    let Some((owner, name)) = repo.name_with_owner.split_once('/') else { return Vec::new() };
    let host = ide_github::url_host(&repo.url).filter(|h| !h.eq_ignore_ascii_case("github.com")).map(str::to_owned);
    let site = Site { root, owner: owner.into(), name: name.into(), host };

    let (query, variables) = search(&repo.name_with_owner, key, &known.branches);
    let mut pulls = match site.ask(&query, variables) {
        Ok(answer) => {
            out.me = answer.get("viewer").and_then(name_of);
            found(&answer, key)
        }
        Err(e) => {
            out.missing = Some(e.message);
            return Vec::new();
        }
    };
    let rest: Vec<u32> = named.iter().rev().copied().filter(|n| !pulls.iter().any(|p| number(p) == *n)).collect();
    for number in rest.into_iter().take(MOST_PULL_REQUESTS.saturating_sub(pulls.len())) {
        let query = format!(
            "query($owner: String!, $name: String!, $number: Int!) {{
               repository(owner: $owner, name: $name) {{ pullRequest(number: $number) {{ ...Pull }} }} }} {FIELDS}"
        );
        match site.ask(&query, json!({ "number": number })) {
            Ok(answer) => pulls.extend(answer.pointer("/repository/pullRequest").filter(|p| p.is_object()).cloned()),
            // The number was an issue's, or one of the repository this one was made from.
            Err(e) if e.kind == ErrorKind::NotFound => {}
            Err(e) => out.missing = Some(e.message),
        }
    }
    pulls.retain(|p| !known.dropped.contains(&number(p)));
    pulls.sort_by_key(|p| std::cmp::Reverse(number(p)));
    pulls.truncate(MOST_PULL_REQUESTS);
    let commits = pulls.iter().flat_map(|p| commits(p, email)).collect();
    out.pull_requests.extend(pulls.iter().map(pull_request));
    commits
}

/// "Refuse late orders (#12)", as GitHub names the one commit of a squashed pull request.
pub(super) fn squashed(subject: &str) -> Option<u32> {
    subject.trim_end().strip_suffix(')')?.rsplit_once("(#")?.1.parse().ok()
}

/// One question for all: what names the ticket, and what was opened from its branches.
fn search(repo: &str, key: &str, branches: &[String]) -> (String, Value) {
    let mut variables = json!({ "text": format!("repo:{repo} is:pr \"{key}\"") });
    let (mut takes, mut asks) = (String::new(), String::new());
    for (i, branch) in branches.iter().take(MOST_BRANCHES).enumerate() {
        let _ = write!(takes, ", $b{i}: String!");
        let _ = write!(asks, " b{i}: pullRequests(headRefName: $b{i}, last: 2) {{ nodes {{ ...Pull }} }}");
        variables[format!("b{i}")] = json!(branch.strip_prefix("origin/").unwrap_or(branch));
    }
    let query = format!(
        "query($owner: String!, $name: String!, $text: String!{takes}) {{
           viewer {{ login name }}
           search(type: ISSUE, first: {MOST_PULL_REQUESTS}, query: $text) {{ nodes {{ ...Pull }} }}
           repository(owner: $owner, name: $name) {{ id{asks} }}
         }} {FIELDS}"
    );
    (query, variables)
}

fn nodes(of: Option<&Value>) -> impl Iterator<Item = &Value> {
    of.and_then(|o| o["nodes"].as_array()).into_iter().flatten().filter(|n| n.is_object())
}

/// Each once. A search also finds what only mentions the ticket.
fn found(answer: &Value, key: &str) -> Vec<Value> {
    let is_for = |p: &&Value| {
        worked::is_for(&format!("{}\n{}", text(&p["title"]), text(&p["body"])), key)
            || worked::is_for(text(&p["headRefName"]), key)
    };
    let of_branches = answer["repository"].as_object().into_iter().flatten().flat_map(|(_, b)| nodes(Some(b)));
    let mut ids = BTreeSet::new();
    nodes(answer.get("search"))
        .filter(is_for)
        .chain(of_branches)
        .filter(|p| number(p) != 0 && ids.insert(number(p)))
        .cloned()
        .collect()
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn owned(value: &Value) -> Option<String> {
    value.as_str().filter(|t| !t.is_empty()).map(str::to_owned)
}

fn number(pull: &Value) -> u32 {
    pull["number"].as_u64().and_then(|n| u32::try_from(n).ok()).unwrap_or(0)
}

/// The type the interface knows has 32 bits; the number only tells one comment from another.
fn id(node: &Value) -> u32 {
    node["databaseId"].as_u64().unwrap_or(0) as u32
}

fn name_of(who: &Value) -> Option<String> {
    owned(&who["name"]).or_else(|| owned(&who["login"]))
}

/// An account that is gone is shown as GitHub shows it.
fn identity(who: &Value) -> AdoIdentity {
    let login = owned(&who["login"]).unwrap_or_else(|| "ghost".into());
    AdoIdentity { display_name: name_of(who).unwrap_or_else(|| login.clone()), id: login, unique_name: String::new() }
}

fn commits(pull: &Value, email: &str) -> Vec<WorkCommit> {
    nodes(pull.get("commits"))
        .filter_map(|n| {
            let c = &n["commit"];
            Some(WorkCommit {
                commit: owned(&c["oid"])?,
                subject: mask(text(&c["messageHeadline"])),
                who: text(&c["author"]["name"]).to_owned(),
                own: is_own(text(&c["author"]["email"]), email),
                at_ms: time_ms(text(&c["authoredDate"]))?,
                branch: owned(&pull["headRefName"]),
            })
        })
        .collect()
}

fn vote(state: &str) -> Option<i32> {
    match state {
        "APPROVED" => Some(10),
        "CHANGES_REQUESTED" => Some(-5),
        _ => None,
    }
}

fn votes(pull: &Value) -> Vec<WorkVote> {
    let cast = |who: &Value, state: &Value, at: &Value| {
        Some(WorkVote { who: identity(who).display_name, vote: vote(text(state))?, at_ms: time_ms(text(at))? })
    };
    let mut all: Vec<WorkVote> =
        nodes(pull.get("reviews")).filter_map(|r| cast(&r["author"], &r["state"], &r["submittedAt"])).collect();
    // A review that was dismissed says only that; the event knows what it had said.
    for event in nodes(pull.get("timelineItems")) {
        let review = &event["review"];
        let Some(was) = cast(&review["author"], &event["previousReviewState"], &review["submittedAt"]) else {
            continue;
        };
        if let Some(at_ms) = time_ms(text(&event["createdAt"])) {
            all.push(WorkVote { who: was.who.clone(), vote: 0, at_ms });
        }
        all.push(was);
    }
    all.sort_by(|a, b| a.at_ms.total_cmp(&b.at_ms));
    all
}

/// `at`: the field with its time.
fn comment(node: &Value, first: u32, at: &str) -> AdoComment {
    let published_at = text(&node[at]).to_owned();
    AdoComment {
        id: id(node),
        parent_id: first,
        author: identity(&node["author"]),
        content: text(&node["body"]).to_owned(),
        kind: AdoCommentKind::Text,
        updated_at: owned(&node["updatedAt"]).unwrap_or_else(|| published_at.clone()),
        published_at,
        liked_by: Vec::new(),
    }
}

fn thread(
    comments: Vec<AdoComment>,
    status: AdoThreadStatus,
    anchor: Option<AdoThreadAnchor>,
    url: &str,
) -> Option<AdoThread> {
    let (first, last) = (comments.first()?, comments.last()?);
    Some(AdoThread {
        id: first.id,
        status,
        anchor,
        system: false,
        published_at: first.published_at.clone(),
        updated_at: last.updated_at.clone(),
        iterations: None,
        web_url: url.to_owned(),
        comments,
    })
}

/// A comment on the whole pull request can't be resolved on GitHub: its status stays unknown.
fn threads(pull: &Value) -> Vec<AdoThread> {
    let alone = |node: &Value, at: &str| {
        let said = !text(&node["body"]).trim().is_empty() && node[at].is_string();
        said.then(|| thread(vec![comment(node, 0, at)], AdoThreadStatus::Unknown, None, text(&node["url"])))?
    };
    let on_lines = nodes(pull.get("reviewThreads")).filter_map(|t| {
        // The person's own words that are not sent yet are nobody's to see here.
        let said: Vec<&Value> = nodes(t.get("comments")).filter(|c| c["state"] != "PENDING").collect();
        let first = said.first()?;
        let line = |now: &str, then: &str| t[now].as_u64().or_else(|| t[then].as_u64()).map(|l| (l.max(1) - 1) as u32);
        let range = line("line", "originalLine").map(|end_line| AdoLineRange {
            line: line("startLine", "originalStartLine").unwrap_or(end_line).min(end_line),
            col: 0,
            end_line,
            end_col: 0,
        });
        let left = t["diffSide"] == "LEFT";
        let anchor = AdoThreadAnchor {
            path: text(&t["path"]).to_owned(),
            right: range.filter(|_| !left),
            left: range.filter(|_| left),
        };
        let status = if t["isResolved"] == true { AdoThreadStatus::Fixed } else { AdoThreadStatus::Active };
        let root = id(first);
        let comments =
            said.iter().enumerate().map(|(i, c)| comment(c, if i == 0 { 0 } else { root }, "createdAt")).collect();
        thread(comments, status, Some(anchor), text(&first["url"]))
    });
    nodes(pull.get("comments"))
        .filter_map(|c| alone(c, "createdAt"))
        .chain(nodes(pull.get("reviews")).filter_map(|r| alone(r, "submittedAt")))
        .chain(on_lines)
        .collect()
}

fn pull_request(pull: &Value) -> WorkPullRequest {
    let status = match text(&pull["state"]) {
        "MERGED" => AdoPrStatus::Completed,
        "CLOSED" => AdoPrStatus::Abandoned,
        _ => AdoPrStatus::Active,
    };
    WorkPullRequest {
        host: WorkHost::GitHub,
        pr: AdoPrSummary {
            id: number(pull),
            title: mask(text(&pull["title"])),
            author: identity(&pull["author"]),
            source_branch: text(&pull["headRefName"]).to_owned(),
            target_branch: text(&pull["baseRefName"]).to_owned(),
            status,
            is_draft: pull["isDraft"] == true,
            merge_status: None,
            created_at: text(&pull["createdAt"]).to_owned(),
            closed_at: owned(&pull["closedAt"]),
            reviewers: Vec::new(),
            labels: Vec::new(),
            web_url: text(&pull["url"]).to_owned(),
        },
        merged_by: pull.get("mergedBy").and_then(name_of),
        votes: votes(pull),
        threads: threads(pull),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answer() -> Value {
        serde_json::from_str(include_str!("github.fixture.json")).unwrap()
    }

    #[test]
    fn a_pull_request_tells_who_opened_reviewed_and_merged_it() {
        let answer = answer();
        assert_eq!(answer.get("viewer").and_then(name_of).as_deref(), Some("Noor Bakr"));
        let all = found(&answer, "CRT-733");
        // 41 only mentions the ticket beside its own; 38 was opened from the ticket's branch.
        assert_eq!(all.iter().map(number).collect::<Vec<_>>(), [36, 38]);

        let read = pull_request(&all[0]);
        assert_eq!((read.pr.status, read.pr.author.display_name.as_str()), (AdoPrStatus::Completed, "Ida Holm"));
        assert_eq!((read.pr.target_branch.as_str(), read.merged_by.as_deref()), ("main", Some("Noor Bakr")));
        assert_eq!(read.pr.closed_at.as_deref(), Some("2024-03-06T09:00:00Z"));
        let votes: Vec<_> = read.votes.iter().map(|v| (v.who.as_str(), v.vote)).collect();
        assert_eq!(votes, [("Noor Bakr", -5), ("Noor Bakr", 0), ("Noor Bakr", 10)]);
        assert_eq!(pull_request(&all[1]).pr.status, AdoPrStatus::Abandoned);
    }

    #[test]
    fn comments_have_their_file_and_line_and_drafts_stay_out() {
        let read = pull_request(&found(&answer(), "CRT-733")[0]);
        let said: Vec<_> = read
            .threads
            .iter()
            .map(|t| {
                let at = t.anchor.as_ref().map(|a| (a.path.as_str(), a.right.map(|r| r.line), a.left.map(|r| r.line)));
                (t.comments[0].content.as_str(), t.status, at, t.comments.len())
            })
            .collect();
        assert_eq!(
            said,
            [
                ("Is the time the shop's own?", AdoThreadStatus::Unknown, None, 1),
                ("Two things to change.", AdoThreadStatus::Unknown, None, 1),
                ("Name the hour.", AdoThreadStatus::Fixed, Some(("src/orders.ts", Some(41), None)), 2),
                ("Why was this taken out?", AdoThreadStatus::Active, Some(("src/hours.ts", None, Some(6))), 1),
            ]
        );
        assert_eq!(read.threads[2].web_url, "https://github.com/example/orders/pull/36#discussion_r501");
        // An account that is gone.
        assert_eq!(read.threads[2].comments[1].author.display_name, "ghost");
        assert_eq!(read.threads[2].comments[1].parent_id, 501);
    }

    #[test]
    fn commits_of_a_pull_request_are_told_with_its_branch() {
        let all = commits(&found(&answer(), "CRT-733")[0], "IDA@example.test");
        assert_eq!(all.len(), 1);
        assert_eq!((all[0].subject.as_str(), all[0].own), ("Refuse late orders", true));
        assert_eq!(all[0].branch.as_deref(), Some("feature/CRT-733-late"));
    }

    #[test]
    fn one_question_asks_for_the_ticket_and_its_branches() {
        let (query, variables) = search("example/orders", "CRT-733", &["origin/fix/late".into(), "b\"x".into()]);
        assert_eq!(variables["text"], "repo:example/orders is:pr \"CRT-733\"");
        assert_eq!((&variables["b0"], &variables["b1"]), (&json!("fix/late"), &json!("b\"x")));
        assert!(query.contains("$b1: String!") && query.contains("b1: pullRequests(headRefName: $b1"));
        assert_eq!(query.matches('{').count(), query.matches('}').count());
        assert_eq!(squashed("Refuse late orders (#36)"), Some(36));
        assert_eq!((squashed("Refuse (late) orders"), squashed("See #36")), (None, None));
    }
}
