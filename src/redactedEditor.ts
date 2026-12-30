// ABOUTME: A CustomTextEditor that renders secret files with values masked by default.
// ABOUTME: Handles env (KEY=VALUE) files and JSON files (key-aware leaf redaction).

import * as vscode from "vscode";
import { HistoryStore, storeName } from "./history";
import { addToJson, jsonParents, type JsonParent } from "./jsonFile";
import { envKeyName, isValidEnvKey, sanitizeEnvValue, type SnapshotMeta, type TextChange } from "./model";
import { changeFor, parseText, toEntries, type Format, type Parsed, type ValueEdit } from "./rows";
import { diffEntries, type DiffRow } from "./diff";
import { HistoryPanel } from "./historyPanel";
import { filterRows } from "./search";
import { sharedStyles } from "./style";
import { basename } from "./glob";
import { VIEW_TYPE } from "./builtIn";
import {
  CLOSE_ICON,
  contentSecurityPolicy,
  createNonce,
  EYE_ICON,
  EYE_OFF_ICON,
  fontUris,
  WARNING_ICON,
} from "./webview";

function detectFormat(document: vscode.TextDocument): Format {
  if (document.languageId === "json" || document.languageId === "jsonc") {
    return "json";
  }
  if (document.uri.path.toLowerCase().endsWith(".json")) {
    return "json";
  }
  return "env";
}

function fullRange(document: vscode.TextDocument): vscode.Range {
  return new vscode.Range(
    document.positionAt(0),
    document.positionAt(document.getText().length)
  );
}

/** Change only the characters it concerns, so the rest of the file stays as it is. */
async function applyChange(document: vscode.TextDocument, change: TextChange): Promise<void> {
  const range = new vscode.Range(document.positionAt(change.start), document.positionAt(change.end));
  if (document.getText(range) === change.text) {
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, range, change.text);
  await vscode.workspace.applyEdit(edit);
}

/** Messages the webview sends. Values are read defensively — this crosses a boundary. */
interface WebviewMessage {
  type: string;
  id?: unknown;
  shown?: unknown;
  value?: unknown;
  at?: unknown;
}

function asMessage(raw: unknown): WebviewMessage | undefined {
  if (raw === null || typeof raw !== "object") {
    return undefined;
  }
  const msg = raw as Partial<WebviewMessage>;
  return typeof msg.type === "string" ? (msg as WebviewMessage) : undefined;
}

/** Compact timestamp for tab titles and column headers. */
function stamp(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ---- provider ------------------------------------------------------------

export class RedactedEnvEditorProvider implements vscode.CustomTextEditorProvider {
  public static readonly viewType = VIEW_TYPE;

  public static register(history: HistoryStore, fonts: vscode.Uri): vscode.Disposable {
    return vscode.window.registerCustomEditorProvider(
      RedactedEnvEditorProvider.viewType,
      new RedactedEnvEditorProvider(history, fonts),
      { webviewOptions: { retainContextWhenHidden: false } }
    );
  }

  constructor(
    private readonly history: HistoryStore,
    /** The folder of the fonts, the only one the webviews may read. */
    private readonly fonts: vscode.Uri
  ) {}

  private parse(document: vscode.TextDocument): Parsed {
    return parseText(document.getText(), detectFormat(document));
  }

  public resolveCustomTextEditor(
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken
  ): void {
    webviewPanel.webview.options = { enableScripts: true, localResourceRoots: [this.fonts] };
    webviewPanel.webview.html = this.html(webviewPanel.webview);

    const isThisDoc = (uri: vscode.Uri) => uri.toString() === document.uri.toString();

    const post = () => {
      const parsed = this.parse(document);
      void webviewPanel.webview.postMessage({
        type: "load",
        rows: parsed.rows,
        note: parsed.note,
        format: parsed.format,
        historyEnabled: this.history.enabled,
        fileName: basename(document.uri.path),
      });
    };

    const postVersions = async () => {
      const versions: SnapshotMeta[] = this.history.enabled
        ? await this.history.list(document.uri.toString())
        : [];
      void webviewPanel.webview.postMessage({ type: "versions", versions });
    };

    const changeSub = vscode.workspace.onDidChangeTextDocument((e) => {
      if (isThisDoc(e.document.uri)) {
        post();
      }
    });

    // Only files opened in this editor are snapshotted — i.e. files Shush protects.
    const saveSub = vscode.workspace.onDidSaveTextDocument(async (doc) => {
      if (!isThisDoc(doc.uri)) {
        return;
      }
      await this.captureNow(doc);
      await postVersions();
    });

    const configSub = vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("shush.history")) {
        post();
        void postVersions();
      }
    });

    webviewPanel.onDidDispose(() => {
      changeSub.dispose();
      saveSub.dispose();
      configSub.dispose();
    });

    webviewPanel.webview.onDidReceiveMessage(async (raw: unknown) => {
      const msg = asMessage(raw);
      if (!msg) {
        return;
      }
      if (msg.type === "ready") {
        post();
        await postVersions();
      } else if (msg.type === "edit") {
        const { id, shown, value: typed } = msg;
        if (!(await this.applyEdit(document, { id: String(id), shown: String(shown), typed: String(typed) }))) {
          post(); // the field still holds what was typed
        }
      } else if (msg.type === "openText") {
        await vscode.commands.executeCommand("shush.openAsText", document.uri);
      } else if (msg.type === "add") {
        await this.addValue(document);
      } else if (msg.type === "toggleHistory") {
        await vscode.commands.executeCommand("shush.toggleHistory");
      } else if (msg.type === "versions") {
        await postVersions();
      } else if (msg.type === "diffVersion") {
        await this.openHistoryTab(document, String(msg.at), "current");
      } else if (msg.type === "restoreVersion") {
        await this.restoreVersion(document, Number(msg.at));
        await postVersions();
      } else if (msg.type === "clearHistory") {
        try {
          await this.history.clearFile(document.uri.toString());
        } catch (error) {
          console.error("[Shush] failed to delete the history of a file", error);
          void vscode.window.showErrorMessage("Shush: the history of this file may not be deleted. Try again.");
        }
        await postVersions();
      }
    });
  }

  private readonly store = storeName(vscode.env.uiKind === vscode.UIKind.Web);

  /** Files we've already warned about, so a failing keychain nags once, not on every save. */
  private readonly warned = new Set<string>();

  /**
   * Snapshot a save. Failures are surfaced rather than swallowed: silently not
   * recording, while the user believes history is on, is the worst outcome here.
   */
  private async captureNow(doc: vscode.TextDocument): Promise<void> {
    const key = doc.uri.toString();
    try {
      const result = await this.history.capture(
        key,
        vscode.workspace.asRelativePath(doc.uri, true),
        doc.getText()
      );
      if (result === "too-large" && !this.warned.has(key)) {
        this.warned.add(key);
        void vscode.window.showWarningMessage(
          "Shush: this file is too large to snapshot, so no version history is being kept for it."
        );
      }
    } catch (err) {
      console.error("[Shush] failed to store a version snapshot", err);
      if (!this.warned.has(key)) {
        this.warned.add(key);
        void vscode.window.showWarningMessage(
          `Shush: couldn't write to ${this.store}, so version history is not being saved.`
        );
      }
    }
  }

  /**
   * Add a new key/value. Both prompts run in VS Code's own input box rather than
   * in the webview so the value can use `password: true` — typing a fresh secret
   * into a visible field would leak exactly what this extension exists to hide.
   */
  private async addValue(document: vscode.TextDocument): Promise<void> {
    const format = detectFormat(document);
    let parent: JsonParent | undefined;
    /** Names already present at the insertion point — adding over one would destroy a secret. */
    let taken: Set<string>;

    if (format === "json") {
      parent = await this.pickJsonParent(document);
      if (parent === undefined) {
        return;
      }
      taken = new Set(parent.keys);
    } else {
      taken = new Set(this.parse(document).rows.map((r) => envKeyName(r.label)));
    }

    // An array has no key to ask for — the new value is appended.
    let key = "";
    if (!parent?.isArray) {
      const input = await vscode.window.showInputBox({
        title: "Shush: add a value",
        prompt: parent ? `Key to add under ${parent.name || "the root"}` : "Variable name",
        validateInput: (raw) => {
          const k = raw.trim();
          if (!k) {
            return "A name is required.";
          }
          if (format === "env" && !isValidEnvKey(k)) {
            return "Use letters, digits, _ . - and start with a letter or underscore.";
          }
          if (taken.has(k)) {
            return `"${k}" already exists here. Edit it instead of overwriting it.`;
          }
          return null;
        },
      });
      if (!input) {
        return;
      }
      key = input.trim();
    }

    const value = await vscode.window.showInputBox({
      title: "Shush: add a value",
      prompt: parent?.isArray
        ? `New item in ${parent.name} (hidden while you type)`
        : `Value for ${key} (hidden while you type)`,
      password: true,
    });
    if (value === undefined) {
      return;
    }

    const text = document.getText();
    if (parent) {
      const change = addToJson(text, { parentId: parent.id, key, value });
      if (!change) {
        void vscode.window.showErrorMessage("Shush: couldn't add that key.");
        return;
      }
      await applyChange(document, change);
      return;
    }
    const needsNewline = text.length > 0 && !text.endsWith("\n");
    const line = `${needsNewline ? "\n" : ""}${key}=${sanitizeEnvValue(value)}\n`;
    await applyChange(document, { start: text.length, end: text.length, text: line });
  }

  /** Offer every object/array in the document as an insertion point. */
  private async pickJsonParent(document: vscode.TextDocument): Promise<JsonParent | undefined> {
    const parents = jsonParents(document.getText());
    if (!parents) {
      void vscode.window.showErrorMessage("Shush: this JSON can't be parsed, so it isn't editable.");
      return undefined;
    }
    if (parents.length === 0) {
      void vscode.window.showErrorMessage("Shush: this file has no object to add a key to.");
      return undefined;
    }
    if (parents.length === 1) {
      return parents[0];
    }
    const picked = await vscode.window.showQuickPick(
      parents.map((parent) => ({
        label: parent.name || "(root)",
        description: parent.isArray ? "array, appends an item" : undefined,
        parent,
      })),
      { title: "Shush: where should the new value go?" }
    );
    return picked?.parent;
  }

  /**
   * Render the history tab for a chosen pair. `before`/`after` are option values:
   * "none" (show one version only), "current" (the file as it stands), or a
   * snapshot timestamp. Repicking in the tab's dropdowns comes back through here.
   */
  private async openHistoryTab(
    document: vscode.TextDocument,
    before: string,
    after: string
  ): Promise<void> {
    const key = document.uri.toString();
    const format = detectFormat(document);
    const versions = await this.history.list(key);

    const sideContent = async (value: string): Promise<string | undefined> =>
      value === "current" ? document.getText() : this.history.contentAt(key, Number(value));

    const label = (value: string): string =>
      value === "current" ? "current file" : stamp(Number(value));

    const newerText = await sideContent(after);
    if (newerText === undefined) {
      void vscode.window.showWarningMessage("Shush: that version is no longer stored.");
      return;
    }
    const newer = toEntries(parseText(newerText, format).rows);

    let rows: DiffRow[];
    let beforeLabel = "";
    const single = before === "none";
    if (single) {
      rows = newer.map((e) => ({ key: e.key, kind: "unchanged" as const, after: e.value }));
    } else {
      const olderText = await sideContent(before);
      if (olderText === undefined) {
        void vscode.window.showWarningMessage("Shush: that version is no longer stored.");
        return;
      }
      beforeLabel = label(before);
      rows = diffEntries(toEntries(parseText(olderText, format).rows), newer);
    }

    HistoryPanel.show(
      key,
      {
        fileName: basename(document.uri.path),
        beforeLabel,
        afterLabel: label(after),
        single,
        rows,
        options: [
          { value: "none", label: "Nothing (show one version)" },
          { value: "current", label: "current file" },
          ...versions.map((v) => ({ value: String(v.at), label: stamp(v.at) })),
        ],
        before,
        after,
      },
      {
        onSelect: (nextBefore, nextAfter) =>
          void this.openHistoryTab(document, nextBefore, nextAfter),
        onRestore: (target) => void this.restoreVersion(document, target),
      },
      this.fonts
    );
  }

  /** Show what would change, then confirm. Seeing the diff first is the point. */
  private async restoreVersion(document: vscode.TextDocument, at: number): Promise<void> {
    const content = await this.history.contentAt(document.uri.toString(), at);
    if (content === undefined) {
      void vscode.window.showWarningMessage("Shush: that version is no longer stored.");
      return;
    }
    await this.openHistoryTab(document, String(at), "current");

    const confirm = await vscode.window.showWarningMessage(
      `Replace ${basename(document.uri.path)} with the version from ${new Date(at).toLocaleString()}?`,
      {
        modal: true,
        detail:
          "The changes are shown in the history tab. The current contents are snapshotted first, so this is reversible.",
      },
      "Restore"
    );
    if (confirm !== "Restore") {
      return;
    }
    await this.captureNow(document);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, fullRange(document), content);
    await vscode.workspace.applyEdit(edit);
    await this.openHistoryTab(document, String(at), "current");
  }

  /** False when the edit was refused. */
  private async applyEdit(document: vscode.TextDocument, edit: ValueEdit): Promise<boolean> {
    const change = changeFor(document.getText(), detectFormat(document), edit);
    if (!change) {
      void vscode.window.showWarningMessage(
        "Shush: the file changed while you typed, so that value was not saved. Type it again."
      );
      return false;
    }
    await applyChange(document, change);
    return true;
  }

  private html(webview: vscode.Webview): string {
    const n = createNonce();
    const csp = contentSecurityPolicy(n, webview.cspSource);

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>${sharedStyles(fontUris(webview, this.fonts))}
  .note { display: flex; align-items: center; gap: 8px; padding: 10px 16px; color: var(--warning);
          background: var(--panel); border-bottom: 1px solid var(--border); }
  .note svg { width: 16px; height: 16px; flex: none; }

  #rows:empty { display: none; }
  .keys { width: 34%; }
  .eyes { width: 56px; }
  td.key { padding-left: calc(16px + min(var(--depth) * 16px, 16vw)); }
  td.act { padding: 0 16px 0 0; }
  td.val { padding-right: 8px; }
  tr.container td { color: var(--muted); background: var(--table-head); }
  .twisty { margin-right: 6px; color: var(--accent-ink); }
  .locked { padding-top: 4px; }

  .find { display: none; }
  .find input:not([type=checkbox]) { flex: 1 1 200px; width: auto; }
  .find label { display: inline-flex; align-items: center; gap: 6px; font-weight: 500; white-space: nowrap; cursor: pointer; }
  .find .count { min-width: 86px; text-align: right; }
  mark { color: var(--accent-ink); background: var(--accent-soft); border-radius: 3px;
         box-shadow: 0 0 0 1px var(--accent-ink); }

  .versions { display: none; max-height: 40vh; padding: 10px 16px; overflow-y: auto;
              background: var(--panel); border-top: 1px solid var(--border); }
  .versions ul { list-style: none; margin: 0 0 10px; padding: 0; }
  .versions li { display: flex; align-items: center; gap: 8px; padding: 6px 0;
                 border-bottom: 1px solid var(--border); }
  .versions .when { margin-right: auto; }
  .versions > .hint { font-size: 13px; }
  .versions .hint + .hint { padding-top: 10px; }

  /* A name goes above its value when there is no room beside it. */
  @media (max-width: 720px) {
    main { padding: 12px; }
    #rows, #rows tbody { display: block; }
    #rows tr { display: grid; grid-template-columns: 1fr auto; }
    #rows colgroup { display: none; }
    #rows td.key { grid-column: 1 / -1; padding: 10px 12px 0 calc(12px + min(var(--depth) * 8px, 96px)); }
    #rows td.val { padding: 6px 4px 10px calc(12px + min(var(--depth) * 8px, 96px)); border-top: 0; }
    #rows td.act { padding: 6px 12px 10px 0; border-top: 0; }
    #rows tr.container td { grid-column: 1 / -1; padding: 8px 12px 8px calc(12px + min(var(--depth) * 8px, 96px)); }
    #rows tr:not(.container) td { border-radius: 0; background: none; }
  }
</style>
</head>
<body>
  <div class="header">
  <div class="bar">
    <h1 class="name" id="name">secrets</h1>
    <button class="primary" id="add" title="Add a new value. The value prompt hides what you type.">+ Add value</button>
    <button id="findBtn" title="Find (Cmd/Ctrl+F)" aria-expanded="false" aria-controls="find">Find</button>
    <button id="historyBtn" title="Stored versions of this file" aria-expanded="false" aria-controls="versions">History</button>
    <button id="toggleAll" title="Show or hide every value">Reveal all</button>
    <button id="openText" title="Reopen this file in the plain text editor">Open as text</button>
  </div>
  <div class="strip find" id="find" role="search">
    <input type="password" id="q" placeholder="Filter by name or value…" spellcheck="false"
           autocomplete="off" aria-label="Filter rows">
    <button class="icon" id="qEye"></button>
    <span class="scope" id="scope" role="group" aria-label="Match against">
      <button data-scope="both" aria-pressed="true">Both</button>
      <button data-scope="keys" aria-pressed="false">Names</button>
      <button data-scope="values" aria-pressed="false">Values</button>
    </span>
    <label><input type="checkbox" id="caseSensitive"> Match case</label>
    <span class="hint count" id="count"></span>
    <button class="icon" id="findClose" title="Close (Esc)" aria-label="Close find">${CLOSE_ICON}</button>
  </div>
  <div class="versions" id="versions"></div>
  </div>
  <div class="note" id="note" role="status" style="display:none">${WARNING_ICON}<span id="noteText"></span></div>
  <main>
    <div class="card">
      <table id="rows"></table>
      <div class="empty" id="empty" style="display:none">No values found to redact.</div>
    </div>
  </main>
<script nonce="${n}">
  const vscode = acquireVsCodeApi();
  let allRevealed = false;
  let historyEnabled = false;
  let allRows = [];
  let query = '';
  let scope = 'both';
  let caseSensitive = false;

  // The extension's own filter, embedded verbatim so the tested implementation
  // and the one the webview runs cannot drift apart. Bound to a const because the
  // production build minifies the declaration's name away.
  const filterRows = ${filterRows.toString()};

  const saved = vscode.getState() || {};
  if (saved.scope === 'keys' || saved.scope === 'values' || saved.scope === 'both') {
    scope = saved.scope;
  }
  caseSensitive = !!saved.caseSensitive;

  function saveSettings() {
    vscode.setState({ scope: scope, caseSensitive: caseSensitive });
  }

  const EYE = ${JSON.stringify(EYE_ICON)};
  const EYE_OFF = ${JSON.stringify(EYE_OFF_ICON)};

  /** Show the icon for the next action: an open eye while the field is masked. */
  function paintEye(eye, masked, subject) {
    eye.innerHTML = masked ? EYE : EYE_OFF;
    eye.title = (masked ? 'Show ' : 'Hide ') + subject;
    eye.setAttribute('aria-label', eye.title);
  }

  /** Key text with the matched span marked. Values are never highlighted — they stay masked. */
  function labelInto(td, text) {
    const hay = caseSensitive ? text : text.toLowerCase();
    const q = query.trim();
    const needle = caseSensitive ? q : q.toLowerCase();
    let at = needle && scope !== 'values' ? hay.indexOf(needle) : -1;
    if (at === -1) {
      td.appendChild(document.createTextNode(text));
      return;
    }
    let from = 0;
    while (at !== -1) {
      td.appendChild(document.createTextNode(text.slice(from, at)));
      const mark = document.createElement('mark');
      mark.textContent = text.slice(at, at + needle.length);
      td.appendChild(mark);
      from = at + needle.length;
      at = hay.indexOf(needle, from);
    }
    td.appendChild(document.createTextNode(text.slice(from)));
  }

  function render() {
    const table = document.getElementById('rows');
    // Rebuilding drops the inputs, and a removed input never fires 'change' — commit
    // whatever is being typed first, or filtering would silently discard the edit.
    const active = document.activeElement;
    if (active && active.tagName === 'INPUT' && active.closest('#rows')) {
      active.blur();
    }
    table.innerHTML = '';
    const result = filterRows(allRows, query, scope, caseSensitive);
    const rows = allRows.filter((_, i) => result.keep[i]);

    const empty = document.getElementById('empty');
    empty.style.display = rows.length ? 'none' : 'block';
    // Never echo the query: in Values scope it is a secret the user pasted in.
    empty.textContent = allRows.length ? 'No rows match your filter.' : 'No values found to redact.';

    const count = document.getElementById('count');
    count.textContent = query.trim()
      ? result.matches + (result.matches === 1 ? ' match' : ' matches')
      : '';

    // The widths are on the columns, because the first row can be a header over all of them.
    if (rows.length) {
      table.innerHTML = '<colgroup><col class="keys"><col><col class="eyes"></colgroup>';
    }

    for (const r of rows) {
      if (r.container) {
        const tr = document.createElement('tr');
        tr.className = 'container';
        const td = document.createElement('td');
        td.colSpan = 3;
        td.className = 'key';
        td.style.setProperty('--depth', String(r.depth || 0));
        td.innerHTML = '<span class="twisty">▸</span>';
        labelInto(td, r.label);
        tr.appendChild(td);
        table.appendChild(tr);
        continue;
      }

      const tr = document.createElement('tr');

      const kd = document.createElement('td');
      kd.className = 'key';
      tr.style.setProperty('--depth', String(r.depth || 0));
      labelInto(kd, r.label);
      tr.appendChild(kd);

      const vd = document.createElement('td');
      vd.className = 'val';
      const input = document.createElement('input');
      input.type = allRevealed ? 'text' : 'password';
      input.value = r.value;
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.setAttribute('aria-label', 'Value of ' + r.label);
      input.addEventListener('change', () => {
        vscode.postMessage({ type: 'edit', id: r.id, shown: r.value, value: input.value });
        r.value = input.value;
      });
      vd.appendChild(input);
      // An input drops line breaks, so an edit of a value with several lines would destroy it.
      if (!r.id || /[\\r\\n]/.test(r.value)) {
        input.readOnly = true;
        const hint = document.createElement('div');
        hint.className = 'hint locked';
        hint.textContent = 'Open the file as text to change this value.';
        vd.appendChild(hint);
      }
      tr.appendChild(vd);

      const ed = document.createElement('td');
      ed.className = 'act';
      const eye = document.createElement('button');
      eye.className = 'icon eye';
      paintEye(eye, input.type === 'password', 'value');
      eye.addEventListener('click', () => {
        input.type = input.type === 'password' ? 'text' : 'password';
        paintEye(eye, input.type === 'password', 'value');
      });
      ed.appendChild(eye);
      tr.appendChild(ed);

      table.appendChild(tr);
    }
  }

  function renderVersions(versions) {
    const box = document.getElementById('versions');
    box.innerHTML = '';
    if (!historyEnabled) {
      const p = document.createElement('div');
      p.className = 'hint';
      p.textContent =
        'Version history is off. When on, Shush keeps a snapshot of this file each time ' +
        'you save it, in ' + ${JSON.stringify(this.store)} + ' and never in the project folder.';
      box.appendChild(p);
      const wrap = document.createElement('div');
      wrap.className = 'hint';
      const on = document.createElement('button');
      on.className = 'primary';
      on.textContent = 'Turn on version history';
      on.addEventListener('click', () => vscode.postMessage({ type: 'toggleHistory' }));
      wrap.appendChild(on);
      box.appendChild(wrap);
      return;
    }
    if (!versions.length) {
      const p = document.createElement('div');
      p.className = 'hint';
      p.textContent = 'No versions stored yet. A version is kept each time you save this file.';
      box.appendChild(p);
      return;
    }
    const ul = document.createElement('ul');
    for (const v of versions) {
      const li = document.createElement('li');
      const when = document.createElement('span');
      when.className = 'when';
      when.textContent = new Date(v.at).toLocaleString(undefined, {
        month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
      });
      li.appendChild(when);

      const diff = document.createElement('button');
      diff.textContent = 'Diff';
      diff.title = 'Compare this version with the current file, in its own tab';
      diff.addEventListener('click', () => vscode.postMessage({ type: 'diffVersion', at: v.at }));
      li.appendChild(diff);

      const restore = document.createElement('button');
      restore.textContent = 'Restore';
      restore.title = 'Show what would change, then restore';
      restore.addEventListener('click', () =>
        vscode.postMessage({ type: 'restoreVersion', at: v.at }));
      li.appendChild(restore);

      ul.appendChild(li);
    }
    box.appendChild(ul);

    const clear = document.createElement('div');
    clear.className = 'hint';
    const btn = document.createElement('button');
    btn.className = 'danger';
    btn.textContent = 'Delete history for this file';
    btn.addEventListener('click', () => vscode.postMessage({ type: 'clearHistory' }));
    clear.appendChild(btn);
    box.appendChild(clear);
  }

  window.addEventListener('message', (e) => {
    const m = e.data;
    if (m.type === 'load') {
      document.getElementById('name').textContent = m.fileName || 'secrets';
      historyEnabled = !!m.historyEnabled;
      const note = document.getElementById('note');
      if (m.note) { document.getElementById('noteText').textContent = m.note; note.style.display = 'flex'; }
      else { note.style.display = 'none'; }
      allRows = m.rows || [];
      render();
    } else if (m.type === 'versions') {
      renderVersions(m.versions || []);
    }
  });

  document.getElementById('add').addEventListener('click', () => {
    vscode.postMessage({ type: 'add' });
  });

  document.getElementById('historyBtn').addEventListener('click', () => {
    const box = document.getElementById('versions');
    const open = box.style.display === 'block';
    box.style.display = open ? 'none' : 'block';
    document.getElementById('historyBtn').setAttribute('aria-expanded', String(!open));
    if (!open) { vscode.postMessage({ type: 'versions' }); }
  });

  document.getElementById('toggleAll').addEventListener('click', () => {
    allRevealed = !allRevealed;
    document.getElementById('toggleAll').textContent = allRevealed ? 'Hide all' : 'Reveal all';
    document.querySelectorAll('#rows input').forEach((inp) => {
      inp.type = allRevealed ? 'text' : 'password';
      const eye = inp.parentElement.parentElement.querySelector('.eye');
      if (eye) paintEye(eye, !allRevealed, 'value');
    });
  });

  document.getElementById('openText').addEventListener('click', () => {
    vscode.postMessage({ type: 'openText' });
  });

  // ---- find bar ----------------------------------------------------------

  const findBar = document.getElementById('find');
  const qInput = document.getElementById('q');
  const caseBox = document.getElementById('caseSensitive');

  function paintScope() {
    document.querySelectorAll('#scope button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.scope === scope));
    });
  }

  const qEye = document.getElementById('qEye');
  let qRevealed = false;

  /** The query is a secret whenever it's matched against values — mask it like one. */
  function paintQueryMask() {
    const secret = scope !== 'keys';
    qInput.type = secret && !qRevealed ? 'password' : 'text';
    qEye.style.display = secret ? 'inline-flex' : 'none';
    paintEye(qEye, qInput.type === 'password', 'search text');
  }

  qEye.addEventListener('click', () => {
    qRevealed = !qRevealed;
    paintQueryMask();
    qInput.focus();
  });

  const findBtn = document.getElementById('findBtn');

  function openFind() {
    findBar.style.display = 'flex';
    findBtn.setAttribute('aria-expanded', 'true');
    qInput.focus();
    qInput.select();
  }

  function closeFind() {
    findBar.style.display = 'none';
    findBtn.setAttribute('aria-expanded', 'false');
    qInput.value = '';
    query = '';
    qRevealed = false;
    paintQueryMask();
    render();
  }

  qInput.value = query;
  caseBox.checked = caseSensitive;
  paintScope();
  paintQueryMask();

  qInput.addEventListener('input', () => {
    query = qInput.value;
    render();
  });

  caseBox.addEventListener('change', () => {
    caseSensitive = caseBox.checked;
    saveSettings();
    render();
  });

  document.querySelectorAll('#scope button').forEach((b) => {
    b.addEventListener('click', () => {
      scope = b.dataset.scope;
      qRevealed = false;
      paintScope();
      paintQueryMask();
      saveSettings();
      render();
      qInput.focus();
    });
  });

  findBtn.addEventListener('click', () => {
    findBar.style.display === 'flex' ? closeFind() : openFind();
  });
  document.getElementById('findClose').addEventListener('click', closeFind);

  // VS Code's own find widget is off for this panel, so Cmd/Ctrl+F is ours to take —
  // and the native one could not see values inside password fields anyway.
  const isMac = navigator.platform.toLowerCase().indexOf('mac') === 0;

  window.addEventListener('keydown', (e) => {
    if (typeof e.key !== 'string') {
      return;
    }
    // On macOS, Ctrl+F is "move cursor forward" inside a field — leave it alone there.
    const editing = document.activeElement && document.activeElement.closest('#rows');
    const claimed = e.metaKey || (e.ctrlKey && !(isMac && editing));
    if (claimed && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      openFind();
    } else if (e.key === 'Escape' && findBar.style.display === 'flex') {
      e.preventDefault();
      closeFind();
    }
  });

  vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
  }
}
