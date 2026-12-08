import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BACKINGS } from "../../audio/backings/catalog.ts";
import type { LineId } from "../../domain/ids.ts";
import {
  type EditError,
  headVersion,
  type LyricCommand,
  type LyricLine,
} from "../../domain/lyrics.ts";
import { describeSourceRef, type SourceRef } from "../../domain/sources.ts";
import type { Meter } from "../../prosody/types.ts";
import { Icon } from "../components/Icon.tsx";
import { SectionHeader } from "../components/SectionHeader.tsx";
import type { WorkspaceSource } from "../data/repository.ts";
import { warmProsody } from "../prosody/prosodyClient.ts";
import type { WorkspaceStore } from "../state/store.ts";
import type { WorkspaceState } from "../state/workspace.ts";
import type { AssistMode } from "../viewMemory.ts";
import { AssistSheet, type AssistTarget } from "./AssistSheet.tsx";
import { usePlaybackLine } from "./usePlaybackLine.ts";
import { matchCase, pieces } from "./words.ts";

const DEFAULT_METER: Meter = { bpm: 90, beatsPerBar: 4 };
const LONG_PRESS_MS = 500;

const errorText = (error: EditError, lineNumber: (id: LineId) => number): string => {
  switch (error.kind) {
    case "line-locked":
      return `Line ${lineNumber(error.lineId)} is locked. Unlock it to change it.`;
    case "line-not-found":
      return "That line is gone; the sheet has moved on.";
    case "move-target-in-range":
    case "range-reversed":
      return "Those lines can't move there.";
    case "line-break-in-text":
    case "char-range-invalid":
      return "That edit didn't fit the line.";
    default: {
      const unreachable: never = error;
      return unreachable;
    }
  }
};

export function LyricsTab({
  store,
  state,
  onShowSource,
  assistMode,
  onAssistMode,
}: {
  assistMode: AssistMode;
  onAssistMode: (mode: AssistMode) => void;
  store: WorkspaceStore;
  state: WorkspaceState;
  onShowSource: (ref: SourceRef) => void;
}) {
  const snapshot = headVersion(state.history).snapshot;
  const order = snapshot.order;
  const [editing, setEditing] = useState<{ lineId: LineId; caret: number } | null>(null);
  const [menuFor, setMenuFor] = useState<LineId | null>(null);
  const [originFor, setOriginFor] = useState<LineId | null>(null);
  const [assistTarget, setAssistTarget] = useState<AssistTarget | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const sheetRef = useRef<HTMLOListElement>(null);

  useEffect(warmProsody, []);

  const backing = BACKINGS.find((b) => b.id === state.mix.backingId);
  const playbackLine = usePlaybackLine(order, backing);
  const focusedId =
    editing?.lineId ??
    playbackLine ??
    (state.selectedLineId && order.includes(state.selectedLineId)
      ? state.selectedLineId
      : order[0]);
  useEffect(() => {
    if (playbackLine && !editing) {
      sheetRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({
        block: "nearest",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
    }
  }, [playbackLine, editing]);
  const meter = useMemo<Meter>(
    () => (backing ? { bpm: backing.bpm, beatsPerBar: backing.meter[0] } : DEFAULT_METER),
    [backing],
  );

  // Reorientation: bring the line the author left off on into view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on first render of the tab.
  useEffect(() => {
    if (state.selectedLineId === null) return;
    sheetRef.current
      ?.querySelector(`[data-line-id="${state.selectedLineId}"]`)
      ?.scrollIntoView({ block: "center" });
  }, []);

  const lineNumber = (id: LineId) => order.indexOf(id) + 1;

  const run = (...commands: LyricCommand[]): boolean => {
    for (const command of commands) {
      const error = store.dispatch({ kind: "edit", command });
      if (error) {
        setMessage(errorText(error, lineNumber));
        return false;
      }
    }
    setMessage(null);
    return true;
  };

  const select = (lineId: LineId) => {
    if (state.selectedLineId !== lineId) store.dispatch({ kind: "selectLine", lineId });
  };

  const startEditing = (line: LyricLine, caret = line.text.length) => {
    if (line.locked) {
      setMessage(`Line ${lineNumber(line.id)} is locked. Unlock it to change it.`);
      return;
    }
    select(line.id);
    setEditing({ lineId: line.id, caret });
  };

  const currentOrder = () => headVersion(store.getState().history).snapshot.order;

  const splitLine = (line: LyricLine, caret: number) => {
    const before = line.text.slice(0, caret);
    const after = line.text.slice(caret);
    const ok =
      after === ""
        ? run({ kind: "insertLines", afterLineId: line.id, text: "" })
        : run(
            { kind: "setLineText", lineId: line.id, text: before },
            { kind: "insertLines", afterLineId: line.id, text: after },
          );
    if (!ok) return;
    const now = currentOrder();
    const next = now[now.indexOf(line.id) + 1];
    if (next) {
      select(next);
      setEditing({ lineId: next, caret: 0 });
    }
  };

  const insertPasted = (line: LyricLine, text: string, start: number, end: number) => {
    const lines = text.split(/\r\n?|\n/);
    const first = lines.shift() ?? "";
    const merged = line.text.slice(0, start) + first;
    const tail = line.text.slice(end);
    const rest = [...lines.slice(0, -1), (lines.at(-1) ?? "") + tail];
    const ok = run(
      { kind: "setLineText", lineId: line.id, text: merged },
      { kind: "insertLines", afterLineId: line.id, text: rest.join("\n") },
    );
    if (!ok) return;
    const now = currentOrder();
    const last = now[now.indexOf(line.id) + rest.length];
    if (last) setEditing({ lineId: last, caret: (lines.at(-1) ?? "").length });
  };

  const removeEmptyLine = (line: LyricLine) => {
    const index = order.indexOf(line.id);
    const previous = order[index - 1];
    if (previous === undefined) return;
    if (!run({ kind: "deleteLines", lineIds: [line.id] })) return;
    const prevLine = snapshot.lines[previous];
    select(previous);
    setEditing({ lineId: previous, caret: prevLine?.text.length ?? 0 });
  };

  const move = (line: LyricLine, delta: -1 | 1) => {
    const index = order.indexOf(line.id);
    const afterLineId = delta === -1 ? (order[index - 2] ?? null) : (order[index + 1] ?? undefined);
    if (afterLineId === undefined || (delta === -1 && index === 0)) return;
    run({ kind: "moveLines", fromLineId: line.id, toLineId: line.id, afterLineId });
  };

  const openAssist = (line: LyricLine, start: number, end: number) => {
    select(line.id);
    setEditing(null);
    setMenuFor(null);
    setAssistTarget({
      lineId: line.id,
      line: line.text,
      word: line.text.slice(start, end),
      start,
      end,
    });
  };

  const assistLine = assistTarget ? snapshot.lines[assistTarget.lineId] : undefined;
  // The target follows the line: after an undo, the word it pointed at may no longer be there.
  const liveTarget =
    assistTarget &&
    assistLine &&
    assistLine.text.slice(assistTarget.start, assistTarget.end) === assistTarget.word
      ? { ...assistTarget, line: assistLine.text }
      : null;

  const history = state.history;
  const canUndo = headVersion(history).parentId !== null;
  const canRedo = history.redo.length > 0;

  return (
    <>
      <div className="panel lyrics-panel">
        <SectionHeader
          className="sheet-toolbar"
          title="Lyrics"
          detail={
            <>
              Line {focusedId ? order.indexOf(focusedId) + 1 : 0} of {order.length}
            </>
          }
        >
          <span className="spacer" />
          <button
            type="button"
            disabled={!canUndo}
            onClick={() => store.dispatch({ kind: "undo" })}
          >
            <Icon name="undo" />
            <span className="visually-hidden">Undo</span>
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={() => store.dispatch({ kind: "redo" })}
          >
            <Icon name="redo" />
            <span className="visually-hidden">Redo</span>
          </button>
        </SectionHeader>
        <p className="visually-hidden" role="status">
          {message ?? ""}
        </p>
        {message !== null && (
          <p className="hint" aria-hidden="true">
            {message}
          </p>
        )}
        <ol className="lyric-sheet" ref={sheetRef} aria-label="Lyrics">
          {order.map((id, index) => {
            const line = snapshot.lines[id];
            if (!line) return null;
            return (
              <LineRow
                key={id}
                line={line}
                number={index + 1}
                isFirst={index === 0}
                isLast={index === order.length - 1}
                focused={focusedId === id}
                selected={state.selectedLineId === id}
                editingCaret={editing?.lineId === id ? editing.caret : null}
                menuOpen={menuFor === id}
                originOpen={originFor === id}
                sources={state.sources}
                assistWord={liveTarget?.lineId === id ? liveTarget : null}
                onEdit={(caret) => startEditing(line, caret)}
                onStopEditing={() =>
                  setEditing((current) => (current?.lineId === id ? null : current))
                }
                onText={(text) => run({ kind: "setLineText", lineId: id, text })}
                onSplit={(caret) => splitLine(line, caret)}
                onPaste={(text, start, end) => insertPasted(line, text, start, end)}
                onRemoveEmpty={() => removeEmptyLine(line)}
                onToggleLock={() => run({ kind: "setLocked", lineId: id, locked: !line.locked })}
                onToggleMenu={() => setMenuFor((current) => (current === id ? null : id))}
                onToggleOrigin={() => setOriginFor((current) => (current === id ? null : id))}
                onShowSource={onShowSource}
                onWord={(start, end) => openAssist(line, start, end)}
                onDuplicate={() => run({ kind: "duplicateLines", fromLineId: id, toLineId: id })}
                onMove={(delta) => move(line, delta)}
                onDelete={() => {
                  setMenuFor(null);
                  if (order.length === 1) run({ kind: "setLineText", lineId: id, text: "" });
                  else run({ kind: "deleteLines", lineIds: [id] });
                }}
                onLabel={(label) => run({ kind: "setSectionLabel", lineId: id, label })}
              />
            );
          })}
        </ol>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            const last = order.at(-1) ?? null;
            if (run({ kind: "insertLines", afterLineId: last, text: "" })) {
              const added = currentOrder().at(-1);
              if (added) {
                select(added);
                setEditing({ lineId: added, caret: 0 });
              }
            }
          }}
        >
          Add a line
        </button>
        {order.some((id) => (snapshot.lines[id]?.text ?? "") !== "") && (
          <p className="hint sheet-hint">
            Tap a word for rhymes. Tap ⋯ to edit, lock, or move a line.
          </p>
        )}
      </div>
      {liveTarget && (
        <AssistSheet
          mode={assistMode}
          onMode={onAssistMode}
          target={liveTarget}
          locked={assistLine?.locked ?? false}
          meter={meter}
          onClose={() => {
            sheetRef.current
              ?.querySelector<HTMLButtonElement>('.word[aria-pressed="true"]')
              ?.focus({ preventScroll: true });
            setAssistTarget(null);
          }}
          onReplace={(replacement, kind) => {
            const text = matchCase(liveTarget.word, replacement);
            const ok = run({
              kind: "replaceRange",
              lineId: liveTarget.lineId,
              start: liveTarget.start,
              end: liveTarget.end,
              text,
              suggestionKind: kind,
            });
            if (ok) {
              setAssistTarget({
                ...liveTarget,
                word: text,
                end: liveTarget.start + text.length,
              });
            }
          }}
        />
      )}
    </>
  );
}

interface LineRowProps {
  line: LyricLine;
  number: number;
  isFirst: boolean;
  isLast: boolean;
  focused: boolean;
  selected: boolean;
  editingCaret: number | null;
  menuOpen: boolean;
  originOpen: boolean;
  sources: WorkspaceSource[];
  assistWord: AssistTarget | null;
  onEdit: (caret?: number) => void;
  onStopEditing: () => void;
  onText: (text: string) => void;
  onSplit: (caret: number) => void;
  onPaste: (text: string, start: number, end: number) => void;
  onRemoveEmpty: () => void;
  onToggleLock: () => void;
  onToggleMenu: () => void;
  onToggleOrigin: () => void;
  onShowSource: (ref: SourceRef) => void;
  onWord: (start: number, end: number) => void;
  onDuplicate: () => void;
  onMove: (delta: -1 | 1) => void;
  onDelete: () => void;
  onLabel: (label: string | null) => void;
}

function LineRow(props: LineRowProps) {
  const { line, number, editingCaret, menuOpen } = props;
  const press = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const longPressed = useRef(false);
  const label = line.sectionLabel;

  const startPress = () => {
    longPressed.current = false;
    press.current = setTimeout(() => {
      longPressed.current = true;
      props.onToggleMenu();
    }, LONG_PRESS_MS);
  };
  const endPress = () => clearTimeout(press.current);

  return (
    <li data-line-id={line.id} aria-current={props.focused}>
      {label !== null && (
        <button type="button" className="section-chip" onClick={props.onToggleMenu}>
          <span className="visually-hidden">Section: </span>
          {label}
        </button>
      )}
      <div className="line" data-locked={line.locked} data-selected={props.selected}>
        <button
          type="button"
          className="quiet"
          aria-pressed={line.locked}
          onClick={props.onToggleLock}
        >
          <Icon name={line.locked ? "lock" : "unlock"} />
          <span className="visually-hidden">Lock line {number}</span>
        </button>
        {/* biome-ignore lint/a11y: tap-to-edit and long-press are pointer shortcuts; the word buttons and the edit button carry the keyboard path. */}
        <div
          className="line-text"
          onPointerDown={startPress}
          onPointerUp={endPress}
          onPointerLeave={endPress}
          onPointerCancel={endPress}
          onContextMenu={(e) => e.preventDefault()}
          onClick={(e) => {
            if (longPressed.current || editingCaret !== null) return;
            if (e.target === e.currentTarget) props.onEdit();
          }}
        >
          {editingCaret !== null ? (
            <LineEditor {...props} caret={editingCaret} />
          ) : (
            <ReadLine {...props} />
          )}
        </div>
        <button
          type="button"
          className="quiet"
          aria-expanded={menuOpen}
          onClick={props.onToggleMenu}
        >
          <Icon name="more" />
          <span className="visually-hidden">Line {number} options</span>
        </button>
      </div>
      {props.originOpen && <LineOrigin {...props} />}
      {menuOpen && <LineMenu {...props} />}
    </li>
  );
}

function ReadLine({
  line,
  number,
  selected,
  assistWord,
  originOpen,
  onWord,
  onEdit,
  onToggleOrigin,
}: LineRowProps) {
  return (
    <>
      {line.text === "" && (
        <button type="button" className="word placeholder" onClick={() => onEdit(0)}>
          {line.locked ? "(empty line)" : "Write a line…"}
        </button>
      )}
      {pieces(line.text).map((piece) =>
        piece.word ? (
          <WordButton
            key={piece.start}
            text={piece.text}
            pressed={assistWord?.start === piece.word.start}
            onClick={() => piece.word && onWord(piece.word.start, piece.word.end)}
          />
        ) : (
          <span key={piece.start}>{piece.text}</span>
        ),
      )}
      {line.sourceRefs.length > 0 && (
        <button
          type="button"
          className="origin-mark"
          aria-expanded={originOpen}
          onClick={onToggleOrigin}
        >
          <Icon name="source" />
          <span className="visually-hidden">Where line {number} came from</span>
        </button>
      )}
      {line.text !== "" &&
        !line.locked &&
        (selected ? (
          <button type="button" className="edit-chip" onClick={() => onEdit(line.text.length)}>
            <Icon name="edit" />
            <span className="visually-hidden">Edit line {number}</span>
          </button>
        ) : (
          <button
            type="button"
            className="word quiet edit-tail"
            onClick={() => onEdit(line.text.length)}
          >
            <span className="visually-hidden">Edit line {number}</span>
          </button>
        ))}
    </>
  );
}

function WordButton({
  text,
  pressed,
  onClick,
}: {
  text: string;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="word" aria-pressed={pressed} onClick={onClick}>
      {text}
    </button>
  );
}

function LineOrigin({ line, number, sources, onShowSource }: LineRowProps) {
  return (
    <section className="line-origin" aria-label={`Origin of line ${number}`}>
      {line.sourceRefs.map((ref) => {
        const source = sources.find((s) => s.id === ref.sourceId);
        return (
          <div className="row" key={JSON.stringify(ref)}>
            <span className="meta" style={{ flex: 1, minWidth: 0 }}>
              {source
                ? `From ${describeSourceRef(ref, source)}`
                : "From a source that's no longer in this song"}
            </span>
            {source && (
              <button type="button" onClick={() => onShowSource(ref)}>
                Show source
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}

function LineEditor({
  line,
  number,
  caret,
  isFirst,
  onText,
  onSplit,
  onPaste,
  onRemoveEmpty,
  onStopEditing,
}: LineRowProps & { caret: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(caret, caret);
  }, [caret]);

  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label={`Line ${number}`}
      value={line.text}
      enterKeyHint="next"
      onBlur={onStopEditing}
      onChange={(e) => {
        const value = e.currentTarget.value;
        // Mobile keyboards can insert a newline without a keydown; treat it as Enter.
        const breakAt = value.search(/\r|\n/);
        if (breakAt === -1) return onText(value);
        onText(value.slice(0, breakAt) + value.slice(breakAt + 1));
        onSplit(breakAt);
      }}
      onKeyDown={(e) => {
        const field = e.currentTarget;
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onSplit(field.selectionStart);
        } else if (e.key === "Backspace" && field.value === "" && !isFirst) {
          e.preventDefault();
          onRemoveEmpty();
        }
      }}
      onPaste={(e) => {
        const text = e.clipboardData.getData("text/plain");
        if (!/\r|\n/.test(text)) return;
        e.preventDefault();
        const field = e.currentTarget;
        onPaste(text, field.selectionStart, field.selectionEnd);
      }}
    />
  );
}

function LineMenu({
  line,
  number,
  isFirst,
  isLast,
  onEdit,
  onToggleLock,
  onDuplicate,
  onMove,
  onDelete,
  onLabel,
  onToggleMenu,
}: LineRowProps) {
  const [label, setLabel] = useState(line.sectionLabel ?? "");
  return (
    <fieldset className="line-menu">
      <legend className="visually-hidden">Line {number} options</legend>
      <button
        type="button"
        disabled={line.locked}
        onClick={() => {
          onToggleMenu();
          onEdit();
        }}
      >
        Edit
      </button>
      <button type="button" onClick={onToggleLock}>
        {line.locked ? "Unlock line" : "Lock line"}
      </button>
      <button type="button" onClick={onDuplicate}>
        Duplicate
      </button>
      <button type="button" disabled={isFirst || line.locked} onClick={() => onMove(-1)}>
        Move up
      </button>
      <button type="button" disabled={isLast || line.locked} onClick={() => onMove(1)}>
        Move down
      </button>
      <button type="button" disabled={line.locked} onClick={onDelete}>
        Delete line
      </button>
      <input
        aria-label="Section label"
        placeholder="Section, e.g. Chorus"
        value={label}
        onChange={(e) => setLabel(e.currentTarget.value)}
      />
      <button
        type="button"
        onClick={() => {
          onLabel(label.trim() === "" ? null : label.trim());
          onToggleMenu();
        }}
      >
        {label.trim() === "" ? "Clear section" : "Set section"}
      </button>
    </fieldset>
  );
}
