import type { Locale } from '@ovoproject/shared';
import { fmtNumber, unitLabel } from '@ovoproject/shared';
import { durationValue, type ProjectDocument, type Relation, type Task } from '@ovoproject/core';

/**
 * MS Project style predecessor text: "12", "12SS+2 d", "7FS-1 w". Uses row IDs, as the
 * Predecessors column does. Returns a map task uid -> text.
 */
export const predecessorTexts = (doc: ProjectDocument, locale: Locale, typeLabels?: Record<string, string>): Map<number, string> => {
  const idByUid = new Map<number, number>();
  for (const t of doc.tasks) idByUid.set(t.uid, t.id);
  const byTask = new Map<number, Relation[]>();
  for (const r of doc.relations) {
    const list = byTask.get(r.successorUid);
    if (list) list.push(r);
    else byTask.set(r.successorUid, [r]);
  }
  const out = new Map<number, string>();
  for (const [uid, rels] of byTask) {
    out.set(
      uid,
      rels
        .map((r) => {
          const id = idByUid.get(r.predecessorUid) ?? r.predecessorUid;
          const lag = r.lag.minutes;
          const type = r.type === 'FS' && lag === 0 ? '' : (typeLabels?.[r.type] ?? r.type);
          const lagText =
            lag === 0
              ? ''
              : `${lag > 0 ? '+' : '-'}${fmtNumber(Math.abs(durationValue(r.lag, doc.project)), locale, { maximumFractionDigits: 2 })} ${unitLabel(r.lag.unit, locale)}`;
          return `${id}${type}${lagText}`;
        })
        .join(';'),
    );
  }
  return out;
};

/** Resource names per task, in assignment order ("Anna[50%], Steel[10 kg], Bob"). */
export const resourceTexts = (doc: ProjectDocument, fmt: (v: number) => string = String): Map<number, string> => {
  const byUid = new Map(doc.resources.map((r) => [r.uid, r]));
  const out = new Map<number, string[]>();
  for (const a of doc.assignments) {
    const r = byUid.get(a.resourceUid);
    if (!r) continue;
    let label: string;
    if (r.type === 'material') label = `${r.name}[${fmt(a.units)}${r.materialLabel ? ' ' + r.materialLabel : ''}]`;
    else if (r.type === 'cost') label = r.name;
    else label = a.units === 100 ? r.name : `${r.name}[${fmt(a.units)}%]`;
    const list = out.get(a.taskUid);
    if (list) list.push(label);
    else out.set(a.taskUid, [label]);
  }
  return new Map([...out].map(([k, v]) => [k, v.join(', ')]));
};

export const taskRowKey = (t: Task) => t.uid;
