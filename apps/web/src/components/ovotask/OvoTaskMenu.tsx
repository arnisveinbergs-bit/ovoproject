import { importCsvRows, parseOvoTaskCsv, tasksToOvoTaskCsv } from '@ovoproject/ovotask';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { ArrowLeftRight } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { selectedUids } from '@/app/actions';
import { createNewProject } from '@/app/files';
import { readOvoTaskSettings, subscribeOvoTask, writeOvoTaskSettings } from '@/app/ovotask';
import { download } from '@/app/save';
import { getUi, session, setUi, useUi, type OvoTaskDialog } from '@/app/store';
import { desktop } from '@/bridge/tauri';
import { isTauri, readFileText } from '@/lib/platform';
import { Button } from '@/ui/button';
import { ConnectDialog } from './ConnectDialog';
import { SyncDialog } from './SyncDialog';

const item =
  'flex cursor-default items-center gap-2 rounded px-2 py-1.5 text-sm outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-surface-2';

const csvFileName = () => {
  const ui = getUi();
  const base = (
    ui.fileName ??
    session.doc.project.title ??
    session.doc.project.name ??
    'project'
  ).replace(/\.[^.]+$/, '');
  return `${base}.ovotask.csv`;
};

/** Toolbar menu with the OvoTask integration entry points and its dialogs. */
export const OvoTaskMenu = () => {
  const { t } = useTranslation('ovotask');
  const ui = useUi();
  const settings = useSyncExternalStore(subscribeOvoTask, readOvoTaskSettings, readOvoTaskSettings);
  const openDialog = (d: OvoTaskDialog) => setUi({ ovotaskDialog: d });
  const close = (open: boolean) => {
    if (!open) setUi({ ovotaskDialog: null });
  };
  const needsConnection = (d: OvoTaskDialog) => (settings ? openDialog(d) : openDialog('connect'));

  const exportCsv = async (selectionOnly: boolean) => {
    const uids = selectionOnly ? selectedUids() : null;
    if (uids && !uids.length) {
      toast.message(t('sync.selectionEmpty'));
      return;
    }
    const csv = tasksToOvoTaskCsv(session.doc, uids);
    const count = uids
      ? uids.length
      : session.doc.tasks.filter((x) => x.outlineLevel > 0 && !x.blank).length;
    const name = csvFileName();
    if (isTauri()) {
      const path = await desktop.pickSavePath(name, [{ name: 'CSV', extensions: ['csv'] }]);
      if (!path) return;
      await desktop.writeTextFile(path, csv);
      toast.success(t('csv.exported', { count, name: path.split(/[\\/]/).pop() ?? path }));
    } else {
      download(name, csv, 'text/csv');
      toast.success(t('csv.exported', { count, name }));
    }
  };

  const importCsvText = (text: string, name: string) => {
    const rows = parseOvoTaskCsv(text);
    if (!rows) {
      toast.error(t('csv.invalid'));
      return;
    }
    if (!getUi().hasProject) createNewProject();
    const under = getUi().selectedUid;
    const underTask = under !== null ? session.doc.tasks.find((x) => x.uid === under) : undefined;
    let count = 0;
    session.update(t('sync.undo'), (d) => {
      count = importCsvRows(
        d,
        rows,
        underTask && underTask.outlineLevel > 0 ? underTask.uid : null,
      ).length;
    });
    toast.success(t('csv.imported', { count, name }));
  };

  const importCsv = async () => {
    if (isTauri()) {
      const path = await desktop.pickOpenPath([{ name: 'CSV', extensions: ['csv'] }]);
      if (!path) return;
      importCsvText(await desktop.readTextFile(path), path.split(/[\\/]/).pop() ?? path);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void readFileText(file).then((text) => importCsvText(text, file.name));
    };
    input.click();
  };

  return (
    <>
      <Dropdown.Root>
        <Dropdown.Trigger asChild>
          <Button title={t('menu.title')}>
            <ArrowLeftRight className="h-4 w-4" />
            <span className="hidden sm:inline">{t('menu.title')}</span>
          </Button>
        </Dropdown.Trigger>
        <Dropdown.Portal>
          <Dropdown.Content
            align="start"
            sideOffset={6}
            className="z-50 min-w-64 rounded-md border bg-surface p-1 shadow-panel"
          >
            <Dropdown.Item className={item} onSelect={() => openDialog('connect')}>
              {t('menu.connect')}
            </Dropdown.Item>
            {settings ? (
              <Dropdown.Label className="px-2 py-1 text-xs text-fg-muted">
                {t('connect.connectedAs', {
                  server: settings.baseUrl.replace(/^https?:\/\//, ''),
                  name: settings.userName,
                })}
              </Dropdown.Label>
            ) : null}
            <Dropdown.Separator className="my-1 h-px bg-border" />
            <Dropdown.Item className={item} onSelect={() => needsConnection('import')}>
              {t('menu.import')}
            </Dropdown.Item>
            <Dropdown.Item
              className={item}
              disabled={!ui.hasProject}
              onSelect={() => needsConnection('export')}
            >
              {t('menu.export')}
            </Dropdown.Item>
            <Dropdown.Item
              className={item}
              disabled={!ui.hasProject}
              onSelect={() => needsConnection('exportSelection')}
            >
              {t('menu.exportSelection')}
            </Dropdown.Item>
            <Dropdown.Separator className="my-1 h-px bg-border" />
            <Dropdown.Item
              className={item}
              disabled={!ui.hasProject}
              onSelect={() => void exportCsv(false)}
            >
              {t('menu.csvExport')}
            </Dropdown.Item>
            <Dropdown.Item
              className={item}
              disabled={!ui.hasProject}
              onSelect={() => void exportCsv(true)}
            >
              {t('menu.csvExportSelection')}
            </Dropdown.Item>
            <Dropdown.Item className={item} onSelect={() => void importCsv()}>
              {t('menu.csvImport')}
            </Dropdown.Item>
            {settings ? (
              <>
                <Dropdown.Separator className="my-1 h-px bg-border" />
                <Dropdown.Item
                  className={item}
                  onSelect={() => {
                    writeOvoTaskSettings(null);
                    toast.message(t('connect.forgotten'));
                  }}
                >
                  {t('menu.disconnect')}
                </Dropdown.Item>
              </>
            ) : null}
          </Dropdown.Content>
        </Dropdown.Portal>
      </Dropdown.Root>
      <ConnectDialog open={ui.ovotaskDialog === 'connect'} onOpenChange={close} />
      {ui.ovotaskDialog === 'import' ||
      ui.ovotaskDialog === 'export' ||
      ui.ovotaskDialog === 'exportSelection' ? (
        <SyncDialog mode={ui.ovotaskDialog} open onOpenChange={close} />
      ) : null}
    </>
  );
};
