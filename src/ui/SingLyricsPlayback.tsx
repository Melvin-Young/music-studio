import { type ReactNode, useEffect, useRef, useState } from "react";
import { transport } from "./audio/engine";
import { useTransport } from "./components/Dock";
import { SectionHeader } from "./components/SectionHeader";

export function SingLyricsPlayback({ children }: { children: ReactNode }) {
  const playback = useTransport();
  const target = playback.target?.kind === "song" ? playback.target : null;
  const [index, setIndex] = useState(0);
  const sheet = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (!target || playback.loading) return;
    const cues = target.cues.length
      ? target.cues
      : target.snapshot.order.map((lineId, i) => ({
          lineId,
          start: (i * playback.duration) / target.snapshot.order.length,
        }));
    let timer: ReturnType<typeof setTimeout>;
    function follow() {
      if (!target) return;
      const now = transport.position();
      const next = cues.findIndex((cue) => cue.start > now);
      const cue = cues[(next < 0 ? cues.length : next) - 1];
      setIndex(cue ? target.snapshot.order.indexOf(cue.lineId) : 0);
      if (next >= 0)
        timer = setTimeout(follow, Math.max(20, ((cues[next]?.start ?? now) - now) * 1000));
    }
    follow();
    return () => clearTimeout(timer);
  }, [target, playback.duration, playback.loading]);
  useEffect(() => {
    if (target?.snapshot.order[index])
      sheet.current?.querySelector('[aria-current="true"]')?.scrollIntoView({
        block: "nearest",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
  }, [index, target]);
  if (!target) return children;
  return (
    <div className="panel lyrics-panel">
      <SectionHeader
        title="Lyrics"
        detail={target.cues.length ? "Sung take" : "Sung take · estimated timing"}
      />
      <ol ref={sheet} className="lyric-sheet" aria-label="Lyrics">
        {target.snapshot.order.map((id, i) => (
          <li key={id} data-line-id={id} aria-current={i === index}>
            <div className="line-text">{target.snapshot.lines[id]?.text}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}
