import type { ProjectId } from "../../domain/ids";

/** Keep unfinished changes when switching tabs or reopening the song on this device. */
export interface SingComposerState {
  fromVibe: boolean;
  direction: string;
  picks: Record<string, string>;
  vibe: string;
  edited: { id: string; text: string } | null;
}
const key = (id: ProjectId) => `sing.composer.${id}`;
export function readComposer(id: ProjectId): SingComposerState {
  const empty = { fromVibe: false, direction: "", picks: {}, vibe: "", edited: null };
  try {
    const s = JSON.parse(localStorage.getItem(key(id)) ?? "null");
    if (!s || typeof s !== "object") return empty;
    return {
      fromVibe: s.fromVibe === true,
      direction: typeof s.direction === "string" ? s.direction : "",
      vibe: typeof s.vibe === "string" ? s.vibe : "",
      picks: Object.fromEntries(
        Object.entries(s.picks ?? {}).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      ),
      edited:
        typeof s.edited?.id === "string" && typeof s.edited?.text === "string" ? s.edited : null,
    };
  } catch {
    return empty;
  }
}
export function saveComposer(id: ProjectId, state: SingComposerState) {
  try {
    localStorage.setItem(key(id), JSON.stringify(state));
  } catch {
    /* Storage may be unavailable in private browsing. */
  }
}
