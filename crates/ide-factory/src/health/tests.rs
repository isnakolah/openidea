use super::*;
use crate::limits::fixture::{T0, message, state, task};

const HOUR: f64 = 60.0 * MINUTE;

fn candidate(letter: &str, at_ms: f64, failed: Option<&str>) -> Candidate {
    Candidate {
        letter: letter.into(),
        round: 1,
        commit: letter.into(),
        base: String::new(),
        branch: "b".into(),
        by: "Builder-1".into(),
        at_ms,
        files: 1,
        added: 1,
        removed: 0,
        state: if failed.is_some() { CandidateState::Returned } else { CandidateState::Integrated },
        note: failed.map(Into::into),
    }
}

/// A finished task that came back for each of `failed` before it passed, an hour apart.
fn built(s: &mut State, id: u32, started: f64, failed: &[&str]) {
    let mut t = task(id, TaskSize::Small);
    t.started_ms = Some(started);
    t.may_touch = vec![format!("src/{id}/**")];
    let all = failed.iter().map(|f| Some(*f)).chain([None]);
    let hourly = |(i, (f, l)): (usize, (Option<&str>, &str))| candidate(l, started + i as f64 * HOUR, f);
    t.candidates = all.zip(["A", "B", "C", "D"]).enumerate().map(hourly).collect();
    t.card.returns = failed.len() as u32;
    t.card.state = TaskState::Done;
    t.done_ms = Some(started + 5.0 * HOUR);
    s.tasks.insert(id, t);
}

fn grant(s: &mut State, task: u32, target: &str, by: &str, state: GrantState) {
    let n = s.grants.len();
    s.grants.push(Grant {
        id: format!("g{n}"),
        task,
        by: "Builder-1".into(),
        action: "Edit".into(),
        target: target.into(),
        why: String::new(),
        until: "until handoff".into(),
        state,
        asked_ms: T0 + n as f64 * HOUR,
        answered_ms: Some(T0 + n as f64 * HOUR + MINUTE),
        ended_ms: None,
        answered_by: Some(by.into()),
        note: Some("Use the API instead.".into()),
        used: None,
        revision: 1,
    });
}

/// A task handed to a Tester who picked it up `minutes` later.
fn waited(s: &mut State, id: u32, at_ms: f64, minutes: f64) {
    built(s, id, at_ms - HOUR, &[]);
    let mut m = message(&format!("m{id}"), Some(id), "Factory", "@Tester", at_ms);
    m.deliveries.push(Delivery {
        id: format!("d{id}"),
        to: "Tester".into(),
        member: None,
        state: DeliveryState::PickedUp,
        at_ms: at_ms + minutes * MINUTE,
        reason: None,
        answer: None,
        attempts: 1,
    });
    s.messages.push(m);
}

const NOW: f64 = T0 + 2.0 * DAY;

fn kinds(s: &State) -> Vec<HealthKind> {
    open(s, NOW).into_iter().map(|f| f.pattern.kind).collect()
}

const EDGE: &str = "Tested at each edge of a range it changes";

#[test]
fn the_same_failure_in_three_tasks_asks_for_a_check() {
    let mut s = state();
    built(&mut s, 1, T0, &[EDGE]);
    built(&mut s, 2, T0 + HOUR, &["It opens and Tested at each edge of the range"]);
    built(&mut s, 3, T0, &["Prices are rounded"]);
    built(&mut s, 4, T0, &[]);
    assert!(kinds(&s).is_empty(), "two tasks are no pattern");

    built(&mut s, 5, T0 + 3.0 * HOUR, &[EDGE]);
    let all = open(&s, NOW);
    let [found] = all.as_slice() else { panic!("{all:?}") };
    let shown = &found.suggestion;
    let HealthAbout::SameFailure { check, said, .. } = &shown.about else { panic!("{:?}", shown.about) };
    assert_eq!((check.as_str(), said.as_str()), (EDGE, "It opens and Tested at each edge of the range"));
    assert_eq!((shown.fix, shown.times, shown.since_ms), (HealthFixKind::Check, 3, T0));
    assert_eq!((shown.tasks.as_slice(), &shown.counted), ([1, 2, 5].as_slice(), &part(3, 5)));
    assert_eq!(shown.evidence.len(), 3);
    assert!(shown.evidence[0].at_ms > shown.evidence[2].at_ms, "the newest first");
    let Fix::Check { text, paths } = &found.fix else { panic!("{:?}", found.fix) };
    assert_eq!((text.as_str(), paths.len()), (EDGE, 3));

    // They had that check already: a rule is told before the work begins instead.
    s.ledger.checks.push(crate::retro::StandingCheck { id: "c".into(), text: EDGE.into(), paths: vec![] });
    assert!(matches!(open(&s, NOW)[0].fix, Fix::Rule { .. }));
    // What happened long ago is over.
    assert!(open(&s, NOW + WINDOW + DAY).is_empty());
}

#[test]
fn what_was_nobodys_fault_is_no_failure() {
    let mut s = state();
    for id in 1..=4 {
        built(&mut s, id, T0, &[ASKED]);
        built(&mut s, id + 4, T0, &["Something else landed first: menu.ts"]);
    }
    assert!(kinds(&s).is_empty());
}

#[test]
fn tasks_that_come_back_twice_ask_for_a_rule_or_a_skill_less() {
    let mut s = state();
    built(&mut s, 1, T0, &["The basket is empty", "Prices are rounded"]);
    built(&mut s, 2, T0, &["The menu opens"]);
    assert!(kinds(&s).is_empty(), "one task is only that task");
    built(&mut s, 2, T0, &["The menu opens", "Photos load"]);
    let found = open(&s, NOW).remove(0);
    assert_eq!((found.pattern.kind, found.suggestion.times), (HealthKind::SentBack, 4));
    assert!(matches!(found.fix, Fix::Rule { .. }));

    let skill = |used_by: Vec<u32>| Skill {
        id: "project:quick".into(),
        name: "quick".into(),
        description: String::new(),
        source: SkillSource::Project,
        folder: "quick".into(),
        roles: vec![Role::Builder],
        digest: "a".into(),
        enabled: true,
        by_name_only: false,
        collides_with: vec![],
        update: None,
        versions: vec![],
        unsupported: vec![],
        used_by,
        uses: vec![],
    };
    s.skills = vec![skill(vec![1, 2])];
    assert!(matches!(open(&s, NOW)[0].fix, Fix::Rule { .. }), "nothing passed yet to compare with");
    for id in 3..=5 {
        built(&mut s, id, T0, &[]);
    }
    assert!(matches!(open(&s, NOW)[0].fix, Fix::Skill { .. }));
    s.skills = vec![skill(vec![1, 2, 3])];
    assert!(matches!(open(&s, NOW)[0].fix, Fix::Rule { .. }), "one that passed had it as well");
}

#[test]
fn agents_that_stop_are_told_how_not_to() {
    let mut s = state();
    built(&mut s, 1, T0, &[]);
    built(&mut s, 2, T0, &[]);
    for _ in 0..3 {
        note(&mut s, T0, IncidentKind::Silent, 1, Some("Builder-1"), "Step 4 of 6: Run the tests");
    }
    assert!(kinds(&s).is_empty(), "one hard task is no pattern");
    note(&mut s, T0 + HOUR, IncidentKind::Stuck, 2, Some("Builder-1"), "The mail server is missing");
    let found = open(&s, NOW).remove(0);
    assert_eq!((found.pattern.kind, found.suggestion.times), (HealthKind::Stopped, 4));
    assert_eq!(found.suggestion.about, HealthAbout::Stopped { silent: 3, stuck: 1, last: None });
    assert!(found.suggestion.told.is_some(), "the words agents are told are shown");
    assert_eq!(found.cause, "An agent fell silent and was started again 3 times and got stuck once.");
}

#[test]
fn long_waits_ask_for_one_more_of_the_role() {
    let mut s = state();
    waited(&mut s, 1, T0, 50.0);
    waited(&mut s, 2, T0 + HOUR, 40.0);
    assert!(kinds(&s).is_empty(), "two tasks waited");
    waited(&mut s, 3, T0 + 1.5 * DAY, 30.0);
    let found = open(&s, NOW).remove(0);
    assert_eq!(found.fix, Fix::Member { role: Role::Tester, count: 2 });
    assert_eq!(found.suggestion.average_ms, Some(40.0 * MINUTE));
    let bars: Vec<f64> = found.suggestion.evidence.iter().filter_map(|e| e.ms).collect();
    assert_eq!(bars.last(), Some(&(30.0 * MINUTE)));
    let about = |s: &State| open(s, NOW).remove(0).suggestion.about;
    assert_eq!(about(&s), HealthAbout::Waiting { role: Role::Tester, count: 1, days: 2, most: 1 });
    waited(&mut s, 4, T0 + 10.0 * MINUTE, 50.0);
    assert_eq!(about(&s), HealthAbout::Waiting { role: Role::Tester, count: 1, days: 1, most: 2 });

    let mut short = state();
    for id in 1..=4 {
        waited(&mut short, id, T0, 5.0);
    }
    assert!(kinds(&short).is_empty(), "starting a Tester takes that long");
    s.team.iter_mut().for_each(|r| r.count = MOST_OF_A_ROLE);
    assert!(kinds(&s).is_empty());
}

#[test]
fn what_the_person_always_allows_need_not_be_asked() {
    let mut s = state();
    grant(&mut s, 1, "flows/menu.http", "You", GrantState::Ended);
    grant(&mut s, 2, "flows/tables/plan.http", "You", GrantState::Used);
    grant(&mut s, 2, "flows/late.http", "Lead", GrantState::Ended);
    assert!(kinds(&s).is_empty(), "the Lead's own answers cost the person nothing");
    grant(&mut s, 3, "flows/waiting.http", "You", GrantState::Ended);
    let found = open(&s, NOW).remove(0);
    assert_eq!(found.fix, Fix::Access { role: Role::Builder, action: "Edit".into(), target: "flows/**".into() });
    assert_eq!(found.suggestion.counted, part(3, 3));
    let before = before(&s, &found.pattern, NOW);
    assert_eq!((before.hits, before.of), (3, 3));

    // Protected things keep coming, and so does what was declined once.
    s.delegation.protected = vec!["flows/tables/**".into()];
    assert!(kinds(&s).is_empty());
    s.delegation.protected.clear();
    grant(&mut s, 4, "flows/pay.http", "You", GrantState::Denied);
    assert!(kinds(&s).is_empty());
}

#[test]
fn a_standing_access_opens_its_place_and_nothing_else() {
    let mut s = state();
    s.members = crate::engine::members_of(&s.team, &s.limits);
    built(&mut s, 1, T0, &[]);
    let rule = |target: &str| Rule {
        id: "r".into(),
        pattern: Pattern::new(HealthKind::Asked, format!("Builder|edit|{target}")),
        fix: Fix::Access { role: Role::Builder, action: "Edit".into(), target: target.into() },
        about: None,
        lesson: None,
        title: String::new(),
        at_ms: T0,
        tasks: vec![],
        before: part(3, 3),
    };
    s.book.health.rules.push(rule("flows/**"));
    assert!(allowed(&s, "Builder-1", 1, "edit", "flows/menu.http"));
    assert!(!allowed(&s, "Tester-1", 1, "edit", "flows/menu.http"));
    assert!(!allowed(&s, "Builder-1", 1, "run", "flows/menu.http"));
    assert!(!allowed(&s, "Builder-1", 1, "edit", "src/menu.ts"));
    assert!(!allowed(&s, "Builder-1", 1, "edit", "flows/../src/menu.ts"));
    s.tasks.get_mut(&1).unwrap().must_not_touch = vec!["flows/pay/**".into()];
    assert!(!allowed(&s, "Builder-1", 1, "edit", "flows/pay/card.http"));
    s.delegation.protected = vec!["flows/rules/**".into()];
    assert!(!allowed(&s, "Builder-1", 1, "edit", "flows/rules/a.http"));
    // Neither the factory's agreement, a secret, nor somebody who is only called like a Builder.
    s.book.health.rules = vec![rule("**")];
    assert!(allowed(&s, "Builder-1", 1, "edit", "src/menu.ts"));
    for target in [".openidea/factory/learned.md", "flows/.env", "/etc/hosts", "**"] {
        assert!(!allowed(&s, "Builder-1", 1, "edit", target), "{target}");
    }
    assert!(!allowed(&s, "Builder-99", 1, "edit", "src/menu.ts"));
    // It is this project's: another one has a record of its own.
    let mut other = state();
    built(&mut other, 1, T0, &[]);
    assert!(!allowed(&other, "Builder-1", 1, "edit", "src/menu.ts"));
}

#[test]
fn a_standing_access_to_a_command_is_to_that_command() {
    let mut s = state();
    s.members = crate::engine::members_of(&s.team, &s.limits);
    built(&mut s, 1, T0, &[]);
    let fix =
        |action: &str, target: &str| Fix::Access { role: Role::Builder, action: action.into(), target: target.into() };
    let stands = |s: &mut State, fix: Fix, action: &str, target: &str| {
        s.book.health.rules = vec![Rule {
            id: "r".into(),
            pattern: Pattern::new(HealthKind::Asked, ""),
            fix,
            about: None,
            lesson: None,
            title: String::new(),
            at_ms: T0,
            tasks: vec![],
            before: part(3, 3),
        }];
        allowed(s, "Builder-1", 1, action, target)
    };
    let seed = "npm run seed";
    assert!(stands(&mut s, fix("Run", seed), "run", seed));
    for (action, target) in [("run", "npm run seed -- --all"), ("run", "npm run"), ("read", seed), ("edit", seed)] {
        assert!(!stands(&mut s, fix("Run", seed), action, target), "{action} {target}");
    }
    // What leaves this computer keeps coming to the person, whatever it is called.
    let copy = "scp build.zip files:";
    assert!(!stands(&mut s, fix("Run", copy), "run", copy));
    assert!(!stands(&mut s, fix("Start", copy), "start", copy));
}

#[test]
fn what_is_always_declined_is_said_beforehand() {
    let mut s = state();
    grant(&mut s, 1, "infra/main.tf", "Lead", GrantState::Denied);
    grant(&mut s, 2, "infra/main.tf", "Lead", GrantState::Denied);
    assert!(kinds(&s).is_empty());
    grant(&mut s, 3, "infra/main.tf", "Lead", GrantState::Denied);
    let found = open(&s, NOW).remove(0);
    let Fix::Rule { text, .. } = &found.fix else { panic!("{:?}", found.fix) };
    assert!(text.contains("infra/main.tf") && text.contains("Use the API instead."), "{text}");
    grant(&mut s, 4, "infra/main.tf", "Lead", GrantState::Ended);
    assert!(kinds(&s).is_empty(), "it depends on the task");
}

#[test]
fn a_tool_that_keeps_failing_is_looked_at_first() {
    let mut s = state();
    built(&mut s, 1, T0, &[]);
    let refused = "Connection refused on port 5433";
    note(&mut s, T0, IncidentKind::Environment, 1, Some("Tester-1"), refused);
    note(&mut s, T0, IncidentKind::Environment, 1, Some("Tester-1"), "The browser did not start");
    note(&mut s, T0, IncidentKind::Environment, 1, Some("Tester-1"), refused);
    assert!(kinds(&s).is_empty());
    note(&mut s, T0, IncidentKind::Environment, 1, Some("Tester-1"), "psql: connection refused, port 5433");
    let found = open(&s, NOW).remove(0);
    assert_eq!((found.pattern.kind, found.suggestion.times), (HealthKind::Tool, 3));
    // It is over: the factory dealt with both by itself.
    let health = look(&s, &[T0 - DAY, T0 + DAY], NOW).unwrap();
    assert_eq!(health.repairs.iter().map(|r| r.at_ms.len()).sum::<usize>(), 4);
    assert!(health.repairs.iter().all(|r| r.kind == HealthRepairKind::Environment && r.role == Some(Role::Tester)));
    assert_eq!(health.repairs.len(), 2);
}

#[test]
fn before_and_since_are_counted_apart() {
    let mut s = state();
    for id in 1..=3 {
        built(&mut s, id, T0, &[EDGE]);
    }
    built(&mut s, 4, T0, &[]);
    let pattern = open(&s, NOW).remove(0).pattern;
    let stood = before(&s, &pattern, NOW);
    assert_eq!((stood.hits, stood.of), (3, 4));
    // One that began before the rule says nothing about it, whenever it ends.
    built(&mut s, 5, NOW - 30.0 * MINUTE, &["It opens", EDGE]);
    built(&mut s, 6, NOW + HOUR, &[]);
    built(&mut s, 7, NOW + HOUR, &[EDGE]);
    let since = measure(&s, &pattern, NOW, NOW + DAY, true);
    assert_eq!((since.hits, since.of), (1, 2));
}

#[test]
fn the_numbers_of_a_week_add_up() {
    let mut s = state();
    built(&mut s, 1, T0, &[EDGE]);
    waited(&mut s, 2, T0 + DAY, 30.0);
    note(&mut s, T0 + DAY, IncidentKind::Silent, 2, Some("Builder-1"), "The start");
    let mut d = crate::limits::fixture::decision("d", DecisionKind::Result);
    d.asked_ms = T0;
    s.decisions.push(d);
    let edges = [T0 - HOUR, T0 + 12.0 * HOUR, T0 + 2.0 * DAY, T0 + 3.0 * DAY];
    let h = look(&s, &edges, NOW).unwrap();
    assert_eq!((h.total.done, h.total.first_time, h.total.judged, h.total.sent_back), (2, 1, 2, 1));
    assert_eq!((h.total.restarts, h.total.asked, h.total.waits), (1, 1, 1));
    assert_eq!(h.total.longest_wait_ms, 30.0 * MINUTE);
    assert_eq!(h.parts.iter().map(|p| p.done).collect::<Vec<_>>(), [1, 1, 0]);
    assert!(!h.kept && h.kept_in == ".openidea/factory/learned.md");
    assert!(look(&s, &[T0], NOW).is_err() && look(&s, &[T0, T0], NOW).is_err());
}

#[test]
fn a_book_from_before_health_opens() {
    let mut old = serde_json::to_value(state()).unwrap();
    let book = old["book"].as_object_mut().unwrap();
    assert!(book.remove("health").is_some());
    let back: State = serde_json::from_value(old).unwrap();
    assert_eq!(back.book.health, Kept::default());
    assert!(look(&back, &[T0, T0 + DAY], NOW).unwrap().suggestions.is_empty());
}

#[test]
fn the_incidents_that_are_kept_are_bounded() {
    let mut s = state();
    for _ in 0..INCIDENTS + 5 {
        note(&mut s, T0, IncidentKind::Silent, 1, None, "The start");
    }
    assert_eq!((s.book.health.incidents.len(), s.book.health.noted as usize), (INCIDENTS, INCIDENTS + 5));
}

#[test]
fn answers_an_earlier_version_wrote_do_not_keep_the_record_shut() {
    let mut old = serde_json::to_value(state()).unwrap();
    old["book"]["health"] = serde_json::json!({
        "incidents": [], "noted": 3, "waiting": ["x"], "told": [], "seen": 4,
        "rules": [{
            "id": "r", "pattern": { "kind": "asked", "subject": "Builder|edit|flows/**" },
            "fix": { "type": "access", "role": "builder", "action": "Edit", "target": "flows/**" },
            "lesson": null, "title": "Let every Builder edit flows/** without asking", "atMs": 1.0, "tasks": [],
            "before": { "hits": 3, "of": 3, "ms": null },
        }],
        "answers": [{
            "pattern": { "kind": "waiting", "subject": "Tester" }, "refused": false, "atMs": 1.0,
            "suggestion": { "id": "waiting-1", "kind": "waiting", "title": "Finished work waits for a Tester" },
        }],
    });
    let back: State = serde_json::from_value(old).unwrap();
    assert!(back.book.health.answers.is_empty());
    let shown = look(&back, &[T0, T0 + DAY], NOW).unwrap();
    assert_eq!((shown.rules[0].about.as_ref(), shown.rules[0].title.contains("flows/**")), (None, true));
}

#[test]
fn a_record_from_before_the_names_opens_and_a_broken_rule_costs_only_itself() {
    let mut s = state();
    let rule = |id: &str| Rule {
        id: id.into(),
        pattern: Pattern::new(HealthKind::Asked, "Builder|edit|flows/**"),
        fix: Fix::Access { role: Role::Builder, action: "Edit".into(), target: "flows/**".into() },
        about: None,
        lesson: None,
        title: "Let every Builder edit flows/** without asking".into(),
        at_ms: T0,
        tasks: vec![1],
        before: part(3, 3),
    };
    s.book.health.rules = vec![rule("a"), rule("b")];
    s.book.health.removed = vec![rule("c"), rule("d")];
    let mut old = serde_json::to_value(&s).unwrap();
    let health = old["book"]["health"].as_object_mut().unwrap();
    for field in ["proposals", "settled", "words", "ignore", "left"] {
        assert!(health.remove(field).is_some(), "{field}");
    }
    let back: State = serde_json::from_value(old.clone()).unwrap();
    assert_eq!(back.book.health, s.book.health);
    let shown = rules(&back, NOW).remove(0);
    assert_eq!((shown.group, shown.reworded_ms), (Some(RuleGroup::Hands), None));
    assert_eq!(
        shown.text.as_deref(),
        Some("Builders may edit `flows/**` without asking. Everything else outside the task still needs an answer.")
    );

    old["book"]["health"]["rules"][0]["fix"] = serde_json::json!({ "type": "somethingNew" });
    old["book"]["health"]["removed"][1] = serde_json::json!("nothing");
    old["book"]["health"]["proposals"] = serde_json::json!([{ "id": "p" }]);
    let back: State = serde_json::from_value(old).unwrap();
    let ids = |all: &[Rule]| all.iter().map(|r| r.id.clone()).collect::<Vec<_>>();
    assert_eq!((ids(&back.book.health.rules), ids(&back.book.health.removed)), (vec!["b".into()], vec!["c".into()]));
    assert!(back.book.health.proposals.is_empty());
}

/// One more hand-over of a task, with the files the Committer left out of it as made by a trial.
fn left(s: &mut State, id: u32, letter: &str, at_ms: f64, files: &[&str]) {
    s.tasks.entry(id).or_insert_with(|| task(id, TaskSize::Small));
    crate::engine::scenarios::with_sheet(s, id);
    let sheet = s.tasks.get_mut(&id).unwrap().sheet.as_mut().unwrap();
    (sheet.candidate, sheet.at_ms) = (Some(letter.into()), at_ms);
    let mut one = sheet.left.iter().find(|f| f.reason == LeftReason::Made).unwrap().clone();
    sheet.left.retain(|f| f.reason != LeftReason::Made);
    for file in files {
        one.file.path = (*file).into();
        sheet.left.push(one.clone());
    }
    note_left(s, at_ms);
    let once = s.book.health.clone();
    note_left(s, at_ms);
    assert_eq!(s.book.health, once, "one hand-over counts once");
}

#[test]
fn what_is_left_out_each_time_can_be_ignored() {
    let mut s = state();
    left(&mut s, 1, "A", T0, &["test-results/late/refused-order.png", "test-results/trace.zip"]);
    left(&mut s, 2, "A", T0 + HOUR, &["test-results/menu.png"]);
    left(&mut s, 2, "B", T0 + 2.0 * HOUR, &["test-results/menu.png"]);
    assert!(kinds(&s).is_empty(), "two tasks, three hand-overs");

    left(&mut s, 3, "A", T0 + 3.0 * HOUR, &["test-results/plan.png"]);
    let found = open(&s, NOW).remove(0);
    let shown = &found.suggestion;
    assert_eq!(shown.about, HealthAbout::LeftOut { pattern: "test-results/".into(), times: 4 });
    assert_eq!(
        (found.fix.clone(), shown.fix),
        (Fix::Ignore { pattern: "test-results/".into() }, HealthFixKind::Ignore)
    );
    assert_eq!((shown.tasks.as_slice(), &shown.counted), ([1, 2, 3].as_slice(), &part(3, 4)));
    let lines: Vec<&str> = shown.evidence.iter().map(|e| e.text.as_str()).collect();
    assert_eq!(lines, ["Left out `plan.png`", "Left out `menu.png`", "Left out `refused-order.png` and 1 more"]);

    // Agreed, it is not offered again; taken back, it is.
    s.book.health.ignore.push("test-results/".into());
    s.book.health.rules.push(Rule {
        id: "r".into(),
        pattern: found.pattern.clone(),
        fix: found.fix.clone(),
        about: None,
        lesson: None,
        title: String::new(),
        at_ms: NOW,
        tasks: vec![],
        before: part(3, 4),
    });
    assert!(kinds(&s).is_empty());
    assert_eq!(crate::engine::rules::to_ignore(&s), ["test-results/"]);
    let sheet = s.tasks.get_mut(&3).unwrap().sheet.as_mut().unwrap();
    sheet.commits[0].subject = "Ignore test-results/".into();
    assert_eq!(crate::engine::rules::to_ignore(&s), ["test-results/"], "it has not landed");
    s.tasks.get_mut(&3).unwrap().card.state = TaskState::Done;
    assert!(crate::engine::rules::to_ignore(&s).is_empty());
    s.book.health.ignore.clear();
    assert_eq!(kinds(&s), [HealthKind::LeftOut]);
    assert!(open(&s, NOW + LEFT_WINDOW).is_empty(), "what happened long ago is over");
}

#[test]
fn one_task_that_leaves_the_same_files_out_five_times_is_enough() {
    let mut s = state();
    for (n, letter) in ["A", "B", "C", "D"].into_iter().enumerate() {
        left(&mut s, 1, letter, T0 + n as f64 * HOUR, &["web/debug.log"]);
    }
    assert!(kinds(&s).is_empty());
    left(&mut s, 1, "E", T0 + 5.0 * HOUR, &["web/debug.log"]);
    assert_eq!(open(&s, NOW)[0].fix, Fix::Ignore { pattern: "*.log".into() });
}

#[test]
fn nothing_the_team_commits_is_ignored() {
    let s = state();
    let committed = BTreeSet::from(["src/build/plan.cs", "logs/keep.log"]);
    let left = BTreeSet::from(["shots/a.png", "shots/b.png", "shots/c.png", "web/debug.log"]);
    let line = |path: &str| ignorable(&s, &committed, &left, path);
    assert_eq!(line("src/build/out.txt").as_deref(), Some("/src/build/out.txt"));
    assert_eq!(line("web/dist/app.js").as_deref(), Some("web/dist/"));
    assert_eq!(line("web/debug.log").as_deref(), Some("/web/debug.log"), "one file says nothing about its folder");
    assert_eq!(line("shots/d.png").as_deref(), Some("shots/"));
    assert_eq!(line("shot.png").as_deref(), Some("/shot.png"));
    assert_eq!(line("odd[1].png"), None);
}
