import { useEffect, useState } from "react";
import { type LineId, PPQ } from "../../domain/ids.ts";
import type { Delivery, Meter, RhymeKind, StressMark } from "../../prosody/types.ts";
import type { AssistResult } from "../../workers/protocol.ts";
import { Icon } from "../components/Icon.tsx";
import { assist, prosodyReady } from "../prosody/prosodyClient.ts";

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

export function AssistSheet({
  target,
  locked,
  meter,
  onReplace,
  onClose,
}: {
  target: AssistTarget;
  locked: boolean;
  meter: Meter;
  onReplace: (replacement: string, kind: RhymeKind) => void;
  onClose: () => void;
}) {
  const [load, setLoad] = useState<Load>({ kind: "loading", dictionary: false });
  const [chosen, setChosen] = useState<{ word: string; kind: RhymeKind } | null>(null);
  const [copied, setCopied] = useState(false);
  const { line, word } = target;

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

  return (
    <section className="bottom-sheet" aria-label={`Assist for ${word}`}>
      <div className="sheet-head">
        <h2>{word}</h2>
        <button type="button" className="quiet" onClick={onClose}>
          <Icon name="close" />
          <span className="visually-hidden">Close assist</span>
        </button>
      </div>
      {load.kind === "loading" && (
        <p className="hint" role="status">
          {load.dictionary ? "Loading rhyme dictionary…" : "Listening to the line…"}
        </p>
      )}
      {load.kind === "failed" && <p className="hint">Assist is unavailable: {load.message}</p>}
      {load.kind === "ready" && (
        <>
          <LineFacts result={load.result} />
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
          <h2>Ways to sing it</h2>
          <Deliveries result={load.result} beatsPerBar={meter.beatsPerBar} />
        </>
      )}
    </section>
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
      <p className="row">
        <strong>
          {count} {syllables.max === 1 ? "syllable" : "syllables"}
        </strong>
        <span
          className="stress"
          role="img"
          aria-label={`Stress: ${marks.map((m) => STRESS_WORD[m]).join(", ")}`}
        >
          {marks.map((m) => STRESS_GLYPH[m]).join(" ")}
        </span>
      </p>
      {tokens.length === 0 && <p className="hint">This line is empty.</p>}
      {unknown && (
        <p className="hint">
          Not in the dictionary. Estimated {unknown.estimatedSyllables}{" "}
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
      {GROUPS.map(({ kind, label }) => {
        const candidates = rhymes.groups[kind];
        if (candidates.length === 0) return null;
        return (
          <div key={kind}>
            <h2>{label}</h2>
            <div className="chips">
              {candidates.map((c) => (
                <span className="chip-wrap" key={c.word}>
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={chosen?.word === c.word && chosen.kind === kind}
                    onClick={() => onChoose({ word: c.word, kind })}
                  >
                    {c.word}
                  </button>
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}

const SIXTEENTH = PPQ / 4;

function Deliveries({ result, beatsPerBar }: { result: AssistResult; beatsPerBar: number }) {
  if (result.deliveries.length === 0) {
    return <p className="hint">Write a few words to see how they could sit on the beat.</p>;
  }
  return (
    <div className="deliveries">
      {result.deliveries.map((delivery) => (
        <DeliveryGrid
          key={delivery.name}
          delivery={delivery}
          tokens={result.line.tokens.map((t) => t.token)}
          beatsPerBar={beatsPerBar}
        />
      ))}
    </div>
  );
}

function DeliveryGrid({
  delivery,
  tokens,
  beatsPerBar,
}: {
  delivery: Delivery;
  tokens: string[];
  beatsPerBar: number;
}) {
  const steps = delivery.bars * beatsPerBar * 4;
  const cells: { key: string; span: number; text: string; className: string }[] = [];
  let step = 0;
  let previousToken = -1;
  for (const syllable of delivery.syllables) {
    const at = Math.round(syllable.startTick / SIXTEENTH);
    for (; step < at; step++) {
      cells.push({
        key: `rest-${step}`,
        span: 1,
        text: "",
        className: step % 4 === 0 ? "beat" : "",
      });
    }
    const span = Math.max(1, Math.round(syllable.durationTicks / SIXTEENTH));
    const firstOfWord = syllable.tokenIndex !== previousToken;
    previousToken = syllable.tokenIndex;
    cells.push({
      key: `syl-${step}`,
      span,
      text: firstOfWord ? (tokens[syllable.tokenIndex] ?? "") : "–",
      className: syllable.stress === "1" ? "syl stressed" : "syl",
    });
    step += span;
  }
  for (; step < steps; step++) {
    cells.push({ key: `rest-${step}`, span: 1, text: "", className: step % 4 === 0 ? "beat" : "" });
  }
  return (
    <div>
      <div className="delivery-name">
        {delivery.name} · {delivery.bars} {delivery.bars === 1 ? "bar" : "bars"}
      </div>
      <div
        className="grid16"
        role="img"
        aria-label={`${delivery.name} delivery over ${delivery.bars} ${delivery.bars === 1 ? "bar" : "bars"}`}
        style={{ "--steps": steps } as React.CSSProperties}
      >
        {cells.map((cell) => (
          <span
            key={cell.key}
            className={cell.className}
            style={cell.span > 1 ? { gridColumn: `span ${cell.span}` } : undefined}
          >
            {cell.text}
          </span>
        ))}
      </div>
    </div>
  );
}
