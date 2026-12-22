//! Stylus input on Linux.
//!
//! WebKitGTK builds its pointer events from plain GTK mouse events. A stylus
//! arrives as `pointerType: "mouse"`, the eraser end looks like the tip (`buttons`
//! is 1, never 32) and the barrel button is a middle-button press. The page
//! cannot tell any of that apart, so this watches the GDK events of each
//! webview, where the source device and tool are known, and sends the page the
//! stylus state whenever it changes (`StylusState`). The pressure is in it too:
//! WebKitGTK reports a constant 0.5 for it.
//!
//! The GDK event comes before the DOM event it causes, and the page gets this
//! event through the same channel as the DOM events, so the state is in place
//! by the time the matching `pointerdown` or `pointermove` arrives.
//!
//! It also turns off GTK's motion compression for the webview, which keeps only
//! the newest of the queued motion events: a busy app would lose pen points and
//! strokes would turn angular.

use tauri::WebviewWindow;

#[cfg(target_os = "linux")]
pub(crate) fn watch(window: &WebviewWindow) {
    use std::cell::Cell;

    use gtk::{
        gdk::{AxisUse, DeviceToolType, EventType, InputSource},
        glib::Propagation,
        prelude::*,
    };
    use tauri_specta::Event;

    use crate::events::StylusState;

    let target = window.clone();
    let result = window.with_webview(move |webview| {
        let last = Cell::new(StylusState::default());
        let state = Cell::new(StylusState::default());
        let view = webview.inner();
        // The flag belongs to the GDK window, which only a realized widget has.
        let keep_every_motion = |view: &gtk::Widget| {
            if let Some(window) = view.window() {
                window.set_event_compression(false);
            }
        };
        keep_every_motion(view.upcast_ref());
        view.connect_realize(move |view| keep_every_motion(view.upcast_ref()));

        view.connect_event(move |_, event| {
            let kind = event.event_type();
            if !matches!(
                kind,
                EventType::MotionNotify | EventType::ButtonPress | EventType::ButtonRelease
            ) {
                return Propagation::Proceed;
            }

            let source = event.source_device().map(|d| d.source());
            let eraser = source == Some(InputSource::Eraser)
                || event.device_tool().is_some_and(|t| t.tool_type() == DeviceToolType::Eraser);
            let stylus = eraser || source == Some(InputSource::Pen);

            let mut now = state.get();
            if !stylus {
                now = StylusState::default();
            } else {
                now.active = true;
                now.eraser = eraser;
                if let Some(pressure) = event.axis(AxisUse::Pressure) {
                    now.pressure = (pressure * 100.0).round() / 100.0;
                }
                // Button 1 is the tip touching; 2 and 3 are the barrel button.
                let down = match kind {
                    EventType::ButtonPress => Some(true),
                    EventType::ButtonRelease => Some(false),
                    _ => None,
                };
                if let (Some(down), Some(button)) = (down, event.button()) {
                    match button {
                        1 => now.tip = down,
                        2 | 3 => now.barrel = down,
                        _ => {}
                    }
                }
            }
            state.set(now);

            if now != last.get() {
                last.set(now);
                let _ = now.emit_to(&target, target.label());
            }
            Propagation::Proceed
        });
    });
    if let Err(e) = result {
        eprintln!("could not reach the webview for stylus input: {e}");
    }
}

#[cfg(not(target_os = "linux"))]
pub(crate) fn watch(_window: &WebviewWindow) {}
