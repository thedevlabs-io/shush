// ABOUTME: Markup shared by the redacted editor and the history tab: the script nonce and the CSP.
// ABOUTME: Neither webview loads remote content, so the CSP allows inline styles and the nonced script only.

import { randomBytes } from "node:crypto";

export function createNonce(): string {
  return randomBytes(16).toString("base64");
}

export function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `script-src 'nonce-${nonce}'`,
  ].join("; ");
}
