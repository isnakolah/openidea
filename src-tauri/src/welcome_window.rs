//! IDEA's Welcome frame: a window that shows the Welcome screen takes a smaller size of its own,
//! centred where it was, and gets its project size back when it opens something. The page says
//! which it shows (`window_set_welcome`).
//!
//! The window-state plugin saves whatever frame a window has under its label, so a window that
//! closes on the Welcome screen would leave the small frame as the next project window's geometry
//! under that label. `welcome-window.json` therefore keeps, per label, the project frame the
//! window had before it went to Welcome (`null`: the default size), and a window that opens a
//! project under that label gets it back. It also keeps the Welcome window's own size.
//!
//! Linux restores window geometry itself (`linux_window_state`); there a window keeps one size.
#![cfg_attr(target_os = "linux", allow(dead_code))]

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// IntelliJ IDEA's Welcome frame, in logical pixels.
const DEFAULT_SIZE: (f64, f64) = (800.0, 650.0);

/// (x, y, width, height).
type Rect = (f64, f64, f64, f64);

/// A project window's frame: outer position and client size in physical pixels, as `window_zoom`
/// keeps them, and whether it was maximized (Windows; on macOS the zoom is a frame like any other).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
struct Frame {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    #[serde(default)]
    maximized: bool,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Store {
    /// The Welcome window's client size, in logical pixels.
    #[serde(default)]
    size: Option<(f64, f64)>,
    /// Windows that show (or closed on) the Welcome screen, by label: the project frame each had.
    #[serde(default)]
    project_frames: HashMap<String, Option<Frame>>,
}

/// The Welcome window's client size: the one it last had, else IDEA's; never below `min`.
fn welcome_size(saved: Option<(f64, f64)>, min: (f64, f64)) -> (f64, f64) {
    let (width, height) =
        saved.filter(|&(w, h)| w.is_finite() && h.is_finite() && w > 0.0 && h > 0.0).unwrap_or(DEFAULT_SIZE);
    (width.max(min.0), height.max(min.1))
}

/// Client `size` (at least `min`) with the window's `decoration` (frame minus client area) centred
/// over `around` inside `work`. Returns the outer position and the client size.
fn centred(around: Rect, size: (f64, f64), min: (f64, f64), decoration: (f64, f64), work: Rect) -> Rect {
    let (dx, dy) = decoration;
    let outer = crate::windows::fit_bounds(around, (size.0 + dx, size.1 + dy), (min.0 + dx, min.1 + dy), work);
    (outer.0, outer.1, (outer.2 - dx).max(1.0), (outer.3 - dy).max(1.0))
}

/// Where a window leaving the Welcome screen goes: back to its saved project frame while that is
/// still on a display (pulled inside its work area), else `default` centred over `welcome`, its
/// Welcome frame. Returns the outer position and client size, and whether to maximize.
fn project_bounds(
    saved: Option<Frame>,
    welcome: Rect,
    default: (f64, f64),
    min: (f64, f64),
    decoration: (f64, f64),
    work: Rect,
    work_areas: &[Rect],
) -> (Rect, bool) {
    if let Some(frame) = saved {
        let size = (f64::from(frame.width), f64::from(frame.height));
        let outer = (f64::from(frame.x), f64::from(frame.y), size.0 + decoration.0, size.1 + decoration.1);
        // The title bar has to be on a display to move the window.
        let grip = (outer.0 + outer.2 / 2.0, outer.1 + (outer.3 / 2.0).min(16.0));
        let on = |a: &&Rect| grip.0 >= a.0 && grip.0 < a.0 + a.2 && grip.1 >= a.1 && grip.1 < a.1 + a.3;
        if let Some(area) = work_areas.iter().find(on) {
            return (centred(outer, size, min, decoration, *area), frame.maximized);
        }
    }
    (centred(welcome, default, min, decoration, work), false)
}

#[cfg(not(target_os = "linux"))]
mod runtime {
    use super::*;
    use crate::windows::WindowsState;
    use parking_lot::Mutex;
    use std::collections::HashSet;
    use std::path::{Path, PathBuf};
    use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow, Window};

    const FILE: &str = "welcome-window.json";

    struct Windows {
        store: Store,
        /// Live windows at the Welcome size now.
        shown: HashSet<String>,
    }

    static STATE: Mutex<Option<Windows>> = Mutex::new(None);

    fn path(app: &AppHandle) -> Option<PathBuf> {
        ide_host::data_dirs::config_dir(&app.config().identifier).ok().map(|dir| dir.join(FILE))
    }

    fn load(path: Option<&Path>) -> Store {
        path.and_then(|p| std::fs::read(p).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// Runs `f` on the state, read from disk on first use, and writes the store down when `f`
    /// says it changed. Never held across a window call: those wait for the main thread, which
    /// takes this lock when a window closes.
    fn with<R>(app: &AppHandle, f: impl FnOnce(&mut Windows) -> (R, bool)) -> R {
        let path = path(app);
        let (result, changed) = {
            let mut guard = STATE.lock();
            let state = guard.get_or_insert_with(|| Windows { store: load(path.as_deref()), shown: HashSet::new() });
            f(state)
        };
        if changed && let Some(path) = path {
            save(path);
        }
        result
    }

    /// Writes the store as it is when the write runs, so writes finishing out of order still leave
    /// the latest one on disk.
    fn save(path: PathBuf) {
        static WRITING: Mutex<()> = Mutex::new(());
        std::mem::drop(tauri::async_runtime::spawn_blocking(move || {
            let _writing = WRITING.lock();
            let Some(store) = STATE.lock().as_ref().map(|s| s.store.clone()) else { return };
            if let Ok(bytes) = serde_json::to_vec_pretty(&store) {
                if let Some(parent) = path.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                let _ = ide_vfs::write_atomic(&path, &bytes);
            }
        }));
    }

    /// The configured project window size and minimum size, in logical pixels.
    fn configured(app: &AppHandle) -> ((f64, f64), (f64, f64)) {
        crate::windows::window_config(app).map_or(((1440.0, 900.0), (400.0, 500.0)), |c| {
            ((c.width, c.height), (c.min_width.unwrap_or(0.0), c.min_height.unwrap_or(0.0)))
        })
    }

    /// A window's frame in physical pixels.
    struct Geometry {
        outer: Rect,
        client: (f64, f64),
        decoration: (f64, f64),
        scale: f64,
        /// The work area of the display the window is on.
        work: Rect,
    }

    fn geometry(window: &Window) -> Option<Geometry> {
        let position = window.outer_position().ok()?;
        let outer = window.outer_size().ok()?;
        let client = window.inner_size().ok()?;
        let scale = window.scale_factor().ok()?;
        let work = work_area(window.current_monitor().ok().flatten().or(window.primary_monitor().ok().flatten())?);
        let (width, height) = (f64::from(outer.width), f64::from(outer.height));
        let client = (f64::from(client.width), f64::from(client.height));
        Some(Geometry {
            outer: (f64::from(position.x), f64::from(position.y), width, height),
            client,
            decoration: ((width - client.0).max(0.0), (height - client.1).max(0.0)),
            scale,
            work,
        })
    }

    fn work_area(monitor: tauri::Monitor) -> Rect {
        let area = monitor.work_area();
        (
            f64::from(area.position.x),
            f64::from(area.position.y),
            f64::from(area.size.width),
            f64::from(area.size.height),
        )
    }

    /// Moves and resizes the window to outer position and client size `bounds`, as `window_zoom`.
    fn set_bounds(window: &Window, bounds: Rect) {
        // A maximized Windows window keeps its maximized state through a move; the window-state
        // plugin may have just maximized a new one.
        #[cfg(windows)]
        if window.is_maximized().unwrap_or(false) {
            let _ = window.unmaximize();
        }
        let _ = window.set_position(PhysicalPosition::new(bounds.0.round() as i32, bounds.1.round() as i32));
        let _ = window.set_size(PhysicalSize::new(bounds.2.round() as u32, bounds.3.round() as u32));
    }

    /// A tab of a window group takes the group's frame: it is never resized on its own.
    fn grouped(app: &AppHandle, label: &str) -> bool {
        app.state::<WindowsState>().groups.lock().group(label).is_some_and(|g| g.members.len() > 1)
    }

    fn place_welcome(window: &Window, geometry: &Geometry, saved: Option<(f64, f64)>, around: Rect, work: Rect) {
        let (_, min) = configured(window.app_handle());
        let size = welcome_size(saved, min);
        let s = geometry.scale;
        set_bounds(
            window,
            centred(around, (size.0 * s, size.1 * s), (min.0 * s, min.1 * s), geometry.decoration, work),
        );
    }

    fn place_project(window: &Window, geometry: &Geometry, saved: Option<Frame>, around: Rect) {
        let (default, min) = configured(window.app_handle());
        let s = geometry.scale;
        let areas: Vec<Rect> = window.available_monitors().unwrap_or_default().into_iter().map(work_area).collect();
        let (bounds, maximized) = project_bounds(
            saved,
            around,
            (default.0 * s, default.1 * s),
            (min.0 * s, min.1 * s),
            geometry.decoration,
            geometry.work,
            &areas,
        );
        set_bounds(window, bounds);
        if maximized {
            let _ = window.maximize();
        }
    }

    /// The page of main window `window` shows the Welcome screen (`welcome`) or something else.
    pub fn set(app: &AppHandle, window: &WebviewWindow, welcome: bool) {
        let label = window.label().to_owned();
        if !crate::windows::is_main_window(&label) || app.state::<WindowsState>().quitting() {
            return;
        }
        let (shown, has_frame) =
            with(app, |s| ((s.shown.contains(&label), s.store.project_frames.contains_key(&label)), false));
        let window = window.as_ref().window();
        let busy = window.is_fullscreen().unwrap_or(true) || window.is_minimized().unwrap_or(true);
        if welcome {
            // Hidden: a background tab, or a window on its way out (Close Project with others open).
            if shown || busy || grouped(app, &label) || !window.is_visible().unwrap_or(false) {
                return;
            }
            let maximized = cfg!(windows) && window.is_maximized().unwrap_or(false);
            if maximized {
                let _ = window.unmaximize();
            }
            let Some(geometry) = geometry(&window) else { return };
            let frame = Frame {
                x: geometry.outer.0 as i32,
                y: geometry.outer.1 as i32,
                width: geometry.client.0 as u32,
                height: geometry.client.1 as u32,
                maximized,
            };
            let size = with(app, |s| {
                s.shown.insert(label.clone());
                // A frame kept from before is the project's: the window was restored at the Welcome size.
                s.store.project_frames.entry(label.clone()).or_insert(Some(frame));
                (s.store.size, true)
            });
            place_welcome(&window, &geometry, size, geometry.outer, geometry.work);
            tracing::debug!(label, "window takes the Welcome size");
        } else if has_frame {
            let geometry = geometry(&window);
            let keep_size = !busy && !window.is_maximized().unwrap_or(true);
            let saved = with(app, |s| {
                s.shown.remove(&label);
                if let Some(g) = geometry.as_ref().filter(|_| keep_size && shown) {
                    s.store.size = Some((g.client.0 / g.scale, g.client.1 / g.scale));
                }
                (s.store.project_frames.remove(&label).flatten(), true)
            });
            if busy || grouped(app, &label) {
                return;
            }
            let Some(geometry) = geometry else { return };
            place_project(&window, &geometry, saved, geometry.outer);
            tracing::debug!(label, "window takes its project size");
        }
    }

    /// Whether a main window built for `welcome` (no launch) or under `label` must be placed by
    /// [`created`] before it shows.
    pub fn places_new(app: &AppHandle, label: &str, welcome: bool) -> bool {
        welcome || with(app, |s| (s.store.project_frames.contains_key(label), false))
    }

    /// A main window was just built, out of any window group. One with nothing to open (Welcome)
    /// takes the Welcome size centred over `anchor`; one that opens something under a label that
    /// last closed on the Welcome screen gets the project frame that label had.
    pub fn created(app: &AppHandle, window: &WebviewWindow, welcome: bool, anchor: Option<&WebviewWindow>) {
        let label = window.label().to_owned();
        let window = window.as_ref().window();
        let Some(geometry) = geometry(&window) else { return };
        let anchor = anchor.and_then(geometry_of);
        if welcome {
            let size = with(app, |s| {
                s.shown.insert(label.clone());
                s.store.project_frames.entry(label.clone()).or_insert(None);
                (s.store.size, true)
            });
            let (around, work) = anchor.map_or((geometry.work, geometry.work), |a| (a.outer, a.work));
            place_welcome(&window, &geometry, size, around, work);
        } else if let Some(saved) = with(app, |s| {
            let saved = s.store.project_frames.remove(&label);
            (saved, saved.is_some())
        }) {
            place_project(&window, &geometry, saved, geometry.work);
        }
    }

    fn geometry_of(window: &WebviewWindow) -> Option<Geometry> {
        geometry(&window.as_ref().window())
    }

    /// A main window that opens something as a tab of a window group takes the group's frame;
    /// its label's saved state is a project frame again from now on.
    pub fn joins_group(app: &AppHandle, label: &str) {
        with(app, |s| ((), s.store.project_frames.remove(label).is_some()));
    }

    /// Remembers the Welcome window's size when one closes.
    pub fn close_requested(window: &Window) {
        let label = window.label();
        let app = window.app_handle();
        if !crate::windows::is_main_window(label) || !with(app, |s| (s.shown.contains(label), false)) {
            return;
        }
        let full = window.is_fullscreen().unwrap_or(true)
            || window.is_minimized().unwrap_or(true)
            || window.is_maximized().unwrap_or(true);
        if let (false, Ok(size), Ok(scale)) = (full, window.inner_size(), window.scale_factor()) {
            let size = (f64::from(size.width) / scale, f64::from(size.height) / scale);
            with(app, |s| {
                s.store.size = Some(size);
                ((), true)
            });
        }
    }

    pub fn forget(label: &str) {
        if let Some(state) = STATE.lock().as_mut() {
            state.shown.remove(label);
        }
    }
}

#[cfg(not(target_os = "linux"))]
pub use runtime::{close_requested, created, forget, joins_group, places_new, set};

#[cfg(target_os = "linux")]
pub fn set(_app: &tauri::AppHandle, _window: &tauri::WebviewWindow, _welcome: bool) {}

#[cfg(test)]
mod tests {
    use super::*;

    const WORK: Rect = (0.0, 50.0, 1920.0, 1000.0);
    const MIN: (f64, f64) = (400.0, 500.0);

    #[test]
    fn welcome_size_is_the_remembered_one_else_ideas() {
        assert_eq!(welcome_size(None, MIN), (800.0, 650.0));
        assert_eq!(welcome_size(Some((900.0, 700.0)), MIN), (900.0, 700.0));
        assert_eq!(welcome_size(Some((300.0, 200.0)), MIN), (400.0, 500.0));
        assert_eq!(welcome_size(Some((f64::NAN, 700.0)), MIN), (800.0, 650.0));
        assert_eq!(welcome_size(Some((0.0, 700.0)), MIN), (800.0, 650.0));
    }

    #[test]
    fn welcome_frame_is_centred_where_the_project_window_was() {
        let project = (100.0, 100.0, 1440.0, 900.0);
        let bounds = centred(project, (800.0, 650.0), MIN, (0.0, 0.0), WORK);
        assert_eq!(bounds, (420.0, 225.0, 800.0, 650.0));
        // The decoration is outside the client size and part of the frame that is centred.
        let bounds = centred(project, (800.0, 650.0), MIN, (0.0, 28.0), WORK);
        assert_eq!(bounds, (420.0, 211.0, 800.0, 650.0));
    }

    #[test]
    fn welcome_frame_stays_inside_the_work_area() {
        // A project window hanging off the right edge.
        let bounds = centred((1500.0, 600.0, 1440.0, 900.0), (800.0, 650.0), MIN, (0.0, 0.0), WORK);
        assert_eq!(bounds, (1120.0, 400.0, 800.0, 650.0));
        // A small display.
        let small = (0.0, 0.0, 700.0, 600.0);
        assert_eq!(centred(small, (800.0, 650.0), MIN, (0.0, 0.0), small), (0.0, 0.0, 700.0, 600.0));
    }

    #[test]
    fn leaving_welcome_restores_the_saved_project_frame() {
        let saved = Frame { x: 40, y: 80, width: 1600, height: 900, maximized: true };
        let welcome = (560.0, 225.0, 800.0, 650.0);
        let (bounds, maximized) = project_bounds(Some(saved), welcome, (1440.0, 900.0), MIN, (0.0, 0.0), WORK, &[WORK]);
        assert_eq!(bounds, (40.0, 80.0, 1600.0, 900.0));
        assert!(maximized);
    }

    #[test]
    fn a_saved_frame_off_every_display_gives_way_to_the_default() {
        let saved = Frame { x: 4000, y: 80, width: 1600, height: 900, maximized: false };
        let welcome = (560.0, 225.0, 800.0, 650.0);
        let (bounds, maximized) = project_bounds(Some(saved), welcome, (1440.0, 900.0), MIN, (0.0, 0.0), WORK, &[WORK]);
        // Centred across the Welcome frame, kept inside the work area.
        assert_eq!(bounds, (240.0, 150.0, 1440.0, 900.0));
        assert!(!maximized);
    }

    #[test]
    fn a_saved_frame_larger_than_its_display_is_pulled_inside() {
        let laptop = (0.0, 25.0, 1512.0, 920.0);
        let saved = Frame { x: 10, y: 30, width: 2000, height: 1200, maximized: false };
        let (bounds, _) =
            project_bounds(Some(saved), (0.0, 0.0, 800.0, 650.0), (1440.0, 900.0), MIN, (0.0, 0.0), laptop, &[laptop]);
        assert_eq!(bounds, (0.0, 25.0, 1512.0, 920.0));
    }

    #[test]
    fn without_a_saved_frame_the_default_size_fits_the_work_area() {
        let laptop = (0.0, 25.0, 1280.0, 775.0);
        let welcome = (240.0, 87.0, 800.0, 650.0);
        let (bounds, _) = project_bounds(None, welcome, (1440.0, 900.0), MIN, (0.0, 0.0), laptop, &[laptop]);
        assert_eq!(bounds, (0.0, 25.0, 1280.0, 775.0));
    }

    #[test]
    fn the_store_reads_back_what_it_wrote() {
        let mut store = Store { size: Some((820.0, 640.0)), ..Store::default() };
        store.project_frames.insert("main".into(), Some(Frame { x: 1, y: 2, width: 3, height: 4, maximized: false }));
        store.project_frames.insert("project-1".into(), None);
        let read: Store = serde_json::from_slice(&serde_json::to_vec(&store).unwrap()).unwrap();
        assert_eq!(read.size, store.size);
        assert_eq!(read.project_frames, store.project_frames);
        // An older or damaged file reads as empty rather than failing.
        let empty: Store = serde_json::from_str("{}").unwrap();
        assert!(empty.size.is_none() && empty.project_frames.is_empty());
    }
}
