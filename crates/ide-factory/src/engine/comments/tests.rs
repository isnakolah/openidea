use super::*;
use crate::engine::tests::{lead, member, project};
use crate::engine::{apply, settle as settle_all};
use crate::state::EffectKind;

const JIRA: TaskCommentSource = TaskCommentSource::Jira;
const PULL_REQUEST: TaskCommentSource = TaskCommentSource::PullRequest;

/// One task in review, with a ticket and a pull request.
struct Work {
    state: State,
    now: f64,
    /// What the host was given to do by the last change.
    effects: Vec<EffectKind>,
    made: Option<String>,
}

impl Work {
    fn new() -> Self {
        let mut state = project(1, 1);
        let mut task = TaskRecord::new(1, "Refuse orders after closing", 1000.0);
        task.card.state = TaskState::Review;
        task.checks_locked = true;
        task.started_ms = Some(1000.0);
        task.ticket = Some(Ticket { key: "CRT-1".into(), title: "Late orders".into(), kind: None, url: None });
        task.card.pull_request = Some(PullRequest {
            provider: "azureDevOps".into(),
            id: 7,
            url: None,
            title: "Late orders".into(),
            source: "fix/late".into(),
            target: "main".into(),
            state: PullRequestState::Open,
            approvals: 0,
            rejections: 0,
            checks: None,
            threads: 0,
            candidate: "A".into(),
            pushed: "c".into(),
            merge_commit: None,
            opened_ms: 0.0,
            checked_ms: None,
            required: None,
            build: None,
            build_url: None,
            repository: None,
        });
        state.tasks.insert(1, task);
        Self { state, now: 1e12, effects: vec![], made: None }
    }

    fn change<R>(&mut self, actor: &Actor, f: impl FnOnce(&mut Change<'_>) -> IdeResult<R>) -> IdeResult<R> {
        self.now += 1000.0;
        let mut after = self.state.clone();
        let mut c = Change::new(&mut after, actor, self.now);
        let result = f(&mut c)?;
        settle_all(&mut c);
        self.effects = c.effects.iter().map(|(_, kind)| kind.clone()).collect();
        self.made = c.made.clone();
        self.state = after;
        Ok(result)
    }

    fn act(&mut self, actor: &Actor, action: FactoryAction) -> IdeResult<()> {
        policy::check(&self.state, actor, &action)?;
        self.change(actor, |c| apply(c, action))
    }

    fn you(&mut self, action: FactoryAction) -> IdeResult<()> {
        self.act(&Actor::Person, action)
    }

    fn read(&mut self, source: TaskCommentSource, found: Vec<Found>) {
        self.change(&Actor::Host, |c| sync(c, 1, source, found)).unwrap();
    }

    fn posted(&mut self, comment: &str, result: Result<Sent, String>) {
        self.change(&Actor::Host, |c| posted(c, 1, comment, result)).unwrap();
    }

    fn all(&self) -> &[TaskComment] {
        &self.state.tasks[&1].comments
    }

    fn one(&self, id: &str) -> &TaskComment {
        self.all().iter().find(|k| k.id == id).unwrap_or_else(|| panic!("no comment {id}"))
    }
}

fn ida(text: &str, at_ms: f64) -> Found {
    Found { id: jira_id("10"), author: "Ida Holm".into(), text: text.into(), at_ms: Some(at_ms), ..Found::default() }
}

fn noor(status: TaskThreadStatus, replies: Vec<TaskCommentReply>) -> Found {
    Found {
        id: thread_id(7, 3, 1),
        author: "Noor Bakr".into(),
        text: "Please add a case for a shop that closes after midnight.".into(),
        at_ms: Some(2000.0),
        path: Some("src/order.ts".into()),
        line: Some(100),
        thread: Some(status),
        replies,
        ..Found::default()
    }
}

fn reply_to(comment: &str, text: &str) -> FactoryAction {
    FactoryAction::CommentReply { task: 1, comment: comment.into(), text: text.into() }
}

fn post(comment: &str, resolve: bool) -> FactoryAction {
    FactoryAction::CommentPost { task: 1, comment: comment.into(), resolve }
}

fn sent(id: &str, resolved: bool) -> Result<Sent, String> {
    Ok(Sent { id: id.into(), url: None, resolved })
}

#[test]
fn times_are_read_as_jira_and_azure_devops_write_them() {
    assert_eq!(time_ms("1970-01-01T01:00:01.500+0100"), Some(1500.0));
    assert_eq!(time_ms("1970-01-01T00:00:02Z"), Some(2000.0));
    assert_eq!(time_ms("1970-01-01T00:00:02.0033333Z"), Some(2003.0));
    assert_eq!(time_ms(""), None);
    assert_eq!(time_ms("yesterday"), None);
}

#[test]
fn a_comment_is_new_answered_or_older_than_the_task() {
    let mut w = Work::new();
    w.read(JIRA, vec![ida("When does it open again?", 500.0)]);
    assert_eq!(w.one("jira:10").state, TaskCommentState::Earlier);
    w.read(JIRA, vec![Found { names_you: true, ..ida("When does it open again?", 500.0) }]);
    assert_eq!(w.one("jira:10").state, TaskCommentState::New, "it asks the person by name");
    let mine = Found {
        id: jira_id("11"),
        author: "D".into(),
        own: true,
        text: "Soon.".into(),
        at_ms: Some(3000.0),
        ..Found::default()
    };
    w.read(JIRA, vec![ida("When does it open again?", 2000.0), mine]);
    assert_eq!(w.one("jira:10").state, TaskCommentState::Answered);
    assert_eq!((w.one("jira:11").author.as_str(), w.one("jira:11").state), ("You", TaskCommentState::Posted));

    w.read(PULL_REQUEST, vec![noor(TaskThreadStatus::Active, vec![])]);
    assert_eq!(w.one("pr:7:3:1").state, TaskCommentState::New);
    assert_eq!(w.all().len(), 3, "one source leaves the others alone");
    w.read(PULL_REQUEST, vec![noor(TaskThreadStatus::WontFix, vec![])]);
    assert_eq!(w.one("pr:7:3:1").state, TaskCommentState::Closed);
}

#[test]
fn a_reply_waits_until_the_person_posts_it() {
    let mut w = Work::new();
    w.read(PULL_REQUEST, vec![noor(TaskThreadStatus::Active, vec![])]);
    let id = "pr:7:3:1";
    assert!(w.you(reply_to(id, "  ")).is_err());
    w.you(reply_to(id, "Good catch.")).unwrap();
    let k = w.one(id);
    assert_eq!((k.state, k.replies.len()), (TaskCommentState::ReplyWaits, 0));
    let request = k.draft.as_ref().unwrap().request.clone().unwrap();
    let asked = w.state.message(&request).unwrap();
    assert!(asked.text.contains("> Good catch.") && asked.text.contains(id), "{}", asked.text);
    assert_eq!(asked.deliveries[0].member.as_deref(), Some("Lead"));

    // Only the Lead reads it, and nobody but the person posts it.
    let check = FactoryAction::CommentCheck { task: 1, comment: id.into(), fine: false, note: "Not decided.".into() };
    let builder = member(&w.state, "Builder-1");
    assert!(w.act(&builder, check.clone()).is_err());
    w.act(&lead(), check).unwrap();
    assert!(!w.one(id).draft.as_ref().unwrap().checked.as_ref().unwrap().fine);
    assert_eq!(w.state.message(&request).unwrap().deliveries[0].state, DeliveryState::Answered);
    assert!(w.act(&lead(), post(id, false)).is_err());

    w.you(post(id, true)).unwrap();
    assert!(w.you(post(id, true)).is_err(), "it is on its way");
    assert!(w.you(FactoryAction::CommentDiscard { task: 1, comment: id.into() }).is_err());
    w.posted(id, Err("Azure DevOps did not respond in time".into()));
    let d = w.one(id).draft.as_ref().unwrap();
    assert_eq!((d.text.as_str(), d.posting_ms), ("Good catch.", None));
    assert_eq!(d.failed.as_deref(), Some("Azure DevOps did not respond in time"));

    w.you(post(id, true)).unwrap();
    w.posted(id, sent("pr:7:3:2", true));
    let k = w.one(id);
    assert_eq!((k.state, k.thread), (TaskCommentState::Closed, Some(TaskThreadStatus::Resolved)));
    assert_eq!(
        (k.replies[0].id.as_str(), k.replies[0].text.as_str(), k.replies[0].own),
        ("pr:7:3:2", "Good catch.", true)
    );
    assert!(k.draft.is_none());
}

#[test]
fn a_jira_reply_stays_under_the_comment_it_answers() {
    let mut w = Work::new();
    w.read(JIRA, vec![ida("When?", 2000.0)]);
    w.you(reply_to("jira:10", "Today.")).unwrap();
    w.you(post("jira:10", false)).unwrap();
    w.posted("jira:10", sent("jira:12", false));
    let mine =
        |text: &str| Found { id: jira_id("12"), own: true, text: text.into(), at_ms: Some(4000.0), ..Found::default() };
    w.read(JIRA, vec![ida("When?", 2000.0), mine("Today, I hope.")]);
    assert_eq!(w.all().len(), 1);
    assert_eq!(w.one("jira:10").replies[0].text, "Today, I hope.");
    assert_eq!(w.one("jira:10").state, TaskCommentState::Answered);
    // Deleted there, it goes here.
    w.read(JIRA, vec![ida("When?", 2000.0)]);
    assert!(w.one("jira:10").replies.is_empty());
}

#[test]
fn a_new_comment_is_a_draft_until_it_is_there() {
    let mut w = Work::new();
    let write = |source| FactoryAction::CommentWrite { task: 1, source, text: "Closing time is fixed.".into() };
    assert!(w.you(write(TaskCommentSource::TeamReview)).is_err());
    w.you(write(JIRA)).unwrap();
    let id = w.all()[0].id.clone();
    assert_eq!(w.all()[0].state, TaskCommentState::ReplyWaits);
    assert_eq!(place(&w.state, 1, &id, None).unwrap(), Place::Jira { key: "CRT-1".into(), comment: None });
    // Reading Jira meanwhile does not take it away.
    w.read(JIRA, vec![ida("When?", 2000.0)]);
    assert_eq!(w.all().len(), 2);
    w.you(post(&id, false)).unwrap();
    w.posted(&id, sent("jira:20", false));
    let k = w.one("jira:20");
    assert_eq!((k.text.as_str(), k.state, k.own), ("Closing time is fixed.", TaskCommentState::Posted, true));

    w.you(write(PULL_REQUEST)).unwrap();
    let id = w.all().iter().find(|k| k.source == PULL_REQUEST).unwrap().id.clone();
    assert_eq!(place(&w.state, 1, &id, None).unwrap(), Place::PullRequest { id: 7, thread: None });
    w.you(FactoryAction::CommentDiscard { task: 1, comment: id }).unwrap();
    assert!(!w.all().iter().any(|k| k.source == PULL_REQUEST));

    w.state.tasks.get_mut(&1).unwrap().ticket = None;
    assert!(w.you(write(JIRA)).is_err(), "there is no ticket to write to");
}

fn post_now(source: TaskCommentSource, text: &str, reply_to: Option<&str>) -> FactoryAction {
    FactoryAction::CommentPostNow { task: 1, source, text: text.into(), reply_to: reply_to.map(Into::into) }
}

#[test]
fn a_comment_goes_to_jira_at_once_and_the_lead_is_not_asked() {
    let mut w = Work::new();
    // Only the Lead is woken then: whatever wakes it here is the comment.
    w.state.paused = true;
    assert!(w.you(post_now(JIRA, "  ", None)).is_err());
    assert!(w.you(post_now(TaskCommentSource::TeamReview, "Hi", None)).is_err());
    assert!(w.act(&lead(), post_now(JIRA, "Hi", None)).is_err());
    let before = w.state.messages.len();
    w.you(post_now(JIRA, "Closing time is fixed.", None)).unwrap();
    let id = w.made.clone().unwrap();
    assert!(!w.effects.iter().any(|k| matches!(k, EffectKind::Wake { .. })));
    assert_eq!(w.state.messages.len(), before, "nobody is asked to read it first");
    assert_eq!(draft_of(&w.state, 1, &id).unwrap(), "Closing time is fixed.");
    assert_eq!(place(&w.state, 1, &id, None).unwrap(), Place::Jira { key: "CRT-1".into(), comment: None });
    assert_eq!(w.state.outward, None);
    w.posted(&id, sent("jira:20", false));
    assert_eq!(w.one("jira:20").text, "Closing time is fixed.");
    assert_eq!(w.state.outward.as_deref(), Some("A comment was posted in CRT-1"));
    w.you(FactoryAction::CommentDelete { task: 1, comment: "jira:20".into(), reply: None }).unwrap();
    assert!(w.all().is_empty());
}

#[test]
fn a_reply_goes_to_the_pull_request_at_once_and_is_named_by_its_own_id() {
    let mut w = Work::new();
    w.read(PULL_REQUEST, vec![noor(TaskThreadStatus::Active, vec![])]);
    let id = "pr:7:3:1";
    assert!(w.you(post_now(JIRA, "Added.", Some(id))).is_err(), "it is not in Jira");
    assert!(w.you(post_now(PULL_REQUEST, "Added.", Some("pr:7:9:1"))).is_err());
    w.you(post_now(PULL_REQUEST, "Added.", Some(id))).unwrap();
    assert_eq!(w.made.as_deref(), Some(id));
    assert_eq!(place(&w.state, 1, id, None).unwrap(), Place::PullRequest { id: 7, thread: Some((3, 1)) });
    assert!(w.you(post_now(PULL_REQUEST, "Added.", Some(id))).is_err(), "it is on its way");
    w.posted(id, sent("pr:7:3:2", false));
    assert_eq!(w.one(id).replies[0].text, "Added.");
    assert_eq!(w.state.outward.as_deref(), Some("A comment was posted on pull request 7"));
    // Undo has only the id of what was posted.
    assert_eq!(place(&w.state, 1, "pr:7:3:2", None).unwrap(), Place::PullRequest { id: 7, thread: Some((3, 2)) });
    w.you(FactoryAction::CommentDelete { task: 1, comment: "pr:7:3:2".into(), reply: None }).unwrap();
    assert!(w.one(id).replies.is_empty());
    assert!(w.you(FactoryAction::CommentDelete { task: 1, comment: id.into(), reply: None }).is_err());
}

#[test]
fn what_could_not_be_posted_stays_as_a_draft_with_its_reason() {
    let mut w = Work::new();
    w.you(post_now(JIRA, "Closing time is fixed.", None)).unwrap();
    let id = w.made.clone().unwrap();
    w.posted(&id, Err("Jira did not respond in time".into()));
    let d = w.one(&id).draft.as_ref().unwrap();
    assert_eq!((d.text.as_str(), d.posting_ms), ("Closing time is fixed.", None));
    assert_eq!(d.failed.as_deref(), Some("Jira did not respond in time"));
    assert_eq!(w.state.outward, None);
    // Sent once more, it is the same comment.
    w.you(post_now(JIRA, "Closing time is fixed.", None)).unwrap();
    assert_eq!((w.made.as_ref(), w.all().len()), (Some(&id), 1));
    w.posted(&id, sent("jira:20", false));
}

const THREAD: &str = "pr:7:3:1";

/// A thread under which a reply of the Lead's waits.
fn with_a_draft_of_the_leads() -> Work {
    let mut w = Work::new();
    w.read(PULL_REQUEST, vec![noor(TaskThreadStatus::Active, vec![])]);
    w.act(&lead(), FactoryAction::CommentAnswer { task: 1, comment: THREAD.into(), text: "Done.".into() }).unwrap();
    w
}

/// The comment as the record stores it.
fn stored(w: &Work) -> String {
    serde_json::to_string(w.one(THREAD)).unwrap()
}

#[test]
fn a_reply_posted_over_the_leads_draft_drops_it_only_once_it_is_there() {
    let mut w = with_a_draft_of_the_leads();
    let before = stored(&w);
    assert!(!before.contains("kept"), "a record without one is as it was");

    w.you(post_now(PULL_REQUEST, "Added.", Some(THREAD))).unwrap();
    assert_eq!(draft_of(&w.state, 1, THREAD).unwrap(), "Added.");
    w.posted(THREAD, Err("Azure DevOps did not respond in time".into()));
    assert_eq!(stored(&w), before);

    w.you(post_now(PULL_REQUEST, "Added.", Some(THREAD))).unwrap();
    w.posted(THREAD, sent("pr:7:3:2", false));
    let k = w.one(THREAD);
    assert_eq!((&k.draft, &k.kept, k.replies[0].text.as_str()), (&None, &None, "Added."));
}

#[test]
fn a_crash_while_a_reply_is_posted_over_the_leads_draft_loses_neither() {
    let mut w = with_a_draft_of_the_leads();
    let before = stored(&w);
    w.you(post_now(PULL_REQUEST, "Added.", Some(THREAD))).unwrap();
    // The record is read again after the crash.
    let record = serde_json::to_string(&w.state.tasks[&1]).unwrap();
    w.state.tasks.insert(1, serde_json::from_str(&record).unwrap());
    w.change(&Actor::Host, |c| {
        cut_off(c);
        Ok(())
    })
    .unwrap();
    // It was not there, and the pull request was read since.
    w.read(PULL_REQUEST, vec![noor(TaskThreadStatus::Active, vec![])]);
    let k = w.one(THREAD);
    let d = k.draft.as_ref().unwrap();
    assert_eq!((d.text.as_str(), d.posting_ms, d.failed.is_some()), ("Added.", None, true));
    assert_eq!(k.kept.as_ref().unwrap().text, "Done.");

    // Posted once more from the draft, a failure leaves these words: they are nowhere else now.
    w.you(post(THREAD, false)).unwrap();
    w.posted(THREAD, Err("Azure DevOps did not respond in time".into()));
    assert_eq!(draft_of(&w.state, 1, THREAD).unwrap(), "Added.");

    // Discarded, the Lead's is back. What is heard of the old post does not touch it.
    w.you(FactoryAction::CommentDiscard { task: 1, comment: THREAD.into() }).unwrap();
    assert_eq!(stored(&w), before);
    w.posted(THREAD, sent("pr:7:3:2", false));
    assert_eq!(stored(&w), before);
}

#[test]
fn the_team_works_on_a_comment_and_drafts_the_reply() {
    let mut w = Work::new();
    w.read(PULL_REQUEST, vec![noor(TaskThreadStatus::Active, vec![])]);
    let id = "pr:7:3:1";
    let send = FactoryAction::CommentSend { task: 1, comment: id.into(), note: Some("Use 01:00.".into()) };
    assert!(w.act(&lead(), send.clone()).is_err());
    w.you(send).unwrap();
    assert_eq!((w.one(id).state, w.one(id).note.as_deref()), (TaskCommentState::AtWork, Some("Use 01:00.")));
    let asked = w.state.message(&w.one(id).requests[0]).unwrap();
    assert!(asked.text.contains("Noor Bakr on the pull request, src/order.ts:101"), "{}", asked.text);

    let report = |done| FactoryAction::CommentReport {
        task: 1,
        comment: id.into(),
        doing: "The Tester adds the case.".into(),
        done,
        decision: None,
    };
    w.act(&lead(), report(false)).unwrap();
    assert_eq!(w.one(id).doing.as_deref(), Some("The Tester adds the case."));
    let answer = FactoryAction::CommentAnswer { task: 1, comment: id.into(), text: "Added.".into() };
    assert!(w.you(answer.clone()).is_err());
    w.act(&lead(), answer.clone()).unwrap();
    let d = w.one(id).draft.as_ref().unwrap();
    assert_eq!((d.by.as_str(), d.role, d.text.as_str()), ("Lead", Some(Role::Lead), "Added."));
    // The person's own words are never written over.
    w.you(reply_to(id, "Mine.")).unwrap();
    assert!(w.act(&lead(), answer).is_err());
    assert_eq!(draft_of(&w.state, 1, id).unwrap(), "Mine.");
    // Reading the thread again keeps all of it.
    w.read(PULL_REQUEST, vec![noor(TaskThreadStatus::Active, vec![])]);
    assert_eq!(draft_of(&w.state, 1, id).unwrap(), "Mine.");
    w.you(FactoryAction::CommentDiscard { task: 1, comment: id.into() }).unwrap();
    w.act(&lead(), report(true)).unwrap();
    assert_eq!(w.one(id).state, TaskCommentState::Done);
}

#[test]
fn a_comment_waits_for_the_question_it_led_to() {
    let mut w = Work::new();
    w.read(JIRA, vec![ida("When?", 2000.0)]);
    let decision = NewDecision {
        kind: DecisionKind::Plan,
        task: Some(1),
        question: "Add the opening time?".into(),
        recommendation: None,
        why: None,
        impact: vec![],
        options: vec![],
        diff: None,
        blocks: vec![],
    };
    w.act(&lead(), FactoryAction::AskPerson { decision }).unwrap();
    let asked = w.state.waiting().next().unwrap().clone();
    let report = |decision: &str| FactoryAction::CommentReport {
        task: 1,
        comment: "jira:10".into(),
        doing: "I ask you first.".into(),
        done: false,
        decision: Some(decision.into()),
    };
    assert!(w.act(&lead(), report("nothing")).is_err());
    w.act(&lead(), report(&asked.id)).unwrap();
    assert_eq!(w.one("jira:10").state, TaskCommentState::WaitsForYou);
    let (id, revision) = (asked.id, asked.revision);
    // A reply of their own does not answer the question.
    w.you(reply_to("jira:10", "I ask the team.")).unwrap();
    w.you(post("jira:10", false)).unwrap();
    w.posted("jira:10", sent("jira:11", false));
    assert_eq!(w.one("jira:10").state, TaskCommentState::WaitsForYou);
    assert_eq!(w.one("jira:10").doing.as_deref(), Some("I ask you first."));
    w.you(FactoryAction::Decide { decision: id, revision, option: "allow".into(), note: None }).unwrap();
    assert_eq!((w.one("jira:10").state, w.one("jira:10").doing.clone()), (TaskCommentState::Answered, None));
    let later = FactoryAction::CommentReport {
        task: 1,
        comment: "jira:10".into(),
        doing: "The Builder adds it.".into(),
        done: false,
        decision: None,
    };
    w.act(&lead(), later).unwrap();
    assert_eq!(w.one("jira:10").doing.as_deref(), Some("The Builder adds it."));
}

#[test]
fn a_note_on_a_line_is_answered_and_settled_here() {
    let mut w = Work::new();
    let note = |path: &str| FactoryAction::CommentOnLine {
        task: 1,
        path: path.into(),
        line: 56,
        text: "Is `now` needed?".into(),
        blocking: false,
    };
    let builder = member(&w.state, "Builder-1");
    assert!(w.act(&builder, note("src/order.ts")).is_err());
    assert!(w.you(note("src/order.ts")).is_err());
    assert!(w.act(&lead(), note("../other.ts")).is_err());
    w.act(&lead(), note("src/order.ts")).unwrap();
    w.act(&lead(), note("src/order.ts")).unwrap();
    assert_eq!(w.all().len(), 1, "said twice, it is one note");
    let id = w.all()[0].id.clone();
    assert_eq!((w.one(&id).line, w.one(&id).blocking), (Some(56), Some(false)));
    assert_eq!(place(&w.state, 1, &id, None).unwrap(), Place::Here);

    w.act(&builder, FactoryAction::CommentAnswer { task: 1, comment: id.clone(), text: "Yes.".into() }).unwrap();
    assert_eq!((w.one(&id).state, w.one(&id).replies[0].role), (TaskCommentState::Answered, Some(Role::Builder)));
    w.you(reply_to(&id, "Then keep it.")).unwrap();
    assert!(w.one(&id).draft.is_none(), "nothing goes outside, so nothing waits");
    assert_eq!(w.one(&id).replies.len(), 2);
    let thread = |status| FactoryAction::CommentThread { task: 1, comment: id.clone(), status };
    assert!(w.act(&builder, thread(TaskThreadStatus::Resolved)).is_err());
    w.you(thread(TaskThreadStatus::Resolved)).unwrap();
    assert_eq!(w.one(&id).state, TaskCommentState::Closed);
    w.you(thread(TaskThreadStatus::Active)).unwrap();
    assert_eq!(w.one(&id).state, TaskCommentState::Answered);
}

#[test]
fn only_the_persons_own_comments_change() {
    let mut w = Work::new();
    let mine = TaskCommentReply {
        id: thread_id(7, 3, 2),
        author: "You".into(),
        role: None,
        at_ms: Some(3000.0),
        text: "Yes".into(),
        own: true,
    };
    w.read(PULL_REQUEST, vec![noor(TaskThreadStatus::Active, vec![mine])]);
    let id = "pr:7:3:1";
    let edit = |reply: Option<&str>| FactoryAction::CommentEdit {
        task: 1,
        comment: id.into(),
        reply: reply.map(Into::into),
        text: "Yes, today".into(),
    };
    assert!(w.you(edit(None)).is_err());
    w.you(edit(Some("pr:7:3:2"))).unwrap();
    assert_eq!(w.one(id).replies[0].text, "Yes, today");
    assert_eq!(place(&w.state, 1, id, Some("pr:7:3:2")).unwrap(), Place::PullRequest { id: 7, thread: Some((3, 2)) });
    w.you(FactoryAction::CommentLike { task: 1, comment: id.into(), liked: true }).unwrap();
    assert!(w.one(id).liked);
    // The Lead settles its own notes, not what others wrote on the pull request.
    let status = TaskThreadStatus::Closed;
    assert!(w.act(&lead(), FactoryAction::CommentThread { task: 1, comment: id.into(), status }).is_err());
    let delete = FactoryAction::CommentDelete { task: 1, comment: id.into(), reply: Some("pr:7:3:2".into()) };
    w.you(delete).unwrap();
    assert!(w.one(id).replies.is_empty());
}

#[test]
fn a_post_cut_off_by_a_crash_is_not_repeated_by_itself() {
    let mut w = Work::new();
    w.read(JIRA, vec![ida("When?", 2000.0)]);
    w.you(reply_to("jira:10", "Today.")).unwrap();
    w.you(post("jira:10", false)).unwrap();
    w.change(&Actor::Host, |c| {
        cut_off(c);
        Ok(())
    })
    .unwrap();
    let d = w.one("jira:10").draft.as_ref().unwrap();
    assert_eq!((d.text.as_str(), d.posting_ms), ("Today.", None));
    assert!(d.failed.as_deref().unwrap().contains("Look whether it is there"));
}

/// A task stored by the version before comments were kept.
#[test]
fn a_record_without_comments_still_loads() {
    let mut old = serde_json::to_value(TaskRecord::new(1, "Old", 0.0)).unwrap();
    for new in ["comments", "moves"] {
        old.as_object_mut().unwrap().remove(new).unwrap();
    }
    let task: TaskRecord = serde_json::from_value(old).unwrap();
    assert!(task.comments.is_empty() && task.moves.is_empty());
}
