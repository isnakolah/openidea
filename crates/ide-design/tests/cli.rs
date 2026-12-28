//! The command line on the example book of the plan.

mod example;

use example::{PROPOSAL, project};
use ide_design::{FOLDER, private};
use std::io::Write as _;
use std::path::Path;
use std::process::{Command, Stdio};

struct Said {
    good: bool,
    out: String,
    err: String,
}

fn run_with(root: &Path, args: &[&str], typed: &str) -> Said {
    let mut child = Command::new(env!("CARGO_BIN_EXE_openidea-design"))
        .args(args)
        .current_dir(root)
        .env_remove(private::LIST)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    // One that reads nothing may be gone already.
    let _ = child.stdin.take().unwrap().write_all(typed.as_bytes());
    let done = child.wait_with_output().unwrap();
    Said {
        good: done.status.success(),
        out: String::from_utf8(done.stdout).unwrap(),
        err: String::from_utf8(done.stderr).unwrap(),
    }
}

fn run(root: &Path, args: &[&str]) -> Said {
    run_with(root, args, "")
}

fn good(root: &Path, args: &[&str]) -> String {
    let said = run(root, args);
    assert!(said.good, "{args:?}: {}{}", said.out, said.err);
    said.out
}

#[test]
fn it_reads() {
    let dir = project(&[]);
    // Also from a folder inside the project.
    let inside = dir.path().join("src/deep");
    std::fs::create_dir_all(&inside).unwrap();
    assert!(good(&inside, &["list", "ticket"]).contains("add-from-ticket"));
    assert_eq!(good(dir.path(), &["read", "add-from-ticket/bar", "--whole"]), PROPOSAL);
    assert_eq!(good(dir.path(), &["read", "add-from-ticket/bar", "--find", "Ticket"]), ".new__fromTicket\n");
    assert!(good(dir.path(), &["read", "add-from-ticket/bar/usual", "--diff"]).contains("+ after .Button__primary"));
    assert!(good(dir.path(), &["styles", "board__bar"]).contains("display: flex"));
    assert!(good(dir.path(), &["--help"]).starts_with("usage:"));
}

#[test]
fn it_draws() {
    let dir = project(&[]);
    let root = dir.path();
    assert!(
        good(root, &["copy", "work-board/bar", "--page", "Paused Work", "--all-states"])
            .contains("New page paused-work")
    );
    let edits = r#"[{"text": "New Task", "to": "Resume"}]"#;
    let said = run_with(root, &["change", "paused-work/bar/paused", "--edits", "-"], edits);
    assert!(said.good && said.out.starts_with("Saved. 1 change"), "{}{}", said.out, said.err);
    let new = ["new", "--page", "paused-work", "--title", "Note", "--size", "300x40", "--parts", "-"];
    assert!(run_with(root, &new, "<p>Paused by Noor Bakr</p>").good);
    good(root, &["page", "paused-work", "--row", "All", "--frames", "bar,note"]);
    good(root, &["page", "paused-work", "--remove", "note"]);
    let left: Vec<_> = std::fs::read_dir(root.join(FOLDER).join("next/paused-work")).unwrap().flatten().collect();
    assert!(!left.iter().any(|f| f.file_name().to_string_lossy().starts_with("note.")));
    // The sample book proposes this screen already.
    let said = run(root, &["check"]);
    assert!(!said.good && said.out.contains("both become work-board/bar"), "{}{}", said.out, said.err);
    assert!(said.out.contains("\n1 to mend"), "{}", said.out);
    good(root, &["page", "paused-work", "--remove"]);
    assert!(!root.join(FOLDER).join("next/paused-work").exists());
    assert!(good(root, &["check"]).starts_with("0 to mend"));
}

#[test]
fn it_shows_a_drawing_and_boards() {
    let dir = project(&[]);
    good(dir.path(), &["show", "add-from-ticket/bar", "--out", "out/bar.html"]);
    let document = std::fs::read_to_string(dir.path().join("out/bar.html")).unwrap();
    assert!(document.starts_with("<!doctype html>") && document.contains("From Ticket…"));
    assert!(good(dir.path(), &["canvas", "work-board", "--out", "boards"]).starts_with("2 boards"));
}

/// As the app and a host answer it, in this process.
fn called(root: &Path, name: &str, args: &[&str]) -> (i32, String, String) {
    let (mut out, mut err) = (Vec::new(), Vec::new());
    let root = root.to_str().unwrap();
    let args = args.iter().chain(&["--root", root]).map(|a| (*a).to_owned()).collect();
    let code = ide_design::cli::run_to(args, name, &mut out, &mut err);
    (code, String::from_utf8(out).unwrap(), String::from_utf8(err).unwrap())
}

#[test]
fn help_and_errors_have_the_name_it_was_called_by() {
    let dir = project(&[]);
    for name in ["openidea design", "openidea-server design", "pnpm design"] {
        let (code, help, _) = called(dir.path(), name, &["--help"]);
        assert!(code == 0 && help.starts_with(&format!("usage: {name} <command>")), "{help}");
        let (code, out, err) = called(dir.path(), name, &["draw"]);
        assert!(code == 1 && out.is_empty() && err.contains(&format!("`{name} --help`")), "{err}");
        for other in ["pnpm design", "openidea design"].iter().filter(|other| **other != name) {
            assert!(!help.contains(other) && !err.contains(other), "{name}: {err}");
        }
    }
    assert!(good(dir.path(), &["--help"]).starts_with("usage: pnpm design <command>"));
}

#[test]
fn every_command_the_readme_names_is_there() {
    let dir = project(&[]);
    let text = ide_design::readme::text(ide_design::DesignBuiltBy::Browser, None);
    let (_, help, _) = called(dir.path(), "openidea design", &["--help"]);
    let named: Vec<&str> = text.lines().filter_map(|l| l.trim().strip_prefix("openidea design ")).collect();
    assert!(named.len() >= 6, "{text}");
    for line in named {
        let command = line.split(' ').next().unwrap();
        assert!(help.lines().any(|l| l.trim_start().split(' ').next() == Some(command)), "{command}\n{help}");
        let (_, _, err) = called(dir.path(), "openidea design", &[command]);
        assert!(!err.contains("no command"), "{command}: {err}");
    }
}

#[test]
fn screens_are_listed_and_added() {
    let dir = project(&[]);
    let root = dir.path();
    let say = |args: &[&str]| called(root, "openidea design", args);
    // This book is written by a command.
    assert!(say(&["screens"]).1.contains("no list of screens"));
    let add = ["screens", "add", "orders/list", "--title", "Orders", "--page", "Orders", "--address", "/orders?page=2"];
    let (code, _, err) = say(&add);
    assert!(code == 1 && err.contains("no list of screens"), "{err}");
    assert!(!root.join(FOLDER).join("screens").exists());

    let start = ide_design::Beginning { built_by: ide_design::DesignBuiltBy::Browser, ..Default::default() };
    ide_design::screens::begin(root, &start).unwrap();
    let (code, out, err) = say(&add);
    assert!(code == 0 && out.contains("screens/orders/list.json"), "{out}{err}");
    let (_, list, _) = say(&["screens"]);
    assert_eq!(
        list,
        "home/home \"Home\" on \"Home\", /, 1280 wide: usual\norders/list \"Orders\" on \"Orders\", /orders?page=2, 1280 wide: usual\n"
    );

    assert!(say(&add).2.contains("has orders/list already"));
    let mut host = add;
    (host[2], host[8]) = ("orders/other", "https://example.com/orders");
    let (code, _, err) = say(&host);
    assert!(code == 1 && err.contains("address:") && !err.contains("example.com"), "{err}");
    assert!(say(&["screens", "add", "orders/more"]).2.contains("--title"));
    assert_eq!(say(&["check"]).0, 0);
}

#[test]
fn a_shown_drawing_leaves_nothing_in_a_project_without_a_build_folder() {
    let dir = project(&[]);
    let (code, out, err) = called(dir.path(), "openidea design", &["show", "add-from-ticket/bar"]);
    assert!(code == 0 && !dir.path().join("target").exists(), "{err}");
    let file = out.split(" (").next().unwrap();
    assert!(std::fs::read_to_string(file).unwrap().contains("From Ticket…"));
    std::fs::create_dir(dir.path().join("target")).unwrap();
    called(dir.path(), "openidea design", &["show", "add-from-ticket/bar"]);
    assert!(dir.path().join("target/design-show").is_dir());
}

#[test]
fn a_check_with_findings_fails() {
    let dir = project(&[]);
    let said = run(dir.path(), &["check"]);
    assert!(said.good && said.out.contains(private::LIST), "{}", said.out);
    let mail = format!("ida{}initech.dev", '@');
    example::put(dir.path(), "next/add-from-ticket/bar.usual.html", PROPOSAL.replace("From Ticket…", &mail));
    let said = run(dir.path(), &["check"]);
    assert!(!said.good && said.out.contains("mail address") && !said.out.contains(&mail), "{}", said.out);
}

#[test]
fn it_puts_files_in_the_written_form() {
    let dir = project(&[("next/add-from-ticket/bar.usual.html", &PROPOSAL.replace('\n', "\n\n"))]);
    assert!(!run(dir.path(), &["check"]).good);
    assert!(good(dir.path(), &["fix"]).contains("next/add-from-ticket/bar.usual.html"));
    assert!(run(dir.path(), &["check"]).good);
}

#[test]
fn it_reads_the_foundations() {
    let dir = project(&[]);
    let code = tempfile::tempdir().unwrap();
    std::fs::write(code.path().join("tokens.css"), ":root { --accent: #345; --space-2: 8px; }").unwrap();
    let from = ["foundations", "--from", code.path().to_str().unwrap()];
    assert!(good(dir.path(), &from).starts_with("2 colours, type styles and spacings"));
    assert!(good(dir.path(), &from).contains("0 new, 0 changed, 0 gone"));
    assert!(run(dir.path(), &["check"]).good);
}

#[test]
fn a_take_that_refuses_a_page_fails() {
    let dir = project(&[]);
    let drop = tempfile::tempdir().unwrap();
    let json = r#"{ "full": false, "pages": [{ "id": "orders", "title": "Orders" }],
        "frames": [{ "id": "orders/list", "title": "List", "width": 100, "height": 20,
            "states": [{ "id": "usual", "title": "Usual", "file": "list.html" }] }] }"#;
    std::fs::write(drop.path().join("drop.json"), json).unwrap();
    let take = ["take", drop.path().to_str().unwrap(), "--shelf", "next"];
    std::fs::write(drop.path().join("list.html"), format!("<p>ida{}initech.dev</p>", '@')).unwrap();
    let said = run(dir.path(), &take);
    assert!(!said.good && said.out.contains("Not taken: "), "{}{}", said.out, said.err);
    std::fs::write(drop.path().join("list.html"), "<p>Noor Bakr, Acme, ORD-123, noor@example.com</p>").unwrap();
    assert!(good(dir.path(), &take).contains("new orders/list/usual"));
}

#[test]
fn a_mistyped_command_does_nothing() {
    let dir = project(&[]);
    for (args, says) in [
        (&["draw"][..], "no command"),
        (&["list", "--quick", "1"][..], "--quick"),
        (&["copy", "work-board/bar"][..], "--page"),
        (&["take", ".", "--shelf", "left"][..], "built or next"),
        (&["read", "add-from-ticket/nothing"][..], "It has: bar"),
        (&["page", "work-board", "--title", "x"][..], "Only the capture"),
    ] {
        let said = run(dir.path(), args);
        assert!(!said.good && said.err.contains(says), "{args:?}: {}", said.err);
    }
}
