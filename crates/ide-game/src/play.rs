//! Play tests: a file says what a player presses at which tick and what the game must then show.
//! A run uses frames of a fixed length and a fixed seed, so the same file gives the same result
//! on the same machine; [`Report::end_state`] tells whether two runs ended alike.
//!
//! Ticks are the game's physics ticks from the start of its scene, 60 a second unless the project
//! says otherwise. `{"at": 60}` is the moment after 60 ticks ran.

use crate::clip::Clip;
use crate::input::key_code;
use crate::registry::{Who, games};
use crate::session::{GameEvent, LogLine, Mode, Run, Sent, Session};
use ide_core::{CancellationToken, IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use serde_json::{Value as Json, json};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

pub const EXTENSION: &str = ".play.json";
/// Ten minutes of play at 60 ticks a second.
const MAX_TICKS: u32 = 36_000;
/// How long a key is held when the file doesn't say.
const TAP: u32 = 3;
/// A frame of the clip every so many ticks.
const CLIP_EVERY: u32 = 6;
const CLIP_WIDTH: u32 = 640;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayTest {
    pub name: String,
    /// The main scene when absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene: Option<String>,
    #[serde(default = "one")]
    pub seed: i64,
    #[serde(default = "size")]
    pub size: (u32, u32),
    /// How long to play.
    pub ticks: u32,
    #[serde(default)]
    pub input: Vec<Press>,
    #[serde(default)]
    pub expect: Vec<Expect>,
}

fn one() -> i64 {
    1
}
fn size() -> (u32, u32) {
    (640, 360)
}

/// One thing the player does. Exactly one of `key`, `action`, `mouse`, `wheel`, `pad`, `stick` and
/// `text`; `to` alone moves the mouse. Places are 0 to 1 of the picture, from its top left.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Press {
    pub at: u32,
    /// Ticks to hold it.
    #[serde(rename = "for", skip_serializing_if = "Option::is_none")]
    pub hold: Option<u32>,
    /// A physical key by its web name: `KeyW`, `Space`, `ArrowLeft`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    /// An action of the project's input map.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action: Option<String>,
    /// `left`, `right` or `middle`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mouse: Option<String>,
    /// `up` or `down`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wheel: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<(f64, f64)>,
    /// A controller button: `a`, `b`, `x`, `y`, `start`, `up`…
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pad: Option<String>,
    /// `leftX`, `leftY`, `rightX`, `rightY`, `leftTrigger`, `rightTrigger`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stick: Option<String>,
    /// How far the stick goes, -1 to 1.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

/// What must hold: `at` one tick, or `by` a tick at the latest.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Expect {
    /// The task's check it proves; several with one name must all hold.
    pub check: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<u32>,
    /// A node's path from the scene's root (`.` is the root) and one of its values.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub property: Option<String>,
    /// Or an expression over `scene`, `root` and `tree`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expression: Option<String>,
    /// Or a picture (PNG, relative to the game) that must look the same.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub picture: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub equals: Option<Json>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at_least: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at_most: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub contains: Option<String>,
    /// How far a number may be off; for a picture, the part of it that may differ (0.01).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tolerance: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    Passed,
    Failed,
    /// This machine or run could not look.
    NotRun,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Checked {
    pub check: String,
    pub outcome: Outcome,
    /// What was found.
    pub note: String,
    /// Where in the run it was decided.
    pub tick: Option<u32>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub name: String,
    pub checks: Vec<Checked>,
    pub ticks: u32,
    pub ticks_per_second: u32,
    /// The whole game's state after the last tick, in short: equal for two runs that ended alike.
    pub end_state: String,
    pub engine: String,
    pub seed: i64,
    pub scene: String,
    pub log: Vec<LogLine>,
    #[serde(skip)]
    pub clip: Option<Clip>,
    /// Pictures of the run by tick, as PNG.
    #[serde(skip)]
    pub pictures: Vec<(u32, Vec<u8>)>,
    /// Why there is no clip.
    pub no_clip: Option<String>,
}

impl Report {
    pub fn passed(&self) -> bool {
        !self.checks.is_empty() && self.checks.iter().all(|c| c.outcome == Outcome::Passed)
    }
}

/// How to run a test.
#[derive(Clone, Copy, Debug)]
pub struct How {
    /// Record a clip. Pictures a test compares are made either way.
    pub clip: bool,
    /// Keep the run's pictures as the ones to compare with from now on.
    pub update: bool,
}

fn index_of(names: &[&str], name: &str, what: &str) -> IdeResult<usize> {
    names
        .iter()
        .position(|n| n.eq_ignore_ascii_case(name))
        .ok_or_else(|| IdeError::invalid(format!("\"{name}\" is not a {what}: use one of {}", names.join(", "))))
}

const MOUSE: &[&str] = &["left", "right", "middle"];
const PAD: &[&str] = &[
    "a",
    "b",
    "x",
    "y",
    "back",
    "guide",
    "start",
    "leftStick",
    "rightStick",
    "leftShoulder",
    "rightShoulder",
    "up",
    "down",
    "left",
    "right",
];
const STICK: &[&str] = &["leftX", "leftY", "rightX", "rightY", "leftTrigger", "rightTrigger"];

/// The bridge's events of `presses`, in order; a release comes before a press of the same tick.
pub fn events(presses: &[Press]) -> IdeResult<Vec<Json>> {
    let mut out: Vec<(u32, u8, Json)> = Vec::new();
    for (i, p) in presses.iter().enumerate() {
        let bad = |text: String| IdeError::invalid(format!("Input {}: {text}", i + 1));
        let kinds = [&p.key, &p.action, &p.mouse, &p.wheel, &p.pad, &p.stick, &p.text];
        let given = kinds.iter().filter(|k| k.is_some()).count();
        if given > 1 || (given == 0 && p.to.is_none()) {
            return Err(bad("give exactly one of key, action, mouse, wheel, pad, stick, text, or \"to\" alone".into()));
        }
        let (x, y) = p.to.unwrap_or((0.5, 0.5));
        if !(0.0..=1.0).contains(&x) || !(0.0..=1.0).contains(&y) {
            return Err(bad("\"to\" is a place from [0, 0] to [1, 1] of the picture".into()));
        }
        let end = p.at + p.hold.unwrap_or(TAP).max(1);
        let both = |event: Json| {
            [(p.at, true), (end, false)].map(|(tick, pressed)| {
                let mut event = event.clone();
                event["at"] = tick.into();
                event["pressed"] = pressed.into();
                (tick, u8::from(pressed), event)
            })
        };
        if let Some(key) = &p.key {
            let code = key_code(key).ok_or_else(|| {
                bad(format!("\"{key}\" is not a key: use web names such as KeyW, Digit1, Space, ArrowLeft, ShiftLeft"))
            })?;
            out.extend(both(json!({ "type": "key", "key": code })));
        } else if let Some(action) = &p.action {
            out.extend(both(json!({ "type": "action", "action": action, "strength": p.value.unwrap_or(1.0) })));
        } else if let Some(button) = &p.mouse {
            let button = index_of(MOUSE, button, "mouse button").map_err(|e| bad(e.message))? + 1;
            out.push((p.at, 0, json!({ "type": "move", "at": p.at, "x": x, "y": y })));
            out.extend(both(json!({ "type": "button", "button": button, "x": x, "y": y })));
        } else if let Some(way) = &p.wheel {
            let button = index_of(&["up", "down"], way, "wheel direction").map_err(|e| bad(e.message))? + 4;
            out.extend(both(json!({ "type": "button", "button": button, "x": x, "y": y })));
        } else if let Some(button) = &p.pad {
            out.extend(both(json!({ "type": "pad", "button": index_of(PAD, button, "controller button").map_err(|e| bad(e.message))? })));
        } else if let Some(stick) = &p.stick {
            let axis = index_of(STICK, stick, "stick").map_err(|e| bad(e.message))?;
            let value = p.value.unwrap_or(1.0).clamp(-1.0, 1.0);
            out.push((p.at, 1, json!({ "type": "stick", "axis": axis, "value": value, "at": p.at })));
            out.push((end, 0, json!({ "type": "stick", "axis": axis, "value": 0.0, "at": end })));
        } else if let Some(text) = &p.text {
            for (n, c) in text.chars().enumerate() {
                let key = u32::from(c.to_ascii_uppercase());
                for (tick, pressed) in [(p.at + n as u32 * 2, true), (p.at + n as u32 * 2 + 1, false)] {
                    let unicode = if pressed { u32::from(c) } else { 0 };
                    let event =
                        json!({ "type": "key", "key": key, "unicode": unicode, "pressed": pressed, "at": tick });
                    out.push((tick, u8::from(pressed), event));
                }
            }
        } else {
            out.push((p.at, 0, json!({ "type": "move", "at": p.at, "x": x, "y": y })));
        }
    }
    out.sort_by_key(|(tick, order, _)| (*tick, *order));
    Ok(out.into_iter().map(|(_, _, event)| event).collect())
}

/// What the bridge recorded, as a test file has it; still held things end at `end`.
pub fn presses(events: &[Json], from: u32, end: u32) -> Vec<Press> {
    let mut out: Vec<Press> = Vec::new();
    let mut open: Vec<(String, usize)> = Vec::new();
    let number = |e: &Json, key: &str| e[key].as_f64().unwrap_or_default();
    let name = |names: &[&str], i: f64| names.get(i as usize).map(|n| (*n).to_owned());
    for e in events {
        let at = (number(e, "at") as u32).saturating_sub(from);
        let to = e.get("x").map(|_| (number(e, "x").clamp(0.0, 1.0), number(e, "y").clamp(0.0, 1.0)));
        let mut p = Press { at, ..Press::default() };
        let id = format!("{}:{}{}{}", e["type"], e["key"], e["button"], e["action"]);
        match e["type"].as_str() {
            Some("key") => p.key = crate::input::key_name(number(e, "key") as u32),
            Some("action") => p.action = e["action"].as_str().map(str::to_owned),
            Some("pad") => p.pad = name(PAD, number(e, "button")),
            Some("button") if number(e, "button") > 3.0 => {
                p.wheel = name(&["up", "down"], number(e, "button") - 4.0);
                p.to = to;
            }
            Some("button") => {
                p.mouse = name(MOUSE, number(e, "button") - 1.0);
                p.to = to;
            }
            Some("stick") => {
                p.stick = name(STICK, number(e, "axis"));
                p.value = Some(number(e, "value"));
                p.hold = Some(1);
                // A stick holds its place until it moves again.
                if let Some(last) = out.iter_mut().rev().find(|l| l.stick.is_some() && l.stick == p.stick) {
                    last.hold = Some(at.saturating_sub(last.at).max(1));
                }
                if p.value.is_some_and(|v| v.abs() < 0.05) {
                    continue;
                }
            }
            Some("move") => p.to = to,
            _ => continue,
        }
        let blank = Press { at: 0, hold: None, value: None, ..p.clone() } == Press::default();
        match e["pressed"].as_bool() {
            Some(true) if blank => {}
            Some(true) => open.push((id, out.len())),
            Some(false) => {
                if let Some(i) = open.iter().position(|(o, _)| *o == id) {
                    let (_, i) = open.remove(i);
                    out[i].hold = Some(at.saturating_sub(out[i].at).max(1));
                }
                continue;
            }
            None => {}
        }
        if !blank {
            out.push(p);
        }
    }
    for (_, i) in open {
        out[i].hold = Some((end.saturating_sub(from)).saturating_sub(out[i].at).max(1));
    }
    out
}

impl PlayTest {
    pub fn parse(text: &str) -> IdeResult<Self> {
        let test: Self =
            serde_json::from_str(text).map_err(|e| IdeError::invalid(format!("This is not a play test: {e}")))?;
        test.check()?;
        Ok(test)
    }

    pub fn read(path: &Path) -> IdeResult<Self> {
        let text = std::fs::read_to_string(path)
            .map_err(|e| IdeError::not_found(format!("Play test {}: {e}", path.display())))?;
        Self::parse(&text).map_err(|e| IdeError::invalid(format!("{}: {}", path.display(), e.message)))
    }

    fn check(&self) -> IdeResult<()> {
        if self.ticks == 0 || self.ticks > MAX_TICKS {
            return Err(IdeError::invalid(format!("\"ticks\" is from 1 to {MAX_TICKS}")));
        }
        if self.size.0 < 64 || self.size.1 < 64 || self.size.0 > 3840 || self.size.1 > 2160 {
            return Err(IdeError::invalid("\"size\" is from [64, 64] to [3840, 2160]"));
        }
        events(&self.input)?;
        for (i, e) in self.expect.iter().enumerate() {
            let bad = |text: &str| Err(IdeError::invalid(format!("Expectation {}: {text}", i + 1)));
            let moment = match (e.at, e.by) {
                (Some(at), None) => at,
                (None, Some(by)) => by,
                _ => return bad("give either \"at\" or \"by\""),
            };
            if moment > self.ticks {
                return bad("it is after the end of the test");
            }
            if e.check.trim().is_empty() {
                return bad("\"check\" says in words what must hold");
            }
            let value = e.node.is_some() && e.property.is_some();
            if u8::from(value) + u8::from(e.expression.is_some()) + u8::from(e.picture.is_some()) != 1 {
                return bad("give one of node with property, expression, picture");
            }
            if e.picture.is_some() && e.at.is_none() {
                return bad("a picture is compared \"at\" a tick");
            }
            if let Some(picture) = &e.picture
                && (Path::new(picture).is_absolute() || picture.split(['/', '\\']).any(|part| part == ".."))
            {
                return bad("the picture lies inside the game's folder");
            }
            let compares = e.equals.is_some() || e.at_least.is_some() || e.at_most.is_some() || e.contains.is_some();
            if value && !compares {
                return bad("say what the value must be: equals, atLeast, atMost or contains");
            }
        }
        Ok(())
    }
}

/// The play tests of a game: `*.play.json` anywhere in it, in order of their paths.
pub fn tests(game: &Path) -> Vec<PathBuf> {
    fn walk(dir: &Path, depth: u8, out: &mut Vec<PathBuf>) {
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || matches!(name.as_str(), "bin" | "obj") {
                continue;
            }
            if entry.file_type().is_ok_and(|t| t.is_dir()) {
                if depth < 8 {
                    walk(&path, depth + 1, out);
                }
            } else if name.ends_with(EXTENSION) {
                out.push(path);
            }
        }
    }
    let mut out = Vec::new();
    walk(game, 0, &mut out);
    out.sort();
    out
}

/// Whether `value` is what `e` asks for; otherwise what was wrong.
pub fn judge(e: &Expect, value: &Json) -> Result<(), String> {
    if let Some(what) = value.get("$missing").and_then(Json::as_str) {
        return Err(format!("not found: {what}"));
    }
    let shown = show(value);
    let off = e.tolerance.unwrap_or(0.0);
    let number = || value.as_f64().ok_or_else(|| format!("{shown} is not a number"));
    if let Some(want) = &e.equals
        && !same(value, want, off)
    {
        return Err(format!("{shown}, expected {}", show(want)));
    }
    if let Some(least) = e.at_least
        && number()? < least - off
    {
        return Err(format!("{shown}, expected at least {least}"));
    }
    if let Some(most) = e.at_most
        && number()? > most + off
    {
        return Err(format!("{shown}, expected at most {most}"));
    }
    if let Some(part) = &e.contains
        && !shown.contains(part.as_str())
    {
        return Err(format!("{shown}, expected \"{part}\" in it"));
    }
    let bare = e.equals.is_none() && e.at_least.is_none() && e.at_most.is_none() && e.contains.is_none();
    if bare && !truthy(value) {
        return Err(format!("{shown}, expected it to be true"));
    }
    Ok(())
}

fn truthy(value: &Json) -> bool {
    match value {
        Json::Null | Json::Bool(false) => false,
        Json::Number(n) => n.as_f64() != Some(0.0),
        Json::String(s) => !s.is_empty(),
        _ => true,
    }
}

fn show(value: &Json) -> String {
    match value {
        Json::String(s) => s.clone(),
        Json::Number(n) => n.as_f64().map_or_else(|| n.to_string(), |f| ((f * 1000.0).round() / 1000.0).to_string()),
        Json::Array(items) => format!("({})", items.iter().map(show).collect::<Vec<_>>().join(", ")),
        other => other.to_string(),
    }
}

fn same(a: &Json, b: &Json, off: f64) -> bool {
    match (a, b) {
        (Json::Array(a), Json::Array(b)) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b, off)),
        _ => match (a.as_f64(), b.as_f64()) {
            (Some(a), Some(b)) => (a - b).abs() <= off + 1e-9,
            _ => a == b,
        },
    }
}

/// The part of two PNGs that looks different, 0 to 1. A pixel counts when a channel is off by
/// more than drivers round differently.
pub fn difference(a: &[u8], b: &[u8]) -> IdeResult<f64> {
    const ROUNDING: u8 = 12;
    let read = |bytes: &[u8]| {
        image::load_from_memory(bytes).map(|i| i.to_rgb8()).map_err(|e| IdeError::invalid(format!("picture: {e}")))
    };
    let (a, b) = (read(a)?, read(b)?);
    if a.dimensions() != b.dimensions() {
        return Ok(1.0);
    }
    let off = a.pixels().zip(b.pixels()).filter(|(a, b)| a.0.iter().zip(b.0).any(|(a, b)| a.abs_diff(b) > ROUNDING));
    Ok(off.count() as f64 / f64::from(a.width() * a.height()).max(1.0))
}

/// Whether games can draw here without a person's screen.
pub fn draws() -> bool {
    cfg!(any(target_os = "macos", windows))
        || ["DISPLAY", "WAYLAND_DISPLAY"].iter().any(|v| std::env::var_os(v).is_some_and(|v| !v.is_empty()))
}

const NO_PICTURES: &str = "This machine has no display, so the game ran without pictures.";

struct Seen {
    result: Option<(Outcome, String, u32)>,
}

/// Plays `test` in a run of its own and judges it. The C# must be built and the assets imported
/// (`build::prepare`). With `shown_as` it draws and is in the list of games meanwhile, to be watched. Blocks.
pub fn run(
    godot: &Path,
    game: &Path,
    test: &PlayTest,
    how: How,
    shown_as: Option<&Who>,
    cancel: &CancellationToken,
) -> IdeResult<Report> {
    test.check()?;
    let fps = crate::build::ticks_per_second(game);
    let shots: Vec<u32> = test.expect.iter().filter(|e| e.picture.is_some()).filter_map(|e| e.at).collect();
    // Every run draws where it can: a test may look at what is on the screen, and would end
    // otherwise in a run that nobody watches.
    let pictures = draws();
    let watch: Vec<(usize, &Expect)> = test.expect.iter().enumerate().filter(|(_, e)| e.picture.is_none()).collect();
    // Watched from the start: the clip marks when a value changed.
    let watched: Vec<Json> = watch
        .iter()
        .map(|(_, e)| {
            let mut w = json!({ "from": 0, "to": e.at.or(e.by) });
            match &e.expression {
                Some(code) => w["expression"] = code.clone().into(),
                None => {
                    w["node"] = e.node.clone().into();
                    w["property"] = e.property.clone().into();
                }
            }
            w
        })
        .collect();
    let mut play = json!({
        "ticks": test.ticks, "events": events(&test.input)?, "watch": watched, "shots": shots,
    });
    if pictures && how.clip {
        play["record"] = json!({ "every": CLIP_EVERY, "width": CLIP_WIDTH });
    }
    let options = Run {
        mode: if pictures { Mode::Hidden } else { Mode::Headless },
        size: test.size,
        scene: test.scene.clone(),
        seed: Some(test.seed),
        fixed_fps: Some(fps),
        flight: false,
        sound: false,
        play: Some(play),
    };
    let (ended, end) = std::sync::mpsc::channel();
    let (session, _) = Session::start(godot, game, &options, move |event| {
        if let GameEvent::Exited { message } = event {
            let _ = ended.send(message);
        }
    })?;
    let from_game = session.listen();
    let _shown = shown_as.filter(|_| pictures).map(|who| games().show_test(game, session.clone(), who, &test.name));
    // Ten times slower than real time is a game that hangs.
    let deadline = Instant::now()
        + Duration::from_secs(60)
        + Duration::from_secs_f64(f64::from(test.ticks) / f64::from(fps) * 10.0);
    let mut seen: Vec<Seen> = test.expect.iter().map(|_| Seen { result: None }).collect();
    let mut values: Vec<Json> = vec![Json::Null; watch.len()];
    let mut clip = Clip::new(&test.name, fps);
    let mut kept: Vec<(u32, Vec<u8>)> = Vec::new();
    let mut ticks = 0;
    let end_state = loop {
        if cancel.is_cancelled() {
            session.stop();
            return Err(IdeError::cancelled());
        }
        if Instant::now() > deadline {
            session.stop();
            return Err(IdeError::unavailable(format!("\"{}\" hangs: it stopped at tick {ticks}.", test.name)));
        }
        match from_game.recv_timeout(Duration::from_millis(100)) {
            Ok(Sent::Value { index, tick, value }) => {
                let Some((i, e)) = watch.get(index) else { continue };
                ticks = ticks.max(tick);
                if let (Some(before), Some(now)) = (values[index].as_f64(), value.as_f64())
                    && before != now
                {
                    let by = show(&json!(now - before));
                    clip.mark(tick, if now > before { format!("+{by}") } else { by }, None);
                }
                values[index] = value;
                if e.by.is_some() && seen[*i].result.is_none() && judge(e, &values[index]).is_ok() {
                    seen[*i].result = Some((Outcome::Passed, show(&values[index]), tick));
                }
            }
            Ok(Sent::Shot { tick, png }) => kept.push((tick, png)),
            Ok(Sent::Frame { tick, width, height, jpg }) => clip.add(tick, width, height, jpg),
            Ok(Sent::Played { state, ran }) => {
                ticks = ran;
                break state;
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                let why = end.recv_timeout(Duration::from_secs(4)).unwrap_or_else(|_| "The game ended.".into());
                return Err(IdeError::unavailable(format!("\"{}\" ended at tick {ticks}: {why}", test.name)));
            }
        }
    };
    let log = session.log(200);
    let about = session.about();
    session.stop();

    for (index, (i, e)) in watch.iter().enumerate() {
        if seen[*i].result.is_none() {
            let moment = e.at.or(e.by).unwrap_or_default();
            seen[*i].result = Some(match judge(e, &values[index]) {
                Ok(()) => (Outcome::Passed, show(&values[index]), moment),
                Err(why) => (Outcome::Failed, why, moment),
            });
        }
    }
    for (i, e) in test.expect.iter().enumerate() {
        let (Some(name), Some(at)) = (&e.picture, e.at) else { continue };
        seen[i].result = Some(match kept.iter().find(|(tick, _)| *tick == at) {
            None => (Outcome::NotRun, NO_PICTURES.into(), at),
            Some((_, png)) => compare(&game.join(name), png, e.tolerance.unwrap_or(0.01), how.update, at)?,
        });
    }
    let checks = gather(&test.expect, &seen);
    for c in &checks {
        if let (Outcome::Failed, Some(tick)) = (c.outcome, c.tick) {
            clip.mark(tick, c.note.clone(), Some(false));
        }
    }
    clip.checks = json!(checks);
    clip.finish(ticks, json!(test.input));
    let no_clip = (how.clip && !pictures).then(|| NO_PICTURES.to_owned());
    Ok(Report {
        name: test.name.clone(),
        checks,
        ticks,
        ticks_per_second: fps,
        end_state,
        engine: about["engine"].as_str().unwrap_or_default().to_owned(),
        scene: about["scene"].as_str().unwrap_or_default().to_owned(),
        seed: test.seed,
        log,
        clip: (how.clip && pictures).then_some(clip),
        pictures: kept,
        no_clip,
    })
}

fn compare(path: &Path, png: &[u8], tolerance: f64, update: bool, at: u32) -> IdeResult<(Outcome, String, u32)> {
    if update {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(path, png)?;
        return Ok((
            Outcome::NotRun,
            "Kept as the picture to compare with; look at it before you rely on it.".into(),
            at,
        ));
    }
    let Ok(want) = std::fs::read(path) else {
        return Ok((Outcome::NotRun, "There is no picture to compare with yet.".into(), at));
    };
    let off = difference(&want, png)?;
    let part = format!("{:.1}% of the picture differs", off * 100.0);
    Ok(if off <= tolerance {
        (Outcome::Passed, part, at)
    } else {
        (Outcome::Failed, format!("{part}, {:.1}% is allowed", tolerance * 100.0), at)
    })
}

/// One line per check: failed if any of its expectations failed, passed only if all of them did.
fn gather(expect: &[Expect], seen: &[Seen]) -> Vec<Checked> {
    let mut out: Vec<Checked> = Vec::new();
    for (e, s) in expect.iter().zip(seen) {
        let (outcome, note, tick) = s.result.clone().unwrap_or((Outcome::NotRun, String::new(), 0));
        let next = Checked { check: e.check.clone(), outcome, note, tick: Some(tick) };
        let worse = |o: Outcome| match o {
            Outcome::Passed => 0,
            Outcome::NotRun => 1,
            Outcome::Failed => 2,
        };
        match out.iter_mut().find(|c| c.check == e.check) {
            Some(c) if worse(next.outcome) > worse(c.outcome) => *c = next,
            Some(_) => {}
            None => out.push(next),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const FILE: &str = include_str!("../../../fixtures/godot-csharp/playtests/three-coins.play.json");

    #[test]
    fn the_fixtures_test_reads_and_writes_back() {
        let test = PlayTest::parse(FILE).unwrap();
        assert_eq!((test.name.as_str(), test.seed, test.input.len(), test.expect.len()), ("Three coins", 7, 6, 4));
        assert_eq!(PlayTest::parse(&serde_json::to_string(&test).unwrap()).unwrap(), test);
    }

    #[test]
    fn a_wrong_file_says_where_and_what() {
        let wrong = |change: fn(&mut Json)| {
            let mut file: Json = serde_json::from_str(FILE).unwrap();
            change(&mut file);
            PlayTest::parse(&file.to_string()).unwrap_err().message
        };
        assert!(wrong(|f| f["input"][1]["key"] = "W".into()).contains("Input 2: \"W\" is not a key"));
        assert!(wrong(|f| f["input"][0]["action"] = "jump".into()).contains("exactly one"));
        assert!(wrong(|f| f["expect"][0]["at"] = 999.into()).contains("Expectation 1: it is after the end"));
        assert!(wrong(|f| f["expect"][0]["by"] = 5.into()).contains("either \"at\" or \"by\""));
        assert!(wrong(|f| f["expect"][0]["equals"] = Json::Null).contains("say what the value must be"));
        assert!(wrong(|f| f["expects"] = 1.into()).contains("unknown field"));
        assert!(wrong(|f| f["expect"][0] = json!({"check": "x", "at": 1, "picture": "../a.png"})).contains("inside"));
    }

    #[test]
    fn a_release_comes_before_a_press_of_the_same_tick() {
        let press = |at, hold, key: &str| Press { at, hold: Some(hold), key: Some(key.into()), ..Press::default() };
        let events = events(&[press(5, 5, "KeyA"), press(10, 2, "KeyA")]).unwrap();
        let order: Vec<_> =
            events.iter().map(|e| (e["at"].as_u64().unwrap(), e["pressed"].as_bool().unwrap())).collect();
        assert_eq!(order, [(5, true), (10, false), (10, true), (12, false)]);
    }

    #[test]
    fn recorded_input_becomes_a_test_that_plays_the_same() {
        let input = vec![
            Press { at: 3, hold: Some(40), key: Some("KeyD".into()), ..Press::default() },
            Press { at: 10, hold: Some(2), mouse: Some("left".into()), to: Some((0.25, 0.5)), ..Press::default() },
            Press { at: 20, hold: Some(6), pad: Some("a".into()), ..Press::default() },
            Press { at: 30, hold: Some(5), stick: Some("leftX".into()), value: Some(-0.5), ..Press::default() },
        ];
        let again = presses(&events(&input).unwrap(), 0, 100);
        // A click also moves the mouse there.
        let kept: Vec<_> = again.into_iter().filter(|p| p.to.is_none() || p.mouse.is_some()).collect();
        assert_eq!(kept, input);
        let held = presses(&[json!({"type": "key", "key": 68, "pressed": true, "at": 110})], 100, 150);
        assert_eq!((held[0].at, held[0].hold), (10, Some(40)));
    }

    #[test]
    fn values_are_judged_with_their_tolerance() {
        let expect = |f: fn(&mut Expect)| {
            let mut e = Expect::default();
            f(&mut e);
            e
        };
        assert!(judge(&expect(|e| e.equals = Some(json!(30))), &json!(30.0)).is_ok());
        assert_eq!(judge(&expect(|e| e.equals = Some(json!(30))), &json!(12)).unwrap_err(), "12, expected 30");
        let near = expect(|e| {
            e.equals = Some(json!([1.0, 0.0]));
            e.tolerance = Some(0.1);
        });
        assert!(judge(&near, &json!([1.05, -0.05])).is_ok());
        assert!(judge(&near, &json!([1.2, 0.0])).is_err());
        assert!(judge(&expect(|e| e.at_least = Some(3.0)), &json!("x")).unwrap_err().contains("not a number"));
        assert!(judge(&Expect::default(), &json!({"$missing": "Player"})).unwrap_err().contains("Player"));
        assert!(judge(&Expect::default(), &json!(true)).is_ok());
    }

    #[test]
    fn a_check_passes_only_when_all_it_expects_holds() {
        let e = |check: &str| Expect { check: check.into(), ..Expect::default() };
        let s = |o| Seen { result: Some((o, String::new(), 1)) };
        let out = gather(&[e("a"), e("a"), e("b")], &[s(Outcome::Passed), s(Outcome::Failed), s(Outcome::NotRun)]);
        assert_eq!(out.iter().map(|c| c.outcome).collect::<Vec<_>>(), [Outcome::Failed, Outcome::NotRun]);
    }

    #[test]
    fn pictures_differ_by_the_part_that_changed() {
        let png = |red: u32| {
            let picture = image::RgbImage::from_fn(10, 10, |x, _| image::Rgb([if x < red { 255 } else { 0 }, 0, 0]));
            let mut out = std::io::Cursor::new(Vec::new());
            picture.write_to(&mut out, image::ImageFormat::Png).unwrap();
            out.into_inner()
        };
        assert_eq!(difference(&png(5), &png(5)).unwrap(), 0.0);
        assert!((difference(&png(5), &png(6)).unwrap() - 0.1).abs() < 1e-9);
    }
}
