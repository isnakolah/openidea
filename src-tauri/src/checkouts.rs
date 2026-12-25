//! The checkouts of one project in one frame. A project's main checkout and its worktrees are
//! one project. Each open checkout has a window of its own in the frame (the tab group of
//! [`crate::window_groups`]), with its own editor tabs, terminals, runs and browser, and the
//! frame shows one of them: switching checkouts swaps which, already rendered, so nothing is
//! rebuilt on screen. The windows behind go on working, which is how an agent in a worktree keeps
//! running, debugging and browsing while the frame shows another checkout. A frame lists a
//! project once, whichever of its checkouts it shows.

use crate::state::AppState;
use crate::windows::{self, CheckoutLaunch, CheckoutThen, Launch, WindowsState};
use ide_core::IdeResult;
use ide_host::factory::FactoryService;
use parking_lot::Mutex;
use serde::Serialize;
use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// How long a switch waits for a checkout's window to open its project before the frame shows
/// what it has: a first open of a worktree reads its files. Long, because until then the frame
/// keeps what it shows and the status bar says a switch is under way, while a window shown
/// early is a blank one; past this something is stuck, and the window is where to see what.
const OPEN_WAIT: Duration = Duration::from_secs(120);
/// How long a switch waits for an open window to do what it was asked before it is shown.
const PRESENT_WAIT: Duration = Duration::from_millis(1500);
const POLL: Duration = Duration::from_millis(40);
/// How often the windows that work behind the frames are looked over ([`trim`]).
const TRIM_EVERY: Duration = Duration::from_secs(60);
/// The idle windows the user looked at last that stay open behind the frames.
const KEEP_VISITED: usize = 2;
/// How long any other idle window stays behind its frame before it is closed.
const IDLE_FOR: Duration = Duration::from_secs(5 * 60);

/// Tells a checkout's window what to do before the frame shows it ([`Present`]).
pub const PRESENT_EVENT: &str = "openidea://checkout-present";

/// What a checkout's window is asked to do before the frame shows it.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Present {
    /// Answered with `checkout_presented` once done.
    token: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    then: Option<CheckoutThen>,
}

#[derive(Default)]
struct State {
    /// Per project, the window of the checkout its frame showed last: the one lists show for it.
    shown: HashMap<PathBuf, String>,
    /// Requests windows have not answered yet.
    presenting: HashMap<u32, tokio::sync::oneshot::Sender<()>>,
    next_token: u32,
    /// Since when each window that works behind its frame has been there.
    behind_since: HashMap<String, Instant>,
    /// The windows a frame has shown at least once (not only opened for an agent).
    was_shown: HashSet<String>,
}

impl State {
    fn note_shown(&mut self, repository: Option<PathBuf>, label: &str, behind: Vec<String>) {
        if let Some(repository) = repository {
            self.shown.insert(repository, label.to_owned());
        }
        self.behind_since.remove(label);
        self.was_shown.insert(label.to_owned());
        let now = Instant::now();
        for other in behind {
            if let Entry::Vacant(entry) = self.behind_since.entry(other) {
                // It was in front until now: the project's first window is there without a switch.
                self.was_shown.insert(entry.key().clone());
                entry.insert(now);
            }
        }
    }
}

static STATE: LazyLock<Mutex<State>> = LazyLock::new(Mutex::default);

/// The folder that identifies the project the checkout at `root` belongs to: a worktree a factory
/// made in another repository belongs to the factory's project, any other to its own.
fn repository_of(factory: &FactoryService, root: &Path) -> PathBuf {
    factory.home_of_worktree(root).unwrap_or_else(|| ide_host::repository_root_of(root))
}

/// The project the window `label` has open or is opening, as the folder that identifies it across
/// its checkouts. `None` for a window without a local project.
fn repository(app: &AppHandle, label: &str) -> Option<PathBuf> {
    let state = app.try_state::<AppState>()?;
    if let Ok(project) = state.project(label) {
        let made_by = || state.factory.home_of_worktree(&project.root);
        return (!project.light).then(|| made_by().unwrap_or_else(|| project.repository_root().to_path_buf()));
    }
    let launch = app.try_state::<WindowsState>()?.pending(label)?;
    launch.checkout.as_ref()?;
    launch.project.map(|root| repository_of(&state.factory, root.as_ref()))
}

/// The checkout the window `label` has open or is opening as one.
fn checkout_root(app: &AppHandle, label: &str) -> Option<PathBuf> {
    if let Ok(project) = app.try_state::<AppState>()?.project(label) {
        return (!project.light).then(|| project.root.clone());
    }
    let launch = app.try_state::<WindowsState>()?.pending(label)?;
    launch.checkout.as_ref()?;
    launch.project.map(ide_core::IpcPath::into_path_buf)
}

/// The windows of `label`'s frame that hold a checkout of the same project, itself included, in
/// the frame's order. A window outside a frame, or without a local project, is alone.
fn siblings(app: &AppHandle, label: &str) -> Vec<String> {
    let alone = || vec![label.to_owned()];
    let Some(repository) = repository(app, label) else { return alone() };
    let Some(windows) = app.try_state::<WindowsState>() else { return alone() };
    let Some(members) = windows.groups.lock().group(label).map(|g| g.members.clone()) else { return alone() };
    members.into_iter().filter(|m| m == label || self::repository(app, m).as_ref() == Some(&repository)).collect()
}

/// The window that stands for `label`'s project in its frame: the one the frame shows when that
/// is one of the project's, else the one it showed last, else the main checkout's.
pub fn representative(app: &AppHandle, label: &str) -> String {
    let siblings = siblings(app, label);
    if siblings.len() < 2 {
        return label.to_owned();
    }
    let selected =
        app.try_state::<WindowsState>().and_then(|w| w.groups.lock().group(label).map(|g| g.selected.clone()));
    if let Some(selected) = selected.filter(|s| siblings.contains(s)) {
        return selected;
    }
    last_shown(app, label, &siblings)
}

/// Of `siblings`, the windows of `label`'s project in its frame, the one the frame goes back
/// to: the one it showed last, else the main checkout's.
fn last_shown(app: &AppHandle, label: &str, siblings: &[String]) -> String {
    let repository = repository(app, label);
    let last = repository.as_ref().and_then(|r| STATE.lock().shown.get(r).cloned());
    if let Some(last) = last.filter(|l| siblings.contains(l)) {
        return last;
    }
    let main = siblings.iter().find(|s| checkout_root(app, s) == repository);
    main.unwrap_or(&siblings[0]).clone()
}

/// The window the frame shows when it turns to `label`'s project on its own (a tab beside it
/// closed): the checkout it showed last, not whichever of the project's windows is next.
pub fn returning(app: &AppHandle, label: &str) -> String {
    let siblings = siblings(app, label);
    if siblings.len() < 2 { label.to_owned() } else { last_shown(app, label, &siblings) }
}

/// Whether a list of projects shows the window `label`: not a checkout that works behind another
/// of its project in the same frame.
pub fn listed(app: &AppHandle, label: &str) -> bool {
    representative(app, label) == label
}

/// Of `labels`, the windows lists of projects and window cycling show ([`listed`]).
pub fn only_listed(app: &AppHandle, labels: Vec<String>) -> Vec<String> {
    labels.into_iter().filter(|label| listed(app, label)).collect()
}

/// `labels`, the tabs of a frame in an order, with the windows that work behind each right
/// after it: the frame's whole membership, as its tabs name it.
pub fn with_those_behind(app: &AppHandle, labels: Vec<String>) -> Vec<String> {
    let mut all: Vec<String> = Vec::new();
    for label in labels {
        let behind = if listed(app, &label) { others(app, &label) } else { Vec::new() };
        for member in std::iter::once(label).chain(behind) {
            if !all.contains(&member) {
                all.push(member);
            }
        }
    }
    all
}

/// The frame shows `label` now: it stands for its project there from here on, and the windows
/// of the project's other checkouts work behind it.
pub fn note_shown(app: &AppHandle, label: &str) {
    let behind = others(app, label);
    let repository = repository(app, label);
    STATE.lock().note_shown(repository, label, behind);
    keep_working(app, label);
}

/// Keeps the windows behind `shown`, the checkout its frame shows, carrying out their work.
fn keep_working(app: &AppHandle, shown: &str) {
    #[cfg(target_os = "macos")]
    for label in siblings(app, shown) {
        if let Some(window) = app.get_webview_window(&label) {
            crate::macos::keep_awake_behind(&window, label != shown);
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, shown);
}

/// The window `label` is gone.
pub fn forget(label: &str) {
    let mut state = STATE.lock();
    state.shown.retain(|_, shown| shown != label);
    state.behind_since.remove(label);
    state.was_shown.remove(label);
}

/// The other windows of `label`'s frame that hold a checkout of its project: they close with it
/// when the project's tab closes.
pub fn others(app: &AppHandle, label: &str) -> Vec<String> {
    siblings(app, label).into_iter().filter(|s| s != label).collect()
}

/// The window `label` was asked to close. When it is the one its frame shows for the project, the
/// project is what closes, and the windows of its other checkouts close with it, each asking
/// about its own unsaved or running work. A checkout that works behind another closes alone.
pub fn close_requested(app: &AppHandle, label: &str) {
    let Some(state) = app.try_state::<WindowsState>() else { return };
    if state.quitting() || !listed(app, label) {
        return;
    }
    for other in others(app, label) {
        if state.is_closing(&other) {
            continue;
        }
        state.close_requested(&other);
        if !app.get_webview_window(&other).is_some_and(|w| w.close().is_ok()) {
            state.close_settled(&other);
        }
    }
}

/// The top of the working tree `path` is in (the folder with `.git`), else `path` itself.
fn working_tree_of(path: &Path) -> PathBuf {
    path.ancestors().find(|dir| dir.join(".git").exists()).unwrap_or(path).to_path_buf()
}

/// The window that has checkout `root` open or is opening it as one.
fn window_of(app: &AppHandle, root: &Path) -> Option<String> {
    windows::project_window_labels(app).into_iter().find(|label| checkout_root(app, label).as_deref() == Some(root))
}

fn title_of(app: &AppHandle, anchor: &str, root: &Path) -> String {
    // The frame keeps the project's name whichever checkout it shows.
    let named = app.get_webview_window(anchor).and_then(|w| w.title().ok()).filter(|t| !t.is_empty());
    named.unwrap_or_else(|| root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())
}

fn open_window(app: &AppHandle, anchor: &str, root: &Path, checkout: CheckoutLaunch) -> IdeResult<String> {
    let launch =
        Launch { project: Some(root.to_path_buf().into()), checkout: Some(Box::new(checkout)), ..Default::default() };
    let window = windows::create_checkout_window(app, anchor, title_of(app, anchor, root), launch)?;
    keep_working(app, &representative(app, anchor));
    STATE.lock().behind_since.insert(window.label().to_owned(), Instant::now());
    Ok(window.label().to_owned())
}

/// Whether the window `label` has opened checkout `root` and done what its launch asked.
fn opened(app: &AppHandle, label: &str, root: &Path) -> bool {
    let has_project = app.state::<AppState>().project(label).is_ok_and(|p| !p.light && p.root == root);
    has_project && app.state::<WindowsState>().pending(label).is_none()
}

async fn wait_opened(app: &AppHandle, label: &str, root: &Path) -> bool {
    let until = Instant::now() + OPEN_WAIT;
    while Instant::now() < until {
        if app.get_webview_window(label).is_none() {
            return false;
        }
        if opened(app, label, root) {
            return true;
        }
        tokio::time::sleep(POLL).await;
    }
    false
}

/// Asks the open window `label` to do `then` and waits, a little, until it has.
async fn present(app: &AppHandle, label: &str, then: Option<CheckoutThen>) {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let token = {
        let mut state = STATE.lock();
        state.next_token = state.next_token.wrapping_add(1);
        let token = state.next_token;
        state.presenting.insert(token, tx);
        token
    };
    if app.emit_to(label, PRESENT_EVENT, Present { token, then }).is_ok() {
        let _ = tokio::time::timeout(PRESENT_WAIT, rx).await;
    }
    STATE.lock().presenting.remove(&token);
}

/// A window did what [`present`] asked.
pub fn presented(token: u32) {
    if let Some(done) = STATE.lock().presenting.remove(&token) {
        let _ = done.send(());
    }
}

/// Shows checkout `path` in the frame of the window `caller`, which has another checkout of the
/// same project: the checkout's window opens behind the frame if it has none yet, does `then`
/// (open a chat, a file), and the frame swaps to it. `caller` stays as it is behind the frame,
/// its work going on. A checkout another frame has is brought to the front there instead.
/// `path` may be a folder inside the checkout (where a session works). False when it is not
/// shown: `path` is gone or is no checkout of `caller`'s project, or the window went away first.
pub async fn show(app: &AppHandle, caller: &str, path: &Path, then: Option<CheckoutThen>) -> IdeResult<bool> {
    let Ok(path) = dunce::canonicalize(path) else { return Ok(false) };
    let root = working_tree_of(&path);
    if checkout_root(app, caller).as_deref() == Some(&root) {
        return Ok(true);
    }
    // Only a checkout of the project the frame shows joins the frame this way: a folder of
    // another project is opened as a project, by the user.
    if repository(app, caller) != Some(repository_of(&app.state::<AppState>().factory, &root)) {
        return Ok(false);
    }
    let target = match window_of(app, &root) {
        Some(label) => {
            if !opened(app, &label, &root) {
                wait_opened(app, &label, &root).await;
            }
            present(app, &label, then).await;
            label
        }
        None => {
            let seed_from = checkout_root(app, caller).map(Into::into);
            let label = open_window(app, caller, &root, CheckoutLaunch { seed_from, then })?;
            wait_opened(app, &label, &root).await;
            label
        }
    };
    let Some(window) = app.get_webview_window(&target) else { return Ok(false) };
    if crate::window_groups::in_same_group(app, caller, &target) {
        crate::window_groups::select(app, caller, &target)?;
    } else {
        windows::focus(&window);
    }
    note_shown(app, &target);
    if let Err(error) = crate::window_groups::persist(app).await {
        tracing::warn!(%error, "cannot persist windows after showing a checkout");
    }
    Ok(true)
}

/// Opens a window for checkout `root` behind the frame that shows its project, for an agent that
/// works there while the frame shows another checkout. Whether a window has it or is opening it
/// now; false when no frame shows the project.
pub fn open_behind(app: &AppHandle, root: &Path) -> bool {
    let root = dunce::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    if window_of(app, &root).is_some() {
        return true;
    }
    let repository = repository_of(&app.state::<AppState>().factory, &root);
    let frames: Vec<String> = windows::project_window_labels(app)
        .into_iter()
        .filter(|label| self::repository(app, label).as_ref() == Some(&repository))
        .collect();
    // The frame the user worked in last, when the project is in several.
    let last = app.state::<WindowsState>().last_focused();
    let Some(anchor) = last.filter(|l| frames.contains(l)).or_else(|| frames.first().cloned()) else { return false };
    match open_window(app, &anchor, &root, CheckoutLaunch::default()) {
        Ok(label) => {
            tracing::info!(anchor, label, root = %root.display(), "opened a checkout behind its project's frame");
            true
        }
        Err(error) => {
            tracing::warn!(%error, root = %root.display(), "cannot open a checkout behind its project's frame");
            false
        }
    }
}

/// What [`trim`] knows about a checkout's window that works behind its frame.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Behind {
    pub label: String,
    /// How long it has been behind its frame: since the frame last showed it, or since it opened.
    pub behind_for: Duration,
    /// Its checkout is in use: a session at work in it or waiting on the user there, a run, a
    /// terminal running a command, a debug session, an unsaved document or the project's software
    /// factory. Closing it would end or interrupt that.
    pub in_use: bool,
    /// A frame showed it at least once; false for one opened only for an agent to work in.
    pub was_shown: bool,
}

/// Which of the windows that work behind the frames to close now, given all of them. Each
/// costs a web page's memory (about 120 MB measured) and its checkout's language servers; a
/// closed one opens again when its chat is shown or its agent next acts, at the cost of a
/// first open (its tabs and terminals come back, its page is rebuilt).
///
/// One in use is never closed. Of the idle ones, the [`KEEP_VISITED`] the user looked at last
/// stay, so going back to them is a swap and not a first open; every other one goes once it has
/// been idle behind its frame for [`IDLE_FOR`], which leaves an agent's next turn or a quick
/// look back enough time to find it still open.
///
/// While macOS says memory is short (`pressure`), an idle one the user never looked at (opened
/// only for an agent) goes at once. Ones the user looked at keep the rule above even then:
/// closing the window just left saves nothing, as its Roslyn is back at 3 GB minutes after the
/// user returns, and each return costs a first open.
fn trim(behind: &[Behind], pressure: bool) -> Vec<String> {
    let mut idle: Vec<&Behind> = behind.iter().filter(|b| !b.in_use).collect();
    // Most recently behind first; the label settles ties, so the same windows stay each time.
    idle.sort_by(|a, b| a.behind_for.cmp(&b.behind_for).then_with(|| a.label.cmp(&b.label)));
    let mut visited = 0;
    idle.into_iter()
        .filter(|b| {
            if b.was_shown {
                visited += 1;
                if visited <= KEEP_VISITED {
                    return false;
                }
            }
            b.behind_for >= IDLE_FOR || (pressure && !b.was_shown)
        })
        .map(|b| b.label.clone())
        .collect()
}

/// The windows that work behind the frames now, with what [`trim`] weighs.
fn behind(app: &AppHandle) -> Vec<Behind> {
    let host = &app.state::<AppState>().host;
    let windows = app.state::<WindowsState>();
    let now = Instant::now();
    windows::project_window_labels(app)
        .into_iter()
        // One still opening is on its way to being used.
        .filter(|label| !listed(app, label) && windows.pending(label).is_none() && !windows.is_closing(label))
        .map(|label| {
            let state = STATE.lock();
            Behind {
                behind_for: state.behind_since.get(&label).map_or(Duration::ZERO, |since| now.duration_since(*since)),
                was_shown: state.was_shown.contains(&label),
                in_use: host.window_in_use(&label),
                label,
            }
        })
        .collect()
}

/// Closes the windows behind the frames that [`trim`] gives up. One that came into use since,
/// or that its frame shows by now, stays.
fn trim_now(app: &AppHandle) {
    let state = app.state::<WindowsState>();
    if state.quitting() {
        return;
    }
    for label in trim(&behind(app), ide_core::process::memory_pressure()) {
        if listed(app, &label) || app.state::<AppState>().host.window_in_use(&label) || state.is_closing(&label) {
            continue;
        }
        let Some(window) = app.get_webview_window(&label) else { continue };
        tracing::info!(label, "closing a checkout's window no longer in use behind its frame");
        state.close_requested(&label);
        if window.close().is_err() {
            state.close_settled(&label);
        }
    }
}

/// Looks over the windows behind the frames every [`TRIM_EVERY`], for as long as the app runs.
pub fn start(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut ticks = tokio::time::interval(TRIM_EVERY);
        ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticks.tick().await;
            if app.try_state::<AppState>().is_none() || app.try_state::<WindowsState>().is_none() {
                continue;
            }
            // AppKit and the window list are read on the main thread.
            let on_main = app.clone();
            let _ = app.run_on_main_thread(move || trim_now(&on_main));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(label: &str, minutes: u64, in_use: bool, was_shown: bool) -> Behind {
        Behind { label: label.into(), behind_for: Duration::from_secs(minutes * 60), in_use, was_shown }
    }

    #[test]
    fn a_worktree_no_factory_made_belongs_to_its_own_repository() {
        let temp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(temp.path()).unwrap();
        let (main, tree) = (base.join("payments"), base.join("payments.worktrees").join("spring"));
        let git_dir = main.join(".git/worktrees/spring");
        std::fs::create_dir_all(&git_dir).unwrap();
        std::fs::create_dir_all(&tree).unwrap();
        std::fs::write(git_dir.join("commondir"), "../..\n").unwrap();
        std::fs::write(tree.join(".git"), format!("gitdir: {}\n", git_dir.display())).unwrap();
        let factory = FactoryService::default();
        assert_eq!(repository_of(&factory, &tree), main);
        assert_eq!(repository_of(&factory, &main), main);
    }

    #[test]
    fn a_window_in_use_is_never_closed() {
        let behind = [window("a", 600, true, false), window("b", 600, true, true)];
        assert!(trim(&behind, false).is_empty());
    }

    #[test]
    fn the_two_checkouts_looked_at_last_stay_however_long() {
        let behind = [window("a", 300, false, true), window("b", 90, false, true), window("c", 600, false, true)];
        assert_eq!(trim(&behind, false), ["c"]);
    }

    #[test]
    fn one_opened_only_for_an_agent_goes_once_it_has_been_idle() {
        let behind = [window("fresh", 2, false, false), window("old", 5, false, false)];
        assert_eq!(trim(&behind, false), ["old"]);
    }

    #[test]
    fn a_third_visited_checkout_gets_the_same_grace() {
        let behind = [
            window("a", 1, false, true),
            window("b", 2, false, true),
            window("c", 3, false, true),
            window("d", 30, false, true),
        ];
        assert_eq!(trim(&behind, false), ["d"]);
    }

    #[test]
    fn under_memory_pressure_only_windows_never_looked_at_go_early() {
        let behind = [
            window("busy", 90, true, false),
            window("just left", 1, false, true),
            window("looked at", 3, false, true),
            window("agent only", 1, false, false),
        ];
        assert_eq!(trim(&behind, true), ["agent only"]);
        // The window the user just switched away from stays, however short memory is.
        assert!(trim(&[window("just left", 0, false, true)], true).is_empty());
    }

    #[test]
    fn the_window_a_project_was_opened_in_counts_as_looked_at() {
        let mut state = State::default();
        // An agent's window opened behind; the main one was in front from the start.
        state.behind_since.insert("agent".into(), Instant::now());
        state.note_shown(Some("/shop".into()), "worktree", vec!["main".into(), "agent".into()]);
        assert!(state.was_shown.contains("main") && state.was_shown.contains("worktree"));
        assert!(!state.was_shown.contains("agent"));
        assert!(state.behind_since.contains_key("main") && !state.behind_since.contains_key("worktree"));
    }

    #[test]
    fn a_working_checkout_does_not_take_a_kept_place() {
        let behind = [window("busy", 1, true, true), window("a", 20, false, true), window("b", 40, false, true)];
        assert!(trim(&behind, false).is_empty());
    }
}
