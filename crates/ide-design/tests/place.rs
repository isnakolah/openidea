//! Where the designs stand: `tests/place/*.json` are small books with their places, worked out by hand, and
//! `tests/data/own-book.places.json` is this repository's own book as it once was. The app's test,
//! `src/features/factory/design/place.test.ts`, reads the same files.
//!
//! `PLACE_GOLDEN=write cargo test -p ide-design --test place` writes the second one again.

use ide_design::place::{AloneRow, Placement, Role, alone, place};
use ide_design::{
    ChoiceState, DesignBook, DesignBuilt, DesignBuiltFrame, DesignChoice, DesignEntry, DesignFrame, DesignFrameState,
    DesignGroup, DesignKind, DesignPage, DesignRow, DesignShelf, DesignState,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Case {
    about: String,
    book: Short,
    places: Places,
}

/// What of a book has a say in the places.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
struct Short {
    groups: Vec<ShortGroup>,
    entries: Vec<ShortEntry>,
    pages: Vec<ShortPage>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
struct ShortGroup {
    id: String,
    parts: Vec<DesignRow>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ShortEntry {
    id: String,
    kind: DesignKind,
    state: Option<DesignState>,
    frame: Option<String>,
    width: Option<u32>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
struct ShortPage {
    id: String,
    shelf: DesignShelf,
    group: Option<String>,
    part: Option<String>,
    rows: Vec<DesignRow>,
    /// `open`, or the letter that was chosen.
    choice: Option<String>,
    problem: Option<String>,
    built: Option<ShortBuilt>,
    frames: Vec<ShortFrame>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
struct ShortBuilt {
    picture: Option<String>,
    frames: Vec<ShortBuiltFrame>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ShortBuiltFrame {
    frame: String,
    state: String,
    document: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
struct ShortFrame {
    /// Without its page.
    id: String,
    width: f64,
    height: f64,
    row: Option<String>,
    option: Option<String>,
    becomes: Option<String>,
    states: Vec<ShortState>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
struct ShortState {
    id: String,
    width: Option<f64>,
    height: Option<f64>,
    from: Option<String>,
}

type Row = (String, f64, f64, f64, f64);

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
struct Places {
    /// Width and height.
    sheet: (f64, f64),
    /// Key, y, height, how many designs.
    bands: Vec<(String, f64, f64, usize)>,
    /// Band, top, bottom.
    lines: Vec<(String, f64, f64)>,
    /// Key, x, y, width.
    titles: Vec<(String, f64, f64, f64)>,
    /// Key, x, y, width, height.
    designs: Vec<Row>,
    /// Key, role, x, y, width, height.
    frames: Vec<(String, String, f64, f64, f64, f64)>,
    /// The originals that have a proposal, by key, each with the proposal's.
    coming: Vec<(String, String)>,
}

fn whole(short: &Short) -> DesignBook {
    let mut book = DesignBook::default();
    for g in &short.groups {
        book.groups.push(DesignGroup { id: g.id.clone(), parts: g.parts.clone(), ..DesignGroup::default() });
    }
    for e in &short.entries {
        book.entries.push(DesignEntry {
            id: e.id.clone(),
            kind: e.kind,
            name: e.id.clone(),
            state: e.state.unwrap_or(DesignState::InUse),
            value: None,
            frame: e.frame.clone(),
            uses: Vec::new(),
            width: e.width,
            path: None,
            captured: false,
            versions: Vec::new(),
        });
    }
    for p in &short.pages {
        let choice = p.choice.as_ref().map(|said| DesignChoice {
            question: String::new(),
            options: Vec::new(),
            state: if said == "open" { ChoiceState::Open } else { ChoiceState::Chosen },
            chosen: Some(said.clone()).filter(|said| said != "open"),
            by: None,
            note: None,
            mix: None,
            at_ms: None,
        });
        let built = p.built.as_ref().map(|built| DesignBuilt {
            candidate: String::new(),
            picture: built.picture.clone(),
            checked: None,
            differences: Vec::new(),
            frames: built
                .frames
                .iter()
                .map(|f| DesignBuiltFrame {
                    frame: f.frame.clone(),
                    state: f.state.clone(),
                    document: f.document.clone(),
                    differences: Vec::new(),
                })
                .collect(),
            by: String::new(),
            at_ms: 0.0,
            accepted: false,
        });
        for f in &p.frames {
            let states = f.states.iter().map(|s| DesignFrameState {
                id: s.id.clone(),
                width: s.width,
                height: s.height,
                from: s.from.clone(),
                ..DesignFrameState::default()
            });
            book.frames.push(DesignFrame {
                id: format!("{}/{}", p.id, f.id),
                page: p.id.clone(),
                row: f.row.clone(),
                width: f.width,
                height: f.height,
                option: f.option.clone(),
                becomes: f.becomes.clone(),
                states: states.collect(),
                ..DesignFrame::default()
            });
        }
        book.pages.push(DesignPage {
            id: p.id.clone(),
            shelf: p.shelf,
            group: p.group.clone(),
            part: p.part.clone(),
            rows: p.rows.clone(),
            choice,
            built,
            problem: p.problem.clone(),
            ..DesignPage::default()
        });
    }
    book
}

/// Of a real book: names and sizes, no text. A title counts only by being there.
fn short(book: &DesignBook) -> Short {
    let rows = |rows: &[DesignRow]| {
        rows.iter()
            .map(|r| DesignRow {
                id: r.id.clone(),
                title: if r.title.is_empty() { String::new() } else { r.id.clone() },
            })
            .collect()
    };
    let groups = book.groups.iter().map(|g| ShortGroup { id: g.id.clone(), parts: rows(&g.parts) });
    let parts = book.entries.iter().filter(|e| matches!(e.kind, DesignKind::Component | DesignKind::Asset));
    let entries = parts.map(|e| ShortEntry {
        id: e.id.clone(),
        kind: e.kind,
        state: Some(e.state).filter(|s| *s != DesignState::InUse),
        frame: e.frame.clone(),
        width: e.width,
    });
    let frame = |f: &DesignFrame| ShortFrame {
        id: f.name().to_owned(),
        width: f.width,
        height: f.height,
        row: f.row.clone(),
        option: f.option.clone(),
        becomes: f.becomes.clone(),
        states: f
            .states
            .iter()
            .map(|s| ShortState { id: s.id.clone(), width: s.width, height: s.height, from: s.from.clone() })
            .collect(),
    };
    let pages = book.pages.iter().map(|p| ShortPage {
        id: p.id.clone(),
        shelf: p.shelf,
        group: p.group.clone(),
        part: p.part.clone(),
        rows: rows(&p.rows),
        choice: p.choice.as_ref().map(|c| c.chosen.clone().unwrap_or_else(|| "open".into())),
        problem: p.problem.clone(),
        built: None,
        frames: book.frames.iter().filter(|f| f.page == p.id).map(frame).collect(),
    });
    Short { groups: groups.collect(), entries: entries.collect(), pages: pages.collect() }
}

fn role(role: Role) -> &'static str {
    match role {
        Role::Built => "built",
        Role::Proposal => "proposal",
        Role::Option => "option",
        Role::AsBuilt => "asBuilt",
        Role::Entry => "entry",
    }
}

fn places(placed: &Placement) -> Places {
    let mut coming: Vec<_> = placed.frames.iter().filter_map(|f| Some((f.key.clone(), f.coming.clone()?))).collect();
    coming.sort();
    Places {
        sheet: (placed.width, placed.height),
        bands: placed.bands.iter().map(|b| (b.key.clone(), b.rect.y, b.rect.height, b.count)).collect(),
        lines: placed.lines.iter().map(|l| (l.band.clone(), l.top, l.bottom)).collect(),
        titles: placed.titles.iter().map(|t| (t.key.clone(), t.rect.x, t.rect.y, t.rect.width)).collect(),
        designs: placed
            .designs
            .iter()
            .map(|d| (d.key.clone(), d.rect.x, d.rect.y, d.rect.width, d.rect.height))
            .collect(),
        frames: placed
            .frames
            .iter()
            .map(|f| (f.key.clone(), role(f.role).to_owned(), f.rect.x, f.rect.y, f.rect.width, f.rect.height))
            .collect(),
        coming,
    }
}

fn data(path: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests").join(path)
}

fn case(path: &Path) -> Case {
    let text = std::fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn by_hand() -> Vec<Case> {
    let mut paths: Vec<_> = std::fs::read_dir(data("place")).unwrap().map(|e| e.unwrap().path()).collect();
    paths.sort();
    assert!(paths.len() >= 4);
    paths.iter().map(|path| case(path)).collect()
}

/// This repository's book as it is now; a package without it has none.
fn own_book() -> Option<DesignBook> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    ide_design::read(&root).unwrap().map(|read| read.book)
}

/// No two frames touch, none but one wider than the sheet passes its edge, and what is told of a proposal is so.
fn holds(about: &str, book: &DesignBook) {
    let placed = place(book);
    assert_eq!(placed, place(book), "{about}: the same book, the same places");
    let frames = &placed.frames;
    let mut keys: Vec<_> = frames.iter().map(|f| &f.key).collect();
    keys.sort();
    keys.dedup();
    assert_eq!(keys.len(), frames.len(), "{about}: every key once");

    for (i, a) in frames.iter().enumerate() {
        assert!(a.rect.x >= 0.0 && a.rect.y >= 0.0, "{about}: {}", a.key);
        let inside = a.rect.x + a.rect.width <= placed.width;
        assert!(inside || (a.rect.width > placed.width && a.rect.x == 0.0), "{about}: {} passes the edge", a.key);
        for b in frames[i + 1..].iter().take_while(|b| b.rect.y <= a.rect.y + a.rect.height) {
            let apart = a.rect.x + a.rect.width < b.rect.x || b.rect.x + b.rect.width < a.rect.x;
            assert!(apart, "{about}: {} and {} touch", a.key, b.key);
        }
    }

    // Every state of the book stands there once as itself.
    let states: usize = book
        .pages
        .iter()
        .map(|p| {
            let own = book.frames.iter().filter(|f| f.page == p.id);
            own.map(|f| f.states.len().max(1)).sum::<usize>().max(1)
        })
        .sum();
    let originals = frames.iter().filter(|f| f.again.is_none() && !matches!(f.role, Role::AsBuilt | Role::Entry));
    assert_eq!(originals.count(), states, "{about}");

    let built = |id: &str| {
        let on = |f: &&DesignFrame| book.pages.iter().any(|p| p.id == f.page && p.shelf == DesignShelf::Built);
        book.frames.iter().filter(|f| f.id == id).any(|f| on(&f))
    };
    for frame in book.frames.iter().filter(|f| !built(&f.id) && built(&f.screen())) {
        let design = placed.designs.iter().find(|d| d.key == frame.page).unwrap();
        let stack = design.stacks.iter().find(|s| s.screen == frame.screen()).unwrap();
        let [first, next, ..] = stack.runs.as_slice() else { panic!("{about}: {} stands alone", frame.id) };
        assert_eq!((first.role, first.rect.x), (Role::Built, next.rect.x), "{about}: {}", frame.id);
        assert_eq!(first.rect.y + first.rect.height + 160.0, next.rect.y, "{about}: {}", frame.id);
        let original = frames.iter().find(|f| f.again.is_none() && f.frame.as_deref() == Some(&*frame.screen()));
        assert!(original.unwrap().coming.is_some(), "{about}: {} is told of", frame.screen());
    }
}

#[test]
fn the_books_worked_out_by_hand_stand_so() {
    for case in by_hand() {
        assert_eq!(places(&place(&whole(&case.book))), case.places, "{}", case.about);
        holds(&case.about, &whole(&case.book));
    }
}

#[test]
fn the_repositorys_own_book_stands_well() {
    let Some(book) = own_book() else { return };
    holds("the own book", &book);
}

/// Kept as it once was, so that a new design does not have to write it again.
#[test]
fn a_whole_book_stands_as_in_the_app() {
    let path = data("data/own-book.places.json");
    if std::env::var("PLACE_GOLDEN").is_ok_and(|v| v == "write") {
        let short = short(&own_book().expect("the repository has a design book"));
        let places = places(&place(&whole(&short)));
        let about = "The design book of this repository, by names and sizes.".to_owned();
        std::fs::write(&path, written(&Case { about, book: short, places })).unwrap();
    }
    let case = case(&path);
    let book = whole(&case.book);
    // Compared one by one: a difference in a whole book is not to be read.
    let now = places(&place(&book));
    for (now, then) in now.frames.iter().zip(&case.places.frames) {
        assert_eq!(now, then);
    }
    assert!(now == case.places, "the bands, lines, titles or designs differ");
    holds(&case.about, &book);
}

/// A line for each page and for each place.
fn written(case: &Case) -> String {
    fn bare(value: &mut Value) {
        if let Value::Object(fields) = value {
            fields.values_mut().for_each(bare);
            fields.retain(|_, v| !v.is_null() && v.as_array().is_none_or(|list| !list.is_empty()));
        } else if let Value::Array(list) = value {
            list.iter_mut().for_each(bare);
        }
    }
    fn lists(value: &Value) -> String {
        let fields = value.as_object().unwrap().iter().map(|(name, value)| match value.as_array() {
            Some(list) if list.first().is_some_and(|v| v.is_array() || v.is_object()) => {
                let lines: Vec<String> = list.iter().map(Value::to_string).collect();
                format!("\"{name}\": [\n{}\n]", lines.join(",\n"))
            }
            _ => format!("\"{name}\": {value}"),
        });
        fields.collect::<Vec<_>>().join(",\n")
    }
    let mut book = serde_json::to_value(&case.book).unwrap();
    bare(&mut book);
    let places = serde_json::to_value(&case.places).unwrap();
    let about = Value::from(case.about.as_str());
    format!(
        "{{\n\"about\": {about},\n\"book\": {{\n{}\n}},\n\"places\": {{\n{}\n}}\n}}\n",
        lists(&book),
        lists(&places)
    )
}

#[test]
fn a_page_above_moves_all_below_by_one_offset() {
    for case in by_hand() {
        let before = place(&whole(&case.book));
        let mut more = case.book.clone();
        more.groups.insert(0, ShortGroup { id: "above".into(), ..ShortGroup::default() });
        let states = vec![ShortState { id: "usual".into(), ..ShortState::default() }];
        // As wide as the usual one, so the sheet stays.
        let width = (before.width - 160.0) / 2.0;
        let width = if before.width > 1800.0 { width } else { 300.0 };
        let frame = ShortFrame { id: "new".into(), width, height: 700.0, states, ..ShortFrame::default() };
        let page =
            ShortPage { id: "above".into(), group: Some("above".into()), frames: vec![frame], ..ShortPage::default() };
        more.pages.insert(0, page);
        let after = place(&whole(&more));
        assert_eq!(after.width, before.width);
        // Its band: the title, the name, the frame, and the way to the next band.
        let offset = 240.0 + 150.0 + 700.0 + 400.0;
        assert_eq!(after.height, before.height + offset);
        assert_eq!(after.frames.len(), before.frames.len() + 1);
        for (was, is) in before.frames.iter().zip(&after.frames[1..]) {
            assert_eq!((&was.key, was.rect.x, was.rect.y + offset), (&is.key, is.rect.x, is.rect.y), "{}", case.about);
        }
    }
}

#[test]
fn an_option_that_was_not_chosen_keeps_its_place() {
    let case = case(&data("place/options.json"));
    let chosen = place(&whole(&case.book));
    let mut undecided = case.book.clone();
    for page in &mut undecided.pages {
        page.choice = page.choice.as_ref().map(|_| "open".into());
        page.built = None;
    }
    let undecided = place(&whole(&undecided));
    let option = |placed: &Placement, key: &str| {
        let f = placed.frames.iter().find(|f| f.key == key).unwrap();
        (f.rect, f.chosen)
    };
    for (key, is_it) in [("pick/a/usual", false), ("pick/b/usual", true), ("pick/b/paid", true)] {
        assert_eq!(option(&chosen, key).0, option(&undecided, key).0);
        assert_eq!((option(&chosen, key).1, option(&undecided, key).1), (Some(is_it), None));
    }
}

#[test]
fn a_picture_alone_stands_under_the_chosen_option_else_under_the_last_design() {
    let mut book = case(&data("place/sketch.json")).book;
    let built = |book: &Short| -> Vec<String> {
        let placed = place(&whole(book));
        placed.frames.iter().filter(|f| f.role == Role::AsBuilt).map(|f| f.key.clone()).collect()
    };
    assert_eq!(built(&book), ["closed/banner/usual#built", "plan/two/usual#built"]);
    book.pages[0].choice = Some("open".into());
    assert_eq!(built(&book), ["closed/page/usual#built", "plan/two/usual#built"]);
}

#[test]
fn a_page_alone_keeps_each_row_on_one_line() {
    let rows = alone(&[vec![(980.0, 40.0), (3000.0, 600.0)], vec![], vec![(10.0, 10.0)]]);
    let row = |y: f64, width: f64, xs: &[f64]| AloneRow { y, title_y: y - 260.0, width, xs: xs.to_vec() };
    assert_eq!(rows, [row(0.0, 4140.0, &[0.0, 1060.0]), row(1060.0, 0.0, &[]), row(1520.0, 90.0, &[0.0])]);
}

#[test]
fn an_empty_book_has_an_empty_sheet() {
    let placed = place(&DesignBook::default());
    assert_eq!((placed.width, placed.height, placed.frames.len()), (1800.0, 0.0, 0));
}
