import { useEffect, useRef, useState } from "react";
import { type LineId, PPQ } from "../../domain/ids.ts";
import type { Delivery, DeliveryName, Meter, RhymeKind, StressMark } from "../../prosody/types.ts";
import type { AssistResult } from "../../workers/protocol.ts";
import { Icon } from "../components/Icon.tsx";
import { assist, prosodyReady } from "../prosody/prosodyClient.ts";

import type { AssistMode } from "../viewMemory.ts";
import { RhymeDialog } from "./RhymeDialog.tsx";

const GROUPS: readonly { kind: RhymeKind; label: string }[] = [
  { kind: "perfect", label: "Perfect" },
  { kind: "slant", label: "Slant" },
  { kind: "multisyllabic", label: "Multisyllabic" },
  { kind: "assonance", label: "Assonance" },
  { kind: "consonance", label: "Consonance" },
];

const STRESS_GLYPH: Record<StressMark, string> = { "1": "●", "2": "◐", "0": "○", "?": "?" };
const STRESS_WORD: Record<StressMark, string> = {
  "1": "strong",
  "2": "medium",
  "0": "weak",
  "?": "unknown",
};

const DELIVERY_LABEL: Record<DeliveryName, string> = {
  even: "Even",
  pickup: "Pickup",
  syncopated: "Syncopated",
  stretched: "Stretched",
};

export interface AssistTarget {
  lineId: LineId;
  line: string;
  word: string;
  start: number;
  end: number;
}

type Load =
  | { kind: "loading"; dictionary: boolean }
  | { kind: "ready"; result: AssistResult }
  | { kind: "failed"; message: string };

type View = "rhymes" | "rhythm";

export function AssistSheet({
  target,
  mode,
  onMode,
  locked,
  meter,
  onReplace,
  onClose,
}: {
  target: AssistTarget;
  mode: AssistMode;
  onMode: (mode: AssistMode) => void;
  locked: boolean;
  meter: Meter;
  onReplace: (replacement: string, kind: RhymeKind) => void;
  onClose: () => void;
}) {
  const [load, setLoad] = useState<Load>({ kind: "loading", dictionary: false });
  const [view, setView] = useState<View>("rhymes");
  const [chosen, setChosen] = useState<{ word: string; kind: RhymeKind } | null>(null);
  const [copied, setCopied] = useState(false);
  const { line, word } = target;
  const expandButton = useRef<HTMLButtonElement>(null);
  const focusExpand = useRef(false);
  useEffect(() => {
    if (mode === "inline" && focusExpand.current) {
      expandButton.current?.focus();
      focusExpand.current = false;
    }
  }, [mode]);

  useEffect(() => {
    let live = true;
    setLoad({ kind: "loading", dictionary: !prosodyReady() });
    setChosen(null);
    assist(line, word, meter).then(
      (result) => live && setLoad({ kind: "ready", result }),
      (error: unknown) => live && setLoad({ kind: "failed", message: String(error) }),
    );
    return () => {
      live = false;
    };
  }, [line, word, meter]);

  const content = (close: () => void, toggle: () => void) => (
    <>
      <div className="sheet-sticky">
        <div className="sheet-head">
          <h2>
            {view === "rhymes" ? "Rhymes" : "Rhythm"} for “{word}”
          </h2>
          <button
            type="button"
            className="mode-toggle"
            ref={expandButton}
            onClick={toggle}
            aria-label={mode === "inline" ? "Expand to full sheet" : "Show inline rail"}
          >
            {mode === "inline" ? "Full" : "Inline"}{" "}
            <Icon name={mode === "inline" ? "expand" : "collapse"} />
          </button>
          <button type="button" className="quiet" onClick={close}>
            <Icon name="close" />
            <span className="visually-hidden">Close assist</span>
          </button>
        </div>
        {load.kind === "ready" && <LineFacts result={load.result} />}
        <fieldset className="segmented">
          <legend className="visually-hidden">Show</legend>
          <button type="button" aria-pressed={view === "rhymes"} onClick={() => setView("rhymes")}>
            Rhymes
          </button>
          <button type="button" aria-pressed={view === "rhythm"} onClick={() => setView("rhythm")}>
            Rhythm
          </button>
        </fieldset>
      </div>
      {load.kind === "loading" && (
        <p className="hint" role="status">
          {load.dictionary ? "Loading rhyme dictionary…" : "Listening to the line…"}
        </p>
      )}
      {load.kind === "failed" && <p className="hint">Assist is unavailable: {load.message}</p>}
      {load.kind === "ready" && view === "rhymes" && (
        <>
          <Rhymes
            result={load.result}
            chosen={chosen}
            onChoose={(next) => {
              setChosen(next);
              setCopied(false);
            }}
          />
          {chosen !== null && (
            <div className="replace-bar">
              <button
                type="button"
                className="primary"
                disabled={locked}
                onClick={() => onReplace(chosen.word, chosen.kind)}
              >
                Replace {word} with {chosen.word}
              </button>
              <button
                type="button"
                onClick={() =>
                  void navigator.clipboard?.writeText(chosen.word).then(() => setCopied(true))
                }
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          )}
          {locked && (
            <p className="hint">This line is locked, so words can be copied but not replaced.</p>
          )}
        </>
      )}
      {load.kind === "ready" && view === "rhythm" && (
        <Deliveries result={load.result} beatsPerBar={meter.beatsPerBar} />
      )}
    </>
  );
  const label = `Assist for ${word}`;
  return mode === "inline" ? (
    <section className="bottom-sheet inline-assist" aria-label={label}>
      {content(onClose, () => onMode("full"))}
    </section>
  ) : (
    <RhymeDialog
      label={label}
      onDismiss={onClose}
      onInline={() => {
        focusExpand.current = true;
        onMode("inline");
      }}
    >
      {content}
    </RhymeDialog>
  );
}

function LineFacts({ result }: { result: AssistResult }) {
  const { syllables, tokens } = result.line;
  const count =
    syllables.min === syllables.max ? `${syllables.min}` : `${syllables.min}–${syllables.max}`;
  const marks = Array.from(result.line.stress) as StressMark[];
  const unknown = result.rhymes.kind === "unknown" ? result.rhymes : null;
  return (
    <>
      <p className="row line-facts">
        <strong>
          Line: {count} {syllables.max === 1 ? "syllable" : "syllables"}
        </strong>
        <span
          className="stress"
          role="img"
          aria-label={`Stress: ${marks.map((m) => STRESS_WORD[m]).join(", ")}`}
        >
          {marks.map((m) => STRESS_GLYPH[m]).join(" ")}
        </span>
        <span className="meta" aria-hidden="true">
          ● strong ○ weak
        </span>
      </p>
      {tokens.length === 0 && <p className="hint">This line is empty.</p>}
      {unknown && (
        <p className="hint">
          “{unknown.word}” isn't in the dictionary. Estimated {unknown.estimatedSyllables}{" "}
          {unknown.estimatedSyllables === 1 ? "syllable" : "syllables"}.
        </p>
      )}
    </>
  );
}

function Rhymes({
  result,
  chosen,
  onChoose,
}: {
  result: AssistResult;
  chosen: { word: string; kind: RhymeKind } | null;
  onChoose: (choice: { word: string; kind: RhymeKind }) => void;
}) {
  const rhymes = result.rhymes;
  if (rhymes.kind === "unknown") return null;
  return (
    <>
      <div className="rhyme-groups">
        {GROUPS.map(({ kind, label }) => {
          const candidates = rhymes.groups[kind];
          if (candidates.length === 0) return null;
          return (
            <div key={kind}>
              <h2>{label}</h2>
              <div className="chips">
                {candidates.map((c) => (
                  <button
                    key={c.word}
                    type="button"
                    className="chip"
                    aria-pressed={chosen?.word === c.word && chosen.kind === kind}
                    onClick={() => onChoose({ word: c.word, kind })}
                  >
                    {c.word}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {!GROUPS.some(({ kind }) => rhymes.groups[kind].length > 0) && (
        <p className="hint">No rhymes found for this word.</p>
      )}
    </>
  );
}

const SIXTEENTH = PPQ / 4;
const range = (n: number) => [...Array(n).keys()];

function Deliveries({ result, beatsPerBar }: { result: AssistResult; beatsPerBar: number }) {
  if (result.deliveries.length === 0) {
    return <p className="hint">Write a few words to see how they could sit on the beat.</p>;
  }
  const tokens = result.line.tokens.map((t) => t.token);
  return (
    <>
      <p className="hint">
        Ways to sing this line over the backing. Each row is one bar; dark blocks are strong
        syllables.
      </p>
      <div className="deliveries">
        {result.deliveries.map((delivery) => (
          <section key={delivery.name} aria-label={`${DELIVERY_LABEL[delivery.name]} delivery`}>
            <div className="delivery-name">
              {DELIVERY_LABEL[delivery.name]} · {delivery.bars}{" "}
              {delivery.bars === 1 ? "bar" : "bars"}
            </div>
            {range(delivery.bars).map((bar) => (
              <Bar
                key={bar}
                bar={bar}
                delivery={delivery}
                tokens={tokens}
                beatsPerBar={beatsPerBar}
              />
            ))}
          </section>
        ))}
      </div>
    </>
  );
}

interface Placed {
  tokenIndex: number;
  stressed: boolean;
  /** Sixteenth-note steps from the start of the delivery. */
  at: number;
  span: number;
}

const beatWords = (step: number) => {
  const beat = Math.floor(step / 4) + 1;
  return step % 4 === 0 ? `on ${beat}` : `after ${beat}`;
};

/** One bar: beat numbers, a block per syllable, and each word under the steps it occupies. */
function Bar({
  bar,
  delivery,
  tokens,
  beatsPerBar,
}: {
  bar: number;
  delivery: Delivery;
  tokens: string[];
  beatsPerBar: number;
}) {
  const steps = beatsPerBar * 4;
  const from = bar * steps;
  const to = from + steps;
  const placed: Placed[] = delivery.syllables.map((s) => ({
    tokenIndex: s.tokenIndex,
    stressed: s.stress === "1",
    at: Math.round(s.startTick / SIXTEENTH),
    span: Math.max(1, Math.round(s.durationTicks / SIXTEENTH)),
  }));
  const inBar = placed.filter((s) => s.at >= from && s.at < to);

  // A word's label runs from its first syllable to the next word's first syllable or the bar's end.
  const wordStarts = placed.filter((s, i) => i === 0 || placed[i - 1]?.tokenIndex !== s.tokenIndex);
  const words = wordStarts.flatMap((s, i) => {
    if (s.at < from || s.at >= to) return [];
    const next = wordStarts[i + 1]?.at ?? to;
    return [{ text: tokens[s.tokenIndex] ?? "", at: s.at - from, span: Math.min(next, to) - s.at }];
  });

  const covered = new Set<number>();
  for (const s of inBar) for (let k = 0; k < s.span && s.at + k < to; k++) covered.add(s.at + k);

  const column = (at: number, span: number) => ({ gridColumn: `${at + 1} / span ${span}` });

  return (
    <div
      className="bar-grid"
      role="img"
      aria-label={`Bar ${bar + 1}: ${words.map((w) => `${w.text} ${beatWords(w.at)}`).join(", ")}`}
      style={{ "--steps": steps } as React.CSSProperties}
    >
      {range(beatsPerBar).map((beat) => (
        <span key={`beat-${beat}`} className="beat-number" style={column(beat * 4, 4)}>
          {beat + 1}
        </span>
      ))}
      {range(steps).map((step) =>
        covered.has(from + step) ? null : (
          <span
            key={`rest-${from + step}`}
            className={step % 4 === 0 ? "rest beat" : "rest"}
            style={column(step, 1)}
          />
        ),
      )}
      {inBar.map((s) => (
        <span
          key={`syl-${s.at}`}
          className={s.stressed ? "syl stressed" : "syl"}
          style={column(s.at - from, Math.min(s.span, to - s.at))}
        />
      ))}
      {words.map((w) => (
        <span key={`word-${w.at}`} className="word-label" style={column(w.at, w.span)}>
          {w.text}
        </span>
      ))}
    </div>
  );
}
