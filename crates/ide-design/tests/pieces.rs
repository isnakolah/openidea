//! Reading, cutting, comparing and drawing on the example book of the plan.

mod example;

use example::{BAR, PROPOSAL, project};
use ide_design::draw::{self, DrawInput, PageInput, ReadInput};
use ide_design::*;
use std::collections::BTreeSet;
use std::path::Path;

fn book(root: &Path) -> DesignBook {
    read(root).unwrap().unwrap().book
}

fn sheets() -> (tempfile::TempDir, Sheets) {
    let dir = project(&[]);
    let sheets = Sheets::read(dir.path()).unwrap();
    (dir, sheets)
}

fn set(names: &[&str]) -> BTreeSet<String> {
    names.iter().map(|name| (*name).to_owned()).collect()
}

fn asked(json: &str) -> DrawInput {
    serde_json::from_str(json).unwrap()
}

/// Plans, answers and writes, as the command line does.
fn draw_it(root: &Path, json: &str) -> String {
    let book = book(root);
    let plan = asked(json).plan(root, &book).unwrap();
    let text = draw::plan_text(root, &book, &Shared::read(root).unwrap(), &plan).unwrap();
    draw::apply(root, &book, &plan).unwrap();
    text
}

fn text_of(root: &Path, path: &str) -> String {
    std::fs::read_to_string(root.join(FOLDER).join(path)).unwrap()
}

/// About 60 KB: a board of columns, each with cards that are not all alike.
fn large() -> String {
    let mut html = String::from("<div class=\"board__columns\">");
    for column in 0..12 {
        html.push_str(&format!("<section class=\"board__column\" id=\"column-{column}\"><h2>Column {column}</h2>"));
        for card in 0..24 {
            let mark = if card % 3 == 0 { "<span class=\"board__mark\">Needs you</span>" } else { "" };
            html.push_str(&format!(
                "<article class=\"board__card board__card{card}\"><h3 class=\"board__title\">Refund an order that was paid twice {column}-{card}</h3>{mark}<p class=\"board__by\">Noor Bakr</p></article>"
            ));
        }
        html.push_str("</section>");
    }
    html + "</div>"
}

#[test]
fn a_drawing_has_one_form() {
    let tidied = tidy(include_str!("data/new-task.html")).unwrap();
    assert_eq!(tidied, include_str!("data/new-task.tidy.html"));
    for html in [include_str!("data/new-task.html"), BAR, PROPOSAL, &large()] {
        let once = tidy(html).unwrap();
        assert_eq!(tidy(&once).unwrap(), once);
    }
    assert_eq!(tidy(BAR).unwrap(), BAR);
    assert_eq!(tidy(PROPOSAL).unwrap(), PROPOSAL);
}

#[test]
fn white_space_that_shows_stays() {
    for html in [
        "<div data-keep=\"\"><span>  let </span><span>x</span>\n  </div>\n",
        "<textarea>\n\n  two</textarea>\n",
        "<p>a&nbsp;b &lt;c&gt;</p>\n",
    ] {
        assert_eq!(tidy(html).unwrap(), html);
    }
    // A long text with a mark against it: a new line there would show as a blank.
    let long = format!("<p>{}<b>x</b>, and on</p>\n", "word ".repeat(60).trim_end());
    assert_eq!(tidy(&long).unwrap(), long);
    let style = tidy("<div><style>.a{gap:1px}</style><p>x</p></div>").unwrap();
    assert_eq!(style, "<div>\n  <style>\n    .a {\n      gap: 1px;\n    }\n  </style>\n  <p>x</p>\n</div>\n");
    assert_eq!(tidy(&style).unwrap(), style);
}

#[test]
fn a_drawing_only_draws() {
    for bad in [
        "<p>a</p><p>b</p>",
        "text",
        "<div><script>1</script></div>",
        "<div onclick=\"1\"></div>",
        "<a href=\"https://example.com\">x</a>",
        "<img src=\"https://example.com/a.png\">",
        "<img src=\"book:pictures/../book.json\">",
        "<div style=\"background: url(//example.com/a.png)\"></div>",
        "<form action=\"/x\"></form>",
        "<div><p></p><style>.a{gap:1px}</style></div>",
        "<div><style>@import \"a.css\";</style></div>",
        "<iframe></iframe>",
    ] {
        assert!(tidy(bad).is_err(), "{bad}");
    }
    assert!(tidy(&format!("{}{}", "<div>".repeat(5000), "</div>".repeat(5000))).is_err());
    tidy("<a href=\"#x\"><img src=\"book:pictures/0a.png\"></a>").unwrap();
}

#[test]
fn an_outline_of_a_large_frame_is_short() {
    let html = tidy(&large()).unwrap();
    assert!(html.len() > 50_000, "{}", html.len());
    let text = outline(&html, &OutlineOptions::default());
    assert!(text.chars().count() <= 6_000, "{}", text.chars().count());
    assert!(text.lines().count() <= 126);
    assert!(text.contains("lines more under"), "{text}");
    // What it names can be read.
    let named = text.lines().find_map(|l| l.split_once("more under ")).unwrap().1.trim_end_matches(". Read that part.");
    piece(&html, &At::Selector(named.into())).unwrap();
}

#[test]
fn an_outline_says_what_a_thing_is() {
    let text = outline(PROPOSAL, &OutlineOptions::default());
    assert_eq!(
        text,
        "div.board__bar\n  button.Button__button.Button__primary \"New Task\"\n    svg [icon add] 16×16\n  \
         button.Button__button.new__fromTicket \"From Ticket…\"\n"
    );
    let rows = format!("<ul>{}</ul>", "<li class=\"row\">Order</li>".repeat(14));
    assert!(outline(&rows, &OutlineOptions::default()).contains("  … 12 more like it"));
    let folded = outline(PROPOSAL, &OutlineOptions { depth: Some(0), ..OutlineOptions::default() });
    assert_eq!(folded, "div.board__bar … 3 inside\n");
}

#[test]
fn a_part_is_named_once() {
    let one = piece(PROPOSAL, &At::Text("From Ticket…".into())).unwrap();
    assert_eq!(one, "<button class=\"Button__button new__fromTicket\">From Ticket…</button>\n");
    let many = piece(PROPOSAL, &At::Selector(".Button__button".into())).unwrap_err();
    assert!(
        many.message.contains("2 elements") && many.message.contains(".Button__primary, .new__fromTicket"),
        "{many}"
    );
    let none = piece(PROPOSAL, &At::Selector(".Button__primry".into())).unwrap_err();
    assert!(none.message.contains("There are:"), "{none}");
    assert_eq!(find(PROPOSAL, "Ticket"), [".new__fromTicket"]);
    // Every selector that is offered names one element.
    let html = tidy(&large()).unwrap();
    let found = find(&html, "Noor Bakr");
    assert_eq!(found.len(), 20);
    for selector in found {
        assert!(piece(&html, &At::Selector(selector.clone())).unwrap().contains("Noor Bakr"), "{selector}");
    }
}

#[test]
fn a_cut_keeps_what_the_drawing_needs() {
    let dir = project(&[("styles/board.css", include_str!("data/board.css"))]);
    let sheets = Sheets::read(dir.path()).unwrap();
    let css = sheets.cut(&set(&["board__bar", "Button__button"]));
    for kept in [
        "--space-4: 4px",
        "body {",
        ".board__bar {",
        ".board__bar:hover",
        ":not(.board__off)",
        "@media (max-width: 600px)",
    ] {
        assert!(css.contains(kept), "{kept}\n{css}");
    }
    for gone in [".board__other", ".board__bar .board__off", "keyframes", ".Button__primary", ".icons__icon"] {
        assert!(!css.contains(gone), "{gone}\n{css}");
    }
    assert_eq!(sheets.source("board__bar"), Some("src/features/factory/board/board.module.css"));
    let missing = sheets.missing(&set(&["bord__bar", "board__nope", "new__x", "board__bar"]));
    assert_eq!(missing.len(), 2);
    assert_eq!((missing[0].class.as_str(), missing[0].has_sheet), ("board__nope", true));
    assert_eq!((missing[1].has_sheet, missing[1].near.as_deref()), (false, Some("board")));
}

#[test]
fn a_part_is_styled_as_in_the_window_it_was_cut_from() {
    let sheet = "/* src/site.css */\n.card__title {\n  margin: 1px;\n}\n.md\\:flex {\n  display: flex;\n}\n\
                 @media (min-width: 1024px) {\n  .card__title {\n    margin: 2px;\n  }\n}\n\
                 @media (max-width: 600px) {\n  .card__title {\n    margin: 3px;\n  }\n}\n\
                 @media (hover: hover) {\n  .card__title {\n    margin: 4px;\n  }\n}\n";
    let dir = project(&[
        ("styles/site.css", sheet),
        ("styles/order.txt", "tokens\nbase\nicons\nButton\nboard\nsite\n"),
        (
            "next/add-from-ticket/page.css",
            "@media (min-width: 1024px) {\n  .new__fromTicket {\n    margin: 5px;\n  }\n}\n",
        ),
    ]);
    let sheets = Sheets::read(dir.path()).unwrap();
    let classes = set(&["card__title", "md:flex"]);
    assert_eq!(sheets.missing(&classes), []);
    assert_eq!(sheets.source("card__title"), Some("src/site.css"));
    let whole = sheets.cut(&classes);
    assert!(whole.contains(".md\\:flex {") && whole.matches("@media").count() == 3, "{whole}");
    let wide = sheets.cut_in(&classes, 1280.0);
    assert!(wide.contains("margin: 2px") && !wide.contains("margin: 3px"), "{wide}");
    assert!(wide.contains("@media (hover: hover)") && wide.matches("@media").count() == 1, "{wide}");
    let narrow = sheets.cut_in(&classes, 390.0);
    assert!(!narrow.contains("margin: 2px") && narrow.contains("margin: 3px"), "{narrow}");

    // The frame is 200 wide, the window it was cut from 1280.
    let (book, shared) = (book(dir.path()), Shared::read(dir.path()).unwrap());
    let page = book.pages.iter().find(|p| p.id == "add-from-ticket").unwrap();
    let html = "<p class=\"card__title new__fromTicket\" data-window=\"1280\">x</p>";
    let document = compose(dir.path(), &shared, page, html, (200.0, 40.0)).unwrap();
    assert!(document.contains("margin: 2px") && document.contains("margin: 5px"), "{document}");
    assert!(!document.contains("margin: 3px") && !document.contains("min-width"), "{document}");
    let without =
        compose(dir.path(), &shared, page, &html.replace(" data-window=\"1280\"", ""), (200.0, 40.0)).unwrap();
    assert!(without.contains("(min-width: 1024px)"), "{without}");
    assert_eq!(compare(&html.replace("1280", "390"), html, "", &sheets).unwrap().differences, []);
}

#[test]
fn a_document_has_the_scheme_of_the_capture() {
    let dir = project(&[]);
    let theme = || {
        let (book, shared) = (book(dir.path()), Shared::read(dir.path()).unwrap());
        compose(dir.path(), &shared, &book.pages[0], "<p>x</p>", (10.0, 10.0)).unwrap()
    };
    let board = || {
        let written = canvas(dir.path(), "work-board", &dir.path().join("boards")).unwrap();
        std::fs::read_to_string(&written[0]).unwrap()
    };
    assert!(theme().contains("data-theme=\"dark\""));
    example::put(dir.path(), "screens/open.json", "{}\n");
    assert!(theme().contains("data-theme=\"dark\"") && board().contains("data-theme=\"dark\""), "not settled yet");
    example::put(dir.path(), "screens/open.json", "{ \"scheme\": \"light\" }\n");
    assert!(theme().contains("data-theme=\"light\"") && board().contains("data-theme=\"light\""));
}

#[test]
fn a_document_stands_alone() {
    let dir = project(&[
        ("pictures/0a.png", "\u{89}PNG"),
        (
            "next/add-from-ticket/page.css",
            ".new__fromTicket {\n  content: \"</style>\";\n  margin-left: var(--space-4);\n}\n",
        ),
    ]);
    let (book, shared) = (book(dir.path()), Shared::read(dir.path()).unwrap());
    let page = book.pages.iter().find(|p| p.id == "add-from-ticket").unwrap();
    let html = PROPOSAL.replace("From Ticket…", "<img src=\"book:pictures/0a.png\"><img src=\"book:pictures/0b.png\">");
    let document = compose(dir.path(), &shared, page, &html, (980.0, 40.0)).unwrap();
    assert!(document.contains("<path d=\"M8 3v10M3 8h10\">"), "{document}");
    assert!(document.contains("data:image/png;base64,") && !document.contains("book:"));
    assert!(document.contains("width: 980px") && document.contains("animation: none !important"));
    assert_eq!(document.matches("</style>").count(), 1);
    // Only the token that is used.
    assert!(document.contains("--space-4: 4px") && document.contains("--space-8: 8px"));
    let plain = compose(dir.path(), &shared, page, "<p>x</p>", (10.0, 10.0)).unwrap();
    assert!(!plain.contains("--space-4: 4px"));
    assert!(compose(dir.path(), &shared, page, "<script>1</script>", (1.0, 1.0)).is_err());
}

#[test]
fn small_differences_are_found() {
    use DifferenceKind::*;
    let (_dir, sheets) = sheets();
    let row = "<div class=\"row\"><b>One</b></div><div class=\"row\"><b>Two</b></div>";
    let cases: Vec<(&str, String, String, Vec<DifferenceKind>)> = vec![
        ("nothing", row.into(), row.into(), vec![]),
        ("a text", row.into(), row.replace("Two", "Three"), vec![Text]),
        ("a class", row.into(), row.replacen("class=\"row\"", "class=\"row on\"", 1), vec![Class]),
        ("added", row.into(), format!("{row}<div class=\"row\"><b>New</b></div>"), vec![Added]),
        ("added first", row.into(), format!("<div class=\"row\"><b>New</b></div>{row}"), vec![Added]),
        ("removed", row.into(), "<div class=\"row\"><b>Two</b></div>".into(), vec![Removed]),
        (
            "style",
            "<p style=\"gap: 1px; color: red\">x</p>".into(),
            "<p style=\"gap: 2px; color: red\">x</p>".into(),
            vec![Style],
        ),
        ("attribute", "<p title=\"a\">x</p>".into(), "<p>x</p>".into(), vec![Attribute]),
        ("icon", "<svg data-icon=\"add\"></svg>".into(), "<svg data-icon=\"close\"></svg>".into(), vec![Icon]),
        ("moved", format!("{row}<p class=\"last\">End</p>"), format!("<p class=\"last\">End</p>{row}"), vec![Moved]),
        ("wrapped", row.into(), format!("<section class=\"box\">{row}</section>"), vec![Added, Moved, Moved]),
    ];
    for (name, was, now, kinds) in cases {
        let (was, now) = (format!("<main>{was}</main>"), format!("<main>{now}</main>"));
        let found = compare(&was, &now, "", &sheets).unwrap().differences;
        assert_eq!(found.iter().map(|d| d.kind).collect::<Vec<_>>(), kinds, "{name}: {found:#?}");
    }
}

#[test]
fn a_proposal_is_told_as_what_to_build() {
    let (_dir, sheets) = sheets();
    let css = ".new__fromTicket {\n  margin-left: var(--space-4);\n}\n";
    let compared = compare(BAR, PROPOSAL, css, &sheets).unwrap();
    assert_eq!(compared.differences.len(), 1);
    let text = told(&compared);
    assert!(text.contains("+ after .Button__primary"), "{text}");
    assert!(text.contains("<button class=\"Button__button new__fromTicket\">From Ticket…</button>"), "{text}");
    assert!(text.contains("  .new__fromTicket { margin-left: var(--space-4); }"), "{text}");
    assert_eq!(compared.tokens, ["--space-4"]);
    assert!(compared.sources.contains(&"src/ui/Button.module.css".to_owned()), "{:?}", compared.sources);
}

#[test]
fn a_new_class_that_became_one_of_the_product_is_the_same() {
    let css = ".new__fromTicket {\n  margin-left: var(--space-4);\n}\n";
    let built = PROPOSAL.replace("new__fromTicket", "board__fromTicket");
    let with = |rule: &str| {
        let sheet = format!(".board__bar {{ display: flex; }}\n.board__fromTicket {{ {rule} }}\n");
        let dir = project(&[("styles/board.css", &sheet)]);
        compare(PROPOSAL, &built, css, &Sheets::read(dir.path()).unwrap()).unwrap().differences
    };
    assert_eq!(with("margin-left: var(--space-4)"), []);
    let other = with("margin-left: 9px");
    assert_eq!(other.len(), 1);
    assert_eq!(other[0].now.as_deref(), Some("board__fromTicket { margin-left: 9px }"));
}

#[test]
fn a_rule_over_the_product_s_own_is_a_difference() {
    let (_dir, sheets) = sheets();
    let found = compare(BAR, BAR, ".board__bar {\n  gap: 2px;\n  display: flex;\n}\n", &sheets).unwrap().differences;
    assert_eq!(found.len(), 1);
    assert_eq!((found[0].kind, found[0].now.as_deref()), (DifferenceKind::Rule, Some("gap: 2px")));
    assert_eq!(found[0].was.as_deref(), Some("gap: var(--space-8)"));
}

#[test]
fn a_copy_goes_to_a_new_page_and_keeps_where_it_is_from() {
    let dir = project(&[]);
    let text = draw_it(dir.path(), r#"{"copy": "work-board/bar", "page": "Paused Work", "states": "all"}"#);
    assert!(text.contains("New page paused-work") && text.contains("paused-work/bar/paused"), "{text}");
    let book = book(dir.path());
    assert_eq!(book.trouble, []);
    let frame = book.frames.iter().find(|f| f.id == "paused-work/bar").unwrap();
    assert_eq!(frame.states.len(), 2);
    assert_eq!(frame.states[1].from.as_deref(), Some("work-board/bar/paused"));
    assert!(!frame.states[1].moved_on);
    assert_eq!(frame.screen(), "work-board/bar");
    assert_eq!(text_of(dir.path(), "next/paused-work/from/bar.usual.html"), BAR);
    // The same again on that page: another name, beside the first.
    draw_it(dir.path(), r#"{"copy": "work-board/bar/usual", "page": "paused-work"}"#);
    let again = self::book(dir.path());
    let second = again.frames.iter().find(|f| f.id == "paused-work/bar-2").unwrap();
    assert_eq!((second.x, second.y), (1060.0, 0.0));
}

#[test]
fn a_change_and_a_new_state_are_small_answers() {
    let dir = project(&[]);
    let text = draw_it(
        dir.path(),
        r#"{"at": "add-from-ticket/bar", "edits": [{"text": "From Ticket…", "to": "Ticket…"}, {"at": ".new__fromTicket", "add": "bord__x"}]}"#,
    );
    assert!(text.starts_with("Saved. 2 changes to add-from-ticket/bar, state Usual."), "{text}");
    assert!(text.contains("Did you mean \"board\"?"), "{text}");
    let text = draw_it(
        dir.path(),
        r#"{"at": "add-from-ticket/bar", "as": "Narrow", "edits": [{"at": ".new__fromTicket", "drop": "bord__x"}], "css": ".new__fromTicket { gap: 1px }"}"#,
    );
    assert!(text.contains("add-from-ticket/bar/narrow") && text.contains("page.css: .new__fromTicket"), "{text}");
    let book = book(dir.path());
    let frame = book.frames.iter().find(|f| f.id == "add-from-ticket/bar").unwrap();
    assert_eq!(frame.states.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["usual", "narrow"]);
    assert_eq!(book.trouble, []);
}

#[test]
fn an_answer_to_a_large_change_stays_small() {
    let dir = project(&[("next/add-from-ticket/bar.usual.html", &tidy(&large()).unwrap())]);
    let edits: Vec<String> = (0..12)
        .map(|n| {
            format!(
                r##"{{"at": "#column-{n} > h2", "replace": "<h2 class=\"wrong{n}__x\">{}</h2>"}}"##,
                "long ".repeat(60)
            )
        })
        .collect();
    let text = draw_it(dir.path(), &format!(r#"{{"at": "add-from-ticket/bar", "edits": [{}]}}"#, edits.join(",")));
    assert!(text.chars().count() <= 1_200, "{}", text.chars().count());
    assert!(text.contains("more"), "{text}");
}

#[test]
fn a_frame_is_made_of_parts() {
    let dir = project(&[]);
    draw_it(
        dir.path(),
        r#"{"new": "Two Bars", "page": "add-from-ticket", "width": 400, "height": 90, "box": "new__box", "css": ".new__box { gap: 1px }",
            "parts": [{"from": "work-board/bar", "part": ".Button__primary"}, "<p>or</p>"], "becomes": "work-board/two-bars"}"#,
    );
    let html = text_of(dir.path(), "next/add-from-ticket/two-bars.usual.html");
    assert!(html.starts_with("<div class=\"new__box\">\n  <button") && html.contains("  <p>or</p>\n"), "{html}");
}

#[test]
fn what_is_built_is_not_drawn_on() {
    let dir = project(&[]);
    let book = book(dir.path());
    let refused = |json: &str| asked(json).plan(dir.path(), &book).unwrap_err().message;
    for json in [
        r#"{"at": "work-board/bar", "edits": [{"text": "New Task", "to": "x"}]}"#,
        r#"{"copy": "work-board/bar", "page": "work-board"}"#,
    ] {
        assert!(refused(json).starts_with("Only the capture changes what is built."), "{json}");
    }
    assert!(refused(r#"{"at": "add-from-ticket/bar"}"#).contains("Nothing would change"));
    assert!(refused(r#"{"at": "add-from-ticket/bar", "copy": "a/b"}"#).contains("one of"));
    let gone =
        draw::arrange(dir.path(), &book, &PageInput { remove: Some("work-board".into()), ..PageInput::default() });
    assert!(gone.is_err());
}

#[test]
fn no_page_is_called_like_the_whole_book() {
    let dir = project(&[]);
    let book = book(dir.path());
    let copy = asked(r#"{"copy": "work-board/bar", "page": "Book"}"#).plan(dir.path(), &book).unwrap_err();
    let page = draw::arrange(dir.path(), &book, &PageInput { title: Some(" Book! ".into()), ..PageInput::default() });
    for refused in [copy, page.unwrap_err()] {
        assert!(refused.message.contains("another title"), "{}", refused.message);
    }
    assert!(asked(r#"{"copy": "work-board/bar", "page": "Book of Orders"}"#).plan(dir.path(), &book).is_ok());
}

#[test]
fn a_page_is_arranged() {
    let dir = project(&[]);
    let input: PageInput = serde_json::from_str(
        r#"{"page": "add-from-ticket", "title": "From a Ticket", "group": "Tickets", "row": {"title": "Bars", "frames": ["bar"]},
            "caption": {"frame": "bar", "text": "Shorter."}, "rename_state": {"state": "bar/usual", "title": "First"},
            "entry": {"frame": "bar", "name": "Ticket Bar"}}"#,
    )
    .unwrap();
    draw::arrange(dir.path(), &book(dir.path()), &input).unwrap().apply(dir.path()).unwrap();
    let after = book(dir.path());
    let page = after.pages.iter().find(|p| p.id == "add-from-ticket").unwrap();
    assert_eq!((page.title.as_str(), page.group.as_deref()), ("From a Ticket", Some("tickets")));
    let frame = after.frames.iter().find(|f| f.page == page.id).unwrap();
    assert_eq!((frame.row.as_deref(), frame.caption.as_deref()), (Some("bars"), Some("Shorter.")));
    assert_eq!((frame.states[0].title.as_str(), frame.entry.as_deref()), ("First", Some("ticket-bar")));

    let gone = PageInput { remove: Some("add-from-ticket".into()), ..PageInput::default() };
    draw::arrange(dir.path(), &after, &gone).unwrap().apply(dir.path()).unwrap();
    assert!(!dir.path().join(FOLDER).join("next/add-from-ticket").exists());
    let last = book(dir.path());
    assert_eq!((last.left.len(), last.left[0].why), (1, LeftWhy::Dropped));
    assert_eq!(last.entries[0].frame, None);
}

#[test]
fn a_group_has_a_story_and_its_pages_stand_in_parts() {
    let dir = project(&[]);
    let arrange = |json: &str| {
        let input: PageInput = serde_json::from_str(json).unwrap();
        draw::arrange(dir.path(), &book(dir.path()), &input).map(|a| a.apply(dir.path()).unwrap())
    };
    arrange(
        r#"{"page": "add-from-ticket", "group": "Tickets", "story": " As a planner,\n I want tickets on the board. ",
            "part": "From the bar"}"#,
    )
    .unwrap();
    let after = book(dir.path());
    let page = |book: &DesignBook| book.pages.iter().find(|p| p.id == "add-from-ticket").unwrap().clone();
    let group = |book: &DesignBook| book.groups.iter().find(|g| g.id == "tickets").unwrap().clone();
    assert_eq!(group(&after).story.as_deref(), Some("As a planner, I want tickets on the board."));
    assert_eq!(group(&after).parts, [DesignRow { id: "from-the-bar".into(), title: "From the bar".into() }]);
    assert_eq!(page(&after).part.as_deref(), Some("from-the-bar"));

    // The same title is the same part, and an empty story takes it away.
    arrange(r#"{"page": "add-from-ticket", "part": "from the BAR", "story": ""}"#).unwrap();
    assert_eq!((group(&book(dir.path())).parts.len(), group(&book(dir.path())).story), (1, None));

    // A part belongs to its group.
    arrange(r#"{"page": "add-from-ticket", "group": "Orders"}"#).unwrap();
    assert_eq!(page(&book(dir.path())).part, None);
    arrange(r#"{"page": "add-from-ticket", "group": ""}"#).unwrap();
    assert!(arrange(r#"{"page": "add-from-ticket", "story": "x"}"#).unwrap_err().message.contains("no group"));
}

#[test]
fn an_agent_reads_in_parts() {
    let dir = project(&[]);
    let (book, shared) = (book(dir.path()), Shared::read(dir.path()).unwrap());
    let ask = |json: &str| {
        let input: ReadInput = serde_json::from_str(json).unwrap();
        draw::read_text(dir.path(), &book, &shared, &input)
    };
    let list = ask("{}").unwrap();
    assert!(list.contains("add-from-ticket \"Add a Task from a Ticket\": drawn"), "{list}");
    assert!(list.contains("work-board \"Work Board\": bar"), "{list}");
    assert!(!ask(r#"{"query": "ticket"}"#).unwrap().contains("work-board"));
    let page = ask(r#"{"at": "add-from-ticket"}"#).unwrap();
    assert!(page.contains("980×40: usual; becomes work-board/bar"), "{page}");
    assert!(ask(r#"{"at": "add-from-ticket/bar"}"#).unwrap().contains("div.board__bar"));
    assert!(ask(r#"{"at": "add-from-ticket/bar", "diff": true}"#).unwrap().contains("+ after .Button__primary"));
    assert_eq!(ask(r#"{"at": "add-from-ticket/bar", "whole": true}"#).unwrap(), PROPOSAL);
    assert_eq!(ask(r#"{"at": "add-from-ticket/bar", "find": "Ticket"}"#).unwrap(), ".new__fromTicket\n");
    assert!(
        ask(r#"{"styles": "board__bar"}"#).unwrap().starts_with("/* src/features/factory/board/board.module.css */")
    );
    assert!(ask(r#"{"at": "add-from-ticket/bar", "diff": true, "whole": true}"#).is_err());
}

#[test]
fn a_full_shelf_is_a_short_list() {
    let mut book = DesignBook::default();
    for n in 0..200 {
        let id = format!("screen-{n}");
        for f in 0..8 {
            let frame = format!("{id}/a-frame-with-a-name-{f}");
            book.frames.push(DesignFrame {
                id: frame,
                page: id.clone(),
                title: "Frame".into(),
                ..DesignFrame::default()
            });
        }
        book.pages.push(DesignPage {
            title: format!("Screen {n}"),
            id,
            shelf: DesignShelf::Built,
            ..DesignPage::default()
        });
    }
    let list = draw::list_text(&book, None);
    assert!(list.chars().count() <= 4_000, "{}", list.chars().count());
    assert!(list.trim_end().ends_with("more. Give `query`."), "{list}");
    assert!(draw::list_text(&book, Some("screen-150")).contains("a-frame-with-a-name-7"));
}

#[test]
fn a_brief_is_enough_to_build_from() {
    let dir = project(&[]);
    draw_it(
        dir.path(),
        r#"{"at": "add-from-ticket/bar", "as": "Short", "edits": [{"text": "From Ticket…", "to": "Ticket…"}]}"#,
    );
    let shared = Shared::read(dir.path()).unwrap();
    let mut book = book(dir.path());
    let page = book.pages.iter_mut().find(|p| p.id == "add-from-ticket").unwrap();
    let option = |letter: &str, title: &str| ChoiceOption {
        letter: letter.into(),
        title: title.into(),
        tradeoff: String::new(),
        pick: false,
    };
    page.choice = Some(DesignChoice {
        question: "Where?".into(),
        options: vec![option("A", "In a menu"), option("B", "Beside New Task")],
        state: ChoiceState::Chosen,
        chosen: Some("B".into()),
        by: None,
        note: Some("Keep the first button.".into()),
        mix: None,
        at_ms: None,
    });
    let brief = draw::brief_text(dir.path(), &book, &shared, "add-from-ticket").unwrap();
    for line in [
        "Design of Add a Task from a Ticket. B is chosen: \"Beside New Task\".",
        "Note of the choice: Keep the first button.",
        "It is work-board/bar",
        "+ after .Button__primary",
        "State Short",
        ".new__fromTicket { margin-left: var(--space-4); }",
        "Tokens: --space-4. Parts: Button.",
        "The product changed since this was drawn: no.",
        "Capture: pnpm design:capture --only work-board/bar",
    ] {
        assert!(brief.contains(line), "{line}\n{brief}");
    }
    assert!(brief.chars().count() < 12_000);

    // An option that was not chosen is not built.
    book.frames.iter_mut().find(|f| f.id == "add-from-ticket/bar").unwrap().option = Some("A".into());
    assert!(!draw::brief_text(dir.path(), &book, &shared, "add-from-ticket").unwrap().contains("Frame bar"));
}

#[test]
fn a_page_becomes_boards() {
    let dir = project(&[]);
    let out = dir.path().join("boards");
    let written = canvas(dir.path(), "work-board", &out).unwrap();
    assert_eq!(written.len(), 3);
    let board = std::fs::read_to_string(&written[0]).unwrap();
    assert!(board.contains("<x-dc>") && board.contains("New Task") && !board.contains("book:"));
    let canvas: serde_json::Value = serde_json::from_slice(&std::fs::read(out.join("canvas.json")).unwrap()).unwrap();
    assert_eq!(canvas["boards"].as_object().unwrap().len(), 2);
    assert_eq!(canvas["notes"]["title-board"]["text"], "The board");
}
