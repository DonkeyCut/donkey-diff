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
export function diffLineMenu(
  target: LineTarget,
  context: LineMenuContext,
): ContextAction[] {
  const { diff, selection, fromSelection, line, text } = target;
  const { content, layer } = context;
  const count = selectionSize(selection);
  const noun = fromSelection
    ? `${count} Selected Line${count === 1 ? "" : "s"}`
    : "This Change";
  // Line edits rebuild the whole file from the diff, so it must hold both sides exactly.
  const exact =
    !diff.isPartial &&
    diff.deletionLines.join("") === content.old &&
    diff.additionLines.join("") === content.current;
  const editable =
    !!layer && exact && !content.conflict && !content.binary && count > 0;
  const items: ContextAction[] = [];
  if (layer) {
    const unstaging = layer === "staged";
    items.push({
      label: count
        ? `${unstaging ? "Unstage" : "Stage"} ${noun}`
        : `${unstaging ? "Unstage" : "Stage"} Lines`,
      disabled: !editable || context.busy,
      onSelect: () =>
        unstaging
          ? context.onLines("unstage", {
              base: fingerprint(content.current),
              content: revertSelection(diff, selection),
              count,
            })
          : context.onLines("stage", {
              base: fingerprint(content.old),
              content: applySelection(diff, selection),
              count,
            }),
    });
    if (!unstaging)
      items.push({
        label: count ? `Discard ${noun}…` : "Discard Lines…",
        disabled: !editable || context.busy,
        onSelect: () =>
          context.onLines("discard", {
            base: fingerprint(content.current),
            content: revertSelection(diff, selection),
            count,
          }),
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
