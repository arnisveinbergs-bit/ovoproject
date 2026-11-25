import type { Calendar, CalendarDay, CalendarException } from '../model/calendar.js';
import type { ProjectDocument } from '../model/document.js';
import type { ProjectProperties } from '../model/project.js';
import { reschedule } from './task-edits.js';

/** Calendar and project-property edits ("Change working time", "Project information"). */

const nextCalendarUid = (doc: ProjectDocument) => doc.calendars.reduce((m, c) => Math.max(m, c.uid), 0) + 1;

const cal = (doc: ProjectDocument, uid: number): Calendar => {
  const c = doc.calendars.find((x) => x.uid === uid);
  if (!c) throw new Error(`calendar ${uid} not found`);
  return c;
};

export const STANDARD_HOURS = [
  { from: '08:00', to: '12:00' },
  { from: '13:00', to: '17:00' },
];

/** New base calendar (`baseUid` null) or derived calendar; `copyFromUid` copies days and exceptions. */
export const addCalendar = (name: string, baseUid: number | null, copyFromUid: number | null = null) => (doc: ProjectDocument): number => {
  const uid = nextCalendarUid(doc);
  const source = copyFromUid !== null ? doc.calendars.find((c) => c.uid === copyFromUid) : undefined;
  let days: CalendarDay[];
  if (source) days = structuredClone(source.days);
  else if (baseUid !== null) days = Array.from({ length: 7 }, () => ({ type: 'default', hours: [] }));
  else {
    days = [];
    for (let i = 0; i < 5; i++) days.push({ type: 'working', hours: [...STANDARD_HOURS] });
    days.push({ type: 'nonWorking', hours: [] }, { type: 'nonWorking', hours: [] });
  }
  doc.calendars.push({
    uid,
    guid: null,
    name,
    baseUid,
    resourceUid: null,
    days,
    exceptions: source ? structuredClone(source.exceptions) : [],
    workWeeks: source ? structuredClone(source.workWeeks) : [],
  });
  return uid;
};

export const renameCalendar = (uid: number, name: string) => (doc: ProjectDocument) => {
  cal(doc, uid).name = name;
};

/** Delete an unused calendar; refuses the project calendar and calendars in use. */
export const deleteCalendar = (uid: number) => (doc: ProjectDocument): boolean => {
  const used =
    doc.project.defaultCalendarUid === uid ||
    doc.tasks.some((t) => t.calendarUid === uid) ||
    doc.resources.some((r) => r.calendarUid === uid) ||
    doc.calendars.some((c) => c.baseUid === uid);
  if (used) return false;
  doc.calendars = doc.calendars.filter((c) => c.uid !== uid);
  return true;
};

/** Set one weekday (0 = Monday … 6 = Sunday). */
export const setCalendarDay = (uid: number, weekday: number, day: CalendarDay) => (doc: ProjectDocument) => {
  const c = cal(doc, uid);
  c.days[weekday] = day;
  reschedule(doc);
};

/** Set the default week in one go (7 days, Monday first). */
export const setCalendarWeek = (uid: number, days: CalendarDay[]) => (doc: ProjectDocument) => {
  cal(doc, uid).days = days;
  reschedule(doc);
};

export const upsertCalendarException = (uid: number, index: number | null, exception: CalendarException) => (doc: ProjectDocument): number => {
  const c = cal(doc, uid);
  if (index === null || index < 0 || index >= c.exceptions.length) {
    c.exceptions.push(exception);
    reschedule(doc);
    return c.exceptions.length - 1;
  }
  c.exceptions[index] = exception;
  reschedule(doc);
  return index;
};

export const removeCalendarException = (uid: number, index: number) => (doc: ProjectDocument) => {
  const c = cal(doc, uid);
  c.exceptions.splice(index, 1);
  reschedule(doc);
};

export const setProjectCalendar = (uid: number) => (doc: ProjectDocument) => {
  cal(doc, uid);
  doc.project.defaultCalendarUid = uid;
  reschedule(doc);
};

export const setResourceCalendar = (resourceUid: number, calendarUid: number | null) => (doc: ProjectDocument) => {
  const r = doc.resources.find((x) => x.uid === resourceUid);
  if (!r) return;
  r.calendarUid = calendarUid;
  reschedule(doc);
};

/**
 * The calendar a resource's personal exceptions live in: its own derived calendar, created
 * on demand from the project calendar (so editing a person's holidays never changes "Standard").
 */
export const ensureResourceCalendar = (resourceUid: number) => (doc: ProjectDocument): number => {
  const r = doc.resources.find((x) => x.uid === resourceUid);
  if (!r) throw new Error(`resource ${resourceUid} not found`);
  if (r.calendarUid !== null) {
    const own = doc.calendars.find((c) => c.uid === r.calendarUid);
    if (own && own.resourceUid === resourceUid) return own.uid;
  }
  const baseUid = r.calendarUid ?? doc.project.defaultCalendarUid ?? doc.calendars.find((c) => c.baseUid === null)?.uid ?? null;
  const uid = addCalendar(r.name, baseUid)(doc);
  const c = cal(doc, uid);
  c.resourceUid = resourceUid;
  r.calendarUid = uid;
  return uid;
};

export type ProjectPatch = Partial<
  Pick<
    ProjectProperties,
    | 'name'
    | 'title'
    | 'author'
    | 'company'
    | 'manager'
    | 'comments'
    | 'startDate'
    | 'finishDate'
    | 'statusDate'
    | 'scheduleFrom'
    | 'defaultCalendarUid'
    | 'currencySymbol'
    | 'currencyCode'
    | 'currencyDigits'
    | 'weekStartDay'
    | 'minutesPerDay'
    | 'minutesPerWeek'
    | 'daysPerMonth'
    | 'defaultStartTime'
    | 'defaultFinishTime'
    | 'defaultTaskType'
    | 'defaultDurationUnit'
    | 'newTasksEffortDriven'
    | 'newTasksAreManual'
    | 'newTasksEstimated'
    | 'honorConstraints'
    | 'criticalSlackLimitDays'
  >
>;

export const updateProject = (patch: ProjectPatch) => (doc: ProjectDocument) => {
  Object.assign(doc.project, patch);
  reschedule(doc);
};
