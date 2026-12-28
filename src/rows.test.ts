// ABOUTME: Tests for what the rows show and where an edit lands: no part of a secret as a name, no value on another key.
// ABOUTME: Run with `npm test` — bundled by esbuild and executed under node:test.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Row } from "./model";
import { changeFor, parseText, type Format } from "./rows";

/** Its last line reads like a name with an empty value. */
const KEY = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\nU2VjcmV0VGFpbA==\n-----END PRIVATE KEY-----";

function rowOf(text: string, format: Format, label: string): Row {
  const row = parseText(text, format).rows.find((candidate) => candidate.label === label);
  assert.ok(row, `no row ${label}`);
  return row;
}

/** Type into a row that was drawn from `seen`, while the file holds `text` by now. */
function type(label: string, typed: string, seen: string, text: string, format: Format = "env"): string | undefined {
  const { id = "", value: shown = "" } = rowOf(seen, format, label);
  const change = changeFor(text, format, { id, shown, typed });
  return change && text.slice(0, change.start) + change.text + text.slice(change.end);
}

const labels = (text: string) => parseText(text, "env").rows.map((row) => row.label);

test("a key over several lines is one value, and no line of it shows as a name", () => {
  const ways = [`"${KEY}"`, `'${KEY}' # note`, KEY, `${KEY}\n${KEY}`, `"${KEY}`];
  for (const way of ways) {
    for (const text of [`A=1\nPRIVATE_KEY=${way}\nB=2\n`, `A=1\r\nPRIVATE_KEY=${way.replace(/\n/g, "\r\n")}\r\nB=2`]) {
      assert.deepEqual(labels(text), ["A", "PRIVATE_KEY", "B"], text);
      assert.ok(rowOf(text, "env", "PRIVATE_KEY").value?.includes("U2VjcmV0VGFpbA=="));
    }
  }
});

test("no line of a key without a name shows as a name", () => {
  const indented = KEY.replace(/^/gm, "  ");
  for (const text of [KEY, `A=1\n${KEY}\nB=2`, `A=1\nkey: |\n${indented}\nB=2`, `A=1\n# OLD_KEY=${KEY}\nB=2`]) {
    assert.deepEqual(labels(text), text === KEY ? [] : ["A", "B"], text);
  }
});

test("a stray quote or a cut-off key hides only its own line", () => {
  assert.deepEqual(labels('A="abc\nB=1\nC="x"\nD=it\'s\nE=\'\'\n'), ["A", "B", "C", "D", "E"]);
  assert.deepEqual(labels(`A=-----BEGIN PRIVATE KEY-----\nB=1\nC=${KEY}\nD=1`), ["A", "B", "C", "D"]);
  assert.deepEqual(labels('A="-----BEGIN PRIVATE KEY-----\\n..."\nB="-----END"'), ["A", "B"]);
});

test("a value with several lines takes no edit, because the field would drop its line breaks", () => {
  const env = `PRIVATE_KEY="${KEY}"\n`;
  assert.equal(type("PRIVATE_KEY", "new", env, env), undefined);
  const json = JSON.stringify({ private_key: KEY });
  assert.equal(type("private_key", "new", json, json, "json"), undefined);
});

test("an edit of an env value keeps its name, its spacing and every other line", () => {
  const text = "# note\n  export  TOKEN = old # mine\r\nA=\n\nTOKEN=second";
  assert.equal(type("export  TOKEN", "new", text, text), text.replace("old # mine", "new"));
  assert.equal(type("A", "1", text, text), text.replace("A=", "A=1"));
  assert.equal(type("TOKEN", "a\nB=injected", text, text), text.replace("second", "a B=injected"));
});

test("an edit finds its key again when other lines moved while the person typed", () => {
  assert.equal(type("B", "typed", "A=1\nB=2\n", "NEW=0\nA=1\nB=2\n"), "NEW=0\nA=1\nB=typed\n");
  assert.equal(type("B", "typed", '{"A":"1","B":"2"}', '{"NEW":"0","B":"2"}', "json"), '{"NEW":"0","B":"typed"}');
});

test("an edit is refused when its row no longer shows what the person saw", () => {
  assert.equal(type("B", "typed", "A=1\nB=2\n", "A=1\nC=2\n"), undefined);
  assert.equal(type("B", "typed", "A=1\nB=2\n", "A=1\nB=changed\n"), undefined);
  assert.equal(type("[1]", "typed", '["a","b"]', '["new","a","b"]', "json"), undefined);
});

test("a JSON file that can't be read is one masked block that takes no edit", () => {
  const text = '{ "token": "abc", }';
  const { rows, note } = parseText(text, "json");
  assert.deepEqual(rows, [{ depth: 0, label: "(entire file)", value: text }]);
  assert.ok(note);
});
