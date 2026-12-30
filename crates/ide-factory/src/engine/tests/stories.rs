//! A story of designs from the approval to the product.

use super::*;

fn drawn(w: &mut World, pages: usize, parts: &[&str]) {
    let row = |title: &&str| DesignRow { id: title.to_lowercase(), title: (*title).into() };
    w.state.design.groups = vec![DesignGroup {
        id: "pay".into(),
        title: "Pay and tip".into(),
        story: Some("As a guest, I want to tip.".into()),
        parts: parts.iter().map(row).collect(),
    }];
    for n in 0..pages {
        let id = format!("d{n}");
        w.state.design.pages.push(DesignPage {
            id: id.clone(),
            title: format!("Design {n}"),
            group: Some("pay".into()),
            place: n as f64,
            part: (!parts.is_empty()).then(|| parts[n % parts.len()].to_lowercase()),
            ..DesignPage::default()
        });
        let state = DesignFrameState {
            id: "usual".into(),
            title: "Usual".into(),
            digest: Some("d".into()),
            ..DesignFrameState::default()
        };
        w.state.design.frames.push(DesignFrame {
            id: format!("{id}/bar"),
            page: id,
            title: "Bar".into(),
            states: vec![state],
            ..DesignFrame::default()
        });
    }
}

fn approve(w: &mut World) -> u32 {
    let approve = DesignApprove { groups: vec!["pay".into()], ..DesignApprove::default() };
    w.you(FactoryAction::DesignApprove { id: "a".into(), approve }).unwrap().unwrap().parse().unwrap()
}

fn compare(w: &mut World, page: &str, differences: &[&str]) {
    let action = FactoryAction::DesignCompare {
        page: page.into(),
        picture: None,
        checked: None,
        differences: differences.iter().map(|d| (*d).into()).collect(),
        frames: vec![],
    };
    w.by("Tester-1", action).unwrap();
}

#[test]
fn a_story_passes_when_each_design_was_compared() {
    let mut w = World::new(1, 1);
    drawn(&mut w, 2, &[]);
    let id = approve(&mut w);
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Building, Some("Builder-1")));
    let approval = crate::design::shown(&w.state).pages[0].approval.clone().unwrap();
    assert_eq!(approval.picked_up.map(|p| p.by).as_deref(), Some("Builder-1"));
    let back = w.you(FactoryAction::DesignTakeBack { approval: "a".into() }).unwrap_err();
    assert_eq!(back.message, format!("Work has begun on #{id}."));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();

    // Said is not compared, and compared with a difference is not as drawn.
    let said = w.report(id, &[]).unwrap_err().message;
    assert!(said.contains("Call design_compare first"), "{said}");
    compare(&mut w, "d0", &[]);
    compare(&mut w, "d1", &["The total is grey"]);
    let said = w.report(id, &[]).unwrap_err().message;
    assert!(said.contains("one thing differs from its design"), "{said}");
    compare(&mut w, "d1", &[]);
    let mut results = w.all(id, CheckState::Passed, None);
    results.iter_mut().for_each(|r| r.proof.clear());
    w.reports(id, results, vec![]).unwrap();
    assert_eq!(w.task(id).candidate().unwrap().state, CandidateState::Passed, "the comparison proves it");
    let shown = view::task(&w.state, id).unwrap();
    assert_eq!((shown.card.kind, shown.card.designs.unwrap().built), (Some(TaskKind::Story), 2));
}

#[test]
fn the_sub_tasks_of_a_story_are_built_one_after_the_other() {
    let mut w = World::new(2, 1);
    drawn(&mut w, 14, &["Bar", "Bill"]);
    let id = approve(&mut w);
    let parts = w.task(id).parts.clone();
    assert_eq!(parts.len(), 2);
    assert_eq!((w.is(parts[0]), w.is(parts[1])), (TaskState::Building, TaskState::Planned));
    assert_eq!(w.is(id), TaskState::Building, "a parent stands where its parts do");
    assert_eq!(w.task(id).card.parts, Some(Parts { total: 2, done: 0, building: 1 }));
    assert_eq!(w.task(id).card.line, "Bar is being built.");
    assert_eq!(w.task(parts[1]).card.after, [parts[0]]);
}

#[test]
fn a_story_that_was_taken_back_leaves_the_board_with_its_sub_tasks() {
    let mut w = World::new(1, 1);
    let busy = w.add(new_task("Sign in"));
    assert_eq!(w.is(busy), TaskState::Building);
    drawn(&mut w, 14, &["Bar", "Bill"]);
    let id = approve(&mut w);
    assert_eq!((w.is(id), w.task(id).card.line.as_str()), (TaskState::Planned, "2 sub-tasks, Bar first"));
    w.you(FactoryAction::DesignTakeBack { approval: "a".into() }).unwrap();
    let parts = w.task(id).parts.clone();
    assert!(parts.iter().chain([&id]).all(|t| w.task(*t).is_aside()));
    let pages = crate::design::shown(&w.state).pages;
    assert!(pages.iter().all(|p| p.standing == Some(DesignStanding::Drawn) && p.approval.is_none()));
}

/// `by` draws the bar of the first design anew.
fn draws(w: &mut World, by: &str, digest: &str) {
    let mut frame = w.state.design.frames[0].clone();
    (frame.width, frame.height) = (300.0, 40.0);
    frame.states[0].digest = Some(digest.into());
    let page = Box::new(w.state.design.pages[0].clone());
    let actor = member(&w.state, by);
    w.change(&actor, None, |c| {
        c.drawn = true;
        apply(c, FactoryAction::DesignDraw { page, frames: vec![frame] })
    })
    .unwrap();
}

/// The factory says something in the Lead's name while the Lead is at work.
fn news(w: &mut World) {
    w.change(&lead(), None, |c| {
        talk::news(c, None, "Landed", "You can tip by card now.");
        Ok(())
    })
    .unwrap();
}

/// The texts and authors of the messages with a design.
fn with_design(w: &World) -> Vec<(&str, &str)> {
    let all = w.state.messages.iter().filter(|m| m.design.is_some());
    all.map(|m| (m.author.as_str(), m.text.as_str())).collect()
}

fn post(text: &str) -> FactoryAction {
    FactoryAction::Post { task: None, text: text.into(), reply_to: None, proof: vec![], pin: None }
}

fn turn_ends(w: &mut World, began: f64) {
    w.change(&Actor::Host, None, |c| {
        design::turn_over(c, "Lead", began);
        Ok(())
    })
    .unwrap();
}

#[test]
fn a_line_the_factory_writes_for_a_member_takes_no_design() {
    let mut w = World::new(1, 1);
    drawn(&mut w, 1, &[]);
    let began = w.now;
    draws(&mut w, "Lead", "d1");
    w.by("Lead", post("The bar has a tip now.")).unwrap();
    news(&mut w);
    let last = w.state.messages.last().unwrap();
    assert_eq!((last.author.as_str(), last.kind), ("Lead", MessageKind::Told));
    turn_ends(&mut w, began);
    assert_eq!(with_design(&w), [("Lead", "The bar has a tip now.")]);
}

#[test]
fn a_design_nobody_wrote_about_is_dropped_with_its_turn() {
    let mut w = World::new(1, 1);
    drawn(&mut w, 1, &[]);
    w.by("Lead", post("I look at the bar next.")).unwrap();
    // The turn after that message: only the factory says something in it.
    let began = w.now + 1.0;
    draws(&mut w, "Lead", "d1");
    news(&mut w);
    turn_ends(&mut w, began);
    assert!(with_design(&w).is_empty(), "neither the line of the factory nor the message of the turn before");

    let began = w.now + 1.0;
    w.by("Lead", post("Nothing else is open.")).unwrap();
    turn_ends(&mut w, began);
    assert!(with_design(&w).is_empty(), "it is not carried over");
}
