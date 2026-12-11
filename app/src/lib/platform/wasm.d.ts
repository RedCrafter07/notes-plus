declare module "#lib/platform/wasm/common_wasm.js" {
  export function backlinks_json(entries_json: string, note_id: string, limit: number): string;
  export function classify_rnpf_error(
    path: string,
    bytes: Uint8Array | number[],
  ): string | undefined;
  export function defaults_json(): string;
  export function inspect_rnpf(bytes: Uint8Array | number[]): string;
  export function inspect_rnpf_meta(bytes: Uint8Array | number[]): string;
  export function new_note_json(): string;
  export function normalize_folder(folder: string): string;
  export function normalize_tags_json(tags_json: string): string;
  export function organize_index_json(files_json: string): string;
  export function parse_rnpf(bytes: Uint8Array | number[]): string;
  export function read_rnpf_asset(
    bytes: Uint8Array | number[],
    id: string,
  ): Uint8Array | undefined;
  export function read_rnpf_all_assets(bytes: Uint8Array | number[]): string;
  export function search_notes_json(
    entries_json: string,
    query: string,
    limit: number,
  ): string;
  export function update_rnpf_meta(
    bytes: Uint8Array | number[],
    patch_json: string,
  ): Uint8Array;
  export function write_rnpf(
    note_json: string,
    preview: string | null | undefined,
    assets_json: string,
    source_bytes?: Uint8Array | number[] | null,
  ): Uint8Array;
  export function initSync(module: { module: BufferSource | WebAssembly.Module }): unknown;
  export default function init(): Promise<unknown>;
}
