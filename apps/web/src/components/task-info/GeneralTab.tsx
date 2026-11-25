import {
  parseDuration,
  renameTask,
  setActive,
  setDuration,
  setFinish,
  setMilestone,
  setPercentComplete,
  setStart,
  setTaskMode,
  type ProjectDocument,
  type Task,
  type TaskMode,
} from '@ovoproject/core';
import { fmtDuration, unitAliases } from '@ovoproject/shared';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { session } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import { fromDateTimeInput, toDateTimeInput } from './datetime';
import { CheckboxField, SelectField, TextField } from './fields';

export interface TabProps {
  task: Task;
  doc: ProjectDocument;
}

const MODES: readonly TaskMode[] = ['auto', 'manual'];

/** Whole number within a range, or null. */
const intInRange = (text: string, min: number, max: number): number | null => {
  const n = Number(text.trim());
  return text.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export const GeneralTab = ({ task, doc }: TabProps) => {
  const { t } = useTranslation('taskinfo');
  const locale = currentLocale();
  const id = useId();
  const uid = task.uid;
  const summary = task.summary;

  const commitName = (text: string) => {
    session.update(t('common:edit.rename'), renameTask(uid, text));
  };

  const commitPercent = (text: string) => {
    const n = intInRange(text, 0, 100);
    if (n === null) return t('error.invalidNumber', { min: 0, max: 100 });
    session.update(t('common:edit.percent'), setPercentComplete(uid, n));
  };

  const commitPriority = (text: string) => {
    const n = intInRange(text, 0, 1000);
    if (n === null) return t('error.invalidNumber', { min: 0, max: 1000 });
    session.update(t('edit.priority'), (d) => {
      const x = d.tasks.find((y) => y.uid === uid);
      if (x) x.priority = n;
    });
  };

  const commitDuration = (text: string) => {
    const trimmed = text.trim();
    const estimated = trimmed.endsWith('?');
    const body = estimated ? trimmed.slice(0, -1) : trimmed;
    const parsed = parseDuration(body, task.duration?.unit ?? doc.project.defaultDurationUnit, doc.project, unitAliases(locale));
    if (!parsed || parsed.minutes < 0 || parsed.unit === '%' || parsed.unit === 'e%') return t('error.invalidDuration');
    session.update(t('common:edit.duration'), setDuration(uid, parsed, estimated));
  };

  const commitStart = (text: string) => {
    const value = fromDateTimeInput(text);
    if (!value) return t('error.invalidDate');
    session.update(t('common:edit.start'), setStart(uid, value));
  };

  const commitFinish = (text: string) => {
    const value = fromDateTimeInput(text);
    if (!value) return t('error.invalidDate');
    session.update(t('common:edit.finish'), setFinish(uid, value));
  };

  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
      <TextField id={`${id}-name`} label={t('tasks:column.name')} value={task.name} onCommit={commitName} className="sm:col-span-2" autoComplete="off" />

      <TextField
        id={`${id}-duration`}
        label={t('tasks:column.duration')}
        value={fmtDuration(task.duration, locale, doc.project)}
        onCommit={commitDuration}
        readOnly={summary}
        autoComplete="off"
        trailing={
          <CheckboxField
            id={`${id}-estimated`}
            label={t('general.estimated')}
            checked={task.estimated}
            disabled={summary || !task.duration}
            onChange={(checked) => {
              if (task.duration) session.update(t('edit.estimated'), setDuration(uid, task.duration, checked));
            }}
            className="shrink-0"
          />
        }
      />
      <TextField
        id={`${id}-percent`}
        label={t('tasks:column.percentComplete')}
        type="number"
        min={0}
        max={100}
        step={1}
        inputMode="numeric"
        value={String(task.percentComplete)}
        onCommit={commitPercent}
        readOnly={summary}
      />

      <TextField
        id={`${id}-start`}
        label={t('tasks:column.start')}
        type="datetime-local"
        value={toDateTimeInput(task.start)}
        onCommit={commitStart}
        readOnly={summary}
      />
      <TextField
        id={`${id}-finish`}
        label={t('tasks:column.finish')}
        type="datetime-local"
        value={toDateTimeInput(task.finish)}
        onCommit={commitFinish}
        readOnly={summary}
      />

      <TextField
        id={`${id}-priority`}
        label={t('tasks:column.priority')}
        type="number"
        min={0}
        max={1000}
        step={1}
        inputMode="numeric"
        value={String(task.priority)}
        onCommit={commitPriority}
      />
      <SelectField
        id={`${id}-mode`}
        label={t('tasks:column.mode')}
        value={task.mode}
        options={MODES.map((m) => ({ value: m, label: t(`tasks:mode.${m}`) }))}
        onChange={(mode) => session.update(t('common:edit.mode'), setTaskMode(uid, mode))}
      />

      <div className="flex flex-wrap gap-x-8 sm:col-span-2">
        <CheckboxField
          id={`${id}-active`}
          label={t('tasks:column.active')}
          checked={task.active}
          onChange={(checked) => session.update(t('common:edit.active'), setActive(uid, checked))}
        />
        <CheckboxField
          id={`${id}-milestone`}
          label={t('tasks:column.milestone')}
          checked={task.milestone}
          disabled={summary}
          onChange={(checked) => session.update(t('common:edit.milestone'), setMilestone(uid, checked))}
        />
      </div>

      {summary ? <p className="text-xs text-fg-muted sm:col-span-2">{t('general.summaryHint')}</p> : null}
    </div>
  );
};
