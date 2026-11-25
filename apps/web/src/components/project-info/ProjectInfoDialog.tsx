import * as Dialog from '@radix-ui/react-dialog';
import { updateProject, type ProjectPatch, type ProjectProperties, type TaskType } from '@ovoproject/core';
import { fmtCurrency, fmtDateTime, fmtDuration, fmtNumber, fmtWork } from '@ovoproject/shared';
import { X } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { session, useSession } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { fromDateTimeInput, toDateTimeInput } from '../task-info/datetime';
import { CheckboxField, ReadOnlyField, SelectField, TextField } from '../task-info/fields';

export interface ProjectInfoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type ScheduleFrom = ProjectProperties['scheduleFrom'];
const SCHEDULE_FROM: readonly ScheduleFrom[] = ['start', 'finish'];
const TASK_TYPES: readonly TaskType[] = ['fixedUnits', 'fixedDuration', 'fixedWork'];
const NO_CALENDAR = 'none';

const positiveNumber = (text: string): number | null => {
  const n = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
};
const nonNegativeNumber = (text: string): number | null => {
  const n = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null;
};
const isTime = (text: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text.trim());

/**
 * MS Project style "Project Information" with the scheduling options that live in the project
 * properties, plus a statistics block. Each field commits one `updateProject` on blur or Enter.
 */
export const ProjectInfoDialog = ({ open, onOpenChange }: ProjectInfoDialogProps) => {
  const { t } = useTranslation('calendars');
  const { doc } = useSession();
  const locale = currentLocale();
  const id = useId();
  const p = doc.project;
  const label = t('resources:edit.project');

  const commit = (patch: ProjectPatch) => {
    session.update(label, updateProject(patch));
  };

  const commitDateTime = (key: 'startDate' | 'statusDate', clearable: boolean) => (text: string) => {
    if (clearable && text.trim() === '') {
      commit({ [key]: null });
      return;
    }
    const value = fromDateTimeInput(text);
    if (!value) return t('projectInfo.error.invalidDate');
    commit({ [key]: value });
  };

  const commitMinutes = (key: 'minutesPerDay' | 'minutesPerWeek') => (text: string) => {
    const hours = positiveNumber(text);
    if (hours === null) return t('projectInfo.error.invalidNumber');
    commit({ [key]: Math.round(hours * 60) });
  };

  const commitTime = (key: 'defaultStartTime' | 'defaultFinishTime') => (text: string) => {
    if (!isTime(text)) return t('projectInfo.error.invalidTime');
    commit({ [key]: text.trim() });
  };

  const baseCalendars = doc.calendars.filter((c) => c.resourceUid === null);
  const calendarValue = p.defaultCalendarUid !== null && baseCalendars.some((c) => c.uid === p.defaultCalendarUid) ? String(p.defaultCalendarUid) : NO_CALENDAR;

  const root = doc.tasks.find((x) => x.uid === 0) ?? doc.tasks.find((x) => x.outlineLevel === 0);
  const realTasks = doc.tasks.filter((x) => !x.blank && x.uid !== 0 && x.outlineLevel > 0);
  const totalWork = root?.work ?? { minutes: realTasks.filter((x) => !x.summary).reduce((s, x) => s + (x.work?.minutes ?? 0), 0), unit: 'h' as const };
  const totalCost = root?.cost ?? realTasks.filter((x) => !x.summary).reduce((s, x) => s + (x.cost ?? 0), 0);
  const stats: [string, string][] = [
    [t('projectInfo.stats.tasks'), fmtNumber(realTasks.length, locale)],
    [t('projectInfo.stats.milestones'), fmtNumber(realTasks.filter((x) => x.milestone).length, locale)],
    [t('projectInfo.stats.resources'), fmtNumber(doc.resources.length, locale)],
    [t('projectInfo.stats.duration'), root?.duration ? fmtDuration(root.duration, locale, p) : ''],
    [t('projectInfo.stats.work'), fmtWork(totalWork, locale)],
    [t('projectInfo.stats.cost'), fmtCurrency(totalCost, locale, p.currencyCode, p.currencyDigits)],
  ];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[720px] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col',
            'rounded-lg border bg-surface text-fg shadow-panel outline-none',
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b px-5 py-3">
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold">{t('projectInfo.title')}</Dialog.Title>
              <Dialog.Description className="text-xs text-fg-muted">{t('projectInfo.description')}</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button size="icon" className="shrink-0" aria-label={t('common:action.close')} title={t('common:action.close')}>
                <X className="h-4 w-4" />
              </Button>
            </Dialog.Close>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-1 gap-x-6 gap-y-4 overflow-y-auto px-5 py-4 sm:grid-cols-2">
            <TextField
              id={`${id}-title`}
              label={t('projectInfo.projectTitle')}
              value={p.title ?? ''}
              onCommit={(text) => commit({ title: text.trim() || null })}
              autoComplete="off"
              className="sm:col-span-2"
            />

            <TextField id={`${id}-start`} label={t('common:project.start')} type="datetime-local" value={toDateTimeInput(p.startDate)} onCommit={commitDateTime('startDate', false)} />
            <ReadOnlyField label={t('common:project.finish')} value={fmtDateTime(p.finishDate, locale)} />

            <TextField
              id={`${id}-status`}
              label={t('common:project.statusDate')}
              type="datetime-local"
              value={toDateTimeInput(p.statusDate)}
              onCommit={commitDateTime('statusDate', true)}
              trailing={
                p.statusDate ? (
                  <Button
                    size="icon"
                    className="shrink-0 text-fg-muted"
                    aria-label={t('projectInfo.clearStatusDate')}
                    title={t('projectInfo.clearStatusDate')}
                    onClick={() => commit({ statusDate: null })}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                ) : null
              }
            />
            <SelectField
              id={`${id}-schedule-from`}
              label={t('projectInfo.scheduleFrom')}
              value={p.scheduleFrom}
              options={SCHEDULE_FROM.map((v) => ({ value: v, label: t(`projectInfo.from.${v}`) }))}
              onChange={(scheduleFrom) => commit({ scheduleFrom })}
            />

            <SelectField
              id={`${id}-calendar`}
              label={t('common:project.calendar')}
              value={calendarValue}
              options={[...(calendarValue === NO_CALENDAR ? [{ value: NO_CALENDAR, label: '—' }] : []), ...baseCalendars.map((c) => ({ value: String(c.uid), label: c.name }))]}
              onChange={(value) => {
                if (value !== NO_CALENDAR) commit({ defaultCalendarUid: Number(value) });
              }}
              disabled={baseCalendars.length === 0}
            />
            <div className="grid grid-cols-2 gap-x-3">
              <TextField
                id={`${id}-currency-code`}
                label={t('projectInfo.currencyCode')}
                value={p.currencyCode}
                maxLength={3}
                autoComplete="off"
                onCommit={(text) => {
                  const code = text.trim().toUpperCase();
                  if (!/^[A-Z]{3}$/.test(code)) return t('projectInfo.error.invalidCurrency');
                  commit({ currencyCode: code });
                }}
              />
              <TextField
                id={`${id}-currency-symbol`}
                label={t('projectInfo.currencySymbol')}
                value={p.currencySymbol}
                maxLength={5}
                autoComplete="off"
                onCommit={(text) => {
                  const symbol = text.trim();
                  if (!symbol) return t('projectInfo.error.invalidSymbol');
                  commit({ currencySymbol: symbol });
                }}
              />
            </div>

            <div className="grid grid-cols-3 gap-x-3 sm:col-span-2">
              <TextField
                id={`${id}-hours-day`}
                label={t('projectInfo.hoursPerDay')}
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                value={fmtNumber(p.minutesPerDay / 60, 'en', { maximumFractionDigits: 2, useGrouping: false })}
                onCommit={commitMinutes('minutesPerDay')}
              />
              <TextField
                id={`${id}-hours-week`}
                label={t('projectInfo.hoursPerWeek')}
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                value={fmtNumber(p.minutesPerWeek / 60, 'en', { maximumFractionDigits: 2, useGrouping: false })}
                onCommit={commitMinutes('minutesPerWeek')}
              />
              <TextField
                id={`${id}-days-month`}
                label={t('projectInfo.daysPerMonth')}
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                value={fmtNumber(p.daysPerMonth, 'en', { maximumFractionDigits: 2, useGrouping: false })}
                onCommit={(text) => {
                  const days = positiveNumber(text);
                  if (days === null) return t('projectInfo.error.invalidNumber');
                  commit({ daysPerMonth: days });
                }}
              />
            </div>

            <TextField id={`${id}-start-time`} label={t('projectInfo.defaultStartTime')} type="time" value={p.defaultStartTime} onCommit={commitTime('defaultStartTime')} />
            <TextField id={`${id}-finish-time`} label={t('projectInfo.defaultFinishTime')} type="time" value={p.defaultFinishTime} onCommit={commitTime('defaultFinishTime')} />

            <SelectField
              id={`${id}-task-type`}
              label={t('projectInfo.defaultTaskType')}
              value={p.defaultTaskType}
              options={TASK_TYPES.map((x) => ({ value: x, label: t(`tasks:type.${x}`) }))}
              onChange={(defaultTaskType) => commit({ defaultTaskType })}
            />
            <TextField
              id={`${id}-slack`}
              label={t('projectInfo.criticalSlackLimit')}
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              value={fmtNumber(p.criticalSlackLimitDays, 'en', { maximumFractionDigits: 2, useGrouping: false })}
              onCommit={(text) => {
                const days = nonNegativeNumber(text);
                if (days === null) return t('projectInfo.error.invalidNonNegative');
                commit({ criticalSlackLimitDays: days });
              }}
            />

            <div className="flex flex-col gap-1 sm:col-span-2">
              <CheckboxField id={`${id}-effort`} label={t('projectInfo.newTasksEffortDriven')} checked={p.newTasksEffortDriven} onChange={(newTasksEffortDriven) => commit({ newTasksEffortDriven })} />
              <CheckboxField id={`${id}-estimated`} label={t('projectInfo.newTasksEstimated')} checked={p.newTasksEstimated} onChange={(newTasksEstimated) => commit({ newTasksEstimated })} />
              <CheckboxField id={`${id}-honor`} label={t('projectInfo.honorConstraints')} checked={p.honorConstraints} onChange={(honorConstraints) => commit({ honorConstraints })} />
            </div>

            <section className="rounded-md border bg-surface-2/50 p-3 sm:col-span-2" aria-labelledby={`${id}-stats`}>
              <h3 id={`${id}-stats`} className="mb-2 text-xs font-medium text-fg-muted">
                {t('projectInfo.statistics')}
              </h3>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr_auto_1fr_auto_1fr]">
                {stats.map(([name, value]) => (
                  <div key={name} className="contents">
                    <dt className="text-fg-muted">{name}</dt>
                    <dd className="tabular-nums">{value || '—'}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>

          <div className="flex justify-end gap-2 border-t px-5 py-3">
            <Dialog.Close asChild>
              <Button variant="primary">{t('common:action.close')}</Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
