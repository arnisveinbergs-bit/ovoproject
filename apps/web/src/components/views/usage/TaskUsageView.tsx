/**
 * Task Usage: every visible task in outline order, each expandable into its assignments,
 * with timephased work per bucket on the right. Self-contained: document and view state come
 * in as props, selection and open requests go out as callbacks.
 */
import type { DisplayRow, ProjectDocument } from '@ovoproject/core';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ZoomLevel } from '../../gantt/types';
import { buildUsageModel } from './model';
import { buildTaskUsageRows, groupMembersOf, taskKey, taskUsageCellValue } from './rows';
import { UsageGrid, type UsageRow } from './UsageGrid';

export interface TaskUsageViewProps {
  doc: ProjectDocument;
  zoom: ZoomLevel;
  originMs: number;
  endMs: number;
  scrollTop: number;
  onScrollTop: (top: number) => void;
  tableWidth: number;
  onTableWidth: (width: number) => void;
  localeTag: string;
  weekStartsOn: 0 | 1;
  selectedUid: number | null;
  onSelectTask: (uid: number) => void;
  onOpenTask: (uid: number) => void;
  /** Document version; bump to recompute timephased values. */
  version: number;
  /** Filtered / grouped rows from the table settings; when absent every task is shown. */
  displayRows?: DisplayRow[];
  /** Scroll the timescale to this instant when it changes. */
  scrollToMs?: number | null;
}

export const TaskUsageView = (p: TaskUsageViewProps) => {
  const { t } = useTranslation();
  const { doc, version, originMs, endMs, selectedUid, onSelectTask, onOpenTask } = p;
  // Tasks whose assignment rows are hidden; everything else is expanded by default.
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set());
  // Assignment row picked by the user; shown as selected while its task stays selected.
  const [pickedKey, setPickedKey] = useState<string | null>(null);

  const model = useMemo(() => buildUsageModel(doc, version, originMs, endMs), [doc, version, originMs, endMs]);

  const groupMembers = useMemo(() => groupMembersOf(p.displayRows), [p.displayRows]);
  const rows = useMemo<UsageRow[]>(() => buildTaskUsageRows(model, p.displayRows, collapsed), [model, collapsed, p.displayRows]);

  const cellValue = useCallback((row: UsageRow, from: number, to: number): number => taskUsageCellValue(model, groupMembers, row, from, to), [model, groupMembers]);

  const onToggle = useCallback((key: string) => {
    const uid = Number(key.slice(2));
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  }, []);

  const onSelect = useCallback(
    (row: UsageRow) => {
      setPickedKey(row.kind === 'assignment' ? row.key : null);
      onSelectTask(row.uid);
    },
    [onSelectTask],
  );

  const pickedRow = pickedKey ? rows.find((r) => r.key === pickedKey) : undefined;
  const selectedKey = selectedUid === null ? null : pickedRow && pickedRow.uid === selectedUid ? pickedRow.key : taskKey(selectedUid);

  return (
    <UsageGrid
      rows={rows}
      scrollToMs={p.scrollToMs}
      zoom={p.zoom}
      originMs={originMs}
      endMs={endMs}
      scrollTop={p.scrollTop}
      onScrollTop={p.onScrollTop}
      tableWidth={p.tableWidth}
      onTableWidth={p.onTableWidth}
      localeTag={p.localeTag}
      weekStartsOn={p.weekStartsOn}
      version={version}
      cellValue={cellValue}
      selectedKey={selectedKey}
      onSelect={onSelect}
      onToggle={onToggle}
      onOpen={(row) => onOpenTask(row.uid)}
      showUnits
      showCost
      currencyCode={doc.project.currencyCode}
      currencyDigits={doc.project.currencyDigits}
      ariaLabel={t('usage:title.taskUsage')}
      emptyLabel={t('usage:empty.tasks')}
    />
  );
};

export default TaskUsageView;
