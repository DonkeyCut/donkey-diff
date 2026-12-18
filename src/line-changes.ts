import type { FileDiffMetadata, SelectionSide } from "@pierre/diffs";

/** Zero-based indexes into a full-file diff's deletionLines and additionLines. */
export type LineSelection = { deletions: Set<number>; additions: Set<number> };

type ChangeRow = {
  row: number;
  side: "deletions" | "additions";
  index: number;
  block: number;
};

/**
 * Lists every changed line with the row the viewer renders it on. The rows use
 * the viewer's own coordinates, so a selection or a right-clicked row can be
 * matched to the lines it covers in either diff style.
 */
function changeRows(diff: FileDiffMetadata, split: boolean) {
  const rows: ChangeRow[] = [];
  let block = 0;
  for (const hunk of diff.hunks) {
    let unified = hunk.unifiedLineStart;
    let sideBySide = hunk.splitLineStart;
    for (const content of hunk.hunkContent) {
      if (content.type === "context") {
        unified += content.lines;
        sideBySide += content.lines;
        continue;
      }
      for (let k = 0; k < content.deletions; k++)
        rows.push({
          row: split ? sideBySide + k : unified + k,
          side: "deletions",
          index: content.deletionLineIndex + k,
          block,
        });
      for (let k = 0; k < content.additions; k++)
        rows.push({
          row: split ? sideBySide + k : unified + content.deletions + k,
          side: "additions",
          index: content.additionLineIndex + k,
          block,
        });
      unified += content.deletions + content.additions;
      sideBySide += Math.max(content.deletions, content.additions);
      block++;
    }
  }
  return rows;
}
function toSelection(rows: ChangeRow[]): LineSelection {
  const selection: LineSelection = {
    deletions: new Set(),
    additions: new Set(),
  };
  for (const row of rows) selection[row.side].add(row.index);
  return selection;
}
/** The changed lines rendered between two rows, inclusive. */
export function selectRows(
  diff: FileDiffMetadata,
  from: number,
  to: number,
  split: boolean,
) {
  const first = Math.min(from, to);
  const last = Math.max(from, to);
  return toSelection(
    changeRows(diff, split).filter((r) => r.row >= first && r.row <= last),
  );
}
/** The contiguous block of changes that a row belongs to, if any. */
export function changeAtRow(
  diff: FileDiffMetadata,
  row: number,
  split: boolean,
) {
  const rows = changeRows(diff, split);
  const hit = rows.find((r) => r.row === row);
  return toSelection(hit ? rows.filter((r) => r.block === hit.block) : []);
}
/** Unchanged lines that may separate changes still offered as one block. */
const BLOCK_GAP = 2;
export type LineAnchor = { line: number; side: SelectionSide };
export type StagingBlock = {
  selection: LineSelection;
  /** Rows the block spans, including unchanged lines between its changes. */
  rows: [number, number];
  /** Indexes into changeTargets of the first and last change it holds. */
  changes: [number, number];
  /** The block's first and last line on each side, to measure where it renders. */
  first: LineAnchor[];
  last: LineAnchor[];
};
/**
 * Groups changes into the blocks offered for staging: changes separated by
 * no more than BLOCK_GAP unchanged lines belong together, like one edit.
 */
export function stagingBlocks(
  diff: FileDiffMetadata,
  split: boolean,
  gap = BLOCK_GAP,
) {
  const blocks: StagingBlock[] = [];
  let change = 0;
  for (const hunk of diff.hunks) {
    let unified = hunk.unifiedLineStart;
    let sideBySide = hunk.splitLineStart;
    let open: StagingBlock | undefined;
    let between = 0;
    const deletionLine = (index: number) =>
      hunk.deletionStart + index - hunk.deletionLineIndex;
    const additionLine = (index: number) =>
      hunk.additionStart + index - hunk.additionLineIndex;
    for (const content of hunk.hunkContent) {
      if (content.type === "context") {
        unified += content.lines;
        sideBySide += content.lines;
        between += content.lines;
        continue;
      }
      const height = split
        ? Math.max(content.deletions, content.additions)
        : content.deletions + content.additions;
      const start = split ? sideBySide : unified;
      const first: LineAnchor[] = [];
      const last: LineAnchor[] = [];
      if (content.deletions) {
        first.push({
          line: deletionLine(content.deletionLineIndex),
          side: "deletions",
        });
        last.push({
          line: deletionLine(content.deletionLineIndex + content.deletions - 1),
          side: "deletions",
        });
      }
      if (content.additions) {
        first.push({
          line: additionLine(content.additionLineIndex),
          side: "additions",
        });
        last.push({
          line: additionLine(content.additionLineIndex + content.additions - 1),
          side: "additions",
        });
      }
      if (!open || between > gap) {
        open = {
          selection: { deletions: new Set(), additions: new Set() },
          rows: [start, start + height - 1],
          changes: [change, change],
          first,
          last,
        };
        blocks.push(open);
      } else {
        open.rows[1] = start + height - 1;
        open.changes[1] = change;
        open.last = last;
      }
      for (let k = 0; k < content.deletions; k++)
        open.selection.deletions.add(content.deletionLineIndex + k);
      for (let k = 0; k < content.additions; k++)
        open.selection.additions.add(content.additionLineIndex + k);
      between = 0;
      unified += content.deletions + content.additions;
      sideBySide += Math.max(content.deletions, content.additions);
      change++;
    }
  }
  return blocks;
}
export function allChanges(diff: FileDiffMetadata) {
  return toSelection(changeRows(diff, false));
}
export function selectionSize(selection: LineSelection) {
  return selection.deletions.size + selection.additions.size;
}
function changeBlocks(diff: FileDiffMetadata) {
  return diff.hunks.flatMap((hunk) =>
    hunk.hunkContent.flatMap((content) =>
      content.type === "change" ? [content] : [],
    ),
  );
}
/** Joins lines, adding a line break where a line without one is followed by more. */
function joinLines(lines: string[]) {
  let text = "";
  for (const line of lines) {
    if (text && !text.endsWith("\n"))
      text += line.endsWith("\r\n") ? "\r\n" : "\n";
    text += line;
  }
  return text;
}
/** The old side with only the selected changes applied: what staging them writes. */
export function applySelection(
  diff: FileDiffMetadata,
  selection: LineSelection,
) {
  const old = diff.deletionLines;
  const lines: string[] = [];
  let cursor = 0;
  for (const block of changeBlocks(diff)) {
    lines.push(...old.slice(cursor, block.deletionLineIndex));
    for (let k = 0; k < block.deletions; k++)
      if (!selection.deletions.has(block.deletionLineIndex + k))
        lines.push(old[block.deletionLineIndex + k]);
    for (let k = 0; k < block.additions; k++)
      if (selection.additions.has(block.additionLineIndex + k))
        lines.push(diff.additionLines[block.additionLineIndex + k]);
    cursor = block.deletionLineIndex + block.deletions;
  }
  lines.push(...old.slice(cursor));
  return joinLines(lines);
}
/** The new side with the selected changes undone: what discarding or unstaging them writes. */
export function revertSelection(
  diff: FileDiffMetadata,
  selection: LineSelection,
) {
  const current = diff.additionLines;
  const lines: string[] = [];
  let cursor = 0;
  for (const block of changeBlocks(diff)) {
    lines.push(...current.slice(cursor, block.additionLineIndex));
    for (let k = 0; k < block.deletions; k++)
      if (selection.deletions.has(block.deletionLineIndex + k))
        lines.push(diff.deletionLines[block.deletionLineIndex + k]);
    for (let k = 0; k < block.additions; k++)
      if (!selection.additions.has(block.additionLineIndex + k))
        lines.push(current[block.additionLineIndex + k]);
    cursor = block.additionLineIndex + block.additions;
  }
  lines.push(...current.slice(cursor));
  return joinLines(lines);
}
type PatchLine = { kind: " " | "-" | "+"; text: string };
/** A unified diff of the selected changes, applicable to the old side. */
export function selectionPatch(
  diff: FileDiffMetadata,
  selection: LineSelection,
  path: string,
  oldPath = path,
  context = 3,
) {
  const old = diff.deletionLines;
  const entries: PatchLine[] = [];
  let cursor = 0;
  for (const block of changeBlocks(diff)) {
    for (const text of old.slice(cursor, block.deletionLineIndex))
      entries.push({ kind: " ", text });
    for (let k = 0; k < block.deletions; k++)
      entries.push({
        kind: selection.deletions.has(block.deletionLineIndex + k) ? "-" : " ",
        text: old[block.deletionLineIndex + k],
      });
    for (let k = 0; k < block.additions; k++)
      if (selection.additions.has(block.additionLineIndex + k))
        entries.push({
          kind: "+",
          text: diff.additionLines[block.additionLineIndex + k],
        });
    cursor = block.deletionLineIndex + block.deletions;
  }
  for (const text of old.slice(cursor)) entries.push({ kind: " ", text });
  const changed = entries.flatMap((entry, index) =>
    entry.kind === " " ? [] : [index],
  );
  if (!changed.length) return "";
  // Group changes whose surrounding context would overlap into one hunk.
  const ranges: [number, number][] = [];
  for (const index of changed) {
    const start = Math.max(0, index - context);
    const end = Math.min(entries.length - 1, index + context);
    const last = ranges.at(-1);
    if (last && start <= last[1] + 1) last[1] = end;
    else ranges.push([start, end]);
  }
  const created = !old.length;
  const removed = !applySelection(diff, selection);
  let patch = `diff --git a/${oldPath} b/${path}\n--- ${created ? "/dev/null" : `a/${oldPath}`}\n+++ ${removed ? "/dev/null" : `b/${path}`}\n`;
  let oldLine = 1;
  let newLine = 1;
  let position = 0;
  for (const [start, end] of ranges) {
    for (; position < start; position++) {
      if (entries[position].kind !== "+") oldLine++;
      if (entries[position].kind !== "-") newLine++;
    }
    const body = entries.slice(start, end + 1);
    const oldCount = body.filter((e) => e.kind !== "+").length;
    const newCount = body.filter((e) => e.kind !== "-").length;
    patch += `@@ -${oldCount ? oldLine : oldLine - 1},${oldCount} +${newCount ? newLine : newLine - 1},${newCount} @@\n`;
    for (const entry of body) {
      patch += entry.kind + entry.text;
      if (!entry.text.endsWith("\n"))
        patch += "\n\\ No newline at end of file\n";
    }
    for (; position <= end; position++) {
      if (entries[position].kind !== "+") oldLine++;
      if (entries[position].kind !== "-") newLine++;
    }
  }
  return patch;
}
/**
 * A short fingerprint of a file's text. The bridge compares it with the file
 * on disk so line edits never overwrite content the user has not seen.
 */
export function fingerprint(text: string) {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995) ^ (b >>> 15);
  }
  return `${text.length.toString(36)}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}
