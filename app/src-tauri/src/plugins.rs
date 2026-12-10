//! Plugins: `<data>/plugins/<id>/manifest.json` plus a single-file ES module.
//!
//! An enabled plugin runs in the editor's webview with the app's full
//! access, so enabling one is the user's decision alone:
//!
//! - Nothing is ever enabled by default.
//! - Only `enable_plugin` enables, and only after the user says yes in the
//!   `plugin-consent` window. Rust opens that window, plugins never load in
//!   it, and an answer counts only when it comes from a window with that
//!   label, which webview code cannot fake. An editor window cannot reach
//!   into it either: the webview may not create, script or navigate windows.
//!   A plugin can call `enable_plugin`, but the user still has to say yes
//!   in a window it cannot touch.
//! - Consent is stored by Rust in `<data>/plugin-consent.json`, which no
//!   frontend API can write (the webview has no fs or store permission).
//! - Consent names the plugin's id **and** a hash of its manifest and main
//!   file: changed code is a different plugin and is off until confirmed.
//! - `--safe-mode` loads none.
//!
//! Files are served read-only from `rnplugin://localhost/<id>/<path>`, and
//! only for enabled plugins.

use std::{
    collections::BTreeMap,
    fs, io,
    io::Read,
    path::{Component, Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use specta::Type;
use tauri::{
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    http::{Request, Response, StatusCode, header},
};
use tauri_plugin_dialog::DialogExt;
use tauri_specta::Event;
use zip::ZipArchive;

use crate::util::paths;

pub const SCHEME: &str = "rnplugin";
/// File extension for installable plugin zip archives (RedNotes Plus Plugin).
pub const PLUGIN_EXT: &str = "rnpp";
/// The plugin API this build offers; a manifest asking for another is refused.
pub const API_VERSION: u32 = 1;
const CONSENT_FILE: &str = "plugin-consent.json";
/// Label (and route) of the window that asks; see the module docs.
pub const CONSENT_WINDOW: &str = "plugin-consent";

/// Held for every read-modify-write of the consent file. Two commands at once
/// (an enable and an uninstall, say) would otherwise each write back their own
/// copy and drop the other's change. Never held while waiting for the user.
static CONSENT_LOCK: Mutex<()> = Mutex::new(());

fn consent_lock() -> std::sync::MutexGuard<'static, ()> {
    CONSENT_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// What one `.rnpp` package may hold. A package past a limit is refused whole,
/// before or during extraction, and nothing is left in the plugins folder.
#[derive(Debug, Clone, Copy)]
struct Limits {
    /// Files and folders in the archive.
    entries: usize,
    /// Bytes of all files once unpacked.
    unpacked: u64,
    /// Bytes of `manifest.json`.
    manifest: u64,
}

impl Limits {
    const PACKAGE: Limits = Limits {
        entries: 2_000,
        unpacked: 64 * 1024 * 1024,
        manifest: 64 * 1024,
    };
}

/// The question the consent window is showing, and where its answer goes.
struct Pending {
    info: PluginInfo,
    answer: mpsc::Sender<bool>,
}

static PENDING: Mutex<Option<Pending>> = Mutex::new(None);

fn pending() -> std::sync::MutexGuard<'static, Option<Pending>> {
    PENDING.lock().unwrap_or_else(|e| e.into_inner())
}

/// Sends `yes` to the waiting `enable_plugin`, once; later calls do nothing.
fn answer(yes: bool) {
    if let Some(p) = pending().take() {
        let _ = p.answer.send(yes);
    }
}

static SAFE_MODE: AtomicBool = AtomicBool::new(false);

/// Reads `--safe-mode` from the command line; call once at startup.
pub fn init_safe_mode() {
    SAFE_MODE.store(std::env::args().any(|a| a == "--safe-mode"), Ordering::Relaxed);
}

/// File format a plugin can open, declared in `manifest.json` so Rust can add
/// open-dialog filters and route "Open with" / CLI paths before JS runs.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq, Type)]
#[serde(rename_all = "camelCase")]
pub struct FileHandler {
    pub label: String,
    pub extensions: Vec<String>,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    id: String,
    name: String,
    version: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    author: String,
    api_version: u32,
    #[serde(default = "default_main")]
    main: String,
    #[serde(default)]
    file_handlers: Vec<FileHandler>,
}

fn default_main() -> String {
    "main.js".into()
}

/// One folder in the plugins directory, as Settings → Plugins lists it.
#[derive(Serialize, Deserialize, Debug, Clone, Type)]
pub struct PluginInfo {
    /// The folder name; also the manifest's id when it could be read.
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    /// The module to import, relative to the plugin folder.
    pub main: String,
    pub enabled: bool,
    /// Why the plugin cannot run (unreadable manifest, other API version, ...).
    pub error: Option<String>,
    /// Hash of its manifest and main file (what consent is bound to); a
    /// window reloads a plugin it has loaded when this changes.
    pub fingerprint: Option<String>,
    /// File extensions declared in `manifest.json` (`fileHandlers`).
    pub file_handlers: Vec<FileHandler>,
}

/// The enabled set changed; every window loads or unloads to match.
#[derive(Serialize, Deserialize, Debug, Clone, Type, Event)]
pub struct PluginsChanged;

/// What an install did: the plugin now in place, and whether it replaced an
/// older folder of the same id (an upgrade), with that folder's version.
#[derive(Serialize, Deserialize, Debug, Clone, Type)]
pub struct InstallOutcome {
    pub info: PluginInfo,
    pub upgraded: bool,
    /// The replaced version, when the old manifest could be read.
    pub previous_version: Option<String>,
}

/// An install from a `.rnpp` the app was given (double-click, drag, "Open
/// with"), sent to one editor window (see `announce_target`). `error` is set
/// when it failed, and then the other fields are empty.
#[derive(Serialize, Deserialize, Debug, Clone, Type, Event)]
pub struct PluginInstalled {
    pub id: String,
    pub name: String,
    pub version: String,
    /// The install replaced an older folder of the same plugin.
    pub upgraded: bool,
    pub previous_version: Option<String>,
    /// Still on after the install: only when the same code was consented to before.
    pub enabled: bool,
    pub error: Option<String>,
}

/// Sizes Settings → Plugins shows beyond `PluginInfo`.
#[derive(Serialize, Deserialize, Debug, Clone, Type)]
pub struct PluginDetails {
    /// `data.json`, the plugin's saved settings; 0 when there is none.
    pub storage_bytes: u64,
    /// The plugin's folder without `data.json`: its manifest and code.
    pub files_bytes: u64,
}

const DATA_FILE: &str = "data.json";
/// Entries `plugin_details` looks at before it stops, so a huge folder
/// cannot stall the settings page.
const MAX_SIZED_ENTRIES: usize = 10_000;

fn plugins_dir(app: &AppHandle) -> Option<PathBuf> {
    paths::data_dir(app).ok().map(|d| d.join("plugins"))
}

fn consent_path(app: &AppHandle) -> Option<PathBuf> {
    paths::data_dir(app).ok().map(|d| d.join(CONSENT_FILE))
}

/// Plugin id → fingerprint of the code the user agreed to.
fn read_consent_at(path: &Path) -> BTreeMap<String, String> {
    fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn read_consent(app: &AppHandle) -> BTreeMap<String, String> {
    consent_path(app).map(|p| read_consent_at(&p)).unwrap_or_default()
}

/// Writes the consent file through a temporary file beside it, then renames it
/// over the old one: a crash leaves the old file or the new, never half of one.
fn write_consent_at(path: &Path, consent: &BTreeMap<String, String>) -> anyhow::Result<()> {
    let tmp = path.with_file_name(format!("{CONSENT_FILE}.{}.tmp", uuid::Uuid::new_v4()));
    let bytes = serde_json::to_vec_pretty(consent)?;
    if let Err(e) = fs::write(&tmp, bytes) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    // `atomic_replace` removes the temporary file itself when the rename fails.
    common::io::atomic::atomic_replace(&tmp, path)?;
    Ok(())
}

/// Changes the consent file as one step: read, `change`, write, all under
/// `CONSENT_LOCK`. `change` returns whether it changed anything; the file is
/// written only then. Returns that same answer.
fn change_consent_at(
    path: &Path,
    change: impl FnOnce(&mut BTreeMap<String, String>) -> bool,
) -> anyhow::Result<bool> {
    let _guard = consent_lock();
    let mut consent = read_consent_at(path);
    if !change(&mut consent) {
        return Ok(false);
    }
    write_consent_at(path, &consent)?;
    Ok(true)
}

fn change_consent(
    app: &AppHandle,
    change: impl FnOnce(&mut BTreeMap<String, String>) -> bool,
) -> anyhow::Result<bool> {
    let path = consent_path(app).ok_or_else(|| anyhow::anyhow!("no data folder"))?;
    change_consent_at(&path, change)
}

/// Writes `consent` for the caller, who must already hold `consent_lock`.
fn write_consent(app: &AppHandle, consent: &BTreeMap<String, String>) -> anyhow::Result<()> {
    let path = consent_path(app).ok_or_else(|| anyhow::anyhow!("no data folder"))?;
    write_consent_at(&path, consent)
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// `rel` inside `root`, refusing absolute paths and `..`.
fn inside(root: &Path, rel: &str) -> Option<PathBuf> {
    let rel = Path::new(rel);
    rel.components()
        .all(|c| matches!(c, Component::Normal(_)))
        .then(|| root.join(rel))
}

/// Whether `meta` is a link that must never be followed: a symlink, or on
/// Windows a junction (a mount point), which std may report as a plain folder.
#[cfg(windows)]
fn is_link(meta: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const REPARSE_POINT: u32 = 0x400;
    meta.file_type().is_symlink() || meta.file_attributes() & REPARSE_POINT != 0
}

#[cfg(not(windows))]
fn is_link(meta: &fs::Metadata) -> bool {
    meta.file_type().is_symlink()
}

/// Hash of the manifest and the main module, the code consent applies to.
fn fingerprint(dir: &Path, main: &str) -> Option<String> {
    let mut hash = Sha256::new();
    hash.update(fs::read(dir.join("manifest.json")).ok()?);
    hash.update([0]);
    hash.update(fs::read(inside(dir, main)?).ok()?);
    Some(format!("{:x}", hash.finalize()))
}

/// A plugin folder read from disk, with its fingerprint when it is runnable.
struct Found {
    info: PluginInfo,
    fingerprint: Option<String>,
}

fn read_plugin(dir: &Path, consent: &BTreeMap<String, String>) -> Found {
    let id = dir.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let mut info = PluginInfo {
        id: id.clone(),
        name: id.clone(),
        version: String::new(),
        description: String::new(),
        author: String::new(),
        main: default_main(),
        enabled: false,
        error: None,
        fingerprint: None,
        file_handlers: Vec::new(),
    };
    let manifest = fs::read(dir.join("manifest.json"))
        .map_err(|e| format!("manifest.json could not be read: {e}"))
        .and_then(|b| {
            serde_json::from_slice::<Manifest>(&b).map_err(|e| format!("manifest.json is not valid: {e}"))
        });
    let m = match manifest {
        Ok(m) => m,
        Err(e) => {
            info.error = Some(e);
            return Found { info, fingerprint: None };
        }
    };
    info.name = m.name;
    info.version = m.version;
    info.description = m.description;
    info.author = m.author;
    info.main = m.main;
    info.file_handlers = m
        .file_handlers
        .into_iter()
        .map(|h| FileHandler {
            label: h.label,
            extensions: h
                .extensions
                .into_iter()
                .map(|e| e.trim_start_matches('.').to_ascii_lowercase())
                .filter(|e| !e.is_empty())
                .collect(),
        })
        .filter(|h| !h.extensions.is_empty())
        .collect();
    info.error = if !valid_id(&id) {
        Some("The folder name must be lowercase letters, digits and dashes.".into())
    } else if m.id != id {
        Some(format!("The manifest's id \"{}\" does not match its folder \"{id}\".", m.id))
    } else if m.api_version != API_VERSION {
        Some(format!(
            "Made for plugin API {}, but this version of RedNotes Plus offers {API_VERSION}.",
            m.api_version
        ))
    } else if inside(dir, &info.main).is_none_or(|p| !p.is_file()) {
        Some(format!("Its main file \"{}\" is missing.", info.main))
    } else {
        None
    };
    let fingerprint = info.error.is_none().then(|| fingerprint(dir, &info.main)).flatten();
    info.enabled = fingerprint.is_some() && consent.get(&id) == fingerprint.as_ref();
    info.fingerprint.clone_from(&fingerprint);
    Found { info, fingerprint }
}

fn scan(app: &AppHandle) -> Vec<Found> {
    let Some(root) = plugins_dir(app) else { return Vec::new() };
    let _ = fs::create_dir_all(&root);
    let consent = read_consent(app);
    let mut found: Vec<Found> = fs::read_dir(&root)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_dir())
        // Install staging and backup folders start with a dot.
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .map(|e| read_plugin(&e.path(), &consent))
        .collect();
    found.sort_by_key(|f| f.info.name.to_lowercase());
    found
}

fn is_enabled(app: &AppHandle, id: &str) -> bool {
    let Some(dir) = plugins_dir(app).map(|r| r.join(id)) else { return false };
    valid_id(id) && read_plugin(&dir, &read_consent(app)).info.enabled
}

/// Every plugin folder, enabled or not.
#[tauri::command]
#[specta::specta]
pub async fn list_plugins(app: AppHandle) -> Vec<PluginInfo> {
    tauri::async_runtime::spawn_blocking(move || scan(&app).into_iter().map(|f| f.info).collect())
        .await
        .unwrap_or_default()
}

/// The plugins this window should load: none in safe mode.
#[tauri::command]
#[specta::specta]
pub async fn enabled_plugins(app: AppHandle) -> Vec<PluginInfo> {
    if safe_mode() {
        return Vec::new();
    }
    list_plugins(app).await.into_iter().filter(|p| p.enabled).collect()
}

#[tauri::command]
#[specta::specta]
pub fn safe_mode() -> bool {
    SAFE_MODE.load(Ordering::Relaxed)
}

/// The plugins folder, created if missing, for "Open plugins folder".
#[tauri::command]
#[specta::specta]
pub fn plugins_folder(app: AppHandle) -> Option<String> {
    let dir = plugins_dir(&app)?;
    fs::create_dir_all(&dir).ok()?;
    Some(dir.to_string_lossy().into_owned())
}

/// Asks the user in the consent window, then enables `id`. Returns whether
/// it is enabled now.
#[tauri::command]
#[specta::specta]
pub async fn enable_plugin(app: AppHandle, id: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(found) = scan(&app).into_iter().find(|f| f.info.id == id) else { return false };
        if found.info.enabled {
            return true;
        }
        let (Some(print), None) = (found.fingerprint, &found.info.error) else { return false };

        let (tx, rx) = mpsc::channel();
        {
            let mut p = pending();
            // One question at a time; a second request only brings it forward.
            if p.is_some() {
                if let Some(w) = app.get_webview_window(CONSENT_WINDOW) {
                    let _ = w.set_focus();
                }
                return false;
            }
            *p = Some(Pending { info: found.info.clone(), answer: tx });
        }
        if let Err(e) = open_consent_window(&app) {
            eprintln!("Could not ask about plugin {id}: {e}");
            answer(false);
        }
        if !rx.recv().unwrap_or(false) {
            return false;
        }
        if let Err(e) = change_consent(&app, |consent| {
            consent.insert(id, print);
            true
        }) {
            eprintln!("Could not save plugin consent: {e}");
            return false;
        }
        let _ = PluginsChanged.emit(&app);
        true
    })
    .await
    .unwrap_or(false)
}

fn open_consent_window(app: &AppHandle) -> tauri::Result<()> {
    let builder = WebviewWindowBuilder::new(app, CONSENT_WINDOW, WebviewUrl::App(CONSENT_WINDOW.into()))
        .title("Enable plugin?")
        .inner_size(480.0, 360.0)
        .resizable(false)
        .minimizable(false)
        .maximizable(false)
        .decorations(false)
        .always_on_top(true)
        .center()
        .focused(true);
    #[cfg(desktop)]
    let builder = if let Some(dir) = paths::webview_data_dir() {
        builder.data_directory(dir)
    } else {
        builder
    };
    let window = builder.build()?;
    // Closed without an answer (Alt+F4, the app quitting): that is a no.
    window.on_window_event(|e| {
        if matches!(e, WindowEvent::Destroyed) {
            answer(false);
        }
    });
    Ok(())
}

/// What the consent window should ask; `None` for any other window.
#[tauri::command]
#[specta::specta]
pub fn plugin_consent_request(window: WebviewWindow) -> Option<PluginInfo> {
    if window.label() != CONSENT_WINDOW {
        return None;
    }
    pending().as_ref().map(|p| p.info.clone())
}

/// The consent window's answer. Ignored from any other window, so code in
/// an editor window cannot answer for the user.
#[tauri::command]
#[specta::specta]
pub fn answer_plugin_consent(window: WebviewWindow, enable: bool) {
    if window.label() != CONSENT_WINDOW {
        return;
    }
    answer(enable);
    let _ = window.close();
}

/// Whether `path` is an installable `.rnpp` plugin package.
pub fn is_plugin_archive(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case(PLUGIN_EXT))
}

/// Whether a window with this label is an editor window: `main`, or one of the
/// `win-<n>` windows spawned after it. An allowlist, so a window added later
/// (the audience and consent windows, say) gets no plugins and may not change
/// them until it is listed here.
pub fn is_editor_label(label: &str) -> bool {
    label == "main" || label.starts_with(crate::windows::EDITOR_LABEL_PREFIX)
}

/// Only editor windows may change which plugins are installed.
fn editor_only(window: &WebviewWindow) -> Result<(), String> {
    if is_editor_label(window.label()) {
        Ok(())
    } else {
        Err("Plugins can only be changed from the editor.".into())
    }
}

/// File handlers declared by enabled plugins (empty in safe mode).
pub fn enabled_file_handlers(app: &AppHandle) -> Vec<FileHandler> {
    if safe_mode() {
        return Vec::new();
    }
    scan(app)
        .into_iter()
        .filter(|f| f.info.enabled)
        .flat_map(|f| f.info.file_handlers)
        .collect()
}

/// Whether `path`'s extension matches an enabled plugin's `fileHandlers`.
pub fn matches_enabled_file_handler(app: &AppHandle, path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    let ext = ext.to_ascii_lowercase();
    enabled_file_handlers(app)
        .iter()
        .any(|h| h.extensions.iter().any(|e| e == &ext))
}

/// The version in the manifest of the plugin folder `dir`, if it can be read.
fn installed_version(dir: &Path) -> Option<String> {
    let bytes = fs::read(dir.join("manifest.json")).ok()?;
    serde_json::from_slice::<Manifest>(&bytes).ok().map(|m| m.version)
}

/// Extracts a `.rnpp` zip archive into `<root>/<manifest.id>/`.
/// Accepts either `manifest.json` at archive root or inside a single top-level
/// directory. Never enables the plugin; consent is still required.
pub(crate) fn install_plugin_archive_into(
    root: &Path,
    archive_path: &Path,
    consent: &BTreeMap<String, String>,
) -> Result<InstallOutcome, String> {
    install_with_limits(root, archive_path, consent, Limits::PACKAGE)
}

/// Reads `reader` to the end, unless it holds more than `limit` bytes: then
/// `Ok(None)`. It reads one byte past the limit to tell, so nothing past it is
/// held in memory, whatever size the entry declares.
fn read_up_to(reader: impl Read, limit: u64) -> io::Result<Option<Vec<u8>>> {
    let mut buf = Vec::new();
    reader.take(limit.saturating_add(1)).read_to_end(&mut buf)?;
    Ok((buf.len() as u64 <= limit).then_some(buf))
}

/// Refuses a package with too many entries or too much declared data, before
/// anything is extracted. Declared sizes can lie, so extraction counts the bytes
/// it reads as well.
fn check_declared(zip: &mut ZipArchive<fs::File>, limits: Limits) -> Result<(), String> {
    if zip.len() > limits.entries {
        return Err(format!("The package has more than {} files.", limits.entries));
    }
    let mut total: u64 = 0;
    for i in 0..zip.len() {
        let entry = zip.by_index_raw(i).map_err(|e| format!("Archive error: {e}"))?;
        total = total.saturating_add(entry.size());
    }
    if total > limits.unpacked {
        return Err(format!("The package unpacks to more than {} MiB.", limits.unpacked >> 20));
    }
    Ok(())
}

fn install_with_limits(
    root: &Path,
    archive_path: &Path,
    consent: &BTreeMap<String, String>,
    limits: Limits,
) -> Result<InstallOutcome, String> {
    let file = fs::File::open(archive_path)
        .map_err(|e| format!("Could not open plugin archive: {e}"))?;
    let mut zip = ZipArchive::new(file)
        .map_err(|e| format!("Not a valid .rnpp zip archive: {e}"))?;
    check_declared(&mut zip, limits)?;

    // Find manifest.json at root or one folder deep (store index so Windows
    // backslash entry names like `goodnotes\manifest.json` work too).
    let mut manifest_entry: Option<(usize, String)> = None; // (index, prefix)
    for i in 0..zip.len() {
        let entry = zip.by_index(i).map_err(|e| format!("Archive error: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let name = entry
            .name()
            .map_err(|e| format!("Archive entry name error: {e}"))?
            .replace('\\', "/");
        if name == "manifest.json" {
            manifest_entry = Some((i, String::new()));
            break;
        }
        if let Some((top, rest)) = name.split_once('/')
            && rest == "manifest.json"
            && !top.is_empty()
            && !top.contains("..")
        {
            manifest_entry = Some((i, format!("{top}/")));
        }
    }
    let (manifest_idx, prefix) = manifest_entry
        .ok_or_else(|| "Archive contains no manifest.json.".to_string())?;

    let manifest_bytes = {
        let mut entry = zip
            .by_index(manifest_idx)
            .map_err(|e| format!("Could not read manifest.json: {e}"))?;
        let too_big = || format!("manifest.json is larger than {} KiB.", limits.manifest >> 10);
        if entry.size() > limits.manifest {
            return Err(too_big());
        }
        read_up_to(&mut entry, limits.manifest)
            .map_err(|e| format!("Could not read manifest.json: {e}"))?
            .ok_or_else(too_big)?
    };
    let manifest: Manifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| format!("manifest.json is not valid: {e}"))?;

    if !valid_id(&manifest.id) {
        return Err(format!(
            "Invalid plugin id \"{}\": must use lowercase letters, digits and dashes.",
            manifest.id
        ));
    }
    if manifest.api_version != API_VERSION {
        return Err(format!(
            "Made for plugin API {}, but this version of RedNotes Plus offers {API_VERSION}.",
            manifest.api_version
        ));
    }

    fs::create_dir_all(root).map_err(|e| format!("Could not create plugins folder: {e}"))?;
    let stage = root.join(format!(".install-{}-{}", manifest.id, uuid::Uuid::new_v4()));
    fs::create_dir_all(&stage).map_err(|e| format!("Could not stage plugin: {e}"))?;

    let mut remaining = limits.unpacked;
    let extract_result = (|| -> Result<(), String> {
        for i in 0..zip.len() {
            let mut entry = zip.by_index(i).map_err(|e| format!("Archive error: {e}"))?;
            let raw_name = entry
                .name()
                .map_err(|e| format!("Archive entry name error: {e}"))?
                .replace('\\', "/");
            let rel = if prefix.is_empty() {
                raw_name.as_str()
            } else if let Some(stripped) = raw_name.strip_prefix(&prefix) {
                stripped
            } else {
                continue;
            };
            let rel = rel.trim_end_matches('/');
            if rel.is_empty() {
                continue;
            }
            let Some(dest) = inside(&stage, rel) else {
                return Err(format!("Refused unsafe path in archive: {raw_name}"));
            };
            if entry.is_dir() {
                fs::create_dir_all(&dest).map_err(|e| format!("Could not create folder: {e}"))?;
            } else {
                if let Some(parent) = dest.parent() {
                    fs::create_dir_all(parent)
                        .map_err(|e| format!("Could not create folder: {e}"))?;
                }
                // The bytes really read count against the budget: the declared sizes were checked up front, but they can lie.
                let buf = read_up_to(&mut entry, remaining)
                    .map_err(|e| format!("Could not extract {rel}: {e}"))?
                    .ok_or_else(|| {
                        format!("The package unpacks to more than {} MiB.", limits.unpacked >> 20)
                    })?;
                remaining -= buf.len() as u64;
                fs::write(&dest, buf).map_err(|e| format!("Could not write {rel}: {e}"))?;
            }
        }
        if inside(&stage, &manifest.main).is_none_or(|p| !p.is_file()) {
            return Err(format!("Archive is missing its main file \"{}\".", manifest.main));
        }
        Ok(())
    })();

    if let Err(e) = extract_result {
        let _ = fs::remove_dir_all(&stage);
        return Err(e);
    }

    let target = root.join(&manifest.id);
    // Preserve scoped plugin settings (`data.json`) across upgrades.
    let saved_data = fs::read(target.join("data.json")).ok();
    // The old version is moved aside, not deleted, until the new one is in
    // place: a failed rename (antivirus, indexer) must leave it installed.
    let backup = root.join(format!(".backup-{}-{}", manifest.id, uuid::Uuid::new_v4()));
    let had_old = target.exists();
    let previous_version = had_old.then(|| installed_version(&target)).flatten();
    if had_old {
        fs::rename(&target, &backup).map_err(|e| {
            let _ = fs::remove_dir_all(&stage);
            format!("Could not replace existing plugin: {e}")
        })?;
    }
    if let Err(e) = fs::rename(&stage, &target) {
        let _ = fs::remove_dir_all(&stage);
        if had_old {
            let _ = fs::rename(&backup, &target);
        }
        return Err(format!("Could not install plugin: {e}"));
    }
    if had_old {
        let _ = fs::remove_dir_all(&backup);
    }
    if let Some(data) = saved_data {
        let _ = fs::write(target.join("data.json"), data);
    }

    Ok(InstallOutcome {
        info: read_plugin(&target, consent).info,
        upgraded: had_old,
        previous_version,
    })
}

pub fn install_plugin_archive(app: &AppHandle, path: &Path) -> Result<InstallOutcome, String> {
    let root = plugins_dir(app).ok_or_else(|| "No plugins folder available.".to_string())?;
    let consent = read_consent(app);
    let outcome = install_plugin_archive_into(&root, path, &consent)?;
    let _ = PluginsChanged.emit(app);
    Ok(outcome)
}

/// The event for an install from a file the app was given.
pub fn install_event(result: Result<InstallOutcome, String>) -> PluginInstalled {
    match result {
        Ok(o) => PluginInstalled {
            id: o.info.id,
            name: o.info.name,
            version: o.info.version,
            upgraded: o.upgraded,
            previous_version: o.previous_version,
            enabled: o.info.enabled,
            error: None,
        },
        Err(e) => PluginInstalled {
            id: String::new(),
            name: String::new(),
            version: String::new(),
            upgraded: false,
            previous_version: None,
            enabled: false,
            error: Some(e),
        },
    }
}

/// The editor window an install is announced to: `preferred` (the focused
/// window) when it is an open editor window, else `main` when open, else the
/// first other open editor window by label. `None` when no editor window is
/// open. `open` lists the labels of the open windows.
pub fn announce_target(preferred: &str, open: &[String]) -> Option<String> {
    let is_open_editor = |label: &str| is_editor_label(label) && open.iter().any(|o| o == label);
    if is_open_editor(preferred) {
        return Some(preferred.to_string());
    }
    if is_open_editor("main") {
        return Some("main".to_string());
    }
    open.iter().filter(|l| is_editor_label(l)).min().cloned()
}

/// Tells one editor window about an install, so it toasts once. Returns false
/// when no editor window is open, so the caller must tell the user some other way.
pub fn announce_install(app: &AppHandle, event: PluginInstalled) -> bool {
    // `target_window` can name the consent window (it records any focused
    // window but the audience's), which is why `announce_target` checks again.
    let preferred = app.state::<crate::windows::WindowRegistry>().target_window(app);
    let open: Vec<String> = app.webview_windows().keys().cloned().collect();
    match announce_target(&preferred, &open) {
        Some(label) => event.emit_to(app, label.as_str()).is_ok(),
        None => false,
    }
}

/// Picks a `.rnpp` plugin archive and installs it (disabled until confirmed).
#[tauri::command]
#[specta::specta]
pub async fn install_plugin_dialog(app: AppHandle) -> Result<Option<InstallOutcome>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("RedNotes Plus Plugin", &[PLUGIN_EXT])
            .set_picker_mode(tauri_plugin_dialog::PickerMode::Document)
            .blocking_pick_file();
        let Some(file) = picked else {
            return Ok(None);
        };
        let path = file
            .as_path()
            .ok_or_else(|| "Selected plugin cannot be read as a file.".to_string())?;
        install_plugin_archive(&app, path).map(Some)
    })
    .await
    .map_err(|e| format!("Install task failed: {e}"))?
}

/// Installs a `.rnpp` plugin archive from a file path (disabled until confirmed).
#[tauri::command]
#[specta::specta]
pub async fn install_plugin_file(app: AppHandle, path: String) -> Result<InstallOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || install_plugin_archive(&app, Path::new(&path)))
        .await
        .map_err(|e| format!("Install task failed: {e}"))?
}

/// Finishes what an install or uninstall left behind when the app was closed or
/// crashed partway through, before any window lists the plugins. Staged packages
/// (`.install-*`) and trashed folders (`.trash-*`) are deleted. A
/// `.backup-<id>-*` is the old version of an upgrade that was moved aside: when
/// the plugin folder is missing, the install failed after the move, so the
/// backup is renamed back; otherwise the new version is in place and the backup
/// is stale. Names this app does not write are left alone.
pub fn sweep_leftovers(app: &AppHandle) {
    if let Some(root) = plugins_dir(app) {
        sweep_in(&root);
    }
}

fn sweep_in(root: &Path) {
    let Ok(entries) = fs::read_dir(root) else { return };
    let mut backups = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let path = entry.path();
        if name.starts_with(".install-") || name.starts_with(".trash-") {
            // Removed as a link when it is one: `remove_dir_all` does not follow links.
            let _ = fs::remove_dir_all(&path).or_else(|_| fs::remove_file(&path));
        } else if let Some(id) = backup_id(&name) {
            // A link or a file with this name is not an old version, so it is not moved.
            if entry.metadata().is_ok_and(|m| m.is_dir() && !is_link(&m)) {
                backups.push((id, path));
            }
        }
    }
    // Sorted, so when several backups share an id the first is restored and the rest are stale.
    backups.sort();
    for (id, path) in backups {
        let target = root.join(&id);
        if fs::symlink_metadata(&target).is_err() {
            if let Err(e) = fs::rename(&path, &target) {
                eprintln!("Could not restore plugin {id}: {e}");
            }
        } else {
            let _ = fs::remove_dir_all(&path);
        }
    }
}

/// The plugin id in a `.backup-<id>-<uuid>` folder name, if this app wrote it.
fn backup_id(name: &str) -> Option<String> {
    let rest = name.strip_prefix(".backup-")?;
    // The id, then `-` and the 36 characters of a uuid at the end.
    let split = rest.len().checked_sub(37)?;
    let id = rest.get(..split)?;
    let uuid = rest.get(split..)?.strip_prefix('-')?;
    (valid_id(id) && uuid::Uuid::parse_str(uuid).is_ok()).then(|| id.to_string())
}

fn plugin_data_path(root: &Path, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("Invalid plugin id.".into());
    }
    let dir = root.join(id);
    if !dir.is_dir() {
        return Err("Plugin is not installed.".into());
    }
    Ok(dir.join("data.json"))
}

/// Reads scoped JSON settings from `<data>/plugins/<id>/data.json`.
#[tauri::command]
#[specta::specta]
pub async fn get_plugin_data(app: AppHandle, id: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = plugins_dir(&app)?;
        let path = plugin_data_path(&root, &id).ok()?;
        fs::read_to_string(path).ok()
    })
    .await
    .ok()
    .flatten()
}

/// Writes scoped JSON settings to `<data>/plugins/<id>/data.json`.
#[tauri::command]
#[specta::specta]
pub async fn set_plugin_data(app: AppHandle, id: String, json: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _: serde_json::Value =
            serde_json::from_str(&json).map_err(|e| format!("Invalid JSON: {e}"))?;
        let root = plugins_dir(&app).ok_or_else(|| "No plugins folder available.".to_string())?;
        let path = plugin_data_path(&root, &id)?;
        fs::write(path, json).map_err(|e| format!("Could not save plugin settings: {e}"))
    })
    .await
    .map_err(|e| format!("Save task failed: {e}"))?
}

/// Turns `id` off. Needs no confirmation: it only takes access away.
#[tauri::command]
#[specta::specta]
pub async fn disable_plugin(app: AppHandle, id: String) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        match change_consent(&app, |consent| consent.remove(&id).is_some()) {
            Ok(true) => {
                let _ = PluginsChanged.emit(&app);
            }
            Ok(false) => {}
            Err(e) => eprintln!("Could not save plugin consent: {e}"),
        }
    })
    .await;
}

/// The folder of installed plugin `id` directly under `root`. An id that is
/// not a plugin id (so no path, and no dot-prefixed staging or trash folder)
/// and a folder that is a link (a symlink or a junction, which could point
/// anywhere) are both refused.
fn plugin_dir(root: &Path, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("Invalid plugin id.".into());
    }
    let dir = root.join(id);
    // `symlink_metadata` does not follow a link, so a link is never a folder here.
    let meta = fs::symlink_metadata(&dir).map_err(|_| "Plugin is not installed.".to_string())?;
    if is_link(&meta) || !meta.is_dir() {
        return Err("Plugin is not installed.".into());
    }
    Ok(dir)
}

/// Removes plugin `id`. Its consent goes first, so it is off whatever happens
/// next: `save_consent` writes the consent, and if that fails the folder is
/// left alone. The folder is then moved aside with `move_aside` to a trash name
/// (chosen here, after the id check: a dot-prefixed sibling that no listing or
/// install sees) and deleted. If the move fails the whole plugin is still
/// there, only off. Returns whether it had consent.
fn uninstall_in(
    root: &Path,
    id: &str,
    consent: &mut BTreeMap<String, String>,
    save_consent: impl FnOnce(&BTreeMap<String, String>) -> Result<(), String>,
    move_aside: impl FnOnce(&Path, &Path) -> io::Result<()>,
) -> Result<bool, String> {
    let dir = plugin_dir(root, id)?;
    let trash = root.join(format!(".trash-{id}-{}", uuid::Uuid::new_v4()));
    let had_consent = consent.remove(id).is_some();
    if had_consent {
        save_consent(consent)?;
    }
    move_aside(&dir, &trash).map_err(|e| format!("Could not remove plugin: {e}"))?;
    if let Err(e) = fs::remove_dir_all(&trash) {
        // The plugin is no longer listed; what is left is in a dot-prefixed folder.
        eprintln!("Could not finish removing plugin {id}: {e}");
    }
    Ok(had_consent)
}

/// Turns plugin `id` off and deletes its folder, `data.json` included. Works in
/// safe mode too: it is how a bad plugin is removed. Only editor windows may call it.
#[tauri::command]
#[specta::specta]
pub async fn uninstall_plugin(app: AppHandle, window: WebviewWindow, id: String) -> Result<(), String> {
    editor_only(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let root = plugins_dir(&app).ok_or_else(|| "No plugins folder available.".to_string())?;
        // Held from the read to the write, so no other consent change slips in between.
        let _guard = consent_lock();
        let mut consent = read_consent(&app);
        let removed = uninstall_in(
            &root,
            &id,
            &mut consent,
            |saved| write_consent(&app, saved).map_err(|e| format!("Could not save plugin consent: {e}")),
            |from, to| fs::rename(from, to),
        );
        // Every window reloads its list, whether or not the plugin had consent.
        if removed.is_ok() {
            let _ = PluginsChanged.emit(&app);
        }
        removed.map(|_| ())
    })
    .await
    .map_err(|e| format!("Uninstall task failed: {e}"))?
}

/// Total size of the files under `dir`, leaving out a top-level file named
/// `skip_top`. The walk never follows a link and stops after `max_entries`
/// entries, so the total can be short for a huge folder.
fn folder_bytes(dir: &Path, skip_top: &str, max_entries: usize) -> u64 {
    let mut total = 0;
    let mut seen = 0;
    let mut stack = vec![(dir.to_path_buf(), true)];
    while let Some((folder, top)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&folder) else { continue };
        for entry in entries.flatten() {
            seen += 1;
            if seen > max_entries {
                return total;
            }
            if top && entry.file_name().to_str() == Some(skip_top) {
                continue;
            }
            // `metadata` does not follow links, so a link is neither walked nor counted.
            let Ok(meta) = entry.metadata() else { continue };
            if is_link(&meta) {
                continue;
            }
            if meta.is_dir() {
                stack.push((entry.path(), false));
            } else if meta.is_file() {
                total += meta.len();
            }
        }
    }
    total
}

fn details_in(root: &Path, id: &str) -> Result<PluginDetails, String> {
    let dir = plugin_dir(root, id)?;
    let storage_bytes = fs::symlink_metadata(dir.join(DATA_FILE))
        .ok()
        .filter(|m| m.is_file())
        .map_or(0, |m| m.len());
    Ok(PluginDetails {
        storage_bytes,
        files_bytes: folder_bytes(&dir, DATA_FILE, MAX_SIZED_ENTRIES),
    })
}

/// Sizes for Settings → Plugins; `None` when `id` is not an installed plugin.
/// Works in safe mode and for plugins that are off.
#[tauri::command]
#[specta::specta]
pub async fn plugin_details(app: AppHandle, id: String) -> Option<PluginDetails> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = plugins_dir(&app)?;
        details_in(&root, &id).ok()
    })
    .await
    .ok()
    .flatten()
}

/// Deletes only plugin `id`'s saved settings (`data.json`), never its code.
/// A missing `data.json` is not an error.
fn clear_data_in(root: &Path, id: &str) -> Result<(), String> {
    let dir = plugin_dir(root, id)?;
    match fs::remove_file(dir.join(DATA_FILE)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not clear plugin data: {e}")),
    }
}

/// Deletes a plugin's saved settings, keeping its code. Works for plugins that
/// are off and in safe mode. Only editor windows may call it.
#[tauri::command]
#[specta::specta]
pub async fn clear_plugin_data(app: AppHandle, window: WebviewWindow, id: String) -> Result<(), String> {
    editor_only(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let root = plugins_dir(&app).ok_or_else(|| "No plugins folder available.".to_string())?;
        clear_data_in(&root, &id)
    })
    .await
    .map_err(|e| format!("Clear task failed: {e}"))?
}

/// Answers `rnplugin://localhost/<id>/<path>` from an enabled plugin's folder.
pub fn respond(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = request.uri().path().trim_start_matches('/');
    let file = path
        .split_once('/')
        .filter(|(id, _)| !safe_mode() && is_enabled(app, id))
        .and_then(|(id, rel)| inside(&plugins_dir(app)?.join(id), rel))
        .and_then(|p| Some((fs::read(&p).ok()?, p)));
    let Some((bytes, p)) = file else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Vec::new())
            .unwrap_or_default();
    };
    let mime = match p.extension().and_then(|e| e.to_str()) {
        Some("js" | "mjs") => "text/javascript",
        Some("css") => "text/css",
        Some("json") => "application/json",
        Some("wasm") => "application/wasm",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        _ => "application/octet-stream",
    };
    Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        // Reloading after an edit must not get the old module.
        .header(header::CACHE_CONTROL, "no-store")
        .body(bytes)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("rn-plugin-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_plugin(root: &Path, id: &str, manifest_id: &str, api: u32) -> PathBuf {
        let dir = root.join(id);
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("manifest.json"),
            format!(r#"{{"id":"{manifest_id}","name":"Test","version":"1.0.0","apiVersion":{api}}}"#),
        )
        .unwrap();
        fs::write(dir.join("main.js"), "export default () => {}").unwrap();
        dir
    }

    #[test]
    fn rejects_paths_leaving_the_folder() {
        let root = Path::new("/plugins/a");
        assert!(inside(root, "main.js").is_some());
        assert!(inside(root, "lib/x.js").is_some());
        assert!(inside(root, "../b/main.js").is_none());
        assert!(inside(root, "/etc/passwd").is_none());
    }

    #[test]
    fn plugins_are_off_without_consent() {
        let root = temp();
        let dir = write_plugin(&root, "hello", "hello", API_VERSION);
        let found = read_plugin(&dir, &BTreeMap::new());
        assert!(found.info.error.is_none());
        assert!(!found.info.enabled);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn consent_is_bound_to_the_code() {
        let root = temp();
        let dir = write_plugin(&root, "hello", "hello", API_VERSION);
        let print = read_plugin(&dir, &BTreeMap::new()).fingerprint.unwrap();
        let consent = BTreeMap::from([("hello".to_string(), print)]);
        assert!(read_plugin(&dir, &consent).info.enabled);

        fs::write(dir.join("main.js"), "export default () => { /* changed */ }").unwrap();
        assert!(!read_plugin(&dir, &consent).info.enabled);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn refuses_mismatched_ids_and_api_versions() {
        let root = temp();
        let wrong_id = write_plugin(&root, "a", "b", API_VERSION);
        assert!(read_plugin(&wrong_id, &BTreeMap::new()).info.error.is_some());
        let wrong_api = write_plugin(&root, "c", "c", API_VERSION + 1);
        assert!(read_plugin(&wrong_api, &BTreeMap::new()).info.error.is_some());
        let bad_name = write_plugin(&root, "Bad Name", "Bad Name", API_VERSION);
        assert!(read_plugin(&bad_name, &BTreeMap::new()).info.error.is_some());
        fs::remove_dir_all(root).unwrap();
    }

    fn make_rnpp(dir: &Path, entries: &[(&str, &str)]) -> PathBuf {
        let path = dir.join("test.rnpp");
        let f = fs::File::create(&path).unwrap();
        let mut w = zip::ZipWriter::new(f);
        let opts = zip::write::SimpleFileOptions::default();
        for (name, body) in entries {
            w.start_file(*name, opts).unwrap();
            std::io::Write::write_all(&mut w, body.as_bytes()).unwrap();
        }
        w.finish().unwrap();
        path
    }

    #[test]
    fn installs_rnpp_archive_and_preserves_data_json() {
        let root = temp();
        let plugins = root.join("plugins");
        let manifest = r#"{"id":"demo","name":"Demo","version":"1.0.0","apiVersion":1,"fileHandlers":[{"label":"Demo","extensions":[".demo"]}]}"#;
        let rnpp = make_rnpp(&root, &[("demo/manifest.json", manifest), ("demo/main.js", "export default () => {}")]);

        let info = install_plugin_archive_into(&plugins, &rnpp, &BTreeMap::new()).unwrap().info;
        assert_eq!(info.id, "demo");
        assert!(!info.enabled, "newly installed plugin must stay off until confirmed");
        assert_eq!(info.file_handlers.len(), 1);
        assert_eq!(info.file_handlers[0].extensions, vec!["demo"]);

        // Scoped data.json survives an upgrade install.
        let data_path = plugin_data_path(&plugins, "demo").unwrap();
        fs::write(&data_path, r#"{"k":1}"#).unwrap();
        let info2 = install_plugin_archive_into(&plugins, &rnpp, &BTreeMap::new()).unwrap().info;
        assert_eq!(info2.id, "demo");
        assert_eq!(fs::read_to_string(&data_path).unwrap(), r#"{"k":1}"#);
        // The old version's backup and the staging folder are gone.
        let left: Vec<_> = fs::read_dir(&plugins).unwrap().flatten().map(|e| e.file_name()).collect();
        assert_eq!(left, vec![std::ffi::OsString::from("demo")]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn installs_windows_backslash_rnpp_archive() {
        let root = temp();
        let plugins = root.join("plugins");
        let manifest = r#"{"id":"winplug","name":"WinPlug","version":"1.0.0","apiVersion":1}"#;
        let rnpp = make_rnpp(
            &root,
            &[("winplug\\manifest.json", manifest), ("winplug\\main.js", "export default () => {}")],
        );
        let info = install_plugin_archive_into(&plugins, &rnpp, &BTreeMap::new()).unwrap().info;
        assert_eq!(info.id, "winplug");
        assert!(plugins.join("winplug").join("main.js").is_file());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_zip_slip_in_rnpp_archive() {
        let root = temp();
        let plugins = root.join("plugins");
        let manifest = r#"{"id":"evil","name":"Evil","version":"1.0.0","apiVersion":1}"#;
        let rnpp = make_rnpp(
            &root,
            &[("manifest.json", manifest), ("main.js", "export default () => {}"), ("../escape.txt", "nope")],
        );
        let err = install_plugin_archive_into(&plugins, &rnpp, &BTreeMap::new()).unwrap_err();
        assert!(err.contains("unsafe path"));
        assert!(!root.join("escape.txt").exists());
        fs::remove_dir_all(root).unwrap();
    }

    fn rnpp_version(dir: &Path, version: &str, main: &str) -> PathBuf {
        let manifest = format!(r#"{{"id":"demo","name":"Demo","version":"{version}","apiVersion":1}}"#);
        make_rnpp(dir, &[("demo/manifest.json", manifest.as_str()), ("demo/main.js", main)])
    }

    #[test]
    fn install_reports_a_new_install_and_an_upgrade() {
        let root = temp();
        let plugins = root.join("plugins");
        let v1 = rnpp_version(&root, "1.0.0", "export default () => {}");
        let first = install_plugin_archive_into(&plugins, &v1, &BTreeMap::new()).unwrap();
        assert!(!first.upgraded);
        assert_eq!(first.previous_version, None);

        let v2 = rnpp_version(&root, "2.0.0", "export default () => {}");
        let second = install_plugin_archive_into(&plugins, &v2, &BTreeMap::new()).unwrap();
        assert!(second.upgraded);
        assert_eq!(second.previous_version.as_deref(), Some("1.0.0"));
        assert_eq!(second.info.version, "2.0.0");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn upgrade_over_an_unreadable_manifest_has_no_previous_version() {
        let root = temp();
        let plugins = root.join("plugins");
        let dir = plugins.join("demo");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("manifest.json"), "not json").unwrap();
        let rnpp = rnpp_version(&root, "1.0.0", "export default () => {}");
        let outcome = install_plugin_archive_into(&plugins, &rnpp, &BTreeMap::new()).unwrap();
        assert!(outcome.upgraded);
        assert_eq!(outcome.previous_version, None);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn upgrade_of_consented_code_is_off_again_once_the_code_changes() {
        let root = temp();
        let plugins = root.join("plugins");
        let v1 = rnpp_version(&root, "1.0.0", "export default () => {}");
        let first = install_plugin_archive_into(&plugins, &v1, &BTreeMap::new()).unwrap().info;
        let consent = BTreeMap::from([("demo".to_string(), first.fingerprint.clone().unwrap())]);

        // The same code again is still the code the user agreed to.
        let same = install_plugin_archive_into(&plugins, &v1, &consent).unwrap().info;
        assert!(same.enabled);

        let v2 = rnpp_version(&root, "1.1.0", "export default () => { /* changed */ }");
        let changed = install_plugin_archive_into(&plugins, &v2, &consent).unwrap().info;
        assert!(!changed.enabled, "changed code must be off until confirmed again");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn install_event_names_the_plugin_or_the_error() {
        let root = temp();
        let rnpp = rnpp_version(&root, "1.0.0", "export default () => {}");
        let plugins = root.join("p");
        let ok = install_event(install_plugin_archive_into(&plugins, &rnpp, &BTreeMap::new()));
        assert_eq!((ok.id.as_str(), ok.name.as_str(), ok.version.as_str()), ("demo", "Demo", "1.0.0"));
        assert_eq!((ok.previous_version, ok.enabled, ok.error), (None, false, None));
        assert!(!ok.upgraded, "a first install is not an upgrade");

        // The same package again replaces the folder: an upgrade, and the event says so.
        let again = install_event(install_plugin_archive_into(&plugins, &rnpp, &BTreeMap::new()));
        assert!(again.upgraded);

        let failed = install_event(Err("Archive contains no manifest.json.".into()));
        assert!(failed.id.is_empty() && !failed.enabled && !failed.upgraded);
        assert_eq!(failed.error.as_deref(), Some("Archive contains no manifest.json."));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn only_the_main_and_numbered_windows_are_editors() {
        assert!(is_editor_label("main"));
        assert!(is_editor_label("win-2"));
        assert!(!is_editor_label(crate::commands::AUDIENCE));
        assert!(!is_editor_label(CONSENT_WINDOW));
        // A label this list does not name is not an editor, whatever window it is.
        assert!(!is_editor_label("settings"));
        assert!(!is_editor_label("win"));
        assert!(!is_editor_label("mainx"));
    }

    fn labels(names: &[&str]) -> Vec<String> {
        names.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn an_install_is_announced_to_one_editor_window() {
        // The focused editor window hears it.
        assert_eq!(announce_target("win-3", &labels(&["main", "win-3"])).as_deref(), Some("win-3"));
        // The consent window was focused last, so it is skipped for `main`.
        let consent_focused = labels(&["main", CONSENT_WINDOW, "win-2"]);
        assert_eq!(announce_target(CONSENT_WINDOW, &consent_focused).as_deref(), Some("main"));
        // The focused window has closed: `main`, else the first other editor window.
        assert_eq!(announce_target("win-9", &labels(&["win-3", "win-2"])).as_deref(), Some("win-2"));
        // Only the audience and consent windows are open: no editor window to tell.
        assert_eq!(announce_target("audience", &labels(&["audience", CONSENT_WINDOW])), None);
    }

    #[test]
    fn uninstall_removes_the_folder_and_its_consent_only() {
        let base = temp();
        let plugins = base.join("plugins");
        let hello = write_plugin(&plugins, "hello", "hello", API_VERSION);
        write_plugin(&plugins, "other", "other", API_VERSION);
        fs::create_dir_all(plugins.join(".install-hello-x")).unwrap();
        fs::create_dir_all(plugins.join(".backup-hello-x")).unwrap();
        let print = read_plugin(&hello, &BTreeMap::new()).fingerprint.unwrap();
        let mut consent =
            BTreeMap::from([("hello".to_string(), print), ("other".to_string(), "abc".to_string())]);
        let mut saved = None;
        let had_consent = uninstall_in(
            &plugins,
            "hello",
            &mut consent,
            |c| {
                saved = Some(c.clone());
                Ok(())
            },
            |from, to| fs::rename(from, to),
        )
        .unwrap();
        assert!(had_consent);
        assert!(!hello.exists());
        let saved = saved.unwrap();
        assert!(!saved.contains_key("hello") && saved.contains_key("other"));

        // The trash folder was made and deleted inside the call: only the test's own leftovers remain.
        let mut left: Vec<String> = fs::read_dir(&plugins)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, vec![".backup-hello-x", ".install-hello-x", "other"]);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn uninstall_refuses_anything_but_a_plugin_folder() {
        let base = temp();
        let plugins = base.join("plugins");
        fs::create_dir_all(&plugins).unwrap();
        // A folder beside the plugins folder, which a path like `../keep` would reach.
        fs::create_dir_all(base.join("keep")).unwrap();
        fs::create_dir_all(plugins.join(".backup-x-1")).unwrap();
        write_plugin(&plugins, "hello", "hello", API_VERSION);
        let mut consent = BTreeMap::from([("hello".to_string(), "p".to_string())]);
        for id in ["../keep", "/keep", "..", ".", "", ".backup-x-1", "Hello", "nope", "a/b"] {
            let result = uninstall_in(
                &plugins,
                id,
                &mut consent,
                |_| panic!("consent must not be touched for {id:?}"),
                |_, _| panic!("nothing must be moved for {id:?}"),
            );
            assert!(result.is_err(), "{id:?} must be refused");
        }
        assert!(base.join("keep").is_dir());
        assert!(plugins.join(".backup-x-1").is_dir());
        assert!(plugins.join("hello").is_dir());
        assert!(consent.contains_key("hello"));
        fs::remove_dir_all(base).unwrap();
    }

    /// A link to a folder, for the link tests. `None` when this machine
    /// will not create one (Windows without developer mode or admin rights).
    fn make_dir_link(target: &Path, link: &Path) -> Option<()> {
        #[cfg(unix)]
        let made = std::os::unix::fs::symlink(target, link);
        #[cfg(windows)]
        let made = std::os::windows::fs::symlink_dir(target, link);
        made.ok()
    }

    #[test]
    fn uninstall_refuses_a_link_standing_in_for_a_plugin() {
        let base = temp();
        let plugins = base.join("plugins");
        fs::create_dir_all(&plugins).unwrap();
        let elsewhere = write_plugin(&base, "elsewhere", "elsewhere", API_VERSION);
        if make_dir_link(&elsewhere, &plugins.join("linked")).is_none() {
            eprintln!("skipped: this machine cannot create a folder link");
            fs::remove_dir_all(base).unwrap();
            return;
        }
        let result = uninstall_in(
            &plugins,
            "linked",
            &mut BTreeMap::new(),
            |_| panic!("a link is not a plugin, so consent must not be touched"),
            |_, _| panic!("a link is not a plugin, so nothing may be moved"),
        );
        assert!(result.is_err());
        assert!(elsewhere.join("main.js").is_file(), "the link's target must survive");
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn uninstall_leaves_the_plugin_alone_when_consent_cannot_be_saved() {
        let base = temp();
        let plugins = base.join("plugins");
        let hello = write_plugin(&plugins, "hello", "hello", API_VERSION);
        let mut consent = BTreeMap::from([("hello".to_string(), "p".to_string())]);
        let result = uninstall_in(
            &plugins,
            "hello",
            &mut consent,
            |_| Err("disk full".into()),
            |_, _| panic!("nothing may be moved when the consent is not saved"),
        );
        assert_eq!(result, Err("disk full".to_string()));
        assert!(hello.join("manifest.json").is_file() && hello.join("main.js").is_file());
        let left: Vec<String> = fs::read_dir(&plugins)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(left, vec!["hello"], "no trash or staging folder is left behind");
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn a_failed_move_aside_keeps_the_whole_plugin() {
        let base = temp();
        let plugins = base.join("plugins");
        let hello = write_plugin(&plugins, "hello", "hello", API_VERSION);
        let mut consent = BTreeMap::from([("hello".to_string(), "p".to_string())]);
        let mut saved = None;
        // The move fails, as it does when another program holds a file in the folder.
        let result = uninstall_in(
            &plugins,
            "hello",
            &mut consent,
            |c| {
                saved = Some(c.clone());
                Ok(())
            },
            |_, _| Err(io::Error::other("held open")),
        );
        assert!(result.is_err());
        assert!(hello.join("manifest.json").is_file() && hello.join("main.js").is_file());
        // The plugin stays but is off: its consent is gone from the memory and the saved file.
        assert!(!consent.contains_key("hello"));
        assert!(!saved.unwrap().contains_key("hello"));
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn clear_plugin_data_deletes_only_data_json() {
        let root = temp();
        let hello = write_plugin(&root, "hello", "hello", API_VERSION);
        fs::write(hello.join("data.json"), r#"{"k":1}"#).unwrap();
        clear_data_in(&root, "hello").unwrap();
        assert!(!hello.join("data.json").exists());
        assert!(hello.join("manifest.json").is_file() && hello.join("main.js").is_file());
        // Nothing to clear is not an error.
        clear_data_in(&root, "hello").unwrap();
        for id in ["../hello", "/hello", ".trash-hello", "nope"] {
            assert!(clear_data_in(&root, id).is_err(), "{id:?} must be refused");
        }
        assert!(hello.join("main.js").is_file());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn plugin_details_size_the_data_file_apart_from_the_code() {
        let root = temp();
        let hello = write_plugin(&root, "hello", "hello", API_VERSION);
        fs::create_dir_all(hello.join("lib")).unwrap();
        fs::write(hello.join("lib").join("x.js"), "0123456789").unwrap();
        fs::write(hello.join("data.json"), r#"{"k":1}"#).unwrap();
        let len = |p: &Path| fs::metadata(p).unwrap().len();
        let code = len(&hello.join("manifest.json")) + len(&hello.join("main.js")) + len(&hello.join("lib").join("x.js"));
        let details = details_in(&root, "hello").unwrap();
        assert_eq!(details.storage_bytes, 7, "the 7-byte file {{\"k\":1}}");
        assert_eq!(details.files_bytes, code);

        fs::remove_file(hello.join("data.json")).unwrap();
        let details = details_in(&root, "hello").unwrap();
        assert_eq!(details.storage_bytes, 0);
        assert_eq!(details.files_bytes, code);
        assert!(details_in(&root, "nope").is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn folder_walk_stops_at_the_entry_cap() {
        let root = temp();
        for i in 0..5 {
            fs::write(root.join(format!("f{i}")), [0u8; 10]).unwrap();
        }
        assert_eq!(folder_bytes(&root, DATA_FILE, 3), 30);
        assert_eq!(folder_bytes(&root, DATA_FILE, 100), 50);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn plugin_details_do_not_follow_links() {
        let root = temp();
        let hello = write_plugin(&root, "hello", "hello", API_VERSION);
        let before = details_in(&root, "hello").unwrap().files_bytes;
        let outside = root.join("outside.bin");
        fs::write(&outside, vec![0u8; 1000]).unwrap();
        if make_file_link(&outside, &hello.join("link.bin")).is_none() {
            eprintln!("skipped: this machine cannot create a file link");
            fs::remove_dir_all(root).unwrap();
            return;
        }
        assert_eq!(details_in(&root, "hello").unwrap().files_bytes, before);
        fs::remove_dir_all(root).unwrap();
    }

    fn make_file_link(target: &Path, link: &Path) -> Option<()> {
        #[cfg(unix)]
        let made = std::os::unix::fs::symlink(target, link);
        #[cfg(windows)]
        let made = std::os::windows::fs::symlink_file(target, link);
        made.ok()
    }

    /// The names in `dir`, sorted; none when `dir` does not exist.
    fn names_in(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    const MANIFEST: &str = r#"{"id":"demo","name":"Demo","version":"1.0.0","apiVersion":1}"#;

    /// A package whose entries are stored, not compressed, so a test can change
    /// the sizes they declare (`lie_about_size`).
    fn make_stored_rnpp(dir: &Path, entries: &[(&str, &[u8])]) -> PathBuf {
        let path = dir.join("stored.rnpp");
        let f = fs::File::create(&path).unwrap();
        let mut w = zip::ZipWriter::new(f);
        let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        for (name, body) in entries {
            w.start_file(*name, opts).unwrap();
            std::io::Write::write_all(&mut w, body).unwrap();
        }
        w.finish().unwrap();
        path
    }

    /// Rewrites the declared uncompressed size of entry `name` in both its local
    /// header and its central-directory record, leaving the data as it is. The
    /// zip reader does not notice (the two records agree), so only reading the
    /// bytes shows the real size.
    fn lie_about_size(path: &Path, name: &str, declared: u32) {
        let mut bytes = fs::read(path).unwrap();
        let name = name.as_bytes();
        let u16_at = |b: &[u8], at: usize| u16::from_le_bytes([b[at], b[at + 1]]) as usize;
        let mut i = 0;
        while i + 46 <= bytes.len() {
            let (size_at, name_len, name_at) = if bytes[i..i + 4] == [0x50, 0x4b, 0x03, 0x04] {
                (i + 22, u16_at(&bytes, i + 26), i + 30)
            } else if bytes[i..i + 4] == [0x50, 0x4b, 0x01, 0x02] {
                (i + 24, u16_at(&bytes, i + 28), i + 46)
            } else {
                i += 1;
                continue;
            };
            if bytes.get(name_at..name_at + name_len) == Some(name) {
                bytes[size_at..size_at + 4].copy_from_slice(&declared.to_le_bytes());
            }
            i += 1;
        }
        fs::write(path, bytes).unwrap();
    }

    #[test]
    fn a_package_with_too_many_files_is_refused_and_leaves_nothing_behind() {
        let root = temp();
        let plugins = root.join("plugins");
        let rnpp = make_rnpp(&root, &[("manifest.json", MANIFEST), ("main.js", "x"), ("a.txt", "a"), ("b.txt", "b")]);
        let limits = Limits { entries: 3, ..Limits::PACKAGE };
        let err = install_with_limits(&plugins, &rnpp, &BTreeMap::new(), limits).unwrap_err();
        assert!(err.contains("more than 3 files"), "{err}");
        assert!(!plugins.exists(), "refused before the plugins folder is even created");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_package_that_declares_too_much_data_is_refused_before_extraction() {
        let root = temp();
        let plugins = root.join("plugins");
        let rnpp = make_rnpp(&root, &[("manifest.json", MANIFEST), ("main.js", "export default () => {}")]);
        let limits = Limits { unpacked: 10, ..Limits::PACKAGE };
        let err = install_with_limits(&plugins, &rnpp, &BTreeMap::new(), limits).unwrap_err();
        assert!(err.contains("unpacks to more than"), "{err}");
        assert!(!plugins.exists(), "refused before the plugins folder is even created");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_file_that_is_larger_than_it_declares_is_refused_while_extracting() {
        let root = temp();
        let plugins = root.join("plugins");
        let main = vec![b'x'; 200];
        let rnpp = make_stored_rnpp(&root, &[("manifest.json", MANIFEST.as_bytes()), ("main.js", &main)]);
        // main.js now declares 4 bytes, so the declared total passes the up-front check.
        lie_about_size(&rnpp, "main.js", 4);
        let limits = Limits { unpacked: 100, ..Limits::PACKAGE };
        let err = install_with_limits(&plugins, &rnpp, &BTreeMap::new(), limits).unwrap_err();
        // The zip reader refuses bytes past a declared size itself, so its message is the one seen here.
        assert!(err.contains("declared") || err.contains("unpacks"), "{err}");
        assert!(names_in(&plugins).is_empty(), "the staging folder is removed");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn reads_are_capped_one_byte_past_the_limit() {
        assert_eq!(read_up_to(&b"0123"[..], 4).unwrap(), Some(b"0123".to_vec()));
        assert_eq!(read_up_to(&b"01234"[..], 4).unwrap(), None, "one byte over is refused");
        assert_eq!(read_up_to(&b""[..], 0).unwrap(), Some(Vec::new()));
    }

    /// Counts the bytes a reader hands out, to see how much a capped read pulls from it.
    struct Counting<R> {
        inner: R,
        pulled: u64,
    }

    impl<R: Read> Read for Counting<R> {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            let n = self.inner.read(buf)?;
            self.pulled += n as u64;
            Ok(n)
        }
    }

    #[test]
    fn a_capped_read_stops_one_byte_past_the_limit_however_long_the_entry() {
        let big = vec![0u8; 1_000_000];
        let mut src = Counting { inner: &big[..], pulled: 0 };
        assert_eq!(read_up_to(&mut src, 10).unwrap(), None);
        assert!(src.pulled <= 11, "pulled {} bytes for a limit of 10", src.pulled);
    }

    #[test]
    fn a_manifest_over_its_limit_is_refused() {
        let root = temp();
        let plugins = root.join("plugins");
        let rnpp = make_rnpp(&root, &[("manifest.json", MANIFEST), ("main.js", "export default () => {}")]);
        let limits = Limits { manifest: 10, ..Limits::PACKAGE };
        let err = install_with_limits(&plugins, &rnpp, &BTreeMap::new(), limits).unwrap_err();
        assert!(err.contains("manifest.json is larger"), "{err}");
        assert!(names_in(&plugins).is_empty());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_manifest_that_lies_about_its_size_is_refused_while_read() {
        let root = temp();
        let plugins = root.join("plugins");
        let rnpp = make_stored_rnpp(
            &root,
            &[("manifest.json", MANIFEST.as_bytes()), ("main.js", b"export default () => {}")],
        );
        // The declared size is small. The zip reader refuses the excess itself, so this
        // checks that the refusal happens and nothing is installed; `reads_are_capped...` checks our cap.
        lie_about_size(&rnpp, "manifest.json", 4);
        let limits = Limits { manifest: 10, ..Limits::PACKAGE };
        let err = install_with_limits(&plugins, &rnpp, &BTreeMap::new(), limits).unwrap_err();
        assert!(err.contains("manifest.json"), "{err}");
        assert!(names_in(&plugins).is_empty());
        fs::remove_dir_all(root).unwrap();
    }

    /// A junction (a folder link that needs no developer mode or admin rights).
    /// A failure to make one fails the test: a silent skip would prove nothing.
    #[cfg(windows)]
    fn make_junction(target: &Path, link: &Path) {
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(link)
            .arg(target)
            .status()
            .expect("cmd runs");
        assert!(status.success(), "mklink /J could not make a junction");
    }

    #[cfg(windows)]
    #[test]
    fn uninstall_refuses_a_junction_standing_in_for_a_plugin() {
        let base = temp();
        let plugins = base.join("plugins");
        fs::create_dir_all(&plugins).unwrap();
        let elsewhere = write_plugin(&base, "elsewhere", "elsewhere", API_VERSION);
        let link = plugins.join("linked");
        make_junction(&elsewhere, &link);
        let result = uninstall_in(
            &plugins,
            "linked",
            &mut BTreeMap::new(),
            |_| panic!("a junction is not a plugin, so consent must not be touched"),
            |_, _| panic!("a junction is not a plugin, so nothing may be moved"),
        );
        assert!(result.is_err());
        assert!(elsewhere.join("main.js").is_file(), "the junction's target must survive");
        fs::remove_dir(&link).unwrap();
        fs::remove_dir_all(base).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn clear_data_refuses_a_junction_standing_in_for_a_plugin() {
        let base = temp();
        let plugins = base.join("plugins");
        fs::create_dir_all(&plugins).unwrap();
        let elsewhere = write_plugin(&base, "elsewhere", "elsewhere", API_VERSION);
        fs::write(elsewhere.join("data.json"), "{}").unwrap();
        let link = plugins.join("linked");
        make_junction(&elsewhere, &link);
        assert!(clear_data_in(&plugins, "linked").is_err());
        assert!(elsewhere.join("data.json").is_file(), "the junction's target keeps its data");
        fs::remove_dir(&link).unwrap();
        fs::remove_dir_all(base).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn plugin_details_do_not_enter_a_junction() {
        let root = temp();
        let hello = write_plugin(&root, "hello", "hello", API_VERSION);
        let outside = root.join("outside");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("big.bin"), vec![0u8; 1000]).unwrap();
        let before = details_in(&root, "hello").unwrap().files_bytes;
        make_junction(&outside, &hello.join("lib"));
        assert_eq!(details_in(&root, "hello").unwrap().files_bytes, before, "the walk must not count the target");
        fs::remove_dir(hello.join("lib")).unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    const UUID: &str = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

    #[test]
    fn startup_sweep_restores_an_upgrade_whose_folder_was_moved_aside() {
        let root = temp();
        let plugins = root.join("plugins");
        // The old version moved aside, then the install stopped before the new one arrived.
        write_plugin(&plugins, &format!(".backup-hello-{UUID}"), "hello", API_VERSION);
        fs::create_dir_all(plugins.join(format!(".install-hello-{UUID}"))).unwrap();
        sweep_in(&plugins);
        assert!(plugins.join("hello").join("manifest.json").is_file(), "the old version is back");
        assert_eq!(names_in(&plugins), vec!["hello"]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn startup_sweep_keeps_a_live_plugin_and_drops_its_stale_backup() {
        let root = temp();
        let plugins = root.join("plugins");
        let hello = write_plugin(&plugins, "hello", "hello", API_VERSION);
        fs::write(hello.join("data.json"), r#"{"k":1}"#).unwrap();
        write_plugin(&plugins, &format!(".backup-hello-{UUID}"), "hello", API_VERSION);
        sweep_in(&plugins);
        assert_eq!(names_in(&plugins), vec!["hello"]);
        assert_eq!(fs::read_to_string(hello.join("data.json")).unwrap(), r#"{"k":1}"#);
        assert!(hello.join("main.js").is_file());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn startup_sweep_removes_leftovers_and_leaves_names_it_did_not_write() {
        let root = temp();
        let plugins = root.join("plugins");
        write_plugin(&plugins, &format!(".trash-hello-{UUID}"), "hello", API_VERSION);
        write_plugin(&plugins, &format!(".install-other-{UUID}"), "other", API_VERSION);
        write_plugin(&plugins, "other", "other", API_VERSION);
        write_plugin(&plugins, ".custom", "custom", API_VERSION);
        write_plugin(&plugins, &format!(".backup-Hello-{UUID}"), "hello", API_VERSION);
        write_plugin(&plugins, ".backup-hello-notauuid", "hello", API_VERSION);
        sweep_in(&plugins);
        assert_eq!(
            names_in(&plugins),
            vec![
                format!(".backup-Hello-{UUID}"),
                ".backup-hello-notauuid".to_string(),
                ".custom".to_string(),
                "other".to_string(),
            ],
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn backup_names_are_read_back_to_their_plugin_id() {
        assert_eq!(backup_id(&format!(".backup-hello-{UUID}")).as_deref(), Some("hello"));
        assert_eq!(backup_id(&format!(".backup-my-plug-{UUID}")).as_deref(), Some("my-plug"));
        assert_eq!(backup_id(&format!(".backup-Hello-{UUID}")), None, "not a plugin id");
        assert_eq!(backup_id(&format!(".backup-hello-{}", "x".repeat(36))), None, "not a uuid");
        assert_eq!(backup_id(".backup-x-1"), None);
    }

    #[cfg(windows)]
    #[test]
    fn startup_sweep_never_follows_a_junction() {
        let root = temp();
        let plugins = root.join("plugins");
        fs::create_dir_all(&plugins).unwrap();
        let outside = write_plugin(&root, "outside", "outside", API_VERSION);
        // A junction as a backup must not be restored as the plugin, and as trash must only be unlinked.
        let backup = plugins.join(format!(".backup-hello-{UUID}"));
        let trash = plugins.join(format!(".trash-other-{UUID}"));
        make_junction(&outside, &backup);
        make_junction(&outside, &trash);
        sweep_in(&plugins);
        assert!(fs::symlink_metadata(plugins.join("hello")).is_err(), "a link is not restored");
        assert!(outside.join("main.js").is_file(), "the target of a removed link survives");
        fs::remove_dir(&backup).unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn concurrent_consent_changes_keep_every_one() {
        let root = temp();
        let path = root.join(CONSENT_FILE);
        std::thread::scope(|s| {
            for t in 0..8 {
                let path = path.clone();
                s.spawn(move || {
                    for i in 0..10 {
                        change_consent_at(&path, |c| {
                            // A pause inside the change widens the window in which an unlocked
                            // read-modify-write from another thread would be overwritten.
                            std::thread::sleep(std::time::Duration::from_micros(200));
                            c.insert(format!("p{t}-{i}"), "x".into());
                            true
                        })
                        .unwrap();
                    }
                });
            }
        });
        assert_eq!(read_consent_at(&path).len(), 80);
        assert_eq!(names_in(&root), vec![CONSENT_FILE], "no temporary file is left behind");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_consent_change_that_changes_nothing_writes_nothing() {
        let root = temp();
        let path = root.join(CONSENT_FILE);
        assert!(!change_consent_at(&path, |c| c.remove("nope").is_some()).unwrap());
        assert!(!path.exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_consent_write_that_fails_changes_nothing_and_leaves_no_temporary_file() {
        let root = temp();
        let path = root.join(CONSENT_FILE);
        // A folder where the file belongs: the rename over it cannot succeed.
        fs::create_dir(&path).unwrap();
        let result = change_consent_at(&path, |c| {
            c.insert("hello".into(), "p".into());
            true
        });
        assert!(result.is_err());
        assert!(path.is_dir(), "the target is left as it was");
        assert_eq!(names_in(&root), vec![CONSENT_FILE]);
        fs::remove_dir_all(root).unwrap();
    }
}
