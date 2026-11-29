import {
  type BackingId,
  type Db,
  type JobId,
  type LineId,
  type LyricVersionId,
  type ProjectId,
  type SampleFrame,
  type SourceId,
  type TakeId,
  type Tick,
  tick,
} from "../../domain/ids.ts";
import {
  commit,
  type EditError,
  headVersion,
  type LyricCommand,
  type LyricHistory,
  type LyricSnapshot,
  type LyricVersion,
  redo,
  undo,
} from "../../domain/lyrics.ts";
import type { Mix, Take } from "../../domain/mix.ts";
import type {
  ProjectWorkspace,
  WorkspaceAudioSource,
  WorkspaceJob,
  WorkspaceSource,
} from "../data/repository.ts";
import { type ArrangementEdit, editRegion } from "./MixArrangement.ts";
import { keepSoundsBackingUndo, type SoundsBackingUndo } from "./soundsBacking.ts";

export type Tab = "lyrics" | "sources" | "sounds" | "mix" | "sing";
export const TABS: readonly Tab[] = ["lyrics", "sources", "sounds", "mix", "sing"];

/** One pending write to the repository, sent strictly in order. */
export type Write = { seq: number } & (
  | {
      kind: "commit";
      version: LyricVersion;
      expectedHeadId: LyricVersionId;
      replacesHeadId?: LyricVersionId;
      /** Typing waits for a pause before it is sent. */
      typing: boolean;
    }
  | { kind: "setHead"; expectedHeadId: LyricVersionId; versionId: LyricVersionId }
  | { kind: "rename"; title: string }
  | { kind: "mix"; mix: Mix }
  | { kind: "addText"; text: string }
  | {
      kind: "addAudio";
      placement?: Tick;
      bytes: Blob;
      mimeType: string;
      sampleRate: number;
      lengthFrames: SampleFrame;
      peaks?: number[];
      label: string;
    }
  | { kind: "submitJob"; lyricVersionId: LyricVersionId; direction: string; requestId?: JobId }
  | { kind: "cancelJob"; jobId: JobId }
  | { kind: "reviewJob"; jobId: JobId; decision: "accepted" | "rejected" }
);

type WriteBody = Write extends infer W ? (W extends Write ? Omit<W, "seq"> : never) : never;

export type SaveState =
  | { kind: "saved" }
  | { kind: "saving" }
  | { kind: "retrying"; reason: string };

/**
 * The client store for one open project. `history` is the source of truth for lyrics while
 * editing; `mix` and `title` are optimistic; `sources` and `jobs` are whatever the repository
 * last reported. `outbox` holds every write not yet acknowledged, oldest first; `outbox[0]` is in
 * flight while `sending` is true.
 */
export interface WorkspaceState {
  currentJobId: JobId | null;
  projectId: ProjectId;
  title: string;
  history: LyricHistory;
  mix: Mix;
  soundsBackingUndo: SoundsBackingUndo | null;
  sources: WorkspaceSource[];
  jobs: WorkspaceJob[];
  outbox: Write[];
  nextSeq: number;
  sending: boolean;
  /** Earliest time the outbox head may be sent; typing pushes it forward. */
  holdUntil: number;
  save: SaveState;
  /** A one-off message the author should see, e.g. after recovering from a conflict. */
  notice: string | null;
  tab: Tab;
  selectedLineId: LineId | null;
}

export const audioSources = (state: WorkspaceState): WorkspaceAudioSource[] =>
  state.sources.filter((s): s is WorkspaceAudioSource => s.kind === "audio");

export type MixEdit =
  | ArrangementEdit
  | { kind: "setBacking"; backingId: BackingId | null }
  | { kind: "setBackingGain"; gainDb: Db }
  | {
      kind: "addTake";
      sourceId: SourceId;
      startTick: Tick;
      lengthFrames: SampleFrame;
      trimStart?: SampleFrame;
    }
  | { kind: "nudgeTake"; takeId: TakeId; deltaTicks: number }
  | { kind: "setTakeGain"; takeId: TakeId; gainDb: Db }
  | { kind: "setTakeMuted"; takeId: TakeId; muted: boolean }
  | { kind: "removeTake"; takeId: TakeId };

export type WorkspaceAction =
  | { kind: "edit"; command: LyricCommand }
  | { kind: "undo" }
  | { kind: "redo" }
  | { kind: "rename"; title: string }
  | { kind: "mix"; edit: MixEdit }
  | { kind: "undoBacking" }
  | { kind: "write"; write: WriteBody }
  | { kind: "server"; workspace: ProjectWorkspace }
  | { kind: "sourceDraftReviewed"; base: LyricVersionId; workspace: ProjectWorkspace }
  | { kind: "sendStarted" }
  | { kind: "sendSucceeded" }
  | { kind: "sendFailed"; reason: string; retryAt: number }
  /** The repository's head moved under us; `workspace` is its state after the failed write. */
  | { kind: "conflict"; workspace: ProjectWorkspace }
  | { kind: "dismissNotice" }
  | { kind: "navigate"; tab: Tab }
  | { kind: "selectLine"; lineId: LineId | null };

export interface Env {
  now: number;
  newId: () => string;
}

/** Typing is sent once the author pauses this long. */
const TYPING_DEBOUNCE_MS = 600;

export type ReduceResult = { state: WorkspaceState; error: EditError | null };

export function initialState(
  workspace: ProjectWorkspace,
  view: { tab: Tab; selectedLineId: LineId | null },
): WorkspaceState {
  return {
    currentJobId: workspace.project.currentJobId ?? null,
    projectId: workspace.project.id,
    title: workspace.project.title,
    history: historyFrom(workspace),
    mix: workspace.project.mix,
    soundsBackingUndo: null,
    sources: workspace.sources,
    jobs: workspace.jobs,
    outbox: [],
    nextSeq: 1,
    sending: false,
    holdUntil: 0,
    save: { kind: "saved" },
    notice: null,
    tab: view.tab,
    selectedLineId: view.selectedLineId,
  };
}

function historyFrom(workspace: ProjectWorkspace): LyricHistory {
  const versions: Record<LyricVersionId, LyricVersion> = {};
  for (const version of workspace.lyricVersions) versions[version.id] = version;
  return { versions, headId: workspace.project.headLyricVersionId, redo: [] };
}

/** Same sheet a reader would see: text, locks, and section labels in order. */
const sameSheet = (a: LyricSnapshot, b: LyricSnapshot): boolean => {
  const sheet = (s: LyricSnapshot) =>
    JSON.stringify(
      s.order.map((id) => {
        const line = s.lines[id];
        return [line?.text, line?.locked, line?.sectionLabel];
      }),
    );
  return sheet(a) === sheet(b);
};

const isPending = (state: WorkspaceState, kind: Write["kind"]) =>
  state.outbox.some((w) => w.kind === kind);

/** Appends a write, folding it into the last unsent write when the two collapse into one. */
function enqueue(state: WorkspaceState, body: WriteBody, holdUntil: number): WorkspaceState {
  const last = state.outbox.at(-1);
  const lastUnsent = last && !(state.sending && state.outbox.length === 1) ? last : undefined;
  let outbox = state.outbox;
  if (
    lastUnsent &&
    lastUnsent.kind === body.kind &&
    (body.kind === "mix" || body.kind === "rename")
  ) {
    outbox = [...outbox.slice(0, -1), { ...body, seq: lastUnsent.seq }];
  } else if (
    lastUnsent?.kind === "commit" &&
    body.kind === "commit" &&
    body.replacesHeadId === lastUnsent.version.id
  ) {
    // The replaced head never reached the repository, so the new version takes its place.
    const { replacesHeadId } = lastUnsent;
    const merged: Write = {
      kind: "commit",
      seq: lastUnsent.seq,
      version: body.version,
      expectedHeadId: lastUnsent.expectedHeadId,
      ...(replacesHeadId ? { replacesHeadId } : {}),
      typing: body.typing,
    };
    outbox = [...outbox.slice(0, -1), merged];
  } else {
    outbox = [...outbox, { ...body, seq: state.nextSeq } as Write];
  }
  return {
    ...state,
    outbox,
    nextSeq: state.nextSeq + 1,
    holdUntil,
    save: state.save.kind === "retrying" ? state.save : { kind: "saving" },
  };
}

/** The write that carries the repository from `before`'s head to `after`'s head. */
function lyricWrite(before: LyricHistory, after: LyricHistory): WriteBody | null {
  if (before.headId === after.headId) return null;
  if (before.versions[after.headId]) {
    return { kind: "setHead", expectedHeadId: before.headId, versionId: after.headId };
  }
  const version = headVersion(after);
  const coalesced = version.parentId !== before.headId;
  return {
    kind: "commit",
    version,
    expectedHeadId: before.headId,
    ...(coalesced ? { replacesHeadId: before.headId } : {}),
    typing: version.reason.kind === "typing",
  };
}

function withHistory(state: WorkspaceState, history: LyricHistory, env: Env): WorkspaceState {
  const write = lyricWrite(state.history, history);
  const next = { ...state, history };
  if (write === null) return next;
  const typing = write.kind === "commit" && write.typing;
  return enqueue(next, write, typing ? env.now + TYPING_DEBOUNCE_MS : 0);
}

function updateTake(mix: Mix, takeId: TakeId, update: (take: Take) => Take): Mix {
  const song = mix.activeSong && mix.songLanes?.[mix.activeSong];
  if (song && mix.activeSong && song.take.id === takeId) {
    return {
      ...mix,
      songLanes: { ...mix.songLanes, [mix.activeSong]: { ...song, take: update(song.take) } },
    };
  }
  return { ...mix, takes: mix.takes.map((t) => (t.id === takeId ? update(t) : t)) };
}

function applyMixEdit(mix: Mix, edit: MixEdit, newId: () => string): Mix {
  switch (edit.kind) {
    case "selectSong":
      return {
        ...mix,
        activeSong: edit.jobId,
        songLanes: { ...mix.songLanes, [edit.jobId]: edit.lane },
      };
    case "selectPerformance":
      return { ...mix, activeSong: null };
    case "region":
      return updateTake(mix, edit.takeId, (t) => editRegion(t, edit.change));
    case "setBacking":
      return { ...mix, ...(mix.activeSong ? { activeSong: null } : {}), backingId: edit.backingId };
    case "setBackingGain":
      return { ...mix, backingGainDb: edit.gainDb };
    case "addTake":
      return {
        ...mix,
        ...(mix.activeSong ? { activeSong: null } : {}),
        takes: [
          ...mix.takes,
          {
            id: newId() as TakeId,
            sourceId: edit.sourceId,
            startTick: edit.startTick,
            trimStart: edit.trimStart ?? (0 as SampleFrame),
            trimEnd: edit.lengthFrames,
            gainDb: 0 as Db,
            muted: false,
          },
        ],
      };
    case "nudgeTake":
      return updateTake(mix, edit.takeId, (t) => ({
        ...t,
        startTick: tick(Math.max(0, t.startTick + edit.deltaTicks)),
      }));
    case "setTakeGain":
      return updateTake(mix, edit.takeId, (t) => ({ ...t, gainDb: edit.gainDb }));
    case "setTakeMuted":
      return updateTake(mix, edit.takeId, (t) => ({ ...t, muted: edit.muted }));
    case "removeTake":
      return { ...mix, takes: mix.takes.filter((t) => t.id !== edit.takeId) };
    default: {
      const unreachable: never = edit;
      return unreachable;
    }
  }
}

/** Rebuilds lyrics from the repository and, when the author's sheet differs, re-commits it on top. */
function recoverFromConflict(
  state: WorkspaceState,
  workspace: ProjectWorkspace,
  env: Env,
): WorkspaceState {
  const local = headVersion(state.history);
  const server = historyFrom(workspace);
  const outbox = state.outbox.filter((w) => w.kind !== "commit" && w.kind !== "setHead");
  const base: WorkspaceState = {
    ...adoptServer(state, workspace),
    history: server,
    outbox,
    sending: false,
    save: outbox.length === 0 ? { kind: "saved" } : { kind: "saving" },
  };
  if (server.headId === local.id) return base;
  if (sameSheet(headVersion(server).snapshot, local.snapshot)) return base;
  const rebased: LyricVersion = {
    id: env.newId() as LyricVersionId,
    parentId: server.headId,
    snapshot: local.snapshot,
    reason: local.reason,
    createdAt: env.now,
  };
  const history: LyricHistory = {
    versions: { ...server.versions, [rebased.id]: rebased },
    headId: rebased.id,
    redo: [],
  };
  return {
    ...enqueue(
      { ...base, history },
      { kind: "commit", version: rebased, expectedHeadId: server.headId, typing: false },
      0,
    ),
    notice: "These lyrics changed somewhere else. Your text is kept; undo shows the other version.",
  };
}

/** Takes repository-owned fields, and optimistic ones only when no write of them is pending. */
function adoptServer(state: WorkspaceState, workspace: ProjectWorkspace): WorkspaceState {
  // A newly accepted provider draft commits its version on the server. Adopt an unseen
  // head when no local lyric edit is in flight, preserving undo/redo for ordinary echoes.
  const serverHead = workspace.lyricVersions.find(
    (version) => version.id === workspace.project.headLyricVersionId,
  );
  const freshHead =
    serverHead?.reason.kind === "insert-suggestion" &&
    serverHead.reason.suggestionKind === "vibe draft" &&
    serverHead.parentId === state.history.headId &&
    !state.history.versions[serverHead.id] &&
    !isPending(state, "commit") &&
    !isPending(state, "setHead");
  let history = freshHead ? historyFrom(workspace) : state.history;
  const missingTakeVersions = new Set(
    workspace.jobs.map((job) => job.lyricVersionId).filter((id) => !history.versions[id]),
  );
  if (missingTakeVersions.size) {
    const versions = { ...history.versions };
    for (const version of workspace.lyricVersions)
      if (missingTakeVersions.has(version.id)) versions[version.id] = version;
    history = { ...history, versions };
  }
  const mix = isPending(state, "mix") ? state.mix : workspace.project.mix;
  return {
    ...state,
    history,
    currentJobId: workspace.project.currentJobId ?? null,
    sources: workspace.sources,
    jobs: workspace.jobs,
    title: isPending(state, "rename") ? state.title : workspace.project.title,
    mix,
    soundsBackingUndo: keepSoundsBackingUndo(state.soundsBackingUndo, mix.backingId),
  };
}

export function reduce(state: WorkspaceState, action: WorkspaceAction, env: Env): ReduceResult {
  const done = (next: WorkspaceState): ReduceResult => ({ state: next, error: null });
  switch (action.kind) {
    case "edit": {
      const ids = {
        lineId: () => env.newId() as LineId,
        versionId: () => env.newId() as LyricVersionId,
      };
      const next = commit(state.history, action.command, env.now, ids);
      if (!next.ok) return { state, error: next.error };
      return done(withHistory(state, next.value, env));
    }
    case "undo": {
      const next = undo(state.history);
      return done(next.ok ? withHistory(state, next.value, env) : state);
    }
    case "redo": {
      const next = redo(state.history);
      return done(next.ok ? withHistory(state, next.value, env) : state);
    }
    case "rename":
      return done(
        enqueue({ ...state, title: action.title }, { kind: "rename", title: action.title }, 0),
      );
    case "mix": {
      const mix = applyMixEdit(state.mix, action.edit, env.newId);
      const soundsBackingUndo =
        mix.backingId === state.mix.backingId
          ? state.soundsBackingUndo
          : { previousId: state.mix.backingId, selectedId: mix.backingId };
      return done(enqueue({ ...state, mix, soundsBackingUndo }, { kind: "mix", mix }, 0));
    }
    case "undoBacking": {
      const undo = state.soundsBackingUndo;
      if (undo === null) return done(state);
      const mix = { ...state.mix, backingId: undo.previousId };
      return done(enqueue({ ...state, mix, soundsBackingUndo: null }, { kind: "mix", mix }, 0));
    }
    case "write":
      return done(
        enqueue(
          state,
          action.write.kind === "submitJob"
            ? { ...action.write, requestId: action.write.requestId ?? (env.newId() as JobId) }
            : action.write,
          0,
        ),
      );
    case "sourceDraftReviewed":
      if (
        state.history.headId !== action.base ||
        isPending(state, "commit") ||
        isPending(state, "setHead")
      )
        return done(state);
      return done({
        ...adoptServer(state, action.workspace),
        history: historyFrom(action.workspace),
      });
    case "server":
      return done(adoptServer(state, action.workspace));
    case "sendStarted":
      return done({ ...state, sending: true });
    case "sendSucceeded": {
      const outbox = state.outbox.slice(1);
      return done({
        ...state,
        outbox,
        sending: false,
        save: outbox.length === 0 ? { kind: "saved" } : { kind: "saving" },
      });
    }
    case "sendFailed":
      return done({
        ...state,
        sending: false,
        holdUntil: action.retryAt,
        save: { kind: "retrying", reason: action.reason },
      });
    case "conflict":
      return done(recoverFromConflict(state, action.workspace, env));
    case "dismissNotice":
      return done({ ...state, notice: null });
    case "navigate":
      return done({ ...state, tab: action.tab });
    case "selectLine":
      return done({ ...state, selectedLineId: action.lineId });
    default: {
      const unreachable: never = action;
      return unreachable;
    }
  }
}
