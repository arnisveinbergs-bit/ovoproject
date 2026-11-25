import type { DisplayRow } from '@ovoproject/core';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cellTextContext, taskCellText } from '@/app/cell-text';
import { fieldLabel } from '@/app/field-labels';
import { selectOnly } from '@/app/store';
import { session, setUi, useUi } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import { Button } from '@/ui/button';

/** Find bar (Cmd/Ctrl+F): searches the visible rows' cell texts, Enter / Shift+Enter walks the matches. */
export const FindBar = ({ rows, columns }: { rows: DisplayRow[]; columns: string[] }) => {
  const { t } = useTranslation('output');
  const ui = useUi();
  const [query, setQuery] = useState('');
  const [column, setColumn] = useState('');
  const [current, setCurrent] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const doc = session.doc;
  const locale = currentLocale();

  useEffect(() => {
    if (ui.findOpen) inputRef.current?.focus();
  }, [ui.findOpen]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [] as number[];
    const ctx = cellTextContext(doc, locale, ui.baselineIndex);
    const cols = (column ? [column] : columns).filter((c) => c !== 'indicators');
    const out: number[] = [];
    for (const row of rows) {
      if (row.kind !== 'task' || row.task.blank) continue;
      if (cols.some((c) => taskCellText(row.task, c, ctx).toLowerCase().includes(q)))
        out.push(row.task.uid);
    }
    return out;
  }, [query, column, columns, rows, doc, locale, ui.baselineIndex]);

  // Keyed by content: `matches` is a fresh array on every render, which would loop the effect.
  const matchKey = matches.join(',');
  useEffect(() => {
    setCurrent(0);
    const first = Number(matchKey.split(',')[0]);
    if (matchKey && Number.isFinite(first)) {
      selectOnly(first);
      setUi({ scrollToSelected: Date.now() });
    }
  }, [matchKey]);

  const go = (delta: number) => {
    if (!matches.length) return;
    const next = (current + delta + matches.length) % matches.length;
    setCurrent(next);
    selectOnly(matches[next]!);
    setUi({ scrollToSelected: Date.now() });
  };

  if (!ui.findOpen) return null;
  return (
    <div className="flex h-9 items-center gap-2 border-b bg-surface-2 px-2 text-sm">
      <input
        ref={inputRef}
        className="h-7 w-64 rounded-md border border-border bg-surface px-2"
        placeholder={t('find.placeholder')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            go(e.shiftKey ? -1 : 1);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setUi({ findOpen: false });
          }
        }}
      />
      <select
        className="h-7 rounded-md border border-border bg-surface px-1 text-xs"
        value={column}
        onChange={(e) => setColumn(e.target.value)}
        aria-label={t('find.column')}
      >
        <option value="">{t('find.allColumns')}</option>
        {columns
          .filter((c) => c !== 'indicators')
          .map((c) => (
            <option key={c} value={c}>
              {fieldLabel(doc, c)}
            </option>
          ))}
      </select>
      <span className="min-w-20 text-xs text-fg-muted">
        {query.trim()
          ? matches.length
            ? t('find.count', { current: current + 1, total: matches.length })
            : t('find.none')
          : ''}
      </span>
      <Button
        size="icon"
        onClick={() => go(-1)}
        disabled={!matches.length}
        aria-label={t('find.previous')}
        title={t('find.previous')}
      >
        <ChevronUp className="h-4 w-4" />
      </Button>
      <Button
        size="icon"
        onClick={() => go(1)}
        disabled={!matches.length}
        aria-label={t('find.next')}
        title={t('find.next')}
      >
        <ChevronDown className="h-4 w-4" />
      </Button>
      <Button
        size="icon"
        className="ml-auto"
        onClick={() => setUi({ findOpen: false })}
        aria-label={t('find.close')}
        title={t('find.close')}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
};
