use super::sync::{Looked, fill_from_code, load, look, save, wait};
use super::*;
use ide_core::CancellationToken;
use ide_factory::{
    CommentState, DesignBuiltBy, DesignEntry, DesignGroup, DesignKind, DesignPage, DesignState, DifferenceKind,
    Drawings, LeftWhy,
};
use std::collections::BTreeMap;
use std::path::PathBuf;

const PAGE: &str = r#"{
  "title": "Refund an Order",
  "group": "shop",
  "place": 10,
  "frames": [
    {
      "id": "bar", "title": "Bar above the board",
      "x": 0, "y": 0, "width": 980, "height": 40,
      "states": [
        { "id": "usual", "title": "Usual", "from": "work-board/bar/usual" },
        { "id": "narrow", "title": "Narrow", "width": 320 }
      ]
    }
  ]
}
"#;
const CSS: &str = ".new__refund {\n  margin-left: var(--space-4);\n}\n";
const COMMENT: &str = r#"{
  "frame": "bar",
  "state": "usual",
  "x": 0.5,
  "y": 0.5,
  "about": "open",
  "messages": [
    { "by": "Designer", "at": "2026-01-15T10:00:00Z", "text": "Wide enough?" }
  ]
}
"#;
const THREAD: &str = "next/refunds/comments/c-0a1b2c3d.json";
const JSON: &str = "next/refunds/page.json";
const USUAL: &str = "next/refunds/bar.usual.html";
const SPOT: &str = "refunds/bar/usual";
const COLOURS: &str = "entries/colours.json";

/// The bar with one button.
pub(super) fn bar(label: &str) -> String {
    format!("<div class=\"board__bar\">\n  <button class=\"Button__button\">{label}</button>\n</div>\n")
}

pub(super) fn files() -> Vec<(&'static str, String)> {
    let built = r#"{
  "title": "Work Board",
  "place": 10,
  "frames": [
    {
      "id": "bar",
      "title": "Bar above the board",
      "x": 0,
      "y": 0,
      "width": 980,
      "height": 40,
      "states": [
        { "id": "usual", "title": "Usual" },
        { "id": "paused", "title": "Paused" }
      ]
    }
  ]
}
"#;
    let book = "{\n  \"format\": 2,\n  \"groups\": [\n    { \"id\": \"shop\", \"title\": \"Shop\" }\n  ]\n}\n";
    let colours = "[\n  {\"id\": \"accent\", \"name\": \"Accent\", \"state\": \"inUse\", \"value\": \"#345\"}\n]\n";
    vec![
        ("book.json", book.into()),
        ("styles/order.txt", "tokens\nbase\nButton\nboard\n".into()),
        ("styles/tokens.css", ":root {\n  --space-4: 4px;\n}\n".into()),
        ("styles/base.css", "/* src/styles/global.css */\nbody {\n  margin: 0;\n}\n".into()),
        ("styles/Button.css", "/* src/ui/Button.module.css */\n.Button__button {\n  border: 0;\n}\n".into()),
        ("styles/board.css", "/* src/board/board.module.css */\n.board__bar {\n  display: flex;\n}\n".into()),
        (COLOURS, colours.into()),
        ("built/work-board/page.json", built.into()),
        ("built/work-board/bar.usual.html", bar("New Order")),
        ("built/work-board/bar.paused.html", bar("Go On")),
        (JSON, PAGE.into()),
        ("next/refunds/page.css", CSS.into()),
        (USUAL, bar("Refund")),
        ("next/refunds/bar.narrow.html", bar("R…")),
        ("next/refunds/from/bar.usual.html", bar("New Order")),
        (THREAD, COMMENT.into()),
    ]
}

pub(super) struct Shop {
    _dir: tempfile::TempDir,
    pub(super) paths: FactoryPaths,
    pub(super) factory: Factory,
}

impl Shop {
    /// A factory whose project has these files under the book's folder. Nothing was read yet.
    pub(super) async fn with(files: &[(&str, String)]) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let base = ide_core::canonicalize(dir.path()).unwrap();
        let paths = FactoryPaths { root: base.join("shop"), data: base.join("data") };
        std::fs::create_dir_all(&paths.root).unwrap();
        for (path, text) in files {
            put(&paths.root, path, text);
        }
        let setup = crate::factory::on_word::tests::setup();
        let factory = Factory::activate(paths.clone(), setup).await.unwrap();
        Self { _dir: dir, paths, factory }
    }

    pub(super) async fn new() -> Self {
        let shop = Self::with(&files()).await;
        shop.start().await;
        shop
    }

    pub(super) async fn start(&self) {
        start(&self.factory, &self.paths, CancellationToken::new()).await.unwrap();
    }

    pub(super) async fn sync(&self) {
        sync(&self.factory, &self.paths).await.unwrap();
    }

    pub(super) fn file(&self, path: &str) -> PathBuf {
        self.paths.root.join(FOLDER).join(path)
    }

    pub(super) fn text(&self, path: &str) -> Option<String> {
        std::fs::read_to_string(self.file(path)).ok()
    }

    pub(super) fn put(&self, path: &str, text: &str) {
        put(&self.paths.root, path, text);
    }

    /// Every file of the book.
    pub(super) fn all(&self) -> BTreeMap<String, Vec<u8>> {
        fn walk(folder: &Path, prefix: &str, into: &mut BTreeMap<String, Vec<u8>>) {
            for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
                let path = format!("{prefix}{}", entry.file_name().to_string_lossy());
                if entry.path().is_dir() {
                    walk(&entry.path(), &format!("{path}/"), into);
                } else {
                    into.insert(path, std::fs::read(entry.path()).unwrap());
                }
            }
        }
        let mut out = BTreeMap::new();
        walk(&self.file(""), "", &mut out);
        out
    }

    pub(super) async fn book(&self) -> DesignBook {
        self.factory.read(|s| s.design.clone()).await.unwrap()
    }

    pub(super) async fn page(&self, id: &str) -> Option<DesignPage> {
        self.book().await.pages.into_iter().find(|p| p.id == id)
    }

    pub(super) async fn state(&self, spot: &str) -> Option<DesignFrameState> {
        let book = self.book().await;
        state_in(&book, &spot.parse().unwrap()).ok().map(|(_, s)| s.clone())
    }

    pub(super) async fn is(&self, spot: &str) -> Option<String> {
        self.state(spot).await?.digest
    }

    pub(super) async fn history(&self) -> String {
        self.book().await.history.iter().map(|l| format!("{}\n", l.text)).collect()
    }

    pub(super) async fn act(&self, action: FactoryAction) -> IdeResult<FactoryReceipt> {
        self.factory.act(Actor::Person, request(action)).await
    }

    /// The app renames the page. Only the record knows yet.
    pub(super) async fn rename(&self, page: &str, title: &str) {
        let change = DesignPageChange { title: Some(title.into()), ..Default::default() };
        self.act(FactoryAction::DesignPageChange { page: page.into(), change }).await.unwrap();
    }

    /// The app draws a state again. Only the record knows yet.
    pub(super) async fn redraw(&self, spot: &str, html: &str) {
        let digest = self.factory.drawings().put(html).unwrap();
        let book = self.book().await;
        let spot: Spot = spot.parse().unwrap();
        let mut frame = state_in(&book, &spot).unwrap().0.clone();
        for s in frame.states.iter_mut().filter(|s| Some(&s.id) == spot.state.as_ref()) {
            (s.digest, s.bytes) = (Some(digest.clone()), html.len() as u32);
        }
        frame.states.retain(|s| s.digest.is_some());
        let page = book.pages.iter().find(|p| p.id == spot.page).unwrap().clone();
        let action = FactoryAction::DesignDraw { page: Box::new(page), frames: vec![frame] };
        self.factory.draw(Actor::Person, request(action)).await.unwrap();
    }

    pub(super) async fn draws(&self, asked: DesignDrawRequest) -> IdeResult<String> {
        drawn(&self.factory, &self.paths, asked).await.map(|r| r.made.unwrap_or_default())
    }

    pub(super) async fn shows(&self, of: DesignDrawingOf) -> DesignDrawing {
        drawing(&self.factory, &self.paths, of).await.unwrap()
    }
}

pub(super) fn put(root: &Path, path: &str, text: &str) {
    let path = root.join(FOLDER).join(path);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

/// A drawing over the limit.
fn huge() -> String {
    format!("<div>\n  <p>{}</p>\n</div>\n", "Order ORD-123. ".repeat(MOST_DRAWING / 12))
}

// ---------------------------------------------------------------------------------------------
// One side changed

#[tokio::test]
async fn nothing_happens_when_nothing_changed() {
    let shop = Shop::new().await;
    // Written by hand, and not in the app's own form: that alone is no reason to write.
    let first = shop.all();
    for (path, text) in files().into_iter().filter(|(path, _)| *path != "book.json") {
        assert_eq!(first.get(path), Some(&text.into_bytes()), "{path}");
    }
    let before = (shop.factory.read(|s| s.revision).await.unwrap(), shop.book().await);
    shop.sync().await;
    assert_eq!((shop.factory.read(|s| s.revision).await.unwrap(), shop.book().await), before);
    assert_eq!(shop.all(), first);
}

#[tokio::test]
async fn a_pull_is_seen() {
    let shop = Shop::new().await;
    let before = shop.is(SPOT).await.unwrap();
    shop.put(USUAL, &bar("Refund…"));
    shop.put(JSON, &PAGE.replace("Refund an Order", "Refund an order"));
    let export = PAGE.replace("Refund an Order", "Export").replace(", \"from\": \"work-board/bar/usual\"", "");
    shop.put("next/exports/page.json", &export);
    shop.put("next/exports/bar.usual.html", &bar("Export"));
    shop.put("next/exports/bar.narrow.html", &bar("E"));
    shop.put("built/work-board/bar.usual.html", &bar("New"));
    let there = shop.all();
    shop.sync().await;

    assert_eq!(shop.is(SPOT).await, Some(digest(bar("Refund…"))));
    assert_eq!(shop.page("refunds").await.unwrap().title, "Refund an order");
    assert_eq!(shop.is("exports/bar/usual").await, Some(digest(bar("Export"))));
    assert_eq!(shop.is("work-board/bar/usual").await, Some(digest(bar("New"))));
    assert!(shop.state(SPOT).await.unwrap().moved_on, "the screen it was copied from is another one now");
    assert_eq!(shop.all(), there, "reading writes nothing");
    assert!(shop.history().await.contains("changed on disk"));
    let earlier = versions(&shop.factory, SPOT).await.unwrap();
    assert_eq!(earlier.iter().map(|v| v.digest.clone()).collect::<Vec<_>>(), std::slice::from_ref(&before));
    assert_eq!(shop.factory.drawings().get(&before), Some(bar("Refund")));

    std::fs::remove_dir_all(shop.file("next/exports")).unwrap();
    shop.sync().await;
    assert!(shop.page("exports").await.is_none());
    assert!(!shop.file("next/exports").exists());
}

#[tokio::test]
async fn a_change_in_the_app_writes_only_its_own_file() {
    let shop = Shop::new().await;
    let mut wanted = shop.all();
    shop.redraw(SPOT, &bar("Refund all")).await;
    assert_eq!(shop.text(USUAL), Some(bar("Refund")), "the record is first");
    shop.sync().await;
    wanted.insert(USUAL.into(), bar("Refund all").into_bytes());
    // The Designer's question has an answer now.
    wanted.insert(THREAD.into(), COMMENT.replace("open", "changed").into_bytes());
    assert_eq!(shop.all(), wanted);

    shop.rename("refunds", "Pay Back an Order").await;
    shop.sync().await;
    let now = shop.all();
    let changed: Vec<&String> = now.keys().filter(|path| now.get(*path) != wanted.get(*path)).collect();
    assert_eq!((changed, now.len()), (vec![&JSON.to_owned()], wanted.len()));
    assert!(shop.text(JSON).unwrap().contains("Pay Back an Order"));
}

#[tokio::test]
async fn changes_of_different_files_meet_without_a_conflict() {
    let shop = Shop::new().await;
    shop.redraw(SPOT, &bar("Mine")).await;
    shop.put("next/refunds/bar.narrow.html", &bar("Theirs"));
    shop.sync().await;
    assert_eq!(shop.text(USUAL), Some(bar("Mine")));
    assert_eq!(shop.is("refunds/bar/narrow").await, Some(digest(bar("Theirs"))));
    assert_eq!(shop.page("refunds").await.unwrap().title, "Refund an Order");
    let states = shop.book().await.frames.iter().find(|f| f.id == "refunds/bar").unwrap().states.len();
    assert_eq!((states, shop.page("refunds-mine").await), (2, None));
}

#[tokio::test]
async fn a_removed_page_takes_only_what_the_app_knows() {
    let shop = Shop::new().await;
    shop.put("next/refunds/notes.txt", "mine\n");
    shop.act(FactoryAction::DesignPageRemove { page: "refunds".into() }).await.unwrap();
    shop.sync().await;
    let left: Vec<String> = shop.all().into_keys().filter(|path| path.starts_with("next/")).collect();
    assert_eq!(left, ["next/refunds/notes.txt"]);
    assert!(shop.all().keys().any(|path| path.starts_with("built/")));

    // Somebody drew on it meanwhile.
    let shop = Shop::new().await;
    shop.act(FactoryAction::DesignPageRemove { page: "refunds".into() }).await.unwrap();
    shop.put(USUAL, &bar("Better"));
    shop.sync().await;
    assert_eq!((shop.text(USUAL), shop.is(SPOT).await), (Some(bar("Better")), Some(digest(bar("Better")))));
    assert!(shop.history().await.contains("was removed here and changed on disk"));
}

#[tokio::test]
async fn a_page_that_went_on_disk_and_changed_here_is_kept_whole() {
    let shop = Shop::new().await;
    shop.redraw(SPOT, &bar("Mine")).await;
    std::fs::remove_dir_all(shop.file("next/refunds")).unwrap();
    shop.sync().await;
    assert_eq!(shop.text(USUAL), Some(bar("Mine")));
    assert_eq!(shop.text("next/refunds/page.css").as_deref(), Some(CSS));
    assert_eq!(shop.text("next/refunds/from/bar.usual.html"), Some(bar("New Order")));
    assert!(shop.file(JSON).exists());
}

// ---------------------------------------------------------------------------------------------
// Both changed

#[tokio::test]
async fn the_same_change_on_both_sides_is_noted_once() {
    let shop = Shop::new().await;
    shop.redraw(SPOT, &bar("Same")).await;
    shop.put(USUAL, &bar("Same"));
    let mut there = shop.all();
    shop.sync().await;
    there.insert(THREAD.into(), COMMENT.replace("open", "changed").into_bytes());
    assert_eq!(shop.all(), there);
    let known = load(&shop.paths.data);
    let is = digest(bar("Same"));
    assert_eq!((known.disk(USUAL), known.mine(USUAL)), (Some(is.as_str()), Some(is.as_str())));
    // The next change is an ordinary one, not a conflict.
    shop.put(USUAL, &bar("Next"));
    shop.sync().await;
    assert_eq!(shop.is(SPOT).await, Some(digest(bar("Next"))));
    assert!(shop.state("refunds/bar/usual-mine").await.is_none());
}

#[tokio::test]
async fn a_drawing_both_changed_becomes_two_states() {
    let shop = Shop::new().await;
    shop.redraw(SPOT, &bar("Mine")).await;
    shop.put(USUAL, &bar("Theirs"));
    shop.sync().await;
    assert_eq!((shop.text(USUAL), shop.is(SPOT).await), (Some(bar("Theirs")), Some(digest(bar("Theirs")))));
    let mine = shop.state("refunds/bar/usual-mine").await.unwrap();
    assert_eq!((mine.title.as_str(), mine.digest), ("Usual (from the app)", Some(digest(bar("Mine")))));
    assert_eq!(shop.text("next/refunds/bar.usual-mine.html"), Some(bar("Mine")));
    assert_eq!(shop.text("next/refunds/from/bar.usual-mine.html"), Some(bar("New Order")));
    let book = shop.book().await;
    let ids: Vec<&str> =
        book.frames.iter().find(|f| f.id == "refunds/bar").unwrap().states.iter().map(|s| s.id.as_str()).collect();
    assert_eq!(ids, ["usual", "usual-mine", "narrow"], "right after it");
    assert!(shop.history().await.contains("was changed here and on disk. Both are kept."));

    let there = shop.all();
    shop.sync().await;
    assert_eq!((shop.all(), shop.book().await), (there, book), "once");
}

#[tokio::test]
async fn a_page_both_changed_becomes_two_pages() {
    let shop = Shop::new().await;
    shop.rename("refunds", "Mine").await;
    let theirs = PAGE.replace("Refund an Order", "Theirs");
    shop.put(JSON, &theirs);
    shop.sync().await;
    assert_eq!(shop.text(JSON), Some(theirs));
    assert_eq!(shop.page("refunds").await.unwrap().title, "Theirs");
    let mine = shop.page("refunds-mine").await.unwrap();
    assert_eq!((mine.title.as_str(), mine.copy_of.as_deref()), ("Mine (from the app)", Some("refunds")));
    for (copy, of) in [
        ("next/refunds-mine/bar.usual.html", bar("Refund")),
        ("next/refunds-mine/bar.narrow.html", bar("R…")),
        ("next/refunds-mine/from/bar.usual.html", bar("New Order")),
        ("next/refunds-mine/page.css", CSS.to_owned()),
    ] {
        assert_eq!(shop.text(copy), Some(of), "{copy}");
    }
    assert!(shop.text("next/refunds-mine/page.json").unwrap().contains("\"copyOf\": \"refunds\""));
    assert_eq!(shop.text(USUAL), Some(bar("Refund")));
}

#[tokio::test]
async fn styles_both_changed_go_with_a_copy_of_the_page() {
    let shop = Shop::new().await;
    let (mine, theirs) = (CSS.replace("--space-4", "--space-8"), CSS.replace("left", "right"));
    wait(&shop.factory, &shop.paths, vec![("next/refunds/page.css".into(), mine.clone())]).await.unwrap();
    shop.put("next/refunds/page.css", &theirs);
    shop.sync().await;
    assert_eq!(shop.text("next/refunds/page.css"), Some(theirs));
    assert_eq!(shop.text("next/refunds-mine/page.css"), Some(mine));
    assert_eq!(shop.page("refunds-mine").await.unwrap().copy_of.as_deref(), Some("refunds"));
}

#[tokio::test]
async fn a_thread_both_answered_has_every_message_once() {
    let shop = Shop::new().await;
    let answer = FactoryAction::DesignReply { comment: "c-0a1b2c3d".into(), text: "Yes".into() };
    shop.act(answer).await.unwrap();
    let more = "text\": \"Wide enough?\" },\n    \
                { \"by\": \"Tester\", \"at\": \"2026-01-15T10:05:00Z\", \"text\": \"I think so\" }";
    let theirs = COMMENT.replace("text\": \"Wide enough?\" }", more).replace("open", "resolved");
    shop.put(THREAD, &theirs);
    shop.sync().await;
    let book = shop.book().await;
    assert_eq!(book.comments.len(), 1);
    let said: Vec<&str> = book.comments[0].messages.iter().map(|m| m.text.as_str()).collect();
    assert_eq!(said, ["Wide enough?", "I think so", "Yes"]);
    assert_eq!(book.comments[0].state, CommentState::Resolved, "what it is about is the disk's");
    let written = shop.text(THREAD).unwrap();
    assert!(written.contains("I think so") && written.contains("Yes"), "{written}");
}

#[tokio::test]
async fn entries_meet_one_by_one() {
    let shop = Shop::new().await;
    let entry = |id: &str, value: &str| DesignEntry {
        id: id.into(),
        kind: DesignKind::Colour,
        name: id.into(),
        state: DesignState::InUse,
        value: Some(value.into()),
        frame: None,
        uses: Vec::new(),
        width: None,
        path: None,
        captured: false,
        versions: Vec::new(),
    };
    let mine = |c: &mut ide_factory::Change<'_>| {
        c.state.design.entries[0].value = Some("#111".into());
        c.state.design.entries.push(entry("ink", "#222"));
        Ok(())
    };
    shop.factory.record(mine).await.unwrap();
    let theirs = "[\n  {\"id\": \"accent\", \"name\": \"Accent\", \"state\": \"inUse\", \"value\": \"#999\"},\n  \
                  {\"id\": \"paper\", \"name\": \"Paper\", \"state\": \"inUse\", \"value\": \"#fff\"}\n]\n";
    shop.put(COLOURS, theirs);
    shop.sync().await;
    let book = shop.book().await;
    let of = |id: &str| book.entries.iter().find(|e| e.id == id).unwrap_or_else(|| panic!("{id}")).clone();
    assert_eq!(of("accent").value.as_deref(), Some("#999"));
    assert_eq!((of("accent-mine").value.as_deref(), of("accent-mine").state), (Some("#111"), DesignState::Proposed));
    assert_eq!((of("ink").value.as_deref(), of("paper").value.as_deref()), (Some("#222"), Some("#fff")));
    let written = shop.text(COLOURS).unwrap();
    assert!(["#999", "#111", "#222", "#fff"].iter().all(|value| written.contains(value)), "{written}");
}

#[tokio::test]
async fn groups_of_both_are_kept_the_disks_first() {
    let shop = Shop::new().await;
    let mine = |c: &mut ide_factory::Change<'_>| {
        c.state.design.groups.insert(0, DesignGroup { id: "mine".into(), title: "Mine".into(), ..Default::default() });
        Ok(())
    };
    shop.factory.record(mine).await.unwrap();
    let theirs = "{ \"id\": \"theirs\", \"title\": \"Theirs\" },\n    { \"id\": \"shop\"";
    shop.put("book.json", &shop.text("book.json").unwrap().replace("{ \"id\": \"shop\"", theirs));
    shop.sync().await;
    let ids: Vec<String> = shop.book().await.groups.into_iter().map(|g| g.id).collect();
    assert_eq!(ids, ["theirs", "shop", "mine"]);
    assert!(shop.text("book.json").unwrap().contains("Mine"));
}

#[tokio::test]
async fn the_built_side_is_always_the_disks() {
    let shop = Shop::new().await;
    let wrong = |c: &mut ide_factory::Change<'_>| {
        c.state.design.pages.iter_mut().find(|p| p.id == "work-board").unwrap().title = "Mine".into();
        for f in c.state.design.frames.iter_mut().filter(|f| f.page == "work-board") {
            f.states[0].digest = Some(digest("mine"));
        }
        Ok(())
    };
    shop.factory.record(wrong).await.unwrap();
    shop.put("built/work-board/bar.usual.html", &bar("Captured"));
    let there = shop.all();
    shop.sync().await;
    assert_eq!(shop.all(), there);
    assert_eq!(shop.page("work-board").await.unwrap().title, "Work Board");
    assert_eq!(shop.is("work-board/bar/usual").await, Some(digest(bar("Captured"))));
}

// ---------------------------------------------------------------------------------------------
// Git at work, files that can't be read

#[tokio::test]
async fn nothing_is_read_or_written_in_the_middle_of_a_merge() {
    for (name, is_folder) in [
        ("MERGE_HEAD", false),
        ("CHERRY_PICK_HEAD", false),
        ("REVERT_HEAD", false),
        ("index.lock", false),
        ("rebase-merge", true),
        ("rebase-apply", true),
    ] {
        let shop = Shop::new().await;
        let git = shop.paths.root.join(".git");
        std::fs::create_dir_all(&git).unwrap();
        if is_folder {
            std::fs::create_dir(git.join(name)).unwrap();
        } else {
            std::fs::write(git.join(name), "x").unwrap();
        }
        shop.rename("refunds", "Mine").await;
        shop.put("next/refunds/bar.narrow.html", "<<<<<<< HEAD\n<div></div>\n");
        let (there, before) = (shop.all(), shop.book().await);
        let desk = desk(&shop.paths);
        let looked = look(&shop.factory, &shop.paths, &mut *desk.work.lock().await, None).await.unwrap();
        assert_eq!(looked, Looked::Busy, "{name}");
        assert_eq!((shop.all(), shop.book().await), (there, before), "{name}");

        // Finished: what waited is written, and what came is read.
        if is_folder {
            std::fs::remove_dir(git.join(name)).unwrap();
        } else {
            std::fs::remove_file(git.join(name)).unwrap();
        }
        shop.put("next/refunds/bar.narrow.html", &bar("Merged"));
        shop.sync().await;
        assert!(shop.text(JSON).unwrap().contains("Mine"), "{name}");
        assert_eq!(shop.is("refunds/bar/narrow").await, Some(digest(bar("Merged"))), "{name}");
    }
}

#[tokio::test]
async fn a_page_with_gits_marks_is_never_written_over() {
    let marks = "{\n<<<<<<< HEAD\n  \"title\": \"A\"\n=======\n  \"title\": \"B\"\n>>>>>>> other\n}\n";
    // `true`: the app has a change of its own that is not written yet.
    for changed in [false, true] {
        let shop = Shop::new().await;
        if changed {
            shop.rename("refunds", "Mine").await;
        }
        shop.put(JSON, marks);
        shop.sync().await;
        let page = shop.page("refunds").await.expect("it keeps its place");
        assert!(page.problem.is_some());
        let to = DesignPageChange { title: Some("Other".into()), ..Default::default() };
        let refused = FactoryAction::DesignPageChange { page: "refunds".into(), change: to };
        assert!(shop.act(refused).await.is_err());
        let copy = shop.page("refunds-mine").await;
        assert_eq!(copy.map(|p| p.title), changed.then(|| "Mine (from the app)".to_owned()));

        // Another page is written as ever.
        shop.draws(DesignDrawRequest::Copy {
            from: "work-board/bar".into(),
            all_states: true,
            page: None,
            title: Some("Late".into()),
        })
        .await
        .unwrap();
        assert!(shop.file("next/late/bar.paused.html").exists());
        assert_eq!(shop.text(JSON).as_deref(), Some(marks));
        assert_eq!(shop.text(USUAL), Some(bar("Refund")));

        shop.put(JSON, PAGE);
        shop.sync().await;
        let page = shop.page("refunds").await.unwrap();
        assert_eq!((page.title.as_str(), page.problem), ("Refund an Order", None));
        assert_eq!(shop.is(SPOT).await, Some(digest(bar("Refund"))));
    }
}

#[tokio::test]
async fn a_book_that_cannot_be_read_stays_as_it_is_in_both_places() {
    let good = files()[0].1.clone();
    for bad in ["{\n<<<<<<< HEAD\n", "{ \"format\": 3 }\n", "{ \"format\": 0 }\n"] {
        let shop = Shop::new().await;
        shop.put("book.json", bad);
        shop.redraw(SPOT, &bar("Mine")).await;
        let there = shop.all();
        shop.sync().await;
        assert_eq!(shop.all(), there, "{bad}");
        let book = shop.book().await;
        assert_eq!((book.pages.len(), book.trouble.len()), (2, 1), "{bad}");
        let copy = DesignDrawRequest::State { spot: SPOT.into(), title: "Empty".into() };
        assert!(shop.draws(copy).await.unwrap_err().message.contains("can't be read"), "{bad}");
        assert_eq!(shop.all(), there, "{bad}");

        shop.put("book.json", &good);
        shop.sync().await;
        assert_eq!(shop.text(USUAL), Some(bar("Mine")), "{bad}");
        assert!(shop.book().await.trouble.is_empty(), "{bad}");
    }
}

#[tokio::test]
async fn entries_and_threads_that_cannot_be_read_stay() {
    let shop = Shop::new().await;
    shop.put(COLOURS, "[");
    shop.put(THREAD, "{");
    let mine = |c: &mut ide_factory::Change<'_>| {
        c.state.design.entries[0].value = Some("#111".into());
        c.state.design.comments[0].messages[0].text = "Mine".into();
        Ok(())
    };
    shop.factory.record(mine).await.unwrap();
    shop.sync().await;
    assert_eq!((shop.text(COLOURS).as_deref(), shop.text(THREAD).as_deref()), (Some("["), Some("{")));
    let book = shop.book().await;
    assert_eq!(book.trouble.len(), 2);
    assert_eq!(book.entries[0].value.as_deref(), Some("#111"), "what is known here is not forgotten");
    assert!(book.comments.iter().any(|c| c.messages[0].text == "Mine"));
}

#[tokio::test]
async fn one_missing_and_one_too_large_drawing_do_not_refuse_the_book() {
    let mut all = files();
    all.retain(|(path, _)| *path != "next/refunds/bar.narrow.html");
    all.iter_mut().find(|(path, _)| *path == USUAL).unwrap().1 = huge();
    let shop = Shop::with(&all).await;
    shop.start().await;
    assert_eq!(shop.book().await.pages.len(), 2);
    for spot in [SPOT, "refunds/bar/narrow"] {
        let state = shop.state(spot).await.unwrap();
        assert!(state.digest.is_none() && state.problem.is_some(), "{spot}: {state:?}");
        let shown = shop.shows(DesignDrawingOf::State { spot: spot.into() }).await;
        assert_eq!((shown.document, shown.problem), (None, state.problem), "{spot}");
    }
    assert!(shop.shows(DesignDrawingOf::State { spot: "work-board/bar".into() }).await.document.is_some());
    // The page is still changed and written, and nobody touches the large one.
    shop.rename("refunds", "Mine").await;
    shop.sync().await;
    assert!(shop.text(JSON).unwrap().contains("Mine"));
    assert_eq!(shop.text(USUAL), Some(huge()));
    assert!(!shop.file("next/refunds/bar.narrow.html").exists());

    shop.put(USUAL, &bar("Cut"));
    shop.sync().await;
    let state = shop.state(SPOT).await.unwrap();
    assert_eq!((state.digest, state.problem), (Some(digest(bar("Cut"))), None));
}

#[tokio::test]
async fn a_folder_that_went_takes_nothing_with_it() {
    let shop = Shop::new().await;
    std::fs::remove_dir_all(shop.file("")).unwrap();
    shop.sync().await;
    assert!(!shop.file("").exists(), "another branch may have no book");
    assert_eq!(shop.book().await.pages.len(), 2);

    shop.redraw(SPOT, &bar("Mine")).await;
    shop.sync().await;
    assert_eq!(shop.text(USUAL), Some(bar("Mine")));
    assert_eq!(shop.text("next/refunds/page.css").as_deref(), Some(CSS));
    assert_eq!(shop.text("next/refunds/from/bar.usual.html"), Some(bar("New Order")));
    assert!(shop.file(THREAD).exists() && shop.file(COLOURS).exists() && shop.file("book.json").exists());
}

// ---------------------------------------------------------------------------------------------
// The first meeting

#[tokio::test]
async fn a_new_record_reads_the_files_and_deletes_none() {
    let shop = Shop::new().await;
    // Start Over keeps no record; what an earlier one agreed to says nothing about this one.
    let mut known = load(&shop.paths.data);
    known.word = "anotherx".into();
    save(&shop.paths.data, &known).unwrap();
    let empty = |c: &mut ide_factory::Change<'_>| {
        c.state.design = DesignBook::default();
        Ok(())
    };
    shop.factory.record(empty).await.unwrap();
    let there = shop.all();
    shop.sync().await;
    assert_eq!(shop.all(), there);
    assert_eq!(shop.is(SPOT).await, Some(digest(bar("Refund"))));
}

/// What a record had before there were files of the new form.
async fn from_before(shop: &Shop, html: &str) {
    let digest = shop.factory.drawings().put(html).unwrap();
    let state = DesignFrameState {
        id: "usual".into(),
        title: "Usual".into(),
        digest: Some(digest),
        bytes: html.len() as u32,
        ..Default::default()
    };
    let frame = DesignFrame {
        id: "refunds/bar".into(),
        page: "refunds".into(),
        title: "Bar".into(),
        width: 980.0,
        height: 40.0,
        states: vec![state],
        ..Default::default()
    };
    let page = DesignPage { id: "refunds".into(), title: "Refunds".into(), place: 10.0, ..Default::default() };
    let add = |c: &mut ide_factory::Change<'_>| {
        c.state.design.pages.push(page);
        c.state.design.frames.push(frame);
        Ok(())
    };
    shop.factory.record(add).await.unwrap();
}

#[tokio::test]
async fn a_record_from_the_version_before_is_written_or_joined() {
    let shop = Shop::with(&[]).await;
    from_before(&shop, &bar("Old")).await;
    shop.start().await;
    assert_eq!(shop.text(USUAL), Some(bar("Old")));
    assert!(shop.text("book.json").unwrap().contains("\"format\": 2"));

    // The files came by a pull: they lead, and nothing of the record is lost.
    let shop = Shop::with(&files()).await;
    from_before(&shop, &bar("Old")).await;
    shop.start().await;
    assert_eq!((shop.text(USUAL), shop.is(SPOT).await), (Some(bar("Refund")), Some(digest(bar("Refund")))));
    let book = shop.book().await;
    let mine = book.pages.iter().find(|p| p.title.ends_with("(from this computer)")).expect("kept beside it");
    assert_eq!(shop.text(&format!("next/{}/bar.usual.html", mine.id)), Some(bar("Old")));
    let there = shop.all();
    shop.sync().await;
    assert_eq!((shop.all(), shop.book().await), (there, book), "once");
}

#[tokio::test]
async fn a_book_of_format_1_is_brought_over_and_loses_nothing() {
    let document = |text: &str| format!("<!doctype html><html><body><p>{text}</p></body></html>");
    let frame = |id: &str| serde_json::json!({ "id": id, "page": "booking", "title": id, "x": 0, "y": 0, "width": 375, "height": 600 });
    let book = serde_json::json!({ "format": 1, "book": {
        "pages": [{ "id": "booking", "title": "Booking" }], "frames": [frame("small"), frame("large")]
    }});
    let large = document(&"Order ORD-123. ".repeat(MOST_DRAWING / 12));
    let earlier = document("earlier");
    let shop = Shop::with(&[
        ("book.json", book.to_string()),
        ("frames/small.html", document("small")),
        ("frames/large.html", large.clone()),
        (&format!("versions/{}.html", digest(&earlier)), earlier.clone()),
    ])
    .await;
    shop.start().await;

    let book = shop.book().await;
    assert_eq!((book.pages.len(), book.frames.len()), (1, 2), "{:?}", book.trouble);
    assert!(shop.text("book.json").unwrap().contains("\"format\": 2"));
    assert!(!shop.file("versions").exists() && !shop.file("frames").exists());
    assert_eq!(shop.factory.drawings().get(&digest(&earlier)), Some(earlier));
    let of = |title: &str| book.frames.iter().find(|f| f.title == title).unwrap();
    assert!(of("small").states[0].digest.is_some());

    // The large one is not shown, says why, and can be had again.
    let spot = format!("{}/{}", of("large").id, of("large").states[0].id);
    let problem = of("large").states[0].problem.clone().unwrap();
    assert!(problem.contains(" KB") && problem.contains("Cut it or draw it again"), "{problem}");
    let name = format!("next/booking/{}.{}.html", of("large").name(), of("large").states[0].id);
    let whole = shop.text(&name).unwrap();
    assert_eq!(whole.matches("Order ORD-123.").count(), large.matches("Order ORD-123.").count());
    assert_eq!(shop.factory.drawings().get(&digest(&large)), Some(large));
    shop.sync().await;
    assert_eq!(shop.state(&spot).await.unwrap().problem, Some(problem), "it goes on saying so");
    assert_eq!(shop.text(&name), Some(whole), "and stays a file of the book");
    let found = ide_design::check(&shop.paths.root, &[]).unwrap();
    assert!(found.iter().any(|f| f.bad && format!("{f:?}").contains(" KB")), "{found:?}");
}

// ---------------------------------------------------------------------------------------------
// Showing and drawing

#[tokio::test]
async fn the_right_stamp_sends_no_book() {
    let shop = Shop::new().await;
    let ask = async |known: Option<&str>| read(&shop.factory, &shop.paths, known).await.unwrap();
    let first = ask(None).await;
    assert_eq!(first.book.as_ref().unwrap().pages.len(), 2);
    assert_eq!(ask(Some(&first.stamp)).await, DesignRead { stamp: first.stamp.clone(), book: None });
    assert!(ask(Some("other")).await.book.is_some());

    let shown = |read: &DesignRead, spot: &str| {
        let book = read.book.clone().unwrap();
        state_in(&book, &spot.parse().unwrap()).unwrap().1.digest.clone()
    };
    // Its own styles change how a page looks, and no other one.
    shop.put("next/refunds/page.css", &CSS.replace("left", "right"));
    shop.sync().await;
    assert_eq!(shop.text("next/refunds/page.css"), Some(CSS.replace("left", "right")), "nothing is written over it");
    let second = ask(Some(&first.stamp)).await;
    assert_ne!(shown(&first, SPOT), shown(&second, SPOT));
    assert_eq!(shown(&first, "work-board/bar"), shown(&second, "work-board/bar"));
    shop.put("styles/board.css", "/* src/board/board.module.css */\n.board__bar {\n  display: block;\n}\n");
    shop.sync().await;
    let third = ask(Some(&second.stamp)).await;
    assert_ne!(shown(&second, "work-board/bar"), shown(&third, "work-board/bar"));
}

/// A kept picture is known by the digest: with the times in it a checkout threw every picture away.
#[tokio::test]
async fn shared_files_written_again_as_they_were_change_no_drawing() {
    let shop = Shop::new().await;
    let css = "/* src/board/board.module.css */\n.board__bar {\n  display: block;\n}\n";
    shop.put("styles/board.css", css);
    shop.sync().await;
    let first = read(&shop.factory, &shop.paths, None).await.unwrap();
    let file = std::fs::File::options().write(true).open(shop.file("styles/board.css")).unwrap();
    file.set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(3600)).unwrap();
    shop.sync().await;
    assert_eq!(read(&shop.factory, &shop.paths, Some(&first.stamp)).await.unwrap().book, None);
    // The same length, so that only what it holds tells.
    shop.put("styles/board.css", &css.replace("block", "table"));
    shop.sync().await;
    assert!(read(&shop.factory, &shop.paths, Some(&first.stamp)).await.unwrap().book.is_some());
}

#[tokio::test]
async fn without_a_factory_the_book_is_read_from_its_files_and_nothing_is_written() {
    let dir = tempfile::tempdir().unwrap();
    let base = ide_core::canonicalize(dir.path()).unwrap();
    let paths = FactoryPaths { root: base.join("shop"), data: base.join("data") };
    std::fs::create_dir_all(&paths.root).unwrap();
    let source = async || Source::files(&paths).await.unwrap();
    assert!(source().await.is_none(), "a project without a book");
    for (path, text) in &files() {
        put(&paths.root, path, text);
    }

    let ask = async |known: Option<&str>| read(source().await.unwrap(), &paths, known).await.unwrap();
    let first = ask(None).await;
    let book = first.book.clone().unwrap();
    assert_eq!((book.pages.len(), book.entries.len(), book.comments.len()), (2, 1, 1));
    assert_eq!(ask(Some(&first.stamp)).await, DesignRead { stamp: first.stamp.clone(), book: None });
    let shows = async || {
        let of = DesignDrawingOf::State { spot: SPOT.into() };
        drawing(source().await.unwrap(), &paths, of).await.unwrap().document.unwrap()
    };
    let now = shows().await;
    assert!(now.contains("Refund") && now.contains("display: flex"), "{now}");
    assert!(versions(source().await.unwrap(), SPOT).await.unwrap().is_empty());
    let found = difference(source().await.unwrap(), &paths, SPOT).await.unwrap();
    assert_eq!(found.from.as_deref(), Some("work-board/bar/usual"));

    // The files are followed, since no record says when they change.
    put(&paths.root, USUAL, &bar("Refund All of It"));
    assert_ne!(ask(None).await.stamp, first.stamp);
    assert!(shows().await.contains("Refund All of It"));
    assert!(!paths.data.exists(), "looking keeps nothing");
}

#[tokio::test]
async fn a_drawing_is_a_whole_document_and_only_named_ones_are_given_out() {
    let shop = Shop::new().await;
    shop.put(USUAL, &bar("Refund").replace("Button__button", "Button__button new__refund"));
    shop.sync().await;
    let state = || DesignDrawingOf::State { spot: SPOT.into() };
    let now = shop.shows(state()).await.document.unwrap();
    for part in ["<!doctype html>", "Refund", "new__refund", "display: flex"] {
        assert!(now.contains(part), "{part}: {now}");
    }
    assert_eq!(shop.shows(state()).await.document, Some(now));
    let from = shop.shows(DesignDrawingOf::From { spot: SPOT.into() }).await.document.unwrap();
    assert!(from.contains("New Order") && !from.contains("new__refund"));

    let before = shop.is(SPOT).await.unwrap();
    let earlier = |digest: &str| DesignDrawingOf::Version { spot: SPOT.into(), digest: digest.into() };
    assert!(shop.shows(earlier(&before)).await.document.is_none(), "it is no earlier one yet");
    shop.redraw(SPOT, &bar("Mine")).await;
    // Not written yet, and shown all the same.
    assert!(shop.shows(state()).await.document.unwrap().contains("Mine"));
    assert!(shop.shows(earlier(&before)).await.document.unwrap().contains("Refund"));

    let private = shop.factory.drawings().put("<div>Nobody names it</div>\n").unwrap();
    for of in [
        earlier(&private),
        DesignDrawingOf::Document { digest: private.clone() },
        DesignDrawingOf::Entry { digest: private.clone() },
        DesignDrawingOf::State { spot: "refunds/gone".into() },
        DesignDrawingOf::State { spot: "../../a".into() },
    ] {
        let shown = drawing(&shop.factory, &shop.paths, of).await;
        assert!(shown.is_err() || shown.is_ok_and(|d| d.document.is_none() && d.problem.is_some()));
    }
}

#[tokio::test]
async fn the_window_draws_without_markup() {
    let shop = Shop::new().await;
    let copy = |all_states, page: Option<&str>, title: &str| DesignDrawRequest::Copy {
        from: "work-board/bar/usual".into(),
        all_states,
        page: page.map(Into::into),
        title: Some(title.into()),
    };
    assert_eq!(shop.draws(copy(true, None, "Late Orders")).await.unwrap(), "late-orders/bar");
    assert_eq!(shop.text("next/late-orders/bar.paused.html"), Some(bar("Go On")));
    assert_eq!(shop.text("next/late-orders/from/bar.usual.html"), Some(bar("New Order")));

    // A screen the page has already comes beside its drawing, and replaces nothing.
    assert_eq!(shop.draws(copy(false, Some("refunds"), "Usual")).await.unwrap(), "refunds/bar");
    let again = shop.state("refunds/bar/usual-2").await.unwrap();
    assert_eq!((again.title.as_str(), again.from.as_deref()), ("Usual (as built now)", Some("work-board/bar/usual")));
    assert_eq!(shop.text("next/refunds/bar.usual-2.html"), Some(bar("New Order")));
    assert_eq!(shop.text(USUAL), Some(bar("Refund")));

    shop.draws(DesignDrawRequest::State { spot: SPOT.into(), title: "Empty".into() }).await.unwrap();
    assert_eq!(shop.text("next/refunds/bar.empty.html"), Some(bar("Refund")));

    let first = shop.is(SPOT).await.unwrap();
    shop.redraw(SPOT, &bar("Worse")).await;
    shop.sync().await;
    let restore = |digest: &str| DesignDrawRequest::Restore { spot: SPOT.into(), digest: digest.into() };
    assert!(shop.draws(restore(&digest("never"))).await.is_err());
    shop.draws(restore(&first)).await.unwrap();
    assert_eq!(shop.text(USUAL), Some(bar("Refund")));
    assert!(versions(&shop.factory, SPOT).await.unwrap().iter().any(|v| v.digest == digest(bar("Worse"))));

    // Built is the capture's, and a client can't say what was drawn.
    let there = shop.all();
    let built = DesignDrawRequest::State { spot: "work-board/bar/usual".into(), title: "Mine".into() };
    assert!(shop.draws(built).await.is_err());
    let book = shop.book().await;
    let (page, frame) = (shop.page("refunds").await.unwrap(), state_in(&book, &SPOT.parse().unwrap()).unwrap().0);
    assert!(shop.act(FactoryAction::DesignDraw { page: Box::new(page), frames: vec![frame.clone()] }).await.is_err());
    assert_eq!(shop.all(), there);
}

#[tokio::test]
async fn a_refused_drawing_leaves_no_styles_behind() {
    let shop = Shop::new().await;
    let new = || {
        let part = ide_design::Part::Html("<p class=\"new__late\">Late</p>".into());
        Change::New(NewFrame {
            page: "refunds".into(),
            title: "Late".into(),
            width: 100.0,
            height: 40.0,
            parts: vec![part],
            css: Some(".new__late { margin-left: var(--space-4) }".into()),
            ..Default::default()
        })
    };
    let plan = move |root: &Path, book: &DesignBook| {
        let mut plan = plan_change(root, book, &new())?;
        // The engine refuses a frame of another page.
        plan.frames[0].page = "work-board".into();
        Ok(plan)
    };
    let there = shop.all();
    assert!(draw(&shop.factory, &shop.paths, Actor::Person, plan).await.is_err());
    shop.sync().await;
    assert_eq!(shop.all(), there);
}

#[tokio::test]
async fn a_state_says_what_it_changes_of_the_built_screen() {
    let shop = Shop::new().await;
    let found = difference(&shop.factory, &shop.paths, SPOT).await.unwrap();
    assert_eq!((found.from.as_deref(), found.moved_on), (Some("work-board/bar/usual"), false));
    assert_eq!(found.differences.len(), 1);
    assert_eq!(found.differences[0].kind, DifferenceKind::Text);
    let none = difference(&shop.factory, &shop.paths, "refunds/bar/narrow").await.unwrap();
    assert_eq!(none, DesignDifferences::default());
}

#[tokio::test]
async fn what_was_built_is_held_beside_its_design() {
    let shop = Shop::new().await;
    let there = Shop::with(&files()).await;
    let book = shop.book().await;
    let page = shop.page("refunds").await.unwrap();
    let frames: Vec<DesignFrame> = book.frames.iter().filter(|f| f.page == "refunds").cloned().collect();
    let held = || {
        let (root, at) = (&shop.paths.root, &there.paths.root);
        proof::held(root, at, shop.factory.drawings(), &page, &frames).unwrap()
    };
    // Still the screen the proposal was copied from, and the other state has none.
    let first = held();
    assert!(first.frames.is_empty());
    assert_eq!(first.missing, [SPOT, "refunds/bar/narrow"]);

    there.put("built/work-board/bar.usual.html", &bar("Refund"));
    let same = held();
    assert_eq!((same.frames.len(), same.frames[0].differences.len()), (1, 0), "{}", same.told);
    let kept = shop.factory.drawings().get(same.frames[0].document.as_ref().unwrap()).unwrap();
    assert!(kept.starts_with("<!doctype html>") && kept.contains("Refund"));

    there.put("built/work-board/bar.usual.html", &bar("Pay back"));
    let other = held();
    assert_eq!(other.frames[0].differences.len(), 1);
    assert!(other.told.contains("designed") && other.told.contains("Pay back"), "{}", other.told);
}

#[test]
fn an_arranged_page_becomes_ordinary_changes() {
    let page = |id: &str| DesignPage { id: id.into(), title: id.into(), ..Default::default() };
    let state = |id: &str| DesignFrameState { id: id.into(), title: id.into(), ..Default::default() };
    let frame = |id: &str, states: &[&str]| DesignFrame {
        id: format!("a/{id}"),
        page: "a".into(),
        title: id.into(),
        states: states.iter().map(|s| state(s)).collect(),
        ..Default::default()
    };
    let before = DesignBook {
        pages: vec![page("a"), page("b")],
        frames: vec![frame("one", &["usual", "empty"]), frame("two", &["usual"])],
        ..Default::default()
    };
    assert_eq!(arranging(&before, &before), []);

    let mut after = before.clone();
    after.pages.retain(|p| p.id == "a");
    after.frames.retain(|f| f.id == "a/one");
    after.frames[0].caption = Some("Said".into());
    after.frames[0].states.truncate(1);
    let caption = DesignFrameChange { caption: Some("Said".into()), ..Default::default() };
    let gone = |frame: &str, state: Option<&str>| FactoryAction::DesignFrameRemove {
        frame: frame.into(),
        state: state.map(Into::into),
    };
    let wanted = [
        FactoryAction::DesignFrameChange { frame: "a/one".into(), change: caption },
        FactoryAction::DesignPageRemove { page: "b".into() },
        gone("a/one", Some("empty")),
        gone("a/two", None),
    ];
    assert_eq!(arranging(&before, &after), wanted);

    let mut without = after.clone();
    without.frames[0].caption = None;
    let caption = DesignFrameChange { caption: Some(String::new()), ..Default::default() };
    let wanted = FactoryAction::DesignFrameChange { frame: "a/one".into(), change: caption };
    assert_eq!(arranging(&after, &without), [wanted], "an empty text takes it away");
}

#[tokio::test]
async fn the_whole_book_is_written_elsewhere_the_same() {
    let shop = Shop::new().await;
    let left = ide_factory::DesignLeft {
        page: "orders".into(),
        title: "Orders".into(),
        why: LeftWhy::Built,
        became: vec!["work-board/bar".into()],
        task: None,
        on: "2026-01-15".into(),
    };
    let book = DesignBook { left: vec![left], ..shop.book().await };
    let other = tempfile::tempdir().unwrap();
    write_book(other.path(), &book, shop.factory.drawings()).unwrap();
    let there = |path: &str| std::fs::read_to_string(other.path().join(FOLDER).join(path)).ok();
    assert_eq!(there(USUAL), Some(bar("Refund")));
    assert!(there(JSON).is_some() && there("left/orders.json").is_some() && there("book.json").is_some());
}

#[cfg(unix)]
#[tokio::test]
async fn nothing_is_written_through_a_link() {
    let shop = Shop::new().await;
    let (dir, outside) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    std::os::unix::fs::symlink(outside.path(), dir.path().join(".openidea")).unwrap();
    assert!(write_book(dir.path(), &shop.book().await, shop.factory.drawings()).is_err());
    assert_eq!(std::fs::read_dir(outside.path()).unwrap().count(), 0);
}

#[test]
fn comments_are_told_from_what_the_capture_writes() {
    for path in ["comments/c-1.json", "built/work-board/comments/c-1.json", THREAD] {
        assert!(is_comment(path), "{path}");
    }
    for path in [JSON, "built/work-board/page.json", "next/comments/bar.usual.html", "book.json"] {
        assert!(!is_comment(path), "{path}");
    }
}

// ---------------------------------------------------------------------------------------------
// What a project has before it has a book

fn project(files: &[(&str, &[u8])]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, bytes) in files {
        let path = dir.path().join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }
    dir
}

fn store() -> (tempfile::TempDir, Drawings) {
    let dir = tempfile::tempdir().unwrap();
    let drawings = Drawings::new(dir.path());
    (dir, drawings)
}

fn png() -> Vec<u8> {
    let mut out = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgb8(20, 10).write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}

#[test]
fn a_project_starts_with_what_it_has() {
    let css = b":root { /* --old: #000; */ --brand: #345; --accent: var(--brand); --space-2: 8px; \
                --font-body: Inter, sans-serif; --z: 3 }\n.dark { --brand: #fff }";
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
    let (_data, drawings) = store();
    let got = gather::project(dir.path(), &drawings, &CancellationToken::new()).unwrap();
    let has = |kind, name: &str| got.entries.iter().find(|e| e.kind == kind && e.name == name);
    assert!(has(DesignKind::Colour, "brand").is_none(), "`foundations` reads the tokens");
    assert_eq!(got.entries.iter().filter(|e| e.kind == DesignKind::Component).count(), 1);
    let screens: Vec<_> = got.entries.iter().filter(|e| e.kind == DesignKind::Screen).collect();
    assert_eq!((screens.len(), screens[0].width, screens[0].height), (1, Some(20), Some(10)));
    let logo = got.entries.iter().find(|e| e.kind == DesignKind::Asset).unwrap();
    assert_eq!((logo.width, logo.height), (Some(40), Some(20)));
    let drawn = drawings.get(&logo.drawing.as_ref().unwrap().digest).unwrap();
    assert!(!drawn.contains("<script"), "shown as a picture");
    assert!(got.skipped.iter().any(|s| s.contains("app.fig")));
    assert!(got.skipped.iter().any(|s| s.contains("broken.png")));
}

#[tokio::test]
async fn the_boards_of_a_design_tool_are_no_screens_of_the_project() {
    let shop = Shop::with(&[]).await;
    for (path, text) in [
        ("design/home.html", "<p>Home</p>"),
        ("design/flow.dc.html", "<p>{{ order.title }}</p>"),
        ("design/round-2/canvas.json", "{}"),
        ("design/round-2/board.html", "<p>{{ order.title }}</p>"),
        ("design/round-2/parts/card.html", "<p>{{ order.title }}</p>"),
    ] {
        let path = shop.paths.root.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
    // Only the start gathers, not every look at a project without a book.
    shop.sync().await;
    assert!(shop.book().await.pages.is_empty() && !shop.file("").exists());
    shop.start().await;
    let book = shop.book().await;
    let from: Vec<&str> = book.entries.iter().filter_map(|e| e.path.as_deref()).collect();
    assert_eq!(from, ["design/home.html"]);
    assert_eq!((book.pages.len(), book.frames.len()), (1, 1));
    assert!(shop.all().keys().any(|path| path.starts_with("next/found-in-the-project/")));

    // The next start finds the book, and gathers nothing more.
    std::fs::write(shop.paths.root.join("design/late.html"), "<p>Late</p>").unwrap();
    shop.start().await;
    assert_eq!(shop.book().await.frames.len(), 1);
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
    let (_data, drawings) = store();
    let (got, failed) = gather::added(dir.path(), &drawings, &wanted);
    assert_eq!(failed.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(), ["e0", "e3"]);
    let page = got.entries.iter().find(|e| e.entry.as_deref() == Some("e1")).unwrap();
    let page = drawings.get(&page.drawing.as_ref().unwrap().digest).unwrap();
    assert!(page.contains("Hello") && !page.contains("<html"), "one element, as every drawing: {page}");
    assert!(!page.to_ascii_lowercase().contains("http-equiv"), "it can't go elsewhere");
    assert!(got.entries.iter().any(|e| e.name == "colour-brand" && e.value.as_deref() == Some("#112233")));
}

// ---------------------------------------------------------------------------------------------
// How a book begins, and what one of before lacks

/// Whether the folder has what every book has.
fn has_first_files(shop: &Shop) -> bool {
    ["book.json", ".gitattributes", "README.md"].iter().all(|path| shop.file(path).is_file())
}

/// The setup of these tests is that of a product with web pages.
#[tokio::test]
async fn a_new_book_begins_for_the_browser_with_what_was_found() {
    let shop = Shop::with(&[]).await;
    std::fs::create_dir_all(shop.paths.root.join("src")).unwrap();
    std::fs::write(shop.paths.root.join("src/tokens.css"), ":root { --accent: #345; }\n").unwrap();
    shop.start().await;
    assert!(has_first_files(&shop));
    assert!(shop.text("book.json").unwrap().contains("\"built\": \"browser\""));
    assert!(shop.file("screens/open.json").is_file() && shop.file("screens/home/home.json").is_file());
    let book = shop.book().await;
    assert_eq!((book.built_by, book.capture.clone()), (DesignBuiltBy::Browser, None));
    let accent = book.entries.iter().find(|e| e.value.as_deref() == Some("#345")).expect("what was found is there too");
    assert!(accent.captured && accent.path.as_deref() == Some("src/tokens.css"));
    assert_eq!(book.screens.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["home/home"]);

    // The next start finds a book and changes nothing.
    let there = shop.all();
    shop.start().await;
    assert_eq!((shop.all(), shop.book().await), (there, book));
}

#[tokio::test]
async fn a_book_that_is_there_gets_its_foundations_when_somebody_asks() {
    let shop = Shop::with(&files()).await;
    std::fs::create_dir_all(shop.paths.root.join("src")).unwrap();
    let css = ":root { --accent: #456; --line: #333; --fs-ui: 13px; --space-2: 8px; }\n";
    std::fs::write(shop.paths.root.join("src/tokens.css"), css).unwrap();
    shop.start().await;
    assert!(!shop.file("entries/type.json").exists(), "nothing is written because the book was opened");

    let cancel = CancellationToken::new();
    let filled = foundations(Some(&shop.factory), &shop.paths, &cancel).await.unwrap();
    // The shop has an accent of its own.
    assert_eq!((filled.found, filled.new, filled.own), (3, 3, 1));
    let book = shop.book().await;
    let value = |id: &str| book.entries.iter().find(|e| e.id == id).and_then(|e| e.value.clone());
    assert_eq!((value("accent").as_deref(), value("fs-ui").as_deref()), (Some("#345"), Some("13px")));

    // Also without a factory, and a second reading changes nothing.
    let there = shop.all();
    let again = foundations(None, &shop.paths, &cancel).await.unwrap();
    assert_eq!((again.found, again.new, again.changed, again.gone), (3, 0, 0, 0));
    assert_eq!(shop.all(), there);
}

#[tokio::test]
async fn what_a_person_chose_while_the_code_was_read_stays() {
    let shop = Shop::with(&files()).await;
    std::fs::create_dir_all(shop.paths.root.join("src")).unwrap();
    std::fs::write(shop.paths.root.join("src/tokens.css"), ":root { --line: #333; --fs-ui: 13px; }\n").unwrap();
    shop.start().await;
    assert_ne!(shop.book().await.built_by, DesignBuiltBy::Pictures);
    let desk = desk(&shop.paths);
    let mut memory = desk.work.lock().await;
    let choose = |c: &mut ide_factory::Change<'_>| {
        c.state.design.built_by = DesignBuiltBy::Pictures;
        c.state.design.built_said = true;
        Ok(())
    };
    shop.factory.record(choose).await.unwrap();
    let filled = fill_from_code(Some(&shop.factory), &shop.paths, &mut memory, &CancellationToken::new()).await;
    assert_eq!(filled.unwrap().new, 2);
    drop(memory);
    let book = shop.book().await;
    assert_eq!((book.built_by, book.foundations_read), (DesignBuiltBy::Pictures, true));
    assert!(book.entries.iter().any(|e| e.id == "fs-ui"));
    let text = shop.text("book.json").unwrap();
    assert!(text.contains("\"built\": \"pictures\"") && text.contains("foundations"), "{text}");
}

/// A capture that runs beside the app writes `book.json` before the app has written what a person chose.
#[tokio::test]
async fn a_capture_does_not_undo_who_fills_built() {
    let shop = Shop::with(&files()).await;
    shop.start().await;
    let desk = desk(&shop.paths);
    let choose = |by| {
        move |c: &mut ide_factory::Change<'_>| {
            (c.state.design.built_by, c.state.design.built_said) = (by, true);
            Ok(())
        }
    };
    let change = |to: &dyn Fn(&mut serde_json::Value)| {
        let mut book: serde_json::Value = serde_json::from_str(&shop.text("book.json").unwrap()).unwrap();
        to(&mut book);
        shop.put("book.json", &book.to_string());
    };
    let look_again = async || {
        let mut memory = desk.work.lock().await;
        look(&shop.factory, &shop.paths, &mut memory, None).await.unwrap();
    };

    // The file changes in another place, and here somebody chooses.
    assert_eq!(shop.book().await.built_by, DesignBuiltBy::Browser);
    shop.factory.record(choose(DesignBuiltBy::Pictures)).await.unwrap();
    change(&|book| book["samples"] = serde_json::json!(["Noor Bakr"]));
    look_again().await;
    let book = shop.book().await;
    assert_eq!((book.built_by, book.samples), (DesignBuiltBy::Pictures, vec!["Noor Bakr".to_owned()]));
    assert!(shop.text("book.json").unwrap().contains("\"built\": \"pictures\""));

    // The file says nothing of it, and its command alone would make that the one that fills Built.
    shop.factory.record(choose(DesignBuiltBy::Browser)).await.unwrap();
    change(&|book| {
        book.as_object_mut().unwrap().remove("built");
        book["capture"] = "make screens".into();
    });
    look_again().await;
    assert_eq!(shop.book().await.built_by, DesignBuiltBy::Browser);

    // Chosen in the file and here: the file leads.
    shop.factory.record(choose(DesignBuiltBy::Pictures)).await.unwrap();
    change(&|book| {
        book["built"] = "command".into();
        book["capture"] = "make screens".into();
    });
    look_again().await;
    assert_eq!(shop.book().await.built_by, DesignBuiltBy::Command);
}

#[tokio::test]
async fn the_review_says_how_the_new_book_is_filled() {
    let command = "pnpm design:capture --only {frames}";
    for (by, capture) in [(DesignBuiltBy::Pictures, None), (DesignBuiltBy::Command, Some(command))] {
        let shop = Shop::with(&[]).await;
        let way = ide_factory::SetupDesign { by, capture: capture.map(Into::into) };
        let chosen = |c: &mut ide_factory::Change<'_>| {
            c.state.design_local.way = Some(way.clone());
            Ok(())
        };
        shop.factory.record(chosen).await.unwrap();
        shop.start().await;
        let book = shop.book().await;
        assert_eq!((book.built_by, book.capture.as_deref()), (by, capture));
        assert!(has_first_files(&shop) && !shop.file("screens").exists(), "{by:?}");
        assert!(shop.factory.read(|s| s.design_local.way.is_none()).await.unwrap());
    }
}

#[tokio::test]
async fn a_factory_of_before_gets_what_is_missing_and_loses_nothing() {
    let shop = Shop::with(&files()).await;
    let own = |c: &mut ide_factory::Change<'_>| {
        c.state.design_local.way = None;
        Ok(())
    };
    shop.factory.record(own).await.unwrap();
    shop.start().await;
    assert!(has_first_files(&shop) && shop.file("screens/open.json").is_file());
    let said = shop.text("book.json").unwrap();
    assert!(said.contains("\"built\": \"browser\"") && said.contains("\"shop\""), "{said}");
    assert!(!shop.file("screens/home").exists(), "a screen is added by who wants it");
    for (path, text) in files().into_iter().filter(|(path, _)| *path != "book.json") {
        assert_eq!(shop.text(path), Some(text), "{path}");
    }

    // What somebody wrote stays, and what the book says already is not asked again.
    let ours = [
        ("book.json", "{\n  \"format\": 2,\n  \"built\": \"pictures\"\n}\n".to_owned()),
        ("README.md", "Our own words.\n".to_owned()),
        (".gitattributes", "* text\n".to_owned()),
    ];
    let shop = Shop::with(&ours).await;
    shop.factory.record(own).await.unwrap();
    shop.start().await;
    for (path, text) in &ours {
        assert_eq!(shop.text(path).as_ref(), Some(text), "{path}");
    }
    assert_eq!(shop.book().await.built_by, DesignBuiltBy::Pictures);
}

#[tokio::test]
async fn a_book_of_before_with_a_command_goes_on_with_it() {
    let mut all = files();
    all[0].1 = "{\n  \"format\": 2,\n  \"capture\": \"make screens\"\n}\n".into();
    let shop = Shop::with(&all).await;
    let own = |c: &mut ide_factory::Change<'_>| {
        c.state.design_local.way = None;
        Ok(())
    };
    shop.factory.record(own).await.unwrap();
    shop.start().await;
    let book = shop.book().await;
    assert_eq!((book.built_by, book.capture.as_deref()), (DesignBuiltBy::Command, Some("make screens")));
}

#[tokio::test]
async fn another_way_is_written_with_its_files() {
    let shop = Shop::new().await;
    let set = |by, capture: Option<&str>| FactoryAction::DesignBuiltBySet { by, capture: capture.map(Into::into) };
    shop.act(set(DesignBuiltBy::Command, Some("make screens"))).await.unwrap();
    filled(&shop.factory, &shop.paths).await.unwrap();
    assert!(shop.text("README.md").unwrap().contains("`make screens`"));
    assert!(shop.text("book.json").unwrap().contains("make screens"));
    shop.act(set(DesignBuiltBy::Browser, None)).await.unwrap();
    filled(&shop.factory, &shop.paths).await.unwrap();
    assert!(!shop.text("book.json").unwrap().contains("make screens"));
    assert!(shop.file("screens/open.json").is_file());
}

#[tokio::test]
async fn an_unreadable_book_is_not_begun_again() {
    let bad = [("book.json", "{ \"format\": 3 }\n".to_owned())];
    let shop = Shop::with(&bad).await;
    shop.start().await;
    assert_eq!(shop.all().into_iter().collect::<Vec<_>>(), [("book.json".to_owned(), bad[0].1.clone().into_bytes())]);
}

#[tokio::test]
async fn a_page_both_changed_is_one_line_of_the_history() {
    let shop = Shop::new().await;
    let lines = shop.book().await.history.len();
    shop.rename("refunds", "Mine").await;
    shop.put(JSON, &PAGE.replace("Refund an Order", "Theirs"));
    shop.sync().await;
    let said: Vec<String> = shop.book().await.history[lines..].iter().map(|l| l.text.clone()).collect();
    let of_it: Vec<&String> = said.iter().filter(|l| l.contains("on disk")).collect();
    assert_eq!(of_it.len(), 1, "{said:?}");
    assert!(of_it[0].contains("Both are kept."));
}

#[tokio::test]
async fn a_state_without_a_drawing_survives_a_new_drawing_beside_it() {
    let mut all = files();
    all.retain(|(path, _)| *path != "next/refunds/bar.narrow.html");
    let shop = Shop::with(&all).await;
    shop.start().await;
    let before = shop.state("refunds/bar/narrow").await.unwrap();
    assert!(before.digest.is_none() && before.problem.is_some());
    shop.draws(DesignDrawRequest::State { spot: SPOT.into(), title: "Empty".into() }).await.unwrap();
    assert_eq!(shop.state("refunds/bar/narrow").await, Some(before));
    assert!(shop.text(JSON).unwrap().contains("narrow"));
}

// ---------------------------------------------------------------------------------------------
// What the project itself says

#[test]
fn samples_come_only_from_committed_files() {
    use crate::factory::versions::tests::{commit, git_in};
    let dir = tempfile::tempdir().unwrap();
    let root = ide_core::canonicalize(dir.path()).unwrap();
    let write = |path: &str, text: &str| std::fs::write(root.join(path), text).unwrap();
    git_in(&root, &["init", "--quiet", "-b", "main"]);
    git_in(&root, &["config", "user.name", "Noor Bakr"]);
    git_in(&root, &["config", "user.email", "noor@example.com"]);
    let hub = concat!("https://github", ".com");
    // None of these is a file of the project.
    git_in(&root, &["remote", "add", "origin", &format!("{hub}/remote-owner/remote-name.git")]);
    write("package.json", &format!(r#"{{ "repository": {{ "url": "git+{hub}/initech/shop.git" }} }}"#));
    write("README.md", &format!("See {hub}/umbrella/tools/issues.\n"));
    for name in ["a.txt", "b.txt", "c.txt"] {
        write(name, "Fixes SHOP-12.\n");
    }
    write("d.txt", "RARE-1\n");
    commit(&root, "First");
    git_in(&root, &["checkout", "--quiet", "-b", "BRANCH-7"]);
    write("package.json", &format!(r#"{{ "repository": "{hub}/not-committed/other" }}"#));
    for name in ["e.txt", "f.txt", "g.txt"] {
        write(name, "LATE-3\n");
    }
    let found = gather::samples(&root);
    assert_eq!(found, ["initech", "shop", "umbrella", "tools"].map(str::to_owned), "SHOP is \"shop\" already");
    assert!(gather::samples(&root.join("nowhere")).is_empty());
}

#[test]
fn the_projects_own_capture_is_a_script_of_that_name() {
    let dir = tempfile::tempdir().unwrap();
    let write = |path: &str, text: &str| std::fs::write(dir.path().join(path), text).unwrap();
    assert_eq!(gather::capture_command(dir.path()), None);
    write("package.json", r#"{ "scripts": { "capture": "x", "design": "y" } }"#);
    assert_eq!(gather::capture_command(dir.path()), None);
    write("package.json", r#"{ "scripts": { "design:capture": "node shoot.js" } }"#);
    let is = |command: &str| assert_eq!(gather::capture_command(dir.path()).as_deref(), Some(command));
    is("npm run design:capture -- --only {frames}");
    write("yarn.lock", "");
    is("yarn design:capture --only {frames}");
    write("pnpm-lock.yaml", "");
    is("pnpm design:capture --only {frames}");
}

// ---------------------------------------------------------------------------------------------
// A removed frame comes back

async fn removes(shop: &Shop, frame: &str) {
    shop.act(FactoryAction::DesignFrameRemove { frame: frame.into(), state: None }).await.unwrap();
}

async fn puts_back(shop: &Shop, page: &str, name: &str) -> IdeResult<FactoryReceipt> {
    let action = FactoryAction::DesignPutBack { page: page.into(), frame: format!("{page}/{name}") };
    let receipt = put_back(&shop.factory, &shop.paths, request(action)).await?;
    shop.sync().await;
    Ok(receipt)
}

/// The book in the app's own form, so that what is written again can be the same, with a field this
/// version does not know.
async fn in_our_form() -> Shop {
    let mut all = files();
    for (path, text) in &mut all {
        if *path == JSON {
            *text = text.replace("\"id\": \"bar\",", "\"id\": \"bar\", \"later\": { \"a\": 1 },");
        }
        *text = String::from_utf8(ide_design::written(path, text.as_bytes()).unwrap()).unwrap();
    }
    let shop = Shop::with(&all).await;
    shop.start().await;
    shop
}

#[tokio::test]
async fn a_removed_frame_comes_back_byte_for_byte() {
    let shop = in_our_form().await;
    let (there, book) = (shop.all(), shop.book().await);
    assert!(shop.text(JSON).unwrap().contains("later"));

    removes(&shop, "refunds/bar").await;
    shop.sync().await;
    let gone = [USUAL, "next/refunds/bar.narrow.html", "next/refunds/from/bar.usual.html"];
    assert!(gone.iter().all(|path| !shop.file(path).exists()));
    assert!(!shop.text(JSON).unwrap().contains("later") && !shop.text(THREAD).unwrap().contains("\"bar\""));

    puts_back(&shop, "refunds", "bar").await.unwrap();
    assert_eq!(shop.all(), there);
    assert_eq!(shop.book().await.frames, book.frames);
    assert!(shop.factory.read(|s| s.design_local.firsts.is_empty()).await.unwrap(), "it is written once");

    // At once, before any file has gone.
    let shop = in_our_form().await;
    removes(&shop, "refunds/bar").await;
    puts_back(&shop, "refunds", "bar").await.unwrap();
    assert_eq!(shop.all(), there);
}

#[tokio::test]
async fn a_frame_is_not_put_back_over_another_or_without_its_drawings() {
    let shop = in_our_form().await;
    let page = shop.text(JSON).unwrap();
    removes(&shop, "refunds/bar").await;
    shop.sync().await;
    // A pull brings a frame of that name.
    shop.put(JSON, &page.replace("Bar above the board", "Theirs"));
    shop.put(USUAL, &bar("Theirs"));
    shop.put("next/refunds/bar.narrow.html", &bar("T"));
    let theirs = shop.all();
    let refused = puts_back(&shop, "refunds", "bar").await.unwrap_err();
    assert!(refused.message.contains("Theirs has its place"), "{}", refused.message);
    assert_eq!(shop.all(), theirs);

    let shop = in_our_form().await;
    let drawn = shop.is(SPOT).await.unwrap();
    removes(&shop, "refunds/bar").await;
    shop.sync().await;
    let without = shop.all();
    std::fs::remove_file(shop.paths.data.join("drawings").join(&drawn[..2]).join(&drawn)).unwrap();
    let refused = puts_back(&shop, "refunds", "bar").await.unwrap_err();
    assert!(refused.message.contains("is not kept any more"), "{}", refused.message);
    assert_eq!((shop.all(), shop.book().await.frames.len()), (without, 1));

    // Only the capture takes something off Built or puts it there.
    let refused = puts_back(&shop, "work-board", "bar").await.unwrap_err();
    assert!(refused.message.contains("Only the capture"), "{}", refused.message);
}

mod stories;
