// ABOUTME: Tests for JSON edits: a value reaches the key it was typed for, and nothing else in the file changes.
// ABOUTME: Run with `npm test` — bundled by esbuild and executed under node:test.

import { test } from "node:test";
import assert from "node:assert/strict";
import { addToJson, editJson, jsonParents, jsonRows } from "./jsonFile";
import type { TextChange } from "./model";

function apply(text: string, change: TextChange | undefined): string {
  assert.ok(change, "expected a change");
  return text.slice(0, change.start) + change.text + text.slice(change.end);
}

/** Type a value into the row that shows `value`. */
function typeOver(text: string, value: string, typed: string): string {
  const id = jsonRows(text)?.find((row) => row.value === value)?.id;
  assert.ok(id, `no row shows ${value}`);
  return apply(text, editJson(text, { id, typed }));
}

function add(text: string, parentName: string, key: string, value: string): string {
  const parent = jsonParents(text)?.find(({ name }) => name === parentName);
  assert.ok(parent, `no parent ${parentName}`);
  return apply(text, addToJson(text, { parentId: parent.id, key, value }));
}

test("a value reaches its own key when another path reads the same", () => {
  const text = '{ "smtp.password": "dotted", "smtp": { "password": "nested" } }';
  assert.equal(typeOver(text, "dotted", "NEW"), text.replace("dotted", "NEW"));
  assert.equal(typeOver(text, "nested", "NEW"), text.replace("nested", "NEW"));
  assert.deepEqual(
    jsonRows(text)?.flatMap((row) => row.name ?? []),
    ['["smtp.password"]', "smtp.password"]
  );

  const twice = '{ "token": "first", "token": "second" }';
  assert.equal(typeOver(twice, "second", "NEW"), twice.replace("second", "NEW"));
});

test("an edit changes only its value: long numbers, layout and the last line break stay", () => {
  const text = '{\n    "guildId": 1234567890123456789,\n    "ratio": 1.0, "list": [1,2],\n\t"token": "a \\"quoted\\" one"\n}\n';
  assert.equal(typeOver(text, 'a "quoted" one', "new"), text.replace('a \\"quoted\\" one', "new"));
  assert.equal(jsonRows(text)?.[0].value, "1234567890123456789");
});

test("a typed value keeps the type of the value it replaces when it can", () => {
  const cases = [
    ["80", "8080", "8080"],
    ["80", "1234567890123456789", "1234567890123456789"],
    ["80", " 08 ", "8"],
    ["80", "none", '"none"'],
    ["80", "", '""'],
    ["true", "false", "false"],
    ["true", "yes", '"yes"'],
    ["null", "null", "null"],
    ["null", "0", '"0"'],
    ['"80"', "81", '"81"'],
  ];
  for (const [replaced, typed, written] of cases) {
    const text = `{ "a": ${replaced} }`;
    const shown = replaced.replace(/"/g, "");
    assert.equal(typeOver(text, shown, typed), `{ "a": ${written} }`, `${typed} over ${replaced}`);
  }
});

test("a new value goes where it was asked to, laid out like its neighbours", () => {
  const text = '{\n  "id": 1234567890123456789,\n  "x.y": {},\n  "list": [\n    "a"\n  ]\n}\n';
  assert.equal(add(text, "", "key", "v"), text.replace("  ]\n}", '  ],\n  "key": "v"\n}'));
  assert.equal(add(text, '["x.y"]', "key", "v"), text.replace("{}", '{\n    "key": "v"\n  }'));
  assert.equal(add(text, "list", "", "v"), text.replace('"a"', '"a",\n    "v"'));

  assert.equal(add('{ "a": [], "b": [1, 2] }', "a", "", "v"), '{ "a": ["v"], "b": [1, 2] }');
  assert.equal(add('{ "a": [], "b": [1, 2] }', "b", "", "v"), '{ "a": [], "b": [1, 2, "v"] }');
  assert.equal(add("{}", "", "key", "v"), '{\n  "key": "v"\n}');
});

test("a file that is not valid JSON has no rows and takes no edit", () => {
  const text = '{ "token": "a", }';
  assert.equal(jsonRows(text), undefined);
  assert.equal(jsonParents(text), undefined);
  assert.equal(editJson(text, { id: '1:["token"]', typed: "b" }), undefined);
});
