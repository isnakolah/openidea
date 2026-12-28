mod example;

use example::{BAR, FILES, PAGE, PROPOSAL, project, put};
use ide_core::error::ErrorKind;
use ide_design::*;
use std::collections::BTreeSet;
use std::path::Path;

fn book(root: &Path) -> Read {
    read(root).unwrap().unwrap()
}

fn on_disk(root: &Path, path: &str) -> String {
    std::fs::read_to_string(root.join(FOLDER).join(path)).unwrap()
}

/// Every JSON file as it would be written now.
fn all_files(book: &DesignBook) -> Files {
    let mut files = book_files(book).unwrap();
    for page in book.pages.iter().filter(|p| p.problem.is_none()) {
        files.0.extend(page_files(book, &page.id).unwrap().0);
    }
    files
}

const COMMENT: &str = r#"{
  "frame": "bar",
  "state": "usual",
  "x": 0.25,
  "y": 0.5,
  "about": "open",
  "messages": [
    { "by": "You", "at": "2026-01-15T10:00:00Z", "text": "What when the ticket is taken?" }
  ]
}
"#;

#[test]
fn the_example_is_read() {
    let dir = project(&[]);
    let Read { book, digests } = book(dir.path());
    assert_eq!(book.trouble, []);
    let pages: Vec<_> = book.pages.iter().map(|p| (p.id.as_str(), p.shelf)).collect();
    // The same group and place: by title.
    assert_eq!(pages, [("add-from-ticket", DesignShelf::Next), ("work-board", DesignShelf::Built)]);
    assert_eq!(book.capture.as_deref(), Some("pnpm design:capture --only {frames}"));

    let bar = book.frames.iter().find(|f| f.id == "add-from-ticket/bar").unwrap();
    assert_eq!((bar.page.as_str(), bar.name(), bar.width), ("add-from-ticket", "bar", 980.0));
    let state = &bar.states[0];
    assert_eq!(state.digest.as_deref(), Some(digest(PROPOSAL).as_str()));
    assert_eq!(state.bytes as usize, PROPOSAL.len());
    assert!(!state.moved_on && state.problem.is_none());
    assert_eq!(digests.len(), FILES.len());
    assert_eq!(digests["next/add-from-ticket/from/bar.usual.html"], digest(BAR));
}

#[test]
fn reading_and_writing_gives_the_same_bytes() {
    let entries = "[\n  { \"id\": \"accent\", \"name\": \"Accent\", \"state\": \"inUse\", \"value\": \"#4a88c7\", \"made\": \"capture\" },\n  { \"id\": \"line\", \"name\": \"Line\", \"state\": \"proposed\", \"uses\": [\"accent\"] }\n]\n";
    let left = "{\n  \"title\": \"Orders\",\n  \"why\": \"built\",\n  \"became\": [\"work-board/bar\"],\n  \"task\": { \"title\": \"Orders\" },\n  \"on\": \"2026-01-15\"\n}\n";
    let page = r#"{
  "title": "Options",
  "place": 20,
  "ownStyles": true,
  "frames": [
    {
      "id": "one",
      "title": "One",
      "x": 0,
      "y": -80,
      "width": 100,
      "height": 40,
      "option": "A",
      "entry": "line",
      "states": [
        { "id": "usual", "title": "Usual", "width": 80 }
      ]
    }
  ],
  "choice": {
    "question": "Which?",
    "options": [
      { "letter": "A", "title": "First", "tradeoff": "Costs a row", "pick": true },
      { "letter": "B", "title": "Second", "tradeoff": "" }
    ],
    "chosen": "A",
    "by": "You",
    "note": "Keep the first button.",
    "at": "2026-01-15T10:00:00Z"
  },
  "task": { "factory": "qwertyui", "title": "Options" },
  "copyOf": "add-from-ticket"
}
"#;
    let dir = project(&[
        ("entries/colours.json", entries),
        ("left/orders.json", left),
        ("next/options/page.json", page),
        ("next/options/one.usual.html", "<div>One</div>\n"),
        ("next/add-from-ticket/comments/c-0a1b2c3d.json", COMMENT),
    ]);
    let read = book(dir.path());
    assert_eq!(read.book.trouble, []);
    let files = all_files(&read.book).0;
    let json: Vec<&String> = read.digests.keys().filter(|p| p.ends_with(".json")).collect();
    assert_eq!(files.keys().collect::<Vec<_>>(), json);
    for (path, bytes) in files {
        assert_eq!(String::from_utf8(bytes).unwrap(), on_disk(dir.path(), &path), "{path}");
    }
    let options = read.book.pages.iter().find(|p| p.id == "options").unwrap();
    assert_eq!(options.choice.as_ref().unwrap().state, ChoiceState::Chosen);
    assert_eq!(options.task, Some(DesignTask { number: None, title: "Options".into(), factory: "qwertyui".into() }));
    assert!(read.book.entries[0].captured && read.book.entries[0].kind == DesignKind::Colour);
}

#[test]
fn unknown_fields_stay_where_they_were() {
    let page = PAGE
        .replace("\"place\": 10,", "\"place\": 10,\n  \"mood\": { \"calm\": true },")
        .replace("\"height\": 40,", "\"height\": 40,\n      \"tilt\": 3,")
        .replace("\"title\": \"Usual\",", "\"title\": \"Usual\", \"sound\": \"none\",");
    let comment = COMMENT.replace("\"text\":", "\"tone\": \"kind\", \"text\":");
    let dir = project(&[
        ("next/add-from-ticket/page.json", &page),
        ("next/add-from-ticket/comments/c-0a1b2c3d.json", &comment),
    ]);
    let mut read = book(dir.path());
    // The record keeps the book as JSON; they must come through that too.
    read.book = serde_json::from_str(&serde_json::to_string(&read.book).unwrap()).unwrap();
    read.book.pages.iter_mut().find(|p| p.id == "add-from-ticket").unwrap().title = "Renamed".into();
    let files = page_files(&read.book, "add-from-ticket").unwrap().0;
    let value = |path: &str| serde_json::from_slice::<serde_json::Value>(&files[path]).unwrap();
    let page = value("next/add-from-ticket/page.json");
    assert_eq!((&page["title"], &page["mood"]["calm"]), (&"Renamed".into(), &true.into()));
    assert_eq!((&page["frames"][0]["tilt"], &page["frames"][0]["states"][0]["sound"]), (&3.into(), &"none".into()));
    let comment = value("next/add-from-ticket/comments/c-0a1b2c3d.json");
    assert_eq!(comment["messages"][0]["tone"], "kind");
}

#[test]
fn a_broken_page_leaves_the_others() {
    let conflict = "{\n<<<<<<< HEAD\n  \"title\": \"A\"\n=======\n  \"title\": \"B\"\n>>>>>>> other\n}\n";
    let twice = PAGE.replace(
        "\"states\": [\n        {",
        "\"states\": [\n        { \"id\": \"usual\", \"title\": \"Again\" },\n        {",
    );
    for (content, why) in [
        ("{", "It can't be read"),
        (conflict, "Git left a conflict in this file."),
        (PAGE.replace("\"bar\"", "\"Bar\"").as_str(), "can't be a frame's id"),
        (PAGE.replace("\"bar\"", "\"../bar\"").as_str(), "can't be a frame's id"),
        (twice.as_str(), "two states called \"usual\""),
        (" ".repeat((1 << 20) + 1).as_str(), "larger than 1 MB"),
    ] {
        let dir = project(&[("next/add-from-ticket/page.json", content)]);
        let book = book(dir.path()).book;
        let page = book.pages.iter().find(|p| p.id == "add-from-ticket").unwrap();
        assert!(page.problem.as_ref().unwrap().contains(why), "{:?}", page.problem);
        assert_eq!(book.trouble.len(), 1);
        assert_eq!(book.trouble[0].path, ".openidea/design/next/add-from-ticket/page.json");
        assert_eq!(book.trouble[0].page.as_deref(), Some("add-from-ticket"));
        assert_eq!(book.frames.iter().map(|f| f.id.as_str()).collect::<Vec<_>>(), ["work-board/bar"]);
        // Nothing is written over it, neither from the record nor as a file.
        assert!(page_files(&book, "add-from-ticket").is_err());
    }
    let dir = project(&[("next/add-from-ticket/page.json", "{")]);
    assert!(ide_design::put(dir.path(), "next/add-from-ticket/page.json", PAGE.as_bytes()).is_err());
    assert_eq!(on_disk(dir.path(), "next/add-from-ticket/page.json"), "{");
}

#[test]
fn an_unreadable_drawing_says_so_on_its_state() {
    let large = format!("<div>{}</div>", "a".repeat(MOST_DRAWING));
    for (content, why) in [
        (Some("no markup"), "no drawing"),
        (Some("<<<<<<< HEAD\n<div></div>\n=======\n<p></p>\n>>>>>>> other\n"), "conflict"),
        (Some(large.as_str()), "At most 512 KB"),
        (None, "missing"),
    ] {
        let dir = project(&[]);
        let path = "next/add-from-ticket/bar.usual.html";
        match content {
            Some(content) => put(dir.path(), path, content),
            None => std::fs::remove_file(dir.path().join(FOLDER).join(path)).unwrap(),
        }
        let book = book(dir.path()).book;
        let state = &book.frames.iter().find(|f| f.id == "add-from-ticket/bar").unwrap().states[0];
        assert!(state.problem.as_ref().unwrap().contains(why), "{:?}", state.problem);
        assert_eq!(state.digest, None);
        assert!(book.pages.iter().all(|p| p.problem.is_none()));
        assert!(drawing(dir.path(), &"add-from-ticket/bar/usual".parse().unwrap()).is_err());
    }
}

#[test]
fn an_unreadable_entries_file_is_not_written() {
    let dir = project(&[("entries/type.json", "["), ("entries/colours.json", "[]")]);
    let book = book(dir.path()).book;
    assert_eq!(book.trouble.len(), 1);
    assert!(!book_files(&book).unwrap().0.contains_key("entries/type.json"));
}

#[test]
fn the_whole_book_is_refused_only_for_its_first_file() {
    let empty = tempfile::tempdir().unwrap();
    assert!(read(empty.path()).unwrap().is_none());
    std::fs::create_dir_all(empty.path().join(FOLDER)).unwrap();
    assert!(read(empty.path()).unwrap().is_none(), "an empty folder is no book");

    let newer = project(&[("book.json", "{ \"format\": 3 }")]);
    assert_eq!(read(newer.path()).unwrap_err().kind, ErrorKind::Unavailable);
    let broken = project(&[("book.json", "{")]);
    assert_eq!(read(broken.path()).unwrap_err().kind, ErrorKind::InvalidInput);
    let headless = project(&[]);
    std::fs::remove_file(headless.path().join(FOLDER).join("book.json")).unwrap();
    assert_eq!(read(headless.path()).unwrap_err().kind, ErrorKind::InvalidInput);
}

#[test]
fn one_page_has_one_name() {
    let dir = project(&[
        ("next/work-board/page.json", PAGE),
        ("next/Big/page.json", PAGE),
        ("next/add-from-ticket/comments/c-1.json", COMMENT),
        ("built/work-board/comments/c-1.json", COMMENT),
    ]);
    let book = book(dir.path()).book;
    assert_eq!(book.pages.len(), 2);
    let paths: Vec<&str> = book.trouble.iter().map(|t| t.path.as_str()).collect();
    assert_eq!(paths.len(), 3, "{paths:?}");
    assert!(paths.contains(&".openidea/design/next/work-board") && paths.contains(&".openidea/design/next/Big"));
    assert_eq!(book.comments.len(), 1);
}

#[test]
fn a_changed_product_is_noticed() {
    let dir = project(&[("built/work-board/bar.usual.html", &BAR.replace("New Task", "Add Task"))]);
    let states = |read: &Read| read.book.frames.iter().find(|f| f.id == "add-from-ticket/bar").unwrap().states.clone();
    assert!(states(&book(dir.path()))[0].moved_on);
}

#[test]
fn comments_are_counted_by_time() {
    let later = COMMENT.replace("10:00:00", "11:00:00");
    let dir = project(&[
        ("next/add-from-ticket/comments/c-aaaaaaaa.json", &later),
        ("next/add-from-ticket/comments/c-bbbbbbbb.json", COMMENT),
    ]);
    let comments = book(dir.path()).book.comments;
    let told: Vec<_> = comments.iter().map(|c| (c.number, c.id.as_str())).collect();
    assert_eq!(told, [(1, "c-bbbbbbbb"), (2, "c-aaaaaaaa")]);
    assert_eq!(comments[0].frame.as_deref(), Some("add-from-ticket/bar"));
    assert_eq!(comments[0].messages[0].at_ms, 1_768_471_200_000.0);
}

#[test]
fn a_comment_on_the_book_itself_names_an_entry() {
    let entries = "[\n  { \"id\": \"accent\", \"name\": \"Accent\", \"state\": \"inUse\" }\n]\n";
    let thread = r#"{
  "entry": "accent",
  "about": "changed",
  "messages": [
    { "by": "You", "at": "2026-01-15T10:00:00Z", "text": "Too bright?", "tone": "kind" }
  ],
  "mood": "calm"
}
"#;
    let path = "comments/c-0a1b2c3d.json";
    let dir = project(&[("entries/colours.json", entries), (path, thread), ("comments/c-broken.json", "{")]);
    let read = book(dir.path()).book;
    let comment = &read.comments[0];
    assert_eq!((read.comments.len(), comment.page.as_str(), comment.number), (1, WHOLE_BOOK, 1));
    assert_eq!((comment.frame.as_deref(), &comment.frame_state), (Some("accent"), &None));
    assert_eq!((comment.x, comment.y, comment.state), (0.5, 0.5, CommentState::Changed));
    assert_eq!(read.trouble.len(), 1);
    assert_eq!(
        (read.trouble[0].path.as_str(), &read.trouble[0].page),
        (".openidea/design/comments/c-broken.json", &None)
    );

    let files = book_files(&read).unwrap().0;
    assert_eq!(std::str::from_utf8(&files[path]).unwrap(), thread);
    assert!(!files.contains_key("comments/c-broken.json"));
    for page in ["work-board", "add-from-ticket"] {
        assert!(page_files(&read, page).unwrap().0.keys().all(|p| !p.contains("comments")), "{page}");
    }
}

#[test]
fn no_page_is_called_like_the_book_itself() {
    let dir = project(&[("next/book/page.json", PAGE)]);
    let book = book(dir.path()).book;
    assert!(book.pages.iter().all(|p| p.id != WHOLE_BOOK));
    assert_eq!(book.trouble[0].path, ".openidea/design/next/book");
}

#[test]
fn reading_again_opens_only_what_changed() {
    let dir = project(&[]);
    let before = book(dir.path());
    let path = "next/add-from-ticket/bar.usual.html";
    put(dir.path(), path, BAR);
    let changed = BTreeSet::from([path.to_owned()]);
    assert_eq!(reread(dir.path(), &before, &changed).unwrap(), book(dir.path()));
    // Not named, so it is taken as it was.
    let kept = reread(dir.path(), &before, &BTreeSet::new()).unwrap();
    assert_eq!(kept.digests[path], digest(PROPOSAL));

    // A page that breaks keeps its title and place.
    let page = "next/add-from-ticket/page.json";
    put(dir.path(), page, "{");
    let broken = reread(dir.path(), &before, &BTreeSet::from([page.to_owned()])).unwrap().book;
    let page = broken.pages.iter().find(|p| p.id == "add-from-ticket").unwrap();
    assert_eq!((page.title.as_str(), page.place), ("Add a Task from a Ticket", 10.0));
    assert!(page.problem.is_some());

    // A drawing that was missing is looked for again without being named.
    std::fs::remove_file(dir.path().join(FOLDER).join("built/work-board/bar.paused.html")).unwrap();
    let missing = book(dir.path());
    put(dir.path(), "built/work-board/bar.paused.html", BAR);
    let found = reread(dir.path(), &missing, &BTreeSet::new()).unwrap().book;
    assert!(found.frames.iter().flat_map(|f| &f.states).all(|s| s.problem.is_none()));
}

#[test]
fn a_drawing_is_found_by_its_name() {
    let dir = project(&[]);
    let book = book(dir.path()).book;
    let spot = |text: &str| text.parse::<Spot>().unwrap();
    assert_eq!(drawing(dir.path(), &spot("add-from-ticket/bar")).unwrap(), PROPOSAL);
    assert_eq!(drawing(dir.path(), &spot("work-board/bar/paused")).unwrap(), BAR);
    assert_eq!(drawing_path(&book, &spot("work-board/bar")).unwrap(), "built/work-board/bar.usual.html");
    for gone in ["work-board/bar/other", "work-board/foot", "other/bar"] {
        assert_eq!(drawing(dir.path(), &spot(gone)).unwrap_err().kind, ErrorKind::NotFound, "{gone}");
        assert_eq!(drawing_path(&book, &spot(gone)).unwrap_err().kind, ErrorKind::NotFound, "{gone}");
    }
    let outside = Spot { page: "..".into(), frame: "x".into(), state: Some("y".into()) };
    assert!(drawing(dir.path(), &outside).is_err());
}

#[test]
fn a_file_is_put_in_its_form_and_removed_with_its_folder() {
    let dir = project(&[]);
    let root = dir.path();
    let path = "next/orders/list.usual.html";
    let told = ide_design::put(root, path, b"<div id='a' class=\"b\"><p>One</p></div>").unwrap();
    let there = on_disk(root, path);
    assert_eq!((told, there.lines().count()), (digest(&there), 3), "{there}");
    assert_eq!(ide_design::put(root, path, there.as_bytes()).unwrap(), digest(&there));
    assert!(ide_design::put(root, path, b"<div></div><div></div>").is_err());
    assert!(ide_design::put(root, "next/orders/page.json", b"{ \"title\": 1 }").is_err());
    let css = ide_design::put(root, "next/orders/page.css", b".a {\r\n}").unwrap();
    assert_eq!(css, digest(".a {\n}\n"));

    remove(root, path).unwrap();
    assert!(root.join(FOLDER).join("next/orders").is_dir(), "the styles are still there");
    remove(root, "next/orders/page.css").unwrap();
    assert!(!root.join(FOLDER).join("next/orders").exists());
    remove(root, path).unwrap();
    assert!(root.join(FOLDER).join("next").is_dir());
    for outside in ["../x.json", "next/../../x", "/etc/x", "next//x", "next/.git", ""] {
        assert!(ide_design::put(root, outside, b"x").is_err(), "{outside}");
        assert!(remove(root, outside).is_err(), "{outside}");
    }
}

#[cfg(unix)]
#[test]
fn nothing_goes_through_a_link() {
    use std::os::unix::fs::symlink;
    let outside = tempfile::tempdir().unwrap();
    std::fs::write(outside.path().join("bar.usual.html"), BAR).unwrap();

    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir(dir.path().join(".openidea")).unwrap();
    symlink(outside.path(), dir.path().join(FOLDER)).unwrap();
    assert!(read(dir.path()).is_err());
    assert!(ide_design::put(dir.path(), "book.json", b"{ \"format\": 2 }").is_err());

    let dir = project(&[]);
    let folder = dir.path().join(FOLDER);
    std::fs::remove_file(folder.join("next/add-from-ticket/bar.usual.html")).unwrap();
    symlink(outside.path().join("bar.usual.html"), folder.join("next/add-from-ticket/bar.usual.html")).unwrap();
    symlink(outside.path(), folder.join("next/linked")).unwrap();
    let book = book(dir.path()).book;
    assert_eq!(book.pages.len(), 2);
    assert_eq!(book.trouble.len(), 2, "{:?}", book.trouble);
    assert!(drawing(dir.path(), &"add-from-ticket/bar/usual".parse().unwrap()).is_err());
    assert!(ide_design::put(dir.path(), "next/add-from-ticket/bar.usual.html", PROPOSAL.as_bytes()).is_err());
    assert!(ide_design::put(dir.path(), "next/linked/bar.usual.html", PROPOSAL.as_bytes()).is_err());
    assert!(remove(dir.path(), "next/linked/bar.usual.html").is_err());
    assert_eq!(std::fs::read_to_string(outside.path().join("bar.usual.html")).unwrap(), BAR);
}

const OLD: &str = r##"{
  "format": 1,
  "book": {
    "revision": 1,
    "entries": [
      { "id": "colour-accent", "kind": "colour", "name": "Accent", "state": "inUse", "version": 1, "value": "#4a88c7", "frame": null, "uses": [], "width": null, "comments": 0, "versions": [], "path": null },
      { "id": "screen-orders", "kind": "screen", "name": "Orders", "state": "inUse", "version": 1, "value": null, "frame": "orders-dark", "uses": ["colour-accent"], "width": 1440, "comments": 0, "versions": [], "path": null }
    ],
    "pages": [{ "id": "page-orders", "title": "Orders", "task": 4, "inUse": true, "choice": null, "built": null }],
    "frames": [
      { "id": "orders-dark", "page": "page-orders", "title": "Orders, dark", "note": "One order open", "x": 0, "y": 0, "width": 1440, "height": 900, "html": "", "holder": null, "option": null, "entry": "screen-orders", "revision": 1 }
    ],
    "comments": [
      { "id": "comment-1", "page": "page-orders", "frame": "orders-dark", "number": 1, "x": 0.5, "y": 0.5, "state": "changed", "messages": [{ "id": "m", "author": "Lead", "text": "Longer", "atMs": 1768471200000, "earlier": [] }] },
      { "id": "comment-2", "page": "book", "frame": "colour-accent", "number": 1, "x": 0.1, "y": 0.2, "state": "open", "messages": [{ "id": "n", "author": "You", "text": "Too bright?", "atMs": 1768471200000, "earlier": [] }] }
    ],
    "present": [], "history": [], "savedMs": null
  },
  "frames": { "orders-dark": { "file": "orders-dark.html", "digest": "00000000000000000000000000000000" } }
}"##;

fn old_project() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    put(dir.path(), "book.json", OLD);
    let html = "<!doctype html><meta charset=\"utf-8\"><style>body{margin:0}</style><main>Orders</main>";
    put(dir.path(), "frames/orders-dark.html", html);
    put(dir.path(), "versions/00000000000000000000000000000000", "x");
    dir
}

#[test]
fn a_book_of_format_1_is_brought_over_once() {
    let dir = old_project();
    let root = dir.path();
    assert_eq!(read(root).unwrap_err().kind, ErrorKind::OutOfSync);
    let brought = old::bring(root).unwrap().unwrap();
    assert_eq!(brought, book(root));
    let book = brought.book;
    let page = &book.pages[0];
    assert_eq!((page.id.as_str(), page.shelf, page.own_styles), ("orders", DesignShelf::Next, true));
    let frame = &book.frames[0];
    assert_eq!((frame.id.as_str(), frame.caption.as_deref()), ("orders/orders-dark", Some("One order open")));
    assert_eq!((frame.states.len(), frame.states[0].id.as_str()), (1, "usual"));
    let screen = book.entries.iter().find(|e| e.kind == DesignKind::Screen).unwrap();
    assert_eq!((screen.frame.as_deref(), frame.entry.as_deref()), (Some("orders/orders-dark"), Some("screen-orders")));
    let comment = &book.comments[0];
    assert_eq!((comment.frame.as_deref(), comment.state), (Some("orders/orders-dark"), CommentState::Changed));
    assert_eq!(comment.messages, [DesignNote { by: "Lead".into(), at_ms: 1_768_471_200_000.0, text: "Longer".into() }]);
    let on_book = &book.comments[1];
    assert_eq!((on_book.page.as_str(), on_book.frame.as_deref()), (WHOLE_BOOK, Some("colour-accent")));
    assert_eq!(on_book.messages[0].text, "Too bright?");
    assert!(root.join(FOLDER).join("comments").join(format!("{}.json", on_book.id)).is_file());
    let html = drawing(root, &"orders/orders-dark".parse().unwrap()).unwrap();
    assert!(html.contains("<main>Orders</main>") && html.contains("margin"), "{html}");
    for gone in ["frames", "versions"] {
        assert!(!root.join(FOLDER).join(gone).exists(), "{gone}");
    }
    assert!(old::bring(root).unwrap().is_none(), "only once");
}

/// The old book with a second frame beside the first.
fn old_project_of_two() -> tempfile::TempDir {
    let dir = old_project();
    let mut old: serde_json::Value = serde_json::from_str(OLD).unwrap();
    let mut second = old["book"]["frames"][0].clone();
    (second["id"], second["title"], second["entry"]) = ("list".into(), "List".into(), serde_json::Value::Null);
    old["book"]["frames"].as_array_mut().unwrap().push(second);
    put(dir.path(), "book.json", old.to_string());
    put(dir.path(), "frames/list.html", "<p>Order ORD-123</p>");
    dir
}

#[test]
fn one_drawing_of_format_1_never_keeps_the_others_out() {
    let first = "frames/orders-dark.html";
    // One that can be cut to an element and is still too large, one that isn't even looked at, and no text.
    let large = format!("<main>{}</main>", "word ".repeat(150_000)).into_bytes();
    let huge = format!("<main>{}</main>", "word ".repeat(500_000)).into_bytes();
    let cases = [
        (Some(large), "At most 512 KB"),
        (Some(huge), "At most 512 KB"),
        (Some(vec![0xff, 0xfe, 0x00]), "not UTF-8"),
        (None, "missing"),
    ];
    for (content, why) in cases {
        let dir = old_project_of_two();
        let root = dir.path();
        match &content {
            Some(content) => put(root, first, content),
            None => std::fs::remove_file(root.join(FOLDER).join(first)).unwrap(),
        }
        let brought = old::bring(root).unwrap().unwrap();
        assert_eq!(brought, book(root), "{why}");
        assert_eq!(brought.book.trouble, [], "{why}");
        let state = |id: &str| &brought.book.frames.iter().find(|f| f.id == id).unwrap().states[0];
        assert_eq!(state("orders/list").problem, None);
        assert!(drawing(root, &"orders/list".parse().unwrap()).unwrap().contains("ORD-123"));
        let told = state("orders/orders-dark");
        assert!(told.problem.as_ref().unwrap().contains(why), "{:?}", told.problem);
        assert_eq!((brought.book.comments.len(), brought.book.entries.len()), (2, 2));

        // What was drawn is still there, to be cut.
        let path = "next/orders/orders-dark.usual.html";
        let there = std::fs::read(root.join(FOLDER).join(path)).ok();
        assert_eq!(there.is_some(), content.is_some(), "{why}");
        if let (Some(there), Some(content)) = (&there, &content) {
            assert!(there.len() + 200 >= content.len(), "{why}");
        }
        assert!(!root.join(FOLDER).join("frames").exists(), "{why}");

        let findings = check(root, &[]).unwrap();
        let bad: Vec<_> = findings.iter().filter(|f| f.bad && f.path == path).collect();
        let spot = "page orders, frame orders-dark, state usual";
        assert!(bad.iter().any(|f| f.text.contains(spot) && f.text.contains(why)), "{why}: {findings:#?}");
    }
}

#[cfg(unix)]
#[test]
fn a_drawing_of_format_1_that_can_t_be_opened_stays_where_it_is() {
    use std::os::unix::fs::PermissionsExt;
    let dir = old_project_of_two();
    let file = dir.path().join(FOLDER).join("frames/orders-dark.html");
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o000)).unwrap();
    if std::fs::read(&file).is_ok() {
        return; // The administrator reads everything.
    }
    let brought = old::bring(dir.path()).unwrap().unwrap().book;
    assert_eq!(brought.frames.len(), 2);
    assert!(file.is_file() && !dir.path().join(FOLDER).join("versions").exists());
}

#[test]
fn a_broken_book_of_format_1_is_left_as_it_is() {
    let dir = old_project();
    let broken = OLD.replace("\"pages\": [", "\"pages\": 1, \"x\": [");
    put(dir.path(), "book.json", &broken);
    assert!(old::bring(dir.path()).is_err());
    assert_eq!(on_disk(dir.path(), "book.json"), broken);
    assert!(dir.path().join(FOLDER).join("frames").is_dir());
}

#[test]
fn who_draws_built_may_be_left_out() {
    // The example has a command and says no more.
    let dir = project(&[]);
    let read = book(dir.path()).book;
    assert_eq!(read.built_by, DesignBuiltBy::Command);
    let first = |book: &DesignBook| String::from_utf8(book_files(book).unwrap().0["book.json"].clone()).unwrap();
    assert_eq!(first(&read), on_disk(dir.path(), "book.json"), "it is not written into a book that left it out");

    let without = FILES[0].1.replace("  \"capture\": \"pnpm design:capture --only {frames}\",\n", "");
    let dir = project(&[("book.json", &without)]);
    assert_eq!(book(dir.path()).book.built_by, DesignBuiltBy::Pictures);

    let said = without.replace("  \"samples\"", "  \"built\": \"browser\",\n  \"samples\"");
    let dir = project(&[("book.json", &said)]);
    let read = book(dir.path()).book;
    assert_eq!((read.built_by, first(&read)), (DesignBuiltBy::Browser, said));
}
