// ABOUTME: Tests for the files Shush protects by default. This is the core of the extension, so each name has its line.
// ABOUTME: Run with `npm test`, from the root of the repo.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUILT_IN_PATTERN, isBuiltIn, prefersText, VIEW_TYPE } from "./builtIn";

interface Manifest {
  contributes: { customEditors: { viewType: string; priority: string; selector: { filenamePattern: string }[] }[] };
}

test("package.json gives VS Code the same pattern, once", () => {
  const { contributes } = JSON.parse(readFileSync("package.json", "utf8")) as Manifest;
  assert.deepEqual(
    contributes.customEditors.map(({ viewType, priority, selector }) => ({ viewType, priority, selector })),
    // Two patterns that match one file make VS Code ask which editor to use.
    [{ viewType: VIEW_TYPE, priority: "default", selector: [{ filenamePattern: BUILT_IN_PATTERN }] }]
  );
});

test("every name of an env file is protected, in any folder and any case", () => {
  const names = [
    ".env", ".env.local", ".env.production", ".env.production.local", ".env.example", ".env.",
    "prod.env", "my.prod.env", ".prod.env", "with space.env",
    ".dev.vars", ".dev.vars.local", ".dev.vars.staging.local",
    ".ENV", ".Env.Test", "Staging.ENV", ".DEV.VARS",
  ];
  for (const name of names) {
    for (const folder of ["file:/", "file:/work/app/", "file:/work/.config/a b/", "file:/c:/work/", "vscode-remote:/work/"]) {
      assert.ok(isBuiltIn(folder + name), folder + name);
    }
  }
});

test("other files are not", () => {
  const names = ["notes.txt", "env", "env.md", ".envrc", ".environment", "dev.vars", "x.dev.vars", ".env/readme.md", "app.env.js", ".dev.varsx"];
  for (const name of names) {
    assert.ok(!isBuiltIn(`file:/work/${name}`), name);
  }
});

test("a person who set the text editor for a file keeps it", () => {
  const text = [{ "*.env": "default" }, { "**/.env": "default" }, { "**/{.env,.env.*}": "default" }, { "*.ENV": "default" }, { "[.x]env": "default" }, { "file:/work/.env": "default" }];
  for (const associations of text) {
    assert.ok(prefersText(associations, "file:/work/.env"), JSON.stringify(associations));
  }
});

test("any other setting does not take the protection away", () => {
  const others = [undefined, null, "x", {}, { "*.md": "default" }, { "*.env": VIEW_TYPE }, { "*.env": "other.editor" }, { ".env.local": "default" }, { "/work/.env": "default" }, { "[!.]env": "default" }, { "[z-a].env": "default", "[.env": "default" }];
  for (const associations of others) {
    assert.ok(!prefersText(associations, "file:/work/.env"), JSON.stringify(associations));
  }
});

test("the longest pattern decides, as in VS Code", () => {
  const associations = { "*.env": "default", "prod.env": VIEW_TYPE };
  assert.ok(prefersText(associations, "file:/work/.env"));
  assert.ok(!prefersText(associations, "file:/work/prod.env"));
});
