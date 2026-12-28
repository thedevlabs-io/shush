// ABOUTME: An env file as rows, and each edit as a change of only the characters it concerns.
// ABOUTME: A value over several lines is one value, so no part of a key shows up as a name. No vscode import.

import { envKeyName, idMaker, sanitizeEnvValue, type Row, type TextChange } from "./model";

interface EnvValue {
  id: string;
  label: string;
  /** Offsets of the value in the text. */
  start: number;
  end: number;
}

/** A name with its equals sign, up to where the value starts. Or a whole key without a name, whose last line can read like one. */
const NAME = /^([^\S\r\n]*(?:export[^\S\r\n]+)?[\w.-]+)[^\S\r\n]*=[^\S\r\n]*|-----BEGIN(?:(?!-----BEGIN)[^])*?-----END.*/gm;

/** From a quote to the same quote at the end of a line. dotenv reads quotes over several lines the same way. */
const QUOTED = /(["'`])(?:\\\1|(?!\1)[^])*\1[^\S\r\n]*(?:#.*)?$/my;

/** A pasted key or certificate, also without quotes. The blocks of a certificate chain are one value. */
const PEM = /["'`]?(?:-----BEGIN(?:(?!-----BEGIN)[^])*?-----END.*(?:\r?\n(?=-----BEGIN))?)+/y;

const REST_OF_LINE = /.*/y;

function endOfValue(text: string, start: number): number {
  for (const shape of [QUOTED, PEM, REST_OF_LINE]) {
    shape.lastIndex = start;
    if (shape.test(text)) {
      return shape.lastIndex;
    }
  }
  return start;
}

function readValues(text: string): EnvValue[] {
  const values: EnvValue[] = [];
  const makeId = idMaker();
  NAME.lastIndex = 0;
  for (let name = NAME.exec(text); name; name = NAME.exec(text)) {
    if (name[1] === undefined) {
      continue;
    }
    const label = name[1].trim();
    const start = NAME.lastIndex;
    const end = endOfValue(text, start);
    values.push({ id: makeId(label), label, start, end });
    NAME.lastIndex = end;
  }
  return values;
}

export function envRows(text: string): Row[] {
  return readValues(text).map(({ id, label, start, end }) => ({
    depth: 0,
    label,
    id,
    name: envKeyName(label),
    value: text.slice(start, end),
  }));
}

/** Put a typed value in place of the one with this id. Undefined when the file has no such value. */
export function editEnv(text: string, { id, typed }: { id: string; typed: string }): TextChange | undefined {
  const value = readValues(text).find((candidate) => candidate.id === id);
  return value && { start: value.start, end: value.end, text: sanitizeEnvValue(typed) };
}
