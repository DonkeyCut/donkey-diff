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
  stagingBlocks,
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

test("changes a line or two apart form one staging block, farther ones do not", () => {
  const old = "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\n";
  // b changes; c, d unchanged; e changes; f, g, h unchanged; i changes.
  const current = "a\nB\nc\nd\nE\nf\ng\nh\nI\nj\nk\n";
  const diff = parse(old, current);
  const unified = stagingBlocks(diff, false);
  assert.equal(unified.length, 2);
  assert.deepEqual(unified[0].selection, pick([1, 4], [1, 4]));
  assert.deepEqual(unified[0].changes, [0, 1]);
  assert.deepEqual(unified[1].selection, pick([8], [8]));
  assert.deepEqual(unified[1].changes, [2, 2]);
  // Staging the first block applies both of its changes and nothing else.
  assert.equal(
    applySelection(diff, unified[0].selection),
    "a\nB\nc\nd\nE\nf\ng\nh\ni\nj\nk\n",
  );
  // Each block is bounded by its first and last changed line on both sides.
  assert.deepEqual(unified[0].first, [
    { line: 2, side: "deletions" },
    { line: 2, side: "additions" },
  ]);
  assert.deepEqual(unified[0].last, [
    { line: 5, side: "deletions" },
    { line: 5, side: "additions" },
  ]);
  // Its rows run from b's change to e's, over the unchanged c between them.
  for (const split of [false, true]) {
    const [first, second] = stagingBlocks(diff, split);
    assert.deepEqual(changeAtRow(diff, first.rows[0], split), pick([1], [1]));
    assert.deepEqual(changeAtRow(diff, first.rows[1], split), pick([4], [4]));
    const c = first.rows[0] + (split ? 1 : 2);
    assert.equal(selectionSize(changeAtRow(diff, c, split)), 0);
    assert.ok(second.rows[0] > first.rows[1]);
  }
});

test("changes in separate hunks never share a staging block", () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i}\n`);
  const changed = [...lines];
  changed[2] = "first\n";
  changed[25] = "second\n";
  const diff = parse(lines.join(""), changed.join(""));
  assert.equal(diff.hunks.length, 2);
  const blocks = stagingBlocks(diff, false, 100);
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks[1].first, [
    { line: 26, side: "deletions" },
    { line: 26, side: "additions" },
  ]);
});
