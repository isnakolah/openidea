//! Checkouts kept warm across a window's switch between the checkouts of one project (the main
//! one and its agents' worktrees): the window leaves its project running, events muted, and
//! takes it back when it switches there again, its index and language servers as it left them.
//! Up to [`WARM_LIMIT`] projects per window, the one shown included; the least recently shown
//! beyond that close, unless a run or a terminal command of theirs is still going. Any other
//! open or close in the window closes them all.
//!
//! A parked checkout's runs and terminals keep running, so what its agents started there goes
//! on while the window shows another checkout; the window reattaches to them when it comes back.

use crate::Host;
use crate::project::Project;
use ide_core::event::CheckoutActivity;
use ide_core::{EventSink, IdeEvent, SharedSink};
use parking_lot::Mutex;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Projects one window keeps loaded, the one it shows included.
pub(crate) const WARM_LIMIT: usize = 3;
/// How long a switch the frontend announced waits for its open; a cancelled one lapses.
const SWITCH_TTL: Duration = Duration::from_secs(60);
const KEY_PREFIX: &str = "warm:";

/// A project's window end of its events: passed on to the window that shows the project, and
/// while it is parked, dropped except for what the user should hear about from the background
/// ([`IdeEvent::CheckoutActivity`]). A window that takes a parked checkout over retargets it.
pub(crate) struct Gate {
    live: AtomicBool,
    inner: parking_lot::RwLock<SharedSink>,
    root: PathBuf,
    debugger: Option<Arc<ide_dap::DebugManager>>,
}

impl Gate {
    /// A live gate to `inner` for the project at `root`; `debugger` names its parked sessions.
    pub(crate) fn new(inner: SharedSink, root: &Path, debugger: Option<Arc<ide_dap::DebugManager>>) -> Arc<Self> {
        Arc::new(Self {
            live: AtomicBool::new(true),
            inner: parking_lot::RwLock::new(inner),
            root: root.into(),
            debugger,
        })
    }

    pub(crate) fn set_live(&self, live: bool) {
        self.live.store(live, Ordering::Release);
    }

    pub(crate) fn is_live(&self) -> bool {
        self.live.load(Ordering::Acquire)
    }

    /// The events go to `inner` from now on: another window shows the project.
    pub(crate) fn retarget(&self, inner: SharedSink) {
        *self.inner.write() = inner;
    }

    /// What a parked project's `event` tells the user, if anything.
    fn background(&self, event: &IdeEvent) -> Option<CheckoutActivity> {
        match event {
            IdeEvent::RunExited { run, code } => Some(CheckoutActivity::RunExited { run: *run, code: *code }),
            IdeEvent::Debug { session, event: ide_core::event::DebugEvent::Stopped { reason, .. } } => {
                let name = self
                    .debugger
                    .as_ref()
                    .and_then(|d| d.sessions(None).into_iter().find(|s| s.id == *session))
                    .map(|s| s.name)
                    .unwrap_or_default();
                Some(CheckoutActivity::DebugPaused { session: *session, name, reason: reason.clone() })
            }
            _ => None,
        }
    }
}

impl EventSink for Gate {
    fn emit(&self, event: IdeEvent) {
        if self.is_live() {
            self.inner.read().emit(event);
        } else if let Some(activity) = self.background(&event) {
            let root = self.root.clone().into();
            self.inner.read().emit(IdeEvent::CheckoutActivity { root, activity });
        }
    }
}

#[derive(Default)]
pub(crate) struct WarmProjects {
    /// Windows about to open another checkout of their project, since when.
    switching: Mutex<HashMap<String, Instant>>,
    /// Per window, the roots it parked, least recently shown first.
    parked: Mutex<HashMap<String, Vec<PathBuf>>>,
}

impl WarmProjects {
    /// The key a parked project of `window` is registered under among the host's projects.
    pub(crate) fn key(window: &str, root: &Path) -> String {
        format!("{KEY_PREFIX}{window}\u{1f}{}", root.display())
    }

    pub(crate) fn is_key(window: &str) -> bool {
        window.starts_with(KEY_PREFIX)
    }

    /// The window's next open switches to another checkout of its project: park, don't close.
    pub(crate) fn mark_switching(&self, window: &str) {
        self.switching.lock().insert(window.to_owned(), Instant::now());
    }

    /// Whether the open starting now in `window` is a switch it announced (once).
    fn take_switching(&self, window: &str) -> bool {
        self.switching.lock().remove(window).is_some_and(|at| at.elapsed() < SWITCH_TTL)
    }

    /// Records `root` as parked by `window`, most recently shown; returns the roots past the
    /// limit, to close.
    fn push(&self, window: &str, root: &Path) -> Vec<PathBuf> {
        let mut parked = self.parked.lock();
        let list = parked.entry(window.to_owned()).or_default();
        list.retain(|r| r != root);
        list.push(root.to_path_buf());
        let over = list.len().saturating_sub(WARM_LIMIT - 1);
        list.drain(..over).collect()
    }

    /// Whether `window` had `root` parked; it no longer has.
    fn take(&self, window: &str, root: &Path) -> bool {
        let mut parked = self.parked.lock();
        let Some(list) = parked.get_mut(window) else { return false };
        let before = list.len();
        list.retain(|r| r != root);
        let found = list.len() != before;
        if list.is_empty() {
            parked.remove(window);
        }
        found
    }

    /// Puts `roots` back as the least recently shown of `window`, ahead of the others: they
    /// were past the limit but still busy.
    fn keep(&self, window: &str, roots: Vec<PathBuf>) {
        if roots.is_empty() {
            return;
        }
        let mut parked = self.parked.lock();
        let list = parked.entry(window.to_owned()).or_default();
        list.splice(0..0, roots);
    }

    /// The window that keeps `root` parked: `window` itself first, else any other.
    fn holder(&self, window: &str, root: &Path) -> Option<String> {
        let parked = self.parked.lock();
        if parked.get(window).is_some_and(|list| list.iter().any(|r| r == root)) {
            return Some(window.to_owned());
        }
        parked.iter().find(|(_, list)| list.iter().any(|r| r == root)).map(|(w, _)| w.clone())
    }

    /// The roots `window` keeps parked, least recently shown first.
    fn roots(&self, window: &str) -> Vec<PathBuf> {
        self.parked.lock().get(window).cloned().unwrap_or_default()
    }

    /// Every root `window` parked; none is parked any more.
    fn drain(&self, window: &str) -> Vec<PathBuf> {
        self.parked.lock().remove(window).unwrap_or_default()
    }
}

impl Host {
    /// Sets what opens a window for a checkout no window has, behind the frame of its project
    /// (the desktop shell; a server has no windows to open).
    pub fn set_checkout_opener(&self, opener: crate::CheckoutOpener) {
        *self.checkout_opener.write() = Some(opener);
    }

    /// Asks for a window on the checkout at `root`; whether one is being opened.
    pub(crate) fn open_checkout(&self, root: &Path) -> bool {
        let opener = self.checkout_opener.read().clone();
        opener.is_some_and(|open| open(root))
    }

    /// The window is about to open another checkout of its project: the open keeps the project
    /// it leaves warm.
    pub fn prepare_checkout_switch(&self, window: &str) {
        self.warm.mark_switching(window);
    }

    /// Whether the open starting now in `window` was announced as a switch.
    pub(crate) fn opening_switch(&self, window: &str) -> bool {
        self.warm.take_switching(window)
    }

    /// Takes `window`'s project out of the window and keeps it running, quiet: its index, watcher,
    /// language servers, runs, terminals, debug sessions and agents go on, and its unsaved
    /// documents stay with it; the window stops reading them. A project other windows still show
    /// only loses this window. False when the window has no project or a LightEdit one.
    pub(crate) fn park_project(&self, window: &str) -> bool {
        let project = {
            let mut projects = self.projects.write();
            match projects.get(window) {
                Some(p) if !p.light => projects.remove(window),
                _ => None,
            }
        };
        let Some(project) = project else { return false };
        // The window says again which worktree it shows when it is back.
        project.places.leave(window);
        if project.views.park(window) {
            self.leave_project(window, &project);
            return true;
        }
        project.gate.retarget((self.sink_for)(window));
        project.gate.set_live(false);
        project.files_events_active.store(false, Ordering::Release);
        // Only this window stops listening: another one may show the same project's agents.
        project.agents.unsubscribe(window);
        self.automations.switch_parked(project.agents.project_root());
        // Clean documents close; unsaved ones stay registered for the window to reopen.
        project.documents.release_client_refs();
        if let Some(plugins) = self.plugin_host()
            && self.windows_for_root(&project.root).is_empty()
        {
            plugins.project_closed(&project.root, window);
        }
        let owner = self.owner_window(window).to_owned();
        let key = WarmProjects::key(window, &project.root);
        self.terminals.drop_viewer(&owner);
        self.terminals.move_key(&owner, &key);
        self.debugger.move_owner(&owner, &key);
        self.run_clients.mute_root(self, &project.root);
        let root = project.root.clone();
        self.projects.write().insert(key, project);
        let (busy, idle): (Vec<PathBuf>, Vec<PathBuf>) =
            self.warm.push(window, &root).into_iter().partition(|old| self.parked_busy(window, old));
        self.warm.keep(window, busy);
        for old in idle {
            self.close_project_detached(&WarmProjects::key(window, &old));
        }
        true
    }

    /// Whether `window`'s parked checkout at `root` has work that a close would end: a run, a
    /// terminal running a command, a debug session or an unsaved document.
    fn parked_busy(&self, window: &str, root: &Path) -> bool {
        let key = WarmProjects::key(window, root);
        let project = self.projects.read().get(&key).cloned();
        !self.processes.running_in(root).is_empty()
            || self.terminals.has_busy_key(&key)
            || project.as_ref().is_some_and(|p| self.terminals.has_busy_key(p.views.key()))
            || !self.debugger.sessions(Some(&key)).is_empty()
            || project.is_some_and(|p| p.documents.has_dirty())
    }

    /// Whether the checkout the window `window` has open is in use: a session at work in it or
    /// waiting on the user there, a run, a terminal running a command, a debug session or an
    /// unsaved document; or the project's software factory runs from it. A window that works
    /// behind its frame stays while this holds.
    pub fn window_in_use(&self, window: &str) -> bool {
        let Ok(project) = self.project(window) else { return false };
        project.agents.has_active_task_in(&project.root)
            || !self.processes.running_in(&project.root).is_empty()
            || self.terminals.has_busy_key(window)
            || self.terminals.has_busy_key(project.views.key())
            || !self.debugger.sessions(Some(window)).is_empty()
            || project.documents.has_dirty()
            || self.factory.runs_from(&project)
    }

    /// Takes `window`'s project out of the window before it shows another one: parked on a
    /// switch, where it keeps its untitled drafts; closed otherwise, its drafts going to `carried`
    /// when this window was its last.
    pub(crate) fn leave_for_open(&self, window: &str, switching: bool, carried: &mut crate::project::UntitledBuffers) {
        if !(switching && self.park_project(window)) {
            self.close_project_for_switch(window, carried);
        }
    }

    /// The parked project at `root` shown in `window` again: `window`'s own when `switching`, or
    /// another window's, taken over (one project per folder). The project `window` shows now is
    /// parked in its place on a switch, closed otherwise (see [`Self::leave_for_open`]).
    /// `carried`: the untitled drafts that follow the window, kept for the caller when this fails.
    pub(crate) fn unpark_project(
        &self,
        window: &str,
        root: &Path,
        switching: bool,
        carried: &mut crate::project::UntitledBuffers,
    ) -> Option<crate::project::OpenedProject> {
        let holder = self.warm.holder(window, root)?;
        if holder == window && !switching {
            return None;
        }
        let key = WarmProjects::key(&holder, root);
        let parked = self.projects.read().get(&key).cloned()?;
        if !self.warm.take(&holder, root) {
            return None;
        }
        self.leave_for_open(window, switching, carried);
        if !parked.views.attach(window, (self.window_sink_for)(window)) {
            return None;
        }
        let project = self.projects.write().remove(&key)?;
        let owner = self.owner_window(window);
        self.terminals.move_key(&key, owner);
        self.debugger.move_owner(&key, owner);
        project.gate.retarget(crate::diagnostics_store::recording(self.diagnostics.clone(), project.views.clone()));
        project.gate.set_live(true);
        project.files_events_active.store(true, Ordering::Release);
        self.insert_project(window, project.clone());
        let carried_untitled = Some(crate::project::restore_untitled(&project, std::mem::take(carried)));
        let status = project.index.status();
        project.sink.emit(IdeEvent::IndexState {
            indexing: status.indexing,
            scan: status.scan,
            files: status.files,
            symbols: status.symbols,
        });
        Some(crate::project::OpenedProject { project, carried_untitled })
    }

    /// `window`'s parked project at `root`, with the key its debug sessions and the terminals the
    /// window opened for itself have (the project's own stay under [`crate::ProjectViews::key`]).
    pub(crate) fn parked_project(&self, window: &str, root: &Path) -> Option<(Arc<Project>, String)> {
        let key = WarmProjects::key(window, root);
        self.projects.read().get(&key).cloned().map(|p| (p, key))
    }

    /// Closes the copy of `root` a window keeps parked, if any: the folder is going away.
    pub(crate) fn close_parked_root(&self, root: &Path) {
        let holders: Vec<String> = self
            .warm
            .parked
            .lock()
            .iter()
            .filter(|(_, list)| list.iter().any(|r| r == root))
            .map(|(w, _)| w.clone())
            .collect();
        for window in holders {
            if self.warm.take(&window, root) {
                self.close_project_detached(&WarmProjects::key(&window, root));
            }
        }
    }

    /// The checkouts `window` keeps in the background, most recently shown first.
    pub fn parked_roots(&self, window: &str) -> Vec<PathBuf> {
        let mut roots = self.warm.roots(window);
        roots.reverse();
        roots
    }

    /// Closes every project `window` parked.
    pub(crate) fn close_parked(&self, window: &str) {
        for root in self.warm.drain(window) {
            self.close_project_detached(&WarmProjects::key(window, &root));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_keeps_the_most_recently_shown_checkouts() {
        let warm = WarmProjects::default();
        let (a, b, c) = (Path::new("/p"), Path::new("/p.worktrees/1"), Path::new("/p.worktrees/2"));
        assert!(warm.push("w", a).is_empty());
        assert!(warm.push("w", b).is_empty());
        assert_eq!(warm.push("w", c), vec![a.to_path_buf()], "the shown one makes three");
        assert!(warm.push("w", b).is_empty(), "parking it again only moves it to the end");
        assert_eq!(warm.parked.lock()["w"], vec![c.to_path_buf(), b.to_path_buf()]);
        assert!(warm.push("other", a).is_empty(), "each window counts its own");

        assert!(warm.take("w", c) && !warm.take("w", c));
        assert_eq!(warm.drain("w"), vec![b.to_path_buf()]);
        assert!(warm.drain("w").is_empty());
    }

    #[test]
    fn a_busy_checkout_past_the_limit_stays_parked() {
        let warm = WarmProjects::default();
        let (a, b, c) = (Path::new("/p"), Path::new("/p.worktrees/1"), Path::new("/p.worktrees/2"));
        warm.push("w", a);
        warm.push("w", b);
        let over = warm.push("w", c);
        assert_eq!(over, vec![a.to_path_buf()]);
        warm.keep("w", over);
        assert_eq!(warm.parked.lock()["w"], vec![a.to_path_buf(), b.to_path_buf(), c.to_path_buf()]);
        assert_eq!(warm.push("w", b), vec![a.to_path_buf()], "the next park offers it first");
    }

    #[test]
    fn only_an_announced_switch_parks_and_only_once() {
        let warm = WarmProjects::default();
        assert!(!warm.take_switching("w"));
        warm.mark_switching("w");
        assert!(warm.take_switching("w"));
        assert!(!warm.take_switching("w"));
        warm.switching.lock().insert("w".into(), Instant::now() - SWITCH_TTL);
        assert!(!warm.take_switching("w"), "a switch that never opened lapses");
    }

    #[test]
    fn a_parked_project_is_no_window() {
        let key = WarmProjects::key("main", Path::new("/p.worktrees/0123abcd"));
        assert!(WarmProjects::is_key(&key) && !WarmProjects::is_key("main"));
        assert!(!crate::mcp::BackgroundProjects::is_key(&key));
    }

    #[test]
    fn a_parked_projects_sink_keeps_only_what_the_user_should_hear() {
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        let inner: SharedSink = Arc::new(move |e: IdeEvent| log.lock().push(e));
        let gate = Gate::new(inner, Path::new("/p.worktrees/1"), None);
        let sink: SharedSink = gate.clone();
        let index = || IdeEvent::IndexState { indexing: false, scan: None, files: 0, symbols: 0 };
        sink.emit(index());
        gate.set_live(false);
        sink.emit(index());
        sink.emit(IdeEvent::RunExited { run: ide_core::RunId(7), code: Some(1) });
        let seen = seen.lock();
        assert_eq!(seen.len(), 2, "the index event while parked is dropped");
        assert!(matches!(
            &seen[1],
            IdeEvent::CheckoutActivity { activity: CheckoutActivity::RunExited { code: Some(1), .. }, .. }
        ));
    }

    #[test]
    fn a_retargeted_gate_reaches_the_new_window() {
        let (a, b) = (Arc::new(Mutex::new(0)), Arc::new(Mutex::new(0)));
        let (ca, cb) = (a.clone(), b.clone());
        let gate = Gate::new(Arc::new(move |_: IdeEvent| *ca.lock() += 1), Path::new("/p"), None);
        gate.retarget(Arc::new(move |_: IdeEvent| *cb.lock() += 1));
        gate.emit(IdeEvent::IndexState { indexing: false, scan: None, files: 0, symbols: 0 });
        assert_eq!((*a.lock(), *b.lock()), (0, 1));
    }
}
