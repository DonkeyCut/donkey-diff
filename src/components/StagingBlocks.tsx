import {
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import type {
  FileDiffMetadata,
  SelectedLineRange,
  VirtualizedFileDiff,
} from "@pierre/diffs";
import type { ContextAction } from "@/components/ui/context-menu";
import type { LineTarget } from "@/components/PreparedDiff";
import {
  selectRows,
  selectionSize,
  stagingBlocks,
  type LineAnchor,
  type LineSelection,
  type StagingBlock,
} from "@/line-changes";

export type StagingBlocksHandle = {
  /** Re-reads where the shown block renders, after the diff lays out again. */
  measure: () => void;
  /** Shows the block holding a change, for keyboard navigation between changes. */
  show: (change: number) => void;
};
/** The changed lines inside a line-number selection, in either diff style. */
export function rangeSelection(
  view: VirtualizedFileDiff,
  diff: FileDiffMetadata,
  range: SelectedLineRange,
  split: boolean,
): LineSelection | undefined {
  const start = view.getLineIndex(range.start, range.side);
  const end = view.getLineIndex(range.end, range.endSide ?? range.side);
  if (!start || !end) return;
  const chosen = selectRows(
    diff,
    split ? start[1] : start[0],
    split ? end[1] : end[0],
    split,
  );
  return selectionSize(chosen) ? chosen : undefined;
}
function sameSelection(a: LineSelection, b: LineSelection) {
  if (a === b) return true;
  const same = (x: Set<number>, y: Set<number>) =>
    x.size === y.size && [...x].every((index) => y.has(index));
  return same(a.deletions, b.deletions) && same(a.additions, b.additions);
}
type Shown = {
  key: string;
  top: number;
  height: number;
  selection: LineSelection;
  fromSelection: boolean;
};
/**
 * Outlines the block of changes under the pointer, or the selected lines,
 * with buttons to stage or discard it. The diff is passed as children so
 * hovering re-renders only this overlay, never the diff itself.
 */
export function StagingBlocks({
  ref,
  view,
  diff,
  split,
  selected,
  actions,
  children,
}: {
  ref?: Ref<StagingBlocksHandle>;
  view: RefObject<VirtualizedFileDiff | null>;
  /** Unset while the diff for the current file is still being prepared. */
  diff?: FileDiffMetadata;
  split: boolean;
  selected: SelectedLineRange | null;
  actions?: (target: LineTarget) => ContextAction[];
  children: ReactNode;
}) {
  // Callers rebuild actions on every render; only whether they exist matters here.
  const enabled = !!actions;
  const blocks = useMemo(
    () => (diff && enabled ? stagingBlocks(diff, split) : []),
    [diff, split, enabled],
  );
  // Tied to the blocks it indexes, so a new diff never shows a stale block.
  const [hovered, setHovered] = useState<{
    blocks: StagingBlock[];
    index: number;
  } | null>(null);
  const active = hovered?.blocks === blocks ? hovered.index : null;
  const setActive = (index: number | null) =>
    setHovered((previous) =>
      index == null
        ? null
        : previous?.blocks === blocks && previous.index === index
          ? previous
          : { blocks, index },
    );
  const [shown, setShown] = useState<Shown | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const measure = () => {
    const instance = view.current;
    let next: Shown | null = null;
    let region:
      (Omit<Shown, "top" | "height"> & { anchors: LineAnchor[] }) | undefined;
    if (instance && diff && selected) {
      const selection = rangeSelection(instance, diff, selected, split);
      if (selection)
        region = {
          key: `lines:${selected.start}:${selected.side}:${selected.end}:${selected.endSide}`,
          selection,
          fromSelection: true,
          anchors: [
            { line: selected.start, side: selected.side ?? "additions" },
            {
              line: selected.end,
              side: selected.endSide ?? selected.side ?? "additions",
            },
          ],
        };
    }
    const block = active == null ? undefined : blocks[active];
    if (!region && block)
      region = {
        key: `block:${active}`,
        selection: block.selection,
        fromSelection: false,
        anchors: [...block.first, ...block.last],
      };
    if (instance && region) {
      const positions = region.anchors.flatMap(
        (anchor) => instance.getLinePosition(anchor.line, anchor.side) ?? [],
      );
      if (positions.length) {
        const top = Math.min(...positions.map((p) => p.top));
        const bottom = Math.max(...positions.map((p) => p.top + p.height));
        const { anchors: _anchors, ...rest } = region;
        next = { ...rest, top, height: bottom - top };
      }
    }
    setShown((previous) =>
      previous &&
      next &&
      previous.key === next.key &&
      previous.top === next.top &&
      previous.height === next.height &&
      sameSelection(previous.selection, next.selection)
        ? previous
        : next,
    );
  };
  useImperativeHandle(ref, () => ({
    measure,
    show(change) {
      const index = blocks.findIndex(
        (block) => change >= block.changes[0] && change <= block.changes[1],
      );
      setActive(index < 0 ? null : index);
    },
  }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(measure, [active, blocks, selected, diff, split]);
  const items =
    shown && diff && actions
      ? actions({
          diff,
          selection: shown.selection,
          fromSelection: shown.fromSelection,
          text: "",
        })
      : [];
  // Keyboard focus keeps the buttons up; a mouse click's focus does not.
  const focused = () => !!toolbar.current?.querySelector(":focus-visible");
  return (
    <div
      ref={surface}
      className="diff-surface"
      onPointerMove={(event) => {
        if (!blocks.length || toolbar.current?.contains(event.target as Node))
          return;
        let row: number | undefined;
        for (const node of event.nativeEvent.composedPath()) {
          if (!(node instanceof Element)) continue;
          const index = node.getAttribute("data-line-index");
          if (index == null) continue;
          const [unified, sideBySide] = index.split(",").map(Number);
          row = split ? sideBySide : unified;
          break;
        }
        const index =
          row == null
            ? -1
            : blocks.findIndex(
                (block) => row >= block.rows[0] && row <= block.rows[1],
              );
        setActive(index < 0 ? null : index);
      }}
      onPointerLeave={() => {
        if (!focused()) setActive(null);
      }}
    >
      {children}
      {shown && items.length > 0 && (
        <div
          className={`diff-block${shown.fromSelection ? " lines" : ""}`}
          style={{ top: shown.top, height: shown.height }}
        >
          <div
            ref={toolbar}
            className="diff-block-actions"
            role="toolbar"
            aria-label={shown.fromSelection ? "Selected lines" : "Change block"}
            onBlur={(event) => {
              if (
                !toolbar.current?.contains(event.relatedTarget as Node) &&
                !surface.current?.matches(":hover")
              )
                setActive(null);
            }}
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={item.disabled}
                onClick={item.onSelect}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
