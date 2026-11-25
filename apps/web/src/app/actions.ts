import {
  appendTaskAfter,
  formatPredecessors,
  indent,
  insertTask,
  linkTasksInOrder,
  outdent,
  parseDuration,
  removeTasks,
  nameTask,
  setDuration,
  setFinish,
  setMilestone,
  setPercentComplete,
  setPredecessorsFromText,
  setResourceNamesFromText,
  setStart,
  unlinkTasks,
  moveUp,
  moveDown,
  type ProjectDocument,
  type RelationType,
} from '@ovoproject/core';
import { dateToLocalDateTime, fmtNumber, unitAliases, unitLabel } from '@ovoproject/shared';
import { toast } from 'sonner';
import { currentLocale, i18next } from '@/lib/i18n';
import { getUi, selectOnly, session, setUi } from './store';

const t = (key: string, opts?: Record<string, unknown>) => i18next.t(key, opts);

/** Selected rows in document order (falls back to the focused row). */
export const selectedUids = (doc: ProjectDocument = session.doc): number[] => {
  const ui = getUi();
  const set = new Set(ui.selectedUids.length ? ui.selectedUids : ui.selectedUid === null ? [] : [ui.selectedUid]);
  return doc.tasks.filter((x) => set.has(x.uid) && x.outlineLevel > 0).map((x) => x.uid);
};

const relationTypeLabels = (): Record<RelationType, string> => ({
  FS: t('tasks:relation.FS'),
  SS: t('tasks:relation.SS'),
  FF: t('tasks:relation.FF'),
  SF: t('tasks:relation.SF'),
});

/** Predecessor text of a task in the current language. */
export const predecessorText = (doc: ProjectDocument, uid: number): string => {
  const locale = currentLocale();
  const labels = relationTypeLabels();
  return formatPredecessors(doc, uid, { number: (v) => fmtNumber(v, locale, { maximumFractionDigits: 2 }), unit: (u) => unitLabel(u, locale), typeLabel: (type) => labels[type] });
};

/** Always "valid": an unchanged name is simply not recorded in the history. */
export const commitName = (uid: number, value: string): boolean => {
  session.update(t('edit.rename'), nameTask(uid, value));
  return true;
};

export const commitDuration = (uid: number, text: string): boolean => {
  const trimmed = text.trim();
  const estimated = trimmed.endsWith('?');
  const parsed = parseDuration(estimated ? trimmed.slice(0, -1) : trimmed, session.doc.project.defaultDurationUnit, session.doc.project, unitAliases(currentLocale()));
  if (!parsed || parsed.minutes < 0) return false;
  session.update(t('edit.duration'), setDuration(uid, parsed, estimated));
  return true;
};

/** `value` from a date / datetime-local input ("2026-01-05" or "2026-01-05T08:00"). */
const toLocalDateTime = (value: string, defaultTime: string): string | null => {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T${defaultTime}:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return `${value}:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : dateToLocalDateTime(d);
};

export const commitStart = (uid: number, value: string): boolean => {
  const v = toLocalDateTime(value, session.doc.project.defaultStartTime);
  if (!v) return false;
  session.update(t('edit.start'), setStart(uid, v));
  return true;
};

export const commitFinish = (uid: number, value: string): boolean => {
  const v = toLocalDateTime(value, session.doc.project.defaultFinishTime);
  if (!v) return false;
  session.update(t('edit.finish'), setFinish(uid, v));
  return true;
};

export const commitPercent = (uid: number, text: string): boolean => {
  const n = Number(text.replace('%', '').replace(',', '.').trim());
  if (!Number.isFinite(n)) return false;
  session.update(t('edit.percent'), setPercentComplete(uid, n));
  return true;
};

export const commitPredecessors = (uid: number, text: string): boolean => {
  const labels = relationTypeLabels();
  let errors: string[] = [];
  session.update(t('edit.predecessors'), (d) => {
    errors = setPredecessorsFromText(uid, text, { typeLabels: labels, unitAliases: unitAliases(currentLocale()) })(d);
  });
  if (errors.length) toast.error(t('msg.invalidPredecessors', { tokens: errors.join(', ') }));
  return errors.length === 0;
};

/** "Resource names" column: "Anna[50%]; Steel[10]"; unknown names become new work resources. */
export const commitResourceNames = (uid: number, text: string): boolean => {
  const before = new Set(session.doc.resources.map((r) => r.uid));
  let errors: string[] = [];
  session.update(t('resources:edit.resourceNames'), (d) => {
    errors = setResourceNamesFromText(uid, text)(d);
  });
  const created = session.doc.resources.filter((r) => !before.has(r.uid)).map((r) => r.name);
  if (created.length) toast.message(t('resources:msg.createdResources', { count: created.length, names: created.join(', ') }));
  if (errors.length) toast.error(t('resources:msg.invalidResources', { tokens: errors.join(', ') }));
  return errors.length === 0;
};

export const insertTaskAbove = () => {
  const ui = getUi();
  let uid = 0;
  session.update(t('edit.insert'), (d) => {
    uid = insertTask(ui.selectedUid, {})(d);
  });
  selectOnly(uid);
  setUi({ editRequest: { uid, column: 'name' } });
};

export const insertTaskBelow = () => {
  const ui = getUi();
  let uid = 0;
  session.update(t('edit.insert'), (d) => {
    uid = ui.selectedUid === null ? insertTask(null, {})(d) : appendTaskAfter(ui.selectedUid, {})(d);
  });
  selectOnly(uid);
  setUi({ editRequest: { uid, column: 'name' } });
};

export const deleteSelected = () => {
  const uids = selectedUids();
  if (!uids.length) return;
  const doc = session.doc;
  const index = doc.tasks.findIndex((x) => x.uid === uids[0]);
  session.update(t('edit.delete'), removeTasks(uids));
  const next = session.doc.tasks[Math.min(index, session.doc.tasks.length - 1)];
  selectOnly(next && next.outlineLevel > 0 ? next.uid : null);
};

export const indentSelected = () => {
  const uids = selectedUids();
  if (uids.length) session.update(t('edit.indent'), indent(uids));
};

export const outdentSelected = () => {
  const uids = selectedUids();
  if (uids.length) session.update(t('edit.outdent'), outdent(uids));
};

export const linkSelected = () => {
  const uids = selectedUids();
  if (uids.length >= 2) session.update(t('edit.link'), linkTasksInOrder(uids));
};

export const unlinkSelected = () => {
  const uids = selectedUids();
  if (uids.length >= 1) session.update(t('edit.unlink'), unlinkTasks(uids.length === 1 ? [uids[0]!, ...session.doc.relations.filter((r) => r.successorUid === uids[0] || r.predecessorUid === uids[0]).flatMap((r) => [r.predecessorUid, r.successorUid])] : uids));
};

export const toggleMilestoneSelected = () => {
  const ui = getUi();
  if (ui.selectedUid === null) return;
  const task = session.doc.tasks.find((x) => x.uid === ui.selectedUid);
  if (!task || task.summary) return;
  session.update(t('edit.milestone'), setMilestone(task.uid, !task.milestone));
};

export const moveSelected = (direction: -1 | 1) => {
  const ui = getUi();
  if (ui.selectedUid === null) return;
  session.update(direction < 0 ? t('edit.moveUp') : t('edit.moveDown'), direction < 0 ? moveUp(ui.selectedUid) : moveDown(ui.selectedUid));
};
