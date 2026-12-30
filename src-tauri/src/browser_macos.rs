//! macOS: the built-in browser's native views. Each browser tab is a `WKWebView` (with the
//! project's own persistent website data store) in a container view laid over the tab's
//! placeholder in the project window, with Claude's pointer drawn above it. Everything here
//! runs on the AppKit main thread; commands reach it through `run_on_main_thread`.

use crate::browser::{BrowserFrame, HistoryOp, LoadState, Unseen, ViewShared};
use base64::Engine as _;
use block2::RcBlock;
use ide_browser::capture::CaptureScheme;
use ide_browser::policy::{Access, site_of};
use ide_browser::site_data::SiteDataRecord;
use ide_browser::{BrowserEvent, NewTabPlace, Origin, scripts};
use ide_core::{IdeError, IdeResult};
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, class, define_class, msg_send, sel};
use objc2_app_kit::{
    NSAnimationContext, NSAutoresizingMaskOptions, NSBezierPath, NSBitmapImageFileType, NSBitmapImageRep, NSColor,
    NSEvent, NSEventMask, NSEventModifierFlags, NSEventType, NSImage, NSLineJoinStyle, NSResponder, NSView, NSWindow,
    NSWindowOrderingMode,
};
use objc2_foundation::{
    NSArray, NSDate, NSDictionary, NSError, NSPoint, NSProcessInfo, NSRect, NSSet, NSSize, NSString, NSURL,
    NSURLRequest, NSUUID,
};
use objc2_web_kit::{
    WKFrameInfo, WKNavigation, WKNavigationAction, WKNavigationActionPolicy, WKNavigationDelegate, WKNavigationType,
    WKScriptMessage, WKScriptMessageHandler, WKUIDelegate, WKUserContentController, WKUserScript,
    WKUserScriptInjectionTime, WKWebView, WKWebViewConfiguration, WKWebsiteDataStore, WKWindowFeatures,
};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::ptr::NonNull;
use std::rc::Rc;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{AppHandle, WebviewWindow};
use tokio::sync::oneshot;

/// How long Claude's pointer glides to an element.
const GLIDE_SECONDS: f64 = 0.5;
/// `NSURLErrorCancelled`, and WebKit's "frame load interrupted" (a download or a policy cancel).
const CANCELLED: [isize; 2] = [-999, 102];
// macOS virtual key codes.
const KEY_L: u16 = 0x25;
const KEY_I: u16 = 0x22;
const KEY_RETURN: u16 = 0x24;
const KEY_ENTER: u16 = 0x4C;
const KEY_T: u16 = 0x11;
const KEY_W: u16 = 0x0D;
const KEY_R: u16 = 0x0F;
const KEY_TAB: u16 = 0x30;

/// The objects of one view, cloned out of the registry so no borrow is held while WebKit runs
/// (it calls the delegate back synchronously from some calls).
#[derive(Clone)]
struct Handles {
    shared: Arc<ViewShared>,
    window: Retained<NSWindow>,
    container: Retained<NSView>,
    web: Retained<WKWebView>,
    pointer: Retained<PointerView>,
    /// Claude's script world (`WKContentWorld`). WebKit keeps a named world only while someone
    /// holds it: released after each call, the next call got a fresh world, without the element
    /// refs `browser_read` handed out.
    world: Retained<AnyObject>,
}

struct Native {
    handles: Handles,
    /// Retained here: WebKit holds its delegates weakly.
    delegate: Retained<Delegate>,
}

thread_local! {
    static VIEWS: RefCell<HashMap<u32, Native>> = RefCell::new(HashMap::new());
    /// Each project's website data store, shared by its tabs.
    static STORES: RefCell<HashMap<String, Retained<WKWebsiteDataStore>>> = RefCell::new(HashMap::new());
    static MONITOR: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
    /// Where each sleeping view was: WebKit's own record of its history and place, opaque to us.
    static ASLEEP: RefCell<HashMap<u32, Retained<AnyObject>>> = RefCell::new(HashMap::new());
}

fn closed() -> IdeError {
    IdeError::not_found("this browser tab is closed")
}

fn handles(id: u32) -> IdeResult<Handles> {
    VIEWS.with_borrow(|views| views.get(&id).map(|n| n.handles.clone())).ok_or_else(closed)
}

fn all_handles() -> Vec<Handles> {
    VIEWS.with_borrow(|views| views.values().map(|n| n.handles.clone()).collect())
}

/// The properties of a web view its delegate observes.
const OBSERVED: [&str; 2] = ["estimatedProgress", "loading"];

/// Runs `f` on the main thread and returns its result.
async fn on_main<T: Send + 'static>(
    app: &AppHandle,
    f: impl FnOnce(MainThreadMarker) -> IdeResult<T> + Send + 'static,
) -> IdeResult<T> {
    let (tx, rx) = oneshot::channel();
    app.run_on_main_thread(move || {
        let result = match MainThreadMarker::new() {
            Some(mtm) => f(mtm),
            None => Err(IdeError::internal("the browser runs on the main thread")),
        };
        let _ = tx.send(result);
    })
    .map_err(|e| IdeError::internal(e.to_string()))?;
    rx.await.map_err(|_| IdeError::internal("the browser did not answer"))?
}

/// The answer of a main-thread call that completes later, from a WebKit completion handler.
struct Reply<T>(Cell<Option<oneshot::Sender<IdeResult<T>>>>);

impl<T> Reply<T> {
    fn send(&self, value: IdeResult<T>) {
        if let Some(tx) = self.0.take() {
            let _ = tx.send(value);
        }
    }
}

async fn on_main_later<T: Send + 'static>(
    app: &AppHandle,
    timeout: Duration,
    f: impl FnOnce(MainThreadMarker, Rc<Reply<T>>) -> IdeResult<()> + Send + 'static,
) -> IdeResult<T> {
    let (tx, rx) = oneshot::channel();
    let reply = Reply(Cell::new(Some(tx)));
    app.run_on_main_thread(move || {
        let reply = Rc::new(reply);
        match MainThreadMarker::new() {
            Some(mtm) => {
                if let Err(error) = f(mtm, reply.clone()) {
                    reply.send(Err(error));
                }
            }
            None => reply.send(Err(IdeError::internal("the browser runs on the main thread"))),
        }
    })
    .map_err(|e| IdeError::internal(e.to_string()))?;
    match tokio::time::timeout(timeout, rx).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err(IdeError::internal("the browser did not answer")),
        Err(_) => Err(IdeError::internal("the page did not answer in time")),
    }
}

fn data_store(mtm: MainThreadMarker, project_key: &str) -> Retained<WKWebsiteDataStore> {
    STORES.with_borrow_mut(|stores| {
        stores
            .entry(project_key.to_owned())
            .or_insert_with(|| {
                // A persistent store per project needs macOS 14; before that the project's
                // pages keep their cookies until the IDE quits, never mixed with the IDE's own.
                if NSProcessInfo::processInfo().operatingSystemVersion().majorVersion >= 14 {
                    let id = NSUUID::from_bytes(ide_browser::profile::data_store_id(project_key));
                    unsafe { WKWebsiteDataStore::dataStoreForIdentifier(&id, mtm) }
                } else {
                    unsafe { WKWebsiteDataStore::nonPersistentDataStore(mtm) }
                }
            })
            .clone()
    })
}

/// The IDE's own web view in `content` (the window's content view).
pub(crate) fn main_web_view(content: &NSView) -> Option<Retained<NSView>> {
    let class = AnyClass::get(c"WKWebView")?;
    content.subviews().iter().find(|view| view.isKindOfClass(class))
}

fn has_keyboard(h: &Handles) -> bool {
    h.window.firstResponder().and_then(|r| r.downcast::<NSView>().ok()).is_some_and(|v| v.isDescendantOf(&h.web))
}

/// Gives the keyboard back to the IDE's web view.
fn focus_ide(window: &NSWindow) {
    if let Some(main) = window.contentView().and_then(|c| main_web_view(&c)) {
        window.makeFirstResponder(Some(&main));
    }
}

fn string(value: Option<Retained<NSString>>) -> String {
    value.map(|s| s.to_string()).unwrap_or_default()
}

fn page_url(web: &WKWebView) -> String {
    string(unsafe { web.URL() }.and_then(|u| u.absoluteString()))
}

fn emit_navigation(h: &Handles) {
    let web = &h.web;
    let url = page_url(web);
    let mut title = string(unsafe { web.title() });
    // The view's title trails the page: until it arrives, the page's own word for this address stands.
    if title.is_empty() {
        let said = h.shared.page_title.lock();
        if said.0 == url {
            title.clone_from(&said.1);
        }
    }
    let event = unsafe {
        BrowserEvent::Navigation {
            url,
            title,
            can_go_back: web.canGoBack(),
            can_go_forward: web.canGoForward(),
            loading: web.isLoading(),
        }
    };
    h.shared.emit(event);
}

/// Whether `next` is the page `current` shows (a trailing `/` or a `#fragment` aside).
fn same_page(current: &str, next: &str) -> bool {
    let bare = |u: &str| u.split('#').next().unwrap_or_default().trim_end_matches('/').to_owned();
    !current.is_empty() && bare(current) == bare(next) && !next.contains('#')
}

/// Whether `next` is another place (`#fragment`) of the page `current` shows: nothing loads.
fn same_document(current: &str, next: &str) -> bool {
    let (page, fragment) = next.split_once('#').unwrap_or((next, ""));
    !fragment.is_empty() && current.split('#').next() == Some(page)
}

fn load(web: &WKWebView, url: &str) -> IdeResult<()> {
    let url = NSURL::URLWithString(&NSString::from_str(url)).ok_or_else(|| IdeError::invalid("not a web address"))?;
    unsafe { web.loadRequest(&NSURLRequest::requestWithURL(&url)) };
    Ok(())
}

/// An opaque `SecTrustRef`, typed so objc2 can check the message encoding.
#[repr(C)]
struct SecTrust {
    _private: [u8; 0],
}

unsafe impl objc2::RefEncode for SecTrust {
    const ENCODING_REF: objc2::Encoding = objc2::Encoding::Pointer(&objc2::Encoding::Struct("__SecTrust", &[]));
}

/// A credential for the challenge's server trust when it is a TLS challenge from a loopback host.
unsafe fn loopback_trust_credential(challenge: &AnyObject) -> Option<Retained<AnyObject>> {
    let space: Option<Retained<AnyObject>> = unsafe { msg_send![challenge, protectionSpace] };
    let space = space?;
    let method: Option<Retained<NSString>> = unsafe { msg_send![&*space, authenticationMethod] };
    if method?.to_string() != "NSURLAuthenticationMethodServerTrust" {
        return None;
    }
    let host: Option<Retained<NSString>> = unsafe { msg_send![&*space, host] };
    let host = host?.to_string();
    if !matches!(host.as_str(), "localhost" | "127.0.0.1" | "::1" | "[::1]") && !host.ends_with(".localhost") {
        return None;
    }
    let trust: *mut SecTrust = unsafe { msg_send![&*space, serverTrust] };
    if trust.is_null() {
        return None;
    }
    unsafe { msg_send![class!(NSURLCredential), credentialForTrust: trust] }
}

/// A main-frame `WKNavigationResponse`'s URL, status, headers and type; `None` for a subframe.
unsafe fn navigation_response(navigation: &AnyObject) -> Option<(String, ide_browser::ResponseInfo)> {
    let main: bool = unsafe { msg_send![navigation, isForMainFrame] };
    if !main {
        return None;
    }
    let response: Option<Retained<AnyObject>> = unsafe { msg_send![navigation, response] };
    let response = response?;
    let url: Option<Retained<NSURL>> = unsafe { msg_send![&*response, URL] };
    let url = string(url.and_then(|u| u.absoluteString()));
    let mime: Option<Retained<NSString>> = unsafe { msg_send![&*response, MIMEType] };
    let expected: i64 = unsafe { msg_send![&*response, expectedContentLength] };
    let mut info = ide_browser::ResponseInfo {
        content_type: mime.map(|m| m.to_string()),
        size: u64::try_from(expected).ok(),
        ..Default::default()
    };
    let http: bool = unsafe { msg_send![&*response, isKindOfClass: class!(NSHTTPURLResponse)] };
    if http {
        let status: isize = unsafe { msg_send![&*response, statusCode] };
        info.status = u16::try_from(status).ok();
        let fields: Option<Retained<AnyObject>> = unsafe { msg_send![&*response, allHeaderFields] };
        if let Some(fields) = fields {
            let keys: Retained<AnyObject> = unsafe { msg_send![&*fields, allKeys] };
            let count: usize = unsafe { msg_send![&*keys, count] };
            for i in 0..count.min(200) {
                let key: Retained<AnyObject> = unsafe { msg_send![&*keys, objectAtIndex: i] };
                let value: Option<Retained<AnyObject>> = unsafe { msg_send![&*fields, objectForKey: &*key] };
                if let (Some(k), Some(v)) =
                    (key.downcast_ref::<NSString>(), value.as_deref().and_then(|v| v.downcast_ref::<NSString>()))
                {
                    info.headers.push((k.to_string(), v.to_string()));
                }
            }
            info.headers.sort_by_key(|h| h.0.to_ascii_lowercase());
        }
    }
    Some((url, info))
}

// --- The delegate: navigation, new windows, and the observer script's messages. ---

struct DelegateIvars {
    id: u32,
    /// The main-frame navigation under way, by its address: the cancel of an earlier one says
    /// nothing about it.
    navigation: Cell<usize>,
    progress: Cell<f64>,
}

fn identity(navigation: Option<&WKNavigation>) -> usize {
    navigation.map_or(0, |n| std::ptr::from_ref(n) as usize)
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "OpenIdeaBrowserDelegate"]
    #[ivars = DelegateIvars]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    impl Delegate {
        #[unsafe(method(observeValueForKeyPath:ofObject:change:context:))]
        fn observe_value(
            &self,
            key: Option<&NSString>,
            _object: Option<&AnyObject>,
            _change: Option<&AnyObject>,
            _context: *mut std::ffi::c_void,
        ) {
            self.observed(key.is_some_and(|k| k.to_string() == "loading"));
        }
    }

    unsafe impl WKNavigationDelegate for Delegate {
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn decide_policy(
            &self,
            _web: &WKWebView,
            action: &WKNavigationAction,
            handler: &block2::DynBlock<dyn Fn(WKNavigationActionPolicy)>,
        ) {
            handler.call((self.policy(action),));
        }

        /// Records a main-frame page load's status and headers (the page's script can't read them);
        /// the load always goes on.
        #[unsafe(method(webView:decidePolicyForNavigationResponse:decisionHandler:))]
        fn decide_response(&self, _web: &WKWebView, response: &AnyObject, handler: &block2::DynBlock<dyn Fn(isize)>) {
            const ALLOW: isize = 1;
            if let Ok(h) = handles(self.ivars().id)
                && let Some((url, info)) = unsafe { navigation_response(response) }
            {
                h.shared.on_document_response(url, info);
            }
            handler.call((ALLOW,));
        }

        #[unsafe(method(webView:didStartProvisionalNavigation:))]
        fn started(&self, _web: &WKWebView, navigation: Option<&WKNavigation>) {
            self.ivars().navigation.set(identity(navigation));
            if let Ok(h) = handles(self.ivars().id) {
                h.shared.buffers.lock().page_changed();
                h.shared.load_started();
                emit_navigation(&h);
            }
        }

        #[unsafe(method(webView:didCommitNavigation:))]
        fn committed(&self, _web: &WKWebView, _navigation: Option<&WKNavigation>) {
            if let Ok(h) = handles(self.ivars().id) {
                h.shared.load_committed();
                emit_navigation(&h);
            }
        }

        #[unsafe(method(webView:didFinishNavigation:))]
        fn finished(&self, _web: &WKWebView, _navigation: Option<&WKNavigation>) {
            if let Ok(h) = handles(self.ivars().id) {
                emit_navigation(&h);
                h.shared.load_finished();
            }
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn failed_provisional(&self, _web: &WKWebView, navigation: Option<&WKNavigation>, error: &NSError) {
            self.failed(navigation, error);
        }

        #[unsafe(method(webView:didFailNavigation:withError:))]
        fn failed_committed(&self, _web: &WKWebView, navigation: Option<&WKNavigation>, error: &NSError) {
            self.failed(navigation, error);
        }

        /// Local development certificates (`dotnet dev-certs`, mkcert, self-signed) are accepted for
        /// loopback hosts only; every other host gets the system's normal trust evaluation.
        #[unsafe(method(webView:didReceiveAuthenticationChallenge:completionHandler:))]
        fn challenge(
            &self,
            _web: &WKWebView,
            challenge: &AnyObject,
            handler: &block2::DynBlock<dyn Fn(isize, *mut AnyObject)>,
        ) {
            const USE_CREDENTIAL: isize = 0;
            const DEFAULT_HANDLING: isize = 1;
            let credential = unsafe { loopback_trust_credential(challenge) };
            match credential {
                Some(c) => handler.call((USE_CREDENTIAL, Retained::as_ptr(&c) as *mut AnyObject)),
                None => handler.call((DEFAULT_HANDLING, std::ptr::null_mut())),
            }
        }

        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        fn terminated(&self, _web: &WKWebView) {
            if let Ok(h) = handles(self.ivars().id) {
                h.shared.emit(BrowserEvent::Crashed);
                h.shared.load_failed("The page stopped responding.".into());
            }
        }
    }

    unsafe impl WKUIDelegate for Delegate {
        /// A link or script opening a new window opens a new tab of the pane.
        #[unsafe(method_id(webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:))]
        fn create_web_view(
            &self,
            web: &WKWebView,
            _configuration: &WKWebViewConfiguration,
            action: &WKNavigationAction,
            _features: &WKWindowFeatures,
        ) -> Option<Retained<WKWebView>> {
            let url = string(unsafe { action.request().URL() }.and_then(|u| u.absoluteString()));
            match handles(self.ivars().id) {
                Ok(h) if !url.is_empty() => {
                    h.shared.emit(BrowserEvent::NewTab { url, place: place_of(action).unwrap_or(NewTabPlace::Front) });
                }
                // No pane to open it in: the page keeps working in this tab.
                _ => unsafe {
                    web.loadRequest(&action.request());
                },
            }
            None
        }
    }

    unsafe impl WKScriptMessageHandler for Delegate {
        #[unsafe(method(userContentController:didReceiveScriptMessage:))]
        fn received(&self, _controller: &WKUserContentController, message: &WKScriptMessage) {
            let body = unsafe { message.body() };
            let Some(json) = body.downcast_ref::<NSString>().map(|s| s.to_string()) else { return };
            if let Ok(h) = handles(self.ivars().id)
                && let Some(said) = h.shared.on_page_message(&json)
            {
                *h.shared.page_title.lock() = said;
                emit_navigation(&h);
            }
        }
    }
);

/// Where the modifiers of the user's click on a link send it: `None` follows it here.
fn place_of(action: &WKNavigationAction) -> Option<NewTabPlace> {
    if unsafe { action.navigationType() } != WKNavigationType::LinkActivated {
        return None;
    }
    let flags = unsafe { action.modifierFlags() };
    if flags.contains(NSEventModifierFlags::Option) {
        Some(NewTabPlace::Outside)
    } else if flags.contains(NSEventModifierFlags::Command) {
        Some(NewTabPlace::Behind)
    } else {
        None
    }
}

impl Delegate {
    fn new(mtm: MainThreadMarker, id: u32) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(DelegateIvars { id, navigation: Cell::new(0), progress: Cell::new(0.0) });
        unsafe { msg_send![super(this), init] }
    }

    /// While Claude drives, a page can't take it to a site it may not open (a redirect or a
    /// link): the navigation stops and the pane asks the user.
    fn policy(&self, action: &WKNavigationAction) -> WKNavigationActionPolicy {
        let id = self.ivars().id;
        let Ok(h) = handles(id) else { return WKNavigationActionPolicy::Allow };
        let main_frame =
            unsafe { action.targetFrame() }.is_some_and(|frame: Retained<WKFrameInfo>| unsafe { frame.isMainFrame() });
        if main_frame {
            let request = unsafe { action.request() };
            let method: Option<Retained<NSString>> = unsafe { msg_send![&*request, HTTPMethod] };
            let url = string(request.URL().and_then(|u| u.absoluteString()));
            *h.shared.document_method.lock() = Some((url, string(method).to_ascii_uppercase()));
        }
        let url = string(unsafe { action.request().URL() }.and_then(|u| u.absoluteString()));
        if main_frame
            && let Some(place) = place_of(action)
            && Origin::parse(&url).is_some()
        {
            h.shared.emit(BrowserEvent::NewTab { url, place });
            return WKNavigationActionPolicy::Cancel;
        }
        if main_frame && unsafe { action.navigationType() } == WKNavigationType::LinkActivated {
            let pinned = h.shared.pinned_site.lock().clone();
            if let Some(site) = pinned
                && Origin::parse(&url).is_some_and(|origin| site_of(&origin) != site)
            {
                h.shared.emit(BrowserEvent::NewTab { url, place: NewTabPlace::Front });
                return WKNavigationActionPolicy::Cancel;
            }
        }
        if !main_frame || !h.shared.driving.load(Ordering::SeqCst) {
            return WKNavigationActionPolicy::Allow;
        }
        let access = h.shared.project.policy.lock().check(&url);
        match access {
            Access::Free | Access::Approved => WKNavigationActionPolicy::Allow,
            Access::NeedsApproval { site } => {
                h.shared.emit(BrowserEvent::Blocked { url, site: site.clone() });
                h.shared.load_blocked(site);
                WKNavigationActionPolicy::Cancel
            }
            Access::Refused { reason } => {
                h.shared.emit(BrowserEvent::LoadFailed { url, message: reason.clone() });
                h.shared.load_failed(reason);
                WKNavigationActionPolicy::Cancel
            }
        }
    }

    fn failed(&self, navigation: Option<&WKNavigation>, error: &NSError) {
        if CANCELLED.contains(&error.code()) {
            if let Ok(h) = handles(self.ivars().id)
                && identity(navigation) == self.ivars().navigation.get()
            {
                emit_navigation(&h);
                h.shared.load_cancelled();
            }
            return;
        }
        let message = error.localizedDescription().to_string();
        if let Ok(h) = handles(self.ivars().id) {
            let url = error
                .userInfo()
                .objectForKey(&NSString::from_str("NSErrorFailingURLStringKey"))
                .and_then(|v| v.downcast::<NSString>().ok())
                .map(|s| s.to_string())
                .unwrap_or_else(|| page_url(&h.web));
            h.shared.emit(BrowserEvent::LoadFailed { url, message: message.clone() });
            emit_navigation(&h);
            h.shared.load_failed(message);
        }
    }

    /// `estimatedProgress` or `loading` of the web view changed.
    fn observed(&self, loading: bool) {
        let Ok(h) = handles(self.ivars().id) else { return };
        if loading {
            return emit_navigation(&h);
        }
        let value = unsafe { h.web.estimatedProgress() };
        if (value - self.ivars().progress.replace(value)).abs() >= 0.01 {
            h.shared.emit(BrowserEvent::Progress { value });
        }
    }
}

// --- Claude's pointer, drawn above the page. ---

/// The arrow (`M3 2v19.5l5.2-4.8 3.6 7.8 3.4-1.5-3.6-7.6H19z`, a 22×26 box).
const ARROW: [(f64, f64); 7] =
    [(3.0, 2.0), (3.0, 21.5), (8.2, 16.7), (11.8, 24.5), (15.2, 23.0), (11.6, 15.4), (19.0, 15.4)];
/// Room around the arrow for its edge and shadow.
const MARGIN: f64 = 3.0;
const POINTER_W: f64 = 280.0;
const POINTER_H: f64 = 50.0;
const PILL_X: f64 = 20.0;
const PILL_Y: f64 = 24.0;
const PILL_H: f64 = 20.0;
/// The arrow's tip in the pointer view (top-left origin).
const TIP: (f64, f64) = (3.0 + MARGIN, 2.0 + MARGIN);

struct PointerIvars {
    label: RefCell<String>,
    pressed: Cell<bool>,
    shown: Cell<bool>,
    color: Cell<[f64; 3]>,
}

define_class!(
    #[unsafe(super(NSView, NSResponder, NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "OpenIdeaBrowserPointer"]
    #[ivars = PointerIvars]
    struct PointerView;

    unsafe impl NSObjectProtocol for PointerView {}

    impl PointerView {
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool {
            true
        }

        /// Never takes a click: the user's clicks go to the page.
        #[unsafe(method(hitTest:))]
        fn hit_test(&self, _point: NSPoint) -> *mut NSView {
            std::ptr::null_mut()
        }

        #[unsafe(method(drawRect:))]
        fn draw_rect(&self, _dirty: NSRect) {
            self.draw();
        }
    }
);

impl PointerView {
    fn new(mtm: MainThreadMarker, color: [f64; 3]) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(PointerIvars {
            label: RefCell::new(String::new()),
            pressed: Cell::new(false),
            shown: Cell::new(false),
            color: Cell::new(color),
        });
        let frame = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(POINTER_W, POINTER_H));
        let this: Retained<Self> = unsafe { msg_send![super(this), initWithFrame: frame] };
        this.setHidden(true);
        this
    }

    fn draw(&self) {
        let ivars = self.ivars();
        if !ivars.shown.get() {
            return;
        }
        let [r, g, b] = ivars.color.get();
        let fill = NSColor::colorWithSRGBRed_green_blue_alpha(r, g, b, 1.0);
        let white = NSColor::colorWithSRGBRed_green_blue_alpha(1.0, 1.0, 1.0, 1.0);
        let scale = if ivars.pressed.get() { 0.86 } else { 1.0 };
        let arrow = NSBezierPath::bezierPath();
        for (i, (x, y)) in ARROW.iter().enumerate() {
            let point = NSPoint::new(TIP.0 + (x + MARGIN - TIP.0) * scale, TIP.1 + (y + MARGIN - TIP.1) * scale);
            if i == 0 {
                arrow.moveToPoint(point);
            } else {
                arrow.lineToPoint(point);
            }
        }
        arrow.closePath();
        arrow.setLineWidth(1.6);
        arrow.setLineJoinStyle(NSLineJoinStyle::Round);
        unsafe {
            let _: () = msg_send![class!(NSGraphicsContext), saveGraphicsState];
            let shadow: Retained<AnyObject> = msg_send![class!(NSShadow), new];
            let _: () = msg_send![&*shadow, setShadowOffset: NSSize::new(0.0, -1.0)];
            let _: () = msg_send![&*shadow, setShadowBlurRadius: 3.0f64];
            let shade = NSColor::colorWithSRGBRed_green_blue_alpha(0.0, 0.0, 0.0, 0.35);
            let _: () = msg_send![&*shadow, setShadowColor: &*shade];
            let _: () = msg_send![&*shadow, set];
        }
        fill.setFill();
        arrow.fill();
        unsafe {
            let _: () = msg_send![class!(NSGraphicsContext), restoreGraphicsState];
        }
        white.setStroke();
        arrow.stroke();

        let label = ivars.label.borrow();
        if label.is_empty() {
            return;
        }
        let text = NSString::from_str(&label);
        let font: Retained<AnyObject> = unsafe { msg_send![class!(NSFont), systemFontOfSize: 11.0f64, weight: 0.3f64] };
        let white_object: &AnyObject = &white;
        let keys = [NSString::from_str("NSFont"), NSString::from_str("NSColor")];
        let attributes =
            NSDictionary::<NSString, AnyObject>::from_slices(&[&*keys[0], &*keys[1]], &[&*font, white_object]);
        let size: NSSize = unsafe { msg_send![&*text, sizeWithAttributes: &*attributes] };
        let width = (size.width.ceil() + 16.0).min(POINTER_W - PILL_X - MARGIN);
        let rect = NSRect::new(NSPoint::new(PILL_X, PILL_Y), NSSize::new(width, PILL_H));
        let pill = NSBezierPath::bezierPathWithRoundedRect_xRadius_yRadius(rect, PILL_H / 2.0, PILL_H / 2.0);
        fill.setFill();
        pill.fill();
        let text_rect = NSRect::new(
            NSPoint::new(PILL_X + 8.0, PILL_Y + (PILL_H - size.height) / 2.0),
            NSSize::new(width - 16.0, size.height),
        );
        unsafe {
            let _: () = msg_send![&*text, drawInRect: text_rect, withAttributes: &*attributes];
        }
    }
}

// --- Real clicks and keys in the page: focus, take-over and the pane's shortcuts. ---

fn install_monitor() {
    if MONITOR.with_borrow(Option::is_some) {
        return;
    }
    let block = RcBlock::new(|event: NonNull<NSEvent>| -> *mut NSEvent {
        // SAFETY: AppKit passes a live event.
        let keep = on_user_event(unsafe { event.as_ref() });
        if keep { event.as_ptr() } else { std::ptr::null_mut() }
    });
    let mask =
        NSEventMask::LeftMouseDown | NSEventMask::RightMouseDown | NSEventMask::OtherMouseDown | NSEventMask::KeyDown;
    let monitor = unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &block) };
    MONITOR.set(monitor);
}

/// Whether the event goes on to its window. Claude's own input never comes through here: its
/// clicks are sent to the web view directly.
fn on_user_event(event: &NSEvent) -> bool {
    let Some(mtm) = MainThreadMarker::new() else { return true };
    let views: Vec<Handles> = all_handles().into_iter().filter(|h| !h.shared.unseen.load(Ordering::Relaxed)).collect();
    if views.is_empty() {
        return true;
    }
    let Some(window) = event.window(mtm) else { return true };
    let views = views.into_iter().filter(|h| std::ptr::eq(&*h.window, &*window));
    match event.r#type() {
        NSEventType::LeftMouseDown | NSEventType::RightMouseDown | NSEventType::OtherMouseDown => {
            for h in views {
                let point = h.container.convertPoint_fromView(event.locationInWindow(), None);
                let size = h.container.bounds().size;
                let inside = !h.container.isHidden()
                    && (0.0..size.width).contains(&point.x)
                    && (0.0..size.height).contains(&point.y);
                h.shared.set_focused(inside);
                if inside && h.shared.driving.swap(false, Ordering::SeqCst) {
                    h.shared.emit(BrowserEvent::UserInput);
                }
            }
            true
        }
        NSEventType::KeyDown => {
            let Some(h) = views.into_iter().find(has_keyboard) else { return true };
            if h.shared.driving.swap(false, Ordering::SeqCst) {
                h.shared.emit(BrowserEvent::UserInput);
            }
            let flags = event.modifierFlags();
            let meta = flags.contains(NSEventModifierFlags::Command);
            let shift = flags.contains(NSEventModifierFlags::Shift);
            let alt = flags.contains(NSEventModifierFlags::Option);
            let ctrl = flags.contains(NSEventModifierFlags::Control);
            let shortcut = match event.keyCode() {
                KEY_L if meta && !alt && !ctrl && !shift => Some(("l", "KeyL")),
                KEY_I if meta && alt && !ctrl => Some(("i", "KeyI")),
                KEY_RETURN | KEY_ENTER if meta && shift && !ctrl && !alt => Some(("Enter", "Enter")),
                KEY_T if meta && !alt && !ctrl && !shift => Some(("t", "KeyT")),
                KEY_W if meta && !alt && !ctrl && !shift => Some(("w", "KeyW")),
                KEY_R if meta && !alt && !ctrl && !shift => Some(("r", "KeyR")),
                KEY_TAB if ctrl && !meta && !alt => Some(("Tab", "Tab")),
                _ => None,
            };
            let Some((key, code)) = shortcut else { return true };
            h.shared.emit(BrowserEvent::Shortcut { key: key.into(), code: code.into(), meta, shift, alt, ctrl });
            false
        }
        _ => true,
    }
}

/// Loads the page `asleep` was at, with its history. False when it left nothing to go back to.
fn wake(web: &WKWebView, asleep: u32) -> bool {
    let Some(left) = ASLEEP.with_borrow_mut(|views| views.remove(&asleep)) else { return false };
    // SAFETY: the value is what `interactionState` of another `WKWebView` answered; the back-forward
    // list and its current item are plain getters, on the main thread.
    unsafe {
        web.setInteractionState(Some(&left));
        let list: Option<Retained<AnyObject>> = msg_send![web, backForwardList];
        let item: Option<Retained<AnyObject>> = list.and_then(|list| msg_send![&*list, currentItem]);
        item.is_some()
    }
}

// --- What the commands call. ---

/// Opens a view at `url`; with `resume`, where the sleeping view of that id was.
pub async fn open(
    window: &WebviewWindow,
    view: Arc<ViewShared>,
    url: Option<String>,
    color: [f64; 3],
    resume: Option<u32>,
) -> IdeResult<()> {
    open_view(window, view, url, color, resume, None).await
}

/// Opens an empty view of the wanted size that nobody sees; `navigate` and `close` serve it as any other.
pub async fn open_unseen(window: &WebviewWindow, view: Arc<ViewShared>, unseen: Unseen) -> IdeResult<()> {
    view.unseen.store(true, Ordering::Relaxed);
    open_view(window, view, None, [0.0; 3], None, Some(unseen)).await
}

/// Where a view that nobody may see lies: below the IDE's own web view, in the same window. WebKit draws no
/// frames for a hidden view, and has no reason to think this one is.
///
/// This is the one place that decides it. Should WebKit find out that the view is covered and stop drawing
/// (screens then fail with "does not stand still", or lack what a page draws only in a frame), try in this order:
/// 1. put it above the IDE's view with an alpha value of 0.001 and no hit testing;
/// 2. a borderless window of its own far outside every screen, ordered in without becoming key;
/// 3. switch off WebKit's own look at covered windows (`_setWindowOcclusionDetectionEnabled:` on the web view).
fn place_unseen(content: &NSView, container: &NSView, size: NSSize) {
    container.setFrame(NSRect::new(NSPoint::new(0.0, 0.0), size));
    let main = main_web_view(content);
    content.addSubview_positioned_relativeTo(container, NSWindowOrderingMode::Below, main.as_deref());
    container.setHidden(false);
}

/// The colours the page is asked for: WebKit answers `prefers-color-scheme` from the view's appearance.
fn set_scheme(web: &WKWebView, scheme: CaptureScheme) {
    let name = match scheme {
        CaptureScheme::Light => "NSAppearanceNameAqua",
        CaptureScheme::Dark => "NSAppearanceNameDarkAqua",
    };
    // SAFETY: a class method that answers an autoreleased `NSAppearance` or nil, and the setter of
    // `NSAppearanceCustomization` that every view has, on the main thread.
    unsafe {
        let appearance: Option<Retained<AnyObject>> =
            msg_send![class!(NSAppearance), appearanceNamed: &*NSString::from_str(name)];
        if let Some(appearance) = appearance {
            let _: () = msg_send![web, setAppearance: &*appearance];
        }
    }
}

async fn open_view(
    window: &WebviewWindow,
    view: Arc<ViewShared>,
    url: Option<String>,
    color: [f64; 3],
    resume: Option<u32>,
    unseen: Option<Unseen>,
) -> IdeResult<()> {
    let app = tauri::Manager::app_handle(window).clone();
    let window = window.clone();
    on_main(&app, move |mtm| {
        let pointer = window.ns_window().map_err(|e| IdeError::internal(e.to_string()))?;
        // SAFETY: Tauri's window outlives this call; retaining keeps it for the view's life.
        let ns_window = unsafe { Retained::retain(pointer.cast::<NSWindow>()) }
            .ok_or_else(|| IdeError::internal("the window has no native window"))?;
        let content = ns_window.contentView().ok_or_else(|| IdeError::internal("the window has no content view"))?;
        let delegate = Delegate::new(mtm, view.id);
        let configuration = unsafe { WKWebViewConfiguration::new(mtm) };
        let controller = unsafe { WKUserContentController::new(mtm) };
        unsafe {
            if let Some(unseen) = &unseen {
                // Before the observer, which keeps the page's clock for its own times.
                let script = WKUserScript::initWithSource_injectionTime_forMainFrameOnly(
                    WKUserScript::alloc(mtm),
                    &NSString::from_str(&unseen.script),
                    WKUserScriptInjectionTime::AtDocumentStart,
                    false,
                );
                controller.addUserScript(&script);
            }
            let script = WKUserScript::initWithSource_injectionTime_forMainFrameOnly(
                WKUserScript::alloc(mtm),
                &NSString::from_str(scripts::OBSERVER),
                WKUserScriptInjectionTime::AtDocumentStart,
                true,
            );
            controller.addUserScript(&script);
            controller.addScriptMessageHandler_name(
                ProtocolObject::from_ref(&*delegate),
                &NSString::from_str(scripts::MESSAGE_HANDLER),
            );
            configuration.setUserContentController(&controller);
            let store = if unseen.as_ref().is_some_and(|unseen| unseen.fresh) {
                WKWebsiteDataStore::nonPersistentDataStore(mtm)
            } else {
                data_store(mtm, &view.project.key)
            };
            configuration.setWebsiteDataStore(&store);
        }
        let size = unseen.as_ref().map_or(NSSize::new(0.0, 0.0), |unseen| NSSize::new(unseen.width, unseen.height));
        let frame = NSRect::new(NSPoint::new(0.0, 0.0), size);
        let container = NSView::initWithFrame(NSView::alloc(mtm), frame);
        container.setHidden(true);
        unsafe {
            // Since macOS 14 views draw outside their bounds unless asked; the pointer mustn't.
            let clips: bool = msg_send![&*container, respondsToSelector: sel!(setClipsToBounds:)];
            if clips {
                let _: () = msg_send![&*container, setClipsToBounds: true];
            }
        }
        let web = unsafe { WKWebView::initWithFrame_configuration(WKWebView::alloc(mtm), frame, &configuration) };
        web.setAutoresizingMask(
            NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
        );
        unsafe {
            web.setNavigationDelegate(Some(ProtocolObject::from_ref(&*delegate)));
            web.setUIDelegate(Some(ProtocolObject::from_ref(&*delegate)));
            let inspectable: bool = msg_send![&*web, respondsToSelector: sel!(setInspectable:)];
            if inspectable {
                web.setInspectable(true);
            }
        }
        container.addSubview(&web);
        let pointer = PointerView::new(mtm, color);
        container.addSubview(&pointer);
        match &unseen {
            Some(unseen) => {
                set_scheme(&web, unseen.scheme);
                place_unseen(&content, &container, size);
            }
            None => content.addSubview(&container),
        }
        install_monitor();
        let world: Retained<AnyObject> =
            unsafe { msg_send![class!(WKContentWorld), worldWithName: &*NSString::from_str(scripts::CONTENT_WORLD)] };
        let handles = Handles { shared: view.clone(), window: ns_window, container, web: web.clone(), pointer, world };
        for key in OBSERVED {
            let _: () = unsafe {
                msg_send![
                    &*web,
                    addObserver: &*delegate,
                    forKeyPath: &*NSString::from_str(key),
                    options: 0usize,
                    context: std::ptr::null_mut::<std::ffi::c_void>()
                ]
            };
        }
        VIEWS.with_borrow_mut(|views| views.insert(view.id, Native { handles, delegate }));
        let resumed = resume.is_some_and(|asleep| wake(&web, asleep));
        if let Some(url) = url.filter(|_| !resumed) {
            load(&web, &url)?;
        }
        Ok(())
    })
    .await
}

fn close_now(id: u32) {
    ASLEEP.with_borrow_mut(|views| drop(views.remove(&id)));
    let Some(native) = VIEWS.with_borrow_mut(|views| views.remove(&id)) else { return };
    let h = &native.handles;
    if has_keyboard(h) {
        focus_ide(&h.window);
    }
    unsafe {
        for key in OBSERVED {
            let _: () = msg_send![
                &*h.web,
                removeObserver: &*native.delegate,
                forKeyPath: &*NSString::from_str(key)
            ];
        }
        h.web.stopLoading();
        h.web.setNavigationDelegate(None);
        h.web.setUIDelegate(None);
        let controller = h.web.configuration().userContentController();
        controller.removeScriptMessageHandlerForName(&NSString::from_str(scripts::MESSAGE_HANDLER));
        controller.removeAllUserScripts();
    }
    h.container.removeFromSuperview();
    h.shared.load_failed("The browser tab was closed.".into());
}

pub async fn close(app: &AppHandle, id: u32) -> IdeResult<()> {
    on_main(app, move |_| {
        close_now(id);
        Ok(())
    })
    .await
}

/// Closes the view and its page, and remembers its history and place for `open` to resume.
pub async fn sleep(app: &AppHandle, id: u32) -> IdeResult<()> {
    on_main(app, move |_| {
        let h = handles(id)?;
        // Since macOS 12; before it, a view wakes at its address alone.
        let remembers: bool = unsafe { msg_send![&*h.web, respondsToSelector: sel!(interactionState)] };
        let left = if remembers { unsafe { h.web.interactionState() } } else { None };
        close_now(id);
        if let Some(left) = left {
            ASLEEP.with_borrow_mut(|views| views.insert(id, left));
        }
        Ok(())
    })
    .await
}

pub fn close_window(app: &AppHandle, ids: Vec<u32>) {
    let _ = app.run_on_main_thread(move || ids.into_iter().for_each(close_now));
}

pub async fn set_frame(app: &AppHandle, id: u32, frame: BrowserFrame, visible: bool) -> IdeResult<()> {
    on_main(app, move |_| {
        let h = handles(id)?;
        let content = h.window.contentView().ok_or_else(closed)?;
        let main = main_web_view(&content).ok_or_else(|| IdeError::internal("the window has no web view"))?;
        let zoom = if frame.zoom > 0.0 { frame.zoom } else { 1.0 };
        let bounds = main.bounds();
        let (width, height) = ((frame.width * zoom).max(0.0), (frame.height * zoom).max(0.0));
        let y = if main.isFlipped() { frame.y * zoom } else { bounds.size.height - frame.y * zoom - height };
        let hide = !visible || width < 1.0 || height < 1.0;
        let rect = main.convertRect_toView(
            NSRect::new(NSPoint::new(frame.x * zoom, y), NSSize::new(width, height)),
            Some(&content),
        );
        if hide {
            // Hidden in place: resizing the page would lay it out again and lose its scroll position.
            if !h.container.isHidden() && has_keyboard(&h) {
                focus_ide(&h.window);
                h.shared.set_focused(false);
            }
            h.container.setHidden(true);
            // A page never shown (opened under a popup) still gets its size: without one Claude reads
            // every element as off screen and can't scroll one into view.
            let laid_out = h.container.frame().size;
            if (laid_out.width < 1.0 || laid_out.height < 1.0) && width >= 1.0 && height >= 1.0 {
                h.container.setFrame(rect);
                h.web.setFrame(NSRect::new(NSPoint::new(0.0, 0.0), rect.size));
            }
            return Ok(());
        }
        h.container.setFrame(rect);
        h.web.setFrame(NSRect::new(NSPoint::new(0.0, 0.0), rect.size));
        round_corners(&h.container, frame.radius.max(0.0) * zoom);
        h.container.setHidden(false);
        Ok(())
    })
    .await
}

/// Cuts the corners of the page; a page that never had round ones is left without a layer of its own.
fn round_corners(container: &NSView, radius: f64) {
    if radius > 0.0 {
        container.setWantsLayer(true);
    }
    // SAFETY: AppKit's `layer` getter and two setters of `CALayer`, on the main thread.
    unsafe {
        let layer: Option<Retained<AnyObject>> = msg_send![container, layer];
        if let Some(layer) = layer {
            let _: () = msg_send![&*layer, setCornerRadius: radius];
            let _: () = msg_send![&*layer, setMasksToBounds: true];
        }
    }
}

/// Opens `url`; with `wait`, answers when the page is ready (or slow, stopped or failed, or after
/// 30 seconds).
pub async fn navigate(app: &AppHandle, id: u32, url: String, wait: bool) -> IdeResult<LoadState> {
    let rx = on_main(app, move |_| {
        let h = handles(id)?;
        if same_document(&page_url(&h.web), &url) {
            load(&h.web, &url)?;
            return Ok(h.shared.loaded_already());
        }
        let rx = h.shared.expect_load();
        if same_page(&page_url(&h.web), &url) {
            // Opening the page shown again fetches it and its scripts anew, as after an edit to them.
            unsafe { drop(h.web.reloadFromOrigin()) };
        } else {
            load(&h.web, &url)?;
        }
        Ok(rx)
    })
    .await?;
    if !wait {
        return Ok(LoadState::Loading);
    }
    Ok(match tokio::time::timeout(Duration::from_secs(30), rx).await {
        Ok(Ok(state)) => state,
        Ok(Err(_)) | Err(_) => LoadState::Loading,
    })
}

/// Shows `html`, a page without an address, in an unseen view made `size` large, and answers when it is ready.
pub async fn load_html(app: &AppHandle, id: u32, html: String, size: (f64, f64)) -> IdeResult<LoadState> {
    let rx = on_main(app, move |_| {
        let h = handles(id)?;
        let frame = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(size.0, size.1));
        h.container.setFrame(frame);
        h.web.setFrame(frame);
        let rx = h.shared.expect_load();
        unsafe { drop(h.web.loadHTMLString_baseURL(&NSString::from_str(&html), None)) };
        Ok(rx)
    })
    .await?;
    Ok(match tokio::time::timeout(Duration::from_secs(10), rx).await {
        Ok(Ok(state)) => state,
        Ok(Err(_)) | Err(_) => LoadState::Loading,
    })
}

pub async fn history(app: &AppHandle, id: u32, op: HistoryOp) -> IdeResult<()> {
    on_main(app, move |_| {
        let h = handles(id)?;
        unsafe {
            match op {
                HistoryOp::Back => drop(h.web.goBack()),
                HistoryOp::Forward => drop(h.web.goForward()),
                HistoryOp::Reload => drop(h.web.reload()),
                HistoryOp::Stop => {
                    h.web.stopLoading();
                    h.shared.load_stopped();
                    emit_navigation(&h);
                }
            }
        }
        Ok(())
    })
    .await
}

/// Runs `body` (an async function body returning a JSON string) in Claude's isolated script world.
pub async fn eval_json(app: &AppHandle, id: u32, body: String) -> IdeResult<String> {
    on_main_later(app, Duration::from_secs(20), move |_, reply| {
        let h = handles(id)?;
        let block = RcBlock::new(move |result: *mut AnyObject, error: *mut NSError| {
            let value = match unsafe { error.as_ref() } {
                Some(error) => {
                    Err(IdeError::internal(format!("the page's script failed: {}", error.localizedDescription())))
                }
                None => unsafe { result.as_ref() }
                    .and_then(|r| r.downcast_ref::<NSString>())
                    .map(|s| s.to_string())
                    .ok_or_else(|| IdeError::internal("the page's script answered nothing")),
            };
            reply.send(value);
        });
        unsafe {
            let _: () = msg_send![
                &*h.web,
                callAsyncJavaScript: &*NSString::from_str(&body),
                arguments: std::ptr::null_mut::<AnyObject>(),
                inFrame: std::ptr::null_mut::<AnyObject>(),
                inContentWorld: &*h.world,
                completionHandler: &*block
            ];
        }
        Ok(())
    })
    .await
}

/// Runs `body` (an async function body returning a JSON string) in the page's own world, so what
/// it does is what the page does: its fetch goes through the observer and sends the page's cookies.
pub async fn eval_page_json(app: &AppHandle, id: u32, body: String) -> IdeResult<String> {
    on_main_later(app, Duration::from_secs(60), move |_, reply| {
        let h = handles(id)?;
        let block = RcBlock::new(move |result: *mut AnyObject, error: *mut NSError| {
            let value = match unsafe { error.as_ref() } {
                Some(error) => {
                    Err(IdeError::internal(format!("the page's script failed: {}", error.localizedDescription())))
                }
                None => unsafe { result.as_ref() }
                    .and_then(|r| r.downcast_ref::<NSString>())
                    .map(|s| s.to_string())
                    .ok_or_else(|| IdeError::internal("the page's script answered nothing")),
            };
            reply.send(value);
        });
        unsafe {
            let world: Retained<AnyObject> = msg_send![class!(WKContentWorld), pageWorld];
            let _: () = msg_send![
                &*h.web,
                callAsyncJavaScript: &*NSString::from_str(&body),
                arguments: std::ptr::null_mut::<AnyObject>(),
                inFrame: std::ptr::null_mut::<AnyObject>(),
                inContentWorld: &*world,
                completionHandler: &*block
            ];
        }
        Ok(())
    })
    .await
}

/// Whether every pixel is the same: rows of `row` bytes, the first `used` of them pixels of `pixel` bytes.
fn is_flat(pixels: &[u8], row: usize, used: usize, pixel: usize) -> bool {
    if row == 0 || pixel == 0 {
        return true;
    }
    let first = pixels.get(..pixel);
    pixels.chunks(row).all(|line| line[..used.min(line.len())].chunks_exact(pixel).all(|p| Some(p) == first))
}

/// One flat colour, or pixels that can't be read: nothing shows that the page was drawn.
fn is_blank(rep: &NSBitmapImageRep) -> bool {
    let size = |n: isize| usize::try_from(n).unwrap_or(0);
    let (row, pixel) = (size(rep.bytesPerRow()), size(rep.bitsPerPixel()) / 8);
    let (wide, high) = (size(rep.pixelsWide()), size(rep.pixelsHigh()));
    let data = rep.bitmapData();
    if data.is_null() || rep.isPlanar() {
        return true;
    }
    // SAFETY: the data of a rep that is not planar is `bytesPerRow` times its height, and `rep` outlives the slice.
    is_flat(unsafe { std::slice::from_raw_parts(data, row * high) }, row, wide * pixel, pixel)
}

fn cannot_encode() -> IdeError {
    IdeError::internal("could not encode the screenshot")
}

fn bitmap(image: &NSImage) -> IdeResult<Retained<NSBitmapImageRep>> {
    let tiff = image.TIFFRepresentation().ok_or_else(cannot_encode)?;
    NSBitmapImageRep::imageRepWithData(&tiff).ok_or_else(cannot_encode)
}

fn jpeg(rep: &NSBitmapImageRep, quality: f64) -> IdeResult<Vec<u8>> {
    let factor: Retained<AnyObject> = unsafe { msg_send![class!(NSNumber), numberWithDouble: quality] };
    let key = NSString::from_str("NSImageCompressionFactor");
    let properties = NSDictionary::<NSString, AnyObject>::from_slices(&[&*key], &[&*factor]);
    let data = unsafe { rep.representationUsingType_properties(NSBitmapImageFileType::JPEG, &properties) }
        .ok_or_else(cannot_encode)?;
    Ok(data.to_vec())
}

/// The page as shown, as base64 JPEG; `max_pixels` caps its width (for Claude). A hidden page
/// (an IDE overlay covers it) is drawn as it is now, without waiting for a screen update: those
/// don't come while it is hidden, and it is never shown just to be pictured.
pub async fn snapshot(app: &AppHandle, id: u32, quality: f64, max_pixels: Option<f64>) -> IdeResult<String> {
    let encode = move |image: &NSImage| {
        let rep = bitmap(image)?;
        jpeg(&rep, quality)
    };
    Ok(base64::engine::general_purpose::STANDARD.encode(shoot(app, id, max_pixels, false, encode).await?))
}

/// The page as a JPEG at most `max_pixels` wide; `None` when it is one flat colour, so was not drawn. The page
/// stands still already, so it is taken as it is: a screen update may be long in coming for a view nobody sees.
/// Only when that shows nothing is one waited for.
pub async fn picture(app: &AppHandle, id: u32, quality: f64, max_pixels: f64) -> IdeResult<Option<Vec<u8>>> {
    let encode = move |image: &NSImage| {
        let rep = bitmap(image)?;
        if is_blank(&rep) { Ok(None) } else { jpeg(&rep, quality).map(Some) }
    };
    match shoot(app, id, Some(max_pixels), true, encode).await {
        Ok(Some(picture)) => Ok(Some(picture)),
        _ => shoot(app, id, Some(max_pixels), false, encode).await,
    }
}

async fn shoot<T: Send + 'static>(
    app: &AppHandle,
    id: u32,
    max_pixels: Option<f64>,
    as_it_is: bool,
    encode: impl Fn(&NSImage) -> IdeResult<T> + Send + 'static,
) -> IdeResult<T> {
    on_main_later(app, Duration::from_secs(10), move |_, reply| {
        let h = handles(id)?;
        let hidden = h.container.isHidden();
        let configuration: Option<Retained<AnyObject>> = (hidden || max_pixels.is_some()).then(|| unsafe {
            let configuration: Retained<AnyObject> = msg_send![class!(WKSnapshotConfiguration), new];
            if let Some(max) = max_pixels {
                let scale = h.window.backingScaleFactor().max(1.0);
                let points = h.web.bounds().size.width.min(max / scale);
                let width: Retained<AnyObject> = msg_send![class!(NSNumber), numberWithDouble: points];
                let _: () = msg_send![&*configuration, setSnapshotWidth: &*width];
            }
            let waits: bool = msg_send![&*configuration, respondsToSelector: sel!(setAfterScreenUpdates:)];
            if (hidden || as_it_is) && waits {
                let _: () = msg_send![&*configuration, setAfterScreenUpdates: false];
            }
            configuration
        });
        let block = RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
            reply.send(match unsafe { image.as_ref() } {
                // A hidden page may draw nothing at all.
                Some(image) => encode(image).map_err(|e| {
                    if hidden {
                        IdeError::unavailable(
                            "the page is hidden behind the IDE right now (a popup or a panel covers it), so it can't be \
                             pictured: read it with browser_read, or try again once it shows",
                        )
                    } else {
                        e
                    }
                }),
                None => Err(IdeError::internal(match unsafe { error.as_ref() } {
                    Some(error) => format!("could not take the screenshot: {}", error.localizedDescription()),
                    None => "could not take the screenshot".into(),
                })),
            });
        });
        let configuration = configuration.as_deref().map_or(std::ptr::null(), |c| c as *const AnyObject);
        unsafe {
            let _: () = msg_send![&*h.web, takeSnapshotWithConfiguration: configuration, completionHandler: &*block];
        }
        Ok(())
    })
    .await
}

fn place_pointer(h: &Handles, origin: NSPoint, animate: bool, done: impl FnOnce() + 'static) {
    if !animate {
        h.pointer.setFrameOrigin(origin);
        done();
        return;
    }
    let pointer = h.pointer.clone();
    let changes = RcBlock::new(move |context: NonNull<NSAnimationContext>| {
        unsafe { context.as_ref() }.setDuration(GLIDE_SECONDS);
        let animator: Retained<AnyObject> = unsafe { msg_send![&*pointer, animator] };
        let _: () = unsafe { msg_send![&*animator, setFrameOrigin: origin] };
    });
    let done = Cell::new(Some(done));
    let completion = RcBlock::new(move || {
        if let Some(done) = done.take() {
            done();
        }
    });
    NSAnimationContext::runAnimationGroup_completionHandler(&changes, Some(&completion));
}

/// Shows Claude's pointer with `label` (`Claude · clicking Execute`) and moves its tip to `point`
/// (page coordinates); answers when it is there.
pub async fn pointer_move(app: &AppHandle, id: u32, point: (f64, f64), label: String, animate: bool) -> IdeResult<()> {
    on_main_later(app, Duration::from_secs(3), move |_, reply| {
        let h = handles(id)?;
        let height = h.container.bounds().size.height;
        let origin_for = |(x, y): (f64, f64)| NSPoint::new(x - TIP.0, height - y - POINTER_H + TIP.1);
        let ivars = h.pointer.ivars();
        *ivars.label.borrow_mut() = label;
        ivars.pressed.set(false);
        if !ivars.shown.get() {
            ivars.shown.set(true);
            let size = h.container.bounds().size;
            h.pointer.setFrameOrigin(origin_for((size.width / 2.0, size.height * 0.75)));
            h.pointer.setHidden(false);
        }
        h.pointer.setNeedsDisplay(true);
        place_pointer(&h, origin_for(point), animate, move || reply.send(Ok(())));
        Ok(())
    })
    .await
}

/// The press dip of a click.
pub async fn pointer_press(app: &AppHandle, id: u32, pressed: bool) -> IdeResult<()> {
    on_main(app, move |_| {
        let h = handles(id)?;
        h.pointer.ivars().pressed.set(pressed);
        h.pointer.setNeedsDisplay(true);
        Ok(())
    })
    .await
}

pub async fn pointer_hide(app: &AppHandle, id: u32) -> IdeResult<()> {
    on_main(app, move |_| {
        let Ok(h) = handles(id) else { return Ok(()) };
        h.pointer.ivars().shown.set(false);
        h.pointer.setHidden(true);
        Ok(())
    })
    .await
}

/// A real left click at `point` (page coordinates), sent to the web view itself: it never passes
/// the app's event monitor, so it isn't taken for the user's.
pub async fn click_at(app: &AppHandle, id: u32, point: (f64, f64)) -> IdeResult<()> {
    on_main(app, move |_| {
        let h = handles(id)?;
        let web = &h.web;
        let bounds = web.bounds();
        let local = NSPoint::new(point.0, if web.isFlipped() { point.1 } else { bounds.size.height - point.1 });
        let location = web.convertPoint_toView(local, None);
        let number = h.window.windowNumber();
        let time = NSProcessInfo::processInfo().systemUptime();
        let event = |kind: NSEventType, clicks: isize, pressure: f32| {
            NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
                kind,
                location,
                NSEventModifierFlags::empty(),
                time,
                number,
                None,
                0,
                clicks,
                pressure,
            )
        };
        let had_keyboard = has_keyboard(&h);
        if let Some(moved) = event(NSEventType::MouseMoved, 0, 0.0) {
            web.mouseMoved(&moved);
        }
        let down = event(NSEventType::LeftMouseDown, 1, 1.0).ok_or_else(|| IdeError::internal("could not click"))?;
        let up = event(NSEventType::LeftMouseUp, 1, 0.0).ok_or_else(|| IdeError::internal("could not click"))?;
        web.mouseDown(&down);
        web.mouseUp(&up);
        // Claude's click doesn't take the keyboard from where the user left it.
        if !had_keyboard && has_keyboard(&h) {
            focus_ide(&h.window);
        }
        Ok(())
    })
    .await
}

pub async fn open_inspector(app: &AppHandle, id: u32) -> IdeResult<()> {
    on_main(app, move |_| {
        let h = handles(id)?;
        unsafe {
            let has: bool = msg_send![&*h.web, respondsToSelector: sel!(_inspector)];
            if has {
                let inspector: *mut AnyObject = msg_send![&*h.web, _inspector];
                if let Some(inspector) = inspector.as_ref() {
                    let shows: bool = msg_send![inspector, respondsToSelector: sel!(show)];
                    if shows {
                        let _: () = msg_send![inspector, show];
                        return Ok(());
                    }
                }
            }
        }
        Err(IdeError::unavailable("Right-click the page and choose Inspect Element to open Web Inspector."))
    })
    .await
}

/// Gives the keyboard to the page, or back to the IDE.
pub async fn focus(app: &AppHandle, id: u32, focused: bool) -> IdeResult<()> {
    on_main(app, move |_| {
        let h = handles(id)?;
        if focused {
            if !h.container.isHidden() {
                h.window.makeFirstResponder(Some(&h.web));
            }
        } else if has_keyboard(&h) {
            focus_ide(&h.window);
        }
        h.shared.set_focused(focused && has_keyboard(&h));
        Ok(())
    })
    .await
}

fn record(record: &AnyObject) -> SiteDataRecord {
    let name: Retained<NSString> = unsafe { msg_send![record, displayName] };
    let types: Retained<NSSet<NSString>> = unsafe { msg_send![record, dataTypes] };
    SiteDataRecord::new(name.to_string(), types.iter().map(|t| t.to_string()))
}

/// What the project's sites keep (cookies, storage, caches), by site.
pub async fn site_data(app: &AppHandle, project_key: String) -> IdeResult<Vec<SiteDataRecord>> {
    on_main_later(app, Duration::from_secs(15), move |mtm, reply| {
        let store = data_store(mtm, &project_key);
        let types = unsafe { WKWebsiteDataStore::allWebsiteDataTypes(mtm) };
        let block = RcBlock::new(move |records: NonNull<NSArray<AnyObject>>| {
            let records = unsafe { records.as_ref() };
            reply.send(Ok(ide_browser::site_data::sorted(records.iter().map(|r| record(&r)).collect())));
        });
        unsafe {
            let _: () = msg_send![&*store, fetchDataRecordsOfTypes: &*types, completionHandler: &*block];
        }
        Ok(())
    })
    .await
}

/// Clears what the sites `names` keep for the project, or every site's with `None`.
pub async fn clear_site_data(app: &AppHandle, project_key: String, names: Option<Vec<String>>) -> IdeResult<()> {
    on_main_later(app, Duration::from_secs(30), move |mtm, reply| {
        let store = data_store(mtm, &project_key);
        let types = unsafe { WKWebsiteDataStore::allWebsiteDataTypes(mtm) };
        let Some(names) = names else {
            let done = RcBlock::new(move || reply.send(Ok(())));
            unsafe { store.removeDataOfTypes_modifiedSince_completionHandler(&types, &NSDate::distantPast(), &done) };
            return Ok(());
        };
        let store_for_remove = store.clone();
        let types_for_remove = types.clone();
        let fetched = RcBlock::new(move |records: NonNull<NSArray<AnyObject>>| {
            let records = unsafe { records.as_ref() };
            let chosen: Vec<Retained<AnyObject>> = records
                .iter()
                .filter(|r| {
                    let name: Retained<NSString> = unsafe { msg_send![&**r, displayName] };
                    names.contains(&name.to_string())
                })
                .collect();
            let chosen = NSArray::from_retained_slice(&chosen);
            let reply = reply.clone();
            let done = RcBlock::new(move || reply.send(Ok(())));
            unsafe {
                let _: () = msg_send![
                    &*store_for_remove,
                    removeDataOfTypes: &*types_for_remove,
                    forDataRecords: &*chosen,
                    completionHandler: &*done
                ];
            }
        });
        unsafe {
            let _: () = msg_send![&*store, fetchDataRecordsOfTypes: &*types, completionHandler: &*fetched];
        }
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::{is_flat, same_page};

    #[test]
    fn the_page_shown_is_the_same_page_whatever_its_trailing_slash() {
        assert!(same_page("http://127.0.0.1:8765/", "http://127.0.0.1:8765"));
        assert!(same_page("http://127.0.0.1:8765/app#top", "http://127.0.0.1:8765/app"));
        assert!(!same_page("http://127.0.0.1:8765/", "http://127.0.0.1:8765/prices.js"));
        assert!(!same_page("http://127.0.0.1:8765/", "http://127.0.0.1:8765/#total"));
        assert!(!same_page("", "http://127.0.0.1:8765/"));
    }

    #[test]
    fn a_picture_of_one_colour_is_flat_whatever_pads_its_rows() {
        // Two rows of two RGB pixels, each row with two bytes of padding.
        let mut pixels = [9, 9, 9, 9, 9, 9, 1, 2, 9, 9, 9, 9, 9, 9, 3, 4];
        assert!(is_flat(&pixels, 8, 6, 3));
        pixels[12] = 8;
        assert!(!is_flat(&pixels, 8, 6, 3));
    }

    #[test]
    fn a_picture_without_pixels_is_flat() {
        assert!(is_flat(&[], 8, 6, 3));
        assert!(is_flat(&[], 0, 0, 0));
    }

    #[test]
    fn a_flat_colour_need_not_be_grey() {
        assert!(is_flat(&[10, 20, 30, 10, 20, 30], 6, 6, 3));
        assert!(!is_flat(&[10, 20, 30, 30, 20, 10], 6, 6, 3));
    }
}
