//! The colours, type and spacing of a project's code in the example book of the plan.

mod example;

use example::project;
use ide_core::CancellationToken;
use ide_design::foundations::{fill, lines};
use ide_design::{DesignEntry, DesignFoundations, DesignFoundationsLeft, DesignKind, DesignState, FOLDER, read};
use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::path::Path;

fn write(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

fn filled(root: &Path) -> DesignFoundations {
    fill(root, root, &CancellationToken::new()).unwrap()
}

fn entries(root: &Path) -> Vec<DesignEntry> {
    read(root).unwrap().unwrap().book.entries
}

fn count(entries: &[DesignEntry], kind: DesignKind) -> usize {
    entries.iter().filter(|e| e.kind == kind).count()
}

#[test]
fn many_colours_leave_the_type_and_the_spacing_their_room() {
    let dir = project(&[]);
    let mut css = String::from(":root {\n");
    for i in 0..300 {
        writeln!(css, "  --tint-{i}: #{i:06x};").unwrap();
    }
    css.push_str("  --fs-ui: 13px;\n  --space-1: 4px;\n}\n");
    write(dir.path(), "src/styles/tokens.css", &css);
    write(dir.path(), "src/card.css", ".card { color: var(--tint-299); background: var(--tint-299); }\n");
    let done = filled(dir.path());
    assert_eq!((done.found, done.new, done.left), (122, 122, 180));
    let left = DesignFoundationsLeft { kind: DesignKind::Colour, left: 180, withheld: 0 };
    assert_eq!(read(dir.path()).unwrap().unwrap().book.foundations_left, [left]);
    let all = entries(dir.path());
    let counts = [DesignKind::Colour, DesignKind::Type, DesignKind::Spacing].map(|kind| count(&all, kind));
    assert_eq!(counts, [120, 1, 1]);
    let used = all.iter().find(|e| e.name == "tint-299").expect("what the code uses goes first");
    assert!(used.captured && used.path.as_deref() == Some("src/styles/tokens.css"));
}

#[test]
fn they_follow_the_code_and_leave_what_somebody_made() {
    let own = "[\n  { \"id\": \"brand\", \"name\": \"Brand\", \"state\": \"inUse\", \"value\": \"#abc\" },\n  \
               { \"id\": \"mine\", \"name\": \"Mine\", \"state\": \"inUse\", \"value\": \"#def\", \"uses\": [\"line\"] }\n]\n";
    let dir = project(&[("entries/colours.json", own)]);
    let tokens = "src/tokens.css";
    write(dir.path(), tokens, ":root { --brand: #111; --line: #222; --fs-ui: 13px; --gone: #333; }");
    assert_eq!((filled(dir.path()).own, entries(dir.path()).len()), (1, 5));

    write(dir.path(), tokens, ":root { --brand: #111; --fs-ui: 14px; }");
    let done = filled(dir.path());
    assert_eq!((done.found, done.new, done.changed, done.gone), (1, 0, 1, 2));
    let all = entries(dir.path());
    let of = |id: &str| all.iter().find(|e| e.id == id);
    assert_eq!(of("brand").unwrap().value.as_deref(), Some("#abc"));
    assert_eq!(of("fs-ui").unwrap().value.as_deref(), Some("14px"));
    assert_eq!(of("line").unwrap().state, DesignState::Retired, "somebody still names it");
    assert!(of("gone").is_none());

    let before = read(dir.path()).unwrap().unwrap().digests;
    filled(dir.path());
    assert_eq!(read(dir.path()).unwrap().unwrap().digests, before);
}

#[test]
fn other_files_stay_as_they_are() {
    let dir = project(&[]);
    write(dir.path(), "src/tokens.css", ":root { --brand: #111; }");
    write(dir.path(), "design/round/canvas.json", "{}");
    write(dir.path(), "design/round/tokens.css", ":root { --board: #222; }");
    let before = read(dir.path()).unwrap().unwrap().digests;
    filled(dir.path());
    let after = read(dir.path()).unwrap().unwrap().digests;
    let new: Vec<&String> = after.keys().filter(|path| before.get(*path) != after.get(*path)).collect();
    assert_eq!(new, ["book.json", "entries/colours.json"]);
    let book = read(dir.path()).unwrap().unwrap().book;
    assert!(book.foundations_read);
    assert_eq!(lines(dir.path(), &book.entries), BTreeMap::from([("brand".to_owned(), 1)]));

    // One that can't be read is somebody's to mend.
    let file = dir.path().join(FOLDER).join("entries/colours.json");
    std::fs::write(&file, "<<<<<<< ours\n").unwrap();
    assert!(fill(dir.path(), dir.path(), &CancellationToken::new()).is_err());
    assert_eq!(std::fs::read_to_string(file).unwrap(), "<<<<<<< ours\n");
}

#[test]
fn the_book_remembers_what_was_left_out() {
    let dir = project(&[]);
    // Put together here, so that this file has no such name itself.
    let css = |name: &str| format!(":root {{ --{name}: #123456; --space-1: 4px; }}");
    write(dir.path(), "src/tokens.css", &css(&format!("{}-42", "ABC")));
    let left = || read(dir.path()).unwrap().unwrap().book.foundations_left;
    assert_eq!(filled(dir.path()).withheld, 1);
    assert_eq!(left(), [DesignFoundationsLeft { kind: DesignKind::Colour, left: 0, withheld: 1 }]);
    write(dir.path(), "src/tokens.css", &css("brand"));
    filled(dir.path());
    assert_eq!(left(), []);
}
