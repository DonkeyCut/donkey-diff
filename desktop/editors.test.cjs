const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, mkdir, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { installedEditors, lineUrl } = require("./editors.cjs");

test("only installed editors are offered, and only on macOS", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "donkey-diff-editors-"));
  try {
    await mkdir(path.join(root, "Zed.app"));
    await mkdir(path.join(root, "TextEdit.app"));
    assert.deepEqual(await installedEditors("darwin", [root]), [
      { id: "zed", name: "Zed", line: true },
      { id: "textedit", name: "TextEdit", line: false },
    ]);
    assert.deepEqual(await installedEditors("linux", [root]), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("editor line URLs escape each path segment", () => {
  assert.equal(
    lineUrl("vscode", "/Users/me/my repo/a#b.ts", 12),
    "vscode://file/Users/me/my%20repo/a%23b.ts:12",
  );
});
