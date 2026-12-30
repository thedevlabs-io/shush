// ABOUTME: Keeps the look from drifting: readable contrast, no colour of the editor's theme outside high contrast,
// ABOUTME: and a CSP that lets in nothing but the fonts. Run with `npm test`, from the root of the repo.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { BRAND, sharedStyles } from "./style";
import { contentSecurityPolicy } from "./webview";

type Rgb = [number, number, number];

/** A colour as it shows on `under`, when it lets a part of that through. */
function rgb(hex: string, under: Rgb = [0, 0, 0]): Rgb {
  const [r = 0, g = 0, b = 0, a = 255] = (hex.slice(1).match(/../g) ?? []).map((pair) => parseInt(pair, 16));
  const mix = (over: number, below: number) => below + (over - below) * (a / 255);
  return [mix(r, under[0]), mix(g, under[1]), mix(b, under[2])];
}

function luminance(colour: Rgb): number {
  const [r = 0, g = 0, b = 0] = colour.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

for (const [mode, t] of Object.entries(BRAND)) {
  test(`text is readable in the ${mode} look (WCAG AA, 4.5)`, () => {
    const pairs: [string, string, string?][] = [
      ...[t.background, t.panel, t.card, t["table-head"]].flatMap((surface): [string, string][] => [
        [t.foreground, surface],
        [t.muted, surface],
      ]),
      [t.background, t.foreground],
      [t["on-accent"], t.accent],
      [t["on-accent"], t["accent-hover"]],
      [t["on-selection"], t.selection],
      [t["accent-ink"], t["table-head"]],
      [t["accent-ink"], t["accent-soft"], t.card],
      [t["accent-ink"], t["accent-soft"], t["table-head"]],
      [t.success, t.card],
      [t.danger, t.card],
      [t.danger, t.panel],
      [t.warning, t.panel],
    ];
    for (const [text, surface, under] of pairs) {
      const ratio = contrast(rgb(text), rgb(surface, under ? rgb(under) : undefined));
      if (process.env.SHOW_CONTRAST) {
        console.warn(`${mode} ${text} on ${surface}${under ? ` over ${under}` : ""}: ${ratio.toFixed(2)}`);
      }
      assert.ok(ratio >= 4.5, `${text} on ${surface} is ${ratio.toFixed(2)}`);
    }
  });

  test(`the focus ring stands out in the ${mode} look (3.0)`, () => {
    for (const surface of [t.background, t.panel, t.card, t["table-head"]]) {
      assert.ok(contrast(rgb(t.focus), rgb(surface)) >= 3, `${t.focus} on ${surface}`);
    }
  });
}

/** Words that can stand beside a variable in a colour, border or shadow. */
const NEUTRAL = new Set(["transparent", "currentColor", "none", "inherit", "solid", "dashed", "color-mix", "in", "srgb"]);

/** The declarations that name a colour instead of a variable. */
function ownColours(css: string): string[] {
  const rules = css.replace(/\/\*[^]*?\*\//g, "").replace(/\$\{[^}]*\}/g, "");
  const colour = /(?<![-\w])(?:color|background|border|outline|box-shadow|accent-color|scrollbar-color|fill|stroke)(?:-(?!radius|spacing|collapse|offset)[a-z]+)*\s*:\s*([^;}]+)/g;
  return [...rules.matchAll(colour)]
    .filter(([, value = ""]) => {
      const rest = value.replace(/var\(--[\w-]+\)/g, "").replace(/-?[\d.]+(?:px|%)?(?![\w])/g, "");
      return rest.includes("#") || (rest.match(/[a-z][\w-]*/gi) ?? []).some((word) => !NEUTRAL.has(word));
    })
    .map(([declaration]) => declaration);
}

test("a colour that is not a variable is found", () => {
  for (const css of ["color: blue;", "background: #fff}", "border-top: 1px solid hsl(1 2% 3%);", "background: linear-gradient(#fff, #000)"]) {
    assert.equal(ownColours(`a { ${css}`).length, 1, css);
  }
  assert.deepEqual(ownColours("a { border: 1px solid var(--border); border-radius: 6px; background: none; }"), []);
});

test("the colours of the editor's theme are used in high contrast only", () => {
  const all = sharedStyles({ sans: "sans", mono: "mono" });
  const css = all.replace(/:root:has\(> body\.vscode-high-contrast\), [^{]*\{[^}]*\}/, "");
  assert.ok(all.includes("--vscode-button-background") && css.length < all.length);
  // The size of the text is a reading aid, not a colour.
  assert.deepEqual([...new Set(css.match(/--vscode-[\w-]+/g))], ["--vscode-editor-font-size"]);
  const controls = css.slice(css.indexOf("html {"));
  assert.deepEqual(ownColours(controls), []);
  assert.match(controls, /button\.primary \{ color: var\(--on-accent\); background: var\(--accent\);/);

  const sources = readdirSync("src").filter((file) => file !== "style.ts" && !file.endsWith(".test.ts"));
  assert.ok(sources.includes("historyPanel.ts"));
  for (const file of sources) {
    const source = readFileSync(`src/${file}`, "utf8");
    assert.doesNotMatch(source, /--vscode-/, `${file} uses a colour of the theme`);
    if (source.includes("<style>")) {
      assert.match(source, /<style>\$\{sharedStyles\(/, `${file} does not use the shared styles`);
      const own = source.slice(source.indexOf("<style>"), source.indexOf("</style>"));
      assert.deepEqual(ownColours(own), [], `${file} has a colour of its own`);
    }
  }
});

test("the CSP lets in the nonced script, inline styles and the fonts, and nothing else", () => {
  assert.equal(
    contentSecurityPolicy("abc", "https://fonts.example"),
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-abc'; font-src https://fonts.example"
  );
});
