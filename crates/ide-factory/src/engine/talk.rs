//! The conversation: messages, mentions and how a request travels to the one who answers it.

use super::{Seat, busy_with, team, work};
use crate::change::Change;
use crate::model::*;
use crate::policy::{denied, word};
use crate::secrets;
use crate::state::{Actor, EffectKind, State};
use ide_core::{IdeError, IdeResult};

pub(super) fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

/// Adds a message to a conversation without asking anyone; `None` is the talk with the Lead.
pub(super) fn say(c: &mut Change<'_>, task: Option<u32>, kind: MessageKind, author: &str, text: &str) -> String {
    let id = new_id();
    let record = task.and_then(|t| c.state.tasks.get(&t));
    let message = Message {
        id: id.clone(),
        task,
        kind,
        author: author.into(),
        text: text.trim().into(),
        at_ms: c.now_ms,
        edited_ms: None,
        earlier: Vec::new(),
        reply_to: None,
        round: record.and_then(|t| t.rounds.last()).map(|r| r.number),
        candidate: record.and_then(|t| t.candidate()).map(|k| k.letter.clone()),
        deliveries: Vec::new(),
        proof: Vec::new(),
        grant: None,
        decision: None,
        change: None,
        links: Vec::new(),
        pin: None,
        trail: None,
        about: None,
        passed: Vec::new(),
        through: None,
        design: None,
    };
    c.state.messages.push(message);
    if let Some(task) = task {
        c.touch(task);
    }
    id
}

/// `message` has the words of whoever acts, not some the factory found for it.
pub(super) fn wrote(c: &mut Change<'_>, message: &str) {
    if let Actor::Member { name, .. } = c.actor {
        c.state.book.wrote.insert(name.clone(), message.into());
    }
}

/// One request to one recipient under a message, without waking anyone: starting the work on a
/// task brings its requests along.
pub(super) fn deliver(
    c: &mut Change<'_>,
    message: &str,
    to: &str,
    member: Option<&str>,
    state: DeliveryState,
    reason: Option<String>,
) -> String {
    let id = new_id();
    let now = c.now_ms;
    if let Some(m) = c.state.message_mut(message) {
        m.deliveries.push(Delivery {
            id: id.clone(),
            to: to.into(),
            member: member.map(Into::into),
            state,
            at_ms: now,
            reason,
            answer: None,
            attempts: 0,
        });
    }
    id
}

/// [`deliver`], and wakes the member.
pub(super) fn send(
    c: &mut Change<'_>,
    message: &str,
    to: &str,
    member: Option<&str>,
    state: DeliveryState,
    reason: Option<String>,
) -> String {
    let id = deliver(c, message, to, member, state, reason);
    let Some(member) = member else { return id };
    if state == DeliveryState::ForInformation && c.state.member(member).is_some_and(|m| m.role == Role::Lead) {
        // Not worth a turn of its own: it goes along with the next thing that needs the Lead.
        c.state.book.untold.push(id.clone());
        return id;
    }
    wake(c, member, &id);
    id
}

/// Brings somebody the answer it waits for: it ended its turn on the question.
pub(super) fn reply(c: &mut Change<'_>, message: &str, member: &str) {
    let id = deliver(c, message, member, Some(member), DeliveryState::ForInformation, None);
    wake(c, member, &id);
}

/// Whether the person wrote to the Lead and it has not answered yet. What it is about to change
/// must not be overtaken by new work; a Lead that stays silent holds nothing up for long.
pub(super) fn unheard(state: &State) -> bool {
    let Some(lead) = lead_name(state) else { return false };
    let now = state.alive_ms;
    // An option that was pressed is carried out by then; words are for the Lead to act on.
    let said = |m: &Message| {
        // A question about the standup, an overview or something in Health changes no work.
        if state.book.standups.asked(&m.id).is_some() || only_asks(m) {
            return false;
        }
        let asked = m.decision.as_deref().and_then(|id| state.decisions.iter().find(|d| d.id == id));
        asked.is_none_or(|d| d.answer.as_deref().is_some_and(super::decide::in_words))
    };
    state.messages.iter().rev().take(200).filter(|m| m.author == "You" && said(m)).any(|m| {
        now - m.at_ms < super::HEARD_MS
            && m.deliveries.iter().any(|d| {
                d.member.as_deref() == Some(&lead) && matches!(d.state, DeliveryState::Queued | DeliveryState::PickedUp)
            })
    })
}

/// Said about a suggestion or a rule in Health, or about an overview: nothing in it is an order for
/// the board, however it reads.
pub(super) fn only_asks(m: &Message) -> bool {
    let place = m.about.as_ref().and_then(|a| a.place);
    matches!(place, Some(TalkPlace::Health | TalkPlace::Overview))
}

/// Whether the person asked for this: they wrote it, or pressed something the Lead answers.
pub(super) fn from_person(state: &State, message: &Message) -> bool {
    message.author == "You" || state.book.wished.contains(&message.id)
}

/// [`from_person`] for a request by its id.
pub fn is_persons(state: &State, delivery: &str) -> bool {
    find(state, delivery).is_some_and(|(m, _)| from_person(state, &state.messages[m]))
}

/// Whether something the person wants has not reached the Lead's session yet. A Lead that is gone
/// keeps the rest waiting for a while only.
fn person_waits(state: &State, now: f64) -> bool {
    let Some(lead) = lead_name(state) else { return false };
    let waits = |d: &Delivery| {
        d.member.as_deref() == Some(&lead) && d.state == DeliveryState::Queued && now - d.at_ms < super::HEARD_MS
    };
    let recent = state.messages.iter().rev().take(200);
    recent.filter(|m| m.deliveries.iter().any(waits)).any(|m| from_person(state, m))
}

/// What the factory told the Lead comes after what the person wants from it, and after a pause.
fn stands_back(c: &Change<'_>, delivery: &str) -> bool {
    !is_persons(c.state, delivery) && (c.state.paused || person_waits(c.state, c.now_ms))
}

/// Wakes the Lead for what stood back, once nothing of the person's is before it.
pub(super) fn catch_up(c: &mut Change<'_>) {
    if c.state.paused || c.state.book.behind.is_empty() || person_waits(c.state, c.now_ms) {
        return;
    }
    let Some(lead) = lead_name(c.state) else { return };
    for id in std::mem::take(&mut c.state.book.behind) {
        let open = find(c.state, &id).is_some_and(|(m, d)| {
            matches!(
                c.state.messages[m].deliveries[d].state,
                DeliveryState::Queued | DeliveryState::PickedUp | DeliveryState::ForInformation
            )
        });
        if open {
            wake(c, &lead, &id);
        }
    }
}

/// The host took these back before the Lead read them, so that the person comes first.
pub fn hold_back(c: &mut Change<'_>, deliveries: &[String]) {
    let now = c.now_ms;
    for id in deliveries {
        let Some((m, d)) = find(c.state, id) else { continue };
        let delivery = &mut c.state.messages[m].deliveries[d];
        match delivery.state {
            DeliveryState::PickedUp => {
                delivery.state = DeliveryState::Queued;
                delivery.at_ms = now;
            }
            DeliveryState::Queued | DeliveryState::ForInformation => {}
            _ => continue,
        }
        c.tasks.extend(c.state.messages[m].task);
        if let Some(lead) = lead_name(c.state).filter(|_| is_persons(c.state, id)) {
            wake(c, &lead, id);
            continue;
        }
        if !c.state.book.behind.contains(id) {
            c.state.book.behind.push(id.clone());
        }
    }
}

/// The Lead's agent failed or could not start. Whoever wrote to it sees that and why, at once; it is
/// tried again meanwhile.
pub fn lead_failed(c: &mut Change<'_>, why: &str) {
    let Some(lead) = lead_name(c.state) else { return };
    let now = c.now_ms;
    let state = &mut *c.state;
    for m in &mut state.messages {
        if m.author != "You" && !state.book.wished.contains(&m.id) {
            continue;
        }
        for d in &mut m.deliveries {
            if d.member.as_deref() == Some(&lead) && matches!(d.state, DeliveryState::Queued | DeliveryState::PickedUp)
            {
                d.state = DeliveryState::NotDelivered;
                d.at_ms = now;
                d.reason = Some(why.trim().to_owned());
                d.attempts += 1;
                c.tasks.extend(m.task);
            }
        }
    }
}

/// Said under a message the person took back from the Lead.
const STOPPED: &str = "You stopped it.";

/// The person ends the Lead's turn on `message`: see [`FactoryAction::StopAnswer`].
pub(super) fn stop_answer(c: &mut Change<'_>, message: &str) -> IdeResult<()> {
    let lead = lead_name(c.state).ok_or_else(no_lead)?;
    let now = c.now_ms;
    let m = c.state.message_mut(message).ok_or_else(|| IdeError::not_found("There is no such message"))?;
    let mut stopped = Vec::new();
    for d in m.deliveries.iter_mut().filter(|d| d.member.as_deref() == Some(&lead) && is_open(d.state)) {
        d.state = DeliveryState::Blocked;
        d.reason = Some(STOPPED.into());
        d.at_ms = now;
        stopped.push(d.id.clone());
    }
    let task = m.task;
    c.task = task;
    c.message = Some(message.into());
    if !stopped.is_empty() {
        c.tasks.extend(task);
        c.effect(None, EffectKind::StopTurn { member: lead, deliveries: stopped, whole: false });
    }
    Ok(())
}

/// The person asks the Lead the same thing once more: see [`FactoryAction::AskAgain`].
pub(super) fn ask_again(c: &mut Change<'_>, message: &str) -> IdeResult<()> {
    let lead = lead_name(c.state).ok_or_else(no_lead)?;
    let now = c.now_ms;
    let heard = c.state.book.heard.get(&lead).copied().unwrap_or_default();
    let at = c.state.messages.iter().rposition(|m| m.id == message);
    let at = at.ok_or_else(|| IdeError::not_found("There is no such message"))?;
    if !from_person(c.state, &c.state.messages[at]) {
        return Err(IdeError::invalid("Only what the person wrote is asked again"));
    }
    c.task = c.state.messages[at].task;
    c.message = Some(message.into());
    let reason = delay(c.state, &lead, c.task);
    let mut again = None;
    for d in &mut c.state.messages[at].deliveries {
        let running = matches!(d.state, DeliveryState::Queued | DeliveryState::PickedUp);
        let settled = !is_open(d.state) && d.state != DeliveryState::Blocked;
        // One that was asked a moment ago is still on its way.
        if d.member.as_deref() != Some(&lead) || settled || running && now - d.at_ms.max(heard) < STILL_COMING_MS {
            continue;
        }
        // The session knows the old one, and would take this for something it has read.
        let old = std::mem::replace(&mut d.id, new_id());
        d.state = DeliveryState::Queued;
        d.at_ms = now;
        d.reason = reason.clone();
        d.attempts = 0;
        again = Some((d.id.clone(), running.then_some(old)));
    }
    let Some((id, old)) = again else { return Ok(()) };
    c.tasks.extend(c.task);
    if let Some(old) = old {
        c.effect(None, EffectKind::StopTurn { member: lead.clone(), deliveries: vec![old], whole: true });
    }
    wake(c, &lead, &id);
    Ok(())
}

/// A Lead that says nothing for less than this is still at it.
const STILL_COMING_MS: f64 = 30_000.0;

/// The Lead has another model or was started again: what it could not answer is asked anew.
pub(super) fn ask_unanswered(c: &mut Change<'_>) {
    let Some(lead) = lead_name(c.state) else { return };
    let failed = |d: &Delivery| d.member.as_deref() == Some(&lead) && d.state == DeliveryState::NotDelivered;
    let recent = c.state.messages.iter().rev().take(200);
    let mut all: Vec<String> =
        recent.filter(|m| from_person(c.state, m) && m.deliveries.iter().any(failed)).map(|m| m.id.clone()).collect();
    all.reverse();
    let (task, message) = (c.task, c.message.clone());
    for id in all {
        let _ = ask_again(c, &id);
    }
    (c.task, c.message) = (task, message);
}

fn no_lead() -> IdeError {
    IdeError::unavailable("There is no Lead to answer it.")
}

/// Tells the host that messages wait for a member. Several in one change wake it once.
pub(super) fn wake(c: &mut Change<'_>, member: &str, delivery: &str) {
    let lead = c.state.member(member).is_some_and(|m| m.role == Role::Lead);
    // While paused only the Lead talks; the others are woken when work goes on.
    if c.state.paused && !lead || team::held(c.state, member) {
        return;
    }
    if lead && stands_back(c, delivery) {
        if !c.state.book.behind.iter().any(|d| d == delivery) {
            c.state.book.behind.push(delivery.into());
        }
        return;
    }
    c.state.book.behind.retain(|d| d != delivery);
    let now = c.now_ms;
    c.state.book.woken.insert(delivery.into(), now);
    for (_, kind) in &mut c.effects {
        if let EffectKind::Wake { member: m, deliveries } = kind
            && m == member
        {
            if !deliveries.iter().any(|d| d == delivery) {
                deliveries.push(delivery.into());
            }
            return;
        }
    }
    let task = find(c.state, delivery).and_then(|(m, _)| c.state.messages[m].task);
    let mut deliveries = Vec::new();
    if lead {
        super::overview::tell_old(c, member);
        deliveries = std::mem::take(&mut c.state.book.untold);
    }
    deliveries.retain(|d| d != delivery);
    deliveries.push(delivery.into());
    c.effect(task, EffectKind::Wake { member: member.into(), deliveries });
}

/// Wakes whoever still has a request to pick up: everyone, or one member.
pub(super) fn wake_waiting(c: &mut Change<'_>, only: Option<&str>) {
    let waiting: Vec<(String, String)> = c
        .state
        .messages
        .iter()
        .flat_map(|m| &m.deliveries)
        .filter(|d| d.state == DeliveryState::Queued)
        .filter_map(|d| Some((d.member.clone()?, d.id.clone())))
        .filter(|(member, _)| only.is_none_or(|o| o == member))
        .collect();
    for (member, delivery) in waiting {
        wake(c, &member, &delivery);
    }
}

/// News for the person, in the voice of the Lead.
pub(super) fn news(c: &mut Change<'_>, task: Option<u32>, title: &str, text: &str) {
    let lead = lead_name(c.state).unwrap_or_else(|| "Lead".into());
    say(c, task, MessageKind::Told, &lead, text);
    c.effect(None, EffectKind::Notify { title: title.into(), text: text.into(), decision: None, in_window: false });
}

/// The factory asks the Lead to look at something. Without a Lead the message still stands.
pub(super) fn tell_lead(c: &mut Change<'_>, task: Option<u32>, text: &str) -> String {
    ask_the_lead(c, task, text, false)
}

/// [`tell_lead`] for something the person pressed and waits for.
pub(super) fn wish(c: &mut Change<'_>, task: Option<u32>, text: &str) -> String {
    ask_the_lead(c, task, text, true)
}

fn ask_the_lead(c: &mut Change<'_>, task: Option<u32>, text: &str, wished: bool) -> String {
    let lead = lead_name(c.state);
    let message = say(c, task, MessageKind::Notice, "Factory", text);
    if wished && lead.is_some() {
        c.state.book.wished.insert(message.clone());
    }
    if let Some(lead) = lead {
        send(c, &message, "Lead", Some(&lead), DeliveryState::Queued, None);
    }
    message
}

pub(super) fn lead_name(state: &State) -> Option<String> {
    state.members.iter().find(|m| m.role == Role::Lead && m.state != MemberState::Gone).map(|m| m.name.clone())
}

/// Where a delivery is: index of its message and of itself.
pub(super) fn find(state: &State, delivery: &str) -> Option<(usize, usize)> {
    // The newest are asked for most.
    state
        .messages
        .iter()
        .enumerate()
        .rev()
        .find_map(|(m, message)| message.deliveries.iter().position(|d| d.id == delivery).map(|d| (m, d)))
}

fn get(state: &State, delivery: &str) -> IdeResult<(usize, usize)> {
    find(state, delivery).ok_or_else(|| IdeError::not_found("This request is not in the record"))
}

pub(super) fn is_open(state: DeliveryState) -> bool {
    matches!(state, DeliveryState::Queued | DeliveryState::PickedUp | DeliveryState::NotDelivered)
}

// ---------------------------------------------------------------------------------------------
// Mentions

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Mention {
    pub name: String,
    /// "cc @Lead", "FYI @Lead": asks for nothing.
    pub informs: bool,
}

/// The names a message calls. What it quotes (`> …`) or shows as code asks nobody.
pub(super) fn mentions(text: &str) -> Vec<Mention> {
    let mut out: Vec<Mention> = Vec::new();
    let mut fenced = false;
    for line in text.lines() {
        let start = line.trim_start();
        if start.starts_with("```") || start.starts_with("~~~") {
            fenced = !fenced;
            continue;
        }
        if fenced || start.starts_with('>') {
            continue;
        }
        // Every second part between backticks is code.
        for part in line.split('`').step_by(2) {
            let mut from = 0;
            while let Some(at) = part[from..].find('@').map(|i| i + from) {
                from = at + 1;
                let before = part[..at].chars().next_back();
                if before.is_some_and(|b| b.is_alphanumeric() || matches!(b, '.' | '_' | '-' | '/')) {
                    continue;
                }
                let name: String =
                    part[from..].chars().take_while(|ch| ch.is_alphanumeric() || matches!(ch, '-' | '_')).collect();
                let name = name.trim_end_matches(['-', '_']).to_owned();
                if name.is_empty() {
                    continue;
                }
                let lead_in = part[..at].trim_end().trim_end_matches(':').to_lowercase();
                let last = lead_in.rsplit(|ch: char| !ch.is_alphanumeric()).next().unwrap_or_default();
                let informs = matches!(last, "cc" | "fyi");
                if !out.iter().any(|m| m.name.eq_ignore_ascii_case(&name)) {
                    out.push(Mention { name, informs });
                }
            }
        }
    }
    out
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) enum Target {
    Member(String),
    Role(Role),
}

const ROLES: [Role; 7] =
    [Role::Lead, Role::Builder, Role::Tester, Role::Designer, Role::Architect, Role::Reviewer, Role::Specialist];

/// Who a mention names. A replaced member's name leads to the one who took over.
pub(super) fn resolve(state: &State, name: &str) -> Option<Target> {
    let mut member = state.members.iter().find(|m| m.name.eq_ignore_ascii_case(name));
    for _ in 0..state.members.len() {
        match member {
            Some(m) if m.state == MemberState::Gone => {
                member = m.replaced_by.as_deref().and_then(|by| state.member(by));
            }
            _ => break,
        }
    }
    if let Some(m) = member.filter(|m| m.state != MemberState::Gone) {
        // The Committer works inside a hand-over and has nobody to talk with: the Lead answers for it.
        let name = if m.role == Role::Committer { lead_name(state)? } else { m.name.clone() };
        return Some(Target::Member(name));
    }
    if word(Role::Committer).eq_ignore_ascii_case(name) {
        return lead_name(state).map(Target::Member);
    }
    let role = ROLES.into_iter().find(|r| word(*r).eq_ignore_ascii_case(name))?;
    let mut of_role = state.members.iter().filter(|m| m.role == role && m.state != MemberState::Gone);
    let first = of_role.next()?;
    Some(if of_role.next().is_none() { Target::Member(first.name.clone()) } else { Target::Role(role) })
}

/// Why a named member does not start at once, for the delivery line.
fn delay(state: &State, member: &str, task: Option<u32>) -> Option<String> {
    let m = state.member(member)?;
    match m.state {
        MemberState::NotAnswering => Some(format!("{} is not answering. It is asked again.", m.label)),
        _ if state.paused && m.role != Role::Lead => Some("The factory is paused.".into()),
        _ => m.task.filter(|t| Some(*t) != task).map(|other| format!("{} finishes a step on #{other} first.", m.label)),
    }
}

/// How many messages two members can send each other in a row before they stop waking each other.
const MOST_IN_A_ROW: usize = 6;

/// Whether `message` goes on a talk of two members that nobody else and no result has joined.
/// It is kept, but it wakes nobody: two agents would thank each other for ever.
fn talked_out(state: &State, message: &str, to: &str) -> bool {
    let Some(at) = state.messages.iter().rposition(|m| m.id == message) else { return false };
    let (task, author) = (state.messages[at].task, state.messages[at].author.as_str());
    if state.member(author).is_none() {
        return false;
    }
    let between = |m: &&Message| {
        matches!(m.kind, MessageKind::Text | MessageKind::Handoff) && (m.author == author || m.author == to)
    };
    state.messages[..=at].iter().rev().filter(|m| m.task == task).take_while(between).count() > MOST_IN_A_ROW
}

/// [`send`] for what members write to each other: see [`talked_out`].
fn send_between(
    c: &mut Change<'_>,
    message: &str,
    to: &str,
    member: &str,
    state: DeliveryState,
    reason: Option<String>,
) -> bool {
    if talked_out(c.state, message, member) {
        deliver(c, message, to, Some(member), DeliveryState::ForInformation, None);
        return false;
    }
    send(c, message, to, Some(member), state, reason);
    true
}

/// Sends a message to everyone it names, once each. Returns whether anyone was asked.
pub(super) fn dispatch(c: &mut Change<'_>, message: &str, task: Option<u32>, names: &[Mention]) -> bool {
    let author = c.state.message(message).map(|m| m.author.clone()).unwrap_or_default();
    let mut asked: Vec<String> = Vec::new();
    let mut any = false;
    for mention in names {
        match resolve(c.state, &mention.name) {
            None => {}
            Some(Target::Member(name)) => {
                if name == author || asked.contains(&name) {
                    continue;
                }
                asked.push(name.clone());
                if mention.informs {
                    send_between(c, message, &mention.name, &name, DeliveryState::ForInformation, None);
                } else {
                    let reason = delay(c.state, &name, task);
                    any |= send_between(c, message, &mention.name, &name, DeliveryState::Queued, reason);
                }
            }
            Some(Target::Role(role)) => {
                let (member, reason) = pick(c.state, role, task, &author);
                if member.as_ref().is_some_and(|m| asked.contains(m)) {
                    continue;
                }
                asked.extend(member.clone());
                let state = if mention.informs { DeliveryState::ForInformation } else { DeliveryState::Queued };
                send(c, message, &mention.name, member.as_deref(), state, reason);
                any |= !mention.informs;
            }
        }
    }
    any
}

/// One eligible member of a role: who already works on the task, else a free one, the one with
/// the fewest requests first. The reason says why the others did not take it.
pub(super) fn pick(state: &State, role: Role, task: Option<u32>, author: &str) -> (Option<String>, Option<String>) {
    let record = task.and_then(|t| state.tasks.get(&t));
    let holder = record.and_then(|r| r.holder()).and_then(|h| state.member(h)).filter(|m| m.role == role);
    if let Some(holder) = holder.filter(|h| h.name != author) {
        return (Some(holder.name.clone()), Some(format!("{} works on #{}.", holder.label, task.unwrap_or_default())));
    }
    if role == Role::Tester && record.is_some_and(|r| r.card.state == TaskState::Testing) {
        // Taking the candidate and answering the request are one step: see `work::seat_testers`.
        return (None, None);
    }
    let mut others = Vec::new();
    let mut free: Vec<(&Member, u32)> = Vec::new();
    for m in state.members.iter().filter(|m| m.role == role && m.name != author && m.state != MemberState::Gone) {
        match super::seat(state, m, record) {
            Seat::Free => free.push((m, queued(state, &m.name))),
            Seat::Taken(why) => others.push(why),
        }
    }
    let best = free.iter().enumerate().min_by_key(|(i, (_, n))| (*n, *i)).map(|(_, (m, _))| m.name.clone());
    match best {
        Some(name) => (Some(name), (!others.is_empty()).then(|| format!("{}.", others.join(", ")))),
        None => (None, Some(format!("{} The first one free takes it.", everyone(&others, role)))),
    }
}

pub(super) fn everyone(others: &[String], role: Role) -> String {
    if others.is_empty() { format!("There is no {} yet.", word(role)) } else { format!("{}.", others.join(", ")) }
}

pub(super) fn queued(state: &State, member: &str) -> u32 {
    state
        .messages
        .iter()
        .flat_map(|m| &m.deliveries)
        .filter(|d| d.state == DeliveryState::Queued && d.member.as_deref() == Some(member))
        .count() as u32
}

/// Requests to a role nobody was free for: the first one free takes each, in the order they came.
pub(super) fn route_waiting(c: &mut Change<'_>) {
    let waiting: Vec<(usize, usize)> = c
        .state
        .messages
        .iter()
        .enumerate()
        .flat_map(|(m, message)| message.deliveries.iter().enumerate().map(move |(d, delivery)| (m, d, delivery)))
        .filter(|(_, _, d)| d.member.is_none() && d.state == DeliveryState::Queued)
        .map(|(m, d, _)| (m, d))
        .collect();
    for (m, d) in waiting {
        let message = &c.state.messages[m];
        let (task, author, to) = (message.task, message.author.clone(), message.deliveries[d].to.clone());
        let target = resolve(c.state, &to);
        // `work::seat_testers` hands a candidate to its Tester.
        let testing = task.and_then(|t| c.state.tasks.get(&t)).is_some_and(|t| t.card.state == TaskState::Testing);
        let for_tester = match &target {
            Some(Target::Role(role)) => *role == Role::Tester,
            Some(Target::Member(name)) => c.state.member(name).is_some_and(|m| m.role == Role::Tester),
            None => false,
        };
        if testing && for_tester {
            continue;
        }
        let (member, reason) = match target {
            Some(Target::Member(name)) => (Some(name), None),
            Some(Target::Role(role)) => pick(c.state, role, task, &author),
            None => continue,
        };
        let now = c.now_ms;
        let delivery = &mut c.state.messages[m].deliveries[d];
        if let Some(member) = member {
            delivery.member = Some(member.clone());
            delivery.reason = reason;
            delivery.at_ms = now;
            let id = delivery.id.clone();
            wake(c, &member, &id);
        } else if reason.is_some() {
            delivery.reason = reason;
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Actions

/// Proof a member attaches must be a file the host recorded; its size is the recorded one.
pub(super) fn known_proof(c: &Change<'_>, proof: Vec<Proof>) -> IdeResult<Vec<Proof>> {
    let mut out: Vec<Proof> = Vec::with_capacity(proof.len());
    for mut p in proof {
        let Some(kept) = c.proof.get(&p.digest) else {
            return Err(IdeError::invalid(format!("“{}” is not a file the factory recorded.", p.title)));
        };
        p.bytes = kept.bytes;
        p.available = true;
        if !out.iter().any(|o| o.digest == p.digest && o.moment_ms == p.moment_ms) {
            out.push(p);
        }
    }
    Ok(out)
}

pub(super) fn post(
    c: &mut Change<'_>,
    task: Option<u32>,
    text: &str,
    reply_to: Option<String>,
    proof: Vec<Proof>,
    pin: Option<Pin>,
) -> IdeResult<()> {
    if text.trim().is_empty() && proof.is_empty() {
        return Err(IdeError::invalid("The message is empty"));
    }
    if let Some(task) = task {
        work::get(c.state, task)?;
        c.task = Some(task);
    }
    let parent = match &reply_to {
        None => None,
        Some(id) => {
            let parent = c.state.message(id).ok_or_else(|| IdeError::not_found("The message it answers is gone"))?;
            if parent.task != task {
                return Err(IdeError::invalid("An answer belongs in the conversation of its question"));
            }
            Some(parent.clone())
        }
    };
    let proof = known_proof(c, proof)?;
    let author = c.author();
    let names = mentions(text);
    let asks = names.iter().any(|n| !n.informs && resolve(c.state, &n.name).is_some());
    // What the Lead answers the person is said to them, whatever else it sets going.
    let told = c.is_lead() && parent.as_ref().is_some_and(|p| p.author == "You");
    let kind = match (told, asks) {
        (true, _) => MessageKind::Told,
        (false, true) => MessageKind::Handoff,
        (false, false) => MessageKind::Text,
    };
    let id = say(c, task, kind, &author, text);
    wrote(c, &id);
    if let Some(m) = c.state.message_mut(&id) {
        m.reply_to = reply_to;
        m.proof = proof;
        m.pin = pin.map(|p| Pin { state: PinState::Open, ..p });
    }
    // The Lead's word on work that waits for it lets that go on.
    let builder = |n: &Mention| match resolve(c.state, &n.name) {
        Some(Target::Member(name)) => c.state.member(&name).filter(|m| builds(m.role)).map(|_| Some(name)),
        Some(Target::Role(role)) => builds(role).then_some(None),
        None => None,
    };
    let to: Option<Option<String>> = names.iter().filter(|n| !n.informs).find_map(builder);
    let replies = parent.as_ref().is_some_and(|p| p.author == "Factory");
    let mut asked = false;
    let mut names = names;
    if c.is_lead()
        && (to.is_some() || replies)
        && let Some(task) = task
        && work::advised(c, task, &id, to.clone().flatten().as_deref())
    {
        asked = true;
        names.retain(|n| match resolve(c.state, &n.name) {
            Some(Target::Member(name)) => c.state.member(&name).is_none_or(|m| !builds(m.role)),
            Some(Target::Role(role)) => !builds(role),
            None => true,
        });
    }
    if let Some(parent) = parent {
        asked |= answer(c, &parent.id, &author, &id);
        if told {
            super::standup::answered(c, &parent.id, &id);
        }
        let person = c.is_person();
        if let Some(pin) = c.state.message_mut(&parent.id).and_then(|m| m.pin.as_mut())
            && pin.state == PinState::Open
            && !person
        {
            pin.state = PinState::Answered;
        }
    }
    asked |= dispatch(c, &id, task, &names);
    // What they plainly ordered is done before anybody has read it.
    if c.is_person() {
        super::orders::carry_out(c, task, text, None);
    }
    // The person talks to the Lead, on a task too.
    if c.is_person()
        && !asked
        && let Some(lead) = lead_name(c.state)
    {
        let reason = delay(c.state, &lead, task);
        send(c, &id, "Lead", Some(&lead), DeliveryState::Queued, reason);
        asked = true;
    }
    c.next = Some(match (asked, c.actor) {
        (true, _) => "Delivered. The answer comes in this conversation; go on with your work meanwhile.".into(),
        (false, Actor::Member { .. }) if names.iter().any(|n| resolve(c.state, &n.name).is_none()) => {
            let team: Vec<String> = c
                .state
                .members
                .iter()
                .filter(|m| m.state != MemberState::Gone)
                .map(|m| format!("@{}", m.name))
                .collect();
            format!("Nobody was asked. The team is {}.", team.join(", "))
        }
        (false, Actor::Member { .. }) if asks => {
            "Kept, but nobody was woken: this talk has gone back and forth long enough. Go on with your work. If \
             something really is open, use board_stuck."
                .into()
        }
        (false, _) => "Noted. Nobody was asked to act; name someone with @ to ask them.".into(),
    });
    c.message = Some(id);
    Ok(())
}

/// A quote longer than this is cut: the Lead reads the rest where it stands.
const QUOTE: usize = 4000;

/// The person writes to the Lead: see [`FactoryAction::AskLead`]. Names in it are for the Lead to
/// pass on; it asks nobody else.
pub(super) fn ask_lead(c: &mut Change<'_>, text: &str, about: Option<TalkAbout>, proof: Vec<Proof>) -> IdeResult<()> {
    if text.trim().is_empty() && proof.is_empty() {
        return Err(IdeError::invalid("The message is empty"));
    }
    let about = about.map(|a| known_about(c.state, a)).transpose()?;
    let place = about.as_ref().and_then(|a| a.place);
    let proof = known_proof(c, proof)?;
    let id = say(c, None, MessageKind::Text, "You", text);
    if let Some(m) = c.state.message_mut(&id) {
        m.about = about;
        m.proof = proof;
    }
    // What they plainly ordered is done before anybody has read it.
    super::orders::carry_out(c, None, text, place);
    if let Some(lead) = lead_name(c.state) {
        let reason = delay(c.state, &lead, None);
        send(c, &id, "Lead", Some(&lead), DeliveryState::Queued, reason);
    }
    c.message = Some(id);
    Ok(())
}

/// The person asks inside a task: see [`FactoryAction::AskInTask`]. It goes to the Lead unless it
/// names somebody of the team. On a ticket that is only the person's the team has no say, so there
/// the Lead answers, whoever is named, and nothing is carried out.
pub(super) fn ask_in_task(
    c: &mut Change<'_>,
    task: u32,
    text: &str,
    about: Option<TalkAbout>,
    proof: Vec<Proof>,
) -> IdeResult<()> {
    if text.trim().is_empty() && proof.is_empty() {
        return Err(IdeError::invalid("The message is empty"));
    }
    let own = work::get(c.state, task)?.is_mirror();
    let about = about.map(|a| known_about(c.state, a)).transpose()?;
    let place = about.as_ref().and_then(|a| a.place);
    let proof = known_proof(c, proof)?;
    let names = if own { Vec::new() } else { mentions(text) };
    let asks = names.iter().any(|n| !n.informs && resolve(c.state, &n.name).is_some());
    let kind = if asks { MessageKind::Handoff } else { MessageKind::Text };
    let id = say(c, Some(task), kind, "You", text);
    if let Some(m) = c.state.message_mut(&id) {
        m.about = about;
        m.proof = proof;
    }
    c.task = Some(task);
    let mut asked = dispatch(c, &id, Some(task), &names);
    if !own {
        super::orders::carry_out(c, Some(task), text, place);
    }
    if !asked && let Some(lead) = lead_name(c.state) {
        let reason = delay(c.state, &lead, Some(task));
        send(c, &id, "Lead", Some(&lead), DeliveryState::Queued, reason);
        asked = true;
    }
    c.next = Some(if asked {
        "Delivered. The answer comes in this conversation.".into()
    } else {
        "Noted. There is no Lead to answer it.".into()
    });
    c.message = Some(id);
    Ok(())
}

/// What a message is about, when the record has it.
fn known_about(state: &State, mut about: TalkAbout) -> IdeResult<TalkAbout> {
    for task in about.task.iter().chain(about.quote.iter().filter_map(|q| q.task.as_ref())) {
        work::get(state, *task)?;
    }
    if let Some(quote) = &mut about.quote {
        // It may be a piece of a file or a diff, and an agent reads it.
        quote.text = secrets::mask(&quote.text);
        if let Some((end, _)) = quote.text.char_indices().nth(QUOTE) {
            quote.text.truncate(end);
            quote.text.push('…');
        }
    }
    Ok(about)
}

/// The Lead passes on what the person wrote: see [`FactoryAction::PassToTeam`]. The team reads it
/// in the task, and both messages say where the other one is.
pub(super) fn pass_to_team(c: &mut Change<'_>, task: u32, text: &str, message: &str) -> IdeResult<()> {
    let said = c.state.message(message).ok_or_else(|| IdeError::not_found("There is no such message"))?;
    if said.author != "You" {
        return Err(IdeError::invalid("Only what the person wrote is passed on this way. Use board_note without it."));
    }
    let from = said.about.as_ref().and_then(|a| a.task).or(said.task);
    let shown = said.proof.clone();
    let role = |n: &Mention| match resolve(c.state, &n.name)? {
        Target::Member(name) => c.state.member(&name).map(|m| m.role),
        Target::Role(role) => Some(role),
    };
    let to = mentions(text).iter().filter(|n| !n.informs).filter_map(role).find(|r| *r != Role::Lead);
    let to = to.ok_or_else(|| IdeError::invalid("Name who should act on it with @, like @Builder"))?;
    post(c, Some(task), text, None, Vec::new(), None)?;
    let Some(id) = c.message.clone() else { return Ok(()) };
    if let Some(m) = c.state.message_mut(&id) {
        m.through = Some(PassedFrom { message: message.into(), task: from });
        m.proof = shown;
    }
    if let Some(m) = c.state.message_mut(message) {
        m.passed.push(PassedOn { task, to, message: id });
    }
    c.next = Some("Passed on; it is in the task. Say so when you answer the person.".into());
    Ok(())
}

/// The person starts a Lead that does not answer again: everything it has not read is asked anew.
pub(super) fn start_lead_again(c: &mut Change<'_>) {
    let Some(lead) = lead_name(c.state) else { return };
    ask_unanswered(c);
    let waiting: Vec<String> = c
        .state
        .messages
        .iter()
        .flat_map(|m| &m.deliveries)
        .filter(|d| d.state == DeliveryState::Queued && d.member.as_deref() == Some(&lead))
        .map(|d| d.id.clone())
        .collect();
    for id in &waiting {
        wake(c, &lead, id);
    }
    if waiting.is_empty() {
        tell_lead(c, None, "You were restarted. Look at the board and go on where you were.");
    }
}

/// Tells the person something, as the Lead: see [`FactoryAction::Tell`]. It asks nobody.
pub(super) fn tell(c: &mut Change<'_>, task: Option<u32>, text: &str, proof: Vec<Proof>) -> IdeResult<()> {
    // A name would mean nothing to the person.
    let text = text.trim().replace('@', "");
    if text.is_empty() {
        return Err(IdeError::invalid("The message is empty"));
    }
    if let Some(task) = task {
        work::get(c.state, task)?;
        c.task = Some(task);
    }
    let proof = known_proof(c, proof)?;
    let last = c.state.messages.iter().rev().find(|m| m.task == task && m.kind == MessageKind::Told);
    if let Some(last) = last.filter(|m| m.text == text) {
        c.message = Some(last.id.clone());
        return Ok(());
    }
    let lead = lead_name(c.state).unwrap_or_else(|| "Lead".into());
    let id = say(c, task, MessageKind::Told, &lead, &text);
    wrote(c, &id);
    if let Some(m) = c.state.message_mut(&id) {
        m.proof = proof;
    }
    c.next = Some("The person can read it.".into());
    c.message = Some(id);
    Ok(())
}

fn builds(role: Role) -> bool {
    !matches!(role, Role::Lead | Role::Committer | Role::Tester | Role::Reviewer)
}

/// `author` answered `message` with `reply`: closes its request and tells who asked.
pub(super) fn answer(c: &mut Change<'_>, message: &str, author: &str, reply: &str) -> bool {
    let now = c.now_ms;
    let Some(m) = c.state.message_mut(message) else { return false };
    let mut answered = false;
    for d in &mut m.deliveries {
        let open = is_open(d.state) || d.state == DeliveryState::Blocked;
        if d.member.as_deref() == Some(author) && open {
            d.state = DeliveryState::Answered;
            d.answer = Some(reply.into());
            d.at_ms = now;
            d.reason = None;
            answered = true;
        }
    }
    if !answered {
        return false;
    }
    let (asker, task, kind) = (m.author.clone(), m.task, m.kind);
    if asker != author && c.state.member(&asker).is_some_and(|m| m.state != MemberState::Gone) {
        if talked_out(c.state, reply, &asker) {
            deliver(c, reply, &asker, Some(&asker), DeliveryState::ForInformation, None);
        } else {
            self::reply(c, reply, &asker);
        }
    }
    // An answer to "I am stuck" lets the work go on.
    if kind == MessageKind::Question
        && let Some(task) = task
    {
        work::unblock(c, task, &asker);
    }
    true
}

pub(super) fn edit(c: &mut Change<'_>, id: &str, text: &str) -> IdeResult<()> {
    let author = c.author();
    let now = c.now_ms;
    let text = text.trim().to_owned();
    if text.is_empty() {
        return Err(IdeError::invalid("The message is empty"));
    }
    let m = c.state.message_mut(id).ok_or_else(|| IdeError::not_found("There is no such message"))?;
    if m.author != author {
        return Err(denied("Only its author can change a message."));
    }
    if !matches!(m.kind, MessageKind::Text | MessageKind::Handoff | MessageKind::Question | MessageKind::Round) {
        return Err(IdeError::invalid("This is a record, not a message. It stays as it was."));
    }
    let task = m.task;
    c.message = Some(id.into());
    c.task = task;
    if m.text == text {
        return Ok(());
    }
    let old = std::mem::replace(&mut m.text, text);
    m.earlier.push(old);
    m.edited_ms = Some(now);
    // New names in an old message ask nobody; who already works on it is told.
    let mut told = Vec::new();
    for d in &mut m.deliveries {
        if d.state == DeliveryState::PickedUp {
            d.reason = Some("Told that the message changed.".into());
            told.extend(d.member.clone().map(|member| (member, d.id.clone())));
        }
    }
    if let Some(task) = task {
        c.touch(task);
    }
    for (member, delivery) in told {
        wake(c, &member, &delivery);
    }
    Ok(())
}

pub(super) fn pick_up(c: &mut Change<'_>, delivery: &str) -> IdeResult<()> {
    let (m, d) = get(c.state, delivery)?;
    let author = c.author();
    let (task, to) = (c.state.messages[m].task, c.state.messages[m].deliveries[d].to.clone());
    let current = c.state.messages[m].deliveries[d].clone();
    c.task = task;
    c.message = Some(c.state.messages[m].id.clone());
    match &current.member {
        Some(member) if *member != author => {
            return Err(denied(format!("{} already has this request.", c.state.label(member))));
        }
        Some(_) => {}
        None => {
            let role = match resolve(c.state, &to) {
                Some(Target::Role(role)) => role,
                _ => return Err(denied("This request is for someone else.")),
            };
            let me = c.state.member(&author).ok_or_else(|| denied("Only a member picks up a request."))?;
            if me.role != role {
                return Err(denied(format!("This request is for a {}.", word(role))));
            }
            if let Some(record) = task.and_then(|t| c.state.tasks.get(&t))
                && role == Role::Tester
                && let Some(why) = crate::policy::not_independent(c.state, record, &author)
            {
                return Err(denied(format!("{why}, so someone else checks it.")));
            }
        }
    }
    match current.state {
        DeliveryState::Queued | DeliveryState::NotDelivered => {}
        DeliveryState::PickedUp | DeliveryState::ForInformation => return Ok(()),
        _ => return Err(IdeError::invalid("This request is already settled.")),
    }
    let now = c.now_ms;
    let d = &mut c.state.messages[m].deliveries[d];
    d.state = DeliveryState::PickedUp;
    d.member = Some(author.clone());
    d.at_ms = now;
    if current.member.is_some() {
        d.reason = None;
    }
    if let Some(task) = task {
        c.touch(task);
        // Picking up work of a task the member already holds makes it the one it works on.
        work::turn_to(c, &author, task);
    }
    c.next = Some("Answer in the conversation as a reply to this message.".into());
    Ok(())
}

pub(super) fn pass_on(c: &mut Change<'_>, delivery: &str, to: &str, reason: &str) -> IdeResult<()> {
    let (m, d) = get(c.state, delivery)?;
    let author = c.author();
    let current = c.state.messages[m].deliveries[d].clone();
    if current.member.as_deref() != Some(author.as_str()) && !c.is_lead() && !c.is_person() {
        return Err(denied("Only who it is addressed to, the Lead or the person passes a request on."));
    }
    if !is_open(current.state) && current.state != DeliveryState::Blocked {
        return Err(IdeError::invalid("This request is already settled."));
    }
    let name = to.trim().trim_start_matches('@');
    let target = resolve(c.state, name).ok_or_else(|| IdeError::not_found(format!("Nobody is called {name}")))?;
    let (task, message) = (c.state.messages[m].task, c.state.messages[m].id.clone());
    let asker = c.state.messages[m].author.clone();
    let (member, why) = match target {
        Target::Member(name) => {
            let why = delay(c.state, &name, task);
            (Some(name), why)
        }
        Target::Role(role) => pick(c.state, role, task, &asker),
    };
    if member == current.member {
        return Err(IdeError::invalid("It is already with them."));
    }
    let now = c.now_ms;
    let label = member.as_deref().map_or_else(|| format!("a {name}"), |m| c.state.label(m));
    let old = &mut c.state.messages[m].deliveries[d];
    old.state = DeliveryState::PassedOn;
    old.at_ms = now;
    old.reason =
        Some(if reason.trim().is_empty() { format!("to {label}") } else { format!("to {label}: {}", reason.trim()) });
    c.made = Some(send(c, &message, name, member.as_deref(), DeliveryState::Queued, why));
    c.message = Some(message);
    c.task = task;
    if let Some(task) = task {
        c.touch(task);
    }
    Ok(())
}

pub(super) fn block(c: &mut Change<'_>, delivery: &str, reason: &str) -> IdeResult<()> {
    let (m, d) = get(c.state, delivery)?;
    let author = c.author();
    let reason = reason.trim();
    if reason.is_empty() {
        return Err(IdeError::invalid("Say what blocks it"));
    }
    let message = &c.state.messages[m];
    let (task, text) = (message.task, message.text.clone());
    if message.deliveries[d].member.as_deref() != Some(author.as_str()) {
        return Err(denied("Only who it is addressed to can say what blocks it."));
    }
    if !is_open(message.deliveries[d].state) {
        return Err(IdeError::invalid("This request is already settled."));
    }
    let now = c.now_ms;
    let delivery = &mut c.state.messages[m].deliveries[d];
    delivery.state = DeliveryState::Blocked;
    delivery.reason = Some(reason.into());
    delivery.at_ms = now;
    c.task = task;
    if let Some(task) = task {
        c.touch(task);
    }
    if !c.is_lead() {
        let label = c.state.label(&author);
        tell_lead(c, task, &format!("{label} can't act on “{}”: {reason}", first_line(&text)));
        c.next = Some("The Lead has been told. Go on with what you can do.".into());
    }
    Ok(())
}

/// Work a member read and no longer has, because its task was set aside, given to somebody else or
/// waits for the person: nobody answers that, and it keeps nobody at work.
pub(super) fn work_taken(c: &mut Change<'_>) {
    let now = c.now_ms;
    let state = &mut *c.state;
    for m in &mut state.messages {
        let work = match m.kind {
            MessageKind::Handoff => m.author == "Factory",
            MessageKind::Round | MessageKind::Result => true,
            _ => false,
        };
        let Some(task) = m.task.and_then(|t| state.tasks.get(&t)).filter(|t| work && !t.is_review()) else { continue };
        for d in m.deliveries.iter_mut().filter(|d| d.state == DeliveryState::PickedUp) {
            let builds = |m: &&Member| matches!(m.role, Role::Builder | Role::Tester);
            let member = d.member.as_ref().and_then(|n| state.members.iter().find(|m| m.name == *n)).filter(builds);
            if member.is_some_and(|m| task.holder() != Some(&m.name)) {
                d.state = DeliveryState::ForInformation;
                d.at_ms = now;
                d.reason = Some("It no longer has the task.".into());
                c.tasks.insert(task.card.id);
            }
        }
    }
}

/// Requests of `from` on a task go to `to`, with their authors and context. Access does not.
pub(super) fn inherit(c: &mut Change<'_>, task: Option<u32>, from: &str, to: &str) {
    let label = c.state.label(to);
    let from_label = c.state.label(from);
    let mut moved: Vec<(String, String)> = Vec::new();
    let now = c.now_ms;
    for m in &mut c.state.messages {
        if task.is_some() && m.task != task {
            continue;
        }
        for d in &mut m.deliveries {
            let open = is_open(d.state) || d.state == DeliveryState::Blocked;
            if d.member.as_deref() == Some(from) && open {
                d.state = DeliveryState::PassedOn;
                d.at_ms = now;
                d.reason = Some(format!("to {label}, with this request"));
                moved.push((m.id.clone(), d.to.clone()));
            }
        }
    }
    for (message, mention) in moved {
        let why = format!("{label} replaced {from_label}.");
        send(c, &message, &mention, Some(to), DeliveryState::Queued, Some(why));
    }
}

pub(super) fn first_line(text: &str) -> String {
    let line = text.lines().find(|l| !l.trim().is_empty()).unwrap_or_default().trim();
    if line.chars().count() <= 90 {
        return line.into();
    }
    let short: String = line.chars().take(89).collect();
    format!("{}…", short.trim_end())
}

/// What a busy member finishes first, for the line under a request.
pub(super) fn busy_reason(state: &State, member: &Member) -> String {
    match busy_with(state, member) {
        Some(task) => format!("{} is busy on #{task}", member.label),
        None => format!("{} is not available", member.label),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::project;
    use crate::state::TaskRecord;

    fn names(text: &str) -> Vec<String> {
        mentions(text).into_iter().map(|m| m.name).collect()
    }

    #[test]
    fn a_mention_asks_only_where_it_is_said() {
        assert_eq!(names("@Builder-1 please, and @Tester."), ["Builder-1", "Tester"]);
        assert_eq!(names("> @Builder-1 please\nI agree"), [""; 0]);
        assert_eq!(names("`@Builder-1` and mail me@Tester.com"), [""; 0]);
        assert_eq!(names("```\n@Lead\n```\n@Designer look"), ["Designer"]);
        assert_eq!(names("@Lead @lead"), ["Lead"]);
        assert!(mentions("Done. cc @Lead")[0].informs);
        assert!(mentions("FYI: @Lead")[0].informs);
        assert!(!mentions("Thanks @Lead")[0].informs);
    }

    /// Two tasks, of which #2 is only the person's in Jira.
    fn two_tasks() -> State {
        let mut state = project(1, 1);
        for id in [1, 2] {
            let mut task = TaskRecord::new(id, "Refuse orders after closing", 1000.0);
            task.checks_locked = true;
            state.tasks.insert(id, task);
        }
        state.tasks.get_mut(&2).unwrap().card.mirror = Some(Mirror {
            kind: MirrorKind::Following,
            key: "ORD-806".into(),
            status: "In Progress".into(),
            category: None,
            issue_type: None,
            assignee: Some("Ida Holm".into()),
            updated: None,
            pull_requests: vec![],
            comments: None,
            gone: false,
            parent: None,
        });
        state
    }

    fn about(place: TalkPlace) -> TalkAbout {
        TalkAbout {
            label: "ORD-733".into(),
            task: Some(1),
            ticket: None,
            file: None,
            quote: Some(TalkQuote { label: "Ida Holm".into(), text: "When does it open again?".into(), task: Some(1) }),
            place: Some(place),
            of: Some("jira:10".into()),
        }
    }

    fn ask(state: &mut State, task: u32, text: &str, about: Option<TalkAbout>) -> IdeResult<Message> {
        let actor = Actor::Person;
        let mut c = Change::new(state, &actor, 1e12);
        ask_in_task(&mut c, task, text, about, vec![])?;
        let id = c.message.clone().unwrap();
        Ok(c.state.message(&id).unwrap().clone())
    }

    fn to(m: &Message) -> Vec<&str> {
        m.deliveries.iter().filter_map(|d| d.member.as_deref()).collect()
    }

    #[test]
    fn a_question_inside_a_task_stays_there_and_goes_to_the_lead() {
        let mut state = two_tasks();
        let m = ask(&mut state, 1, "Can we do it without changing the API?", Some(about(TalkPlace::Comment))).unwrap();
        assert_eq!((m.task, m.kind, to(&m)), (Some(1), MessageKind::Text, vec!["Lead"]));
        assert_eq!(m.about.unwrap().of.as_deref(), Some("jira:10"));
        let m = ask(&mut state, 1, "@Builder-1 how long does it take?", None).unwrap();
        assert_eq!((m.kind, to(&m)), (MessageKind::Handoff, vec!["Builder-1"]));
        let m = ask(&mut state, 1, "@Committer why two commits?", None).unwrap();
        assert_eq!(to(&m), ["Lead"], "the Committer talks with nobody");
        assert!(ask(&mut state, 1, " ", None).is_err());
        assert!(ask(&mut state, 9, "Hm?", None).is_err());
    }

    #[test]
    fn a_secret_in_what_is_quoted_reaches_nobody() {
        let mut state = two_tasks();
        let value = format!("ghp_{}", "4Kd9Xz2Lq7Rm5Tn8Vb3W");
        let mut of = about(TalkPlace::Comment);
        of.quote.as_mut().unwrap().text = format!("clone with {value}");
        let m = ask(&mut state, 1, "Is this right?", Some(of.clone())).unwrap();
        assert_eq!(m.about.unwrap().quote.unwrap().text, "clone with ghp_••••••••");
        let mut c = Change::new(&mut state, &Actor::Person, 1e12);
        ask_lead(&mut c, "And here?", Some(of), vec![]).unwrap();
        assert!(!serde_json::to_string(&state).unwrap().contains(&value));
    }

    #[test]
    fn on_a_ticket_of_the_persons_own_the_lead_answers_and_nothing_is_done() {
        let mut state = two_tasks();
        let m = ask(&mut state, 2, "@Builder-1 set #1 aside", None).unwrap();
        assert_eq!(to(&m), ["Lead"]);
        ask(&mut state, 2, "Set #1 aside.", None).unwrap();
        assert!(!state.tasks[&1].is_aside());
        ask(&mut state, 1, "Set #1 aside.", None).unwrap();
        assert!(state.tasks[&1].is_aside());
    }

    #[test]
    fn without_a_lead_the_question_is_kept() {
        let mut state = two_tasks();
        state.members.retain(|m| m.role != Role::Lead);
        let m = ask(&mut state, 1, "Why?", None).unwrap();
        assert!(m.deliveries.is_empty());
    }

    #[test]
    fn a_question_about_an_overview_or_health_holds_no_work_up() {
        for (place, holds) in [(TalkPlace::Overview, false), (TalkPlace::Health, false), (TalkPlace::Comment, true)] {
            let mut state = two_tasks();
            ask(&mut state, 1, "Why?", Some(about(place))).unwrap();
            state.alive_ms = 1e12;
            assert_eq!(unheard(&state), holds, "{place:?}");
        }
    }
}
