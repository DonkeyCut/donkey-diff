import type { UpdateState } from "@/update-state";
export type DesktopEditor = { id: string; name: string; line: boolean };
declare global {
  interface Window {
    donkeyDiffDesktop?: {
      platform: string;
      development?: boolean;
      getUpdateState: () => Promise<UpdateState>;
      activateUpdate: () => Promise<UpdateState>;
      onUpdateState: (callback: (state: UpdateState) => void) => () => void;
      request: <T>(
        route: string,
        method: string,
        body?: unknown,
      ) => Promise<{ ok: true; data: T } | { ok: false; error: string }>;
      chooseProject: () => Promise<string | null>;
      writeClipboardText: (text: string) => Promise<void>;
      fileAction: (
        projectId: string,
        path: string,
        action: "open" | "reveal" | "open-with" | "open-with-other",
        options?: { editor?: string; line?: number },
      ) => Promise<void>;
      /** Missing in app versions before editor support. */
      listEditors?: () => Promise<DesktopEditor[]>;
      onOpenProject: (callback: () => void) => () => void;
      loginItem: (enabled?: boolean) => Promise<boolean>;
      onOpenAutopilot: (
        callback: (target: { projectId: string; jobId?: string }) => void,
      ) => () => void;
    };
  }
}
