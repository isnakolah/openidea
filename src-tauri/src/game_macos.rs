//! macOS: the view that shows a running game. The game draws into a Core Animation layer of its
//! own process; a `CALayerHost` (the private class Godot's own editor uses) shows that layer
//! here without copying frames. The view takes no mouse: clicks fall through to the IDE's page,
//! whose placeholder hands them to the game, so the IDE keeps its shortcuts and focus.

use crate::browser::BrowserFrame;
use crate::game::Placed;
use ide_core::{IdeError, IdeResult};
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject};
use objc2::{MainThreadMarker, MainThreadOnly, class, define_class, msg_send};
use objc2_app_kit::{NSView, NSWindow};
use objc2_foundation::{NSObjectProtocol, NSPoint, NSRect, NSSize, NSString};
use std::cell::RefCell;
use std::collections::HashMap;
use tauri::{AppHandle, WebviewWindow};
use tokio::sync::oneshot;

define_class!(
    // SAFETY: NSView has no subclassing requirements; the class has no `Drop`.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "OpenIDEAGameView"]
    struct GameView;

    unsafe impl NSObjectProtocol for GameView {}

    impl GameView {
        #[unsafe(method_id(hitTest:))]
        fn hit_test(&self, _point: NSPoint) -> Option<Retained<NSView>> {
            None
        }
    }
);

struct Native {
    window: Retained<NSWindow>,
    view: Retained<GameView>,
    layer: Retained<AnyObject>,
}

thread_local! {
    static VIEWS: RefCell<HashMap<u32, Native>> = RefCell::new(HashMap::new());
}

async fn on_main<T: Send + 'static>(
    app: &AppHandle,
    f: impl FnOnce(MainThreadMarker) -> IdeResult<T> + Send + 'static,
) -> IdeResult<T> {
    let (tx, rx) = oneshot::channel();
    app.run_on_main_thread(move || {
        let result = MainThreadMarker::new()
            .ok_or_else(|| IdeError::internal("the game view runs on the main thread"))
            .and_then(f);
        let _ = tx.send(result);
    })
    .map_err(|e| IdeError::internal(e.to_string()))?;
    rx.await.map_err(|_| IdeError::internal("the game view did not answer"))?
}

/// Runs `f` without Core Animation gliding the layer to its new place.
fn without_animation(f: impl FnOnce()) {
    unsafe {
        let _: () = msg_send![class!(CATransaction), begin];
        let _: () = msg_send![class!(CATransaction), setDisableActions: true];
    }
    f();
    unsafe {
        let _: () = msg_send![class!(CATransaction), commit];
    }
}

/// Shows the picture of Core Animation context `context` in `window` as view `id`, hidden until placed.
pub async fn open(window: &WebviewWindow, id: u32, context: u32) -> IdeResult<()> {
    let app = tauri::Manager::app_handle(window).clone();
    let window = window.clone();
    on_main(&app, move |mtm| {
        let pointer = window.ns_window().map_err(|e| IdeError::internal(e.to_string()))?;
        // SAFETY: Tauri's window outlives this call; retaining keeps it for the view's life.
        let ns_window = unsafe { Retained::retain(pointer.cast::<NSWindow>()) }
            .ok_or_else(|| IdeError::internal("the window has no native window"))?;
        let content = ns_window.contentView().ok_or_else(|| IdeError::internal("the window has no content view"))?;
        let class = AnyClass::get(c"CALayerHost")
            .ok_or_else(|| IdeError::unavailable("This macOS version can't show another app's picture."))?;
        let zero = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(0.0, 0.0));
        let view: Retained<GameView> = unsafe { msg_send![GameView::alloc(mtm), initWithFrame: zero] };
        view.setHidden(true);
        // SAFETY: `CALayerHost` is a `CALayer` whose `contextId` is a `uint32_t`; the view's layer
        // exists once it wants one.
        let layer = unsafe {
            let _: () = msg_send![&*view, setWantsLayer: true];
            let backing: Option<Retained<AnyObject>> = msg_send![&*view, layer];
            let backing = backing.ok_or_else(|| IdeError::internal("the game view has no layer"))?;
            let _: () = msg_send![&*backing, setMasksToBounds: true];
            let layer: Retained<AnyObject> = msg_send![class, new];
            let _: () = msg_send![&*layer, setContextId: context];
            let _: () = msg_send![&*layer, setContentsGravity: &*NSString::from_str("center")];
            let _: () = msg_send![&*backing, addSublayer: &*layer];
            layer
        };
        content.addSubview(&view);
        VIEWS.with_borrow_mut(|views| views.insert(id, Native { window: ns_window, view, layer }));
        Ok(())
    })
    .await
}

pub fn close_later(app: &AppHandle, id: u32) {
    let _ = app.run_on_main_thread(move || {
        if let Some(native) = VIEWS.with_borrow_mut(|views| views.remove(&id)) {
            native.view.removeFromSuperview();
        }
    });
}

/// Lays the view over its placeholder; answers the size the game draws, `None` while hidden.
pub async fn set_frame(app: &AppHandle, id: u32, frame: BrowserFrame, visible: bool) -> IdeResult<Option<Placed>> {
    on_main(app, move |_| {
        VIEWS.with_borrow(|views| {
            let native = views.get(&id).ok_or_else(|| IdeError::not_found("The game isn't running."))?;
            let content = native.window.contentView().ok_or_else(|| IdeError::internal("no content view"))?;
            let zoom = if frame.zoom > 0.0 { frame.zoom } else { 1.0 };
            let (width, height) = ((frame.width * zoom).max(0.0), (frame.height * zoom).max(0.0));
            if !visible || width < 1.0 || height < 1.0 {
                native.view.setHidden(true);
                return Ok(None);
            }
            let main = crate::browser_macos::main_web_view(&content)
                .ok_or_else(|| IdeError::internal("the window has no web view"))?;
            let top = frame.y * zoom;
            let y = if main.isFlipped() { top } else { main.bounds().size.height - top - height };
            let rect = main.convertRect_toView(
                NSRect::new(NSPoint::new(frame.x * zoom, y), NSSize::new(width, height)),
                Some(&content),
            );
            without_animation(|| {
                native.view.setFrame(rect);
                // The game's layer hangs from its top left corner.
                let corner = NSPoint::new(0.0, rect.size.height);
                let _: () = unsafe { msg_send![&*native.layer, setPosition: corner] };
                native.view.setHidden(false);
            });
            let scale = native.window.backingScaleFactor();
            let display = native
                .window
                .screen()
                .and_then(|s| s.deviceDescription().objectForKey(&*NSString::from_str("NSScreenNumber")))
                .map_or(0, |n| unsafe { msg_send![&*n, unsignedIntValue] });
            Ok(Some(Placed {
                width: (rect.size.width * scale).round() as i32,
                height: (rect.size.height * scale).round() as i32,
                scale: scale as f32,
                display,
            }))
        })
    })
    .await
}
