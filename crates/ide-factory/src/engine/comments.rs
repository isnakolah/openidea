//! What is written about a task outside its conversation, as one kind of record: comments of its
//! Jira ticket, threads of its pull request, and notes the team's Reviewer leaves on lines.
//!
//! The host reads Jira and the pull request ([`sync`]) and carries out what the person posts there
//! ([`posted`]). Nothing goes out by itself: words for Jira or the pull request, the person's or
//! the team's, wait as a [`TaskCommentDraft`] until the person posts them.

use super::{outside, talk, work};
use crate::change::Change;
use crate::model::*;
use crate::policy::{self, denied};
use crate::state::{Actor, State, TaskRecord};
use ide_core::{IdeError, IdeResult};

/// A post that has not come back by then is taken as cut off.
const POSTING_MS: f64 = 3.0 * 60_000.0;
/// Reading a source takes no longer than this.
const READ_MS: f64 = 60_000.0;

/// A comment as the host read it in its service.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Found {
    /// [`jira_id`] or [`thread_id`].
    pub id: String,
    pub author: String,
    pub at_ms: Option<f64>,
    pub text: String,
    pub url: Option<String>,
    pub path: Option<String>,
    pub line: Option<u32>,
    pub thread: Option<TaskThreadStatus>,
    pub replies: Vec<TaskCommentReply>,
    pub own: bool,
    pub liked: bool,
    pub names_you: bool,
}

/// Where a comment is, for the host to act on it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Place {
    /// `comment` is `None` for one that is only a draft.
    Jira { key: String, comment: Option<String> },
    /// `thread` holds the thread's number and the comment's; `None` for one that is only a draft.
    PullRequest { id: u32, thread: Option<(u32, u32)> },
    /// The team's own note: nothing outside knows of it.
    Here,
}

/// What came of a post.
#[derive(Clone, Debug, PartialEq)]
pub struct Sent {
    /// The id of what was made, as [`Found::id`] names it.
    pub id: String,
    pub url: Option<String>,
    /// The thread was resolved too.
    pub resolved: bool,
}

pub fn jira_id(comment: &str) -> String {
    format!("jira:{comment}")
}

pub fn thread_id(pull_request: u32, thread: u32, comment: u32) -> String {
    format!("pr:{pull_request}:{thread}:{comment}")
}

pub(super) fn thread_of(id: &str) -> Option<(u32, u32, u32)> {
    let mut parts = id.strip_prefix("pr:")?.split(':').map(|p| p.parse::<u32>().ok());
    Some((parts.next()??, parts.next()??, parts.next()??))
}

/// A time as Jira and Azure DevOps write it. Jira's offset has no colon (`+0100`).
pub fn time_ms(text: &str) -> Option<f64> {
    let text = text.trim();
    let bytes = text.as_bytes();
    let bare = bytes.len() > 5 && {
        let (sign, digits) = bytes[bytes.len() - 5..].split_at(1);
        matches!(sign, b"+" | b"-") && digits.iter().all(u8::is_ascii_digit)
    };
    let whole = if bare { format!("{}:{}", &text[..text.len() - 2], &text[text.len() - 2..]) } else { text.to_owned() };
    whole.parse::<jiff::Timestamp>().ok().map(|t| t.as_millisecond() as f64)
}

fn closes(status: TaskThreadStatus) -> bool {
    matches!(status, TaskThreadStatus::Resolved | TaskThreadStatus::WontFix | TaskThreadStatus::Closed)
}

fn gone() -> IdeError {
    IdeError::not_found("This comment is not there any more.")
}

fn blank(id: String, source: TaskCommentSource, author: String) -> TaskComment {
    TaskComment {
        id,
        source,
        author,
        role: None,
        at_ms: None,
        text: String::new(),
        url: None,
        path: None,
        line: None,
        blocking: None,
        thread: None,
        replies: Vec::new(),
        own: false,
        liked: false,
        names_you: false,
        state: TaskCommentState::New,
        sent_ms: None,
        note: None,
        doing: None,
        done: false,
        decision: None,
        requests: Vec::new(),
        draft: None,
        kept: None,
    }
}

fn find<'a>(state: &'a State, task: u32, comment: &str) -> IdeResult<&'a TaskComment> {
    work::get(state, task)?.comments.iter().find(|k| k.id == comment).ok_or_else(gone)
}

fn find_mut<'a>(state: &'a mut State, task: u32, comment: &str) -> IdeResult<&'a mut TaskComment> {
    work::get_mut(state, task)?.comments.iter_mut().find(|k| k.id == comment).ok_or_else(gone)
}

/// The Jira ticket whose comments a task shows.
pub fn ticket_of(task: &TaskRecord) -> Option<String> {
    task.ticket.as_ref().map(|t| t.key.clone()).or_else(|| task.card.mirror.as_ref().map(|m| m.key.clone()))
}

/// The pull request whose threads a task shows: its own, else the one that names its ticket.
pub fn pull_request_of(task: &TaskRecord) -> Option<u32> {
    // A review is of one pull request, which is somebody else's.
    if let Some(review) = &task.review {
        return Some(review.id);
    }
    let named = || {
        let all = &task.card.mirror.as_ref()?.pull_requests;
        all.iter().find(|p| p.status == "active").or(all.first()).map(|p| p.id)
    };
    task.card.pull_request.as_ref().map(|p| p.id).or_else(named)
}

/// The comment an id names, and the reply under it: a reply may be named alone.
fn named_by<'a>(
    state: &'a State,
    task: u32,
    comment: &str,
    reply: Option<&str>,
) -> IdeResult<(&'a TaskComment, Option<&'a str>)> {
    let all = &work::get(state, task)?.comments;
    let under = |k: &'a TaskComment, id: &str| k.replies.iter().find(|r| r.id == id).map(|r| r.id.as_str());
    if let Some(k) = all.iter().find(|k| k.id == comment) {
        return match reply {
            None => Ok((k, None)),
            Some(id) => under(k, id).map(|r| (k, Some(r))).ok_or_else(gone),
        };
    }
    if reply.is_some() {
        return Err(gone());
    }
    all.iter().find_map(|k| Some((k, Some(under(k, comment)?)))).ok_or_else(gone)
}

/// Where a comment, or `reply` under it, is.
pub fn place(state: &State, task: u32, comment: &str, reply: Option<&str>) -> IdeResult<Place> {
    let record = work::get(state, task)?;
    let (k, reply) = named_by(state, task, comment, reply)?;
    let id = reply.unwrap_or(&k.id);
    match k.source {
        TaskCommentSource::TeamReview => Ok(Place::Here),
        TaskCommentSource::Jira => Ok(Place::Jira {
            key: ticket_of(record).ok_or_else(|| IdeError::invalid(format!("#{task} has no Jira ticket.")))?,
            comment: id.strip_prefix("jira:").map(str::to_owned),
        }),
        TaskCommentSource::PullRequest => match thread_of(id) {
            Some((id, thread, comment)) => Ok(Place::PullRequest { id, thread: Some((thread, comment)) }),
            None => {
                let id = pull_request_of(record)
                    .ok_or_else(|| IdeError::invalid(format!("#{task} has no pull request.")))?;
                Ok(Place::PullRequest { id, thread: None })
            }
        },
    }
}

/// The words that wait under a comment.
pub fn draft_of(state: &State, task: u32, comment: &str) -> IdeResult<String> {
    let draft = find(state, task, comment)?.draft.as_ref();
    draft.map(|d| d.text.clone()).ok_or_else(|| IdeError::not_found("There is nothing to post under this comment."))
}

// ---------------------------------------------------------------------------------------------
// What the host read

/// Brings the comments of one source up to date. What the person and the team did with each stays.
pub fn sync(c: &mut Change<'_>, id: u32, source: TaskCommentSource, found: Vec<Found>) -> IdeResult<()> {
    let now = c.now_ms;
    let task = work::get_mut(c.state, id)?;
    let (mut known, mut next): (Vec<_>, Vec<_>) =
        std::mem::take(&mut task.comments).into_iter().partition(|k| k.source == source);
    if source == TaskCommentSource::Jira {
        // Jira has no threads: a reply posted from here stays under the comment it answers.
        for k in &mut known {
            k.replies.retain_mut(|r| {
                let Some(f) = found.iter().find(|f| f.id == r.id) else {
                    // Posted while Jira was being read.
                    return r.at_ms.is_some_and(|at| now - at < READ_MS);
                };
                r.text.clone_from(&f.text);
                r.at_ms = f.at_ms;
                true
            });
        }
    }
    let under: Vec<String> = known.iter().flat_map(|k| &k.replies).map(|r| r.id.clone()).collect();
    for f in found {
        if source == TaskCommentSource::Jira && under.contains(&f.id) {
            continue;
        }
        let mut k = match known.iter().position(|k| k.id == f.id) {
            Some(at) => known.swap_remove(at),
            None => blank(f.id, source, String::new()),
        };
        if source == TaskCommentSource::PullRequest {
            k.replies = f.replies;
        }
        k.author = if f.own { "You".into() } else { f.author };
        (k.at_ms, k.text, k.url, k.path, k.line) = (f.at_ms, f.text, f.url, f.path, f.line);
        (k.thread, k.own, k.liked, k.names_you) = (f.thread, f.own, f.liked, f.names_you);
        next.push(k);
    }
    // One that is gone there takes no words of the person's with it.
    next.extend(known.into_iter().filter(|k| k.draft.is_some()));
    next.sort_by(|a, b| a.at_ms.unwrap_or(f64::MAX).total_cmp(&b.at_ms.unwrap_or(f64::MAX)));
    task.comments = next;
    Ok(())
}

/// The post of a draft ended. A failure keeps the words and says why, or brings back the draft of
/// the team that [`post_now`] set aside.
pub fn posted(c: &mut Change<'_>, id: u32, comment: &str, result: Result<Sent, String>) -> IdeResult<()> {
    let now = c.now_ms;
    if result.is_ok() {
        let (key, number) = (ticket_of(work::get(c.state, id)?), pull_request_of(work::get(c.state, id)?));
        let in_jira = find(c.state, id, comment)?.source == TaskCommentSource::Jira;
        outside::went_out(c.state, || match in_jira {
            true => format!("A comment was posted in {}", key.unwrap_or_default()),
            false => format!("A comment was posted on pull request {}", number.unwrap_or_default()),
        });
    }
    let task = work::get_mut(c.state, id)?;
    let k = task.comments.iter_mut().find(|k| k.id == comment).ok_or_else(gone)?;
    // Whoever took the words back meanwhile has another draft there, or none.
    let Some(draft) = k.draft.as_mut().filter(|d| d.posting_ms.is_some()) else { return Ok(()) };
    let at_once = draft.posting_ms == Some(draft.at_ms);
    draft.posting_ms = None;
    let sent = match result {
        Ok(sent) => sent,
        Err(why) => {
            draft.failed = Some(why);
            // Words posted at once are still where they were written, and the refused request says
            // why. The team's draft is back as it was.
            if at_once && let Some(kept) = k.kept.take() {
                k.draft = Some(kept);
            }
            return Ok(());
        }
    };
    let text = std::mem::take(&mut draft.text);
    (k.draft, k.kept) = (None, None);
    if k.text.is_empty() && k.own {
        // The new comment is there now under its real id; it may have been read already.
        let twice = task.comments.iter().any(|o| o.id == sent.id);
        if twice {
            task.comments.retain(|o| o.id != comment);
        } else if let Some(k) = task.comments.iter_mut().find(|k| k.id == comment) {
            (k.id, k.url, k.text, k.at_ms) = (sent.id.clone(), sent.url, text, Some(now));
            k.thread = (k.source == TaskCommentSource::PullRequest).then_some(TaskThreadStatus::Active);
        }
        in_review(task, &sent.id);
        return Ok(());
    }
    if !k.replies.iter().any(|r| r.id == sent.id) {
        let reply = TaskCommentReply {
            id: sent.id.clone(),
            author: "You".into(),
            role: None,
            at_ms: Some(now),
            text,
            own: true,
        };
        k.replies.push(reply);
    }
    if sent.resolved {
        k.thread = Some(TaskThreadStatus::Resolved);
    }
    // Read between the post and now, it would show twice.
    task.comments.retain(|o| o.id != sent.id);
    in_review(task, comment);
    Ok(())
}

/// The card of a review counts the threads of its pull request: they say what the person did
/// here before the pull request is read again.
fn in_review(task: &mut TaskRecord, comment: &str) {
    if let Some((_, thread, _)) = thread_of(comment) {
        super::reviewing::wrote(task, thread);
    }
}

/// The host ended while something was being posted: nobody knows whether it is there.
pub(super) fn cut_off(c: &mut Change<'_>) {
    for k in c.state.tasks.values_mut().flat_map(|t| &mut t.comments) {
        if let Some(d) = k.draft.as_mut().filter(|d| d.posting_ms.is_some()) {
            d.posting_ms = None;
            d.failed = Some(
                "OpenIDEA stopped while this was being posted. Look whether it is there before you post it again."
                    .into(),
            );
        }
    }
}

/// Works out what every comment is to the person now.
pub(super) fn settle(c: &mut Change<'_>) {
    let now = c.now_ms;
    let settled = |d: &&Decision| d.state != DecisionState::Waiting && d.answered_ms == Some(now);
    let over: Vec<String> = c.state.decisions.iter().filter(settled).map(|d| d.id.clone()).collect();
    for k in c.state.tasks.values_mut().flat_map(|t| &mut t.comments) {
        // "The Lead asks you" is over with the question it was said about.
        if k.decision.as_ref().is_some_and(|d| over.contains(d)) {
            k.doing = None;
        }
    }
    let mut moved: Vec<(u32, usize, TaskCommentState)> = Vec::new();
    for (id, task) in &c.state.tasks {
        for (at, k) in task.comments.iter().enumerate() {
            let state = state_of(c.state, task, k);
            if state != k.state {
                moved.push((*id, at, state));
            }
        }
    }
    for (id, at, state) in moved {
        if let Some(k) = c.state.tasks.get_mut(&id).and_then(|t| t.comments.get_mut(at)) {
            k.state = state;
        }
    }
}

fn state_of(state: &State, task: &TaskRecord, k: &TaskComment) -> TaskCommentState {
    use TaskCommentState as S;
    if k.draft.is_some() {
        return S::ReplyWaits;
    }
    if k.thread.is_some_and(closes) {
        return S::Closed;
    }
    if k.decision.as_ref().is_some_and(|d| state.waiting().any(|w| w.id == *d)) {
        return S::WaitsForYou;
    }
    let last = k.replies.last();
    if k.source == TaskCommentSource::TeamReview {
        return if last.is_some() { S::Answered } else { S::New };
    }
    if k.own {
        return if last.is_some_and(|r| !r.own) { S::RepliedToYou } else { S::Posted };
    }
    if k.done {
        return S::Done;
    }
    if last.is_some_and(|r| r.own) {
        return S::Answered;
    }
    // A new round took the thread along ([`super::review::seen`]).
    let passed_on = thread_of(&k.id).is_some_and(|(_, thread, _)| task.seen_threads.contains(&thread))
        && !matches!(task.card.state, TaskState::Review | TaskState::Done);
    if k.sent_ms.is_some() || passed_on {
        return S::AtWork;
    }
    if k.source == TaskCommentSource::Jira {
        let later = |o: &TaskComment| o.source == k.source && o.own && o.at_ms > k.at_ms;
        if task.comments.iter().any(later) {
            return S::Answered;
        }
        if !k.names_you && k.at_ms.is_some_and(|at| at < task.created_ms) {
            return S::Earlier;
        }
    }
    S::New
}

// ---------------------------------------------------------------------------------------------
// The person

fn filled(text: &str) -> IdeResult<String> {
    let text = text.trim();
    if text.is_empty() { Err(IdeError::invalid("The comment is empty")) } else { Ok(text.to_owned()) }
}

fn quoted(text: &str) -> String {
    text.trim().lines().map(|line| format!("> {line}")).collect::<Vec<_>>().join("\n")
}

/// "Noor Bakr on the pull request, src/a.ts:12".
fn named(task: &TaskRecord, k: &TaskComment) -> String {
    let at = match k.source {
        TaskCommentSource::Jira => format!("in Jira, {}", ticket_of(task).unwrap_or_default()),
        TaskCommentSource::PullRequest => "on the pull request".into(),
        TaskCommentSource::TeamReview => "in the team's review".into(),
    };
    let line = match (&k.path, k.line) {
        (Some(path), Some(line)) => format!(", {path}:{}", line + 1),
        (Some(path), None) => format!(", {path}"),
        _ => String::new(),
    };
    format!("{} {at}{line}", k.author)
}

/// Asks the Lead about a comment; `None` when there is no Lead or the ticket is the person's own.
fn ask_lead(c: &mut Change<'_>, task: u32, text: &str) -> Option<String> {
    talk::lead_name(c.state)?;
    if c.state.tasks.get(&task).is_none_or(TaskRecord::is_mirror) {
        return None;
    }
    // The person waits for it before their comment goes out.
    Some(if c.is_person() { talk::wish(c, Some(task), text) } else { talk::tell_lead(c, Some(task), text) })
}

/// The person's words wait under `comment`, and the Lead reads them against the work.
fn draft(c: &mut Change<'_>, task: u32, comment: &str, text: String) -> IdeResult<()> {
    let record = work::get(c.state, task)?;
    let k = find(c.state, task, comment)?;
    let about = if k.text.is_empty() {
        let at = if k.source == TaskCommentSource::Jira { "in Jira" } else { "on the pull request" };
        format!("The person wants to comment {at}:")
    } else {
        format!("{} wrote (comment {comment}):\n{}\n\nThe person wants to answer:", named(record, k), quoted(&k.text))
    };
    let request = ask_lead(
        c,
        task,
        &format!(
            "{about}\n{}\n\nRead it against the work. Is something in it wrong, or promised that is not decided? Say so with \
             board_comment: comment \"{comment}\", check \"fine\" or \"warning\", and in text one sentence for the person. Change \
             nothing; they post it themselves.",
            quoted(&text)
        ),
    );
    let now = c.now_ms;
    let k = find_mut(c.state, task, comment)?;
    k.requests.extend(request.clone());
    k.draft = Some(TaskCommentDraft {
        id: talk::new_id(),
        by: "You".into(),
        role: None,
        text,
        at_ms: now,
        request,
        checked: None,
        posting_ms: None,
        failed: None,
    });
    c.touch(task);
    Ok(())
}

fn not_on_its_way(k: &TaskComment, now: f64) -> IdeResult<()> {
    let on_its_way = k.draft.as_ref().and_then(|d| d.posting_ms).is_some_and(|at| now - at < POSTING_MS);
    if on_its_way { Err(IdeError::unavailable("It is being posted now.")) } else { Ok(()) }
}

pub(super) fn reply(c: &mut Change<'_>, task: u32, comment: &str, text: &str) -> IdeResult<()> {
    let text = filled(text)?;
    let now = c.now_ms;
    let k = find(c.state, task, comment)?;
    not_on_its_way(k, now)?;
    c.task = Some(task);
    if k.source != TaskCommentSource::TeamReview {
        return draft(c, task, comment, text);
    }
    let (author, place) = (k.author.clone(), named(work::get(c.state, task)?, k));
    let reply = TaskCommentReply {
        id: talk::new_id(),
        author: "You".into(),
        role: None,
        at_ms: Some(now),
        text: text.clone(),
        own: true,
    };
    let said = format!(
        "The person answers your note ({place}):\n{}\n\nAnswer there with board_comment: comment \"{comment}\" and text.",
        quoted(&text)
    );
    let told = talk::say(c, Some(task), MessageKind::Notice, "Factory", &said);
    if c.state.member(&author).is_some_and(|m| m.state != MemberState::Gone) {
        talk::send(c, &told, &author, Some(&author), DeliveryState::Queued, None);
    }
    let k = find_mut(c.state, task, comment)?;
    k.replies.push(reply);
    k.requests.push(told);
    c.touch(task);
    Ok(())
}

/// A new comment of the person's, still without words.
fn begin(c: &mut Change<'_>, task: u32, source: TaskCommentSource) -> IdeResult<String> {
    let record = work::get_mut(c.state, task)?;
    let there = match source {
        TaskCommentSource::Jira => ticket_of(record).is_some(),
        TaskCommentSource::PullRequest => pull_request_of(record).is_some(),
        TaskCommentSource::TeamReview => false,
    };
    if !there {
        return Err(IdeError::invalid(match source {
            TaskCommentSource::Jira => format!("#{task} is not linked to a Jira ticket."),
            TaskCommentSource::PullRequest => format!("#{task} has no pull request yet."),
            TaskCommentSource::TeamReview => "Write to the team in the task's conversation.".into(),
        }));
    }
    let id = format!("new:{}", talk::new_id());
    record.comments.push(TaskComment { own: true, ..blank(id.clone(), source, "You".into()) });
    Ok(id)
}

pub(super) fn write(c: &mut Change<'_>, task: u32, source: TaskCommentSource, text: &str) -> IdeResult<()> {
    let text = filled(text)?;
    let id = begin(c, task, source)?;
    c.task = Some(task);
    c.made = Some(id.clone());
    draft(c, task, &id, text)
}

/// The person posts at once, a new comment or an answer to `reply_to`. The Lead does not read it
/// first. The host posts it next and tells how it ended ([`posted`]): until then, and when it did
/// not work, the words are a draft. A draft of the team's is set aside for that time.
pub(super) fn post_now(
    c: &mut Change<'_>,
    task: u32,
    source: TaskCommentSource,
    text: &str,
    reply_to: Option<String>,
) -> IdeResult<()> {
    let text = filled(text)?;
    let now = c.now_ms;
    let id = match reply_to {
        Some(id) => {
            let k = named_by(c.state, task, &id, None)?.0;
            if k.source != source || source == TaskCommentSource::TeamReview || k.text.is_empty() {
                return Err(IdeError::invalid("This comment can't be answered there."));
            }
            not_on_its_way(k, now)?;
            // Their own words that did not go out are tried again. Others of theirs are not written over.
            let other = |d: &TaskCommentDraft| d.by == "You" && d.failed.is_none() && d.text != text;
            if k.draft.as_ref().is_some_and(other) {
                return Err(IdeError::invalid("A reply waits here. Post it or discard it first."));
            }
            k.id.clone()
        }
        None => {
            // The same words that did not go out before are not there twice.
            let failed = |k: &&TaskComment| {
                let draft = k.draft.as_ref().filter(|d| d.failed.is_some());
                k.source == source && k.own && k.text.is_empty() && draft.is_some_and(|d| d.text == text)
            };
            let before = work::get(c.state, task)?.comments.iter().find(failed).map(|k| k.id.clone());
            match before {
                Some(id) => id,
                None => begin(c, task, source)?,
            }
        }
    };
    let k = find_mut(c.state, task, &id)?;
    if let Some(theirs) = k.draft.take_if(|d| d.by != "You") {
        k.kept = Some(theirs);
    }
    k.draft = Some(TaskCommentDraft {
        id: talk::new_id(),
        by: "You".into(),
        role: None,
        text,
        at_ms: now,
        request: None,
        checked: None,
        posting_ms: Some(now),
        failed: None,
    });
    c.task = Some(task);
    c.made = Some(id);
    c.touch(task);
    Ok(())
}

pub(super) fn send(c: &mut Change<'_>, task: u32, comment: &str, note: Option<String>) -> IdeResult<()> {
    let record = work::get(c.state, task)?;
    if record.is_mirror() {
        return Err(IdeError::invalid("This ticket is yours. Hand it to the team first."));
    }
    let k = find(c.state, task, comment)?;
    if k.source == TaskCommentSource::TeamReview || k.text.is_empty() {
        return Err(IdeError::invalid("This comment is the team's or yours already."));
    }
    if k.draft.is_some() {
        return Err(IdeError::invalid("A reply waits here. Post it or discard it first."));
    }
    let note = note.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty());
    let with = note.as_deref().map(|n| format!("\n\nThe person adds:\n{}", quoted(n))).unwrap_or_default();
    let text = format!(
        "The person gives the team a comment, {} (comment {comment}):\n{}{with}\n\nSee that what it asks is done by whoever has \
         the work, and say what happens with board_comment: comment \"{comment}\" and doing, one sentence for the person. When it \
         is done, draft the reply with board_comment: comment \"{comment}\" and text. The person posts it.",
        named(record, k),
        quoted(&k.text)
    );
    let request = ask_lead(c, task, &text).ok_or_else(|| IdeError::unavailable("The team has no Lead now."))?;
    let now = c.now_ms;
    let k = find_mut(c.state, task, comment)?;
    k.requests.push(request);
    (k.sent_ms, k.note, k.doing, k.done) = (Some(now), note, None, false);
    c.task = Some(task);
    c.touch(task);
    Ok(())
}

/// The person posts the draft: the host does it next and tells how it ended ([`posted`]).
pub(super) fn begin_post(c: &mut Change<'_>, task: u32, comment: &str) -> IdeResult<()> {
    let now = c.now_ms;
    let k = find_mut(c.state, task, comment)?;
    not_on_its_way(k, now)?;
    let d = k.draft.as_mut().ok_or_else(|| IdeError::not_found("There is nothing to post under this comment."))?;
    d.posting_ms = Some(now);
    d.failed = None;
    c.task = Some(task);
    c.touch(task);
    Ok(())
}

pub(super) fn discard(c: &mut Change<'_>, task: u32, comment: &str) -> IdeResult<()> {
    let now = c.now_ms;
    let k = find_mut(c.state, task, comment)?;
    not_on_its_way(k, now)?;
    let Some(draft) = k.draft.take() else { return Ok(()) };
    if draft.by != "You" {
        k.sent_ms = None;
    }
    // Words whose post never ended took the place of this one.
    k.draft = k.kept.take();
    if k.text.is_empty() {
        work::get_mut(c.state, task)?.comments.retain(|k| k.id != comment);
    }
    c.task = Some(task);
    c.touch(task);
    Ok(())
}

pub(super) fn set_thread(c: &mut Change<'_>, task: u32, comment: &str, status: TaskThreadStatus) -> IdeResult<()> {
    let person = c.is_person();
    let k = find_mut(c.state, task, comment)?;
    if !person && k.source != TaskCommentSource::TeamReview {
        return Err(denied("Threads on the pull request are the person's to settle."));
    }
    if k.thread.is_none() {
        return Err(IdeError::invalid("A comment in Jira has no status."));
    }
    k.thread = Some(status);
    in_review(work::get_mut(c.state, task)?, comment);
    c.task = Some(task);
    c.touch(task);
    Ok(())
}

pub(super) fn like(c: &mut Change<'_>, task: u32, comment: &str, liked: bool) -> IdeResult<()> {
    let k = find_mut(c.state, task, comment)?;
    if k.source != TaskCommentSource::PullRequest {
        return Err(IdeError::invalid("Only comments on the pull request can be liked."));
    }
    k.liked = liked;
    c.task = Some(task);
    c.touch(task);
    Ok(())
}

/// Refuses what is not the person's own to change. The host asks before it changes anything outside.
pub fn may_change(state: &State, task: u32, comment: &str, reply: Option<&str>) -> IdeResult<()> {
    let (k, reply) = named_by(state, task, comment, reply)?;
    let own = match reply {
        Some(id) => k.replies.iter().any(|r| r.id == id && r.own),
        None => k.own,
    };
    if own { Ok(()) } else { Err(denied("Only its author can change a comment.")) }
}

fn ids(state: &State, task: u32, comment: &str, reply: Option<&str>) -> IdeResult<(String, Option<String>)> {
    let (k, reply) = named_by(state, task, comment, reply)?;
    Ok((k.id.clone(), reply.map(str::to_owned)))
}

pub(super) fn edit(c: &mut Change<'_>, task: u32, comment: &str, reply: Option<&str>, text: &str) -> IdeResult<()> {
    let text = filled(text)?;
    may_change(c.state, task, comment, reply)?;
    let (comment, reply) = ids(c.state, task, comment, reply)?;
    let k = find_mut(c.state, task, &comment)?;
    match reply {
        Some(id) => k.replies.iter_mut().filter(|r| r.id == id).for_each(|r| r.text.clone_from(&text)),
        None => k.text = text,
    }
    in_review(work::get_mut(c.state, task)?, &comment);
    c.task = Some(task);
    c.touch(task);
    Ok(())
}

pub(super) fn delete(c: &mut Change<'_>, task: u32, comment: &str, reply: Option<&str>) -> IdeResult<()> {
    may_change(c.state, task, comment, reply)?;
    let (comment, reply) = ids(c.state, task, comment, reply)?;
    match reply {
        Some(id) => find_mut(c.state, task, &comment)?.replies.retain(|r| r.id != id),
        None => work::get_mut(c.state, task)?.comments.retain(|k| k.id != comment),
    }
    in_review(work::get_mut(c.state, task)?, &comment);
    c.task = Some(task);
    c.touch(task);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The team

fn role_of(c: &Change<'_>) -> Option<Role> {
    match c.actor {
        Actor::Member { role, .. } => Some(*role),
        _ => None,
    }
}

/// What a member was asked about this comment is answered.
fn answered(c: &mut Change<'_>, requests: &[String]) {
    let (me, now) = (c.author(), c.now_ms);
    for id in requests {
        let Some(m) = c.state.message_mut(id) else { continue };
        for d in &mut m.deliveries {
            if d.member.as_deref() == Some(&me) && talk::is_open(d.state) {
                (d.state, d.at_ms, d.reason) = (DeliveryState::Answered, now, None);
            }
        }
    }
}

pub(super) fn on_line(
    c: &mut Change<'_>,
    task: u32,
    path: &str,
    line: u32,
    text: &str,
    blocking: bool,
) -> IdeResult<()> {
    let text = filled(text)?;
    let path =
        policy::plain_path(path).ok_or_else(|| IdeError::invalid(format!("{path} is not a file of the project.")))?;
    let (author, role, now) = (c.author(), role_of(c), c.now_ms);
    let record = work::get(c.state, task)?;
    c.task = Some(task);
    if let Some(same) = record
        .comments
        .iter()
        .find(|k| k.author == author && k.path.as_ref() == Some(&path) && k.line == Some(line) && k.text == text)
    {
        c.made = Some(same.id.clone());
        return Ok(());
    }
    let id = format!("note:{}", talk::new_id());
    let mut k = TaskComment {
        role,
        at_ms: Some(now),
        text,
        path: Some(path),
        line: Some(line),
        blocking: Some(blocking),
        thread: Some(TaskThreadStatus::Active),
        ..blank(id.clone(), TaskCommentSource::TeamReview, author.clone())
    };
    // Whoever built it answers.
    let builder = record
        .candidate()
        .map(|k| k.by.clone())
        .filter(|by| *by != author && c.state.member(by).is_some_and(|m| m.state != MemberState::Gone));
    if let Some(builder) = builder {
        let weight = if blocking { "The task waits for it." } else { "It holds nothing up." };
        let said = format!(
            "A note on your change, {}:\n{}\n{weight} Answer it with board_comment: comment \"{id}\" and text.",
            named(record, &k),
            quoted(&k.text)
        );
        let told = talk::say(c, Some(task), MessageKind::Notice, "Factory", &said);
        talk::send(c, &told, &builder, Some(&builder), DeliveryState::Queued, None);
        k.requests.push(told);
    }
    work::get_mut(c.state, task)?.comments.push(k);
    c.made = Some(id);
    c.touch(task);
    Ok(())
}

pub(super) fn answer(c: &mut Change<'_>, task: u32, comment: &str, text: &str) -> IdeResult<()> {
    let text = filled(text)?;
    let (author, role, now) = (c.author(), role_of(c), c.now_ms);
    let k = find(c.state, task, comment)?;
    not_on_its_way(k, now)?;
    let requests = k.requests.clone();
    if k.source == TaskCommentSource::TeamReview {
        let asker = Some(k.author.clone())
            .filter(|a| *a != author && c.state.member(a).is_some_and(|m| m.state != MemberState::Gone));
        let place = named(work::get(c.state, task)?, k);
        let mut told = None;
        if let Some(asker) = asker {
            let said = format!("An answer to your note ({place}, comment {comment}):\n{}", quoted(&text));
            let id = talk::say(c, Some(task), MessageKind::Notice, "Factory", &said);
            talk::reply(c, &id, &asker);
            told = Some(id);
        }
        let k = find_mut(c.state, task, comment)?;
        k.replies.push(TaskCommentReply { id: talk::new_id(), author, role, at_ms: Some(now), text, own: false });
        k.requests.extend(told);
    } else {
        if k.draft.as_ref().is_some_and(|d| d.by == "You") {
            return Err(IdeError::invalid("The person wrote a reply themselves. Read it with `check` instead."));
        }
        if k.text.is_empty() || k.own {
            return Err(IdeError::invalid("This comment is the person's own."));
        }
        find_mut(c.state, task, comment)?.draft = Some(TaskCommentDraft {
            id: talk::new_id(),
            by: author,
            role,
            text,
            at_ms: now,
            request: None,
            checked: None,
            posting_ms: None,
            failed: None,
        });
        c.next = Some("The person reads it and posts it.".into());
    }
    answered(c, &requests);
    c.task = Some(task);
    c.touch(task);
    Ok(())
}

pub(super) fn check(c: &mut Change<'_>, task: u32, comment: &str, fine: bool, note: &str) -> IdeResult<()> {
    let by = c.author();
    let k = find_mut(c.state, task, comment)?;
    let requests = k.requests.clone();
    let draft = k.draft.as_mut().filter(|d| d.by == "You");
    let draft =
        draft.ok_or_else(|| IdeError::not_found("The person posted it or took it back. Nothing is left to check."))?;
    draft.checked = Some(TaskDraftCheck { by, fine, note: note.trim().into() });
    answered(c, &requests);
    c.task = Some(task);
    c.touch(task);
    Ok(())
}

pub(super) fn report(
    c: &mut Change<'_>,
    task: u32,
    comment: &str,
    doing: &str,
    done: bool,
    decision: Option<String>,
) -> IdeResult<()> {
    let doing = filled(doing)?;
    if let Some(id) = &decision
        && !c.state.decisions.iter().any(|d| d.id == *id)
    {
        return Err(IdeError::not_found(format!("There is no question {id}.")));
    }
    let k = find_mut(c.state, task, comment)?;
    let requests = k.requests.clone();
    (k.doing, k.done) = (Some(doing), done);
    if decision.is_some() {
        k.decision = decision;
    }
    if done {
        answered(c, &requests);
    }
    c.task = Some(task);
    c.touch(task);
    Ok(())
}

#[cfg(test)]
mod tests;
