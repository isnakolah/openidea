//! Taking a drop into the example book of the plan.

mod example;

use example::{BAR, project};
use ide_core::CancellationToken;
use ide_design::foundations::fill;
use ide_design::{ChoiceState, DesignChoice, DesignKind, DesignShelf, DesignState, FOLDER, Taken, check, read, take};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::Path;
use tempfile::TempDir;

const BOARD: &str = r#"<div class="board__bar"><button class="Button__button"><svg class="icons__icon" data-icon="add" viewBox="0 0 16 16" width="16" height="16"><path d="M8 3v10M3 8h10"></path></svg> New Task</button></div>"#;
const TOKENS: &str = ":root { --space-8: 8px; }";
const BUTTON: &str = ".Button__button { border: 0; } .Button__button:focus-visible { outline: 1px solid; }";
const PRIMARY: &str = " .Button__primary { font-weight: 600; }";

/// A folder as the capture leaves it.
struct Raw {
    folder: TempDir,
    json: Value,
}

impl Raw {
    /// Every sheet and icon, and no page yet.
    fn new(full: bool) -> Self {
        let json = json!({
            "full": full, "pages": [], "frames": [], "sheets": [], "pictures": [], "fonts": [], "entries": [], "icons": [],
        });
        let mut raw = Self { folder: tempfile::tempdir().unwrap(), json };
        for (name, source, css) in [
            ("tokens", "src/styles/tokens.css", TOKENS),
            ("base", "src/styles/global.css", "body { margin: 0; }"),
            ("icons", "src/ui/icons.module.css", ".icons__icon { flex: none; }"),
            ("Button", "src/ui/Button.module.css", BUTTON),
            ("board", "src/board.module.css", ".board__bar { display: flex; gap: var(--space-8); }"),
        ] {
            raw.sheet(name, css);
            let sheets = raw.list("sheets");
            sheets.push(json!({ "name": name, "source": source, "file": format!("styles/{name}.css") }));
        }
        raw.file(
            "icons/add.svg",
            r#"<svg data-icon="add" width="16" viewBox="0 0 16 16"><path d="M8 3v10M3 8h10"></path></svg>"#,
        );
        raw.list("icons").push(json!({ "name": "add", "file": "icons/add.svg" }));
        raw
    }

    fn list(&mut self, name: &str) -> &mut Vec<Value> {
        self.json[name].as_array_mut().unwrap()
    }

    fn file(&self, name: &str, content: impl AsRef<[u8]>) {
        let path = self.folder.path().join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    }

    fn sheet(&self, name: &str, css: &str) {
        self.file(&format!("styles/{name}.css"), css);
    }

    fn page(mut self, id: &str, frames: &[(&str, &str)]) -> Self {
        self.list("pages").push(json!({
            "id": id, "title": id, "group": { "id": "factory", "title": "Software Factory" }, "rows": [],
        }));
        for (frame, html) in frames {
            let file = format!("drawings/{id}/{frame}.usual.html");
            self.file(&file, html);
            self.list("frames").push(json!({
                "id": format!("{id}/{frame}"), "title": frame, "width": 980, "height": 40,
                "states": [{ "id": "usual", "title": "Usual", "file": file }],
            }));
        }
        self
    }

    fn take(&self, root: &Path, shelf: DesignShelf, only: Option<&[&str]>) -> Taken {
        self.file("drop.json", self.json.to_string());
        let only = only.map(|only| only.iter().map(|o| (*o).to_owned()).collect::<Vec<_>>());
        take(root, self.folder.path(), shelf, only.as_deref()).unwrap()
    }

    fn built(&self, root: &Path) -> Taken {
        self.take(root, DesignShelf::Built, None)
    }
}

fn text(root: &Path, path: &str) -> String {
    std::fs::read_to_string(root.join(FOLDER).join(path)).unwrap()
}

fn is_there(root: &Path, path: &str) -> bool {
    root.join(FOLDER).join(path).exists()
}

fn digests(root: &Path) -> BTreeMap<String, String> {
    read(root).unwrap().unwrap().digests
}

/// Paths that are not the same in both.
fn differing(before: &BTreeMap<String, String>, after: &BTreeMap<String, String>) -> Vec<String> {
    let paths: std::collections::BTreeSet<_> = before.keys().chain(after.keys()).collect();
    paths.into_iter().filter(|path| before.get(*path) != after.get(*path)).cloned().collect()
}

#[test]
fn a_second_take_writes_nothing() {
    let dir = project(&[]);
    let raw = Raw::new(true).page("work-board", &[("bar", BOARD), ("card", "<p>Refund an order</p>")]);
    let first = raw.built(dir.path());
    assert_eq!(first.refused, []);
    assert_eq!((first.frames, first.states), (2, 2));
    assert_eq!(
        (first.new, first.gone),
        (vec!["work-board/card/usual".to_owned()], vec!["work-board/bar/paused".to_owned()])
    );
    assert!(!is_there(dir.path(), "built/work-board/bar.paused.html"));

    let before = digests(dir.path());
    let second = raw.built(dir.path());
    assert_eq!((second.written, second.new, second.changed, second.gone), (vec![], vec![], vec![], vec![]));
    assert_eq!(digests(dir.path()), before);
    let bad: Vec<_> = check(dir.path(), &[]).unwrap().into_iter().filter(|f| f.bad).collect();
    assert_eq!(bad, []);
}

#[test]
fn a_drawing_comes_in_the_book_s_form() {
    let dir = project(&[]);
    Raw::new(true).page("work-board", &[("bar", BOARD), ("card", "<p>x</p>")]).built(dir.path());
    let bar = text(dir.path(), "built/work-board/bar.usual.html");
    assert!(bar.starts_with("<div class=\"board__bar\">\n"), "{bar}");
    assert!(bar.contains("width=\"16\"></svg>") && !bar.contains("<path"), "{bar}");
    assert_eq!(
        text(dir.path(), "icons.html"),
        "<svg data-icon=\"add\" viewBox=\"0 0 16 16\"><path d=\"M8 3v10M3 8h10\"></path></svg>\n"
    );
    let button = text(dir.path(), "styles/Button.css");
    assert!(button.starts_with("/* src/ui/Button.module.css */\n.Button__button {\n  border: 0;\n}\n"), "{button}");
    assert!(
        button.contains(".Button__button:focus-visible, .Button__button[data-shown~=\"focus-visible\"] {"),
        "{button}"
    );
    let book = read(dir.path()).unwrap().unwrap().book;
    let card = book.frames.iter().find(|f| f.id == "work-board/card").unwrap();
    assert_eq!((card.x, card.y), (1060.0, 0.0));
}

#[test]
fn a_changed_token_changes_one_file() {
    let dir = project(&[]);
    let raw = Raw::new(true).page("work-board", &[("bar", BOARD)]);
    raw.built(dir.path());
    let before = digests(dir.path());
    raw.sheet("tokens", ":root { --space-8: 10px; }");
    let taken = raw.built(dir.path());
    assert_eq!(taken.written, ["styles/tokens.css"]);
    assert_eq!(differing(&before, &digests(dir.path())), ["styles/tokens.css"]);
}

#[test]
fn a_proposal_keeps_rules_the_product_dropped() {
    let dir = project(&[]);
    let raw = Raw::new(true).page("work-board", &[("bar", BOARD)]);
    raw.built(dir.path());
    // The proposal has a primary button and takes a margin from --space-4.
    let earlier = text(dir.path(), "styles/earlier.css");
    assert!(
        earlier.ends_with(":root {\n  --space-4: 4px;\n}\n.Button__primary {\n  font-weight: 600;\n}\n"),
        "{earlier}"
    );
    assert_eq!(text(dir.path(), "styles/order.txt"), "tokens\nbase\nicons\nButton\nboard\nearlier\n");
    // It stays when the product's sheets have been without it for a while.
    raw.built(dir.path());
    assert_eq!(text(dir.path(), "styles/earlier.css"), earlier);

    raw.sheet("Button", &format!("{BUTTON}{PRIMARY}"));
    raw.sheet("tokens", ":root { --space-4: 4px; --space-8: 8px; }");
    raw.built(dir.path());
    assert!(!is_there(dir.path(), "styles/earlier.css"));
    assert_eq!(text(dir.path(), "styles/order.txt"), "tokens\nbase\nicons\nButton\nboard\n");
}

#[test]
fn only_some_screens_leave_the_others_alone() {
    let dir = project(&[]);
    Raw::new(true)
        .page("work-board", &[("bar", BOARD), ("card", "<p>One</p>")])
        .page("inbox", &[("list", "<p>One</p>")])
        .built(dir.path());
    let before = digests(dir.path());

    let raw = Raw::new(false).page("work-board", &[("bar", BOARD), ("card", "<p>Two</p>")]);
    // This run saw only a part of a sheet.
    raw.sheet("Button", ".Button__button { border: 1px; }");
    let taken = raw.take(dir.path(), DesignShelf::Built, Some(&["work-board/card"]));
    assert_eq!((taken.changed, taken.gone), (vec!["work-board/card/usual".to_owned()], vec![]));
    let after = digests(dir.path());
    assert_eq!(differing(&before, &after), ["built/work-board/card.usual.html", "styles/Button.css"]);
    let button = text(dir.path(), "styles/Button.css");
    assert!(button.contains("border: 1px") && button.contains("outline: 1px solid"), "{button}");
}

/// The second screen has a sheet, a rule, a token, an icon and a picture of its own.
fn two_screens() -> Raw {
    let list = "<div class=\"inbox__list\"><svg data-icon=\"flag\"><path d=\"M1 1\"></path></svg><img src=\"book:pictures/logo.png\"><b class=\"board__late\">Late</b></div>";
    let mut raw = Raw::new(true).page("work-board", &[("bar", BOARD)]).page("inbox", &[("list", list)]);
    raw.sheet("inbox", ".inbox__list { gap: var(--space-2); }");
    raw.list("sheets").insert(4, json!({ "name": "inbox", "file": "styles/inbox.css" }));
    raw.sheet("tokens", ":root { --space-2: 2px; --space-8: 8px; }");
    raw.sheet(
        "board",
        "@supports (gap: 1px) { .board__late { top: 0; } .board__bar { top: 0; } } .board__late { color: red; } .board__bar { gap: var(--space-8); }",
    );
    raw.file("icons/flag.svg", "<svg data-icon=\"flag\"><path d=\"M1 1\"></path></svg>");
    raw.list("icons").push(json!({ "name": "flag", "file": "icons/flag.svg" }));
    raw.file("pictures/logo.png", b"\x89PNG one");
    raw.list("pictures").push(json!({ "name": "logo.png", "file": "pictures/logo.png" }));
    raw
}

/// What a run brings that saw only the first of [`two_screens`], which changed.
fn without_the_second(full: bool) -> Raw {
    let raw = Raw::new(full).page("work-board", &[("bar", &BOARD.replace("New Task", "Add"))]);
    raw.sheet("board", "@supports (gap: 1px) { .board__bar { top: 0; } } .board__bar { gap: var(--space-8); }");
    raw
}

#[test]
fn a_screen_that_failed_keeps_all_it_names() {
    let dir = project(&[]);
    assert_eq!(two_screens().built(dir.path()).refused, []);
    let before = digests(dir.path());
    assert!(before.contains_key("styles/earlier.css") && before.contains_key("styles/inbox.css"));

    let taken = without_the_second(false).built(dir.path());
    assert_eq!((taken.refused, taken.gone), (vec![], vec![]));
    // Styles, icons, pictures and the other screen are byte for byte what they were.
    assert_eq!(differing(&before, &digests(dir.path())), ["built/work-board/bar.usual.html"]);
}

#[test]
fn a_full_run_takes_away_what_nothing_names() {
    let dir = project(&[]);
    two_screens().built(dir.path());
    without_the_second(true).built(dir.path());
    let after = digests(dir.path());
    assert!(!after.keys().any(|path| path.contains("inbox") || path.starts_with("pictures/")), "{after:?}");
    assert!(!text(dir.path(), "icons.html").contains("flag"));
    assert!(!text(dir.path(), "styles/board.css").contains("board__late"));
    assert!(!text(dir.path(), "styles/tokens.css").contains("--space-2"));
}

#[test]
fn a_refused_screen_keeps_its_styles_in_a_full_run() {
    let dir = project(&[]);
    two_screens().built(dir.path());
    let list = text(dir.path(), "built/inbox/list.usual.html");
    let raw = without_the_second(true).page("inbox", &[("list", "<p>a</p><p>b</p>")]);
    assert_eq!(raw.built(dir.path()).refused.len(), 1);
    assert_eq!(text(dir.path(), "built/inbox/list.usual.html"), list);
    let earlier = text(dir.path(), "styles/earlier.css");
    for kept in [".inbox__list {", ".board__late {", "--space-2: 2px;"] {
        assert!(earlier.contains(kept), "{kept}\n{earlier}");
    }
    assert!(text(dir.path(), "icons.html").contains("flag"));
    assert!(digests(dir.path()).keys().any(|path| path.starts_with("pictures/")));
}

#[test]
fn a_built_screen_with_something_private_stays_outside() {
    let dir = project(&[]);
    // Put together here, so this file has no such address.
    let mail = format!("ida{}initech.dev", '@');
    let raw = Raw::new(true)
        .page("work-board", &[("bar", BOARD), ("card", &format!("<p>\n{mail}</p>"))])
        .page("inbox", &[("list", "<p>One</p>")]);
    let taken = raw.built(dir.path());
    assert_eq!(taken.refused.len(), 1, "{:?}", taken.refused);
    let finding = &taken.refused[0];
    assert_eq!(
        (finding.path.as_str(), finding.line, finding.bad),
        ("drawings/work-board/card.usual.html", Some(2), true)
    );
    let told = taken.told();
    assert!(told.contains("Not taken: ") && told.contains("mail address") && !told.contains(&mail), "{told}");
    // Only that screen stays outside: the ones beside it are in.
    assert!(!is_there(dir.path(), "built/work-board/card.usual.html"));
    assert_eq!(taken.new, ["inbox/list/usual"]);
    assert_eq!(taken.changed, ["work-board/bar/usual"]);
    assert_eq!(taken.states, 2, "the bar and the list");
}

#[test]
fn a_built_state_with_something_private_keeps_its_old_drawing() {
    let dir = project(&[]);
    let mail = format!("ida{}initech.dev", '@');
    let mut raw = Raw::new(true).page("work-board", &[("bar", &BOARD.replace("New Task", "Add"))]);
    raw.file("paused.html", format!("<p>{mail}</p>"));
    let states = raw.list("frames")[0]["states"].as_array_mut().unwrap();
    states.push(json!({ "id": "paused", "title": "Paused", "file": "paused.html" }));
    let taken = raw.built(dir.path());
    assert_eq!((taken.refused.len(), taken.refused[0].path.as_str()), (1, "paused.html"));
    assert_eq!((taken.changed, taken.gone), (vec!["work-board/bar/usual".to_owned()], vec![]));
    assert_eq!(text(dir.path(), "built/work-board/bar.paused.html"), BAR);
    assert!(text(dir.path(), "built/work-board/bar.usual.html").contains("Add"));
}

#[test]
fn a_proposal_with_something_private_stays_outside_whole() {
    let dir = project(&[]);
    let mail = format!("ida{}initech.dev", '@');
    let raw = Raw::new(false).page("orders", &[("list", "<p>One</p>"), ("card", &format!("<p>{mail}</p>"))]);
    let taken = raw.take(dir.path(), DesignShelf::Next, None);
    assert_eq!(taken.refused.len(), 1, "{:?}", taken.refused);
    assert!(!is_there(dir.path(), "next/orders"));
}

#[test]
fn a_part_keeps_the_width_of_its_window() {
    let dir = project(&[]);
    let html = "<div data-window=\"1280\" class=\"board__bar\"><p>One</p></div>";
    assert_eq!(Raw::new(true).page("work-board", &[("bar", html)]).built(dir.path()).refused, []);
    assert!(text(dir.path(), "built/work-board/bar.usual.html").contains("data-window=\"1280\""));
}

#[test]
fn a_take_leaves_the_list_of_screens() {
    let dir = project(&[]);
    let broken = "{";
    example::put(dir.path(), "screens/work-board/bar.json", broken);
    let taken = Raw::new(true).page("work-board", &[("bar", BOARD)]).built(dir.path());
    // A broken file there names nothing, so what is gone still goes.
    assert_eq!((taken.refused, taken.gone), (vec![], vec!["work-board/bar/paused".to_owned()]));
    assert_eq!(text(dir.path(), "screens/work-board/bar.json"), broken);
}

#[test]
fn private_words_are_looked_for_in_titles_sheets_and_entries() {
    let dir = project(&[]);
    let mail = format!("ida{}initech.dev", '@');
    let mut raw = Raw::new(true).page("work-board", &[("bar", BOARD)]).page("inbox", &[("list", "<p>One</p>")]);
    raw.list("frames")[1]["caption"] = json!(format!("Asked by {mail}"));
    raw.sheet("board", &format!(".board__bar {{ content: \"{mail}\"; }}"));
    raw.list("entries").push(json!({ "id": "bar", "kind": "component", "name": mail, "frame": "work-board/bar" }));
    let taken = raw.built(dir.path());
    let paths: Vec<&str> = taken.refused.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(paths, ["drop.json, page inbox", "styles/board.css", "drop.json, entry bar"]);
    assert!(text(dir.path(), "styles/board.css").contains("gap: var(--space-8)"));
    assert_eq!(read(dir.path()).unwrap().unwrap().book.entries, []);
}

#[test]
fn sample_names_pass() {
    let dir = project(&[]);
    let html = "<p>Noor Bakr of Acme, noor@example.com, asks about ORD-123 on https://example.com</p>";
    let taken = Raw::new(true).page("work-board", &[("bar", html)]).built(dir.path());
    assert_eq!(taken.refused, []);
    assert!(text(dir.path(), "built/work-board/bar.usual.html").contains("ORD-123"));
}

#[test]
fn a_drawing_that_can_t_be_taken_keeps_the_old_one() {
    let dir = project(&[]);
    let large = format!("<p>{}</p>", "word ".repeat(120_000));
    for bad in ["<p>a</p><p>b</p>", "<div><script>1</script></div>", "<img src=\"book:pictures/gone.png\">", &large] {
        let taken = Raw::new(true).page("work-board", &[("bar", bad)]).built(dir.path());
        assert_eq!(taken.refused.len(), 1, "{:?}", taken.refused);
        assert_eq!(text(dir.path(), "built/work-board/bar.usual.html"), BAR);
    }
}

#[test]
fn pictures_go_by_their_content_and_leave_with_the_last_drawing() {
    let dir = project(&[]);
    let mut raw = Raw::new(true).page(
        "work-board",
        &[(
            "bar",
            "<div><img src=\"book:pictures/logo.png\"><i style=\"mask: url(book:pictures/logo.png)\"></i></div>",
        )],
    );
    raw.file("pictures/logo.png", b"\x89PNG one");
    raw.file("pictures/unused.png", b"\x89PNG two");
    raw.list("pictures").extend([
        json!({ "name": "logo.png", "file": "pictures/logo.png" }),
        json!({ "name": "unused.png", "file": "pictures/unused.png" }),
    ]);
    assert_eq!(raw.built(dir.path()).refused, []);
    let name = format!("pictures/{}.png", ide_design::digest(b"\x89PNG one"));
    assert_eq!(text(dir.path(), "built/work-board/bar.usual.html").matches(&format!("book:{name}")).count(), 2);
    let pictures = |root: &Path| digests(root).into_keys().filter(|p| p.starts_with("pictures/")).collect::<Vec<_>>();
    assert_eq!(pictures(dir.path()), [name]);

    Raw::new(true).page("work-board", &[("bar", BOARD)]).built(dir.path());
    assert_eq!(pictures(dir.path()), Vec::<String>::new());
}

#[test]
fn a_full_take_keeps_what_was_read_from_the_code() {
    let dir = project(&[]);
    std::fs::create_dir_all(dir.path().join("src")).unwrap();
    std::fs::write(dir.path().join("src/tokens.css"), ":root { --accent: #345; --fs-ui: 13px; }").unwrap();
    fill(dir.path(), dir.path(), &CancellationToken::new()).unwrap();
    let before = text(dir.path(), "entries/colours.json");
    let mut raw = Raw::new(true).page("work-board", &[("bar", BOARD)]);
    raw.built(dir.path());
    assert_eq!(text(dir.path(), "entries/colours.json"), before);
    assert!(is_there(dir.path(), "entries/type.json"));

    // A capture that brings colours itself says which there are.
    raw.list("entries").push(json!({ "id": "brand", "kind": "colour", "name": "Brand", "value": "#456" }));
    raw.built(dir.path());
    let entries = read(dir.path()).unwrap().unwrap().book.entries;
    assert_eq!(entries.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["brand"]);
}

#[test]
fn what_left_the_product_leaves_the_book() {
    let dir = project(&[]);
    let mut raw = Raw::new(true).page("work-board", &[("bar", BOARD)]).page("inbox", &[("list", "<p>One</p>")]);
    raw.list("frames")[1]["entry"] = json!("inbox-list");
    raw.list("entries").push(
        json!({ "id": "inbox-list", "kind": "component", "name": "List", "state": "inUse", "frame": "inbox/list" }),
    );
    raw.built(dir.path());
    let book = read(dir.path()).unwrap().unwrap().book;
    assert_eq!((book.entries[0].kind, book.entries[0].captured), (DesignKind::Component, true));

    let without = Raw::new(true).page("work-board", &[("bar", BOARD)]);
    // A question about it is still open, so it stays to be read.
    let thread = r#"{ "entry": "inbox-list", "about": "open", "messages": [{ "by": "you", "at": "2026-01-15T10:00:00Z", "text": "Why?" }] }"#;
    example::put(dir.path(), "comments/c-00000001.json", thread);
    let taken = without.built(dir.path());
    assert_eq!(taken.gone, ["inbox/list/usual"]);
    assert!(!is_there(dir.path(), "built/inbox"));
    let entries = read(dir.path()).unwrap().unwrap().book.entries;
    assert_eq!((entries[0].state, entries[0].frame.as_deref()), (DesignState::Retired, None));

    std::fs::remove_file(dir.path().join(FOLDER).join("comments/c-00000001.json")).unwrap();
    without.built(dir.path());
    assert!(!is_there(dir.path(), "entries/components.json"));
    // Coming Next is not the capture's.
    assert!(is_there(dir.path(), "next/add-from-ticket/page.json"));
}

#[test]
fn a_converted_page_goes_to_coming_next() {
    let dir = project(&[]);
    let mut raw = Raw::new(false).page("orders", &[("list", "<div class=\"a\">Orders</div>")]);
    raw.list("pages")[0]["ownStyles"] = json!(true);
    raw.list("pages")[0]["css"] = json!("orders/page.css");
    raw.file("orders/page.css", ".a{gap:1px}");
    let before = digests(dir.path());
    let taken = raw.take(dir.path(), DesignShelf::Next, None);
    assert_eq!(taken.refused, []);
    assert_eq!(text(dir.path(), "next/orders/page.css"), ".a {\n  gap: 1px;\n}\n");
    // Its sheets are not the product's.
    let new = ["next/orders/list.usual.html", "next/orders/page.css", "next/orders/page.json"];
    assert_eq!(differing(&before, &digests(dir.path())), new);
}

#[test]
fn a_page_needs_a_name_of_its_own() {
    let dir = project(&[]);
    for (shelf, page) in [
        (DesignShelf::Built, "add-from-ticket"),
        (DesignShelf::Next, "work-board"),
        (DesignShelf::Next, "book"),
        (DesignShelf::Next, "../x"),
    ] {
        let taken = Raw::new(false).page(page, &[("bar", "<p>x</p>")]).take(dir.path(), shelf, None);
        assert_eq!(taken.refused.len(), 1, "{page}: {:?}", taken.refused);
    }
    assert!(!is_there(dir.path(), "next/book"));
}

#[test]
fn a_drop_names_only_its_own_files() {
    let dir = project(&[]);
    let mut raw = Raw::new(false).page("orders", &[("list", "<p>x</p>")]);
    raw.list("frames")[0]["states"][0]["file"] = json!("../outside.html");
    raw.file("outside.html", "<p>x</p>");
    let folder = raw.folder.path().join("in");
    raw.json["sheets"] = json!([]);
    raw.json["icons"] = json!([]);
    raw.file("in/drop.json", raw.json.to_string());
    let refused = take(dir.path(), &folder, DesignShelf::Next, None).unwrap_err();
    assert!(refused.message.contains("outside its folder"), "{}", refused.message);
    let unknown = ["nothing/here".to_owned()];
    assert!(take(dir.path(), &folder, DesignShelf::Next, Some(&unknown)).is_err());
}

#[test]
fn a_project_without_a_book_gets_one() {
    let dir = tempfile::tempdir().unwrap();
    let taken = Raw::new(true).page("work-board", &[("bar", BOARD)]).built(dir.path());
    assert_eq!(taken.refused, []);
    let book = read(dir.path()).unwrap().unwrap().book;
    assert_eq!((book.pages.len(), book.groups.len(), book.trouble.len()), (1, 1, 0));
}

/// A page with two boards of which one is to be chosen, as the converter writes it.
fn a_choice() -> Raw {
    let mut raw = Raw::new(false).page("orders", &[("list", "<p>A map</p>"), ("list-idea", "<p>Lanes</p>")]);
    for (at, letter) in ["A", "B"].into_iter().enumerate() {
        raw.list("frames")[at]["option"] = json!(letter);
    }
    raw.list("pages")[0]["ownStyles"] = json!(true);
    raw.list("pages")[0]["choice"] = json!({
        "question": "How are the orders shown?",
        "options": [
            { "letter": "A", "title": "A map", "tradeoff": "Wide." },
            { "letter": "B", "title": "Lanes", "tradeoff": "Long." },
        ],
    });
    raw
}

fn to_next(raw: &Raw, root: &Path) -> Taken {
    raw.take(root, DesignShelf::Next, None)
}

fn choice_of(root: &Path, page: &str) -> Option<DesignChoice> {
    let book = read(root).unwrap().unwrap().book;
    book.pages.into_iter().find(|p| p.id == page).unwrap().choice
}

const ORDERS: &str = "next/orders/page.json";

#[test]
fn a_choice_in_a_drop_is_offered() {
    let dir = project(&[]);
    assert_eq!(to_next(&a_choice(), dir.path()).refused, []);
    let choice = choice_of(dir.path(), "orders").unwrap();
    assert_eq!((choice.question.as_str(), choice.state), ("How are the orders shown?", ChoiceState::Open));
    assert_eq!((choice.chosen, choice.by, choice.note, choice.mix, choice.at_ms), (None, None, None, None, None));
    let options: Vec<_> =
        choice.options.iter().map(|o| (o.letter.as_str(), o.title.as_str(), o.tradeoff.as_str(), o.pick)).collect();
    assert_eq!(options, [("A", "A map", "Wide.", false), ("B", "Lanes", "Long.", false)]);
    let book = read(dir.path()).unwrap().unwrap().book;
    let frames: Vec<_> =
        book.frames.iter().filter(|f| f.page == "orders").map(|f| (f.name(), f.option.as_deref())).collect();
    assert_eq!(frames, [("list", Some("A")), ("list-idea", Some("B"))]);
    assert_eq!(check(dir.path(), &[]).unwrap(), []);

    // The same drop again.
    let before = digests(dir.path());
    assert_eq!(to_next(&a_choice(), dir.path()).written, Vec::<String>::new());
    assert_eq!(digests(dir.path()), before);
}

#[test]
fn a_page_without_a_choice_gets_none_and_loses_none() {
    let dir = project(&[]);
    let mut raw = a_choice();
    to_next(&raw, dir.path());
    raw.list("pages")[0].as_object_mut().unwrap().remove("choice");
    assert_eq!(to_next(&raw, dir.path()).refused, []);
    assert!(choice_of(dir.path(), "orders").is_some());

    let other = Raw::new(false).page("inbox", &[("list", "<p>One</p>")]);
    assert_eq!(to_next(&other, dir.path()).refused, []);
    assert!(choice_of(dir.path(), "inbox").is_none() && !text(dir.path(), "next/inbox/page.json").contains("choice"));
}

#[test]
fn an_answered_choice_stays() {
    let answers = [
        (
            "\"chosen\": \"B\",\n    \"by\": \"You\",\n    \"note\": \"Keep the map.\",\n    \"at\": \"2026-01-15T10:00:00Z\"",
            ChoiceState::Chosen,
        ),
        ("\"mix\": \"A, with the lanes of B\",\n    \"at\": \"2026-01-15T10:00:00Z\"", ChoiceState::Open),
    ];
    for (answer, state) in answers {
        let dir = project(&[]);
        let mut raw = a_choice();
        to_next(&raw, dir.path());
        let mut page: Value = serde_json::from_str(&text(dir.path(), ORDERS)).unwrap();
        let answer: Value = serde_json::from_str(&format!("{{ {answer} }}")).unwrap();
        page["choice"].as_object_mut().unwrap().extend(answer.as_object().unwrap().clone());
        ide_design::put(dir.path(), ORDERS, page.to_string().as_bytes()).unwrap();
        let before = digests(dir.path());
        let answered = choice_of(dir.path(), "orders").unwrap();
        assert_eq!(answered.state, state);
        assert_eq!(to_next(&raw, dir.path()).written, Vec::<String>::new());
        assert_eq!(digests(dir.path()), before);

        // Nor do other words or a changed drawing open it again.
        raw.list("pages")[0]["choice"]["question"] = json!("Which one?");
        raw.file("drawings/orders/list.usual.html", "<p>A larger map</p>");
        assert_eq!(to_next(&raw, dir.path()).changed, ["orders/list/usual"]);
        assert_eq!(choice_of(dir.path(), "orders"), Some(answered.clone()));

        // Other options would make the answer mean something else.
        raw.list("frames")[1]["option"] = json!("C");
        raw.list("pages")[0]["choice"]["options"][1]["letter"] = json!("C");
        let taken = to_next(&raw, dir.path());
        assert!(taken.refused[0].text.contains("is answered"), "{:?}", taken.refused);
        assert_eq!(choice_of(dir.path(), "orders"), Some(answered));
    }
}

#[test]
fn a_choice_that_can_t_be_offered_refuses_its_page_only() {
    type Change = fn(&mut Raw);
    let cases: &[(&str, Change)] = &[
        ("at least two options", |raw| {
            raw.list("pages")[0]["choice"]["options"].as_array_mut().unwrap().pop();
        }),
        ("at least two options", |raw| raw.list("pages")[0]["choice"] = json!({ "question": "Which?" })),
        ("no question", |raw| raw.list("pages")[0]["choice"]["question"] = json!(" ")),
        ("option B of its choice has no frame", |raw| raw.list("frames")[1]["option"] = Value::Null),
        ("draws option C", |raw| {
            let mut third = raw.list("frames")[1].clone();
            (third["id"], third["option"]) = (json!("orders/third"), json!("C"));
            raw.list("frames").push(third);
        }),
        ("are called A", |raw| raw.list("pages")[0]["choice"]["options"][1]["letter"] = json!("A")),
        ("no letter", |raw| raw.list("pages")[0]["choice"]["options"][1]["letter"] = json!("E")),
        ("no title", |raw| raw.list("pages")[0]["choice"]["options"][1]["title"] = json!("")),
        ("all of it waits", |raw| raw.file("drawings/orders/list-idea.usual.html", "<p>a</p><p>b</p>")),
        ("mail address", |raw| {
            let mail = format!("ida{}initech.dev", '@');
            raw.list("pages")[0]["choice"]["options"][1]["tradeoff"] = json!(format!("Asked by {mail}"));
        }),
    ];
    for (why, change) in cases {
        let dir = project(&[]);
        let mut raw = a_choice();
        change(&mut raw);
        let raw = raw.page("inbox", &[("list", "<p>One</p>")]);
        let taken = to_next(&raw, dir.path());
        assert_eq!(taken.refused.len(), 1, "{why}: {:?}", taken.refused);
        assert!(taken.refused[0].text.contains(why), "{why}: {:?}", taken.refused);
        assert!(!is_there(dir.path(), "next/orders"), "{why}");
        assert_eq!(taken.new, ["inbox/list/usual"], "{why}");
    }
}

#[test]
fn a_page_with_a_task_is_offered_no_new_choice() {
    let dir = project(&[]);
    let mut raw = a_choice();
    let choice = raw.list("pages")[0].as_object_mut().unwrap().remove("choice").unwrap();
    to_next(&raw, dir.path());
    let mut page: Value = serde_json::from_str(&text(dir.path(), ORDERS)).unwrap();
    page["task"] = json!({ "factory": "qwertyui", "title": "Orders" });
    ide_design::put(dir.path(), ORDERS, page.to_string().as_bytes()).unwrap();
    raw.list("pages")[0]["choice"] = choice;
    let before = digests(dir.path());
    assert!(to_next(&raw, dir.path()).refused[0].text.contains("a task was made"));
    assert_eq!(digests(dir.path()), before);
}
