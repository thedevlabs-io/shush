// ABOUTME: Tests for moving open text tabs to the redacted editor: nothing stays raw, nothing typed is lost,
// ABOUTME: and a file the person wants as text stays that way. Run with `npm test`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { TabSwapper, type TextTab } from "./swap";

const tab = (key: string, more: Partial<TextTab> = {}): TextTab => ({
  key, isDirty: false, isActive: false, inActiveGroup: true, group: 1, ...more,
});

/** VS Code with these text tabs. Opening the redacted editor leaves the text tab, as VS Code does. */
function make(...tabs: TextTab[]) {
  const world = { tabs, redacted: new Set<string>(), opened: [] as string[], failed: [] as string[], broken: "", stuck: false, during: () => {} };
  const swapper = new TabSwapper<TextTab>({
    textTabs: () => [...world.tabs],
    hasRedacted: (key) => world.redacted.has(key),
    openRedacted: async ({ key, group }) => {
      await Promise.resolve();
      if (key === world.broken) {
        throw new Error("no");
      }
      world.redacted.add(key);
      world.opened.push(`${key}@${group}`);
      world.during();
    },
    close: (closing) => {
      if (world.stuck) {
        return Promise.reject(new Error("no"));
      }
      world.tabs = world.tabs.filter((each) => !closing.includes(each));
      for (const { key, isDirty } of closing) {
        assert.ok(!isDirty || world.tabs.some((each) => each.key === key), "the last tab with unsaved changes was closed");
      }
      return Promise.resolve();
    },
    failed: (key) => void world.failed.push(key),
  });
  const save = async (key: string) => {
    world.tabs = world.tabs.map((each) => (each.key === key ? { ...each, isDirty: false } : each));
    await swapper.changed(key);
  };
  return { world, swapper, save, left: () => world.tabs.map(({ key }) => key) };
}

const all = () => true;

test("every open file moves, in all groups, the ones in view first and the others from the back", async () => {
  const { world, swapper, left } = make(tab("a"), tab("b"), tab("c", { isActive: true }), tab("d", { group: 2, isActive: true, inActiveGroup: false }));
  await swapper.sweep(all);
  assert.deepEqual(world.opened, ["c@1", "d@2", "b@1", "a@1"]);
  assert.deepEqual(left(), []);
});

test("a file that does not match stays", async () => {
  const { swapper, left } = make(tab("a"), tab("notes"));
  await swapper.sweep(({ key }) => key === "a");
  assert.deepEqual(left(), ["notes"]);
});

test("a file in two groups moves once, to where it is in view, and no text tab stays", async () => {
  const { world, swapper, left } = make(tab("a"), tab("a", { group: 2, isActive: true, inActiveGroup: false }));
  await swapper.sweep(all);
  assert.deepEqual(world.opened, ["a@2"]);
  assert.deepEqual(left(), []);
});

test("a tab with unsaved changes stays until the file is saved", async () => {
  const { world, swapper, save, left } = make(tab("a", { isDirty: true }));
  await swapper.sweep(all);
  assert.ok(world.redacted.has("a"));
  assert.deepEqual(left(), ["a"]);
  await swapper.changed("a"); // still not saved
  assert.deepEqual(left(), ["a"]);
  await save("a");
  assert.deepEqual(left(), []);
});

test("a save does not close a text tab the person asked for", async () => {
  const { swapper, save, left } = make(tab("a", { isDirty: true }));
  await swapper.sweep(all);
  swapper.allow("a");
  await save("a");
  assert.deepEqual(left(), ["a"]);
});

test("a save does not close the only tab of a file", async () => {
  const { world, swapper, save, left } = make(tab("a", { isDirty: true }));
  await swapper.sweep(all);
  world.redacted.clear();
  await save("a");
  assert.deepEqual(left(), ["a"]);
});

test("a file the person wants as text stays, until its last text tab closes", async () => {
  const { world, swapper, left } = make(tab("a"));
  swapper.allow("a");
  await swapper.sweep(all);
  swapper.closed("a"); // moved to another group: one is left
  await swapper.sweep(all);
  await swapper.protect("a");
  assert.deepEqual(world.opened, []);
  assert.deepEqual(left(), ["a"]);

  world.tabs = [];
  swapper.closed("a");
  world.tabs = [tab("a")];
  await swapper.sweep(all);
  assert.deepEqual(left(), []);
});

test("asking for text while the file moves is respected", async () => {
  const { world, swapper, left } = make(tab("a"));
  world.during = () => swapper.allow("a");
  await swapper.sweep(all);
  assert.deepEqual(left(), ["a"]);
});

test("a file that can't move is reported, and the others still move", async () => {
  const { world, swapper, left } = make(tab("a"), tab("b"), tab("c"));
  world.broken = "b";
  await swapper.sweep(all);
  assert.deepEqual(world.failed, ["b"]);
  assert.deepEqual(left(), ["b"]);
  world.broken = "";
  await swapper.protect("b");
  assert.deepEqual(left(), []);
});

test("two sweeps at once open a file once", async () => {
  const { world, swapper } = make(tab("a"));
  await Promise.all([swapper.sweep(all), swapper.sweep(all)]);
  assert.deepEqual(world.opened, ["a@1"]);
});

test("with unsaved changes in two groups, only the tab behind the redacted editor stays", async () => {
  const { world, swapper, save, left } = make(
    tab("a", { isDirty: true, isActive: true, inActiveGroup: false }),
    tab("a", { group: 2, isDirty: true, isActive: true })
  );
  await swapper.sweep(all);
  assert.deepEqual(world.opened, ["a@2"]);
  assert.deepEqual(world.tabs.map(({ group }) => group), [2]);
  await save("a");
  assert.deepEqual(left(), []);
});

test("a save does not close a text tab that never waited for one", async () => {
  const { world, save, left } = make(tab("a", { isDirty: true }));
  world.redacted.add("a");
  await save("a");
  assert.deepEqual(left(), ["a"]);
});

test("a tab that does not close is reported, at once or after a save", async () => {
  const { world, swapper, save } = make(tab("a"), tab("b", { isDirty: true }));
  world.stuck = true;
  await swapper.sweep(all);
  assert.deepEqual(world.failed, ["a"]);
  await save("b");
  assert.deepEqual(world.failed, ["a", "b"]);
});
