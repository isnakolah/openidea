mod example;

use example::{BAR, PAGE, PROPOSAL, project, put};
use ide_design::{FOLDER, Finding, check, fix, read};
use std::path::Path;

const NEXT: &str = "next/add-from-ticket/page.json";
const DRAWING: &str = "next/add-from-ticket/bar.usual.html";

fn found(root: &Path) -> Vec<Finding> {
    check(root, &["Globex".to_owned()]).unwrap()
}

/// The findings of the example with these files over it.
fn with(more: &[(&str, &str)]) -> Vec<Finding> {
    found(project(more).path())
}

#[track_caller]
fn wants(findings: &[Finding], bad: bool, path: &str, text: &str) {
    assert!(
        findings.iter().any(|f| f.bad == bad && f.path == path && f.text.contains(text)),
        "no {} finding \"{text}\" for {path} in {findings:#?}",
        if bad { "bad" } else { "mild" }
    );
}

#[track_caller]
fn bad(more: &[(&str, &str)], path: &str, text: &str) {
    wants(&with(more), true, path, text);
}

/// A warning, and nothing that is bad.
#[track_caller]
fn warns(more: &[(&str, &str)], path: &str, text: &str) {
    let findings = with(more);
    wants(&findings, false, path, text);
    assert!(findings.iter().all(|f| !f.bad), "{findings:#?}");
}

/// The proposal with one line in place of its second button.
fn drawing(line: &str) -> String {
    let button = "<button class=\"Button__button new__fromTicket\">From Ticket…</button>";
    PROPOSAL.replace(button, &format!("{button}\n  {line}"))
}

#[test]
fn the_example_has_nothing_to_say() {
    assert_eq!(with(&[]), []);
    assert_eq!(found(tempfile::tempdir().unwrap().path()), [], "no book");
}

#[test]
fn json_that_cannot_be_read() {
    bad(&[(NEXT, "{")], NEXT, "can't be read");
    bad(&[(NEXT, &PAGE.replace("980", "\"wide\""))], NEXT, "can't be read");
    let conflict = "{\n<<<<<<< HEAD\n  \"title\": \"A\"\n=======\n>>>>>>> other\n}\n";
    bad(&[(NEXT, conflict)], NEXT, "Git left a conflict");
    bad(
        &[("next/add-from-ticket/page.css", "<<<<<<< HEAD\n=======\n>>>>>>> other\n")],
        "next/add-from-ticket/page.css",
        "conflict",
    );
    bad(&[("book.json", "{")], "book.json", "can't be read");
    bad(&[("book.json", "{ \"format\": 3 }")], "book.json", "newer OpenIDEA");
}

#[test]
fn an_unknown_field_is_only_told() {
    let page = PAGE.replace("\n}\n", ",\n  \"mood\": \"calm\"\n}\n");
    warns(&[(NEXT, &page)], NEXT, "unknown field \"mood\"");
}

#[test]
fn ids_and_files_that_do_not_fit() {
    bad(&[(NEXT, &PAGE.replace("\"bar\"", "\"Bar\""))], NEXT, "can't be a frame's id");
    bad(&[("next/Orders/page.json", PAGE)], "next/Orders", "folder has only a to z");
    bad(&[("next/add-from-ticket/old.usual.html", BAR)], "next/add-from-ticket/old.usual.html", "no page.json names");
    bad(&[("notes.txt", "x\n")], "notes.txt", "nothing in the book names");
    bad(&[("styles/lost.css", ".lost__a {}\n")], "styles/lost.css", "does not name this sheet");
    bad(
        &[("styles/order.txt", "tokens\nbase\nicons\nButton\nboard\ngone\n")],
        "styles/order.txt",
        "\"gone\" is not in the book",
    );

    let dir = project(&[]);
    std::fs::remove_file(dir.path().join(FOLDER).join(DRAWING)).unwrap();
    wants(&found(dir.path()), true, DRAWING, "missing");
    let dir = project(&[]);
    std::fs::remove_file(dir.path().join(FOLDER).join("next/add-from-ticket/from/bar.usual.html")).unwrap();
    wants(&found(dir.path()), true, NEXT, "the drawing it was copied from");
}

// macOS and Windows can't even hold two such files.
#[cfg(target_os = "linux")]
#[test]
fn names_that_differ_only_by_case() {
    bad(&[("styles/Board.css", ".x {}\n")], "styles/board.css", "only by upper and lower case");
}

#[test]
fn a_name_that_leads_nowhere() {
    bad(&[(NEXT, &PAGE.replace("\"factory\"", "\"other\""))], NEXT, "the group \"other\"");
    let row = PAGE.replace("\"x\": 0,", "\"row\": \"top\",\n      \"x\": 0,");
    bad(&[(NEXT, &row)], NEXT, "the row \"top\"");
    let entry = PAGE.replace("\"becomes\"", "\"entry\": \"screen\",\n      \"becomes\"");
    bad(&[(NEXT, &entry)], NEXT, "the entry \"screen\"");
    let option = PAGE.replace("\"becomes\"", "\"option\": \"E\",\n      \"becomes\"");
    bad(&[(NEXT, &option)], NEXT, "the option \"E\"");
    bad(&[(NEXT, &PAGE.replace("\"work-board/bar/usual\"", "\"the board\""))], NEXT, "\"from\" is written");
    bad(&[(NEXT, &PAGE.replace("\"work-board/bar\"", "\"the board\""))], NEXT, "\"becomes\" is written");
    bad(
        &[(DRAWING, &drawing("<img src=\"book:pictures/gone.png\">"))],
        DRAWING,
        "pictures/gone.png is not in the book",
    );
    let entries =
        "[\n  { \"id\": \"a\", \"name\": \"A\", \"state\": \"inUse\", \"frame\": \"x/y\", \"uses\": [\"b\"] }\n]\n";
    let findings = with(&[("entries/screens.json", entries)]);
    wants(&findings, true, "entries/screens.json", "the frame \"x/y\"");
    wants(&findings, true, "entries/screens.json", "the entry \"b\"");
}

#[test]
fn a_comment_on_an_entry_that_is_not_there() {
    let entries = "[\n  { \"id\": \"accent\", \"name\": \"Accent\", \"state\": \"inUse\" }\n]\n";
    let thread = "{\n  \"entry\": \"accent\",\n  \"about\": \"open\",\n  \"messages\": [\n    { \"by\": \"You\", \"at\": \"2026-01-15T10:00:00Z\", \"text\": \"Too bright?\" }\n  ]\n}\n";
    let path = "comments/c-0a1b2c3d.json";
    assert_eq!(with(&[("entries/colours.json", entries), (path, thread)]), []);
    bad(&[(path, thread)], path, "the entry \"accent\" is not in the book");
}

#[test]
fn a_built_frame_that_is_gone_is_only_told() {
    let gone = PAGE.replace("work-board/bar", "old-board/bar");
    warns(&[(NEXT, &gone)], NEXT, "the built screen old-board/bar is gone, named by \"from\" and \"becomes\"");
    // A name Built never had is a new screen.
    let new = PAGE.replace("\"becomes\": \"work-board/bar\"", "\"becomes\": \"tickets/list\"");
    assert_eq!(with(&[(NEXT, &new)]), []);
}

#[test]
fn a_drawing_runs_nothing_and_leads_nowhere() {
    for (line, text) in [
        ("<script>x()</script>", "a script"),
        ("<p onclick=\"x()\">a</p>", "a handler, onclick"),
        ("<a href=\"https://example.com\">a</a>", "a link"),
        ("<form action=\"/x\"></form>", "a form"),
        ("<img src=\"https://example.com/a.png\">", "an address outside"),
        ("<p style=\"background: url(&quot;/a.png&quot;)\">a</p>", "an address outside"),
        ("<link rel=\"stylesheet\">", "<link>"),
    ] {
        let findings = with(&[(DRAWING, &drawing(line))]);
        let found = findings.iter().find(|f| f.path == DRAWING && f.bad && f.text.contains(text));
        assert_eq!(found.unwrap_or_else(|| panic!("{line}: {findings:#?}")).line, Some(7), "{line}");
        assert!(findings.iter().all(|f| !f.text.contains("example.com")), "an address is not repeated");
    }
    bad(&[(DRAWING, &format!("{PROPOSAL}<p>two</p>\n"))], DRAWING, "");
    let css = "@import \"a.css\";\n.new__fromTicket {\n  background: url(https://example.com/a.png);\n}\n";
    let findings = with(&[("next/add-from-ticket/page.css", css)]);
    let lines: Vec<_> = findings.iter().filter(|f| f.bad).map(|f| f.line).collect();
    assert_eq!(lines, [Some(1), Some(3)]);
}

#[test]
fn a_missing_sheet_or_icon() {
    let page = BAR.replace("board__bar", "bord__bar");
    let findings = with(&[(DRAWING, &page)]);
    let first = findings.iter().find(|f| f.path == DRAWING).unwrap();
    assert_eq!(
        first.to_string(),
        "next/add-from-ticket/bar.usual.html:1  the sheet \"bord\" is not in the book. Did you mean \"board\"?"
    );
    bad(
        &[(DRAWING, &PROPOSAL.replace("\"add\"", "\"ad\""))],
        DRAWING,
        "the icon \"ad\" is not in the book. Did you mean \"add\"?",
    );

    warns(&[(DRAWING, &drawing("<p class=\"board__baz\">a</p>"))], DRAWING, "\"board\" has no rule for \"board__baz\"");
    let built = BAR.replace("board__bar", "board__baz");
    let from = "next/add-from-ticket/from/bar.usual.html";
    assert_eq!(with(&[("built/work-board/bar.usual.html", &built), (from, &built)]), [], "normal on Built");
}

#[test]
fn a_name_of_another_product_is_no_sheet() {
    // `card__title` is plain CSS there, with a rule in a sheet of another name or with none.
    let html = drawing("<p class=\"card__title md:flex\">a</p>");
    bad(&[(DRAWING, &html)], DRAWING, "the sheet \"card\" is not in the book");
    let sheet = "/* src/site.css */\n.card__title {\n  margin: 0;\n}\n.md\\:flex {\n  display: flex;\n}\n";
    let with_rule = [
        (DRAWING, html.as_str()),
        ("styles/site.css", sheet),
        ("styles/order.txt", "tokens\nbase\nicons\nButton\nboard\nsite\n"),
    ];
    assert_eq!(with(&with_rule), []);
    let built = "<p class=\"card__title\">One</p>\n";
    assert_eq!(with(&[(DRAWING, &html), ("built/work-board/bar.paused.html", built)]), []);
}

#[test]
fn a_drawing_only_this_machine_has_says_what_to_do() {
    let dir = project(&[]);
    std::fs::remove_file(dir.path().join(FOLDER).join(DRAWING)).unwrap();
    let findings = found(dir.path());
    let spot = "page add-from-ticket, frame bar, state usual";
    wants(&findings, true, DRAWING, spot);
    wants(&findings, true, DRAWING, "Draw it again");
    wants(&findings, true, DRAWING, "512 KB must be cut");

    put(dir.path(), DRAWING, drawing(&format!("<pre>{}</pre>", "a".repeat(700 << 10))));
    let findings = found(dir.path());
    let told = findings.iter().find(|f| f.path == DRAWING && f.bad).unwrap();
    assert!(told.text.contains(spot) && told.text.contains("the drawing is 701 KB"), "{told}");
    assert!(told.text.contains("Cut it or draw it again"), "{told}");
}

#[test]
fn the_list_of_screens_is_looked_at() {
    let list = "screens/work-board/bar.json";
    let screen = "{\n  \"title\": \"Bar\",\n  \"page\": \"Work Board\",\n  \"address\": \"/board\",\n  \"width\": 980,\n  \"states\": [\n    { \"id\": \"usual\", \"title\": \"Usual\" }\n  ]\n}\n";
    assert_eq!(with(&[(list, screen), ("README.md", "# The design book\n")]), []);
    let host = screen.replace("/board", "https://example.com/board");
    bad(&[(list, &host)], list, "address:");
    let findings = with(&[(list, &host)]);
    assert!(findings.iter().all(|f| !f.text.contains("example.com")), "an address is not repeated");
    warns(&[(list, &screen.replace("\n}\n", ",\n  \"mood\": \"calm\"\n}\n"))], list, "unknown field \"mood\"");
    let mail = format!("ida{}initech.dev", '@');
    let findings = with(&[("README.md", &format!("Ask {mail}\n"))]);
    wants(&findings, true, "README.md", "a mail address");
    assert!(findings.iter().all(|f| !f.to_string().contains(&mail)));
}

#[test]
fn what_values_gives_is_in_no_finding() {
    let mail = format!("ida{}initech.dev", '@');
    let text = format!("<p>{mail} {}-42 Globex</p>", "ABC");
    let values = ide_design::private::values(&text, &[], &["globex".to_owned()]);
    let values: Vec<String> = values.into_iter().map(|(_, _, value)| value).collect();
    assert_eq!(values.len(), 3, "{values:?}");
    let findings = with(&[(DRAWING, &drawing(&text))]);
    assert_eq!(findings.iter().filter(|f| f.path == DRAWING && f.bad).count(), 3, "{findings:#?}");
    for value in values {
        assert!(findings.iter().all(|f| !f.to_string().contains(&value)), "{findings:#?}");
    }
}

#[test]
fn a_page_with_its_own_styles_names_no_sheets() {
    let page = PAGE.replace("\"place\": 10,", "\"place\": 10,\n  \"ownStyles\": true,");
    let html = drawing("<p class=\"other__a\" style=\"color: #fff\">a</p>");
    assert_eq!(with(&[(NEXT, &page), (DRAWING, &html)]), []);
}

#[test]
fn styles_that_are_likely_a_mistake() {
    warns(&[(DRAWING, &drawing("<p style=\"color: #fff\">a</p>"))], DRAWING, "no token");
    assert_eq!(with(&[(DRAWING, &drawing("<p style=\"color: var(--space-4)\">a</p>"))]), []);
    let css = ".new__fromTicket {\n  margin: 0;\n}\n.new__gone {\n  margin: 0;\n}\n";
    warns(&[("next/add-from-ticket/page.css", css)], "next/add-from-ticket/page.css", "no frame uses: new__gone");
}

#[test]
fn more_than_a_limit() {
    let long = |kilobytes: usize| drawing(&format!("<pre>{}</pre>", "a".repeat(kilobytes << 10)));
    bad(&[(DRAWING, &long(513))], DRAWING, "At most 512 KB");
    warns(&[(DRAWING, &long(97))], DRAWING, "under 96 KB");

    let dir = project(&[(DRAWING, &drawing("<img src=\"book:pictures/a.png\">"))]);
    put(dir.path(), "pictures/a.png", vec![0; (2 << 20) + 1]);
    wants(&found(dir.path()), true, "pictures/a.png", "at most 2 MB");

    // 25 states in one frame, then 61 frames on one page.
    let state = |i: usize| format!("{{ \"id\": \"s{i}\", \"title\": \"S\" }}");
    let page = |frames: &[String]| format!("{{ \"title\": \"Many\", \"frames\": [{}] }}", frames.join(","));
    let frame = |id: &str, states: &str| {
        format!(
            "{{ \"id\": \"{id}\", \"title\": \"F\", \"x\": 0, \"y\": 0, \"width\": 1, \"height\": 1, \"states\": [{states}] }}"
        )
    };
    let states: Vec<String> = (0..25).map(state).collect();
    bad(&[("next/many/page.json", &page(&[frame("one", &states.join(","))]))], "next/many/page.json", "25 states");
    let frames: Vec<String> = (0..61).map(|i| frame(&format!("f{i}"), &state(0))).collect();
    wants(&with(&[("next/many/page.json", &page(&frames))]), false, "next/many/page.json", "61 frames");
}

#[test]
fn a_page_stands_in_a_part_of_its_group() {
    let book = |parts: &str| {
        format!(
            "{{\n  \"format\": 2,\n  \"groups\": [\n    {{ \"id\": \"factory\", \"title\": \"F\", \"parts\": [{parts}] }}\n  ]\n}}\n"
        )
    };
    let page = PAGE.replacen("\"place\"", "\"part\": \"top\",\n  \"place\"", 1);
    let top = "{ \"id\": \"top\", \"title\": \"Top\" }";
    let with_parts = |parts: &str| with(&[("book.json", &book(parts)), (NEXT, &page)]);
    wants(&with_parts(""), true, NEXT, "the part \"top\" is not one of its group");
    assert!(!with_parts(top).iter().any(|f| f.text.contains("the part")));
    wants(&with_parts(&format!("{top}, {top}")), true, "book.json", "two parts of \"factory\"");
}

#[test]
fn the_written_form_is_asked_for_and_put_right() {
    let loose = "<div class=\"board__bar\"><p>One</p></div>";
    let dir =
        project(&[(DRAWING, loose), ("book.json", "{\"format\":2,\"groups\":[{\"id\":\"factory\",\"title\":\"F\"}]}")]);
    let findings = found(dir.path());
    wants(&findings, true, DRAWING, "not in the written form");
    wants(&findings, true, "book.json", "not in the written form");
    let before = read(dir.path()).unwrap().unwrap();
    assert_eq!(fix(dir.path()).unwrap(), ["book.json", DRAWING]);
    assert_eq!(found(dir.path()).iter().filter(|f| f.bad).count(), 0);
    assert_eq!(read(dir.path()).unwrap().unwrap().book.pages, before.book.pages);
    assert!(fix(dir.path()).unwrap().is_empty());
}

#[test]
fn a_file_that_cannot_be_read_is_not_put_right() {
    let dir = project(&[(NEXT, "{")]);
    assert!(fix(dir.path()).unwrap().is_empty());
    assert_eq!(std::fs::read_to_string(dir.path().join(FOLDER).join(NEXT)).unwrap(), "{");
}

#[test]
fn a_private_word_is_found_and_never_repeated() {
    let ticket = format!("{}-42", "ABC");
    for (text, kind) in [("Ask Globex first", "private list"), (ticket.as_str(), "a ticket"), ("ORD-42", "")] {
        let findings = with(&[(DRAWING, &drawing(&format!("<p>{text}</p>")))]);
        if kind.is_empty() {
            assert_eq!(findings, [], "a sample");
            continue;
        }
        wants(&findings, true, DRAWING, kind);
        assert!(findings.iter().all(|f| f.line == Some(7) && !f.to_string().contains(text)), "{findings:#?}");
    }
    let findings = with(&[("next/globex/page.json", PAGE)]);
    wants(&findings, true, "next/globex/page.json", "in the file's name");
}

#[test]
fn options_without_a_choice_are_told() {
    let option = PAGE.replace("\"becomes\"", "\"option\": \"A\",\n      \"becomes\"");
    warns(&[(NEXT, &option)], NEXT, "it offers no choice");
    let choice = "  ],\n  \"choice\": {\n    \"question\": \"Which?\",\n    \"options\": [\n      { \"letter\": \"A\", \"title\": \"First\", \"tradeoff\": \"\" },\n      { \"letter\": \"B\", \"title\": \"Second\", \"tradeoff\": \"\" }\n    ]\n  }\n}\n";
    let offered = option.replace("  ]\n}\n", choice);
    assert_ne!(offered, option);
    assert_eq!(with(&[(NEXT, &offered)]), []);
}

#[test]
fn two_proposals_for_one_screen() {
    let second = [
        ("next/again/page.json", PAGE.replace("Add a Task", "Take a Task")),
        ("next/again/bar.usual.html", BAR.to_owned()),
        ("next/again/from/bar.usual.html", BAR.to_owned()),
    ];
    let more = |page: &str| {
        let mut files: Vec<(&str, String)> = second.to_vec();
        files[0].1 = page.to_owned();
        let files: Vec<(&str, &str)> = files.iter().map(|(path, content)| (*path, content.as_str())).collect();
        with(&files)
    };
    let page = second[0].1.as_str();
    wants(&more(page), true, "next/again/page.json", "both become work-board/bar");
    // The same when neither says so but both were copied from it.
    let silent = page.replace("      \"becomes\": \"work-board/bar\",\n", "");
    wants(&more(&silent), true, "next/again/page.json", "both become work-board/bar");
    let option = page.replace("\"becomes\"", "\"option\": \"B\",\n      \"becomes\"");
    assert!(more(&option).iter().all(|f| !f.bad && f.text.contains("offers no choice")), "{:#?}", more(&option));
    let copy = page.replace("\n}\n", ",\n  \"copyOf\": \"add-from-ticket\"\n}\n");
    assert_eq!(more(&copy), []);
}
