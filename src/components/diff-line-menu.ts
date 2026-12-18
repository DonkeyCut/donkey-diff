import type { FileDiffMetadata } from "@pierre/diffs";
import type { ContextAction } from "@/components/ui/context-menu";
import type { LineTarget } from "@/components/PreparedDiff";
import type { StageLayer } from "@/components/StagingTree";
import type { DesktopEditor } from "@/desktop";
import type { FileContent } from "@/types";
import {
  allChanges,
  applySelection,
  fingerprint,
  revertSelection,
  selectionPatch,
  selectionSize,
} from "@/line-changes";

export type LineOperation = "stage" | "unstage" | "discard";
export type LineMenuContext = {
  content: FileContent;
  /** Set only for working-tree changes, where lines can be staged or discarded. */
  layer?: StageLayer;
  busy: boolean;
  editors: DesktopEditor[];
  isMac: boolean;
  onLines: (
    operation: LineOperation,
    input: { base: string; content: string; count: number },
  ) => void;
  onCopy: (text: string) => void;
  onReveal?: (editor: string, line: number) => void;
};
const exactness = new WeakMap<
  FileDiffMetadata,
  { content: FileContent; exact: boolean }
>();
/** Line edits rebuild the whole file from the diff, so it must hold both sides exactly. */
function isExact(diff: FileDiffMetadata, content: FileContent) {
  const known = exactness.get(diff);
  if (known?.content === content) return known.exact;
  const exact =
    !diff.isPartial &&
    diff.deletionLines.join("") === content.old &&
    diff.additionLines.join("") === content.current;
  exactness.set(diff, { content, exact });
  return exact;
}
/** Whether a target's lines can be rewritten, and the edit for each operation. */
function lineEdits(target: LineTarget, context: LineMenuContext) {
  const { diff, selection } = target;
  const { content, layer } = context;
  const count = selectionSize(selection);
  const exact = isExact(diff, content);
  const editable =
    !!layer && exact && !content.conflict && !content.binary && count > 0;
  const run = (operation: LineOperation) => () =>
    context.onLines(
      operation,
      operation === "stage"
        ? {
            base: fingerprint(content.old),
            content: applySelection(diff, selection),
            count,
          }
        : {
            base: fingerprint(content.current),
            content: revertSelection(diff, selection),
            count,
          },
    );
  return { count, exact, editable, run };
}
/** The buttons shown over a hovered block or a line selection; none where lines can't be edited. */
export function diffBlockActions(
  target: LineTarget,
  context: LineMenuContext,
): ContextAction[] {
  const { count, editable, run } = lineEdits(target, context);
  if (!editable) return [];
  const lines = target.fromSelection
    ? ` ${count} Line${count === 1 ? "" : "s"}`
    : "";
  if (context.layer === "staged")
    return [
      {
        label: `Unstage${lines}`,
        disabled: context.busy,
        onSelect: run("unstage"),
      },
    ];
  return [
    { label: `Stage${lines}`, disabled: context.busy, onSelect: run("stage") },
    {
      label: target.fromSelection ? `Discard${lines}…` : "Discard Changes…",
      disabled: context.busy,
      onSelect: run("discard"),
    },
  ];
}
export function diffLineMenu(
  target: LineTarget,
  context: LineMenuContext,
): ContextAction[] {
  const { diff, selection, fromSelection, line, text } = target;
  const { content, layer } = context;
  const { count, exact, editable, run } = lineEdits(target, context);
  const noun = fromSelection
    ? `${count} Selected Line${count === 1 ? "" : "s"}`
    : "This Change";
  const items: ContextAction[] = [];
  if (layer) {
    const unstaging = layer === "staged";
    items.push({
      label: count
        ? `${unstaging ? "Unstage" : "Stage"} ${noun}`
        : `${unstaging ? "Unstage" : "Stage"} Lines`,
      disabled: !editable || context.busy,
      onSelect: run(unstaging ? "unstage" : "stage"),
    });
    if (!unstaging)
      items.push({
        label: count ? `Discard ${noun}…` : "Discard Lines…",
        disabled: !editable || context.busy,
        onSelect: run("discard"),
      });
  }
  const lineEditors = context.editors.filter((editor) => editor.line);
  if (layer && line && context.onReveal && lineEditors.length)
    lineEditors.forEach((editor, index) =>
      items.push({
        label: `Reveal Line ${line} in ${editor.name}`,
        separatorBefore: index === 0,
        onSelect: () => context.onReveal!(editor.id, line),
      }),
    );
  items.push(
    {
      label: "Copy",
      shortcut: context.isMac ? "⌘C" : "Ctrl+C",
      separatorBefore: true,
      disabled: !text,
      onSelect: () => context.onCopy(text),
    },
    {
      label: count ? "Copy as Patch" : "Copy File as Patch",
      disabled: !exact || content.binary,
      onSelect: () =>
        context.onCopy(
          selectionPatch(
            diff,
            count ? selection : allChanges(diff),
            content.path,
            content.oldPath,
          ),
        ),
    },
  );
  return items;
}
