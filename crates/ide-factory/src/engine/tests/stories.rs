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
