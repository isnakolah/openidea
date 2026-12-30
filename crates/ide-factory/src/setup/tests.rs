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
        ties: vec![Tie::Author],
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
    let mut r = review(Evidence {
        commits: vec![commit("a1", "One", 1.0, &["a/b.ts"])],
        tickets: vec![issue("#1", "Two prices", true)],
        ..Default::default()
    });
    let read = r.setup.revision;
    let limits = Limits { spend_usd: Some(60.0), ..r.setup.limits.clone() };
    edit(&mut r, SetupEdit::SetLimits { limits });
    let before = r.clone();
    let refused = r.edit(read, SetupEdit::Skip { source: source::DOCS.into() }, &rules).unwrap_err();
    assert_eq!(refused.kind, ErrorKind::OutOfSync);
    assert_eq!(r, before);
    assert_eq!(r.acceptable(read).unwrap_err().kind, ErrorKind::OutOfSync);
    assert!(r.acceptable(r.setup.revision).is_ok());
    r.accept(Some(1.0));
    assert_eq!(r.setup.accepted_ms, Some(1.0));
    assert!(r.acceptable(r.setup.revision).is_err(), "accepted once");
    let id = card(&r, "One").id.clone();
    assert!(r.edit(r.setup.revision, SetupEdit::Accept { task: id, accepted: false }, &rules).is_err());
}

#[test]
fn an_edit_that_names_its_card_is_taken_at_an_older_revision() {
    let kinds = kinds();
    let rules = Rules { kinds: &kinds, files: &files };
    let mut r = review(Evidence {
        commits: vec![commit("a1", "One", 1.0, &["a/b.ts"])],
        tickets: vec![issue("#1", "Two prices", true)],
        ..Default::default()
    });
    let read = r.setup.revision;
    let limits = Limits { spend_usd: Some(60.0), ..r.setup.limits.clone() };
    edit(&mut r, SetupEdit::SetLimits { limits });
    let one = card(&r, "One").id.clone();
    r.edit(read, SetupEdit::Accept { task: one, accepted: false }, &rules).unwrap();
    assert!(!card(&r, "One").accepted);
    assert_eq!(r.setup.limits.spend_usd, Some(60.0), "the edit before it stays");
    assert_eq!(r.acceptable(read).unwrap_err().kind, ErrorKind::OutOfSync);

    let before = r.clone();
    let gone = || "ticket:Jira:ORD-1".to_owned();
    for wrong in [
        SetupEdit::Whose { task: gone(), whose: FoundWhose::Team },
        SetupEdit::First { task: gone() },
        SetupEdit::Order { tasks: vec![gone()], undo_first: None, to_team: None },
        SetupEdit::Same { task: gone(), other: gone() },
        SetupEdit::NotPart { task: gone(), evidence: "session:s1".into() },
        SetupEdit::Accept { task: gone(), accepted: false },
        SetupEdit::Follow { path: "docs/gone.md".into(), on: false },
        SetupEdit::AnswerQuestion { line: "l9".into(), text: "Tests".into() },
    ] {
        assert_eq!(r.edit(read, wrong, &rules).unwrap_err().kind, ErrorKind::NotFound);
    }
    assert_eq!(r, before);
}

#[test]
fn an_uncertain_commit_is_on_its_card_until_somebody_takes_it_off() {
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
    let commits = |r: &Review| card(r, "Menu with prices").commits.len();
    let c = r.setup.corrections[0].clone();
    assert_eq!((c.kind, c.required), (CorrectionKind::Attach, false));
    assert!(c.evidence.iter().any(|l| l.contains("src/layout/Image.tsx")));
    assert!(r.acceptable(r.setup.revision).is_ok(), "it holds nothing up");
    let menu = card(&r, "Menu with prices");
    let row = menu.evidence.iter().find(|e| e.id == "commit:7c00000").unwrap();
    assert_eq!(row.meta.as_deref(), Some("same folder"));
    assert_eq!(commits(&r), 2);

    edit(&mut r, SetupEdit::Unsure { correction: c.id.clone() });
    assert!(r.setup.corrections[0].unsure && r.setup.corrections[0].answer.is_none());
    assert!(r.setup.plan.text.contains("For the Lead to find out first"));
    assert_eq!(commits(&r), 1);
    edit(&mut r, SetupEdit::Correct { correction: c.id.clone(), apply: Some(true) });
    assert_eq!(commits(&r), 2);
    assert!(!r.setup.corrections[0].unsure);
    edit(&mut r, SetupEdit::Correct { correction: c.id, apply: Some(false) });
    assert_eq!(commits(&r), 1);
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
fn the_plan_keeps_what_decided_the_kind() {
    let project = ProjectFacts { kind: "game".into(), kind_from: "game/project.godot".into(), ..Default::default() };
    let mut r = review(Evidence { project, ..Default::default() });
    assert_eq!(r.setup.kind.id, "game");
    assert_eq!(r.setup.kind_from, Some(KindFrom::File { path: "game/project.godot".into() }));
    edit(&mut r, SetupEdit::SetKind { kind: "service".into() });
    assert_eq!(r.setup.kind_from, Some(KindFrom::Person));
    // Reading again leaves the person's word.
    let kinds = kinds();
    r.conclude(&Rules { kinds: &kinds, files: &files });
    assert_eq!((r.setup.kind.id.as_str(), &r.setup.kind_from), ("service", &Some(KindFrom::Person)));
    assert_eq!(review(Evidence::default()).setup.kind_from, None, "nothing said it");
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
    let jira = r.source(source::JIRA).unwrap();
    jira.state = SourceState::Skipped;
    jira.detail = "No commit or session names a Jira ticket, so there is nothing to look up".into();
    r.save(&file).unwrap();
    let mut back = Review::load(&file).unwrap().unwrap();
    assert!(!back.setup.reading);
    assert_eq!(back.source(source::SESSIONS).unwrap().state, SourceState::Waiting);
    assert!(is_offered(back.source(source::JIRA).unwrap()), "it can be added now");
    assert_eq!(back.setup.kind.id, "service");
    assert_eq!(back.setup.found, r.setup.found);
    std::fs::write(&file, "{").unwrap();
    assert!(Review::load(&file).is_err());
}

#[test]
fn a_new_team_keeps_to_the_models_of_the_account_and_the_person_has_the_last_word() {
    let kinds = kinds();
    let mut r = review(Evidence::default());
    assert!(!r.know_models(vec![]), "nobody knows");
    assert!(r.know_models(vec!["claude-opus-5-5".into(), "claude-sonnet-5-5".into()]));
    r.conclude(&Rules { kinds: &kinds, files: &files });
    let model = |r: &Review, role: Role| r.setup.team.iter().find(|t| t.role == role).unwrap().model.clone().unwrap();
    assert_eq!(
        (model(&r, Role::Lead).as_str(), model(&r, Role::Tester).as_str()),
        ("claude-opus-5-5", "claude-sonnet-5-5")
    );
    let pick = r.setup.model_picks.iter().find(|p| p.role == Role::Lead).unwrap();
    assert_eq!((pick.wanted.as_str(), pick.why), ("claude-opus-5-6", ModelPickReason::Family));

    let mut team = r.setup.team.clone();
    team[0].model = Some("claude-sonnet-5-5".into());
    edit(&mut r, SetupEdit::SetTeam { team });
    assert_eq!(model(&r, Role::Lead), "claude-sonnet-5-5");
    assert!(!r.know_models(vec!["claude-opus-5-5".into(), "claude-sonnet-5-5".into()]), "no news");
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
    assert!(leaves_out(&r.setup.sources, source::GITHUB) && !leaves_out(&r.setup.sources, source::JIRA));
}

#[test]
fn a_chosen_branch_changes_nothing_else_and_asks_for_new_proof() {
    let mut r = review(Evidence {
        project: ProjectFacts { branch: "main".into(), here: "daily".into(), ..Default::default() },
        ..Default::default()
    });
    r.source(source::COMMITS).unwrap().state = SourceState::Done;
    r.facts().branch = Some(SetupBranch { main: "main".into(), here: "daily".into(), ahead: 2 });
    r.facts().found_command(SetupCommand::Tests, Some("dotnet test".into()), None);
    r.facts().passed(SetupCommand::Tests, 10.0, Some((3, 3)));
    let mut delegation = r.setup.delegation.clone();
    delegation.auto_land = true;
    edit(&mut r, SetupEdit::SetDelegation { delegation });
    edit(&mut r, SetupEdit::SetBranch { branch: "main".into() });
    assert_eq!(r.facts().tests.state, TryState::Passed, "it is the same one");

    edit(&mut r, SetupEdit::SetBranch { branch: " daily ".into() });
    assert_eq!((r.setup.delegation.branch.as_str(), r.setup.delegation.auto_land), ("daily", true));
    assert_eq!(r.chosen_branch(), Some("daily"));
    let tests = r.facts().tests.clone();
    assert_eq!((tests.state, tests.command.as_deref(), tests.passed), (TryState::NotTried, Some("dotnet test"), None));
    assert_eq!(r.source(source::COMMITS).unwrap().state, SourceState::Waiting);

    // Terms that were opened before the branch was changed.
    let delegation = Delegation { branch: "main".into(), ..r.setup.delegation.clone() };
    edit(&mut r, SetupEdit::SetDelegation { delegation });
    assert_eq!(r.setup.delegation.branch, "daily");
}

#[test]
fn a_source_that_was_left_out_can_be_read_again() {
    let mut r = review(Evidence::default());
    edit(&mut r, SetupEdit::Skip { source: source::GITHUB.into() });
    edit(&mut r, SetupEdit::BringBack { source: source::GITHUB.into() });
    assert!(!leaves_out(&r.setup.sources, source::GITHUB));
    let github = r.source(source::GITHUB).unwrap();
    assert_eq!((github.state, github.detail.as_str()), (SourceState::Waiting, ""));

    // One that could not be used was not left out by anybody.
    let jira = r.source(source::JIRA).unwrap();
    (jira.state, jira.detail) = (SourceState::Skipped, "No Jira site is set for this project".into());
    edit(&mut r, SetupEdit::BringBack { source: source::JIRA.into() });
    assert_eq!(r.source(source::JIRA).unwrap().state, SourceState::Skipped);
}

#[test]
fn only_tickets_that_are_the_persons_or_related_to_them_become_cards() {
    let nobodys = |t: TicketFact| TicketFact { ties: vec![], ..t };
    let merged = |t: TicketFact| TicketFact { open: false, done: true, merged: Some(true), ..t };
    let related = |ties: Vec<Tie>| TicketFact { ties, ..Default::default() }.is_related();
    assert!(TicketFact { mine: true, ..Default::default() }.is_related());
    assert!(TicketFact { asks_review: true, ..Default::default() }.is_related());
    for tie in [Tie::Assigned, Tie::Author, Tie::Reviewer, Tie::Involved, Tie::Following] {
        assert!(related(vec![tie]), "{tie:?}");
    }
    assert!(!related(vec![]), "a ticket nobody has is not the person's");

    let tickets = vec![
        TicketFact { ties: vec![Tie::Involved], ..issue("#1", "Show allergens", true) },
        nobodys(issue("#2", "Split the bill", true)),
        nobodys(issue("#3", "Print receipts", false)),
        issue("#4", "Refund report", false),
        merged(nobodys(pull("#5", "Dark theme", "dark-theme"))),
        merged(pull("#6", "Table plan", "table-plan")),
        TicketFact { assignee: Some("Noor Bakr".into()), ..nobodys(issue("#7", "Opening hours", true)) },
    ];
    let mut facts = SetupFacts::unknown();
    facts.count_tickets("GitHub", &tickets, None);
    let counts = &facts.tickets[0];
    assert_eq!((counts.mine, counts.others, counts.pull_requests), (3, 2, 0), "one for each card, also a finished one");
    facts.count_tickets("GitHub", &tickets, Some(9));
    assert_eq!((facts.tickets[0].mine, facts.tickets[0].others), (1, 8), "of the nine that are open");

    let r = review(Evidence { tickets, ..Default::default() });
    let mut titles: Vec<&str> = r.setup.found.iter().map(|f| f.title.as_str()).collect();
    titles.sort_unstable();
    assert_eq!(titles, ["Refund report", "Show allergens", "Table plan"]);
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
    assert_eq!(r.setup.delegation.steps, WorkSteps::default());
    let delegation = Delegation { steps: WorkSteps::QUICK, ..r.setup.delegation.clone() };
    assert_eq!(refused(&mut r, SetupEdit::SetDelegation { delegation }), ErrorKind::InvalidInput);
    // Only a suggestion: the person changes it like the rest of the delegation.
    let mut delegation = r.setup.delegation.clone();
    delegation.landing = LandingMode::Merge;
    edit(&mut r, SetupEdit::SetDelegation { delegation });
    assert_eq!(r.setup.delegation.landing, LandingMode::Merge);
}

#[test]
fn a_project_starts_quick_only_without_a_tracker_and_pull_requests() {
    let with = |jira: SourceState, evidence: Evidence| {
        let mut r = review(evidence);
        for id in [source::JIRA, source::AZURE] {
            r.source(id).unwrap().state = SourceState::Skipped;
        }
        r.source(source::JIRA).unwrap().state = jira;
        conclude(&mut r);
        r
    };
    let steps = |jira, evidence| with(jira, evidence).setup.delegation.steps;
    assert_eq!(steps(SourceState::Skipped, Evidence::default()), WorkSteps::QUICK);
    for jira in [SourceState::Done, SourceState::NotSignedIn, SourceState::Failed] {
        assert_eq!(steps(jira, Evidence::default()), WorkSteps::default());
    }
    let tickets = vec![jira("ORD-123", "Refuse late orders")];
    assert_eq!(steps(SourceState::Skipped, Evidence { tickets, ..Default::default() }), WorkSteps::default());
    let project = ProjectFacts { pull_requests: true, ..Default::default() };
    assert_eq!(steps(SourceState::Skipped, Evidence { project, ..Default::default() }), WorkSteps::default());

    // Only the start: the person may choose it where work is merged here.
    let mut r = with(SourceState::Done, Evidence::default());
    let delegation = Delegation { steps: WorkSteps::QUICK, ..r.setup.delegation.clone() };
    edit(&mut r, SetupEdit::SetDelegation { delegation });
    assert_eq!(r.setup.delegation.steps, WorkSteps::QUICK);

    let start = SetupStart { idea: Some("A page of opening hours".into()), kind: None, sources: None, host: None };
    let idea = Review::new(&start, host(), Machine::default(), &kinds()).unwrap();
    assert_eq!(idea.setup.delegation.steps, WorkSteps::QUICK);
}

fn conclude(r: &mut Review) {
    let kinds = kinds();
    r.conclude(&Rules { kinds: &kinds, files: &files });
}

fn refused(r: &mut Review, e: SetupEdit) -> ErrorKind {
    let kinds = kinds();
    let revision = r.setup.revision;
    r.edit(revision, e, &Rules { kinds: &kinds, files: &files }).unwrap_err().kind
}

fn by_id<'a>(r: &'a Review, id: &str) -> &'a FoundTask {
    r.setup.found.iter().find(|f| f.id == id).unwrap_or_else(|| panic!("no {id}: {:#?}", r.setup.found))
}

fn rows(f: &FoundTask) -> Vec<&str> {
    f.evidence.iter().map(|r| r.id.as_str()).collect()
}

fn jira(label: &str, title: &str) -> TicketFact {
    TicketFact { provider: "Jira".into(), state: "To do".into(), ..issue(label, title, true) }
}

fn pull(label: &str, title: &str, branch: &str) -> TicketFact {
    TicketFact { merged: Some(false), branch: Some(branch.into()), ..issue(label, title, true) }
}

fn on(branch: &str, c: CommitFact) -> CommitFact {
    CommitFact { landed: false, branch: Some(branch.into()), ..c }
}

/// One of each: a free ticket, one of somebody else, a branch, a conversation with files, both kinds
/// of pull request, and one piece of work that is in all of them.
fn mixed() -> Evidence {
    Evidence {
        commits: vec![
            on("quieter-logs", commit("a1", "Write fewer log lines", 1.0, &["src/logs.cs"])),
            on("ORD-806-refund-report", commit("b1", "Count refunds per day", 2.0, &["src/refunds.cs"])),
        ],
        sessions: vec![
            SessionFact {
                branch: Some("csv-export".into()),
                ..session("s1", "Export orders as a table", 5.0, &["src/export.cs"])
            },
            SessionFact {
                branch: Some("ORD-806-refund-report".into()),
                ..session("s2", "What counts as a refund", 9.0, &["src/refunds.cs"])
            },
        ],
        tickets: vec![
            jira("ORD-812", "Round the total to cents"),
            TicketFact { assignee: Some("Noor Bakr".into()), ..jira("ORD-820", "Split the bill") },
            TicketFact { mine: true, assignee: Some("Ida Holm".into()), ..jira("ORD-806", "Report of refunds") },
            TicketFact { mine: true, ..pull("#41", "Try the printer again", "printer-retry") },
            TicketFact {
                assignee: Some("Noor Bakr".into()),
                asks_review: true,
                ..pull("#43", "Opening hours per day", "opening-hours")
            },
            TicketFact { mine: true, threads: 2, ..pull("#44", "Refunds per day", "ORD-806-refund-report") },
        ],
        worktrees: vec![WorktreeFact {
            name: "orders-csv".into(),
            branch: Some("csv-export".into()),
            dirty: ["a.cs", "b.cs", "c.cs", "d.cs"].map(Into::into).to_vec(),
            ..Default::default()
        }],
        ..Default::default()
    }
}

#[test]
fn every_card_says_whose_it_is_and_where_it_stands() {
    let r = review(mixed());
    assert_eq!(r.setup.found.len(), 7, "{:#?}", r.setup.found);
    let is = |id: &str| {
        let f = by_id(&r, id);
        (f.whose, f.column, f.order)
    };
    assert_eq!(is("ticket:Jira:ORD-812"), (FoundWhose::Team, TaskState::Planned, Some(1)));
    assert!(by_id(&r, "ticket:Jira:ORD-812").reason.is_some());
    assert_eq!(by_id(&r, "ticket:Jira:ORD-812").number, Some(1));
    assert_eq!(is("ticket:Jira:ORD-820"), (FoundWhose::Other, TaskState::Planned, None));

    assert_eq!(is("branch:quieter-logs"), (FoundWhose::You, TaskState::Building, None));
    let work = by_id(&r, "branch:quieter-logs").work.clone().unwrap();
    assert_eq!((work.kind, work.label.as_str(), work.commits), (OwnWorkKind::Branch, "quieter-logs", 1));

    assert_eq!(is("branch:csv-export"), (FoundWhose::You, TaskState::Building, None));
    let export = by_id(&r, "branch:csv-export");
    let work = export.work.clone().unwrap();
    assert_eq!((work.kind, work.uncommitted), (OwnWorkKind::Conversation, 4));
    assert_eq!((work.session.as_deref(), work.agent.as_deref()), (Some("s1"), Some("Claude Code")));
    assert_eq!(rows(export), ["session:s1", "folder:csv-export"]);

    assert_eq!(is("ticket:GitHub:#41"), (FoundWhose::You, TaskState::Review, None));
    let work = by_id(&r, "ticket:GitHub:#41").work.clone().unwrap();
    assert_eq!((work.kind, work.pull_request, work.author), (OwnWorkKind::PullRequest, Some(41), None));

    assert_eq!(is("ticket:GitHub:#43"), (FoundWhose::Other, TaskState::Review, None));
    let work = by_id(&r, "ticket:GitHub:#43").work.clone().unwrap();
    assert_eq!((work.asks_review, work.author.as_deref()), (true, Some("Noor Bakr")));

    // The ticket, the branch, the conversation and the pull request are one card.
    assert_eq!(is("ticket:Jira:ORD-806"), (FoundWhose::You, TaskState::Review, None));
    let refunds = by_id(&r, "ticket:Jira:ORD-806");
    assert_eq!(refunds.key.as_deref(), Some("ORD-806"));
    let work = refunds.work.clone().unwrap();
    assert_eq!((work.pull_request, work.threads, work.commits), (Some(44), 2, 1));
    assert_eq!(
        rows(refunds),
        ["ticket:Jira:ORD-806", "pull:GitHub:#44", "comments:GitHub:#44", "branch:ORD-806-refund-report", "session:s2"]
    );
    assert_eq!(r.card("branch:ORD-806-refund-report").unwrap().id, "ticket:Jira:ORD-806");
}

#[test]
fn at_most_three_start_as_the_teams_and_none_moves_up_by_itself() {
    let mut tickets: Vec<TicketFact> = (1..=5).map(|n| jira(&format!("ORD-{n}"), &format!("Wish {n}"))).collect();
    tickets[4].labels = vec!["urgent".into()];
    let mut r = review(Evidence { tickets, ..Default::default() });
    let team = |r: &Review| -> Vec<String> {
        let of = r.setup.found.iter().filter(|f| f.whose == FoundWhose::Team);
        of.filter_map(|f| f.key.clone()).collect()
    };
    assert_eq!(team(&r), ["ORD-5", "ORD-1", "ORD-2"]);
    edit(&mut r, SetupEdit::Whose { task: "ticket:Jira:ORD-1".into(), whose: FoundWhose::You });
    assert_eq!(team(&r), ["ORD-5", "ORD-2"]);
    edit(&mut r, SetupEdit::First { task: "ticket:Jira:ORD-4".into() });
    assert_eq!(team(&r), ["ORD-4", "ORD-5", "ORD-2"]);
    let orders: Vec<_> = r.setup.found.iter().map(|f| f.order).collect();
    assert_eq!(orders, [Some(1), Some(2), Some(3), None, None]);
}

#[test]
fn whose_a_card_is_survives_the_next_source() {
    let evidence = mixed();
    let mut r = review(Evidence { tickets: Vec::new(), ..evidence.clone() });
    // Named by its branch, before the ticket was read.
    edit(&mut r, SetupEdit::Whose { task: "branch:ORD-806-refund-report".into(), whose: FoundWhose::Team });
    edit(&mut r, SetupEdit::Whose { task: "branch:csv-export".into(), whose: FoundWhose::Team });
    r.evidence = evidence;
    conclude(&mut r);
    for id in ["ticket:Jira:ORD-806", "branch:csv-export"] {
        let f = by_id(&r, id);
        assert_eq!((f.whose, f.column), (FoundWhose::Team, TaskState::Planned), "{id}");
        assert!(f.order.is_some() && f.work.is_some(), "{id}");
    }
    let noors = SetupEdit::Whose { task: "ticket:Jira:ORD-820".into(), whose: FoundWhose::Team };
    assert_eq!(refused(&mut r, noors), ErrorKind::InvalidInput);
}

#[test]
fn what_is_not_part_of_a_card_stays_off_and_goes_to_the_lead() {
    let mut r = review(mixed());
    let id = "ticket:Jira:ORD-806";
    let about = SetupEdit::NotPart { task: id.into(), evidence: id.into() };
    assert_eq!(refused(&mut r, about), ErrorKind::InvalidInput);
    edit(&mut r, SetupEdit::NotPart { task: id.into(), evidence: "session:s2".into() });
    r.evidence.tickets.push(jira("ORD-830", "Print the table number"));
    conclude(&mut r);
    assert!(!rows(by_id(&r, id)).contains(&"session:s2"));
    assert_eq!(by_id(&r, id).work.as_ref().unwrap().session, None);
    let apart = r.setup.corrections.iter().find(|c| c.id.starts_with("apart:")).unwrap().id.clone();
    assert!(r.setup.plan.text.contains("What counts as a refund"));

    edit(&mut r, SetupEdit::Correct { correction: apart, apply: Some(true) });
    assert!(rows(by_id(&r, id)).contains(&"session:s2"));
    assert!(r.edits.is_empty());
}

#[test]
fn two_cards_said_to_be_the_same_become_one() {
    let mut r = review(mixed());
    let (task, other) = ("ticket:Jira:ORD-812".to_owned(), "branch:quieter-logs".to_owned());
    edit(&mut r, SetupEdit::Same { task: task.clone(), other: other.clone() });
    assert_eq!(r.setup.found.len(), 6);
    let f = by_id(&r, &task);
    assert_eq!((f.whose, f.column), (FoundWhose::You, TaskState::Building));
    assert_eq!(rows(f), [task.as_str(), other.as_str()]);
}

#[test]
fn a_project_without_open_work_asks_what_comes_first() {
    let evidence = Evidence {
        project: ProjectFacts { areas: vec!["src/Billing".into()], ..Default::default() },
        commits: vec![commit("a1", "Add receipts", 1.0, &["src/Billing/a.cs"])],
        ..Default::default()
    };
    let mut r = review(evidence.clone());
    assert_eq!(r.setup.questions.len(), 1);
    assert_eq!(r.setup.questions[0].id, FIRST_QUESTION);
    assert_eq!(r.setup.questions[0].options[0], "Add tests for Billing");
    assert!(r.acceptable(r.setup.revision).is_err());
    assert!(r.acceptable_without_tasks(r.setup.revision).is_ok());
    assert_eq!(refused(&mut r, SetupEdit::Add { title: "  ".into() }), ErrorKind::InvalidInput);

    let line = SetupLine {
        id: "l1".into(),
        who: "Lead".into(),
        text: "What should come first?".into(),
        at_ms: 0.0,
        options: r.setup.questions[0].options.clone(),
        question: Some(FIRST_QUESTION.into()),
        answered: false,
        pending: false,
    };
    r.setup.talk.push(line);
    let mut answered = r.clone();
    edit(&mut r, SetupEdit::Add { title: "show the tip on the receipt.".into() });
    edit(&mut answered, SetupEdit::AnswerQuestion { line: "l1".into(), text: "show the tip on the receipt.".into() });
    for r in [&r, &answered] {
        let f = card(r, "Show the tip on the receipt");
        assert_eq!((f.whose, f.order, f.origin.as_str()), (FoundWhose::Team, Some(1), "You asked for it"));
        assert!(r.setup.questions.iter().all(|q| q.id != FIRST_QUESTION));
        assert!(r.setup.talk[0].answered);
        assert!(r.acceptable(r.setup.revision).is_ok());
    }

    let mut picked = review(evidence);
    edit(&mut picked, SetupEdit::Answer { question: FIRST_QUESTION.into(), option: 1 });
    assert_eq!(card(&picked, "Look for faults and list them").order, Some(1));
}

#[test]
fn tests_that_fail_today_are_repaired_first() {
    let mut r = review(Evidence { tickets: vec![jira("ORD-812", "Round the total")], ..Default::default() });
    let failing = ["Totals.Rounds", "Totals.Adds"].map(|name| FailingTest { name: name.into(), why: None }).to_vec();
    r.facts().found_command(SetupCommand::Tests, Some("dotnet test".into()), None);
    r.facts().failed(SetupCommand::Tests, 1_000.0, Some((309, 311)), failing, None);
    conclude(&mut r);
    let repair = card(&r, "Repair 2 failing tests").clone();
    assert_eq!((repair.order, repair.whose, repair.number), (Some(0), FoundWhose::Team, Some(1)));
    assert_eq!(repair.origin, "They fail on main today, before anybody changed anything");
    assert_eq!(repair.checks.len(), 2);
    assert_eq!(by_id(&r, "ticket:Jira:ORD-812").order, Some(1));

    edit(&mut r, SetupEdit::Accept { task: repair.id.clone(), accepted: false });
    r.evidence.tickets.push(jira("ORD-813", "Print the table number"));
    conclude(&mut r);
    let left = by_id(&r, &repair.id);
    assert_eq!((left.accepted, left.order, left.number), (false, None, None));
    assert_eq!(by_id(&r, "ticket:Jira:ORD-812").order, Some(1));
}

#[test]
fn a_command_that_holds_a_secret_is_refused() {
    let mut r = review(Evidence::default());
    let secret = format!("API_TOKEN={} make test", ["not-a-real", "-value-123456"].concat());
    let command = |line: &str| SetupEdit::Command { which: SetupCommand::Tests, line: line.into() };
    assert_eq!(refused(&mut r, command(&secret)), ErrorKind::InvalidInput);
    r.facts();
    edit(&mut r, command(" make test "));
    assert_eq!(r.setup.facts.as_ref().unwrap().tests.command.as_deref(), Some("make test"));
}

#[test]
fn a_new_factory_keeps_its_files_out_and_has_a_committer() {
    let mut r = review(Evidence::default());
    assert_eq!(r.setup.delegation.own_files, OwnFiles::KeptOut);
    assert_eq!(r.setup.delegation.commit, CommitRules::default());
    assert!(!r.setup.delegation.auto_land, "without pull requests the person says yes each time");
    let place = |r: &Review, role| r.setup.team.iter().position(|m| m.role == role).unwrap();
    assert_eq!(place(&r, Role::Committer), place(&r, Role::Builder) + 1);
    // A team from before the Committer gets one.
    let team = r.setup.team.iter().filter(|m| m.role != Role::Committer).cloned().collect();
    edit(&mut r, SetupEdit::SetTeam { team });
    assert_eq!(place(&r, Role::Committer), place(&r, Role::Builder) + 1);
    let project = ProjectFacts { pull_requests: true, ..Default::default() };
    assert!(review(Evidence { project, ..Default::default() }).setup.delegation.auto_land);
}

#[test]
fn a_review_of_the_previous_version_loads() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("setup.json");
    let mut r = review(Evidence {
        commits: vec![commit("a1", "One", 1.0, &["a/b.ts"])],
        tickets: vec![issue("#1", "Two prices", true)],
        ..Default::default()
    });
    r.source(source::GITHUB).unwrap().state = SourceState::Done;
    let mut old = serde_json::to_value(&r).unwrap();
    for key in ["planned", "aliases", "unfollowed", "edition"] {
        old.as_object_mut().unwrap().remove(key);
    }
    let setup = old["setup"].as_object_mut().unwrap();
    for key in ["facts", "talk", "stopped", "acceptedMs", "progress", "share"] {
        setup.remove(key);
    }
    for f in setup["found"].as_array_mut().unwrap() {
        let f = f.as_object_mut().unwrap();
        for key in ["whose", "column", "reason", "order", "work", "key", "status", "assignee"] {
            f.remove(key);
        }
        for key in ["drafted", "evidence", "number"] {
            f.remove(key);
        }
    }
    for key in ["commit", "ownFiles"] {
        setup["delegation"].as_object_mut().unwrap().remove(key);
    }
    std::fs::write(&file, old.to_string()).unwrap();

    let mut back = Review::load(&file).unwrap().unwrap();
    assert_eq!(card(&back, "One").column, TaskState::Done);
    // Whose the tickets are is not known yet, so they are read again before the team gets any.
    assert!(back.setup.stopped);
    assert_eq!(back.source(source::GITHUB).unwrap().state, SourceState::Waiting);
    conclude(&mut back);
    assert_eq!(card(&back, "Two prices").whose, FoundWhose::You);
    back.setup.stopped = false;
    conclude(&mut back);
    assert_eq!(card(&back, "Two prices").whose, FoundWhose::Team);
}

/// Read by a version that says whose it is.
fn known(c: CommitFact) -> CommitFact {
    CommitFact { own: Some(c.author == "You"), ..c }
}

/// The board of a fork whose local copy of the original was merged by the person.
fn fork() -> Evidence {
    let of = |who: &str, c: CommitFact| CommitFact { author: who.into(), ..c };
    let merge = |c: CommitFact| CommitFact { merge: true, ..c };
    let nobodys = |t: TicketFact| TicketFact { ties: vec![], ..t };
    let commits = vec![
        on("sync", merge(commit("m1", "Merge the original, with #12 and #14", 9.0, &[]))),
        on("sync", of("Noor Bakr", commit("n1", "Print receipts #12", 8.0, &["src/print.ts"]))),
        on("sync", of("Copilot", CommitFact { helper: Some("Copilot".into()), ..commit("n2", "Split #14", 8.0, &[]) })),
        of("Noor Bakr", commit("n3", "feat(theme): dark theme", 2.0, &["src/theme.ts"])),
        commit("y1", "feat(menu): prices", 3.0, &["src/menu.ts"]),
    ];
    Evidence {
        commits: commits.into_iter().map(known).collect(),
        branches: vec![BranchFact {
            name: "sync".into(),
            ahead: 3,
            own: Some(0),
            last_ms: 9.0 * DAY,
            mine: true,
            ..Default::default()
        }],
        tickets: vec![
            nobodys(issue("#12", "Receipts", true)),
            nobodys(issue("#13", "Opening hours", false)),
            nobodys(TicketFact { assignee: Some("Noor Bakr".into()), ..pull("#14", "Split the bill", "split") }),
        ],
        ..Default::default()
    }
}

#[test]
fn a_branch_with_what_others_wrote_is_not_the_persons_work() {
    let r = review(fork());
    let titles = |r: &Review| r.setup.found.iter().map(|f| f.title.clone()).collect::<Vec<_>>();
    assert_eq!(titles(&r), ["Prices"], "their own finished work and nothing of the others");

    // One commit of their own on it: only that one is counted, and it has its own date.
    let mut e = fork();
    e.commits.push(known(on("sync", commit("y2", "Keep our logo", 5.0, &["src/logo.ts"]))));
    e.branches[0] = BranchFact { own: Some(1), last_ms: 5.0 * DAY, ..e.branches[0].clone() };
    let r = review(e.clone());
    let work = by_id(&r, "branch:sync").work.clone().unwrap();
    assert_eq!((work.commits, work.last_ms), (1, Some(5.0 * DAY)));
    assert_eq!(r.setup.found.len(), 2);

    // Counted by Git.
    e.branches[0] = BranchFact { own: Some(2), last_ms: 6.0 * DAY, ..e.branches[0].clone() };
    let work = by_id(&review(e), "branch:sync").work.clone().unwrap();
    assert_eq!((work.commits, work.last_ms), (2, Some(6.0 * DAY)));
}

#[test]
fn work_on_a_ticket_is_the_persons_commit_or_a_branch_named_for_it() {
    let noors = |c: CommitFact| CommitFact { author: "Noor Bakr".into(), own: Some(false), ..c };
    let mut e = fork();
    e.tickets = vec![issue("#12", "Receipts", true), jira("ORD-7", "Tips")];
    let r = review(e.clone());
    let receipts = by_id(&r, "ticket:GitHub:#12");
    assert!(receipts.work.is_none() && receipts.commits.is_empty(), "{receipts:#?}");
    assert_eq!(receipts.column, TaskState::Planned);

    // An agent that committed under its own name, for the person.
    let agents =
        CommitFact { author: "Claude".into(), own: Some(true), ..commit("c1", "Receipts #12", 4.0, &["src/p.ts"]) };
    e.commits.push(on("sync", agents));
    e.commits.push(on("ORD-7-tips", noors(commit("n4", "Add tips", 4.0, &["src/tips.ts"]))));
    let r = review(e);
    let receipts = by_id(&r, "ticket:GitHub:#12");
    assert_eq!((receipts.column, receipts.work.as_ref().unwrap().commits), (TaskState::Building, 1));
    let tips = by_id(&r, "ticket:Jira:ORD-7");
    let work = tips.work.as_ref().unwrap();
    assert_eq!((work.commits, work.author.as_deref()), (1, Some("Noor Bakr")));
    assert_eq!((tips.column, tips.whose), (TaskState::Building, FoundWhose::Other));
}

#[test]
fn a_conversation_does_not_make_the_commits_of_others_the_persons() {
    let mut e = fork();
    let talk = SessionFact { commits: vec!["n100000".into()], ..session("s1", "What is new there", 8.0, &[]) };
    e.sessions = vec![SessionFact { branch: Some("sync".into()), ..talk }];
    let r = review(e);
    let talk = by_id(&r, "session:s1");
    assert!(talk.commits.is_empty() && talk.work.is_none() && !talk.accepted, "{talk:#?}");
}

/// A setup as version `edition` kept it: ORD-1 to ORD-3 are what the Lead proposes, an agent
/// committed on `quieter-logs` under its own name, and #12 of the original has a commit of the person,
/// #16 one of Noor. Nothing in it says whose #12, #13, #16 and #17 are.
fn older(edition: u32) -> Review {
    let at = |repo: &str, t: TicketFact| {
        let url = format!("https://github.com/{repo}/issues/{}", t.label.trim_start_matches('#'));
        TicketFact { url: Some(url), ..t }
    };
    let mut tickets: Vec<TicketFact> = (1..=3).map(|n| jira(&format!("ORD-{n}"), &format!("Wish {n}"))).collect();
    tickets.extend([
        at("acme/orders", issue("#12", "Receipts", true)),
        at("Acme/Orders", issue("#13", "Dark theme", false)),
        at("acme/orders", TicketFact { mine: true, ..issue("#15", "Tips", true) }),
        at("ida/orders", issue("#17", "Opening hours", true)),
        at("acme/orders", issue("#16", "Coupons", true)),
    ]);
    let noors = CommitFact { author: "Noor Bakr".into(), ..commit("n1", "Coupons #16", 5.0, &["src/coupons.ts"]) };
    let agents = CommitFact {
        author: "Claude".into(),
        helper: Some("Claude Code".into()),
        ..commit("c1", "Log less", 4.0, &["src/log.ts"])
    };
    let mut r = review(Evidence {
        commits: vec![
            on("quieter-logs", agents),
            on("receipts", commit("y1", "Print receipts #12", 5.0, &["src/print.ts"])),
            on("sync", noors),
            commit("y2", "feat(menu): prices", 3.0, &["src/menu.ts"]),
        ],
        tickets,
        ..Default::default()
    });
    let mut old = serde_json::to_value(&r).unwrap();
    old["edition"] = edition.into();
    for n in [3, 4, 5, 6, 7] {
        old["evidence"]["tickets"][n]["ties"] = serde_json::json!([]);
    }
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("setup.json");
    std::fs::write(&file, old.to_string()).unwrap();
    r = Review::load(&file).unwrap().unwrap();
    assert!(r.is_unsettled());
    r
}

fn settled(edition: u32) -> (Review, Review) {
    let before = older(edition);
    let (mut after, kinds) = (before.clone(), kinds());
    assert_eq!(after.settle(&Rules { kinds: &kinds, files: &files }, &["github.com/acme/orders".into()]), 2);
    (before, after)
}

fn ids(r: &Review) -> std::collections::BTreeSet<&str> {
    r.setup.found.iter().map(|f| f.id.as_str()).collect()
}

/// A card without its number, which counts the cards.
fn unnumbered(f: &FoundTask) -> FoundTask {
    FoundTask { number: None, ..f.clone() }
}

#[test]
fn opening_an_older_setup_takes_off_only_tracker_cards_that_are_not_the_persons() {
    for edition in [1, 2] {
        let (before, after) = settled(edition);
        let gone: Vec<&str> = ids(&before).difference(&ids(&after)).copied().collect();
        assert_eq!(gone, ["ticket:GitHub:#13", "ticket:GitHub:#16"], "{edition}");
        let new: Vec<&str> = ids(&after).difference(&ids(&before)).copied().collect();
        assert_eq!(new, ["branch:sync"], "what Noor began on #16");
        for f in after.setup.found.iter().filter(|f| f.id != "branch:sync") {
            assert_eq!(unnumbered(f), unnumbered(by_id(&before, &f.id)), "{edition}");
        }
    }
}

#[test]
fn opening_an_older_setup_keeps_what_the_lead_proposes() {
    for edition in [1, 2] {
        let (before, after) = settled(edition);
        assert_eq!(before.setup.stopped, edition == 1);
        assert_eq!(plan_order(&before), ["ORD-1", "ORD-2", "ORD-3"]);
        assert_eq!(plan_order(&after), plan_order(&before), "{edition}");
        assert!((1..=3).all(|n| by_id(&after, &wish(n)).whose == FoundWhose::Team));
    }
}

#[test]
fn opening_an_older_setup_keeps_every_card_with_work_begun() {
    for edition in [1, 2] {
        let (before, mut after) = settled(edition);
        let logs = by_id(&before, "branch:quieter-logs");
        assert!(logs.work.is_some());
        assert_eq!(by_id(&after, "branch:quieter-logs").work, logs.work, "the agent's commits");
        let receipts = by_id(&after, "ticket:GitHub:#12");
        assert_eq!((receipts.column, receipts.work.as_ref().unwrap().commits), (TaskState::Building, 1));
        // Also when something else is changed or read before the commits are.
        let kept: Vec<String> = ids(&after).into_iter().map(str::to_owned).collect();
        conclude(&mut after);
        assert_eq!(ids(&after).into_iter().collect::<Vec<_>>(), kept);
    }
}

#[test]
fn opening_an_older_setup_keeps_every_card_the_lead_or_the_person_chose() {
    let id = || "ticket:GitHub:#13".to_owned();
    let other = || "ticket:GitHub:#16".to_owned();
    let edits = [
        SetupEdit::Accept { task: id(), accepted: false },
        SetupEdit::EditTask { task: id(), title: "Dark".into(), size: TaskSize::Small, priority: TaskPriority::Low },
        SetupEdit::Whose { task: id(), whose: FoundWhose::Team },
        SetupEdit::Whose { task: id(), whose: FoundWhose::Other },
        SetupEdit::First { task: id() },
        SetupEdit::Order { tasks: vec![wish(1), id()], undo_first: None, to_team: None },
        SetupEdit::NotPart { task: id(), evidence: "commit:abc".into() },
        SetupEdit::Correct { correction: format!("own:drop:{}", id()), apply: Some(false) },
        SetupEdit::Unsure { correction: format!("own:drop:{}", id()) },
    ];
    let kinds = kinds();
    let settle = |r: &mut Review| r.settle(&Rules { kinds: &kinds, files: &files }, &["github.com/acme/orders".into()]);
    for edit in edits {
        let mut r = older(2);
        r.edits.push(edit.clone());
        assert_eq!(settle(&mut r), 1, "{edit:?}");
        assert!(ids(&r).contains(id().as_str()) && !ids(&r).contains(other().as_str()), "{edit:?}");
    }

    let mut r = older(2);
    r.setup.talk.push(SetupLine { who: "You".into(), text: "What about #13?".into(), ..line_of("say:1") });
    assert_eq!(settle(&mut r), 1, "they wrote about it");
    let mut r = older(2);
    r.setup.talk.push(SetupLine { who: "You".into(), text: "And #130?".into(), ..line_of("say:1") });
    assert_eq!(settle(&mut r), 2, "another number");

    let mut r = older(2);
    r.understood.order.push(Placed { card: id(), reason: "Small".into() });
    assert_eq!(settle(&mut r), 1, "the Lead proposes it");
    assert!(ids(&r).contains(id().as_str()));
}

fn line_of(id: &str) -> SetupLine {
    SetupLine {
        id: id.into(),
        who: String::new(),
        text: String::new(),
        at_ms: 1.0,
        options: vec![],
        question: None,
        answered: false,
        pending: false,
    }
}

#[test]
fn work_on_a_ticket_that_goes_stays_however_old_it_is() {
    let (_, mut after) = settled(2);
    after.machine.now_ms = 900.0 * DAY;
    conclude(&mut after);
    assert!(by_id(&after, "branch:sync").work.is_some());
    assert!(!ids(&after).contains("branch:quieter-logs"), "named no ticket before either");
}

#[test]
fn opening_an_older_setup_keeps_the_persons_tracker_cards() {
    for edition in [1, 2] {
        let (_, after) = settled(edition);
        assert_eq!(by_id(&after, "ticket:GitHub:#15").whose, FoundWhose::You, "theirs, also in the original");
        assert!(ids(&after).contains("ticket:GitHub:#17"), "nobody knows, so only a new read decides");
    }
}

#[test]
fn an_older_setup_stays_whole_when_nothing_is_known_of_other_repositories() {
    let before = older(2);
    let (mut after, kinds) = (before.clone(), kinds());
    assert_eq!(after.settle(&Rules { kinds: &kinds, files: &files }, &[]), 0);
    assert_eq!(after.setup, before.setup);
    conclude(&mut after);
    assert_eq!(ids(&after), ids(&before));
}

#[test]
fn a_branch_stays_while_it_is_not_known_who_made_its_commits() {
    let mut e = fork();
    e.commits[1].own = None;
    let r = review(e.clone());
    assert_eq!(by_id(&r, "branch:sync").work.as_ref().unwrap().commits, 3, "all of them, as before");
    // Theirs are older than the newest commits that were read.
    e.commits[1].own = Some(false);
    e.branches[0].own = None;
    assert_eq!(by_id(&review(e.clone()), "branch:sync").work.as_ref().unwrap().commits, 3, "nobody could tell");
    e.branches[0].own = Some(2);
    assert_eq!(by_id(&review(e), "branch:sync").work.as_ref().unwrap().commits, 2);
}

fn wishes() -> Review {
    let tickets = (1..=3).map(|n| jira(&format!("ORD-{n}"), &format!("Wish {n}"))).collect();
    review(Evidence { tickets, ..Default::default() })
}

fn wish(n: u32) -> String {
    format!("ticket:Jira:ORD-{n}")
}

fn plan_order(r: &Review) -> Vec<&str> {
    r.setup.found.iter().filter(|f| f.order.is_some()).map(|f| f.id.rsplit(':').next().unwrap()).collect()
}

fn tests_fail(r: &mut Review) {
    r.facts().found_command(SetupCommand::Tests, Some("dotnet test".into()), None);
    r.facts().failed(SetupCommand::Tests, 1_000.0, Some((9, 10)), Vec::new(), None);
    conclude(r);
}

/// The whole review as it is kept, without its revision.
fn kept(r: &Review) -> String {
    let mut r = r.clone();
    r.setup.revision = 0;
    serde_json::to_string(&r).unwrap()
}

#[test]
fn taking_back_do_first_leaves_the_plan_as_it_was() {
    // Nobody put a card first; one did; and the card itself was put first before.
    for earlier in [vec![], vec![2], vec![3, 2]] {
        let mut r = wishes();
        for n in &earlier {
            edit(&mut r, SetupEdit::First { task: wish(*n) });
        }
        let before = r.clone();
        let tasks = r.setup.found.iter().filter(|f| f.order.is_some()).map(|f| f.id.clone()).collect();
        edit(&mut r, SetupEdit::First { task: wish(3) });
        assert_eq!(plan_order(&r)[0], "ORD-3");
        let read = r.setup.revision;
        edit(&mut r, SetupEdit::Order { tasks, undo_first: Some(wish(3)), to_team: None });
        assert_eq!(r.setup.revision, read + 1);
        assert_eq!(kept(&r), kept(&before), "{earlier:?}");

        // A repair found later stands behind the cards the person put first, and only behind those.
        tests_fail(&mut r);
        assert_eq!(plan_order(&r).iter().position(|id| *id == "tests"), Some(earlier.len()), "{earlier:?}");
    }
}

#[test]
fn an_order_names_the_cards_that_come_first_and_marks_none() {
    let mut r = wishes();
    let read = r.setup.revision;
    edit(&mut r, SetupEdit::Order { tasks: vec![wish(3)], undo_first: None, to_team: None });
    assert_eq!(plan_order(&r), ["ORD-3", "ORD-1", "ORD-2"]);
    assert_eq!(r.setup.revision, read + 1);
    edit(&mut r, SetupEdit::Order { tasks: vec![wish(2), wish(1)], undo_first: None, to_team: None });
    assert_eq!(plan_order(&r), ["ORD-2", "ORD-1", "ORD-3"]);
    assert_eq!(r.edits.len(), 1);
    tests_fail(&mut r);
    assert_eq!(plan_order(&r), ["tests", "ORD-2", "ORD-1", "ORD-3"]);
}

#[test]
fn a_refused_order_changes_nothing() {
    let mut r = wishes();
    edit(&mut r, SetupEdit::Whose { task: wish(1), whose: FoundWhose::You });
    edit(&mut r, SetupEdit::First { task: wish(3) });
    let before = r.clone();
    let undo_first = Some(wish(3));
    let not_ours = SetupEdit::Order { tasks: vec![wish(2), wish(1)], undo_first: undo_first.clone(), to_team: None };
    assert_eq!(refused(&mut r, not_ours), ErrorKind::InvalidInput);
    let gone = SetupEdit::Order { tasks: vec![wish(2), wish(9)], undo_first, to_team: None };
    assert_eq!(refused(&mut r, gone), ErrorKind::NotFound);
    assert_eq!(r, before);
}

#[test]
fn an_order_is_one_message_on_the_wire() {
    let sent = r#"{"type":"order","tasks":["a","b"],"undoFirst":"a","toTeam":"b"}"#;
    let edit = SetupEdit::Order {
        tasks: vec!["a".into(), "b".into()],
        undo_first: Some("a".into()),
        to_team: Some("b".into()),
    };
    assert_eq!(serde_json::from_str::<SetupEdit>(sent).unwrap(), edit);
    let plain = SetupEdit::Order { tasks: vec!["a".into()], undo_first: None, to_team: None };
    assert_eq!(serde_json::from_str::<SetupEdit>(r#"{"type":"order","tasks":["a"]}"#).unwrap(), plain);
}

fn team_ids(r: &Review) -> Vec<String> {
    r.setup.found.iter().filter(|f| f.order.is_some()).map(|f| f.id.clone()).collect()
}

#[test]
fn taking_back_leave_it_alone_leaves_the_plan_as_it_was() {
    let logs = || "branch:quieter-logs".to_owned();
    let hand_over = |id: String| SetupEdit::Whose { task: id, whose: FoundWhose::Team };
    // A card of the plan; one the person put first; one they handed over; one they put in its place.
    let cases = [
        (wishes(), vec![], wish(2)),
        (wishes(), vec![SetupEdit::First { task: wish(2) }], wish(2)),
        (review(mixed()), vec![hand_over(logs()), hand_over("branch:csv-export".into())], logs()),
        (wishes(), vec![SetupEdit::Order { tasks: vec![wish(3)], undo_first: None, to_team: None }], wish(3)),
    ];
    for (mut r, earlier, id) in cases {
        for e in earlier {
            edit(&mut r, e);
        }
        let before = r.clone();
        let tasks = team_ids(&r);
        edit(&mut r, SetupEdit::Whose { task: id.clone(), whose: FoundWhose::You });
        assert!(!team_ids(&r).contains(&id));
        let read = r.setup.revision;
        edit(&mut r, SetupEdit::Order { tasks, undo_first: None, to_team: Some(id) });
        assert_eq!(r.setup.revision, read + 1);
        assert_eq!(kept(&r), kept(&before));
    }
}

#[test]
fn a_card_joins_the_team_in_its_place() {
    let mut r = review(mixed());
    let (logs, total) = ("branch:quieter-logs".to_owned(), "ticket:Jira:ORD-812".to_owned());
    let read = r.setup.revision;
    let tasks = vec![logs.clone(), total.clone()];
    edit(&mut r, SetupEdit::Order { tasks, undo_first: None, to_team: Some(logs.clone()) });
    assert_eq!(team_ids(&r), [logs, total]);
    assert_eq!(r.setup.revision, read + 1);
}

#[test]
fn a_card_that_can_not_join_the_team_changes_nothing() {
    let mut r = review(mixed());
    let (logs, total) = ("branch:quieter-logs".to_owned(), "ticket:Jira:ORD-812".to_owned());
    edit(&mut r, SetupEdit::Whose { task: total.clone(), whose: FoundWhose::You });
    edit(&mut r, SetupEdit::Accept { task: logs.clone(), accepted: false });
    let before = r.clone();
    let join = |tasks: Vec<String>, id: &str| SetupEdit::Order { tasks, undo_first: None, to_team: Some(id.into()) };
    let noors = "ticket:Jira:ORD-820";
    assert_eq!(refused(&mut r, join(vec![noors.into()], noors)), ErrorKind::InvalidInput);
    assert_eq!(refused(&mut r, join(vec![logs.clone()], &logs)), ErrorKind::InvalidInput, "off the board");
    assert_eq!(refused(&mut r, join(vec![logs, total.clone()], &total)), ErrorKind::InvalidInput);
    assert_eq!(refused(&mut r, join(vec![total], "ticket:Jira:ORD-1")), ErrorKind::NotFound);
    assert_eq!(r, before);
}

#[test]
fn a_stopped_review_can_not_be_accepted() {
    let mut r = wishes();
    r.setup.stopped = true;
    conclude(&mut r);
    // The person can hand over a card meanwhile, so the team not being empty is no answer.
    edit(&mut r, SetupEdit::Whose { task: wish(1), whose: FoundWhose::Team });
    assert_eq!(plan_order(&r), ["ORD-1"]);
    let refused = r.acceptable(r.setup.revision).unwrap_err();
    assert_eq!(refused.kind, IdeError::unavailable("").kind);
    assert_eq!(refused.message, "The reading was stopped. Go on with it, or read again, before starting.");
    assert_eq!(r.acceptable_without_tasks(r.setup.revision).unwrap_err().message, refused.message);

    r.setup.stopped = false;
    conclude(&mut r);
    assert!(r.acceptable(r.setup.revision).is_ok(), "gone on with and read to the end");
}

#[test]
fn built_is_filled_by_what_the_project_has() {
    let way = |kind: &str, capture: Option<&str>| {
        let kind = crate::kinds::built_in().into_iter().find(|k| k.id == kind).unwrap();
        let way = design::way(&kind, capture);
        (way.by, way.capture)
    };
    let command = "pnpm design:capture --only {frames}";
    assert_eq!(way("web", None), (DesignBuiltBy::Browser, None));
    for kind in ["service", "library", "game"] {
        assert_eq!(way(kind, None), (DesignBuiltBy::Pictures, None), "{kind}");
    }
    assert_eq!(way("web", Some(command)), (DesignBuiltBy::Command, Some(command.to_owned())));
    assert_eq!(way("web", Some(" ")), (DesignBuiltBy::Browser, None));
}

#[test]
fn the_person_says_how_built_is_filled_and_it_outlives_another_reading() {
    // Every kind of these tests has web pages.
    let project = ProjectFacts { capture: Some("pnpm design:capture --only {frames}".into()), ..Default::default() };
    let mut r = review(Evidence { project, ..Default::default() });
    assert_eq!(r.setup.design.by, DesignBuiltBy::Command);

    edit(&mut r, SetupEdit::SetDesign { by: DesignBuiltBy::Pictures, capture: Some("left over".into()) });
    let pictures = SetupDesign { by: DesignBuiltBy::Pictures, capture: None };
    assert_eq!(r.setup.design, pictures);
    let kinds = kinds();
    let rules = Rules { kinds: &kinds, files: &files };
    r.evidence.project.capture = None;
    r.conclude(&rules);
    assert_eq!(r.setup.design, pictures);
    edit(&mut r, SetupEdit::SetDesign { by: DesignBuiltBy::Browser, capture: None });
    assert_eq!(r.setup.design.by, DesignBuiltBy::Browser);
    assert_eq!(r.edits.iter().filter(|e| matches!(e, SetupEdit::SetDesign { .. })).count(), 1);

    let revision = r.setup.revision;
    let nothing = SetupEdit::SetDesign { by: DesignBuiltBy::Command, capture: Some("  ".into()) };
    assert_eq!(r.edit(revision, nothing, &rules).unwrap_err().kind, ErrorKind::InvalidInput);
    assert_eq!((r.setup.revision, r.setup.design.by), (revision, DesignBuiltBy::Browser));
}

#[test]
fn a_book_that_is_there_already_says_how_it_is_filled() {
    let says = SetupDesign { by: DesignBuiltBy::Pictures, capture: None };
    let project = ProjectFacts { design: Some(says.clone()), ..Default::default() };
    assert_eq!(review(Evidence { project, ..Default::default() }).setup.design, says);
}

#[test]
fn a_review_of_the_version_before_gets_its_way_when_it_is_read() {
    let r = review(Evidence::default());
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("setup.json");
    let mut old = serde_json::to_value(&r).unwrap();
    assert!(old["setup"].as_object_mut().unwrap().remove("design").is_some());
    std::fs::write(&file, old.to_string()).unwrap();
    assert_eq!(Review::load(&file).unwrap().unwrap().setup.design.by, DesignBuiltBy::Browser);
}
