/**
 * Resource Usage: every resource (work, material, cost) expandable into its assignments
 * (labelled with the task name), with timephased work per bucket on the right. Cells of a
 * work resource whose work exceeds its capacity in the bucket are marked over-allocated.
 */
import type { ProjectDocument } from '@ovoproject/core';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ZoomLevel } from '../../gantt/types';
import { assignmentWork, buildUsageModel, resourceCapacity, resourceWork } from './model';
import { UsageGrid, type UsageRow } from './UsageGrid';

export interface ResourceUsageViewProps {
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
  selectedResourceUid: number | null;
  onSelectResource: (uid: number) => void;
  /** Called with the task uid when an assignment row is selected. */
  onSelectTask: (uid: number) => void;
  /** Double-click on an assignment row opens its task. */
  onOpenTask: (uid: number) => void;
  /** Double-click on a resource row, when provided. */
  onOpenResource?: (uid: number) => void;
  /** Document version; bump to recompute timephased values. */
  version: number;
  /** Only assignments of these tasks are listed (table filter); all when absent. */
  taskUids?: ReadonlySet<number>;
  /** Scroll the timescale to this instant when it changes. */
  scrollToMs?: number | null;
}

const resourceKey = (uid: number) => `r:${uid}`;
const assignmentKey = (uid: number) => `a:${uid}`;

/** Half a minute of tolerance against floating-point drift in the day sums. */
const OVER_TOLERANCE_MIN = 0.5;

export const ResourceUsageView = (p: ResourceUsageViewProps) => {
  const { t } = useTranslation();
  const { doc, version, originMs, endMs, selectedResourceUid, onSelectResource, onSelectTask, onOpenTask, onOpenResource } = p;
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set());
  const [pickedKey, setPickedKey] = useState<string | null>(null);

  const model = useMemo(() => buildUsageModel(doc, version, originMs, endMs), [doc, version, originMs, endMs]);

  const rows = useMemo<UsageRow[]>(() => {
    const out: UsageRow[] = [];
    for (const r of model.doc.resources) {
      const assignments = (model.index.assignmentsByResource.get(r.uid) ?? []).filter((a) => !p.taskUids || p.taskUids.has(a.taskUid));
      const expandable = assignments.length > 0;
      const expanded = expandable && !collapsed.has(r.uid);
      const work = r.work?.minutes ?? assignments.reduce((s, a) => s + (a.work?.minutes ?? 0), 0);
      out.push({ key: resourceKey(r.uid), kind: 'resource', label: r.name, depth: 0, uid: r.uid, work, cost: r.cost ?? 0, expandable, expanded });
      if (!expanded) continue;
      for (const a of assignments) {
        out.push({
          key: assignmentKey(a.uid),
          kind: 'assignment',
          label: model.index.taskByUid.get(a.taskUid)?.name ?? '',
          depth: 1,
          uid: r.uid,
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
  }, [model, collapsed, p.taskUids]);

  const assignmentOf = useCallback((row: UsageRow) => (row.assignmentUid !== undefined ? model.doc.assignments.find((x) => x.uid === row.assignmentUid) : undefined), [model]);

  const cellValue = useCallback(
    (row: UsageRow, from: number, to: number): number => {
      if (row.kind === 'assignment') {
        const a = assignmentOf(row);
        return a ? assignmentWork(model, a, from, to) : 0;
      }
      return resourceWork(model, row.uid, from, to);
    },
    [model, assignmentOf],
  );

  const cellOver = useCallback(
    (row: UsageRow, from: number, to: number): boolean => {
      if (row.kind !== 'resource') return false;
      const r = model.index.resourceByUid.get(row.uid);
      if (!r || r.type !== 'work') return false;
      return resourceWork(model, row.uid, from, to) > resourceCapacity(model, row.uid, from, to) + OVER_TOLERANCE_MIN;
    },
    [model],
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
      onSelectResource(row.uid);
      if (row.kind === 'assignment') {
        const a = assignmentOf(row);
        if (a) onSelectTask(a.taskUid);
      }
    },
    [onSelectResource, onSelectTask, assignmentOf],
  );

  const onOpen = useCallback(
    (row: UsageRow) => {
      if (row.kind === 'assignment') {
        const a = assignmentOf(row);
        if (a) onOpenTask(a.taskUid);
      } else onOpenResource?.(row.uid);
    },
    [assignmentOf, onOpenTask, onOpenResource],
  );

  const pickedRow = pickedKey ? rows.find((r) => r.key === pickedKey) : undefined;
  const selectedKey = selectedResourceUid === null ? null : pickedRow && pickedRow.uid === selectedResourceUid ? pickedRow.key : resourceKey(selectedResourceUid);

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
      cellOver={cellOver}
      selectedKey={selectedKey}
      onSelect={onSelect}
      onToggle={onToggle}
      onOpen={onOpen}
      showUnits
      showCost
      currencyCode={doc.project.currencyCode}
      currencyDigits={doc.project.currencyDigits}
      ariaLabel={t('usage:title.resourceUsage')}
      emptyLabel={t('usage:empty.resources')}
    />
  );
};

export default ResourceUsageView;
