// Run with pnpm exec node public/taste/check-style.mjs from the workspace.
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const files = ["index.html", "direction.html", "round2.html", "r2.html", "r2.css"];
const sheets = [];
for (const file of files) {
  const source = await readFile(new URL(file, import.meta.url), "utf8");
  if (file.endsWith(".css")) sheets.push({ file, css: source });
  else
    for (const match of source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi))
      sheets.push({ file, css: match[1] });
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const { failures, colors, declarations } = await page.evaluate((sources) => {
    const swatch = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const failures = [];
    const palette = new Set();
    let declarations = 0;
    function inspectColor(file, property, token) {
      if (
        !CSS.supports("color", token) ||
        /^(currentcolor|inherit|initial|unset|revert|transparent)$/i.test(token)
      )
        return;
      // Use an opaque swatch: alpha compositing would round low-opacity channels.
      // Canvas normalizes modern CSS colour spaces and CSS named colours to sRGB.
      swatch.clearRect(0, 0, 1, 1);
      swatch.fillStyle = token;
      const normalized = swatch.fillStyle;
      const rgb = /^rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)/i.exec(normalized);
      if (rgb) swatch.fillStyle = `rgb(${rgb[1]} ${rgb[2]} ${rgb[3]})`;
      swatch.fillRect(0, 0, 1, 1);
      const [r, g, b] = Array.from(swatch.getImageData(0, 0, 1, 1).data, (x) => x / 255);
      const hi = Math.max(r, g, b),
        lo = Math.min(r, g, b),
        range = hi - lo,
        light = (hi + lo) / 2;
      const saturation = range ? range / (1 - Math.abs(2 * light - 1)) : 0;
      let hue =
        range === 0
          ? 0
          : 60 *
            (hi === r ? (g - b) / range : hi === g ? (b - r) / range + 2 : (r - g) / range + 4);
      hue = (hue + 360) % 360;
      palette.add(token);
      const cream = hue >= 15 && hue <= 50 && saturation > 0.15 && light >= 0.7 && light <= 0.97;
      const darkWarm = hue <= 40 && light < 0.25 && saturation > 0.08;
      const cyan = hue >= 170 && hue <= 200;
      const redTint = /^rgba/i.test(normalized) && r > g && r > b;
      const terracotta =
        hue >= 10 && hue <= 35 && saturation > 0.45 && light >= 0.25 && light <= 0.6;
      if (cream || darkWarm || cyan || redTint || terracotta) {
        failures.push(
          `${file} ${property}: ${token} (HSL ${hue.toFixed(1)}, ${(saturation * 100).toFixed(1)}%, ${(light * 100).toFixed(1)}%)`,
        );
      }
    }
    function inspect(sheet, file) {
      for (const rule of sheet.cssRules) {
        if (rule.cssRules) inspect(rule, file);
        if (!rule.style) continue;
        for (const property of rule.style) {
          declarations++;
          const value = rule.style.getPropertyValue(property);
          if ((property === "font-style" || property === "font") && /\bitalic\b/i.test(value))
            failures.push(`${file} ${property}: ${value}`);
          // Reject painted borders. Resets, focus outlines and border radii are allowed.
          if (
            /^border(?:-(?:top|right|bottom|left|block|inline)(?:-start|-end)?)?-(?:width|style)$/.test(
              property,
            ) &&
            !/^(?:0(?:px)?|none|hidden|initial|medium)$/.test(value)
          )
            failures.push(`${file} ${property}: ${value}`);
          const clean = value.replace(/url\([^)]*\)/gi, "");
          for (const token of clean.match(
            /#[\da-f]{3,8}\b|(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab|color)\([^()]*\)|\b[a-z]+\b/gi,
          ) ?? [])
            inspectColor(file, property, token);
        }
      }
    }
    for (const { file, css } of sources) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      inspect(sheet, file);
    }
    return { failures, colors: palette.size, declarations };
  }, sheets);
  if (failures.length) throw new Error([...new Set(failures)].join("\n"));
  console.log(
    `Both rounds passed: ${colors} CSS colors, ${declarations} declarations, no italics or divider borders.`,
  );
} finally {
  await browser.close();
}
