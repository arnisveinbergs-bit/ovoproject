import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { Printer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { setUi, useUi } from '@/app/store';
import { isMac } from '@/lib/platform';
import { Button } from '@/ui/button';

const item =
  'flex cursor-default items-center justify-between gap-6 rounded px-2 py-1.5 text-sm outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-surface-2';
const mod = isMac() ? '⌘' : 'Ctrl+';

/** Toolbar menu: print, Excel/CSV export, find. The dialogs live in PlanView (they need the rows). */
export const OutputMenu = () => {
  const { t } = useTranslation('output');
  const ui = useUi();
  return (
    <Dropdown.Root>
      <Dropdown.Trigger asChild>
        <Button disabled={!ui.hasProject} title={t('menu.title')}>
          <Printer className="h-4 w-4" />
          <span className="hidden sm:inline">{t('menu.title')}</span>
        </Button>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content
          align="start"
          sideOffset={6}
          className="z-50 min-w-56 rounded-md border bg-surface p-1 shadow-panel"
        >
          <Dropdown.Item className={item} onSelect={() => setUi({ outputDialog: 'print' })}>
            {t('menu.print')}
            <span className="text-xs text-fg-muted">{mod}P</span>
          </Dropdown.Item>
          <Dropdown.Separator className="my-1 h-px bg-border" />
          <Dropdown.Item className={item} onSelect={() => setUi({ outputDialog: 'excel' })}>
            {t('menu.exportExcel')}
          </Dropdown.Item>
          <Dropdown.Item className={item} onSelect={() => setUi({ outputDialog: 'csv' })}>
            {t('menu.exportCsv')}
          </Dropdown.Item>
          <Dropdown.Separator className="my-1 h-px bg-border" />
          <Dropdown.Item className={item} onSelect={() => setUi({ findOpen: true })}>
            {t('menu.find')}
            <span className="text-xs text-fg-muted">{mod}F</span>
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
};
