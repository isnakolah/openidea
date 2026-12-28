//! The list of screens of the plan, and how a project's book begins.

mod example;

use example::{BAR, PROPOSAL, project, put};
use ide_design::screens::{self, begin, ensure};
use ide_design::*;
use std::path::Path;

/// The example of the plan.
const ORDERS: &str = r#"{
  "title": "Orders",
  "page": "Orders",
  "group": "Shop",
  "address": "/orders",
  "width": 1280,
  "states": [
    { "id": "usual", "title": "Usual" },
    { "id": "empty", "title": "Empty", "address": "/orders?status=cancelled" },
    {
      "id": "refund",
      "title": "Refund is open",
      "steps": [
        { "do": "click", "role": "button", "name": "Refund ORD-123" },
        { "do": "wait", "role": "dialog", "name": "Refund an order" }
      ]
    },
    { "id": "narrow", "title": "Narrow", "width": 390 }
  ]
}
"#;
const LIST: &str = "screens/orders/list.json";

fn on_disk(root: &Path, path: &str) -> String {
    std::fs::read_to_string(root.join(FOLDER).join(path)).unwrap()
}

fn target(role: &str, name: &str) -> DesignTarget {
    DesignTarget { role: role.into(), name: name.into(), nth: None }
}

fn screen() -> DesignScreen {
    DesignScreen {
        id: "orders/list".into(),
        title: "Orders".into(),
        page: "Orders".into(),
        address: "/orders".into(),
        width: 1280.0,
        states: vec![screens::usual_state()],
        ..DesignScreen::default()
    }
}

fn browser() -> Beginning {
    Beginning { built_by: DesignBuiltBy::Browser, ..Beginning::default() }
}

#[test]
fn the_example_is_read_and_written_the_same() {
    let dir = project(&[(LIST, ORDERS)]);
    let (all, _, trouble) = screens::read(dir.path());
    assert_eq!((all.len(), trouble), (1, vec![]));
    let list = &all[0];
    assert_eq!((list.id.as_str(), list.group.as_deref(), list.width), ("orders/list", Some("Shop"), 1280.0));
    assert_eq!(list.states[1].address.as_deref(), Some("/orders?status=cancelled"));
    let steps =
        [DesignStep::Click(target("button", "Refund ORD-123")), DesignStep::Wait(target("dialog", "Refund an order"))];
    assert_eq!(list.states[2].steps, steps);
    assert_eq!(list.states[3].width, Some(390.0));
    // The whole book says the same.
    assert_eq!(read(dir.path()).unwrap().unwrap().book.screens, all);

    let other = project(&[]);
    screens::put(other.path(), list).unwrap();
    assert_eq!(on_disk(other.path(), LIST), ORDERS);
}

#[test]
fn every_kind_of_step_comes_back_from_file_and_ipc() {
    let dir = project(&[]);
    let mut wanted = screen();
    (wanted.row, wanted.caption, wanted.place) = (Some("Lists".into()), Some("All orders".into()), Some(15.0));
    (wanted.height, wanted.part) = (Some(900.0), Some(target("main", "Orders")));
    wanted.states[0].steps = vec![
        DesignStep::Click(DesignTarget { nth: Some(2), ..target("button", "Open") }),
        DesignStep::Fill { target: target("textbox", "Search"), text: "ORD-123".into() },
        DesignStep::Press { key: "Enter".into() },
        DesignStep::Wait(target("row", "ORD-123")),
    ];
    screens::put(dir.path(), &wanted).unwrap();
    assert_eq!(screens::read(dir.path()).0, [wanted.clone()]);
    let json = serde_json::to_value(&wanted).unwrap();
    assert_eq!(json["states"][0]["steps"][1]["do"], "fill");
    assert_eq!(json["states"][0]["steps"][1]["role"], "textbox");
    assert_eq!(serde_json::from_value::<DesignScreen>(json).unwrap(), wanted);
}

#[test]
fn every_field_is_checked_and_named() {
    type Change = fn(&mut DesignScreen);
    let cases: &[(&str, Change)] = &[
        ("id:", |s| s.id = "orders".into()),
        ("id:", |s| s.id = "orders/list/usual".into()),
        ("id:", |s| s.id = "../list".into()),
        ("id:", |s| s.id = "book/list".into()),
        ("title:", |s| s.title = " ".into()),
        ("page:", |s| s.page = String::new()),
        ("place:", |s| s.place = Some(f64::NAN)),
        ("address:", |s| s.address = String::new()),
        ("address:", |s| s.address = "orders".into()),
        ("address:", |s| s.address = "https://example.com/orders".into()),
        ("address:", |s| s.address = "//example.com/orders".into()),
        ("address:", |s| s.address = "/\\example.com/orders".into()),
        ("address:", |s| s.address = "/\t/example.com".into()),
        ("address:", |s| s.address = "/orders#top".into()),
        ("address:", |s| s.address = format!("/{}", "a".repeat(2_001))),
        ("width:", |s| s.width = 0.0),
        ("width:", |s| s.width = f64::NAN),
        ("height:", |s| s.height = Some(10_001.0)),
        ("part: name:", |s| s.part = Some(target("dialog", ""))),
        ("part: role:", |s| s.part = Some(target("", "Orders"))),
        ("states:", |s| s.states.clear()),
        ("states:", |s| s.states = vec![s.states[0].clone(); 2]),
        ("states:", |s| s.states[0].id = "Usual".into()),
        ("states:", |s| {
            let state = |i: usize| DesignScreenState { id: format!("s{i}"), ..screens::usual_state() };
            s.states = (0..25).map(state).collect();
        }),
        ("states, usual: title:", |s| s.states[0].title = String::new()),
        ("states, usual: address:", |s| s.states[0].address = Some("http://example.com".into())),
        ("states, usual: width:", |s| s.states[0].width = Some(-1.0)),
        ("states, usual: height:", |s| s.states[0].height = Some(0.0)),
        ("states, usual: steps:", |s| s.states[0].steps = vec![DesignStep::Press { key: "Tab".into() }; 13]),
        ("states, usual: step 1: key:", |s| s.states[0].steps = vec![DesignStep::Press { key: String::new() }]),
        ("states, usual: step 1: name:", |s| s.states[0].steps = vec![DesignStep::Click(target("button", ""))]),
        ("states, usual: step 1: nth:", |s| {
            s.states[0].steps = vec![DesignStep::Click(DesignTarget { nth: Some(0), ..target("button", "Open") })];
        }),
    ];
    let dir = project(&[]);
    for (at, (field, change)) in cases.iter().enumerate() {
        let mut wrong = screen();
        change(&mut wrong);
        let refused = screens::put(dir.path(), &wrong).unwrap_err().message;
        assert!(refused.starts_with(field), "case {at}, {field} {refused}");
        assert!(!refused.contains("example.com"), "an address is not repeated: {refused}");
    }
    assert!(!dir.path().join(FOLDER).join("screens").exists(), "nothing is written");
    screens::put(dir.path(), &screen()).unwrap();
}

#[test]
fn a_file_that_is_wrong_is_among_them_and_says_why() {
    let missing = ORDERS.replace("  \"address\": \"/orders\",\n", "");
    let dir = project(&[
        (LIST, ORDERS),
        ("screens/orders/a.json", "{"),
        ("screens/orders/b.json", &missing),
        ("screens/orders/c.json", &ORDERS.replace("\"/orders\"", "\"https://example.com/orders\"")),
        ("screens/orders/d.json", &ORDERS.replace("\"click\"", "\"drag\"")),
        ("screens/Orders.json", ORDERS),
    ]);
    let (all, _, trouble) = screens::read(dir.path());
    let good: Vec<&str> = all.iter().filter(|s| s.problem.is_none()).map(|s| s.id.as_str()).collect();
    assert_eq!((good, all.len(), trouble.len()), (vec!["orders/list"], 5, 5), "{trouble:?}");
    let why = |id: &str| all.iter().find(|s| s.id == id).unwrap().problem.clone().unwrap();
    assert!(why("orders/b").contains("address"), "{}", why("orders/b"));
    assert!(why("orders/c").contains("address:") && !why("orders/c").contains("example.com"));
    let book = read(dir.path()).unwrap().unwrap().book;
    assert_eq!((book.pages.len(), book.screens.len(), book.trouble.len()), (2, 5, 5));
    // One that can't be read is not written over.
    let broken = DesignScreen { id: "orders/a".into(), ..screen() };
    assert!(screens::put(dir.path(), &broken).is_err());
    assert_eq!(on_disk(dir.path(), "screens/orders/a.json"), "{");
}

#[test]
fn they_stand_by_place_and_then_by_id() {
    let dir = project(&[]);
    for (id, place) in [("b/one", None), ("a/two", None), ("z/first", Some(1.0)), ("y/second", Some(20.0))] {
        screens::put(dir.path(), &DesignScreen { id: id.into(), place, ..screen() }).unwrap();
    }
    let ids: Vec<String> = screens::read(dir.path()).0.into_iter().map(|s| s.id).collect();
    assert_eq!(ids, ["z/first", "y/second", "a/two", "b/one"]);
}

#[test]
fn what_a_newer_version_wrote_stays() {
    let dir = project(&[(LIST, &ORDERS.replace("\n}\n", ",\n  \"mood\": \"calm\"\n}\n"))]);
    let mut list = screens::read(dir.path()).0.remove(0);
    list.title = "All Orders".into();
    screens::put(dir.path(), &list).unwrap();
    let text = on_disk(dir.path(), LIST);
    assert!(text.contains("\"mood\": \"calm\"") && text.contains("\"All Orders\""), "{text}");
}

#[test]
fn how_they_are_opened() {
    let dir = project(&[]);
    assert_eq!(screens::read(dir.path()).1, DesignOpening::default());
    let text = "{\n  \"run\": \"Server\",\n  \"scheme\": \"dark\",\n  \"clock\": \"real\",\n  \"fresh\": true\n}\n";
    put(dir.path(), "screens/open.json", text);
    let (_, opening, trouble) = screens::read(dir.path());
    assert_eq!(trouble, []);
    assert_eq!(
        opening,
        DesignOpening {
            run: Some("Server".into()),
            scheme: Some(DesignScheme::Dark),
            clock: Some("real".into()),
            fresh: true
        }
    );
    put(dir.path(), "screens/open.json", "{ \"clock\": \"noon\" }");
    assert!(screens::read(dir.path()).2[0].text.starts_with("clock:"));
}

#[test]
fn the_scheme_is_open_until_a_capture_settles_it() {
    let dir = tempfile::tempdir().unwrap();
    begin(dir.path(), &browser()).unwrap();
    assert!(!on_disk(dir.path(), "screens/open.json").contains("scheme"));
    assert_eq!(screens::read(dir.path()).1.scheme, None);
    assert_eq!(check(dir.path(), &[]).unwrap(), []);
    for (said, scheme) in [("light", DesignScheme::Light), ("dark", DesignScheme::Dark)] {
        let text = format!("{{ \"scheme\": \"{said}\" }}");
        ide_design::put(dir.path(), "screens/open.json", text.as_bytes()).unwrap();
        assert_eq!(on_disk(dir.path(), "screens/open.json"), format!("{{\n  \"scheme\": \"{said}\"\n}}\n"));
        assert_eq!(screens::read(dir.path()).1.scheme, Some(scheme));
        assert_eq!(check(dir.path(), &[]).unwrap(), []);
    }
}

#[test]
fn a_book_begins_without_a_finding() {
    for (start, listed) in [
        (Beginning { samples: vec!["ORD".into(), "Acme".into()], run: Some("Server".into()), ..browser() }, true),
        (Beginning { built_by: DesignBuiltBy::Pictures, ..Beginning::default() }, false),
        (
            Beginning {
                built_by: DesignBuiltBy::Command,
                capture: Some("npm run design:capture --only {frames}".into()),
                ..Beginning::default()
            },
            false,
        ),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let written = begin(dir.path(), &start).unwrap();
        for path in &written {
            assert!(dir.path().join(FOLDER).join(path).is_file(), "{path}");
        }
        for path in ["book.json", "README.md", ".gitattributes"] {
            assert!(written.iter().any(|w| w == path), "{path}: {written:?}");
        }
        assert_eq!(check(dir.path(), &[]).unwrap(), [], "{:?}", start.built_by);
        let book = read(dir.path()).unwrap().unwrap().book;
        assert_eq!((book.built_by, &book.capture, &book.samples), (start.built_by, &start.capture, &start.samples));
        assert_eq!(book.opening.run, start.run);
        assert_eq!(book.screens.len(), usize::from(listed));
        if listed {
            assert_eq!((book.screens[0].id.as_str(), book.screens[0].address.as_str()), ("home/home", "/"));
        }
        assert_eq!(begin(dir.path(), &start).unwrap(), Vec::<String>::new(), "a second time writes nothing");
        assert_eq!(ensure(dir.path()).unwrap(), Vec::<String>::new());
    }
    let nothing = tempfile::tempdir().unwrap();
    let command = Beginning { built_by: DesignBuiltBy::Command, ..Beginning::default() };
    assert!(begin(nothing.path(), &command).is_err());
    assert!(!nothing.path().join(FOLDER).exists());
}

#[test]
fn a_book_that_is_there_keeps_all_it_holds() {
    let dir = project(&[(LIST, ORDERS)]);
    begin(dir.path(), &Beginning { samples: vec!["acme".into(), "Orders".into()], ..browser() }).unwrap();
    let book = read(dir.path()).unwrap().unwrap().book;
    assert_eq!(book.samples, ["ORD", "Acme", "Contoso", "Orders"]);
    assert_eq!(
        book.screens.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(),
        ["orders/list"],
        "no Home beside a list"
    );
    assert_eq!(on_disk(dir.path(), "next/add-from-ticket/bar.usual.html"), PROPOSAL);
    assert_eq!(on_disk(dir.path(), "built/work-board/bar.usual.html"), BAR);
}

#[test]
fn an_older_book_gets_what_it_lacks_and_a_changed_readme_stays() {
    let nothing = tempfile::tempdir().unwrap();
    assert_eq!(ensure(nothing.path()).unwrap(), Vec::<String>::new());
    assert!(!nothing.path().join(".openidea").exists());

    let dir = project(&[]);
    let mut written = ensure(dir.path()).unwrap();
    written.sort();
    assert_eq!(written, [".gitattributes", "README.md", "book.json"]);
    assert!(on_disk(dir.path(), "book.json").contains("\"built\": \"command\""));
    assert!(on_disk(dir.path(), "README.md").contains("`pnpm design:capture --only {frames}` writes it."));

    // Ours follows the way Built is filled.
    begin(dir.path(), &browser()).unwrap();
    let ours = on_disk(dir.path(), "README.md");
    assert_eq!(ours, readme::text(DesignBuiltBy::Browser, None));

    let theirs = format!("{ours}\nAsk Noor Bakr about the colours.\n");
    put(dir.path(), "README.md", &theirs);
    put(dir.path(), ".gitattributes", "* text\n");
    begin(dir.path(), &Beginning { built_by: DesignBuiltBy::Pictures, ..Beginning::default() }).unwrap();
    assert_eq!(ensure(dir.path()).unwrap(), Vec::<String>::new());
    assert_eq!(on_disk(dir.path(), "README.md"), theirs);
    assert_eq!(on_disk(dir.path(), ".gitattributes"), "* text\n");
}
