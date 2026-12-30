// ABOUTME: The Dev Labs look for both webviews: colours, fonts, buttons, fields, pills and rows, in one place.
// ABOUTME: No vscode import, so the tests can check the contrast and that no editor colour is in use.

/** The colours of one theme kind. The names are the CSS variables, without the dashes. */
const DARK = {
  background: "#0e0e10",
  panel: "#131316",
  card: "#1c1c1f",
  secondary: "#1f1f24",
  "table-head": "#232327",
  foreground: "#f4f3f1",
  muted: "#b9b6af",
  border: "#2b2b31",
  accent: "#f47c20",
  "accent-hover": "#ff9140",
  "accent-ink": "#ff9140",
  "accent-soft": "#f47c2024",
  "on-accent": "#0e0e10",
  focus: "#f47c20",
  // Only where they carry meaning, and always beside a word.
  success: "#5fd08a",
  danger: "#ff8a80",
  warning: "#f2c14e",
  selection: "#f47c20",
  "on-selection": "#0e0e10",
  shadow: "0 1px 2px #00000066",
};

type Tokens = Record<keyof typeof DARK, string>;

const LIGHT: Tokens = {
  background: "#f4f3f1",
  panel: "#ebe9e4",
  card: "#fffdfa",
  secondary: "#eceae6",
  "table-head": "#f4f2ee",
  foreground: "#0e0e10",
  muted: "#4b4a50",
  border: "#dcdad5",
  accent: "#f47c20",
  "accent-hover": "#d9660c",
  "accent-ink": "#ab4f08",
  "accent-soft": "#fdebdc",
  "on-accent": "#0e0e10",
  focus: "#ab4f08",
  success: "#17653a",
  danger: "#b3261e",
  warning: "#7a5200",
  selection: "#f47c20",
  "on-selection": "#0e0e10",
  shadow: "0 1px 2px #0e0e100f",
};

/** High contrast is for access, so it keeps the colours that VS Code gives it. The only place that uses them. */
const HIGH_CONTRAST: Tokens = {
  background: "var(--vscode-editor-background)",
  panel: "var(--vscode-editor-background)",
  card: "var(--vscode-editor-background)",
  secondary: "var(--vscode-editor-background)",
  "table-head": "var(--vscode-editor-background)",
  foreground: "var(--vscode-foreground)",
  muted: "var(--vscode-foreground)",
  border: "var(--vscode-contrastBorder, var(--vscode-foreground))",
  accent: "var(--vscode-button-background, var(--vscode-editor-background))",
  "accent-hover": "var(--vscode-button-hoverBackground, var(--vscode-editor-background))",
  "accent-ink": "var(--vscode-foreground)",
  "accent-soft": "var(--vscode-editor-background)",
  "on-accent": "var(--vscode-button-foreground)",
  focus: "var(--vscode-focusBorder)",
  success: "var(--vscode-gitDecoration-addedResourceForeground)",
  danger: "var(--vscode-errorForeground)",
  warning: "var(--vscode-editorWarning-foreground)",
  selection: "var(--vscode-editor-selectionBackground)",
  "on-selection": "var(--vscode-editor-selectionForeground, var(--vscode-foreground))",
  shadow: "none",
};

export const BRAND = { dark: DARK, light: LIGHT };

const declare = (tokens: Tokens): string =>
  Object.entries(tokens)
    .map(([name, value]) => `--${name}: ${value};`)
    .join(" ");

/**
 * VS Code puts the kind of the active theme on <body> before the first paint and changes it live. The colours are
 * on the root all the same, because the scrollbar of the page takes its colour from there.
 */
const COLOURS = `
  :root { color-scheme: dark; ${declare(DARK)}
          --field-border: color-mix(in srgb, var(--foreground) 20%, transparent);
          --hover: color-mix(in srgb, var(--foreground) 7%, transparent);
          --button-border: var(--border); --accent-border: transparent; }
  :root:has(> body.vscode-light) { color-scheme: light; ${declare(LIGHT)} }
  :root:has(> body.vscode-high-contrast), :root:has(> body.vscode-high-contrast-light) {
          ${declare(HIGH_CONTRAST)}
          --field-border: var(--border); --button-border: var(--border); --accent-border: var(--border); }
  :root:has(> body.vscode-high-contrast-light) { color-scheme: light; }`;

/**
 * The weights are light on purpose: 400 for all text and every value, 500 for buttons, table heads, labels and pills,
 * 600 for the title of the page only. Geist Mono looks heavier than Geist, so only a pill has it at 500.
 */
const CONTROLS = `
  html { scrollbar-width: thin; scrollbar-color: var(--field-border) transparent; }
  /* What gets the focus stops below the sticky header. Not on the page, which would jump on a click in the header. */
  main input, main button { scroll-margin-top: 160px; }
  body { margin: 0; padding: 0; background: var(--background); color: var(--foreground);
         font: 400 13px/1.5 var(--sans); text-rendering: optimizeLegibility;
         -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }
  button, input, select { text-rendering: inherit; }
  * { box-sizing: border-box; scrollbar-width: thin; }
  ::selection { background: var(--selection); color: var(--on-selection); }
  :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

  .header { position: sticky; top: 0; z-index: 1; background: var(--background);
            border-bottom: 1px solid var(--border); }
  .bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 12px 16px; }
  .bar .name { flex: 1 1 160px; min-width: 0; margin: 0; font-size: 16px; font-weight: 600;
               letter-spacing: -.02em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .strip { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 16px;
           background: var(--panel); border-top: 1px solid var(--border); }

  button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none;
           height: 32px; padding: 0 12px; border-radius: 6px; cursor: pointer; white-space: nowrap;
           font: 500 13px/1.5 var(--sans); letter-spacing: -.01em;
           color: var(--foreground); background: transparent; border: 1px solid var(--button-border);
           transition: background-color .12s, border-color .12s, transform .12s; }
  button:hover { border-color: color-mix(in srgb, var(--foreground) 40%, transparent); }
  button:active { transform: scale(.98); }
  button:disabled { opacity: .5; cursor: default; }
  button svg { width: 16px; height: 16px; flex: none; }
  button.primary { color: var(--on-accent); background: var(--accent); border-color: var(--accent-border); }
  button.primary:hover { background: var(--accent-hover); }
  button[aria-expanded=true], button[aria-pressed=true], button[aria-expanded=true]:hover,
  button[aria-pressed=true]:hover { color: var(--background); background: var(--foreground);
                                    border-color: var(--foreground); }
  button.danger { color: var(--danger); }
  button.icon { width: 32px; padding: 0; color: var(--muted); border-color: transparent; }
  button.icon:hover { color: var(--foreground); background: var(--hover); }

  .scope { display: inline-flex; gap: 2px; padding: 2px; border: 1px solid var(--field-border); border-radius: 8px; }
  .scope button { height: 26px; padding: 0 10px; }
  .scope button[aria-pressed=false] { font-weight: 400; color: var(--muted); border-color: transparent; }
  .scope button[aria-pressed=false]:hover { color: var(--foreground); background: var(--hover); }

  /* No ligatures and a zero with a slash, so that every character of a secret can be told apart. */
  input, code, .key, .when, .pill, .count, .summary { font-family: var(--mono); font-variant-ligatures: none;
           font-feature-settings: "zero"; font-variant-numeric: slashed-zero tabular-nums; }
  input, select { height: max(32px, var(--code-size) + 18px); min-width: 0; padding: 0 10px;
           font-size: var(--code-size); line-height: 1.5;
           color: var(--foreground); background: var(--background);
           border: 1px solid var(--field-border); border-radius: 6px; }
  input { width: 100%; }
  input:focus, select:focus { outline: 2px solid var(--focus); outline-offset: 2px; }
  input::placeholder { color: var(--muted); opacity: 1; }
  input[type=checkbox] { flex: none; width: 16px; height: 16px; margin: 0; padding: 0; accent-color: var(--accent); }
  select { font-family: var(--sans); font-size: 13px; cursor: pointer; }
  option { color: var(--foreground); background: var(--card); }

  .pill { display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border-radius: 999px;
          font-size: 12px; font-weight: 500; white-space: nowrap;
          color: var(--muted); border: 1px solid var(--field-border); }
  .hint { color: var(--muted); font-size: 12px; }

  main { padding: 16px; }
  .card { background: var(--card); border: 1px solid color-mix(in srgb, var(--border) 60%, transparent);
          border-radius: 12px; box-shadow: var(--shadow); }
  .empty { padding: 40px 24px; text-align: center; color: var(--muted); }

  table { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; }
  td, th { padding: 7px 16px; text-align: left; vertical-align: middle; }
  tr + tr td { border-top: 1px solid var(--border); }
  tr:hover td { background: color-mix(in srgb, var(--foreground) 3%, transparent); }
  tr:first-of-type > :first-child { border-top-left-radius: 11px; }
  tr:first-of-type > :last-child { border-top-right-radius: 11px; }
  tr:last-of-type > :first-child { border-bottom-left-radius: 11px; }
  tr:last-of-type > :last-child { border-bottom-right-radius: 11px; }
  .key { font-size: var(--code-size); line-height: 1.5; overflow-wrap: anywhere; }

  body.vscode-high-contrast .card { border-color: var(--border); }
  body.vscode-high-contrast button.icon { color: var(--foreground); border-color: var(--border); }
  body.vscode-high-contrast .scope button { border-color: var(--border); }
  body.vscode-high-contrast button:hover { outline: 1px dashed var(--focus); outline-offset: 1px; }
  body.vscode-high-contrast button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

  body.vscode-reduce-motion button { transition: none; }
  body.vscode-reduce-motion button:active { transform: none; }
  @media (prefers-reduced-motion: reduce) { button { transition: none; } button:active { transform: none; } }`;

export interface FontUris {
  sans: string;
  mono: string;
}

/** The shared part of the stylesheet. A page adds only the layout of its own parts. */
export function sharedStyles(fonts: FontUris): string {
  const face = (family: string, uri: string) =>
    `@font-face { font-family: "${family}"; src: url("${uri}") format("woff2"); font-weight: 100 900; }`;
  return `
  ${face("Shush Geist", fonts.sans)}
  ${face("Shush Geist Mono", fonts.mono)}
  /* The size of the text in the editor is a reading aid, not a colour: a larger one counts here too. */
  :root { --code-size: max(13px, var(--vscode-editor-font-size, 13px));
          --sans: "Shush Geist", system-ui, -apple-system, "Segoe UI", sans-serif;
          --mono: "Shush Geist Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
${COLOURS}
${CONTROLS}`;
}
