import { useEffect, useRef, useState } from "react";
import type { PcmBuffer } from "../audio/pcm.ts";
import type { Mix, Take } from "../domain/mix.ts";
import type { MixdownStage } from "../workers/protocol.ts";
import { exportMix } from "./audio/audioWorker.ts";
import { loadSource } from "./audio/engine.ts";
import { GlassCard } from "./components/GlassCard.tsx";
import { PillButton } from "./components/PillButton.tsx";
import { SectionHeader } from "./components/SectionHeader.tsx";
import type { WorkspaceAudioSource } from "./data/repository.ts";
import { formatClock } from "./recording.ts";

const formatBytes = (bytes: number) =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.round(bytes / 1000)} kB`;

type ExportState =
  | { kind: "idle" }
  | { kind: "running"; stage: MixdownStage | "loading takes" }
  | { kind: "done"; bytes: Uint8Array; fileName: string; seconds: number }
  | { kind: "failed"; message: string };

const STAGE_TEXT: Record<MixdownStage | "loading takes", string> = {
  "loading takes": "Loading recordings…",
  "rendering backing": "Rendering the backing…",
  mixing: "Mixing…",
  encoding: "Writing the WAV…",
};

function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "audio/wav" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function MixExport({
  mix,
  sources,
  title,
}: {
  mix: Mix;
  sources: WorkspaceAudioSource[];
  title: string;
}) {
  const [shareError, setShareError] = useState("");
  const [exporting, setExporting] = useState<ExportState>({ kind: "idle" });
  const exportGeneration = useRef(0);
  useEffect(
    () => () => {
      exportGeneration.current++;
    },
    [],
  );
  const runExport = async () => {
    const mine = ++exportGeneration.current;
    setShareError("");
    setExporting({ kind: "running", stage: "loading takes" });
    try {
      const byId = new Map(sources.map((s) => [s.id, s]));
      const takes: { take: Take; pcm: PcmBuffer }[] = [];
      for (const take of mix.takes) {
        const source = byId.get(take.sourceId);
        if (!source) throw new Error("A recording in this mix is unavailable.");
        takes.push({ take, pcm: await loadSource(source) });
      }
      const result = await exportMix(
        mix,
        takes,
        (stage) => mine === exportGeneration.current && setExporting({ kind: "running", stage }),
      );
      if (mine !== exportGeneration.current) return;
      const fileName = `${title.trim() || "Untitled song"}.wav`;
      download(result.bytes, fileName);
      setExporting({ kind: "done", bytes: result.bytes, fileName, seconds: result.seconds });
    } catch (error) {
      if (mine !== exportGeneration.current) return;
      setExporting({ kind: "failed", message: String(error) });
    }
  };

  return (
    <>
      <SectionHeader title="Export" />
      <GlassCard className="row">
        <div className="export-status" role="status" data-kind={exporting.kind}>
          {exporting.kind === "idle" && "Exports the whole mix as a WAV file to your downloads."}
          {exporting.kind === "running" && STAGE_TEXT[exporting.stage]}
          {exporting.kind === "done" &&
            `${exporting.fileName} ready · ${formatClock(exporting.seconds)} · ${formatBytes(exporting.bytes.byteLength)} · download started`}
          {exporting.kind === "failed" && `Export failed: ${exporting.message}`}
        </div>
        <PillButton
          variant="primary"
          disabled={exporting.kind === "running"}
          onClick={() => void runExport()}
        >
          Export WAV
        </PillButton>
        {exporting.kind === "done" && (
          <>
            <PillButton
              onClick={async () => {
                const file = new File([exporting.bytes as BlobPart], exporting.fileName, {
                  type: "audio/wav",
                });
                try {
                  if (navigator.share && navigator.canShare?.({ files: [file] }))
                    await navigator.share({ files: [file], title: title });
                  else download(exporting.bytes, exporting.fileName);
                  setShareError("");
                } catch (error) {
                  if (!(error instanceof DOMException && error.name === "AbortError"))
                    setShareError("Sharing failed. You can download the WAV again.");
                }
              }}
            >
              Share WAV
            </PillButton>
            <PillButton onClick={() => download(exporting.bytes, exporting.fileName)}>
              Download again
            </PillButton>
            {shareError && <p role="alert">{shareError}</p>}
          </>
        )}
      </GlassCard>
    </>
  );
}
