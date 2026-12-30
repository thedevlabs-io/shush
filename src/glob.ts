// ABOUTME: Tiny glob matcher and path helpers: one matcher for the patterns of a person, and the same with the rules
// ABOUTME: VS Code has for editor patterns. No vscode import, so unit-testable.

export function basename(p: string): string {
  const parts = p.split("/");
  return parts[parts.length - 1] ?? p;
}

/**
 * Minimal glob matcher supporting the subset we need: `**`, `*`, and `?`.
 * `*` does not cross path separators; `**` does. With `sets`, `[ab]` is one of
 * these characters; without, a bracket is a bracket, as in the names of folders.
 */
export function matchGlob(pattern: string, value: string, sets = false): boolean {
  let re = "^";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    const set = sets ? /^\[([!^]?)([^\]/]+)\]/.exec(pattern.slice(i)) : null;
    if (set) {
      re += `[${set[1] ? "^/" : ""}${(set[2] ?? "").replace(/[\\[^]/g, "\\$&")}]`;
      i += set[0].length - 1;
      continue;
    }
    if (c === "*") {
      if (pattern[i + 1] === "*") {
        i++;
        if (pattern[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else {
          re += ".*";
        }
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  re += "$";
  try {
    return new RegExp(re).test(value);
  } catch {
    return false; // a set such as [z-a]: no match, as in VS Code
  }
}

/** The patterns that a pattern with `{a,b}` stands for. */
function expandBraces(pattern: string): string[] {
  const group = /\{([^{}]*)\}/.exec(pattern);
  if (!group) {
    return [pattern];
  }
  const before = pattern.slice(0, group.index);
  const after = pattern.slice(group.index + group[0].length);
  return (group[1] ?? "").split(",").flatMap((choice) => expandBraces(before + choice + after));
}

/**
 * True when VS Code would use the pattern of an editor for this file: `{a,b}` is a choice, upper and lower case are
 * the same, and a pattern without a slash is for the name alone. `path` starts with the scheme, as in `file:/a/.env`.
 */
export function matchesEditorPattern(pattern: string, path: string): boolean {
  const target = (pattern.includes("/") ? path : basename(path)).toLowerCase();
  return expandBraces(pattern.toLowerCase()).some((choice) => matchGlob(choice, target, true));
}
