use super::*;
use ide_factory::{DesignFrame, DesignKind, DesignPage, DesignPresence, State};

fn project(files: &[(&str, &[u8])]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, bytes) in files {
        let path = dir.path().join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }
    dir
}

fn png() -> Vec<u8> {
    let mut out = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgb8(20, 10).write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}

fn frame(id: &str, html: &str) -> DesignFrame {
    DesignFrame {
        id: id.into(),
        page: "p".into(),
        title: "Booking".into(),
        note: None,
        x: 0.0,
        y: 0.0,
        width: 375.0,
        height: 600.0,
        html: html.into(),
        holder: Some("Mira".into()),
        option: None,
        entry: None,
        revision: 1,
    }
}

fn book(frames: Vec<DesignFrame>) -> DesignBook {
    let mut book = State::new("p", "P", "web").design;
    book.pages.push(DesignPage {
        id: "p".into(),
        title: "Booking".into(),
        task: None,
        in_use: true,
        choice: None,
        built: None,
    });
    book.present.push(DesignPresence { member: "Mira".into(), page: "p".into(), frame: None, x: 0.0, y: 0.0 });
    book.frames = frames;
    book
}

#[test]
fn a_project_starts_with_what_it_has() {
    let css = b":root { /* --old: #000; */ --brand: #345; --accent: var(--brand); --space-2: 8px; --font-body: Inter, sans-serif; --z: 3 }\n.dark { --brand: #fff }";
    let dir = project(&[
        ("src/tokens.css", css),
        ("src/components/Button.tsx", b"export function Button() {}"),
        ("src/components/Button.test.tsx", b""),
        ("docs/screenshots/home.png", &png()),
        ("public/photo.png", &png()),
        ("public/logo.svg", b"<svg viewBox=\"0 0 40 20\"><script>alert(1)</script></svg>"),
        ("design/app.fig", b"x"),
        ("design/broken.png", b"no picture"),
    ]);
    let got = gather::project(dir.path(), &CancellationToken::new()).unwrap();
    let has = |kind, name: &str| got.entries.iter().find(|e| e.kind == kind && e.name == name);
    assert_eq!(has(DesignKind::Colour, "brand").unwrap().value.as_deref(), Some("#345"));
    assert_eq!(has(DesignKind::Colour, "accent").unwrap().value.as_deref(), Some("#345"));
    assert!(has(DesignKind::Spacing, "space-2").is_some() && has(DesignKind::Type, "font-body").is_some());
    assert!(got.entries.iter().all(|e| e.name != "z" && e.name != "old"));
    assert_eq!(got.entries.iter().filter(|e| e.kind == DesignKind::Component).count(), 1);
    let screens: Vec<_> = got.entries.iter().filter(|e| e.kind == DesignKind::Screen).collect();
    assert_eq!((screens.len(), screens[0].width, screens[0].height), (1, Some(20), Some(10)));
    let logo = got.entries.iter().find(|e| e.kind == DesignKind::Asset).unwrap();
    assert_eq!((logo.width, logo.height), (Some(40), Some(20)));
    assert!(!logo.html.as_ref().unwrap().contains("<script"), "shown as a picture");
    assert!(got.skipped.iter().any(|s| s.contains("app.fig")));
    assert!(got.skipped.iter().any(|s| s.contains("broken.png")));
}

#[test]
fn added_files_are_read_inside_the_project_only() {
    let outside = project(&[("secret.html", b"<p>private</p>")]);
    let dir = project(&[
        ("page.html", b"<META HTTP-EQUIV=refresh content='0;url=https://example.com'><p>Hello</p>"),
        ("tokens.json", br##"{"colour":{"brand":{"$value":"#112233","$type":"color"}}}"##),
        ("empty.css", b"p { margin: 0 }"),
    ]);
    let wanted: Vec<(String, String)> = [
        format!("../{}/secret.html", outside.path().file_name().unwrap().to_string_lossy()),
        "page.html".into(),
        "tokens.json".into(),
        "empty.css".into(),
    ]
    .into_iter()
    .enumerate()
    .map(|(i, p)| (format!("e{i}"), p))
    .collect();
    let (got, failed) = gather::added(dir.path(), &wanted);
    assert_eq!(failed.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(), ["e0", "e3"]);
    let page = got.entries.iter().find(|e| e.entry.as_deref() == Some("e1")).unwrap().html.clone().unwrap();
    assert!(page.contains("Hello") && page.contains("default-src 'none'"));
    assert!(!page.contains("HTTP-EQUIV"), "it can't go elsewhere");
    assert!(got.entries.iter().any(|e| e.name == "colour-brand" && e.value.as_deref() == Some("#112233")));
}

#[test]
fn the_book_comes_back_from_its_files() {
    let dir = project(&[]);
    assert!(read_book(dir.path()).unwrap().is_none());
    let mut first = book(vec![frame("booking", "<p>one</p>"), frame("../../escape", "<p>two</p>")]);
    assert!(write_book(dir.path(), &first).unwrap().is_empty());
    assert_eq!(std::fs::read_dir(dir.path().join(FOLDER).join("frames")).unwrap().count(), 2);
    assert!(!dir.path().join("escape.html").exists());

    let back = read_book(dir.path()).unwrap().unwrap();
    first.present.clear();
    first.frames.iter_mut().for_each(|f| f.holder = None);
    assert_eq!(back, first);
}

#[test]
fn earlier_versions_and_edits_by_hand_are_kept() {
    let dir = project(&[]);
    write_book(dir.path(), &book(vec![frame("a", "<p>one</p>"), frame("b", "<p>gone</p>")])).unwrap();
    let file = dir.path().join(FOLDER).join("frames/a.html");
    std::fs::write(&file, "<p>by hand</p>").unwrap();
    let told = write_book(dir.path(), &book(vec![frame("a", "<p>two</p>")])).unwrap();
    assert_eq!(told.len(), 1);
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "<p>two</p>");
    assert!(!dir.path().join(FOLDER).join("frames/b.html").exists());
    for text in ["<p>one</p>", "<p>by hand</p>", "<p>gone</p>"] {
        assert_eq!(version(dir.path(), &design::digest(text)).unwrap().as_deref(), Some(text));
    }
    assert_eq!(version(dir.path(), &design::digest("never")).unwrap(), None);
    assert!(version(dir.path(), "../book.json").is_err());
}

#[cfg(unix)]
#[test]
fn nothing_is_written_through_a_link() {
    let (dir, outside) = (project(&[]), project(&[]));
    std::os::unix::fs::symlink(outside.path(), dir.path().join(".openidea")).unwrap();
    assert!(write_book(dir.path(), &book(vec![frame("a", "x")])).is_err());
    assert_eq!(std::fs::read_dir(outside.path()).unwrap().count(), 0);
}
