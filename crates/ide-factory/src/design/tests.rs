use super::*;
use crate::state::TaskRecord;

fn designer(n: u32) -> Actor {
    let name = if n == 1 { "Designer".to_owned() } else { format!("Designer-{n}") };
    Actor::Member { name, role: Role::Designer }
}

fn state() -> State {
    let mut s = State::new("p", "Table for Two", "web");
    for n in [1, 2] {
        let Actor::Member { name, role } = designer(n) else { unreachable!() };
        s.members.push(Member {
            label: name.replace('-', " "),
            short: format!("D{n}"),
            name,
            role,
            state: MemberState::Idle,
            model: None,
            effort: None,
            usual_model: None,
            model_reason: None,
            task: None,
            activity: None,
            since_ms: None,
            session: None,
            worktree: None,
            branch: None,
            queued: 0,
            responsibility: String::new(),
            tools: Vec::new(),
            added_by_lead: false,
            replaced_by: None,
        });
    }
    s.tasks.insert(52, TaskRecord::new(52, "Staff view", 0.0));
    s
}

fn act(s: &mut State, actor: &Actor, action: FactoryAction) -> IdeResult<Option<String>> {
    let mut next = s.clone();
    let mut change = Change::new(&mut next, actor, 5.0);
    apply(&mut change, action)?;
    let made = change.made;
    *s = next;
    Ok(made)
}

fn frame(page: &str, title: &str, html: &str) -> DesignFrame {
    DesignFrame {
        id: String::new(),
        page: page.into(),
        title: title.into(),
        note: None,
        x: 0.0,
        y: 0.0,
        width: 375.0,
        height: 600.0,
        html: html.into(),
        holder: None,
        option: None,
        entry: None,
        revision: 0,
    }
}

fn page(s: &mut State, task: Option<u32>) -> String {
    act(s, &Actor::Person, FactoryAction::DesignPageAdd { title: "Staff view".into(), task }).unwrap().unwrap()
}

fn drawn(s: &mut State, by: &Actor, f: DesignFrame) -> String {
    act(s, by, FactoryAction::DesignFrameSave { frame: f }).unwrap().unwrap()
}

#[test]
fn one_hand_per_frame() {
    let mut s = state();
    let p = page(&mut s, None);
    let id = drawn(&mut s, &designer(1), frame(&p, "Narrow", "a"));
    let mine = s.design.frames[0].clone();
    let other = DesignFrame { html: "b".into(), ..mine.clone() };
    let refused = act(&mut s, &designer(2), FactoryAction::DesignFrameSave { frame: other.clone() }).unwrap_err();
    assert_eq!(refused.kind, ErrorKind::PermissionDenied);
    assert!(refused.message.contains("Designer is drawing Narrow"));
    assert!(act(&mut s, &designer(2), FactoryAction::DesignHold { frame: id.clone(), hold: true }).is_err());
    act(&mut s, &designer(1), FactoryAction::DesignHold { frame: id.clone(), hold: false }).unwrap();
    act(&mut s, &designer(2), FactoryAction::DesignFrameSave { frame: other.clone() }).unwrap();
    // Drawn on what is no longer there.
    leave(&mut s, "Designer-2");
    let late = act(&mut s, &designer(1), FactoryAction::DesignFrameSave { frame: other }).unwrap_err();
    assert_eq!(late.kind, ErrorKind::OutOfSync);
    // The person can always take over.
    act(&mut s, &designer(1), FactoryAction::DesignHold { frame: id.clone(), hold: true }).unwrap();
    act(&mut s, &Actor::Person, FactoryAction::DesignHold { frame: id, hold: true }).unwrap();
    assert_eq!(s.design.frames[0].holder.as_deref(), Some("You"));
}

#[test]
fn a_member_that_left_holds_nothing() {
    let mut s = state();
    let p = page(&mut s, None);
    let id = drawn(&mut s, &designer(1), frame(&p, "Narrow", "a"));
    s.member_mut("Designer").unwrap().state = MemberState::Gone;
    act(&mut s, &designer(2), FactoryAction::DesignHold { frame: id, hold: true }).unwrap();
}

#[test]
fn a_comment_goes_round_until_who_asked_is_satisfied() {
    let mut s = state();
    let p = page(&mut s, None);
    let f = drawn(&mut s, &designer(1), frame(&p, "Narrow", "a"));
    let say = |text: &str| FactoryAction::DesignComment {
        page: p.clone(),
        frame: Some(f.clone()),
        x: 0.5,
        y: 3.0,
        text: text.into(),
    };
    let c = act(&mut s, &Actor::Person, say("Make the date bigger")).unwrap().unwrap();
    act(&mut s, &Actor::Person, say("And bolder")).unwrap();
    assert_eq!((s.design.comments[0].number, s.design.comments[1].number, s.design.comments[0].y), (1, 2, 1.0));
    let reply = |text: &str| FactoryAction::DesignReply { comment: c.clone(), text: text.into() };
    act(&mut s, &designer(1), reply("On it")).unwrap();
    assert_eq!(s.design.comments[0].state, CommentState::Drawing);
    let next = DesignFrame { html: "bigger".into(), ..s.design.frames[0].clone() };
    act(&mut s, &designer(1), FactoryAction::DesignFrameSave { frame: next }).unwrap();
    assert_eq!(s.design.comments[0].state, CommentState::Changed);
    assert!(act(&mut s, &designer(1), FactoryAction::DesignResolve { comment: c.clone() }).is_err());
    act(&mut s, &Actor::Person, reply("Still small")).unwrap();
    assert_eq!(s.design.comments[0].state, CommentState::Open);
    act(&mut s, &Actor::Person, FactoryAction::DesignResolve { comment: c }).unwrap();
    assert_eq!(s.design.comments[0].state, CommentState::Resolved);
    assert!(act(&mut s, &Actor::Person, say("  ")).is_err());
}

#[test]
fn the_whole_book_takes_comments_on_its_entries() {
    let mut s = state();
    let mut change = Change::new(&mut s, &Actor::Host, 1.0);
    let entry = token("teal", "#0a7");
    take_in(&mut change, Gathered { entries: vec![entry], skipped: Vec::new() }).unwrap();
    let id = s.design.entries[0].id.clone();
    let say = |frame: Option<&str>| FactoryAction::DesignComment {
        page: WHOLE_BOOK.into(),
        frame: frame.map(Into::into),
        x: 0.5,
        y: 0.5,
        text: "Too pale".into(),
    };
    let on_entry = act(&mut s, &Actor::Person, say(Some(&id))).unwrap().unwrap();
    act(&mut s, &Actor::Person, say(None)).unwrap();
    let missing = act(&mut s, &Actor::Person, say(Some("nothing"))).unwrap_err();
    assert_eq!(missing.kind, ErrorKind::NotFound);
    assert_eq!((s.design.comments.len(), s.design.entries[0].comments), (2, 1));

    act(&mut s, &designer(1), FactoryAction::DesignReply { comment: on_entry.clone(), text: "On it".into() }).unwrap();
    assert_eq!(s.design.comments[0].state, CommentState::Drawing);
    assert_eq!(s.design.present[0].frame.as_deref(), Some(id.as_str()));
    act(&mut s, &Actor::Person, FactoryAction::DesignResolve { comment: on_entry }).unwrap();
    assert_eq!((s.design.comments[0].state, s.design.entries[0].comments), (CommentState::Resolved, 0));
}

fn option(letter: &str, title: &str) -> ChoiceOption {
    ChoiceOption { letter: letter.into(), title: title.into(), tradeoff: String::new(), pick: letter == "B" }
}

#[test]
fn a_choice_is_recorded_and_feeds_its_task() {
    let mut s = state();
    let p = page(&mut s, Some(52));
    let offer =
        |options| FactoryAction::DesignOffer { page: p.clone(), question: "How should staff see it?".into(), options };
    let both = || vec![option("A", "By time"), option("B", "By table")];
    assert!(act(&mut s, &designer(1), offer(both())).is_err(), "nothing is drawn yet");
    for (letter, html) in [("A", "times"), ("B", "tables")] {
        let f = drawn(&mut s, &designer(1), DesignFrame { option: Some(letter.into()), ..frame(&p, letter, html) });
        let entry = DesignEntry {
            id: String::new(),
            kind: DesignKind::Screen,
            name: format!("Staff view {letter}"),
            state: DesignState::Proposed,
            version: 0,
            value: None,
            frame: Some(f),
            uses: Vec::new(),
            width: None,
            comments: 0,
            versions: Vec::new(),
            path: None,
        };
        act(&mut s, &designer(1), FactoryAction::DesignEntrySave { entry, note: "First".into() }).unwrap();
    }
    act(&mut s, &designer(1), offer(both())).unwrap();
    assert!(act(&mut s, &Actor::Person, FactoryAction::DesignChoose { page: p.clone(), option: "C".into() }).is_err());

    act(
        &mut s,
        &Actor::Person,
        FactoryAction::DesignMix { page: p.clone(), text: "B, with the next arrival on top".into() },
    )
    .unwrap();
    assert_eq!(s.design.pages[0].choice.as_ref().unwrap().state, ChoiceState::Open);
    assert_eq!(s.design.comments.len(), 1);

    act(&mut s, &Actor::Person, FactoryAction::DesignChoose { page: p.clone(), option: "B".into() }).unwrap();
    let choice = s.design.pages[0].choice.clone().unwrap();
    assert_eq!((choice.chosen.as_deref(), choice.by.as_deref()), (Some("B"), Some("You")));
    assert_eq!(s.tasks[&52].includes, ["Design of Staff view: B, By table"]);
    assert_eq!(
        s.design.entries.iter().map(|e| e.state).collect::<Vec<_>>(),
        [DesignState::Retired, DesignState::InUse]
    );
    assert!(s.design.history[0].text.contains("It goes into #52"));

    let lead = Actor::Member { name: "Lead".into(), role: Role::Lead };
    assert!(act(&mut s, &lead, FactoryAction::DesignChoose { page: p.clone(), option: "A".into() }).is_err());
    act(&mut s, &Actor::Person, FactoryAction::DesignChoose { page: p, option: "A".into() }).unwrap();
    assert_eq!(s.tasks[&52].includes, ["Design of Staff view: A, By time"]);
}

#[test]
fn earlier_versions_stay() {
    let mut s = state();
    let p = page(&mut s, None);
    let f = drawn(&mut s, &designer(1), frame(&p, "Checkout", "one"));
    let entry = DesignEntry {
        id: String::new(),
        kind: DesignKind::Screen,
        name: "Checkout".into(),
        state: DesignState::InUse,
        version: 0,
        value: None,
        frame: Some(f.clone()),
        uses: Vec::new(),
        width: Some(375),
        comments: 0,
        versions: Vec::new(),
        path: None,
    };
    act(&mut s, &designer(1), FactoryAction::DesignEntrySave { entry, note: "First".into() }).unwrap();
    let next = DesignFrame { html: "two".into(), ..s.design.frames[0].clone() };
    act(&mut s, &designer(1), FactoryAction::DesignFrameSave { frame: next }).unwrap();
    let save =
        |s: &State| FactoryAction::DesignEntrySave { entry: s.design.entries[0].clone(), note: "Pay moved".into() };
    let stale = save(&s);
    let again = save(&s);
    act(&mut s, &designer(1), again).unwrap();
    let e = &s.design.entries[0];
    assert_eq!((e.version, e.versions.len()), (2, 2));
    assert_eq!(
        (e.versions[0].digest.as_str(), e.versions[1].digest.as_str()),
        (digest("one").as_str(), digest("two").as_str())
    );
    assert_eq!(act(&mut s, &designer(2), stale).unwrap_err().kind, ErrorKind::OutOfSync);
    // Saving the same drawing makes no version.
    let same = save(&s);
    act(&mut s, &designer(1), same).unwrap();
    assert_eq!(s.design.entries[0].version, 2);
    assert!(act(&mut s, &designer(1), FactoryAction::DesignFrameRemove { frame: f }).is_err(), "the book shows it");
}

fn token(name: &str, value: &str) -> GatheredEntry {
    GatheredEntry {
        kind: DesignKind::Colour,
        name: name.into(),
        value: Some(value.into()),
        html: None,
        width: None,
        height: None,
        path: "src/tokens.css".into(),
        entry: None,
    }
}

#[test]
fn reading_the_same_files_again_changes_nothing() {
    let mut s = state();
    let screen = GatheredEntry {
        kind: DesignKind::Screen,
        name: "Home".into(),
        value: None,
        html: Some("<p>".into()),
        path: "home.html".into(),
        ..token("", "")
    };
    let read = |s: &mut State, entries| {
        take_in(&mut Change::new(s, &Actor::Host, 9.0), Gathered { entries, skipped: Vec::new() }).unwrap();
    };
    read(&mut s, vec![token("Teal 700", "teal"), screen.clone()]);
    assert_eq!((s.design.entries.len(), s.design.frames.len(), s.design.pages.len()), (2, 1, 1));
    read(&mut s, vec![token("Teal 700", "teal"), screen]);
    assert!(s.design.entries.iter().all(|e| e.version == 1));
    read(&mut s, vec![token("Teal 700", "darkcyan")]);
    assert_eq!((s.design.entries[0].version, s.design.entries[0].value.as_deref()), (2, Some("darkcyan")));
}

#[test]
fn added_files_wait_until_the_host_has_read_them() {
    let mut s = state();
    act(
        &mut s,
        &Actor::Person,
        FactoryAction::DesignAdd { paths: vec!["design/booking-form.html".into(), "design/booking-form.html".into()] },
    )
    .unwrap();
    let waiting = unread(&s.design);
    assert_eq!(waiting.len(), 1);
    assert_eq!(s.design.entries[0].name, "Booking form");
    let read = GatheredEntry {
        kind: DesignKind::Screen,
        html: Some("<p>".into()),
        value: None,
        entry: Some(waiting[0].0.clone()),
        ..token("Booking form", "")
    };
    take_in(&mut Change::new(&mut s, &Actor::Host, 9.0), Gathered { entries: vec![read], skipped: vec![] }).unwrap();
    assert!(unread(&s.design).is_empty());
    assert!(s.design.entries[0].frame.is_some());
    assert!(act(&mut s, &Actor::Person, FactoryAction::DesignAdd { paths: vec!["notes.docx".into()] }).is_err());
}

#[test]
fn names_come_from_files() {
    assert_eq!(name_of("src/PayFooter.tsx"), "Pay footer");
    assert_eq!(name_of("a/booking_form-v2.png"), "Booking form v2");
}
