// ABOUTME: A JSON file as rows, and each change to it as a change of only the characters it concerns.
// ABOUTME: Never writes parsed JSON back, because that rounds long numbers. No vscode import, so unit-testable.

import { idMaker, type Row, type TextChange } from "./model";

/** The keys and indices that lead from the root to a value. */
type JsonPath = (string | number)[];

interface JsonNode {
  /** The same for as long as the path stays, whatever moves around it. */
  id: string;
  path: JsonPath;
  kind: "object" | "array" | "value";
  /** Offsets of the value in the text. */
  start: number;
  end: number;
  /** The white space in front of its key, or in front of the value itself in an array. */
  lead: string;
}

/** An object or array that can take a new value. */
export interface JsonParent {
  id: string;
  /** Empty for the root. */
  name: string;
  isArray: boolean;
  keys: string[];
}

const TOKEN = /"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g;
const CONTAINERS: Record<string, "object" | "array"> = { "{": "object", "[": "array" };
const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/** Every value in file order, a container before its members, or undefined when the text isn't valid JSON. */
function readNodes(text: string): JsonNode[] | undefined {
  try {
    JSON.parse(text);
  } catch {
    return undefined;
  }
  const tokens = [...text.matchAll(TOKEN)];
  const nodes: JsonNode[] = [];
  const makeId = idMaker();
  let next = 0;

  const readMembers = (parent: JsonNode): void => {
    for (let index = 0; !/^[}\]]$/.test(tokens[next][0]); index++) {
      if (tokens[next][0] === ",") {
        next++;
      }
      const member = tokens[next];
      const previous = tokens[next - 1];
      const lead = text.slice(previous.index + previous[0].length, member.index);
      if (parent.kind === "array") {
        readValue([...parent.path, index], lead);
      } else {
        next += 2; // the key and its colon
        readValue([...parent.path, JSON.parse(member[0]) as string], lead);
      }
    }
    parent.end = tokens[next++].index + 1;
  };

  const readValue = (path: JsonPath, lead: string): void => {
    const token = tokens[next++];
    const node: JsonNode = {
      id: makeId(JSON.stringify(path)),
      path,
      kind: CONTAINERS[token[0]] ?? "value",
      start: token.index,
      end: token.index + token[0].length,
      lead,
    };
    nodes.push(node);
    if (node.kind !== "value") {
      readMembers(node);
    }
  };

  readValue([], "");
  return nodes;
}

/** a.b[0].c, with a key in quotes when it holds a dot or a bracket itself: ["a.b"]. */
function pathName(path: JsonPath): string {
  const steps = path.map((step) =>
    typeof step === "string" && /^[^.[\]]+$/.test(step) ? `.${step}` : `[${JSON.stringify(step)}]`
  );
  return steps.join("").replace(/^\./, "");
}

/** The rows of a JSON file, or undefined when it isn't valid. Containers are header rows, and the root has none. */
export function jsonRows(text: string): Row[] | undefined {
  const nodes = readNodes(text);
  return nodes
    ?.filter((node) => node.path.length > 0 || node.kind === "value")
    .map((node) => {
      const last = node.path.at(-1) ?? "";
      const label = typeof last === "number" ? `[${last}]` : last;
      const depth = Math.max(node.path.length - 1, 0);
      if (node.kind !== "value") {
        return { depth, label, container: true };
      }
      const raw = text.slice(node.start, node.end);
      const value = raw.startsWith('"') ? (JSON.parse(raw) as string) : raw;
      return { depth, label, id: node.id, name: pathName(node.path), value };
    });
}

/** What to write for a typed value: the type of the value it replaces when the text allows it, otherwise a string. */
function literal(replaced: string, typed: string): string {
  const trimmed = typed.trim();
  if (JSON_NUMBER.test(replaced) && trimmed !== "") {
    if (JSON_NUMBER.test(trimmed)) {
      return trimmed;
    }
    if (Number.isFinite(Number(trimmed))) {
      return String(Number(trimmed));
    }
  }
  const isBoolean = ["true", "false"].includes(replaced) && ["true", "false"].includes(typed);
  const isNull = replaced === "null" && typed === "null";
  return isBoolean || isNull ? typed : JSON.stringify(typed);
}

/** Put a typed value in place of the one with this id. Undefined when the file has no such value. */
export function editJson(text: string, { id, typed }: { id: string; typed: string }): TextChange | undefined {
  const node = readNodes(text)?.find((candidate) => candidate.id === id);
  if (node?.kind !== "value") {
    return undefined;
  }
  return { start: node.start, end: node.end, text: literal(text.slice(node.start, node.end), typed) };
}

function membersOf(parent: JsonNode, nodes: JsonNode[]): JsonNode[] {
  return nodes.filter(
    (node) =>
      node.path.length === parent.path.length + 1 && node.start > parent.start && node.end < parent.end
  );
}

/** Every object and array, or undefined when the text isn't valid JSON. */
export function jsonParents(text: string): JsonParent[] | undefined {
  const nodes = readNodes(text);
  return nodes
    ?.filter((node) => node.kind !== "value")
    .map((node) => ({
      id: node.id,
      name: pathName(node.path),
      isArray: node.kind === "array",
      keys: membersOf(node, nodes).map((member) => String(member.path.at(-1))),
    }));
}

interface NewMember {
  parentId: string;
  /** Not used in an array. */
  key: string;
  value: string;
}

/** Add a value at the end of an object or array, laid out like the member before it. */
export function addToJson(text: string, { parentId, key, value }: NewMember): TextChange | undefined {
  const nodes = readNodes(text) ?? [];
  const parent = nodes.find((node) => node.id === parentId);
  if (!parent || parent.kind === "value") {
    return undefined;
  }
  const member = parent.kind === "array" ? JSON.stringify(value) : `${JSON.stringify(key)}: ${JSON.stringify(value)}`;
  const last = membersOf(parent, nodes).at(-1);
  if (last) {
    return { start: last.end, end: last.end, text: `,${last.lead}${member}` };
  }
  const inside = { start: parent.start + 1, end: parent.end - 1 };
  const isInOneLine = parent.path.length > 0 && !text.trim().includes("\n");
  if (isInOneLine) {
    return { ...inside, text: member };
  }
  const line = text.slice(text.lastIndexOf("\n", parent.start) + 1, parent.start);
  const outer = /^[ \t]*/.exec(line)?.[0] ?? "";
  const step = /^([ \t]+)\S/m.exec(text)?.[1] ?? "  ";
  return { ...inside, text: `\n${outer}${step}${member}\n${outer}` };
}
