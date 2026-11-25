import {
  addRelation,
  durationValue,
  parseDuration,
  parsePredecessors,
  removeRelation,
  updateRelation,
  type Duration,
  type Relation,
  type RelationType,
} from '@ovoproject/core';
import { fmtNumber, unitAliases, unitLabel, type Locale } from '@ovoproject/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { session } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import { Button } from '@/ui/button';
import { controlClass, useCommit } from './fields';
import type { TabProps } from './GeneralTab';

const TYPES: readonly RelationType[] = ['FS', 'SS', 'FF', 'SF'];

const fmtLag = (lag: Duration, locale: Locale, settings: TabProps['doc']['project']): string => {
  const value = durationValue(lag, settings);
  const sign = value < 0 ? '-' : value > 0 ? '+' : '';
  return `${sign}${fmtNumber(Math.abs(value), locale, { maximumFractionDigits: 2 })} ${unitLabel(lag.unit, locale)}`;
};

/** "+2 d", "-1w", "50%", "" (= 0) -> a signed lag duration; null when not a duration. */
const parseLag = (text: string, defaultUnit: Duration['unit'], settings: TabProps['doc']['project'], locale: Locale): Duration | null => {
  const trimmed = text.trim();
  if (trimmed === '') return { minutes: 0, unit: defaultUnit };
  const sign = trimmed.startsWith('-') ? -1 : 1;
  const body = trimmed.replace(/^[+-]\s*/, '');
  const parsed = parseDuration(body, defaultUnit, settings, unitAliases(locale));
  if (!parsed || parsed.minutes < 0) return null;
  return { minutes: sign * parsed.minutes, unit: parsed.unit };
};

const cellInput = `${controlClass} h-7`;

const LagCell = ({ relation, label, doc }: { relation: Relation; label: string; doc: TabProps['doc'] }) => {
  const { t } = useTranslation('taskinfo');
  const locale = currentLocale();
  const c = useCommit(fmtLag(relation.lag, locale, doc.project), (text) => {
    const lag = parseLag(text, doc.project.defaultDurationUnit, doc.project, locale);
    if (!lag) return t('error.invalidLag');
    session.update(t('edit.lag'), updateRelation(relation.predecessorUid, relation.successorUid, relation.type, lag));
  });
  return (
    <div className="flex flex-col gap-0.5">
      <input
        className={cellInput}
        aria-label={label}
        aria-invalid={c.error ? true : undefined}
        value={c.text}
        onChange={c.onChange}
        onBlur={c.onBlur}
        onKeyDown={c.onKeyDown}
        autoComplete="off"
      />
      {c.error ? (
        <p role="alert" className="text-xs text-danger">
          {c.error}
        </p>
      ) : null}
    </div>
  );
};

export const PredecessorsTab = ({ task, doc }: TabProps) => {
  const { t } = useTranslation('taskinfo');
  const locale = currentLocale();
  const id = useId();
  const [newText, setNewText] = useState('');
  const [newError, setNewError] = useState<string | null>(null);

  const byUid = new Map(doc.tasks.map((x) => [x.uid, x]));
  const relations = doc.relations.filter((r) => r.successorUid === task.uid);
  const typeLabel = (type: RelationType) => t(`tasks:relation.${type}`);

  const add = () => {
    const text = newText.trim();
    if (!text) return;
    const parsed = parsePredecessors(text, (rowId) => doc.tasks.find((x) => x.id === rowId && !x.blank)?.uid, {
      typeLabels: Object.fromEntries(TYPES.map((type) => [type, typeLabel(type)])),
      unitAliases: unitAliases(locale),
      settings: doc.project,
      defaultLagUnit: doc.project.defaultDurationUnit,
    });
    if (parsed.errors.length > 0 || parsed.relations.length !== 1) {
      setNewError(/^\d+$/.test(text) ? t('error.unknownId', { id: text }) : t('error.invalidPredecessor'));
      return;
    }
    const link = parsed.relations[0]!;
    try {
      session.update(t('common:edit.addLink'), addRelation(link.predecessorUid, task.uid, link.type, link.lag));
      setNewText('');
      setNewError(null);
    } catch (e) {
      if (!(e instanceof Error) || e.message !== 'cycle') throw e;
      const message = t('common:msg.cycle');
      setNewError(message);
      toast.error(message);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <table className="w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs font-medium text-fg-muted">
            <th scope="col" className="w-14 border-b py-1.5 pr-2">
              {t('tasks:column.id')}
            </th>
            <th scope="col" className="border-b py-1.5 pr-2">
              {t('tasks:column.name')}
            </th>
            <th scope="col" className="w-28 border-b py-1.5 pr-2">
              {t('tasks:column.type')}
            </th>
            <th scope="col" className="w-32 border-b py-1.5 pr-2">
              {t('predecessors.lag')}
            </th>
            <th scope="col" className="w-9 border-b py-1.5" />
          </tr>
        </thead>
        <tbody>
          {relations.map((r) => {
            const pred = byUid.get(r.predecessorUid);
            const rowId = pred?.id ?? r.predecessorUid;
            return (
              <tr key={r.predecessorUid} className="align-top">
                <td className="border-b py-1.5 pr-2 tabular-nums">{rowId}</td>
                <td className="border-b py-1.5 pr-2 truncate">{pred?.name ?? ''}</td>
                <td className="border-b py-1.5 pr-2">
                  <select
                    className={cellInput}
                    aria-label={t('predecessors.typeFor', { id: rowId })}
                    value={r.type}
                    onChange={(e) =>
                      session.update(t('edit.linkType'), updateRelation(r.predecessorUid, r.successorUid, e.target.value as RelationType, r.lag))
                    }
                  >
                    {TYPES.map((type) => (
                      <option key={type} value={type}>
                        {typeLabel(type)}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="border-b py-1.5 pr-2">
                  <LagCell relation={r} label={t('predecessors.lagFor', { id: rowId })} doc={doc} />
                </td>
                <td className="border-b py-1.5">
                  <Button
                    size="sm"
                    className="h-7 w-7 px-0 text-fg-muted hover:text-danger"
                    aria-label={t('predecessors.remove', { id: rowId })}
                    title={t('predecessors.remove', { id: rowId })}
                    onClick={() => session.update(t('common:edit.removeLink'), removeRelation(r.predecessorUid, r.successorUid))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </td>
              </tr>
            );
          })}
          {relations.length === 0 ? (
            <tr>
              <td colSpan={5} className="border-b py-3 text-center text-fg-muted">
                {t('predecessors.empty')}
              </td>
            </tr>
          ) : null}
          <tr className="align-top">
            <td colSpan={4} className="py-1.5 pr-2">
              <label htmlFor={`${id}-new`} className="sr-only">
                {t('predecessors.add')}
              </label>
              <input
                id={`${id}-new`}
                className={cellInput}
                placeholder={t('predecessors.addPlaceholder')}
                value={newText}
                aria-invalid={newError ? true : undefined}
                autoComplete="off"
                onChange={(e) => {
                  setNewText(e.target.value);
                  if (newError) setNewError(null);
                }}
                onBlur={add}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  add();
                }}
              />
              {newError ? (
                <p role="alert" className="mt-0.5 text-xs text-danger">
                  {newError}
                </p>
              ) : null}
            </td>
            <td className="py-1.5">
              <Button size="sm" className="h-7 w-7 px-0" aria-label={t('predecessors.add')} title={t('predecessors.add')} onClick={add} disabled={!newText.trim()}>
                <Plus className="h-4 w-4" />
              </Button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
};
