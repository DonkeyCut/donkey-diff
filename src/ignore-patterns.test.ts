import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ignoreOptions } from "./ignore-patterns.js";

test("ignore options cover the file, its extension and its folders", () => {
  assert.deepEqual(ignoreOptions("src/app/main.ts", false), [
    { label: "'src/app/main.ts'", pattern: "/src/app/main.ts" },
    { label: "All '*.ts' Files", pattern: "*.ts" },
    { label: "'src/app/'", pattern: "/src/app/" },
    { label: "'src/'", pattern: "/src/" },
  ]);
  assert.deepEqual(ignoreOptions("build", true), [
    { label: "'build/'", pattern: "/build/" },
  ]);
  assert.equal(ignoreOptions(".env", false).length, 1);
});

test("escaped patterns match only the literal path in git", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ignore-patterns-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    const name = "odd [name]*?#!.txt";
    writeFileSync(
      path.join(dir, ".gitignore"),
      ignoreOptions(name, false)[0].pattern + "\n",
    );
    const check = (file: string) => {
      try {
        execFileSync("git", ["check-ignore", "-q", "--no-index", file], {
          cwd: dir,
        });
        return true;
      } catch {
        return false;
      }
    };
    assert.equal(check(name), true);
    assert.equal(check("odd n.txt"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
