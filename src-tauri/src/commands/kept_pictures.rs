//! Kept pictures of the design book's drawings: small JPEGs in the app's cache, for where the canvas has
//! too many drawings to show them live. A view that nobody sees draws the document as the canvas does and
//! WebKit takes the picture; where that can't be done there is never one.

use crate::browser::{BrowserState, LoadState, Unseen, native};
use crate::state::AppState;
use base64::Engine as _;
use ide_browser::capture::CaptureScheme;
use ide_command::desktop_command;
use ide_core::{IdeError, IdeResult};
use ide_workspace::system::SystemSampler;
use parking_lot::Mutex;
use serde::Deserialize;
use specta::Type;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read as _;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, OnceLock, Weak};
use std::time::{Duration, Instant, SystemTime};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State, WebviewWindow};

/// How wide a picture is, in its own pixels.
const WIDTH: f64 = 320.0;
const QUALITY: f64 = 0.8;
/// The largest side of a drawing that is pictured, as of one that is captured.
const LARGEST: u32 = 10_000;
const MOST_KEPT: u64 = 100 << 20;

/// Views that draw at once, over all windows. Who asks decides the order and keeps no more than this waiting
/// (`keptPictures.ts`).
const AT_ONCE: usize = 3;
/// A view nobody needed for this long is closed.
const REST: Duration = Duration::from_secs(20);
/// Then a view makes room for a new one, so that whatever WebKit keeps of its pages goes.
const MOST_USES: u32 = 100;
/// One picture takes no longer.
const PATIENCE: Duration = Duration::from_secs(8);
const BUSY_PERCENT: f32 = 60.0;

static SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(AT_ONCE);
static VIEWS: Mutex<Views> = Mutex::new(Views::new());
type Underway = HashMap<PathBuf, Weak<tokio::sync::Mutex<()>>>;
static UNDERWAY: LazyLock<Mutex<Underway>> = LazyLock::new(Mutex::default);
static LOAD: LazyLock<Mutex<SystemSampler>> = LazyLock::new(Mutex::default);
/// Pictures drawn since the start, for the log.
static COUNT: AtomicU64 = AtomicU64::new(0);
static CACHE: OnceLock<Cache> = OnceLock::new();

/// What a picture depends on: the drawing, by its digest in the book, and the size it is drawn at. Not the
/// theme of the IDE: a drawing is always on light paper.
#[derive(Clone, Debug, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct KeptPictureOf {
    pub digest: String,
    pub width: u32,
    pub height: u32,
}

/// Pictures by what they are of. When they are more than `most` bytes, those used longest ago go; a file's
/// time is when it was last used.
struct Cache {
    dir: PathBuf,
    most: u64,
    /// How many bytes there are; `None` until they were counted.
    size: Mutex<Option<u64>>,
}

impl Cache {
    fn new(dir: PathBuf, most: u64) -> Self {
        Self { dir, most, size: Mutex::new(None) }
    }

    fn path(&self, of: &KeptPictureOf) -> PathBuf {
        let name = blake3::hash(format!("{} {}x{}", of.digest, of.width, of.height).as_bytes()).to_hex();
        self.dir.join(format!("{}.jpg", &name[..32]))
    }

    fn read(&self, of: &KeptPictureOf) -> Option<Vec<u8>> {
        let mut file = File::options().read(true).write(true).open(self.path(of)).ok()?;
        let _ = file.set_modified(SystemTime::now());
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes).ok()?;
        (!bytes.is_empty()).then_some(bytes)
    }

    fn files(&self) -> Vec<(SystemTime, u64, PathBuf)> {
        let entries = fs::read_dir(&self.dir).into_iter().flatten().flatten();
        entries
            .filter_map(|entry| {
                let is = entry.metadata().ok().filter(fs::Metadata::is_file)?;
                Some((is.modified().ok()?, is.len(), entry.path()))
            })
            .collect()
    }

    fn put(&self, of: &KeptPictureOf, bytes: &[u8]) -> IdeResult<()> {
        let mut size = self.size.lock();
        fs::create_dir_all(&self.dir)?;
        let path = self.path(of);
        let before = fs::metadata(&path).map_or(0, |is| is.len());
        ide_vfs::write_atomic(&path, bytes)?;
        let mut now = match *size {
            Some(size) => size.saturating_sub(before) + bytes.len() as u64,
            None => self.files().iter().map(|(_, len, _)| len).sum(),
        };
        if now > self.most {
            let mut files = self.files();
            files.sort_unstable();
            now = files.iter().map(|(_, len, _)| len).sum();
            // A little more than has to go, so that not every new picture looks through all of them.
            let enough = self.most / 10 * 9;
            for (_, len, old) in files {
                if now <= enough {
                    break;
                }
                if old != path && fs::remove_file(&old).is_ok() {
                    now -= len;
                }
            }
        }
        *size = Some(now);
        Ok(())
    }
}

fn cache(state: &AppState) -> &'static Cache {
    CACHE.get_or_init(|| Cache::new(state.host.local_data_dir.join("cache").join("design-pictures"), MOST_KEPT))
}

/// The drawings of a remote project are its host's: nothing of them is kept here.
fn is_remote(state: &AppState, window: &WebviewWindow) -> bool {
    state.remote_dev.get(AppState::owner_window(window.label())).is_some()
}

fn url(jpeg: &[u8]) -> String {
    format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(jpeg))
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> IdeResult<T> {
    tokio::task::spawn_blocking(f).await.map_err(|e| IdeError::internal(e.to_string()))
}

/// The document in a frame like the one the canvas draws it in: same white ground, same scheme, and no script.
/// Of the same origin, so that `SETTLE` can wait for its fonts.
fn page(html: &str, of: &KeptPictureOf, title: &str) -> String {
    let document = html.replace('&', "&amp;").replace('"', "&quot;");
    format!(
        "<!doctype html><meta charset=\"utf-8\"><title>{title}</title>\
         <style>html,body{{margin:0;overflow:hidden;background:white}}\
         iframe{{display:block;border:0;width:{}px;height:{}px;background:white;color-scheme:light}}</style>\
         <iframe sandbox=\"allow-same-origin\" scrolling=\"no\" referrerpolicy=\"no-referrer\" srcdoc=\"{document}\">\
         </iframe>",
        of.width, of.height
    )
}

/// Laying the document out asks for its fonts; with them and its pictures there it stands still. Answers the title
/// of the page this ran in.
const SETTLE: &str = r#"
const inside = document.querySelector("iframe")?.contentDocument;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
if (!inside?.fonts) await wait(300);
else {
  inside.documentElement.getBoundingClientRect();
  const images = [...inside.images].map((image) => image.decode().catch(() => {}));
  await Promise.race([Promise.all([inside.fonts.ready, ...images]), wait(1500)]);
  inside.documentElement.getBoundingClientRect();
}
return document.title;
"#;

/// Leaves nothing of a drawing in a view that is used again.
const CLEAR: &str = r#"document.title = ""; document.body.replaceChildren(); return "";"#;

/// A view that draws one picture after another.
#[derive(Debug, PartialEq)]
struct Kept {
    id: u32,
    window: String,
    uses: u32,
}

/// The views that draw: those in use, and those that wait for the next picture.
struct Views {
    used: usize,
    /// Since when each waits, the longest first.
    idle: Vec<(Instant, Kept)>,
    sweeping: bool,
}

impl Views {
    const fn new() -> Self {
        Self { used: 0, idle: Vec::new(), sweeping: false }
    }

    /// One that waits in `window`; without one there is room for a new view once the others answered are closed.
    fn take(&mut self, window: &str, is_open: impl Fn(u32) -> bool) -> (Option<Kept>, Vec<u32>) {
        self.used += 1;
        // A window that closed took its views along.
        self.idle.retain(|(_, view)| is_open(view.id));
        if let Some(at) = self.idle.iter().rposition(|(_, view)| view.window == window) {
            return (Some(self.idle.remove(at).1), Vec::new());
        }
        let over = (self.idle.len() + self.used).saturating_sub(AT_ONCE).min(self.idle.len());
        (None, self.idle.drain(..over).map(|(_, view)| view.id).collect())
    }

    /// The use is over; without a view when it was not fit for another. Answers one that was used enough.
    fn give_back(&mut self, view: Option<Kept>, now: Instant) -> Option<u32> {
        self.used -= 1;
        let view = view.map(|view| Kept { uses: view.uses + 1, ..view })?;
        if view.uses >= MOST_USES {
            return Some(view.id);
        }
        self.idle.push((now, view));
        None
    }

    /// Those nobody needed for a while, taken out.
    fn rested(&mut self, now: Instant) -> Vec<u32> {
        let is_over = |since: Instant| now.saturating_duration_since(since) >= REST;
        self.idle.extract_if(.., |(since, _)| is_over(*since)).map(|(_, view)| view.id).collect()
    }
}

async fn close(app: &AppHandle, id: u32) {
    app.state::<BrowserState>().remove_view(id);
    if let Err(error) = native::close(app, id).await {
        tracing::debug!(%error, "kept pictures: a view did not close");
    }
}

/// Closes the views once nothing was asked of them for a while.
fn sweep(app: &AppHandle) {
    if std::mem::replace(&mut VIEWS.lock().sweeping, true) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(REST / 2).await;
            let (rested, is_over) = {
                let mut views = VIEWS.lock();
                let rested = views.rested(Instant::now());
                views.sweeping = views.used > 0 || !views.idle.is_empty();
                (rested, !views.sweeping)
            };
            for id in rested {
                close(&app, id).await;
            }
            if is_over {
                return;
            }
        }
    });
}

async fn open(window: &WebviewWindow, state: &AppState, browser: &BrowserState, of: &KeptPictureOf) -> IdeResult<Kept> {
    let project = browser.project("design-pictures", &state.host.data_dir);
    let view = browser.add_view(window.label(), project, Channel::new(|_| Ok(())));
    view.scriptless.store(true, Ordering::Relaxed);
    let id = view.id;
    let unseen = Unseen {
        width: f64::from(of.width),
        height: f64::from(of.height),
        scheme: CaptureScheme::Light,
        fresh: true,
        script: String::new(),
    };
    if let Err(error) = native::open_unseen(window, view, unseen).await {
        browser.remove_view(id);
        return Err(error);
    }
    Ok(Kept { id, window: window.label().to_owned(), uses: 0 })
}

/// How long each step of a picture took, in milliseconds.
#[derive(Default)]
struct Steps {
    open: u128,
    load: u128,
    settle: u128,
    picture: u128,
}

/// The picture of `html` in `view`; `None` when nothing was drawn.
async fn draw(
    app: &AppHandle,
    view: u32,
    of: &KeptPictureOf,
    html: &str,
    title: &str,
    steps: &mut Steps,
) -> IdeResult<Option<Vec<u8>>> {
    let size = (f64::from(of.width), f64::from(of.height));
    let began = Instant::now();
    let loaded = native::load_html(app, view, page(html, of, title), size).await?;
    steps.load = began.elapsed().as_millis();
    if !matches!(loaded, LoadState::Loaded { .. }) {
        return Err(IdeError::internal("the drawing did not load"));
    }
    let began = Instant::now();
    let stands = native::eval_json(app, view, SETTLE.into()).await?;
    steps.settle = began.elapsed().as_millis();
    if stands != title {
        return Err(IdeError::internal("the view shows another drawing"));
    }
    let began = Instant::now();
    let picture = native::picture(app, view, QUALITY, WIDTH).await;
    steps.picture = began.elapsed().as_millis();
    picture
}

/// The picture of `html`, in a view that is there already or a new one.
async fn take(
    window: &WebviewWindow,
    state: &AppState,
    browser: &BrowserState,
    of: &KeptPictureOf,
    html: &str,
) -> IdeResult<Option<Vec<u8>>> {
    let app = window.app_handle();
    let began = Instant::now();
    let count = COUNT.fetch_add(1, Ordering::Relaxed) + 1;
    let mut steps = Steps::default();
    let (known, over) = VIEWS.lock().take(window.label(), |id| browser.view(id).is_ok());
    for id in over {
        close(app, id).await;
    }
    let is_new = known.is_none();
    let view = match known {
        Some(view) => view,
        None => match open(window, state, browser, of).await {
            Ok(view) => view,
            Err(error) => {
                VIEWS.lock().give_back(None, Instant::now());
                return Err(error);
            }
        },
    };
    steps.open = began.elapsed().as_millis();
    let id = view.id;
    let title = format!("picture-{count}");
    let drawn = tokio::time::timeout(PATIENCE, draw(app, id, of, html, &title, &mut steps)).await;
    let drawn = drawn.unwrap_or_else(|_| Err(IdeError::internal("the drawing took too long")));
    // One that drew nothing, or is still at it, may do so again.
    let is_fit = matches!(drawn, Ok(Some(_)))
        && matches!(tokio::time::timeout(PATIENCE, native::eval_json(app, id, CLEAR.into())).await, Ok(Ok(_)));
    let worn = VIEWS.lock().give_back(is_fit.then_some(view), Instant::now());
    if !is_fit || worn.is_some() {
        close(app, id).await;
    }
    sweep(app);
    tracing::debug!(
        count,
        ms = began.elapsed().as_millis(),
        open_ms = steps.open,
        load_ms = steps.load,
        settle_ms = steps.settle,
        picture_ms = steps.picture,
        document_kb = html.len() / 1024,
        is_new,
        is_made = matches!(drawn, Ok(Some(_))),
        "kept picture"
    );
    drawn
}

/// The kept picture, or the one `make` draws, which is then kept. Two that want the same one get one drawing.
async fn kept_or(
    cache: &'static Cache,
    of: &KeptPictureOf,
    make: impl Future<Output = IdeResult<Option<Vec<u8>>>>,
) -> IdeResult<Option<Vec<u8>>> {
    let mine = {
        let mut underway = UNDERWAY.lock();
        underway.retain(|_, one| one.strong_count() > 0);
        let known = underway.get(&cache.path(of)).and_then(Weak::upgrade);
        known.unwrap_or_else(|| {
            let new = Arc::new(tokio::sync::Mutex::new(()));
            underway.insert(cache.path(of), Arc::downgrade(&new));
            new
        })
    };
    let _one = mine.lock().await;
    let known = of.clone();
    if let Some(jpeg) = blocking(move || cache.read(&known)).await? {
        return Ok(Some(jpeg));
    }
    let Some(jpeg) = make.await? else { return Ok(None) };
    let (of, kept) = (of.clone(), jpeg.clone());
    blocking(move || cache.put(&of, &kept)).await??;
    Ok(Some(jpeg))
}

/// Whether pictures nobody waits for may be made: not while an agent, a run or a build works and the processor is
/// busy. Until that was measured twice nobody knows.
fn has_room(is_working: bool, cpu_percent: Option<f32>) -> bool {
    !is_working || cpu_percent.is_some_and(|busy| busy < BUSY_PERCENT)
}

/// The kept pictures of drawings, as `data:` URLs in the order asked for; null where there is none.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn kept_pictures_read(
    window: WebviewWindow,
    state: State<'_, AppState>,
    of: Vec<KeptPictureOf>,
) -> IdeResult<Vec<Option<String>>> {
    if is_remote(&state, &window) {
        return Ok(vec![None; of.len()]);
    }
    let cache = cache(&state);
    blocking(move || of.iter().map(|of| cache.read(of).map(|jpeg| url(&jpeg))).collect()).await
}

/// Draws `html`, the document as the canvas shows it, where nobody sees it and keeps its picture. Null where
/// no picture can be taken, and when nothing was drawn: a blank picture is never kept.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn kept_picture_make(
    window: WebviewWindow,
    state: State<'_, AppState>,
    browser: State<'_, BrowserState>,
    of: KeptPictureOf,
    html: String,
) -> IdeResult<Option<String>> {
    let fits = |side: u32| (1..=LARGEST).contains(&side);
    if !cfg!(target_os = "macos") || is_remote(&state, &window) || !fits(of.width) || !fits(of.height) {
        return Ok(None);
    }
    let made = kept_or(cache(&state), &of, async {
        let _slot = SLOTS.acquire().await.map_err(|e| IdeError::internal(e.to_string()))?;
        take(&window, &state, &browser, &of, &html).await
    });
    Ok(made.await?.map(|jpeg| url(&jpeg)))
}

/// Whether each drawing has a kept picture, in the order asked for.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn kept_pictures_have(
    window: WebviewWindow,
    state: State<'_, AppState>,
    of: Vec<KeptPictureOf>,
) -> IdeResult<Vec<bool>> {
    if is_remote(&state, &window) {
        return Ok(vec![false; of.len()]);
    }
    let cache = cache(&state);
    blocking(move || of.iter().map(|of| cache.path(of).is_file()).collect()).await
}

/// Whether the computer has room for pictures nobody waits for yet.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn kept_pictures_room(state: State<'_, AppState>) -> IdeResult<bool> {
    let host = state.host.clone();
    blocking(move || {
        let cpu = LOAD.lock().sample().cpu_percent;
        has_room(host.work_in_progress().any(), cpu)
    })
    .await
}

ide_command::desktop_domain!(kept_picture_make, kept_pictures_have, kept_pictures_read, kept_pictures_room);

#[cfg(test)]
mod tests {
    use super::*;

    fn of(digest: &str) -> KeptPictureOf {
        KeptPictureOf { digest: digest.into(), width: 1400, height: 828 }
    }

    fn used(cache: &Cache, digest: &str, seconds_ago: u64) {
        let file = File::options().write(true).open(cache.path(&of(digest))).unwrap();
        file.set_modified(SystemTime::now() - Duration::from_secs(seconds_ago)).unwrap();
    }

    #[test]
    fn a_picture_is_known_by_its_drawing_and_its_size() {
        let dir = tempfile::tempdir().unwrap();
        let cache = Cache::new(dir.path().join("pictures"), 1000);
        assert_eq!(cache.read(&of("orders")), None);
        cache.put(&of("orders"), b"picture").unwrap();
        assert_eq!(cache.read(&of("orders")).as_deref(), Some(&b"picture"[..]));
        assert_eq!(cache.read(&of("refund")), None);
        assert_eq!(cache.read(&KeptPictureOf { width: 390, ..of("orders") }), None);
    }

    #[test]
    fn a_digest_never_names_a_place_outside_the_cache() {
        let cache = Cache::new(PathBuf::from("pictures"), 1000);
        assert_eq!(cache.path(&of("../../orders")).parent(), Some(cache.dir.as_path()));
    }

    #[test]
    fn the_one_used_longest_ago_goes_first() {
        let dir = tempfile::tempdir().unwrap();
        let cache = Cache::new(dir.path().to_owned(), 100);
        for (digest, ago) in [("a", 50), ("b", 40), ("c", 30)] {
            cache.put(&of(digest), &[1; 30]).unwrap();
            used(&cache, digest, ago);
        }
        // Looked at again, the oldest is the newest.
        assert!(cache.read(&of("a")).is_some());
        cache.put(&of("d"), &[1; 30]).unwrap();
        assert!(cache.read(&of("b")).is_none());
        for digest in ["a", "c", "d"] {
            assert!(cache.read(&of(digest)).is_some(), "{digest}");
        }
    }

    #[test]
    fn what_an_earlier_run_kept_counts_and_one_put_again_counts_once() {
        let dir = tempfile::tempdir().unwrap();
        Cache::new(dir.path().to_owned(), 100).put(&of("a"), &[1; 60]).unwrap();
        let cache = Cache::new(dir.path().to_owned(), 100);
        used(&cache, "a", 50);
        for _ in 0..3 {
            cache.put(&of("b"), &[1; 30]).unwrap();
        }
        assert_eq!(*cache.size.lock(), Some(90));
        assert!(cache.path(&of("a")).exists());
        cache.put(&of("c"), &[1; 30]).unwrap();
        assert!(!cache.path(&of("a")).exists());
        assert_eq!(*cache.size.lock(), Some(60));
    }

    #[test]
    fn a_document_stays_inside_its_frame() {
        let page = page(r#"<p title="A &amp; B">"></iframe><b>out</b>"#, &of("orders"), "picture-1");
        assert!(page.contains("<title>picture-1</title>") && !page.contains("allow-scripts"));
        assert!(page.contains(r#"srcdoc="<p title=&quot;A &amp;amp; B&quot;>&quot;></iframe><b>out</b>"></iframe>"#));
        assert!(page.contains("width:1400px;height:828px"));
    }

    fn kept(id: u32, window: &str) -> Kept {
        Kept { id, window: window.into(), uses: 0 }
    }

    #[test]
    fn a_view_is_used_again_by_its_window_until_it_is_worn() {
        let now = Instant::now();
        let mut views = Views::new();
        assert_eq!(views.take("main", |_| true), (None, vec![]));
        assert_eq!(views.give_back(Some(kept(1, "main")), now), None);
        for _ in 2..MOST_USES {
            let (view, over) = views.take("main", |_| true);
            assert_eq!((view.as_ref().map(|view| view.id), over), (Some(1), vec![]));
            assert_eq!(views.give_back(view, now), None);
        }
        let (view, _) = views.take("main", |_| true);
        assert_eq!(views.give_back(view, now), Some(1));
        assert_eq!((views.used, views.idle.len()), (0, 0));
    }

    #[test]
    fn there_are_never_more_views_than_draw_at_once() {
        let now = Instant::now();
        let mut views = Views::new();
        for _ in 0..AT_ONCE {
            views.take("main", |_| true);
        }
        for id in 1..=3 {
            views.give_back(Some(kept(id, "main")), now);
        }
        // Another window can't use them, and the one that waited longest makes room.
        assert_eq!(views.take("project-1", |_| true), (None, vec![1]));
        // Those of a window that closed are gone already.
        assert_eq!(views.take("main", |_| false), (None, vec![]));
        assert!(views.idle.is_empty());
    }

    #[test]
    fn a_view_that_failed_is_not_used_again() {
        let mut views = Views::new();
        views.take("main", |_| true);
        assert_eq!(views.give_back(None, Instant::now()), None);
        assert_eq!(views.take("main", |_| true).0, None);
    }

    #[test]
    fn views_close_once_nothing_was_asked_for_a_while() {
        let now = Instant::now();
        let mut views = Views::new();
        for id in [1, 2] {
            views.used += 1;
            views.give_back(Some(kept(id, "main")), now + REST / 2 * (id - 1));
        }
        assert_eq!(views.rested(now + REST / 4), Vec::<u32>::new());
        assert_eq!(views.rested(now + REST), [1]);
        assert_eq!(views.rested(now + REST * 2), [2]);
    }

    #[tokio::test]
    async fn two_that_want_the_same_picture_get_one_drawing() {
        let dir = tempfile::tempdir().unwrap();
        let cache: &'static Cache = Box::leak(Box::new(Cache::new(dir.path().to_owned(), 1000)));
        let drawn = AtomicU64::new(0);
        let make = || async {
            drawn.fetch_add(1, Ordering::Relaxed);
            tokio::time::sleep(Duration::from_millis(20)).await;
            Ok(Some(b"picture".to_vec()))
        };
        let orders = of("orders");
        let (one, other) = tokio::join!(kept_or(cache, &orders, make()), kept_or(cache, &orders, make()));
        assert_eq!((one.unwrap(), other.unwrap()), (Some(b"picture".to_vec()), Some(b"picture".to_vec())));
        assert_eq!(drawn.load(Ordering::Relaxed), 1);
        // One that drew nothing keeps nothing.
        assert_eq!(kept_or(cache, &of("refund"), async { Ok(None) }).await.unwrap(), None);
        assert_eq!(cache.read(&of("refund")), None);
    }

    #[test]
    fn pictures_ahead_wait_while_others_need_the_processor() {
        assert!(has_room(false, None));
        assert!(has_room(false, Some(95.0)));
        assert!(has_room(true, Some(20.0)));
        assert!(!has_room(true, Some(80.0)));
        assert!(!has_room(true, None));
    }
}
