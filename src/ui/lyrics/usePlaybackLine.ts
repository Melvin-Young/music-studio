import { useEffect, useState } from "react";
import type { BackingSpec } from "../../audio/backings/spec.ts";
import type { LineId } from "../../domain/ids.ts";
import { transport } from "../audio/engine.ts";
import { useTransport } from "../components/Dock.tsx";

export function usePlaybackLine(order: readonly LineId[], backing: BackingSpec | undefined) {
  const playback = useTransport();
  const [line, setLine] = useState<LineId | null>(null);
  useEffect(() => {
    if (
      playback.target?.kind !== "mix" ||
      playback.loading ||
      !playback.duration ||
      !order.length
    ) {
      setLine(null);
      return;
    }
    // Lyric lines have no timestamps. Allocate an equal share of the lines to each
    // backing section, spacing their starts within its actual bar range. For a
    // takes-only mix, use a single section spanning the transport duration.
    const sections = backing?.sections;
    const secondsPerBar = backing ? (60 * backing.meter[0]) / backing.bpm : 0;
    const starts = order.map((_, i) => {
      const fraction = i / order.length;
      if (!sections?.length || !backing) return fraction * playback.duration;
      const slot = fraction * sections.length;
      const index = Math.floor(slot);
      const start = sections[index]?.startBar ?? 0;
      const end = sections[index + 1]?.startBar ?? backing.bars;
      return (start + (slot - index) * (end - start)) * secondsPerBar;
    });
    let timer: ReturnType<typeof setTimeout>;
    function follow() {
      const now = transport.position();
      const next = starts.findIndex((start) => start > now);
      setLine(order[(next === -1 ? order.length : next) - 1] ?? null);
      const boundary = starts[next];
      if (boundary !== undefined) timer = setTimeout(follow, Math.max(20, (boundary - now) * 1000));
    }
    follow();
    return () => clearTimeout(timer);
  }, [order, backing, playback]);
  return playback.target?.kind === "mix" && !playback.loading ? line : null;
}
