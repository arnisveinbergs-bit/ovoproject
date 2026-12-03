/**
 * Native menu bar of the desktop app. The web side owns the structure and the labels (so the
 * menu follows the UI language) and sends them to the Rust shell, which builds the menu and
 * emits the chosen item's id back as a `menu` event; `runMenuCommand` maps ids to the same
 * actions the toolbar uses. Native items (copy, paste, quit…) are handled by the OS.
 */
import { reschedule, setAllExpanded, type ViewKind } from '@ovoproject/core';
import i18next from 'i18next';
import {
  deleteSelected,
  indentSelected,
  insertTaskAbove,
  insertTaskBelow,
  linkSelected,
  outdentSelected,
  toggleMilestoneSelected,
  unlinkSelected,
} from './actions';
import { newProject, openWithDialog } from './files';
import { saveCurrent } from './save';
import { getUi, session, setUi, type OvoTaskDialog } from './store';

export interface MenuItemSpec {
  id?: string;
  label?: string;
  accelerator?: string;
  predefined?: string;
  separator?: boolean;
  enabled?: boolean;
}

export interface SubmenuSpec {
  label: string;
  items: MenuItemSpec[];
}

const VIEWS: ViewKind[] = [
  'gantt',
  'trackingGantt',
  'taskSheet',
  'taskUsage',
  'resourceSheet',
  'resourceUsage',
  'network',
  'calendar',
  'timeline',
];
const OVOTASK: OvoTaskDialog[] = ['connect', 'import', 'export', 'csvImport'];

const t = (key: string, o?: Record<string, unknown>) => i18next.t(key, o) as string;
const sep: MenuItemSpec = { separator: true };

/** The whole menu bar for the current language and project state. */
export const buildMenuSpec = (hasProject: boolean, isMac: boolean): SubmenuSpec[] => {
  const p = (item: MenuItemSpec): MenuItemSpec => ({ ...item, enabled: hasProject });
  const app: SubmenuSpec = {
    label: 'OvoProject',
    items: [
      { predefined: 'about', label: t('menu.about') },
      sep,
      { predefined: 'services', label: t('menu.services') },
      sep,
      { predefined: 'hide', label: t('menu.hide') },
      { predefined: 'hide_others', label: t('menu.hideOthers') },
      { predefined: 'show_all', label: t('menu.showAll') },
      sep,
      { predefined: 'quit', label: t('menu.quit') },
    ],
  };
  const file: SubmenuSpec = {
    label: t('menu.file'),
    items: [
      { id: 'file.new', label: t('action.new'), accelerator: 'CmdOrCtrl+N' },
      { id: 'file.open', label: t('action.open'), accelerator: 'CmdOrCtrl+O' },
      sep,
      p({ id: 'file.save', label: t('action.save'), accelerator: 'CmdOrCtrl+S' }),
      p({ id: 'file.saveAs', label: t('action.saveAs'), accelerator: 'CmdOrCtrl+Shift+S' }),
      sep,
      p({ id: 'file.print', label: t('output:menu.print'), accelerator: 'CmdOrCtrl+P' }),
      p({ id: 'file.exportExcel', label: t('output:menu.exportExcel') }),
      p({ id: 'file.exportCsv', label: t('output:menu.exportCsv') }),
      sep,
      { predefined: 'close_window', label: t('menu.closeWindow') },
      ...(isMac ? [] : [sep, { predefined: 'quit', label: t('menu.quit') }]),
    ],
  };
  const edit: SubmenuSpec = {
    label: t('menu.edit'),
    items: [
      { id: 'edit.undo', label: t('action.undo'), accelerator: 'CmdOrCtrl+Z' },
      { id: 'edit.redo', label: t('action.redo'), accelerator: 'CmdOrCtrl+Shift+Z' },
      sep,
      { predefined: 'cut', label: t('menu.cut') },
      { predefined: 'copy', label: t('menu.copy') },
      { predefined: 'paste', label: t('menu.paste') },
      { predefined: 'select_all', label: t('menu.selectAll') },
      sep,
      p({ id: 'edit.find', label: t('output:menu.find'), accelerator: 'CmdOrCtrl+F' }),
      sep,
      p({ id: 'edit.insertTask', label: t('action.insertTaskAbove') }),
      p({ id: 'edit.insertTaskBelow', label: t('action.insertTaskBelow') }),
      p({ id: 'edit.deleteTask', label: t('action.deleteTask') }),
      p({ id: 'edit.indent', label: t('action.indent') }),
      p({ id: 'edit.outdent', label: t('action.outdent') }),
      p({ id: 'edit.link', label: t('action.link') }),
      p({ id: 'edit.unlink', label: t('action.unlink') }),
      p({ id: 'edit.milestone', label: t('action.milestone') }),
      sep,
      p({ id: 'edit.taskInfo', label: `${t('action.taskInfo')}…`, accelerator: 'CmdOrCtrl+I' }),
    ],
  };
  const view: SubmenuSpec = {
    label: t('menu.view'),
    items: [
      ...VIEWS.map((v) => p({ id: `view.${v}`, label: t(`tableui:view.${v}`) })),
      sep,
      p({ id: 'view.zoomIn', label: t('action.zoomIn'), accelerator: 'CmdOrCtrl+=' }),
      p({ id: 'view.zoomOut', label: t('action.zoomOut'), accelerator: 'CmdOrCtrl+-' }),
      p({ id: 'view.zoomFit', label: t('action.zoomFit'), accelerator: 'CmdOrCtrl+0' }),
      p({ id: 'view.showGantt', label: t('action.showGantt') }),
      sep,
      p({ id: 'view.critical', label: t('tableui:view.showCritical') }),
      p({ id: 'view.baseline', label: t('tableui:view.showBaseline') }),
      p({ id: 'view.slack', label: t('tableui:view.showSlack') }),
      sep,
      p({ id: 'view.expandAll', label: t('action.expandAll') }),
      p({ id: 'view.collapseAll', label: t('action.collapseAll') }),
    ],
  };
  const project: SubmenuSpec = {
    label: t('menu.project'),
    items: [
      p({ id: 'project.info', label: `${t('resources:action.projectInfo')}…` }),
      p({ id: 'project.workingTime', label: `${t('resources:action.workingTime')}…` }),
      p({ id: 'project.recalculate', label: t('action.recalculate'), accelerator: 'F9' }),
      sep,
      ...OVOTASK.map((d) =>
        p({ id: `ovotask.${d}`, label: `${t('ovotask:menu.title')}: ${t(`ovotask:menu.${d}`)}` }),
      ),
    ],
  };
  const window: SubmenuSpec = {
    label: t('menu.window'),
    items: [
      { predefined: 'minimize', label: t('menu.minimize') },
      { predefined: 'maximize', label: t('menu.zoomWindow') },
      { predefined: 'fullscreen', label: t('menu.fullscreen') },
      sep,
      { predefined: 'close_window', label: t('menu.closeWindow') },
    ],
  };
  return [...(isMac ? [app] : []), file, edit, view, project, window];
};

export interface MenuContext {
  openTask: (uid: number) => void;
  openWorkingTime: (calendarUid?: number) => void;
  openProjectInfo: () => void;
}

const inTextField = () => {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
};

/** Runs the action behind a menu item id; unknown ids are ignored. */
export const runMenuCommand = (id: string, ctx: MenuContext): void => {
  const ui = getUi();
  if (id.startsWith('view.') && VIEWS.includes(id.slice(5) as ViewKind)) {
    const v = id.slice(5) as ViewKind;
    setUi({ view: v, showBaseline: v === 'trackingGantt' ? true : ui.showBaseline });
    return;
  }
  if (id.startsWith('ovotask.')) {
    setUi({ ovotaskDialog: id.slice(8) as OvoTaskDialog });
    return;
  }
  switch (id) {
    case 'file.new':
      newProject();
      return;
    case 'file.open':
      void openWithDialog();
      return;
    case 'file.save':
      void saveCurrent(() => setUi({ saveAsOpen: true }));
      return;
    case 'file.saveAs':
      setUi({ saveAsOpen: true });
      return;
    case 'file.print':
      setUi({ outputDialog: 'print' });
      return;
    case 'file.exportExcel':
      setUi({ outputDialog: 'excel' });
      return;
    case 'file.exportCsv':
      setUi({ outputDialog: 'csv' });
      return;
    case 'edit.undo':
      // The menu accelerator reaches us before the text field does: keep text undo working.
      if (inTextField()) document.execCommand('undo');
      else session.undo();
      return;
    case 'edit.redo':
      if (inTextField()) document.execCommand('redo');
      else session.redo();
      return;
    case 'edit.find':
      setUi({ findOpen: true });
      return;
    case 'edit.insertTask':
      insertTaskAbove();
      return;
    case 'edit.insertTaskBelow':
      insertTaskBelow();
      return;
    case 'edit.deleteTask':
      deleteSelected();
      return;
    case 'edit.indent':
      indentSelected();
      return;
    case 'edit.outdent':
      outdentSelected();
      return;
    case 'edit.link':
      linkSelected();
      return;
    case 'edit.unlink':
      unlinkSelected();
      return;
    case 'edit.milestone':
      toggleMilestoneSelected();
      return;
    case 'edit.taskInfo':
      if (ui.selectedUid !== null) ctx.openTask(ui.selectedUid);
      return;
    case 'view.zoomIn':
      setUi({ zoomRequest: { direction: 1, at: Date.now() } });
      return;
    case 'view.zoomOut':
      setUi({ zoomRequest: { direction: -1, at: Date.now() } });
      return;
    case 'view.zoomFit':
      setUi({ zoomRequest: { direction: 0, at: Date.now() } });
      return;
    case 'view.showGantt':
      setUi({ showGantt: !ui.showGantt });
      return;
    case 'view.critical':
      setUi({ showCritical: !ui.showCritical });
      return;
    case 'view.baseline':
      setUi({ showBaseline: !ui.showBaseline });
      return;
    case 'view.slack':
      setUi({ showSlack: !ui.showSlack });
      return;
    case 'view.expandAll':
      session.update(t('edit.expandAll'), setAllExpanded(true));
      return;
    case 'view.collapseAll':
      session.update(t('edit.collapseAll'), setAllExpanded(false));
      return;
    case 'project.info':
      ctx.openProjectInfo();
      return;
    case 'project.workingTime':
      ctx.openWorkingTime();
      return;
    case 'project.recalculate':
      session.update(t('action.recalculate'), (d) => void reschedule(d));
      return;
    default:
      return;
  }
};
