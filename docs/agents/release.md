# Updates and portable mode

The updater, release channels and portable copies.

## Updates

`tauri-plugin-updater` (desktop) checks the `latest.json` of the GitHub
release tagged `updater`, signed with the updater key (public key in
`tauri.conf.json`, private key and password only in the repo secrets
`TAURI_SIGNING_PRIVATE_KEY` / `_PASSWORD`; losing it strands every
install). `release.yml` builds with `tauri.release.conf.json`
(`createUpdaterArtifacts`, so local builds need no key) and uploads
`latest.json` to the draft; publishing it runs `updater.yml`, which copies
that file into the `updater` release. Drafts never reach users;
pre-releases do. `latest.json` there is the alpha channel (every
published release; what every build up to now reads, so its meaning must
not change); `stable.json` gets only full releases, for stable builds and
a later "Alpha updates" setting.

`update_support` says whether this copy can replace itself: the NSIS
installer and the AppImage (`APPIMAGE` set) can; dev builds and
`.deb`/`.rpm` installs cannot, and show no update UI. A portable copy
reports `Portable`: About says to replace the app file by hand.
`updater.svelte.ts` checks on start only with the `update_checks` setting
(`null` until the home page has asked once), and installs only from
Settings → About, after saving every tab; it then restarts (on Windows the
installer does).

## Portable mode

A `portable` file or folder beside the executable (beside the `.AppImage`
on Linux) keeps all app data (`data.json`, `notebooks/`, `versions/`,
`cache/` and the webview profile) in a `data/` folder there instead of the
OS profile folders. Rust code asks `util/paths.rs` (`data_dir`,
`cache_dir`) for these locations, never `app.path()` directly.

## Third-party notices

The notices live in `app/src/lib/licenses/third-party-notices.txt`: the
MathJax packages (`@mathjax/src`, `@mathjax/mathjax-newcm-font`,
`@mathjax/mathjax-mhchem-font-extension`, all 4.1.3, Apache-2.0, bundled into
the formula worker) with the NewCM / GUST attribution, and Tabler Icons (MIT).
Each licence text is copied byte for byte from its package's LICENSE file. The
app shows the file under Settings → About → "Third-party licences" (loaded
with `?raw` when the section opens). When a dependency changes, update the file
and its copied licence text in the same change. The font packages ship no
LICENSE file, so their entry is the attribution only.
