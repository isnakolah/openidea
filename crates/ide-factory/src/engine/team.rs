//! The team: who is on it, which model each runs on, and who is let go.

use super::{Undo, decide, talk, work};
use crate::change::Change;
use crate::design;
use crate::model::*;
use crate::models;
use crate::policy::{denied, word};
use crate::setup::{FIRST_MODELS, SECOND_MODELS, TEAM_EDITION, default_team};
use crate::state::{EffectKind, State, TaskRecord};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

const ROLES: [Role; 8] = [
    Role::Lead,
    Role::Builder,
    Role::Committer,
    Role::Tester,
    Role::Designer,
    Role::Architect,
    Role::Reviewer,
    Role::Specialist,
];

fn living(state: &State, role: Role) -> impl Iterator<Item = &Member> {
    state.members.iter().filter(move |m| m.role == role && m.state != MemberState::Gone)
}

fn setup(team: &[RoleSetup], role: Role) -> Option<&RoleSetup> {
    team.iter().find(|r| r.role == role)
}

fn new_member(role: Role, number: Option<u32>, setup: Option<&RoleSetup>) -> Member {
    let word = word(role);
    let first = &word[..1];
    Member {
        name: number.map_or_else(|| word.to_owned(), |n| format!("{word}-{n}")),
        label: number.map_or_else(|| word.to_owned(), |n| format!("{word} {n}")),
        short: number.map_or_else(|| first.to_owned(), |n| format!("{first}{n}")),
        role,
        state: MemberState::Idle,
        model: setup.and_then(|s| s.model.clone()),
        effort: setup.and_then(|s| s.effort.clone()),
        usual_model: None,
        model_reason: None,
        task: None,
        activity: None,
        since_ms: None,
        session: None,
        worktree: None,
        branch: None,
        queued: 0,
        responsibility: setup.map(|s| s.responsibility.clone()).unwrap_or_default(),
        tools: setup.map(|s| s.tools.clone()).unwrap_or_default(),
        added_by_lead: false,
        replaced_by: None,
        repository: None,
    }
}

/// How many of a role there should be. There is always a Lead, a Builder and a Tester. Every hand-over
/// goes through the one Committer.
fn wanted(role: Role, team: &[RoleSetup], limits: Option<&Limits>) -> u32 {
    let count = setup(team, role).map_or(0, |s| s.count);
    match role {
        Role::Lead => 1,
        Role::Builder => count.max(limits.map_or(1, |l| l.builders)).max(1),
        Role::Tester => count.max(limits.map_or(1, |l| l.testers)).max(1),
        Role::Committer => count.min(1),
        // Specialists come by name.
        Role::Specialist => 0,
        _ => count,
    }
}

fn numbered(role: Role, count: u32) -> bool {
    matches!(role, Role::Builder | Role::Tester) || count > 1
}

/// The members a team starts with.
pub fn members_of(team: &[RoleSetup], limits: &Limits) -> Vec<Member> {
    let mut out = Vec::new();
    for role in ROLES {
        let count = wanted(role, team, Some(limits));
        for n in 1..=count {
            out.push(new_member(role, numbered(role, count).then_some(n), setup(team, role)));
        }
    }
    out
}

/// The number after the highest one the role ever had, so that a name means one member for good.
fn next_number(state: &State, role: Role) -> u32 {
    let of_role: Vec<&Member> = state.members.iter().filter(|m| m.role == role).collect();
    let highest = of_role.iter().filter_map(|m| m.name.rsplit_once('-')?.1.parse::<u32>().ok()).max();
    highest.unwrap_or(u32::from(!of_role.is_empty())) + 1
}

/// A team from before there was a Committer gets one, after its Builders. Everything else about it
/// stays as the person has it.
fn add_committer(team: &mut Vec<RoleSetup>) {
    if team.is_empty() || setup(team, Role::Committer).is_some() {
        return;
    }
    let Some(new) = default_team().into_iter().find(|r| r.role == Role::Committer) else { return };
    let builder = team.iter().position(|r| r.role == Role::Builder);
    team.insert(builder.map_or(team.len(), |i| i + 1), new);
}

/// A role that is still as an earlier edition made it gets today's model. Happens once for each
/// edition, so that what the person picks later stays.
pub(super) fn take_over_defaults(state: &mut State) {
    add_committer(&mut state.team);
    let from = state.book.team_edition;
    if from >= TEAM_EDITION {
        return;
    }
    state.book.team_edition = TEAM_EDITION;
    let today = default_team();
    let earlier = FIRST_MODELS.into_iter().filter(|_| from < 1).chain(SECOND_MODELS.into_iter().filter(|_| from < 2));
    for (role, model) in earlier {
        let mine = state.team.iter_mut().find(|r| r.role == role && r.provider == "claude");
        if let (Some(mine), Some(new)) = (mine, setup(&today, role))
            && mine.model.as_deref() == Some(model)
            && mine.effort.is_none()
        {
            mine.model.clone_from(&new.model);
            mine.effort.clone_from(&new.effort);
            mine.fallback.clone_from(&new.fallback);
        }
    }
}

/// How hard a member thinks about `task`. A Tester that works with medium effort takes high for a
/// large task and for one that was sent back.
pub(super) fn effort_of(state: &State, role: Role, task: Option<u32>) -> Option<String> {
    let usual = setup(&state.team, role)?.effort.clone();
    let hard = |t: &TaskRecord| {
        t.card.size == TaskSize::Large || t.candidates.iter().any(|k| k.state == CandidateState::Returned)
    };
    let raised = role == Role::Tester
        && usual.as_deref() == Some("medium")
        && task.and_then(|id| state.tasks.get(&id)).is_some_and(hard);
    if raised { Some("high".into()) } else { usual }
}

/// Trying the whole product takes judgement: the Tester works with the Lead's model for it.
pub(super) fn strong_for(c: &mut Change<'_>, member: &str, task: u32) {
    let (Some(lead), Some(tester)) = (setup(&c.state.team, Role::Lead), setup(&c.state.team, Role::Tester)) else {
        return;
    };
    if lead.provider != tester.provider || lead.model.is_none() {
        return;
    }
    let Some(model) = allowed(c.state, lead) else { return };
    let (effort, before) = (lead.effort.clone(), tester.model.clone());
    let Some(m) = c.state.member_mut(member).filter(|m| usual(m)) else { return };
    m.model = Some(model);
    m.effort = effort;
    m.usual_model = before;
    m.model_reason = Some("It tries the whole product.".into());
    c.state.book.model_for.insert(member.to_owned(), task);
}

/// Brings the roster in line with the team and the limits. Nobody at work is taken off.
pub(super) fn sync(c: &mut Change<'_>) {
    for role in ROLES {
        if role == Role::Specialist {
            continue;
        }
        let count = wanted(role, &c.state.team, Some(&c.state.limits)) as usize;
        let have = living(c.state, role).count();
        for _ in have..count {
            let known = c.state.members.iter().any(|m| m.role == role);
            let number = (known || numbered(role, count as u32)).then(|| next_number(c.state, role));
            let mut member = new_member(role, number, setup(&c.state.team, role));
            // A specialist from before there was this role may have its name.
            let mut free = number.unwrap_or(0);
            while c.state.members.iter().any(|m| m.name.eq_ignore_ascii_case(&member.name)) {
                free += 1;
                member = new_member(role, Some(free), setup(&c.state.team, role));
            }
            let at = c.state.members.iter().rposition(|m| m.role <= role).map_or(0, |i| i + 1);
            c.state.members.insert(at, member);
        }
        if role == Role::Lead {
            continue;
        }
        let idle: Vec<String> = living(c.state, role)
            .filter(|m| super::busy_with(c.state, m).is_none() && !has_requests(c.state, &m.name))
            .map(|m| m.name.clone())
            .collect();
        for name in idle.into_iter().rev().take(have.saturating_sub(count)) {
            leave(c, &name, None);
        }
    }
    let efforts: Vec<_> = c.state.members.iter().map(|m| effort_of(c.state, m.role, m.task)).collect();
    let team = &c.state.team;
    for (m, effort) in c.state.members.iter_mut().zip(efforts).filter(|(m, _)| m.state != MemberState::Gone) {
        let Some(setup) = setup(team, m.role) else { continue };
        if m.role != Role::Specialist {
            m.responsibility.clone_from(&setup.responsibility);
            m.tools.clone_from(&setup.tools);
        }
        // A reason is only kept for a model that was chosen for this member.
        if usual(m) {
            m.model.clone_from(&setup.model);
            m.effort = effort;
            m.usual_model = None;
            m.model_reason = None;
        } else {
            m.usual_model.clone_from(&setup.model);
        }
    }
    keep_to_allowed(c.state);
}

fn has_requests(state: &State, member: &str) -> bool {
    state.messages.iter().flat_map(|m| &m.deliveries).any(|d| {
        d.member.as_deref() == Some(member) && matches!(d.state, DeliveryState::Queued | DeliveryState::PickedUp)
    })
}

/// Off the team. The record keeps the name.
fn leave(c: &mut Change<'_>, name: &str, replaced_by: Option<String>) {
    let now = c.now_ms;
    if let Some(m) = c.state.member_mut(name) {
        m.state = MemberState::Gone;
        m.task = None;
        m.activity = None;
        m.since_ms = Some(now);
        m.replaced_by = replaced_by;
    }
    c.freed.remove(name);
    c.state.book.model_for.remove(name);
    c.state.book.heard.remove(name);
    design::turn_over(c, name, now);
    c.state.book.wrote.remove(name);
    design::leave(c.state, name);
    let_out(c, name);
}

/// Has the host end the member's session, once.
fn let_out(c: &mut Change<'_>, name: &str) {
    let release = EffectKind::Release { member: name.into() };
    if !c.pending(None, |k| *k == release) {
        c.effect(None, release);
    }
}

pub(super) fn set(c: &mut Change<'_>, team: Vec<RoleSetup>) -> IdeResult<()> {
    for role in ROLES {
        if team.iter().filter(|r| r.role == role).count() > 1 {
            return Err(IdeError::invalid(format!("{} is in the team twice", word(role))));
        }
    }
    for role in [Role::Lead, Role::Builder, Role::Committer, Role::Tester] {
        if setup(&team, role).is_none_or(|r| r.count == 0) {
            return Err(IdeError::invalid(format!("The team needs a {}", word(role))));
        }
    }
    if setup(&team, Role::Lead).is_some_and(|r| r.count > 1) {
        return Err(IdeError::invalid("There is one Lead: two would decide against each other"));
    }
    if setup(&team, Role::Committer).is_some_and(|r| r.count > 1) {
        return Err(IdeError::invalid("There is one Committer: every hand-over goes through it"));
    }
    let waited = waiting_for_model(c.state);
    // What the person names anew is tried, also when it was refused before.
    let before = std::mem::replace(&mut c.state.team, team);
    let names = |r: &RoleSetup, model: &str| r.model.iter().chain(&r.fallback).any(|m| models::same(m, model));
    let anew = |refused: &RefusedModel| {
        c.state.team.iter().filter(|r| r.provider == refused.provider && names(r, &refused.model)).any(|r| {
            let was = setup(&before, r.role).filter(|b| b.provider == r.provider);
            was.is_none_or(|b| !names(b, &refused.model))
        })
    };
    let kept = c.state.book.refused_models.iter().filter(|r| !anew(r)).cloned().collect();
    c.state.book.refused_models = kept;
    sync(c);
    models_changed(c, waited);
    c.next = Some("Whoever is at work finishes first. New sessions use the new settings.".into());
    Ok(())
}

pub(super) fn add_specialist(
    c: &mut Change<'_>,
    name: &str,
    responsibility: &str,
    tools: Vec<String>,
) -> IdeResult<()> {
    let label = name.trim().trim_start_matches('@').trim().to_owned();
    let name =
        label.split(|ch: char| !ch.is_alphanumeric()).filter(|part| !part.is_empty()).collect::<Vec<_>>().join("-");
    if name.is_empty() {
        return Err(IdeError::invalid("A specialist needs a name"));
    }
    if responsibility.trim().is_empty() {
        return Err(IdeError::invalid("Say what the specialist is responsible for"));
    }
    let taken = c.state.members.iter().any(|m| m.name.eq_ignore_ascii_case(&name))
        || ROLES.iter().any(|r| word(*r).eq_ignore_ascii_case(&name))
        || ["you", "factory"].contains(&name.to_lowercase().as_str());
    if taken {
        return Err(IdeError::new(ErrorKind::AlreadyExists, format!("Somebody is already called {name}")));
    }
    // It runs like the role it is set up as, else like a Builder.
    let like = setup(&c.state.team, Role::Specialist).or_else(|| setup(&c.state.team, Role::Builder));
    let mut member = new_member(Role::Specialist, None, like);
    member.short = label.chars().next().map(|ch| ch.to_uppercase().collect()).unwrap_or_default();
    member.name.clone_from(&name);
    member.label = label;
    member.responsibility = responsibility.trim().into();
    if !tools.is_empty() {
        member.tools = tools;
    }
    member.added_by_lead = c.is_lead();
    member.since_ms = Some(c.now_ms);
    c.state.members.push(member);
    if c.is_lead() {
        let undo = Undo::Specialist { member: name.clone() };
        let id = decide::did(c, None, &format!("Added {name} to the team"), responsibility.trim(), None, Some(undo));
        decide::shows(c, &id, None, Some(name.clone()));
    }
    c.next = Some(format!("Ask with @{name}."));
    c.made = Some(name);
    Ok(())
}

/// Takes a specialist off again. What it worked on goes on with somebody else.
pub(super) fn dismiss(c: &mut Change<'_>, name: &str) -> IdeResult<()> {
    let member = c.state.member(name).ok_or_else(|| IdeError::not_found(format!("Nobody is called {name}")))?;
    if member.state == MemberState::Gone {
        return Ok(());
    }
    let label = member.label.clone();
    work::give_up_all(c, name);
    leave(c, name, None);
    let now = c.now_ms;
    let mut tasks = Vec::new();
    for m in &mut c.state.messages {
        for d in m.deliveries.iter_mut().filter(|d| d.member.as_deref() == Some(name) && talk::is_open(d.state)) {
            d.state = DeliveryState::NotDelivered;
            d.reason = Some(format!("{label} left the team"));
            d.at_ms = now;
            tasks.extend(m.task);
        }
    }
    c.tasks.extend(tasks);
    Ok(())
}

/// Somebody new takes over with the tasks and open requests of `member`, without its access.
pub(super) fn replace(c: &mut Change<'_>, member: &str, reason: &str) -> IdeResult<()> {
    let name = member.trim().trim_start_matches('@');
    let old = c
        .state
        .members
        .iter()
        .find(|m| m.name.eq_ignore_ascii_case(name) && m.state != MemberState::Gone)
        .cloned()
        .ok_or_else(|| IdeError::not_found(format!("Nobody on the team is called {name}")))?;
    if old.name == c.author() {
        return Err(denied("Nobody replaces themselves. Ask the person."));
    }
    if old.role == Role::Specialist {
        return Err(IdeError::invalid("A specialist is one of a kind. Add another one instead."));
    }
    if old.role == Role::Committer {
        return Err(IdeError::invalid("The Committer starts anew at every hand-over. There is nobody to replace."));
    }
    let number = next_number(c.state, old.role);
    let mut new = new_member(old.role, Some(number), setup(&c.state.team, old.role));
    new.since_ms = Some(c.now_ms);
    let (new_name, new_label) = (new.name.clone(), new.label.clone());
    let at = c.state.members.iter().position(|m| m.name == old.name).map_or(0, |i| i + 1);
    c.state.members.insert(at, new);
    work::hand_all(c, &old.name, &new_name);
    leave(c, &old.name, Some(new_name.clone()));
    talk::inherit(c, None, &old.name, &new_name);
    let what = format!("{new_label} replaced {}", old.label);
    if c.is_lead() {
        let id = decide::did(c, old.task, &what, reason.trim(), None, None);
        decide::shows(c, &id, Some(old.label.clone()), Some(new_label));
    } else {
        talk::say(c, old.task, MessageKind::Change, "Factory", &what);
    }
    c.made = Some(new_name);
    c.next = Some("It starts from the last saved step. Access the old one had is not passed on.".into());
    Ok(())
}

pub(super) fn set_model(
    c: &mut Change<'_>,
    member: &str,
    model: &str,
    effort: Option<String>,
    reason: &str,
) -> IdeResult<()> {
    let (model, reason) = (model.trim(), reason.trim());
    if model.is_empty() || reason.is_empty() {
        return Err(IdeError::invalid("Name the model and say why"));
    }
    let name = match talk::resolve(c.state, member.trim().trim_start_matches('@')) {
        Some(talk::Target::Member(name)) => name,
        Some(talk::Target::Role(_)) => return Err(IdeError::invalid("Name one member, like Builder-1")),
        None => return Err(IdeError::not_found(format!("Nobody is called {member}"))),
    };
    let lead = c.is_lead();
    let provider = c.state.member(&name).and_then(|m| runs_by(&c.state.team, m.role)).map(|r| r.provider.clone());
    if let Some(provider) = provider.filter(|p| is_refused(c.state, p, model)) {
        if lead {
            return Err(IdeError::unavailable(format!(
                "{model} is not available for this account. Name another model"
            )));
        }
        let waited = waiting_for_model(c.state);
        c.state.book.refused_models.retain(|r| r.provider != provider || !models::same(&r.model, model));
        models_changed(c, waited);
    }
    let usual = c.state.member(&name).and_then(|m| setup(&c.state.team, m.role)).and_then(|s| s.model.clone());
    let Some(m) = c.state.member_mut(&name) else { return Ok(()) };
    let silent = m.role == Role::Lead && m.state == MemberState::NotAnswering;
    let before = (m.model.replace(model.into()), m.effort.clone());
    if before.0.as_deref() == Some(model) && (effort.is_none() || effort == before.1) {
        if silent {
            talk::start_lead_again(c);
        }
        return Ok(());
    }
    m.effort = effort.or(m.effort.take());
    m.usual_model = usual;
    m.model_reason = Some(reason.into());
    let (label, task) = (m.label.clone(), m.task);
    c.task = task;
    match task.filter(|_| lead) {
        // The Lead's choice is for the task at hand; afterwards the usual model is back.
        Some(task) => c.state.book.model_for.insert(name.clone(), task),
        None => c.state.book.model_for.remove(&name),
    };
    if let Some(task) = task {
        // Its session goes on with the new model from the last saved step.
        again(c, task, &name);
        c.touch(task);
    }
    if silent {
        talk::start_lead_again(c);
    } else if c.state.member(&name).is_some_and(|m| m.role == Role::Lead) {
        talk::ask_unanswered(c);
    }
    if lead {
        let now = c.state.member(&name).and_then(|m| m.effort.clone());
        let was = before.0.as_deref().map(|m| with_effort(m, before.1.as_deref()));
        let undo = Undo::Model { member: name, before: before.0, effort: before.1, after: model.into() };
        let id = decide::did(c, task, &format!("{label} uses {model}"), reason, None, Some(undo));
        decide::shows(c, &id, was, Some(with_effort(model, now.as_deref())));
    }
    Ok(())
}

fn with_effort(model: &str, effort: Option<&str>) -> String {
    effort.map_or_else(|| model.to_owned(), |e| format!("{model}, {e}"))
}

fn again(c: &mut Change<'_>, task: u32, member: &str) {
    if !c.state.paused && !c.pending(Some(task), |k| matches!(k, EffectKind::StartWork { .. })) {
        c.effect(Some(task), EffectKind::StartWork { member: member.into() });
    }
}

pub(super) fn undo_model(
    c: &mut Change<'_>,
    member: &str,
    before: Option<String>,
    effort: Option<String>,
    after: &str,
) {
    let usual = c.state.member(member).and_then(|m| setup(&c.state.team, m.role)).and_then(|s| s.model.clone());
    let Some(m) = c.state.member_mut(member).filter(|m| m.model.as_deref() == Some(after)) else { return };
    if before == usual {
        m.model_reason = None;
    }
    m.model = before;
    m.effort = effort;
    let task = m.task;
    c.state.book.model_for.remove(member);
    if let Some(task) = task {
        again(c, task, member);
        c.touch(task);
    }
}

// ---------------------------------------------------------------------------------------------
// Models the account does not allow

/// Why somebody runs on another model than its role's. Kept as long as the account refuses that one.
const NOT_ALLOWED: &str = "The usual model is not available for your account.";

/// Whether nobody chose the model of this member: it has its role's, or what stands in for it.
fn usual(m: &Member) -> bool {
    m.model_reason.as_deref().is_none_or(|why| why == NOT_ALLOWED)
}

/// A model an agent was not allowed to use here.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefusedModel {
    pub provider: String,
    pub model: String,
    pub at_ms: f64,
}

/// The setup a role runs by: a specialist without one of its own runs like a Builder.
fn runs_by(team: &[RoleSetup], role: Role) -> Option<&RoleSetup> {
    let like = || setup(team, Role::Builder).filter(|_| role == Role::Specialist);
    setup(team, role).or_else(like)
}

fn refusal<'a>(state: &'a State, provider: &str, model: &str) -> Option<&'a RefusedModel> {
    state.book.refused_models.iter().find(|r| r.provider == provider && models::same(&r.model, model))
}

/// Whether the account was refused this model.
pub fn is_refused(state: &State, provider: &str, model: &str) -> bool {
    refusal(state, provider, model).is_some()
}

/// The first model of a role that was not refused.
fn allowed(state: &State, r: &RoleSetup) -> Option<String> {
    r.model.iter().chain(&r.fallback).find(|m| !is_refused(state, &r.provider, m)).cloned()
}

/// A role as the team has it, without the models the account was refused.
pub fn allowed_setup(state: &State, role: Role) -> Option<RoleSetup> {
    let mut r = setup(&state.team, role)?.clone();
    r.model = r.model.filter(|m| !is_refused(state, &r.provider, m));
    r.fallback.retain(|m| !is_refused(state, &r.provider, m));
    Some(r)
}

/// The model `member` waits for: the account was refused every model its role may use. The Committer
/// never waits: it has the agent's own choice left.
pub fn waits_for_model(state: &State, member: &str) -> Option<String> {
    let m = state.member(member).filter(|m| m.state != MemberState::Gone && m.role != Role::Committer)?;
    let r = runs_by(&state.team, m.role)?;
    m.model.clone().filter(|model| is_refused(state, &r.provider, model) && allowed(state, r).is_none())
}

/// Whether nobody of `role` can work before the person chooses another model.
pub(super) fn role_waits(state: &State, role: Role) -> bool {
    setup(&state.team, role).is_some_and(|r| {
        r.model.as_ref().is_some_and(|m| is_refused(state, &r.provider, m)) && allowed(state, r).is_none()
    })
}

/// What a start says that did not happen for lack of a model.
pub fn no_model(model: &str) -> String {
    format!("Waits for another model: {model} is not available for your account")
}

/// The roles whose own model was refused, for the board and the Lead's window.
pub(super) fn model_trouble(state: &State) -> Vec<ModelTrouble> {
    let there = state.team.iter().filter(|r| r.count > 0);
    there
        .filter_map(|r| {
            let model = r.model.as_ref()?;
            let since_ms = refusal(state, &r.provider, model)?.at_ms;
            let own = || (r.role == Role::Committer).then(|| "sonnet".to_owned());
            Some(ModelTrouble { role: r.role, model: model.clone(), instead: allowed(state, r).or_else(own), since_ms })
        })
        .collect()
}

/// The agent and the model of `member` that `error` says the account may not use. `ran`: the model
/// its session had, for an error that names none.
pub fn refused_in(state: &State, member: &str, ran: Option<&str>, error: &str) -> Option<(String, String)> {
    let m = state.member(member)?;
    let r = runs_by(&state.team, m.role)?;
    let ours = m.model.iter().chain(&r.model).chain(&r.fallback).map(String::as_str);
    let known: Vec<&str> = ran.into_iter().chain(ours).collect();
    Some((r.provider.clone(), models::refused(error, &known)?))
}

/// Moves everybody off a model that was refused, and back once it no longer is. Who has no other
/// model keeps the one of its role and waits.
fn keep_to_allowed(state: &mut State) {
    let mut to: BTreeMap<String, (Option<String>, bool)> = BTreeMap::new();
    for m in state.members.iter().filter(|m| m.state != MemberState::Gone) {
        let Some(r) = runs_by(&state.team, m.role) else { continue };
        let moved = m.model_reason.as_deref() == Some(NOT_ALLOWED);
        let refused = |model: &Option<String>| model.as_ref().is_some_and(|m| is_refused(state, &r.provider, m));
        if !moved && !refused(&m.model) {
            continue;
        }
        let model = if refused(&r.model) { allowed(state, r).or_else(|| r.model.clone()) } else { r.model.clone() };
        let other = model != r.model;
        to.insert(m.name.clone(), (model, other));
    }
    for (name, (model, other)) in to {
        let usual = state.member(&name).and_then(|m| runs_by(&state.team, m.role)).and_then(|r| r.model.clone());
        let Some(m) = state.member_mut(&name) else { continue };
        m.model = model;
        m.usual_model = if other { usual } else { None };
        m.model_reason = other.then(|| NOT_ALLOWED.to_owned());
    }
}

/// Everybody who waits for a model, with the task it has.
fn waiting_for_model(state: &State) -> Vec<(String, Option<u32>)> {
    let waits = state.members.iter().filter(|m| waits_for_model(state, &m.name).is_some());
    waits.map(|m| (m.name.clone(), m.task)).collect()
}

/// The cards of those who wait for a model say so.
pub(super) fn note_waiting(c: &mut Change<'_>) {
    for (name, task) in waiting_for_model(c.state) {
        if let (Some(task), Some(model)) = (task, waits_for_model(c.state, &name)) {
            c.state.book.trouble.insert(task, no_model(&model));
            c.touch(task);
        }
    }
}

/// The account does not allow `model`, as the agent of `member` was told. Nobody is started with it
/// again. Returns whether `member` has another one; with `go_on` its task then goes on with that.
/// When somebody is left without any, the person is told once, for the whole team.
pub fn model_refused(c: &mut Change<'_>, member: &str, model: &str, go_on: bool) -> bool {
    let provider = c.state.member(member).and_then(|m| runs_by(&c.state.team, m.role)).map(|r| r.provider.clone());
    let Some(provider) = provider else { return false };
    let waited = !waiting_for_model(c.state).is_empty();
    if !is_refused(c.state, &provider, model) {
        let at_ms = c.now_ms;
        c.state.book.refused_models.push(RefusedModel { provider, model: model.into(), at_ms });
    }
    keep_to_allowed(c.state);
    note_waiting(c);
    let waiting = waiting_for_model(c.state);
    if !waited && let Some((name, _)) = waiting.iter().find(|(name, _)| name == member).or(waiting.first()) {
        let model = waits_for_model(c.state, name).unwrap_or_default();
        let role = c.state.member(name).map_or("Lead", |m| word(m.role));
        c.effect(
            None,
            EffectKind::Notify {
                title: "The team needs another model".into(),
                text: format!(
                    "{role}: {model} is not available for your account. Choose another one in Factory › Team."
                ),
                decision: None,
                in_window: true,
            },
        );
    }
    let left = waits_for_model(c.state, member).is_none();
    let (role, task) = c.state.member(member).map_or((Role::Lead, None), |m| (m.role, m.task));
    if !left && task.is_none() {
        super::not_answering(c, member, &no_model(model));
    }
    if left
        && go_on
        && role != Role::Lead
        && let Some(task) = task
    {
        again(c, task, member);
    }
    left
}

/// Those who waited for a model and have one now go on where they were.
fn models_changed(c: &mut Change<'_>, waited: Vec<(String, Option<u32>)>) {
    keep_to_allowed(c.state);
    for (name, _) in waited {
        if waits_for_model(c.state, &name).is_some() {
            continue;
        }
        let Some(m) = c.state.member(&name).filter(|m| m.state != MemberState::Gone) else { continue };
        let (role, task, silent) = (m.role, m.task, m.state == MemberState::NotAnswering);
        if let Some(task) = task {
            c.state.book.trouble.remove(&task);
            c.touch(task);
            again(c, task, &name);
        }
        if silent && role == Role::Lead {
            talk::start_lead_again(c);
        } else if role == Role::Lead {
            talk::ask_unanswered(c);
        } else if silent && let Some(m) = c.state.member_mut(&name) {
            m.state = MemberState::Idle;
        }
    }
    note_waiting(c);
}

/// The person had the account's models read again: `available` may be tried anew.
pub fn models_allowed(c: &mut Change<'_>, provider: &str, available: &[String]) {
    let waited = waiting_for_model(c.state);
    let there = |r: &RefusedModel| r.provider == provider && available.iter().any(|a| models::same(a, &r.model));
    c.state.book.refused_models.retain(|r| !there(r));
    models_changed(c, waited);
}

/// The task a model was chosen for is over.
pub(super) fn usual_model_again(c: &mut Change<'_>, task: u32) {
    let members: Vec<String> =
        c.state.book.model_for.iter().filter(|(_, t)| **t == task).map(|(m, _)| m.clone()).collect();
    for name in members {
        c.state.book.model_for.remove(&name);
        // `sync` puts the role's model back.
        if let Some(m) = c.state.member_mut(&name) {
            m.model_reason = None;
        }
    }
}

/// Members whose work ended in this change and who got nothing else.
pub(super) fn release_idle(c: &mut Change<'_>) {
    for name in std::mem::take(&mut c.freed) {
        let Some(m) = c.state.member(&name).filter(|m| m.state != MemberState::Gone && m.role != Role::Lead) else {
            continue;
        };
        if super::busy_with(c.state, m).is_none() && !has_requests(c.state, &name) {
            let_out(c, &name);
        }
    }
}

/// Sessions of members nobody has asked for anything in a while.
pub(super) fn let_go(c: &mut Change<'_>, idle_ms: f64) {
    let now = c.now_ms;
    let idle: Vec<String> = c
        .state
        .members
        .iter()
        .filter(|m| m.role != Role::Lead && c.state.book.running.contains(&m.name))
        .filter(|m| m.since_ms.is_none_or(|since| now - since >= idle_ms))
        .filter(|m| super::busy_with(c.state, m).is_none() && !has_requests(c.state, &m.name))
        .map(|m| m.name.clone())
        .collect();
    for name in idle {
        let_out(c, &name);
    }
}

/// Members that read a request, have no task and were not heard for as long as nobody works in
/// silence: their turn broke off and nothing said so. The Lead answers the person and is asked again
/// by the host instead.
pub(super) fn free_silent(c: &mut Change<'_>) {
    let now = c.now_ms;
    let heard = |m: &Member| c.state.book.heard.get(&m.name).copied().unwrap_or(0.0).max(m.since_ms.unwrap_or(0.0));
    let silent: Vec<String> = c
        .state
        .members
        .iter()
        .filter(|m| m.role != Role::Lead && m.state == MemberState::Working && now - heard(m) >= super::LEASE_MS)
        .filter(|m| super::busy_with(c.state, m).is_none())
        .map(|m| m.name.clone())
        .collect();
    for name in silent {
        let mut asked = false;
        for m in &mut c.state.messages {
            for d in m.deliveries.iter_mut().filter(|d| d.member.as_deref() == Some(&name)) {
                if d.state == DeliveryState::PickedUp {
                    d.state = DeliveryState::Blocked;
                    d.reason = Some("Its turn broke off.".into());
                    d.at_ms = now;
                    asked |= m.author != "Factory";
                    c.tasks.extend(m.task);
                }
            }
        }
        let minutes = (super::LEASE_MS / super::MINUTE) as u32;
        let text = format!(
            "{} has no task and gave no sign of life for {minutes} minutes. It was stopped and is free again.",
            c.state.label(&name)
        );
        if asked {
            // Whoever asked may still want it.
            talk::tell_lead(c, None, &text);
        } else {
            talk::say(c, None, MessageKind::Notice, "Factory", &text);
        }
        let_out(c, &name);
    }
}

/// Whether the person has taken the running product from `member`. A hold is about the task the
/// member had then and ends with it.
pub fn held(state: &State, member: &str) -> bool {
    let Some(task) = state.book.held.get(member) else { return false };
    state.member(member).is_some_and(|m| m.state != MemberState::Gone && m.task == Some(*task))
}

pub(super) fn hold(c: &mut Change<'_>, member: &str, hold: bool) -> IdeResult<()> {
    let m = c
        .state
        .member(member)
        .filter(|m| m.state != MemberState::Gone)
        .ok_or_else(|| IdeError::not_found(format!("Nobody on the team is called {member}")))?;
    let (label, task) = (m.label.clone(), m.task);
    if held(c.state, member) == hold {
        return Ok(());
    }
    let Some(task) = task else {
        return Err(IdeError::unavailable(format!("{label} works on nothing now")));
    };
    c.touch(task);
    if hold {
        c.state.book.held.insert(member.into(), task);
        c.drop_pending(Some(task), |k| matches!(k, EffectKind::FreeMember { member: m } if m == member));
        c.effect(Some(task), EffectKind::HoldMember { member: member.into() });
        c.next = Some(format!("{label} stops at its next step and goes on from there when you hand it back."));
        return Ok(());
    }
    c.state.book.held.remove(member);
    // The time the person had it is nobody's silence.
    let until = c.now_ms + super::LEASE_MS;
    for lease in c.state.tasks.values_mut().filter_map(|t| t.lease.as_mut()).filter(|l| l.member == member) {
        lease.until_ms = until;
    }
    c.drop_pending(Some(task), |k| matches!(k, EffectKind::HoldMember { member: m } if m == member));
    if !c.state.paused {
        c.effect(Some(task), EffectKind::FreeMember { member: member.into() });
        talk::wake_waiting(c, Some(member));
    }
    Ok(())
}

/// Holds whose task is over, and the requests that waited behind them.
pub(super) fn end_holds(c: &mut Change<'_>) {
    let over: Vec<String> = c.state.book.held.keys().filter(|m| !held(c.state, m)).cloned().collect();
    for member in over {
        c.state.book.held.remove(&member);
        if c.state.member(&member).is_some_and(|m| m.state != MemberState::Gone) {
            talk::wake_waiting(c, Some(&member));
        }
    }
}

/// What each member's row says.
pub(super) fn states(c: &mut Change<'_>) {
    let now = c.now_ms;
    let paused = c.state.paused;
    for i in 0..c.state.members.len() {
        let m = &c.state.members[i];
        let queued = talk::queued(c.state, &m.name);
        // Without a task it keeps the last one, so that it is preferred there.
        let at = m.task.and_then(|t| c.state.tasks.get(&t)).map(|t| t.card.repository.clone());
        let state = match m.state {
            MemberState::Gone | MemberState::NotAnswering => m.state,
            _ if paused && m.role != Role::Lead || held(c.state, &m.name) => MemberState::Paused,
            _ => match m.task.and_then(|t| c.state.tasks.get(&t)) {
                Some(t) if work::is_held(t) => MemberState::Waiting,
                Some(_) => MemberState::Working,
                None if has_requests(c.state, &m.name) => {
                    if queued > 0 {
                        MemberState::Waiting
                    } else {
                        MemberState::Working
                    }
                }
                None => MemberState::Idle,
            },
        };
        let m = &mut c.state.members[i];
        m.queued = queued;
        if let Some(at) = at {
            m.repository = at;
        }
        if m.state != state {
            m.state = state;
            m.since_ms = Some(now);
            if state == MemberState::Idle {
                m.activity = None;
            }
        }
    }
}
