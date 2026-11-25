import { addResource, assignResource, setAssignmentCost, setAssignmentUnits, unassignResource, type Assignment, type Resource } from '@ovoproject/core';
import { fmtCurrency, fmtNumber, fmtWork } from '@ovoproject/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { session } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { controlClass, useCommit } from './fields';
import type { TabProps } from './GeneralTab';

const NEW_RESOURCE = '__new__';
const cellInput = `${controlClass} h-7`;

const parseNumber = (text: string): number | null => {
  const n = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(n) ? n : null;
};

const UnitsCell = ({ assignment, resource, disabled }: { assignment: Assignment; resource: Resource; disabled: boolean }) => {
  const { t } = useTranslation('calendars');
  const locale = currentLocale();
  const c = useCommit(fmtNumber(assignment.units, locale, { maximumFractionDigits: 2, useGrouping: false }), (text) => {
    const n = parseNumber(text);
    if (n === null || n < 0) return t('resourcesTab.invalidUnits');
    session.update(t('resources:edit.units'), setAssignmentUnits(assignment.uid, n));
  });
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1">
        <input
          className={cn(cellInput, 'text-right tabular-nums')}
          aria-label={t('resourcesTab.unitsFor', { name: resource.name })}
          aria-invalid={c.error ? true : undefined}
          value={c.text}
          onChange={c.onChange}
          onBlur={c.onBlur}
          onKeyDown={c.onKeyDown}
          inputMode="decimal"
          autoComplete="off"
          disabled={disabled}
        />
        <span className="w-8 shrink-0 text-xs text-fg-muted">{resource.type === 'material' ? (resource.materialLabel ?? '') : '%'}</span>
      </div>
      {c.error ? (
        <p role="alert" className="text-xs text-danger">
          {c.error}
        </p>
      ) : null}
    </div>
  );
};

const CostCell = ({ assignment, resource, currency, digits, disabled }: { assignment: Assignment; resource: Resource; currency: string; digits: number; disabled: boolean }) => {
  const { t } = useTranslation('calendars');
  const locale = currentLocale();
  const c = useCommit(fmtNumber(assignment.cost ?? 0, locale, { maximumFractionDigits: digits, useGrouping: false }), (text) => {
    const n = parseNumber(text);
    if (n === null || n < 0) return t('resourcesTab.invalidCost');
    session.update(t('resourcesTab.editCost'), setAssignmentCost(assignment.uid, n));
  });
  if (resource.type !== 'cost') return <span className="tabular-nums">{fmtCurrency(assignment.cost ?? 0, locale, currency, digits)}</span>;
  return (
    <div className="flex flex-col gap-0.5">
      <input
        className={cn(cellInput, 'text-right tabular-nums')}
        aria-label={t('resourcesTab.costFor', { name: resource.name })}
        aria-invalid={c.error ? true : undefined}
        value={c.text}
        onChange={c.onChange}
        onBlur={c.onBlur}
        onKeyDown={c.onKeyDown}
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
      />
      {c.error ? (
        <p role="alert" className="text-xs text-danger">
          {c.error}
        </p>
      ) : null}
    </div>
  );
};

/** Resources assigned to the task: units, computed work and cost, plus a row to assign more. */
export const ResourcesTab = ({ task, doc }: TabProps) => {
  const { t } = useTranslation('calendars');
  const locale = currentLocale();
  const id = useId();
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const disabled = task.summary;

  const byUid = new Map(doc.resources.map((r) => [r.uid, r]));
  const assignments = doc.assignments.filter((a) => a.taskUid === task.uid);
  const assignedUids = new Set(assignments.map((a) => a.resourceUid));
  const available = doc.resources.filter((r) => !assignedUids.has(r.uid));
  const currency = doc.project.currencyCode;
  const digits = doc.project.currencyDigits;

  const assign = (resource: Resource) => {
    session.update(t('resources:edit.assign'), (d) => {
      assignResource(task.uid, resource.uid, resource.type === 'material' ? 1 : 100)(d);
    });
  };

  const addAndAssign = () => {
    const name = newName.trim();
    if (!name) return;
    session.update(t('resources:edit.assign'), (d) => {
      const uid = addResource({ name })(d);
      assignResource(task.uid, uid, 100)(d);
    });
    setNewName('');
    setAdding(false);
  };

  const onPick = (value: string) => {
    if (value === NEW_RESOURCE) {
      setAdding(true);
      return;
    }
    const r = byUid.get(Number(value));
    if (r) assign(r);
  };

  return (
    <div className="flex flex-col gap-3">
      {disabled ? <p className="text-xs text-fg-muted">{t('resourcesTab.summaryHint')}</p> : null}
      <table className="w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs font-medium text-fg-muted">
            <th scope="col" className="border-b py-1.5 pr-2">
              {t('resources:column.name')}
            </th>
            <th scope="col" className="w-24 border-b py-1.5 pr-2">
              {t('resources:column.type')}
            </th>
            <th scope="col" className="w-32 border-b py-1.5 pr-2">
              {t('resourcesTab.units')}
            </th>
            <th scope="col" className="w-24 border-b py-1.5 pr-2">
              {t('resources:column.work')}
            </th>
            <th scope="col" className="w-32 border-b py-1.5 pr-2">
              {t('resources:column.cost')}
            </th>
            <th scope="col" className="w-9 border-b py-1.5" />
          </tr>
        </thead>
        <tbody>
          {assignments.map((a) => {
            const r = byUid.get(a.resourceUid);
            if (!r) return null;
            return (
              <tr key={a.uid} className="align-top">
                <td className="border-b py-1.5 pr-2 truncate">{r.name}</td>
                <td className="border-b py-1.5 pr-2 text-fg-muted">{t(`resources:type.${r.type}`)}</td>
                <td className="border-b py-1.5 pr-2">{r.type === 'cost' ? <span className="text-fg-muted">{'—'}</span> : <UnitsCell assignment={a} resource={r} disabled={disabled} />}</td>
                <td className="border-b py-1.5 pr-2 tabular-nums">{r.type === 'work' ? fmtWork(a.work, locale) || '—' : '—'}</td>
                <td className="border-b py-1.5 pr-2">
                  <CostCell assignment={a} resource={r} currency={currency} digits={digits} disabled={disabled} />
                </td>
                <td className="border-b py-1.5">
                  <Button
                    size="sm"
                    className="h-7 w-7 px-0 text-fg-muted hover:text-danger"
                    aria-label={t('resourcesTab.remove', { name: r.name })}
                    title={t('resourcesTab.remove', { name: r.name })}
                    disabled={disabled}
                    onClick={() => session.update(t('resources:edit.unassign'), unassignResource(task.uid, r.uid))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </td>
              </tr>
            );
          })}
          {assignments.length === 0 ? (
            <tr>
              <td colSpan={6} className="border-b py-3 text-center text-fg-muted">
                {t('resourcesTab.empty')}
              </td>
            </tr>
          ) : null}
          {!disabled ? (
            <tr className="align-top">
              <td colSpan={5} className="py-1.5 pr-2">
                {adding ? (
                  <div className="flex items-center gap-2">
                    <label htmlFor={`${id}-new`} className="sr-only">
                      {t('resourcesTab.newResourceName')}
                    </label>
                    <input
                      id={`${id}-new`}
                      className={cellInput}
                      placeholder={t('resourcesTab.newResourcePlaceholder')}
                      value={newName}
                      autoComplete="off"
                      // eslint-disable-next-line jsx-a11y/no-autofocus -- the row was just opened by the user's choice
                      autoFocus
                      onChange={(e) => setNewName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addAndAssign();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setAdding(false);
                          setNewName('');
                        }
                      }}
                    />
                    <Button size="sm" variant="outline" onClick={() => setAdding(false)}>
                      {t('common:action.cancel')}
                    </Button>
                  </div>
                ) : (
                  <select id={`${id}-pick`} className={cellInput} aria-label={t('resourcesTab.resourceSelect')} value="" onChange={(e) => onPick(e.target.value)}>
                    <option value="">{t('resourcesTab.chooseResource')}</option>
                    {available.map((r) => (
                      <option key={r.uid} value={String(r.uid)}>
                        {r.name}
                      </option>
                    ))}
                    <option value={NEW_RESOURCE}>{t('resourcesTab.addNewResource')}</option>
                  </select>
                )}
              </td>
              <td className="py-1.5">
                {adding ? (
                  <Button size="sm" className="h-7 w-7 px-0" aria-label={t('resourcesTab.add')} title={t('resourcesTab.add')} onClick={addAndAssign} disabled={!newName.trim()}>
                    <Plus className="h-4 w-4" />
                  </Button>
                ) : null}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
};
