import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Toaster } from 'sonner';
import { openDevPathFromUrl, openFileObject, openPath, openPending, openWithDialog, refreshBridgeState } from '@/app/files';
import { buildMenuSpec, runMenuCommand, type MenuContext } from '@/app/menu';
import { loadRecent } from '@/app/recent';
import { saveCurrent } from '@/app/save';
import { session, setUi, useSession, useUi } from '@/app/store';
import { requestCloseWindow, requestQuit } from '@/app/unsaved';
import { APP_NAME } from '@ovoproject/shared';
import { StatusBar } from '@/components/StatusBar';
import { PlanView } from '@/components/PlanView';
import { useTaskInfoDialog } from '@/components/task-info';
import { useWorkingTimeDialog } from '@/components/calendars';
import { useProjectInfoDialog } from '@/components/project-info';
import { Toolbar } from '@/components/Toolbar';
import { UnsavedDialog } from '@/components/UnsavedDialog';
import { Welcome } from '@/components/Welcome';
import { isMac, isTauri } from '@/lib/platform';
import { listenHere } from '@/lib/tauri-events';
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

/**
 * Desktop: the native menu bar. Rebuilt when the language or the project state changes;
 * item ids come back as `menu` events and run the same actions as the toolbar.
 */
const useNativeMenu = (ctx: MenuContext) => {
  const ui = useUi();
  const { i18n } = useTranslation();
  const ctxRef = { current: ctx };
  ctxRef.current = ctx;
  useEffect(() => {
    if (!isTauri()) return;
    const send = () =>
      void import('@tauri-apps/api/core').then(({ invoke }) => invoke('set_app_menu', { spec: buildMenuSpec(ui.hasProject, isMac(), ui.recent) })).catch(() => undefined);
    // The title (file name) is part of the Window menu; let the shell apply it first.
    const id = setTimeout(send, 50);
    // The menu bar is shared by all windows: the one that gains focus installs its own state.
    window.addEventListener('focus', send);
    return () => {
      clearTimeout(id);
      window.removeEventListener('focus', send);
    };
  }, [ui.hasProject, ui.recent, ui.fileName, i18n.resolvedLanguage]);
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void listenHere<{ id: string }>('menu', (p) => runMenuCommand(p.id, ctxRef.current)).then((off) => {
      unlisten = off;
    });
    return () => unlisten?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
};

/**
 * Unsaved changes: the desktop shell is told the flag (it then turns a close into a
 * `close-requested` question); the browser gets the standard "leave page?" prompt.
 */
const useUnsavedGuard = () => {
  const { dirty } = useSession();
  useEffect(() => {
    if (!isTauri()) return;
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke('set_window_dirty', { dirty })).catch(() => undefined);
  }, [dirty]);
  useEffect(() => {
    if (!isTauri()) return;
    const offs: (() => void)[] = [];
    void listenHere('close-requested', () => void requestCloseWindow()).then((off) => offs.push(off));
    void listenHere('quit-requested', () => void requestQuit()).then((off) => offs.push(off));
    return () => offs.forEach((off) => off());
  }, []);
  // Window title: the file name, so the Window menu and the Dock tell the windows apart.
  const ui = useUi();
  useEffect(() => {
    if (!isTauri()) return;
    const name = ui.fileName;
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setTitle(name ? `${name} — ${APP_NAME}` : APP_NAME))
      .catch(() => undefined);
  }, [ui.fileName]);
  useEffect(() => {
    if (isTauri()) return;
    const handler = (e: BeforeUnloadEvent) => {
      if (!session.dirty) return;
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);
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
  useUnsavedGuard();
  useNativeMenu({ openTask: taskInfo.open, openWorkingTime: workingTime.open, openProjectInfo: projectInfo.open });
  const { dragging, browserProps } = useFileDrop();
  // Desktop: files passed by the OS (file associations, `open -a`), at launch and later.
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void (async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const opened = new Set<string>();
      const handle = (paths: string[]) => {
        const fresh = paths.filter((p) => !opened.has(p));
        fresh.forEach((p) => opened.add(p));
        if (fresh.length) openPending(fresh);
      };
      unlisten = await listenHere<{ paths: string[] }>('open-files', (p) => handle(p.paths));
      const pending = await invoke<string[]>('take_pending_open_files');
      if (pending.length) handle(pending);
    })();
    return () => unlisten?.();
  }, []);
  useEffect(() => {
    loadRecent();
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
      <UnsavedDialog />
      <StatusBar />
      <Toaster richColors position="bottom-right" />
    </div>
  );
};
