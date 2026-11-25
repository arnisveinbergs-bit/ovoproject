import { parseDuration } from '../duration/parse.js';
import type { TimeSettings } from '../duration/convert.js';
import { durationValue } from '../duration/convert.js';
import type { ProjectDocument } from '../model/document.js';
import type { Duration, DurationUnit } from '../model/primitives.js';
import type { Relation, RelationType } from '../model/relation.js';

const TYPES: RelationType[] = ['FS', 'SS', 'FF', 'SF'];

export interface LinkParseOptions {
  /** Localized type labels (e.g. ru "ОН" -> FS) in addition to the English ones. */
  typeLabels?: Partial<Record<RelationType, string>>;
  unitAliases?: Record<string, DurationUnit>;
  settings?: TimeSettings;
  defaultLagUnit?: DurationUnit;
}

export interface ParsedLinks {
  relations: Omit<Relation, 'successorUid'>[];
  errors: string[];
}

/**
 * Parse MS Project predecessor text: "12", "12FS+2d", "7SS-1 w", "5FF+50%", separated by
 * ";" or ",". Ids are row IDs; they are mapped to uids by the caller through `idToUid`.
 */
export const parsePredecessors = (text: string, idToUid: (id: number) => number | undefined, o: LinkParseOptions = {}): ParsedLinks => {
  const out: ParsedLinks = { relations: [], errors: [] };
  const labelToType = new Map<string, RelationType>();
  for (const t of TYPES) labelToType.set(t, t);
  for (const [t, label] of Object.entries(o.typeLabels ?? {})) if (label) labelToType.set(label.toUpperCase(), t as RelationType);
  for (const raw of text.split(/[;,]/)) {
    const token = raw.trim();
    if (!token) continue;
    const m = /^(\d+)\s*(\p{L}{2})?\s*([+-].+)?$/u.exec(token);
    if (!m) {
      out.errors.push(token);
      continue;
    }
    const id = Number(m[1]);
    const uid = idToUid(id);
    if (uid === undefined) {
      out.errors.push(token);
      continue;
    }
    const type = m[2] ? labelToType.get(m[2].toUpperCase()) : 'FS';
    if (!type) {
      out.errors.push(token);
      continue;
    }
    let lag: Duration = { minutes: 0, unit: o.defaultLagUnit ?? 'd' };
    if (m[3]) {
      const sign = m[3].startsWith('-') ? -1 : 1;
      const body = m[3].slice(1).trim();
      const parsed = parseDuration(body, o.defaultLagUnit ?? 'd', o.settings, o.unitAliases);
      if (!parsed) {
        out.errors.push(token);
        continue;
      }
      lag = { minutes: sign * parsed.minutes, unit: parsed.unit };
    }
    out.relations.push({ predecessorUid: uid, type, lag });
  }
  return out;
};

/** Format predecessors of a task as MS Project does: "12;7SS+2 d;5FF-1 w". */
export const formatPredecessors = (
  doc: ProjectDocument,
  successorUid: number,
  fmt: { number: (v: number) => string; unit: (u: DurationUnit) => string; typeLabel?: (t: RelationType) => string },
  settings: TimeSettings = doc.project,
): string => {
  const idByUid = new Map<number, number>();
  for (const t of doc.tasks) idByUid.set(t.uid, t.id);
  return doc.relations
    .filter((r) => r.successorUid === successorUid)
    .map((r) => {
      const id = idByUid.get(r.predecessorUid) ?? r.predecessorUid;
      const lag = r.lag.minutes;
      const typeText = r.type === 'FS' && lag === 0 ? '' : (fmt.typeLabel?.(r.type) ?? r.type);
      const lagText = lag === 0 ? '' : `${lag > 0 ? '+' : '-'}${fmt.number(Math.abs(durationValue(r.lag, settings)))} ${fmt.unit(r.lag.unit)}`;
      return `${id}${typeText}${lagText}`;
    })
    .join(';');
};

/** True when adding predecessor -> successor would create a cycle (successor already leads to predecessor). */
export const wouldCreateCycle = (doc: ProjectDocument, predecessorUid: number, successorUid: number): boolean => {
  if (predecessorUid === successorUid) return true;
  const next = new Map<number, number[]>();
  for (const r of doc.relations) (next.get(r.predecessorUid) ?? next.set(r.predecessorUid, []).get(r.predecessorUid)!).push(r.successorUid);
  // Summary/descendant relationships also count: linking a task to its own ancestor is invalid.
  const parentOf = new Map<number, number | null>();
  for (const t of doc.tasks) parentOf.set(t.uid, t.parentUid);
  const isAncestor = (a: number, b: number) => {
    for (let p = parentOf.get(b) ?? null; p !== null; p = parentOf.get(p) ?? null) if (p === a) return true;
    return false;
  };
  if (isAncestor(predecessorUid, successorUid) || isAncestor(successorUid, predecessorUid)) return true;
  const seen = new Set<number>([successorUid]);
  const stack = [successorUid];
  while (stack.length) {
    const u = stack.pop()!;
    if (u === predecessorUid) return true;
    for (const v of next.get(u) ?? []) if (!seen.has(v)) {
      seen.add(v);
      stack.push(v);
    }
  }
  return false;
};
