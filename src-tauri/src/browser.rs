//! Window glue of the built-in browser: one native web view per browser tab, laid over the
//! tab's placeholder in the project window. The views live on the AppKit main thread
//! (`browser_macos`); what they share with commands lives here. Decisions (site policy, element
//! refs, the password rule, buffers) come from `ide-browser`.

use ide_browser::messages::PageMessage;
use ide_browser::{BrowserEvent, Buffers, ConsoleLevel, LoadPhase, LoadReport, LoadTracker, ResponseInfo, SitePolicy};
use ide_core::{IdeError, IdeResult};
use parking_lot::Mutex;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Weak};
use std::time::Duration;
use tauri::ipc::Channel;
use tokio::sync::oneshot;

#[cfg(not(target_os = "macos"))]
pub(crate) use self::unsupported as native;
#[cfg(target_os = "macos")]
pub(crate) use crate::browser_macos as native;

/// The browsing profile and site approvals of one project, shared by its browser tabs.
pub struct ProjectBrowser {
    /// The project's root (or the window's label for a window without a local project).
    pub key: String,
    pub policy: Mutex<SitePolicy>,
    approvals: PathBuf,
}

impl ProjectBrowser {
    /// Persists the sites allowed always; a failure is logged, the approval still holds now.
    pub fn save(&self) {
        let always = self.policy.lock().always();
        if let Err(error) = ide_browser::policy::save_approvals(&self.approvals, &always) {
            tracing::warn!(%error, "browser site approvals");
        }
    }
}

/// What a native view shares with the commands that drive it.
pub struct ViewShared {
    pub id: u32,
    pub window: String,
    pub project: Arc<ProjectBrowser>,
    events: Channel<BrowserEvent>,
    pub buffers: Mutex<Buffers>,
    /// Claude is driving: real clicks and keys in the page take over, and navigations to sites
    /// Claude may not open are stopped.
    pub driving: AtomicBool,
    pub focused: AtomicBool,
    /// Lies below the IDE's page for a capture: no click or key of the user is for it.
    pub unseen: AtomicBool,
    /// Its pages run no script, so one is ready as soon as it has loaded.
    pub scriptless: AtomicBool,
    /// A pinned tab keeps its site (`docs.stripe.com`, `localhost:3001`): a link to another one
    /// opens in a new tab.
    pub pinned_site: Mutex<Option<String>>,
    /// The page's own word of its address and title: the native view learns a new title late.
    pub page_title: Mutex<(String, String)>,
    /// The method of the main-frame navigation under way (a form post is `POST`), by its URL.
    pub document_method: Mutex<Option<(String, String)>>,
    load: Mutex<LoadTracker>,
    /// Answers the navigation a `browser_navigate` call waits for.
    waiting: Mutex<Option<oneshot::Sender<LoadState>>>,
}

/// How often a running load is looked at.
const TICK: Duration = Duration::from_millis(100);
/// Once it is slow, it is looked at less often.
const SLOW_TICK: Duration = Duration::from_millis(500);
/// A cancelled navigation counts as stopped when nothing takes its place in this time.
const CANCEL_SETTLE: Duration = Duration::from_millis(300);

fn now_ms() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64() * 1000.0)
}

impl ViewShared {
    pub fn emit(&self, event: BrowserEvent) {
        let _ = self.events.send(event);
    }

    /// The native view's response to a main-frame navigation: its status and headers, which the
    /// page's own script can't read.
    pub fn on_document_response(&self, url: String, response: ResponseInfo) {
        let method = self.document_method.lock().clone().filter(|(u, _)| *u == url).map(|(_, m)| m);
        let entry = self.buffers.lock().document(method.as_deref().unwrap_or("GET"), &url, now_ms(), response, None);
        self.load.lock().status(entry.status);
        self.emit(BrowserEvent::Network { entry });
    }

    /// The IDE opens a page here; the answer of the call that waits for it. An earlier call still
    /// waiting hears that its page was replaced.
    pub fn expect_load(&self) -> oneshot::Receiver<LoadState> {
        self.load.lock().begin(now_ms());
        self.answer(LoadState::Replaced);
        let (tx, rx) = oneshot::channel();
        *self.waiting.lock() = Some(tx);
        rx
    }

    /// The answer of a call whose page is the one shown.
    pub fn loaded_already(&self) -> oneshot::Receiver<LoadState> {
        let (tx, rx) = oneshot::channel();
        let _ = tx.send(LoadState::Loaded { report: self.load.lock().report() });
        rx
    }

    /// Answers the call waiting for this view's page, if any.
    pub fn answer(&self, state: LoadState) {
        if let Some(tx) = self.waiting.lock().take() {
            let _ = tx.send(state);
        }
    }

    /// A main-frame navigation started: it is watched until the page is ready.
    pub fn load_started(self: &Arc<Self>) {
        let (generation, report) = {
            let mut load = self.load.lock();
            load.started(now_ms());
            (load.generation(), load.report())
        };
        self.emit(BrowserEvent::Load { report });
        tauri::async_runtime::spawn(watch(Arc::downgrade(self), generation));
    }

    pub fn load_committed(&self) {
        self.load.lock().committed();
    }

    pub fn load_finished(&self) {
        let now = now_ms();
        let report = {
            let mut load = self.load.lock();
            if self.scriptless.load(Ordering::Relaxed) {
                // Nothing of the page's own can still run. Settled under this lock, `watch` has no say in the next load.
                load.committed();
                load.finished(now);
                load.tick(now + 2.0 * ide_browser::load::QUIET_MS)
            } else {
                load.finished(now);
                None
            }
        };
        if let Some(report) = report {
            self.tell(report, false);
        }
    }

    fn tell(&self, report: LoadReport, by_user: bool) {
        match report.phase {
            LoadPhase::Ready => self.answer(LoadState::Loaded { report: report.clone() }),
            // Without the document's own answer there is nothing to read yet: the call waits on.
            LoadPhase::Slow if report.status.is_some() => self.answer(LoadState::Slow { report: report.clone() }),
            LoadPhase::Stopped => self.answer(LoadState::Stopped { by_user }),
            _ => {}
        }
        self.emit(BrowserEvent::Load { report });
    }

    /// The user pressed Stop.
    pub fn load_stopped(&self) {
        let report = self.load.lock().stopped();
        if let Some(report) = report {
            self.tell(report, true);
        }
    }

    /// The page may not open: `site` isn't allowed.
    pub fn load_blocked(&self, site: String) {
        self.answer(LoadState::Blocked { site });
        let report = self.load.lock().blocked();
        if let Some(report) = report {
            self.tell(report, false);
        }
    }

    pub fn load_failed(&self, message: String) {
        let report = self.load.lock().failed();
        self.answer(LoadState::Failed { message });
        if let Some(report) = report {
            self.tell(report, false);
        }
    }

    /// The current navigation was cancelled: by another one about to start, or for good (a
    /// download).
    pub fn load_cancelled(self: &Arc<Self>) {
        let generation = self.load.lock().generation();
        let view = Arc::downgrade(self);
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(CANCEL_SETTLE).await;
            let Some(view) = view.upgrade() else { return };
            let report = view.load.lock().cancelled(generation);
            if let Some(report) = report {
                view.tell(report, false);
            }
        });
    }

    pub fn set_focused(&self, focused: bool) {
        if self.focused.swap(focused, Ordering::Relaxed) != focused {
            self.emit(BrowserEvent::Focus { focused });
        }
    }

    /// A message from the page's observer script.
    pub fn on_page_message(&self, json: &str) -> Option<(String, String)> {
        match ide_browser::messages::parse(json)? {
            PageMessage::Console { level, text } => {
                let entry = self.buffers.lock().push_console(ConsoleLevel::parse(&level), &text, now_ms());
                self.emit(BrowserEvent::Console { entry });
            }
            PageMessage::Request { id, method, url, trace_id, via, headers, body } => {
                self.load.lock().request_started(&id, &method, &url, &headers, now_ms());
                let entry = self.buffers.lock().request_started(
                    &id,
                    &method,
                    &url,
                    trace_id,
                    via.as_deref().unwrap_or("fetch"),
                    now_ms(),
                    headers,
                    body.as_deref(),
                );
                self.emit(BrowserEvent::Network { entry });
            }
            PageMessage::Stream { id, open } => self.load.lock().stream(&id, open),
            PageMessage::Response { id, status, ms, error, aborted, headers, content_type, size } => {
                self.load.lock().request_finished(&id, status, error.as_deref(), aborted, now_ms());
                let response = ResponseInfo { status, duration_ms: ms, error, headers, content_type, size };
                if let Some(entry) = self.buffers.lock().request_finished(&id, response) {
                    self.emit(BrowserEvent::Network { entry });
                }
            }
            PageMessage::Body { id, text, size } => {
                if let Some(entry) = self.buffers.lock().response_body(&id, &text, size) {
                    self.emit(BrowserEvent::Network { entry });
                }
            }
            PageMessage::Document { url, content_type, status, ms, size, text } => {
                let response = ResponseInfo { status, duration_ms: ms, content_type, size, ..Default::default() };
                let started = now_ms() - ms.unwrap_or(0.0);
                let method = self.document_method.lock().take().filter(|(u, _)| *u == url).map(|(_, m)| m);
                let entry = self.buffers.lock().document(
                    method.as_deref().unwrap_or("GET"),
                    &url,
                    started,
                    response,
                    text.as_deref(),
                );
                self.emit(BrowserEvent::Network { entry });
            }
            PageMessage::Nav { url, title } => return Some((url, title)),
        }
        None
    }
}

/// Looks at the load of `generation` until it is over or the view is gone.
async fn watch(view: Weak<ViewShared>, generation: u64) {
    loop {
        let slow = {
            let Some(view) = view.upgrade() else { return };
            let (report, watching, phase) = {
                let mut load = view.load.lock();
                let report = if load.watching(generation) { load.tick(now_ms()) } else { None };
                (report, load.watching(generation), load.phase())
            };
            if let Some(report) = report {
                view.tell(report, false);
            }
            if !watching {
                return;
            }
            phase == LoadPhase::Slow
        };
        tokio::time::sleep(if slow { SLOW_TICK } else { TICK }).await;
    }
}

#[derive(Default)]
pub struct BrowserState {
    views: Mutex<HashMap<u32, Arc<ViewShared>>>,
    /// Sleeping views, with the window each belongs to: closed, and to be resumed by another.
    asleep: Mutex<HashMap<u32, String>>,
    projects: Mutex<HashMap<String, Arc<ProjectBrowser>>>,
    next: AtomicU32,
}

impl BrowserState {
    pub fn project(&self, key: &str, data_dir: &std::path::Path) -> Arc<ProjectBrowser> {
        self.projects
            .lock()
            .entry(key.to_owned())
            .or_insert_with(|| {
                let approvals = ide_browser::policy::approvals_path(&data_dir.join("browser"), key);
                let always = ide_browser::policy::load_approvals(&approvals);
                Arc::new(ProjectBrowser { key: key.to_owned(), policy: Mutex::new(SitePolicy::new(always)), approvals })
            })
            .clone()
    }

    pub fn add_view(
        &self,
        window: &str,
        project: Arc<ProjectBrowser>,
        events: Channel<BrowserEvent>,
    ) -> Arc<ViewShared> {
        let id = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        let view = Arc::new(ViewShared {
            id,
            window: window.to_owned(),
            project,
            events,
            buffers: Mutex::new(Buffers::default()),
            driving: AtomicBool::new(false),
            focused: AtomicBool::new(false),
            unseen: AtomicBool::new(false),
            scriptless: AtomicBool::new(false),
            pinned_site: Mutex::new(None),
            page_title: Mutex::new(Default::default()),
            document_method: Mutex::new(None),
            load: Mutex::new(LoadTracker::default()),
            waiting: Mutex::new(None),
        });
        self.views.lock().insert(id, view.clone());
        view
    }

    pub fn view(&self, id: u32) -> IdeResult<Arc<ViewShared>> {
        self.views.lock().get(&id).cloned().ok_or_else(|| IdeError::not_found("this browser tab is closed"))
    }

    pub fn remove_view(&self, id: u32) -> Option<Arc<ViewShared>> {
        self.asleep.lock().remove(&id);
        self.views.lock().remove(&id)
    }

    /// The view is about to sleep: calls to it end, and its window still lets go of it.
    pub fn put_to_sleep(&self, id: u32) -> IdeResult<()> {
        let view = self.views.lock().remove(&id).ok_or_else(|| IdeError::not_found("this browser tab is closed"))?;
        self.asleep.lock().insert(id, view.window.clone());
        Ok(())
    }

    /// The views of `window`, sleeping ones included, removed.
    pub fn remove_window(&self, window: &str) -> Vec<u32> {
        let mut views = self.views.lock();
        let mut ids: Vec<u32> = views.values().filter(|v| v.window == window).map(|v| v.id).collect();
        for id in &ids {
            views.remove(id);
        }
        self.asleep.lock().retain(|id, of| {
            let stays = of != window;
            if !stays {
                ids.push(*id);
            }
            stays
        });
        ids
    }
}

/// Where a view goes, in the main web view's CSS pixels, and the page zoom that scales them.
#[derive(Clone, Copy, Debug, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BrowserFrame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// Of the page's corners: inside another view it is framed as a device.
    #[serde(default)]
    pub radius: f64,
    /// The IDE's zoom (1 = 100%): CSS pixels times this are points.
    pub zoom: f64,
}

/// A page the design book is captured from: drawn, but never seen.
pub struct Unseen {
    pub width: f64,
    pub height: f64,
    pub scheme: ide_browser::capture::CaptureScheme,
    /// Empty cookies and storage instead of the project's.
    pub fresh: bool,
    /// Runs before the page's own scripts.
    pub script: String,
}

/// How a navigation ended, for a caller that waits on it.
#[derive(Clone, Debug, serde::Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum LoadState {
    /// The page is ready.
    Loaded {
        report: LoadReport,
    },
    /// The page is there, but requests of its own haven't answered for a while.
    Slow {
        report: LoadReport,
    },
    /// Still loading after the wait.
    Loading,
    /// Another page was opened in the tab meanwhile.
    Replaced,
    /// Stopped by the user, or it became a download.
    Stopped {
        by_user: bool,
    },
    Failed {
        message: String,
    },
    /// Stopped: Claude may not open `site` yet.
    Blocked {
        site: String,
    },
}

/// Off macOS the pane says the browser isn't available; nothing native exists.
#[cfg(not(target_os = "macos"))]
pub mod unsupported {
    use super::*;
    use tauri::{AppHandle, WebviewWindow};

    fn unavailable<T>() -> IdeResult<T> {
        Err(IdeError::unavailable("The built-in browser is available on macOS only."))
    }

    pub async fn open(
        _: &WebviewWindow,
        _: Arc<ViewShared>,
        _: Option<String>,
        _: [f64; 3],
        _: Option<u32>,
    ) -> IdeResult<()> {
        unavailable()
    }
    pub async fn open_unseen(_: &WebviewWindow, _: Arc<ViewShared>, _: Unseen) -> IdeResult<()> {
        unavailable()
    }
    pub async fn sleep(_: &AppHandle, _: u32) -> IdeResult<()> {
        Ok(())
    }
    pub async fn close(_: &AppHandle, _: u32) -> IdeResult<()> {
        Ok(())
    }
    pub fn close_window(_: &AppHandle, _: Vec<u32>) {}
    pub async fn set_frame(_: &AppHandle, _: u32, _: BrowserFrame, _: bool) -> IdeResult<()> {
        unavailable()
    }
    pub async fn navigate(_: &AppHandle, _: u32, _: String, _: bool) -> IdeResult<LoadState> {
        unavailable()
    }
    pub async fn history(_: &AppHandle, _: u32, _: HistoryOp) -> IdeResult<()> {
        unavailable()
    }
    pub async fn eval_json(_: &AppHandle, _: u32, _: String) -> IdeResult<String> {
        unavailable()
    }
    pub async fn eval_page_json(_: &AppHandle, _: u32, _: String) -> IdeResult<String> {
        unavailable()
    }
    pub async fn snapshot(_: &AppHandle, _: u32, _: f64, _: Option<f64>) -> IdeResult<String> {
        unavailable()
    }
    pub async fn load_html(_: &AppHandle, _: u32, _: String, _: (f64, f64)) -> IdeResult<LoadState> {
        unavailable()
    }
    pub async fn picture(_: &AppHandle, _: u32, _: f64, _: f64) -> IdeResult<Option<Vec<u8>>> {
        unavailable()
    }
    pub async fn pointer_move(_: &AppHandle, _: u32, _: (f64, f64), _: String, _: bool) -> IdeResult<()> {
        unavailable()
    }
    pub async fn pointer_press(_: &AppHandle, _: u32, _: bool) -> IdeResult<()> {
        unavailable()
    }
    pub async fn pointer_hide(_: &AppHandle, _: u32) -> IdeResult<()> {
        Ok(())
    }
    pub async fn click_at(_: &AppHandle, _: u32, _: (f64, f64)) -> IdeResult<()> {
        unavailable()
    }
    pub async fn open_inspector(_: &AppHandle, _: u32) -> IdeResult<()> {
        unavailable()
    }
    pub async fn focus(_: &AppHandle, _: u32, _: bool) -> IdeResult<()> {
        unavailable()
    }
    pub async fn site_data(_: &AppHandle, _: String) -> IdeResult<Vec<ide_browser::site_data::SiteDataRecord>> {
        unavailable()
    }
    pub async fn clear_site_data(_: &AppHandle, _: String, _: Option<Vec<String>>) -> IdeResult<()> {
        unavailable()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum HistoryOp {
    Back,
    Forward,
    Reload,
    Stop,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_lets_go_of_its_own_views_only() {
        let state = BrowserState::default();
        let project = state.project("/p", std::path::Path::new("/nowhere"));
        let open = |window: &str| state.add_view(window, project.clone(), Channel::new(|_| Ok(()))).id;
        let (first, other, second) = (open("main"), open("project-1"), open("main"));
        let mut gone = state.remove_window("main");
        gone.sort_unstable();
        assert_eq!(gone, [first, second]);
        assert!(state.view(first).is_err());
        assert!(state.view(other).is_ok());
        assert!(state.remove_window("main").is_empty());
        // Ids aren't used again: a late call of the old page can't reach a new view.
        assert!(open("main") > second);
    }

    #[test]
    fn a_sleeping_view_takes_no_calls_and_goes_with_its_window() {
        let state = BrowserState::default();
        let project = state.project("/p", std::path::Path::new("/nowhere"));
        let open = |window: &str| state.add_view(window, project.clone(), Channel::new(|_| Ok(()))).id;
        let (slept, woken, other) = (open("main"), open("main"), open("project-1"));
        for id in [slept, woken, other] {
            state.put_to_sleep(id).unwrap();
            assert!(state.view(id).is_err());
        }
        assert!(state.put_to_sleep(slept).is_err());
        // Resumed by another view, it is nobody's any more.
        state.remove_view(woken);
        assert_eq!(state.remove_window("main"), [slept]);
        assert_eq!(state.remove_window("project-1"), [other]);
    }

    #[test]
    fn a_page_without_scripts_is_ready_the_moment_it_has_loaded() {
        let state = BrowserState::default();
        let project = state.project("/p", std::path::Path::new("/nowhere"));
        let view = state.add_view("main", project, Channel::new(|_| Ok(())));
        view.scriptless.store(true, Ordering::Relaxed);
        for _ in 0..2 {
            let mut page = view.expect_load();
            view.load_started();
            assert!(page.try_recv().is_err(), "the page before answers nothing for this one");
            view.load_finished();
            assert!(matches!(page.try_recv(), Ok(LoadState::Loaded { .. })));
        }
    }

    #[test]
    fn a_waiting_navigation_always_hears_how_it_ended() {
        let state = BrowserState::default();
        let project = state.project("/p", std::path::Path::new("/nowhere"));
        let view = state.add_view("main", project, Channel::new(|_| Ok(())));
        let mut first = view.expect_load();
        let mut second = view.expect_load();
        assert!(matches!(first.try_recv(), Ok(LoadState::Replaced)));
        view.load_started();
        assert!(second.try_recv().is_err());
        view.load_stopped();
        assert!(matches!(second.try_recv(), Ok(LoadState::Stopped { by_user: true })));

        // A cancelled navigation nothing replaces (a download) ends too; a replaced one goes on.
        let download = view.expect_load();
        view.load_started();
        view.load_cancelled();
        let state = tauri::async_runtime::block_on(download);
        assert!(matches!(state, Ok(LoadState::Stopped { by_user: false })));
        let page = view.expect_load();
        view.load_started();
        view.load_cancelled();
        view.load_started();
        view.load_finished();
        let state = tauri::async_runtime::block_on(page);
        assert!(matches!(state, Ok(LoadState::Loaded { .. })));
    }
}
