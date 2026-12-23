//! Extra access: asked in the task, answered by the Lead inside its delegation, bound to one
//! member and one piece of work, and over when that is handed on.

use super::{decide, talk, work};
use crate::change::{Change, FileChange};
use crate::model::*;
use crate::policy::{self, Access, denied};
use crate::state::{State, TaskRecord};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};

const ONCE: &str = "for this attempt";
const HANDOFF: &str = "until handoff";
pub(crate) const THIS_TASK: &str = "for this task only";

fn find<'a>(c: &'a mut Change<'_>, grant: &str) -> IdeResult<&'a mut Grant> {
    c.state.grants.iter_mut().find(|g| g.id == grant).ok_or_else(|| IdeError::not_found("There is no such request"))
}

pub(super) fn ask(c: &mut Change<'_>, task: u32, action: &str, target: &str, why: &str) -> IdeResult<()> {
    let (action, mut target, why) = (action.trim(), target.trim(), why.trim());
    let mut remark = "";
    if policy::is_edit(action) {
        (target, remark) = without_remark(target);
    }
    let why = &spaced_remark(remark, why);
    if action.is_empty() || target.is_empty() {
        return Err(IdeError::invalid("Say what you want to do and with what"));
    }
    if why.is_empty() {
        return Err(IdeError::invalid("Say why the task needs it"));
    }
    let record = work::get(c.state, task)?;
    c.task = Some(task);
    if record.card.state == TaskState::Done || record.is_aside() || record.is_mirror() {
        return Err(denied(format!("Nobody works on #{task} now, so it can't give you access.")));
    }
    let author = c.author();
    if !works_on(c.state, record, &author) && !c.is_lead() {
        return Err(denied(format!("You don't work on #{task}, so it can't give you access.")));
    }
    if policy::is_edit(action) {
        let path = policy::plain_path(target)
            .ok_or_else(|| denied(format!("{target} is outside the project. Nobody here can allow that.")))?;
        if policy::overlap(policy::AGREEMENT, &path) {
            return Err(denied("Nobody edits the factory's own agreement. Suggest the change to @Lead."));
        }
        if !matches!(policy::may_write(c.state, &author, task, &path), Access::Refused(_)) {
            c.next = Some("You may already do this. Go on.".into());
            return Ok(());
        }
    }
    let same = c.state.grants.iter().rev().find(|g| {
        g.task == task
            && g.by == author
            && g.action.eq_ignore_ascii_case(action)
            && g.target == target
            && matches!(g.state, GrantState::Waiting | GrantState::Escalated | GrantState::Active | GrantState::Denied)
    });
    if let Some(same) = same {
        c.made = Some(same.id.clone());
        c.next = Some(match same.state {
            GrantState::Active => "You already have this access.".into(),
            GrantState::Denied => format!(
                "This was declined{}. Asking again changes nothing; take another way.",
                same.note.as_ref().map(|n| format!(": {n}")).unwrap_or_default()
            ),
            _ => "This is already asked. The answer comes in the conversation.".into(),
        });
        return Ok(());
    }

    let id = talk::new_id();
    // The person gave it to every member of the role, once and for all.
    let agreed = crate::health::allowed(c.state, &author, task, action, target);
    if agreed || policy::is_edit(action) && !c.is_lead() && routine(c.state, task, target) {
        // Inside what was handed to the team and in nobody's way: no turn of the Lead for this.
        c.state.grants.push(Grant {
            id: id.clone(),
            task,
            by: author.clone(),
            action: action.into(),
            target: target.into(),
            why: why.into(),
            until: THIS_TASK.into(),
            state: GrantState::Active,
            asked_ms: c.now_ms,
            answered_ms: Some(c.now_ms),
            ended_ms: None,
            answered_by: Some("Factory".into()),
            note: agreed.then(|| crate::health::AGREED.into()),
            used: None,
            revision: 1,
        });
        let text = format!("{author} may {} {target} for this task. {why}", lower_first(action));
        let message = talk::say(c, Some(task), MessageKind::Grant, "Factory", &text);
        if let Some(m) = c.state.message_mut(&message) {
            m.grant = Some(id.clone());
        }
        c.message = Some(message);
        c.made = Some(id);
        c.next = Some("You may do this for the whole task. Go on.".into());
        return Ok(());
    }
    c.state.grants.push(Grant {
        id: id.clone(),
        task,
        by: author.clone(),
        action: action.into(),
        target: target.into(),
        why: why.into(),
        until: HANDOFF.into(),
        state: GrantState::Waiting,
        asked_ms: c.now_ms,
        answered_ms: None,
        ended_ms: None,
        answered_by: None,
        note: None,
        used: None,
        revision: 1,
    });
    let text = format!("@Lead I need to {} {target}. {why}", lower_first(action));
    let message = talk::say(c, Some(task), MessageKind::Grant, &author, &text);
    if let Some(m) = c.state.message_mut(&message) {
        m.grant = Some(id.clone());
    }
    c.message = Some(message.clone());
    c.made = Some(id.clone());
    // Nobody approves their own request, and nobody but the person a protected one.
    let to_person = policy::protected(c.state, action, target)
        .or_else(|| c.is_lead().then(|| "the Lead can't approve its own request".into()));
    match (to_person, talk::lead_name(c.state)) {
        (Some(why), _) => {
            escalate(c, &id, &why)?;
            c.next = Some("Only the person can allow this. They have been asked; go on with what you can do.".into());
        }
        (None, None) => escalate(c, &id, "there is no Lead to answer it")?,
        (None, Some(lead)) => {
            talk::send(c, &message, "Lead", Some(&lead), DeliveryState::Queued, None);
            c.next = Some("The Lead has been asked. The answer comes in this conversation.".into());
        }
    }
    c.made = Some(id);
    Ok(())
}

/// Whether the member holds the task or still has a request of it open.
fn works_on(state: &State, record: &TaskRecord, member: &str) -> bool {
    let mut asked = state.messages.iter().filter(|m| m.task == Some(record.card.id)).flat_map(|m| &m.deliveries);
    record.holder() == Some(member) || asked.any(|d| d.member.as_deref() == Some(member) && talk::is_open(d.state))
}

/// Whether an edit needs nobody's judgement: the person opened the place to the team, nothing keeps
/// this task out of it and no other work is at it now.
fn routine(state: &State, task: u32, target: &str) -> bool {
    let Some(path) = policy::plain_path(target) else { return false };
    let Some(record) = state.tasks.get(&task) else { return false };
    let d = &state.delegation;
    let open = d.may_change.is_empty() || d.may_change.iter().any(|p| policy::within(&path, p));
    let kept = d.by_request.iter().chain(&record.must_not_touch).any(|p| policy::overlap(p, &path));
    let taken = state.tasks.values().any(|t| {
        t.card.id != task
            && matches!(t.card.state, TaskState::Building | TaskState::Testing)
            && !t.is_aside()
            && t.may_touch.iter().any(|p| policy::overlap(p, &path))
    });
    open && !kept && !taken && !path.is_empty() && policy::lead_may_grant(state, "edit", &path).is_ok()
}

/// A path an agent explained, `test/tmp/ (deleted after the run)`: with the remark in it the
/// access would cover nothing.
fn without_remark(target: &str) -> (&str, &str) {
    match target.split_once(" (") {
        Some((path, remark)) if remark.ends_with(')') && remark.contains(' ') && !path.trim().is_empty() => {
            (path.trim_end(), remark.trim_end_matches(')'))
        }
        _ => (target, ""),
    }
}

fn spaced_remark(remark: &str, why: &str) -> String {
    if remark.is_empty() || why.is_empty() { why.to_owned() } else { format!("{why} ({remark})") }
}

fn lower_first(text: &str) -> String {
    let mut chars = text.chars();
    chars.next().map(|f| f.to_lowercase().chain(chars).collect()).unwrap_or_default()
}

fn escalate(c: &mut Change<'_>, grant: &str, why: &str) -> IdeResult<()> {
    let g = find(c, grant)?;
    g.state = GrantState::Escalated;
    g.revision += 1;
    let g = g.clone();
    decide::about_grant(c, &g, why);
    Ok(())
}

pub(super) fn answer(
    c: &mut Change<'_>,
    grant: &str,
    revision: u32,
    answer: GrantAnswer,
    note: Option<String>,
) -> IdeResult<()> {
    let author = c.author();
    let person = c.is_person();
    let g = find(c, grant)?.clone();
    c.task = Some(g.task);
    if g.revision != revision {
        return Err(IdeError::new(
            ErrorKind::OutOfSync,
            format!("This request has changed since you read it (revision {}, you have {revision}).", g.revision),
        ));
    }
    let open = g.state == GrantState::Waiting || person && g.state == GrantState::Escalated;
    if !open {
        return Err(IdeError::invalid("This request already has its answer."));
    }
    if g.by == author {
        return Err(denied("Nobody approves their own request. Send it to the person."));
    }
    let note = note.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty());
    let allow = |c: &Change<'_>, target: &str| {
        if person { Ok(()) } else { policy::lead_may_grant(c.state, &g.action, target) }
    };
    let (state, target, until, words, note) = match answer {
        GrantAnswer::ApproveOnce => {
            allow(c, &g.target)?;
            (GrantState::Active, g.target.clone(), ONCE, "Approved for this attempt.", note)
        }
        GrantAnswer::ApproveUntilHandoff => {
            allow(c, &g.target)?;
            (GrantState::Active, g.target.clone(), HANDOFF, "Approved until handoff.", note)
        }
        GrantAnswer::ApproveForTask => {
            allow(c, &g.target)?;
            (GrantState::Active, g.target.clone(), THIS_TASK, "Approved for this task.", note)
        }
        GrantAnswer::Narrow => {
            // The note begins with the smaller target; words may follow.
            let note = note.ok_or_else(|| IdeError::invalid("Begin the note with the smaller target"))?;
            let (target, rest) = note.split_once(char::is_whitespace).unwrap_or((&note, ""));
            let target = target.trim_end_matches([':', ',']).to_owned();
            if target == g.target || !policy::within(&target, &g.target) {
                return Err(IdeError::invalid(format!(
                    "{target} is not a part of {}. Begin the note with the smaller target.",
                    g.target
                )));
            }
            allow(c, &target)?;
            let rest = rest.trim().to_owned();
            (GrantState::Active, target, ONCE, "Approved for less than was asked:", (!rest.is_empty()).then_some(rest))
        }
        GrantAnswer::Deny => {
            let note = note.ok_or_else(|| IdeError::invalid("Say why, and what to do instead"))?;
            (GrantState::Denied, g.target.clone(), HANDOFF, "Declined.", Some(note))
        }
        GrantAnswer::Escalate => {
            if person {
                return Err(IdeError::invalid("It is already yours to answer."));
            }
            escalate(c, grant, note.as_deref().unwrap_or("the Lead asks you to decide"))?;
            let reply = format!("I have asked the person. Until then, go on without it.{}", spaced(note.as_deref()));
            finish(c, &g, &author, &reply);
            return Ok(());
        }
    };
    let now = c.now_ms;
    let narrowed = target != g.target;
    let record = find(c, grant)?;
    record.state = state;
    record.target = target.clone();
    record.until = until.into();
    record.answered_ms = Some(now);
    record.answered_by = Some(author.clone());
    record.note = note.clone();
    record.revision += 1;
    decide::withdraw(c, g.task, |d| d.id == decide::grant_decision(&g.id));
    let what = if narrowed { format!("{words} {target}.") } else { words.to_owned() };
    finish(c, &g, &author, &format!("{what}{}", spaced(note.as_deref())));
    Ok(())
}

fn spaced(note: Option<&str>) -> String {
    note.map(|n| format!(" {n}")).unwrap_or_default()
}

/// Puts the answer under the request and lets the member know.
fn finish(c: &mut Change<'_>, g: &Grant, author: &str, text: &str) {
    let asked = c.state.messages.iter().rev().find(|m| m.grant.as_deref() == Some(&g.id)).map(|m| m.id.clone());
    let reply = talk::say(c, Some(g.task), MessageKind::Grant, author, text);
    if let Some(m) = c.state.message_mut(&reply) {
        m.grant = Some(g.id.clone());
        m.reply_to = asked.clone();
    }
    c.message = Some(reply.clone());
    let now = c.now_ms;
    if let Some(m) = asked.and_then(|id| c.state.message_mut(&id)) {
        for d in m.deliveries.iter_mut().filter(|d| talk::is_open(d.state)) {
            d.state = DeliveryState::Answered;
            d.answer = Some(reply.clone());
            d.at_ms = now;
            d.reason = None;
        }
    }
    if c.state.member(&g.by).is_some_and(|m| m.state != MemberState::Gone) {
        talk::reply(c, &reply, &g.by);
    }
}

/// The person's answer to a request that reached them.
pub(super) fn person_answered(c: &mut Change<'_>, grant: &str, allow: bool, note: Option<&str>) -> IdeResult<()> {
    let now = c.now_ms;
    let g = find(c, grant)?;
    if !matches!(g.state, GrantState::Escalated | GrantState::Waiting) {
        return Ok(());
    }
    g.state = if allow { GrantState::Active } else { GrantState::Denied };
    g.until = THIS_TASK.into();
    g.answered_ms = Some(now);
    g.answered_by = Some("You".into());
    g.note = note.map(Into::into);
    g.revision += 1;
    let g = g.clone();
    let text = if allow { "Allowed, for this task only." } else { "Declined." };
    finish(c, &g, "You", &format!("{text}{}", spaced(note)));
    Ok(())
}

/// The person agreed that a role does something without asking: that answers whoever asked already.
pub(super) fn agreed(c: &mut Change<'_>) {
    let now = c.now_ms;
    let open = |g: &&Grant| {
        matches!(g.state, GrantState::Waiting | GrantState::Escalated)
            && crate::health::allowed(c.state, &g.by, g.task, &g.action, &g.target)
    };
    let asked: Vec<String> = c.state.grants.iter().filter(open).map(|g| g.id.clone()).collect();
    for id in asked {
        let Ok(g) = find(c, &id) else { continue };
        g.state = GrantState::Active;
        g.until = THIS_TASK.into();
        g.answered_ms = Some(now);
        g.answered_by = Some("Factory".into());
        g.note = Some(crate::health::AGREED.into());
        g.revision += 1;
        let g = g.clone();
        decide::withdraw(c, g.task, |d| d.id == decide::grant_decision(&g.id));
        finish(c, &g, "Factory", "Allowed, for this task only.");
        c.touch(g.task);
    }
}

/// Access the person gave with a decision about a proposed change: exactly its files.
pub(super) fn give(c: &mut Change<'_>, task: u32, by: &str, files: Vec<String>, why: &str) {
    for target in files {
        c.state.grants.push(Grant {
            id: talk::new_id(),
            task,
            by: by.into(),
            action: "Edit".into(),
            target,
            why: why.into(),
            until: THIS_TASK.into(),
            state: GrantState::Active,
            asked_ms: c.now_ms,
            answered_ms: Some(c.now_ms),
            ended_ms: None,
            answered_by: Some("You".into()),
            note: None,
            used: None,
            revision: 1,
        });
    }
}

pub(super) fn revoke(c: &mut Change<'_>, grant: &str) -> IdeResult<()> {
    let now = c.now_ms;
    let author = c.author();
    let g = find(c, grant)?;
    if g.state != GrantState::Active {
        return Err(IdeError::invalid("This access is not open."));
    }
    if author != "You" && g.answered_by.as_deref() == Some("You") {
        return Err(denied("The person gave this access. Only they take it back."));
    }
    g.state = GrantState::Revoked;
    g.ended_ms = Some(now);
    g.revision += 1;
    let g = g.clone();
    c.task = Some(g.task);
    let text = format!("Access to {} taken back.", g.target);
    let message = talk::say(c, Some(g.task), MessageKind::Grant, &author, &text);
    if let Some(m) = c.state.message_mut(&message) {
        m.grant = Some(g.id.clone());
    }
    if c.state.member(&g.by).is_some_and(|m| m.state != MemberState::Gone) {
        talk::send(c, &message, &g.by, Some(&g.by), DeliveryState::ForInformation, None);
    }
    c.message = Some(message);
    Ok(())
}

/// The person gives back what they took: the access goes on to the end it had, and no further.
pub(super) fn give_back(c: &mut Change<'_>, grant: &str) -> IdeResult<()> {
    if !c.is_person() {
        return Err(denied("Only the person gives an access back."));
    }
    let g = find(c, grant)?.clone();
    match g.state {
        GrantState::Revoked => {}
        GrantState::Active => return Err(IdeError::invalid("This access is open already.")),
        _ => return Err(IdeError::invalid("This access was not taken back.")),
    }
    // Taking it back was the last that was said about it.
    let last = c.state.messages.iter().rev().find(|m| m.grant.as_deref() == Some(&g.id));
    if last.is_none_or(|m| m.author != "You") {
        return Err(denied("You did not take this access back. The member can ask for it again."));
    }
    if is_past(c.state, &g) {
        return Err(IdeError::invalid("This access would have ended by now. The member can ask for it again."));
    }
    let record = find(c, grant)?;
    record.state = GrantState::Active;
    record.ended_ms = None;
    record.revision += 1;
    c.task = Some(g.task);
    let text = format!("Access to {} given back.", g.target);
    let message = talk::say(c, Some(g.task), MessageKind::Grant, "You", &text);
    if let Some(m) = c.state.message_mut(&message) {
        m.grant = Some(g.id.clone());
    }
    if c.state.member(&g.by).is_some_and(|m| m.state != MemberState::Gone) {
        talk::send(c, &message, &g.by, Some(&g.by), DeliveryState::ForInformation, None);
    }
    c.made = Some(g.id);
    c.message = Some(message);
    Ok(())
}

/// Whether an access that was taken back would be over by now ([`end_for`], [`end_task`]).
fn is_past(state: &State, g: &Grant) -> bool {
    let Some(record) = state.tasks.get(&g.task) else { return true };
    let mut since = record.moves.iter().filter(|m| g.ended_ms.is_none_or(|ended| m.at_ms > ended));
    if record.card.state == TaskState::Done || since.clone().any(|m| m.state == TaskState::Done) {
        return true;
    }
    let for_the_task = g.until == THIS_TASK || g.answered_by.as_deref() == Some("You");
    !for_the_task && (!works_on(state, record, &g.by) || since.next().is_some())
}

/// The host used an access for `member`. One given for one attempt at something other than
/// editing is over with that; the change refuses a second use.
pub fn use_access(c: &mut Change<'_>, grant: &str, used: &str) -> IdeResult<()> {
    let now = c.now_ms;
    let g = find(c, grant)?;
    if g.state != GrantState::Active {
        return Err(denied("This access is over. Ask again."));
    }
    g.used = Some(used.into());
    if g.until == ONCE && !policy::is_edit(&g.action) {
        g.state = GrantState::Used;
        g.ended_ms = Some(now);
    }
    g.revision += 1;
    let task = g.task;
    c.touch(task);
    Ok(())
}

/// Notes on each access what the candidate used it for.
pub(super) fn record_use(c: &mut Change<'_>, task: u32, member: &str, files: &[FileChange]) {
    for g in &mut c.state.grants {
        if g.task != task || g.state != GrantState::Active || !policy::is_edit(&g.action) {
            continue;
        }
        if g.by != member && g.answered_by.as_deref() != Some("You") && g.until != THIS_TASK {
            continue;
        }
        let under: Vec<&FileChange> = files.iter().filter(|f| policy::covers(&g.target, &f.path)).collect();
        if !under.is_empty() {
            let (added, removed) = under.iter().fold((0, 0), |(a, r), f| (a + f.added, r + f.removed));
            g.used = Some(format!("{}, +{added} −{removed}", super::view::digits(under.len(), "file", "files")));
        }
    }
}

/// The member no longer works on the task: what it was given until then is over, whoever comes next.
pub(super) fn end_for(c: &mut Change<'_>, task: u32, member: &str) {
    let now = c.now_ms;
    let mut unanswered = Vec::new();
    for g in c.state.grants.iter_mut().filter(|g| g.task == task && g.by == member) {
        let by_person = g.answered_by.as_deref() == Some("You");
        match g.state {
            // What is given for the task stays until the task is over.
            GrantState::Active if g.until == THIS_TASK => continue,
            GrantState::Active if !by_person => {
                g.state = if g.until == ONCE && g.used.is_some() { GrantState::Used } else { GrantState::Ended };
            }
            GrantState::Waiting => {
                g.state = GrantState::Ended;
                g.note = Some("The work was handed on before an answer.".into());
                unanswered.push(g.id.clone());
            }
            _ => continue,
        }
        g.ended_ms = Some(now);
        g.revision += 1;
    }
    for m in c.state.messages.iter_mut().filter(|m| m.grant.as_ref().is_some_and(|g| unanswered.contains(g))) {
        for d in m.deliveries.iter_mut().filter(|d| talk::is_open(d.state)) {
            d.state = DeliveryState::ForInformation;
            d.reason = Some("The work was handed on before an answer.".into());
        }
    }
}

/// The task is over: nothing given or asked for it stays open.
pub(super) fn end_task(c: &mut Change<'_>, task: u32) {
    let now = c.now_ms;
    let open = |g: &&mut Grant| {
        g.task == task && matches!(g.state, GrantState::Active | GrantState::Waiting | GrantState::Escalated)
    };
    for g in c.state.grants.iter_mut().filter(open) {
        g.state = GrantState::Ended;
        g.ended_ms = Some(now);
        g.revision += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::limits::fixture::{T0, state, task};
    use crate::state::{Actor, Lease};

    const PERSON: Actor = Actor::Person;

    fn lead() -> Actor {
        Actor::Member { name: "Lead".into(), role: Role::Lead }
    }

    /// Builder-1 builds task 1 and was given an edit by the Lead.
    fn given(until: &str) -> State {
        let mut s = state();
        let builder = serde_json::json!({
            "name": "Builder-1", "label": "Builder 1", "short": "B1", "role": "builder", "state": "working",
            "session": "s1", "task": 1, "queued": 0, "responsibility": "", "tools": [], "addedByLead": false,
        });
        s.members = vec![serde_json::from_value(builder).unwrap()];
        let mut t = task(1, TaskSize::Small);
        work::enter(&mut t, TaskState::Building, T0);
        t.lease = Some(Lease { member: "Builder-1".into(), generation: 1, until_ms: T0 + 1e9 });
        s.tasks.insert(1, t);
        let mut c = Change::new(&mut s, &PERSON, T0);
        give(&mut c, 1, "Builder-1", vec!["src/shared/Clock.cs".into()], "The opening hours need it");
        let g = &mut s.grants[0];
        (g.id, g.until, g.answered_by) = ("g1".into(), until.into(), Some("Lead".into()));
        s
    }

    fn take(s: &mut State, actor: &Actor, at_ms: f64) {
        revoke(&mut Change::new(s, actor, at_ms), "g1").unwrap();
    }

    fn back(s: &mut State, at_ms: f64) -> IdeResult<()> {
        give_back(&mut Change::new(s, &PERSON, at_ms), "g1")
    }

    fn hand_on(s: &mut State, at_ms: f64) {
        end_for(&mut Change::new(s, &PERSON, at_ms), 1, "Builder-1");
        let t = s.tasks.get_mut(&1).unwrap();
        t.lease = None;
        work::enter(t, TaskState::Testing, at_ms);
    }

    #[test]
    fn what_the_person_took_back_goes_on_to_its_old_end() {
        for until in [ONCE, HANDOFF, THIS_TASK] {
            let mut s = given(until);
            assert!(back(&mut s, T0).is_err(), "it was not taken back");
            take(&mut s, &PERSON, T0 + 1.0);
            let may = |s: &State| policy::may_write(s, "Builder-1", 1, "src/shared/Clock.cs");
            assert!(!matches!(may(&s), Access::Grant(_)));
            back(&mut s, T0 + 2.0).unwrap();
            let g = &s.grants[0];
            assert_eq!((g.state, g.ended_ms, g.until.as_str()), (GrantState::Active, None, until));
            assert!(matches!(may(&s), Access::Grant(_)));
            let told = s.messages.last().unwrap();
            assert_eq!(
                (told.author.as_str(), told.text.as_str()),
                ("You", "Access to src/shared/Clock.cs given back.")
            );
            assert_eq!(told.deliveries[0].member.as_deref(), Some("Builder-1"));
            // Once is enough.
            assert!(back(&mut s, T0 + 3.0).is_err());
            assert_eq!(s.messages.iter().filter(|m| m.text.ends_with("given back.")).count(), 1);
            // The old end is still its end.
            hand_on(&mut s, T0 + 4.0);
            let open = s.grants[0].state == GrantState::Active;
            assert_eq!(open, until == THIS_TASK, "{until}");
        }
    }

    #[test]
    fn nothing_is_given_back_after_its_end() {
        let mut s = given(HANDOFF);
        take(&mut s, &PERSON, T0 + 1.0);
        hand_on(&mut s, T0 + 2.0);
        assert!(back(&mut s, T0 + 3.0).is_err());
        // The Builder has it again, which is another piece of work.
        let t = s.tasks.get_mut(&1).unwrap();
        t.lease = Some(Lease { member: "Builder-1".into(), generation: 2, until_ms: T0 + 1e9 });
        work::enter(t, TaskState::Building, T0 + 4.0);
        assert!(back(&mut s, T0 + 5.0).is_err());
        assert_eq!(s.grants[0].state, GrantState::Revoked);

        let mut s = given(THIS_TASK);
        take(&mut s, &PERSON, T0 + 1.0);
        hand_on(&mut s, T0 + 2.0);
        let mut later = s.clone();
        back(&mut s, T0 + 3.0).unwrap();
        // Done and opened again: what was given for the task ended with it.
        for state in [TaskState::Done, TaskState::Building] {
            work::enter(later.tasks.get_mut(&1).unwrap(), state, T0 + 3.0);
            assert!(back(&mut later, T0 + 4.0).is_err(), "{state:?}");
        }
    }

    #[test]
    fn only_the_person_gives_back_and_only_what_they_took() {
        let mut s = given(THIS_TASK);
        take(&mut s, &lead(), T0 + 1.0);
        assert_eq!(back(&mut s, T0 + 2.0).unwrap_err().kind, ErrorKind::PermissionDenied);

        let mut s = given(THIS_TASK);
        take(&mut s, &PERSON, T0 + 1.0);
        let asked = give_back(&mut Change::new(&mut s, &lead(), T0 + 2.0), "g1");
        assert_eq!(asked.unwrap_err().kind, ErrorKind::PermissionDenied);
        assert_eq!(s.grants[0].state, GrantState::Revoked);
    }
}
