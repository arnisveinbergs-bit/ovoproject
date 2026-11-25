import { DEFAULT_BAR_STYLES, taskFieldValue, type BarKind, type BarStyle, type ProjectDocument, type Task, type TaskBarOverride } from '@ovoproject/core';
import { fmtCurrency, fmtDate, fmtDuration, fmtPercent, fmtWork, type Locale } from '@ovoproject/shared';

/** Bar kind of a task, as the renderer classifies it. */
export const barKindOf = (t: Task, showCritical: boolean): BarKind =>
  !t.active ? 'inactive' : t.summary ? 'summary' : t.milestone || !t.finish || t.finish <= (t.start ?? '') ? 'milestone' : t.mode === 'manual' ? 'manual' : showCritical && t.critical ? 'critical' : 'task';

export const effectiveBarStyle = (kind: BarKind, styles: Partial<Record<BarKind, BarStyle>>, override?: TaskBarOverride): BarStyle => {
  const base = styles[kind] ?? DEFAULT_BAR_STYLES[kind];
  if (!override) return base;
  return { ...base, ...Object.fromEntries(Object.entries(override).filter(([, v]) => v !== undefined)) } as BarStyle;
};

/** Text of a bar text field ("resources", "name", "percentComplete", …) for a task. */
export const barText = (doc: ProjectDocument, t: Task, field: string, locale: Locale, resources: Map<number, string>): string | undefined => {
  switch (field) {
    case 'none':
    case '':
      return undefined;
    case 'resources':
      return resources.get(t.uid) || undefined;
    case 'name':
      return t.name || undefined;
    case 'percentComplete':
      return fmtPercent(t.percentComplete, locale);
    case 'start':
      return fmtDate(t.start, locale) || undefined;
    case 'finish':
      return fmtDate(t.finish, locale) || undefined;
    case 'duration':
      return fmtDuration(t.duration, locale, doc.project, t.estimated) || undefined;
    case 'id':
      return String(t.id);
    case 'wbs':
      return t.wbs ?? undefined;
    case 'work':
      return t.work && t.work.minutes ? fmtWork(t.work, locale) : undefined;
    case 'cost':
      return t.cost ? fmtCurrency(t.cost, locale, doc.project.currencyCode, doc.project.currencyDigits) : undefined;
    default: {
      const v = taskFieldValue(doc, t, field);
      return v === null || v === undefined ? undefined : typeof v === 'object' ? fmtDuration(v, locale, doc.project) : String(v);
    }
  }
};

export const barTextsFor = (doc: ProjectDocument, t: Task, style: BarStyle, locale: Locale, resources: Map<number, string>) => ({
  left: barText(doc, t, style.textLeft, locale, resources),
  right: barText(doc, t, style.textRight, locale, resources),
  inside: barText(doc, t, style.textInside, locale, resources),
  top: barText(doc, t, style.textTop, locale, resources),
  bottom: barText(doc, t, style.textBottom, locale, resources),
});
