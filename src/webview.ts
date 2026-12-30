// ABOUTME: What the redacted editor and the history tab share: the script nonce, the CSP, the fonts and the icons.
// ABOUTME: Neither loads remote content: the CSP allows inline styles, the nonced script and the extension's fonts.

import { randomBytes } from "node:crypto";
import type * as vscode from "vscode";
import type { FontUris } from "./style";

export function createNonce(): string {
  return randomBytes(16).toString("base64");
}

export function contentSecurityPolicy(nonce: string, fontSource: string): string {
  return [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `script-src 'nonce-${nonce}'`,
    `font-src ${fontSource}`,
  ].join("; ");
}

/** Where a webview loads the fonts from. `folder` is the only folder it may read. */
export function fontUris(webview: vscode.Webview, folder: vscode.Uri): FontUris {
  const uri = (file: string) =>
    webview.asWebviewUri(folder.with({ path: `${folder.path}/${file}` })).toString();
  return { sans: uri("geist.woff2"), mono: uri("geist-mono.woff2") };
}

const SVG_OPEN =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

// Feather icons (MIT), inline so they render the same on every platform. CSS sets the size.
export const EYE_ICON =
  SVG_OPEN +
  '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>';

export const EYE_OFF_ICON =
  SVG_OPEN +
  '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94' +
  "M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" +
  'm-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

export const CLOSE_ICON =
  SVG_OPEN + '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

export const WARNING_ICON =
  SVG_OPEN +
  '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>' +
  '<line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';

export const SWAP_ICON =
  SVG_OPEN +
  '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/>' +
  '<polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>';

export const ARROW_ICON =
  SVG_OPEN + '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>';
