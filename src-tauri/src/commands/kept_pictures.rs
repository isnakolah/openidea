//! Kept pictures of the design book's drawings: small JPEGs in the app's cache, for where the canvas has
//! too many drawings to show them live. A view that nobody sees draws the document as the canvas does and
//! WebKit takes the picture; where that can't be done there is never one.

use crate::browser::{BrowserState, LoadState, Unseen, native};
use crate::state::AppState;
use base64::Engine as _;
use ide_browser::capture::CaptureScheme;
use ide_command::desktop_command;
use ide_core::{IdeError, IdeResult};
use parking_lot::Mutex;
use serde::Deserialize;
use specta::Type;
use std::fs::{self, File};
use std::io::Read as _;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::SystemTime;
use tauri::ipc::Channel;
use tauri::{AppHandle, State, WebviewWindow};

/// How wide a picture is, in its own pixels.
const WIDTH: f64 = 320.0;
const QUALITY: f64 = 0.8;
/// The largest side of a drawing that is pictured, as of one that is captured.
const LARGEST: u32 = 10_000;
const MOST_KEPT: u64 = 100 << 20;

/// One at a time, whatever window asks.
static MAKING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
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

/// The document in a frame like the one the canvas draws it in: same sandbox, same white ground, same scheme.
fn page(html: &str, of: &KeptPictureOf) -> String {
    let document = html.replace('&', "&amp;").replace('"', "&quot;");
    format!(
        "<!doctype html><meta charset=\"utf-8\"><style>html,body{{margin:0;overflow:hidden;background:white}}\
         iframe{{display:block;border:0;width:{}px;height:{}px;background:white;color-scheme:light}}</style>\
         <iframe sandbox=\"\" scrolling=\"no\" referrerpolicy=\"no-referrer\" srcdoc=\"{document}\"></iframe>",
        of.width, of.height
    )
}

/// The picture of `html`; `None` when it did not load or nothing was drawn.
async fn take(
    window: &WebviewWindow,
    state: &AppState,
    browser: &BrowserState,
    of: &KeptPictureOf,
    html: &str,
) -> IdeResult<Option<Vec<u8>>> {
    let app = tauri::Manager::app_handle(window);
    let project = browser.project("design-pictures", &state.host.data_dir);
    let view = browser.add_view(window.label(), project, Channel::new(|_| Ok(())));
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
    let taken = match native::load_html(app, id, page(html, of)).await {
        Ok(LoadState::Loaded { .. }) => native::picture(app, id, QUALITY, WIDTH).await,
        Ok(_) => Ok(None),
        Err(error) => Err(error),
    };
    browser.remove_view(id);
    native::close(app, id).await?;
    taken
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
    let cache = cache(&state);
    let _one = MAKING.lock().await;
    // Another window may have made it meanwhile.
    let known = of.clone();
    if let Some(jpeg) = blocking(move || cache.read(&known)).await? {
        return Ok(Some(url(&jpeg)));
    }
    let Some(jpeg) = take(&window, &state, &browser, &of, &html).await? else { return Ok(None) };
    let shown = url(&jpeg);
    blocking(move || cache.put(&of, &jpeg)).await??;
    Ok(Some(shown))
}

ide_command::desktop_domain!(kept_picture_make, kept_pictures_read);

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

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
        let page = page(r#"<p title="A &amp; B">"></iframe><b>out</b>"#, &of("orders"));
        assert!(page.contains(r#"srcdoc="<p title=&quot;A &amp;amp; B&quot;>&quot;></iframe><b>out</b>"></iframe>"#));
        assert!(page.contains("width:1400px;height:828px"));
    }
}
