# Shush

Shush opens secret files (`.env`, Cloudflare `.dev.vars`, JSON configs such as
`firebase.json`) in a **redacted editor**. Keys stay visible and values are
masked until you choose to reveal them. If you open a secrets file during a
call, a demo or a screen share, nobody sees a value.

```
API_KEY        ••••••••••••••   👁
DATABASE_URL   ••••••••••••••   👁
```

## Features

- **Masked by default.** Built-in file types open straight into the redacted
  editor, once VS Code has loaded Shush. See
  [when a raw file can show](#when-a-raw-file-can-show).
- **Reveal one value or all of them.** Use the eye button on a row, or
  **Reveal all** in the toolbar.
- **Edit in place.** Change a value in its masked field and Shush writes it
  back to the file. A value with several lines, such as a private key, is one
  masked row. To change it, open the file as text.
- **Add values safely.** **+ Add value** asks for the value in a password
  prompt, so a new secret is never on screen.
- **Find by name or by value.** `Cmd+F` / `Ctrl+F` filters the rows. Matches
  stay masked.
- **Protect your own files.** Add glob patterns in `.shushrc.json` or in
  settings.
- **Version history (opt-in).** Keep snapshots in a credential store and
  compare versions key by key, still masked.
- **Easy to read, light and dark.** Shush has the look of
  [thedevlabs.io](https://www.thedevlabs.io) and follows your theme from light to
  dark. In a high-contrast theme it uses the colours of that theme. A revealed
  value is set in a font that keeps `0` and `O`, and `1`, `l` and `I`, apart.

## Install

Search for **Shush** in the Extensions view, or run:

```bash
code --install-extension thedevlabs-io.shush
```

## Protected files

These patterns open in the redacted editor by default:

`**/.env`, `**/.env.*`, `**/*.env`, `**/.dev.vars`, `**/.dev.vars.*`

To open one of them as plain text, click **Open as text** in the toolbar, or use
**Reopen Editor With...** in the editor tab menu.

### When a raw file can show

- **A file that VS Code opens before it has loaded Shush.** This happens right
  after you install Shush, and the first time VS Code starts with it. The file
  shows as text for a moment. Shush then moves it to the redacted editor, also in
  tabs behind others.
- **A tab with unsaved changes** at that moment. Shush opens the redacted editor
  in front of it and closes the text tab when you save, so nothing you typed is
  lost. If you close the redacted editor first, the text tab stays.
- **A file you open as text yourself.** It is masked again after you close it or
  reload the window. If you set the text editor for a built-in file in
  `workbench.editorAssociations`, it always opens as text. For a file that matches
  your own patterns, only **Open as text** works: Shush masks it again after
  **Reopen Editor With...**.
- **Other parts of VS Code.** Search results show lines of the file, and a
  comparison, such as the changes view of Git, shows both sides as text. Another
  extension can open a file as text too. To compare safely, use
  [version history](#version-history).
- **A folder you don't trust.** VS Code turns Shush off in Restricted Mode, so
  files open as text there.

### Add your own patterns

Some projects keep secrets in other files (`firebase.json`, `*.secrets.json`).
There are two ways to protect them:

1. Open the file and run **Shush: Protect Active File...** from the Command
   Palette. Shush adds a pattern to `.shushrc.json` in the workspace root.
2. Add globs to the `shush.patterns` setting (user or workspace).

`.shushrc.json` is meant to be committed, so your whole team gets the same
protection. In a pattern, `*` is any part of a name, `**` any folders, and `?` one
character:

```json
{
  "patterns": ["**/firebase.json", "**/*.secrets.json"]
}
```

Shush reads this file on startup and watches it for changes. If the file has a
mistake, Shush says so, keeps the patterns it read before and does not write to
the file.

> **Note:** VS Code cannot add file associations at runtime. Files that match
> your own patterns open in the text editor first and Shush then swaps them into
> the redacted editor, so the raw file can show for a moment each time.
> For the built-in patterns this is limited to the cases above. Keep real secrets in
> `.env` or `.dev.vars` files where you can.

## Find

Press `Cmd+F` / `Ctrl+F`, or click **Find**, to open a filter bar above the
rows. The list narrows as you type. `Esc` closes the bar and shows every row
again.

- **Both / Names / Values** sets what the query matches. VS Code's own find
  cannot search values, because they are in password fields.
- **Match case** turns on case-sensitive matching.
- Shush remembers both choices for each editor.

Searching for a token in front of other people is safe:

- **The query is masked too.** In **Both** and **Values** scope the filter field
  is a password field with its own eye button. A query that matches nothing is
  never shown in the row area.
- **A match does not reveal its value.** Only the key name is highlighted.

In a JSON file, a matching value keeps its parent keys visible, and a matching
object keeps everything under it.

## Add a value

**+ Add value** asks for a name, then for the value in a password prompt.

- **env files:** Shush appends `KEY=VALUE`. The name must be a valid env key and
  must not already exist. Line breaks in the value become spaces, so a pasted
  value cannot add extra variables.
- **JSON files:** pick the object or array, then enter the key. In an array, the
  value is appended. Shush refuses a key that already exists instead of
  overwriting it.

An edit or an add changes only that value. The rest of the file keeps its
formatting.

## Version history

Version history is **off by default**. Turn it on with
**Shush: Toggle Version History** or the `shush.history.enabled` setting. Shush
then keeps a snapshot of a protected file each time you save it.

Click **History** in the toolbar to see the stored versions. Each version has
two actions:

- **Diff** opens a key-level comparison in its own tab: keys that were added,
  removed or changed, with both values side by side. Values stay masked until
  you reveal them.
- **Restore** opens the same comparison first, then asks you to confirm. Shush
  snapshots the current contents before it writes, so you can undo a restore.

The comparison tab has **From** and **To** dropdowns. Each side can be any
stored version or the current file. "Added" always means present in **To** and
absent in **From**. Set **From** to *Nothing* to see a single version.

> **Why not VS Code's diff editor?** It is a plain text editor, so a diff of two
> `.env` versions would show every old and new secret in clear text.

### How history stays safe

- **You must turn it on yourself.** The setting is user-scoped, so a committed
  `.vscode/settings.json` cannot turn it on for a teammate. The first time you
  turn it on, Shush tells you where the data goes and lets you change your mind.
- **Nothing goes into the workspace.** Snapshots live in VS Code's
  `SecretStorage`, so git never sees them.
- **Limits.** Shush keeps the last `shush.history.maxVersions` versions of each
  file (10 by default), skips files larger than 256 KB, and only snapshots files
  you opened in the redacted editor.
- **Easy to delete.** When you turn history off, Shush asks whether to delete
  the stored snapshots. **Shush: Delete All Stored Version History** deletes
  everything at any time.
- **No silent failures.** If the store cannot be written, Shush tells
  you.

Where `SecretStorage` keeps them depends on where VS Code runs:

| Platform | Backing store |
|---|---|
| macOS | Keychain |
| Windows | Credential Manager (DPAPI, tied to your Windows account) |
| Linux | gnome-keyring or KWallet, through libsecret |
| VS Code in the browser | The storage of that browser, on any system |

In the browser, another browser does not have your snapshots, and they are gone when
you clear the site data.

On Linux **without** a keyring (some minimal desktops, WSL, containers, SSH
sessions), VS Code uses a weaker local store, where the key is kept next to the
data. On every platform, code that already runs as your user can read the
snapshots. If that is not acceptable, leave history off. The rest of Shush works
the same either way.

## Commands

| Command | What it does |
|---|---|
| Shush: Protect Active File... | Adds a glob for the active file to `.shushrc.json`. |
| Shush: Open Project Config (.shushrc.json) | Opens the config file and creates it if it does not exist. |
| Shush: Reopen Active File as Plain Text | Opens the active file in the normal text editor. |
| Shush: Toggle Version History | Turns version history on or off. |
| Shush: Delete All Stored Version History | Deletes every snapshot Shush has stored. |

## Settings

| Setting | Default | Description |
|---|---|---|
| `shush.patterns` | `[]` | Extra glob patterns to open in the redacted editor. |
| `shush.history.enabled` | `false` | Keep a version history of protected files. User setting only. |
| `shush.history.maxVersions` | `10` | Versions to keep for each file, from 1 to 50. |

## Help

Found a bug, or want something changed? Write to us at
[thedevlabs.io/contact](https://www.thedevlabs.io/contact/).

## License

MIT © thedevlabs-io

The fonts Geist and Geist Mono are included under the SIL Open Font License 1.1.
Its text is in the extension, next to the fonts.
