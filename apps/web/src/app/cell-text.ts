import {
  fieldDef,
  taskFieldValue,
  type FieldKind,
  type FieldValue,
  type ProjectDocument,
  type Task,
} from '@ovoproject/core';
import {
  fmtCurrency,
  fmtDate,
  fmtDuration,
  fmtNumber,
  fmtWork,
  type Locale,
} from '@ovoproject/shared';
import i18next from 'i18next';
import { predecessorTexts, resourceTexts } from './predecessors';

/** Plain values and texts of table cells, shared by export, clipboard copy, search and print. */

export interface CellTextContext {
  doc: ProjectDocument;
  locale: Locale;
  baselineIndex: number;
  preds: Map<number, string>;
  res: Map<number, string>;
}

export const cellTextContext = (
  doc: ProjectDocument,
  locale: Locale,
  baselineIndex: number,
): CellTextContext => ({
  doc,
  locale,
  baselineIndex,
  preds: predecessorTexts(doc, locale),
  res: resourceTexts(doc, (v) => fmtNumber(v, locale, { maximumFractionDigits: 2 })),
});

export const fieldKindOf = (key: string): FieldKind => fieldDef(key)?.kind ?? 'text';

/** Typed value as shown in the table (enum fields already translated). */
export const taskCellValue = (task: Task, key: string, ctx: CellTextContext): FieldValue => {
  if (key === 'indicators') return null;
  if (key === 'predecessors') return ctx.preds.get(task.uid) ?? '';
  if (key === 'resources') return ctx.res.get(task.uid) ?? '';
  const v = taskFieldValue(ctx.doc, task, key, ctx.baselineIndex);
  const ns = fieldDef(key)?.enumNs;
  if (typeof v === 'string' && ns) return i18next.t(`tasks:${ns}.${v}`, { defaultValue: v });
  return v;
};

/** Cell text in the current language, as the table displays it. */
export const taskCellText = (task: Task, key: string, ctx: CellTextContext): string => {
  const v = taskCellValue(task, key, ctx);
  if (v === null || v === undefined) return '';
  const kind = fieldKindOf(key);
  if (typeof v === 'object')
    return key === 'work' || key === 'baselineWork' || key === 'workVariance'
      ? fmtWork(v, ctx.locale)
      : fmtDuration(v, ctx.locale, ctx.doc.project);
  if (typeof v === 'boolean')
    return v ? i18next.t('tableui:field.yes') : i18next.t('tableui:field.no');
  if (typeof v === 'number') {
    if (kind === 'percent') return `${fmtNumber(v, ctx.locale, { maximumFractionDigits: 0 })}%`;
    if (kind === 'currency')
      return fmtCurrency(
        v,
        ctx.locale,
        ctx.doc.project.currencyCode,
        ctx.doc.project.currencyDigits,
      );
    return fmtNumber(v, ctx.locale, { maximumFractionDigits: 2 });
  }
  if (kind === 'date' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return fmtDate(v, ctx.locale);
  return v;
};
