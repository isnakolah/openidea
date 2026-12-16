//! Window glue of the built-in browser: one native web view per browser tab, laid over the
//! tab's placeholder in the project window. The views live on the AppKit main thread
//! (`browser_macos`); what they share with commands lives here. Decisions (site policy, element
//! refs, the password rule, buffers) come from `ide-browser`.

use ide_browser::messages::PageMessage;
use ide_browser::{BrowserEvent, Buffers, ConsoleLevel, ResponseInfo, SitePolicy};
use ide_core::{IdeError, IdeResult};
use parking_lot::Mutex;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use tauri::ipc::Channel;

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
    /// A pinned tab keeps its site (`docs.stripe.com`, `localhost:3001`): a link to another one
    /// opens in a new tab.
    pub pinned_site: Mutex<Option<String>>,
    /// The page's own word of its address and title: the native view learns a new title late.
    pub page_title: Mutex<(String, String)>,
    /// The method of the main-frame navigation under way (a form post is `POST`), by its URL.
    pub document_method: Mutex<Option<(String, String)>>,
}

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
        self.emit(BrowserEvent::Network { entry });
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
            PageMessage::Response { id, status, ms, error, headers, content_type, size } => {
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

#[derive(Default)]
pub struct BrowserState {
    views: Mutex<HashMap<u32, Arc<ViewShared>>>,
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
            pinned_site: Mutex::new(None),
            page_title: Mutex::new(Default::default()),
            document_method: Mutex::new(None),
        });
        self.views.lock().insert(id, view.clone());
        view
    }

    pub fn view(&self, id: u32) -> IdeResult<Arc<ViewShared>> {
        self.views.lock().get(&id).cloned().ok_or_else(|| IdeError::not_found("this browser tab is closed"))
    }

    pub fn remove_view(&self, id: u32) -> Option<Arc<ViewShared>> {
        self.views.lock().remove(&id)
    }

    /// The views of `window`, removed.
    pub fn remove_window(&self, window: &str) -> Vec<u32> {
        let mut views = self.views.lock();
        let ids: Vec<u32> = views.values().filter(|v| v.window == window).map(|v| v.id).collect();
        for id in &ids {
            views.remove(id);
        }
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
    /// The IDE's zoom (1 = 100%): CSS pixels times this are points.
    pub zoom: f64,
}

/// How a navigation ended, for a caller that waits on it.
#[derive(Clone, Debug, serde::Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LoadState {
    Loaded,
    /// Still loading after the wait, or replaced by another navigation.
    Loading,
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

    pub async fn open(_: &WebviewWindow, _: Arc<ViewShared>, _: Option<String>, _: [f64; 3]) -> IdeResult<()> {
        unavailable()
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
}
