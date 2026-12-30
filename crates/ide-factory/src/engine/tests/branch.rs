//! The branch a started factory works from, changed ([`crate::engine::branch`]).

use super::super::branch::{started_over, stays, under_way};
use super::*;
use ide_core::IpcPath;
use ide_core::error::{ErrorData, KindRefusal};

fn to(branch: &str) -> FactoryAction {
    FactoryAction::SetBranch { branch: branch.into() }
}

/// One Builder at work on a task, in a branch and a folder of its own.
fn at_work() -> (World, u32) {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Refuse late orders"));
    start(&mut w, id);
    (w, id)
}

fn start(w: &mut World, id: u32) {
    let e = w.take(|k| matches!(k, EffectKind::StartWork { .. })).expect("nobody starts");
    assert_eq!(e.task, Some(id));
    let EffectKind::StartWork { member } = e.kind.clone() else { unreachable!() };
    let worktree = Some(IpcPath(format!("/w/factory-{id}").into()));
    let session = format!("s-{member}");
    w.end(&e, EffectOutcome::Started { member, session, worktree, branch: Some(format!("factory/{id}")) });
}

/// What the host is asked to look at.
fn looks(w: &World) -> Vec<Option<u32>> {
    w.effects.iter().filter(|e| matches!(e.kind, EffectKind::StartOver { .. })).map(|e| e.task).collect()
}

fn found(w: &mut World, f: impl FnOnce(&mut Change<'_>) -> IdeResult<()>) {
    let e = w.take(|k| matches!(k, EffectKind::StartOver { .. })).expect("nothing is looked at");
    w.change(&Actor::Host, None, f).unwrap();
    w.end(&e, EffectOutcome::Done);
}

/// The branch a task lands on, and whether it waits to start over.
fn stand(w: &World, id: u32) -> (String, bool) {
    (w.state.branch_of(w.task(id)), w.task(id).card.starts_over)
}

fn history(w: &World, id: u32) -> Vec<&str> {
    let of = |m: &&Message| m.task == Some(id) && m.author == "Factory" && m.text.contains('`');
    w.state.messages.iter().filter(of).map(|m| m.text.as_str()).collect()
}

#[test]
fn only_the_person_changes_it_and_only_to_the_name_of_a_branch() {
    let (mut w, id) = at_work();
    let mut before = w.state.clone();
    for name in ["Lead", "Builder-1", "Tester-1"] {
        assert!(w.by(name, to("next")).is_err(), "{name}");
    }
    assert!(w.act(&Actor::Host, to("next")).is_err());
    for wrong in ["", " ", "a b", "-x", "a..b"] {
        assert!(w.you(to(wrong)).unwrap_err().message.contains("is not the name of a branch"), "{wrong}");
    }
    assert!(w.you(to(&format!("factory/{id}"))).unwrap_err().message.contains("is the branch of"));
    w.you(to(" main ")).unwrap();
    // Whatever the person does says that they are here.
    before.seen_ms = w.state.seen_ms;
    before.book.seen_spend_usd = w.state.book.seen_spend_usd;
    assert_eq!(w.state, before, "it is that one already");
}

#[test]
fn new_work_starts_from_it_and_lands_on_it() {
    let mut w = World::new(1, 1);
    w.you(to("next")).unwrap();
    let id = w.add(new_task("Refuse late orders"));
    assert_eq!(w.state.terms(None).branch, "next");
    assert_eq!(stand(&w, id), ("next".into(), false));
    start(&mut w, id);
    assert_eq!((stand(&w, id), &w.task(id).card.from_branch), (("next".into(), false), &None));
    let news = w.state.messages.iter().find(|m| m.task.is_none() && m.author == "Factory").unwrap();
    assert!(news.text.starts_with("The factory works from `next` now, not from `main`."), "{}", news.text);
    assert_eq!(news.deliveries.len(), 1);
    assert_eq!(news.deliveries[0].member.as_deref(), Some("Lead"));
}

#[test]
fn a_task_nobody_began_follows_it() {
    let mut w = World::new(1, 1);
    let ids = [w.add(new_task("Refuse late orders")), w.add(new_task("Round the bill"))];
    w.you(to("next")).unwrap();
    assert_eq!(ids.map(|id| stand(&w, id)), [("next".to_owned(), false), ("next".to_owned(), false)]);
    assert_eq!(looks(&w), []);
}

#[test]
fn a_task_with_nothing_of_its_own_starts_over_and_says_so() {
    let (mut w, id) = at_work();
    w.you(to("next")).unwrap();
    assert_eq!((stand(&w, id), looks(&w)), (("main".into(), true), vec![Some(id)]));
    found(&mut w, |c| started_over(c, id, "next"));
    assert_eq!(stand(&w, id), ("next".into(), false));
    assert_eq!(history(&w, id), ["Started over from `next`: it had nothing of its own yet."]);
    let told = w.state.messages.iter().rev().find(|m| m.task == Some(id)).unwrap();
    assert_eq!(told.deliveries[0].member.as_deref(), Some("Builder-1"), "its files are others now");
    assert_eq!(w.task(id).workspace.branch, Some(format!("factory/{id}")));
}

#[test]
fn while_a_turn_runs_it_goes_on_waiting_also_after_a_restart() {
    let (mut w, id) = at_work();
    w.you(to("next")).unwrap();
    let e = w.take(|k| matches!(k, EffectKind::StartOver { .. })).unwrap();
    w.end(&e, EffectOutcome::Done);
    assert_eq!((stand(&w, id), history(&w, id).len()), (("main".into(), true), 0));

    w.change(&Actor::Host, None, |c| {
        resume(c, false);
        Ok(())
    })
    .unwrap();
    assert_eq!((stand(&w, id), looks(&w)), (("main".into(), true), vec![Some(id)]));
}

#[test]
fn a_task_with_work_of_its_own_keeps_its_branch() {
    let (mut w, id) = at_work();
    w.you(to("next")).unwrap();
    found(&mut w, |c| stays(c, id));
    assert_eq!((stand(&w, id), history(&w, id).len()), (("main".into(), false), 0), "nobody is told");
    // It keeps the first one, however often it changes.
    w.you(to("later")).unwrap();
    assert_eq!((stand(&w, id), looks(&w)), (("main".into(), false), vec![]));
    w.you(to("main")).unwrap();
    assert_eq!((stand(&w, id), &w.task(id).card.from_branch), (("main".into(), false), &None));
}

#[test]
fn what_was_handed_over_is_not_even_looked_at_and_lands_where_it_began() {
    let (mut w, id) = at_work();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.you(to("next")).unwrap();
    assert_eq!((stand(&w, id), looks(&w)), (("main".into(), false), vec![]));
    w.start_all();
    w.report(id, &[]).unwrap();
    let e = w.take(|k| matches!(k, EffectKind::Integrate { .. })).unwrap();
    let rejected = EffectOutcome::Rejected {
        reason: "Both changed it".into(),
        proof: vec![],
        conflict: true,
        files: vec!["src/a.ts".into()],
        fault: None,
        failed: None,
    };
    w.end(&e, rejected);
    assert_eq!(w.task(id).conflict.as_ref().unwrap().branch, "main");
}

#[test]
fn back_before_the_host_looked_nothing_happens() {
    let (mut w, id) = at_work();
    w.you(to("next")).unwrap();
    w.you(to("main")).unwrap();
    assert_eq!((stand(&w, id), looks(&w)), (("main".into(), false), vec![]));
}

#[test]
fn changed_once_more_while_the_host_was_at_it_it_starts_over_again() {
    let (mut w, id) = at_work();
    w.you(to("next")).unwrap();
    w.you(to("later")).unwrap();
    found(&mut w, |c| started_over(c, id, "next"));
    assert_eq!((stand(&w, id), looks(&w)), (("next".into(), true), vec![Some(id)]));
    found(&mut w, |c| started_over(c, id, "later"));
    assert_eq!((stand(&w, id), history(&w, id).len()), (("later".into(), false), 1));
}

#[test]
fn one_that_can_not_be_made_anew_stays_and_says_why() {
    let (mut w, id) = at_work();
    w.you(to("next")).unwrap();
    let e = w.take(|k| matches!(k, EffectKind::StartOver { .. })).unwrap();
    w.end(&e, EffectOutcome::Failed { reason: "The disk is full.".into() });
    assert_eq!(stand(&w, id), ("main".into(), false));
    assert_eq!(history(&w, id), ["It stays on `main`: The disk is full."]);
}

#[test]
fn it_is_refused_while_a_version_lands_or_comes_back() {
    let (mut w, id) = at_work();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.report(id, &[]).unwrap();
    let at = w.effects.iter().position(|e| matches!(e.kind, EffectKind::Integrate { .. })).unwrap();
    w.effects[at].started_ms = Some(w.now);
    let before = w.state.clone();
    let error = w.you(to("next")).unwrap_err();
    assert_eq!(error.data, Some(ErrorData::KindRefused { why: KindRefusal::Merging, task: id }));
    assert_eq!(w.state, before);
    w.effects[at].started_ms = None;
    w.land(id);
    let second = w.add(new_task("Round the bill"));
    w.build(second);
    w.you(FactoryAction::RestoreVersion { version: 1 }).unwrap();
    assert!(w.you(to("next")).unwrap_err().message.contains("going back to a version"));
}

#[test]
fn a_version_of_the_branch_before_is_not_put_over_this_one() {
    let mut w = World::new(1, 1);
    for title in ["Refuse late orders", "Round the bill"] {
        let id = w.add(new_task(title));
        w.build(id);
    }
    w.you(to("next")).unwrap();
    let error = w.you(FactoryAction::RestoreVersion { version: 1 }).unwrap_err();
    assert_eq!(error.message, "Version 1 is on `main`, and the factory works from `next` now.");
    w.you(to("main")).unwrap();
    w.you(FactoryAction::RestoreVersion { version: 1 }).unwrap();
}

#[test]
fn other_terms_saved_with_an_old_branch_do_not_change_it() {
    let mut w = World::new(1, 1);
    let old = w.state.delegation.clone();
    w.you(to("next")).unwrap();
    w.you(FactoryAction::SetDelegation { delegation: Delegation { goal: "Orders by phone".into(), ..old } }).unwrap();
    let d = &w.state.delegation;
    assert_eq!((d.branch.as_str(), d.goal.as_str()), ("next", "Orders by phone"));
}

#[test]
fn by_pull_request_nothing_starts_over() {
    let (mut w, id) = at_work();
    w.state.delegation.landing = LandingMode::PullRequest { target: None };
    w.you(to("next")).unwrap();
    assert_eq!((stand(&w, id), looks(&w)), (("main".into(), false), vec![]));
    let news = w.state.messages.iter().find(|m| m.task.is_none() && m.author == "Factory").unwrap();
    assert_eq!(news.text, "The factory works from `next` now, not from `main`.");
}

#[test]
fn a_change_is_about_open_work_that_has_begun() {
    let (mut w, id) = at_work();
    let other = w.add(new_task("Round the bill"));
    let ids = |w: &World| under_way(&w.state).map(|t| t.card.id).collect::<Vec<_>>();
    assert_eq!(ids(&w), [id], "nobody began #{other}");
    w.you(to("next")).unwrap();
    assert_eq!(ids(&w), [] as [u32; 0], "what keeps its branch is not asked again");
}

#[test]
fn a_task_from_before_follows_the_factory() {
    let (w, id) = at_work();
    let mut old = serde_json::to_value(w.task(id)).unwrap();
    for field in ["fromBranch", "startsOver"] {
        assert!(old["card"].as_object_mut().unwrap().remove(field).is_some(), "{field}");
    }
    let old: TaskRecord = serde_json::from_value(old).unwrap();
    assert_eq!((w.state.branch_of(&old), old.card.starts_over), ("main".into(), false));
}
