// ABOUTME: Tests for the two matchers: the patterns of a person, and the patterns of VS Code for editors.
// ABOUTME: Run with `npm test`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesEditorPattern, matchGlob } from "./glob";

test("the pattern of a person knows *, ** and ?", () => {
  assert.ok(matchGlob("**/*.secrets.json", "a/b/x.secrets.json"));
  assert.ok(matchGlob("**/firebase.json", "firebase.json"));
  assert.ok(matchGlob("a?.json", "ab.json"));
  assert.ok(!matchGlob("*.json", "a/b.json"));
  assert.ok(matchGlob("app/[id]/x.json", "app/[id]/x.json"), "a bracket in a folder name is a bracket");
  assert.ok(!matchGlob("app/[id]/x.json", "app/i/x.json"));
});

test("the pattern of an editor follows VS Code", () => {
  assert.ok(matchesEditorPattern("*.ENV", "file:/a/b/prod.env"));
  assert.ok(matchesEditorPattern("**/{a,b{c,d}}.env", "file:/x/bd.env"));
  assert.ok(matchesEditorPattern("[a-c].env", "file:/x/b.env"));
  assert.ok(!matchesEditorPattern("[!a-c].env", "file:/x/b.env"));
  assert.ok(!matchesEditorPattern("[z-a].env", "file:/x/b.env"), "a set that makes no sense");
});
