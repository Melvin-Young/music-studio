type SessionType = "auto" | "playback" | "play-and-record";

function setType(type: SessionType) {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (!session || session.type === type) return;
  try {
    session.type = type;
  } catch {
    // Optional enhancement. Older browsers still use their own audio routing.
  }
}

let capture = false;
let playback = false;

export function setCaptureSession(active: boolean) {
  capture = active;
  setType(capture ? "play-and-record" : playback ? "playback" : "auto");
}

export function setPlaybackSession(active: boolean) {
  playback = active;
  if (!capture) setType(playback ? "playback" : "auto");
}

export async function ensureAudioRunning(ctx: Pick<AudioContext, "state" | "resume">) {
  const isRunning = () => ctx.state === "running";
  if (isRunning()) return;
  await ctx.resume();
  if (!isRunning()) {
    throw new Error("Audio is paused by the browser. Return to this tab and tap Play again.");
  }
}

export function recordingAvailability(
  secure: boolean,
  canCapture: boolean,
  canRecord: boolean,
): string | null {
  if (!secure) return "Recording needs the secure HTTPS Studio link. You can still import audio.";
  if (!canCapture || !canRecord)
    return "This browser cannot record here. Open the secure Studio link in Safari or import audio.";
  return null;
}
