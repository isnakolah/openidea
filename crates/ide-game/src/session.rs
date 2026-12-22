//! One running game: the child process and its debugger connection.

use crate::input::GameInput;
use crate::wire::{self, Message, Value};
use ide_core::{IdeError, IdeResult};
use serde::Serialize;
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
const START_TIMEOUT: Duration = Duration::from_secs(60);
const SCREENSHOT_TIMEOUT: Duration = Duration::from_secs(10);
/// How long a game that closed its connection gets to exit.
const EXIT_GRACE: Duration = Duration::from_secs(3);
/// Longer messages than Godot's own buffer holds are damage.
const MAX_MESSAGE: usize = 8 << 20;
const ERROR_LINES: usize = 20;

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
    next_shot: AtomicI64,
    stopped: AtomicBool,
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

/// The picture a `game_view:get_screenshot` answer names: only a file Godot's screenshot makes.
fn shot(message: &Message) -> Option<(i64, PathBuf)> {
    let [id, _, _, path] = message.args.as_slice() else { return None };
    let path = PathBuf::from(path.as_str()?);
    let name = path.file_name()?.to_str()?;
    let ours = name.starts_with("scr-") && name.ends_with(".png") && path.starts_with(std::env::temp_dir());
    ours.then_some((id.as_int()?, path))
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
    /// Starts the game in `game` with `godot`, drawing `size` pixels. Blocks until it shares its
    /// picture, and answers the Core Animation context that holds it.
    pub fn start(
        godot: &Path,
        game: &Path,
        size: (u32, u32),
        on_event: impl Fn(GameEvent) + Send + 'static,
    ) -> IdeResult<(Arc<Self>, u32)> {
        let io = |e: std::io::Error| IdeError::internal(format!("start the game: {e}"));
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(io)?;
        let port = listener.local_addr().map_err(io)?.port();
        let mut command = Command::new(godot);
        command
            .arg("--path")
            .arg(game)
            .arg("--embedded")
            .args(["--remote-debug", &format!("tcp://127.0.0.1:{port}")])
            // Godot requires a parent window's id here and doesn't use it on macOS.
            .args(["--wid", "1", "--editor-pid", &std::process::id().to_string()])
            .args(["--resolution", &format!("{}x{}", size.0, size.1)])
            .current_dir(game)
            .env("PATH", ide_core::tool_path::search_path_in(game))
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
        let session = Arc::new(Self {
            stream: Mutex::new(stream),
            child: Mutex::new(child),
            watcher: Mutex::new(watcher),
            shots: Mutex::default(),
            next_shot: AtomicI64::new(1),
            stopped: AtomicBool::new(false),
        });
        let (context, shared) = mpsc::channel();
        let game = session.clone();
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
                    _ => output_events(&message).into_iter().for_each(&on_event),
                }
            }
            lock(&game.shots).clear();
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
        match shared.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
            Ok(id) => Ok((session, id)),
            Err(_) => {
                session.stop();
                Err(IdeError::unavailable("The game did not share its picture in time."))
            }
        }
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
        let id = self.next_shot.fetch_add(1, Ordering::Relaxed);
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
        let (session, context) = Session::start(&godot, &game, (640, 360), move |e| drop(tx.send(e))).unwrap();
        assert_ne!(context, 0);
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
