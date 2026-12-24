use super::*;
use crate::engine::tests::Dice;
use crate::secrets::tests::{added, planted};
use serde_json::json;

fn changed(path: &str) -> Changed {
    Changed {
        file: SheetFile { path: path.into(), from: None, state: CommitFileState::Modified, added: 4, removed: 1 },
        bytes: 2048,
        binary: false,
        only_spaces: false,
        ignored: false,
        by_hand: false,
        secrets: vec![],
    }
}

fn new(path: &str) -> Changed {
    let mut file = changed(path);
    file.file.state = CommitFileState::Added;
    file.file.removed = 0;
    file
}

fn token() -> String {
    format!("{}{}", "ghp_", "4Kd9Xz2Lq7Rm5Tn8Vb3W")
}

fn with_token(mut file: Changed) -> Changed {
    file.secrets = secrets::scan(&file.file.path, &format!("use {} here", token()));
    file
}

fn prints(file: &Changed) -> BTreeSet<String> {
    file.secrets.iter().map(|s| s.print.clone()).collect()
}

/// Where one file goes by the presets: `None` is open.
fn placed(file: Changed) -> Option<(LeftReason, String)> {
    let sorted = sort(vec![file], &CommitRules::default(), &BTreeMap::new(), &BTreeSet::new());
    assert_eq!(sorted.open.len() + sorted.left.len(), 1);
    sorted.left.into_iter().next().map(|l| (l.reason, l.why))
}

fn is(reason: LeftReason, why: &str) -> Option<(LeftReason, String)> {
    Some((reason, why.to_owned()))
}

fn decided(path: &str, decision: LeftDecision) -> BTreeMap<String, LeftDecision> {
    BTreeMap::from([(path.to_owned(), decision)])
}

fn scope() -> Scope {
    Scope {
        title: "Refuse orders after closing".into(),
        key: Some("CRT-733".into()),
        goal: "An order placed when the shop is closed is refused.".into(),
        includes: vec!["The check where the order is placed".into()],
        excludes: vec!["Opening hours on holidays".into()],
        may_touch: vec!["src/Orders/**".into()],
        checks: vec!["An order after closing is refused".into()],
    }
}

fn history() -> Vec<String> {
    vec!["CRT-700 Show the menu by course".into(), "CRT-712 Keep a table for ten minutes".into(), "Fix a typo".into()]
}

#[test]
fn each_rule_alone() {
    use LeftReason as R;
    assert_eq!(placed(changed("src/Orders/OrderService.cs")), None);
    assert_eq!(placed(new("test-results/refused-order.png")), is(R::Made, "A picture of a trial"));
    assert_eq!(placed(new("web/test-results/run.json")), is(R::Made, "The result of a trial"));
    assert_eq!(placed(new("tmp/notes.txt")), is(R::Made, "A temporary file"));
    assert_eq!(placed(changed(".openidea/factory/plan.md")), is(R::Made, "Kept by the factory"));
    assert_eq!(placed(new(".env.test")), is(R::Secret, "Named like a file of secrets"));
    assert_eq!(placed(with_token(new(".env.test"))), is(R::Secret, "Holds a key"));
    assert_eq!(placed(with_token(new("notes.txt"))), is(R::Secret, "Holds a key"));

    let mut mine = changed("src/Shops/Shop.cs");
    mine.by_hand = true;
    assert_eq!(placed(mine), is(R::Yours, "You changed it yourself"));

    let mut large = changed("data/menu.csv");
    large.bytes = 1_468_006;
    assert_eq!(placed(large.clone()), is(R::TooLarge, "1.4 MB, larger than 1 MB"));
    large.bytes = 1024 * 1024;
    assert_eq!(placed(large), None, "exactly the limit still goes in");

    let mut built = changed("web/dist/app.js");
    built.bytes = 1_468_006;
    assert_eq!(placed(built), is(R::Generated, "Build output, 1.4 MB"));
    let mut ignored = new("notes/local.txt");
    ignored.ignored = true;
    assert_eq!(placed(ignored), is(R::Generated, "Git ignores it"));

    let mut spaces = changed("src/Orders/OrderMapper.cs");
    spaces.only_spaces = true;
    assert_eq!(placed(spaces), is(R::OnlySpaces, "Only reformatted"));
}

#[test]
fn each_rule_against_the_one_before() {
    use LeftReason as R;
    // `.env*` is a pattern too, but the person has to know that it is a secret.
    assert!(CommitRules::default().never.iter().any(|p| p == ".env*"));
    assert_eq!(placed(new(".env.local")).map(|p| p.0), Some(R::Secret));
    // A pattern before a secret in the content.
    assert_eq!(placed(with_token(new("tmp/notes.txt"))).map(|p| p.0), Some(R::Made));
    // A secret before your own edit.
    let mut file = with_token(new("notes.txt"));
    file.by_hand = true;
    assert_eq!(placed(file).map(|p| p.0), Some(R::Secret));
    // Your own edit before the limit.
    let mut file = changed("data/menu.csv");
    (file.by_hand, file.bytes) = (true, 9 << 20);
    assert_eq!(placed(file).map(|p| p.0), Some(R::Yours));
    // The limit before what Git ignores.
    let mut file = new("data/menu.csv");
    (file.ignored, file.bytes) = (true, 9 << 20);
    assert_eq!(placed(file).map(|p| p.0), Some(R::TooLarge));
    // What Git ignores before white space.
    let mut file = changed("src/Orders/OrderMapper.cs");
    (file.ignored, file.only_spaces) = (true, true);
    assert_eq!(placed(file).map(|p| p.0), Some(R::Generated));
}

#[test]
fn a_secret_in_code_is_left_to_the_caller() {
    for file in [with_token(new("tests/Orders/OrderApiShould.cs")), with_token(changed("appsettings.json"))] {
        let sorted = sort(vec![file.clone()], &CommitRules::default(), &BTreeMap::new(), &BTreeSet::new());
        assert_eq!(sorted.open, std::slice::from_ref(&file), "it keeps its secrets");
        let sorted = sort(vec![file.clone()], &CommitRules::default(), &BTreeMap::new(), &prints(&file));
        assert!(sorted.open[0].secrets.is_empty(), "nothing is left to ask");
    }
}

#[test]
fn spaces_that_mean_something_stay() {
    for path in ["tools/report.py", "deploy/shop.yaml", "Makefile"] {
        let mut file = changed(path);
        file.only_spaces = true;
        assert_eq!(placed(file), None, "{path}");
    }
    // A new empty file and a rename have no other difference either.
    let mut empty = new("src/Orders/empty.txt");
    (empty.only_spaces, empty.file.added) = (true, 0);
    assert_eq!(placed(empty), None);
    let mut mode = changed("tools/run.sh");
    (mode.only_spaces, mode.file.added, mode.file.removed) = (true, 0, 0);
    assert_eq!(placed(mode), None);
}

#[test]
fn a_decision_wins_over_every_rule_but_a_secret() {
    let rules = CommitRules::default();
    let none = BTreeSet::new();
    let include = |file: Changed, prints: &BTreeSet<String>| {
        let decided = decided(&file.file.path, LeftDecision::Included);
        sort(vec![file], &rules, &decided, prints)
    };
    for path in ["test-results/refused-order.png", "web/dist/app.js", "tmp/notes.txt"] {
        assert_eq!(include(new(path), &none).open.len(), 1, "{path}");
    }
    let mut mine = changed("src/Shops/Shop.cs");
    mine.by_hand = true;
    assert_eq!(include(mine, &none).open.len(), 1);

    for path in ["notes.txt", "tmp/notes.txt", ".env.test"] {
        let file = with_token(new(path));
        let left = include(file.clone(), &none).left;
        assert_eq!((left[0].reason, left[0].decision), (LeftReason::Secret, None), "{path}");
        let all = prints(&file);
        assert_eq!(include(file.clone(), &all).open.len(), 1, "{path}");
        // One of two is not enough.
        if all.len() > 1 {
            for print in &all {
                assert_eq!(include(file.clone(), &BTreeSet::from([print.clone()])).left.len(), 1, "{path}");
            }
        }
    }

    for (decision, why) in [
        (LeftDecision::LeftOut, "You left it out"),
        (LeftDecision::Discarded, "You discarded it"),
        (LeftDecision::Moved, "It has its own task"),
    ] {
        let file = changed("src/Orders/OrderService.cs");
        let left = sort(vec![file], &rules, &decided("src/Orders/OrderService.cs", decision), &none).left;
        assert_eq!((left[0].why.as_str(), left[0].decision), (why, Some(decision)));
        assert_eq!(left[0].reason, LeftReason::NotPartOfTask);
    }
}

#[test]
fn an_old_name_or_a_missing_scan_hides_no_secret() {
    let mut renamed = new("config/settings.txt");
    renamed.file.state = CommitFileState::Renamed;
    renamed.file.from = Some(".env".into());
    assert_eq!(placed(renamed).map(|p| p.0), Some(LeftReason::Secret));
    let mut binary = new("deploy/shop.pfx");
    binary.binary = true;
    let left = sort(vec![binary], &CommitRules::default(), &BTreeMap::new(), &BTreeSet::new()).left;
    assert_eq!(left[0].secrets.len(), 1, "there is something to say Not a Secret to");
    // To take a secret out of the project is fine.
    let mut gone = changed("deploy/shop.pfx");
    gone.file.state = CommitFileState::Deleted;
    assert_eq!(placed(gone), None);
}

#[test]
fn your_edit_is_never_discarded() {
    let mut mine = changed("src/Shops/Shop.cs");
    mine.by_hand = true;
    let theirs = new("tmp/notes.txt");
    let left = sort(vec![mine, theirs], &CommitRules::default(), &BTreeMap::new(), &BTreeSet::new()).left;
    assert_eq!((left[0].can_discard, left[0].by.as_deref()), (false, Some("You")));
    assert_eq!((left[1].can_discard, left[1].by.as_deref()), (true, None));
}

#[test]
fn a_file_without_a_copy_is_never_discarded() {
    use LeftReason as R;
    let left = |file: Changed, prints: &BTreeSet<String>| {
        let left = sort(vec![file], &CommitRules::default(), &BTreeMap::new(), prints).left;
        (left[0].reason, left[0].can_discard)
    };
    let none = BTreeSet::new();
    let sized = |mut file: Changed, bytes: u64| {
        file.bytes = bytes;
        file
    };
    assert_eq!(left(new(".env.test"), &none), (R::Secret, false));
    assert_eq!(left(with_token(new("deploy/settings.json")), &none), (R::Secret, false));
    // Left out for another reason, it still holds one.
    let notes = with_token(new("tmp/notes.txt"));
    assert_eq!(left(notes.clone(), &none), (R::Made, false));
    assert_eq!(left(notes.clone(), &prints(&notes)), (R::Made, true), "the person said that it is none");

    assert_eq!(left(sized(changed("docs/menu.pdf"), 33 << 20), &none), (R::TooLarge, false));
    assert_eq!(left(sized(changed("docs/menu.pdf"), LARGEST_COPY), &none), (R::TooLarge, true));
    assert_eq!(left(sized(new("tmp/orders.bin"), 33 << 20), &none), (R::Made, false));
    let mut gone = sized(changed("tmp/orders.bin"), 33 << 20);
    gone.file.state = CommitFileState::Deleted;
    assert_eq!(left(gone, &none), (R::Made, true), "the project still has it");
}

#[test]
fn patterns_hold_in_every_folder() {
    let never = |pattern: &str, path: &str| Never::new(&[pattern.to_owned()]).covers(path);
    assert!(never("*.pem", "deploy/a.pem"));
    assert!(never("tmp/**", "web/tmp/a/b.txt"));
    assert!(never("docs", "docs/a.md"));
    assert!(never("docs/", "docs/a/b.md"));
    assert!(never("/docs/**", "docs/a.md"));
    assert!(!never("/docs/**", "web/docs/a.md"));
    assert!(!never("*.pem", "deploy/a.pem.md"));
    assert!(!never("", "a.md") && !never("  ", "a.md"));
    // With a mistake in it, it holds letter by letter.
    assert!(never("notes[1.txt", "a/notes[1.txt"));
}

#[test]
fn sizes_in_words() {
    assert_eq!([0, 1, 2048, 500 * 1024].map(size), ["1 KB", "1 KB", "2 KB", "500 KB"]);
    assert_eq!([1 << 20, 1_468_006, 20 << 20].map(size), ["1 MB", "1.4 MB", "20 MB"]);
}

#[test]
fn the_question_says_all_that_is_needed() {
    let open = [changed("src/Orders/OrderService.cs"), with_token(new("tests/Orders/OrderApiShould.cs"))];
    let diff = added("src/Orders/OrderService.cs", "if (clock.Now > shop.ClosesAt) return Refused();");
    let mut old = history();
    old.extend((0..30).map(|n| format!("CRT-{} Change {n}", 100 + n)));
    let text = question(&scope(), &open, &diff, &old, &CommitRules::default());
    for part in [
        "Refuse orders after closing",
        "An order after closing is refused",
        "Opening hours on holidays",
        "- src/Orders/OrderService.cs (changed, 2 KB, +4 -1)",
        "- tests/Orders/OrderApiShould.cs (new, 2 KB, +4 -0, holds a secret)",
        "clock.Now > shop.ClosesAt",
        "One commit for each concern",
        "Begin every subject with the ticket: \"CRT-733 \"",
        "- CRT-700 Show the menu by course",
        "notPartOfTask",
        "eitherWay",
    ] {
        assert!(text.contains(part), "{part}\n{text}");
    }
    assert!(text.contains("CRT-116 Change 16") && !text.contains("CRT-117 Change 17"), "20 subjects");
    let rules = CommitRules {
        group: CommitGroup::HandOver,
        message: CommitMessageStyle::Conventional,
        ..CommitRules::default()
    };
    let text = question(&scope(), &open, &diff, &[], &rules);
    assert!(text.contains("Exactly one commit") && text.contains("Conventional Commits"));
    assert!(!text.contains("Begin every subject") && !text.contains("The last commits"));
}

#[test]
fn the_diff_is_cut_fairly() {
    let small = added("a.cs", "one\ntwo");
    let large = |path: &str| added(path, &["a line of an order"; 5000].join("\n"));
    let text = cut(&format!("{small}{}{}", large("b.cs"), large("c.cs")), 10_000);
    assert!(text.len() < 10_200, "{}", text.len());
    assert!(text.contains("+one\n+two\n"));
    assert_eq!(text.matches("more lines of this file)").count(), 2);
    assert!(text.contains("+++ b/b.cs") && text.contains("+++ b/c.cs"));
    assert!(cut(&added("app.min.js", &"é".repeat(100_000)), 10_000).len() < 1000);
    assert_eq!(fair_share(&[10, 500, 500], 410), 200);
    assert_eq!(fair_share(&[], 10), usize::MAX);
}

#[test]
fn no_planted_value_comes_out() {
    let path = "tests/Orders/OrderApiShould.cs";
    for (value, text) in planted() {
        let mut file = new(path);
        file.secrets = secrets::scan(path, &text);
        let clean = secrets::mask_diff(&added(path, &text));
        assert!(!clean.contains(&value));
        let mut scope = scope();
        scope.goal = text.clone();
        let asked = question(&scope, std::slice::from_ref(&file), &clean, &history(), &CommitRules::default());
        assert!(!asked.contains(&value), "{asked}");

        let mut note = file.clone();
        note.file.path = "notes.txt".into();
        let sorted = sort(vec![file.clone(), note], &CommitRules::default(), &BTreeMap::new(), &BTreeSet::new());
        assert_eq!((sorted.open.len(), sorted.left.len()), (1, 1));
        assert!(!format!("{sorted:?}").contains(&value));

        for answer in [
            value.clone(),
            json!({ "commits": [{ "subject": "Try it", "files": [value] }] }).to_string(),
            json!({ "commits": [{ "subject": text, "files": [] }] }).to_string(),
            json!({ "commits": [], "out": [{ "file": path, "reason": value, "why": "" }] }).to_string(),
        ] {
            let error = read_answer(&answer, std::slice::from_ref(&file)).unwrap_err();
            assert!(!error.contains(&value), "{error}");
        }
    }
}

fn two() -> [Changed; 2] {
    [changed("src/Orders/OrderService.cs"), changed("src/Orders/OrderMapper.cs")]
}

fn good() -> serde_json::Value {
    json!({
        "commits": [{ "subject": "CRT-733 Refuse orders once the shop has closed", "files": ["src/Orders/OrderService.cs"] }],
        "out": [{ "file": "src/Orders/OrderMapper.cs", "reason": "notPartOfTask", "why": "Only reformatted." }]
    })
}

#[test]
fn a_good_answer_is_read() {
    let answer = good().to_string();
    for text in [
        answer.clone(),
        format!("```json\n{answer}\n```"),
        format!("Here it is:\n```\n{answer}\n```\nOne file is left out."),
        format!("The class {{ OrderMapper }} was only reformatted.\n```json\n{answer}\n```"),
    ] {
        let read = read_answer(&text, &two()).unwrap();
        assert_eq!(read.commits.len(), 1);
        assert_eq!(read.commits[0].files, [two()[0].file.clone()]);
        assert_eq!((read.left[0].reason, read.left[0].why.as_str()), (LeftReason::NotPartOfTask, "Only reformatted"));
    }
}

#[test]
fn a_file_with_a_secret_is_left_out_as_one() {
    let open = [changed("src/Orders/OrderService.cs"), with_token(changed("src/Orders/OrderMapper.cs"))];
    let left = read_answer(&good().to_string(), &open).unwrap().left;
    assert_eq!((left[0].reason, left[0].why.as_str()), (LeftReason::Secret, "Holds a key"));
    assert_eq!(left[0].secrets.len(), 1);
}

#[test]
fn a_bad_answer_says_what_is_wrong() {
    let refused = |change: &dyn Fn(&mut serde_json::Value)| {
        let mut answer = good();
        change(&mut answer);
        read_answer(&answer.to_string(), &two()).unwrap_err()
    };
    assert_eq!(refused(&|a| a["out"] = json!([])), "src/Orders/OrderMapper.cs is missing in the answer.");
    assert_eq!(
        refused(&|a| a["out"][0]["file"] = json!("src/Orders/OrderService.cs")),
        "src/Orders/OrderService.cs is in the answer more than once."
    );
    assert!(refused(&|a| a["out"][0]["file"] = json!("src/Orders/Invented.cs")).contains("not in the list"));
    assert!(refused(&|a| a["out"][0]["reason"] = json!("yours")).contains("notPartOfTask"));
    assert_eq!(refused(&|a| a["commits"][0]["files"] = json!([])), "Commit 1 has no files.");
    let subject = |text: &str| refused(&|a| a["commits"][0]["subject"] = json!(text));
    assert_eq!(subject("  "), "Commit 1 has no subject.");
    assert!(subject(&"a".repeat(101)).contains("longer than 100"));
    assert!(subject("Refuse\norders").contains("more than one line"));
    assert!(subject("Refuse orders, written with Claude").contains("names an agent"));
    assert!(subject(&format!("Use {} for orders", token())).contains("holds a secret"));
    assert!(refused(&|a| a["commits"][0]["body"] = json!("Co-authored-by: Builder")).contains("names an agent"));

    let whole = good().to_string();
    for broken in ["", "No.", "{", "[]", "{\"commits\": 3}", &whole[..whole.len() - 5]] {
        assert_eq!(read_answer(broken, &two()).unwrap_err(), "The answer is not the JSON that was asked for.");
    }
}

#[test]
fn a_tool_may_be_what_the_change_is_about() {
    let answer = json!({ "commits": [{ "subject": "Read the limits of Claude", "files": ["src/claude.rs"] }] });
    assert!(read_answer(&answer.to_string(), &[changed("src/claude.rs")]).is_ok());
}

#[test]
fn without_an_answer_all_is_one_commit() {
    let read = one_commit(&scope(), &two());
    assert_eq!(read.commits.len(), 1);
    assert_eq!(read.commits[0].subject, "Refuse orders after closing");
    assert_eq!(read.commits[0].files.len(), 2);
    assert!(read.left.is_empty());
    assert_eq!(with_key(read, Some("CRT-733"), &history()).commits[0].subject, "CRT-733 Refuse orders after closing");
    assert!(one_commit(&scope(), &[]).commits.is_empty());
    assert_eq!(one_commit(&Scope::default(), &two()).commits[0].subject, "Change OrderService.cs");
    let long = Scope { title: "order ".repeat(40), ..Scope::default() };
    assert!(one_commit(&long, &two()).commits[0].subject.chars().count() <= 100);
}

#[test]
fn messages_keep_to_the_rules() {
    let commit = |subject: &str, body: Option<&str>| PlannedCommit {
        id: "1".into(),
        subject: subject.into(),
        body: body.map(String::from),
        files: vec![changed("src/Orders/OrderService.cs").file],
    };
    let write = |c: &PlannedCommit, style, last| {
        let rules = CommitRules { message: style, last_line: last, ..CommitRules::default() };
        message(c, &rules, "Ida Holm <ida@example.org>", "Builder")
    };
    use CommitLastLine as L;
    use CommitMessageStyle as S;
    let plain = commit("CRT-733 Refuse orders", Some("Nobody waits for food that never comes."));
    let text = "CRT-733 Refuse orders\n\nNobody waits for food that never comes.";
    assert_eq!(write(&plain, S::History, L::Nothing), text);
    assert_eq!(write(&plain, S::SubjectAndReason, L::Nothing), text);
    assert_eq!(write(&plain, S::History, L::SignedOff), format!("{text}\n\nSigned-off-by: Ida Holm <ida@example.org>"));
    assert_eq!(write(&plain, S::History, L::CoAuthored), format!("{text}\n\nCo-authored-by: Builder"));

    for good in ["fix(orders): refuse late orders", "feat!: refuse late orders", "CRT-733 fix: refuse late orders"] {
        assert_eq!(write(&commit(good, None), S::Conventional, L::Nothing), good);
    }
    for bad in ["Refuse late orders", "fix(): refuse", "Note: refuse late orders"] {
        assert_eq!(write(&commit(bad, None), S::Conventional, L::Nothing), format!("chore: {bad}"));
    }
}

#[test]
fn the_ticket_leads_when_the_history_does_that() {
    assert!(key_leads(&history()));
    assert!(key_leads(&["[CRT-1] One".into(), "CRT-2: Two".into()]));
    assert!(!key_leads(&["One".into(), "CRT-2 Two".into()]));
    assert!(!key_leads(&[]));
}

/// Whatever changed and whatever the agent makes of it: every file is somewhere, once.
#[test]
fn no_file_is_lost_or_doubled() {
    let folders = ["src/Orders", "web/dist", "tmp", "test-results", "tests", ".openidea", "data", "bin"];
    let ends = ["cs", "png", "txt", "py", "pem", "json", "dll"];
    for seed in 1..400u64 {
        let mut dice = Dice(seed * 7919);
        let count = dice.roll(14);
        let mut all = Vec::new();
        for n in 0..count {
            let path = format!("{}/file{n}.{}", dice.pick(&folders).unwrap(), dice.pick(&ends).unwrap());
            let mut file = if dice.roll(2) == 0 { new(&path) } else { changed(&path) };
            file.by_hand = dice.roll(5) == 0;
            file.ignored = dice.roll(6) == 0;
            file.only_spaces = dice.roll(5) == 0;
            file.binary = dice.roll(6) == 0;
            file.bytes = [0, 2048, 3 << 20][dice.roll(3)];
            if dice.roll(5) == 0 {
                file = with_token(file);
            }
            all.push(file);
        }
        let mut decided = BTreeMap::new();
        for file in &all {
            let decision =
                [LeftDecision::Included, LeftDecision::LeftOut, LeftDecision::Discarded, LeftDecision::Moved];
            if dice.roll(4) == 0 {
                decided.insert(file.file.path.clone(), decision[dice.roll(4)]);
            }
        }
        let sorted = sort(all.clone(), &CommitRules::default(), &decided, &BTreeSet::new());

        let (mut groups, mut out) = (vec![Vec::new(); 3], Vec::new());
        for file in &sorted.open {
            match dice.roll(4) {
                3 => out.push(json!({ "file": file.file.path, "reason": "eitherWay", "why": "" })),
                n => groups[n].push(file.file.path.clone()),
            }
        }
        let commits: Vec<_> = groups
            .iter()
            .filter(|g| !g.is_empty())
            .map(|files| json!({ "subject": "Refuse late orders", "files": files }))
            .collect();
        let answer = json!({ "commits": commits, "out": out }).to_string();
        for grouped in [read_answer(&answer, &sorted.open).unwrap(), one_commit(&scope(), &sorted.open)] {
            let mut paths: Vec<&str> = grouped
                .commits
                .iter()
                .flat_map(|c| &c.files)
                .chain(grouped.left.iter().chain(&sorted.left).map(|l| &l.file))
                .map(|f| f.path.as_str())
                .collect();
            paths.sort_unstable();
            let mut expected: Vec<&str> = all.iter().map(|f| f.file.path.as_str()).collect();
            expected.sort_unstable();
            assert_eq!(paths, expected, "seed {seed}");
        }
        for left in &sorted.left {
            assert!(!left.why.is_empty() && !left.why.ends_with('.'));
        }
        // A file that is a secret by its name is never open without an answer about it.
        assert!(!sorted.open.iter().any(|f| secrets::by_name(&f.file.path)));
    }
}
