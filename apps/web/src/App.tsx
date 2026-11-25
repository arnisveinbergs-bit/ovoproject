import { useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { openDevPathFromUrl, openFileObject, openPath, openWithDialog, refreshBridgeState } from '@/app/files';
import { saveCurrent } from '@/app/save';
import { session, setUi, useUi } from '@/app/store';
import { StatusBar } from '@/components/StatusBar';
import { PlanView } from '@/components/PlanView';
import { useTaskInfoDialog } from '@/components/task-info';
import { useWorkingTimeDialog } from '@/components/calendars';
import { useProjectInfoDialog } from '@/components/project-info';
import { Toolbar } from '@/components/Toolbar';
import { Welcome } from '@/components/Welcome';
import { isTauri } from '@/lib/platform';
import { cn } from '@/lib/cn';

const useShortcuts = () => {
  const ui = useUi();
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'o') {
        e.preventDefault();
        void openWithDialog();
      } else if (key === 's') {
        e.preventDefault();
        if (!ui.hasProject) return;
        if (e.shiftKey) setUi({ saveAsOpen: true });
        else void saveCurrent(() => setUi({ saveAsOpen: true }));
      } else if (key === 'z' && e.shiftKey) {
        e.preventDefault();
        session.redo();
      } else if (key === 'z') {
        if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
        e.preventDefault();
        session.undo();
      } else if (key === 'y') {
        e.preventDefault();
        session.redo();
      } else if (key === 'f' && !e.shiftKey) {
        if (!ui.hasProject) return;
        e.preventDefault();
        setUi({ findOpen: true });
      } else if (key === 'p') {
        if (!ui.hasProject) return;
        e.preventDefault();
        setUi({ outputDialog: 'print' });
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [ui.hasProject, ui.fileName, ui.filePath]);
};

/** Dropped files: paths inside Tauri, File objects in the browser. */
const useFileDrop = () => {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/webview').then(async ({ getCurrentWebview }) => {
      unlisten = await getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type === 'over') setDragging(true);
        else if (event.payload.type === 'drop') {
          setDragging(false);
          const path = event.payload.paths[0];
          if (path) void openPath(path);
        } else setDragging(false);
      });
    });
    return () => unlisten?.();
  }, []);
  const browserProps = isTauri()
    ? {}
    : {
        onDragOver: (e: React.DragEvent) => {
          e.preventDefault();
          setDragging(true);
        },
        onDragLeave: () => setDragging(false),
        onDrop: (e: React.DragEvent) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files[0];
          if (file) void openFileObject(file);
        },
      };
  return { dragging, browserProps };
};

export const App = () => {
  const ui = useUi();
  const taskInfo = useTaskInfoDialog();
  const workingTime = useWorkingTimeDialog();
  const projectInfo = useProjectInfoDialog();
  useShortcuts();
  const { dragging, browserProps } = useFileDrop();
  // Desktop: files passed by the OS (file associations, `open -a`), at launch and later.
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void (async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const { listen } = await import('@tauri-apps/api/event');
      const opened = new Set<string>();
      const handle = (paths: string[]) => {
        const path = paths.find((p) => !opened.has(p));
        if (!path) return;
        opened.add(path);
        void openPath(path);
      };
      unlisten = await listen<string[]>('open-files', (e) => handle(e.payload));
      const pending = await invoke<string[]>('take_pending_open_files');
      if (pending.length) handle(pending);
    })();
    return () => unlisten?.();
  }, []);
  useEffect(() => {
    void refreshBridgeState().then(openDevPathFromUrl);
    const id = setInterval(() => void refreshBridgeState(), 10_000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className={cn('flex h-full flex-col', dragging && 'ring-2 ring-inset ring-accent')} {...browserProps}>
      <Toolbar />
      <main className="min-h-0 flex-1">{ui.hasProject ? <PlanView onOpenTask={taskInfo.open} onOpenWorkingTime={workingTime.open} onOpenProjectInfo={projectInfo.open} /> : <Welcome />}</main>
      {taskInfo.element}
      {workingTime.element}
      {projectInfo.element}
      <StatusBar />
      <Toaster richColors position="bottom-right" />
    </div>
  );
};
