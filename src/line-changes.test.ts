import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseDiffFromFile } from "@pierre/diffs";
import {
  allChanges,
  applySelection,
  changeAtRow,
  fingerprint,
  revertSelection,
  selectRows,
  selectionPatch,
  selectionSize,
  type LineSelection,
} from "./line-changes.js";

const parse = (old: string, current: string) =>
  parseDiffFromFile(
    { name: "file.txt", contents: old },
    { name: "file.txt", contents: current },
  );
const pick = (deletions: number[], additions: number[]): LineSelection => ({
  deletions: new Set(deletions),
  additions: new Set(additions),
});

test("full and empty selections reproduce each side exactly", () => {
  for (const [old, current] of [
    ["a\nb\nc\n", "a\nB\nc\nd\n"],
    ["a\nb", "a\nb\n"],
    ["", "new\nfile\n"],
    ["gone\n", ""],
    ["x\r\ny\r\n", "x\r\nY\r\n"],
  ]) {
    const diff = parse(old, current);
    const all = allChanges(diff);
    const none = pick([], []);
    assert.equal(applySelection(diff, all), current);
    assert.equal(applySelection(diff, none), old);
    assert.equal(revertSelection(diff, all), old);
    assert.equal(revertSelection(diff, none), current);
  }
});

test("staging or discarding one of several changes touches only that change", () => {
  const old = "one\ntwo\nthree\nfour\nfive\n";
  const current = "one\nTWO\nthree\nfour\nFIVE\nsix\n";
  const diff = parse(old, current);
  // Line indexes: "two" is deletion 1, "TWO" is addition 1.
  const first = pick([1], [1]);
  assert.equal(applySelection(diff, first), "one\nTWO\nthree\nfour\nfive\n");
  assert.equal(
    revertSelection(diff, first),
    "one\ntwo\nthree\nfour\nFIVE\nsix\n",
  );
  // Only the appended line.
  const appended = pick([], [5]);
  assert.equal(
    applySelection(diff, appended),
    "one\ntwo\nthree\nfour\nfive\nsix\n",
  );
  assert.equal(
    revertSelection(diff, appended),
    "one\nTWO\nthree\nfour\nFIVE\n",
  );
});

test("adding after a last line without a line break inserts one", () => {
  const diff = parse("a\nb", "a\nb\nc\n");
  // Old "b" (no newline) became "b\n", and "c\n" was added. Stage only "c".
  const c = diff.additionLines.indexOf("c\n");
  assert.equal(applySelection(diff, pick([], [c])), "a\nb\nc\n");
});

test("selected rows map to the lines rendered there in both diff styles", () => {
  const diff = parse("a\nb\nc\n", "a\nB\nc\n");
  // Unified rows: a=0, -b=1, +B=2, c=3. Split rows: a=0, b|B=1, c=2.
  assert.deepEqual(selectRows(diff, 2, 2, false), pick([], [1]));
  assert.deepEqual(selectRows(diff, 0, 1, false), pick([1], []));
  assert.deepEqual(selectRows(diff, 1, 1, true), pick([1], [1]));
  assert.deepEqual(changeAtRow(diff, 2, false), pick([1], [1]));
  assert.equal(selectionSize(changeAtRow(diff, 0, false)), 0);
});

test("a selection patch applies with git to give the staged result", () => {
  const old = Array.from({ length: 30 }, (_, i) => `line ${i + 1}\n`);
  const current = [...old];
  current[2] = "changed 3\n";
  current.splice(20, 1, "changed 21\n", "extra\n");
  const diff = parse(old.join(""), current.join(""));
  const selection = selectRows(diff, 0, 1000, false);
  selection.additions.delete(diff.additionLines.indexOf("extra\n"));
  const dir = mkdtempSync(path.join(tmpdir(), "line-patch-"));
  try {
    writeFileSync(path.join(dir, "file.txt"), old.join(""));
    writeFileSync(
      path.join(dir, "change.patch"),
      selectionPatch(diff, selection, "file.txt"),
    );
    execFileSync("git", ["apply", "change.patch"], { cwd: dir });
    assert.equal(
      readFileSync(path.join(dir, "file.txt"), "utf8"),
      applySelection(diff, selection),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fingerprints differ when text changes", () => {
  assert.equal(fingerprint("abc"), fingerprint("abc"));
  assert.notEqual(fingerprint("abc"), fingerprint("abd"));
  assert.notEqual(fingerprint("a\n"), fingerprint("a\r\n"));
});
