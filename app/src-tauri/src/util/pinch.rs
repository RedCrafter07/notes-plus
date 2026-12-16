//! Touchpad pinch on Windows.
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

#[cfg(not(windows))]
pub(crate) fn enable(_window: &WebviewWindow) {}
