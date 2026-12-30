// ABOUTME: A separate tab showing a stored version, or a key-level diff between two versions.
// ABOUTME: Deliberately a webview, not VS Code's diff editor — that would render every secret as plain text.

import * as vscode from "vscode";
import { describe, listedRows, summarize, type DiffRow } from "./diff";
import { sharedStyles } from "./style";
import {
  ARROW_ICON,
  contentSecurityPolicy,
  createNonce,
  EYE_ICON,
  EYE_OFF_ICON,
  fontUris,
  SWAP_ICON,
} from "./webview";

/** A choice in the Old/New dropdowns. `value` is "none", "current", or a timestamp. */
export interface VersionOption {
  value: string;
  label: string;
}

export interface PanelContent {
  /** File name shown in the header. */
  fileName: string;
  /** What the two sides are, e.g. "2 Aug 14:03" → "current file". */
  beforeLabel: string;
  afterLabel: string;
  /** True when only one version is being shown, so the panel drops the before column. */
  single: boolean;
  rows: DiffRow[];
  /** Everything selectable, newest first, for both dropdowns. */
  options: VersionOption[];
  /** Current selections, matching `VersionOption.value`. */
  before: string;
  after: string;
}

export interface PanelHandlers {
  /** Repick either side. Values match `VersionOption.value`. */
  onSelect(before: string, after: string): void;
  /** Restore the version currently on the Old side. */
  onRestore(at: number): void;
}

/**
 * One panel per file, reused. Opening a second version for the same file
 * replaces the contents rather than stacking tabs full of secrets.
 */
export class HistoryPanel {
  private static readonly panels = new Map<string, vscode.WebviewPanel>();
  private static readonly handlers = new Map<string, PanelHandlers>();

  static show(key: string, content: PanelContent, handlers: PanelHandlers, fonts: vscode.Uri): void {
    const title = content.single
      ? `${content.fileName} @ ${content.afterLabel}`
      : `${content.fileName} (changes)`;

    let panel = HistoryPanel.panels.get(key);
    if (panel) {
      panel.title = title;
      panel.reveal(panel.viewColumn, true);
    } else {
      panel = vscode.window.createWebviewPanel(
        "shush.historyView",
        title,
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
        { enableScripts: true, retainContextWhenHidden: false, localResourceRoots: [fonts] }
      );
      HistoryPanel.panels.set(key, panel);
      panel.onDidDispose(() => HistoryPanel.panels.delete(key));
      // Registered once, but reads the handler from the map on each message so a
      // later show() can swap in a fresh closure.
      panel.webview.onDidReceiveMessage((raw: unknown) => {
        if (raw === null || typeof raw !== "object") {
          return;
        }
        const msg = raw as { type?: unknown; before?: unknown; after?: unknown; at?: unknown };
        const current = HistoryPanel.handlers.get(key);
        if (msg.type === "select") {
          current?.onSelect(String(msg.before), String(msg.after));
        } else if (msg.type === "restore") {
          current?.onRestore(Number(msg.at));
        }
      });
    }
    HistoryPanel.handlers.set(key, handlers);

    // Re-rendering wholesale also re-masks every value.
    panel.webview.html = HistoryPanel.html(content, panel.webview, fonts);
  }

  /** Close every open history tab — used when history is purged or switched off. */
  static closeAll(): void {
    for (const panel of [...HistoryPanel.panels.values()]) {
      panel.dispose();
    }
    HistoryPanel.panels.clear();
    HistoryPanel.handlers.clear();
  }

  private static html(content: PanelContent, webview: vscode.Webview, fonts: vscode.Uri): string {
    const nonce = createNonce();
    const csp = contentSecurityPolicy(nonce, webview.cspSource);

    // Values reach the page as JSON in a script block, never interpolated into markup.
    const data = JSON.stringify(content).replace(/</g, "\\u003c");
    const summary = describe(summarize(content.rows));

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>${sharedStyles(fontUris(webview, fonts))}
  .bar .summary { font-size: 12px; color: var(--muted); }
  .picker .arrow { display: inline-flex; color: var(--muted); }
  .picker .arrow svg { width: 16px; height: 16px; }
  .picker label { color: var(--muted); font-weight: 500; }
  .picker .side { display: inline-flex; align-items: center; gap: 8px; min-width: 0; max-width: 100%; }
  .picker .restore { margin-left: auto; }

  #table:empty { display: none; }
  th { color: var(--muted); background: var(--table-head); font-size: 12px; font-weight: 500;
       border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
  th:first-child { width: 26%; }
  .compare th:nth-child(2) { width: 110px; }
  .compare td:nth-child(2) { padding-right: 0; }
  tr:nth-child(2) td { border-top: 0; }
  .mask { display: flex; align-items: center; gap: 6px; }
  /* A revealed value shows in full, over several lines if it needs them. */
  .mask code { flex: 1; min-width: 0; padding: 0; color: inherit; background: none; font-size: var(--code-size);
               line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .none { color: var(--muted); }
  .added   .pill { color: var(--success); border-color: currentColor; }
  .removed .pill { color: var(--danger); border-color: currentColor; }
  .changed .pill { color: var(--accent-ink); background: var(--accent-soft); border-color: var(--accent-border); }
  .compare tr.unchanged td { color: var(--muted); }

  /* The columns go below each other when there is no room, each with its own heading. */
  @media (max-width: 640px) {
    main { padding: 12px; }
    #table, #table tbody, #table tr, #table td { display: block; }
    #table tr:first-child { display: none; }
    #table td { width: auto; padding: 0 12px 8px; border: 0; border-radius: 0; background: none; }
    #table td.key { padding-top: 10px; }
    #table tr + tr + tr { border-top: 1px solid var(--border); }
    #table td:empty { display: none; }
    #table td.val::before { content: attr(data-side); font-size: 12px; font-weight: 500; color: var(--muted); }
  }
</style>
</head>
<body>
  <div class="header">
  <div class="bar">
    <h1 class="name" id="name"></h1>
    <span class="summary" id="summary"></span>
    <button id="toggleUnchanged"></button>
    <button id="revealAll" title="Show or hide every value">Reveal all</button>
  </div>
  <div class="strip picker">
    <span class="side"><label for="before">From</label><select id="before"></select></span>
    <span class="arrow">${ARROW_ICON}</span>
    <span class="side"><label for="after">To</label><select id="after"></select></span>
    <button class="swap" id="swap" title="Swap the two sides">${SWAP_ICON}Swap</button>
    <button class="primary restore" id="restore" title="Replace the file with the From version, after a confirmation">Restore the “From” version</button>
  </div>
  </div>
  <main>
    <div class="card">
      <table id="table"${content.single ? "" : ' class="compare"'}></table>
      <div class="empty" id="empty" role="status" style="display:none"></div>
    </div>
  </main>
<script nonce="${nonce}" type="application/json" id="payload">${data}</script>
<script nonce="${nonce}">
  const content = JSON.parse(document.getElementById('payload').textContent);
  const SUMMARY = ${JSON.stringify(summary)};
  // The tested function itself, bound to a const because the build renames it.
  const listedRows = ${listedRows.toString()};
  let revealed = false;
  let showUnchanged = false;

  const EYE = ${JSON.stringify(EYE_ICON)};
  const EYE_OFF = ${JSON.stringify(EYE_OFF_ICON)};

  /** Show the icon for the next action: an open eye while the value is masked. */
  function paintEye(eye, masked) {
    eye.innerHTML = masked ? EYE : EYE_OFF;
    eye.title = masked ? 'Show value' : 'Hide value';
    eye.setAttribute('aria-label', eye.title);
  }

  function dots(n) { return '•'.repeat(Math.min(Math.max(n, 6), 24)); }

  /** A value cell: masked until its own eye is clicked. */
  function valueCell(value, side) {
    const td = document.createElement('td');
    td.className = 'val';
    td.dataset.side = side;
    if (value === undefined || value === null) {
      const em = document.createElement('span');
      em.className = 'none';
      em.textContent = '–';
      em.title = 'Not present in this version';
      td.appendChild(em);
      return td;
    }
    const wrap = document.createElement('span');
    wrap.className = 'mask';
    const code = document.createElement('code');
    let shown = revealed;
    const paint = () => { code.textContent = shown ? value : dots(value.length); };
    paint();
    const eye = document.createElement('button');
    eye.className = 'icon';
    paintEye(eye, !shown);
    eye.addEventListener('click', () => {
      shown = !shown;
      paint();
      paintEye(eye, !shown);
    });
    wrap.appendChild(code);
    wrap.appendChild(eye);
    td.appendChild(wrap);
    return td;
  }

  function render() {
    const table = document.getElementById('table');
    table.innerHTML = '';
    const rows = listedRows(content.rows, content.single, showUnchanged);

    const empty = document.getElementById('empty');
    if (!rows.length) {
      empty.style.display = 'block';
      empty.textContent = content.rows.length
        ? 'Nothing changed between these versions.'
        : 'This version has no values.';
      return;
    }
    empty.style.display = 'none';

    const head = document.createElement('tr');
    for (const label of content.single ? ['Key', content.afterLabel]
                                       : ['Key', '', content.beforeLabel, content.afterLabel]) {
      const th = document.createElement('th');
      th.textContent = label;
      head.appendChild(th);
    }
    table.appendChild(head);

    for (const r of rows) {
      const tr = document.createElement('tr');
      tr.className = r.kind;

      const key = document.createElement('td');
      key.className = 'key';
      key.textContent = r.key;
      tr.appendChild(key);

      if (!content.single) {
        const tag = document.createElement('td');
        if (r.kind !== 'unchanged') {
          const span = document.createElement('span');
          span.className = 'pill';
          span.textContent = r.kind;
          tag.appendChild(span);
        }
        tr.appendChild(tag);
        tr.appendChild(valueCell(r.before, content.beforeLabel));
      }
      tr.appendChild(valueCell(r.after, content.afterLabel));
      table.appendChild(tr);
    }
  }

  function paintToggle() {
    document.getElementById('toggleUnchanged').textContent =
      showUnchanged ? 'Hide unchanged' : 'Show unchanged';
  }

  const api = acquireVsCodeApi();

  function fillPicker(id, selected, includeNone) {
    const select = document.getElementById(id);
    select.innerHTML = '';
    for (const opt of content.options) {
      if (opt.value === 'none' && !includeNone) { continue; }
      const el = document.createElement('option');
      el.value = opt.value;
      el.textContent = opt.label;
      if (opt.value === selected) { el.selected = true; }
      select.appendChild(el);
    }
    select.addEventListener('change', () => {
      api.postMessage({
        type: 'select',
        before: document.getElementById('before').value,
        after: document.getElementById('after').value,
      });
    });
  }

  // Only "From" may be "none" — that is what turns the diff into a single-version view.
  fillPicker('before', content.before, true);
  fillPicker('after', content.after, false);

  const restorable = /^\\d+$/.test(content.before) ? content.before : null;
  const restoreBtn = document.getElementById('restore');
  restoreBtn.style.display = restorable ? '' : 'none';
  restoreBtn.addEventListener('click', () => {
    if (restorable) { api.postMessage({ type: 'restore', at: Number(restorable) }); }
  });

  document.getElementById('swap').addEventListener('click', () => {
    const before = document.getElementById('before').value;
    const after = document.getElementById('after').value;
    if (before === 'none') { return; }
    api.postMessage({ type: 'select', before: after, after: before });
  });

  document.getElementById('name').textContent = content.single
    ? content.fileName + ' @ ' + content.afterLabel
    : content.fileName + ':  ' + content.beforeLabel + '  →  ' + content.afterLabel;
  document.getElementById('summary').textContent = content.single ? '' : SUMMARY;
  document.getElementById('toggleUnchanged').style.display = content.single ? 'none' : '';
  document.getElementById('swap').style.display = content.single ? 'none' : '';
  paintToggle();

  document.getElementById('revealAll').addEventListener('click', () => {
    revealed = !revealed;
    document.getElementById('revealAll').textContent = revealed ? 'Hide all' : 'Reveal all';
    render();
  });
  document.getElementById('toggleUnchanged').addEventListener('click', () => {
    showUnchanged = !showUnchanged;
    paintToggle();
    render();
  });

  render();
</script>
</body>
</html>`;
  }
}
