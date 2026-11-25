import type { ProjectDocument } from '../model/document.js';
import type { Duration } from '../model/primitives.js';
import { isElapsedUnit } from '../model/primitives.js';
import type { Relation } from '../model/relation.js';
import type { Task } from '../model/task.js';
import { DAY_MS, MINUTE_MS, localToMs, msToLocal, type Ms } from '../time/instant.js';
import { WorkingCalendar } from '../time/working-calendar.js';
import { buildGraph, type TaskGraph } from './graph.js';
import { assignmentCost, findOverallocations } from './work.js';
import type { Assignment } from '../model/assignment.js';
import type { Resource } from '../model/resource.js';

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
  /** Work of all work-resource assignments (ms) and total cost including fixed cost. */
  workMs: number;
  cost: number;
  overallocated: boolean;
}

export interface ScheduledAssignment {
  start: Ms;
  finish: Ms;
  workMs: number;
  cost: number;
}

export interface ScheduledResource {
  workMs: number;
  cost: number;
  overallocated: boolean;
}

export interface ScheduleResult {
  byUid: Map<number, ScheduledTask>;
  assignments: Map<number, ScheduledAssignment>;
  resources: Map<number, ScheduledResource>;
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
  /** Per assignment uid: dates and work decided while scheduling its task. */
  asg: Map<number, { start: Ms; finish: Ms; workMs: number }>;
}

const resourceCalendar = (ctx: Ctx, r: Resource): WorkingCalendar => (r.calendarUid !== null ? ctx.calendars.get(r.calendarUid) : undefined) ?? ctx.projectCal;

/**
 * Finish of a task with work-resource assignments: each assignment works its share on the
 * resource's calendar; fixed-duration tasks keep the finish of the task calendar, the other
 * types finish when the last assignment does (MS Project semantics, simplified).
 */
const scheduleAssignments = (ctx: Ctx, pass: Pass, t: Task, cal: WorkingCalendar, start: Ms, dur: number, elapsed: boolean, taskFinish: Ms): Ms => {
  const list = ctx.g.assignmentsByTask.get(t.uid) ?? [];
  let finish = taskFinish;
  const workers = list.filter((a) => ctx.g.resourcesByUid.get(a.resourceUid)?.type === 'work');
  if (workers.length === 0 || elapsed || dur === 0) {
    for (const a of list) pass.asg.set(a.uid, { start, finish: taskFinish, workMs: 0 });
    return taskFinish;
  }
  const fixedDuration = t.type === 'fixedDuration';
  for (const a of workers) {
    const r = ctx.g.resourcesByUid.get(a.resourceUid)!;
    const rc = t.calendarUid !== null ? cal : resourceCalendar(ctx, r);
    const delay = a.delay ? a.delay.minutes * MINUTE_MS : 0;
    const aStart = rc.nextWorkingTime(delay > 0 ? rc.addWorkingMs(start, delay) : start);
    const units = a.units > 0 ? a.units / 100 : 1;
    let aFinish: Ms;
    let workMs: number;
    if (fixedDuration) {
      aFinish = taskFinish;
      workMs = Math.max(0, rc.workingMsBetween(aStart, taskFinish)) * units;
    } else {
      // Duration is the authority (MS Project keeps work = duration × units consistent).
      aFinish = rc.addWorkingMs(aStart, dur);
      workMs = dur * units;
      if (aFinish > finish) finish = aFinish;
    }
    pass.asg.set(a.uid, { start: aStart, finish: aFinish, workMs });
  }
  for (const a of list) if (!pass.asg.has(a.uid)) pass.asg.set(a.uid, { start, finish, workMs: 0 });
  return finish;
};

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
      for (const a of ctx.g.assignmentsByTask.get(t.uid) ?? []) {
        const r = ctx.g.resourcesByUid.get(a.resourceUid)!;
        const units = a.units > 0 ? a.units / 100 : 1;
        pass.asg.set(a.uid, { start: s, finish: f, workMs: r.type === 'work' ? Math.max(0, resourceCalendar(ctx, r).workingMsBetween(s, f)) * units : 0 });
      }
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
    finish = scheduleAssignments(ctx, pass, t, cal, start, dur, elapsed, finish);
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
  const pass: Pass = { es: new Map(), ef: new Map(), dur: new Map(), elapsed: new Map(), pinnedStart: new Map(), asg: new Map() };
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
    pass.asg.clear();
    forwardPass(ctx, pass);
    late = backwardPass(ctx, pass, projectFinishOf());
  }

  const projectFinish = projectFinishOf();

  // Work and cost per assignment, resource and task; over-allocation per resource.
  const assignmentsOut = new Map<number, ScheduledAssignment>();
  const resourceWork = new Map<number, { workMs: number; cost: number }>();
  const taskWork = new Map<number, { workMs: number; cost: number }>();
  for (const [taskUid, list] of g.assignmentsByTask) {
    const t = g.byUid.get(taskUid)!;
    if (t.blank || t.summary) continue;
    for (const a of list) {
      const r = g.resourcesByUid.get(a.resourceUid)!;
      const sched = pass.asg.get(a.uid) ?? { start: pass.es.get(taskUid) ?? projectStart, finish: pass.ef.get(taskUid) ?? projectStart, workMs: 0 };
      const cost = assignmentCost(a, r, sched.workMs, sched.start, p);
      assignmentsOut.set(a.uid, { ...sched, cost });
      const rw = resourceWork.get(r.uid) ?? resourceWork.set(r.uid, { workMs: 0, cost: 0 }).get(r.uid)!;
      rw.workMs += sched.workMs;
      rw.cost += cost;
      const tw = taskWork.get(taskUid) ?? taskWork.set(taskUid, { workMs: 0, cost: 0 }).get(taskUid)!;
      tw.workMs += sched.workMs;
      tw.cost += cost;
    }
  }
  const byResource = new Map<number, { assignment: Assignment; taskUid: number; startMs: Ms; finishMs: Ms }[]>();
  for (const [taskUid, list] of g.assignmentsByTask) {
    const t = g.byUid.get(taskUid)!;
    if (t.blank || t.summary || !t.active) continue;
    for (const a of list) {
      const sched = assignmentsOut.get(a.uid);
      if (!sched) continue;
      (byResource.get(a.resourceUid) ?? byResource.set(a.resourceUid, []).get(a.resourceUid)!).push({ assignment: a, taskUid, startMs: sched.start, finishMs: sched.finish });
    }
  }
  const over = findOverallocations(g.resourcesByUid.values(), (uid) => byResource.get(uid) ?? [], (r) => resourceCalendar(ctx, r));
  const resourcesOut = new Map<number, ScheduledResource>();
  for (const r of g.resourcesByUid.values()) {
    const w = resourceWork.get(r.uid) ?? { workMs: 0, cost: 0 };
    resourcesOut.set(r.uid, { workMs: w.workMs, cost: w.cost, overallocated: over.resources.has(r.uid) });
  }

  const byUid = new Map<number, ScheduledTask>();
  const rollWork = new Map<number, { workMs: number; cost: number }>();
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
    let workMs = 0;
    let cost = t.fixedCost ?? 0;
    if (t.summary) {
      for (const c of g.children.get(t.uid) ?? []) {
        if (c.blank) continue;
        const cw = rollWork.get(c.uid);
        if (cw) {
          workMs += cw.workMs;
          cost += cw.cost;
        }
      }
    } else {
      const tw = taskWork.get(t.uid);
      if (tw) {
        workMs += tw.workMs;
        cost += tw.cost;
      }
    }
    rollWork.set(t.uid, { workMs, cost });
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
      workMs,
      cost,
      overallocated: over.tasks.has(t.uid) || (t.summary && (g.leavesOf.get(t.uid) ?? []).some((l) => over.tasks.has(l.uid))),
    });
  }
  return { byUid, assignments: assignmentsOut, resources: resourcesOut, projectStart, projectFinish, cyclic: g.cyclic };
};

const msToDays = (ms: number): Duration => ({ minutes: ms / MINUTE_MS, unit: 'd' });
const round2 = (v: number): number => Math.round(v * 100) / 100;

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
      plain.overallocated === s.overallocated &&
      (plain.work?.minutes ?? 0) === s.workMs / MINUTE_MS &&
      (plain.cost ?? 0) === round2(s.cost) &&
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
    set(t, 'overallocated', s.overallocated);
    set(t, 'work', { minutes: s.workMs / MINUTE_MS, unit: t.work?.unit ?? 'h' });
    set(t, 'cost', round2(s.cost));
    set(t, 'actualCost', round2((s.cost * s.percentComplete) / 100));
    set(t, 'remainingCost', round2(s.cost - (s.cost * s.percentComplete) / 100));
    if (t.summary) {
      set(t, 'duration', { minutes: s.durationMs / MINUTE_MS, unit: t.duration?.unit ?? 'd' });
      set(t, 'percentComplete', s.percentComplete);
      set(t, 'milestone', s.durationMs === 0 && t.milestone);
    }
  }
  // Assignments and resources.
  const plainAsg = snapshot.assignments;
  for (let i = 0; i < doc.assignments.length; i++) {
    const pa = plainAsg[i]!;
    const r = result.assignments.get(pa.uid);
    if (!r) continue;
    const start = msToLocal(r.start);
    const finish = msToLocal(r.finish);
    const work = r.workMs / MINUTE_MS;
    if (pa.start === start && pa.finish === finish && (pa.work?.minutes ?? 0) === work && (pa.cost ?? 0) === round2(r.cost)) continue;
    const a = doc.assignments[i]!;
    if (a.start !== start) a.start = start;
    if (a.finish !== finish) a.finish = finish;
    if ((a.work?.minutes ?? -1) !== work) a.work = { minutes: work, unit: a.work?.unit ?? 'h' };
    if ((a.cost ?? -1) !== round2(r.cost)) a.cost = round2(r.cost);
    changed++;
  }
  const plainRes = snapshot.resources;
  for (let i = 0; i < doc.resources.length; i++) {
    const pr = plainRes[i]!;
    const r = result.resources.get(pr.uid);
    if (!r) continue;
    const work = r.workMs / MINUTE_MS;
    if ((pr.work?.minutes ?? 0) === work && (pr.cost ?? 0) === round2(r.cost) && pr.overallocated === r.overallocated) continue;
    const res = doc.resources[i]!;
    res.work = { minutes: work, unit: res.work?.unit ?? 'h' };
    res.cost = round2(r.cost);
    res.overallocated = r.overallocated;
    changed++;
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
