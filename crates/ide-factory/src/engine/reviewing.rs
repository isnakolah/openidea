//! The person's review of somebody else's pull request. It is a card on the board, but no work of
//! the team: the host reads the pull request and checks it out, the Reviewer drafts comments, and
//! the person picks, changes and sends them with their vote. Nothing reaches the pull request
//! before that. Afterwards the card follows its threads until it is merged.

use super::comments::{self, Found};
use super::work::{self, enter};
use super::{Change, outside, talk};
use crate::model::*;
use crate::policy;
use crate::repositories::elsewhere;
use crate::state::{EffectKind, PullRequestReading, ReviewCheckout, State, TaskRecord};
use ide_core::{IdeError, IdeResult};

/// A pull request whose author asked for the person's review.
#[derive(Clone, Debug, PartialEq)]
pub struct ReviewRequest {
    pub id: u32,
    pub url: String,
    pub title: String,
    pub author: String,
    pub source: String,
    pub target: String,
}

const REVIEWER: &str = "Reviewer";

/// The card of home's pull request `number`, also one that is set aside or over.
pub fn card_of(state: &State, number: u32) -> Option<u32> {
    card_in(state, None, number)
}

/// The card of pull request `number` of `repository`. Another repository has one of the same number.
pub fn card_in(state: &State, repository: Option<&str>, number: u32) -> Option<u32> {
    let of = |t: &&TaskRecord| {
        elsewhere(t.card.repository.as_deref()) == elsewhere(repository)
            && t.review.as_ref().is_some_and(|r| r.id == number)
    };
    state.tasks.values().find(of).map(|t| t.card.id)
}

/// The cards whose pull request is read again now and then.
pub fn followed(state: &State) -> Vec<u32> {
    let open = |t: &&TaskRecord| t.review.as_ref().is_some_and(|r| r.state == PullRequestState::Open);
    state.tasks.values().filter(|t| !t.is_aside()).filter(open).map(|t| t.card.id).collect()
}

/// Home's pull requests that ask for the person's review now; each gets a card once.
pub fn asked(c: &mut Change<'_>, requests: Vec<ReviewRequest>) -> IdeResult<()> {
    asked_in(c, None, requests)
}

/// [`asked`] in `repository`.
pub fn asked_in(c: &mut Change<'_>, repository: Option<&str>, requests: Vec<ReviewRequest>) -> IdeResult<()> {
    for request in requests {
        if card_in(c.state, repository, request.id).is_none() {
            let text = format!("{} asked for your review of pull request `{}`.", request.author, request.id);
            let id = create(c, repository, request);
            talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
        }
    }
    Ok(())
}

pub(super) fn apply(c: &mut Change<'_>, action: FactoryAction) -> IdeResult<()> {
    use FactoryAction as A;
    match action {
        A::StartReview { pull_request } => start(c, pull_request),
        A::ReadReviewAgain { task } => read_again(c, task),
        A::StopReview { task } => stop(c, task),
        A::DraftReview { task, summary, findings } => draft(c, task, &summary, findings),
        A::EditFinding { task, finding, change } => edit(c, task, &finding, change),
        A::AddFinding { task, finding } => add(c, task, finding),
        A::SetReviewVote { task, vote } => {
            drafts(c, task)?.vote = vote;
            Ok(())
        }
        A::SendReview { task } => send(c, task),
        _ => Err(IdeError::internal("This is no action of a review")),
    }
}

fn create(c: &mut Change<'_>, repository: Option<&str>, request: ReviewRequest) -> u32 {
    let id = c.state.next_task.max(c.state.tasks.keys().max().map_or(1, |m| m + 1));
    c.state.next_task = id + 1;
    let mut task = TaskRecord::new(id, &request.title, c.now_ms);
    task.card.order = c.state.tasks.values().map(|t| t.card.order).max().unwrap_or(0) + 1;
    task.card.repository = elsewhere(repository).map(str::to_owned);
    enter(&mut task, TaskState::Review, c.now_ms);
    task.review = Some(PullRequestReview {
        provider: "azureDevOps".into(),
        id: request.id,
        url: request.url,
        title: request.title,
        author: request.author,
        description: String::new(),
        source: request.source,
        target: request.target,
        commit: None,
        base: None,
        state: PullRequestState::Open,
        stage: ReviewStage::Reading,
        ticket: None,
        ticket_status: None,
        files: 0,
        added: 0,
        removed: 0,
        findings: Vec::new(),
        vote: ReviewVote::ApproveWithSuggestions,
        sent_ms: None,
        sent_vote: None,
        reviewers: Vec::new(),
        approvals_needed: 0,
        build: None,
        work_item: None,
        threads: Vec::new(),
        problem: None,
    });
    show(&mut task);
    c.state.tasks.insert(id, task);
    c.effect(Some(id), EffectKind::PrepareReview { ask: true });
    c.touch(id);
    c.task = Some(id);
    id
}

fn start(c: &mut Change<'_>, number: u32) -> IdeResult<()> {
    if let Some(id) = card_of(c.state, number) {
        c.task = Some(id);
        return if work::get(c.state, id)?.is_aside() { work::take_back(c, id) } else { Ok(()) };
    }
    // The host fills in the rest as soon as it has read it.
    create(
        c,
        None,
        ReviewRequest {
            id: number,
            url: String::new(),
            title: format!("Pull request {number}"),
            author: String::new(),
            source: String::new(),
            target: String::new(),
        },
    );
    Ok(())
}

fn of<'c>(c: &'c mut Change<'_>, id: u32) -> IdeResult<&'c mut PullRequestReview> {
    c.touch(id);
    c.task = Some(id);
    let task = work::get_mut(c.state, id)?;
    task.review.as_mut().ok_or_else(|| IdeError::invalid(format!("#{id} is not a review of a pull request")))
}

/// The review while its comments are still drafts.
fn drafts<'c>(c: &'c mut Change<'_>, id: u32) -> IdeResult<&'c mut PullRequestReview> {
    let review = of(c, id)?;
    match review.stage {
        ReviewStage::Reading | ReviewStage::Drafted => Ok(review),
        ReviewStage::Sending => Err(IdeError::unavailable("The review is being sent. Try again in a moment.")),
        ReviewStage::Sent => Err(IdeError::invalid("This review was sent. Write on the pull request instead.")),
    }
}

/// Keeps the card's copy in step with the review.
fn show(task: &mut TaskRecord) {
    let Some(r) = &task.review else { return };
    let count = |n: usize| n as u32;
    let unsent = || r.findings.iter().filter(|f| f.thread.is_none());
    let is_open = |t: &&PullRequestThread| {
        matches!(t.state, TaskThreadStatus::Active | TaskThreadStatus::Pending)
            && t.comments.first().is_some_and(|c| c.me)
    };
    let own = || r.threads.iter().filter(is_open);
    task.card.title.clone_from(&r.title);
    task.card.review = Some(ReviewCard {
        pull_request: r.id,
        author: r.author.clone(),
        url: r.url.clone(),
        stage: r.stage,
        drafted: count(unsent().count()),
        kept: count(unsent().filter(|f| f.keep).count()),
        sent: count(r.findings.iter().filter(|f| f.thread.is_some()).count()),
        open: count(own().count()),
        replied: count(own().filter(|t| t.comments.last().is_some_and(|c| !c.me)).count()),
        vote: r.sent_vote,
        state: r.state,
    });
}

/// The pull request's threads as comments of the card: the person answers and settles them as
/// those of any task ([`comments`]). A like is kept: this reading does not say whose likes there are.
fn as_comments(task: &TaskRecord) -> Vec<Found> {
    let Some(review) = &task.review else { return Vec::new() };
    let of = |thread: &PullRequestThread, k: &PullRequestComment| comments::thread_id(review.id, thread.id, k.id);
    let found = review.threads.iter().filter_map(|t| {
        let (first, rest) = t.comments.split_first()?;
        let id = of(t, first);
        let replies = rest.iter().map(|k| TaskCommentReply {
            id: of(t, k),
            author: if k.me { "You".into() } else { k.author.clone() },
            role: None,
            at_ms: k.at_ms,
            text: k.text.clone(),
            own: k.me,
        });
        Some(Found {
            liked: task.comments.iter().any(|k| k.id == id && k.liked),
            id,
            author: first.author.clone(),
            at_ms: first.at_ms,
            text: first.text.clone(),
            url: Some(t.url.clone()),
            path: t.path.clone(),
            line: t.line,
            thread: Some(t.state),
            replies: replies.collect(),
            own: first.me,
            names_you: false,
        })
    });
    found.collect()
}

/// Keeps the card's comments in step with the threads that were read.
fn follow(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let found = c.state.tasks.get(&id).map(as_comments).unwrap_or_default();
    comments::sync(c, id, TaskCommentSource::PullRequest, found)
}

/// The person answered, settled, changed or deleted a comment of `thread` on the card.
pub(super) fn wrote(task: &mut TaskRecord, thread: u32) {
    let Some(review) = task.review.as_mut() else { return };
    let of_thread = |k: &&TaskComment| comments::thread_of(&k.id).is_some_and(|(_, t, _)| t == thread);
    let Some(k) = task.comments.iter().find(of_thread) else {
        review.threads.retain(|t| t.id != thread);
        return show(task);
    };
    let at = review.threads.iter().position(|t| t.id == thread);
    let said = |id: &str, author: &str, me: bool, text: &str, at_ms: Option<f64>| {
        let (_, _, id) = comments::thread_of(id)?;
        let before = at.and_then(|at| review.threads[at].comments.iter().find(|c| c.id == id));
        let author = before.map_or(author, |c| &c.author).to_owned();
        Some(PullRequestComment { id, author, me, text: text.to_owned(), at_ms })
    };
    let first = said(&k.id, &k.author, k.own, &k.text, k.at_ms);
    let replies = k.replies.iter().filter_map(|r| said(&r.id, &r.author, r.own, &r.text, r.at_ms));
    let comments: Vec<PullRequestComment> = first.into_iter().chain(replies).collect();
    let state = k.thread.unwrap_or(TaskThreadStatus::Active);
    match at {
        Some(at) => (review.threads[at].state, review.threads[at].comments) = (state, comments),
        None => review.threads.push(PullRequestThread {
            id: thread,
            state,
            path: k.path.clone(),
            line: k.line,
            url: k.url.clone().unwrap_or_default(),
            comments,
        }),
    }
    show(task);
}

fn show_card(c: &mut Change<'_>, id: u32) {
    if let Some(task) = c.state.tasks.get_mut(&id) {
        show(task);
    }
}

/// What the pull request says now. The commit stays the one the review was read at: a newer one that
/// was only noticed is not read yet, and the vote would be about it.
fn take_in(review: &mut PullRequestReview, reading: PullRequestReading) {
    review.url = reading.url;
    review.title = reading.title;
    review.author = reading.author;
    review.description = reading.description;
    review.source = reading.source;
    review.target = reading.target;
    review.state = reading.state;
    if reading.ticket.is_some() {
        review.ticket = reading.ticket;
        review.ticket_status = reading.ticket_status;
    }
    review.reviewers = reading.reviewers;
    review.approvals_needed = reading.approvals_needed;
    review.build = reading.build;
    review.work_item = reading.work_item;
    review.threads = reading.threads;
}

/// The host read the pull request and checked it out.
pub(super) fn prepared(
    c: &mut Change<'_>,
    id: u32,
    reading: PullRequestReading,
    checkout: ReviewCheckout,
    ask: bool,
) -> IdeResult<()> {
    let review = of(c, id)?;
    // Drafts that come back without a new reading, and a review on its way out, are about the commit
    // they were written for.
    let stays = review.stage == ReviewStage::Sending || !ask && review.stage != ReviewStage::Sent;
    if review.commit.is_none() || !stays {
        review.commit.clone_from(&reading.commit);
        review.base = checkout.base;
        review.files = checkout.files;
        review.added = checkout.added;
        review.removed = checkout.removed;
    }
    take_in(review, reading);
    review.problem = None;
    let open = review.state == PullRequestState::Open;
    // The person may have sent it in the meantime.
    let ask = ask && matches!(review.stage, ReviewStage::Reading | ReviewStage::Drafted);
    let number = review.id;
    let task = work::get_mut(c.state, id)?;
    let made = task.workspace.path.is_none();
    task.workspace = checkout.workspace;
    let aside = task.is_aside();
    let branch = task.workspace.branch.clone().filter(|_| made && !aside && open);
    show(task);
    follow(c, id)?;
    if let Some(branch) = branch {
        let text = format!("Worktree `{}` made on `{branch}`.", folder(work::get(c.state, id)?, number));
        talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    }
    if !open {
        over(c, id);
    } else if aside {
        drop_checkout(c, id);
    } else if ask {
        ask_reviewer(c, id)?;
    }
    Ok(())
}

/// The folder its files are in, as the host named it: `pr-8790`, `pr-orders-12`.
fn folder(task: &TaskRecord, number: u32) -> String {
    let ours = |name: &String| name.starts_with("pr-") && name.ends_with(&format!("-{number}"));
    let path = task.workspace.path.iter().flat_map(|p| p.0.components());
    path.map(|part| part.as_os_str().to_string_lossy().into_owned())
        .find(ours)
        .unwrap_or_else(|| format!("pr-{number}"))
}

fn ask_reviewer(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let there = c.state.members.iter().any(|m| m.role == Role::Reviewer && m.state != MemberState::Gone);
    let review = drafts(c, id)?;
    let text = format!(
        "Read pull request `{}` before the person does: {}, by {}. Draft what you would comment.",
        review.id, review.title, review.author
    );
    review.stage = if there { ReviewStage::Reading } else { ReviewStage::Drafted };
    show_card(c, id);
    if !there {
        let text = "There is no Reviewer on the team, so nobody read it first. You can write comments of your own.";
        talk::say(c, Some(id), MessageKind::Notice, "Factory", text);
        return Ok(());
    }
    let message = talk::say(c, Some(id), MessageKind::Handoff, "Factory", &text);
    let (member, reason) = talk::pick(c.state, Role::Reviewer, Some(id), "Factory");
    talk::send(c, &message, REVIEWER, member.as_deref(), DeliveryState::Queued, reason);
    Ok(())
}

fn read_again(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let review = drafts(c, id)?;
    review.stage = ReviewStage::Reading;
    review.problem = None;
    show_card(c, id);
    if !c.pending(Some(id), |k| matches!(k, EffectKind::PrepareReview { .. })) {
        c.effect(Some(id), EffectKind::PrepareReview { ask: true });
    }
    Ok(())
}

/// The Reviewer's drafts. What the person wrote or changed is theirs and stays.
fn draft(c: &mut Change<'_>, id: u32, summary: &str, findings: Vec<NewFinding>) -> IdeResult<()> {
    let author = c.author();
    if of(c, id)?.state != PullRequestState::Open {
        answered(c, id, &author, "The pull request is closed, so nothing is drafted.");
        c.next = Some("The pull request was closed meanwhile. Stop here.".into());
        return Ok(());
    }
    if summary.trim().is_empty() {
        return Err(IdeError::invalid("Say in `summary` what the change does and whether it holds."));
    }
    let findings = findings.into_iter().map(checked).collect::<IdeResult<Vec<_>>>()?;
    let review = drafts(c, id)?;
    review.findings.retain(|f| f.own || f.edited || f.thread.is_some());
    let theirs: Vec<(Option<String>, Option<u32>)> =
        review.findings.iter().filter(|f| f.edited).map(|f| (f.path.clone(), f.line)).collect();
    let mut counts = [0usize; 3];
    for f in findings {
        if f.path.is_some() && theirs.contains(&(f.path.clone(), f.line)) {
            continue;
        }
        counts[f.tag as usize] += 1;
        let next = next_id(review);
        // A question may be nothing at all: the person decides whether it is worth asking.
        let keep = f.tag != ReviewTag::Question;
        review.findings.push(finding(next, f, keep, false));
    }
    review.stage = ReviewStage::Drafted;
    review.problem = None;
    show_card(c, id);
    talk::say(c, Some(id), MessageKind::Text, &author, summary.trim());
    let words = [("must fix", "must fix"), ("suggestion", "suggestions"), ("question", "questions")];
    let parts: Vec<String> = counts
        .into_iter()
        .zip(words)
        .filter(|(n, _)| *n > 0)
        .map(|(n, (one, many))| super::view::digits(n, one, many))
        .collect();
    let text = if parts.is_empty() {
        "Pre-review done. I found nothing to point out.".to_owned()
    } else {
        format!(
            "Pre-review done: {}. I drafted a comment for each. Pick the ones to send, and change any of them first.",
            super::view::listed(&parts)
        )
    };
    answered(c, id, &author, &text);
    c.next = Some("Nothing is on the pull request: the person picks what they send. Stop here.".into());
    Ok(())
}

/// Says `text` in the review's conversation and closes the requests to read it.
fn answered(c: &mut Change<'_>, id: u32, author: &str, text: &str) {
    let reply = talk::say(c, Some(id), MessageKind::Text, author, text);
    let asked: Vec<String> = c
        .state
        .messages
        .iter()
        .filter(|m| m.task == Some(id) && m.author == "Factory" && m.kind == MessageKind::Handoff)
        .map(|m| m.id.clone())
        .collect();
    for message in asked {
        talk::answer(c, &message, author, &reply);
    }
}

/// A comment as it may be posted: with words, and on a file of the repository or none.
fn checked(f: NewFinding) -> IdeResult<NewFinding> {
    let text = f.text.trim().to_owned();
    if text.is_empty() {
        return Err(IdeError::invalid("The comment is empty"));
    }
    let path = match f.path.as_deref().map(str::trim).filter(|p| !p.is_empty()) {
        Some(p) => Some(
            policy::plain_path(p).ok_or_else(|| IdeError::invalid(format!("{p} is not a file of the repository")))?,
        ),
        None => None,
    };
    let why = f.why.map(|w| w.trim().to_owned()).filter(|w| !w.is_empty());
    Ok(NewFinding { line: f.line.filter(|_| path.is_some()), path, text, tag: f.tag, why })
}

fn next_id(review: &PullRequestReview) -> String {
    let last = review.findings.iter().filter_map(|f| f.id.strip_prefix('f')?.parse::<u32>().ok()).max();
    format!("f{}", last.unwrap_or(0) + 1)
}

fn finding(id: String, f: NewFinding, keep: bool, own: bool) -> ReviewFinding {
    ReviewFinding {
        id,
        path: f.path,
        line: f.line,
        text: f.text,
        tag: f.tag,
        why: f.why,
        keep,
        own,
        edited: false,
        thread: None,
    }
}

fn edit(c: &mut Change<'_>, id: u32, finding: &str, change: FindingChange) -> IdeResult<()> {
    let review = drafts(c, id)?;
    let f = review
        .findings
        .iter_mut()
        .find(|f| f.id == finding)
        .ok_or_else(|| IdeError::not_found("This comment is no longer among the drafts"))?;
    // Part of a review that was cut off while it was sent.
    if f.thread.is_some() {
        return Err(IdeError::invalid("This comment is on the pull request already"));
    }
    if let Some(text) = change.text {
        let text = text.trim();
        if text.is_empty() {
            return Err(IdeError::invalid("The comment is empty"));
        }
        if text != f.text {
            f.text = text.to_owned();
            f.edited = !f.own;
        }
    }
    if let Some(tag) = change.tag.filter(|t| *t != f.tag) {
        f.tag = tag;
        f.edited = !f.own;
    }
    f.keep = change.keep.unwrap_or(f.keep);
    show_card(c, id);
    Ok(())
}

fn add(c: &mut Change<'_>, id: u32, new: NewFinding) -> IdeResult<()> {
    let new = checked(new)?;
    let review = drafts(c, id)?;
    let next = next_id(review);
    review.findings.push(finding(next.clone(), new, true, true));
    show_card(c, id);
    c.made = Some(next);
    Ok(())
}

fn send(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let review = drafts(c, id)?;
    if review.state != PullRequestState::Open {
        return Err(IdeError::invalid(format!("Pull request {} is closed", review.id)));
    }
    if review.commit.is_none() {
        return Err(IdeError::unavailable("The pull request has not been read yet"));
    }
    review.stage = ReviewStage::Sending;
    review.problem = None;
    show_card(c, id);
    c.effect(Some(id), EffectKind::SendReview);
    Ok(())
}

/// One comment is on the pull request. Told one by one, so that a review that is cut off halfway
/// goes on where it was.
pub fn posted(c: &mut Change<'_>, id: u32, finding: &str, thread: u32) -> IdeResult<()> {
    let review = of(c, id)?;
    if let Some(f) = review.findings.iter_mut().find(|f| f.id == finding) {
        f.thread = Some(thread);
    }
    let number = review.id;
    outside::went_out(c.state, || format!("A comment was posted on pull request {number}"));
    show_card(c, id);
    Ok(())
}

pub(super) fn sent(c: &mut Change<'_>, id: u32, reading: PullRequestReading) -> IdeResult<()> {
    let now = c.now_ms;
    let review = of(c, id)?;
    take_in(review, reading);
    review.stage = ReviewStage::Sent;
    review.sent_ms = Some(now);
    review.sent_vote = Some(review.vote);
    for f in review.findings.iter_mut().filter(|f| f.thread.is_none()) {
        f.keep = false;
    }
    let count = review.findings.iter().filter(|f| f.thread.is_some()).count();
    let number = review.id;
    let voted = match review.vote {
        ReviewVote::Approve => "Approve",
        ReviewVote::ApproveWithSuggestions => "Approve with Suggestions",
        ReviewVote::WaitForAuthor => "Wait for the Author",
        ReviewVote::Reject => "Reject",
    };
    let open = review.state == PullRequestState::Open;
    outside::went_out(c.state, || format!("A review was sent to pull request {number}"));
    show_card(c, id);
    follow(c, id)?;
    let text = match count {
        0 => format!("You voted {voted}."),
        n => format!("Sent {} and voted {voted}.", super::view::digits(n, "comment", "comments")),
    };
    talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    if !open {
        over(c, id);
    } else if work::get(c.state, id)?.workspace.path.is_some() {
        let folder = folder(work::get(c.state, id)?, number);
        let text = format!("Worktree `{folder}` is kept until the pull request is merged.");
        talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    }
    Ok(())
}

/// Reading or sending did not work. The drafts stay, and what is posted already stays posted.
pub(super) fn failed(c: &mut Change<'_>, id: u32, reason: &str) -> IdeResult<()> {
    let review = of(c, id)?;
    if review.stage != ReviewStage::Sent {
        review.stage = ReviewStage::Drafted;
    }
    review.problem = Some(reason.trim().to_owned());
    show_card(c, id);
    Ok(())
}

/// The pull request as it is now.
pub fn seen(c: &mut Change<'_>, id: u32, reading: PullRequestReading) -> IdeResult<()> {
    let task = work::get_mut(c.state, id)?;
    let Some(review) = task.review.as_mut() else { return Ok(()) };
    let was_open = review.state == PullRequestState::Open;
    take_in(review, reading);
    let open = review.state == PullRequestState::Open;
    show(task);
    follow(c, id)?;
    if was_open && !open {
        over(c, id);
    }
    Ok(())
}

fn over(c: &mut Change<'_>, id: u32) {
    let now = c.now_ms;
    let Some(task) = c.state.tasks.get_mut(&id) else { return };
    enter(task, TaskState::Done, now);
    let Some(review) = &task.review else { return };
    let how = if review.state == PullRequestState::Merged { "merged" } else { "abandoned" };
    let text = format!("Pull request `{}` was {how}.", review.id);
    talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    drop_checkout(c, id);
}

fn drop_checkout(c: &mut Change<'_>, id: u32) {
    let there = c.state.tasks.get(&id).is_some_and(|t| t.workspace.path.is_some());
    if there && !c.pending(Some(id), |k| *k == EffectKind::DropReview) {
        c.effect(Some(id), EffectKind::DropReview);
    }
}

fn stop(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    if of(c, id)?.stage == ReviewStage::Sending {
        return Err(IdeError::unavailable("The review is being sent. Try again in a moment."));
    }
    c.drop_pending(Some(id), |k| matches!(k, EffectKind::PrepareReview { .. }));
    work::set_aside(c, id, "You stopped reviewing it")?;
    drop_checkout(c, id);
    Ok(())
}

/// Back on the board, after [`work::take_back`] cleared its hold.
pub(super) fn taken_back(c: &mut Change<'_>, id: u32) {
    let now = c.now_ms;
    let Some(task) = c.state.tasks.get_mut(&id) else { return };
    let Some(review) = &task.review else { return };
    let open = review.state == PullRequestState::Open;
    let ask = review.stage == ReviewStage::Reading;
    enter(task, if open { TaskState::Review } else { TaskState::Done }, now);
    c.drop_pending(Some(id), |k| *k == EffectKind::DropReview);
    if open {
        c.effect(Some(id), EffectKind::PrepareReview { ask });
    }
    c.touch(id);
}

/// The line of its card.
pub(super) fn line(card: &ReviewCard) -> String {
    let comments = |n: u32| super::view::digits(n as usize, "comment", "comments");
    match card.state {
        PullRequestState::Merged => return "Merged".into(),
        PullRequestState::Abandoned => return "Abandoned".into(),
        PullRequestState::Open => {}
    }
    let asks = if card.author.is_empty() {
        // Nothing of it was read yet.
        let reading = card.stage == ReviewStage::Reading;
        if reading { "Reading the pull request" } else { "The pull request could not be read" }.to_owned()
    } else {
        format!("{} asks for your review", card.author)
    };
    match card.stage {
        ReviewStage::Reading => asks,
        ReviewStage::Drafted => match card.drafted {
            0 => asks,
            1 => format!("{asks}. 1 comment is drafted"),
            n => format!("{asks}. {n} comments are drafted"),
        },
        ReviewStage::Sending => format!("Sending {}", comments(card.kept)),
        ReviewStage::Sent if card.replied > 0 => format!("{} answered", comments(card.replied)),
        ReviewStage::Sent if card.sent > 0 => format!("You sent {}. {} has them", comments(card.sent), card.author),
        ReviewStage::Sent => "You voted".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::HOME;
    use crate::engine::comments::{Place, Sent};
    use crate::engine::tests::{check, member, new_task, project};
    use crate::engine::{members_of, outcome, settle};
    use crate::setup::default_team;
    use crate::state::Actor;
    use crate::state::{Effect, EffectOutcome};

    /// The engine beside a host whose steps the test ends itself.
    struct World {
        state: State,
        now: f64,
        effects: Vec<Effect>,
    }

    impl World {
        fn new() -> Self {
            let mut state = project(1, 1);
            state.team = default_team();
            state.members = members_of(&state.team, &state.limits);
            Self { state, now: 1e12, effects: vec![] }
        }

        fn change<R>(&mut self, actor: &Actor, f: impl FnOnce(&mut Change<'_>) -> IdeResult<R>) -> IdeResult<R> {
            self.now += 1000.0;
            let mut after = self.state.clone();
            let mut c = Change::new(&mut after, actor, self.now);
            c.open.clone_from(&self.effects);
            let result = f(&mut c)?;
            settle(&mut c);
            let (effects, dropped) = (std::mem::take(&mut c.effects), std::mem::take(&mut c.dropped));
            self.effects.retain(|e| !dropped.contains(&e.id));
            for (task, kind) in effects {
                let id = format!("e{}-{}", self.now, self.effects.len());
                self.effects.push(Effect {
                    id,
                    kind,
                    task,
                    at_ms: self.now,
                    attempts: 1,
                    started_ms: None,
                    interrupted: false,
                    due_ms: 0.0,
                });
            }
            self.state = after;
            check(&self.state);
            Ok(result)
        }

        fn act(&mut self, actor: &Actor, action: FactoryAction) -> IdeResult<()> {
            policy::check(&self.state, actor, &action)?;
            self.change(actor, |c| crate::engine::apply(c, action))
        }

        fn you(&mut self, action: FactoryAction) -> IdeResult<()> {
            self.act(&Actor::Person, action)
        }

        fn by(&mut self, name: &str, action: FactoryAction) -> IdeResult<()> {
            let actor = member(&self.state, name);
            self.act(&actor, action)
        }

        fn end(&mut self, like: impl Fn(&EffectKind) -> bool, how: EffectOutcome) {
            let at = self.effects.iter().position(|e| like(&e.kind)).expect("the host has nothing like this to do");
            let effect = self.effects.remove(at);
            let gave_up = matches!(how, EffectOutcome::Failed { .. });
            self.change(&Actor::Host, |c| outcome(c, &effect, how, gave_up)).unwrap();
        }

        fn has(&self, like: impl Fn(&EffectKind) -> bool) -> bool {
            self.effects.iter().any(|e| like(&e.kind))
        }

        fn review(&self, id: u32) -> &PullRequestReview {
            self.state.tasks[&id].review.as_ref().unwrap()
        }

        fn card(&self, id: u32) -> &ReviewCard {
            self.state.tasks[&id].card.review.as_ref().unwrap()
        }

        /// The card of a request that was read, with the Reviewer asked.
        fn asked(&mut self) -> u32 {
            self.change(&Actor::Host, |c| asked(c, vec![request(8790)])).unwrap();
            self.end(is_prepare, prepared_with(reading()));
            card_of(&self.state, 8790).unwrap()
        }

        fn drafted(&mut self) -> u32 {
            let id = self.asked();
            self.by("Reviewer", drafts_of(id)).unwrap();
            id
        }
    }

    fn is_prepare(k: &EffectKind) -> bool {
        matches!(k, EffectKind::PrepareReview { .. })
    }

    fn is_send(k: &EffectKind) -> bool {
        *k == EffectKind::SendReview
    }

    fn request(id: u32) -> ReviewRequest {
        ReviewRequest {
            id,
            url: format!("https://example.test/pullrequest/{id}"),
            title: "Show allergens on the menu".into(),
            author: "Noor Bakr".into(),
            source: "feature/CRT-752-menu-allergens".into(),
            target: "main".into(),
        }
    }

    fn reading() -> PullRequestReading {
        PullRequestReading {
            url: "https://example.test/pullrequest/8790".into(),
            title: "Show allergens on the menu".into(),
            author: "Noor Bakr".into(),
            description: "Each dish gets a list of allergens.".into(),
            source: "feature/CRT-752-menu-allergens".into(),
            target: "main".into(),
            commit: Some("c1".into()),
            state: PullRequestState::Open,
            ticket: None,
            ticket_status: None,
            reviewers: vec![PullRequestReviewer { name: "Me".into(), me: true, required: true, vote: None }],
            approvals_needed: 2,
            build: None,
            work_item: None,
            threads: vec![],
        }
    }

    fn prepared_with(reading: PullRequestReading) -> EffectOutcome {
        EffectOutcome::ReviewPrepared {
            reading: Box::new(reading),
            checkout: ReviewCheckout {
                workspace: Workspace {
                    state: WorkspaceState::Ready,
                    path: Some(ide_core::IpcPath("/copies/pr-8790".into())),
                    branch: Some("feature/CRT-752-menu-allergens".into()),
                    note: None,
                    running: None,
                    on: None,
                },
                base: Some("b1".into()),
                files: 6,
                added: 142,
                removed: 18,
            },
        }
    }

    fn new(path: &str, line: u32, tag: ReviewTag) -> NewFinding {
        NewFinding { path: Some(path.into()), line: Some(line), text: format!("About {path}"), tag, why: None }
    }

    fn drafts_of(task: u32) -> FactoryAction {
        FactoryAction::DraftReview {
            task,
            summary: "It holds, but for one dish.".into(),
            findings: vec![
                new("src/Menu.cs", 40, ReviewTag::MustFix),
                new("src/Dish.cs", 17, ReviewTag::Suggestion),
                new("menu.http", 11, ReviewTag::Question),
            ],
        }
    }

    fn change(keep: Option<bool>, text: Option<&str>, tag: Option<ReviewTag>) -> FindingChange {
        FindingChange { keep, text: text.map(Into::into), tag }
    }

    fn edit_of(task: u32, finding: &str, change: FindingChange) -> FactoryAction {
        FactoryAction::EditFinding { task, finding: finding.into(), change }
    }

    fn thread(id: u32, me: bool) -> PullRequestThread {
        PullRequestThread {
            id,
            state: TaskThreadStatus::Active,
            path: None,
            line: None,
            url: String::new(),
            comments: vec![PullRequestComment {
                id: 1,
                author: if me { "Me" } else { "Ida Holm" }.into(),
                me,
                text: "Look".into(),
                at_ms: None,
            }],
        }
    }

    #[test]
    fn a_request_becomes_one_card_that_the_reviewer_reads_and_nobody_builds() {
        let mut w = World::new();
        let id = w.asked();
        w.change(&Actor::Host, |c| asked(c, vec![request(8790)])).unwrap();
        assert_eq!(w.state.tasks.len(), 1);
        let task = &w.state.tasks[&id];
        assert_eq!(task.card.state, TaskState::Review);
        assert!(task.is_mirror() && task.lease.is_none());
        assert_eq!(w.card(id).stage, ReviewStage::Reading);
        assert!(w.has(|k| matches!(k, EffectKind::Wake { member, .. } if member == "Reviewer")));
        assert!(w.by("Builder-1", FactoryAction::Take { task: id }).is_err());
        assert!(w.by("Lead", FactoryAction::SetAside { task: id, reason: "Later".into() }).is_err());
        // The team's own work goes on beside it.
        w.by("Lead", FactoryAction::AddTask { task: new_task("Search") }).unwrap();
        assert!(w.has(|k| matches!(k, EffectKind::StartWork { .. })));
    }

    #[test]
    fn the_reviewer_drafts_and_nothing_is_posted_before_the_person_sends() {
        let mut w = World::new();
        let id = w.drafted();
        let r = w.review(id);
        assert_eq!(r.stage, ReviewStage::Drafted);
        // A question waits for the person to pick it.
        assert_eq!(r.findings.iter().map(|f| f.keep).collect::<Vec<_>>(), [true, true, false]);
        assert_eq!((w.card(id).drafted, w.card(id).kept, w.card(id).sent), (3, 2, 0));
        assert_eq!(line(w.card(id)), "Noor Bakr asks for your review. 3 comments are drafted");
        let said: Vec<&str> = w.state.messages.iter().rev().take(2).map(|m| m.text.as_str()).collect();
        assert!(said[0].contains("1 must fix, 1 suggestion and 1 question"), "{}", said[0]);
        assert_eq!(said[1], "It holds, but for one dish.", "what the change does is said first");
        let trees = |w: &World| w.state.messages.iter().filter(|m| m.text.starts_with("Worktree")).count();
        assert_eq!(trees(&w), 1);
        let open = |m: &Message| m.deliveries.iter().any(|d| talk::is_open(d.state));
        assert!(!w.state.messages.iter().any(open), "the request to read it is still open");
        // Neither the Reviewer nor the Lead can send, vote or write there.
        for name in ["Reviewer", "Lead"] {
            assert!(w.by(name, FactoryAction::SendReview { task: id }).is_err());
            assert!(w.by(name, FactoryAction::SetReviewVote { task: id, vote: ReviewVote::Approve }).is_err());
            let write =
                FactoryAction::CommentWrite { task: id, source: TaskCommentSource::PullRequest, text: "Hi".into() };
            assert!(w.by(name, write).is_err());
        }
        w.you(edit_of(id, "f1", change(None, Some("Return an empty list."), None))).unwrap();
        w.you(edit_of(id, "f2", change(Some(false), None, None))).unwrap();
        w.you(FactoryAction::SetReviewVote { task: id, vote: ReviewVote::WaitForAuthor }).unwrap();
        assert!(!w.has(is_send), "something is sent before the person says so");
        w.you(FactoryAction::SendReview { task: id }).unwrap();
        assert!(w.has(is_send));
        assert!(w.you(FactoryAction::SendReview { task: id }).is_err(), "it is sent once");
    }

    #[test]
    fn a_review_an_earlier_version_saved_still_opens() {
        let mut w = World::new();
        let id = w.drafted();
        let mut old = serde_json::to_value(&w.state).unwrap();
        // It kept the summary beside the findings and did not know when a build ended.
        let review = old.pointer_mut(&format!("/tasks/{id}/review")).and_then(|r| r.as_object_mut()).unwrap();
        review.insert("summary".into(), "It holds.".into());
        review.insert("build".into(), serde_json::json!({ "name": "PR build", "state": "passed" }));
        w.state = serde_json::from_value(old).unwrap();
        assert_eq!(w.review(id).findings.len(), 3);
        assert_eq!(w.review(id).build.as_ref().map(|b| b.at_ms), Some(None));
        w.you(FactoryAction::SendReview { task: id }).unwrap();
        assert!(w.has(is_send));
    }

    #[test]
    fn what_the_person_changed_or_wrote_outlives_a_second_reading() {
        let mut w = World::new();
        let id = w.drafted();
        w.you(edit_of(id, "f1", change(None, Some("Return an empty list."), Some(ReviewTag::Suggestion)))).unwrap();
        w.you(FactoryAction::AddFinding { task: id, finding: new("src/Kitchen.cs", 3, ReviewTag::MustFix) }).unwrap();
        assert!(w.you(edit_of(id, "f1", change(None, Some("  "), None))).is_err());
        w.you(FactoryAction::ReadReviewAgain { task: id }).unwrap();
        w.end(is_prepare, prepared_with(reading()));
        w.by("Reviewer", drafts_of(id)).unwrap();
        let findings = &w.review(id).findings;
        let at = |path: &str| findings.iter().filter(|f| f.path.as_deref() == Some(path)).collect::<Vec<_>>();
        assert_eq!(at("src/Menu.cs").len(), 1);
        assert_eq!(at("src/Menu.cs")[0].text, "Return an empty list.");
        assert_eq!(at("src/Menu.cs")[0].tag, ReviewTag::Suggestion);
        assert!(at("src/Kitchen.cs")[0].own && at("src/Kitchen.cs")[0].keep);
        assert_eq!(at("src/Dish.cs").len(), 1);
        let mut ids: Vec<&str> = findings.iter().map(|f| f.id.as_str()).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), findings.len());
    }

    #[test]
    fn a_review_that_is_cut_off_goes_on_where_it_was() {
        let mut w = World::new();
        let id = w.drafted();
        w.you(FactoryAction::SendReview { task: id }).unwrap();
        w.change(&Actor::Host, |c| posted(c, id, "f1", 71)).unwrap();
        w.end(is_send, EffectOutcome::Failed { reason: "No network".into() });
        let r = w.review(id);
        assert_eq!((r.stage, r.problem.as_deref()), (ReviewStage::Drafted, Some("No network")));
        assert_eq!(r.findings[0].thread, Some(71));
        assert!(w.you(edit_of(id, "f1", change(Some(false), None, None))).is_err(), "it is posted");
        w.you(FactoryAction::SendReview { task: id }).unwrap();
        w.change(&Actor::Host, |c| posted(c, id, "f2", 72)).unwrap();
        let after = PullRequestReading { threads: vec![thread(71, true), thread(72, true)], ..reading() };
        w.end(is_send, EffectOutcome::ReviewSent { reading: Box::new(after) });
        assert_eq!(w.review(id).stage, ReviewStage::Sent);
        assert_eq!(w.review(id).sent_vote, Some(ReviewVote::ApproveWithSuggestions));
        assert_eq!((w.card(id).sent, w.card(id).open, w.card(id).drafted), (2, 2, 1));
        assert_eq!(line(w.card(id)), "You sent 2 comments. Noor Bakr has them");
        assert!(w.by("Reviewer", drafts_of(id)).is_err(), "nothing is drafted after it was sent");
    }

    /// Somebody pushed: the background reading sees it before the Reviewer or the person does.
    fn pushed() -> PullRequestReading {
        PullRequestReading { commit: Some("c2".into()), ..reading() }
    }

    #[test]
    fn a_commit_that_was_only_noticed_was_not_read() {
        let mut w = World::new();
        let id = w.drafted();
        w.change(&Actor::Host, |c| seen(c, id, pushed())).unwrap();
        assert_eq!(w.review(id).commit.as_deref(), Some("c1"), "the vote would be about commits nobody read");
        w.you(FactoryAction::ReadReviewAgain { task: id }).unwrap();
        w.end(is_prepare, prepared_with(pushed()));
        assert_eq!(w.review(id).commit.as_deref(), Some("c2"));
    }

    #[test]
    fn drafts_that_come_back_are_about_the_commit_they_were_written_for() {
        let mut w = World::new();
        let id = w.drafted();
        w.you(FactoryAction::StopReview { task: id }).unwrap();
        w.you(FactoryAction::StartReview { pull_request: 8790 }).unwrap();
        // The person sends them while the copy is made again.
        w.you(FactoryAction::SendReview { task: id }).unwrap();
        w.end(is_prepare, prepared_with(pushed()));
        assert_eq!(w.review(id).commit.as_deref(), Some("c1"));
        let reason = "Pull request 8790 has new commits since it was read. Look at them, then send the review.";
        w.end(is_send, EffectOutcome::Failed { reason: reason.into() });
        let r = w.review(id);
        assert_eq!((r.stage, r.problem.as_deref(), r.sent_vote), (ReviewStage::Drafted, Some(reason), None));
        assert_eq!(r.findings.len(), 3, "the drafts are kept");
    }

    #[test]
    fn the_same_number_in_two_repositories_is_two_pull_requests() {
        let mut w = World::new();
        let home = w.asked();
        w.change(&Actor::Host, |c| asked_in(c, Some("payments"), vec![request(8790)])).unwrap();
        w.change(&Actor::Host, |c| asked_in(c, Some("payments"), vec![request(8790)])).unwrap();
        w.change(&Actor::Host, |c| asked_in(c, Some(HOME), vec![request(8790)])).unwrap();
        let there = card_in(&w.state, Some("payments"), 8790).unwrap();
        assert_eq!((w.state.tasks.len(), card_of(&w.state, 8790)), (2, Some(home)));
        assert_ne!(there, home);
        assert_eq!(w.state.tasks[&there].card.repository.as_deref(), Some("payments"));
        assert_eq!(w.state.tasks[&home].card.repository, None);
        assert_eq!(card_in(&w.state, Some("notify"), 8790), None);
        // What becomes of one says nothing of the other.
        let merged = PullRequestReading { state: PullRequestState::Merged, ..reading() };
        w.change(&Actor::Host, |c| seen(c, there, merged)).unwrap();
        assert_eq!((w.review(there).state, w.review(home).state), (PullRequestState::Merged, PullRequestState::Open));
    }

    #[test]
    fn the_folder_is_named_as_the_host_made_it() {
        let mut task = TaskRecord::new(1, "Search", 0.0);
        assert_eq!(folder(&task, 12), "pr-12");
        task.workspace.path = Some(ide_core::IpcPath("/copies/payments.worktrees/pr-orders-12/services".into()));
        assert_eq!(folder(&task, 12), "pr-orders-12");
    }

    #[test]
    fn the_threads_are_answered_and_resolved_until_it_is_merged() {
        let mut w = World::new();
        let id = w.drafted();
        w.you(FactoryAction::SendReview { task: id }).unwrap();
        let mut answered = thread(71, true);
        answered.comments.push(PullRequestComment {
            id: 2,
            author: "Noor Bakr".into(),
            me: false,
            text: "Good catch".into(),
            at_ms: None,
        });
        let after = PullRequestReading { threads: vec![answered, thread(9, false)], ..reading() };
        w.end(is_send, EffectOutcome::ReviewSent { reading: Box::new(after.clone()) });
        assert_eq!((w.card(id).open, w.card(id).replied), (1, 1));

        // The threads are the card's comments: the person answers and settles them as on any task.
        let said = |w: &World| w.state.tasks[&id].comments.clone();
        let (mine, theirs) = ("pr:8790:71:1", "pr:8790:9:1");
        assert_eq!(said(&w).iter().map(|k| k.id.as_str()).collect::<Vec<_>>(), [mine, theirs]);
        assert!(said(&w)[0].own && !said(&w)[0].replies[0].own && !said(&w)[1].own);
        assert_eq!(said(&w)[0].state, TaskCommentState::RepliedToYou);
        let there = |comment| Place::PullRequest { id: 8790, thread: Some((comment, 1)) };
        assert_eq!(comments::place(&w.state, id, mine, None).unwrap(), there(71));
        assert_eq!(comments::place(&w.state, id, theirs, None).unwrap(), there(9));
        let reply = |comment: &str, text: &str| FactoryAction::CommentReply {
            task: id,
            comment: comment.into(),
            text: text.into(),
        };
        assert!(w.you(reply("pr:8790:5:1", "Hi")).is_err(), "there is no such thread");
        assert!(w.you(reply(mine, " ")).is_err());
        w.you(reply(mine, "Thanks")).unwrap();
        let draft = said(&w)[0].draft.clone().unwrap();
        assert_eq!((draft.text.as_str(), draft.request), ("Thanks", None), "nobody of the team reads it first");
        assert_eq!(w.card(id).replied, 1, "nothing is on the pull request before the person posts it");

        w.you(FactoryAction::CommentPost { task: id, comment: mine.into(), resolve: true }).unwrap();
        // The host posted it and resolved the thread, and read the pull request again.
        let mut settled = after.clone();
        settled.threads[0].state = TaskThreadStatus::Resolved;
        settled.threads[0].comments.push(PullRequestComment {
            id: 3,
            author: "Me".into(),
            me: true,
            text: "Thanks".into(),
            at_ms: None,
        });
        let sent = Sent { id: "pr:8790:71:3".into(), url: None, resolved: true };
        w.change(&Actor::Host, |c| comments::posted(c, id, mine, Ok(sent))).unwrap();
        assert_eq!((w.card(id).open, w.card(id).replied), (0, 0), "the card says so before it is read again");
        let status = |status| FactoryAction::CommentThread { task: id, comment: mine.into(), status };
        w.you(status(TaskThreadStatus::Active)).unwrap();
        assert_eq!((w.card(id).open, w.card(id).replied), (1, 0));
        w.you(status(TaskThreadStatus::Resolved)).unwrap();
        w.change(&Actor::Host, |c| seen(c, id, settled.clone())).unwrap();
        assert_eq!((w.card(id).open, w.card(id).replied), (0, 0));
        let now = &said(&w)[0];
        assert_eq!((now.thread, now.replies.len(), &now.draft), (Some(TaskThreadStatus::Resolved), 2, &None));
        assert_eq!(now.state, TaskCommentState::Closed);

        // A new comment of the person's goes to the pull request that is reviewed.
        let write = FactoryAction::CommentWrite {
            task: id,
            source: TaskCommentSource::PullRequest,
            text: "One more thing".into(),
        };
        assert!(w.by("Reviewer", write.clone()).is_err(), "only the person writes there");
        w.you(write).unwrap();
        let new = said(&w).iter().find(|k| k.text.is_empty()).unwrap().id.clone();
        assert_eq!(comments::place(&w.state, id, &new, None).unwrap(), Place::PullRequest { id: 8790, thread: None });

        assert_eq!(followed(&w.state), [id]);
        let merged = PullRequestReading { state: PullRequestState::Merged, ..settled };
        w.change(&Actor::Host, |c| seen(c, id, merged)).unwrap();
        assert_eq!(w.state.tasks[&id].card.state, TaskState::Done);
        assert!(w.has(|k| *k == EffectKind::DropReview));
        assert!(followed(&w.state).is_empty());
    }

    #[test]
    fn a_stopped_review_stays_away_until_it_is_started_again() {
        let mut w = World::new();
        let id = w.drafted();
        w.you(FactoryAction::StopReview { task: id }).unwrap();
        assert!(w.state.tasks[&id].is_aside() && w.has(|k| *k == EffectKind::DropReview));
        w.change(&Actor::Host, |c| asked(c, vec![request(8790)])).unwrap();
        assert!(w.state.tasks[&id].is_aside());
        w.you(FactoryAction::StartReview { pull_request: 8790 }).unwrap();
        assert!(!w.state.tasks[&id].is_aside());
        assert_eq!(w.state.tasks[&id].card.state, TaskState::Review);
        assert_eq!(w.review(id).findings.len(), 3, "the drafts are kept");
    }

    #[test]
    fn without_a_reviewer_the_person_writes_alone() {
        let mut w = World::new();
        w.state.members.retain(|m| m.role != Role::Reviewer);
        w.state.team.retain(|r| r.role != Role::Reviewer);
        let id = w.asked();
        assert_eq!(w.review(id).stage, ReviewStage::Drafted);
        w.you(FactoryAction::AddFinding { task: id, finding: new("a.cs", 1, ReviewTag::MustFix) }).unwrap();
        w.you(FactoryAction::SendReview { task: id }).unwrap();
        assert!(w.has(is_send));
    }

    #[test]
    fn a_record_written_before_reviews_still_loads() {
        let mut task = serde_json::to_value(TaskRecord::new(1, "Search", 0.0)).unwrap();
        let fields = task.as_object_mut().unwrap();
        fields.remove("review");
        fields["card"].as_object_mut().unwrap().remove("review");
        let read: TaskRecord = serde_json::from_value(task).unwrap();
        assert_eq!(read, TaskRecord::new(1, "Search", 0.0));
        assert!(!read.is_review() && !read.is_mirror());
    }
}
