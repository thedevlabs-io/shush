// ABOUTME: Tests for ConfigStore against files in memory: a mistake in .shushrc.json never takes protection away silently.
// ABOUTME: Run with `npm test` — bundled by esbuild and executed under node:test.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ConfigStore } from "./config";

const FOLDER = "file:///p";
const MISTAKES = [
  '{ "patterns": ["**/creds.json",] }',
  '{ "patterns": "**/creds.json" }',
  '{ "pattern": ["**/creds.json"] }',
  '{ "patterns": ["**/creds.json", 1] }',
  "[]",
  "",
];

function make(text?: string) {
  const file = { text };
  const warnings: string[] = [];
  const store = new ConfigStore({
    folders: () => [FOLDER],
    settingsPatterns: () => ["**/from-settings.json"],
    read: () => Promise.resolve(file.text),
    write: (_folder, next) => {
      file.text = next;
      return Promise.resolve();
    },
    warn: (message) => void warnings.push(message),
  });
  return { file, warnings, store };
}

test("patterns come from the settings and from the file", async () => {
  const { store, warnings } = make('{ "patterns": ["**/creds.json"] }');
  await store.reload();
  assert.deepEqual(store.extraPatterns, ["**/from-settings.json", "**/creds.json"]);
  assert.deepEqual(warnings, []);
});

test("a folder without a config file is no mistake", async () => {
  const { store, warnings } = make();
  await store.reload();
  assert.deepEqual(store.extraPatterns, ["**/from-settings.json"]);
  assert.deepEqual(warnings, []);
});

test("a mistake is reported once, and the patterns from before it stay until it is fixed", async () => {
  for (const mistake of MISTAKES) {
    const { store, file, warnings } = make('{ "patterns": ["**/creds.json"] }');
    await store.reload();
    file.text = mistake;
    await store.reload();
    await store.reload();
    assert.ok(store.extraPatterns.includes("**/creds.json"), mistake);
    assert.equal(warnings.length, 1, mistake);
    assert.match(warnings[0], /\.shushrc\.json/);

    file.text = '{ "patterns": ["**/other.json"] }';
    await store.reload();
    assert.deepEqual(store.extraPatterns, ["**/from-settings.json", "**/other.json"]);
    file.text = mistake;
    await store.reload();
    assert.equal(warnings.length, 2, "a new mistake is reported again");
  }
});

test("a mistake that is there from the start is reported", async () => {
  const { store, warnings } = make(MISTAKES[0]);
  await store.reload();
  assert.equal(warnings.length, 1);
});

test("a new pattern is never written over a file with a mistake", async () => {
  for (const mistake of MISTAKES) {
    const { store, file } = make(mistake);
    await assert.rejects(store.add(FOLDER, "**/new.json"), /\.shushrc\.json can't be read/);
    assert.equal(file.text, mistake);
  }
});

test("a new pattern joins the ones in the file, and other keys stay", async () => {
  const { store, file } = make('{ "$schema": "s", "patterns": ["**/creds.json"] }');
  assert.equal(await store.add(FOLDER, "**/new.json"), true);
  assert.deepEqual(JSON.parse(file.text ?? ""), { $schema: "s", patterns: ["**/creds.json", "**/new.json"] });
  assert.equal(await store.add(FOLDER, "**/new.json"), false);

  const empty = make();
  await empty.store.add(FOLDER, "**/new.json");
  assert.deepEqual(JSON.parse(empty.file.text ?? ""), { patterns: ["**/new.json"] });
});
