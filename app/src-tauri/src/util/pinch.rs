//! Touchpad pinch on Windows and Linux.
//!
//! wry ties WebView2's `IsPinchZoomEnabled` to `zoom_hotkeys_enabled`, which
//! the windows turn off so the page itself never zooms. With it off,
//! WebView2 swallows a touchpad pinch and the page sees nothing. Turned on,
//! WebView2 first sends the pinch as a cancelable Ctrl+wheel event, which the
//! editor uses to zoom the note and cancels, so the page still never zooms.

use tauri::WebviewWindow;

#[cfg(windows)]
pub(crate) fn enable(window: &WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings5;
    use windows::core::Interface;

    let result = window.with_webview(|webview| {
        // Safety: the controller and settings are COM objects owned by the
        // webview, used here on the main thread inside `with_webview`.
        let applied = unsafe {
            webview
                .controller()
                .CoreWebView2()
                .and_then(|core| core.Settings())
                .and_then(|settings| settings.cast::<ICoreWebView2Settings5>())
                .and_then(|settings| settings.SetIsPinchZoomEnabled(true))
        };
        if let Err(e) = applied {
            eprintln!("could not enable touchpad pinch: {e}");
        }
    });
    if let Err(e) = result {
        eprintln!("could not reach the webview for touchpad pinch: {e}");
    }
}

/// WebKitGTK zooms the whole page itself on a touchpad pinch, and the page
/// gets no event it could cancel. So the pinch is taken here, before WebKit
/// sees it, and sent to the page as `PinchZoom` for the editor to zoom with.
#[cfg(target_os = "linux")]
pub(crate) fn enable(window: &WebviewWindow) {
    use std::cell::Cell;

    use gtk::{
        gdk::{EventTouchpadPinch, EventType},
        glib::Propagation,
        prelude::*,
    };
    use tauri_specta::Event;

    use crate::events::PinchZoom;

    // `phase` values of a `GdkEventTouchpadPinch`; gdk-rs has no accessor for it.
    const PHASE_BEGIN: i8 = 0;
    const PHASE_UPDATE: i8 = 1;

    let target = window.clone();
    let result = window.with_webview(move |webview| {
        // The pinch's scale is relative to its start, the page wants each step.
        let previous = Cell::new(1.0_f64);
        webview.inner().connect_event(move |_, event| {
            if event.event_type() != EventType::TouchpadPinch {
                return Propagation::Proceed;
            }
            let Some(pinch) = event.downcast_ref::<EventTouchpadPinch>() else {
                return Propagation::Proceed;
            };
            // Safety: `pinch` is a `GdkEventTouchpadPinch`, checked by the event type above.
            let phase = unsafe { (*(pinch.as_ptr() as *const gtk::gdk::ffi::GdkEventTouchpadPinch)).phase };
            match phase {
                PHASE_BEGIN => previous.set(1.0),
                PHASE_UPDATE => {
                    let scale = pinch.scale();
                    if scale > 0.0 && previous.get() > 0.0 {
                        let factor = scale / previous.get();
                        previous.set(scale);
                        let (x, y) = pinch.position();
                        if (factor - 1.0).abs() > 1e-4 {
                            let _ = PinchZoom { factor, x, y }.emit_to(&target, target.label());
                        }
                    }
                }
                _ => {}
            }
            Propagation::Stop
        });
    });
    if let Err(e) = result {
        eprintln!("could not reach the webview for touchpad pinch: {e}");
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
pub(crate) fn enable(_window: &WebviewWindow) {}
