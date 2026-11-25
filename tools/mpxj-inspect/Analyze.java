import org.mpxj.*;
import org.mpxj.reader.UniversalProjectReader;
import java.util.*;
import java.util.stream.*;

public class Analyze {
  static void h(String s){ System.out.println("\n=== " + s + " ==="); }
  public static void main(String[] a) throws Exception {
    ProjectFile p = new UniversalProjectReader().read(a[0]);
    ProjectProperties pp = p.getProjectProperties();
    h("PROJECT");
    System.out.println("Name: " + pp.getName() + " | Title: " + pp.getProjectTitle() + " | Author: " + pp.getAuthor() + " | Company: " + pp.getCompany());
    System.out.println("App: " + pp.getFullApplicationName() + " ver=" + pp.getApplicationVersion() + " fileType=" + pp.getFileType() + " fileApp=" + pp.getFileApplication());
    System.out.println("Start: " + pp.getStartDate() + " Finish: " + pp.getFinishDate() + " StatusDate: " + pp.getStatusDate() + " CurrentDate: " + pp.getCurrentDate());
    System.out.println("ScheduleFrom: " + pp.getScheduleFrom() + " DefaultCalendar: " + (pp.getDefaultCalendar()==null?null:pp.getDefaultCalendar().getName()));
    System.out.println("Currency: " + pp.getCurrencySymbol() + " " + pp.getCurrencyCode() + " | DateFormat: " + pp.getDateFormat() + " | WeekStart: " + pp.getWeekStartDay() + " | FY start: " + pp.getFiscalYearStartMonth());
    System.out.println("Hours/day: " + pp.getMinutesPerDay()/60.0 + " Hours/week: " + pp.getMinutesPerWeek()/60.0 + " Days/month: " + pp.getDaysPerMonth());
    System.out.println("DefaultTaskType: " + pp.getDefaultTaskType() + " NewTasksEffortDriven=" + pp.getNewTasksEffortDriven() + " NewTasksAreManual=" + pp.getNewTasksAreManual() + " DefaultDurationUnits=" + pp.getDefaultDurationUnits() + " DefaultWorkUnits=" + pp.getDefaultWorkUnits());
    System.out.println("HonorConstraints=" + pp.getHonorConstraints() + " CriticalSlackLimit=" + pp.getCriticalSlackLimit() + " MultipleCriticalPaths=" + pp.getMultipleCriticalPaths());
    System.out.println("Baseline date: " + pp.getBaselineDate() + " Baseline dates 1..10: " + IntStream.rangeClosed(1,10).mapToObj(i->String.valueOf(pp.getBaselineDate(i))).collect(Collectors.joining(",")));
    System.out.println("Project GUID: " + pp.getGUID() + " LastSaved: " + pp.getLastSaved() + " Created: " + pp.getCreationDate());
    System.out.println("Project notes: " + (pp.getNotes()==null?0:pp.getNotes().length()) + " chars");

    h("TASKS");
    List<Task> tasks = p.getTasks().stream().filter(t -> t.getUniqueID()!=null && t.getUniqueID()!=0 && t.getName()!=null).collect(Collectors.toList());
    List<Task> all = new ArrayList<>(p.getTasks());
    System.out.println("Task rows total (incl. nulls/blank): " + all.size() + " | named tasks: " + tasks.size() + " | task 0 (project summary) present: " + (p.getTaskByID(Integer.valueOf(0))!=null));
    Map<Integer,Long> byLevel = tasks.stream().collect(Collectors.groupingBy(t->t.getOutlineLevel()==null?-1:t.getOutlineLevel(), TreeMap::new, Collectors.counting()));
    System.out.println("Outline level -> count: " + byLevel);
    System.out.println("Summary tasks: " + tasks.stream().filter(Task::getSummary).count() + " | Milestones: " + tasks.stream().filter(Task::getMilestone).count() + " | Leaf tasks: " + tasks.stream().filter(t->!t.getSummary()).count());
    System.out.println("Manual scheduled: " + tasks.stream().filter(t->t.getTaskMode()==TaskMode.MANUALLY_SCHEDULED).count() + " | Auto: " + tasks.stream().filter(t->t.getTaskMode()==TaskMode.AUTO_SCHEDULED).count());
    System.out.println("Active=false: " + tasks.stream().filter(t->!t.getActive()).count() + " | Estimated: " + tasks.stream().filter(Task::getEstimated).count() + " | Recurring: " + tasks.stream().filter(Task::getRecurring).count());
    System.out.println("Task types: " + tasks.stream().collect(Collectors.groupingBy(t->String.valueOf(t.getType()), TreeMap::new, Collectors.counting())));
    System.out.println("Effort driven: " + tasks.stream().filter(Task::getEffortDriven).count());
    System.out.println("Constraint types: " + tasks.stream().collect(Collectors.groupingBy(t->String.valueOf(t.getConstraintType()), TreeMap::new, Collectors.counting())));
    System.out.println("With deadline: " + tasks.stream().filter(t->t.getDeadline()!=null).count());
    System.out.println("With notes: " + tasks.stream().filter(t->t.getNotes()!=null && !t.getNotes().isEmpty()).count());
    System.out.println("Pct complete >0: " + tasks.stream().filter(t->t.getPercentageComplete()!=null && t.getPercentageComplete().doubleValue()>0).count() + " | =100: " + tasks.stream().filter(t->t.getPercentageComplete()!=null && t.getPercentageComplete().doubleValue()>=100).count());
    System.out.println("With actual start: " + tasks.stream().filter(t->t.getActualStart()!=null).count() + " | actual finish: " + tasks.stream().filter(t->t.getActualFinish()!=null).count());
    System.out.println("Duration units used: " + tasks.stream().filter(t->t.getDuration()!=null).collect(Collectors.groupingBy(t->String.valueOf(t.getDuration().getUnits()), TreeMap::new, Collectors.counting())));
    System.out.println("Tasks with own calendar: " + tasks.stream().filter(t->t.getCalendar()!=null).count() + " -> " + tasks.stream().filter(t->t.getCalendar()!=null).map(t->t.getCalendar().getName()).distinct().collect(Collectors.toList()));
    System.out.println("Critical: " + tasks.stream().filter(Task::getCritical).count());
    System.out.println("With hyperlink: " + tasks.stream().filter(t->t.getHyperlink()!=null).count() + " | WBS set: " + tasks.stream().filter(t->t.getWBS()!=null).count() + " | sample WBS: " + tasks.stream().limit(6).map(Task::getWBS).collect(Collectors.toList()));
    System.out.println("Priority values: " + tasks.stream().collect(Collectors.groupingBy(t->String.valueOf(t.getPriority()), TreeMap::new, Collectors.counting())));
    System.out.println("Earliest start: " + tasks.stream().map(Task::getStart).filter(Objects::nonNull).min(Comparator.naturalOrder()).orElse(null) + " Latest finish: " + tasks.stream().map(Task::getFinish).filter(Objects::nonNull).max(Comparator.naturalOrder()).orElse(null));
    System.out.println("Baseline start set: " + tasks.stream().filter(t->t.getBaselineStart()!=null).count() + " | baseline finish: " + tasks.stream().filter(t->t.getBaselineFinish()!=null).count() + " | baseline duration: " + tasks.stream().filter(t->t.getBaselineDuration()!=null).count() + " | baseline work: " + tasks.stream().filter(t->t.getBaselineWork()!=null).count() + " | baseline cost: " + tasks.stream().filter(t->t.getBaselineCost()!=null).count());
    for (int i=1;i<=10;i++){ long c=0; for(Task t:tasks) if(t.getBaselineStart(i)!=null) c++; if(c>0) System.out.println("Baseline"+i+" start set: "+c); }
    System.out.println("Total work>0: " + tasks.stream().filter(t->t.getWork()!=null && t.getWork().getDuration()>0).count() + " | cost>0: " + tasks.stream().filter(t->t.getCost()!=null && t.getCost().doubleValue()>0).count() + " | fixed cost>0: " + tasks.stream().filter(t->t.getFixedCost()!=null && t.getFixedCost().doubleValue()>0).count());
    System.out.println("Total slack distribution (days): " + tasks.stream().filter(t->!t.getSummary() && t.getTotalSlack()!=null).collect(Collectors.groupingBy(t->(long)Math.floor(t.getTotalSlack().getDuration()), TreeMap::new, Collectors.counting())));

    h("TASK FIELDS POPULATED");
    Set<FieldType> pf = p.getTasks().getPopulatedFields();
    System.out.println(pf.stream().map(FieldType::name).sorted().collect(Collectors.joining(", ")));
    h("CUSTOM TASK FIELDS WITH VALUES");
    for (FieldType f : pf) {
      String n=f.name();
      if (n.matches("(TEXT|NUMBER|DATE|FLAG|COST|DURATION|START|FINISH|OUTLINE_CODE|ENTERPRISE.*)\\d+")) {
        List<String> vals = tasks.stream().map(t->t.get(f)).filter(Objects::nonNull).map(String::valueOf).filter(s->!s.isEmpty() && !s.equals("false") && !s.equals("0.0") && !s.equals("0")).collect(Collectors.toList());
        CustomField cf = p.getCustomFields().get(f);
        System.out.println(n + " alias=" + (cf==null?null:cf.getAlias()) + " nonEmpty=" + vals.size() + " distinct=" + vals.stream().distinct().count() + " sample=" + vals.stream().distinct().limit(5).collect(Collectors.toList()));
      }
    }
    h("ALL CUSTOM FIELD DEFINITIONS (aliases / lookup tables)");
    for (CustomField cf : p.getCustomFields()) {
      System.out.println(cf.getFieldType() + " alias=" + cf.getAlias() + " lookup=" + (cf.getLookupTable()==null?0:cf.getLookupTable().size()) + " graphicalIndicator=" + (cf.getGraphicalIndicator()!=null) + " masks=" + (cf.getMasks()==null?0:cf.getMasks().size()));
    }

    h("DEPENDENCIES");
    List<Relation> rels = new ArrayList<>();
    for (Task t: tasks) rels.addAll(t.getPredecessors());
    System.out.println("Total predecessor links: " + rels.size());
    System.out.println("By type: " + rels.stream().collect(Collectors.groupingBy(r->String.valueOf(r.getType()), TreeMap::new, Collectors.counting())));
    System.out.println("With lag != 0: " + rels.stream().filter(r->r.getLag()!=null && r.getLag().getDuration()!=0).count() + " | lag units: " + rels.stream().filter(r->r.getLag()!=null && r.getLag().getDuration()!=0).collect(Collectors.groupingBy(r->String.valueOf(r.getLag().getUnits()), TreeMap::new, Collectors.counting())));
    System.out.println("Negative lag (lead): " + rels.stream().filter(r->r.getLag()!=null && r.getLag().getDuration()<0).count());
    System.out.println("Tasks with no predecessor (non-summary): " + tasks.stream().filter(t->!t.getSummary() && t.getPredecessors().isEmpty()).count() + " | no successor: " + tasks.stream().filter(t->!t.getSummary() && t.getSuccessors().isEmpty()).count());
    System.out.println("Links on summary tasks: " + tasks.stream().filter(Task::getSummary).mapToLong(t->t.getPredecessors().size()+t.getSuccessors().size()).sum());
    System.out.println("Sample: " + rels.stream().limit(5).map(r->r.getPredecessorTask().getID()+"->"+r.getSuccessorTask().getID()+" "+r.getType()+" lag="+r.getLag()).collect(Collectors.toList()));

    h("RESOURCES");
    List<Resource> res = p.getResources().stream().filter(r->r.getUniqueID()!=null && r.getUniqueID()!=0 && r.getName()!=null).collect(Collectors.toList());
    System.out.println("Resources: " + res.size() + " by type: " + res.stream().collect(Collectors.groupingBy(r->String.valueOf(r.getType()), TreeMap::new, Collectors.counting())));
    for (Resource r : res) {
      CostRateTable crt = r.getCostRateTable(0);
      String rate = (crt==null||crt.isEmpty())?"-":String.valueOf(crt.get(0).getStandardRate());
      System.out.println("  #" + r.getID() + " " + r.getName() + " type=" + r.getType() + " maxUnits=" + r.getMaxUnits() + " stdRate=" + rate + " ovtRate=" + ((crt==null||crt.isEmpty())?"-":crt.get(0).getOvertimeRate()) + " costPerUse=" + r.getCostPerUse() + " cal=" + (r.getCalendar()==null?null:r.getCalendar().getName()) + " group=" + r.getGroup() + " initials=" + r.getInitials() + " email=" + r.getEmailAddress() + " assignments=" + r.getTaskAssignments().size() + " work=" + r.getWork() + " cost=" + r.getCost() + " overallocated=" + r.getOverAllocated() + " material=" + r.getMaterialLabel());
    }
    System.out.println("Resource populated fields: " + p.getResources().getPopulatedFields().stream().map(FieldType::name).sorted().collect(Collectors.joining(", ")));

    h("ASSIGNMENTS");
    List<ResourceAssignment> asg = p.getResourceAssignments().stream().filter(x->x.getTask()!=null && x.getResource()!=null).collect(Collectors.toList());
    System.out.println("Assignments: " + asg.size() + " (raw " + p.getResourceAssignments().size() + ") | units distribution: " + asg.stream().collect(Collectors.groupingBy(x->String.valueOf(x.getUnits()), TreeMap::new, Collectors.counting())));
    System.out.println("Work contours: " + asg.stream().collect(Collectors.groupingBy(x->String.valueOf(x.getWorkContour()), TreeMap::new, Collectors.counting())));
    System.out.println("With timephased work: " + asg.stream().filter(x->x.getWork()!=null && x.getWork().getDuration()>0).count() + " | with baseline work: " + asg.stream().filter(x->x.getBaselineWork()!=null).count());
    System.out.println("Tasks with >=1 assignment: " + tasks.stream().filter(t->!t.getResourceAssignments().isEmpty()).count() + " | max assignments on a task: " + tasks.stream().mapToInt(t->t.getResourceAssignments().size()).max().orElse(0));
    System.out.println("Assignment populated fields: " + p.getResourceAssignments().getPopulatedFields().stream().map(FieldType::name).sorted().collect(Collectors.joining(", ")));

    h("CALENDARS");
    for (ProjectCalendar c : p.getCalendars()) {
      StringBuilder days = new StringBuilder();
      for (java.time.DayOfWeek d : java.time.DayOfWeek.values()) { days.append(d.name().substring(0,2)).append('=').append(c.getCalendarDayType(d)==null?"?":c.getCalendarDayType(d).name().charAt(0)).append(' '); }
      System.out.println("  " + c.getName() + " uid=" + c.getUniqueID() + " base=" + (c.getParent()==null?null:c.getParent().getName()) + " derived=" + c.isDerived() + " exceptions=" + c.getCalendarExceptions().size() + " workWeeks=" + c.getWorkWeeks().size() + " | " + days);
      for (ProjectCalendarException e : c.getCalendarExceptions().stream().limit(8).collect(Collectors.toList())) System.out.println("      exc: " + e.getName() + " " + e.getFromDate() + ".." + e.getToDate() + " working=" + e.getWorking() + " ranges=" + e.size() + " recurring=" + (e.getRecurring()!=null));
      if (c.getCalendarExceptions().size()>8) System.out.println("      ... +" + (c.getCalendarExceptions().size()-8));
      java.time.DayOfWeek mon = java.time.DayOfWeek.MONDAY;
      ProjectCalendarHours hrs = c.getCalendarHours(mon);
      if (hrs!=null) System.out.println("      Monday hours: " + hrs);
    }

    h("VIEWS / TABLES / FILTERS / GROUPS");
    System.out.println("Views: " + p.getViews().size() + " -> " + p.getViews().stream().map(v->v.getName()+"("+v.getType()+")").collect(Collectors.toList()));
    System.out.println("Tables: " + p.getTables().size() + " -> " + p.getTables().stream().map(Table::getName).collect(Collectors.toList()));
    System.out.println("Filters: " + p.getFilters().getTaskFilters().size() + "+" + p.getFilters().getResourceFilters().size() + " | Groups: " + p.getGroups().size());
    System.out.println("Views (detailed): ");
    for (View v : p.getViews()) System.out.println("  " + v);

    h("TREE (top 2 levels, with dates)");
    for (Task t : p.getChildTasks()) printTree(t, 0, 2);

    h("LONG TASK NAMES / sample leaf rows");
    tasks.stream().filter(t->!t.getSummary()).limit(12).forEach(t -> System.out.println("  " + t.getID() + " [" + t.getOutlineLevel() + "] " + t.getName() + " | " + t.getStart() + " -> " + t.getFinish() + " dur=" + t.getDuration() + " pct=" + t.getPercentageComplete() + " pred=" + t.getPredecessors().size() + " res=" + t.getResourceAssignments().stream().filter(x->x.getResource()!=null).map(x->x.getResource().getName()).collect(Collectors.toList()) + " constraint=" + t.getConstraintType() + "/" + t.getConstraintDate() + " mode=" + t.getTaskMode()));
  }
  static void printTree(Task t, int depth, int max) {
    if (depth>max) return;
    System.out.println("  " + "  ".repeat(depth) + t.getID() + " " + t.getName() + " | " + t.getStart() + " -> " + t.getFinish() + " | " + t.getDuration() + " | " + t.getPercentageComplete() + "% | children=" + t.getChildTasks().size() + (t.getMilestone()?" [M]":""));
    for (Task c : t.getChildTasks()) printTree(c, depth+1, max);
  }
}
