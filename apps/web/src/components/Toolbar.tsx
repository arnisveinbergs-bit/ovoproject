import { APP_NAME } from '@ovoproject/shared';
import { setAllExpanded, expandToLevel } from '@ovoproject/core';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { ChevronsDownUp, ChevronsUpDown, FilePlus2, FolderOpen, ListTree, Redo2, Save, SaveAll, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { newProject, openWithDialog } from '@/app/files';
import { saveCurrent } from '@/app/save';
import { setUi } from '@/app/store';
import { session, useSession, useUi } from '@/app/store';
import { SaveAsDialog } from './SaveAsDialog';
import { isMac } from '@/lib/platform';
import { Button } from '@/ui/button';
import { LanguageMenu } from './LanguageMenu';
import { OvoTaskMenu } from './ovotask/OvoTaskMenu';
import { OutputMenu } from './output/OutputMenu';

const mod = isMac() ? '⌘' : 'Ctrl+';

export const Toolbar = () => {
  const { t } = useTranslation();
  const s = useSession();
  const ui = useUi();
  const title = ui.fileName ?? (ui.hasProject ? t('app.untitled') : APP_NAME);
  return (
    <header className="flex h-11 items-center gap-1 border-b bg-surface px-2" data-tauri-drag-region>
      <Button onClick={() => void newProject()} title={`${t('action.new')} (${mod}N)`}>
        <FilePlus2 className="h-4 w-4" />
        <span className="hidden sm:inline">{t('action.new')}</span>
      </Button>
      <Button onClick={() => void openWithDialog()} title={`${t('action.open')} (${mod}O)`}>
        <FolderOpen className="h-4 w-4" />
        <span className="hidden sm:inline">{t('action.open')}</span>
      </Button>
      <Button onClick={() => void saveCurrent(() => setUi({ saveAsOpen: true }))} disabled={!ui.hasProject} title={`${t('action.save')} (${mod}S)`}>
        <Save className="h-4 w-4" />
        <span className="hidden sm:inline">{t('action.save')}</span>
      </Button>
      <Button onClick={() => setUi({ saveAsOpen: true })} disabled={!ui.hasProject} title={`${t('action.saveAs')} (⇧${mod}S)`} aria-label={t('action.saveAs')}>
        <SaveAll className="h-4 w-4" />
      </Button>
      <SaveAsDialog open={ui.saveAsOpen} onOpenChange={(open) => setUi({ saveAsOpen: open })} />
      <span className="mx-1 h-6 w-px bg-border" />
      <Button size="icon" onClick={() => session.undo()} disabled={!s.canUndo} aria-label={t('action.undo')} title={s.undoLabel ? t('action.undoNamed', { label: s.undoLabel }) : `${t('action.undo')} (${mod}Z)`}>
        <Undo2 className="h-4 w-4" />
      </Button>
      <Button size="icon" onClick={() => session.redo()} disabled={!s.canRedo} aria-label={t('action.redo')} title={s.redoLabel ? t('action.redoNamed', { label: s.redoLabel }) : `${t('action.redo')} (${mod}⇧Z)`}>
        <Redo2 className="h-4 w-4" />
      </Button>
      <span className="mx-1 h-6 w-px bg-border" />
      <Button size="icon" disabled={!ui.hasProject} onClick={() => session.update(t('edit.expandAll'), setAllExpanded(true))} aria-label={t('action.expandAll')} title={t('action.expandAll')}>
        <ChevronsUpDown className="h-4 w-4" />
      </Button>
      <Button size="icon" disabled={!ui.hasProject} onClick={() => session.update(t('edit.collapseAll'), setAllExpanded(false))} aria-label={t('action.collapseAll')} title={t('action.collapseAll')}>
        <ChevronsDownUp className="h-4 w-4" />
      </Button>
      <Dropdown.Root>
        <Dropdown.Trigger asChild>
          <Button size="icon" disabled={!ui.hasProject} aria-label={t('action.outlineLevel', { level: '…' })} title={t('action.outlineLevel', { level: '…' })}>
            <ListTree className="h-4 w-4" />
          </Button>
        </Dropdown.Trigger>
        <Dropdown.Portal>
          <Dropdown.Content align="start" sideOffset={6} className="z-50 min-w-40 rounded-md border bg-surface p-1 shadow-panel">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((level) => (
              <Dropdown.Item
                key={level}
                className="rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-2"
                onSelect={() => session.update(t('edit.outlineLevel', { level }), expandToLevel(level))}
              >
                {t('action.outlineLevel', { level })}
              </Dropdown.Item>
            ))}
          </Dropdown.Content>
        </Dropdown.Portal>
      </Dropdown.Root>
      <span className="mx-1 h-6 w-px bg-border" />
      <OvoTaskMenu />
      <OutputMenu />
      <div className="mx-auto flex min-w-0 items-center gap-2 text-sm font-medium" data-tauri-drag-region>
        <span className="truncate">{title}</span>
        {s.dirty ? <span className="text-fg-muted" title={t('file.unsaved')}>•</span> : null}
      </div>
      <LanguageMenu />
    </header>
  );
};
