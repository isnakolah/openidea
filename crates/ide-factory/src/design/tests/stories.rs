use super::*;
use crate::state::DesignLocal;

const STORY: &str = "As a guest, I want to tip when I pay, so that the staff gets it.";

/// A page of the group with this many frames.
fn design(s: &mut State, group: Option<&str>, title: &str, frames: usize) -> String {
    let add = FactoryAction::DesignPageAdd { title: title.into(), group: group.map(Into::into) };
    let p = act(s, &Actor::Person, add).unwrap().unwrap();
    for n in 0..frames {
        draw_it(s, &designer(1), frame(&p, &format!("f{n}"), &[("usual", "Usual", &format!("{p}{n}"))]));
    }
    p
}

fn row(title: &str) -> DesignRow {
    DesignRow { id: String::new(), title: title.into() }
}

/// "Pay and tip", with a story and two drawn designs.
fn pay(s: &mut State) -> [String; 2] {
    let pay = DesignGroup { title: "Pay and tip".into(), ..DesignGroup::default() };
    let groups = s.design.groups.iter().cloned().chain([pay]).collect();
    act(s, &Actor::Person, FactoryAction::DesignGroups { groups }).unwrap();
    let story = FactoryAction::DesignStory { group: "pay-and-tip".into(), story: STORY.into() };
    act(s, &Actor::Person, story).unwrap();
    [design(s, Some("pay-and-tip"), "Tip at checkout", 1), design(s, Some("pay-and-tip"), "Split the bill", 2)]
}

fn feature() -> DesignApprove {
    DesignApprove { groups: vec!["pay-and-tip".into()], ..DesignApprove::default() }
}

fn approve(s: &mut State, id: &str, approve: DesignApprove) -> DesignApproved {
    let action = FactoryAction::DesignApprove { id: id.into(), approve: approve.clone() };
    act(s, &Actor::Person, action).unwrap();
    approved(s, id, &approve).unwrap()
}

fn numbers(made: &DesignApproved) -> Vec<u32> {
    made.stories.iter().map(|s| s.number.unwrap()).collect()
}

fn as_shown(s: &State, page: &str) -> DesignPage {
    shown(s).pages.into_iter().find(|p| p.id == page).unwrap()
}

#[test]
fn a_feature_becomes_one_story_with_a_line_for_each_design() {
    let mut s = state();
    let [tip, split] = pay(&mut s);
    let made = approve(&mut s, "one", feature());
    let [story] = made.stories.as_slice() else { panic!("{made:?}") };
    let id = story.number.unwrap();
    assert_eq!((story.approval.as_str(), story.title.as_str(), made.kept), ("one", "Pay and tip", false));
    assert_eq!((story.designs.clone(), made.left_out.len()), (vec![tip.clone(), split.clone()], 0));
    let task = &s.tasks[&id];
    assert_eq!((task.goal.as_str(), task.card.size), (STORY, TaskSize::Medium));
    assert_eq!(texts(&s, id), ["“Tip at checkout” looks as drawn", "“Split the bill” looks as drawn"]);
    assert!(task.checks_locked && task.parts.is_empty());

    let page = as_shown(&s, &split);
    assert_eq!((page.standing, page.task.unwrap().number), (Some(DesignStanding::Task), Some(id)));
    let approval = page.approval.unwrap();
    assert_eq!((approval.id.as_str(), approval.story, approval.by.as_deref()), ("one", Some(id), Some("You")));
    assert!(approval.can_take_back && approval.picked_up.is_none() && approval.at_ms == Some(NOW));

    let shows = of_task(&s, id).unwrap();
    assert_eq!(shows.feature.unwrap().title, "Pay and tip");
    let lines: Vec<_> = shows.designs.iter().map(|d| (d.title.as_str(), d.screens, d.check.as_deref())).collect();
    assert_eq!(lines, [("Tip at checkout", 1, Some("c1")), ("Split the bill", 2, Some("c2"))]);
    assert_eq!(shows.designs[0].picture.as_deref(), Some("tip-at-checkout/f0/usual"));
    assert_eq!(on_card(&s, id).unwrap(), CardDesigns { built: 0, total: 2, now: None });
    assert_eq!(kind(&s, &s.tasks[&id]), Some(TaskKind::Story));

    // The board's story keeps the sentence it was made with.
    let story = FactoryAction::DesignStory { group: "pay-and-tip".into(), story: String::new() };
    act(&mut s, &Actor::Person, story).unwrap();
    assert_eq!((s.design.groups[0].story.as_ref(), s.tasks[&id].goal.as_str()), (None, STORY));
    let twice = FactoryAction::DesignApprove { id: "two".into(), approve: feature() };
    assert_eq!(refused(&mut s, &Actor::Person, twice), format!("#{id} builds this design already."));
}

#[test]
fn a_story_says_its_name_when_nobody_wrote_a_sentence() {
    let mut s = state();
    pay(&mut s);
    s.design.groups[0].story = None;
    let made = approve(&mut s, "one", DesignApprove { size: Some(TaskSize::Large), ..feature() });
    let task = &s.tasks[&numbers(&made)[0]];
    assert_eq!((task.goal.as_str(), task.card.size), ("Build “Pay and tip” as drawn.", TaskSize::Large));
}

/// 48 designs in five parts; three of them can't be approved yet.
fn big(s: &mut State) -> DesignApprove {
    let parts = [("Browse", 10), ("Booking", 12), ("Table", 9), ("Kitchen", 9), ("Staff", 8)];
    let group = DesignGroup {
        title: "Restaurant".into(),
        parts: parts.iter().map(|(title, _)| row(title)).collect(),
        ..DesignGroup::default()
    };
    act(s, &Actor::Person, FactoryAction::DesignGroups { groups: vec![group] }).unwrap();
    for (part, count) in parts {
        for n in 0..count {
            // One without a drawing in three of the parts.
            let frames = usize::from(n > 0 || matches!(part, "Browse" | "Booking"));
            let p = design(s, Some("restaurant"), &format!("{part} {n}"), frames);
            let change = DesignPageChange { part: Some(part.to_lowercase()), ..DesignPageChange::default() };
            act(s, &Actor::Person, FactoryAction::DesignPageChange { page: p, change }).unwrap();
        }
    }
    DesignApprove { groups: vec!["restaurant".into()], ..DesignApprove::default() }
}

#[test]
fn a_big_feature_has_a_sub_task_for_each_part() {
    let mut s = state();
    let what = big(&mut s);
    assert_eq!(s.design.pages.len(), 48);
    let made = approve(&mut s, "big", what);
    let why: Vec<_> = made.left_out.iter().map(|l| (l.title.as_str(), l.why)).collect();
    let empty = DesignLeftOutWhy::NoDrawing;
    assert_eq!(why, [("Table 0", empty), ("Kitchen 0", empty), ("Staff 0", empty)]);
    let [id] = numbers(&made)[..] else { panic!("{made:?}") };
    let story = &s.tasks[&id];
    assert_eq!((story.parts.len(), story.checks.len(), made.stories[0].designs.len()), (5, 0, 45));
    let mut before: Option<u32> = None;
    let mut counts = Vec::new();
    for part in &story.parts {
        let task = &s.tasks[part];
        assert_eq!((task.card.part_of, task.card.after.clone()), (Some(id), before.into_iter().collect::<Vec<_>>()));
        assert_eq!(on_card(&s, *part).unwrap().total as usize, task.checks.len());
        assert_eq!(kind(&s, task), None);
        counts.push((task.card.title.as_str(), task.checks.len()));
        before = Some(*part);
    }
    assert_eq!(counts, [("Browse", 10), ("Booking", 12), ("Table", 8), ("Kitchen", 8), ("Staff", 7)]);
    assert_eq!(on_card(&s, id).unwrap().total, 45);
    let first = as_shown(&s, "browse-0");
    assert_eq!((first.task.unwrap().number, first.approval.unwrap().story), (Some(story.parts[0]), Some(id)));

    // All of it is taken back while nobody has begun a part.
    let part = story.parts[2];
    let mut begun = s.clone();
    at(&mut begun, part, TaskState::Building);
    let back = FactoryAction::DesignTakeBack { approval: "big".into() };
    assert_eq!(refused(&mut begun, &Actor::Person, back.clone()), format!("Work has begun on #{id}."));
    let parts = story.parts.clone();
    act(&mut s, &Actor::Person, back).unwrap();
    assert!(parts.iter().chain([&id]).all(|t| s.tasks[t].is_aside()));
}

#[test]
fn designs_without_a_part_come_last_and_few_are_not_divided() {
    let mut s = state();
    let what = big(&mut s);
    for n in [1, 2] {
        s.design.pages.iter_mut().find(|p| p.id == format!("table-{n}")).unwrap().part = None;
    }
    let mut few = s.clone();
    let made = approve(&mut s, "big", what.clone());
    let titles: Vec<&str> = s.tasks[&numbers(&made)[0]].parts.iter().map(|p| s.tasks[p].card.title.as_str()).collect();
    assert_eq!(titles, ["Browse", "Booking", "Table", "Kitchen", "Staff", "Other"]);

    // Twelve of them, in two parts.
    let pages = |part: &str, n: usize| (0..n).map(|i| format!("{part}-{i}")).collect::<Vec<_>>();
    let pages = [pages("browse", 6), pages("booking", 6)].concat();
    let made = approve(&mut few, "few", DesignApprove { pages, ..what });
    assert!(few.tasks[&numbers(&made)[0]].parts.is_empty());
}

#[test]
fn one_for_each_design_and_one_for_each_feature() {
    let mut s = state();
    let [tip, split] = pay(&mut s);
    let loose = design(&mut s, None, "Opening hours", 1);
    let mut each = s.clone();
    let made = approve(&mut each, "each", DesignApprove { each: true, ..feature() });
    let told: Vec<_> = made.stories.iter().map(|s| (s.approval.as_str(), s.title.as_str())).collect();
    assert_eq!(told, [("each", "Tip at checkout"), ("each-2", "Split the bill")]);
    for id in numbers(&made) {
        assert_eq!((each.tasks[&id].goal.as_str(), each.tasks[&id].checks.len()), (STORY, 1));
    }

    // One of them alone goes by its own name, and as a part of its feature by that one.
    let one = |s: &State, what: DesignApprove| approve(&mut s.clone(), "x", what).stories[0].title.clone();
    let pages = vec![tip.clone()];
    assert_eq!(one(&s, DesignApprove { pages: pages.clone(), ..DesignApprove::default() }), "Tip at checkout");
    assert_eq!(one(&s, DesignApprove { pages, ..feature() }), "Pay and tip");

    let pages = vec![loose, split, tip];
    let made = approve(&mut s, "all", DesignApprove { pages, ..DesignApprove::default() });
    let told: Vec<_> = made.stories.iter().map(|s| (s.title.as_str(), s.designs.len())).collect();
    assert_eq!(told, [("Pay and tip", 2), ("Opening hours", 1)], "in list order");
}

#[test]
fn what_can_not_be_approved_is_left_out_with_its_reason() {
    let mut s = state();
    let [tip, split] = pay(&mut s);
    let group = Some("pay-and-tip");
    design(&mut s, group, "Receipt", 0);
    let choice = design(&mut s, group, "Staff view", 1);
    let (built, there) = (design(&mut s, group, "Menu", 1), design(&mut s, group, "Bag", 1));
    let first = approve(&mut s, "bag", DesignApprove { pages: vec![there.clone()], ..DesignApprove::default() });
    let done = approve(&mut s, "menu", DesignApprove { pages: vec![built], ..DesignApprove::default() });
    let (first, done) = (numbers(&first)[0], numbers(&done)[0]);
    at(&mut s, done, TaskState::Done);
    let other = design(&mut s, group, "Coupons", 1);
    let broken = design(&mut s, group, "Tables", 1);
    for p in &mut s.design.pages {
        if p.id == choice {
            p.choice = Some(DesignChoice {
                question: "Which one?".into(),
                options: vec![option("A", "By time"), option("B", "By table")],
                state: ChoiceState::Open,
                chosen: None,
                by: None,
                note: None,
                mix: None,
                at_ms: None,
            });
        } else if p.id == other {
            p.task = Some(DesignTask { number: None, title: "Coupons".into(), factory: "elsewher".into() });
        } else if p.id == broken {
            p.problem = Some("page.json can't be read".into());
        }
    }
    let made = approve(&mut s, "rest", DesignApprove { leave_out: vec![split.clone()], ..feature() });
    assert_eq!(made.stories[0].designs, std::slice::from_ref(&tip));
    let why: Vec<_> = made.left_out.iter().map(|l| (l.title.as_str(), l.why, l.number)).collect();
    use DesignLeftOutWhy as W;
    assert_eq!(
        why,
        [
            ("Receipt", W::NoDrawing, None),
            ("Staff view", W::Choice, None),
            ("Menu", W::Built, Some(done)),
            ("Bag", W::Approved, Some(first)),
            ("Coupons", W::Elsewhere, None),
            ("Tables", W::Unreadable, None),
        ]
    );
    // What was unticked is approved later, as a story of its own, beside the first one of the feature.
    let later = approve(&mut s, "later", DesignApprove { pages: vec![split.clone()], ..feature() });
    assert_eq!((later.stories[0].title.as_str(), later.stories[0].designs.as_slice()), ("Pay and tip", &[split][..]));

    let nothing = DesignApprove { pages: vec![tip.clone()], leave_out: vec![tip], ..DesignApprove::default() };
    let nothing = FactoryAction::DesignApprove { id: "none".into(), approve: nothing };
    assert_eq!(refused(&mut s, &Actor::Person, nothing), "Tick at least one design.");
    let blocked = DesignApprove { pages: vec![choice], ..DesignApprove::default() };
    let blocked = FactoryAction::DesignApprove { id: "none".into(), approve: blocked };
    assert!(refused(&mut s, &Actor::Person, blocked).starts_with("Choose an option first."));
}

#[test]
fn a_story_is_taken_back_until_somebody_has_begun() {
    let mut s = state();
    let [tip, _] = pay(&mut s);
    let what = DesignApprove { size: Some(TaskSize::Small), ..feature() };
    let id = numbers(&approve(&mut s, "one", what))[0];
    let back = FactoryAction::DesignTakeBack { approval: "one".into() };
    let mut begun = s.clone();
    at(&mut begun, id, TaskState::Building);
    begun.tasks.get_mut(&id).unwrap().started_ms = Some(NOW);
    begun.tasks.get_mut(&id).unwrap().card.people = vec!["Builder-1".into()];
    assert_eq!(refused(&mut begun, &Actor::Person, back.clone()), format!("Work has begun on #{id}."));
    let approval = as_shown(&begun, &tip).approval.unwrap();
    assert_eq!(approval.picked_up, Some(DesignPickedUp { by: "Builder-1".into(), at_ms: NOW }));
    assert!(!approval.can_take_back);
    assert_eq!(on_card(&begun, id).unwrap().now.as_deref(), Some("Tip at checkout"));

    act(&mut s, &Actor::Person, back.clone()).unwrap();
    let page = as_shown(&s, &tip);
    assert_eq!((page.standing, page.task, page.approval), (Some(DesignStanding::Drawn), None, None));
    let same = s.clone();
    act(&mut s, &Actor::Person, back).unwrap();
    assert_eq!(s, same, "a second time changes nothing");
    let again = again(&s, "one").unwrap();
    assert_eq!((again.groups.len(), again.pages.len(), again.size), (1, 2, Some(TaskSize::Small)));
    let made = approve(&mut s, "two", again);
    assert_eq!((made.stories[0].title.as_str(), numbers(&made)[0] != id), ("Pay and tip", true));
}

#[test]
fn a_kept_approval_becomes_its_story_once() {
    let mut s = state();
    let [tip, split] = pay(&mut s);
    let mut kept = Vec::new();
    for story in plan(Known::Files(&s.design, &kept), &feature()).unwrap() {
        let id = "kept".to_owned();
        kept.push(KeptApproval { id, by: "You".into(), at_ms: 7.0, story, size: None, again: false });
    }
    let refused = plan(Known::Files(&s.design, &kept), &feature()).unwrap_err();
    assert_eq!(refused.message, "This design is approved already.");
    let mut book = s.design.clone();
    shown_kept(&mut book, &kept);
    let page = book.pages.iter().find(|p| p.id == tip).unwrap();
    let approval = page.approval.clone().unwrap();
    assert_eq!((page.standing, approval.kept, approval.story), (Some(DesignStanding::Task), true, None));
    assert_eq!(kept[0].again(&s.design), DesignApprove { pages: vec![tip.clone(), split.clone()], ..feature() });

    // Meanwhile one was drawn anew, and the other has a choice to make.
    draw_it(&mut s, &designer(1), frame(&tip, "f0", &[("usual", "Usual", "newer")]));
    s.design.frames.retain(|f| f.page != split);
    let id = make_kept(&mut Change::new(&mut s, &Actor::Host, NOW), &kept[0]).unwrap().unwrap();
    let story = s.design_local.stories[0].clone();
    assert_eq!((story.approval.as_str(), story.by.as_str(), story.at_ms), ("kept", "You", 7.0));
    assert_eq!((texts(&s, id), s.tasks[&id].checks_locked), (vec!["“Tip at checkout” looks as drawn"], true));
    assert!(s.design.history.iter().any(|l| l.text.starts_with("Split the bill was approved and is not on the board")));

    // The factory stopped before the approval was cleared, and starts again.
    let before = s.clone();
    assert_eq!(make_kept(&mut Change::new(&mut s, &Actor::Host, NOW), &kept[0]).unwrap(), None);
    assert_eq!(s, before);
    // Not even after it was taken back.
    act(&mut s, &Actor::Person, FactoryAction::DesignTakeBack { approval: "kept".into() }).unwrap();
    assert_eq!(make_kept(&mut Change::new(&mut s, &Actor::Host, NOW), &kept[0]).unwrap(), None);
}

#[test]
fn a_kept_approval_waits_after_a_start_without_tasks() {
    let mut s = state();
    let [tip, _] = pay(&mut s);
    let story = plan(Known::Files(&s.design, &[]), &feature()).unwrap().remove(0);
    let kept = KeptApproval { id: "kept".into(), by: "You".into(), at_ms: 7.0, story, size: None, again: false };
    s.book.person_chooses = Some(Vec::new());
    let id = make_kept(&mut Change::new(&mut s, &Actor::Host, NOW), &kept).unwrap().unwrap();
    assert!(s.tasks[&id].is_aside());
    // Its design is approved all the same, and can't be approved twice.
    let page = as_shown(&s, &tip);
    let approval = page.approval.unwrap();
    assert_eq!((page.standing, approval.story, approval.can_take_back), (Some(DesignStanding::Task), Some(id), true));

    let mut chosen = s.clone();
    let mut change = Change::new(&mut chosen, &Actor::Person, NOW);
    crate::engine::apply(&mut change, FactoryAction::TakeBack { task: id }).unwrap();
    assert!(!chosen.tasks[&id].is_aside() && chosen.tasks[&id].card.state == TaskState::Planned);

    act(&mut s, &Actor::Person, FactoryAction::DesignTakeBack { approval: "kept".into() }).unwrap();
    assert!(s.tasks[&id].is_aside() && as_shown(&s, &tip).approval.is_none());
    // One approved after the start goes to the team.
    let later = numbers(&approve(&mut s, "two", feature()))[0];
    assert!(!s.tasks[&later].is_aside());
}

#[test]
fn a_comparison_passes_the_line_of_its_design() {
    let mut s = state();
    let [tip, split] = pay(&mut s);
    let id = numbers(&approve(&mut s, "one", feature()))[0];
    at(&mut s, id, TaskState::Testing);
    s.tasks.get_mut(&id).unwrap().card.candidate = Some("A".into());
    let tester = Actor::Member { name: "Tester-1".into(), role: Role::Tester };
    let compare = |page: &str, differences: &[&str]| FactoryAction::DesignCompare {
        page: page.into(),
        picture: None,
        checked: None,
        differences: differences.iter().map(|d| (*d).into()).collect(),
        frames: Vec::new(),
    };
    assert_eq!(line(&s, id, "c1"), Some(None));
    act(&mut s, &tester, compare(&tip, &[])).unwrap();
    act(&mut s, &tester, compare(&split, &["The total is grey", "No shadow"])).unwrap();
    let states = |s: &State| s.tasks[&id].checks.iter().map(|k| k.state).collect::<Vec<_>>();
    assert_eq!(states(&s), [CheckState::Passed, CheckState::Failed]);
    assert_eq!((line(&s, id, "c1"), line(&s, id, "c2")), (Some(Some(0)), Some(Some(2))));
    assert_eq!((as_shown(&s, &tip).differences, as_shown(&s, &split).differences), (0, 2));
    let card = on_card(&s, id).unwrap();
    assert_eq!(card, CardDesigns { built: 1, total: 2, now: Some("Split the bill".into()) });

    // The person finds it good enough.
    let accept = FactoryAction::DesignAccept { page: split.clone(), candidate: "A".into() };
    act(&mut s, &Actor::Person, accept).unwrap();
    assert_eq!((states(&s)[1], as_shown(&s, &split).differences), (CheckState::Passed, 0));

    // The next candidate is another thing to look at.
    s.tasks.get_mut(&id).unwrap().card.candidate = Some("B".into());
    assert_eq!(line(&s, id, "c2"), Some(None));
}

#[test]
fn a_design_with_open_differences_stays_until_it_looks_right() {
    let mut s = state();
    let (p, task) = done_design(&mut s);
    built(&mut s, "orders", "list", &[("usual", "Usual", "after"), ("empty", "Empty", "new")]);
    s.design.frames.iter_mut().find(|f| f.page == p).unwrap().states[0].moved_on = true;
    s.tasks.get_mut(&task).unwrap().card.candidate = Some("A".into());
    let compare = FactoryAction::DesignCompare {
        page: p.clone(),
        picture: None,
        checked: None,
        differences: vec!["The button is grey".into()],
        frames: Vec::new(),
    };
    act(&mut s, &lead(), compare).unwrap();
    assert!(leaves(&mut s).is_empty());
    assert_eq!((stands(&s, &p), as_shown(&s, &p).differences), (DesignStanding::Built, 1));
    act(&mut s, &Actor::Person, FactoryAction::DesignAccept { page: p.clone(), candidate: "A".into() }).unwrap();
    assert!(s.design.pages.iter().all(|x| x.id != p), "nothing keeps it any more");
}

#[test]
fn a_design_that_is_removed_keeps_its_line() {
    let mut s = state();
    let [tip, split] = pay(&mut s);
    let id = numbers(&approve(&mut s, "one", feature()))[0];
    for n in 0..2 {
        let free = FactoryAction::DesignHold { frame: format!("{split}/f{n}"), hold: false };
        act(&mut s, &designer(1), free).unwrap();
    }
    act(&mut s, &Actor::Person, FactoryAction::DesignPageRemove { page: split }).unwrap();
    let told = of_task(&s, id).unwrap();
    assert_eq!((told.designs[1].title.as_str(), told.designs[1].picture.as_ref()), ("Split the bill", None));
    assert_eq!((texts(&s, id).len(), line(&s, id, "c2")), (2, None));
    assert_eq!(own_task(&s, on_page(&s, &tip)), Some(id));
}

#[test]
fn a_task_of_an_earlier_version_goes_on_as_it_was() {
    let mut s = state();
    let p = design(&mut s, None, "Tips", 1);
    s.tasks.insert(52, TaskRecord::new(52, "Tips", NOW));
    s.next_task = 53;
    let factory = task::word(&mut s);
    s.design.pages[0].task = Some(DesignTask { number: None, title: "Tips".into(), factory });
    s.design_local.tasks.insert(p.clone(), 52);
    let page = as_shown(&s, &p);
    let approval = page.approval.unwrap();
    assert_eq!((page.standing, page.task.unwrap().number), (Some(DesignStanding::Task), Some(52)));
    assert_eq!((approval.id.as_str(), approval.story, approval.by, approval.at_ms), ("task-52", Some(52), None, None));
    assert_eq!((kind(&s, &s.tasks[&52]), on_card(&s, 52), of_task(&s, 52)), (None, None, None));
    act(&mut s, &Actor::Person, FactoryAction::DesignTakeBack { approval: "task-52".into() }).unwrap();
    assert_eq!(stands(&s, &p), DesignStanding::Drawn);
    assert_eq!(again(&s, "task-52").unwrap().pages, [p]);

    // What today's build has saved: none of the new fields.
    let local = serde_json::json!({ "word": "abcdefgh", "tasks": { "tips": 52 } });
    assert!(serde_json::from_value::<DesignLocal>(local).unwrap().stories.is_empty());
    let mut page = serde_json::to_value(on_page(&s, "tips")).unwrap();
    for new in ["part", "approval", "differences"] {
        page.as_object_mut().unwrap().remove(new);
    }
    assert_eq!(serde_json::from_value::<DesignPage>(page).unwrap(), *on_page(&s, "tips"));
    let group = serde_json::json!({ "id": "pay", "title": "Pay" });
    let group: DesignGroup = serde_json::from_value(group).unwrap();
    assert_eq!((group.story, group.parts.len()), (None, 0));
}

#[test]
fn groups_that_are_sent_without_story_and_parts_keep_them() {
    let mut s = state();
    let [tip, _] = pay(&mut s);
    s.design.groups[0].parts = vec![DesignRow { id: "bar".into(), title: "Bar".into() }];
    let to = |part: &str, group: Option<&str>| FactoryAction::DesignPageChange {
        page: tip.clone(),
        change: DesignPageChange {
            part: Some(part.into()),
            group: group.map(Into::into),
            ..DesignPageChange::default()
        },
    };
    act(&mut s, &Actor::Person, to("bar", None)).unwrap();
    assert_eq!(
        refused(&mut s, &Actor::Person, to("cellar", None)),
        "There is no part cellar in the group of Tip at checkout"
    );
    let old = DesignGroup { id: "pay-and-tip".into(), title: "Pay".into(), ..DesignGroup::default() };
    act(&mut s, &Actor::Person, FactoryAction::DesignGroups { groups: vec![old] }).unwrap();
    let group = &s.design.groups[0];
    assert_eq!((group.title.as_str(), group.story.as_deref(), group.parts.len()), ("Pay", Some(STORY), 1));
    assert_eq!(on_page(&s, &tip).part.as_deref(), Some("bar"));
    act(&mut s, &Actor::Person, to("", Some(""))).unwrap();
    assert_eq!((on_page(&s, &tip).group.as_ref(), on_page(&s, &tip).part.as_ref()), (None, None));
}
