import { describe, expect, it } from "vitest";
import { mulberry32 } from "./dsp.ts";
import type { PcmBuffer } from "./pcm.ts";
import { decodeWav, encodeWav, type WavBitDepth, WavParseError } from "./wav.ts";

const testSignal = (channels: number, frames: number): PcmBuffer => {
  const rand = mulberry32(7);
  return {
    sampleRate: 48000,
    channels: Array.from({ length: channels }, (_, c) => {
      const ch = Float32Array.from({ length: frames }, () => rand() * 2 - 1);
      ch[0] = 1;
      ch[1] = -1;
      ch[2] = c === 0 ? 0 : 0.5;
      return ch;
    }),
  };
};

const maxError = (a: PcmBuffer, b: PcmBuffer): number => {
  let max = 0;
  a.channels.forEach((ch, c) => {
    const other = b.channels[c];
    if (other === undefined) throw new Error(`missing channel ${c}`);
    ch.forEach((s, i) => {
      max = Math.max(max, Math.abs(s - (other[i] ?? Number.NaN)));
    });
  });
  return max;
};

const expectParseError = (bytes: Uint8Array, code: WavParseError["code"]) => {
  let caught: unknown = null;
  try {
    decodeWav(bytes);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(WavParseError);
  expect(caught).toMatchObject({ code });
};

describe("WAV round trip", () => {
  it.each([
    [16, 1 / 32768],
    [24, 1 / 8388608],
    [32, 0],
  ] as const)("%i-bit keeps every sample within one LSB", (bitDepth: WavBitDepth, lsb) => {
    const pcm = testSignal(2, 1000);
    const decoded = decodeWav(encodeWav(pcm, { bitDepth }));
    expect(decoded.sampleRate).toBe(48000);
    expect(decoded.channels).toHaveLength(2);
    expect(decoded.channels[0]).toHaveLength(1000);
    expect(maxError(pcm, decoded)).toBeLessThanOrEqual(lsb);
  });

  it("writes a canonical 16-bit PCM header", () => {
    const bytes = encodeWav(testSignal(1, 10), { bitDepth: 16 });
    const view = new DataView(bytes.buffer);
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(20);
  });

  it("skips unknown chunks, including odd-sized ones with a pad byte", () => {
    const pcm = testSignal(1, 50);
    const plain = encodeWav(pcm, { bitDepth: 16 });
    const list = new Uint8Array([0x4c, 0x49, 0x53, 0x54, 3, 0, 0, 0, 1, 2, 3, 0]);
    const bytes = new Uint8Array(plain.length + list.length);
    bytes.set(plain.subarray(0, 36));
    bytes.set(list, 36);
    bytes.set(plain.subarray(36), 36 + list.length);
    new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true);
    expect(maxError(pcm, decodeWav(bytes))).toBeLessThanOrEqual(1 / 32768);
  });
});

describe("decodeWav rejects bad input", () => {
  const valid = encodeWav(testSignal(2, 100), { bitDepth: 16 });

  it("rejects a truncated header", () => {
    expectParseError(valid.subarray(0, 8), "truncated");
    expectParseError(valid.subarray(0, 30), "truncated");
  });

  it("rejects truncated sample data", () => {
    expectParseError(valid.subarray(0, valid.length - 10), "truncated");
  });

  it("rejects files that are not RIFF/WAVE", () => {
    const notRiff = valid.slice();
    notRiff[0] = 0x58;
    expectParseError(notRiff, "not-riff");
    const notWave = valid.slice();
    notWave[8] = 0x41;
    expectParseError(notWave, "not-wave");
  });

  it("rejects sample formats it cannot decode", () => {
    const eightBit = valid.slice();
    const view = new DataView(eightBit.buffer);
    view.setUint16(34, 8, true);
    view.setUint16(32, 2, true);
    expectParseError(eightBit, "unsupported-format");
  });
});
