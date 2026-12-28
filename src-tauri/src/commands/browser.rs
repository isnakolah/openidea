//! The built-in browser: native web views over the browser tab's placeholder, Claude's reads and
//! actions on them (by element ref), the console and requests, and the project's site approvals
//! and site data. The native side lives in `crate::browser`.

use crate::browser::{BrowserFrame, BrowserState, HistoryOp, LoadState, Unseen, native};
use crate::state::AppState;
use ide_browser::capture::{self, CaptureCall, CaptureScheme};
use ide_browser::elements::{PageRead, Resolved, valid_ref};
use ide_browser::policy::Access;
use ide_browser::site_data::SiteDataRecord;
use ide_browser::{BrowserEvent, ConsoleEntry, ConsoleLevel, NetworkBody, NetworkEntry, scripts, secrets};
use ide_command::desktop_command;
use ide_core::{IdeError, IdeResult};
use serde::Serialize;
use specta::Type;
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, State, WebviewWindow};

/// The project a window's browser tabs belong to: its root, or the window itself. The checkouts
/// of one project are that project: its worktrees share its sign-ins and allowed sites, each
/// with browser pages of its own.
fn project_key(state: &AppState, window: &str) -> String {
    state
        .host
        .project(window)
        .map_or_else(|_| window.to_owned(), |p| p.repository_root().to_string_lossy().into_owned())
}

fn project(state: &AppState, browser: &BrowserState, window: &str) -> std::sync::Arc<crate::browser::ProjectBrowser> {
    browser.project(&project_key(state, window), &state.host.data_dir)
}

/// Opens a browser view in the calling window (hidden until `browser_set_frame` shows it), at
/// `url` when given; `color` is Claude's pointer colour (sRGB, 0–1). With `resume` it goes on where
/// that sleeping view was, its history included. Answers the view's id.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_open(
    window: WebviewWindow,
    state: State<'_, AppState>,
    browser: State<'_, BrowserState>,
    url: Option<String>,
    color: Option<Vec<f64>>,
    resume: Option<u32>,
    events: Channel<BrowserEvent>,
) -> IdeResult<u32> {
    let url = match url {
        Some(url) => {
            Some(ide_browser::origin::normalize_url(&url).ok_or_else(|| IdeError::invalid("not a web address"))?)
        }
        None => None,
    };
    let color = match color.as_deref() {
        Some(&[r, g, b]) => [r, g, b],
        _ => [0.85, 0.47, 0.34],
    };
    let view = browser.add_view(window.label(), project(&state, &browser, window.label()), events);
    let id = view.id;
    if let Err(error) = native::open(&window, view, url, color, resume).await {
        browser.remove_view(id);
        return Err(error);
    }
    if let Some(asleep) = resume {
        browser.remove_view(asleep);
    }
    Ok(id)
}

#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_close(app: AppHandle, browser: State<'_, BrowserState>, view: u32) -> IdeResult<()> {
    browser.remove_view(view);
    native::close(&app, view).await
}

/// Ends the view's page to free its memory; `browser_open` can go on where it was.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_sleep(app: AppHandle, browser: State<'_, BrowserState>, view: u32) -> IdeResult<()> {
    browser.put_to_sleep(view)?;
    native::sleep(&app, view).await
}

/// Lays the view over its placeholder (CSS pixels of the IDE's page), or hides it.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_set_frame(app: AppHandle, view: u32, frame: BrowserFrame, visible: bool) -> IdeResult<()> {
    native::set_frame(&app, view, frame, visible).await
}

/// Opens `url` in the view; with `wait`, answers once it has loaded (at most 30 seconds).
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_navigate(app: AppHandle, view: u32, url: String, wait: bool) -> IdeResult<LoadState> {
    let url = ide_browser::origin::normalize_url(&url).ok_or_else(|| IdeError::invalid("not a web address"))?;
    native::navigate(&app, view, url, wait).await
}

#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_history(app: AppHandle, view: u32, op: HistoryOp) -> IdeResult<()> {
    native::history(&app, view, op).await
}

/// The page as Claude reads it.
#[derive(Clone, Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BrowserRead {
    pub url: String,
    pub title: String,
    /// One element per line with its ref (`[e4] button "Execute"`).
    pub text: String,
    pub count: u32,
}

async fn read_page(app: &AppHandle, view: u32) -> IdeResult<PageRead> {
    let json = native::eval_json(app, view, scripts::read()).await?;
    PageRead::parse(&json).map_err(IdeError::internal)
}

#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_read(app: AppHandle, view: u32) -> IdeResult<BrowserRead> {
    let page = read_page(&app, view).await?;
    Ok(BrowserRead { text: page.render(), count: page.elements.len() as u32, url: page.url, title: page.title })
}

/// The elements matching `query`, best first.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_find(app: AppHandle, view: u32, query: String) -> IdeResult<BrowserRead> {
    let page = read_page(&app, view).await?;
    let found = page.find(&query, 10);
    let text = if found.is_empty() {
        format!("Nothing on the page matches \"{query}\". Call browser_read to see the whole page.")
    } else {
        found.iter().map(|e| e.line()).collect::<Vec<_>>().join("\n")
    };
    Ok(BrowserRead { text, count: found.len() as u32, url: page.url.clone(), title: page.title.clone() })
}

/// The outcome of Claude's click or typing.
#[derive(Clone, Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BrowserAction {
    pub ok: bool,
    /// The user clicked or typed in the page first: they have the browser now.
    pub took_over: bool,
    pub message: String,
    /// The element acted on (`button "Execute"`).
    pub element: String,
}

impl BrowserAction {
    fn refused(message: String, element: String) -> Self {
        Self { ok: false, took_over: false, message, element }
    }

    fn took_over(element: String) -> Self {
        Self {
            ok: false,
            took_over: true,
            message: "The user took over the browser. Wait until they hand it back before using it again.".into(),
            element,
        }
    }
}

/// The element `reference`, scrolled into view, or why Claude can't act on it.
async fn resolve(app: &AppHandle, view: u32, reference: &str) -> IdeResult<Result<Resolved, String>> {
    if !valid_ref(reference) {
        return Ok(Err(format!(
            "\"{reference}\" is not an element ref: use one from browser_read or browser_find, like e12."
        )));
    }
    let json = native::eval_json(app, view, scripts::resolve(reference, true)).await?;
    let resolved = Resolved::parse(&json).map_err(IdeError::internal)?;
    Ok(match resolved.problem(reference) {
        Some(problem) => Err(problem),
        None => Ok(resolved),
    })
}

/// Moves Claude's pointer onto the element and presses; false when the user took over meanwhile.
async fn press_on(
    app: &AppHandle,
    view: u32,
    driving: &std::sync::atomic::AtomicBool,
    target: &Resolved,
    pill: String,
    animate: bool,
) -> IdeResult<bool> {
    native::pointer_move(app, view, target.rect.center(), pill, animate).await?;
    if !driving.load(Ordering::SeqCst) {
        native::pointer_hide(app, view).await?;
        return Ok(false);
    }
    native::pointer_press(app, view, true).await?;
    if animate {
        tokio::time::sleep(Duration::from_millis(90)).await;
    }
    Ok(true)
}

async fn release(app: &AppHandle, view: u32, animate: bool) -> IdeResult<()> {
    if animate {
        tokio::time::sleep(Duration::from_millis(60)).await;
    }
    native::pointer_press(app, view, false).await
}

/// Clicks element `reference` with a real mouse click; `pill` labels Claude's pointer
/// (`Claude · clicking Execute`), and `animate` glides it there.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_click(
    app: AppHandle,
    browser: State<'_, BrowserState>,
    view: u32,
    reference: String,
    pill: String,
    animate: bool,
) -> IdeResult<BrowserAction> {
    let shared = browser.view(view)?;
    if !shared.driving.load(Ordering::SeqCst) {
        return Ok(BrowserAction::took_over(String::new()));
    }
    let target = match resolve(&app, view, &reference).await? {
        Ok(target) => target,
        Err(problem) => return Ok(BrowserAction::refused(problem, String::new())),
    };
    let element = target.describe();
    if target.disabled {
        return Ok(BrowserAction::refused(format!("{element} is disabled."), element));
    }
    if target.is_select() {
        return Ok(BrowserAction::refused(
            format!("{element} is a dropdown: choose its option with browser_type and the option's label."),
            element,
        ));
    }
    if let Some(cover) = &target.covered_by {
        return Ok(BrowserAction::refused(
            format!("{element} is covered by {cover}: close or scroll past that first."),
            element,
        ));
    }
    if !press_on(&app, view, &shared.driving, &target, pill, animate).await? {
        return Ok(BrowserAction::took_over(element));
    }
    native::click_at(&app, view, target.rect.center()).await?;
    release(&app, view, animate).await?;
    Ok(BrowserAction { ok: true, took_over: false, message: format!("Clicked {element}."), element })
}

#[derive(serde::Deserialize)]
struct Typed {
    ok: bool,
    #[serde(default)]
    error: Option<String>,
}

/// Replaces the text of field `reference` with `text` (an option's label for a dropdown).
/// Password and verification-code fields are refused.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_type(
    app: AppHandle,
    browser: State<'_, BrowserState>,
    view: u32,
    reference: String,
    text: String,
    pill: String,
    animate: bool,
) -> IdeResult<BrowserAction> {
    let shared = browser.view(view)?;
    if !shared.driving.load(Ordering::SeqCst) {
        return Ok(BrowserAction::took_over(String::new()));
    }
    let target = match resolve(&app, view, &reference).await? {
        Ok(target) => target,
        Err(problem) => return Ok(BrowserAction::refused(problem, String::new())),
    };
    let element = target.describe();
    if secrets::is_secret_field(target.input_type.as_deref(), target.autocomplete.as_deref()) {
        return Ok(BrowserAction::refused(secrets::SECRET_REFUSAL.into(), element));
    }
    if !target.editable {
        return Ok(BrowserAction::refused(format!("{element} can't take text: pick a text field."), element));
    }
    if target.disabled {
        return Ok(BrowserAction::refused(format!("{element} is disabled."), element));
    }
    if !press_on(&app, view, &shared.driving, &target, pill, animate).await? {
        return Ok(BrowserAction::took_over(element));
    }
    // A click on a dropdown would open its menu; its option is chosen directly.
    if !target.is_select() {
        native::click_at(&app, view, target.rect.center()).await?;
    }
    release(&app, view, animate).await?;
    let json = native::eval_json(&app, view, scripts::type_text(&reference, &text)).await?;
    let typed: Typed = serde_json::from_str(&json).map_err(|e| IdeError::internal(e.to_string()))?;
    if typed.ok {
        return Ok(BrowserAction { ok: true, took_over: false, message: format!("Typed into {element}."), element });
    }
    let message = match typed.error.as_deref() {
        Some("secret") => secrets::SECRET_REFUSAL.to_owned(),
        Some("stale") => Resolved::parse(r#"{"ok":false,"error":"stale"}"#)
            .ok()
            .and_then(|r| r.problem(&reference))
            .unwrap_or_default(),
        Some("notEditable") => format!("{element} can't take text: pick a text field."),
        Some(other) => other.to_owned(),
        None => format!("Could not type into {element}."),
    };
    Ok(BrowserAction::refused(message, element))
}

/// The page as shown, as base64 JPEG: full size for the pane's still frame, or at most 1280
/// pixels wide for Claude.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_snapshot(app: AppHandle, view: u32, for_agent: bool) -> IdeResult<String> {
    if for_agent {
        native::snapshot(&app, view, 0.75, Some(1280.0)).await
    } else {
        native::snapshot(&app, view, 0.9, None).await
    }
}

/// The page's last `limit` console messages at `level` (`log`, `warn`, `error`) or above.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn browser_console(
    browser: State<'_, BrowserState>,
    view: u32,
    limit: Option<u32>,
    level: Option<String>,
) -> IdeResult<Vec<ConsoleEntry>> {
    let min = level.as_deref().map_or(ConsoleLevel::Debug, ConsoleLevel::parse);
    Ok(browser.view(view)?.buffers.lock().console(limit.unwrap_or(1000) as usize, min))
}

/// The page's last `limit` fetch/XHR requests.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn browser_network(
    browser: State<'_, BrowserState>,
    view: u32,
    limit: Option<u32>,
) -> IdeResult<Vec<NetworkEntry>> {
    Ok(browser.view(view)?.buffers.lock().network(limit.unwrap_or(500) as usize))
}

/// What request `id` of the page sent (Payload) and got back (Response), while still kept in
/// memory. Bodies are never written to disk.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn browser_network_body(browser: State<'_, BrowserState>, view: u32, id: u32) -> IdeResult<NetworkBody> {
    let shared = browser.view(view)?;
    let buffers = shared.buffers.lock();
    if buffers.entry(id).is_none() {
        return Err(IdeError::not_found("this request is no longer in the list"));
    }
    Ok(buffers.body(id).unwrap_or_default())
}

/// Sends captured request `id` again from the page (Replay request): the page's cookies apply,
/// and the replay shows as a new row with a fresh trace id. Answers the replay's status.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_replay(app: AppHandle, browser: State<'_, BrowserState>, view: u32, id: u32) -> IdeResult<u16> {
    let shared = browser.view(view)?;
    let (entry, body) = {
        let buffers = shared.buffers.lock();
        let entry = buffers.entry(id).ok_or_else(|| IdeError::not_found("this request is no longer in the list"))?;
        (entry, buffers.body(id).unwrap_or_default())
    };
    if entry.via == "document" {
        native::navigate(&app, view, entry.url, false).await?;
        return Ok(0);
    }
    let script = scripts::replay(&entry.method, &entry.url, &entry.request_headers, body.payload.as_deref());
    let answer = native::eval_page_json(&app, view, script).await?;
    let status = serde_json::from_str::<serde_json::Value>(&answer)
        .ok()
        .and_then(|v| v.get("status").and_then(serde_json::Value::as_u64))
        .and_then(|s| u16::try_from(s).ok())
        .unwrap_or(0);
    Ok(status)
}

/// Clears the console (`console`), the request list (`network`) or both (`None`).
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn browser_clear_log(browser: State<'_, BrowserState>, view: u32, kind: Option<String>) -> IdeResult<()> {
    let shared = browser.view(view)?;
    let mut buffers = shared.buffers.lock();
    match kind.as_deref() {
        Some("console") => buffers.clear_console(),
        Some("network") => buffers.clear_network(),
        _ => buffers.clear(),
    }
    Ok(())
}

/// Claude starts or stops driving the view: while it drives, the user's first click or key in
/// the page takes over (`BrowserEvent::UserInput`). Stopping hides Claude's pointer.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_set_driving(
    app: AppHandle,
    browser: State<'_, BrowserState>,
    view: u32,
    driving: bool,
) -> IdeResult<()> {
    browser.view(view)?.driving.store(driving, Ordering::SeqCst);
    if !driving {
        native::pointer_hide(&app, view).await?;
    }
    Ok(())
}

/// Pins the view to the site of `url` (a link to another site then asks for a new tab,
/// `BrowserEvent::NewTab`), or unpins it with `None`.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn browser_set_pinned(browser: State<'_, BrowserState>, view: u32, url: Option<String>) -> IdeResult<()> {
    let site = url.as_deref().and_then(ide_browser::Origin::parse).map(|origin| ide_browser::policy::site_of(&origin));
    *browser.view(view)?.pinned_site.lock() = site;
    Ok(())
}

#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_open_inspector(app: AppHandle, view: u32) -> IdeResult<()> {
    native::open_inspector(&app, view).await
}

/// Gives the keyboard to the page (`focused`), or back to the IDE.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_focus(app: AppHandle, view: u32, focused: bool) -> IdeResult<()> {
    native::focus(&app, view, focused).await
}

/// What each site keeps for the calling window's project (cookies, storage, caches).
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_site_data(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> IdeResult<Vec<SiteDataRecord>> {
    native::site_data(&app, project_key(&state, window.label())).await
}

/// Clears what the sites `names` keep for the project, or all of it with no names.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_clear_site_data(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    names: Option<Vec<String>>,
) -> IdeResult<()> {
    native::clear_site_data(&app, project_key(&state, window.label()), names).await
}

/// Whether Claude may open `url` in this project now.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn browser_site_access(
    window: WebviewWindow,
    state: State<'_, AppState>,
    browser: State<'_, BrowserState>,
    url: String,
) -> IdeResult<Access> {
    Ok(project(&state, &browser, window.label()).policy.lock().check(&url))
}

/// Lets Claude open `site` in this project: for this session, or `always` (kept with the project).
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn browser_allow_site(
    window: WebviewWindow,
    state: State<'_, AppState>,
    browser: State<'_, BrowserState>,
    site: String,
    always: bool,
) -> IdeResult<()> {
    let project = project(&state, &browser, window.label());
    if always {
        let changed = project.policy.lock().allow_always(&site);
        if changed {
            project.save();
        }
    } else {
        project.policy.lock().allow_once(&site);
    }
    Ok(())
}

#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn browser_forget_site(
    window: WebviewWindow,
    state: State<'_, AppState>,
    browser: State<'_, BrowserState>,
    site: String,
) -> IdeResult<()> {
    let project = project(&state, &browser, window.label());
    let changed = project.policy.lock().forget(&site);
    if changed {
        project.save();
    }
    Ok(())
}

/// The sites Claude may always open in this project.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn browser_allowed_sites(
    window: WebviewWindow,
    state: State<'_, AppState>,
    browser: State<'_, BrowserState>,
) -> IdeResult<Vec<String>> {
    Ok(project(&state, &browser, window.label()).policy.lock().always())
}

/// The localhost ports the project's run configurations serve on: Claude opens those freely.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub fn browser_set_project_ports(
    window: WebviewWindow,
    state: State<'_, AppState>,
    browser: State<'_, BrowserState>,
    ports: Vec<u16>,
) -> IdeResult<()> {
    project(&state, &browser, window.label()).policy.lock().set_project_ports(ports);
    Ok(())
}

/// Opens an empty page that nobody sees, for a capture of the design book: `width` by `height`, in a
/// scheme, with chance and time that start from the same place. `clock` is in milliseconds since 1970;
/// without it the page has the real time. `fresh`: without the project's cookies and storage.
/// `browser_navigate` and `browser_close` take the id it answers.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
pub async fn browser_capture_open(
    window: WebviewWindow,
    state: State<'_, AppState>,
    browser: State<'_, BrowserState>,
    width: f64,
    height: f64,
    scheme: CaptureScheme,
    fresh: bool,
    seed: u32,
    clock: Option<f64>,
) -> IdeResult<u32> {
    if !(1.0..=10_000.0).contains(&width) || !(1.0..=10_000.0).contains(&height) {
        return Err(IdeError::invalid("a page is 1 to 10,000 pixels wide and high"));
    }
    // Nobody follows what happens in it: a call that waits hears how its page loaded.
    let events = Channel::new(|_| Ok(()));
    let view = browser.add_view(window.label(), project(&state, &browser, window.label()), events);
    let id = view.id;
    let unseen = Unseen { width, height, scheme, fresh, script: capture::start_script(seed, clock) };
    if let Err(error) = native::open_unseen(&window, view, unseen).await {
        browser.remove_view(id);
        return Err(error);
    }
    Ok(id)
}

/// Does one thing in a page of `browser_capture_open` and answers its JSON. A tab of the user's is
/// not captured.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn browser_capture_run(
    app: AppHandle,
    browser: State<'_, BrowserState>,
    view: u32,
    call: CaptureCall,
) -> IdeResult<String> {
    if !browser.view(view)?.unseen.load(Ordering::Relaxed) {
        return Err(IdeError::invalid("this page is not one of a capture"));
    }
    let json = native::eval_json(&app, view, capture::body(&call)).await?;
    capture::answer(&json).map_err(IdeError::invalid)
}

ide_command::desktop_domain!(
    browser_allow_site,
    browser_allowed_sites,
    browser_capture_open,
    browser_capture_run,
    browser_clear_log,
    browser_clear_site_data,
    browser_click,
    browser_close,
    browser_console,
    browser_find,
    browser_focus,
    browser_forget_site,
    browser_history,
    browser_navigate,
    browser_network,
    browser_network_body,
    browser_open,
    browser_open_inspector,
    browser_read,
    browser_replay,
    browser_set_driving,
    browser_set_pinned,
    browser_set_frame,
    browser_set_project_ports,
    browser_site_access,
    browser_site_data,
    browser_sleep,
    browser_snapshot,
    browser_type
);
