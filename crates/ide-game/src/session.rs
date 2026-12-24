//! One running game: the child process and its debugger connection.

use crate::input::GameInput;
use crate::wire::{self, Message, Value};
use ide_core::{IdeError, IdeResult};
use serde::Serialize;
use serde_json::{Value as Json, json};
use specta::Type;
use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, mpsc};
use std::time::{Duration, Instant};

/// A first launch compiles shaders and is checked by the system, so it can be slow.
/// An embedded window has its size by then.
const SETTLES: Duration = Duration::from_secs(5);
const START_TIMEOUT: Duration = Duration::from_secs(60);
const SCREENSHOT_TIMEOUT: Duration = Duration::from_secs(10);
/// How long a game that closed its connection gets to exit.
const EXIT_GRACE: Duration = Duration::from_secs(3);
/// Longer messages than Godot's own buffer holds are damage.
const MAX_MESSAGE: usize = 8 << 20;
const ERROR_LINES: usize = 20;
const LOG_LINES: usize = 1000;
/// The bridge answers within a frame unless the call itself takes time.
const ASK_TIMEOUT: Duration = Duration::from_secs(15);
/// Runs inside the game as its main loop; see the head of the file.
const BRIDGE: &str = include_str!("bridge.gd");

/// How a run draws.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    /// Into a layer another process shows (macOS): answers its Core Animation context.
    Embedded,
    /// Pictures come from the bridge only. On macOS no window exists; elsewhere it lies off the screen.
    Hidden,
    /// No pictures at all, on any machine.
    Headless,
}

/// What to start and how.
#[derive(Clone, Debug)]
pub struct Run {
    pub mode: Mode,
    /// The picture's size in pixels.
    pub size: (u32, u32),
    /// The scene to open; the project's main scene when `None`.
    pub scene: Option<String>,
    /// Seeds the engine's random numbers before the scene is made.
    pub seed: Option<i64>,
    /// Frames of a fixed length, as fast as they can be made: play tests.
    pub fixed_fps: Option<u32>,
    /// Keeps the last 60 seconds: pictures, input and state.
    pub flight: bool,
    pub sound: bool,
    /// Input and watched values from the first tick on (`play::run`); `Sent::Played` ends it.
    pub play: Option<Json>,
}

impl Default for Run {
    fn default() -> Self {
        Self {
            mode: Mode::Hidden,
            size: (1280, 720),
            scene: None,
            seed: None,
            fixed_fps: None,
            flight: true,
            sound: false,
            play: None,
        }
    }
}

/// What the bridge answered: a value, and the picture of calls that make one.
#[derive(Clone, Debug, PartialEq)]
pub struct Answer {
    pub value: Json,
    pub picture: Option<Vec<u8>>,
}

/// What the bridge sends by itself during a recording or a play test. Ticks count from its start.
#[derive(Clone, Debug, PartialEq)]
pub enum Sent {
    /// The `watch`ed value `index` changed.
    Value { index: usize, tick: u32, value: Json },
    /// A PNG asked for at this tick.
    Shot { tick: u32, png: Vec<u8> },
    /// A small JPEG of a recording.
    Frame { tick: u32, width: u32, height: u32, jpg: Vec<u8> },
    /// The whole of [`Run::play`] ran.
    Played { state: String, ran: u32 },
}

/// A line the game printed or an error it raised.
#[derive(Clone, Debug, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LogLine {
    pub text: String,
    pub error: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Type)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum GameEvent {
    /// Lines the game printed or errors it raised.
    Output { text: String, error: bool },
    /// The game ended by itself (quit or crashed); not sent for [`Session::stop`].
    Exited { message: String },
}

type Shots = Mutex<HashMap<i64, mpsc::Sender<PathBuf>>>;

pub struct Session {
    stream: Mutex<TcpStream>,
    child: Mutex<Child>,
    watcher: Mutex<Option<Watcher>>,
    shots: Shots,
    next: AtomicI64,
    stopped: AtomicBool,
    secret: String,
    waiting: Mutex<HashMap<i64, mpsc::Sender<IdeResult<Answer>>>>,
    sink: Mutex<Option<mpsc::Sender<Sent>>>,
    /// What a run with [`Run::play`] sent before anyone listened.
    early: Mutex<Option<mpsc::Receiver<Sent>>>,
    log: Mutex<VecDeque<LogLine>>,
    about: Mutex<Json>,
    paused: AtomicBool,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn read_message(stream: &mut TcpStream) -> std::io::Result<Option<Message>> {
    let mut length = [0; 4];
    stream.read_exact(&mut length)?;
    let length = u32::from_le_bytes(length) as usize;
    if length > MAX_MESSAGE {
        return Err(std::io::Error::other("message too long"));
    }
    let mut body = vec![0; length];
    stream.read_exact(&mut body)?;
    Ok(wire::decode(&body))
}

/// Waits for the connection of process `pid`; another local program that connects first is dropped.
fn accept(listener: &TcpListener, child: &mut Child, deadline: Instant) -> IdeResult<TcpStream> {
    let io = |e: std::io::Error| IdeError::internal(format!("game connection: {e}"));
    listener.set_nonblocking(true).map_err(io)?;
    loop {
        if let Some(status) = child.try_wait().map_err(io)? {
            return Err(IdeError::unavailable(format!("Godot ended before the game started ({status}).")));
        }
        if Instant::now() > deadline {
            return Err(IdeError::unavailable("The game did not start in time."));
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                stream.set_nonblocking(false).map_err(io)?;
                stream.set_nodelay(true).map_err(io)?;
                stream.set_read_timeout(Some(Duration::from_secs(5))).map_err(io)?;
                let first = read_message(&mut stream).ok().flatten();
                let named = first.filter(|m| m.name == "set_pid").and_then(|m| m.args.first()?.as_int());
                if named == Some(child.id().into()) {
                    return Ok(stream);
                }
                tracing::warn!("a program other than the game connected to its debugger port");
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(20)),
            Err(e) => return Err(io(e)),
        }
    }
}

/// What an `output` or `error` message says.
fn output_events(message: &Message) -> Vec<GameEvent> {
    match (message.name.as_str(), message.args.as_slice()) {
        ("output", [Value::Strings(texts), Value::Ints(kinds)]) => texts
            .iter()
            .zip(kinds)
            // 1 is an error, which also arrives as an `error` message with its source.
            .filter(|(_, kind)| **kind != 1)
            .map(|(text, _)| GameEvent::Output { text: text.trim_end().to_owned(), error: false })
            .collect(),
        // Hour, minute, second, millisecond, file, function, line, error, description, is a warning.
        ("error", [_, _, _, _, file, _, line, error, description, warning, ..]) => {
            let description = description.as_str().filter(|d| !d.is_empty());
            let text = description.or(error.as_str()).unwrap_or_default();
            let at = match (file.as_str(), line.as_int()) {
                (Some(file), Some(line)) if !file.is_empty() => format!(" ({file}:{line})"),
                _ => String::new(),
            };
            vec![GameEvent::Output { text: format!("{text}{at}"), error: *warning != Value::Bool(true) }]
        }
        _ => Vec::new(),
    }
}

/// An embedded window has no size for its first frames, and Godot complains that it can't scale to
/// that: nothing of the game's, so nobody should look for it there.
fn sizeless(message: &Message) -> bool {
    let has = |what: &str| message.args.iter().any(|a| a.as_str().is_some_and(|text| text.contains(what)));
    message.name == "error" && has("transform_2d.cpp") && has("det == 0")
}

/// The picture a `game_view:get_screenshot` answer names: only a file Godot's screenshot makes.
fn shot(message: &Message) -> Option<(i64, PathBuf)> {
    let [id, _, _, path] = message.args.as_slice() else { return None };
    let path = PathBuf::from(path.as_str()?);
    let name = path.file_name()?.to_str()?;
    let ours = name.starts_with("scr-") && name.ends_with(".png") && path.starts_with(std::env::temp_dir());
    ours.then_some((id.as_int()?, path))
}

/// A message of the bridge; `None` for one that isn't, or that doesn't know the run's secret.
fn from_bridge<'a>(message: &'a Message, secret: &str) -> Option<(&'a str, &'a [Value])> {
    let name = message.name.strip_prefix("openidea:")?;
    let (first, rest) = message.args.split_first()?;
    (first.as_str() == Some(secret)).then_some((name, rest))
}

fn sent(name: &str, args: &[Value]) -> Option<Sent> {
    let number = |v: &Value| v.as_int().and_then(|n| u32::try_from(n).ok());
    Some(match (name, args) {
        ("value", [index, tick, Value::Str(value)]) => Sent::Value {
            index: number(index)? as usize,
            tick: number(tick)?,
            value: serde_json::from_str(value).ok()?,
        },
        ("shot", [tick, Value::Bytes(png)]) => Sent::Shot { tick: number(tick)?, png: png.clone() },
        ("frame", [tick, width, height, Value::Bytes(jpg)]) => {
            Sent::Frame { tick: number(tick)?, width: number(width)?, height: number(height)?, jpg: jpg.clone() }
        }
        ("played", [ran, Value::Str(state)]) => Sent::Played { ran: number(ran)?, state: state.clone() },
        _ => return None,
    })
}

/// The answer to one call: its id and what it says.
fn answer(args: &[Value]) -> Option<(i64, IdeResult<Answer>)> {
    let (id, text, picture) = match args {
        [Value::Int(id), Value::Str(text)] => (*id, text, None),
        [Value::Int(id), Value::Str(text), Value::Bytes(picture)] => (*id, text, Some(picture.clone())),
        _ => return None,
    };
    let mut value: Json = serde_json::from_str(text).ok()?;
    if let Some(error) = value.get("$error").and_then(Json::as_str) {
        return Some((id, Err(IdeError::invalid(error))));
    }
    if picture.is_none() {
        value = value.get_mut("value").map(Json::take).unwrap_or_default();
    }
    Some((id, Ok(Answer { value, picture })))
}

/// The bridge on disk, where only this user reads it; each build of the IDE has its own.
fn bridge_file() -> IdeResult<tempfile::TempDir> {
    let write = || {
        let dir = tempfile::Builder::new().prefix("openidea-game-").tempdir()?;
        std::fs::write(dir.path().join("bridge.gd"), BRIDGE)?;
        Ok(dir)
    };
    write().map_err(|e: std::io::Error| IdeError::internal(format!("game bridge: {e}")))
}

/// Ends the game when the IDE goes away without stopping it (a crash, a force quit): a shell that
/// waits on a pipe only the IDE holds open. Dropped once the game ended, as its id may be reused.
struct Watcher(Child);

impl Watcher {
    fn new(game: u32) -> Option<Self> {
        if !cfg!(unix) {
            return None;
        }
        let mut command = Command::new("/bin/sh");
        command
            .args(["-c", "read -r _; kill -9 \"$1\"", "openidea-game-watcher", &game.to_string()])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        ide_core::process::own_group(&mut command);
        command.spawn().ok().map(Self)
    }
}

impl Drop for Watcher {
    fn drop(&mut self) {
        // Killed before its pipe closes, so it never acts on a game that already ended.
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

impl Session {
    /// Starts the game in `game` with `godot`. Blocks until its bridge answers and, in
    /// [`Mode::Embedded`], until it shares its picture; then answers the Core Animation context
    /// that holds it.
    pub fn start(
        godot: &Path,
        game: &Path,
        run: &Run,
        on_event: impl Fn(GameEvent) + Send + 'static,
    ) -> IdeResult<(Arc<Self>, Option<u32>)> {
        let io = |e: std::io::Error| IdeError::internal(format!("start the game: {e}"));
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(io)?;
        let port = listener.local_addr().map_err(io)?.port();
        let bridge = bridge_file()?;
        let secret = uuid::Uuid::new_v4().simple().to_string();
        let options = json!({ "secret": secret, "scene": run.scene, "seed": run.seed, "flight": run.flight, "size": [run.size.0, run.size.1] });
        if let Some(play) = &run.play {
            std::fs::write(bridge.path().join("play.json"), play.to_string()).map_err(io)?;
        }
        // The game's own renderer and window rules differ per system: only macOS draws without a window.
        let layered = cfg!(target_os = "macos") && run.mode != Mode::Headless;
        if run.mode == Mode::Embedded && !layered {
            return Err(IdeError::unavailable("Only macOS can show the game's own picture in the tab."));
        }
        let mut command = Command::new(godot);
        command
            .arg("--path")
            .arg(game)
            .args(["--remote-debug", &format!("tcp://127.0.0.1:{port}")])
            .arg("--script")
            .arg(bridge.path().join("bridge.gd"))
            .args(["--resolution", &format!("{}x{}", run.size.0, run.size.1)]);
        match run.mode {
            Mode::Headless => command.arg("--headless"),
            // Godot requires a parent window's id here and doesn't use it on macOS.
            _ if layered => command.args(["--embedded", "--wid", "1", "--editor-pid", &std::process::id().to_string()]),
            _ => command.args(["--windowed", "--position", "-20000,-20000"]),
        };
        if let Some(fps) = run.fixed_fps {
            command.args(["--disable-vsync", "--fixed-fps", &fps.to_string()]);
        }
        if !run.sound && run.mode != Mode::Headless {
            command.args(["--audio-driver", "Dummy"]);
        }
        command
            .current_dir(game)
            .env("PATH", ide_core::tool_path::search_path_in(game))
            .env("OPENIDEA_GAME", options.to_string())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        ide_core::process::own_group(ide_core::process::prepare(&mut command));
        let mut child = command.spawn().map_err(io)?;
        let watcher = Watcher::new(child.id());
        let tail = Arc::new(Mutex::new(VecDeque::new()));
        if let Some(stderr) = child.stderr.take() {
            let tail = tail.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    let mut tail = lock(&tail);
                    if tail.len() == ERROR_LINES {
                        tail.pop_front();
                    }
                    tail.push_back(line);
                }
            });
        }
        let printed = tail.clone();
        let last_errors = move || lock(&tail).iter().cloned().collect::<Vec<_>>().join("\n");
        let deadline = Instant::now() + START_TIMEOUT;
        let connected = accept(&listener, &mut child, deadline).and_then(|stream| {
            stream.set_read_timeout(None).map_err(io)?;
            Ok((stream.try_clone().map_err(io)?, stream))
        });
        let (mut reader, stream) = match connected {
            Ok(streams) => streams,
            Err(error) => {
                ide_core::process::kill_tree(&mut child);
                return Err(IdeError::unavailable(format!("{}\n{}", error.message, last_errors()).trim()));
            }
        };
        let (sink, early) = run.play.as_ref().map(|_| mpsc::channel()).unzip();
        let session = Arc::new(Self {
            stream: Mutex::new(stream),
            child: Mutex::new(child),
            watcher: Mutex::new(watcher),
            shots: Mutex::default(),
            next: AtomicI64::new(1),
            stopped: AtomicBool::new(false),
            secret,
            waiting: Mutex::default(),
            sink: Mutex::new(sink),
            early: Mutex::new(early),
            log: Mutex::default(),
            about: Mutex::default(),
            paused: AtomicBool::new(false),
        });
        let (context, shared) = mpsc::channel();
        let (hello, ready) = mpsc::channel();
        // The game runs without them, and nothing else says why something is not there.
        for text in crate::build::not_imported(game) {
            let event = GameEvent::Output { text, error: true };
            session.keep(&event);
            on_event(event);
        }
        let game = session.clone();
        let started = Instant::now();
        std::thread::spawn(move || {
            while let Ok(message) = read_message(&mut reader) {
                let Some(message) = message else { continue };
                match message.name.as_str() {
                    "game_view:set_context_id" => {
                        if let Some(id) = message.args.first().and_then(Value::as_int) {
                            let _ = context.send(id as u32);
                        }
                    }
                    "game_view:get_screenshot" => {
                        if let Some((id, path)) = shot(&message)
                            && let Some(tx) = lock(&game.shots).remove(&id)
                        {
                            let _ = tx.send(path);
                        }
                    }
                    // Stopped at a script error: nothing here can step, so it goes on.
                    "debug_enter" => drop(game.send("continue", vec![])),
                    name if name.starts_with("openidea:") => match from_bridge(&message, &game.secret) {
                        Some(("hello", [Value::Str(about)])) => {
                            *lock(&game.about) = serde_json::from_str(about).unwrap_or_default();
                            let _ = hello.send(());
                        }
                        Some(("answer", args)) => {
                            if let Some((id, answer)) = answer(args)
                                && let Some(tx) = lock(&game.waiting).remove(&id)
                            {
                                let _ = tx.send(answer);
                            }
                        }
                        Some((name, args)) => {
                            if let (Some(sent), Some(sink)) = (sent(name, args), &*lock(&game.sink)) {
                                let _ = sink.send(sent);
                            }
                        }
                        None => tracing::warn!("a game message without this run's secret was dropped"),
                    },
                    _ => {
                        if layered && started.elapsed() < SETTLES && sizeless(&message) {
                            continue;
                        }
                        for event in output_events(&message) {
                            game.keep(&event);
                            on_event(event);
                        }
                    }
                }
            }
            lock(&game.shots).clear();
            lock(&game.waiting).clear();
            lock(&game.sink).take();
            let status = game.reap();
            if !game.stopped.load(Ordering::Acquire) {
                let message = match status {
                    Ok(status) if status.success() => "The game quit.".to_owned(),
                    Ok(status) => format!("The game ended unexpectedly ({status}).\n{}", last_errors()),
                    Err(error) => format!("The game ended: {error}"),
                };
                on_event(GameEvent::Exited { message: message.trim().to_owned() });
            }
        });
        // A script error is told, and the game goes on: stopping at each takes a moment every time.
        let _ = session.send("set_ignore_error_breaks", vec![Value::Bool(true)]);
        // The Game tab lays its game out itself; nobody does that for one out of sight.
        if layered && run.mode == Mode::Hidden {
            let _ = session.set_display(1.0, 1);
            let _ = session.resize(run.size.0 as i32, run.size.1 as i32);
        }
        let left = || deadline.saturating_duration_since(Instant::now());
        let context = ready.recv_timeout(left()).map(|()| None).and_then(|none| match run.mode {
            Mode::Embedded => shared.recv_timeout(left()).map(Some),
            _ => Ok(none),
        });
        match context {
            Ok(context) => Ok((session, context)),
            Err(_) => {
                let mut said: Vec<String> = lock(&session.log).iter().map(|l| l.text.clone()).collect();
                said.extend(lock(&printed).iter().cloned());
                let said = said.join("\n");
                session.stop();
                Err(IdeError::unavailable(format!("The game did not start in time.\n{said}").trim()))
            }
        }
    }

    fn keep(&self, event: &GameEvent) {
        if let GameEvent::Output { text, error } = event {
            let mut log = lock(&self.log);
            if log.len() == LOG_LINES {
                log.pop_front();
            }
            log.push_back(LogLine { text: text.clone(), error: *error });
        }
    }

    /// The last `limit` lines it printed, oldest first.
    pub fn log(&self, limit: usize) -> Vec<LogLine> {
        let log = lock(&self.log);
        log.iter().skip(log.len().saturating_sub(limit)).cloned().collect()
    }

    /// What the bridge said about the run: engine, ticks a second, scene, whether it draws.
    pub fn about(&self) -> Json {
        lock(&self.about).clone()
    }

    pub fn running(&self) -> bool {
        !self.stopped.load(Ordering::Acquire) && lock(&self.child).try_wait().is_ok_and(|s| s.is_none())
    }

    /// Asks the bridge inside the game (`bridge.gd`, `_call`). Blocks.
    pub fn ask(&self, method: &str, args: &Json) -> IdeResult<Answer> {
        self.ask_within(method, args, ASK_TIMEOUT)
    }

    pub fn ask_within(&self, method: &str, args: &Json, wait: Duration) -> IdeResult<Answer> {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        lock(&self.waiting).insert(id, tx);
        let call = vec![
            Value::Str(self.secret.clone()),
            Value::Int(id),
            Value::Str(method.into()),
            Value::Str(if args.is_null() { "{}".into() } else { args.to_string() }),
        ];
        let answer = self.send("openidea:call", call).and_then(|()| {
            rx.recv_timeout(wait).map_err(|e| match e {
                mpsc::RecvTimeoutError::Timeout => IdeError::unavailable(
                    "The game didn't answer in time. Its output says whether an error stopped the call.",
                ),
                mpsc::RecvTimeoutError::Disconnected => IdeError::unavailable("The game ended."),
            })?
        });
        lock(&self.waiting).remove(&id);
        answer
    }

    /// Where the bridge's frames, pictures and watched values go; an earlier receiver ends.
    pub fn listen(&self) -> mpsc::Receiver<Sent> {
        if let Some(early) = lock(&self.early).take() {
            return early;
        }
        let (tx, rx) = mpsc::channel();
        *lock(&self.sink) = Some(tx);
        rx
    }

    /// Stands the whole game still, or lets it go on. The engine does it, so nodes that go on
    /// while the game pauses itself stand still too.
    pub fn pause(&self, on: bool) -> IdeResult<()> {
        self.send("scene:suspend_changed", vec![Value::Bool(on)])?;
        self.paused.store(on, Ordering::Release);
        Ok(())
    }

    pub fn paused(&self) -> bool {
        self.paused.load(Ordering::Acquire)
    }

    /// Lets a game that stands still run `ticks` physics ticks; answers the tick it reached.
    pub fn step(&self, ticks: u32) -> IdeResult<i64> {
        if !self.paused() {
            self.pause(true)?;
        }
        let now = || self.ask("time", &Json::Null).map(|a| a.value["tick"].as_i64().unwrap_or_default());
        let mut at = now()?;
        let end = at + i64::from(ticks);
        let deadline = Instant::now() + ASK_TIMEOUT + Duration::from_millis(50) * ticks;
        while at < end {
            if Instant::now() > deadline {
                return Err(IdeError::unavailable("The game doesn't go on: it may still be opening its scene."));
            }
            self.send("scene:next_frame", vec![])?;
            at = now()?;
        }
        Ok(at)
    }

    /// The status of a game whose connection closed; one that doesn't exit by itself is ended.
    /// Never waits with the child locked, so [`Session::stop`] can always reach it.
    fn reap(&self) -> std::io::Result<std::process::ExitStatus> {
        let deadline = Instant::now() + EXIT_GRACE;
        loop {
            {
                let mut child = lock(&self.child);
                if let Some(status) = child.try_wait()? {
                    lock(&self.watcher).take();
                    return Ok(status);
                }
                if Instant::now() > deadline {
                    ide_core::process::kill_tree(&mut child);
                }
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn send(&self, name: &str, args: Vec<Value>) -> IdeResult<()> {
        let ended = || IdeError::unavailable("The game isn't running.");
        // The first write to a connection that just closed can still succeed.
        if self.stopped.load(Ordering::Acquire) {
            return Err(ended());
        }
        lock(&self.stream).write_all(&wire::encode(name, args)).map_err(|_| ended())
    }

    /// Tells the game how the screen it shows on scales: `scale` pixels to a point.
    pub fn set_display(&self, scale: f32, display: u32) -> IdeResult<()> {
        let mut state = Vec::with_capacity(32);
        [scale, 72.0 * scale, scale].iter().for_each(|v| state.extend(v.to_le_bytes()));
        state.extend(display.to_le_bytes());
        [1.0f64, 1.0].iter().for_each(|v| state.extend(v.to_le_bytes()));
        self.send("embed:ds_state", vec![Value::Bytes(state)])
    }

    /// Resizes the game's picture, in pixels.
    pub fn resize(&self, width: i32, height: i32) -> IdeResult<()> {
        self.send("embed:window_size", vec![Value::Vector2i(width.max(1), height.max(1))])
    }

    pub fn input(&self, input: &GameInput) -> IdeResult<()> {
        match input.encode() {
            Some(bytes) => self.send("embed:event", vec![Value::Bytes(bytes)]),
            None => Ok(()),
        }
    }

    /// The game got or lost the keyboard; losing it releases the keys it holds.
    pub fn focus(&self, focused: bool) -> IdeResult<()> {
        // `Node` notifications application focus in / out, then the window's own events.
        self.send("embed:notification", vec![Value::Int(if focused { 2016 } else { 2017 })])?;
        self.send("embed:win_event", vec![Value::Int(if focused { 2 } else { 3 })])
    }

    /// The game's current frame, as a PNG. Blocks until the game drew it.
    pub fn screenshot(&self) -> IdeResult<Vec<u8>> {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        lock(&self.shots).insert(id, tx);
        let answer = self.send("scene:rq_screenshot", vec![Value::Int(id)]).and_then(|()| {
            rx.recv_timeout(SCREENSHOT_TIMEOUT).map_err(|_| IdeError::unavailable("The game didn't answer."))
        });
        lock(&self.shots).remove(&id);
        let path = answer?;
        let picture = std::fs::read(&path).map_err(|e| IdeError::internal(format!("screenshot: {e}")));
        let _ = std::fs::remove_file(&path);
        picture
    }

    /// Ends the game and everything it started.
    pub fn stop(&self) {
        if !self.stopped.swap(true, Ordering::AcqRel) {
            ide_core::process::kill_tree(&mut lock(&self.child));
            let _ = lock(&self.stream).shutdown(std::net::Shutdown::Both);
        }
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn the_game_ends_with_an_ide_that_went_away_but_not_with_a_finished_watch() {
        let game = || Command::new("/bin/sleep").arg("30").spawn().unwrap();
        let mut left = game();
        let mut watcher = Watcher::new(left.id()).unwrap();
        // What the system does with the pipe when the IDE is killed.
        drop(watcher.0.stdin.take());
        assert!(!left.wait().unwrap().success());

        let mut kept = game();
        drop(Watcher::new(kept.id()));
        std::thread::sleep(Duration::from_millis(100));
        assert!(kept.try_wait().unwrap().is_none());
        kept.kill().unwrap();
        kept.wait().unwrap();
    }

    #[test]
    fn output_keeps_prints_and_places_errors() {
        let prints = Message {
            name: "output".into(),
            args: vec![Value::Strings(vec!["Coin 1/8\n".into(), "dup".into()]), Value::Ints(vec![0, 1])],
        };
        assert_eq!(output_events(&prints), [GameEvent::Output { text: "Coin 1/8".into(), error: false }]);
        let mut args: Vec<Value> = (0..4).map(Value::Int).collect();
        args.extend([Value::Str("Player.cs".into()), Value::Str("_Process".into()), Value::Int(7)]);
        args.extend([Value::Str("NullReference".into()), Value::Str(String::new()), Value::Bool(false), Value::Int(0)]);
        let error = Message { name: "error".into(), args };
        let text = "NullReference (Player.cs:7)".to_owned();
        assert_eq!(output_events(&error), [GameEvent::Output { text, error: true }]);
    }

    #[test]
    fn a_screenshot_is_only_read_from_the_temp_folder() {
        let named = |path: PathBuf| Message {
            name: String::new(),
            args: vec![Value::Int(1), Value::Int(1), Value::Int(1), Value::Str(path.display().to_string())],
        };
        let good = std::env::temp_dir().join("scr-1.png");
        assert_eq!(shot(&named(good.clone())), Some((1, good)));
        assert_eq!(shot(&named("/etc/scr-1.png".into())), None);
        assert_eq!(shot(&named(std::env::temp_dir().join("notes.png"))), None);
    }

    /// Needs Godot 4.8 (.NET) and the .NET SDK: `OPENIDEA_GODOT=<executable> cargo test -p ide-game -- --ignored`.
    #[test]
    #[ignore = "needs Godot with C# support"]
    fn the_csharp_fixture_runs_steers_and_stops() {
        let godot = PathBuf::from(std::env::var_os("OPENIDEA_GODOT").expect("OPENIDEA_GODOT"));
        let game = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/godot-csharp");
        crate::build::build(&game, &crate::build::csharp_project(&game).unwrap()).unwrap();
        let (tx, rx) = mpsc::channel();
        let run = Run { mode: Mode::Embedded, size: (640, 360), ..Run::default() };
        let (session, context) = Session::start(&godot, &game, &run, move |e| drop(tx.send(e))).unwrap();
        assert_ne!(context, Some(0));
        session.set_display(2.0, 1).unwrap();
        session.resize(800, 600).unwrap();
        let wait = |want: &str| loop {
            match rx.recv_timeout(Duration::from_secs(30)).expect(want) {
                GameEvent::Output { text, .. } if text.contains(want) => break,
                _ => {}
            }
        };
        wait("Coin Run started");
        let key = |pressed| GameInput::Key {
            code: "KeyD".into(),
            text: "d".into(),
            pressed,
            repeat: false,
            modifiers: Default::default(),
        };
        session.input(&key(true)).unwrap();
        wait("Coin collected: 1/8");
        session.input(&key(false)).unwrap();
        let png = session.screenshot().unwrap();
        assert_eq!(&png[1..4], b"PNG");
        // Width and height in the header.
        assert_eq!((&png[16..20], &png[20..24]), (&800u32.to_be_bytes()[..], &600u32.to_be_bytes()[..]));
        let pid = lock(&session.child).id();
        session.stop();
        assert!(!ide_core::process::process_alive(pid));
        assert!(session.input(&key(true)).is_err());
    }
}
