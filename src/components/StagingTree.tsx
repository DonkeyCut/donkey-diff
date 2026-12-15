import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useDefaultLayout, usePanelRef } from "react-resizable-panels";
import { FileTree } from "@/components/FileTree";
import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import type { ChangedFile } from "@/types";
import type { DesktopEditor } from "@/desktop";
import type { ContextAction } from "@/components/ui/context-menu";
import { writeClipboardText } from "@/api-clients/clipboard";
import { ignoreOptions } from "@/ignore-patterns";

export type StageLayer = "unstaged" | "staged";
type Props = {
  projectId: string;
  projectPath: string;
  treeStateId: string;
  loading: boolean;
  files: ChangedFile[];
  selected: string;
  layer: StageLayer;
  filter: string;
  busy: boolean;
  onSelect: (path: string, layer: StageLayer) => void;
  onStage: (path: string, layer: StageLayer) => void;
  onDiscard: (path: string, count: number) => void;
  onIgnore: (pattern: string) => void;
  onStashFiles: (path: string, count: number) => void;
  onSavePatch: (path: string, layer: StageLayer) => void;
  editors?: DesktopEditor[];
  onError: (message: string) => void;
};
const isMac =
  typeof navigator !== "undefined" &&
  (window.donkeyDiffDesktop
    ? window.donkeyDiffDesktop.platform === "darwin"
    : /Mac|iPhone|iPad/.test(navigator.platform));
const shortcut = (mac: string, other: string) => (isMac ? mac : other);
export function StagingTree(props: Props) {
  return <SavedStagingTree {...props} />;
}
function SavedStagingTree({
  projectId,
  projectPath,
  treeStateId,
  loading,
  files,
  selected,
  layer,
  filter,
  busy,
  onSelect,
  onStage,
  onDiscard,
  onIgnore,
  onStashFiles,
  onSavePatch,
  editors = [],
  onError,
}: Props) {
  const stagedPanel = usePanelRef();
  const [collapsed, setCollapsed] = useState(false);
  const hasStaged = files.some((file) => file.staged);
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: `donkey-diff-layout-${treeStateId}-staging`,
    panelIds: ["unstaged", "staged"],
    onlySaveAfterUserInteractions: true,
  });
  const copyPath = (value: string) => {
    void writeClipboardText(value).catch((error: Error) =>
      onError(error.message),
    );
  };
  const fileAction = (
    path: string,
    action: "open" | "reveal" | "open-with" | "open-with-other",
    editor?: string,
  ) => {
    void window.donkeyDiffDesktop
      ?.fileAction(projectId, path, action, editor ? { editor } : undefined)
      .catch((error: Error) => onError(error.message));
  };
  const inside = (file: ChangedFile, path: string) =>
    path === "." || file.path === path || file.path.startsWith(`${path}/`);
  const layerFiles = (name: StageLayer) =>
    files.filter((file) =>
      name === "staged" ? file.staged : (file.unstaged ?? !file.staged),
    );
  const blocked = busy || loading;
  const menu = (path: string, name: StageLayer): ContextAction[] => {
    const changes = layerFiles(name);
    const here = changes.filter((file) => inside(file, path));
    const file = here.find((f) => f.path === path);
    const folder = !file || !!file.directory;
    const everywhere = files.filter((f) => inside(f, path)).length;
    const verb = name === "staged" ? "Unstage" : "Stage";
    const desktop = window.donkeyDiffDesktop;
    const conflicted = here.some((f) => f.conflict);
    return [
      ...(desktop
        ? [
            { label: "Open", onSelect: () => fileAction(path, "open") },
            ...(desktop.platform === "darwin"
              ? [
                  {
                    label: "Open With",
                    disabled: file?.status === "D",
                    items: [
                      ...editors.map((editor) => ({
                        label: editor.name,
                        onSelect: () =>
                          fileAction(path, "open-with", editor.id),
                      })),
                      {
                        label: "Other…",
                        separatorBefore: true,
                        onSelect: () => fileAction(path, "open-with-other"),
                      },
                    ],
                  },
                ]
              : []),
            {
              label:
                desktop.platform === "win32"
                  ? "Show in Explorer"
                  : desktop.platform === "linux"
                    ? "Show in Folder"
                    : "Show in Finder",
              onSelect: () => fileAction(path, "reveal"),
            },
          ]
        : []),
      {
        label: verb,
        separatorBefore: true,
        shortcut: shortcut("⌘S", "Ctrl+S"),
        disabled: blocked || !here.length,
        onSelect: () => onStage(path, name),
      },
      ...(name === "unstaged"
        ? [
            {
              label: "Discard Changes…",
              shortcut: shortcut("⇧⌘D", "Ctrl+Shift+D"),
              disabled: blocked || !here.length || conflicted,
              onSelect: () => onDiscard(path, here.length),
            },
          ]
        : []),
      {
        label: `${verb} all`,
        disabled: blocked || !changes.length,
        separatorBefore: true,
        onSelect: () => onStage(".", name),
      },
      {
        label: "Ignore",
        separatorBefore: true,
        disabled: blocked,
        items: ignoreOptions(path, folder).map((option) => ({
          label: option.label,
          onSelect: () => onIgnore(option.pattern),
        })),
      },
      {
        label: `Stash ${everywhere} File${everywhere === 1 ? "" : "s"}…`,
        separatorBefore: true,
        disabled: blocked || !everywhere || conflicted,
        onSelect: () => onStashFiles(path, everywhere),
      },
      {
        label: "Save as Patch…",
        disabled: !here.length || here.every((f) => f.directory),
        onSelect: () => onSavePatch(path, name),
      },
      {
        label: "Copy Path",
        separatorBefore: true,
        onSelect: () => copyPath(`${projectPath.replace(/\/+$/, "")}/${path}`),
      },
      { label: "Copy Relative Path", onSelect: () => copyPath(path) },
    ];
  };
  const section = (name: StageLayer) => {
    const changes = files.filter((file) =>
      name === "staged" ? file.staged : (file.unstaged ?? !file.staged),
    );
    const hasSelection =
      layer === name &&
      !!selected &&
      changes.some(
        (file) =>
          file.path === selected || file.path.startsWith(`${selected}/`),
      );
    const verb = name === "staged" ? "Unstage" : "Stage";
    return (
      <section className="staging-section">
        <header>
          {name === "staged" ? (
            <button
              className="staging-heading"
              aria-expanded={!collapsed}
              onClick={() => {
                if (stagedPanel.current?.isCollapsed())
                  stagedPanel.current.expand();
                else stagedPanel.current?.collapse();
              }}
            >
              {collapsed ? (
                <ChevronRight size={12} />
              ) : (
                <ChevronDown size={12} />
              )}
              Staged <small>{changes.length}</small>
            </button>
          ) : (
            <span>
              Unstaged <small>{changes.length}</small>
            </span>
          )}
          <div className="staging-actions">
            {hasSelection && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                aria-disabled={busy || loading}
                onClick={() => {
                  if (!loading) onStage(selected, name);
                }}
              >
                {verb}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || !changes.length}
              aria-disabled={busy || loading || !changes.length}
              onClick={() => {
                if (!loading) onStage(".", name);
              }}
            >
              {verb} all
            </Button>
          </div>
        </header>
        {!(name === "staged" && collapsed) && (
          <div
            className="files-scroll"
            onKeyDown={(event) => {
              const command = isMac ? event.metaKey : event.ctrlKey;
              if (
                event.defaultPrevented ||
                !command ||
                event.altKey ||
                layer !== name ||
                !selected
              )
                return;
              const key = event.key.toLowerCase();
              const here = changes.filter((file) => inside(file, selected));
              if (key === "s" && !event.shiftKey) {
                event.preventDefault();
                if (!blocked && here.length) onStage(selected, name);
              } else if (key === "d" && event.shiftKey && name === "unstaged") {
                event.preventDefault();
                if (!blocked && here.length && !here.some((f) => f.conflict))
                  onDiscard(selected, here.length);
              }
            }}
          >
            <FileTree
              projectId={treeStateId}
              files={changes}
              selected={layer === name ? selected : ""}
              onSelect={(path) => onSelect(path, name)}
              onDoubleClick={
                busy || loading ? undefined : (path) => onStage(path, name)
              }
              filter={filter}
              contextActions={(path) => menu(path, name)}
            />
            {!changes.length && (
              <div className="files-empty">No unstaged changes</div>
            )}
          </div>
        )}
      </section>
    );
  };
  return (
    <div className="staging-tree" aria-busy={loading}>
      {hasStaged ? (
        <ResizablePanelGroup
          orientation="vertical"
          defaultLayout={defaultLayout}
          onLayoutChanged={onLayoutChanged}
        >
          <ResizablePanel id="unstaged" minSize={80} defaultSize="65%">
            {section("unstaged")}
          </ResizablePanel>
          <ResizableHandle
            className="staging-divider"
            aria-label="Resize staged files"
          />
          <ResizablePanel
            id="staged"
            panelRef={stagedPanel}
            minSize={100}
            collapsedSize={38}
            collapsible
            defaultSize="35%"
            onResize={(size) => setCollapsed(size.inPixels <= 38.5)}
          >
            {section("staged")}
          </ResizablePanel>
        </ResizablePanelGroup>
      ) : (
        section("unstaged")
      )}
    </div>
  );
}
