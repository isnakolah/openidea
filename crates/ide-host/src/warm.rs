//! Checkouts kept warm across a window's switch between the checkouts of one project (the main
//! one and its agents' worktrees): the window leaves its project running, events muted, and
//! takes it back when it switches there again, its index and language servers as it left them.
//! Up to [`WARM_LIMIT`] projects per window, the one shown included; the least recently shown
//! beyond that close, unless a run or a terminal command of theirs is still going. Any other
//! open or close in the window closes them all.
//!
//! A parked checkout's runs and terminals keep running, so what its agents started there goes
//! on while the window shows another checkout; the window reattaches to them when it comes back.

use crate::project::Project;
use crate::{DetachedClose, Host, ShutdownWork};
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

/// A project's window sink that goes quiet while the project is parked.
pub(crate) struct Gated {
    inner: SharedSink,
    live: Arc<AtomicBool>,
}

impl Gated {
    /// `inner`, passed on only while `live` is set.
    pub(crate) fn sink(inner: SharedSink, live: Arc<AtomicBool>) -> SharedSink {
        Arc::new(Self { inner, live })
    }
}

impl EventSink for Gated {
    fn emit(&self, event: IdeEvent) {
        if self.live.load(Ordering::Acquire) {
            self.inner.emit(event);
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

    /// Every root `window` parked; none is parked any more.
    fn drain(&self, window: &str) -> Vec<PathBuf> {
        self.parked.lock().remove(window).unwrap_or_default()
    }
}

impl Host {
    /// The window is about to open another checkout of its project: the open keeps the project
    /// it leaves warm.
    pub fn prepare_checkout_switch(&self, window: &str) {
        self.warm.mark_switching(window);
    }

    /// Whether the open starting now in `window` was announced as a switch.
    pub(crate) fn opening_switch(&self, window: &str) -> bool {
        self.warm.take_switching(window)
    }

    /// Takes `window`'s project out of the window and keeps it running, quiet: its index, watcher
    /// and language servers stay, and so do its runs and terminals, which the window stops
    /// reading. Its documents and debug sessions end as on a close. False when the window has no
    /// project or a LightEdit one.
    pub(crate) fn park_project(&self, window: &str) -> bool {
        let project = {
            let mut projects = self.projects.write();
            match projects.get(window) {
                Some(p) if !p.light => projects.remove(window),
                _ => None,
            }
        };
        let Some(project) = project else { return false };
        project.events_live.store(false, Ordering::Release);
        project.files_events_active.store(false, Ordering::Release);
        project.agents.detach_ui_sinks();
        for doc in project.documents.open_documents() {
            // Reference-counted: one close per client that opened it.
            for _ in 0..64 {
                if !project.documents.open_documents().contains(&doc) {
                    break;
                }
                project.documents.close(doc);
            }
        }
        if let Some(plugins) = self.plugin_host() {
            plugins.project_closed(&project.root, window);
        }
        let owner = self.owner_window(window).to_owned();
        let key = WarmProjects::key(window, &project.root);
        self.terminals.move_key(&owner, &key);
        self.run_clients.mute_root(self, &project.root);
        let handle = self.spawn_project_shutdown(ShutdownWork {
            notebooks: Vec::new(),
            bridges: Vec::new(),
            lsp: None,
            debug: Some((self.debugger.clone(), owner.clone(), Some(project.root.clone()))),
            agents: Vec::new(),
            agent_reason: ide_agent::AgentShutdownReason::WindowClose,
            terminals: None,
            processes: None,
            retired: None,
        });
        self.closing.lock().push(DetachedClose { root: None, handle });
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

    /// Whether `window`'s parked checkout at `root` has a run going or a terminal running a command.
    fn parked_busy(&self, window: &str, root: &Path) -> bool {
        !self.processes.running_in(root).is_empty() || self.terminals.has_busy_key(&WarmProjects::key(window, root))
    }

    /// `window`'s parked project at `root`, shown in the window again, the project it shows now
    /// parked in its place. `carried`: the untitled buffers that follow the window.
    pub(crate) fn unpark_project(
        &self,
        window: &str,
        root: &Path,
        carried: &[(String, String, bool)],
    ) -> Option<Arc<Project>> {
        let key = WarmProjects::key(window, root);
        if !self.projects.read().contains_key(&key) || !self.warm.take(window, root) {
            return None;
        }
        if !self.park_project(window) {
            self.close_project_detached(window);
        }
        let project = self.projects.write().remove(&key)?;
        self.terminals.move_key(&key, self.owner_window(window));
        project.events_live.store(true, Ordering::Release);
        project.files_events_active.store(true, Ordering::Release);
        self.insert_project(window, project.clone());
        for (key, text, dirty) in carried {
            let _ = project.documents.restore_untitled_buffer(key, text, *dirty);
        }
        let status = project.index.status();
        project.sink.emit(IdeEvent::IndexState {
            indexing: status.indexing,
            files: status.files,
            symbols: status.symbols,
        });
        Some(project)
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
    fn a_parked_projects_sink_is_quiet() {
        let seen = Arc::new(Mutex::new(0));
        let count = seen.clone();
        let inner: SharedSink = Arc::new(move |_: IdeEvent| *count.lock() += 1);
        let live = Arc::new(AtomicBool::new(true));
        let sink = Gated::sink(inner, live.clone());
        let event = || IdeEvent::IndexState { indexing: false, files: 0, symbols: 0 };
        sink.emit(event());
        live.store(false, Ordering::Release);
        sink.emit(event());
        assert_eq!(*seen.lock(), 1);
    }
}
