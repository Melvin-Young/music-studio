import type { PcmBuffer } from "./pcm.ts";

export type WavParseErrorCode =
  | "truncated"
  | "not-riff"
  | "not-wave"
  | "missing-fmt"
  | "missing-data"
  | "unsupported-format"
  | "invalid-format";

export class WavParseError extends Error {
  readonly code: WavParseErrorCode;

  constructor(code: WavParseErrorCode, message: string) {
    super(message);
    this.name = "WavParseError";
    this.code = code;
  }
}

export type WavBitDepth = 16 | 24 | 32;

const FORMAT_PCM = 1;
const FORMAT_FLOAT = 3;
const FORMAT_EXTENSIBLE = 0xfffe;

interface SampleCodec {
  formatTag: number;
  bytes: number;
  read(view: DataView, offset: number): number;
  write(view: DataView, offset: number, sample: number): void;
}

const clampUnit = (x: number): number => Math.max(-1, Math.min(1, x));

/** Integer formats scale by 2^(bits-1) both ways, so a round trip is off by at most one LSB. */
const CODECS: Record<WavBitDepth, SampleCodec> = {
  16: {
    formatTag: FORMAT_PCM,
    bytes: 2,
    read: (view, offset) => view.getInt16(offset, true) / 32768,
    write: (view, offset, sample) =>
      view.setInt16(offset, Math.min(32767, Math.round(clampUnit(sample) * 32768)), true),
  },
  24: {
    formatTag: FORMAT_PCM,
    bytes: 3,
    read: (view, offset) =>
      (view.getUint8(offset) |
        (view.getUint8(offset + 1) << 8) |
        (view.getInt8(offset + 2) << 16)) /
      8388608,
    write: (view, offset, sample) => {
      const v = Math.min(8388607, Math.round(clampUnit(sample) * 8388608));
      view.setUint8(offset, v & 0xff);
      view.setUint8(offset + 1, (v >> 8) & 0xff);
      view.setUint8(offset + 2, (v >> 16) & 0xff);
    },
  },
  32: {
    formatTag: FORMAT_FLOAT,
    bytes: 4,
    read: (view, offset) => view.getFloat32(offset, true),
    write: (view, offset, sample) => view.setFloat32(offset, sample, true),
  },
};

const HEADER_BYTES = 44;

export const encodeWav = (pcm: PcmBuffer, options: { bitDepth: WavBitDepth }): Uint8Array => {
  const codec = CODECS[options.bitDepth];
  const channelCount = pcm.channels.length;
  const frames = pcm.channels[0]?.length ?? 0;
  const blockAlign = channelCount * codec.bytes;
  const dataBytes = frames * blockAlign;
  const bytes = new Uint8Array(HEADER_BYTES + dataBytes);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, codec.formatTag, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, pcm.sampleRate, true);
  view.setUint32(28, pcm.sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, options.bitDepth, true);
  ascii(36, "data");
  view.setUint32(40, dataBytes, true);
  pcm.channels.forEach((ch, c) => {
    let offset = HEADER_BYTES + c * codec.bytes;
    for (let i = 0; i < frames; i++) {
      codec.write(view, offset, ch[i] ?? 0);
      offset += blockAlign;
    }
  });
  return bytes;
};

interface Format {
  codec: SampleCodec;
  channels: number;
  sampleRate: number;
  blockAlign: number;
}

const parseFmt = (view: DataView, offset: number, size: number): Format => {
  if (size < 16) throw new WavParseError("invalid-format", `fmt chunk is ${size} bytes`);
  let tag = view.getUint16(offset, true);
  const channels = view.getUint16(offset + 2, true);
  const sampleRate = view.getUint32(offset + 4, true);
  const blockAlign = view.getUint16(offset + 12, true);
  const bits = view.getUint16(offset + 14, true);
  if (tag === FORMAT_EXTENSIBLE) {
    if (size < 40) throw new WavParseError("invalid-format", "extensible fmt chunk too short");
    tag = view.getUint16(offset + 24, true);
  }
  const codec =
    tag === FORMAT_PCM && (bits === 16 || bits === 24)
      ? CODECS[bits]
      : tag === FORMAT_FLOAT && bits === 32
        ? CODECS[32]
        : null;
  if (codec === null) {
    throw new WavParseError("unsupported-format", `format ${tag} at ${bits} bits is not supported`);
  }
  if (channels === 0 || sampleRate === 0 || blockAlign !== channels * codec.bytes) {
    throw new WavParseError(
      "invalid-format",
      `inconsistent fmt: ${channels} channels, ${sampleRate} Hz, block ${blockAlign}`,
    );
  }
  return { codec, channels, sampleRate, blockAlign };
};

export const decodeWav = (bytes: Uint8Array): PcmBuffer => {
  if (bytes.length < 12) throw new WavParseError("truncated", `only ${bytes.length} bytes`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) =>
    String.fromCharCode(
      bytes[offset] ?? 0,
      bytes[offset + 1] ?? 0,
      bytes[offset + 2] ?? 0,
      bytes[offset + 3] ?? 0,
    );
  if (tag(0) !== "RIFF") throw new WavParseError("not-riff", "missing RIFF signature");
  if (tag(8) !== "WAVE") throw new WavParseError("not-wave", "RIFF form is not WAVE");

  let format: Format | null = null;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (body + size > bytes.length) {
      throw new WavParseError("truncated", `chunk "${id}" claims ${size} bytes past end of file`);
    }
    if (id === "fmt ") format = parseFmt(view, body, size);
    if (id === "data") {
      if (format === null) throw new WavParseError("missing-fmt", "data chunk before fmt chunk");
      const { codec, channels: count, sampleRate, blockAlign } = format;
      const frames = Math.floor(size / blockAlign);
      const channels = Array.from({ length: count }, () => new Float32Array(frames));
      channels.forEach((ch, c) => {
        let at = body + c * codec.bytes;
        for (let i = 0; i < frames; i++) {
          ch[i] = codec.read(view, at);
          at += blockAlign;
        }
      });
      return { sampleRate, channels };
    }
    offset = body + size + (size % 2);
  }
  throw new WavParseError(format === null ? "missing-fmt" : "missing-data", "no audio data found");
};
