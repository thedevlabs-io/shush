# Changelog

All notable changes to Shush are documented here. This project follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.5.0] - 2026-12-30

### Changed

- **The redacted editor and the history tab have The Dev Labs look.** Colours,
  buttons, fields, fonts and the icon now match thedevlabs.io.
  - **Why:** the screens took their colours from the theme of the editor, so the
    main buttons were blue in many themes and Shush looked different everywhere.
  - **Impact:** the screens no longer take the colours of your theme. They still
    follow it from light to dark, as it changes. **High-contrast themes keep
    their own colours.** Commands, settings, stored versions and the way values
    are masked are as before.
- **Revealed values are easier to read.** They are in Geist Mono, with a slashed
  zero and without ligatures, so `0` and `O`, and `1`, `l` and `I`, can be told
  apart. The history tab shows a long value or a key over several lines in full.
  - **Impact:** the fonts are part of the extension. Nothing is downloaded, and a
    value is masked before, while and after they load.
- **Long names and narrow editors work.** A long name wraps instead of pushing its
  value off the screen, and in a narrow editor the value goes below the name.
- **A new icon.** The last dot of "sh..." almost touched the edge of the tile, and the
  letters depended on a font on your computer. The new one is centred, drawn as
  shapes and readable at small sizes.

### Fixed

- **A secrets file that was already open no longer stays open as text.** A `.env`
  file that VS Code opened before it knew Shush showed all of its values until you
  closed it.
  - **Why:** VS Code opens files without waiting for its extensions. This happened
    right after installing Shush, and when VS Code started with it for the first time.
    Shush only looked at open files that matched your own patterns.
  - **Impact:** when Shush starts, it moves open `.env` and `.dev.vars` files to the
    redacted editor, also in tabs behind others. The raw file can still show for a
    moment before that, and the README now says when. Unsaved changes are kept.
- **The text tab closes after a file moved to the redacted editor.** Before, the tab
  with the raw file could stay behind it for files that match your own patterns.
- **VS Code no longer says "There are multiple default editors available"** when you
  open a `.env` file.
  - **Why:** two of the patterns of Shush matched that name, and VS Code took them for
    two editors.
  - **Impact:** one pattern covers the same files as before.
- **The history tab shows a single version again.** With **From** set to *Nothing*,
  it said "Nothing changed between these versions" and listed no keys.
- **The history texts are true for VS Code in the browser.** They named the credential
  store of your OS, but there the snapshots stay in the storage of that one browser.
  - **Impact:** the dialog, the history panel, the setting and the README say so. When
    nothing is stored, Shush no longer offers to delete snapshots or says that it did.
- **Shush says so when stored versions could not be deleted**, instead of reporting
  success while the credential store can't be read.

### Internal

- `style.ts` holds the look of both webviews, and `style.test.ts` checks the
  contrast, the weight and the size of the text, and that no colour of the theme
  is used outside high contrast.
- The Content Security Policy also allows the extension's own fonts, and the
  webviews can read only the folder of those fonts.
- `.env` and `.dev.vars` files stay out of the package at any depth.
- `builtIn.ts` holds the pattern of the built-in files, with a test for each name and
  one that compares it with `package.json`. `swap.ts` holds the rules for moving an open
  file, with tests.

## [0.4.2] - 2026-12-30

### Security

- **The tools that build Shush no longer have known vulnerabilities.**
  `npm audit` reported 29 packages (1 critical, 15 high, 13 moderate) and now
  reports none.
  - **Why:** all of them were development tools: the packager, the bundler and
    the linter. Shush has no runtime dependencies, so none of that code was ever
    in the extension. **Earlier versions did not expose you to them.**
  - **Impact:** Shush works as before. The new bundler writes the same code in a
    slightly different form.

### Internal

- `@vscode/vsce` 3 to 4, which replaced or dropped cheerio, glob, markdown-it
  and keytar and asks for Node 22 or later. `esbuild` 0.20 to 0.28,
  `typescript-eslint` 8.66 to 8.77, and the affected indirect packages to their
  fixed versions. The development install went from 416 to 274 locked packages.
- An `overrides` entry gives `@vscode/vsce` minimatch 11, because its newest
  release still asks for version 10, which has no fix. It selects the same files
  for the package.

## [0.4.1] - 2026-12-28

### Fixed

- **An edit in a JSON file changes only that value.** Before, Shush read the
  file and wrote all of it again.
  - **Why:** a long number anywhere in the file came out rounded
    (`1234567890123456789` became `1234567890123456800`), `1.0` became `1`, and
    the last line break was lost.
  - **Impact:** the rest of the file, its formatting included, stays as it is.
    The same is true for **+ Add value**. Long numbers show exactly as they are
    in the file.
- **A JSON key with a dot in its name can be edited.** Before, an edit of
  `"smtp.password"` changed `password` inside `smtp` instead, or was lost
  without a word when there was no `smtp`.
  - **Impact:** the history tab writes such a key as `["smtp.password"]`, so
    the two are told apart there too.
- **A private key over several lines is one masked row.** Shush read such a
  file line by line.
  - **Why:** the last line of a key often looks like `NAME=`, so a part of the
    key was on screen as the name of a variable. An edit of the key changed its
    first line and left the others in the file.
  - **Impact:** a value in quotes ends at its closing quote, as in dotenv. A key
    or certificate pasted without quotes ends at its `-----END` line. A value
    with several lines can be revealed, but not edited in its field, in JSON
    files too: the field holds one line and would drop the line breaks.
- **A typed value can't land on another key.** When another program changed the
  file while you typed, Shush wrote the value to the line it had before.
  - **Impact:** an edit goes to its key, also when the lines moved. When the
    value of that key changed or is gone, Shush says so and saves nothing.
- **Reopen Active File as Plain Text works from the Command Palette.** While the
  redacted editor was open, the command did nothing.
  - **Impact:** it opens the file of the active tab as text. With no file open,
    it says so.
- **The links for help lead somewhere.** The Marketplace page sent people to a
  private repository, and its logo was missing for the same reason.
  - **Impact:** the links go to thedevlabs.io, and bugs to its contact page.
- **A mistake in `.shushrc.json` no longer takes the protection away.** One
  comma too many was enough: Shush ignored the file without a word, and
  **Protect Active File** then wrote a new one over it.
  - **Impact:** Shush reports the mistake and keeps the patterns it read before.
    Protect Active File adds nothing until the file is fixed, and it keeps other
    keys in the file.

### Changed

- **The editor and the history tab follow the VS Code theme more closely.**
  Secondary text uses the theme's description colour instead of reduced
  opacity. Buttons, inputs and dropdowns use the theme's hover, focus and
  border colours. The diff tags (added, removed, changed) are outlined in the
  git decoration colours instead of filled with fixed white or black text.
  Pressed toggles get an outline in high-contrast themes.
  - **Why:** reduced opacity and fixed colours lost contrast in light and
    high-contrast themes.
  - Icon buttons (reveal, close) use the toolbar hover style and have
    accessible labels that say what a click does ("Show value",
    "Hide value"). Find and History report their open state to screen readers.
  - The version list uses the same short date format as the history tab.
  - **Impact:** visual only. Values are masked exactly as before.
- **Commands are grouped under a Shush category with title-case names**, for
  example **Shush: Toggle Version History** and
  **Shush: Delete All Stored Version History**. The command IDs are the same,
  so keybindings keep working.
- **Settings descriptions are rewritten** and shown in a fixed order.
  `shush.history.maxVersions` is now an integer setting, so the Settings editor
  refuses fractions.
- **Marketplace listing:** new display name and description, more keywords and
  a gallery banner. The README is rewritten for new users, with command and
  setting tables.

### Internal

- Both webviews share one nonce and CSP helper and one set of icons
  (`src/webview.ts`). The `.shushrc.json` parsing and the "cleared history"
  message have one copy each.

## [0.4.0] — 2026-08-25

### Added

- **Find in the redacted editor** (`Cmd+F` / `Ctrl+F`, or the new **Find**
  toolbar button). A filter bar narrows the rows as you type, with a
  **Both / Names / Values** scope switch and a **Match case** toggle; `Esc`
  closes it.
  - **Why:** VS Code's own find widget is useless here. Values render in
    password inputs, so the browser has no text for it to match — the one search
    a secrets file actually needs ("which key holds this token?") was impossible
    without opening the file as plain text.
  - Matching a value never reveals it: hits are filtered into view still masked
    and only the key name is highlighted. In JSON, a matching leaf keeps its
    ancestor keys for context and a matching object keeps its subtree.
  - **The query is treated as a secret as well.** In `Both` / `Values` scope the
    filter field is a password field with its own reveal toggle, and an
    unmatched query is never echoed into the row area — a pasted token that
    matches nothing would otherwise render in the clear, which is the exact
    failure this extension exists to prevent.
  - Filtering commits an in-progress value edit before rebuilding the rows, so
    typing a new secret and then filtering or pressing `Esc` cannot discard it.
  - Scope and case sensitivity persist per editor via the webview's own state.
  - **Impact:** additive, and inert until the bar is opened. The filter lives in
    the new `src/search.ts` (pure and unit-tested); the webview embeds that
    function's source rather than keeping a second copy, so the tested code and
    the running code cannot drift.

## [0.3.0] — 2026-08-07

### Added

- **Add new values from the redacted editor.** A `+ Add value` button in the
  toolbar prompts for a name and then a value; env files get a new `KEY=VALUE`
  line, JSON files let you pick the object/array to insert into.
  - **Why:** the editor could only change values that already existed, so adding
    a variable meant reopening the file as plain text — exactly the exposure the
    extension exists to avoid.
  - The value prompt uses a password input box, so a new secret is never
    rendered on screen. Env names are validated and rejected if they duplicate an
    existing key or wouldn't parse back out of the file.
  - **Impact:** additive. No change to how existing files are parsed or shown.

- **Opt-in version history for protected files** (`shush.history.enabled`,
  default `false`). Snapshots are taken on save; the toolbar `History` button
  lists versions. Each opens **in its own tab**, compares against the current
  file or the previous version as a **masked key-level diff** (added / removed /
  changed keys, before and after, revealed one at a time), or restores behind a
  confirmation.
  - Each version in the list has exactly two actions, **Diff** and **Restore**.
    Restore opens the diff first, so what's about to be overwritten is visible
    before the confirmation rather than taken on trust.
  - The diff tab carries **From / To dropdowns** (plus a swap and a restore), so
    the direction of the comparison is stated rather than implied, and either
    side can be repicked in place — any version, or the current file.
  - The toolbar and the version list are pinned to the top of the editor, so
    History stays reachable when scrolled down a long file.
  - **Why a custom diff and not VS Code's diff editor:** the diff editor is a
    plain text editor, so it would render both versions of every secret in the
    clear. A key-level comparison is also the right unit for a secrets file —
    which keys changed, not which lines moved. New command **Shush: Delete all stored version history**;
  `shush.history.maxVersions` (default 10) caps retention.
  - **Why:** requested so a value can be recovered after an overwrite, without
    putting secrets in git.
  - **Security posture:** snapshots live in VS Code `SecretStorage` (OS
    credential store) — never in the workspace, so they can't be committed. Both
    settings are `application`-scoped, so a committed `.vscode/settings.json`
    cannot enable history for a teammate. Enabling it shows a one-time modal
    stating where the data lives, including the weaker Linux-without-keyring
    fallback, with an option to back out. Files over 256 KB are skipped, and only
    files opened in the redacted editor are ever snapshotted.
  - **Impact:** nothing is stored and no behaviour changes unless a user turns it
    on themselves.
  - **Discoverability:** enabling history is a setting, which meant it was
    invisible from the command palette — the first place people look. Added
    **Shush: Turn version history on or off**, and the toolbar `History` button
    is now always shown, explaining the feature and offering to enable it when
    it's off rather than hiding itself.

### Fixed

- **Newlines in an edited env value no longer inject extra lines.** Saving a
  value containing a newline previously wrote it verbatim, silently adding
  variables to the file; newlines (and bare `\r`) are now collapsed to spaces.
- **JSON edits through `__proto__` / `constructor` / `prototype` paths are
  refused** instead of being silently dropped by the engine, which lost the edit
  with no feedback.
- **CSP nonce now comes from `crypto.randomBytes`** rather than `Math.random()`.

### Security hardening (from review of this release)

- Index writes are serialised, and the index entry is written before the
  snapshot, so two files saved in the same tick can't orphan a bucket of secrets
  that "Delete all" would then be unable to find. `clearAll` additionally sweeps
  every file currently open in the redacted editor.
- Retention is enforced on **read**: lowering `maxVersions` drops the excess
  snapshots immediately instead of waiting for the next save of that file.
- Snapshot failures (locked keychain, no Linux keyring) and skipped oversized
  files now warn once per file — history never fails silently while the user
  believes it's on.
- Adding a key that already exists is refused for JSON as well as env, so a
  secret can't be overwritten by an add; `export FOO=` counts as `FOO` when
  checking for duplicates.

### Internal

- New `src/model.ts` (pure helpers), `src/history.ts` (snapshot store),
  `src/diff.ts` (version comparison) and `src/historyPanel.ts` (the history tab).
  `npm test` runs a `node:test` suite over the pure logic — no new runtime
  dependencies.
- **Added ESLint** (`npm run lint`) with type-aware rules, and made
  `vscode:prepublish` run lint + tests before building, so a broken build can't
  be packaged. Fixing the findings replaced the `any`-typed JSON tree walking
  with a real `JsonValue` type and narrowing helpers, and both webview message
  handlers now validate their input at the boundary instead of trusting it.

## [0.2.3] — 2026-07-23

### Packaging

- **Added a `.vscodeignore`** so the published `.vsix` ships only what a
  consumer needs (`dist/`, `media/`, README, LICENSE, changelog, manifest).
  - **Why:** without it, `vsce` bundled internal files — `AGENTS.md`,
    `CLAUDE.md`, `.claude/` agent memory, and the internal `docs/PUBLISHING.md`
    — into the package. Cut the `.vsix` from 14 files to 9.
- **Declared `@vscode/vsce` as a devDependency.** The `package` script called
  `vsce` but it was never a dependency, so `npm run package` failed with
  `vsce: command not found` on a clean install.
- **Ignore `.claude/` in git** — local agent tooling config/memory, not source.
- **Impact:** packaging/tooling only. No runtime, settings, or behavior change.

## [0.2.2] — 2026-07-23

### Changed

- **New logo.** Replaced the old padlock-with-`.env` mark (leftover "Block .env
  Expose" branding) with a `sh…` wordmark — the product name trailing off into
  the masked dots the editor renders.
  - **Why:** the previous icon was `.env`-specific and carried the pre-rebrand
    name, underselling an extension that now also redacts JSON and `.dev.vars`.
  - Adopts the [thedevlabs.io](https://thedevlabs.io) brand palette: orange
    `#f47c20 → #d9660c` on near-black `#0e0e10`, set in IBM Plex Mono (the
    brand's code font).
  - **Impact:** cosmetic only — `media/logo.svg` and `media/icon.png` updated;
    no behavior, settings, or file-matching changes.
