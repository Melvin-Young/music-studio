import { frameCount } from "../audio/pcm.ts";
import { sampleFrame } from "../domain/ids.ts";
import type { SongLane } from "../domain/MixArrangement.ts";
import { resetTransport } from "./audio/engine.ts";
import { GlassCard } from "./components/GlassCard.tsx";
import { ListRow } from "./components/ListRow.tsx";
import { PillButton } from "./components/PillButton.tsx";
import { MixWave, useWaveAudio } from "./MixWaveform.tsx";
import { newSongLane, type RenderedJob } from "./state/MixArrangement.ts";
import type { MixEdit } from "./state/workspace.ts";

export function MixSong({
  job,
  lane,
  edit,
}: {
  job: RenderedJob;
  lane?: SongLane;
  edit: (e: MixEdit) => void;
}) {
  const label = job.direction || "Sung demo";
  const audio = useWaveAudio({
    url: job.resultUrl,
    label,
    storageId: job.resultStorageId,
    mimeType: job.resultMimeType,
  });
  return (
    <GlassCard aria-label={`Full song: ${label}`}>
      <ListRow
        title={label}
        subtitle={`Full song · ${job.take?.status.replaceAll("_", " ") ?? "Generated"}`}
      />
      <div className="mix-song-wave">
        <MixWave pcm={audio?.pcm} error={audio?.error} />
      </div>
      <PillButton
        disabled={!audio?.pcm || job.take?.status === "rejected"}
        onClick={() => {
          if (!audio?.pcm) return;
          resetTransport();
          edit({
            kind: "selectSong",
            jobId: job.id,
            lane:
              lane ?? newSongLane(job, audio.pcm.sampleRate, sampleFrame(frameCount(audio.pcm))),
          });
        }}
      >
        Mix full song
      </PillButton>
    </GlassCard>
  );
}
