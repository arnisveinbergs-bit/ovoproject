/**
 * Task Usage: every visible task in outline order, each expandable into its assignments,
 * with timephased work per bucket on the right. Self-contained: document and view state come
 * in as props, selection and open requests go out as callbacks.
 */
import { visibleTasks, type DisplayRow, type ProjectDocument } from '@ovoproject/core';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ZoomLevel } from '../../gantt/types';
import { assignmentWork, buildUsageModel, taskWork } from './model';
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

const taskKey = (uid: number) => `t:${uid}`;
const assignmentKey = (uid: number) => `a:${uid}`;

export const TaskUsageView = (p: TaskUsageViewProps) => {
  const { t } = useTranslation();
  const { doc, version, originMs, endMs, selectedUid, onSelectTask, onOpenTask } = p;
  // Tasks whose assignment rows are hidden; everything else is expanded by default.
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set());
  // Assignment row picked by the user; shown as selected while its task stays selected.
  const [pickedKey, setPickedKey] = useState<string | null>(null);

  const model = useMemo(() => buildUsageModel(doc, version, originMs, endMs), [doc, version, originMs, endMs]);

  const groupMembers = useMemo(() => {
    const map = new Map<string, number[]>();
    if (!p.displayRows) return map;
    let current: string | null = null;
    for (const r of p.displayRows) {
      if (r.kind === 'group') {
        current = r.key;
        map.set(r.key, []);
      } else if (current) map.get(current)!.push(r.task.uid);
    }
    return map;
  }, [p.displayRows]);
  const rows = useMemo<UsageRow[]>(() => {
    const out: UsageRow[] = [];
    const source: { task: (typeof model.doc.tasks)[number]; depth: number; group?: Extract<DisplayRow, { kind: 'group' }> }[] = p.displayRows
      ? p.displayRows.map((r) => (r.kind === 'group' ? { task: model.doc.tasks[0]!, depth: 0, group: r } : { task: r.task, depth: r.depth }))
      : visibleTasks(model.doc.tasks).map((task) => ({ task, depth: Math.max(0, task.outlineLevel - 1) }));
    for (const entry of source) {
      if (entry.group) {
        const g = entry.group;
        out.push({ key: g.key, kind: 'group', label: g.label, depth: 0, uid: -1, work: g.workMinutes, cost: g.cost, expandable: false, expanded: true });
        continue;
      }
      const task = entry.task;
      if (task.blank) continue;
      const assignments = task.summary ? [] : (model.index.assignmentsByTask.get(task.uid) ?? []);
      const expandable = assignments.length > 0;
      const expanded = expandable && !collapsed.has(task.uid);
      const depth = entry.depth + (p.displayRows ? 0 : 0);
      out.push({ key: taskKey(task.uid), kind: 'task', label: task.name, depth, uid: task.uid, work: task.work?.minutes ?? 0, cost: task.cost ?? 0, expandable, expanded });
      if (!expanded) continue;
      for (const a of assignments) {
        out.push({
          key: assignmentKey(a.uid),
          kind: 'assignment',
          label: model.index.resourceByUid.get(a.resourceUid)?.name ?? '',
          depth: depth + 1,
          uid: task.uid,
          assignmentUid: a.uid,
          work: a.work?.minutes ?? 0,
          cost: a.cost ?? 0,
          units: a.units,
          expandable: false,
          expanded: false,
        });
      }
    }
    return out;
  }, [model, collapsed, p.displayRows]);

  const cellValue = useCallback(
    (row: UsageRow, from: number, to: number): number => {
      if (row.kind === 'assignment') {
        const a = row.assignmentUid !== undefined ? model.doc.assignments.find((x) => x.uid === row.assignmentUid) : undefined;
        return a ? assignmentWork(model, a, from, to) : 0;
      }
      if (row.kind === 'group') {
        let sum = 0;
        for (const uid of groupMembers.get(row.key) ?? []) sum += taskWork(model, uid, from, to);
        return sum;
      }
      return taskWork(model, row.uid, from, to);
    },
    [model, groupMembers],
  );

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
