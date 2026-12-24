//! With a real Godot 4.8 (.NET) and the .NET SDK, on a copy of the fixture and without any window:
//! `OPENIDEA_GODOT=<executable> cargo test -p ide-game --test live -- --ignored`.

use ide_core::CancellationToken;
use ide_game::play::{self, How, Outcome, PlayTest};
use ide_game::registry::{self, Who, games};
use ide_game::{Mode, Run, Session, build};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

fn godot() -> PathBuf {
    PathBuf::from(std::env::var_os("OPENIDEA_GODOT").expect("OPENIDEA_GODOT"))
}

fn copy(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap().flatten() {
        let name = entry.file_name();
        if matches!(name.to_str(), Some(".godot" | "bin" | "obj")) {
            continue;
        }
        if entry.file_type().unwrap().is_dir() {
            copy(&entry.path(), &to.join(name));
        } else {
            std::fs::copy(entry.path(), to.join(name)).unwrap();
        }
    }
}

/// The fixture, built and imported, in a folder of its own.
fn game() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    copy(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/godot-csharp"), dir.path());
    build::prepare(&godot(), dir.path()).unwrap();
    dir
}

fn keep(name: &str, bytes: &[u8]) {
    if let Some(dir) = std::env::var_os("OPENIDEA_GAME_OUT") {
        std::fs::write(PathBuf::from(dir).join(name), bytes).unwrap();
    }
}

#[test]
#[ignore = "needs Godot with C# support"]
fn a_planted_bug_fails_its_check_and_the_fix_passes_alike_every_time() {
    let dir = game();
    let test = PlayTest::read(&dir.path().join("playtests/three-coins.play.json")).unwrap();
    let run = |clip| {
        let how = How { clip, update: false };
        play::run(&godot(), dir.path(), &test, how, None, &CancellationToken::new()).unwrap()
    };
    let good = run(true);
    assert!(good.passed(), "{:#?}\n{:?}", good.checks, good.log);
    let clip = good.clip.as_ref().unwrap();
    keep("clip.json", &clip.to_bytes());
    assert!(clip.frames.len() > 30, "{} frames", clip.frames.len());
    assert_eq!(clip.marks.iter().filter(|m| m.label == "+10").count(), 3, "{:?}", clip.marks);
    let again: Vec<String> = (0..3).map(|_| run(false).end_state).collect();
    assert!(again.iter().all(|s| *s == again[0]), "{again:?}");

    let fixed = std::fs::read_to_string(dir.path().join("ScoreKeeper.cs")).unwrap();
    // Not `fs::copy`: it keeps the old time, and the build then sees no change.
    let bug = std::fs::read_to_string(dir.path().join("bugs/first-coin-only.cs.txt")).unwrap();
    std::fs::write(dir.path().join("ScoreKeeper.cs"), bug).unwrap();
    build::prepare(&godot(), dir.path()).unwrap();
    let bad = run(false);
    let of = |r: &play::Report| r.checks.iter().map(|c| c.outcome).collect::<Vec<_>>();
    assert_eq!(of(&bad), [Outcome::Passed, Outcome::Failed, Outcome::Passed], "{:#?}", bad.checks);
    assert_eq!(bad.checks[1].note, "12, expected 30");
    std::fs::write(dir.path().join("ScoreKeeper.cs"), fixed).unwrap();
    build::prepare(&godot(), dir.path()).unwrap();
    assert!(run(false).passed());
}

#[test]
#[ignore = "needs Godot with C# support"]
fn a_watched_play_test_ends_like_one_nobody_sees() {
    let dir = game();
    let test = PlayTest::read(&dir.path().join("playtests/three-coins.play.json")).unwrap();
    let who = Who { owner: "tester".into(), by: "Tester 1".into(), window: None };
    let run = |shown_as| {
        let how = How { clip: false, update: false };
        play::run(&godot(), dir.path(), &test, how, shown_as, &CancellationToken::new()).unwrap()
    };
    let unseen = run(None);
    for _ in 0..3 {
        let over = std::sync::atomic::AtomicBool::new(false);
        let (watched, pictures) = std::thread::scope(|threads| {
            let watching = threads.spawn(|| {
                let mut pictures = 0;
                while !over.load(std::sync::atomic::Ordering::Relaxed) {
                    let theirs = games().list().into_iter().find(|g| g.owner == "tester");
                    let Some(game) = theirs.and_then(|g| games().get(g.id).ok()) else { continue };
                    assert_eq!(game.test.as_deref(), Some(test.name.as_str()));
                    assert!(games().find(dir.path(), "tester").is_none(), "an agent's tools reach the test's run");
                    for (method, args) in
                        [("eval", json!({ "code": "scene.Score = 99" })), ("pause", json!({ "on": true }))]
                    {
                        assert!(game.drive(method, &args).unwrap_err().message.contains("only be watched"));
                    }
                    // It may end while it is asked.
                    if let Ok(shot) = game.drive("shot", &json!({ "width": 320, "format": "jpg" })) {
                        keep("watched.jpg", &shot.picture.unwrap());
                        pictures += 1;
                    }
                }
                pictures
            });
            let report = run(Some(&who));
            over.store(true, std::sync::atomic::Ordering::Relaxed);
            (report, watching.join().unwrap())
        });
        assert!(pictures > 2, "{pictures} pictures");
        assert_eq!((&watched.end_state, watched.checks == unseen.checks), (&unseen.end_state, true));
        assert!(games().list().iter().all(|g| g.owner != "tester"), "it stays in the list");
    }
}

#[test]
#[ignore = "needs Godot with C# support"]
fn the_bridge_reads_drives_and_restores_the_game() {
    let dir = game();
    let run = Run { size: (640, 360), ..Run::default() };
    let who = Who { owner: "test".into(), by: "Tester 1".into(), window: None };
    let opened = registry::open(dir.path(), &who, &run, None, |_| {}).unwrap();
    assert_eq!(opened.context, None);
    let game = games().find(dir.path(), "test").unwrap();
    let session = game.session.clone();
    let ask = |method: &str, args: Value| {
        session.ask(method, &args).unwrap_or_else(|e| panic!("{method}: {}\n{:?}", e.message, session.log(20)))
    };
    ask(
        "wait",
        json!({ "expression": "tree.get_nodes_in_group('coins').size() == 8 and scene.get_node('Player').is_on_floor()", "ticks": 600 }),
    );

    let tree = ask("tree", json!({})).value;
    assert!(
        tree["nodes"].as_array().unwrap().iter().any(|n| n["path"] == "Player" && n["type"] == "CharacterBody3D"),
        "{tree}"
    );
    let node = ask("node", json!({ "path": "." })).value;
    assert_eq!(
        (&node["script_values"]["Score"], &node["script_values"]["_collected"]),
        (&json!(0), &json!(0)),
        "{node}"
    );
    assert_eq!(ask("node", json!({ "path": "Player" })).value["physics"]["on_floor"], json!(true));
    ask("signal", json!({ "path": "Player", "signal": "visibility_changed" }));

    // Three coins' worth of steering, then a look at what is where.
    let steps =
        play::events(&[play::Press { at: 0, hold: Some(43), key: Some("KeyD".into()), ..Default::default() }]).unwrap();
    ask("play", json!({ "events": steps, "ticks": 60 }));
    assert_eq!(ask("eval", json!({ "code": "scene.Score" })).value["value"], json!(10));
    assert_eq!(
        ask("eval", json!({ "code": "var n = 0\nfor c in tree.get_nodes_in_group('coins'):\n\tn += 1\nreturn n" }))
            .value["value"],
        json!(7)
    );
    assert!(session.ask("eval", &json!({ "code": "nonsense(" })).is_err());
    let picked = ask("pick", json!({ "x": 0.07, "y": 0.09 })).value;
    assert_eq!((&picked["path"], &picked["text"]), (&json!("Hud/Score"), &json!("Score 10")), "{picked}");
    assert_eq!(ask("pick", json!({ "x": 0.5, "y": 0.75 })).value["path"], json!("Floor"));
    let ray = ask("ray", json!({ "from": [0, 5, 0], "to": [0, -5, 0] })).value;
    assert_eq!(ray["hit"], json!("Floor"));

    let shot = ask("shot", json!({}));
    keep("shot.png", shot.picture.as_ref().unwrap());
    assert_eq!((&shot.value["width"], &shot.value["height"]), (&json!(640), &json!(360)));
    // A free look, on the running game while it records: the clip keeps the player's view.
    ask("record", json!({ "on": true, "every": 1 }));
    keep("free.png", &ask("shot", json!({ "from": [8, 3, 0], "look_at": [0, 0, 0] })).picture.unwrap());
    keep("camera.png", &ask("shot", json!({ "camera": "Camera" })).picture.unwrap());
    assert!(session.ask("shot", &json!({ "camera": "Player" })).is_err());
    ask("record", json!({ "on": false }));

    // The game stands still, steps by ticks and goes on.
    session.pause(true).unwrap();
    let tick = || ask("time", json!({})).value["tick"].as_i64().unwrap();
    let still = tick();
    std::thread::sleep(std::time::Duration::from_millis(200));
    assert_eq!(tick(), still);
    assert_eq!(session.step(5).unwrap(), still + 5);
    session.pause(false).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(1500));
    assert!(tick() > still + 5);

    let perf = ask("perf", json!({})).value;
    assert!(perf["frames_per_second"].as_f64().unwrap() > 5.0, "{perf}");
    let flight = ask("flight", json!({})).value;
    assert!(flight["frames"].as_array().unwrap().len() > 2, "{flight}");
    keep("flight.jpg", &ask("flightFrame", json!({ "tick": still })).picture.unwrap());

    // Everything a new version takes over: the score, the place, the coins that are gone.
    let next = registry::open(dir.path(), &who, &run, Some(game.id), |_| {}).unwrap();
    let kept = next.kept.unwrap();
    assert!(kept.restored >= 2, "the score and the player: {kept:?}");
    let code = "[scene.Score, tree.get_nodes_in_group('coins').size(), scene.get_node('Player').position.x > 4]";
    let now = next.game.drive("eval", &json!({ "code": code })).unwrap().value;
    assert_eq!(now["value"], json!([10, 7, true]), "{kept:?}");
    games().stop(next.game.id);

    // A recording gives the play test that plays it again.
    game.drive("recordStart", &json!({})).unwrap();
    game.drive("press", &json!({ "input": [{ "at": 2, "key": "KeyA", "for": 10 }], "ticks": 30 })).unwrap();
    let recorded = game.drive("recordStop", &json!({ "name": "Left" })).unwrap().value;
    assert_eq!(
        (&recorded["test"]["input"][0]["key"], &recorded["test"]["input"][0]["for"]),
        (&json!("KeyA"), &json!(10)),
        "{}",
        recorded["test"]
    );
    assert!(recorded["clip"]["frames"].as_array().unwrap().len() > 2);

    ask("set", json!({ "path": "Player", "property": "position", "value": [0, 1, 0] }));
    ask("call", json!({ "path": "Player", "method": "translate", "args": [[0, 2, 0]] }));
    let back = game.drive("rewind", &json!({ "tick": still })).unwrap().value;
    assert!(back["restored"].as_u64().unwrap() > 5 && session.paused(), "{back}");
    games().stop(game.id);
    assert!(!session.running() && session.ask("time", &json!({})).is_err());
}

#[test]
#[ignore = "needs Godot with C# support"]
fn a_run_without_pictures_says_so() {
    let dir = game();
    let run = Run { mode: Mode::Headless, ..Run::default() };
    let (session, _) = Session::start(&godot(), dir.path(), &run, |_| {}).unwrap();
    assert!(session.ask("shot", &json!({})).unwrap_err().message.contains("no pictures"));
    session.stop();
}

/// With the Godot the IDE finds for a GDScript project. A game nobody lays out keeps the size it was given.
#[test]
#[ignore = "needs Godot"]
fn a_game_out_of_sight_draws_at_its_size() {
    let dir = tempfile::tempdir().unwrap();
    let write = |name: &str, text: &str| std::fs::write(dir.path().join(name), text).unwrap();
    write(
        "project.godot",
        "config_version=5\n[application]\nconfig/name=\"Size\"\nrun/main_scene=\"res://main.tscn\"\n[display]\n\
         window/size/viewport_width=1280\nwindow/size/viewport_height=720\nwindow/stretch/mode=\"canvas_items\"\n\
         [rendering]\nrenderer/rendering_method=\"gl_compatibility\"\n",
    );
    write("main.tscn", "[gd_scene format=3]\n\n[node name=\"Main\" type=\"Node2D\"]\n");
    let godot = build::godot(dir.path()).unwrap();
    build::prepare(&godot, dir.path()).unwrap();
    let run = Run { size: (640, 360), ..Run::default() };
    let (session, _) = Session::start(&godot, dir.path(), &run, |_| {}).unwrap();
    assert_eq!(session.about()["size"], json!([640, 360]), "from the first tick");
    let shot = session.ask("shot", &json!({})).unwrap().value;
    let errors: Vec<_> = session.log(50).into_iter().filter(|l| l.error).map(|l| l.text).collect();
    session.stop();
    assert!(errors.is_empty(), "{errors:?}");
    assert_eq!((&shot["width"], &shot["height"]), (&json!(640), &json!(360)), "{shot}");
}

/// A test that looks at the screen ends alike whether or not anybody asked for a clip, and one whose
/// expression fails at every tick is told so without a stop at each.
#[test]
#[ignore = "needs Godot"]
fn a_play_test_sees_the_screen_in_every_run() {
    let dir = tempfile::tempdir().unwrap();
    let write = |name: &str, text: &str| std::fs::write(dir.path().join(name), text).unwrap();
    write(
        "project.godot",
        "config_version=5\n[application]\nconfig/name=\"Red\"\nrun/main_scene=\"res://main.tscn\"\n\
         [rendering]\nrenderer/rendering_method=\"gl_compatibility\"\n\
         environment/defaults/default_clear_color=Color(1, 0, 0, 1)\n",
    );
    write(
        "main.gd",
        "extends Node2D\nfunc red() -> float:\n\treturn get_viewport().get_texture().get_image().get_pixel(5, 5).r\n\
         func broken() -> int:\n\treturn get_node(\"Nothing\").get_index()\n",
    );
    write(
        "main.tscn",
        "[gd_scene load_steps=2 format=3]\n\n[ext_resource type=\"Script\" path=\"res://main.gd\" id=\"1\"]\n\n\
         [node name=\"Main\" type=\"Node2D\"]\nscript = ExtResource(\"1\")\n",
    );
    let godot = build::godot(dir.path()).unwrap();
    build::prepare(&godot, dir.path()).unwrap();
    let test = |expression: &str| {
        let text = json!({
            "name": "Red", "seed": 1, "ticks": 300,
            "expect": [{ "check": "#1 c1", "at": 290, "expression": expression, "atLeast": 1 }],
        });
        PlayTest::parse(&text.to_string()).unwrap()
    };
    let how = How { clip: false, update: false };
    let ran = |expression: &str| {
        let from = std::time::Instant::now();
        let report = play::run(&godot, dir.path(), &test(expression), how, None, &CancellationToken::new()).unwrap();
        (report.checks[0].outcome, from.elapsed().as_secs())
    };
    assert_eq!(ran("scene.red()").0, Outcome::Passed);
    let (outcome, seconds) = ran("scene.broken()");
    assert_eq!(outcome, Outcome::Failed);
    assert!(seconds < 15, "{seconds} s for 300 ticks");
}

/// A small game in GDScript, in a folder of its own.
fn small_game(files: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (name, text) in files {
        std::fs::write(dir.path().join(name), text).unwrap();
    }
    build::prepare(&build::godot(dir.path()).unwrap(), dir.path()).unwrap();
    dir
}

const PROJECT: &str = "config_version=5\n[application]\nconfig/name=\"Rerun\"\nrun/main_scene=\"res://main.tscn\"\n\
     [autoload]\nBank=\"*res://bank.gd\"\n[rendering]\nrenderer/rendering_method=\"gl_compatibility\"\n";
const BANK: &str = "extends Node\nvar gold = 0\nvar pace = 1\n";
const PLAYER: &str = "extends Node2D\nvar speed = 5\nvar lives = 3\nvar luck = 0\nvar spot = Vector2()\n\
     func _ready():\n\tspot = Vector2(randf(), randf())\n";
const BULLET: &str = "[gd_scene load_steps=2 format=3]\n[ext_resource type=\"Script\" path=\"res://bullet.gd\" id=\"1\"]\n\
     [node name=\"Bullet\" type=\"Node2D\"]\nscript = ExtResource(\"1\")\n\
     [node name=\"Trail\" type=\"Node2D\" parent=\".\"]\n[node name=\"Glow\" type=\"Node2D\" parent=\".\"]\n";
const MAIN: &str = "[gd_scene load_steps=3 format=3]\n[ext_resource type=\"Script\" path=\"res://player.gd\" id=\"1\"]\n\
     [ext_resource type=\"PackedScene\" path=\"res://bullet.tscn\" id=\"2\"]\n[node name=\"Main\" type=\"Node2D\"]\n\
     [node name=\"Player\" type=\"Node2D\" parent=\".\"]\nposition = Vector2(10, 10)\nscript = ExtResource(\"1\")\n\
     [node name=\"Crate\" type=\"Node2D\" parent=\".\"]\nposition = Vector2(50, 0)\n\
     [node name=\"Rock\" type=\"Node2D\" parent=\".\"]\nposition = Vector2(70, 0)\n\
     [node name=\"Coin\" type=\"Node2D\" parent=\".\"]\nposition = Vector2(90, 0)\n\
     [node name=\"Trap\" parent=\".\" instance=ExtResource(\"2\")]\n\
     [node name=\"Wave\" type=\"Timer\" parent=\".\"]\nwait_time = 100.0\nautostart = true\n\
     [node name=\"Bell\" type=\"Timer\" parent=\".\"]\nwait_time = 50.0\nautostart = true\n";

fn small_files<'a>() -> Vec<(&'a str, &'a str)> {
    let bullet = "extends Node2D\nvar pace = 300\nvar hits = 0\n";
    vec![
        ("project.godot", PROJECT),
        ("bank.gd", BANK),
        ("player.gd", PLAYER),
        ("bullet.gd", bullet),
        ("bullet.tscn", BULLET),
        ("main.tscn", MAIN),
    ]
}

/// What `code` gives in the game.
fn told(game: &registry::Game, code: &str) -> Value {
    let answer = game.drive("eval", &json!({ "code": code }));
    answer.unwrap_or_else(|e| panic!("{code}: {}\n{:?}", e.message, game.session.log(20))).value["value"].clone()
}

/// Runs the game again on its changed files, as a saved change does.
fn again(dir: &Path, who: &Who, from: u32) -> (std::sync::Arc<registry::Game>, registry::Kept) {
    build::prepare(&build::godot(dir).unwrap(), dir).unwrap();
    let run = Run { size: (320, 180), ..Run::default() };
    let next = registry::open(dir, who, &run, Some(from), |_| {}).unwrap();
    games().stop(from);
    let errors: Vec<_> = next.game.session.log(50).into_iter().filter(|l| l.error).map(|l| l.text).collect();
    assert!(errors.is_empty(), "{errors:?}");
    (next.game, next.kept.unwrap())
}

#[test]
#[ignore = "needs Godot"]
fn an_edit_survives_a_rerun_and_so_does_what_play_did() {
    let dir = small_game(&small_files());
    let change = |name: &str, from: &str, to: &str| {
        let text = std::fs::read_to_string(dir.path().join(name)).unwrap();
        assert!(text.contains(from), "{from}");
        std::fs::write(dir.path().join(name), text.replace(from, to)).unwrap();
    };
    let who = Who { owner: "rerun".into(), by: "Builder 1".into(), window: None };
    let run = Run { size: (320, 180), ..Run::default() };
    let first = registry::open(dir.path(), &who, &run, None, |_| {}).unwrap().game;
    first.drive("wait", &json!({ "expression": "tree.get_frame() > 5" })).unwrap();
    told(
        &first,
        "var p = scene.get_node('Player')\np.position = Vector2(200, 20)\np.lives = 2\np.luck = 7\n\
         scene.get_node('Coin').free()\nscene.get_node('Bell').stop()\nroot.get_node('Bank').gold = 30\n\
         scene.get_node('Wave').start(40)\nscene.get_node('Wave').wait_time = 100\n\
         var made = load('res://bullet.tscn')\nfor i in 2:\n\tvar b = made.instantiate()\n\
         \tb.name = 'Shot%d' % i\n\tscene.add_child(b)\n\tb.position = Vector2(i + 1, 5)\n\
         \tb.hits = 4\n\tb.get_node('Glow').free()\n\tb.get_node('Trail').rotation = 1\nreturn true",
    );
    let spot = told(&first, "scene.get_node('Player').spot");

    // Moved in the scene, taken out of it, new defaults, one of a value that play changed too.
    change("main.tscn", "Vector2(50, 0)", "Vector2(55, 5)");
    change("main.tscn", "[node name=\"Rock\" type=\"Node2D\" parent=\".\"]\nposition = Vector2(70, 0)\n", "");
    change("main.tscn", "[node name=\"Trap\" parent=\".\" instance=ExtResource(\"2\")]\n", "");
    change("main.tscn", "position = Vector2(10, 10)\n", "position = Vector2(10, 10)\nscale = Vector2(2, 2)\n");
    change("main.tscn", "Vector2(90, 0)", "Vector2(95, 0)");
    change("player.gd", "speed = 5", "speed = 8");
    change("player.gd", "lives = 3", "lives = 9");
    change("bullet.gd", "pace = 300", "pace = 500");
    change("bank.gd", "pace = 1", "pace = 6");

    let (next, kept) = again(dir.path(), &who, first.id);
    let see = |code: &str| told(&next, code);
    let player = "var p = scene.get_node('Player')\nreturn [p.speed, p.lives, p.luck, p.position.x, p.scale.x]";
    assert_eq!(see(player), json!([8, 9, 7, 200.0, 2.0]), "{kept:?}");
    assert_eq!(see("scene.get_node('Crate').position"), json!([55.0, 5.0]), "{kept:?}");
    assert_eq!(see("['Rock', 'Trap', 'Coin'].map(scene.has_node)"), json!([false, false, false]), "{kept:?}");
    assert_eq!(see("[root.get_node('Bank').gold, root.get_node('Bank').pace]"), json!([30, 6]), "{kept:?}");
    let shots = "var out = []\nfor i in 2:\n\tvar b = scene.get_node('Shot%d' % i)\n\
         \tout.append([b.pace, b.hits, b.position.x, b.has_node('Glow'), b.get_node('Trail').rotation])\nreturn out";
    assert_eq!(see(shots), json!([[500, 4, 1.0, false, 1.0], [500, 4, 2.0, false, 1.0]]), "{kept:?}");
    let timers = "var w = scene.get_node('Wave')\n\
         return [scene.get_node('Bell').is_stopped(), w.time_left > 30 and w.time_left <= 40, w.wait_time]";
    assert_eq!(see(timers), json!([true, true, 100.0]), "{kept:?}");
    assert_eq!(see("scene.get_node('Player').spot"), spot, "the same chances: only edits differ at the start");
    assert_eq!((kept.replaced, kept.unseen), (vec!["lives in Player".to_owned()], vec!["Coin".to_owned()]));
    assert_eq!((kept.missing, kept.lost), (vec![], vec![]));

    // Nothing was edited: everything play did goes on, also through a second version.
    let (last, kept) = again(dir.path(), &who, next.id);
    assert_eq!(told(&last, player), json!([8, 9, 7, 200.0, 2.0]), "{kept:?}");
    assert_eq!(told(&last, shots), json!([[500, 4, 1.0, false, 1.0], [500, 4, 2.0, false, 1.0]]), "{kept:?}");
    assert_eq!(told(&last, "[scene.has_node('Coin'), root.get_node('Bank').gold]"), json!([false, 30]));
    assert!(kept.replaced.is_empty() && kept.missing.is_empty() && kept.unseen.is_empty(), "{kept:?}");
    games().stop(last.id);
}

#[test]
#[ignore = "needs Godot"]
fn another_scene_and_what_it_set_in_an_autoload_go_on_too() {
    let mut files = small_files();
    let level = "[gd_scene load_steps=2 format=3]\n[ext_resource type=\"Script\" path=\"res://level.gd\" id=\"1\"]\n\
         [node name=\"Level\" type=\"Node2D\"]\nscript = ExtResource(\"1\")\n";
    let script = "extends Node2D\nvar deep = 0\nfunc _ready():\n\tget_node('/root/Bank').pace = 20\n";
    files.extend([("level.tscn", level), ("level.gd", script)]);
    let dir = small_game(&files);
    let who = Who { owner: "level".into(), by: "Builder 1".into(), window: None };
    let run = Run { size: (320, 180), ..Run::default() };
    let first = registry::open(dir.path(), &who, &run, None, |_| {}).unwrap().game;
    first.drive("wait", &json!({ "expression": "tree.get_frame() > 5" })).unwrap();
    told(&first, "root.get_node('Bank').gold = 12\ntree.change_scene_to_file('res://level.tscn')\nreturn true");
    first.drive("wait", &json!({ "expression": "scene != null and scene.name == 'Level'" })).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(200));
    told(&first, "scene.set('deep', 3)");
    std::fs::write(dir.path().join("level.gd"), script.replace("20", "25")).unwrap();

    let (next, kept) = again(dir.path(), &who, first.id);
    let now = "[scene.name, scene.deep, root.get_node('Bank').gold, root.get_node('Bank').pace]";
    assert_eq!(told(&next, now), json!(["Level", 3, 12, 25]), "{kept:?}");

    // The recorder brings autoloads back too.
    std::thread::sleep(std::time::Duration::from_millis(1500));
    let still = next.drive("time", &json!({})).unwrap().value["tick"].as_i64().unwrap();
    std::thread::sleep(std::time::Duration::from_millis(100));
    told(&next, "root.get_node('Bank').set('gold', 99)");
    next.drive("rewind", &json!({ "tick": still })).unwrap();
    assert_eq!(told(&next, now), json!(["Level", 3, 12, 25]));
    games().stop(next.id);
}

#[test]
#[ignore = "needs Godot"]
fn a_file_godot_could_not_import_is_told_and_the_game_runs() {
    let mut files = small_files();
    files.push(("ship.png", "not a picture"));
    let dir = small_game(&files);
    let run = || {
        let (session, _) =
            Session::start(&build::godot(dir.path()).unwrap(), dir.path(), &Run::default(), |_| {}).unwrap();
        let errors: Vec<_> = session.log(50).into_iter().filter(|l| l.error).map(|l| l.text).collect();
        session.stop();
        errors
    };
    let errors = run();
    assert_eq!(errors.first().map(String::as_str), Some("Godot could not import ship.png"), "{errors:?}");
    std::fs::remove_file(dir.path().join("ship.png")).unwrap();
    build::import(&build::godot(dir.path()).unwrap(), dir.path()).unwrap();
    assert_eq!(run(), Vec::<String>::new());
}
