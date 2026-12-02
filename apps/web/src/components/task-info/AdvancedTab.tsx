import { setConstraint, setDeadline, setTaskCalendar, type ConstraintType, type TaskType } from '@ovoproject/core';
import { fmtDateTime, fmtDuration } from '@ovoproject/shared';
import { X } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { session } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import { Button } from '@/ui/button';
import { fromDateTimeInput, toDateTimeInput } from './datetime';
import { CheckboxField, ReadOnlyField, SelectField, TextField } from './fields';
import type { TabProps } from './GeneralTab';

const CONSTRAINTS: readonly ConstraintType[] = [
  'asSoonAsPossible',
  'asLateAsPossible',
  'mustStartOn',
  'mustFinishOn',
  'startNoEarlierThan',
  'startNoLaterThan',
  'finishNoEarlierThan',
  'finishNoLaterThan',
];
const TASK_TYPES: readonly TaskType[] = ['fixedUnits', 'fixedDuration', 'fixedWork'];
const NO_CALENDAR = 'none';

const needsDate = (type: ConstraintType) => type !== 'asSoonAsPossible' && type !== 'asLateAsPossible';

export const AdvancedTab = ({ task, doc }: TabProps) => {
  const { t } = useTranslation('taskinfo');
  const locale = currentLocale();
  const id = useId();
  const uid = task.uid;

  const commitDeadline = (text: string) => {
    if (text.trim() === '') {
      session.update(t('common:edit.deadline'), setDeadline(uid, null));
      return;
    }
    const value = fromDateTimeInput(text);
    if (!value) return t('error.invalidDate');
    session.update(t('common:edit.deadline'), setDeadline(uid, value));
  };

  const changeConstraintType = (type: ConstraintType) => {
    const date = needsDate(type) ? (task.constraintDate ?? task.start ?? doc.project.startDate) : null;
    session.update(t('common:edit.constraint'), setConstraint(uid, type, date));
  };

  const commitConstraintDate = (text: string) => {
    const value = fromDateTimeInput(text);
    if (!value) return t('error.invalidDate');
    session.update(t('common:edit.constraint'), setConstraint(uid, task.constraintType, value));
  };

  const calendars = doc.calendars.filter((c) => c.resourceUid === null);
  const calendarValue = task.calendarUid !== null && calendars.some((c) => c.uid === task.calendarUid) ? String(task.calendarUid) : NO_CALENDAR;

  const schedule: [string, string][] = [
    [t('advanced.earlyStart'), fmtDateTime(task.earlyStart, locale)],
    [t('advanced.earlyFinish'), fmtDateTime(task.earlyFinish, locale)],
    [t('advanced.lateStart'), fmtDateTime(task.lateStart, locale)],
    [t('advanced.lateFinish'), fmtDateTime(task.lateFinish, locale)],
    [t('tasks:column.totalSlack'), fmtDuration(task.totalSlack, locale, doc.project)],
    [t('tasks:column.freeSlack'), fmtDuration(task.freeSlack, locale, doc.project)],
  ];

  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
      <TextField
        id={`${id}-deadline`}
        label={t('tasks:column.deadline')}
        type="datetime-local"
        value={toDateTimeInput(task.deadline)}
        onCommit={commitDeadline}
        trailing={
          task.deadline ? (
            <Button
              size="icon"
              className="shrink-0 text-fg-muted"
              aria-label={t('advanced.clearDeadline')}
              title={t('advanced.clearDeadline')}
              onClick={() => session.update(t('common:edit.deadline'), setDeadline(uid, null))}
            >
              <X className="h-4 w-4" />
            </Button>
          ) : null
        }
      />
      <ReadOnlyField label={t('tasks:column.wbs')} value={task.wbs ?? task.outlineNumber ?? ''} />

      <SelectField
        id={`${id}-constraint-type`}
        label={t('tasks:column.constraintType')}
        value={task.constraintType}
        options={CONSTRAINTS.map((c) => ({
          value: c,
          // "As soon as possible" is MS Project's "no constraint"; say so where the choice is made.
          label: c === 'asSoonAsPossible' ? t('tasks:constraintNone', { type: t(`tasks:constraint.${c}`) }) : t(`tasks:constraint.${c}`),
        }))}
        onChange={changeConstraintType}
      />
      <TextField
        id={`${id}-constraint-date`}
        label={t('tasks:column.constraintDate')}
        type="datetime-local"
        value={toDateTimeInput(task.constraintDate)}
        onCommit={commitConstraintDate}
        disabled={!needsDate(task.constraintType)}
      />

      <SelectField
        id={`${id}-type`}
        label={t('tasks:column.type')}
        value={task.type}
        options={TASK_TYPES.map((x) => ({ value: x, label: t(`tasks:type.${x}`) }))}
        onChange={(type) =>
          session.update(t('edit.type'), (d) => {
            const x = d.tasks.find((y) => y.uid === uid);
            if (x) x.type = type;
          })
        }
      />
      <CheckboxField
        id={`${id}-effort`}
        label={t('advanced.effortDriven')}
        checked={task.effortDriven}
        onChange={(checked) =>
          session.update(t('edit.effortDriven'), (d) => {
            const x = d.tasks.find((y) => y.uid === uid);
            if (x) x.effortDriven = checked;
          })
        }
        className="self-end"
      />

      <SelectField
        id={`${id}-calendar`}
        label={t('advanced.calendar')}
        value={calendarValue}
        options={[{ value: NO_CALENDAR, label: t('advanced.noCalendar') }, ...calendars.map((c) => ({ value: String(c.uid), label: c.name }))]}
        onChange={(value) => session.update(t('common:edit.calendar'), setTaskCalendar(uid, value === NO_CALENDAR ? null : Number(value)))}
        className="sm:col-span-2"
      />

      <section className="rounded-md border bg-surface-2/50 p-3 sm:col-span-2" aria-labelledby={`${id}-schedule`}>
        <h3 id={`${id}-schedule`} className="mb-2 text-xs font-medium text-fg-muted">
          {t('advanced.schedule')}
        </h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr_auto_1fr]">
          {schedule.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-fg-muted">{label}</dt>
              <dd className="tabular-nums">{value || '—'}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
};
