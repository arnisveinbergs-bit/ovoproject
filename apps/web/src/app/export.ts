import { type DisplayRow, type ProjectDocument, type Task } from '@ovoproject/core';
import { fmtDate, localDateTimeToDate, type Locale } from '@ovoproject/shared';
import i18next from 'i18next';
import { cellTextContext, fieldKindOf, taskCellText, taskCellValue } from './cell-text';
import { fieldLabel } from './field-labels';
import { RESOURCE_COLUMNS } from '@/components/ResourceSheet';
import { buildCsv, buildXlsx, type XlsxCell, type XlsxSheet } from '@/lib/xlsx';

/** Table export (Excel / CSV) of task display rows and the resource sheet. */

export interface TaskTableExport {
  columns: string[];
  rows: DisplayRow[];
  baselineIndex: number;
}

const cellOf = (task: Task, key: string, ctx: ReturnType<typeof cellTextContext>): XlsxCell => {
  const v = taskCellValue(task, key, ctx);
  const kind = fieldKindOf(key);
  if (v === null || v === undefined) return { v: null };
  if (typeof v === 'object') return { v: taskCellText(task, key, ctx) };
  if (typeof v === 'boolean') return { v, kind: 'flag' };
  if (typeof v === 'number')
    return {
      v,
      kind: kind === 'percent' ? 'percent' : kind === 'currency' ? 'currency' : 'number',
    };
  if (kind === 'date' && /^\d{4}-\d{2}-\d{2}T/.test(v))
    return { v: localDateTimeToDate(v), kind: 'date' };
  return { v: taskCellText(task, key, ctx) };
};

export const taskSheet = (
  doc: ProjectDocument,
  locale: Locale,
  exp: TaskTableExport,
  name: string,
): XlsxSheet => {
  const ctx = cellTextContext(doc, locale, exp.baselineIndex);
  const columns = exp.columns.filter((c) => c !== 'indicators');
  const rows: XlsxSheet['rows'] = [];
  for (const row of exp.rows) {
    if (row.kind === 'group') {
      const cells: XlsxCell[] = columns.map((c) => ({
        v:
          c === 'name'
            ? row.label
            : c === 'start' && row.start
              ? localDateTimeToDate(row.start)
              : c === 'finish' && row.finish
                ? localDateTimeToDate(row.finish)
                : null,
        kind: c === 'start' || c === 'finish' ? 'date' : 'text',
      }));
      if (!columns.includes('name') && cells.length) cells[0] = { v: row.label };
      rows.push({ cells, bold: true, outline: row.depth });
    } else {
      const t = row.task;
      const cells = columns.map((c) => cellOf(t, c, ctx));
      rows.push({ cells, bold: t.summary, outline: Math.max(0, t.outlineLevel - 1 + row.depth) });
    }
  }
  return {
    name,
    columns: columns.map((c) => ({
      header: fieldLabel(doc, c),
      width: c === 'name' ? 40 : c === 'notes' ? 40 : 14,
    })),
    rows,
  };
};

export const resourceSheet = (doc: ProjectDocument, locale: Locale, name: string): XlsxSheet => {
  const ctx = { doc, locale };
  const cols = RESOURCE_COLUMNS.filter((c) => c.key !== 'indicators');
  const text = (v: unknown): string =>
    typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  return {
    name,
    columns: cols.map((c) => ({
      header: i18next.t(`resources:field.${c.key}`),
      width: c.key === 'name' ? 30 : 14,
    })),
    rows: doc.resources.map((r) => ({
      cells: cols.map((c) => ({ v: text(c.editValue ? c.editValue(r, ctx) : c.cell(r, ctx)) })),
    })),
  };
};

export const taskRowsText = (
  doc: ProjectDocument,
  locale: Locale,
  exp: TaskTableExport,
): { header: string[]; rows: string[][] } => {
  const ctx = cellTextContext(doc, locale, exp.baselineIndex);
  const columns = exp.columns.filter((c) => c !== 'indicators');
  const rows = exp.rows.map((row) =>
    row.kind === 'group'
      ? columns.map((c) =>
          c === 'name'
            ? row.label
            : c === 'start'
              ? fmtDate(row.start, locale)
              : c === 'finish'
                ? fmtDate(row.finish, locale)
                : '',
        )
      : columns.map((c) => taskCellText(row.task, c, ctx)),
  );
  return { header: columns.map((c) => fieldLabel(doc, c)), rows };
};

export const exportXlsx = (
  doc: ProjectDocument,
  locale: Locale,
  exp: TaskTableExport,
  withResources: boolean,
): Uint8Array => {
  const sheets = [taskSheet(doc, locale, exp, i18next.t('output:export.sheetTasks'))];
  if (withResources)
    sheets.push(resourceSheet(doc, locale, i18next.t('output:export.sheetResources')));
  const digits = doc.project.currencyDigits;
  const fmt = `#,##0${digits ? '.' + '0'.repeat(digits) : ''} "${doc.project.currencySymbol}"`;
  return buildXlsx(sheets, fmt);
};

export const exportCsv = (
  doc: ProjectDocument,
  locale: Locale,
  exp: TaskTableExport,
  separator: string,
): string => {
  const { header, rows } = taskRowsText(doc, locale, exp);
  return buildCsv(header, rows, separator);
};
