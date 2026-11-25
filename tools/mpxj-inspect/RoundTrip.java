import org.mpxj.*;
import org.mpxj.reader.UniversalProjectReader;
import org.mpxj.writer.*;
import java.util.*;
import java.util.stream.*;
public class RoundTrip {
  public static void main(String[] a) throws Exception {
    ProjectFile p1 = new UniversalProjectReader().read(a[0]);
    long t0=System.currentTimeMillis();
    new UniversalProjectWriter(FileFormat.MSPDI).write(p1, a[1]);
    System.out.println("MSPDI written in " + (System.currentTimeMillis()-t0) + " ms, size=" + new java.io.File(a[1]).length());
    ProjectFile p2 = new UniversalProjectReader().read(a[1]);
    cmp("tasks", p1.getTasks().size(), p2.getTasks().size());
    cmp("resources", p1.getResources().size(), p2.getResources().size());
    cmp("assignments", p1.getResourceAssignments().size(), p2.getResourceAssignments().size());
    cmp("calendars", p1.getCalendars().size(), p2.getCalendars().size());
    int diffs=0, links1=0, links2=0, blDiff=0, durDiff=0;
    for (Task t1 : p1.getTasks()) {
      if (t1.getName()==null) continue;
      Task t2 = p2.getTaskByUniqueID(t1.getUniqueID());
      if (t2==null) { System.out.println("missing task uid " + t1.getUniqueID()); diffs++; continue; }
      if (!Objects.equals(t1.getStart(), t2.getStart()) || !Objects.equals(t1.getFinish(), t2.getFinish())) { if (diffs<10) System.out.println("date diff #" + t1.getID() + " " + t1.getName() + ": " + t1.getStart() + "/" + t1.getFinish() + " vs " + t2.getStart() + "/" + t2.getFinish()); diffs++; }
      if (!Objects.equals(t1.getBaselineStart(), t2.getBaselineStart()) || !Objects.equals(t1.getBaselineFinish(), t2.getBaselineFinish())) blDiff++;
      if (!Objects.equals(String.valueOf(t1.getDuration()), String.valueOf(t2.getDuration()))) { if (durDiff<5) System.out.println("dur diff #" + t1.getID() + ": " + t1.getDuration() + " vs " + t2.getDuration()); durDiff++; }
      links1 += t1.getPredecessors().size(); links2 += t2.getPredecessors().size();
    }
    System.out.println("Task start/finish diffs: " + diffs + " | baseline diffs: " + blDiff + " | duration diffs: " + durDiff + " | links " + links1 + " vs " + links2);
    System.out.println("Views in p2: " + p2.getViews().size() + " tables: " + p2.getTables().size() + " (MSPDI does not carry views/tables)");
  }
  static void cmp(String n, int a, int b){ System.out.println(n + ": " + a + " -> " + b + (a==b?"":"  <-- DIFF")); }
}
