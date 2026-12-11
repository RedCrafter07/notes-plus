/*
 * Lazy loader for the `common-wasm` package built into `./wasm/`.
 */

export interface CommonWasm {
  classify_rnpf_error(path: string, bytes: Uint8Array): string | undefined;
  backlinks_json(entries_json: string, note_id: string, limit: number): string;
  defaults_json(): string;
  inspect_rnpf(bytes: Uint8Array): string;
  inspect_rnpf_meta(bytes: Uint8Array): string;
  new_note_json(): string;
  normalize_folder(folder: string): string;
  normalize_tags_json(tags_json: string): string;
  organize_index_json(files_json: string): string;
  parse_rnpf(bytes: Uint8Array): string;
  read_rnpf_asset(bytes: Uint8Array, id: string): Uint8Array | undefined;
  read_rnpf_all_assets(bytes: Uint8Array): string;
  search_notes_json(entries_json: string, query: string, limit: number): string;
  update_rnpf_meta(bytes: Uint8Array, patch_json: string): Uint8Array;
  write_rnpf(
    note_json: string,
    preview: string | null | undefined,
    assets_json: string,
    source_bytes?: Uint8Array | null,
  ): Uint8Array;
}

let cached: Promise<CommonWasm> | null = null;

export function loadCommonWasm(): Promise<CommonWasm> {
  if (!cached) {
    cached = (async () => {
      const mod = await import("#lib/platform/wasm/common_wasm.js");
      await mod.default();
      return mod;
    })().catch((err) => {
      cached = null;
      throw err;
    });
  }
  return cached;
}
