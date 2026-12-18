import { expect, test, type Page } from "@playwright/test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { fileContent, git, writeLines } from "../bridge/git";
import type { FileContent } from "../src/types";

let server: ViteDevServer;
let origin: string;
let repo: string;

test.beforeAll(async () => {
  server = await createServer({
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  origin = server.resolvedUrls!.local[0];
});
test.afterAll(async () => {
  await server?.close();
});
test.beforeEach(async () => {
  repo = await mkdtemp(path.join(os.tmpdir(), "donkey-lines-"));
  await git(repo, ["init", "-b", "main"]);
  await git(repo, ["config", "user.email", "tests@example.com"]);
  await git(repo, ["config", "user.name", "Test"]);
  await writeFile(path.join(repo, "notes.txt"), "one\ntwo\nthree\nfour\n");
  await git(repo, ["add", "."]);
  await git(repo, ["commit", "-m", "Initial"]);
});
test.afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
});

/** Renders the diff pane with the same line menu the app builds. */
async function show(page: Page, content: FileContent, layer?: string) {
  await page.route("**/lines-test", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<html><body><output id="calls" aria-label="Calls"></output><div id="root" style="height:90vh;display:flex"></div><script type="module">
      import RefreshRuntime from '/@react-refresh';
      RefreshRuntime.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => type => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const { default: React } = await import('/node_modules/.vite/deps/react.js');
      const { default: ReactDOM } = await import('/node_modules/.vite/deps/react-dom_client.js');
      const { DiffPane } = await import('/src/components/DiffPane.tsx');
      const { diffLineMenu, diffBlockActions } = await import('/src/components/diff-line-menu.ts');
      await import('/src/styles.css');
      const content = ${JSON.stringify(content)};
      const record = value => { document.getElementById('calls').textContent = JSON.stringify(value); };
      const context = {
        content, layer: ${JSON.stringify(layer)}, busy: false, editors: [], isMac: true,
        onCopy: text => record({ copy: text }),
        onLines: (operation, input) => record({ operation, ...input }),
      };
      function Fixture() {
        const [full, setFull] = React.useState(true);
        const [split, setSplit] = React.useState(false);
        return React.createElement(DiffPane, {
          content, fileMode: false, loading: false, full, split, setFull, setSplit,
          onResolve: () => {},
          lineMenu: target => diffLineMenu(target, context),
          blockActions: target => diffBlockActions(target, context),
        });
      }
      ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Fixture));
    </script></body></html>`,
    }),
  );
  await page.goto(`${origin}lines-test`);
}
async function calls(page: Page) {
  await expect(page.locator("#calls")).not.toBeEmpty();
  const value = JSON.parse((await page.locator("#calls").textContent())!);
  await page.evaluate(
    () => (document.getElementById("calls")!.textContent = ""),
  );
  return value;
}

test("a selected line is staged alone and the right-clicked change is discarded", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await writeFile(path.join(repo, "notes.txt"), "one\nTWO\nthree\nFOUR\n");
  await show(
    page,
    await fileContent(repo, "notes.txt", undefined, undefined, "unstaged"),
    "unstaged",
  );
  const diff = page.locator("diffs-container");
  await expect(diff).toContainText("FOUR");
  // Unified rows: one, -two, +TWO, three, -four, +FOUR. Select "+TWO" by its number.
  await diff
    .locator('[data-line-type="change-addition"][data-column-number="2"]')
    .first()
    .click();
  await diff.getByText("TWO", { exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Stage 1 Selected Line" }).click();
  const stage = await calls(page);
  expect(stage.operation).toBe("stage");
  await writeLines(repo, "notes.txt", "stage", stage.base, stage.content);
  // Only the addition was staged; the deletion of "two" stays unstaged.
  expect(await git(repo, ["show", ":notes.txt"])).toBe(
    "one\ntwo\nTWO\nthree\nfour\n",
  );

  await page.unrouteAll();
  await show(
    page,
    await fileContent(repo, "notes.txt", undefined, undefined, "unstaged"),
    "unstaged",
  );
  await expect(diff).toContainText("FOUR");
  await diff.getByText("FOUR", { exact: true }).click({ button: "right" });
  await expect(
    page.getByRole("menuitem", { name: "Stage This Change" }),
  ).toBeVisible();
  await page.getByRole("menuitem", { name: "Discard This Change…" }).click();
  const discard = await calls(page);
  await writeLines(repo, "notes.txt", "discard", discard.base, discard.content);
  expect(await readFile(path.join(repo, "notes.txt"), "utf8")).toBe(
    "one\nTWO\nthree\nfour\n",
  );
  expect(errors).toEqual([]);
});

test("hovering a block of changes offers to stage or discard it, and a selection narrows it", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await writeFile(
    path.join(repo, "notes.txt"),
    "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n",
  );
  await git(repo, ["commit", "-am", "Longer"]);
  // TWO and FOUR are one line apart, so they form one block; EIGHT is alone.
  await writeFile(
    path.join(repo, "notes.txt"),
    "one\nTWO\nthree\nFOUR\nfive\nsix\nseven\nEIGHT\n",
  );
  await show(
    page,
    await fileContent(repo, "notes.txt", undefined, undefined, "unstaged"),
    "unstaged",
  );
  const diff = page.locator("diffs-container");
  await expect(diff).toContainText("EIGHT");
  const toolbar = page.getByRole("toolbar", { name: "Change block" });
  await expect(toolbar).toHaveCount(0);
  await diff.getByText("three", { exact: true }).hover();
  await expect(toolbar).toBeVisible();
  await toolbar.getByRole("button", { name: "Stage", exact: true }).click();
  const stage = await calls(page);
  expect(stage.operation).toBe("stage");
  expect(stage.count).toBe(4);
  await writeLines(repo, "notes.txt", "stage", stage.base, stage.content);
  expect(await git(repo, ["show", ":notes.txt"])).toBe(
    "one\nTWO\nthree\nFOUR\nfive\nsix\nseven\neight\n",
  );

  // Hovering an unchanged line away from any block hides the buttons.
  await diff.getByText("six", { exact: true }).hover();
  await expect(toolbar).toHaveCount(0);
  await diff.getByText("EIGHT", { exact: true }).hover();
  await toolbar.getByRole("button", { name: "Discard Changes…" }).click();
  expect(await calls(page)).toMatchObject({ operation: "discard", count: 2 });

  // Selecting one line by its number narrows the buttons to that line.
  await diff
    .locator('[data-line-type="change-addition"][data-column-number="4"]')
    .first()
    .click();
  const lines = page.getByRole("toolbar", { name: "Selected lines" });
  await expect(lines).toBeVisible();
  await diff.getByText("EIGHT", { exact: true }).hover();
  await expect(toolbar).toHaveCount(0);
  await lines.getByRole("button", { name: "Stage 1 Line" }).click();
  const one = await calls(page);
  expect(one).toMatchObject({ operation: "stage", count: 1 });
  expect(one.content).toBe(
    "one\ntwo\nthree\nfour\nFOUR\nfive\nsix\nseven\neight\n",
  );
  expect(errors).toEqual([]);
});

test("the staged diff offers only to unstage a hovered block", async ({
  page,
}) => {
  await writeFile(path.join(repo, "notes.txt"), "one\nTWO\nthree\nfour\n");
  await git(repo, ["add", "notes.txt"]);
  await show(
    page,
    await fileContent(repo, "notes.txt", undefined, undefined, "staged"),
    "staged",
  );
  const diff = page.locator("diffs-container");
  await diff.getByText("TWO", { exact: true }).hover();
  const toolbar = page.getByRole("toolbar", { name: "Change block" });
  await expect(toolbar.getByRole("button")).toHaveText(["Unstage"]);
  await toolbar.getByRole("button", { name: "Unstage" }).click();
  const unstage = await calls(page);
  await writeLines(repo, "notes.txt", "unstage", unstage.base, unstage.content);
  expect(await git(repo, ["show", ":notes.txt"])).toBe(
    "one\ntwo\nthree\nfour\n",
  );
});

test("history diffs show no staging buttons", async ({ page }) => {
  await writeFile(path.join(repo, "notes.txt"), "one\nTWO\nthree\nfour\n");
  await show(
    page,
    await fileContent(repo, "notes.txt", undefined, undefined, "unstaged"),
  );
  const diff = page.locator("diffs-container");
  await diff.getByText("TWO", { exact: true }).hover();
  await expect(page.locator(".diff-block")).toHaveCount(0);
});

test("copy as patch and unstaging lines from the staged diff", async ({
  page,
}) => {
  await writeFile(path.join(repo, "notes.txt"), "one\nTWO\nthree\nFOUR\n");
  await git(repo, ["add", "notes.txt"]);
  await show(
    page,
    await fileContent(repo, "notes.txt", undefined, undefined, "staged"),
    "staged",
  );
  const diff = page.locator("diffs-container");
  await diff.getByText("TWO", { exact: true }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /Discard/ })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Copy as Patch" }).click();
  expect((await calls(page)).copy).toContain("-two\n+TWO\n");
  await diff.getByText("TWO", { exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Unstage This Change" }).click();
  const unstage = await calls(page);
  await writeLines(repo, "notes.txt", "unstage", unstage.base, unstage.content);
  expect(await git(repo, ["show", ":notes.txt"])).toBe(
    "one\ntwo\nthree\nFOUR\n",
  );
});

test("markdown and csv files can be viewed formatted", async ({ page }) => {
  const markdown: FileContent = {
    path: "README.md",
    old: "",
    current:
      "# Title\n\nSome **bold** text and a [link](other.md) and [an anchor](#token=from-readme).\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n",
    binary: false,
    conflict: false,
  };
  await show(page, markdown, "unstaged");
  await page.getByRole("button", { name: "Show formatted Markdown" }).click();
  const preview = page.getByRole("region", { name: "Markdown preview" });
  await expect(preview.getByRole("heading", { name: "Title" })).toBeVisible();
  await expect(preview.locator('[data-streamdown="strong"]')).toHaveText(
    "bold",
  );
  await expect(preview.getByRole("cell", { name: "2" })).toBeVisible();
  await expect(preview.locator("a")).toHaveCount(0);
  await expect(preview.locator(".markdown-link").first()).toHaveAttribute(
    "title",
    "other.md",
  );
  // Fragment links must not change location.hash, which re-runs bridge pairing.
  await expect(preview.locator(".markdown-link").nth(1)).toHaveAttribute(
    "title",
    "#token=from-readme",
  );
  await expect(preview).not.toContainText("[blocked]");
  await expect(
    page.getByRole("button", { name: "Show formatted Markdown" }),
  ).toHaveAttribute("aria-pressed", "true");

  await page.unrouteAll();
  await show(
    page,
    {
      path: "data/frequency.csv",
      old: "",
      current: 'name,count,notes\nalpha,3,"has, comma"\nbeta,5,plain\n',
      binary: false,
      conflict: false,
    },
    "unstaged",
  );
  // The choice to show formatted files is remembered.
  const table = page.getByRole("region", { name: "Table preview" });
  await expect(
    table.getByRole("columnheader", { name: "count" }),
  ).toBeVisible();
  await expect(table.getByRole("cell", { name: "has, comma" })).toBeVisible();
  await expect(table).toContainText("2 rows");
  await page.getByRole("button", { name: "Show formatted table" }).click();
  await expect(page.locator("diffs-container")).toContainText("alpha,3");
});
