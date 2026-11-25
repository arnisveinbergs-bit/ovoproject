import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import {
  WorkingCalendar,
  addCalendar,
  dateToMs,
  deleteCalendar,
  localToMs,
  msToDate,
  msToTime,
  renameCalendar,
  startOfDay,
  upsertCalendarException,
  type Calendar,
  type TimeRange,
} from '@ovoproject/core';
import { X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { session, useSession } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { SelectField, TextField, controlClass } from '../task-info/fields';
import { fmtLocalDate, fmtRanges, startOfMonth, todayMs, validRanges } from './dates';
import { ExceptionsTab } from './ExceptionsTab';
import { MonthGrid, dayStatus, legendSwatch, type DayRange, type DayStatus } from './MonthGrid';
import { TimeRangesEditor } from './TimeRangesEditor';
import { WorkWeeksTab } from './WorkWeeksTab';

export interface WorkingTimeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Calendar shown first; defaults to the project calendar. */
  initialCalendarUid?: number;
}

const NEW_BASE = 'base';
const STATUSES: readonly DayStatus[] = ['working', 'nonWorking', 'exception'];

const tabTrigger = cn(
  '-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-fg-muted outline-none transition-colors',
  'hover:text-fg data-[state=active]:border-accent data-[state=active]:text-fg',
);

/** Working intervals of a day as "08:00–12:00, 13:00–17:00". */
const intervalsText = (cal: WorkingCalendar, dayMs: number): string =>
  fmtRanges(cal.dayIntervals(dayMs).map(([from, to]) => ({ from: msToTime(from - dayMs), to: msToTime(to - dayMs) })));

/**
 * MS Project style "Change Working Time": pick a calendar, see its month view, set exceptions
 * from the selected days, and edit the default work week and the exception list. Every change
 * is one undoable `session.update`.
 */
export const WorkingTimeDialog = ({ open, onOpenChange, initialCalendarUid }: WorkingTimeDialogProps) => {
  const { t } = useTranslation('calendars');
  const { doc } = useSession();
  const locale = currentLocale();
  const id = useId();

  const [chosenUid, setChosenUid] = useState<number | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [selection, setSelection] = useState<DayRange | null>(null);
  const [panel, setPanel] = useState<'none' | 'new' | 'hours'>('none');
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<string>(NEW_BASE);
  const [hoursDraft, setHoursDraft] = useState<TimeRange[]>([]);
  const [hoursError, setHoursError] = useState<string | null>(null);

  const calendars = useMemo(() => WorkingCalendar.buildAll(doc), [doc]);
  const fallbackUid = initialCalendarUid ?? doc.project.defaultCalendarUid ?? doc.calendars.find((c) => c.baseUid === null)?.uid ?? doc.calendars[0]?.uid ?? null;
  const selectedUid = chosenUid !== null && doc.calendars.some((c) => c.uid === chosenUid) ? chosenUid : fallbackUid;
  const calendar: Calendar | undefined = selectedUid === null ? undefined : doc.calendars.find((c) => c.uid === selectedUid);
  const working = selectedUid === null ? undefined : calendars.get(selectedUid);
  const baseline = useMemo(() => {
    if (!calendar) return undefined;
    const base = calendar.baseUid === null ? null : (calendars.get(calendar.baseUid) ?? null);
    return new WorkingCalendar({ ...calendar, exceptions: [] }, base);
  }, [calendar, calendars]);
  const baseWorking = calendar?.baseUid !== null && calendar?.baseUid !== undefined ? calendars.get(calendar.baseUid) : undefined;
  const baseHoursByWeekday = useMemo(() => {
    if (!baseWorking) return Array.from({ length: 7 }, () => null);
    // A week in which no exceptions are expected: the base calendar's default days as hours.
    const monday = Date.UTC(2024, 0, 1);
    return Array.from({ length: 7 }, (_, i) => {
      const dayMs = monday + i * 86_400_000;
      return baseWorking.dayIntervals(dayMs).map(([from, to]) => ({ from: msToTime(from - dayMs), to: msToTime(to - dayMs) }));
    });
  }, [baseWorking]);

  const monthStart = month ?? startOfMonth(doc.project.startDate ? localToMs(doc.project.startDate) : todayMs());

  const close = (next: boolean) => {
    if (!next) {
      setChosenUid(null);
      setSelection(null);
      setPanel('none');
      setMonth(null);
    }
    onOpenChange(next);
  };

  const calendarLabel = (c: Calendar) => (c.resourceUid !== null ? t('workingTime.resourceCalendar', { name: c.name }) : c.name);

  const select = (dayMs: number, extend: boolean) => {
    setPanel((p) => (p === 'hours' ? 'none' : p));
    setSelection((prev) => {
      if (extend && prev) return dayMs < prev.from ? { from: dayMs, to: prev.to } : { from: prev.from, to: dayMs };
      return { from: dayMs, to: dayMs };
    });
  };

  const createCalendar = () => {
    const name = newName.trim();
    if (!name) return;
    const uid = doc.calendars.reduce((m, c) => Math.max(m, c.uid), 0) + 1;
    const recipe =
      newKind === NEW_BASE
        ? addCalendar(name, null)
        : newKind.startsWith('copy:')
          ? addCalendar(name, doc.calendars.find((c) => c.uid === Number(newKind.slice(5)))?.baseUid ?? null, Number(newKind.slice(5)))
          : addCalendar(name, Number(newKind.slice(5)));
    session.update(t('resources:edit.calendar'), (d) => {
      recipe(d);
    });
    setChosenUid(uid);
    setNewName('');
    setNewKind(NEW_BASE);
    setPanel('none');
  };

  const removeCalendar = () => {
    if (selectedUid === null) return;
    // The recipe changes nothing when the calendar is in use, so the session records no edit.
    const removed = session.update(t('resources:edit.calendar'), (d) => {
      deleteCalendar(selectedUid)(d);
    });
    if (!removed) toast.error(t('resources:msg.calendarInUse'));
    else setChosenUid(null);
  };

  const setNonWorking = () => {
    if (!selection || selectedUid === null) return;
    const exception = { name: null, from: msToDate(selection.from), to: msToDate(selection.to), working: false, hours: [], recurrence: null };
    session.update(t('resources:edit.exception'), (d) => {
      upsertCalendarException(selectedUid, null, exception)(d);
    });
  };

  const openHours = () => {
    if (!selection || !working) return;
    const current = working.dayIntervals(selection.from).map(([from, to]) => ({ from: msToTime(from - selection.from), to: msToTime(to - selection.from) }));
    setHoursDraft(current.length > 0 ? current : [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '17:00' }]);
    setHoursError(null);
    setPanel('hours');
  };

  const applyHours = () => {
    if (!selection || selectedUid === null) return;
    const valid = validRanges(hoursDraft);
    if (!valid || valid.length === 0) {
      setHoursError(t('workingTime.invalidRange'));
      return;
    }
    const exception = { name: null, from: msToDate(selection.from), to: msToDate(selection.to), working: true, hours: valid, recurrence: null };
    session.update(t('resources:edit.exception'), (d) => {
      upsertCalendarException(selectedUid, null, exception)(d);
    });
    setPanel('none');
  };

  const selectionText = selection
    ? selection.from === selection.to
      ? fmtLocalDate(msToDate(selection.from), locale)
      : t('workingTime.selectedRange', { from: fmtLocalDate(msToDate(selection.from), locale), to: fmtLocalDate(msToDate(selection.to), locale) })
    : null;
  const dayInfo = (() => {
    if (!selection || !working || !baseline) return null;
    const day = startOfDay(selection.from);
    const status = dayStatus(working, baseline, day);
    const exceptions = (calendar?.exceptions ?? []).filter((ex) => day >= dateToMs(ex.from) && day <= dateToMs(ex.to));
    return { status, hours: intervalsText(working, day), exceptions };
  })();
  const prefill = selection ? { from: msToDate(selection.from), to: msToDate(selection.to) } : null;

  return (
    <Dialog.Root open={open} onOpenChange={close}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[880px] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col',
            'rounded-lg border bg-surface text-fg shadow-panel outline-none',
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b px-5 py-3">
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold">{t('workingTime.title')}</Dialog.Title>
              <Dialog.Description className="text-xs text-fg-muted">{t('workingTime.description')}</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button size="icon" className="shrink-0" aria-label={t('common:action.close')} title={t('common:action.close')}>
                <X className="h-4 w-4" />
              </Button>
            </Dialog.Close>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <div className="flex flex-wrap items-end gap-3">
              <SelectField
                id={`${id}-calendar`}
                label={t('workingTime.forCalendar')}
                value={selectedUid === null ? '' : String(selectedUid)}
                options={doc.calendars.map((c) => ({ value: String(c.uid), label: calendarLabel(c) }))}
                onChange={(value) => {
                  setChosenUid(Number(value));
                  setPanel((p) => (p === 'hours' ? 'none' : p));
                }}
                disabled={doc.calendars.length === 0}
                className="min-w-64 flex-1"
              />
              <Button variant="outline" onClick={() => setPanel((p) => (p === 'new' ? 'none' : 'new'))} aria-expanded={panel === 'new'}>
                {t('workingTime.newCalendar')}
              </Button>
              <Button variant="outline" onClick={removeCalendar} disabled={!calendar}>
                {t('workingTime.deleteCalendar')}
              </Button>
            </div>

            {panel === 'new' ? (
              <form
                className="flex flex-wrap items-end gap-3 rounded-md border bg-surface-2/40 p-3"
                aria-label={t('workingTime.newCalendar')}
                onSubmit={(e) => {
                  e.preventDefault();
                  createCalendar();
                }}
              >
                <div className="flex min-w-56 flex-1 flex-col gap-1">
                  <label htmlFor={`${id}-new-name`} className="text-xs font-medium text-fg-muted">
                    {t('workingTime.newName')}
                  </label>
                  <input id={`${id}-new-name`} className={controlClass} value={newName} onChange={(e) => setNewName(e.target.value)} autoComplete="off" />
                </div>
                <SelectField
                  id={`${id}-new-kind`}
                  label={t('workingTime.kind')}
                  value={newKind}
                  options={[
                    { value: NEW_BASE, label: t('workingTime.newBase') },
                    ...doc.calendars.filter((c) => c.resourceUid === null).map((c) => ({ value: `copy:${c.uid}`, label: t('workingTime.copyOf', { name: c.name }) })),
                    ...doc.calendars.filter((c) => c.resourceUid === null).map((c) => ({ value: `base:${c.uid}`, label: t('workingTime.basedOn', { name: c.name }) })),
                  ]}
                  onChange={setNewKind}
                  className="min-w-56"
                />
                <Button variant="primary" type="submit" disabled={!newName.trim()}>
                  {t('workingTime.create')}
                </Button>
                <Button variant="outline" onClick={() => setPanel('none')}>
                  {t('common:action.cancel')}
                </Button>
              </form>
            ) : null}

            {calendar && working && baseline ? (
              <>
                <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                  <TextField
                    id={`${id}-name`}
                    label={t('workingTime.name')}
                    value={calendar.name}
                    readOnly={calendar.resourceUid !== null}
                    onCommit={(text) => {
                      const name = text.trim();
                      if (!name) return t('workingTime.nameRequired');
                      session.update(t('resources:edit.calendar'), renameCalendar(calendar.uid, name));
                    }}
                    autoComplete="off"
                  />
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-fg-muted">{t('workingTime.baseCalendar')}</span>
                    <span className={cn(controlClass, 'flex items-center bg-surface-2 text-fg-muted')}>
                      {calendar.baseUid === null ? t('workingTime.noBaseCalendar') : (doc.calendars.find((c) => c.uid === calendar.baseUid)?.name ?? '—')}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="flex flex-col gap-3">
                    <MonthGrid calendar={working} baseline={baseline} monthStart={monthStart} onMonthChange={setMonth} selection={selection} onSelect={select} locale={locale} />
                    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label={t('workingTime.legend')}>
                      {STATUSES.map((s) => (
                        <li key={s} className="flex items-center gap-1.5">
                          <span className={cn('inline-block h-3 w-3 rounded-sm border border-border', legendSwatch[s])} aria-hidden="true" />
                          {t(`workingTime.status.${s}`)}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex flex-col gap-3 rounded-md border bg-surface-2/40 p-3 text-sm">
                    {selection && dayInfo ? (
                      <>
                        <p className="font-medium tabular-nums">{selectionText}</p>
                        <p className="text-fg-muted">
                          {dayInfo.hours === '' ? t('workingTime.dayNonWorking') : t('workingTime.dayWorking', { hours: dayInfo.hours })}
                        </p>
                        {dayInfo.exceptions.length > 0 ? (
                          <p className="text-fg-muted">{t('workingTime.dayException', { name: dayInfo.exceptions.map((ex) => ex.name || t('exceptions.unnamed', { n: (calendar.exceptions.indexOf(ex) + 1) })).join(', ') })}</p>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          <Button variant="outline" size="sm" onClick={setNonWorking}>
                            {t('workingTime.setNonWorking')}
                          </Button>
                          <Button variant="outline" size="sm" onClick={openHours} aria-expanded={panel === 'hours'}>
                            {t('workingTime.setWorkingHours')}
                          </Button>
                        </div>
                        {panel === 'hours' ? (
                          <div className="flex flex-col gap-2">
                            <TimeRangesEditor
                              subject={selectionText ?? ''}
                              ranges={hoursDraft}
                              onChange={(r) => {
                                setHoursDraft(r);
                                if (hoursError) setHoursError(null);
                              }}
                              error={hoursError}
                            />
                            <div className="flex gap-2">
                              <Button variant="primary" size="sm" onClick={applyHours}>
                                {t('workingTime.applyHours')}
                              </Button>
                              <Button variant="outline" size="sm" onClick={() => setPanel('none')}>
                                {t('common:action.cancel')}
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <p className="text-fg-muted">{t('workingTime.selectHint')}</p>
                    )}
                  </div>
                </div>

                <Tabs.Root defaultValue="workWeeks" className="flex flex-col">
                  <Tabs.List className="flex gap-1 border-b" aria-label={t('workingTime.title')}>
                    <Tabs.Trigger value="workWeeks" className={tabTrigger}>
                      {t('workingTime.tabs.workWeeks')}
                    </Tabs.Trigger>
                    <Tabs.Trigger value="exceptions" className={tabTrigger}>
                      {t('workingTime.tabs.exceptions')}
                    </Tabs.Trigger>
                  </Tabs.List>
                  <Tabs.Content value="workWeeks" className="pt-3 outline-none">
                    <WorkWeeksTab calendar={calendar} baseHoursByWeekday={baseHoursByWeekday} locale={locale} />
                  </Tabs.Content>
                  <Tabs.Content value="exceptions" className="pt-3 outline-none">
                    <ExceptionsTab calendar={calendar} prefill={prefill} locale={locale} />
                  </Tabs.Content>
                </Tabs.Root>
              </>
            ) : (
              <p className="py-6 text-center text-sm text-fg-muted">{t('workingTime.noCalendars')}</p>
            )}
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
