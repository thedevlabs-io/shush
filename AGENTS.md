# Agent notes

## What this is

Shush is a VS Code extension (publisher `thedevlabs-io`) that opens secret files
— `.env`, `.dev.vars`, JSON configs — in a **redacted custom editor**: keys stay
visible, values are masked as password fields until revealed. The point is that
secrets never render on screen during calls or screen shares.

## Architecture

All source files are in `src/`, bundled by esbuild into a single CJS file.

- **`extension.ts`** — activation and the pattern-matching orchestration layer.
  Registers the custom editor and five commands (`shush.protectActiveFile`,
  `shush.openConfig`, `shush.openAsText`, `shush.toggleHistory`,
  `shush.clearHistory`). Owns the tab-swap logic. While the redacted editor is
  open there is no `activeTextEditor`: ask `activeFile()` for the file.
- **`config.ts`** — `ConfigStore`: merges `shush.patterns` from settings with the
  `patterns` of each workspace folder's `.shushrc.json`. A mistake in that file is
  reported, and **it must never empty the patterns or be written over**: both
  take protection away. File access is passed in, so it is unit-tested.
- **`redactedEditor.ts`** — the `RedactedEnvEditorProvider`
  (`CustomTextEditorProvider`). Parses the document, renders a webview of
  key/value rows, and writes edits back via `WorkspaceEdit`. Contains the
  webview's HTML and JS inline in `html()`, and the CSS of its own layout.
- **`history.ts`** — `HistoryStore`, the opt-in snapshot store. Snapshots go into
  `context.secrets` (`SecretStorage`), one JSON bucket per file keyed by a sha256
  of the URI, plus an index key so "clear all" can find every bucket. **Never
  write history to disk or into the workspace** — that would put secrets
  somewhere git can reach them, which is the whole thing this extension prevents.
  `shush.history.enabled` / `maxVersions` are `application`-scoped on purpose: a
  workspace must not be able to enable secret retention for a teammate.
- **`historyPanel.ts`** — the separate tab that shows one stored version, or a
  key-level diff of two. A webview, **never `vscode.diff`** — the built-in diff
  editor is a plain text editor and would print both versions of every secret.
  One panel per file, reused; `closeAll()` runs on any purge so a tab can't
  outlive the data behind it.
- **`diff.ts`** — pure key-level comparison (`added`/`removed`/`changed`/
  `unchanged`), keyed by env name or JSON path.
- **`rows.ts`** — the rows of a file in either format, and the change an edited
  row makes. Every edit passes `changeFor`, which checks it against what the
  person saw. Pure and unit-tested, like the two files it uses:
- **`envFile.ts`**, **`jsonFile.ts`** — an env or JSON file as rows, and each edit
  or addition as a change of only the characters it concerns.
- **`model.ts`** — pure helpers (the row type, env key validation, value
  sanitising, snapshot id/pruning) with no `vscode` import, so `npm test` can
  bundle and run them under `node:test`.
- **`search.ts`** — the find bar's row filter (`filterRows`): matches a query
  against keys, values or both, keeps a matching leaf's ancestor containers and a
  matching container's subtree. Pure and `vscode`-free so it is unit-tested, and
  the webview embeds `filterRows.toString()` instead of holding a second copy —
  which is why the function must stay self-contained (no imports, no outside
  references) and why `html()` binds it to a `const` (the minified build renames
  the declaration).
- **`webview.ts`** — what both webviews share: the per-render script nonce, the
  Content Security Policy, the addresses of the fonts and the icons.
- **`style.ts`** — the look of both webviews: colours, fonts, buttons, fields,
  pills and rows. See "The look" below.
- **`glob.ts`** — a hand-rolled minimal glob matcher (`**`, `*`, `?` only) for the
  user patterns, and `basename`. No external glob dependency.

### Two protection mechanisms — this is the key design distinction

1. **Built-in patterns** (`.env`, `.env.*`, `*.env`, `.dev.vars`, `.dev.vars.*`)
   are declared as the custom editor's `selector` in `package.json`. VS Code
   opens these in the redacted editor **by default, with zero flash**.
2. **User patterns** (`.shushrc.json` + `shush.patterns` setting) cannot be
   registered as a static file association at runtime — a VS Code limitation.
   Instead `extension.ts` watches open tabs (`onDidChangeTabs`) and *swaps* a
   matching plain-text tab into the redacted editor via
   `vscode.openWith`. This means a **brief flash of raw content is possible**
   for these files. Keep this trade-off in mind; it's documented in the README
   and is intentional.

`textAllowed` (a URI set) tracks files the user explicitly reopened as plain
text via `shush.openAsText`, so the swap logic leaves them alone. `inFlight`
guards against re-entrant swaps.

### Editor parsing model (`rows.ts`)

- **Format detection** by `languageId` / `.json` extension, else treated as env.
- **An edit names its row by id and says what the row showed** (`shown`). When the
  file changes on disk, the webview draws its rows again and commits the field that
  is being typed in, so an edit can arrive for a file that moved on. An edit is
  refused, with a message, when its row now shows something else.
- **A value with several lines is not editable**: an `<input>` drops line breaks.
- **env** (`envFile.ts`): an id is the name plus its place among equal names. A
  value in quotes ends at its closing quote, as in dotenv, and a pasted PEM block
  at its `-----END` line. **Never read an env file line by line**: the last line of
  a key looks like `NAME=` and would show as a name.
- **JSON** (`jsonFile.ts`): read into nodes with their offsets in the text.
  Containers become header rows. A value's id is its path as JSON plus its place
  among equal paths, so a key can hold a dot. An edit keeps the type of the value
  (number/boolean/null) when the typed text allows it. **Never write parsed JSON
  back:** `JSON.stringify` rounds long numbers. `JSON.rawJSON` would not, but the
  server of VS Code 1.85, the oldest version we support, runs on Node 18, which
  does not have it. Unparseable JSON is masked as one block without an id and is
  **not editable**.

Find (`Cmd/Ctrl+F`) filters entirely inside the webview — the rows are already
there, and matching a value never posts it back or unmasks it. Only the key name
is highlighted; the value stays a password field. Scope and case sensitivity are
kept in the webview's own `setState`.

Adding a value uses VS Code input boxes rather than webview fields so the value
prompt can be `password: true`. Env values are run through `sanitizeEnvValue` on
both edit and add — a raw newline would otherwise inject extra variables.

The webview communicates over `postMessage`: `ready`/`edit`/`openText`/`add`/
`toggleHistory`/`versions`/`diffVersion`/`restoreVersion`/`clearHistory` from the
webview, `load` (rows) and `versions` (timestamps only, never content) from the
extension. The history tab gets its rows in its HTML and sends `select` and
`restore`. Stored versions go through the same parser as the live file, and their
values are masked like the live ones. A strict CSP with a per-render nonce guards
both inline scripts.

### The look (`style.ts`)

**The owner decided (December 2026) that both webviews follow The Dev Labs look, the
colours and controls of the logo and of thedevlabs.io, and not the editor's theme.**
Don't turn this back into theme colours.

- Colours come from the variables in `style.ts` and nowhere else. A webview adds only
  the layout of its own parts. `style.test.ts` checks this, the contrast, and
  every weight and size.
- **Light or dark follows the kind of the active theme**, from the class VS Code puts
  on `<body>`, live. Never the setting of the OS.
- **High contrast keeps VS Code's own colours**, with visible borders. That is for
  access. The size of the editor's text counts in every theme, for the same reason.
- One orange button per area, for its main action. Text on orange is `#0e0e10`, never
  white. Red, green and amber only where they mean something, next to a word.
- **The text is light, by the owner's choice.** 400 for all text, names and values, 500
  for buttons, table heads, labels and pills (400 for the choices that are not selected), 600 for the title only, never more. The
  base size is 13px. Separate things with the muted colour or space, not with weight.
- **A mask never depends on a font or on CSS.** A masked field is a password field and
  a masked cell of the history tab holds dots, so nothing shows while a font loads or
  the theme changes. A revealed value has a slashed zero and no ligatures.
- The fonts are Geist and Geist Mono, from the `@fontsource-variable` packages.
  `scripts/copy-fonts.mjs` puts them and their licence (OFL) in `dist/fonts` during the
  build. That folder is the only one the webviews may read.
- The icon is `media/logo.svg`, drawn as paths. After a change, export it to
  `media/icon.png` at 256x256.
- Menus, input boxes, notifications and the list of a dropdown belong to VS Code or to
  the OS. Never write to the user's settings to colour them.

## Build and test

```bash
npm install
npm run build      # bundle to dist/extension.js
npm run lint
npm test
npm run package    # a .vsix, after lint, tests and build
```

**F5** in VS Code starts an Extension Development Host.

`npm run package` needs Node 22 or later. The `overrides` entry in `package.json`
gives `@vscode/vsce` a minimatch without known vulnerabilities. Remove it when the
`vsce` release in use asks for minimatch 11 itself.

## Conventions specific to this repo

- **This repo is public.** Everything in it, commits and pull requests included, can
  be read by anyone: no real secrets, personal addresses, local paths or names of
  private repos, and only invented values in tests and screenshots.
- `README.md` is the Marketplace page. Links to this repo work there, as full
  addresses: `vsce` stops at a relative link or picture, because the manifest names
  no `repository`.
- Source files start with a 2-line `ABOUTME:` comment.
- No runtime dependencies — only dev tooling (esbuild, typescript, types, fonts). Keep
  it that way; the glob matcher is deliberately in-house to avoid a dependency.
- `dist/extension.js` is the shipped artifact (referenced by `main`); rebuild
  before packaging (`vscode:prepublish` handles this).
- When changing built-in file coverage, update **both** the `customEditors`
  selector in `package.json` and the README's "Protected files" list.

## User Preference
- never commit to main — always build first (`npm run build`), verify the extension works,
  then push feature branch and create a PR.
- always review changes before committing with sub agent out of the context agent for skeptical eyes.
- push back on requests that are not in the scope of the extension, or that are not aligned with the
  purpose of the extension.
- document all changes with a clear description of the change, the reason for the change,
  and the impact of the change. Maintain a changelog for all changes made to the extension.
