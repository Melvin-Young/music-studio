import type { LineId, ProjectId } from "../domain/ids.ts";
import { TABS, type Tab } from "./state/workspace.ts";

const LAST_PROJECT_KEY = "dartfish.lastProject";
const viewKey = (projectId: ProjectId) => `dartfish.view.${projectId}`;

export type AssistMode = "inline" | "full";

export interface ProjectView {
  tab: Tab;
  assistMode: AssistMode;
  selectedLineId: LineId | null;
}

const DEFAULT_VIEW: ProjectView = { tab: "lyrics", assistMode: "inline", selectedLineId: null };

export function lastProjectId(): ProjectId | null {
  return (localStorage.getItem(LAST_PROJECT_KEY) as ProjectId | null) ?? null;
}

export function rememberProject(projectId: ProjectId) {
  localStorage.setItem(LAST_PROJECT_KEY, projectId);
}

/** Per-device reorientation: which tab and line the author left the project on. */
export function readView(projectId: ProjectId): ProjectView {
  const raw = localStorage.getItem(viewKey(projectId));
  if (raw === null) return DEFAULT_VIEW;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return DEFAULT_VIEW;
    const tab = "tab" in parsed ? TABS.find((t) => t === parsed.tab) : undefined;
    const line = "selectedLineId" in parsed ? parsed.selectedLineId : null;
    return {
      tab: tab ?? DEFAULT_VIEW.tab,
      assistMode: "assistMode" in parsed && parsed.assistMode === "full" ? "full" : "inline",
      selectedLineId: typeof line === "string" ? (line as LineId) : null,
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

export function writeView(projectId: ProjectId, view: ProjectView) {
  localStorage.setItem(viewKey(projectId), JSON.stringify(view));
}
