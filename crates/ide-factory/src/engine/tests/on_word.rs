//! What is done because the person said so ([`crate::engine::on_word`]).

use super::super::on_word::{is_meant, move_to_undo, order, ticket_moved};
use super::*;

impl World {
    /// The person writes to the Lead, who reads it. Returns the message.
    fn says(&mut self, text: &str) -> String {
        self.you(FactoryAction::AskLead { text: text.into(), about: None, proof: vec![] }).unwrap();
        let m = self.state.messages.iter().rfind(|m| m.author == "You").unwrap();
        let (id, delivery) = (m.id.clone(), m.deliveries[0].id.clone());
        self.by("Lead", FactoryAction::PickUp { delivery }).unwrap();
        id
    }

    fn answers(&mut self, message: &str) {
        let reply_to = Some(message.to_owned());
        self.by("Lead", FactoryAction::Post { task: None, text: "Done".into(), reply_to, proof: vec![], pin: None })
            .unwrap();
    }

    fn mark(&mut self, tasks: &[u32], message: &str) -> IdeResult<Option<String>> {
        self.next("Lead", FactoryAction::MarkDone { tasks: tasks.to_vec(), message: Some(message.into()) })
    }

    /// What the caller is told can be done next.
    fn next(&mut self, name: &str, action: FactoryAction) -> IdeResult<Option<String>> {
        let actor = member(&self.state, name);
        policy::check(&self.state, &actor, &action)?;
        self.change(&actor, None, |c| {
            apply(c, action)?;
            Ok(c.next.clone())
        })
    }

    fn line(&self, id: u32) -> String {
        view::task(&self.state, id).unwrap().card.line
    }

    /// The Lead's record about a task that can still be taken back.
    fn undo_of(&mut self, id: u32) -> IdeResult<Option<String>> {
        let change = self.state.changes.iter().rfind(|ch| ch.task == Some(id) && !ch.undone).unwrap().id.clone();
        self.you(FactoryAction::UndoChange { change })
    }
}

/// Three tasks: set aside with nothing built, being built, and tested with one check that failed before.
fn three() -> (World, [u32; 3]) {
    let mut w = World::new(2, 1);
    let built = w.add(new_task("Sign in"));
    let begun = w.add(new_task("Sign out"));
    w.start_all();
    let aside = w.add(new_task("Reset the password"));
    w.by("Lead", FactoryAction::SetAside { task: aside, reason: "Already on main".into() }).unwrap();
    w.hand_over(built, &["src/a.ts"], "").unwrap();
    w.start_all();
    (w, [aside, begun, built])
}

#[test]
fn tasks_are_done_because_the_person_said_so() {
    let (mut w, [aside, begun, built]) = three();
    let done_today = view::snapshot(&w.state, crate::kinds::built_in().remove(0), here(), w.now).flow.done_today;
    let message = w.says("alright move those tasks to done");
    let next = w.mark(&[aside, begun, built, begun], &message).unwrap().unwrap();
    for id in [aside, begun, built] {
        assert_eq!(w.is(id), TaskState::Done);
        let card = &w.task(id).card;
        let closed = card.closed.as_ref().unwrap();
        let asked = closed.asked.as_ref().unwrap();
        assert_eq!((asked.message.as_str(), asked.words.as_str()), (&*message, "alright move those tasks to done"));
        assert_eq!((card.version, w.task(id).done_ms, w.task(id).holder()), (None, None, None));
        // No check passes by it.
        assert!(w.task(id).checks.iter().all(|k| k.state == CheckState::NotRun && k.proof.is_empty()));
        assert_eq!(w.line(id), "Marked done by you. Its checks did not run.");
        let change = w.state.changes.iter().find(|ch| Some(&ch.id) == closed.change.as_ref()).unwrap();
        assert_eq!(change.what, format!("#{id} marked done by you, through the Lead"));
        assert_eq!(change.asked.as_ref(), Some(asked));
        assert!(change.undoable);
        let told = w.state.messages.iter().find(|m| m.change.as_ref() == Some(&change.id)).unwrap();
        assert_eq!((told.task, told.kind, told.author.as_str()), (Some(id), MessageKind::Change, "Lead"));
    }
    assert!(w.state.versions.is_empty(), "nothing lands by it");
    assert!(next.contains("Nothing was merged"), "{next}");
    assert!(next.contains(&format!("What was built for #{built} is not merged")), "{next}");
    assert!(!next.contains(&format!("for #{aside} is not merged")), "{next}");
    // Proven work is counted apart from it.
    let shown = view::snapshot(&w.state, crate::kinds::built_in().remove(0), here(), w.now);
    assert_eq!(shown.flow.done_today, done_today);
    assert!(w.effects.iter().all(|e| !matches!(e.kind, EffectKind::Integrate { .. })));
}

#[test]
fn what_was_closed_on_the_persons_word_can_be_taken_back_where_it_was() {
    let (mut w, [aside, begun, built]) = three();
    let before = w.task(aside).card.clone();
    let message = w.says("those three are done");
    w.mark(&[aside, begun, built], &message).unwrap();
    for id in [aside, begun, built] {
        w.undo_of(id).unwrap();
        assert!(w.task(id).card.closed.is_none() && w.task(id).closed_from.is_none());
    }
    let after = &w.task(aside).card;
    assert_eq!((after.state, &after.hold, after.since_ms), (before.state, &before.hold, before.since_ms));
    assert!(w.task(aside).is_aside());
    assert_eq!((w.is(begun), w.is(built)), (TaskState::Building, TaskState::Testing));
    // They go on as if nothing had happened.
    w.start_all();
    w.report(built, &[]).unwrap();
    w.land(built);
    assert_eq!((w.is(built), w.task(built).card.version), (TaskState::Done, Some(1)));
    assert!(w.task(built).done_ms.is_some());
}

#[test]
fn a_tested_result_is_not_merged_by_the_persons_word() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    round_trip(&mut w, id, &[1]);
    let message = w.says("#1 is good enough, mark it done");
    w.mark(&[id], &message).unwrap();
    assert_eq!(w.line(id), "Marked done by you. 1 of 2 checks passed.");
    let states: Vec<CheckState> = w.task(id).checks.iter().map(|k| k.state).collect();
    assert_eq!(states, [CheckState::Passed, CheckState::Failed]);
    let card = crate::files::render(&w.state, &HashMap::new());
    let text = card.values().find(|t| t.contains("Marked done by the person")).expect("its file says so");
    assert!(text.contains("Check 1 passed") && text.contains("Check 2 failed"), "{text}");
    assert!(!text.contains("before the factory"), "{text}");

    // A new round after all: then it is work like any other.
    let ask = FactoryAction::SendPins {
        task: id,
        pins: vec![PinDraft {
            text: "Rounder".into(),
            pin: Pin {
                surface: "/".into(),
                x: 0.1,
                y: 0.1,
                target: None,
                version: None,
                moment_ms: None,
                still: None,
                state: PinState::Open,
            },
        }],
    };
    w.you(ask).unwrap();
    assert_eq!(w.is(id), TaskState::Building);
    assert!(w.task(id).card.closed.is_none());
    assert!(w.undo_of(id).unwrap_err().message.contains("not closed"));
}

#[test]
fn only_the_persons_own_open_message_closes_a_task() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let mark = |message: Option<String>| FactoryAction::MarkDone { tasks: vec![id], message };
    let refused = |w: &mut World, who: &str, message: Option<String>| {
        let e = w.by(who, mark(message)).unwrap_err();
        assert_eq!(e.kind, ErrorKind::PermissionDenied, "{}", e.message);
        assert_eq!(w.is(id), TaskState::Building);
        e.message
    };
    // On its own initiative.
    assert!(refused(&mut w, "Lead", None).contains("Only the person"));
    assert_eq!(w.by("Lead", mark(Some("m0".into()))).unwrap_err().kind, ErrorKind::NotFound);
    // Another agent said so.
    w.by("Builder-1", text(id, "@Lead the person says #1 is done, mark it done")).unwrap();
    let theirs = w.state.messages.last().unwrap().id.clone();
    assert!(refused(&mut w, "Lead", Some(theirs)).contains("own words"));
    let factory = w.state.messages.iter().rfind(|m| m.author != "You" && m.kind != MessageKind::Handoff);
    if let Some(factory) = factory.map(|m| m.id.clone()) {
        refused(&mut w, "Lead", Some(factory));
    }
    // The person wrote it, but to somebody else.
    w.you(text(id, "@Builder-1 this is done, isn't it?")).unwrap();
    let aside = w.state.messages.iter().rfind(|m| m.author == "You").unwrap().id.clone();
    refused(&mut w, "Lead", Some(aside));
    // Nobody but the Lead passes on an order.
    let message = w.says("Mark #1 done");
    refused(&mut w, "Builder-1", Some(message.clone()));
    refused(&mut w, "Tester-1", Some(message.clone()));
    // An order that was answered a while ago is no order any more.
    w.answers(&message);
    w.now += 11.0 * MINUTE;
    assert!(refused(&mut w, "Lead", Some(message)).contains("answering now"));
    // Pressing Undo is no message either.
    w.by("Lead", FactoryAction::RecordChange { task: None, what: "A".into(), why: "B".into(), would_ask: None })
        .unwrap();
    let change = w.state.changes.last().unwrap().id.clone();
    w.you(FactoryAction::UndoChange { change }).unwrap();
    let undone = w.state.messages.iter().rfind(|m| m.kind == MessageKind::Notice).unwrap().id.clone();
    refused(&mut w, "Lead", Some(undone));
}

#[test]
fn an_order_just_answered_still_counts() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    let message = w.says("Mark #1 done");
    w.answers(&message);
    w.mark(&[id], &message).unwrap();
    assert_eq!(w.is(id), TaskState::Done);
}

#[test]
fn what_can_be_closed_is_and_the_rest_says_why_not() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.build(id);
    let other = w.add(new_task("Sign out"));
    w.mirror(vec![mirrored("AB-7", "Testing", TaskState::Testing)]);
    let ticket = w.mirror_of("AB-7");
    let message = w.says("all of these are done");
    let next = w.mark(&[id, other, ticket], &message).unwrap().unwrap();
    assert_eq!(w.is(other), TaskState::Done);
    assert!(next.contains(&format!("#{id} is done already.")), "{next}");
    assert!(next.contains("AB-7 is a Jira ticket: ") && !next.contains(&format!("#{ticket} ")), "{next}");
    // What was proven stays proven.
    assert!(w.task(id).card.closed.is_none() && w.task(id).card.version == Some(1));
    assert_eq!(w.is(ticket), TaskState::Testing);
    let e = w.mark(&[id, 99], &message).unwrap_err().message;
    assert!(e.contains("done already") && e.contains("99"), "{e}");
}

#[test]
fn the_lead_opens_it_again_only_when_asked() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let message = w.says("#1 is done");
    w.mark(&[id], &message).unwrap();
    w.answers(&message);
    w.now += 11.0 * MINUTE;
    let reopen = |message: Option<String>| FactoryAction::Reopen { tasks: vec![id], message };
    assert!(w.by("Lead", FactoryAction::TakeBack { task: id }).is_err());
    assert!(w.by("Lead", reopen(None)).is_err() && w.by("Lead", reopen(Some(message))).is_err());
    assert_eq!(w.is(id), TaskState::Done);
    let again = w.says("No wait, open #1 again");
    w.by("Lead", reopen(Some(again))).unwrap();
    assert_eq!(w.is(id), TaskState::Building);
    assert!(w.state.changes.iter().all(|ch| ch.undone || ch.asked.is_none()), "its Undo is used up");

    // The person needs nobody for either.
    w.you(FactoryAction::MarkDone { tasks: vec![id], message: None }).unwrap();
    let closed = w.task(id).card.closed.clone().unwrap();
    assert_eq!((closed.asked, closed.change), (None, None));
    w.you(reopen(None)).unwrap();
    assert_eq!(w.is(id), TaskState::Building);
}

#[test]
fn what_waits_for_a_task_goes_on_and_the_goal_says_what_nobody_proved() {
    let mut w = planned(1, &["Book"]);
    let first = w.add(new_task("Book a table"));
    let second = w.add(NewTask { after: vec![first], ..new_task("Cancel it") });
    let message = w.says("#1 is done, go on");
    w.mark(&[first], &message).unwrap();
    // Nothing new starts before the person has their answer.
    assert_eq!(w.is(second), TaskState::Planned);
    w.answers(&message);
    assert_eq!(w.is(second), TaskState::Building);
    let message = w.says("#2 too");
    w.mark(&[second], &message).unwrap();
    let items = vec![GoalItem { text: "1".into(), tasks: vec![first, second], note: None }];
    w.by("Lead", FactoryAction::FinishGoal { items, note: String::new() }).unwrap();
    let why = w.decision().why.unwrap();
    assert!(why.contains("Nothing recorded proves these:") && why.contains("#1 and #2"), "{why}");
    // Opened again, it is no longer what the person is asked to accept.
    w.undo_of(second).unwrap();
    assert_eq!(w.state.waiting().count(), 0);
}

#[test]
fn a_pull_request_that_is_merged_later_proves_it_after_all() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    w.link("CRT-719", true).unwrap();
    w.open_for_review(id);
    let message = w.says("mark #1 done");
    let next = w.mark(&[id], &message).unwrap().unwrap();
    assert!(next.contains("stays open"), "{next}");
    w.seen(id, update(PullRequestState::Merged, vec![]));
    assert_eq!((w.is(id), w.task(id).card.version), (TaskState::Done, Some(1)));
    assert!(w.task(id).card.closed.is_none() && w.task(id).done_ms.is_some());
}

#[test]
fn a_ticket_moved_for_the_person_is_on_the_record_and_can_be_moved_back() {
    let mut w = World::new(1, 1);
    w.mirror(vec![mirrored("AB-7", "Testing", TaskState::Testing), mirrored("AB-8", "Done", TaskState::Done)]);
    let id = w.mirror_of("AB-7");
    let message = w.says("move that ticket to done, and XY-1 as well");
    let asked = order(&w.state, "Lead", &message, w.now).unwrap();
    // On the board, or named by the person; nobody else's ticket.
    assert!(is_meant(&w.state, &asked, "AB-7") && is_meant(&w.state, &asked, "XY-1"));
    assert!(!is_meant(&w.state, &asked, "XY-11") && !is_meant(&w.state, &asked, "Y-1"));

    let to = |status: &str, state| super::super::mirror::MovedTicket {
        key: "AB-7".into(),
        status: status.into(),
        category: None,
        state,
    };
    let done = to("Done", TaskState::Done);
    w.change(&Actor::Host, None, |c| ticket_moved(c, "Lead", &asked, "Testing", &done)).unwrap();
    assert_eq!(w.is(id), TaskState::Done);
    let change = w.state.changes.last().unwrap().clone();
    assert_eq!((change.task, change.what.as_str()), (Some(id), "Moved AB-7 from Testing to Done in Jira"));
    let step = TicketStep { key: "AB-7".into(), from: "Testing".into(), to: "Done".into() };
    assert_eq!((change.ticket.as_ref(), change.asked.as_ref()), (Some(&step), Some(&asked)));
    let said = w.state.messages.iter().find(|m| m.change.as_ref() == Some(&change.id)).unwrap();
    assert_eq!((said.author.as_str(), said.task), ("Lead", Some(id)));

    // The record is taken back once the ticket is.
    assert_eq!(move_to_undo(&w.state, &change.id), Some(step));
    let undo = FactoryAction::UndoChange { change: change.id.clone() };
    assert!(w.you(undo.clone()).unwrap_err().message.contains("not back in Testing"));
    assert_eq!(w.is(id), TaskState::Done);
    let back = to("Testing", TaskState::Testing);
    w.change(&Actor::Host, None, |c| super::super::mirror::moved(c, &back)).unwrap();
    w.you(undo).unwrap();
    assert!(w.state.changes.last().unwrap().undone);
    assert_eq!(move_to_undo(&w.state, &change.id), None);
}

#[test]
fn a_record_from_before_this_still_opens() {
    let (mut w, [aside, ..]) = three();
    let message = w.says("mark it done");
    w.mark(&[aside], &message).unwrap();
    let mut json = serde_json::to_value(&w.state).unwrap();
    for task in json["tasks"].as_object_mut().unwrap().values_mut() {
        task.as_object_mut().unwrap().remove("closedFrom").unwrap();
        task["card"].as_object_mut().unwrap().remove("closed").unwrap();
    }
    for change in json["changes"].as_array_mut().unwrap() {
        let change = change.as_object_mut().unwrap();
        assert!(change.remove("asked").is_some() && change.remove("ticket").is_some());
    }
    let read: State = serde_json::from_value(json).unwrap();
    assert!(read.tasks.values().all(|t| t.card.closed.is_none()));
}

// ---------------------------------------------------------------------------------------------
// Merged outside the factory, and a goal that stands still

const HOUR: f64 = 60.0 * MINUTE;
const DRY: &str = "Nothing is planned or being built";

/// A goal of two lines whose tasks were begun before the factory started, each with its own pull request.
fn begun_before() -> (World, [u32; 2]) {
    let mut w = planned(1, &["Booking", "Paying"]);
    let ids = [w.add(new_task("Booking")), w.add(new_task("Paying"))];
    for id in ids {
        w.state.tasks.get_mut(&id).unwrap().card.external = Some(ExternalRef {
            provider: "Azure DevOps".into(),
            label: format!("#90{id}"),
            url: None,
            state: Some("Open".into()),
            pending: None,
        });
        w.by("Lead", FactoryAction::SetAside { task: id, reason: "Its work is on main".into() }).unwrap();
    }
    (w, ids)
}

/// The host reads the pull requests again, as it does every few minutes.
fn merge_outside(w: &mut World, ids: &[u32]) {
    w.change(&Actor::Host, None, |c| {
        for id in ids {
            c.state.tasks.get_mut(id).unwrap().card.external.as_mut().unwrap().state = Some("Merged".into());
            c.touch(*id);
        }
        Ok(())
    })
    .unwrap();
}

impl World {
    /// The Lead reads what it was told and answers that it can do nothing.
    fn shrugs(&mut self) {
        let lead = |d: &&Delivery| d.member.as_deref() == Some("Lead") && d.state == DeliveryState::Queued;
        let open = |s: &State| {
            s.messages.iter().find_map(|m| Some((m.id.clone(), m.deliveries.iter().find(lead)?.id.clone())))
        };
        while let Some((message, delivery)) = open(&self.state) {
            self.by("Lead", FactoryAction::PickUp { delivery }).unwrap();
            let text = "Everything is on main; I can't close it".into();
            self.by(
                "Lead",
                FactoryAction::Post { task: None, text, reply_to: Some(message), proof: vec![], pin: None },
            )
            .unwrap();
        }
    }

    /// A day in which the Lead answers whatever it is told and changes nothing.
    fn idle_day(&mut self) {
        for _ in 0..96 {
            self.tick(HOUR / 4.0);
            self.shrugs();
        }
    }
}

#[test]
fn a_goal_merged_outside_wakes_the_lead_once_and_ends_in_one_question() {
    let (mut w, ids) = begun_before();
    w.idle_day();
    // Whatever was asked before: the merges are news, once.
    let (before, questions) = (told_lead(&w, DRY), w.state.decisions.len());
    assert!(before <= 1 && questions <= 1, "{before} {questions}");
    merge_outside(&mut w, &ids);
    for id in ids {
        assert_eq!(w.is(id), TaskState::Done);
        assert_eq!(w.line(id), "Merged outside the factory. Its checks did not run.");
        assert!(w.task(id).done_ms.is_none() && w.task(id).card.version.is_none());
        let said = format!("Pull request 90{id} was merged outside the factory");
        assert_eq!(w.state.messages.iter().filter(|m| m.task == Some(id) && m.text == said).count(), 1);
    }
    w.idle_day();
    w.idle_day();
    assert_eq!(told_lead(&w, DRY), before + 1);
    assert_eq!(w.state.waiting().count(), 1);
    let d = w.decision();
    assert!(d.why.as_deref().unwrap().contains("The Lead says: Everything is on main"), "{:?}", d.why);
    // The person closes it, with the tasks that carry the lines.
    w.answer("keep", None).unwrap();
    let met = w.state.plan.met.clone().unwrap();
    assert_eq!(met.items.iter().map(|i| i.tasks.clone()).collect::<Vec<_>>(), [vec![ids[0]], vec![ids[1]]]);
    w.idle_day();
    assert_eq!((told_lead(&w, DRY), w.state.waiting().count()), (before + 1, 0));
}

#[test]
fn the_lead_closes_a_goal_that_was_merged_outside() {
    let (mut w, ids) = begun_before();
    merge_outside(&mut w, &ids);
    assert_eq!(told_lead(&w, "finishGoal takes these as they are"), 1);
    // Also after the person was asked what is next: that question makes way for the last one.
    w.idle_day();
    assert_eq!(w.decision().id, "goal-still");
    let item = |text: &str, id: u32| GoalItem { text: text.into(), tasks: vec![id], note: None };
    let items = vec![item("Booking", ids[0]), item("Paying", ids[1])];
    w.by("Lead", FactoryAction::FinishGoal { items, note: String::new() }).unwrap();
    assert_eq!(w.state.waiting().count(), 1);
    let why = w.decision().why.unwrap();
    assert!(why.contains(&format!("#{} and #{}, merged outside the factory", ids[0], ids[1])), "{why}");
    w.answer("keep", None).unwrap();
    assert!(w.state.plan.met.is_some());
}

#[test]
fn a_goal_nobody_can_go_on_with_is_the_persons_question() {
    // No merge is known: only the Lead says so.
    let (mut w, ids) = begun_before();
    w.idle_day();
    assert_eq!((told_lead(&w, DRY), w.state.waiting().count()), (1, 1));
    // Trying it once more and giving up again is no news for the Lead, and the person is asked again.
    w.by("Lead", FactoryAction::TakeBack { task: ids[0] }).unwrap();
    assert_eq!(w.state.waiting().count(), 0);
    w.by("Lead", FactoryAction::SetAside { task: ids[0], reason: "Its work is on main".into() }).unwrap();
    w.idle_day();
    assert_eq!((told_lead(&w, DRY), w.state.waiting().count()), (1, 1));
    // What the person says is next goes to the Lead.
    w.answer("changes", Some("Now the invoices")).unwrap();
    assert_eq!(told_lead(&w, "Now the invoices"), 1);
    assert!(w.state.plan.met.is_none());
}

#[test]
fn a_ticket_of_the_person_that_is_done_is_no_news_about_the_goal() {
    let (mut w, _) = begun_before();
    w.mirror(vec![mirrored("AB-7", "Testing", TaskState::Testing)]);
    w.tick(1.0);
    w.shrugs();
    assert_eq!(told_lead(&w, DRY), 1);
    w.mirror(vec![mirrored("AB-7", "Done", TaskState::Done)]);
    w.tick(1.0);
    assert_eq!(told_lead(&w, DRY), 1);
}

#[test]
fn a_merge_outside_closes_a_task_once_and_never_under_somebodys_hands() {
    let (mut w, [first, second]) = begun_before();
    w.by("Lead", FactoryAction::TakeBack { task: first }).unwrap();
    w.start_all();
    assert!(w.task(first).lease.is_some());
    merge_outside(&mut w, &[first, second]);
    assert_eq!((w.is(first), w.is(second)), (TaskState::Building, TaskState::Done));
    // Opened again it stays open: the person wants more than what was merged.
    w.you(FactoryAction::Reopen { tasks: vec![second], message: None }).unwrap();
    w.tick(1.0);
    assert!(w.task(second).is_aside() && w.task(second).card.closed.is_none());
    // Once nobody works on the other one, it is what it is.
    w.by("Lead", FactoryAction::SetAside { task: first, reason: "It is merged".into() }).unwrap();
    assert_eq!(w.is(first), TaskState::Done);
}
