import type { BackingId } from "../../domain/ids.ts";

export interface SoundsBackingUndo {
  previousId: BackingId | null;
  selectedId: BackingId | null;
}

export function keepSoundsBackingUndo(
  undo: SoundsBackingUndo | null,
  backingId: BackingId | null,
): SoundsBackingUndo | null {
  return undo?.selectedId === backingId ? undo : null;
}
