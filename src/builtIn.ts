// ABOUTME: The files that Shush protects by default, and whether one that is open as text should stay that way.
// ABOUTME: package.json repeats the pattern for VS Code, and a test compares the two. No vscode import, so unit-testable.

import { matchesEditorPattern } from "./glob";

export const VIEW_TYPE = "shush.redactedEditor";

/** The id of VS Code's own text editor. */
const TEXT_EDITOR = "default";

/**
 * One pattern, not a list: when two patterns match a file, VS Code takes them for two editors in conflict and asks
 * which one to use. `.env` matches both `.env` and `*.env`.
 */
export const BUILT_IN_PATTERN = "**/{*.env,.env.*,.dev.vars,.dev.vars.*}";

/** `path` is the scheme and the path, as in `file:/work/.env`. That is what VS Code compares. */
export function isBuiltIn(path: string): boolean {
  return matchesEditorPattern(BUILT_IN_PATTERN, path);
}

/**
 * True when the person set the text editor for this file in `workbench.editorAssociations`. As in VS Code, the longest
 * pattern that matches decides. An entry for another editor does not count, because that editor is not what is open.
 */
export function prefersText(associations: unknown, path: string): boolean {
  if (typeof associations !== "object" || associations === null) {
    return false;
  }
  const [longest] = Object.entries(associations)
    .filter(([, editor]) => editor === TEXT_EDITOR || editor === VIEW_TYPE)
    .filter(([pattern]) => matchesEditorPattern(pattern, path))
    .sort(([a], [b]) => b.length - a.length);
  return longest?.[1] === TEXT_EDITOR;
}
