// ABOUTME: The rows of a file in either format, and the change that an edited row makes to the file.
// ABOUTME: Every edit is checked here against what the person saw in the row. No vscode import, so unit-testable.

import type { Entry } from "./diff";
import { editEnv, envRows } from "./envFile";
import { editJson, jsonRows } from "./jsonFile";
import type { Row, TextChange } from "./model";

export type Format = "env" | "json";

export interface Parsed {
  format: Format;
  rows: Row[];
  /** Set when a JSON file could not be parsed; contents are shown as one masked block. */
  note?: string;
}

export interface ValueEdit {
  id: string;
  /** What the row showed when the person started to type. */
  shown: string;
  typed: string;
}

/**
 * Parse raw file text into display rows. Takes text rather than a document so
 * history snapshots render through exactly the same masking path as the file.
 */
export function parseText(text: string, format: Format): Parsed {
  const rows = format === "json" ? jsonRows(text) : envRows(text);
  if (rows) {
    return { format, rows };
  }
  return {
    format,
    rows: [{ depth: 0, label: "(entire file)", value: text }],
    note: "This JSON couldn't be parsed, so the whole file is masked.",
  };
}

/** The named values of parsed rows, for the history tab. A JSON file that isn't valid has none. */
export function toEntries(rows: Row[]): Entry[] {
  return rows.flatMap(({ name, value }) =>
    name === undefined || value === undefined ? [] : [{ key: name, value }]
  );
}

/**
 * The change an edit makes, or undefined when the row no longer shows what the person saw: the file changed
 * while they typed, and the value could land on another secret. The fields of the webview hold one line, so an
 * edit of a value with several lines would drop its line breaks.
 */
export function changeFor(text: string, format: Format, { id, shown, typed }: ValueEdit): TextChange | undefined {
  const row = parseText(text, format).rows.find((candidate) => candidate.id === id);
  if (row?.value !== shown || /[\r\n]/.test(shown)) {
    return undefined;
  }
  return format === "json" ? editJson(text, { id, typed }) : editEnv(text, { id, typed });
}
