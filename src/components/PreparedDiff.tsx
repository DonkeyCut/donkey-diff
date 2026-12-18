import {
  memo,
  useEffect,
  useState,
  useRef,
  useImperativeHandle,
  type Ref,
  type ComponentProps,
} from "react";
import { FileDiff, File, useVirtualizer } from "@pierre/diffs/react";
import {
  VirtualizedFileDiff,
  type FileDiffMetadata,
  type SelectedLineRange,
} from "@pierre/diffs";
import { changeTargets } from "@/change-navigation";
import { ContextMenu, type ContextAction } from "@/components/ui/context-menu";
import {
  StagingBlocks,
  rangeSelection,
  type StagingBlocksHandle,
} from "@/components/StagingBlocks";
import { changeAtRow, type LineSelection } from "@/line-changes";
import DiffWorker from "@/workers/diff.worker?worker&inline";
import type { FileContent } from "@/types";

type Props = {
  ref?: Ref<ChangeNavigation>;
  onChangesReady?: (count: number) => void;
  onOverviewReady?: (markers: ChangeMarker[]) => void;
  content: FileContent;
  options: ComponentProps<typeof FileDiff>["options"];
  fileMode?: boolean;
  /** Builds the right-click menu for the lines under the pointer or selected. */
  lineMenu?: (target: LineTarget) => ContextAction[];
  /** Builds the buttons shown over the hovered block of changes or the selected lines. */
  blockActions?: (target: LineTarget) => ContextAction[];
};
export type LineTarget = {
  diff: FileDiffMetadata;
  /** Changed lines the menu acts on: the selection, else the change clicked. */
  selection: LineSelection;
  fromSelection: boolean;
  /** New-side line number under the pointer, for opening an editor there. */
  line?: number;
  /** Text the user highlighted, which the custom menu must still let them copy. */
  text: string;
};
export type ChangeMarker = {
  top: number;
  side: "additions" | "deletions";
  line: number;
};
export type ChangeNavigation = {
  jump: (direction: -1 | 1) => void;
  jumpTo: (index: number) => void;
};
type PreparedResult = {
  source: FileContent;
  diff?: FileDiffMetadata;
  error?: string;
};
// Entries disappear when the bounded file-content cache releases their source.
const prepared = new WeakMap<FileContent, PreparedResult>();
/** Parsing runs in a disposable worker so switching away cancels expensive work. */
export const PreparedDiff = memo(function PreparedDiff({
  content,
  options,
  fileMode,
  ref,
  onChangesReady,
  onOverviewReady,
  lineMenu,
  blockActions,
}: Props) {
  const [selectedLines, setSelectedLines] = useState<SelectedLineRange | null>(
    null,
  );
  const [menuTarget, setMenuTarget] = useState<LineTarget | null>(null);
  // A new comparison invalidates line numbers from the previous one.
  useEffect(() => {
    setSelectedLines(null);
    setMenuTarget(null);
  }, [content]);
  const virtualizer = useVirtualizer();
  const instance = useRef<VirtualizedFileDiff | null>(null);
  const blocks = useRef<StagingBlocksHandle>(null);
  const cursor = useRef<{
    source: FileContent;
    index: number;
    scrollTop: number;
  } | null>(null);
  const [lastResult, setResult] = useState<PreparedResult>();
  const result = prepared.get(content) ?? lastResult;
  useEffect(() => {
    if (!fileMode && result?.source !== content) return;
    onChangesReady?.(
      !fileMode && result?.source === content && result.diff
        ? changeTargets(result.diff).length
        : 0,
    );
  }, [content, fileMode, result, onChangesReady]);
  useImperativeHandle(
    ref,
    () => ({
      jumpTo(index) {
        if (
          fileMode ||
          result?.source !== content ||
          !result.diff ||
          !instance.current ||
          !virtualizer
        )
          return;
        const target = changeTargets(result.diff)[index];
        if (!target) return;
        const position = instance.current.getLinePosition(
          target.line,
          target.side,
        );
        if (!position) return;
        virtualizer.scrollTo({
          top: Math.max(0, (instance.current.top ?? 0) + position.top - 8),
          behavior: "instant",
        });
        blocks.current?.show(index);
        cursor.current = {
          source: content,
          index,
          scrollTop: virtualizer.getScrollTop(),
        };
      },
      jump(direction) {
        if (
          fileMode ||
          result?.source !== content ||
          !result.diff ||
          !instance.current ||
          !virtualizer
        )
          return;
        const view = instance.current;
        const targets = changeTargets(result.diff);
        if (!targets.length) return;
        const positions = targets.map(
          (target) =>
            (view.top ?? 0) +
            (view.getLinePosition(target.line, target.side)?.top ?? 0),
        );
        const scrollTop = virtualizer.getScrollTop();
        const previous = cursor.current;
        let index: number;
        if (
          previous?.source === content &&
          Math.abs(previous.scrollTop - scrollTop) < 3
        ) {
          index =
            (previous.index + direction + targets.length) % targets.length;
        } else if (direction === 1) {
          index = positions.findIndex((top) => top > scrollTop + 2);
          if (index < 0) index = 0;
        } else {
          index = -1;
          positions.forEach((top, candidate) => {
            if (top < scrollTop - 2) index = candidate;
          });
          if (index < 0) index = targets.length - 1;
        }
        virtualizer.scrollTo({
          top: Math.max(0, positions[index] - 8),
          behavior: "instant",
        });
        blocks.current?.show(index);
        cursor.current = {
          source: content,
          index,
          scrollTop: virtualizer.getScrollTop(),
        };
      },
    }),
    [content, result, fileMode, virtualizer],
  );
  useEffect(() => {
    if (fileMode) return;
    const cached = prepared.get(content);
    if (cached) {
      setResult(cached);
      return;
    }
    const worker = new DiffWorker();
    let stopped = false;
    const timeout = setTimeout(() => {
      stopped = true;
      worker.terminate();
      setResult({
        source: content,
        error:
          "This comparison is taking too long. You can select another file.",
      });
    }, 20000);
    worker.onmessage = ({
      data,
    }: MessageEvent<{ fileDiff?: FileDiffMetadata; error?: string }>) => {
      if (stopped) return;
      clearTimeout(timeout);
      const next = { source: content, diff: data.fileDiff, error: data.error };
      if (data.fileDiff) prepared.set(content, next);
      setResult(next);
      worker.terminate();
    };
    worker.onerror = () => {
      if (stopped) return;
      clearTimeout(timeout);
      setResult({
        source: content,
        error: "Could not prepare this diff. Try selecting the file again.",
      });
      worker.terminate();
    };
    worker.postMessage({
      name: content.path,
      old: content.conflict ? content.ours || "" : content.old,
      current: content.conflict ? content.theirs || "" : content.current,
      key: crypto.randomUUID(),
    });
    return () => {
      stopped = true;
      clearTimeout(timeout);
      worker.terminate();
    };
  }, [content, fileMode]);
  if (fileMode)
    return (
      <File
        file={{ name: content.path, contents: content.current }}
        options={{
          theme: options?.theme,
          themeType: options?.themeType,
          overflow: options?.overflow,
          disableFileHeader: true,
          unsafeCSS: options?.unsafeCSS,
        }}
      />
    );
  if (!result)
    return (
      <div className="empty" role="status">
        <span className="spinner" />
        Preparing diff…
      </div>
    );
  if (result.error)
    return (
      <div className="empty" role="alert">
        {result.error}
      </div>
    );
  return result.diff ? (
    <>
      {result.source !== content && (
        <span className="diff-loading-indicator" role="status">
          Preparing diff…
        </span>
      )}
      <StagingBlocks
        ref={blocks}
        view={instance}
        diff={result.source === content ? result.diff : undefined}
        split={options?.diffStyle === "split"}
        selected={lineMenu ? selectedLines : null}
        actions={blockActions}
      >
        <DiffMenu
          enabled={!!lineMenu && result.source === content}
          items={menuTarget && lineMenu ? lineMenu(menuTarget) : []}
          onTarget={(event) => {
            const diff = result.diff!;
            const split = options?.diffStyle === "split";
            let row: number | undefined;
            let line: number | undefined;
            const path = event.nativeEvent.composedPath();
            const shadow = path.find(
              (node): node is ShadowRoot => node instanceof ShadowRoot,
            ) as
              | (ShadowRoot & { getSelection?: () => Selection | null })
              | undefined;
            const text =
              shadow?.getSelection?.()?.toString() ||
              document.getSelection()?.toString() ||
              "";
            for (const node of path) {
              if (!(node instanceof Element)) continue;
              const index = node.getAttribute("data-line-index");
              if (index == null) continue;
              const [unified, sideBySide] = index.split(",").map(Number);
              row = split ? sideBySide : unified;
              const number = Number(
                node.getAttribute("data-line") ??
                  node.getAttribute("data-column-number"),
              );
              const type = node.getAttribute("data-line-type") || "";
              if (number && !type.includes("deletion")) line = number;
              break;
            }
            let selection: LineSelection = changeAtRow(diff, row ?? -1, split);
            let fromSelection = false;
            const view = instance.current;
            const chosen =
              selectedLines && view
                ? rangeSelection(view, diff, selectedLines, split)
                : undefined;
            if (chosen) {
              selection = chosen;
              fromSelection = true;
            }
            setMenuTarget({ diff, selection, fromSelection, line, text });
          }}
        >
          <FileDiff
            fileDiff={result.diff}
            selectedLines={lineMenu ? selectedLines : undefined}
            options={{
              ...options,
              ...(lineMenu
                ? {
                    enableLineSelection: true,
                    onLineSelected: (range: SelectedLineRange | null) =>
                      setSelectedLines(range),
                  }
                : {}),
              onPostRender: (_node, rendered) => {
                if (rendered instanceof VirtualizedFileDiff) {
                  instance.current = rendered;
                  if (result.source === content) {
                    onOverviewReady?.(
                      changeTargets(result.diff!).map((target) => ({
                        ...target,
                        top: Math.min(
                          1,
                          Math.max(
                            0,
                            (rendered.getLinePosition(target.line, target.side)
                              ?.top ?? 0) / Math.max(1, rendered.height),
                          ),
                        ),
                      })),
                    );
                  }
                  blocks.current?.measure();
                }
              },
            }}
          />
        </DiffMenu>
      </StagingBlocks>
    </>
  ) : null;
});
/** Right-click menu over the diff; the target is resolved before it opens. */
function DiffMenu({
  enabled,
  items,
  onTarget,
  children,
}: {
  enabled: boolean;
  items: ContextAction[];
  onTarget: (event: React.MouseEvent) => void;
  children: React.ReactNode;
}) {
  if (!enabled) return <>{children}</>;
  return (
    <ContextMenu items={items}>
      <div className="diff-menu-target" onContextMenuCapture={onTarget}>
        {children}
      </div>
    </ContextMenu>
  );
}
