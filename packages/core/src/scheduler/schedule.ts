import type { ProjectDocument } from '../model/document.js';
import type { Duration } from '../model/primitives.js';
import { isElapsedUnit } from '../model/primitives.js';
import type { Relation } from '../model/relation.js';
import type { Task } from '../model/task.js';
import { DAY_MS, MINUTE_MS, localToMs, msToLocal, type Ms } from '../time/instant.js';
import { WorkingCalendar } from '../time/working-calendar.js';
import { buildGraph, type TaskGraph } from './graph.js';

export interface ScheduledTask {
  start: Ms;
  finish: Ms;
  earlyStart: Ms;
  earlyFinish: Ms;
  lateStart: Ms;
  lateFinish: Ms;
  /** Working milliseconds. */
  totalSlack: number;
  freeSlack: number;
  startSlack: number;
  finishSlack: number;
  critical: boolean;
  /** Summary tasks: rolled-up working duration in ms and weighted percent complete. */
  durationMs: number;
  percentComplete: number;
}

export interface ScheduleResult {
  byUid: Map<number, ScheduledTask>;
  projectStart: Ms;
  projectFinish: Ms;
  cyclic: Set<number>;
}

interface Ctx {
  doc: ProjectDocument;
  g: TaskGraph;
  calendars: Map<number, WorkingCalendar>;
  projectCal: WorkingCalendar;
  projectStart: Ms;
  minutesPerDay: number;
  minutesPerWeek: number;
  daysPerMonth: number;
  criticalLimitMs: number;
  honorConstraints: boolean;
}

const durationToMs = (d: Duration | null | undefined): number => (d ? d.minutes * MINUTE_MS : 0);
const isElapsed = (d: Duration | null | undefined): boolean => !!d && isElapsedUnit(d.unit);

const taskCalendar = (ctx: Ctx, t: Task): WorkingCalendar =>
  (t.calendarUid !== null ? ctx.calendars.get(t.calendarUid) : undefined) ?? ctx.projectCal;

/** Add a (possibly negative, possibly elapsed) duration to an instant. */
const addDur = (cal: WorkingCalendar, ms: Ms, dur: number, elapsed: boolean): Ms => {
  if (dur === 0) return ms;
  if (elapsed) return ms + dur;
  return dur > 0 ? cal.addWorkingMs(ms, dur) : cal.subtractWorkingMs(ms, -dur);
};

/** Lag of a relation in ms; percent lags are a share of the predecessor's duration. */
const lagMs = (r: Relation, predDurationMs: number): { ms: number; elapsed: boolean } => {
  const unit = r.lag.unit;
  if (unit === '%' || unit === 'e%') return { ms: (r.lag.minutes / 100) * predDurationMs, elapsed: unit === 'e%' };
  return { ms: r.lag.minutes * MINUTE_MS, elapsed: isElapsedUnit(unit) };
};

interface Pass {
  // early/forward results
  es: Map<number, Ms>;
  ef: Map<number, Ms>;
  dur: Map<number, number>; // working ms (leaves: own duration, summaries: rollup)
  elapsed: Map<number, boolean>;
  pinnedStart: Map<number, Ms>; // ALAP tasks pinned at their late start in the second forward pass
}

const forwardPass = (ctx: Ctx, pass: Pass): void => {
  const { g } = ctx;
  for (const t of g.order) {
    if (t.blank) continue;
    if (t.summary) {
      let s = Number.POSITIVE_INFINITY;
      let f = Number.NEGATIVE_INFINITY;
      for (const c of g.children.get(t.uid) ?? []) {
        if (c.blank || !c.active) continue;
        const cs = pass.es.get(c.uid);
        const cf = pass.ef.get(c.uid);
        if (cs === undefined || cf === undefined) continue;
        if (cs < s) s = cs;
        if (cf > f) f = cf;
      }
      if (s === Number.POSITIVE_INFINITY) {
        // Empty summary (or all children inactive): behave like a milestone at the project start.
        const own = t.start ? localToMs(t.start) : ctx.projectStart;
        s = own;
        f = t.finish ? localToMs(t.finish) : own;
      }
      pass.es.set(t.uid, s);
      pass.ef.set(t.uid, f);
      pass.dur.set(t.uid, ctx.projectCal.workingMsBetween(s, f));
      pass.elapsed.set(t.uid, false);
      continue;
    }
    const cal = taskCalendar(ctx, t);
    const dur = t.milestone && !t.duration ? 0 : durationToMs(t.duration);
    const elapsed = isElapsed(t.duration);
    pass.dur.set(t.uid, dur);
    pass.elapsed.set(t.uid, elapsed);

    // Manually scheduled tasks keep their dates; so do inactive tasks (MS Project freezes
    // them where they were when deactivated).
    if ((t.mode === 'manual' || !t.active) && t.start) {
      const s = localToMs(t.start);
      const f = t.finish ? localToMs(t.finish) : addDur(cal, s, dur, elapsed);
      pass.es.set(t.uid, s);
      pass.ef.set(t.uid, f);
      continue;
    }

    // Dependency bound (predecessors that are inactive or cyclic do not drive). When the
    // winning bound comes from a finish relation (FF/SF) the finish sits exactly on it.
    let bound = Number.NEGATIVE_INFINITY;
    let finishDriven: Ms | null = null;
    if (!g.cyclic.has(t.uid)) {
      for (const r of g.predecessorsOf.get(t.uid) ?? []) {
        const p = g.byUid.get(r.predecessorUid)!;
        if (!p.active) continue;
        const ps = pass.es.get(p.uid);
        const pf = pass.ef.get(p.uid);
        if (ps === undefined || pf === undefined) continue;
        const lag = lagMs(r, pass.dur.get(p.uid) ?? 0);
        let candidate: Ms;
        switch (r.type) {
          case 'FS':
            candidate = addDur(cal, pf, lag.ms, lag.elapsed);
            break;
          case 'SS':
            candidate = addDur(cal, ps, lag.ms, lag.elapsed);
            break;
          case 'FF': {
            const finishBound = addDur(cal, pf, lag.ms, lag.elapsed);
            candidate = addDur(cal, finishBound, -dur, elapsed);
            if (candidate > bound) finishDriven = finishBound;
            break;
          }
          case 'SF': {
            const finishBound = addDur(cal, ps, lag.ms, lag.elapsed);
            candidate = addDur(cal, finishBound, -dur, elapsed);
            if (candidate > bound) finishDriven = finishBound;
            break;
          }
        }
        if (candidate > bound) {
          if (r.type === 'FS' || r.type === 'SS') finishDriven = null;
          bound = candidate;
        }
      }
    }
    // Summary ancestors with predecessors bound their leaves (FS/SS as a start bound,
    // FF/SF as a finish bound applied through the leaf's own duration).
    for (let p = t.parentUid !== null ? g.byUid.get(t.parentUid) : undefined; p; p = p.parentUid !== null ? g.byUid.get(p.parentUid) : undefined) {
      for (const r of g.predecessorsOf.get(p.uid) ?? []) {
        const pred = g.byUid.get(r.predecessorUid)!;
        if (!pred.active) continue;
        const ps = pass.es.get(pred.uid);
        const pf = pass.ef.get(pred.uid);
        if (ps === undefined || pf === undefined) continue;
        const lag = lagMs(r, pass.dur.get(pred.uid) ?? 0);
        let candidate: Ms;
        switch (r.type) {
          case 'FS':
            candidate = addDur(cal, pf, lag.ms, lag.elapsed);
            break;
          case 'SS':
            candidate = addDur(cal, ps, lag.ms, lag.elapsed);
            break;
          case 'FF':
            candidate = addDur(cal, addDur(cal, pf, lag.ms, lag.elapsed), -dur, elapsed);
            break;
          case 'SF':
            candidate = addDur(cal, addDur(cal, ps, lag.ms, lag.elapsed), -dur, elapsed);
            break;
        }
        if (candidate > bound) {
          bound = candidate;
          finishDriven = null;
        }
      }
    }

    const hasDependencyBound = bound !== Number.NEGATIVE_INFINITY;
    // MS Project: the project start only applies to tasks with neither predecessors nor a
    // date constraint; a lone SNET/FNET task sits at its constraint date even before the
    // project start (the sample plan relies on this).
    const constrained = ctx.honorConstraints && !!t.constraintDate && t.constraintType !== 'asSoonAsPossible' && t.constraintType !== 'asLateAsPossible';
    let start = hasDependencyBound ? bound : constrained ? Number.NEGATIVE_INFINITY : ctx.projectStart;
    if (t.actualStart) start = localToMs(t.actualStart);
    else {
      const pinned = pass.pinnedStart.get(t.uid);
      if (pinned !== undefined) start = pinned;
      else if (constrained) {
        const cd = localToMs(t.constraintDate!);
        switch (t.constraintType) {
          case 'startNoEarlierThan':
            start = Math.max(start, cd);
            break;
          case 'mustStartOn':
            start = cd;
            break;
          case 'startNoLaterThan':
            start = Math.min(hasDependencyBound ? start : ctx.projectStart, cd);
            break;
          case 'finishNoEarlierThan':
            start = Math.max(start, addDur(cal, cd, -dur, elapsed));
            break;
          case 'mustFinishOn':
            start = addDur(cal, cd, -dur, elapsed);
            break;
          case 'finishNoLaterThan':
            start = Math.min(hasDependencyBound ? start : ctx.projectStart, addDur(cal, cd, -dur, elapsed));
            break;
          default:
            break;
        }
      }
      if (start === Number.NEGATIVE_INFINITY) start = ctx.projectStart;
    }
    let finish: Ms;
    if (finishDriven !== null && start === bound && dur > 0) {
      // FF/SF driven: finish exactly at the bound (e.g. Monday 08:00), start counted back from it.
      finish = finishDriven;
      start = addDur(cal, finish, -dur, elapsed);
    } else {
      // Tasks with duration start at a working time; milestones sit where their driver ends.
      if (!elapsed && dur > 0 && !t.actualStart && t.constraintType !== 'mustStartOn') start = cal.nextWorkingTime(start);
      else if (!elapsed && dur === 0 && !hasDependencyBound && !t.constraintDate && !t.actualStart) start = cal.nextWorkingTime(start);
      finish = addDur(cal, start, dur, elapsed);
    }
    if (t.actualFinish && t.percentComplete >= 100) finish = localToMs(t.actualFinish);
    pass.es.set(t.uid, start);
    pass.ef.set(t.uid, finish);
  }
};

interface Late {
  ls: Map<number, Ms>;
  lf: Map<number, Ms>;
}

const backwardPass = (ctx: Ctx, pass: Pass, projectFinish: Ms): Late => {
  const { g } = ctx;
  const ls = new Map<number, Ms>();
  const lf = new Map<number, Ms>();
  for (let i = g.order.length - 1; i >= 0; i--) {
    const t = g.order[i]!;
    if (t.blank) continue;
    if (t.summary) {
      let s = Number.POSITIVE_INFINITY;
      let f = Number.NEGATIVE_INFINITY;
      for (const c of g.children.get(t.uid) ?? []) {
        if (c.blank || !c.active) continue;
        const cs = ls.get(c.uid);
        const cf = lf.get(c.uid);
        if (cs === undefined || cf === undefined) continue;
        if (cs < s) s = cs;
        if (cf > f) f = cf;
      }
      if (s === Number.POSITIVE_INFINITY) {
        s = pass.es.get(t.uid) ?? projectFinish;
        f = pass.ef.get(t.uid) ?? projectFinish;
      }
      ls.set(t.uid, s);
      lf.set(t.uid, f);
      continue;
    }
    const cal = taskCalendar(ctx, t);
    const dur = pass.dur.get(t.uid) ?? 0;
    const elapsed = pass.elapsed.get(t.uid) ?? false;
    let finishBound = projectFinish;
    let startBound = Number.POSITIVE_INFINITY;
    const consider = (r: Relation, succUid: number) => {
      const succ = g.byUid.get(succUid)!;
      if (!succ.active || g.cyclic.has(succ.uid)) return;
      const sls = ls.get(succ.uid);
      const slf = lf.get(succ.uid);
      if (sls === undefined || slf === undefined) return;
      const lag = lagMs(r, dur);
      switch (r.type) {
        case 'FS':
          finishBound = Math.min(finishBound, addDur(cal, sls, -lag.ms, lag.elapsed));
          break;
        case 'SS':
          startBound = Math.min(startBound, addDur(cal, sls, -lag.ms, lag.elapsed));
          break;
        case 'FF':
          finishBound = Math.min(finishBound, addDur(cal, slf, -lag.ms, lag.elapsed));
          break;
        case 'SF':
          startBound = Math.min(startBound, addDur(cal, slf, -lag.ms, lag.elapsed));
          break;
      }
    };
    if (t.active) {
      for (const r of g.successorsOf.get(t.uid) ?? []) consider(r, r.successorUid);
      // Successors of the summaries this task belongs to also bound it (the summary finish is its leaves').
      for (let p = t.parentUid !== null ? g.byUid.get(t.parentUid) : undefined; p; p = p.parentUid !== null ? g.byUid.get(p.parentUid) : undefined) {
        for (const r of g.successorsOf.get(p.uid) ?? []) {
          // Only the leaves that define the summary's start/finish carry the bound in MS Project;
          // applying it to every leaf is a safe over-approximation for FS/FF (finish bound).
          if (r.type === 'FS' || r.type === 'FF') consider(r, r.successorUid);
        }
      }
    }
    if (t.deadline) finishBound = Math.min(finishBound, localToMs(t.deadline));
    if (ctx.honorConstraints && t.constraintDate) {
      const cd = localToMs(t.constraintDate);
      switch (t.constraintType) {
        case 'finishNoLaterThan':
        case 'mustFinishOn':
          finishBound = Math.min(finishBound, cd);
          break;
        case 'startNoLaterThan':
        case 'mustStartOn':
          startBound = Math.min(startBound, cd);
          break;
        default:
          break;
      }
    }
    if (!elapsed && dur > 0) finishBound = cal.prevWorkingTime(finishBound);
    let lateFinish = finishBound;
    let lateStart = addDur(cal, lateFinish, -dur, elapsed);
    if (startBound < lateStart) {
      lateStart = startBound;
      lateFinish = addDur(cal, lateStart, dur, elapsed);
    }
    // Manual tasks and tasks already finished cannot slip: their late dates equal their dates.
    if (t.mode === 'manual' || (t.actualFinish && t.percentComplete >= 100)) {
      lateStart = Math.min(lateStart, pass.es.get(t.uid)!);
      lateFinish = Math.min(lateFinish, pass.ef.get(t.uid)!);
    }
    ls.set(t.uid, lateStart);
    lf.set(t.uid, lateFinish);
  }
  return { ls, lf };
};

const projectCalendarOf = (doc: ProjectDocument, calendars: Map<number, WorkingCalendar>): WorkingCalendar => {
  const uid = doc.project.defaultCalendarUid;
  if (uid !== null) {
    const c = calendars.get(uid);
    if (c) return c;
  }
  for (const c of calendars.values()) if (c.calendar.baseUid === null) return c;
  return WorkingCalendar.standard();
};

/**
 * Compute the schedule of a document: early/late dates, slack and critical flags for every
 * task. Pure: returns results keyed by task uid; `applySchedule` writes them back.
 */
export const computeSchedule = (doc: ProjectDocument): ScheduleResult => {
  const g = buildGraph(doc);
  const calendars = WorkingCalendar.buildAll(doc);
  const projectCal = projectCalendarOf(doc, calendars);
  const p = doc.project;
  let projectStart = p.startDate ? localToMs(p.startDate) : Number.POSITIVE_INFINITY;
  if (projectStart === Number.POSITIVE_INFINITY) {
    for (const t of doc.tasks) if (t.start && !t.summary) projectStart = Math.min(projectStart, localToMs(t.start));
    if (projectStart === Number.POSITIVE_INFINITY) projectStart = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate(), 8);
  }
  const ctx: Ctx = {
    doc,
    g,
    calendars,
    projectCal,
    projectStart,
    minutesPerDay: p.minutesPerDay,
    minutesPerWeek: p.minutesPerWeek,
    daysPerMonth: p.daysPerMonth,
    criticalLimitMs: p.criticalSlackLimitDays * p.minutesPerDay * MINUTE_MS,
    honorConstraints: p.honorConstraints,
  };
  const pass: Pass = { es: new Map(), ef: new Map(), dur: new Map(), elapsed: new Map(), pinnedStart: new Map() };
  forwardPass(ctx, pass);

  const projectFinishOf = () => {
    let f = Number.NEGATIVE_INFINITY;
    for (const t of doc.tasks) {
      if (t.blank || !t.active || t.summary) continue;
      const ef = pass.ef.get(t.uid);
      if (ef !== undefined && ef > f) f = ef;
    }
    return f === Number.NEGATIVE_INFINITY ? projectStart : f;
  };
  let late = backwardPass(ctx, pass, projectFinishOf());

  // ALAP tasks move to their late dates, then everything downstream is recomputed.
  const alap = doc.tasks.filter((t) => !t.summary && !t.blank && t.mode === 'auto' && t.constraintType === 'asLateAsPossible' && !t.actualStart);
  if (alap.length) {
    for (const t of alap) pass.pinnedStart.set(t.uid, late.ls.get(t.uid)!);
    forwardPass(ctx, pass);
    late = backwardPass(ctx, pass, projectFinishOf());
  }

  const projectFinish = projectFinishOf();
  const byUid = new Map<number, ScheduledTask>();
  // Weighted percent complete for summaries needs leaf data first; order guarantees children first.
  const pctWeight = new Map<number, { done: number; total: number }>();
  for (const t of g.order) {
    if (t.blank) continue;
    const es = pass.es.get(t.uid)!;
    const ef = pass.ef.get(t.uid)!;
    const ls = late.ls.get(t.uid) ?? es;
    const lf = late.lf.get(t.uid) ?? ef;
    const cal = t.summary ? projectCal : taskCalendar(ctx, t);
    const dur = pass.dur.get(t.uid) ?? 0;
    const startSlack = cal.workingMsBetween(es, ls);
    const finishSlack = cal.workingMsBetween(ef, lf);
    const totalSlack = Math.min(startSlack, finishSlack);
    // Free slack: how far the finish can move before any successor's early start moves.
    let freeSlack = t.summary ? totalSlack : cal.workingMsBetween(ef, projectFinish);
    if (!t.summary) {
      for (const r of g.successorsOf.get(t.uid) ?? []) {
        const succ = g.byUid.get(r.successorUid)!;
        if (!succ.active) continue;
        const ses = pass.es.get(succ.uid);
        const sef = pass.ef.get(succ.uid);
        if (ses === undefined || sef === undefined) continue;
        const lag = lagMs(r, dur);
        let room: number;
        switch (r.type) {
          case 'FS':
            room = cal.workingMsBetween(addDur(cal, ef, lag.ms, lag.elapsed), ses);
            break;
          case 'SS':
            room = cal.workingMsBetween(addDur(cal, es, lag.ms, lag.elapsed), ses);
            break;
          case 'FF':
            room = cal.workingMsBetween(addDur(cal, ef, lag.ms, lag.elapsed), sef);
            break;
          case 'SF':
            room = cal.workingMsBetween(addDur(cal, es, lag.ms, lag.elapsed), sef);
            break;
        }
        if (room < freeSlack) freeSlack = room;
      }
      freeSlack = Math.max(0, Math.min(freeSlack, totalSlack));
    }
    let percentComplete = t.percentComplete;
    if (t.summary) {
      let done = 0;
      let total = 0;
      for (const c of g.children.get(t.uid) ?? []) {
        if (c.blank || !c.active) continue;
        const w = pctWeight.get(c.uid);
        if (w) {
          done += w.done;
          total += w.total;
        }
      }
      pctWeight.set(t.uid, { done, total });
      percentComplete = total > 0 ? Math.round((done / total) * 100) : 0;
    } else {
      const weight = dur > 0 ? dur : t.milestone ? 0 : 0;
      pctWeight.set(t.uid, { done: (weight * t.percentComplete) / 100, total: weight });
    }
    const critical = t.active && !t.blank && (t.summary ? totalSlack <= ctx.criticalLimitMs && dur > 0 : totalSlack <= ctx.criticalLimitMs && (dur > 0 || t.milestone));
    byUid.set(t.uid, {
      start: es,
      finish: ef,
      earlyStart: es,
      earlyFinish: ef,
      lateStart: ls,
      lateFinish: lf,
      totalSlack,
      freeSlack,
      startSlack,
      finishSlack,
      critical,
      durationMs: dur,
      percentComplete,
    });
  }
  return { byUid, projectStart, projectFinish, cyclic: g.cyclic };
};

const msToDays = (ms: number): Duration => ({ minutes: ms / MINUTE_MS, unit: 'd' });

/**
 * Write a schedule result into the tasks (mutates; use inside an Immer recipe or on a fresh
 * copy). `snapshot` is a plain (non-draft) copy of the same document: comparisons are made
 * against it so that an Immer draft only proxies the tasks that really change.
 */
export const applySchedule = (doc: ProjectDocument, result: ScheduleResult, snapshot: ProjectDocument = doc): number => {
  let changed = 0;
  const sameDuration = (a: Duration | null, b: Duration | null) => (a === null && b === null) || (a !== null && b !== null && a.minutes === b.minutes && a.unit === b.unit);
  const set = <K extends keyof Task>(t: Task, key: K, value: Task[K]) => {
    const prev = t[key];
    const same =
      prev === value ||
      (typeof prev === 'object' && typeof value === 'object' && sameDuration(prev as Duration | null, value as Duration | null));
    if (!same) {
      t[key] = value;
      changed++;
    }
  };
  const plainByIndex = snapshot.tasks;
  for (let i = 0; i < doc.tasks.length; i++) {
    const plain = plainByIndex[i]!;
    const s = result.byUid.get(plain.uid);
    if (!s) continue;
    // Cheap pre-check on the plain object; touch the draft only when something differs.
    const start = msToLocal(s.start);
    const finish = msToLocal(s.finish);
    if (
      plain.start === start &&
      plain.finish === finish &&
      plain.earlyStart === msToLocal(s.earlyStart) &&
      plain.earlyFinish === msToLocal(s.earlyFinish) &&
      plain.lateStart === msToLocal(s.lateStart) &&
      plain.lateFinish === msToLocal(s.lateFinish) &&
      plain.critical === s.critical &&
      sameDuration(plain.totalSlack, msToDays(s.totalSlack)) &&
      sameDuration(plain.freeSlack, msToDays(s.freeSlack)) &&
      sameDuration(plain.startSlack, msToDays(s.startSlack)) &&
      sameDuration(plain.finishSlack, msToDays(s.finishSlack)) &&
      (!plain.summary || (plain.percentComplete === s.percentComplete && plain.duration !== null && plain.duration.minutes === s.durationMs / MINUTE_MS))
    )
      continue;
    const t = doc.tasks[i]!;
    set(t, 'start', start);
    set(t, 'finish', finish);
    set(t, 'finish', msToLocal(s.finish));
    set(t, 'earlyStart', msToLocal(s.earlyStart));
    set(t, 'earlyFinish', msToLocal(s.earlyFinish));
    set(t, 'lateStart', msToLocal(s.lateStart));
    set(t, 'lateFinish', msToLocal(s.lateFinish));
    set(t, 'totalSlack', msToDays(s.totalSlack));
    set(t, 'freeSlack', msToDays(s.freeSlack));
    set(t, 'startSlack', msToDays(s.startSlack));
    set(t, 'finishSlack', msToDays(s.finishSlack));
    set(t, 'critical', s.critical);
    if (t.summary) {
      set(t, 'duration', { minutes: s.durationMs / MINUTE_MS, unit: t.duration?.unit ?? 'd' });
      set(t, 'percentComplete', s.percentComplete);
      set(t, 'milestone', s.durationMs === 0 && t.milestone);
    }
  }
  const summary = doc.tasks.find((t) => t.outlineLevel === 0);
  if (summary) {
    const s = result.byUid.get(summary.uid);
    if (s) {
      if (doc.project.finishDate !== msToLocal(s.finish)) {
        doc.project.finishDate = msToLocal(s.finish);
        changed++;
      }
    }
  }
  return changed;
};

/** Convenience: schedule a document in place and return how many fields changed. */
export const scheduleInPlace = (doc: ProjectDocument): number => applySchedule(doc, computeSchedule(doc));

export { DAY_MS };
