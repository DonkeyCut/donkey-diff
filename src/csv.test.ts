import { test } from "node:test";
import assert from "node:assert/strict";
import { delimiterFor, parseCsv } from "./csv.js";

test("csv parsing handles quotes, embedded delimiters and line breaks", () => {
  assert.deepEqual(
    parseCsv('a,b,c\n1,"x, y","say ""hi"""\r\n2,"two\nlines",\n').rows,
    [
      ["a", "b", "c"],
      ["1", "x, y", 'say "hi"'],
      ["2", "two\nlines", ""],
    ],
  );
  assert.deepEqual(parseCsv("﻿a,b").rows, [["a", "b"]]);
  assert.deepEqual(parseCsv("").rows, []);
});

test("csv parsing stops at the row limit and reports truncation", () => {
  const result = parseCsv("1\n2\n3\n4\n", ",", 2);
  assert.deepEqual(result.rows, [["1"], ["2"]]);
  assert.equal(result.truncated, true);
  assert.equal(parseCsv("1\n2\n", ",", 2).truncated, false);
  assert.deepEqual(parseCsv("a\tb", delimiterFor("x.TSV")).rows, [["a", "b"]]);
});
