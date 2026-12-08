import { afterEach, expect, it, vi } from "vitest";
import {
  ensureAudioRunning,
  recordingAvailability,
  setCaptureSession,
  setPlaybackSession,
} from "./session.ts";

afterEach(() => {
  setCaptureSession(false);
  setPlaybackSession(false);
  vi.unstubAllGlobals();
});

it("distinguishes insecure and unsupported recording from a permission decision", () => {
  expect(recordingAvailability(false, false, false)).toContain("HTTPS");
  expect(recordingAvailability(true, false, true)).toContain("Safari");
  expect(recordingAvailability(true, true, true)).toBeNull();
});

it("uses the playback route without displacing punch-in capture", () => {
  const audioSession = { type: "auto" };
  vi.stubGlobal("navigator", { audioSession });
  setPlaybackSession(true);
  expect(audioSession.type).toBe("playback");
  setCaptureSession(true);
  expect(audioSession.type).toBe("play-and-record");
  setPlaybackSession(false);
  setPlaybackSession(true);
  expect(audioSession.type).toBe("play-and-record");
  setCaptureSession(false);
  expect(audioSession.type).toBe("playback");
  setPlaybackSession(false);
  expect(audioSession.type).toBe("auto");
});

it("waits for browser audio before scheduling, and surfaces an interrupted context", async () => {
  const ctx = {
    state: "suspended" as AudioContextState,
    resume: vi.fn(async () => {
      ctx.state = "running";
    }),
  };
  await ensureAudioRunning(ctx);
  expect(ctx.resume).toHaveBeenCalledOnce();
  await ensureAudioRunning(ctx);
  expect(ctx.resume).toHaveBeenCalledOnce();
  ctx.state = "suspended";
  ctx.resume.mockResolvedValue(undefined);
  await expect(ensureAudioRunning(ctx)).rejects.toThrow("Audio is paused");
});
