//! One capture of the Built side: the host says which screens of which checkout, a window on this project
//! opens and cuts them, and the host takes what it sends into the book.
//!
//! One at a time per project. What was left out as private is known here only, in memory: answers, logs and
//! the record say where it stands and what kind it is, never what it says.

use super::sync::{desk, look, look_now};
use super::{FOLDER, pictures};
use crate::Host;
use crate::factory::runner::Running;
use crate::factory::{git, versions};
use crate::ops::blocking;
use base64::Engine as _;
use ide_agent::AgentTaskFactory;
use ide_core::event::IdeEvent;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_design::private::{self, Kind};
use ide_design::{Shared, compare, is_id, screens};
use ide_factory::design as engine;
use ide_factory::{
    Actor, DesignBuiltBy, DesignOpening, DesignScheme, DesignScreen, DesignShelf, Factory, FactoryPaths, secrets,
};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use specta::Type;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::Duration;
use tokio::sync::{OwnedMutexGuard, oneshot};

pub(super) const NO_WINDOW: &str = "The capture needs this project open in OpenIDEA on a Mac.";
const NOT_RUNNING: &str =
    "The product does not run here, and this capture may not start it. The person has to start it first.";
const NOTHING_LISTED: &str = "No screen is listed yet. Find Screens looks for them.";
const ENDED: &str = "This capture has ended.";
const TOO_LONG: &str = "The capture took longer than 10 minutes, so it was stopped. The old drawings stay.";
const MOST_BYTES: u64 = 256 << 20;
/// Screens that one look for them adds.
const MOST_FOUND: usize = 40;
/// Characters of an answer to an agent.
const MOST_SAID: usize = 1200;
const JOBS: &str = "design-capture";
const OPEN: &str = "screens/open.json";

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DesignCaptureWanted {
    /// Screens as `page/frame`, or whole pages. Empty: all that are listed.
    pub screens: Vec<String>,
    /// Look for screens that are not listed, and list them.
    pub find: bool,
}

/// What a window is asked to draw.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DesignCaptureJob {
    pub job: u32,
    /// The project's folder in the checkout whose product is drawn.
    pub at: String,
    /// It is the main checkout.
    pub main: bool,
    pub find: bool,
    /// The product may be started for it. `false`: it is drawn only where it runs already.
    pub may_start: bool,
    /// `opening` has no scheme: the one of the IDE's theme is used, and said at the end.
    pub themed: bool,
    pub opening: DesignOpening,
    /// With `find`: those that are listed already.
    pub screens: Vec<DesignScreen>,
}

/// A file of the drop, by its path in it: text, or anything else in base64.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DesignRawFile {
    pub name: String,
    pub text: Option<String>,
    pub base64: Option<String>,
}

/// A screen that was not drawn. Without one it is the product that did not start.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DesignFailed {
    pub screen: String,
    pub why: String,
}

/// Something that looks private and was left out: where, and what kind of thing. Never what it says.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DesignRefused {
    pub spot: String,
    pub line: u32,
    pub kind: String,
}

/// What came of a capture. Drawings are named `page/frame/state`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DesignCaptured {
    pub new: Vec<String>,
    pub changed: Vec<String>,
    pub gone: Vec<String>,
    pub same: u32,
    pub failed: Vec<DesignFailed>,
    pub refused: Vec<DesignRefused>,
    pub notes: Vec<String>,
}

/// What `design_capture` asks for.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CaptureAsk {
    pub screens: Vec<String>,
    pub add: Option<DesignScreen>,
    pub check: bool,
    /// The member may run everything that starts the product.
    pub may_start: bool,
    pub picture: Option<PictureAsk>,
}

/// A proof as a drawing of the Built side.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PictureAsk {
    pub screen: String,
    pub state: String,
    pub title: String,
    /// The proof's id.
    pub picture: String,
}

// ---------------------------------------------------------------------------------------------
// The line of jobs

/// How long a job waits for a window, and how long it may take.
#[derive(Clone, Copy, Debug)]
pub(super) struct Waits {
    pub claim: Duration,
    pub whole: Duration,
}

pub(super) const WAITS: Waits = Waits { claim: Duration::from_secs(3), whole: Duration::from_secs(600) };

/// The captures of one project.
#[derive(Default)]
pub(super) struct Line {
    /// Held by a job from its beginning until its folder is gone.
    turn: Arc<tokio::sync::Mutex<()>>,
    now: Mutex<Option<Now>>,
    /// What the last captures left out, as the words that would let it in. It is written nowhere.
    refused: Mutex<HashMap<(String, u32), Vec<String>>>,
    /// Screens drawn without a press, with the commit they were tried at.
    tried: Mutex<BTreeSet<String>>,
    /// Built screens that two landings changed.
    split: Mutex<BTreeSet<String>>,
}

struct Now {
    job: Arc<Job>,
    bytes: u64,
    /// Until a window has it.
    claim: Option<oneshot::Sender<()>>,
    done: oneshot::Sender<IdeResult<Outcome>>,
    _turn: OwnedMutexGuard<()>,
    /// Ends the watch over the time.
    _over: Over,
}

/// Tells the watch that its job has ended.
struct Over(CancellationToken);

impl Drop for Over {
    fn drop(&mut self) {
        self.0.cancel();
    }
}

/// What is to be drawn, before it is a job.
#[derive(Clone, Debug, Default)]
pub(super) struct Order {
    pub at: PathBuf,
    pub main: bool,
    pub find: bool,
    pub check: bool,
    pub may_start: bool,
    /// Every listed screen.
    pub all: bool,
    pub themed: bool,
    pub opening: DesignOpening,
    pub screens: Vec<DesignScreen>,
    /// Listed ones whose files can't be read.
    pub unread: Vec<DesignFailed>,
    /// Something in the list can't be read, so nothing may leave Built.
    pub in_doubt: bool,
}

struct Job {
    id: u32,
    order: Order,
    folder: PathBuf,
    /// Held while files are written, and before the folder goes.
    busy: tokio::sync::Mutex<()>,
}

static LINES: LazyLock<Mutex<HashMap<PathBuf, Arc<Line>>>> = LazyLock::new(Mutex::default);
static LAST: AtomicU32 = AtomicU32::new(0);

pub(super) fn line(paths: &FactoryPaths) -> Arc<Line> {
    LINES.lock().entry(paths.data.clone()).or_default().clone()
}

impl Line {
    fn take_if(&self, id: u32, ready: impl Fn(&Now) -> bool) -> Option<Now> {
        let mut now = self.now.lock();
        if now.as_ref().is_some_and(|n| n.job.id == id && ready(n)) { now.take() } else { None }
    }

    fn is_current(&self, id: u32) -> bool {
        self.now.lock().as_ref().is_some_and(|n| n.job.id == id)
    }
}

/// Takes a job back that no window has, also when whoever asked has gone.
struct Unclaimed {
    line: Arc<Line>,
    id: u32,
}

impl Drop for Unclaimed {
    fn drop(&mut self) {
        if let Some(now) = self.line.take_if(self.id, |n| n.claim.is_some()) {
            // Nothing was put in it yet.
            drop_folder(&now.job.folder);
        }
    }
}

fn drop_folder(folder: &Path) {
    if let Err(e) = std::fs::remove_dir_all(folder)
        && e.kind() != std::io::ErrorKind::NotFound
    {
        tracing::warn!("factory: removing the folder of a capture: {e}");
    }
}

/// Waits for its turn, tells the windows and answers once one has it. What comes of it is told through the
/// receiver.
pub(super) async fn open(
    line: &Arc<Line>,
    data: &Path,
    order: impl FnOnce() -> IdeResult<Order> + Send + 'static,
    waits: Waits,
    tell: impl FnOnce(u32) + Send,
) -> IdeResult<(u32, oneshot::Receiver<IdeResult<Outcome>>)> {
    let turn = line.turn.clone().lock_owned().await;
    let id = LAST.fetch_add(1, Ordering::Relaxed) + 1;
    let (all, folder) = (data.join(JOBS), data.join(JOBS).join(id.to_string()));
    let to = folder.clone();
    let order = blocking(move || {
        let order = order()?;
        // It is this one's turn, so anything there was left by an app that ended.
        drop_folder(&all);
        std::fs::create_dir_all(to.join("drop"))?;
        Ok(order)
    })
    .await?;
    let (claim, claimed) = oneshot::channel();
    let (done, outcome) = oneshot::channel();
    let over = CancellationToken::new();
    let job = Arc::new(Job { id, order, folder, busy: tokio::sync::Mutex::default() });
    *line.now.lock() = Some(Now { job, bytes: 0, claim: Some(claim), done, _turn: turn, _over: Over(over.clone()) });
    let unclaimed = Unclaimed { line: line.clone(), id };
    tell(id);
    let _ = tokio::time::timeout(waits.claim, claimed).await;
    drop(unclaimed);
    if !line.is_current(id) {
        return Err(IdeError::unavailable(NO_WINDOW));
    }
    let watched = line.clone();
    tokio::spawn(async move {
        tokio::select! {
            () = over.cancelled() => {}
            () = tokio::time::sleep(waits.whole) => {
                if let Some(now) = watched.take_if(id, |_| true) {
                    close(now, Err(IdeError::unavailable(TOO_LONG))).await;
                }
            }
        }
    });
    Ok((id, outcome))
}

/// Removes the job's folder, then says what came of it and lets the next one begin.
async fn close(now: Now, outcome: IdeResult<Outcome>) {
    let _writing = now.job.busy.lock().await;
    let folder = now.job.folder.clone();
    let _ = blocking(move || {
        drop_folder(&folder);
        Ok(())
    })
    .await;
    let _ = now.done.send(outcome);
}

/// Gives the job to the first window that asks for it.
pub(super) fn claim(line: &Line, id: u32) -> Option<DesignCaptureJob> {
    let mut now = line.now.lock();
    let now = now.as_mut().filter(|n| n.job.id == id)?;
    let _ = now.claim.take()?.send(());
    let order = &now.job.order;
    Some(DesignCaptureJob {
        job: id,
        at: order.at.to_string_lossy().into_owned(),
        main: order.main,
        find: order.find,
        may_start: order.may_start,
        themed: order.themed,
        opening: order.opening.clone(),
        screens: order.screens.clone(),
    })
}

/// Whether the name stays in the folder it is put in, on every system.
fn stays(name: &str) -> bool {
    let is_plain = |part: &str| !part.is_empty() && !part.starts_with('.') && !part.ends_with(['.', ' ']);
    name.len() <= 300
        && !name.contains(|c: char| c.is_control() || matches!(c, '\\' | ':'))
        && name.split('/').all(is_plain)
}

pub(super) async fn put(line: &Arc<Line>, id: u32, files: Vec<DesignRawFile>) -> IdeResult<()> {
    if files.iter().any(|f| !stays(&f.name)) {
        // The name is not repeated: it is somebody else's text.
        return Err(IdeError::invalid("A file of a capture has a name that leaves its folder"));
    }
    let size = |f: &DesignRawFile| {
        let base64 = f.base64.as_ref().map_or(0, |b| b.len() / 4 * 3);
        (f.text.as_ref().map_or(0, String::len) + base64) as u64
    };
    let more: u64 = files.iter().map(size).sum();
    let job = {
        let mut now = line.now.lock();
        let now = now.as_mut().filter(|n| n.job.id == id && n.claim.is_none());
        let now = now.ok_or_else(|| IdeError::unavailable(ENDED))?;
        if now.bytes + more > MOST_BYTES {
            return Err(IdeError::invalid("A capture has at most 256 MB. Capture fewer screens at a time."));
        }
        now.bytes += more;
        now.job.clone()
    };
    let _writing = job.busy.lock().await;
    if !line.is_current(id) {
        return Err(IdeError::unavailable(ENDED));
    }
    let drop = job.folder.join("drop");
    blocking(move || {
        for file in files {
            let bytes = match (file.text, file.base64) {
                (Some(text), _) => text.into_bytes(),
                (None, Some(data)) => base64::engine::general_purpose::STANDARD
                    .decode(data)
                    .map_err(|_| IdeError::invalid("A file of a capture is no base64"))?,
                (None, None) => return Err(IdeError::invalid("A file of a capture has no content")),
            };
            let to = drop.join(&file.name);
            std::fs::create_dir_all(to.parent().unwrap_or(&drop))?;
            std::fs::write(to, bytes)?;
        }
        Ok(())
    })
    .await
}

// ---------------------------------------------------------------------------------------------
// Which screens

/// The screens of the list in `at` that are meant by `wanted`. Empty: all.
pub(super) fn order(at: &Path, main: bool, wanted: &DesignCaptureWanted) -> IdeResult<Order> {
    let (all, opening, trouble) = screens::read(at);
    let is_meant = |s: &DesignScreen, name: &str| s.id == name || s.id.split('/').next() == Some(name);
    if let Some(name) = wanted.screens.iter().find(|name| !all.iter().any(|s| is_meant(s, name))) {
        return Err(IdeError::not_found(format!("The list of screens has no {name}.")));
    }
    let every = wanted.screens.is_empty();
    let meant = all.into_iter().filter(|s| every || wanted.screens.iter().any(|name| is_meant(s, name)));
    let (unread, screens): (Vec<_>, Vec<_>) = meant.partition(|s| s.problem.is_some());
    if screens.is_empty() && !wanted.find {
        let why = unread.iter().find_map(|s| s.problem.as_ref().map(|why| format!("{}: {why}", s.id)));
        return Err(IdeError::invalid(why.unwrap_or_else(|| NOTHING_LISTED.into())));
    }
    let unread =
        unread.into_iter().map(|s| DesignFailed { why: s.problem.unwrap_or_default(), screen: s.id }).collect();
    Ok(Order {
        at: at.to_owned(),
        main,
        find: wanted.find,
        all: every && !wanted.find,
        themed: opening.scheme.is_none(),
        opening,
        screens,
        unread,
        in_doubt: !trouble.is_empty(),
        ..Order::default()
    })
}

/// Writes down which scheme the first capture used, so that every later one uses it wherever it runs. One
/// that is settled stays.
fn keep_scheme(at: &Path, scheme: DesignScheme) -> IdeResult<()> {
    if screens::read(at).1.scheme.is_some() {
        return Ok(());
    }
    let file = at.join(FOLDER).join(OPEN);
    let mut said = match std::fs::read(&file) {
        Ok(bytes) => match serde_json::from_slice(&bytes) {
            Ok(Value::Object(said)) => said,
            // The list says what is wrong with it. Nothing is written over it.
            _ => return Ok(()),
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => serde_json::Map::new(),
        Err(e) => return Err(e.into()),
    };
    said.insert("scheme".into(), json!(scheme));
    let raw = serde_json::to_vec(&said).map_err(|e| IdeError::internal(e.to_string()))?;
    ide_design::put(at, OPEN, &raw)?;
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Taking it in

/// What became of one state.
#[derive(Clone, Debug, PartialEq)]
pub(super) enum Became {
    Same,
    New,
    Gone,
    /// Where it differs.
    Changed(Vec<String>),
    /// It stays as it was, because the new one or its page was left out.
    Kept,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub(super) struct Outcome {
    pub captured: DesignCaptured,
    /// `page/frame`, state, and what became of it.
    pub states: Vec<(String, String, Became)>,
    /// Why nothing was drawn at all.
    pub problem: Option<String>,
}

/// What the window says at the end.
#[derive(Clone, Debug, Default)]
pub(super) struct Said {
    pub found: Vec<DesignScreen>,
    pub problem: Option<String>,
    pub scheme: Option<DesignScheme>,
}

type Left = HashMap<(String, u32), Vec<String>>;

/// Takes what the window has sent. The files of the main checkout are only written while nobody else
/// reads or writes them.
pub(super) async fn end(
    factory: &Factory,
    paths: &FactoryPaths,
    line: &Arc<Line>,
    id: u32,
    said: Said,
) -> IdeResult<DesignCaptured> {
    let now = line.take_if(id, |n| n.claim.is_none()).ok_or_else(|| IdeError::unavailable(ENDED))?;
    let job = now.job.clone();
    let outcome = {
        let _writing = job.busy.lock().await;
        taken(factory, paths, line, &job, said).await
    };
    let answer = outcome.as_ref().map(|o| o.captured.clone()).map_err(IdeError::clone);
    close(now, outcome).await;
    answer
}

async fn taken(
    factory: &Factory,
    paths: &FactoryPaths,
    line: &Arc<Line>,
    job: &Arc<Job>,
    said: Said,
) -> IdeResult<Outcome> {
    let work = {
        let job = job.clone();
        move || take_in(&job, said)
    };
    let (outcome, left) = if job.order.main && !job.order.check {
        let desk = desk(paths);
        let mut memory = desk.work.lock().await;
        look_now(factory, paths, &mut memory).await?;
        let taken = blocking(work).await;
        // Also after an error: some files may be written.
        if let Err(e) = look(factory, paths, &mut memory, None).await {
            tracing::warn!("factory: reading what was captured: {}", e.message);
        }
        taken?
    } else {
        blocking(work).await?
    };
    {
        let mut known = line.refused.lock();
        if job.order.all {
            known.clear();
        }
        known.extend(left);
    }
    if job.order.main && job.order.all && !job.order.check && !outcome.states.is_empty() {
        let is_first = !factory.read(|s| s.design_local.captured).await?;
        if is_first {
            factory
                .record(|c| {
                    c.state.design_local.captured = true;
                    Ok(())
                })
                .await?;
        }
    }
    Ok(outcome)
}

/// `text` as it may be shown: no secret, and nothing the book would refuse.
fn shown(text: &str, samples: &[String], words: &[String]) -> String {
    let mut text = secrets::mask(text);
    for (_, _, value) in private::values(&text, samples, words) {
        if !value.is_empty() {
            text = text.replace(&value, "…");
        }
    }
    text
}

fn take_in(job: &Job, said: Said) -> IdeResult<(Outcome, Left)> {
    let order = &job.order;
    let words = private::listed()?.unwrap_or_default();
    let samples = ide_design::read(&order.at)?.map(|read| read.book.samples).unwrap_or_default();
    let mut out = Outcome::default();
    let mut left = Left::new();
    if let Some(problem) = said.problem {
        let why = shown(&problem, &samples, &words);
        out.captured.failed.push(DesignFailed { screen: String::new(), why: why.clone() });
        out.problem = Some(why);
        return Ok((out, left));
    }
    let mut asked: Vec<String> = order.screens.iter().map(|s| s.id.clone()).collect();
    if order.find && !order.check {
        let added = add_found(&order.at, &order.screens, said.found, (&samples, &words), &mut out, &mut left)?;
        asked.extend(added);
    }
    out.captured.failed.extend(order.unread.iter().cloned());

    let raw = job.folder.join("drop");
    let file = raw.join("drop.json");
    let mut drop: Value = match std::fs::read(&file) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| IdeError::invalid("The drop.json of the capture can't be read"))?,
        Err(_) if order.find => return Ok((out, left)),
        Err(_) => return Err(IdeError::invalid("The capture sent no drop.json")),
    };
    if !drop.is_object() {
        return Err(IdeError::invalid("The drop.json of the capture can't be read"));
    }
    let drawn = settle(&mut drop, order, &asked, &mut out.captured, |why| shown(why, &samples, &words));
    std::fs::write(&file, drop.to_string())?;
    let is_full = drop["full"] == json!(true);
    if drawn.is_empty() && !is_full {
        return Ok((out, left));
    }

    let root = if order.check {
        let copy = job.folder.join("check");
        copy_folder(&order.at.join(FOLDER), &copy.join(FOLDER))?;
        copy
    } else {
        order.at.clone()
    };
    let before = drawings(&root)?;
    let taken = ide_design::take(&root, &raw, DesignShelf::Built, (!is_full).then_some(drawn.as_slice()))?;
    let after = drawings(&root)?;
    refused(&taken.refused, &drop, &raw, (&samples, &words), &mut out.captured, &mut left);

    // A state that was left out, or its whole page.
    let left_out: BTreeSet<String> = out.captured.refused.iter().map(|r| r.spot.clone()).collect();
    let sheets = Shared::read(&root)?.sheets;
    let all: BTreeSet<&String> = before.keys().chain(after.keys()).collect();
    for spot in all {
        let Some((screen, state)) = spot.rsplit_once('/') else { continue };
        let is_asked = drawn.iter().any(|d| d == screen);
        let became = match (before.get(spot), after.get(spot)) {
            (Some(_), None) => Became::Gone,
            (None, _) => Became::New,
            (Some(was), Some(now)) if was != now => {
                // It is in the book already, so not knowing where is no reason to fail.
                let found = compare(was, now, "", &sheets).map(|c| c.differences).unwrap_or_default();
                Became::Changed(found.into_iter().map(|d| d.at).collect())
            }
            _ if !is_asked => continue,
            _ if left_out.contains(spot) || screen.split('/').next().is_some_and(|p| left_out.contains(p)) => {
                Became::Kept
            }
            _ => Became::Same,
        };
        match became {
            Became::Same => out.captured.same += 1,
            Became::New => out.captured.new.push(spot.clone()),
            Became::Gone => out.captured.gone.push(spot.clone()),
            Became::Changed(_) => out.captured.changed.push(spot.clone()),
            Became::Kept => {}
        }
        out.states.push((screen.to_owned(), state.to_owned(), became));
    }
    // A screen that was found and drawn is named by its drawings.
    let drawn_ones: BTreeSet<String> = out.states.iter().map(|(screen, ..)| screen.clone()).collect();
    out.captured.new.retain(|spot| !drawn_ones.contains(spot));
    if let Some(scheme) = said.scheme.filter(|_| order.themed && !order.check) {
        keep_scheme(&order.at, scheme)?;
    }
    // Colours, type and spacing follow the code as the drawings do. Without them the drawings still count.
    if !order.check
        && let Err(e) = ide_design::foundations::fill(&order.at, &order.at, &CancellationToken::new())
    {
        tracing::warn!("factory: the colours, type and spacing of the project: {}", e.message);
    }
    Ok((out, left))
}

/// Lists the screens that were found. A file that is there is never changed, and an address that is listed
/// is not listed twice. Answers those that are new.
fn add_found(
    at: &Path,
    listed: &[DesignScreen],
    found: Vec<DesignScreen>,
    (samples, words): (&[String], &[String]),
    out: &mut Outcome,
    left: &mut Left,
) -> IdeResult<Vec<String>> {
    let mut addresses: BTreeSet<String> = listed.iter().map(|s| s.address.clone()).collect();
    let mut added = Vec::new();
    for screen in found {
        if added.len() == MOST_FOUND {
            out.captured.notes.push(format!("At most {MOST_FOUND} screens are added at a time."));
            break;
        }
        let is_named = screen.id.split_once('/').is_some_and(|(page, frame)| is_id(page) && is_id(frame));
        if !is_named {
            continue;
        }
        let file = at.join(FOLDER).join(format!("screens/{}.json", screen.id));
        if addresses.contains(&screen.address) || std::fs::symlink_metadata(&file).is_ok() {
            continue;
        }
        // It becomes a file of the repository, and its words are those of the product's links.
        let text = serde_json::to_string_pretty(&screen).map_err(|e| IdeError::internal(e.to_string()))?;
        let private = private::scan(&text, samples, words);
        if !private.is_empty() {
            for (line, kind) in private {
                refuse(&screen.id, line, kind, &text, (samples, words), &mut out.captured, left);
            }
            continue;
        }
        match screens::put(at, &screen) {
            Ok(()) => {
                addresses.insert(screen.address);
                added.push(screen.id);
            }
            Err(e) => out.captured.failed.push(DesignFailed { screen: screen.id, why: e.message }),
        }
    }
    out.captured.new.extend(added.iter().cloned());
    Ok(added)
}

/// Makes the drop say what was asked for: only those frames, what failed by name, and whether it is
/// everything. Answers the screens that were drawn.
fn settle(
    drop: &mut Value,
    order: &Order,
    asked: &[String],
    captured: &mut DesignCaptured,
    shown: impl Fn(&str) -> String,
) -> Vec<String> {
    let text = |value: &Value| value.as_str().map(str::to_owned);
    for one in drop["failed"].as_array().into_iter().flatten() {
        let screen = text(one).or_else(|| text(&one["screen"])).unwrap_or_default();
        let why = text(&one["why"]).map_or_else(|| "It could not be drawn.".to_owned(), |why| shown(&why));
        if asked.contains(&screen) && !captured.failed.iter().any(|f| f.screen == screen) {
            captured.failed.push(DesignFailed { screen, why });
        }
    }
    for note in drop["notes"].as_array().into_iter().flatten().filter_map(Value::as_str) {
        captured.notes.push(shown(note));
    }
    let mut drawn = Vec::new();
    if let Some(frames) = drop.get_mut("frames").and_then(Value::as_array_mut) {
        frames.retain(|f| {
            let id = f["id"].as_str().unwrap_or_default();
            let is_drawn = asked.iter().any(|a| a == id) && !captured.failed.iter().any(|f| f.screen == id);
            if is_drawn {
                drawn.push(id.to_owned());
            }
            is_drawn
        });
    }
    if !order.find {
        for screen in asked.iter().filter(|id| !drawn.contains(id)) {
            if !captured.failed.iter().any(|f| f.screen == *screen) {
                captured.failed.push(DesignFailed { screen: screen.clone(), why: "It was not drawn.".into() });
            }
        }
    }
    let failed: Vec<&String> = captured.failed.iter().map(|f| &f.screen).collect();
    drop["failed"] = json!(failed);
    drop["full"] = json!(order.all && !order.in_doubt && !drawn.is_empty());
    if let Some(drop) = drop.as_object_mut() {
        // The way Built is filled is the project's to say.
        drop.remove("capture");
    }
    drawn
}

/// Every built drawing by its spot.
fn drawings(root: &Path) -> IdeResult<BTreeMap<String, String>> {
    let mut out = BTreeMap::new();
    let built = root.join(FOLDER).join("built");
    for page in std::fs::read_dir(&built).into_iter().flatten() {
        let page = page?;
        for file in std::fs::read_dir(page.path()).into_iter().flatten() {
            let file = file?;
            let name = file.file_name().to_string_lossy().into_owned();
            let Some((frame, state)) = name.strip_suffix(".html").and_then(|n| n.split_once('.')) else { continue };
            let spot = format!("{}/{frame}/{state}", page.file_name().to_string_lossy());
            out.insert(spot, std::fs::read_to_string(file.path())?);
        }
    }
    Ok(out)
}

fn copy_folder(from: &Path, to: &Path) -> IdeResult<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let (entry, kind) = entry.and_then(|e| e.file_type().map(|kind| (e, kind)))?;
        let to = to.join(entry.file_name());
        if kind.is_dir() {
            copy_folder(&entry.path(), &to)?;
        } else if kind.is_file() {
            std::fs::copy(entry.path(), to)?;
        }
    }
    Ok(())
}

const KINDS: [Kind; 7] =
    [Kind::Mail, Kind::Guid, Kind::Home, Kind::Network, Kind::Organisation, Kind::Ticket, Kind::Word];

/// Says of everything that was not taken where it stands: private things by place and kind, the rest with
/// its reason.
fn refused(
    found: &[ide_design::Finding],
    drop: &Value,
    raw: &Path,
    known: (&[String], &[String]),
    captured: &mut DesignCaptured,
    left: &mut Left,
) {
    let mut spots: HashMap<String, String> = HashMap::new();
    for frame in drop["frames"].as_array().into_iter().flatten() {
        for state in frame["states"].as_array().into_iter().flatten() {
            let of = |value: &Value| value.as_str().unwrap_or_default().to_owned();
            spots.insert(of(&state["file"]), format!("{}/{}", of(&frame["id"]), of(&state["id"])));
        }
    }
    for f in found {
        let page = f.path.strip_prefix("drop.json, page ");
        let spot = spots.get(&f.path).cloned().or_else(|| page.map(str::to_owned));
        let kind = KINDS.into_iter().find(|kind| kind.text() == f.text);
        if let (Some(kind), Some(line)) = (kind, f.line) {
            let text = match page {
                Some(page) => titles(drop, page),
                None if f.path.starts_with("drop.json") => drop["entries"].to_string(),
                None => std::fs::read_to_string(raw.join(&f.path)).unwrap_or_default(),
            };
            refuse(spot.as_deref().unwrap_or(&f.path), line, kind, &text, known, captured, left);
            continue;
        }
        let why = shown(&f.text, known.0, known.1);
        match spot.as_deref().and_then(|spot| spot.rsplit_once('/')) {
            Some((screen, state)) => {
                captured.failed.push(DesignFailed { screen: screen.to_owned(), why: format!("{state}: {why}") });
            }
            None => captured.notes.push(format!("{}: {why}", spot.as_deref().unwrap_or(&f.path))),
        }
    }
}

/// What a page of the drop says of itself.
fn titles(drop: &Value, page: &str) -> String {
    let own = drop["pages"].as_array().into_iter().flatten().filter(|p| p["id"] == page);
    let of_it = |f: &&Value| f["id"].as_str().is_some_and(|id| id.split('/').next() == Some(page));
    let frames = drop["frames"].as_array().into_iter().flatten().filter(of_it);
    own.chain(frames).map(|v| format!("{v}\n")).collect()
}

/// Notes one private thing, and keeps for this process what would let it in.
fn refuse(
    spot: &str,
    line: u32,
    kind: Kind,
    text: &str,
    (samples, words): (&[String], &[String]),
    captured: &mut DesignCaptured,
    left: &mut Left,
) {
    let one = DesignRefused { spot: spot.to_owned(), line, kind: kind.text().to_owned() };
    if !captured.refused.contains(&one) {
        captured.refused.push(one);
    }
    let all = private::values(text, samples, words);
    let of_kind = || all.iter().filter(|(_, k, _)| *k == kind);
    let is_there = of_kind().any(|(at, _, _)| *at == line);
    let samples_of = left.entry((spot.to_owned(), line)).or_default();
    for (_, _, value) in of_kind().filter(|(at, _, _)| !is_there || *at == line) {
        let sample = sample_of(kind, value);
        // One that would not let it in is not offered.
        let helps = private::scan(value, std::slice::from_ref(&sample), words).iter().all(|(_, k)| *k != kind);
        if helps && !samples_of.contains(&sample) {
            samples_of.push(sample);
        }
    }
}

/// The part of a value that is accepted: all mail of a host, all tickets of a prefix.
fn sample_of(kind: Kind, value: &str) -> String {
    match kind {
        Kind::Mail => value.rsplit('@').next().unwrap_or(value).to_owned(),
        Kind::Ticket => value.rsplit_once('-').map_or(value, |(prefix, _)| prefix).to_owned(),
        Kind::Organisation => {
            let host = value.split('/').next().unwrap_or(value);
            let own = [".visualstudio.com", ".atlassian.net"].iter().find_map(|end| host.strip_suffix(end));
            let last = value.trim_end_matches('/').rsplit(['/', ':']).next().unwrap_or(value);
            own.unwrap_or(last).to_owned()
        }
        Kind::Home => value.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().unwrap_or(value).to_owned(),
        Kind::Guid => value.to_lowercase(),
        Kind::Network | Kind::Word => value.to_owned(),
    }
}

/// The person says that what was left out there is made up.
pub async fn accept(factory: &Factory, paths: &FactoryPaths, spot: &str, at: u32) -> IdeResult<()> {
    let line = line(paths);
    let key = (spot.to_owned(), at);
    let known = line.refused.lock().get(&key).cloned();
    let known = known
        .ok_or_else(|| IdeError::invalid("What was left out there is not known any more. Capture again first."))?;
    if known.is_empty() {
        return Err(IdeError::invalid("This can't be made a sample. Let the product show made-up data there."));
    }
    factory.record(|c| engine::accept_samples(c, &Actor::Person, &known)).await?;
    line.refused.lock().remove(&key);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Who asks

/// Whether the project's own configuration, or any that serves a page, runs in this checkout.
fn is_running(host: &Host, at: &Path, run: Option<&str>) -> bool {
    // By where it runs: one of a worktree belongs to the same project and shows another product.
    let is_here = |r: &ide_run::RunInfo| r.root.as_deref().is_some_and(|root| versions::same(Path::new(root), at));
    let runs: Vec<_> = host.processes.list().into_iter().filter(|r| r.running && is_here(r)).collect();
    match run {
        Some(run) => runs.iter().any(|r| r.name == run) || runs.iter().any(|r| r.port.is_some()),
        None => runs.iter().any(|r| r.port.is_some()),
    }
}

/// The order with what it may start. One that may not start the product and does not find it running is no
/// job at all; should it end before the window looks, the job says that it stays so.
fn allowed(order: Order, may_start: bool, runs: bool) -> IdeResult<Order> {
    if !may_start && !runs {
        return Err(IdeError::unavailable(NOT_RUNNING));
    }
    Ok(Order { may_start, ..order })
}

/// The windows of the project hear of the job; the first that claims it draws.
fn tell(host: &Host, root: &Path, id: u32) {
    for project in host.projects() {
        if !project.light && versions::same(&host.factory.home(&project), root) {
            project.sink.emit(IdeEvent::DesignCapture { job: id });
        }
    }
}

async fn by_browser(factory: &Factory) -> IdeResult<()> {
    match factory.read(|s| s.design.built_by).await? {
        DesignBuiltBy::Browser => Ok(()),
        _ => Err(IdeError::invalid("The browser does not fill Built in this project.")),
    }
}

/// **Capture** and **Find Screens**. Answers the job once a window has it.
pub async fn asked(
    host: &Arc<Host>,
    factory: &Factory,
    paths: &FactoryPaths,
    wanted: DesignCaptureWanted,
) -> IdeResult<u32> {
    by_browser(factory).await?;
    let (root, line) = (paths.root.clone(), line(paths));
    let order = move || IdeResult::Ok(Order { may_start: true, ..order(&root, true, &wanted)? });
    open(&line, &paths.data, order, WAITS, |id| tell(host, &paths.root, id)).await.map(|(id, _)| id)
}

pub fn claimed(paths: &FactoryPaths, job: u32) -> Option<DesignCaptureJob> {
    claim(&line(paths), job)
}

pub async fn sent(paths: &FactoryPaths, job: u32, files: Vec<DesignRawFile>) -> IdeResult<()> {
    put(&line(paths), job, files).await
}

pub async fn ended(
    factory: &Factory,
    paths: &FactoryPaths,
    job: u32,
    found: Vec<DesignScreen>,
    problem: Option<String>,
    scheme: Option<DesignScheme>,
) -> IdeResult<DesignCaptured> {
    end(factory, paths, &line(paths), job, Said { found, problem, scheme }).await
}

/// `design_capture`. Whether the member may run what starts the product was asked before: `may_start`.
pub async fn capture(
    running: &Arc<Running>,
    actor: Actor,
    seat: &AgentTaskFactory,
    ask: CaptureAsk,
) -> IdeResult<String> {
    if let Some(picture) = ask.picture {
        return pictures::keep(running, seat, picture).await;
    }
    by_browser(&running.factory).await?;
    let (paths, host) = (running.paths(), running.host()?);
    let at = match &actor {
        Actor::Member { role: ide_factory::Role::Lead, .. } => paths.root.clone(),
        _ => {
            let session = running.holder(&seat.member);
            let session = session.ok_or_else(|| IdeError::not_found("This session has ended"))?;
            let (root, worktree) = (paths.root.clone(), running.ground(&session)?.worktree);
            blocking(move || Ok(git::in_checkout(&worktree, &git::project_folder(&root)?))).await?
        }
    };
    let main = versions::same(&at, &paths.root);
    let mut screens = ask.screens;
    if let Some(add) = ask.add.filter(|_| !ask.check) {
        screens.push(add.id.clone());
        let to = at.clone();
        let write = move || add_screen(&to, &add);
        if main {
            let desk = desk(&paths);
            let mut memory = desk.work.lock().await;
            look_now(&running.factory, &paths, &mut memory).await?;
            blocking(write).await?;
            look(&running.factory, &paths, &mut memory, None).await?;
        } else {
            blocking(write).await?;
        }
    }
    let (from, folder, may_start, check) = (host.clone(), at, ask.may_start, ask.check);
    let order = move || {
        let order = order(&folder, main, &DesignCaptureWanted { screens, find: false })?;
        let runs = is_running(&from, &folder, order.opening.run.as_deref());
        allowed(Order { check, ..order }, may_start, runs)
    };
    let (_, outcome) = open(&line(&paths), &paths.data, order, WAITS, |id| tell(&host, &paths.root, id)).await?;
    let outcome = outcome.await.map_err(|_| IdeError::unavailable(ENDED))??;
    match outcome.problem {
        Some(why) => Err(IdeError::unavailable(why)),
        None => Ok(told(&outcome)),
    }
}

fn add_screen(at: &Path, screen: &DesignScreen) -> IdeResult<()> {
    let samples = ide_design::read(at)?.map(|read| read.book.samples).unwrap_or_default();
    let text = serde_json::to_string_pretty(screen).map_err(|e| IdeError::internal(e.to_string()))?;
    if let Some((_, kind)) = private::scan(&text, &samples, &private::listed()?.unwrap_or_default()).first() {
        return Err(IdeError::invalid(format!("The screen names {}. Use sample data.", short(kind.text()))));
    }
    screens::put(at, screen)
}

/// "a mail address" of the sentence that says which ones are fine.
fn short(kind: &str) -> &str {
    [" that ", " whose "].iter().filter_map(|end| kind.find(end)).min().map_or(kind, |end| &kind[..end])
}

/// What an agent reads: `orders/list: usual same, refund new.`
pub(super) fn told(outcome: &Outcome) -> String {
    let captured = &outcome.captured;
    let mut lines: Vec<String> = Vec::new();
    for r in &captured.refused {
        let at = match r.spot.rsplit_once('/').filter(|(screen, _)| screen.contains('/')) {
            Some((screen, state)) => format!("{screen}, state {state}"),
            None => r.spot.clone(),
        };
        let text = format!("{at}: {}. Use sample data, or let the person accept it.", short(&r.kind));
        if !lines.contains(&text) {
            lines.push(text);
        }
    }
    lines.extend(captured.failed.iter().map(|f| format!("{}: {}", f.screen, f.why)));
    let mut screens: Vec<(&str, Vec<String>)> = Vec::new();
    for (screen, state, became) in &outcome.states {
        let is_left_out = captured.refused.iter().any(|r| r.spot == format!("{screen}/{state}"));
        let text = match became {
            _ if is_left_out => continue,
            Became::Same => format!("{state} same"),
            Became::New => format!("{state} new"),
            Became::Gone => format!("{state} gone"),
            Became::Kept => format!("{state} not taken"),
            Became::Changed(at) if at.is_empty() => format!("{state} changed"),
            Became::Changed(at) => {
                let mut named: Vec<String> = at.iter().take(2).cloned().collect();
                if at.len() > 2 {
                    named.push(format!("+{}", at.len() - 2));
                }
                let changes = if at.len() == 1 { "change" } else { "changes" };
                format!("{state} {} {changes} ({})", at.len(), named.join(", "))
            }
        };
        match screens.last_mut().filter(|(s, _)| s == screen) {
            Some((_, states)) => states.push(text),
            None => screens.push((screen, vec![text])),
        }
    }
    lines.extend(screens.into_iter().map(|(screen, states)| format!("{screen}: {}.", states.join(", "))));
    lines.extend(captured.notes.iter().cloned());
    let (mut out, mut said) = (String::new(), 0);
    for line in &lines {
        // Room for the last sentence.
        if out.chars().count() + line.chars().count() + 1 > MOST_SAID - 40 {
            break;
        }
        out.push_str(line);
        out.push(' ');
        said += 1;
    }
    if said < lines.len() {
        out.push_str(&format!("{} more. Name fewer screens.", lines.len() - said));
    }
    out.trim_end().to_owned()
}

// ---------------------------------------------------------------------------------------------
// Without a press

/// The built screens among the files of a landing in the project at `root`, when another one had changed
/// them too: they are drawn again.
pub fn split(running: &Running, root: &Path, files: &[String]) {
    if versions::same(root, &running.places.root) {
        line(&running.paths()).split.lock().extend(files.iter().filter_map(|file| screen_of(file)));
    }
}

fn screen_of(file: &str) -> Option<String> {
    let (page, name) = file.strip_prefix(FOLDER)?.strip_prefix("/built/")?.split_once('/')?;
    let (frame, _) = name.strip_suffix(".html")?.split_once('.')?;
    Some(format!("{page}/{frame}"))
}

/// What is to be drawn now that nobody asked for: once everything, later what a page waits for or two
/// landings changed. Not again at the same commit.
fn due(
    listed: &[DesignScreen],
    is_first: bool,
    awaited: &[String],
    tried: &BTreeSet<String>,
    head: &str,
) -> Vec<String> {
    let is_due = |id: &String| (is_first || awaited.contains(id)) && !tried.contains(&format!("{id}@{head}"));
    listed.iter().filter(|s| s.problem.is_none()).map(|s| s.id.clone()).filter(is_due).collect()
}

/// Draws what is due, and only when the product runs already: nobody's program is started unasked.
pub async fn unasked(running: &Arc<Running>) -> IdeResult<()> {
    let host = running.host()?;
    let paths = running.paths();
    let line = line(&paths);
    let read = |s: &ide_factory::State| {
        let is_browser = s.design.built_by == DesignBuiltBy::Browser && !s.paused;
        let awaited: Vec<String> = engine::awaited(s).into_iter().flat_map(|(_, screens)| screens).collect();
        (is_browser, !s.design_local.captured, awaited, s.design.screens.clone(), s.design.opening.run.clone())
    };
    let (is_browser, is_first, mut awaited, listed, run) = running.factory.read(read).await?;
    awaited.extend(line.split.lock().iter().cloned());
    if !is_browser
        || (!is_first && awaited.is_empty())
        || line.now.lock().is_some()
        || !is_running(&host, &paths.root, run.as_deref())
        || host.windows_for_root(&paths.root).is_empty()
    {
        return Ok(());
    }
    let root = paths.root.clone();
    let head = blocking(move || git::head(&root)).await?;
    let screens = due(&listed, is_first, &awaited, &line.tried.lock(), &head);
    if screens.is_empty() {
        return Ok(());
    }
    let marks: Vec<String> = screens.iter().map(|id| format!("{id}@{head}")).collect();
    line.tried.lock().extend(marks.iter().cloned());
    let wanted = DesignCaptureWanted { screens: if is_first { Vec::new() } else { screens.clone() }, find: false };
    let (from, root) = (host.clone(), paths.root.clone());
    let order = move || {
        // It may have ended while another capture had its turn.
        let runs = is_running(&from, &root, run.as_deref());
        allowed(order(&root, true, &wanted)?, false, runs)
    };
    match open(&line, &paths.data, order, WAITS, |id| tell(&host, &paths.root, id)).await {
        Ok((_, outcome)) => {
            if let Ok(Ok(outcome)) = outcome.await {
                let failed: Vec<&String> = outcome.captured.failed.iter().map(|f| &f.screen).collect();
                if outcome.problem.is_none() {
                    line.split.lock().retain(|id| !screens.contains(id) || failed.contains(&id));
                }
            }
            Ok(())
        }
        Err(e) => {
            // No window had it, so nothing was tried.
            line.tried.lock().retain(|mark| !marks.contains(mark));
            Err(e)
        }
    }
}

/// [`unasked`] beside whatever else the factory does.
pub fn when_running(running: &Arc<Running>) {
    let at = running.clone();
    crate::factory::spawn(&running.runtime().clone(), async move {
        if let Err(e) = pictures::land(&at).await {
            tracing::warn!("factory: the pictures of what landed: {}", e.message);
        }
        if let Err(e) = unasked(&at).await {
            tracing::debug!("factory: a capture nobody asked for: {}", e.message);
        }
    });
}

#[cfg(test)]
mod tests;
