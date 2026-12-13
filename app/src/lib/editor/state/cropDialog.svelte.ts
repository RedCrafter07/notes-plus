import type { CropRect } from "#lib/tauri/bindings.ts";

export interface CropRequest {
  title: string;
  src: string;
  initial: CropRect | null;
  /** Width / height in picture pixels the crop must keep, if it is locked. Unset: free. */
  aspect?: number;
  onApply: (crop: CropRect | null) => void;
}

class CropDialogState {
  current = $state<CropRequest>();

  open(req: CropRequest) {
    this.current = req;
  }

  close() {
    this.current = undefined;
  }
}

export const cropDialog = new CropDialogState();
