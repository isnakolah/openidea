//! The kind of a started factory, corrected ([`crate::engine::kind`]).

use super::super::kind::{is_told, open_play_tests, refused};
use super::*;
use crate::kinds::built_in;
use ide_core::error::{ErrorData, KindRefusal};

fn to(kind: &str) -> FactoryAction {
    FactoryAction::SetKind { kind: kind.into() }
}

/// A game at work on one task of two checks.
fn game() -> (World, u32) {
    let mut w = World::new(1, 1);
    w.state.kind = "game".into();
    let id = w.add(new_task("Open the gate"));
    w.start_all();
    (w, id)
}

/// Handed over with a play test for each check, and with its Tester.
fn in_test() -> (World, u32) {
    let (mut w, id) = game();
    let test =
        |check: &str| CheckTest { check: check.into(), test: Some(format!("playtests/{check}.json")), why: None };
    let builder = member(&w.state, w.task(id).holder().unwrap());
    let tests = vec![test("c1"), test("c2")];
    let action = FactoryAction::Handover { task: id, note: String::new(), tests, person: None };
    w.change(&builder, Some(facts("one", &["src/gate.gd"])), |c| apply(c, action)).unwrap();
    w.start_all();
    assert_eq!(w.is(id), TaskState::Testing);
    (w, id)
}

/// What whoever works on `id` was told of the new kind.
fn told(w: &World, id: u32) -> &Message {
    let all: Vec<_> = w.state.messages.iter().filter(|m| m.task == Some(id) && is_told(m)).collect();
    assert_eq!(all.len(), 1, "told once");
    all[0]
}

#[test]
fn only_the_person_corrects_it_and_only_to_a_kind_there_is() {
    let (mut w, _) = game();
    let before = w.state.clone();
    for name in ["Lead", "Builder-1", "Tester-1"] {
        assert!(w.by(name, to("web")).is_err(), "{name}");
    }
    assert!(w.act(&Actor::Host, to("web")).is_err());
    let error = w.you(to("spaceship")).unwrap_err();
    assert!(error.message.contains("spaceship"), "{}", error.message);
    assert_eq!(w.state, before);

    w.you(to("web")).unwrap();
    assert_eq!((w.state.kind.as_str(), &w.state.kind_from), ("web", &Some(KindFrom::Person)));
    let news = w.state.messages.iter().find(|m| m.task.is_none() && m.author == "Factory").unwrap();
    assert_eq!(news.text, "This project is “Web app” now. It was “Game”.");
}

#[test]
fn the_same_kind_changes_nothing() {
    let (mut w, _) = game();
    w.state.kind_from = Some(KindFrom::File { path: "project.godot".into() });
    let mut before = w.state.clone();
    w.you(to("game")).unwrap();
    // Whatever the person does says that they are here.
    before.seen_ms = w.state.seen_ms;
    before.book.seen_spend_usd = w.state.book.seen_spend_usd;
    assert_eq!(w.state, before);
}

#[test]
fn the_stage_stays_one_the_new_kind_has() {
    let mut kinds = built_in();
    let short = FactoryKind { id: "firmware".into(), stages: vec!["Idea".into(), "Build".into()], ..kinds[1].clone() };
    kinds.push(short);
    for from in &kinds {
        for new in kinds.iter().filter(|k| k.id != from.id) {
            for stage in 0..from.stages.len() as u32 {
                let mut state = project(1, 1);
                (state.kind, state.stage) = (from.id.clone(), stage);
                let mut c = Change::new(&mut state, &Actor::Person, 1.0);
                c.kinds = &kinds;
                apply(&mut c, to(&new.id)).unwrap();
                assert_eq!(state.stage, stage.min(new.stages.len() as u32 - 1), "{} to {}", from.id, new.id);
            }
        }
    }
}

#[test]
fn it_is_refused_while_a_version_lands() {
    let (mut w, id) = in_test();
    w.report(id, &[]).unwrap();
    let at = w.effects.iter().position(|e| matches!(e.kind, EffectKind::Integrate { .. })).unwrap();
    w.effects[at].started_ms = Some(w.now);
    let before = w.state.clone();
    let error = w.you(to("web")).unwrap_err();
    assert_eq!(error.data, Some(ErrorData::KindRefused { why: KindRefusal::Merging, task: id }));
    assert_eq!(error.message, format!("#{id} is being merged right now. Try again when it is done."));
    assert_eq!(w.state, before);

    // One that is to be tried again goes by the new kind.
    w.effects[at].started_ms = None;
    w.you(to("web")).unwrap();
    assert_eq!(w.state.kind, "web");
}

#[test]
fn a_running_proof_is_named_in_the_refusal() {
    for (why, said) in
        [(KindRefusal::PlayTest, "A play test of #49 is running."), (KindRefusal::Check, "A check of #49 is running.")]
    {
        let error = refused(why, 49);
        assert_eq!(error.message, format!("{said} Try again when it is done."));
        assert_eq!(error.data, Some(ErrorData::KindRefused { why, task: 49 }));
    }
}

#[test]
fn finished_work_and_its_proofs_stay() {
    let (mut w, id) = in_test();
    w.report(id, &[]).unwrap();
    assert_eq!(open_play_tests(&w.state), 0, "they passed on what is to land");
    w.land(id);
    w.start_all();
    let before = w.task(id).clone();
    assert_eq!(before.card.state, TaskState::Done);
    w.you(to("web")).unwrap();
    let after = w.task(id);
    assert_eq!(after.checks, before.checks);
    assert_eq!(after.candidates, before.candidates);
    assert!(!w.state.messages.iter().any(|m| m.task == Some(id) && is_told(m)));
}

#[test]
fn open_play_tests_are_asked_for_again_from_the_tester() {
    let (mut w, id) = in_test();
    assert_eq!(open_play_tests(&w.state), 2);
    w.you(to("web")).unwrap();
    assert_eq!(open_play_tests(&w.state), 0);
    let task = w.task(id);
    assert_eq!((task.card.state, task.candidate().unwrap().state), (TaskState::Testing, CandidateState::Testing));
    assert!(task.checks.iter().all(|k| k.test.is_none() && k.state == CheckState::NotRun), "{:?}", task.checks);
    let tester = task.holder().unwrap().to_owned();
    let again = w.state.messages.iter().rev().find(|m| m.task == Some(id) && m.kind == MessageKind::Handoff).unwrap();
    assert!(again.text.contains("It opens") && again.text.contains("It saves"), "{}", again.text);
    assert_eq!(again.deliveries[0].member.as_deref(), Some(tester.as_str()));
    let message = told(&w, id);
    assert!(message.text.contains("it is “Web app” now, not “Game”"), "{}", message.text);
    assert_eq!(message.deliveries[0].member.as_deref(), Some(tester.as_str()));
}

#[test]
fn a_builder_hears_which_checks_need_another_test() {
    let (mut w, id) = in_test();
    w.report(id, &[1]).unwrap();
    w.start_all();
    assert_eq!(w.is(id), TaskState::Building);
    assert_eq!(open_play_tests(&w.state), 2, "what came back has to pass again");
    let results: Vec<_> = w.task(id).checks.iter().map(|k| k.state).collect();
    w.you(to("service")).unwrap();
    let task = w.task(id);
    assert!(task.checks.iter().all(|k| k.test.is_none()));
    assert_eq!(task.checks.iter().map(|k| k.state).collect::<Vec<_>>(), results, "what was found stays");
    let text = &told(&w, id).text;
    assert!(text.ends_with("These need another test:\n- It opens\n- It saves"), "{text}");
}

#[test]
fn between_kinds_without_play_tests_no_test_is_given_up() {
    let (mut w, id) = in_test();
    w.state.kind = "web".into();
    let checks = w.task(id).checks.clone();
    w.you(to("service")).unwrap();
    assert_eq!(w.task(id).checks, checks);
    assert!(!told(&w, id).text.contains("play test"));
}

#[test]
fn in_a_paused_factory_the_word_waits_for_its_member() {
    let (mut w, id) = game();
    w.you(FactoryAction::Pause { reason: None }).unwrap();
    w.you(to("web")).unwrap();
    assert_eq!(told(&w, id).deliveries[0].state, DeliveryState::Queued);
}

#[test]
fn how_built_is_filled_follows_the_kind_until_somebody_chose_it() {
    let kinds = built_in();
    let of = |id: &str| crate::design::way(kinds.iter().find(|k| k.id == id).unwrap(), None);
    let chosen = SetupDesign { by: DesignBuiltBy::Pictures, capture: None };
    for (way, then) in [(of("web"), of("service")), (chosen.clone(), chosen)] {
        let mut w = World::new(1, 1);
        w.state.design_local.way = Some(way);
        w.you(to("service")).unwrap();
        assert_eq!(w.state.design_local.way, Some(then));
    }
}
