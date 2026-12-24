//! The games this host runs: the one in the Game tab of each window and the ones agents run out
//! of sight on their own copy. Found by the game's folder, so an agent's tools reach the game of
//! its worktree and never another one's.

use crate::build;
use crate::carry::{self, Begun, Moment};
use crate::clip::Clip;
use crate::play::{self, PlayTest, Press};
use crate::session::{Answer, GameEvent, Mode, Run, Sent, Session};
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use serde_json::{Value as Json, json};
use specta::Type;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError, mpsc};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// An agent's game that nobody asked anything for this long ends.
const IDLE: Duration = Duration::from_secs(20 * 60);
/// A longer recording would not fit in memory.
const MAX_FRAMES: usize = 3000;

pub struct Game {
    pub id: u32,
    pub dir: PathBuf,
    pub session: Arc<Session>,
    /// Who may drive it: the agent session's id; empty for the person's own game.
    pub owner: String,
    /// `You`, or the title of the session that runs it.
    pub by: String,
    /// The window whose Game tab shows it.
    pub window: Option<String>,
    /// The play test that runs in it: it can be watched, and nobody drives or stops it.
    pub test: Option<String>,
    started_ms: f64,
    used: Mutex<Instant>,
    recording: Mutex<Option<(u32, mpsc::Receiver<Sent>)>>,
}

/// A running game, for the Game tab's list.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GameInfo {
    pub id: u32,
    pub dir: ide_core::IpcPath,
    /// The agent session that runs it (`AgentTask::id`); empty for a person's.
    pub owner: String,
    pub by: String,
    /// It is the game of a window's Game tab.
    pub in_tab: bool,
    /// The play test that runs in it.
    pub test: Option<String>,
    pub paused: bool,
    pub started_ms: f64,
}

/// Whose game it is.
#[derive(Clone, Debug, Default)]
pub struct Who {
    pub owner: String,
    pub by: String,
    pub window: Option<String>,
}

impl Who {
    /// The person's own game in the Game tab of `window`.
    pub fn person(window: &str) -> Self {
        Self { owner: String::new(), by: "You".into(), window: Some(window.into()) }
    }
}

/// A game that has just started.
pub struct Opened {
    pub game: Arc<Game>,
    /// The Core Animation context that holds its picture ([`Mode::Embedded`]).
    pub context: Option<u32>,
    /// What came along from the version it takes over from.
    pub kept: Option<Kept>,
}

/// Starts the game in `dir`, built and imported already. `from` is the running game it takes over
/// from: what play changed there comes along ([`carry`]) and it goes on running, so the picture
/// never goes blank; the caller ends it once the new one shows. Blocks.
pub fn open(
    dir: &Path,
    who: &Who,
    run: &Run,
    from: Option<u32>,
    on_event: impl Fn(GameEvent) + Send + 'static,
) -> IdeResult<Opened> {
    let godot = build::godot(dir)?;
    let was = from.and_then(|id| games().get(id).ok()).and_then(|old| old.moment());
    let mut run = run.clone();
    if let Some(was) = &was {
        // The same chances as before, so that what differs at the start is what was edited.
        run.seed.get_or_insert(was.seed);
    }
    let (session, context) = Session::start(&godot, dir, &run, on_event)?;
    // A version that can't take the state over still runs, from the start.
    let kept =
        was.map(|was| carry_over(&session, &was).unwrap_or_else(|e| Kept { lost: vec![e.message], ..Kept::default() }));
    Ok(Opened { game: games().add(dir, session, who), context, kept })
}

/// How the Game tab shows an agent's or a remote game: as pictures.
pub fn hidden(size: (u32, u32)) -> Run {
    Run { mode: if play::draws() { Mode::Hidden } else { Mode::Headless }, size, ..Run::default() }
}

/// What a recording gives: the clip, and the play test that plays it again.
pub struct Recorded {
    pub clip: Clip,
    pub test: PlayTest,
}

#[derive(Default)]
pub struct Registry {
    games: Mutex<Vec<Arc<Game>>>,
    next: AtomicU32,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn same_dir(a: &Path, b: &Path) -> bool {
    a == b || matches!((ide_core::canonicalize(a), ide_core::canonicalize(b)), (Ok(a), Ok(b)) if a == b)
}

/// Every game of this process.
pub fn games() -> &'static Registry {
    static GAMES: LazyLock<Registry> = LazyLock::new(Registry::default);
    &GAMES
}

impl Registry {
    pub fn add(&'static self, dir: &Path, session: Arc<Session>, who: &Who) -> Arc<Game> {
        let game = self.insert(dir, session, who, None);
        if who.window.is_none() {
            self.end_when_idle(game.id);
        }
        game
    }

    /// Shows a play test's run to whoever wants to watch, for as long as the answer is kept.
    pub(crate) fn show_test(
        &'static self,
        dir: &Path,
        session: Arc<Session>,
        who: &Who,
        test: &str,
    ) -> impl Drop + use<> {
        struct Shown(&'static Registry, u32);
        impl Drop for Shown {
            fn drop(&mut self) {
                self.0.stop(self.1);
            }
        }
        Shown(self, self.insert(dir, session, who, Some(test.to_owned())).id)
    }

    fn insert(&self, dir: &Path, session: Arc<Session>, who: &Who, test: Option<String>) -> Arc<Game> {
        let started_ms = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_millis() as f64);
        let game = Arc::new(Game {
            id: self.next.fetch_add(1, Ordering::Relaxed) + 1,
            dir: dir.to_owned(),
            session,
            owner: who.owner.clone(),
            by: who.by.clone(),
            window: who.window.clone(),
            test,
            started_ms,
            used: Mutex::new(Instant::now()),
            recording: Mutex::default(),
        });
        lock(&self.games).push(game.clone());
        game
    }

    fn end_when_idle(&'static self, id: u32) {
        std::thread::spawn(move || {
            while let Ok(game) = self.get(id) {
                let left = IDLE.saturating_sub(lock(&game.used).elapsed());
                drop(game);
                if left.is_zero() {
                    self.stop(id);
                    return;
                }
                std::thread::sleep(left.min(Duration::from_secs(60)));
            }
        });
    }

    pub fn get(&self, id: u32) -> IdeResult<Arc<Game>> {
        lock(&self.games)
            .iter()
            .find(|g| g.id == id)
            .cloned()
            .ok_or_else(|| IdeError::not_found("The game isn't running."))
    }

    /// The game of `dir` that `owner` runs, else the one in a tab; the newest of each. Never a
    /// play test's: its input is the test's own.
    pub fn find(&self, dir: &Path, owner: &str) -> Option<Arc<Game>> {
        let games: Vec<_> =
            lock(&self.games).iter().filter(|g| g.test.is_none() && same_dir(&g.dir, dir)).cloned().collect();
        let game =
            games.iter().rev().find(|g| g.owner == owner).or_else(|| games.iter().rev().find(|g| g.window.is_some()));
        if let Some(game) = game {
            *lock(&game.used) = Instant::now();
        }
        game.cloned()
    }

    pub fn list(&self) -> Vec<GameInfo> {
        lock(&self.games)
            .iter()
            .map(|g| GameInfo {
                id: g.id,
                dir: ide_core::IpcPath::from(&g.dir),
                owner: g.owner.clone(),
                by: g.by.clone(),
                in_tab: g.window.is_some(),
                test: g.test.clone(),
                paused: g.session.paused(),
                started_ms: g.started_ms,
            })
            .collect()
    }

    /// Takes a game off the list; dropping it ends it.
    pub fn remove(&self, id: u32) -> Option<Arc<Game>> {
        let mut games = lock(&self.games);
        let at = games.iter().position(|g| g.id == id)?;
        Some(games.remove(at))
    }

    /// Ends a game. Blocks for a moment.
    pub fn stop(&self, id: u32) {
        if let Some(game) = self.remove(id) {
            game.session.stop();
        }
    }

    /// Takes the games of `window` off the list.
    pub fn remove_window(&self, window: &str) -> Vec<Arc<Game>> {
        self.remove_window_but(window, None)
    }

    pub fn remove_window_but(&self, window: &str, but: Option<u32>) -> Vec<Arc<Game>> {
        let mut games = lock(&self.games);
        let (gone, kept) = std::mem::take(&mut *games)
            .into_iter()
            .partition(|g| g.window.as_deref() == Some(window) && Some(g.id) != but);
        *games = kept;
        gone
    }

    pub fn stop_all(&self) {
        let games = std::mem::take(&mut *lock(&self.games));
        games.iter().for_each(|g| g.session.stop());
    }
}

impl Game {
    /// Starts keeping what the game shows and what is pressed.
    pub fn record(&self) -> IdeResult<()> {
        let mut recording = lock(&self.recording);
        if recording.is_some() {
            return Err(IdeError::invalid("The game is being recorded already."));
        }
        let frames = self.session.listen();
        let from = self.session.ask("record", &json!({ "every": 6, "width": 640 }))?.value["from"].as_u64();
        *recording = Some((from.unwrap_or_default() as u32, frames));
        Ok(())
    }

    /// Ends the recording. Blocks for a moment.
    pub fn recorded(&self, name: &str) -> IdeResult<Recorded> {
        let (from, frames) =
            lock(&self.recording).take().ok_or_else(|| IdeError::invalid("Nothing is being recorded."))?;
        let to = self.session.ask("record", &json!({ "on": false }))?.value["to"].as_u64().unwrap_or_default() as u32;
        let events = self.session.ask("inputs", &json!({ "from": from }))?.value;
        let about = self.session.about();
        let per_second = about["ticksPerSecond"].as_u64().unwrap_or(60) as u32;
        let input = play::presses(events.as_array().map_or(&[][..], Vec::as_slice), from, to);
        let mut clip = Clip::new(name, per_second);
        for sent in frames.try_iter().take(MAX_FRAMES) {
            if let Sent::Frame { tick, width, height, jpg } = sent {
                clip.add(tick, width, height, jpg);
            }
        }
        let ticks = to.saturating_sub(from).max(1);
        clip.finish(ticks, serde_json::to_value(&input).unwrap_or(Json::Null));
        let test = PlayTest {
            name: name.into(),
            scene: about["scene"].as_str().map(str::to_owned),
            seed: 1,
            size: (640, 360),
            ticks,
            input,
            expect: Vec::new(),
        };
        Ok(Recorded { clip, test })
    }

    /// Everything a tool or the Game tab asks of a running game: time, input and recordings here,
    /// the rest inside the game (`bridge.gd`). Blocks.
    pub fn drive(&self, method: &str, args: &Json) -> IdeResult<Answer> {
        // A look from another camera adds nodes; the picture and the log leave the run as it is.
        let looks =
            matches!(method, "about" | "log") || method == "shot" && args["camera"].is_null() && args["from"].is_null();
        if let Some(test) = self.test.as_ref().filter(|_| !looks) {
            return Err(IdeError::invalid(format!(
                "The play test \"{test}\" runs in this game: it can only be watched."
            )));
        }
        *lock(&self.used) = Instant::now();
        let plain = |value: Json| Ok(Answer { value, picture: None });
        let count = |key: &str, default: u64| args.get(key).and_then(Json::as_u64).unwrap_or(default);
        match method {
            "pause" => {
                self.session.pause(args["on"].as_bool().unwrap_or(true))?;
                plain(json!({ "paused": self.session.paused() }))
            }
            "step" => {
                plain(json!({ "tick": self.session.step(count("ticks", 1).clamp(1, 600) as u32)?, "paused": true }))
            }
            "rewind" => {
                let tick =
                    args["tick"].as_i64().ok_or_else(|| IdeError::invalid("\"tick\" is the moment to go back to"))?;
                plain(serde_json::to_value(go_back(&self.session, tick)?).unwrap_or_default())
            }
            "press" => self.press(args),
            "input" => {
                let input = serde_json::from_value(args.clone()).map_err(|e| IdeError::invalid(e.to_string()))?;
                match crate::input::event(&input) {
                    Some(event) => self.session.ask("inject", &json!({ "events": [event] })),
                    None => plain(json!(false)),
                }
            }
            "recordStart" => {
                self.record()?;
                plain(json!({ "recording": true }))
            }
            "recordStop" => {
                let done = self.recorded(args["name"].as_str().unwrap_or("Recording"))?;
                plain(json!({ "clip": done.clip, "test": done.test }))
            }
            "log" => {
                let log = self.session.log(count("limit", 50).clamp(1, 1000) as usize);
                plain(json!({ "running": self.session.running(), "lines": log }))
            }
            "wait" => {
                // As long as the ticks take at normal speed, and some.
                let wait = Duration::from_secs(15 + count("ticks", 600) / 30);
                self.session.ask_within(method, args, wait)
            }
            _ => self.session.ask(method, args),
        }
    }

    /// Plays input in a play test's words from now on; answers once `ticks` ran.
    fn press(&self, args: &Json) -> IdeResult<Answer> {
        if self.session.paused() {
            return Err(IdeError::invalid("The game stands still: let it go on first."));
        }
        let input: Vec<Press> = serde_json::from_value(args["input"].clone())
            .map_err(|e| IdeError::invalid(format!("\"input\" is a list of presses: {e}")))?;
        let events = play::events(&input)?;
        let last = events.iter().filter_map(|e| e["at"].as_u64()).max().unwrap_or_default();
        let ticks = args.get("ticks").and_then(Json::as_u64).unwrap_or(last + 10).max(last + 1);
        if ticks > 3600 {
            return Err(IdeError::invalid("Play at most 3600 ticks (a minute) at once."));
        }
        let wait = Duration::from_secs(15 + ticks / 20);
        self.session.ask_within("play", &json!({ "events": events, "ticks": ticks }), wait)
    }

    /// What play did in it, for the next version, or `None` when it can't tell.
    fn moment(&self) -> Option<Moment> {
        let told = self.session.ask_within("moment", &Json::Null, Duration::from_secs(5)).ok()?;
        serde_json::from_value(told.value).inspect_err(|e| tracing::warn!("the state of the running game: {e}")).ok()
    }
}

/// What came along when a new version took over from a running one, or when the game went back to
/// a moment.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Kept {
    /// Nodes that go on as play had left them.
    pub restored: u32,
    /// Things that were there and are not in this version, or could not be made again.
    pub missing: Vec<String>,
    /// Values that can't be read from the running game.
    pub lost: Vec<String>,
    /// Values that play had changed and this version begins with others: this version's count.
    #[serde(default)]
    pub replaced: Vec<String>,
    /// Things this version changed that play had taken away before: they stay away until a new start.
    #[serde(default)]
    pub unseen: Vec<String>,
}

/// Puts what play did in the version before into a game that has just started.
fn carry_over(session: &Session, was: &Moment) -> IdeResult<Kept> {
    let from = json!({ "scene": was.scene, "first": was.first, "seed": was.seed, "files": was.files() });
    let begun: Begun = read(session.ask("begin", &from)?.value)?;
    let (state, told) = carry::carry(was, &begun);
    let back: Kept = read(session.ask("restore", &json!({ "state": state }))?.value)?;
    Ok(Kept { restored: back.restored, missing: [told.missing, back.missing].concat(), ..told })
}

/// Takes a game back to the moment the flight recorder kept at or before `tick`.
fn go_back(session: &Session, tick: i64) -> IdeResult<Kept> {
    // The scene is made again, which a game that stands still can't do.
    let paused = session.paused();
    if paused {
        session.pause(false)?;
    }
    let back = session.ask("restore", &json!({ "tick": tick }));
    session.pause(true)?;
    read(back?.value)
}

fn read<T: serde::de::DeserializeOwned>(value: Json) -> IdeResult<T> {
    serde_json::from_value(value).map_err(|e| IdeError::internal(format!("the game's state: {e}")))
}

/// Whether two folders are checkouts of one repository, so a window sees its team's games only.
pub fn same_repository(a: &Path, b: &Path) -> bool {
    same_dir(a, b) || matches!((common_dir(a), common_dir(b)), (Some(a), Some(b)) if a == b)
}

/// The repository's own `.git` folder, also from one of its worktrees.
fn common_dir(dir: &Path) -> Option<PathBuf> {
    let git = dir.ancestors().map(|d| d.join(".git")).find(|g| g.exists())?;
    if git.is_dir() {
        return ide_core::canonicalize(git).ok();
    }
    let text = std::fs::read_to_string(&git).ok()?;
    let to = git.parent()?.join(text.trim().strip_prefix("gitdir:")?.trim());
    // `.git/worktrees/<name>`
    ide_core::canonicalize(to.parent()?.parent()?).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_worktree_belongs_to_its_repository() {
        let dir = tempfile::tempdir().unwrap();
        let (main, tree, other) = (dir.path().join("main"), dir.path().join("tree"), dir.path().join("other"));
        for d in [main.join(".git/worktrees/tree"), main.join("game"), tree.clone(), other.join(".git")] {
            std::fs::create_dir_all(d).unwrap();
        }
        std::fs::write(tree.join(".git"), format!("gitdir: {}\n", main.join(".git/worktrees/tree").display())).unwrap();
        assert!(same_repository(&main.join("game"), &tree));
        assert!(!same_repository(&main, &other));
    }
}
