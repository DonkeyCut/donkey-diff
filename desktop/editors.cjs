const path = require("node:path");
const os = require("node:os");
const { access } = require("node:fs/promises");
const { execFile } = require("node:child_process");

// Editors offered in Open With and Reveal Line. A URL scheme or command line
// tool opens a file at a line; editors with neither open the file only.
const EDITORS = [
  {
    id: "vscode",
    name: "Visual Studio Code",
    app: "Visual Studio Code.app",
    scheme: "vscode",
  },
  { id: "cursor", name: "Cursor", app: "Cursor.app", scheme: "cursor" },
  { id: "windsurf", name: "Windsurf", app: "Windsurf.app", scheme: "windsurf" },
  {
    id: "zed",
    name: "Zed",
    app: "Zed.app",
    cli: "Contents/MacOS/cli",
    args: (file, line) => [`${file}:${line}`],
  },
  {
    id: "sublime",
    name: "Sublime Text",
    app: "Sublime Text.app",
    cli: "Contents/SharedSupport/bin/subl",
    args: (file, line) => [`${file}:${line}`],
  },
  {
    id: "xcode",
    name: "Xcode",
    app: "Xcode.app",
    cli: "Contents/Developer/usr/bin/xed",
    args: (file, line) => ["-l", String(line), file],
  },
  { id: "textedit", name: "TextEdit", app: "TextEdit.app" },
];
const folders = () => [
  "/Applications",
  path.join(os.homedir(), "Applications"),
  "/System/Applications",
];
async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}
async function locate(editor, roots = folders()) {
  for (const root of roots) {
    const candidate = path.join(root, editor.app);
    if (await exists(candidate)) return candidate;
  }
}
/** Installed editors, in the fixed order above. macOS only. */
async function installedEditors(platform = process.platform, roots) {
  if (platform !== "darwin") return [];
  const found = await Promise.all(
    EDITORS.map(async (editor) =>
      (await locate(editor, roots)) ? editor : undefined,
    ),
  );
  return found
    .filter(Boolean)
    .map((editor) => ({
      id: editor.id,
      name: editor.name,
      line: !!(editor.scheme || editor.cli),
    }));
}
function run(command, args) {
  return new Promise((resolve, reject) =>
    execFile(command, args, { timeout: 15000 }, (error, _stdout, stderr) =>
      error
        ? reject(new Error(String(stderr).trim() || error.message))
        : resolve(),
    ),
  );
}
/** The file URL an editor's scheme handler opens at a line, e.g. vscode://file/a/b.ts:12. */
function lineUrl(scheme, file, line) {
  const encoded = file.split("/").map(encodeURIComponent).join("/");
  return `${scheme}://file${encoded}:${line}`;
}
async function openWithApp(appPath, file) {
  if (!appPath.endsWith(".app")) throw new Error("Choose an application");
  await run("open", ["-a", appPath, file]);
}
async function openInEditor(id, file, line, openExternal) {
  const editor = EDITORS.find((entry) => entry.id === id);
  if (!editor) throw new Error("Unknown editor");
  const appPath = await locate(editor);
  if (!appPath) throw new Error(`${editor.name} is not installed`);
  const lineNumber = Number(line);
  if (!Number.isInteger(lineNumber) || lineNumber < 1)
    return openWithApp(appPath, file);
  if (editor.scheme)
    return openExternal(lineUrl(editor.scheme, file, lineNumber));
  if (editor.cli)
    return run(path.join(appPath, editor.cli), editor.args(file, lineNumber));
  return openWithApp(appPath, file);
}
module.exports = {
  installedEditors,
  openInEditor,
  openWithApp,
  lineUrl,
  EDITORS,
};
