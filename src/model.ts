// ABOUTME: Pure, dependency-free helpers shared by the editor and the history store: the row type,
// ABOUTME: key validation, value sanitising, snapshot ids and pruning. No vscode import, so unit-testable.

import { createHash } from "node:crypto";

/** A row shown in the webview: a value, or the header of an object or array. */
export interface Row {
  /** Nesting depth, used to indent the tree. */
  depth: number;
  /** The label shown for this row (own key/index, not the full path). */
  label: string;
  /** True for object/array headers that group the rows beneath them. */
  container?: boolean;
  /** Routes an edit back to its value. Only on values. */
  id?: string;
  /** What the history tab calls the value: its key, or its full path in JSON. */
  name?: string;
  value?: string;
}

/** Replace the characters from `start` to `end` with `text`. */
export interface TextChange {
  start: number;
  end: number;
  text: string;
}

/** Ids made of a name and its place among equal names, so an id still fits after other lines moved. */
export function idMaker(): (name: string) => string {
  const seen = new Map<string, number>();
  return (name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return `${count}:${name}`;
  };
}

/** Snapshot metadata sent to the webview — never carries the secret content. */
export interface SnapshotMeta {
  /** Epoch milliseconds the snapshot was taken. */
  at: number;
  bytes: number;
}

export interface Snapshot extends SnapshotMeta {
  content: string;
}

/**
 * Env keys we accept when adding a row. Deliberately stricter than what the
 * parser tolerates: anything outside this set risks writing a line the parser
 * would not read back, silently orphaning the value.
 */
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

export function isValidEnvKey(key: string): boolean {
  return ENV_KEY.test(key);
}

/**
 * A value is written verbatim into a single env line, so an embedded newline
 * would inject arbitrary extra lines into the file (a `KEY=v\nADMIN=1` edit
 * silently adds a variable). Collapse them instead of rejecting the edit.
 */
export function sanitizeEnvValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ");
}

/** Strip the optional `export ` prefix so `export API_KEY` and `API_KEY` compare equal. */
export function envKeyName(label: string): string {
  return label.replace(/^export\s+/, "").trim();
}

/** Stable, non-reversible id for a file's history bucket in SecretStorage. */
export function fileId(uriString: string): string {
  return createHash("sha256").update(uriString).digest("hex").slice(0, 32);
}

/** Newest first, capped to `max`. Snapshots are stored and returned in this order. */
export function prune(snapshots: Snapshot[], max: number): Snapshot[] {
  return [...snapshots].sort((a, b) => b.at - a.at).slice(0, Math.max(1, max));
}

export function toMeta(snapshots: Snapshot[]): SnapshotMeta[] {
  return snapshots.map((s) => ({ at: s.at, bytes: s.bytes }));
}
