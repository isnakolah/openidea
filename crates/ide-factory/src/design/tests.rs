use super::*;
use crate::state::{DesignPicture, TaskRecord};
use ide_design::Read;
use std::collections::BTreeMap;

/// 2026-06-03, 12:26:40.250 UTC.
const NOW: f64 = 1_780_489_600_250.0;

fn designer(n: u32) -> Actor {
    let name = if n == 1 { "Designer".to_owned() } else { format!("Designer-{n}") };
    Actor::Member { name, role: Role::Designer }
}

fn lead() -> Actor {
    Actor::Member { name: "Lead".into(), role: Role::Lead }
}

fn state() -> State {
    let mut s = crate::engine::tests::project(1, 1);
    s.members.retain(|m| m.role != Role::Designer);
    for n in [1, 2] {
        let Actor::Member { name, role } = designer(n) else { unreachable!() };
        let like = s.members[0].clone();
        s.members.push(Member { label: name.replace('-', " "), name, role, task: None, ..like });
    }
    s
}

/// Applies `action` as the engine does: a refused one changes nothing.
fn run(s: &mut State, actor: &Actor, drawn: bool, action: FactoryAction) -> IdeResult<Option<String>> {
    let mut next = s.clone();
    let mut change = Change::new(&mut next, actor, NOW);
    change.drawn = drawn;
    apply(&mut change, action)?;
    let made = change.made;
    *s = next;
    Ok(made)
}

fn act(s: &mut State, actor: &Actor, action: FactoryAction) -> IdeResult<Option<String>> {
    run(s, actor, false, action)
}

fn refused(s: &mut State, actor: &Actor, action: FactoryAction) -> String {
    let before = s.clone();
    let said = act(s, actor, action).unwrap_err().message;
    assert_eq!(*s, before);
    said
}

fn page(s: &mut State, title: &str) -> String {
    act(s, &Actor::Person, FactoryAction::DesignPageAdd { title: title.into(), group: None }).unwrap().unwrap()
}

/// A frame with these states: id, title and what is drawn.
fn frame(page: &str, name: &str, states: &[(&str, &str, &str)]) -> DesignFrame {
    let state = |(id, title, drawn): &(&str, &str, &str)| DesignFrameState {
        id: (*id).into(),
        title: (*title).into(),
        digest: Some(digest(drawn)),
        bytes: drawn.len() as u32,
        ..DesignFrameState::default()
    };
    DesignFrame {
        id: format!("{page}/{name}"),
        page: page.into(),
        title: name_of(name),
        width: 375.0,
        height: 600.0,
        states: states.iter().map(state).collect(),
        ..DesignFrame::default()
    }
}

fn try_draw(s: &mut State, by: &Actor, f: DesignFrame) -> IdeResult<String> {
    let page = s.design.pages.iter().find(|p| p.id == f.page).cloned();
    let page =
        page.unwrap_or_else(|| DesignPage { id: f.page.clone(), title: name_of(&f.page), ..DesignPage::default() });
    run(s, by, true, FactoryAction::DesignDraw { page: Box::new(page), frames: vec![f] }).map(Option::unwrap)
}

fn draw_it(s: &mut State, by: &Actor, f: DesignFrame) -> String {
    try_draw(s, by, f).unwrap()
}

/// A page of the Built shelf with one frame, as the capture wrote it.
fn built(s: &mut State, page: &str, name: &str, states: &[(&str, &str, &str)]) {
    if !s.design.pages.iter().any(|p| p.id == page) {
        let shelf = DesignShelf::Built;
        s.design.pages.push(DesignPage { id: page.into(), title: name_of(page), shelf, ..DesignPage::default() });
    }
    s.design.frames.retain(|f| f.id != format!("{page}/{name}"));
    s.design.frames.push(frame(page, name, states));
}

fn make(page: &str, again: bool) -> FactoryAction {
    FactoryAction::DesignMakeTask { page: page.into(), size: None, again }
}

/// Makes the page a task and answers its number.
fn made_task(s: &mut State, page: &str) -> u32 {
    act(s, &Actor::Person, make(page, false)).unwrap();
    s.design_local.tasks[page]
}

fn at(s: &mut State, task: u32, state: TaskState) {
    s.tasks.get_mut(&task).unwrap().card.state = state;
}

fn set_aside(s: &mut State, task: u32) {
    let hold = TaskHold { reason: HoldReason::SetAside, text: "Later".into(), since_ms: NOW };
    s.tasks.get_mut(&task).unwrap().card.hold = Some(hold);
}

fn on_page<'a>(s: &'a State, id: &str) -> &'a DesignPage {
    s.design.pages.iter().find(|p| p.id == id).unwrap()
}

fn stands(s: &State, id: &str) -> DesignStanding {
    standing(s, on_page(s, id))
}

fn last_line(s: &State) -> &str {
    &s.design.history.last().unwrap().text
}

fn change_page(page: &str) -> (String, DesignPageChange) {
    (page.into(), DesignPageChange::default())
}

// ---------------------------------------------------------------------------------------------
// The rules, each with what it says

#[test]
fn only_the_capture_changes_what_is_built() {
    let mut s = state();
    built(&mut s, "orders", "list", &[("usual", "Usual", "as built")]);
    let (page, change) = change_page("orders");
    let frame_id = || "orders/list".to_owned();
    for action in [
        FactoryAction::DesignPageChange { page, change },
        FactoryAction::DesignPageRemove { page: "orders".into() },
        FactoryAction::DesignPagesOrder { pages: vec!["orders".into()], group: None },
        FactoryAction::DesignFrameChange { frame: frame_id(), change: DesignFrameChange::default() },
        FactoryAction::DesignFrameRemove { frame: frame_id(), state: None },
        FactoryAction::DesignPutBack { page: "orders".into(), frame: frame_id() },
        FactoryAction::DesignFramesMove { moves: vec![DesignMove { frame: frame_id(), x: 1.0, y: 1.0 }] },
        FactoryAction::DesignHold { frame: frame_id(), hold: true },
        make("orders", false),
    ] {
        assert_eq!(
            refused(&mut s, &Actor::Person, action.clone()),
            "Only the capture changes what is built. Copy the frame to Coming Next and change it there.",
            "{action:?}"
        );
    }
    let f = frame("orders", "list", &[("usual", "Usual", "by hand")]);
    assert_eq!(try_draw(&mut s, &designer(1), f).unwrap_err().message, ONLY_THE_CAPTURE);
    // Anyone may say something about it.
    let comment = FactoryAction::DesignComment {
        page: "orders".into(),
        frame: Some(frame_id()),
        frame_state: Some("usual".into()),
        x: 0.5,
        y: 0.5,
        text: "Too narrow".into(),
    };
    act(&mut s, &Actor::Person, comment).unwrap();
}

#[test]
fn a_page_that_cannot_be_read_is_not_written_over() {
    let mut s = state();
    let p = page(&mut s, "Tips by card");
    let f = draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "one")]));
    s.design.pages[0].problem = Some("expected a comma".into());
    let says = "This page can't be read. Fix .openidea/design/next/tips-by-card/page.json first.";
    let (id, change) = change_page(&p);
    assert_eq!(refused(&mut s, &Actor::Person, FactoryAction::DesignPageChange { page: id, change }), says);
    assert_eq!(refused(&mut s, &Actor::Person, make(&p, false)), says);
    assert_eq!(refused(&mut s, &Actor::Person, FactoryAction::DesignFrameRemove { frame: f, state: None }), says);
    // The file that is broken is named when it is another one.
    let path = ".openidea/design/next/tips-by-card/comments/c-1.json".to_owned();
    s.design.trouble.push(DesignTrouble { path, page: Some(p.clone()), text: "expected a comma".into() });
    assert!(
        refused(&mut s, &Actor::Person, make(&p, false)).contains("Fix .openidea/design/next/tips-by-card/comments")
    );
}

#[test]
fn a_client_cannot_say_what_was_drawn_or_compared() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    for actor in [Actor::Person, designer(1), lead()] {
        let f = frame(&p, "bar", &[("usual", "Usual", "one")]);
        let action = FactoryAction::DesignDraw { page: Box::new(on_page(&s, &p).clone()), frames: vec![f] };
        let said = refused(&mut s, &actor, action);
        assert_eq!(said, "Only the factory names what was drawn, once it has stored it. Nothing was changed.");
    }
    draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "one")]));
    let task = made_task(&mut s, &p);
    s.tasks.get_mut(&task).unwrap().card.candidate = Some("A".into());
    let of = DesignBuiltFrame {
        frame: format!("{p}/bar"),
        state: "usual".into(),
        document: Some(digest("built")),
        differences: Vec::new(),
    };
    let compare = |frames| FactoryAction::DesignCompare {
        page: p.clone(),
        picture: None,
        checked: None,
        differences: Vec::new(),
        frames,
    };
    act(&mut s, &Actor::Person, compare(vec![of.clone()])).unwrap();
    assert!(s.design_local.built[&p].frames.is_empty());
    run(&mut s, &Actor::Person, true, compare(vec![of.clone()])).unwrap();
    assert_eq!(s.design_local.built[&p].frames, [of]);
    assert!(kept(&s).contains(&digest("built")));
}

#[test]
fn a_design_is_built_once_it_is_whole_and_chosen() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    assert_eq!(refused(&mut s, &Actor::Person, make(&p, false)), "Tips has no drawing yet.");
    let mut half = frame(&p, "bar", &[("usual", "Usual", "one"), ("empty", "Empty", "two")]);
    draw_it(&mut s, &designer(1), half.clone());
    s.design.frames[0].states[1].digest = None;
    assert_eq!(refused(&mut s, &Actor::Person, make(&p, false)), "Bar has no drawing yet.");
    draw_it(&mut s, &designer(1), half.clone());

    for letter in ["A", "B"] {
        half = DesignFrame {
            option: Some(letter.into()),
            ..frame(&p, &letter.to_lowercase(), &[("usual", "Usual", letter)])
        };
        draw_it(&mut s, &designer(1), half.clone());
    }
    let offer = FactoryAction::DesignOffer {
        page: p.clone(),
        question: "Which one?".into(),
        options: vec![option("A", "By time"), option("B", "By table")],
    };
    act(&mut s, &designer(1), offer.clone()).unwrap();
    assert_eq!(refused(&mut s, &Actor::Person, make(&p, false)), "Choose an option first.");
    let choose = FactoryAction::DesignChoose { page: p.clone(), option: "B".into(), note: None };
    act(&mut s, &Actor::Person, choose).unwrap();
    let task = made_task(&mut s, &p);
    let says = format!("#{task} builds this design already.");
    assert_eq!(refused(&mut s, &Actor::Person, make(&p, true)), says);
    assert_eq!(refused(&mut s, &designer(1), offer), says);
    assert_eq!(
        refused(&mut s, &Actor::Person, FactoryAction::DesignPageRemove { page: p.clone() }),
        format!("Set #{task} aside first.")
    );

    // Set aside, everything is as before it.
    set_aside(&mut s, task);
    assert_eq!((stands(&s, &p), shown(&s).pages[0].task.clone()), (DesignStanding::Chosen, None));
    let again = made_task(&mut s, &p);
    assert_ne!(again, task);
    assert_eq!(shown(&s).pages[0].task.as_ref().unwrap().number, Some(again));
}

#[test]
fn a_task_of_another_factory_is_asked_about_and_can_be_made_again() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "one")]));
    s.design.pages[0].task = Some(DesignTask { number: None, title: "Tips".into(), factory: "elsewher".into() });
    assert_eq!(stands(&s, &p), DesignStanding::Task);
    assert_eq!(shown(&s).pages[0].task.as_ref().unwrap().number, None);
    let says = "Another copy of this project has a task for this design.";
    assert_eq!(refused(&mut s, &Actor::Person, make(&p, false)), says);
    act(&mut s, &Actor::Person, make(&p, true)).unwrap();
    let task = on_page(&s, &p).task.clone().unwrap();
    assert_eq!((task.factory, task.number), (s.design_local.word.clone(), None));
    let word = &s.design_local.word;
    assert!(word.len() == 8 && word.bytes().all(|b| b.is_ascii_lowercase()), "{word}");
    assert!(own_task(&s, on_page(&s, &p)).is_some());
}

#[test]
fn the_builder_hears_what_changed_once_somebody_builds_it() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let states = |drawn| [("usual", "Usual", drawn), ("empty", "Empty", "nothing here")];
    draw_it(&mut s, &designer(1), frame(&p, "bar", &states("one")));
    let task = made_task(&mut s, &p);
    let said = |s: &State| -> Vec<String> {
        s.messages.iter().filter(|m| m.task == Some(task)).map(|m| m.text.clone()).collect()
    };
    draw_it(&mut s, &designer(1), frame(&p, "bar", &states("two")));
    assert!(said(&s).is_empty(), "nobody has read it yet");
    at(&mut s, task, TaskState::Building);
    draw_it(&mut s, &designer(1), frame(&p, "bar", &states("three")));
    assert_eq!(said(&s), ["The design changed: Bar, Usual."]);
    let gone = FactoryAction::DesignFrameRemove { frame: format!("{p}/bar"), state: Some("empty".into()) };
    act(&mut s, &designer(1), gone).unwrap();
    assert_eq!(said(&s)[1], "The design changed: Bar, Empty is no longer part of it.");
    at(&mut s, task, TaskState::Done);
    draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "four")]));
    assert_eq!(said(&s).len(), 2, "it is built");
}

// ---------------------------------------------------------------------------------------------
// The card

#[test]
fn the_card_says_what_to_build_and_how_it_is_checked() {
    let mut s = state();
    built(&mut s, "orders", "list", &[("usual", "Usual", "as built")]);
    s.design.built_by = DesignBuiltBy::Command;
    s.design.capture = Some("pnpm capture".into());
    let p = page(&mut s, "Tips by card");
    let both = [("usual", "Usual", "a"), ("empty", "Empty", "b")];
    let list = DesignFrame { becomes: Some("orders/list".into()), ..frame(&p, "bar", &both) };
    draw_it(&mut s, &designer(1), DesignFrame { caption: Some("Guests tip before they pay.".into()), ..list });
    let option_a = DesignFrame { option: Some("A".into()), ..frame(&p, "tip-a", &[("usual", "Usual", "c")]) };
    let option_b = DesignFrame { option: Some("B".into()), ..frame(&p, "tip-b", &[("usual", "Usual", "d")]) };
    draw_it(&mut s, &designer(1), option_a);
    draw_it(&mut s, &designer(1), option_b);
    let options = vec![option("A", "In the bar"), option("B", "Its own step")];
    let offer = FactoryAction::DesignOffer { page: p.clone(), question: "Where?".into(), options };
    act(&mut s, &designer(1), offer).unwrap();
    let say = |frame: Option<&str>, text: &str| FactoryAction::DesignComment {
        page: p.clone(),
        frame: frame.map(|f| format!("{p}/{f}")),
        frame_state: None,
        x: 0.0,
        y: 0.0,
        text: text.into(),
    };
    act(&mut s, &Actor::Person, say(None, "Round to whole cents")).unwrap();
    act(&mut s, &Actor::Person, say(Some("tip-a"), "Too small")).unwrap();
    let done = act(&mut s, &Actor::Person, say(None, "Is it legal?")).unwrap().unwrap();
    act(&mut s, &Actor::Person, FactoryAction::DesignResolve { comment: done }).unwrap();
    let note = Some("Keep the total in sight".into());
    act(&mut s, &Actor::Person, FactoryAction::DesignChoose { page: p.clone(), option: "B".into(), note }).unwrap();

    let id = made_task(&mut s, &p);
    let task = &s.tasks[&id];
    assert_eq!((task.card.title.as_str(), task.card.size), ("Tips by card", TaskSize::Medium));
    assert_eq!(task.goal, "Build “Tips by card” as drawn.");
    assert_eq!(
        task.includes,
        [
            "Design of Tips by card: B, Its own step",
            "Keep the total in sight",
            "Bar: Usual, Empty. It is orders/list",
            "Guests tip before they pay.",
            "Tip b: Usual. It is tips-by-card/tip-b, a new screen",
            "Asked on the design: Round to whole cents",
        ]
    );
    assert_eq!(texts(&s, id), ["“Tips by card” looks as drawn"]);
    assert_eq!(task.person_judges, ["That it looks as designed"]);
    assert_eq!(last_line(&s), format!("You approved Tips by card: #{id}"));
}

#[test]
fn many_frames_are_a_large_task_and_a_size_that_is_given_counts() {
    let mut s = state();
    let p = page(&mut s, "Menu");
    for name in ["one", "two", "three", "four"] {
        draw_it(&mut s, &designer(1), frame(&p, name, &[("usual", "Usual", name)]));
    }
    s.design.built_by = DesignBuiltBy::Pictures;
    let id = made_task(&mut s, &p);
    let task = &s.tasks[&id];
    assert_eq!((task.card.size, task.includes[0].as_str()), (TaskSize::Large, "Design of Menu"));
    assert_eq!(task.checks.len(), 1, "one line for the design, whoever draws Built");
    set_aside(&mut s, id);
    let small = FactoryAction::DesignMakeTask { page: p.clone(), size: Some(TaskSize::Small), again: false };
    act(&mut s, &Actor::Person, small).unwrap();
    assert_eq!(s.tasks[&s.design_local.tasks[&p]].card.size, TaskSize::Small);
}

#[test]
fn the_leads_task_of_a_design_can_be_taken_back() {
    let mut s = state();
    let p = page(&mut s, "Menu");
    draw_it(&mut s, &designer(1), frame(&p, "one", &[("usual", "Usual", "a")]));
    act(&mut s, &lead(), make(&p, false)).unwrap();
    let task = s.design_local.tasks[&p];
    let change = s.changes.last().unwrap();
    assert_eq!((change.why.as_str(), change.task), ("Its design is ready.", Some(task)));
}

fn texts(s: &State, task: u32) -> Vec<&str> {
    s.tasks[&task].checks.iter().map(|k| k.text.as_str()).collect()
}

// ---------------------------------------------------------------------------------------------
// Standing and leaving

#[test]
fn a_page_stands_where_its_task_and_its_choice_are() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    assert_eq!(stands(&s, &p), DesignStanding::Drawn);
    for letter in ["A", "B"] {
        let f = frame(&p, &letter.to_lowercase(), &[("usual", "Usual", letter)]);
        draw_it(&mut s, &designer(1), DesignFrame { option: Some(letter.into()), ..f });
    }
    let options = vec![option("A", "One"), option("B", "Two")];
    act(&mut s, &designer(1), FactoryAction::DesignOffer { page: p.clone(), question: "Which?".into(), options })
        .unwrap();
    assert_eq!(stands(&s, &p), DesignStanding::Offered);
    act(&mut s, &Actor::Person, FactoryAction::DesignChoose { page: p.clone(), option: "A".into(), note: None })
        .unwrap();
    assert_eq!(stands(&s, &p), DesignStanding::Chosen);
    let task = made_task(&mut s, &p);
    for (state, standing) in [
        (TaskState::Planned, DesignStanding::Task),
        (TaskState::Building, DesignStanding::Building),
        (TaskState::Testing, DesignStanding::Building),
        (TaskState::Review, DesignStanding::Building),
        (TaskState::NeedsYou, DesignStanding::Building),
        (TaskState::Done, DesignStanding::Built),
    ] {
        at(&mut s, task, state);
        assert_eq!(stands(&s, &p), standing, "{state:?}");
        assert_eq!(shown(&s).pages[0].standing, Some(standing));
    }
    built(&mut s, "orders", "list", &[("usual", "Usual", "x")]);
    assert!(shown(&s).pages.iter().filter(|p| p.shelf == DesignShelf::Built).all(|p| p.standing.is_none()));
    assert!(s.design.pages.iter().all(|p| p.standing.is_none()), "it is worked out, never kept");
}

/// "Tips" becomes `orders/list`, of which the first state was copied. Its task is done.
fn done_design(s: &mut State) -> (String, u32) {
    built(s, "orders", "list", &[("usual", "Usual", "before")]);
    let p = page(s, "Tips");
    let mut f = frame(&p, "bar", &[("usual", "Usual", "proposed"), ("empty", "Empty", "new")]);
    f.becomes = Some("orders/list".into());
    f.states[0].from = Some("orders/list/usual".into());
    draw_it(s, &designer(1), f);
    let task = made_task(s, &p);
    at(s, task, TaskState::Done);
    (p, task)
}

fn leaves(s: &mut State) -> Vec<String> {
    arrived(&mut Change::new(s, &Actor::Host, NOW))
}

#[test]
fn a_design_leaves_when_it_is_on_the_built_shelf() {
    let mut s = state();
    let (p, task) = done_design(&mut s);
    let from = FactoryAction::DesignEntryFrom {
        frame: format!("{p}/bar"),
        name: "Tip bar".into(),
        kind: DesignKind::Component,
    };
    act(&mut s, &designer(1), from).unwrap();
    assert!(leaves(&mut s).is_empty(), "nothing was captured since");

    // Another drawing of the copied state, but the new one is missing.
    built(&mut s, "orders", "list", &[("usual", "Usual", "after")]);
    let copied = |s: &mut State| {
        s.design.frames.iter_mut().find(|f| f.id == format!("{p}/bar")).unwrap().states[0].moved_on = true
    };
    copied(&mut s);
    assert!(leaves(&mut s).is_empty(), "one state is missing");
    built(&mut s, "orders", "list", &[("usual", "Usual", "after"), ("empty", "Empty", "new")]);
    s.design.frames.last_mut().unwrap().states[1].digest = None;
    assert!(leaves(&mut s).is_empty(), "its drawing can't be read");
    built(&mut s, "orders", "list", &[("usual", "Usual", "after"), ("empty", "Empty", "new")]);

    assert_eq!(leaves(&mut s), std::slice::from_ref(&p));
    assert!(s.design.pages.iter().all(|x| x.id != p) && s.design.frames.iter().all(|f| f.page != p));
    assert_eq!(
        s.design.left,
        [DesignLeft {
            page: p.clone(),
            title: "Tips".into(),
            why: LeftWhy::Built,
            became: vec!["orders/list".into()],
            task: Some("Tips".into()),
            on: "2026-06-03".into(),
        }]
    );
    assert_eq!(last_line(&s), format!("“Tips” is on the Built shelf. #{task} built it."));
    assert_eq!(s.design.entries[0].frame.as_deref(), Some("orders/list"), "the product draws it now");
    assert!(s.design_local.tasks.is_empty());
    assert_eq!(versions(&s, &format!("{p}/bar/usual"))[0].digest, digest("proposed"));
    assert!(leaves(&mut s).is_empty());
    // Its name is not given to another design.
    assert_eq!(page(&mut s, "Tips"), "tips-2");
}

#[test]
fn a_design_the_capture_shows_no_difference_of_stays() {
    let mut s = state();
    let (p, _) = done_design(&mut s);
    built(&mut s, "orders", "list", &[("usual", "Usual", "before"), ("empty", "Empty", "new")]);
    assert!(leaves(&mut s).is_empty());
    assert_eq!(stands(&s, &p), DesignStanding::Built);
}

#[test]
fn a_new_screen_leaves_when_it_differs_from_what_it_began_with() {
    let mut s = state();
    built(&mut s, "orders", "list", &[("usual", "Usual", "list")]);
    let p = page(&mut s, "Tips");
    let mut f = frame(&p, "step", &[("usual", "Usual", "proposed")]);
    f.states[0].from = Some("orders/list/usual".into());
    draw_it(&mut s, &designer(1), f);
    let task = made_task(&mut s, &p);
    at(&mut s, task, TaskState::Done);
    assert!(leaves(&mut s).is_empty());
    // It is the frame of its own name on Built, once the page there has it.
    s.design.frames.last_mut().unwrap().becomes = Some("orders/step".into());
    built(&mut s, "orders", "step", &[("usual", "Usual", "list")]);
    assert!(leaves(&mut s).is_empty(), "the capture shows the other screen");
    built(&mut s, "orders", "step", &[("usual", "Usual", "step")]);
    assert_eq!(leaves(&mut s), [p]);
}

#[test]
fn a_page_that_is_removed_leaves_as_dropped() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "one")]));
    act(&mut s, &designer(1), FactoryAction::DesignHold { frame: format!("{p}/bar"), hold: false }).unwrap();
    act(&mut s, &Actor::Person, FactoryAction::DesignPageRemove { page: p.clone() }).unwrap();
    let left = &s.design.left[0];
    assert_eq!((left.page.as_str(), left.why, left.task.as_ref()), ("tips", LeftWhy::Dropped, None));
    assert!(kept(&s).contains(&digest("one")), "it can be looked at");

    // Half of a conflict only goes; the other half is a page like any other then.
    let (a, b) = (page(&mut s, "Menu"), page(&mut s, "Menu (yours)"));
    s.design.pages.iter_mut().find(|p| p.id == b).unwrap().copy_of = Some(a.clone());
    act(&mut s, &Actor::Person, FactoryAction::DesignPageRemove { page: a }).unwrap();
    assert_eq!((s.design.left.len(), on_page(&s, &b).copy_of.as_ref()), (1, None));
}

// ---------------------------------------------------------------------------------------------
// Pages and frames

#[test]
fn pages_are_named_grouped_and_ordered() {
    let mut s = state();
    let group = |id: &str, title: &str| DesignGroup { id: id.into(), title: title.into(), ..DesignGroup::default() };
    let groups = vec![group("", "The shop"), group("", "Kitchen")];
    act(&mut s, &Actor::Person, FactoryAction::DesignGroups { groups }).unwrap();
    let ids: Vec<&str> = s.design.groups.iter().map(|g| g.id.as_str()).collect();
    assert_eq!(ids, ["the-shop", "kitchen"]);
    let add = |s: &mut State, title: &str, group: Option<&str>| {
        let add = FactoryAction::DesignPageAdd { title: title.into(), group: group.map(Into::into) };
        act(s, &Actor::Person, add).unwrap().unwrap()
    };
    assert_eq!(add(&mut s, "Loose", None), "loose");
    assert_eq!(add(&mut s, "Stove", Some("kitchen")), "stove");
    assert_eq!(add(&mut s, "Menu", Some("the-shop")), "menu");
    assert_eq!(add(&mut s, "Menu", Some("the-shop")), "menu-2");
    assert_eq!(add(&mut s, "Book", None), "book-2", "the whole book has this name");
    let order = |s: &State| s.design.pages.iter().map(|p| p.id.clone()).collect::<Vec<_>>();
    assert_eq!(order(&s), ["menu", "menu-2", "stove", "loose", "book-2"]);

    let sort = |pages: &[&str], group: Option<&str>| FactoryAction::DesignPagesOrder {
        pages: pages.iter().map(|p| (*p).into()).collect(),
        group: group.map(Into::into),
    };
    act(&mut s, &Actor::Person, sort(&["loose", "menu-2"], Some("the-shop"))).unwrap();
    assert_eq!(order(&s), ["loose", "menu-2", "menu", "stove", "book-2"]);
    assert_eq!(on_page(&s, "loose").group.as_deref(), Some("the-shop"));
    assert_eq!(refused(&mut s, &Actor::Person, sort(&["menu", "menu"], None)), "Menu is named twice");
    assert_eq!(refused(&mut s, &Actor::Person, sort(&["menu"], Some("cellar"))), "There is no group cellar");
    let without = FactoryAction::DesignGroups { groups: vec![group("the-shop", "Shop")] };
    let says = "Kitchen still has pages. Move them to another group first.";
    assert_eq!(refused(&mut s, &Actor::Person, without), says);

    let (page, mut change) = change_page("stove");
    (change.group, change.title) = (Some(String::new()), Some("The stove".into()));
    act(&mut s, &Actor::Person, FactoryAction::DesignPageChange { page, change }).unwrap();
    let stove = on_page(&s, "stove");
    assert_eq!((stove.group.as_ref(), stove.title.as_str()), (None, "The stove"), "its id stays");
    assert_eq!(last_line(&s), "You renamed Stove to The stove");
}

#[test]
fn a_row_that_goes_leaves_its_frames() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let rows = |titles: &[&str]| -> FactoryAction {
        let rows = titles.iter().map(|t| DesignRow { id: String::new(), title: (*t).into() }).collect();
        let change = DesignPageChange { rows: Some(rows), ..DesignPageChange::default() };
        FactoryAction::DesignPageChange { page: p.clone(), change }
    };
    act(&mut s, &Actor::Person, rows(&["Wide", "Narrow"])).unwrap();
    draw_it(
        &mut s,
        &designer(1),
        DesignFrame { row: Some("narrow".into()), ..frame(&p, "bar", &[("usual", "Usual", "a")]) },
    );
    act(&mut s, &Actor::Person, rows(&["Wide"])).unwrap();
    assert_eq!(s.design.frames[0].row, None);
}

#[test]
fn a_frame_is_changed_field_by_field() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let id = draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "a"), ("empty", "Empty", "b")]));
    draw_it(&mut s, &designer(1), frame(&p, "other", &[("usual", "Usual", "c")]));
    let to = |frame: &str, change: DesignFrameChange| FactoryAction::DesignFrameChange { frame: frame.into(), change };
    let none = DesignFrameChange::default;
    let states = |ids: &[&str]| {
        Some(ids.iter().map(|id| DesignStateTitle { id: (*id).into(), title: format!("Is {id}") }).collect())
    };
    let change = DesignFrameChange {
        caption: Some("Below the list".into()),
        becomes: Some("orders/list".into()),
        width: Some(400.4),
        states: states(&["empty", "usual"]),
        ..none()
    };
    act(&mut s, &designer(1), to(&id, change)).unwrap();
    let f = s.design.frames.iter().find(|f| f.id == id).unwrap();
    assert_eq!(
        (f.title.as_str(), f.caption.as_deref(), f.width, f.height),
        ("Bar", Some("Below the list"), 400.0, 600.0)
    );
    assert_eq!((f.states[0].id.as_str(), f.states[0].title.as_str()), ("empty", "Is empty"));
    assert_eq!(f.states[0].digest, Some(digest("b")), "the drawing goes with its state");
    let by = designer(1);
    for wanted in [&["usual"][..], &["usual", "usual"], &["usual", "empty", "new"]] {
        let said = refused(&mut s, &by, to(&id, DesignFrameChange { states: states(wanted), ..none() }));
        assert_eq!(said, "Name every state of the frame once. A state is added by drawing it.");
    }
    let taken = to(&format!("{p}/other"), DesignFrameChange { becomes: Some("orders/list".into()), ..none() });
    assert_eq!(refused(&mut s, &by, taken), "Bar becomes orders/list already");
    let odd = to(&id, DesignFrameChange { option: Some("E".into()), ..none() });
    assert_eq!(refused(&mut s, &by, odd), "Options are called A, B, C or D");
    let empty = DesignFrameChange { caption: Some(String::new()), becomes: Some(" ".into()), ..none() };
    act(&mut s, &by, to(&id, empty)).unwrap();
    let f = s.design.frames.iter().find(|f| f.id == id).unwrap();
    assert_eq!((f.caption.as_ref(), f.becomes.as_ref()), (None, None));
}

#[test]
fn frames_move_together_or_not_at_all() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let mine = draw_it(&mut s, &designer(1), frame(&p, "mine", &[("usual", "Usual", "a")]));
    let theirs = draw_it(&mut s, &designer(2), frame(&p, "theirs", &[("usual", "Usual", "b")]));
    let to = |frames: &[&String]| FactoryAction::DesignFramesMove {
        moves: frames.iter().map(|f| DesignMove { frame: (*f).clone(), x: 40.4, y: -9.6 }).collect(),
    };
    assert!(refused(&mut s, &designer(1), to(&[&mine, &theirs])).contains("is drawing Theirs"));
    act(&mut s, &designer(1), to(&[&mine])).unwrap();
    assert_eq!((s.design.frames[0].x, s.design.frames[0].y), (40.0, -10.0));
}

#[test]
fn one_hand_per_frame() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let id = draw_it(&mut s, &designer(1), frame(&p, "narrow", &[("usual", "Usual", "a")]));
    let next = frame(&p, "narrow", &[("usual", "Usual", "b")]);
    let refused = try_draw(&mut s, &designer(2), next.clone()).unwrap_err();
    assert_eq!(refused.kind, ErrorKind::PermissionDenied);
    assert_eq!(refused.message, "Designer is drawing Narrow. Leave a comment on it instead.");
    let hold = |hold| FactoryAction::DesignHold { frame: id.clone(), hold };
    assert!(act(&mut s, &designer(2), hold(true)).is_err());
    act(&mut s, &designer(1), hold(false)).unwrap();
    try_draw(&mut s, &designer(2), next.clone()).unwrap();
    leave(&mut s, "Designer-2");
    assert!(s.design.present.iter().all(|p| p.member != "Designer-2"));
    // The person can always take over.
    act(&mut s, &designer(1), hold(true)).unwrap();
    act(&mut s, &Actor::Person, hold(true)).unwrap();
    assert_eq!(s.design.frames[0].holder.as_deref(), Some("You"));
    let said = try_draw(&mut s, &designer(1), next).unwrap_err().message;
    assert_eq!(said, "The person is drawing Narrow. Leave a comment on it instead.");
}

#[test]
fn a_member_that_left_holds_nothing() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let id = draw_it(&mut s, &designer(1), frame(&p, "narrow", &[("usual", "Usual", "a")]));
    s.member_mut("Designer").unwrap().state = MemberState::Gone;
    act(&mut s, &designer(2), FactoryAction::DesignHold { frame: id, hold: true }).unwrap();
}

#[test]
fn drawing_changes_only_what_was_drawn_and_keeps_the_one_before() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let id = draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "a"), ("empty", "Empty", "b")]));
    let rename = DesignFrameChange { title: Some("The bar".into()), ..DesignFrameChange::default() };
    act(&mut s, &designer(1), FactoryAction::DesignFrameChange { frame: id.clone(), change: rename }).unwrap();
    // The host read the frame before it was renamed and sends one state of it, and a new one.
    draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Other", "c"), ("late", "Late", "d")]));
    let f = &s.design.frames[0];
    assert_eq!(f.title, "The bar");
    let states: Vec<_> = f.states.iter().map(|s| (s.id.as_str(), s.title.as_str())).collect();
    assert_eq!(states, [("usual", "Usual"), ("late", "Late"), ("empty", "Empty")]);
    let spot = format!("{id}/usual");
    assert_eq!(versions(&s, &spot).iter().map(|v| v.digest.clone()).collect::<Vec<_>>(), [digest("a")]);
    assert_eq!(versions(&s, &spot)[0].by, "Designer");
    assert!(versions(&s, &format!("{id}/empty")).is_empty());
    draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "e")]));
    assert_eq!(versions(&s, &spot)[0].digest, digest("c"), "the newest first");
    for drawn in ["a", "b", "c", "d", "e"] {
        assert!(kept(&s).contains(&digest(drawn)), "{drawn}");
    }

    let missing = DesignFrame {
        states: vec![DesignFrameState { id: "usual".into(), ..DesignFrameState::default() }],
        ..frame(&p, "x", &[])
    };
    assert_eq!(try_draw(&mut s, &designer(1), missing).unwrap_err().message, "X has no drawing yet.");
}

#[test]
fn earlier_drawings_are_kept_up_to_a_number() {
    let mut s = state();
    let mut change = Change::new(&mut s, &Actor::Host, NOW);
    drew(&mut change, "tips/bar/usual", None);
    for n in 0..MOST_VERSIONS + 5 {
        drew(&mut change, "tips/bar/usual", Some(&digest(n.to_string())));
        drew(&mut change, "tips/bar/usual", Some(&digest(n.to_string())));
    }
    let all = versions(&s, "tips/bar/usual");
    assert_eq!((all.len(), &all[0].digest), (MOST_VERSIONS, &digest((MOST_VERSIONS + 4).to_string())));
}

#[test]
fn the_last_state_takes_its_frame_with_it() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let id = draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "a"), ("empty", "Empty", "b")]));
    let comment = FactoryAction::DesignComment {
        page: p.clone(),
        frame: Some(id.clone()),
        frame_state: Some("empty".into()),
        x: 0.1,
        y: 0.1,
        text: "Say what to do".into(),
    };
    act(&mut s, &Actor::Person, comment).unwrap();
    let remove = |state: &str| FactoryAction::DesignFrameRemove { frame: id.clone(), state: Some(state.into()) };
    assert_eq!(refused(&mut s, &designer(1), remove("late")), "Bar has no state late");
    act(&mut s, &designer(1), remove("empty")).unwrap();
    let c = &s.design.comments[0];
    assert_eq!((c.frame.as_ref(), c.frame_state.as_ref()), (Some(&id), None));
    act(&mut s, &designer(1), remove("usual")).unwrap();
    assert!(s.design.frames.is_empty());
    assert_eq!((s.design.comments.len(), s.design.comments[0].frame.as_ref()), (1, None), "what was asked stays");
    assert_eq!(versions(&s, &format!("{id}/usual"))[0].digest, digest("a"));
}

// ---------------------------------------------------------------------------------------------
// Comments and choices

#[test]
fn a_comment_goes_round_until_who_asked_is_satisfied() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let f = draw_it(&mut s, &designer(1), frame(&p, "narrow", &[("usual", "Usual", "a"), ("empty", "Empty", "b")]));
    let say = |state: Option<&str>, text: &str| FactoryAction::DesignComment {
        page: p.clone(),
        frame: Some(f.clone()),
        frame_state: state.map(Into::into),
        x: 0.5,
        y: 3.0,
        text: text.into(),
    };
    let c = act(&mut s, &Actor::Person, say(Some("usual"), "Make the date bigger")).unwrap().unwrap();
    let other = act(&mut s, &Actor::Person, say(Some("empty"), "And bolder")).unwrap().unwrap();
    let of = |s: &State, id: &str| s.design.comments.iter().find(|c| c.id == id).cloned().unwrap();
    let mut numbers = [of(&s, &c).number, of(&s, &other).number];
    numbers.sort_unstable();
    assert_eq!((numbers, of(&s, &c).y), ([1, 2], 1.0));
    assert_eq!(of(&s, &c).messages[0].at_ms % 1000.0, 0.0, "as its file has it");
    let reply = |text: &str| FactoryAction::DesignReply { comment: c.clone(), text: text.into() };
    act(&mut s, &designer(1), reply("On it")).unwrap();
    assert_eq!(of(&s, &c).state, CommentState::Drawing);
    draw_it(&mut s, &designer(1), frame(&p, "narrow", &[("usual", "Usual", "bigger")]));
    assert_eq!((of(&s, &c).state, of(&s, &other).state), (CommentState::Changed, CommentState::Open));
    let resolve = FactoryAction::DesignResolve { comment: c.clone() };
    let says = "The person closes their own comments. Reply to it instead.";
    assert_eq!(refused(&mut s, &designer(1), resolve.clone()), says);
    act(&mut s, &Actor::Person, reply("Still small")).unwrap();
    assert_eq!(of(&s, &c).state, CommentState::Open);
    act(&mut s, &Actor::Person, resolve).unwrap();
    assert_eq!(of(&s, &c).state, CommentState::Resolved);
    assert_eq!(refused(&mut s, &Actor::Person, say(None, "  ")), "The comment is empty");
    assert_eq!(refused(&mut s, &Actor::Person, say(Some("late"), "When?")), "Narrow has no state late");
}

#[test]
fn the_whole_book_takes_comments_on_its_entries() {
    let mut s = state();
    read(&mut s, vec![token("teal", "#0a7")]);
    let id = s.design.entries[0].id.clone();
    let say = |frame: Option<&str>| FactoryAction::DesignComment {
        page: WHOLE_BOOK.into(),
        frame: frame.map(Into::into),
        frame_state: None,
        x: 0.5,
        y: 0.5,
        text: "Too pale".into(),
    };
    let on_entry = act(&mut s, &Actor::Person, say(Some(&id))).unwrap().unwrap();
    act(&mut s, &Actor::Person, say(None)).unwrap();
    assert_eq!((s.design.comments[1].x, s.design.comments[1].y), (0.5, 0.5), "it has no place");
    assert_eq!(act(&mut s, &Actor::Person, say(Some("nothing"))).unwrap_err().kind, ErrorKind::NotFound);
    act(&mut s, &designer(1), FactoryAction::DesignReply { comment: on_entry.clone(), text: "On it".into() }).unwrap();
    assert_eq!(s.design.comments[0].state, CommentState::Drawing);
    assert_eq!(s.design.present[0].frame.as_deref(), Some(id.as_str()));
    act(&mut s, &Actor::Person, FactoryAction::DesignResolve { comment: on_entry }).unwrap();
    assert_eq!(s.design.comments[0].state, CommentState::Resolved);
}

fn option(letter: &str, title: &str) -> ChoiceOption {
    ChoiceOption { letter: letter.into(), title: title.into(), tradeoff: String::new(), pick: letter == "B" }
}

#[test]
fn a_choice_is_recorded_and_feeds_its_task() {
    let mut s = state();
    let p = page(&mut s, "Staff view");
    let offer =
        |options| FactoryAction::DesignOffer { page: p.clone(), question: "How should staff see it?".into(), options };
    let both = || vec![option("A", "By time"), option("B", "By table")];
    let choose = |option: &str, note: Option<&str>| FactoryAction::DesignChoose {
        page: p.clone(),
        option: option.into(),
        note: note.map(Into::into),
    };
    assert_eq!(refused(&mut s, &designer(1), offer(both())), "Design A has no frame on this page yet");
    for (letter, name) in [("A", "times"), ("B", "tables")] {
        let f = DesignFrame { option: Some(letter.into()), ..frame(&p, name, &[("usual", "Usual", name)]) };
        let frame = draw_it(&mut s, &designer(1), f);
        let entry =
            FactoryAction::DesignEntryFrom { frame, name: format!("Staff view {letter}"), kind: DesignKind::Screen };
        act(&mut s, &designer(1), entry).unwrap();
    }
    act(&mut s, &designer(1), offer(both())).unwrap();
    assert!(act(&mut s, &Actor::Person, choose("C", None)).is_err());
    let mix = FactoryAction::DesignMix { page: p.clone(), text: "B, with the next arrival on top".into() };
    act(&mut s, &Actor::Person, mix).unwrap();
    assert_eq!(s.design.pages[0].choice.as_ref().unwrap().state, ChoiceState::Open);
    assert_eq!(s.design.comments.len(), 1);

    act(&mut s, &Actor::Person, choose("B", None)).unwrap();
    let choice = s.design.pages[0].choice.clone().unwrap();
    assert_eq!((choice.chosen.as_deref(), choice.by.as_deref()), (Some("B"), Some("You")));
    let states: Vec<_> = s.design.entries.iter().map(|e| e.state).collect();
    assert_eq!(states, [DesignState::Retired, DesignState::InUse]);
    assert!(act(&mut s, &lead(), choose("A", None)).is_err(), "the person chose");

    let task = made_task(&mut s, &p);
    act(&mut s, &Actor::Person, choose("A", None)).unwrap();
    let designs = |s: &State| -> Vec<String> {
        s.tasks[&task].includes.iter().filter(|i| i.starts_with("Design of ")).cloned().collect()
    };
    assert_eq!(designs(&s), ["Design of Staff view: A, By time"]);
    assert!(last_line(&s).ends_with(&format!("instead of B. It goes into #{task}")), "{}", last_line(&s));
    assert_eq!(s.design.comments.len(), 1, "a choice without a note asks nothing");

    act(&mut s, &Actor::Person, choose("B", Some("  Keep the button. "))).unwrap();
    assert_eq!(designs(&s), ["Design of Staff view: B, By table. Change in it: Keep the button."]);
    let asked = s.design.comments.iter().find(|c| c.messages[0].text == "Keep the button.").unwrap();
    assert_eq!((asked.frame.as_deref(), asked.state), (Some("staff-view/tables"), CommentState::Open));
    assert_eq!(asked.messages[0].by, "You");
    assert_eq!(s.design.pages[0].choice.as_ref().unwrap().note.as_deref(), Some("Keep the button."));
}

#[test]
fn only_an_open_choice_waits() {
    let mut p = DesignPage::default();
    assert!(!waits(&p));
    let open = DesignChoice {
        question: "Which one?".into(),
        options: vec![option("A", "By time"), option("B", "By table")],
        state: ChoiceState::Open,
        chosen: None,
        by: None,
        note: None,
        mix: None,
        at_ms: None,
    };
    p.choice = Some(open.clone());
    assert!(waits(&p));
    p.choice = Some(DesignChoice { mix: Some("A, with the list of B".into()), ..open.clone() });
    assert!(!waits(&p), "the Designer draws the mix");
    p.choice = Some(DesignChoice { state: ChoiceState::Chosen, ..open });
    assert!(!waits(&p));
}

#[test]
fn what_was_built_is_held_beside_its_design() {
    let mut s = state();
    let p = page(&mut s, "Staff view");
    draw_it(&mut s, &designer(1), frame(&p, "list", &[("usual", "Usual", "a")]));
    let tester = Actor::Member { name: "Tester-1".into(), role: Role::Tester };
    let compare = |picture: Option<&str>, differences: &[&str]| FactoryAction::DesignCompare {
        page: p.clone(),
        picture: picture.map(Into::into),
        checked: Some("At 393 px wide".into()),
        differences: differences.iter().map(|d| (*d).into()).collect(),
        frames: Vec::new(),
    };
    let accept = |candidate: &str| FactoryAction::DesignAccept { page: p.clone(), candidate: candidate.into() };
    assert_eq!(refused(&mut s, &tester, compare(None, &[])), "No task builds Staff view");
    let task = made_task(&mut s, &p);
    assert_eq!(refused(&mut s, &Actor::Person, accept("A")), format!("#{task} has nothing built yet"));

    s.tasks.get_mut(&task).unwrap().card.candidate = Some("A".into());
    assert!(act(&mut s, &tester, compare(Some("made-up"), &[])).is_err(), "nobody recorded this picture");
    act(&mut s, &tester, compare(None, &["The button is grey", " "])).unwrap();
    let built = shown(&s).pages[0].built.clone().unwrap();
    assert_eq!((built.candidate.as_str(), built.by.as_str(), built.accepted), ("A", "Tester-1", false));
    assert_eq!(built.differences, ["The button is grey"]);
    act(&mut s, &Actor::Person, accept("A")).unwrap();
    let built = &s.design_local.built[&p];
    assert!(built.accepted && built.differences.len() == 1);
    assert_eq!(act(&mut s, &tester, compare(None, &[])).unwrap_err().kind, ErrorKind::PermissionDenied);

    s.tasks.get_mut(&task).unwrap().card.candidate = Some("B".into());
    assert_eq!(act(&mut s, &Actor::Person, accept("A")).unwrap_err().kind, ErrorKind::OutOfSync);
    act(&mut s, &tester, compare(None, &[])).unwrap();
    let built = &s.design_local.built[&p];
    assert_eq!((built.candidate.as_str(), built.accepted), ("B", false));
    assert!(last_line(&s).contains("It matches"));
}

// ---------------------------------------------------------------------------------------------
// Entries

#[test]
fn a_drawn_frame_becomes_an_entry_with_versions() {
    let mut s = state();
    let p = page(&mut s, "Checkout");
    let f = draw_it(&mut s, &designer(1), frame(&p, "pay", &[("usual", "Usual", "one")]));
    let from = FactoryAction::DesignEntryFrom { frame: f.clone(), name: "Pay bar".into(), kind: DesignKind::Component };
    let id = act(&mut s, &designer(1), from.clone()).unwrap().unwrap();
    assert_eq!((id.as_str(), s.design.entries[0].state), ("pay-bar", DesignState::Proposed));
    assert_eq!(s.design.frames[0].entry.as_deref(), Some("pay-bar"));
    assert_eq!(refused(&mut s, &designer(1), from), "Pay is in the book already, as Pay bar");

    draw_it(&mut s, &designer(1), frame(&p, "pay", &[("usual", "Usual", "two")]));
    let save =
        |s: &State| FactoryAction::DesignEntrySave { entry: s.design.entries[0].clone(), note: "Pay moved".into() };
    let stale = save(&s);
    act(&mut s, &designer(1), stale.clone()).unwrap();
    let digests = |s: &State| s.design.entries[0].versions.iter().map(|v| v.digest.clone()).collect::<Vec<_>>();
    assert_eq!(digests(&s), [digest("one"), digest("two")]);
    let late = act(&mut s, &designer(1), stale).unwrap_err();
    assert_eq!(
        (late.kind, late.message.as_str()),
        (ErrorKind::OutOfSync, "Pay bar has changed since you read it. Nothing changed.")
    );
    // Saving the same drawing makes no version.
    let same = save(&s);
    act(&mut s, &designer(1), same).unwrap();
    assert_eq!(digests(&s).len(), 2);

    // The person puts it in use; from then on the book needs its frame and nobody changes it on the side.
    let mut used = s.design.entries[0].clone();
    used.state = DesignState::InUse;
    let save = FactoryAction::DesignEntrySave { entry: used, note: String::new() };
    assert_eq!(refused(&mut s, &designer(1), save.clone()), "Only the person puts a design in use. Propose it.");
    act(&mut s, &Actor::Person, save.clone()).unwrap();
    assert_eq!(refused(&mut s, &designer(1), save), "Pay bar is in use. Propose another one beside it.");
    let remove = FactoryAction::DesignFrameRemove { frame: f, state: None };
    assert_eq!(refused(&mut s, &designer(1), remove), "Pay bar in the design book is drawn by this frame");
}

#[test]
fn what_the_capture_keeps_nobody_else_saves() {
    let mut s = state();
    read(&mut s, vec![token("Teal", "teal")]);
    s.design.entries[0].captured = true;
    let entry = DesignEntry { captured: false, value: Some("red".into()), ..s.design.entries[0].clone() };
    let save = FactoryAction::DesignEntrySave { entry, note: String::new() };
    assert_eq!(refused(&mut s, &Actor::Person, save), "The capture keeps Teal. Change it in the product.");
}

// ---------------------------------------------------------------------------------------------
// The book's files

fn files(book: DesignBook) -> Read {
    Read { book, digests: BTreeMap::new() }
}

#[test]
fn the_files_win_and_what_only_this_computer_knows_stays() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let f = draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "a"), ("empty", "Empty", "b")]));
    read(&mut s, vec![token("Teal", "teal")]);
    let say = FactoryAction::DesignComment {
        page: WHOLE_BOOK.into(),
        frame: None,
        frame_state: None,
        x: 0.0,
        y: 0.0,
        text: "Warmer".into(),
    };
    act(&mut s, &Actor::Person, say).unwrap();
    act(&mut s, &Actor::Person, FactoryAction::DesignAdd { paths: vec!["design/booking.html".into()] }).unwrap();
    let task = made_task(&mut s, &p);

    // As the files are read: nothing in them of the other things.
    let mut book = s.design.clone();
    (book.present, book.history) = (Vec::new(), Vec::new());
    book.entries.retain(|e| e.name == "Teal");
    book.entries[0].versions.clear();
    book.frames[0].holder = None;
    let same = book.clone();
    let before = s.clone();
    assert!(take_files(&mut Change::new(&mut s, &Actor::Host, NOW), files(same)).is_empty());
    assert_eq!(s, before, "its own files change nothing");

    book.frames[0].states[0].digest = Some(digest("by hand"));
    book.frames[0].states.pop();
    book.entries[0].value = Some("darkcyan".into());
    let redrawn = take_files(&mut Change::new(&mut s, &Actor::Host, NOW), files(book));
    let was = |state: &str, drawn: &str| Redrawn { spot: format!("{f}/{state}"), before: digest(drawn) };
    assert_eq!(redrawn, [was("usual", "a"), was("empty", "b")]);
    assert_eq!(s.design.frames[0].holder.as_deref(), Some("Designer"));
    assert_eq!((s.design.comments.len(), unread(&s).len()), (1, 1));
    assert_eq!(s.design.entries.iter().find(|e| e.name == "Teal").unwrap().versions.len(), 2);
    assert_eq!(own_task(&s, on_page(&s, &p)), Some(task));
    assert_eq!(last_line(&s), "Tips changed on disk");
}

#[test]
fn what_only_the_record_had_is_kept_beside_the_files() {
    let mut s = state();
    let (tips, menu) = (page(&mut s, "Tips"), page(&mut s, "Menu"));
    let mine = draw_it(&mut s, &designer(1), frame(&tips, "bar", &[("usual", "Usual", "mine")]));
    draw_it(&mut s, &designer(1), frame(&menu, "list", &[("usual", "Usual", "menu")]));
    let comment = FactoryAction::DesignComment {
        page: tips.clone(),
        frame: Some(mine),
        frame_state: Some("usual".into()),
        x: 0.0,
        y: 0.0,
        text: "Bigger".into(),
    };
    act(&mut s, &Actor::Person, comment).unwrap();
    made_task(&mut s, &menu);

    let mut book = DesignBook::default();
    book.pages.push(DesignPage { id: tips.clone(), title: "Tips".into(), ..DesignPage::default() });
    book.frames.push(frame(&tips, "bar", &[("usual", "Usual", "theirs")]));
    let made = join_files(&mut Change::new(&mut s, &Actor::Host, NOW), files(book));
    assert_eq!(made, ["tips-mine", "menu"]);
    let titles: Vec<&str> = s.design.pages.iter().map(|p| p.title.as_str()).collect();
    assert_eq!(titles, ["Tips", "Tips (from this computer)", "Menu (from this computer)"]);
    assert!(s.design.pages.iter().all(|p| p.copy_of.is_none()));
    let drawn = |s: &State, id: &str| s.design.frames.iter().find(|f| f.id == id).unwrap().states[0].digest.clone();
    assert_eq!(drawn(&s, "tips/bar"), Some(digest("theirs")));
    assert_eq!(drawn(&s, "tips-mine/bar"), Some(digest("mine")));
    let c = &s.design.comments[0];
    assert_eq!((c.page.as_str(), c.frame.as_deref()), ("tips-mine", Some("tips-mine/bar")));
    assert!(own_task(&s, on_page(&s, "menu")).is_some());

    // When the files have all of it, nothing is made twice.
    let same = files(s.design.clone());
    assert!(join_files(&mut Change::new(&mut s, &Actor::Host, NOW), same).is_empty());
}

// ---------------------------------------------------------------------------------------------
// The project's own files

fn token(name: &str, value: &str) -> GatheredEntry {
    GatheredEntry {
        kind: DesignKind::Colour,
        name: name.into(),
        value: Some(value.into()),
        drawing: None,
        width: None,
        height: None,
        path: "src/tokens.css".into(),
        entry: None,
    }
}

fn screen(name: &str, drawn: &str) -> GatheredEntry {
    GatheredEntry {
        kind: DesignKind::Screen,
        value: None,
        drawing: Some(GatheredDrawing { digest: digest(drawn), bytes: drawn.len() as u32 }),
        path: "home.html".into(),
        ..token(name, "")
    }
}

fn read(s: &mut State, entries: Vec<GatheredEntry>) {
    take_in(&mut Change::new(s, &Actor::Host, NOW), Gathered { entries, skipped: Vec::new() }).unwrap();
}

#[test]
fn reading_the_same_files_again_changes_nothing() {
    let mut s = state();
    read(&mut s, vec![token("Teal 700", "teal"), screen("Home", "<p>")]);
    assert_eq!((s.design.entries.len(), s.design.frames.len(), s.design.pages.len()), (2, 1, 1));
    let p = &s.design.pages[0];
    assert_eq!((p.id.as_str(), p.title.as_str(), p.own_styles), (FIRST_PAGE, "Found in the project", true));
    let before = s.clone();
    read(&mut s, vec![token("Teal 700", "teal"), screen("Home", "<p>")]);
    assert_eq!(s, before);
    read(&mut s, vec![token("Teal 700", "darkcyan"), screen("Home", "<p>new")]);
    let teal = &s.design.entries[0];
    assert_eq!((teal.versions.len(), teal.value.as_deref()), (2, Some("darkcyan")));
    let shown = &s.design.frames[0];
    assert_eq!(shown.states[0].digest, Some(digest("<p>new")));
    assert_eq!(versions(&s, &format!("{}/usual", shown.id))[0].digest, digest("<p>"));
}

#[test]
fn added_files_wait_until_the_host_has_read_them() {
    let mut s = state();
    let paths = vec!["design/booking-form.html".into(), "design/booking-form.html".into(), "design/gone.html".into()];
    act(&mut s, &Actor::Person, FactoryAction::DesignAdd { paths }).unwrap();
    let waiting = unread(&s);
    assert_eq!(waiting.len(), 2);
    assert_eq!(s.design.entries[0].name, "Booking form");
    read(&mut s, vec![GatheredEntry { entry: Some(waiting[0].0.clone()), ..screen("Booking form", "<p>") }]);
    assert_eq!(unread(&s), waiting[1..]);
    assert!(s.design.entries[0].frame.is_some());
    not_read(&mut Change::new(&mut s, &Actor::Host, NOW), &waiting[1].0, "design/gone.html is not there".into());
    assert!(unread(&s).is_empty());
    assert_eq!((s.design.entries.len(), last_line(&s)), (1, "design/gone.html is not there"));
    let docx = FactoryAction::DesignAdd { paths: vec!["notes.docx".into()] };
    assert_eq!(refused(&mut s, &Actor::Person, docx), "notes.docx is not a design file that can be read");
}

#[test]
fn names_come_from_files() {
    assert_eq!(name_of("src/PayFooter.tsx"), "Pay footer");
    assert_eq!(name_of("a/booking_form-v2.png"), "Booking form v2");
}

#[test]
fn a_copy_of_the_state_has_no_drawing_in_it() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let html = "<section class=\"bar\">Tips</section>";
    draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", html)]));
    draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "<section>Other</section>")]));
    let text = serde_json::to_string(&s.clone()).unwrap();
    assert!(!text.contains("<section") && text.contains(&digest(html)), "only its name");
}

#[test]
fn the_history_is_cut_at_its_oldest_end() {
    let mut s = state();
    let mut change = Change::new(&mut s, &Actor::Host, NOW);
    (0..MOST_HISTORY + 3).for_each(|n| note(&mut change, format!("{n}")));
    let history = &s.design.history;
    assert_eq!((history.len(), history[0].text.as_str(), last_line(&s)), (MOST_HISTORY, "3", "502"));
}

#[test]
fn a_task_that_only_shares_a_title_is_not_taken_over() {
    let mut s = state();
    s.tasks.insert(52, TaskRecord::new(52, "Tips", NOW));
    let p = page(&mut s, "Tips");
    draw_it(&mut s, &designer(1), frame(&p, "bar", &[("usual", "Usual", "a")]));
    assert!(refused(&mut s, &Actor::Person, make(&p, false)).starts_with("#52 is already called “Tips”."));
}

// ---------------------------------------------------------------------------------------------
// States without a drawing, and one line for one thing

#[test]
fn a_state_without_a_drawing_does_not_vanish() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let empty = |mut f: DesignFrame, at: usize| {
        (f.states[at].digest, f.states[at].bytes) = (None, 0);
        f
    };
    // A new frame of which one file could not be read.
    let f = frame(&p, "bar", &[("usual", "Usual", "a"), ("long", "Long", "b")]);
    draw_it(&mut s, &designer(1), empty(f, 1));
    let long = |s: &State| s.design.frames[0].states.iter().find(|t| t.id == "long").cloned().unwrap();
    assert_eq!((long(&s).digest, long(&s).problem.as_deref()), (None, Some("It has no drawing yet.")));

    // Why it is empty is known on record; the host only says that it is.
    s.design.frames[0].states[1].problem = Some("600 KB. At most 512 KB fit.".into());
    let before = long(&s);
    let f = frame(&p, "bar", &[("usual", "Usual", "c"), ("long", "Other", "b"), ("late", "Late", "d")]);
    draw_it(&mut s, &designer(1), empty(f, 1));
    assert_eq!(long(&s), before);
    let ids: Vec<&str> = s.design.frames[0].states.iter().map(|s| s.id.as_str()).collect();
    assert_eq!(ids, ["usual", "long", "late"]);
    // One that has a drawing on record keeps it.
    let f = frame(&p, "bar", &[("usual", "Usual", "x"), ("late", "Late", "e")]);
    draw_it(&mut s, &designer(1), empty(f, 0));
    assert_eq!(s.design.frames[0].states[0].digest, Some(digest("c")));
    // Drawn again it is an ordinary one.
    draw_it(&mut s, &designer(1), frame(&p, "bar", &[("long", "Long", "f")]));
    assert_eq!((long(&s).digest, long(&s).problem), (Some(digest("f")), None));
}

#[test]
fn two_halves_of_a_conflict_are_not_said_to_have_changed_as_well() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let other = page(&mut s, "Menu");
    let lines = s.design.history.len();
    let mut book = s.design.clone();
    let half = DesignPage { id: "tips-mine".into(), copy_of: Some(p.clone()), ..on_page(&s, &p).clone() };
    book.pages.push(half);
    book.pages.push(DesignPage { id: "floor".into(), title: "Floor".into(), ..DesignPage::default() });
    take_files(&mut Change::new(&mut s, &Actor::Host, NOW), files(book.clone()));
    let said: Vec<&str> = s.design.history[lines..].iter().map(|l| l.text.as_str()).collect();
    assert_eq!(said, ["Floor changed on disk"]);
    // Later each half is a page as any other.
    let lines = s.design.history.len();
    book.pages.retain(|q| q.id != other);
    book.pages.push(DesignPage { id: "late".into(), title: "Late".into(), ..DesignPage::default() });
    take_files(&mut Change::new(&mut s, &Actor::Host, NOW), files(book));
    assert_eq!(s.design.history[lines..].iter().map(|l| l.text.as_str()).collect::<Vec<_>>(), ["Late changed on disk"]);
}

// ---------------------------------------------------------------------------------------------
// How Built is filled

#[test]
fn how_built_is_filled_is_said_once_and_needs_its_command() {
    let mut s = state();
    s.design.built_by = DesignBuiltBy::Pictures;
    let set = |by, capture: Option<&str>| FactoryAction::DesignBuiltBySet { by, capture: capture.map(Into::into) };
    for wrong in [None, Some("  "), Some("make a\nmake b")] {
        refused(&mut s, &Actor::Person, set(DesignBuiltBy::Command, wrong));
    }
    act(&mut s, &Actor::Person, set(DesignBuiltBy::Command, Some(" make screens "))).unwrap();
    assert_eq!(s.design.capture.as_deref(), Some("make screens"));
    assert_eq!(last_line(&s), "You said that Built is filled by `make screens`");
    let lines = s.design.history.len();
    act(&mut s, &Actor::Person, set(DesignBuiltBy::Command, Some("make screens"))).unwrap();
    assert_eq!(s.design.history.len(), lines);
    act(&mut s, &Actor::Person, set(DesignBuiltBy::Browser, Some("make screens"))).unwrap();
    assert_eq!((s.design.built_by, s.design.capture.clone()), (DesignBuiltBy::Browser, None));
}

#[test]
fn only_the_person_accepts_a_sample_and_no_line_says_which() {
    let mut s = state();
    let words = ["Initrode".to_owned(), "initrode".to_owned(), " ".to_owned()];
    for actor in [lead(), designer(1), Actor::Host] {
        assert!(accept_samples(&mut Change::new(&mut s, &Actor::Host, NOW), &actor, &words).is_err());
    }
    assert!(s.design.samples.is_empty());
    accept_samples(&mut Change::new(&mut s, &Actor::Host, NOW), &Actor::Person, &words).unwrap();
    assert_eq!(s.design.samples, ["Initrode"]);
    assert!(!last_line(&s).to_lowercase().contains("initrode"));
    let lines = s.design.history.len();
    accept_samples(&mut Change::new(&mut s, &Actor::Host, NOW), &Actor::Person, &words).unwrap();
    assert_eq!((s.design.samples.len(), s.design.history.len()), (1, lines));
    // A client that asks for it has no value to give.
    let said =
        refused(&mut s, &Actor::Person, FactoryAction::DesignSampleAdd { spot: "orders/list/usual".into(), line: 3 });
    assert_eq!(said, "What was left out there is not known any more. Capture again first.");
}

#[test]
fn a_picture_waits_for_its_candidate_and_is_dropped_with_it() {
    let mut s = state();
    s.design.built_by = DesignBuiltBy::Pictures;
    let p = page(&mut s, "Bag");
    draw_it(&mut s, &designer(1), frame(&p, "bag", &[("usual", "Usual", "a")]));
    let task = made_task(&mut s, &p);
    s.tasks.get_mut(&task).unwrap().card.candidate = Some("A".into());
    let picture = |candidate: &str, proof: &str| DesignPicture {
        screen: "inventory/bag".into(),
        state: "usual".into(),
        title: "Bag".into(),
        proof: proof.into(),
        task,
        candidate: candidate.into(),
    };
    let keep = |s: &mut State, p: DesignPicture| {
        let mut change = Change::new(s, &Actor::Host, NOW);
        let kept = |mime: &str| crate::change::KeptProof { mime: mime.into(), bytes: 1.0, at_ms: NOW };
        change.proof = [("one", "image/png"), ("two", "text/plain"), ("film", "video/webm")]
            .map(|(id, mime)| (id.to_owned(), kept(mime)))
            .into_iter()
            .collect::<HashMap<_, _>>()
            .into();
        keep_picture(&mut change, p)
    };
    keep(&mut s, picture("A", "one")).unwrap();
    keep(&mut s, picture("A", "two")).unwrap();
    assert_eq!(s.design_local.pictures, [picture("A", "two")], "the newest of a state counts");
    for wrong in [picture("B", "one"), picture("A", "nobody"), picture("A", "film")] {
        keep(&mut s, wrong).unwrap_err();
    }
    assert_eq!(settled_pictures(&s), (vec![], vec![]), "nothing has landed");

    let mut landed = s.clone();
    let landing = |candidate: &str| Landing { candidate: candidate.into(), ..crate::engine::tests::landing("c1", NOW) };
    landed.tasks.get_mut(&task).unwrap().landing = Some(landing("A"));
    assert_eq!(settled_pictures(&landed), (vec![picture("A", "two")], vec![]));
    landed.tasks.get_mut(&task).unwrap().landing = Some(landing("B"));
    assert_eq!(settled_pictures(&landed), (vec![], vec![picture("A", "two")]), "another one landed");

    set_aside(&mut s, task);
    let (_, gone) = settled_pictures(&s);
    assert_eq!(gone, [picture("A", "two")]);
    forget_pictures(&mut s, &gone);
    assert!(s.design_local.pictures.is_empty());
    s.design.built_by = DesignBuiltBy::Browser;
    keep(&mut s, picture("A", "one")).unwrap_err();
}

#[test]
fn a_page_names_the_screens_it_waits_for() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    let list = DesignFrame { becomes: Some("orders/list".into()), ..frame(&p, "bar", &[("usual", "Usual", "a")]) };
    draw_it(&mut s, &designer(1), list);
    draw_it(&mut s, &designer(1), frame(&p, "new", &[("usual", "Usual", "b")]));
    let task = made_task(&mut s, &p);
    assert!(awaited(&s).is_empty());
    at(&mut s, task, TaskState::Done);
    assert_eq!(awaited(&s), [(p.clone(), vec!["orders/list".to_owned(), format!("{p}/new")])]);
}

// ---------------------------------------------------------------------------------------------
// A removed frame comes back

fn put_back(page: &str, name: &str) -> FactoryAction {
    FactoryAction::DesignPutBack { page: page.into(), frame: format!("{page}/{name}") }
}

/// Three frames beside each other, the middle one with a comment and a field nobody here knows.
fn three_frames(s: &mut State) -> String {
    let p = page(s, "Tips by card");
    for (i, name) in ["one", "two", "three"].into_iter().enumerate() {
        let f = DesignFrame {
            x: i as f64 * 500.0,
            ..frame(&p, name, &[("usual", "Usual", name), ("empty", "Empty", "-")])
        };
        draw_it(s, &designer(1), f);
    }
    let say = FactoryAction::DesignComment {
        page: p.clone(),
        frame: Some(format!("{p}/two")),
        frame_state: Some("empty".into()),
        x: 0.5,
        y: 0.5,
        text: "Too narrow".into(),
    };
    act(s, &Actor::Person, say).unwrap();
    let later = BTreeMap::from([("later".to_owned(), serde_json::json!(1))]);
    s.design.unknown.insert(format!("next/{p}/page.json#frames/two/states/usual"), later.clone());
    s.design.unknown.insert(format!("next/{p}/page.json#frames/two-more"), later);
    leave(s, "Designer");
    p
}

#[test]
fn a_removed_frame_comes_back_as_it_was() {
    let mut s = state();
    let p = three_frames(&mut s);
    let before = s.clone();
    let remove = FactoryAction::DesignFrameRemove { frame: format!("{p}/two"), state: None };
    act(&mut s, &Actor::Person, remove).unwrap();
    // What the files no longer say is forgotten with the next look at them.
    s.design.unknown.remove(&format!("next/{p}/page.json#frames/two/states/usual"));
    let digests = kept(&s);
    assert!(
        before.design.frames.iter().flat_map(|f| &f.states).all(|st| digests.contains(st.digest.as_ref().unwrap()))
    );
    let first = format!("next/{p}/from/two.usual.html");
    assert_eq!(without_firsts(&s).len(), 1);
    note_firsts(&mut s, &format!("{p}/two"), BTreeMap::from([(first.clone(), digest("first"))]));
    assert!(without_firsts(&s).is_empty() && kept(&s).contains(&digest("first")));

    act(&mut s, &Actor::Person, put_back(&p, "two")).unwrap();
    assert_eq!(last_line(&s), "You put Two back");
    assert_eq!(DesignBook { history: before.design.history.clone(), ..s.design.clone() }, before.design);
    assert_eq!(s.design_local.versions, before.design_local.versions);
    assert_eq!(s.design_local.firsts, BTreeMap::from([(first, digest("first"))]), "the host writes it");
    assert!(refused(&mut s, &Actor::Person, put_back(&p, "two")).contains("has its place on the page now"));
}

#[test]
fn a_frame_whose_place_is_taken_is_not_put_back() {
    let mut s = state();
    let p = three_frames(&mut s);
    let two = format!("{p}/two");
    act(&mut s, &designer(1), FactoryAction::DesignFrameRemove { frame: two.clone(), state: None }).unwrap();
    let to =
        |x: f64| FactoryAction::DesignFramesMove { moves: vec![DesignMove { frame: format!("{p}/one"), x, y: 0.0 }] };
    act(&mut s, &Actor::Person, to(400.0)).unwrap();
    assert_eq!(refused(&mut s, &Actor::Person, put_back(&p, "two")), "One stands where Two was. Move it first.");
    act(&mut s, &Actor::Person, to(0.0)).unwrap();

    // Who may not remove one may not put one back.
    let may = |by: &Actor, action: &FactoryAction| crate::policy::check(&s, by, action).map_err(|e| e.message);
    let remove = FactoryAction::DesignFrameRemove { frame: format!("{p}/one"), state: None };
    for role in [Role::Tester, Role::Builder, Role::Reviewer] {
        let by = Actor::Member { name: format!("{role:?}"), role };
        assert!(may(&by, &put_back(&p, "two")).is_err());
        assert_eq!(may(&by, &put_back(&p, "two")), may(&by, &remove));
    }
    for by in [Actor::Person, lead(), designer(1)] {
        assert_eq!(may(&by, &put_back(&p, "two")), Ok(()));
    }
    let mut again = s.clone();
    act(&mut again, &designer(1), put_back(&p, "two")).unwrap();

    draw_it(&mut s, &designer(1), DesignFrame { x: 500.0, ..frame(&p, "two", &[("usual", "Usual", "new")]) });
    assert!(refused(&mut s, &Actor::Person, put_back(&p, "two")).contains("has its place on the page now"));
    assert!(refused(&mut s, &Actor::Person, put_back(&p, "never")).contains("not kept any more"));
}

mod stories;

// ---------------------------------------------------------------------------------------------
// The design a message is about

/// `by` writes something at `at_ms`.
fn says(s: &mut State, by: &str, task: Option<u32>, at_ms: f64) {
    let actor = Actor::Member { name: by.into(), role: s.member(by).unwrap().role };
    let post = FactoryAction::Post { task, text: "Have a look.".into(), reply_to: None, proof: Vec::new(), pin: None };
    crate::engine::apply(&mut Change::new(s, &actor, at_ms), post).unwrap();
}

/// Ends the turn of `by` that began at `began_ms` and answers the cards it touched.
fn ends(s: &mut State, by: &str, began_ms: f64) -> Vec<u32> {
    let mut change = Change::new(s, &Actor::Host, NOW + 60_000.0);
    turn_over(&mut change, by, began_ms);
    assert!(change.effects.is_empty(), "nobody is asked or woken for it");
    change.tasks.into_iter().collect()
}

fn spots(s: &State) -> Vec<Option<&str>> {
    s.messages.iter().map(|m| m.design.as_ref().map(|d| d.spot.as_str())).collect()
}

#[test]
fn the_last_message_of_a_turn_that_drew_keeps_the_place() {
    let mut s = state();
    let p = page(&mut s, "Tip at checkout");
    s.tasks.insert(7, TaskRecord::new(7, "Tip at checkout", NOW));
    says(&mut s, "Designer", None, NOW - 9_000.0);
    says(&mut s, "Designer", None, NOW - 1_000.0);
    draw_it(&mut s, &designer(1), frame(&p, "thanks", &[("usual", "Usual", "a")]));
    let bar = |drawn| frame(&p, "bar", &[("usual", "Usual", "b"), ("declined", "Declined", drawn)]);
    draw_it(&mut s, &designer(1), bar("c"));
    draw_it(&mut s, &designer(1), bar("d"));
    says(&mut s, "Designer", Some(7), NOW + 1_000.0);
    says(&mut s, "Lead", None, NOW + 2_000.0);
    assert_eq!(ends(&mut s, "Designer", NOW - 2_000.0), [7]);
    assert_eq!(spots(&s), [None, None, Some("tip-at-checkout/bar/declined"), None]);
    assert_eq!(s.messages[2].design.as_ref().unwrap().shelf, DesignShelf::Next);

    // Said before it drew, and nothing after.
    says(&mut s, "Designer", None, NOW - 1_000.0);
    draw_it(&mut s, &designer(1), bar("e"));
    ends(&mut s, "Designer", NOW - 2_000.0);
    assert_eq!(spots(&s)[4], Some("tip-at-checkout/bar/declined"));
}

#[test]
fn a_turn_that_offered_keeps_the_place_of_the_options() {
    let mut s = state();
    let p = page(&mut s, "Staff view");
    for (letter, name) in [("A", "times"), ("B", "tables")] {
        let f = DesignFrame { option: Some(letter.into()), ..frame(&p, name, &[("usual", "Usual", name)]) };
        draw_it(&mut s, &designer(1), f);
    }
    let options = vec![option("A", "By time"), option("B", "By table")];
    let offer = FactoryAction::DesignOffer { page: p, question: "How should staff see it?".into(), options };
    act(&mut s, &lead(), offer).unwrap();
    says(&mut s, "Lead", None, NOW);
    ends(&mut s, "Lead", NOW);
    assert_eq!(spots(&s), [Some("staff-view/times/usual")]);
}

#[test]
fn a_turn_that_compared_keeps_the_state_that_differs() {
    let mut s = state();
    let p = page(&mut s, "Staff view");
    draw_it(&mut s, &designer(1), frame(&p, "list", &[("usual", "Usual", "a"), ("empty", "Empty", "b")]));
    let task = made_task(&mut s, &p);
    s.tasks.get_mut(&task).unwrap().card.candidate = Some("A".into());
    let differs = DesignDifference { kind: DifferenceKind::Text, at: "h1".into(), was: None, now: None };
    let held = |state: &str, differences| DesignBuiltFrame {
        frame: format!("{p}/list"),
        state: state.into(),
        document: None,
        differences,
    };
    let compare = |frames| FactoryAction::DesignCompare {
        page: p.clone(),
        picture: None,
        checked: None,
        differences: vec![],
        frames,
    };
    let tester = Actor::Member { name: "Tester-1".into(), role: Role::Tester };
    for (frames, spot) in [
        (vec![held("usual", vec![]), held("empty", vec![differs])], "staff-view/list/empty"),
        (vec![], "staff-view/list/usual"),
    ] {
        run(&mut s, &tester, true, compare(frames)).unwrap();
        says(&mut s, "Tester-1", Some(task), NOW);
        ends(&mut s, "Tester-1", NOW);
        assert_eq!(spots(&s).last(), Some(&Some(spot)));
    }
}

#[test]
fn a_turn_without_a_design_gives_no_place_and_takes_none_from_another() {
    let mut s = state();
    let p = page(&mut s, "Staff view");
    // It drew and said nothing.
    draw_it(&mut s, &designer(1), frame(&p, "list", &[("usual", "Usual", "a")]));
    ends(&mut s, "Designer", NOW);
    // It read, or commented, and said so.
    let note = FactoryAction::DesignComment {
        page: p.clone(),
        frame: Some(format!("{p}/list")),
        frame_state: None,
        x: 0.5,
        y: 0.5,
        text: "Larger times?".into(),
    };
    act(&mut s, &designer(1), note).unwrap();
    says(&mut s, "Designer", None, NOW);
    ends(&mut s, "Designer", NOW);
    // Two at once keep theirs apart, and what the person draws is nobody's turn.
    draw_it(&mut s, &designer(2), frame(&p, "bar", &[("usual", "Usual", "b")]));
    draw_it(&mut s, &Actor::Person, frame(&p, "own", &[("usual", "Usual", "c")]));
    says(&mut s, "Designer", None, NOW);
    says(&mut s, "Designer-2", None, NOW);
    ends(&mut s, "Designer", NOW);
    ends(&mut s, "Designer-2", NOW);
    assert_eq!(spots(&s), [None, None, Some("staff-view/bar/usual")]);
    assert!(s.turn_designs.is_empty());

    // What it took away again is not shown.
    draw_it(&mut s, &designer(1), frame(&p, "gone", &[("usual", "Usual", "d")]));
    let remove = FactoryAction::DesignFrameRemove { frame: format!("{p}/gone"), state: None };
    act(&mut s, &designer(1), remove).unwrap();
    says(&mut s, "Designer", None, NOW);
    ends(&mut s, "Designer", NOW);
    assert_eq!(spots(&s).last(), Some(&None));
}

/// Who is where on the canvas, as `Designer reads tips: tips/bar/usual`.
fn places(s: &State) -> Vec<String> {
    let place = |p: &DesignPresence| {
        let does = if p.doing == DesignDoing::Reads { "reads" } else { "draws" };
        let spot: Vec<&str> = p.frame.as_deref().into_iter().chain(p.state.as_deref()).collect();
        format!("{} {does} {}: {}", p.member, p.page, spot.join("/"))
    };
    s.design.present.iter().map(place).collect()
}

fn read_at(s: &mut State, member: &str, place: &str) {
    reads(&mut Change::new(s, &Actor::Host, NOW), member, place);
}

#[test]
fn a_member_is_shown_where_it_reads_and_where_it_draws() {
    let mut s = state();
    built(&mut s, "orders", "list", &[("usual", "Usual", "as built"), ("empty", "Empty", "nothing")]);
    let p = page(&mut s, "Tips");
    draw_it(&mut s, &designer(2), frame(&p, "bar", &[("usual", "Usual", "a"), ("narrow", "Narrow", "b")]));
    draw_it(&mut s, &designer(2), frame(&p, "bar", &[("usual", "Usual", "a"), ("narrow", "Narrow", "c")]));
    let draws = "Designer-2 draws tips: tips/bar/narrow";
    assert_eq!(places(&s), [draws]);

    for (place, there) in [
        ("orders", "Designer reads orders: "),
        ("orders/list", "Designer reads orders: orders/list"),
        (" orders/list/empty ", "Designer reads orders: orders/list/empty"),
    ] {
        read_at(&mut s, "Designer", place);
        assert_eq!(places(&s), [draws, there], "{place}");
    }
    let here = &s.design.present[1];
    assert_eq!((here.x, here.y), (0.5, 0.5), "in the frame, wherever that stands");

    // What is not there, or not on the team, is not shown. The same place again is no change.
    let before = s.clone();
    for place in ["gone", "orders/gone", "orders/list/gone", "a/b/c/d", ""] {
        read_at(&mut s, "Designer", place);
    }
    read_at(&mut s, "Nobody", "orders");
    read_at(&mut s, "Designer", "orders/list/empty");
    assert_eq!(s, before);

    // Reading takes nothing from who draws there, and who draws may read elsewhere.
    read_at(&mut s, "Designer", "tips/bar/narrow");
    read_at(&mut s, "Designer-2", "orders");
    let frame = s.design.frames.iter().find(|f| f.id == "tips/bar").unwrap();
    assert_eq!(frame.holder.as_deref(), Some("Designer-2"));
    assert_eq!(places(&s), ["Designer-2 reads orders: ", "Designer reads tips: tips/bar/narrow"]);

    // A state that goes takes its name along, and a frame both.
    let remove = |state: Option<&str>| FactoryAction::DesignFrameRemove {
        frame: "tips/bar".into(),
        state: state.map(Into::into),
    };
    act(&mut s, &designer(2), remove(Some("narrow"))).unwrap();
    assert_eq!(places(&s)[1], "Designer reads tips: tips/bar");
    act(&mut s, &designer(2), remove(None)).unwrap();
    assert_eq!(places(&s)[1], "Designer reads tips: ");
}

#[test]
fn a_member_that_read_is_gone_from_the_canvas_with_its_turn_and_gives_no_place() {
    let mut s = state();
    let p = page(&mut s, "Tips");
    draw_it(&mut s, &Actor::Person, frame(&p, "bar", &[("usual", "Usual", "a")]));
    read_at(&mut s, "Designer", "tips/bar/usual");
    read_at(&mut s, "Designer-2", "tips/bar");
    assert!(s.turn_designs.is_empty());
    says(&mut s, "Designer", None, NOW);
    ends(&mut s, "Designer", NOW);
    assert_eq!(spots(&s), [None]);
    assert_eq!(places(&s), ["Designer-2 reads tips: tips/bar"]);
    leave(&mut s, "Designer-2");
    assert!(s.design.present.is_empty());
}

#[test]
fn a_place_from_before_reads_as_it_was() {
    let old = serde_json::json!({ "member": "Designer", "page": "tips", "frame": "tips/bar", "x": 0.5, "y": 0.25 });
    let read: DesignPresence = serde_json::from_value(old).unwrap();
    assert_eq!((read.frame.as_deref(), read.state, read.doing), (Some("tips/bar"), None, DesignDoing::Draws));
    assert_eq!((read.x, read.y), (0.5, 0.25));
}

#[test]
fn a_message_from_before_has_no_design() {
    let new = crate::limits::fixture::message("m1", Some(7), "Designer", "Drew Tip at checkout", NOW);
    let mut old = serde_json::to_value(&new).unwrap();
    old.as_object_mut().unwrap().remove("design").unwrap();
    assert_eq!(serde_json::from_value::<Message>(old).unwrap(), new);
}
