import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { TableSettingsSchema, type TaskFilter, type ViewKind } from '@ovoproject/core';
import { ArrowDownUp, Check, ChevronDown, Filter, Flag, Layers, LayoutGrid } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fieldLabel } from '@/app/field-labels';
import { setUi, tableOf, updateTable, useSession, useUi } from '@/app/store';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { BaselineDialog, DateRangeDialog, FilterDialog, GroupDialog, SortDialog, UsingResourceDialog } from './dialogs';
import { FormatMenu } from './format';

const VIEWS: ViewKind[] = ['gantt', 'trackingGantt', 'taskSheet', 'taskUsage', 'resourceSheet', 'resourceUsage', 'network', 'calendar', 'timeline'];
const PRESETS: TaskFilter['preset'][] = ['all', 'active', 'critical', 'milestones', 'summary', 'incomplete', 'completed', 'inProgress', 'late'];
const TASK_VIEWS = new Set<ViewKind>(['gantt', 'trackingGantt', 'taskSheet', 'taskUsage', 'resourceUsage', 'network', 'calendar', 'timeline']);

const content = 'z-50 min-w-52 rounded-md border bg-surface p-1 shadow-panel';
const item = 'flex items-center gap-2 rounded px-2 py-1.5 text-sm outline-none cursor-default select-none data-[highlighted]:bg-surface-2';

/** Second toolbar row: view, filter, group, sort, baseline and display toggles. */
export const ViewBar = () => {
  const { t } = useTranslation();
  const ui = useUi();
  const { doc } = useSession();
  const view = ui.view === 'trackingGantt' ? 'trackingGantt' : ui.view === 'taskSheet' ? 'taskSheet' : 'gantt';
  const table = tableOf(view);
  const [dlg, setDlg] = useState<'filter' | 'range' | 'resource' | 'group' | 'sort' | 'setBaseline' | 'clearBaseline' | null>(null);
  const applyFilter = (f: TaskFilter) => updateTable(view, { filter: f });
  const filterName = table.filter.preset === 'custom' ? t('tableui:filter.preset.custom').replace('…', '') : t(`tableui:filter.preset.${table.filter.preset}`).replace('…', '');
  const hasFilter = table.filter.preset !== 'all' || table.filter.conditions.length > 0;
  const taskView = TASK_VIEWS.has(ui.view);
  const baselineName = ui.baselineIndex === 0 ? t('tableui:baseline.name') : t('tableui:baseline.numbered', { n: ui.baselineIndex });

  return (
    <div className="flex h-8 shrink-0 items-center gap-1 border-b bg-surface px-2 text-xs">
      <Dropdown.Root>
        <Dropdown.Trigger asChild>
          <Button size="sm" variant="outline" aria-label={t('tableui:view.menu')}>
            <LayoutGrid className="h-3.5 w-3.5" />
            {t(`tableui:view.${ui.view}`)}
            <ChevronDown className="h-3 w-3" />
          </Button>
        </Dropdown.Trigger>
        <Dropdown.Portal>
          <Dropdown.Content align="start" sideOffset={4} className={content}>
            {VIEWS.map((v) => (
              <Dropdown.Item key={v} className={item} onSelect={() => setUi({ view: v, showBaseline: v === 'trackingGantt' ? true : ui.showBaseline })}>
                <span className="w-4">{v === ui.view ? <Check className="h-4 w-4" /> : null}</span>
                {t(`tableui:view.${v}`)}
              </Dropdown.Item>
            ))}
          </Dropdown.Content>
        </Dropdown.Portal>
      </Dropdown.Root>

      {taskView ? (
        <>
          <Dropdown.Root>
            <Dropdown.Trigger asChild>
              <Button size="sm" variant={hasFilter ? 'secondary' : 'ghost'} aria-label={t('tableui:filter.menu')} title={hasFilter ? t('tableui:filter.active', { name: filterName }) : t('tableui:filter.menu')}>
                <Filter className="h-3.5 w-3.5" />
                {hasFilter ? filterName : t('tableui:filter.menu')}
                <ChevronDown className="h-3 w-3" />
              </Button>
            </Dropdown.Trigger>
            <Dropdown.Portal>
              <Dropdown.Content align="start" sideOffset={4} className={content}>
                {PRESETS.map((p) => (
                  <Dropdown.Item key={p} className={item} onSelect={() => applyFilter({ ...table.filter, preset: p, conditions: [] })}>
                    <span className="w-4">{table.filter.preset === p ? <Check className="h-4 w-4" /> : null}</span>
                    {t(`tableui:filter.preset.${p}`)}
                  </Dropdown.Item>
                ))}
                <Dropdown.Separator className="my-1 h-px bg-border" />
                <Dropdown.Item className={item} onSelect={() => setDlg('range')}><span className="w-4" />{t('tableui:filter.preset.dateRange')}</Dropdown.Item>
                <Dropdown.Item className={item} onSelect={() => setDlg('resource')} disabled={doc.resources.length === 0}><span className="w-4" />{t('tableui:filter.preset.usingResource')}</Dropdown.Item>
                <Dropdown.Item className={item} onSelect={() => setDlg('filter')}><span className="w-4" />{t('tableui:filter.preset.custom')}</Dropdown.Item>
                {hasFilter ? (
                  <>
                    <Dropdown.Separator className="my-1 h-px bg-border" />
                    <Dropdown.Item className={item} onSelect={() => applyFilter(TableSettingsSchema.parse({}).filter)}><span className="w-4" />{t('tableui:filter.clear')}</Dropdown.Item>
                  </>
                ) : null}
              </Dropdown.Content>
            </Dropdown.Portal>
          </Dropdown.Root>

          <Dropdown.Root>
            <Dropdown.Trigger asChild>
              <Button size="sm" variant={table.group.field ? 'secondary' : 'ghost'} aria-label={t('tableui:group.menu')}>
                <Layers className="h-3.5 w-3.5" />
                {table.group.field ? fieldLabel(doc, table.group.field) : t('tableui:group.menu')}
                <ChevronDown className="h-3 w-3" />
              </Button>
            </Dropdown.Trigger>
            <Dropdown.Portal>
              <Dropdown.Content align="start" sideOffset={4} className={content}>
                <Dropdown.Item className={item} onSelect={() => updateTable(view, { group: { field: null, descending: false, interval: null } })}><span className="w-4">{!table.group.field ? <Check className="h-4 w-4" /> : null}</span>{t('tableui:group.none')}</Dropdown.Item>
                {['critical', 'milestone', 'percentComplete', 'resources', 'constraintType', 'priority'].map((f) => (
                  <Dropdown.Item key={f} className={item} onSelect={() => updateTable(view, { group: { field: f, descending: false, interval: f === 'percentComplete' ? 25 : null } })}>
                    <span className="w-4">{table.group.field === f ? <Check className="h-4 w-4" /> : null}</span>
                    {fieldLabel(doc, f)}
                  </Dropdown.Item>
                ))}
                <Dropdown.Separator className="my-1 h-px bg-border" />
                <Dropdown.Item className={item} onSelect={() => setDlg('group')}><span className="w-4" />{t('tableui:group.by')}</Dropdown.Item>
              </Dropdown.Content>
            </Dropdown.Portal>
          </Dropdown.Root>

          <Button size="sm" variant={table.sort.keys.length ? 'secondary' : 'ghost'} onClick={() => setDlg('sort')} aria-label={t('tableui:sort.menu')}>
            <ArrowDownUp className="h-3.5 w-3.5" />
            {table.sort.keys.length ? t('tableui:sort.byField', { field: fieldLabel(doc, table.sort.keys[0]!.field) }) : t('tableui:sort.menu')}
          </Button>

          <span className="mx-1 h-5 w-px bg-border" />
          <Dropdown.Root>
            <Dropdown.Trigger asChild>
              <Button size="sm" variant="ghost" aria-label={t('tableui:baseline.menu')}>
                <Flag className="h-3.5 w-3.5" />
                {t('tableui:baseline.menu')}
                <ChevronDown className="h-3 w-3" />
              </Button>
            </Dropdown.Trigger>
            <Dropdown.Portal>
              <Dropdown.Content align="start" sideOffset={4} className={content}>
                <Dropdown.Item className={item} onSelect={() => setDlg('setBaseline')}><span className="w-4" />{t('tableui:baseline.set')}</Dropdown.Item>
                <Dropdown.Item className={item} onSelect={() => setDlg('clearBaseline')}><span className="w-4" />{t('tableui:baseline.clear')}</Dropdown.Item>
                <Dropdown.Separator className="my-1 h-px bg-border" />
                <Dropdown.Label className="px-2 py-1 text-xs text-fg-muted">{t('tableui:baseline.show', { name: baselineName })}</Dropdown.Label>
                {Array.from({ length: 11 }, (_v, i) => i).map((i) => (
                  <Dropdown.Item key={i} className={item} onSelect={() => setUi({ baselineIndex: i })}>
                    <span className="w-4">{ui.baselineIndex === i ? <Check className="h-4 w-4" /> : null}</span>
                    {i === 0 ? t('tableui:baseline.name') : t('tableui:baseline.numbered', { n: i })}
                  </Dropdown.Item>
                ))}
              </Dropdown.Content>
            </Dropdown.Portal>
          </Dropdown.Root>

          <label className={cn('ml-2 flex items-center gap-1 text-xs', 'text-fg-muted')}>
            <input type="checkbox" checked={ui.showCritical} onChange={(e) => setUi({ showCritical: e.target.checked })} />
            {t('tableui:view.showCritical')}
          </label>
          <label className="flex items-center gap-1 text-xs text-fg-muted">
            <input type="checkbox" checked={ui.showBaseline} onChange={(e) => setUi({ showBaseline: e.target.checked })} />
            {t('tableui:view.showBaseline')}
          </label>
          <label className="flex items-center gap-1 text-xs text-fg-muted">
            <input type="checkbox" checked={ui.showSlack} onChange={(e) => setUi({ showSlack: e.target.checked })} />
            {t('tableui:view.showSlack')}
          </label>
          <span className="mx-1 h-5 w-px bg-border" />
          <FormatMenu />
        </>
      ) : null}

      <FilterDialog open={dlg === 'filter'} onOpenChange={(o) => !o && setDlg(null)} filter={table.filter} onApply={applyFilter} />
      <DateRangeDialog open={dlg === 'range'} onOpenChange={(o) => !o && setDlg(null)} filter={table.filter} onApply={applyFilter} />
      <UsingResourceDialog open={dlg === 'resource'} onOpenChange={(o) => !o && setDlg(null)} filter={table.filter} onApply={applyFilter} />
      <GroupDialog open={dlg === 'group'} onOpenChange={(o) => !o && setDlg(null)} group={table.group} onApply={(g) => updateTable(view, { group: g })} />
      <SortDialog open={dlg === 'sort'} onOpenChange={(o) => !o && setDlg(null)} sort={table.sort} onApply={(s) => updateTable(view, { sort: s })} />
      <BaselineDialog open={dlg === 'setBaseline' || dlg === 'clearBaseline'} onOpenChange={(o) => !o && setDlg(null)} mode={dlg === 'clearBaseline' ? 'clear' : 'set'} />
    </div>
  );
};
