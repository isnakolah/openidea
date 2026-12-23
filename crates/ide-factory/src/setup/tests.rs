use super::*;

const DAY: f64 = 86_400_000.0;

fn kinds() -> Vec<FactoryKind> {
    ["web", "game", "service", "library"]
        .map(|id| FactoryKind {
            id: id.into(),
            title: id.into(),
            surface: "browser".into(),
            surface_title: "Browser".into(),
            product_word: "In the app".into(),
            tester_word: "Tester".into(),
            stages: vec!["Idea".into(), "Build".into()],
            prover: "visit".into(),
            pins: true,
            runners: Vec::new(),
        })
        .to_vec()
}

fn host() -> FactoryHost {
    FactoryHost {
        kind: HostKind::ThisComputer,
        name: "here".into(),
        connected: true,
        as_of_ms: 0.0,
        enforces_limits: false,
        note: None,
        uncontained: None,
        machine: None,
    }
}

fn files(setup: &Setup) -> Vec<SetupFile> {
    vec![SetupFile { path: ".openidea/factory/plan.md".into(), text: setup.plan.text.clone(), exists: false }]
}

fn commit(id: &str, subject: &str, day: f64, files: &[&str]) -> CommitFact {
    CommitFact {
        id: format!("{id:0<40}"),
        subject: subject.into(),
        author: "You".into(),
        at_ms: day * DAY,
        files: files.iter().map(|f| (*f).into()).collect(),
        landed: true,
        refs: refs(subject),
        closes: closes(subject),
        ..Default::default()
    }
}

fn issue(label: &str, title: &str, open: bool) -> TicketFact {
    TicketFact {
        provider: "GitHub".into(),
        label: label.into(),
        title: title.into(),
        state: if open { "Open" } else { "Closed" }.into(),
        open,
        done: !open,
        ..Default::default()
    }
}

fn session(id: &str, title: &str, day: f64, files: &[&str]) -> SessionFact {
    SessionFact {
        id: id.into(),
        provider: "Claude Code".into(),
        title: title.into(),
        from_ms: day * DAY - 1_000_000.0,
        to_ms: day * DAY,
        files: files.iter().map(|f| (*f).into()).collect(),
        transcript: true,
        ..Default::default()
    }
}

fn review(evidence: Evidence) -> Review {
    let kinds = kinds();
    let start = SetupStart { idea: None, kind: None, sources: None, host: None };
    let mut r = Review::new(&start, host(), Machine::default(), &kinds).unwrap();
    r.evidence = evidence;
    r.conclude(&Rules { kinds: &kinds, files: &files });
    r
}

fn edit(r: &mut Review, e: SetupEdit) {
    let kinds = kinds();
    let revision = r.setup.revision;
    r.edit(revision, e, &Rules { kinds: &kinds, files: &files }).unwrap();
}

fn card<'a>(r: &'a Review, title: &str) -> &'a FoundTask {
    r.setup.found.iter().find(|f| f.title == title).unwrap_or_else(|| panic!("no {title}: {:#?}", r.setup.found))
}

#[test]
fn delivery_is_not_verification() {
    let mut tested = session("s1", "Deposit rules", 3.0, &["src/payments/rules.ts"]);
    tested.tests = Some(12);
    let r = review(Evidence {
        commits: vec![
            commit("a1", "feat(auth): staff sign-in", 1.0, &["src/auth/login.ts"]),
            commit("a2", "Deposit rules", 3.0, &["src/payments/rules.ts"]),
        ],
        sessions: vec![tested],
        ..Default::default()
    });
    assert_eq!(card(&r, "Staff sign-in").state, FoundState::Delivered);
    let rules = card(&r, "Deposit rules");
    assert_eq!(rules.state, FoundState::Verified);
    assert!(rules.origin.contains("12 passing tests recorded"), "{}", rules.origin);
}

#[test]
fn a_test_run_before_the_last_change_proves_nothing() {
    let mut tested = session("s1", "Deposit rules", 3.0, &["src/pay.ts"]);
    tested.tests = Some(4);
    tested.commits = vec!["a100000".into(), "a200000".into()];
    let r = review(Evidence {
        commits: vec![commit("a1", "Rules", 3.0, &["src/pay.ts"]), commit("a2", "Change rules", 9.0, &["src/pay.ts"])],
        sessions: vec![tested],
        ..Default::default()
    });
    assert_eq!(card(&r, "Deposit rules").state, FoundState::Delivered);
}

#[test]
fn a_conversation_without_work_is_only_an_idea() {
    let r = review(Evidence { sessions: vec![session("s1", "Maybe a loyalty card", 1.0, &[])], ..Default::default() });
    let idea = card(&r, "Maybe a loyalty card");
    assert!(!idea.accepted);
    assert_eq!(idea.state, FoundState::ToDo);
    assert!(r.setup.plan.in_scope.is_empty());
}

#[test]
fn sources_that_disagree_are_shown_with_both_sides() {
    let mut work = commit("b1", "Photos on the menu", 4.0, &["src/menu/a.ts"]);
    work.landed = false;
    work.branch = Some("menu-photos".into());
    let r = review(Evidence {
        commits: vec![commit("a1", "Table plan. Closes #27", 2.0, &["src/plan.ts"]), work],
        tickets: vec![
            issue("#27", "Table plan drag", true),
            TicketFact { branch: Some("menu-photos".into()), ..issue("#30", "Menu photos", false) },
        ],
        worktrees: vec![WorktreeFact {
            name: "tft-menu".into(),
            branch: Some("menu-photos".into()),
            dirty: vec!["src/menu/a.ts".into()],
            ..Default::default()
        }],
        ..Default::default()
    });
    let about = |id: &str| r.setup.corrections.iter().find(|c| c.id.starts_with(id)).unwrap();
    let finished = about("finished:");
    assert!(finished.evidence.iter().any(|l| l.contains("still open")));
    assert!(finished.evidence.iter().any(|l| l.contains("a100000")));
    let closed = about("closed:");
    assert!(closed.evidence.iter().any(|l| l.contains("closed")));
    assert!(closed.evidence.iter().any(|l| l.contains("uncommitted")), "{:?}", closed.evidence);
    assert_eq!(r.setup.untouched.len(), 1);
}

#[test]
fn corrections_survive_another_reading_and_can_be_taken_back() {
    let evidence = Evidence {
        commits: vec![
            commit("a1", "feat(home): home page hero", 1.0, &["src/home/a.ts", "src/home/b.ts"]),
            commit("a2", "feat(landing): landing hero", 2.0, &["src/home/a.ts", "src/home/b.ts"]),
        ],
        ..Default::default()
    };
    let mut r = review(evidence);
    let merge = r.setup.corrections.iter().find(|c| c.kind == CorrectionKind::Merge).unwrap().id.clone();
    assert_eq!(r.setup.found.len(), 2);
    edit(&mut r, SetupEdit::Correct { correction: merge.clone(), apply: Some(true) });
    assert_eq!(r.setup.found.len(), 1);
    assert_eq!(r.setup.found[0].commits.len(), 2);

    // Another reading finds more; the answer stays and no card comes back.
    r.evidence.commits.push(commit("a3", "feat(menu): prices", 3.0, &["src/menu/p.ts"]));
    let kinds = kinds();
    r.conclude(&Rules { kinds: &kinds, files: &files });
    assert_eq!(r.setup.found.len(), 2);

    edit(&mut r, SetupEdit::Correct { correction: merge, apply: Some(false) });
    assert_eq!(r.setup.found.len(), 3);
    assert_eq!(r.edits.len(), 1);
}

#[test]
fn an_older_revision_is_refused_and_changes_nothing() {
    let kinds = kinds();
    let rules = Rules { kinds: &kinds, files: &files };
    let mut r = review(Evidence { commits: vec![commit("a1", "One", 1.0, &["a/b.ts"])], ..Default::default() });
    let read = r.setup.revision;
    let limits = Limits { spend_usd: Some(60.0), ..r.setup.limits.clone() };
    edit(&mut r, SetupEdit::SetLimits { limits });
    let before = r.clone();
    let id = r.setup.found[0].id.clone();
    let refused = r.edit(read, SetupEdit::Accept { task: id, accepted: false }, &rules).unwrap_err();
    assert_eq!(refused.kind, ErrorKind::OutOfSync);
    assert_eq!(r, before);
    assert_eq!(r.acceptable(read).unwrap_err().kind, ErrorKind::OutOfSync);
    assert!(r.acceptable(r.setup.revision).is_ok());
    r.accepted_ms = Some(1.0);
    assert!(r.acceptable(r.setup.revision).is_err(), "accepted once");
}

#[test]
fn an_uncertain_commit_must_be_answered_when_it_touches_open_work() {
    let mut r = review(Evidence {
        commits: vec![
            commit("a1", "Menu page #12", 1.0, &["src/menu/Menu.tsx"]),
            commit(
                "7c",
                "Load images only when they are on screen",
                3.0,
                &["src/menu/Photo.tsx", "src/layout/Image.tsx"],
            ),
        ],
        tickets: vec![issue("#12", "Menu with prices", true)],
        sessions: vec![SessionFact {
            refs: vec!["#12".into()],
            ..session("s", "Menu page", 1.0, &["src/menu/Menu.tsx"])
        }],
        ..Default::default()
    });
    let c = r.setup.corrections[0].clone();
    assert_eq!((c.kind, c.required), (CorrectionKind::Attach, true));
    assert!(c.evidence.iter().any(|l| l.contains("src/layout/Image.tsx")));
    assert!(r.acceptable(r.setup.revision).is_err());
    // "Not Sure" is an answer: the commit stays unlinked and the factory may start.
    edit(&mut r, SetupEdit::Unsure { correction: c.id.clone() });
    assert!(r.acceptable(r.setup.revision).is_ok());
    assert!(r.setup.corrections[0].unsure && r.setup.corrections[0].answer.is_none());
    assert!(r.setup.plan.text.contains("For the Lead to find out first"));
    assert_eq!(card(&r, "Menu with prices").commits.len(), 1);
    edit(&mut r, SetupEdit::Correct { correction: c.id, apply: Some(true) });
    assert_eq!(card(&r, "Menu with prices").commits.len(), 2);
    assert!(!r.setup.corrections[0].unsure);
    let again = r.setup.corrections[0].id.clone();
    edit(&mut r, SetupEdit::Correct { correction: again, apply: None });
    assert!(r.acceptable(r.setup.revision).is_err(), "open again");
}

#[test]
fn the_person_corrects_on_their_own() {
    let kinds = kinds();
    let rules = Rules { kinds: &kinds, files: &files };
    let mut r = review(Evidence {
        commits: vec![
            commit("a1", "feat(home): hero", 1.0, &["src/home/a.ts"]),
            commit("b2", "feat(menu): prices", 2.0, &["src/menu/p.ts"]),
            commit("c3", "feat(auth): staff sign-in", 3.0, &["src/auth/l.ts"]),
        ],
        ..Default::default()
    });
    let id = |r: &Review, title: &str| card(r, title).id.clone();
    let (hero, prices, sign_in) = (id(&r, "Hero"), id(&r, "Prices"), id(&r, "Staff sign-in"));
    let own = |kind, tasks: &[&String], note: &str| SetupEdit::Propose {
        kind,
        tasks: tasks.iter().map(|t| (*t).clone()).collect(),
        note: note.into(),
    };
    let revision = r.setup.revision;
    for wrong in [
        own(CorrectionKind::Merge, &[&hero], ""),
        own(CorrectionKind::Split, &[&hero], " "),
        own(CorrectionKind::Attach, &[&hero], "fffffff"),
        own(CorrectionKind::Drop, &[&"nothing".to_owned()], ""),
    ] {
        assert_eq!(r.edit(revision, wrong, &rules).unwrap_err().kind, ErrorKind::InvalidInput);
    }

    edit(&mut r, own(CorrectionKind::Who, &[&sign_in], "Ada"));
    assert_eq!(card(&r, "Staff sign-in").who, "Ada");
    edit(&mut r, own(CorrectionKind::Drop, &[&sign_in], "never used"));
    assert!(!card(&r, "Staff sign-in").accepted);
    edit(&mut r, own(CorrectionKind::Attach, &[&hero], "b200000"));
    assert_eq!((card(&r, "Hero").commits.len(), card(&r, "Prices").commits.len()), (2, 0));
    edit(&mut r, own(CorrectionKind::Split, &[&hero], "Hero photo\nHero text"));
    assert_eq!(r.setup.found.len(), 5);
    assert!(card(&r, "Hero text").partial);

    edit(&mut r, own(CorrectionKind::Merge, &[&hero, &prices], ""));
    assert_eq!(r.setup.found.len(), 4);
    let merge = r.setup.corrections.iter().find(|c| c.kind == CorrectionKind::Merge).unwrap().id.clone();
    // Taken back, then made again.
    edit(&mut r, SetupEdit::Correct { correction: merge, apply: Some(false) });
    assert_eq!(r.setup.found.len(), 5);
    edit(&mut r, own(CorrectionKind::Merge, &[&hero, &prices], ""));
    assert_eq!(r.setup.found.len(), 4);
}

#[test]
fn an_added_folder_is_a_source_of_its_own() {
    let mut r = review(Evidence::default());
    edit(&mut r, SetupEdit::AddSource { path: "../notes".into() });
    let id = "added:../notes";
    assert_eq!(r.source(id).map(|s| (s.title.clone(), s.state)), Some(("../notes".into(), SourceState::Waiting)));
    let own = DocFact { path: "README.md".into(), ..Default::default() };
    r.evidence.docs = vec![own, DocFact { path: "plan.md".into(), from: id.into(), ..Default::default() }];
    r.evidence.forget(source::DOCS);
    assert_eq!(r.evidence.docs.len(), 1);
    edit(&mut r, SetupEdit::Skip { source: id.into() });
    assert!(r.evidence.docs.is_empty());
    let kinds = kinds();
    let refused = r.edit(
        r.setup.revision,
        SetupEdit::AddSource { path: "x/.env".into() },
        &Rules { kinds: &kinds, files: &files },
    );
    assert!(refused.is_err());
}

#[test]
fn a_half_done_review_continues_after_a_restart() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("setup.json");
    assert!(Review::load(&file).unwrap().is_none());
    let mut r = review(Evidence { commits: vec![commit("a1", "One", 1.0, &["a/b.ts"])], ..Default::default() });
    edit(&mut r, SetupEdit::SetKind { kind: "service".into() });
    r.setup.reading = true;
    r.source(source::SESSIONS).unwrap().state = SourceState::Reading;
    r.save(&file).unwrap();
    let mut back = Review::load(&file).unwrap().unwrap();
    assert!(!back.setup.reading);
    assert_eq!(back.source(source::SESSIONS).unwrap().state, SourceState::Waiting);
    assert_eq!(back.setup.kind.id, "service");
    assert_eq!(back.setup.found, r.setup.found);
    std::fs::write(&file, "{").unwrap();
    assert!(Review::load(&file).is_err());
}

#[test]
fn a_skipped_source_leaves_nothing_behind() {
    let mut r = review(Evidence {
        commits: vec![commit("a1", "One", 1.0, &["a/b.ts"])],
        tickets: vec![issue("#1", "From GitHub", true)],
        ..Default::default()
    });
    edit(&mut r, SetupEdit::Skip { source: source::GITHUB.into() });
    assert!(r.setup.found.iter().all(|f| f.title != "From GitHub"));
    assert_eq!(r.source(source::GITHUB).unwrap().state, SourceState::Skipped);
}

#[test]
fn an_agent_can_only_say_what_the_evidence_has() {
    let r = review(Evidence {
        commits: vec![commit("a1b2c3d", "feat(menu): prices", 1.0, &["src/menu/p.ts"])],
        ..Default::default()
    });
    let id = r.setup.found[0].id.clone();
    let answer = format!(
        r#"Here: {{"what": {{"text": "A menu.", "evidence": ["a1b2c3d"]}},
        "users": {{"text": "Millions of guests.", "evidence": ["nowhere"]}},
        "names": [{{"card": "{id}", "title": "Menu prices"}}, {{"card": "x", "title": "Made up"}}],
        "merges": [{{"cards": ["{id}", "x"], "why": "same"}}],
        "questions": [{{"question": "One option?", "options": ["Yes"]}}]}}"#
    );
    let u = understand(&answer, &r.evidence, &r.setup.found).unwrap();
    assert_eq!(u.what.as_ref().unwrap().evidence, ["a1b2c3d"]);
    assert!(u.users.is_none());
    assert_eq!(u.names.len(), 1);
    assert!(u.merges.is_empty() && u.questions.is_empty());
    assert!(understand("no json", &r.evidence, &r.setup.found).is_err());
}

#[test]
fn a_new_idea_gets_a_kind_and_at_most_three_questions() {
    let kinds = kinds();
    let start = |idea: &str| SetupStart { idea: Some(idea.into()), kind: None, sources: None, host: None };
    for (idea, kind) in [
        ("A booking site for a small restaurant", "web"),
        ("A platformer where you collect coins", "game"),
        ("An API that sends receipts", "service"),
        ("A notes command that keeps short notes in a file", "library"),
    ] {
        let mut r = Review::new(&start(idea), host(), Machine::default(), &kinds).unwrap();
        r.conclude(&Rules { kinds: &kinds, files: &files });
        assert_eq!(r.setup.kind.id, kind);
        assert!(!r.setup.questions.is_empty() && r.setup.questions.len() <= 3);
        assert_eq!(r.setup.plan.outcome, idea);
    }
}

#[test]
fn a_usual_question_is_not_asked_of_an_idea_an_agent_read() {
    let kinds = kinds();
    let idea = Some("A game played with the arrow keys".into());
    let start = SetupStart { idea, kind: None, sources: None, host: None };
    let mut r = Review::new(&start, host(), Machine::default(), &kinds).unwrap();
    r.understood = Understood { wants: vec!["I can steer with the arrow keys.".into()], ..Default::default() };
    r.conclude(&Rules { kinds: &kinds, files: &files });
    assert!(r.setup.questions.is_empty(), "{:?}", r.setup.questions);
}

#[test]
fn an_agent_picks_the_kind_only_when_the_person_left_it_open() {
    let kinds = kinds();
    let picked = |chosen: Option<&str>| {
        let start = SetupStart {
            idea: Some("A fox that jumps over logs".into()),
            kind: chosen.map(str::to_owned),
            sources: None,
            host: None,
        };
        let mut r = Review::new(&start, host(), Machine::default(), &kinds).unwrap();
        let asked = understanding_prompt(&r, &kinds).contains("by its first word: ");
        r.understood = understand(r#"{"kind": "game"}"#, &r.evidence, &[]).unwrap();
        r.conclude(&Rules { kinds: &kinds, files: &files });
        (asked, r.setup.kind.id)
    };
    assert_eq!(picked(None), (true, "game".to_owned()));
    assert_eq!(picked(Some("web")), (false, "web".to_owned()));
}

#[test]
fn a_refresh_says_what_changed() {
    let before = [issue("#29", "Email", true), issue("#30", "Same", true)];
    let now = [issue("#29", "Email", false), issue("#30", "Same", true), issue("#31", "New one", true)];
    let changes = ticket_changes(&before, &now, &[(47, "#29".into())], 5.0);
    assert_eq!(changes.len(), 2);
    assert_eq!((changes[0].task, changes[0].text.as_str()), (Some(47), "GitHub #29 went from Open to Closed"));
    assert!(changes[1].text.contains("is new"));
}

#[test]
fn a_project_on_azure_devops_suggests_landing_by_pull_request() {
    let plain = review(Evidence::default());
    assert_eq!(plain.setup.delegation.landing, LandingMode::Merge);
    let project = ProjectFacts { pull_requests: true, ..Default::default() };
    let mut r = review(Evidence { project, ..Default::default() });
    assert_eq!(r.setup.delegation.landing, LandingMode::PullRequest { target: None });
    // Only a suggestion: the person changes it like the rest of the delegation.
    let mut delegation = r.setup.delegation.clone();
    delegation.landing = LandingMode::Merge;
    edit(&mut r, SetupEdit::SetDelegation { delegation });
    assert_eq!(r.setup.delegation.landing, LandingMode::Merge);
}
