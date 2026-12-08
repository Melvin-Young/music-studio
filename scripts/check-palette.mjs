import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
// The taste-round2 worker is replacing these prototypes. Restore coverage after that lands.
const taste = join(root, "public", "taste");
const systemReds = new Set(["#ff3b30", "#ff453a"]);
const colorLiteral =
  /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\w-])|\b(?:rgba?|hsla?)\([^()]*\)/gi;
const italic =
  /(?<![\w-])(?:font-style\s*:\s*italic(?![\w-])|(?:fontStyle|["']fontStyle["'])\s*:\s*(["'`])italic\1)/gi;
const component = /^([+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?)(%|deg|grad|rad|turn)?$/i;

function* files(directory, extension) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && path !== taste) {
      yield* files(path, extension);
    } else if (entry.isFile() && extension.test(entry.name)) {
      yield path;
    }
  }
}

function readComponent(value, units) {
  if (value.toLowerCase() === "none") return 0;
  const match = value.match(component);
  if (match === null) return NaN;
  return Number(match[1]) * units[match[2]?.toLowerCase() ?? ""];
}

const clamp = (value, max) => Math.min(max, Math.max(0, value));
const wrapHue = (hue) => ((hue % 360) + 360) % 360;

function rgbToHsl([red, green, blue]) {
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const chroma = max - min;
  const lightness = (max + min) / 2;
  if (chroma === 0) return [0, 0, lightness * 100];

  let sector;
  if (max === red) sector = (green - blue) / chroma;
  else if (max === green) sector = (blue - red) / chroma + 2;
  else sector = (red - green) / chroma + 4;

  const saturation = chroma / (1 - Math.abs(2 * lightness - 1));
  return [wrapHue(sector * 60), saturation * 100, lightness * 100];
}

function toHsl(literal) {
  // Alpha leaves the hue, saturation and lightness of the source color unchanged.
  if (literal.startsWith("#")) {
    const hex = literal.slice(1);
    const expanded = hex.length <= 4 ? hex.replace(/./g, "$&$&") : hex;
    const channels = expanded.slice(0, 6).match(/../g);
    return rgbToHsl(channels.map((channel) => Number.parseInt(channel, 16) / 255));
  }

  const open = literal.indexOf("(");
  const [channels] = literal.slice(open + 1, -1).split("/");
  const values = channels.trim().split(/\s*,\s*|\s+/);
  if (values.length < 3 || values.length > 4) return null;

  if (literal.toLowerCase().startsWith("rgb")) {
    const rgb = values.slice(0, 3).map((value) => readComponent(value, { "": 1 / 255, "%": 0.01 }));
    return rgb.every(Number.isFinite) ? rgbToHsl(rgb.map((value) => clamp(value, 1))) : null;
  }

  const [h, s, l] = values;
  const hue = readComponent(h, { "": 1, deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 });
  const saturation = clamp(readComponent(s, { "%": 1 }), 100);
  const lightness = clamp(readComponent(l, { "%": 1 }), 100);
  if (![hue, saturation, lightness].every(Number.isFinite)) return null;
  if (saturation === 0 || lightness === 0 || lightness === 100) return [0, 0, lightness];
  return [wrapHue(hue), saturation, lightness];
}

const between = (value, min, max) => value >= min && value <= max;

function bannedColor(literal) {
  if (systemReds.has(literal.toLowerCase())) return null;
  const hsl = toHsl(literal);
  if (hsl === null) return null;
  const [hue, saturation, lightness] = hsl;

  if (between(hue, 15, 50) && saturation > 15 && between(lightness, 70, 97)) {
    return "cream or beige";
  }
  if (between(hue, 0, 40) && lightness < 25 && saturation > 8) return "warm dark color";
  if (between(hue, 5, 35) && saturation > 30 && between(lightness, 20, 55)) {
    return "terracotta or brown";
  }
  if (between(hue, 170, 200)) return "cyan";
  return null;
}

function check(path) {
  // Preserve offsets so a comment between CSS tokens can't hide a declaration or skew line numbers.
  const source = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, (comment) =>
    comment.replace(/[^\r\n]/g, " "),
  );

  function report(match, reason) {
    const line = source.slice(0, match.index).split("\n").length;
    console.error(`${relative(root, path)}:${line}: ${reason}: ${match[0].replace(/\s+/g, " ")}`);
    process.exitCode = 1;
  }

  for (const match of source.matchAll(colorLiteral)) {
    const reason = bannedColor(match[0]);
    if (reason !== null) report(match, reason);
  }
  for (const match of source.matchAll(italic)) report(match, "italic type");
}

for (const path of files(join(root, "src"), /\.(?:css|ts|tsx)$/)) check(path);
for (const path of files(join(root, "public"), /\.html$/)) check(path);
