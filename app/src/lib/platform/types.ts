import type {
  commands,
  DialogData,
  DragDropFileEvent,
  DroppedFiles,
  GoToPage,
  OpenData,
  PinchZoom,
  PluginInstalled,
  Settings,
  StylusState,
} from "#lib/tauri/bindings.ts";

export type Unlisten = () => void;

export type PlatformCommands = typeof commands;

/**
 * Compile-time / runtime capability flags. Desktop features that have no
 * browser equivalent are gated on these rather than silently stubbed to
 * broken buttons.
 */
export interface PlatformCapabilities {
  readonly multiWindow: boolean;
  readonly presenter: boolean;
  readonly updater: boolean;
  readonly plugins: boolean;
  readonly nativeTitleBar: boolean;
  readonly revealInFolder: boolean;
  readonly penWindowDrag: boolean;
  /** Live peer-to-peer sessions and P2P notebook sharing (iroh, desktop only). */
  readonly collab: boolean;
  /** Earlier versions of a note, kept by the backend (desktop only). */
  readonly versionHistory: boolean;
  /** "Move to trash" uses the OS trash; without it deletes are permanent. */
  readonly systemTrash: boolean;
  /**
   * The page can be closed or reloaded without the app's close request (web):
   * unsaved tabs are then flushed on hide and a leave prompt guards the rest.
   */
  readonly unloadGuard: boolean;
  /** Saves write only the pages that changed (`save_note_pages`); the web writes whole notes. */
  readonly partialSave: boolean;
}

/** Window-scoped typed events pushed from the backend. */
export interface PlatformEvents {
  open(cb: (payload: OpenData) => void): Promise<Unlisten>;
  droppedFiles(cb: (payload: DroppedFiles) => void): Promise<Unlisten>;
  dragDropFileEvent(cb: (payload: DragDropFileEvent) => void): Promise<Unlisten>;
  settingsUpdate(cb: (payload: Settings) => void): Promise<Unlisten>;
  dialogEvent(cb: (payload: DialogData) => void): Promise<Unlisten>;
  pluginsChanged(cb: () => void): Promise<Unlisten>;
  /** A `.rnpp` the app was given was installed (or failed): see `plugins/installNotice.ts`. */
  pluginInstalled(cb: (payload: PluginInstalled) => void): Promise<Unlisten>;
  presentEnded(cb: () => void): Promise<Unlisten>;
  /** Another window followed a link to a page of a note open here. Never fired on the web. */
  goToPage(cb: (payload: GoToPage) => void): Promise<Unlisten>;
  /** Linux only: a touchpad pinch, taken from WebKitGTK so it does not zoom the page. See `editor/pinchWheel.ts`. */
  pinchZoom(cb: (payload: PinchZoom) => void): Promise<Unlisten>;
  /** Linux only: what the stylus does, which WebKitGTK shows the page as a mouse. See `editor/stylus.ts`. */
  stylusState(cb: (payload: StylusState) => void): Promise<Unlisten>;
}

/** Inter-window / inter-tab message bus (`linkedNotes`, `jotStore`, `presenter`). */
export interface PlatformChannel {
  label(): string;
  listen<T = unknown>(event: string, cb: (payload: T) => void): Promise<Unlisten>;
  emit<T = unknown>(event: string, payload?: T): Promise<void>;
  emitTo<T = unknown>(target: string, event: string, payload?: T): Promise<void>;
}

export interface PlatformWindow {
  isMaximized(): Promise<boolean>;
  onResized(cb: () => void): Promise<Unlisten>;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  setDecorations(decorations: boolean): Promise<void>;
  onCloseRequested(cb: (preventDefault: () => void) => void | Promise<void>): Promise<Unlisten>;
  outerPosition(): Promise<{ x: number; y: number }>;
  scaleFactor(): Promise<number>;
  setPosition(x: number, y: number): Promise<void>;
}

export interface PlatformAssets {
  assetUrl(session: string, id: string): string;
  pluginUrl(id: string, entry: string): string;
}

export interface PlatformShell {
  openUrl(url: string): Promise<void>;
  revealItemInDir(path: string): Promise<void>;
  appVersion(): Promise<string>;
}

export type UpdateDownloadEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number } }
  | { event: "Finished" };

export interface PlatformUpdate {
  readonly version: string;
  readonly body?: string;
  download(onEvent: (event: UpdateDownloadEvent) => void): Promise<void>;
  install(): Promise<void>;
}

export interface PlatformUpdater {
  check(): Promise<PlatformUpdate | null>;
  relaunch(): Promise<void>;
}

export interface PlatformBackend {
  readonly capabilities: PlatformCapabilities;
  readonly commands: PlatformCommands;
  readonly events: PlatformEvents;
  readonly channel: PlatformChannel;
  readonly window: PlatformWindow;
  readonly assets: PlatformAssets;
  readonly shell: PlatformShell;
  readonly updater: PlatformUpdater;
}
