package eu.ovoproject.filebridge.aspose;

import com.aspose.tasks.CalendarException;
import com.aspose.tasks.ConstraintType;
import com.aspose.tasks.License;
import com.aspose.tasks.Prj;
import com.aspose.tasks.Project;
import com.aspose.tasks.Rsc;
import com.aspose.tasks.Resource;
import com.aspose.tasks.ResourceAssignment;
import com.aspose.tasks.ResourceType;
import com.aspose.tasks.SaveFileFormat;
import com.aspose.tasks.Task;
import com.aspose.tasks.TaskLink;
import com.aspose.tasks.TaskLinkType;
import com.aspose.tasks.TaskType;
import com.aspose.tasks.TimeUnitType;
import com.aspose.tasks.Tsk;
import com.aspose.tasks.WorkingTime;
import com.fasterxml.jackson.databind.JsonNode;
import eu.ovoproject.filebridge.MppWriter;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.mpxj.ProjectFile;

/**
 * Best-effort {@code .mpp} writer on top of Aspose.Tasks. Compiled only in the {@code aspose}
 * Maven profile and loaded by reflection ({@code eu.ovoproject.filebridge.MppWriters}); the
 * default build never references it.
 *
 * <p>The licence is read from {@code OVOPROJECT_ASPOSE_LICENSE} (path to the .lic file), then
 * {@code ~/.config/ovoproject/aspose.lic} (Windows: {@code %APPDATA%\OvoProject\aspose.lic}). Without
 * a licence the writer reports {@code LICENSE_MISSING} instead of producing a watermarked file.
 *
 * <p>When the document was read from an existing .mpp ({@code sourcePath}) that file is opened and
 * updated in place (tasks matched by Unique ID, deleted rows removed, new rows appended), so views,
 * formatting and timephased data that the OvoProject document does not carry are preserved.
 * Otherwise a new project is built from the document. This class has not been compiled against a
 * licensed Aspose.Tasks in CI; expect to adjust method names to the exact Aspose version in use.
 */
public final class AsposeMppWriter implements MppWriter {

  private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss");

  private final boolean licensed;
  private final String unavailableReason;

  public AsposeMppWriter() {
    String reason = null;
    boolean ok = false;
    Path licence = locateLicence();
    if (licence == null) {
      reason = "LICENSE_MISSING";
    } else {
      try (InputStream in = Files.newInputStream(licence)) {
        new License().setLicense(in);
        ok = true;
      } catch (Exception ex) {
        reason = "LICENSE_MISSING";
        System.err.println("filebridge: Aspose licence rejected (" + licence + "): " + ex);
      }
    }
    this.licensed = ok;
    this.unavailableReason = reason;
  }

  static Path locateLicence() {
    String env = System.getenv("OVOPROJECT_ASPOSE_LICENSE");
    if (env != null && !env.isBlank() && Files.isRegularFile(Paths.get(env))) {
      return Paths.get(env);
    }
    String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
    if (os.contains("win")) {
      String appData = System.getenv("APPDATA");
      if (appData != null && !appData.isBlank()) {
        Path p = Paths.get(appData, "OvoProject", "aspose.lic");
        if (Files.isRegularFile(p)) {
          return p;
        }
      }
    }
    Path home = Paths.get(System.getProperty("user.home", "."), ".config", "ovoproject", "aspose.lic");
    return Files.isRegularFile(home) ? home : null;
  }

  @Override
  public boolean isAvailable() {
    return licensed;
  }

  @Override
  public String unavailableReason() {
    return unavailableReason;
  }

  @Override
  public void write(ProjectFile file, JsonNode document, Path out, Path sourcePath) throws IOException {
    if (!licensed) {
      throw new IOException("Aspose.Tasks licence missing (LICENSE_MISSING)");
    }
    try {
      Project project;
      if (sourcePath != null && Files.isRegularFile(sourcePath)) {
        project = new Project(sourcePath.toString());
      } else {
        project = new Project();
        project.set(Prj.NEW_TASKS_ARE_MANUAL, Boolean.FALSE);
      }
      applyProject(project, document.path("project"));
      Map<Integer, Resource> resources = applyResources(project, document.path("resources"));
      Map<Integer, Task> tasks = applyTasks(project, document.path("tasks"));
      applyRelations(project, document.path("relations"), tasks);
      applyAssignments(project, document.path("assignments"), tasks, resources);
      applyCalendarExceptions(project, document.path("calendars"));
      project.recalculate();
      project.save(out.toString(), SaveFileFormat.Mpp);
    } catch (IOException ex) {
      throw ex;
    } catch (RuntimeException ex) {
      throw new IOException("Aspose.Tasks could not write the .mpp file: " + ex, ex);
    }
  }

  // ---------------------------------------------------------------- project

  private static void applyProject(Project project, JsonNode p) {
    putString(project, Prj.NAME, text(p, "name"));
    putString(project, Prj.TITLE, text(p, "title"));
    putString(project, Prj.SUBJECT, text(p, "subject"));
    putString(project, Prj.AUTHOR, text(p, "author"));
    putString(project, Prj.COMPANY, text(p, "company"));
    putString(project, Prj.MANAGER, text(p, "manager"));
    putString(project, Prj.COMMENTS, text(p, "comments"));
    Date start = date(text(p, "startDate"));
    if (start != null) {
      project.set(Prj.START_DATE, start);
    }
    Date finish = date(text(p, "finishDate"));
    if (finish != null) {
      project.set(Prj.FINISH_DATE, finish);
    }
    Date status = date(text(p, "statusDate"));
    if (status != null) {
      project.set(Prj.STATUS_DATE, status);
    }
    if (p.hasNonNull("currencySymbol")) {
      project.set(Prj.CURRENCY_SYMBOL, p.get("currencySymbol").asText());
    }
    if (p.hasNonNull("currencyCode")) {
      project.set(Prj.CURRENCY_CODE, p.get("currencyCode").asText());
    }
    if (p.hasNonNull("currencyDigits")) {
      project.set(Prj.CURRENCY_DIGITS, Integer.valueOf(p.get("currencyDigits").asInt()));
    }
    if (p.hasNonNull("minutesPerDay")) {
      project.set(Prj.MINUTES_PER_DAY, Integer.valueOf(p.get("minutesPerDay").asInt()));
    }
    if (p.hasNonNull("minutesPerWeek")) {
      project.set(Prj.MINUTES_PER_WEEK, Integer.valueOf(p.get("minutesPerWeek").asInt()));
    }
    if (p.hasNonNull("daysPerMonth")) {
      project.set(Prj.DAYS_PER_MONTH, Integer.valueOf(p.get("daysPerMonth").asInt()));
    }
    project.set(Prj.DEFAULT_TASK_TYPE, taskType(text(p, "defaultTaskType")));
    project.set(Prj.DURATION_FORMAT, timeUnit(text(p, "defaultDurationUnit")));
    project.set(Prj.WORK_FORMAT, timeUnit(text(p, "defaultWorkUnit")));
  }

  // ---------------------------------------------------------------- resources

  private static Map<Integer, Resource> applyResources(Project project, JsonNode resources) {
    Map<Integer, Resource> byUid = new HashMap<>();
    for (Resource r : project.getResources()) {
      Integer uid = r.get(Rsc.UID);
      if (uid != null) {
        byUid.put(uid, r);
      }
    }
    Set<Integer> keep = new HashSet<>();
    for (JsonNode n : resources) {
      Integer uid = integer(n, "uid");
      Resource r = uid == null ? null : byUid.get(uid);
      if (r == null) {
        r = project.getResources().add(text(n, "name"));
        if (uid != null) {
          r.set(Rsc.UID, uid);
        }
        uid = r.get(Rsc.UID);
        byUid.put(uid, r);
      } else {
        r.set(Rsc.NAME, text(n, "name"));
      }
      keep.add(uid);
      r.set(Rsc.TYPE, resourceType(text(n, "type")));
      putString(r, Rsc.INITIALS, text(n, "initials"));
      putString(r, Rsc.EMAIL_ADDRESS, text(n, "email"));
      putString(r, Rsc.GROUP, text(n, "group"));
      putString(r, Rsc.CODE, text(n, "code"));
      putString(r, Rsc.MATERIAL_LABEL, text(n, "materialLabel"));
      if (n.hasNonNull("maxUnits")) {
        r.set(Rsc.MAX_UNITS, Double.valueOf(n.get("maxUnits").asDouble() / 100.0));
      }
      r.set(Rsc.IS_GENERIC, Boolean.valueOf(n.path("generic").asBoolean(false)));
      r.set(Rsc.IS_INACTIVE, Boolean.valueOf(!n.path("active").asBoolean(true)));
      putString(r, Rsc.NOTES_TEXT, text(n, "notes"));
      JsonNode tables = n.path("costRateTables");
      if (tables.isArray() && tables.size() > 0 && tables.get(0).isArray() && tables.get(0).size() > 0) {
        JsonNode first = tables.get(0).get(0);
        r.set(Rsc.STANDARD_RATE, java.math.BigDecimal.valueOf(first.path("standardRate").asDouble(0)));
        r.set(Rsc.OVERTIME_RATE, java.math.BigDecimal.valueOf(first.path("overtimeRate").asDouble(0)));
        r.set(Rsc.COST_PER_USE, java.math.BigDecimal.valueOf(first.path("costPerUse").asDouble(0)));
      }
    }
    // Resources deleted in the document disappear from the file.
    for (Iterator<Map.Entry<Integer, Resource>> it = byUid.entrySet().iterator(); it.hasNext(); ) {
      Map.Entry<Integer, Resource> e = it.next();
      if (!keep.contains(e.getKey()) && e.getKey() != 0) {
        e.getValue().delete();
        it.remove();
      }
    }
    return byUid;
  }

  // ---------------------------------------------------------------- tasks

  private static Map<Integer, Task> applyTasks(Project project, JsonNode tasks) {
    Map<Integer, Task> byUid = new HashMap<>();
    for (Task t : project.getRootTask().selectAllChildTasks()) {
      Integer uid = t.get(Tsk.UID);
      if (uid != null) {
        byUid.put(uid, t);
      }
    }
    Task root = project.getRootTask();
    byUid.put(0, root);
    Set<Integer> keep = new HashSet<>();
    keep.add(0);
    for (JsonNode n : tasks) {
      Integer uid = integer(n, "uid");
      if (uid == null) {
        continue;
      }
      if (uid == 0) {
        putString(root, Tsk.NAME, text(n, "name"));
        continue;
      }
      Integer parentUid = integer(n, "parentUid");
      Task parent = parentUid == null ? root : byUid.getOrDefault(parentUid, root);
      Task t = byUid.get(uid);
      if (t == null) {
        t = parent.getChildren().add(n.path("blank").asBoolean(false) ? "" : n.path("name").asText(""));
        t.set(Tsk.UID, uid);
        byUid.put(uid, t);
      } else {
        t.set(Tsk.NAME, n.path("name").asText(""));
        if (t.getParentTask() != parent) {
          t.getParentTask().getChildren().remove(t);
          parent.getChildren().add(t);
        }
      }
      keep.add(uid);
      if (n.path("blank").asBoolean(false)) {
        t.set(Tsk.IS_NULL, Boolean.TRUE);
        continue;
      }
      Integer id = integer(n, "id");
      if (id != null) {
        t.set(Tsk.ID, id);
      }
      putString(t, Tsk.WBS, text(n, "wbs"));
      t.set(Tsk.IS_MILESTONE, Boolean.valueOf(n.path("milestone").asBoolean(false)));
      t.set(Tsk.IS_ACTIVE, Boolean.valueOf(n.path("active").asBoolean(true)));
      t.set(Tsk.IS_MANUAL, Boolean.valueOf("manual".equals(text(n, "mode"))));
      t.set(Tsk.TYPE, taskType(text(n, "type")));
      t.set(Tsk.IS_EFFORT_DRIVEN, Boolean.valueOf(n.path("effortDriven").asBoolean(false)));
      t.set(Tsk.IS_ESTIMATED, Boolean.valueOf(n.path("estimated").asBoolean(false)));
      JsonNode duration = n.get("duration");
      if (duration != null && duration.isObject()) {
        t.set(Tsk.DURATION, project.getDuration(duration.path("minutes").asDouble(0), TimeUnitType.Minute));
        t.set(Tsk.DURATION_FORMAT, timeUnit(text(duration, "unit")));
      }
      Date start = date(text(n, "start"));
      if (start != null) {
        t.set(Tsk.START, start);
      }
      Date finish = date(text(n, "finish"));
      if (finish != null) {
        t.set(Tsk.FINISH, finish);
      }
      t.set(Tsk.CONSTRAINT_TYPE, constraintType(text(n, "constraintType")));
      Date constraintDate = date(text(n, "constraintDate"));
      if (constraintDate != null) {
        t.set(Tsk.CONSTRAINT_DATE, constraintDate);
      }
      Date deadline = date(text(n, "deadline"));
      if (deadline != null) {
        t.set(Tsk.DEADLINE, deadline);
      }
      t.set(Tsk.PERCENT_COMPLETE, Integer.valueOf((int) Math.round(n.path("percentComplete").asDouble(0))));
      Date actualStart = date(text(n, "actualStart"));
      if (actualStart != null) {
        t.set(Tsk.ACTUAL_START, actualStart);
      }
      Date actualFinish = date(text(n, "actualFinish"));
      if (actualFinish != null) {
        t.set(Tsk.ACTUAL_FINISH, actualFinish);
      }
      JsonNode work = n.get("work");
      if (work != null && work.isObject()) {
        t.set(Tsk.WORK, project.getDuration(work.path("minutes").asDouble(0), TimeUnitType.Minute));
      }
      if (n.hasNonNull("fixedCost")) {
        t.set(Tsk.FIXED_COST, Double.valueOf(n.get("fixedCost").asDouble()));
      }
      t.set(Tsk.PRIORITY, Integer.valueOf(n.path("priority").asInt(500)));
      putString(t, Tsk.NOTES_TEXT, text(n, "notes"));
      JsonNode hyperlink = n.get("hyperlink");
      if (hyperlink != null && hyperlink.isObject()) {
        putString(t, Tsk.HYPERLINK, text(hyperlink, "text"));
        putString(t, Tsk.HYPERLINK_ADDRESS, text(hyperlink, "address"));
        putString(t, Tsk.HYPERLINK_SUB_ADDRESS, text(hyperlink, "subAddress"));
      }
      applyTaskCustomText(project, t, n.path("custom").path("text"));
    }
    for (Iterator<Map.Entry<Integer, Task>> it = byUid.entrySet().iterator(); it.hasNext(); ) {
      Map.Entry<Integer, Task> e = it.next();
      if (!keep.contains(e.getKey())) {
        e.getValue().delete();
        it.remove();
      }
    }
    return byUid;
  }

  /** Text1..Text30 go through Aspose extended attributes keyed by the built-in field id. */
  private static void applyTaskCustomText(Project project, Task task, JsonNode texts) {
    if (!texts.isObject()) {
      return;
    }
    Iterator<Map.Entry<String, JsonNode>> it = texts.fields();
    while (it.hasNext()) {
      Map.Entry<String, JsonNode> e = it.next();
      int index;
      try {
        index = Integer.parseInt(e.getKey());
      } catch (NumberFormatException ex) {
        continue;
      }
      if (index < 1 || index > 30) {
        continue;
      }
      com.aspose.tasks.ExtendedAttributeTask fieldId =
          com.aspose.tasks.ExtendedAttributeTask.valueOf("Text" + index);
      com.aspose.tasks.ExtendedAttributeDefinition definition = null;
      for (com.aspose.tasks.ExtendedAttributeDefinition d : project.getExtendedAttributes()) {
        if (d.getFieldId() != null && d.getFieldId().equals(String.valueOf(fieldId.getValue()))) {
          definition = d;
          break;
        }
      }
      if (definition == null) {
        definition =
            com.aspose.tasks.ExtendedAttributeDefinition.createTaskDefinition(fieldId, "Text" + index);
        project.getExtendedAttributes().add(definition);
      }
      com.aspose.tasks.ExtendedAttribute attribute = null;
      for (com.aspose.tasks.ExtendedAttribute a : task.getExtendedAttributes()) {
        if (a.getFieldId().equals(definition.getFieldId())) {
          attribute = a;
          break;
        }
      }
      if (attribute == null) {
        attribute = definition.createExtendedAttribute();
        task.getExtendedAttributes().add(attribute);
      }
      attribute.setTextValue(e.getValue().asText());
    }
  }

  // ---------------------------------------------------------------- relations

  private static void applyRelations(Project project, JsonNode relations, Map<Integer, Task> tasks) {
    project.getTaskLinks().clear();
    for (JsonNode r : relations) {
      Task pred = tasks.get(integer(r, "predecessorUid"));
      Task succ = tasks.get(integer(r, "successorUid"));
      if (pred == null || succ == null || pred == succ) {
        continue;
      }
      TaskLink link = project.getTaskLinks().add(pred, succ, linkType(text(r, "type")));
      JsonNode lag = r.get("lag");
      if (lag != null && lag.isObject()) {
        // Aspose stores lag in tenths of a minute.
        link.setLinkLag((int) Math.round(lag.path("minutes").asDouble(0) * 10));
        link.setLagFormat(timeUnit(text(lag, "unit")));
      }
    }
  }

  // ---------------------------------------------------------------- assignments

  private static void applyAssignments(
      Project project, JsonNode assignments, Map<Integer, Task> tasks, Map<Integer, Resource> resources) {
    for (ResourceAssignment existing : project.getResourceAssignments().toList()) {
      existing.delete();
    }
    for (JsonNode a : assignments) {
      Task task = tasks.get(integer(a, "taskUid"));
      Resource resource = resources.get(integer(a, "resourceUid"));
      if (task == null || resource == null) {
        continue;
      }
      ResourceAssignment assignment =
          project.getResourceAssignments().add(task, resource, a.path("units").asDouble(100) / 100.0);
      JsonNode work = a.get("work");
      if (work != null && work.isObject()) {
        assignment.set(
            com.aspose.tasks.Asn.WORK, project.getDuration(work.path("minutes").asDouble(0), TimeUnitType.Minute));
      }
      Date start = date(text(a, "start"));
      if (start != null) {
        assignment.set(com.aspose.tasks.Asn.START, start);
      }
      Date finish = date(text(a, "finish"));
      if (finish != null) {
        assignment.set(com.aspose.tasks.Asn.FINISH, finish);
      }
      putString(assignment, com.aspose.tasks.Asn.NOTES_TEXT, text(a, "notes"));
    }
  }

  // ---------------------------------------------------------------- calendars

  /** Only exceptions of calendars that already exist (matched by name) are synchronised. */
  private static void applyCalendarExceptions(Project project, JsonNode calendars) {
    for (JsonNode c : calendars) {
      String name = text(c, "name");
      if (name == null) {
        continue;
      }
      com.aspose.tasks.Calendar calendar = project.getCalendars().getByName(name);
      if (calendar == null) {
        continue;
      }
      calendar.getExceptions().clear();
      for (JsonNode e : c.path("exceptions")) {
        Date from = date(text(e, "from") + "T00:00:00");
        Date to = date(text(e, "to") + "T23:59:59");
        if (from == null || to == null) {
          continue;
        }
        CalendarException exception = new CalendarException();
        exception.setName(text(e, "name"));
        exception.setFromDate(from);
        exception.setToDate(to);
        boolean working = e.path("working").asBoolean(false);
        exception.setDayWorking(working);
        if (working) {
          for (JsonNode h : e.path("hours")) {
            Date f = date(text(e, "from") + "T" + text(h, "from") + ":00");
            Date t = date(text(e, "from") + "T" + ("24:00".equals(text(h, "to")) ? "23:59" : text(h, "to")) + ":00");
            if (f != null && t != null) {
              exception.getWorkingTimes().add(new WorkingTime(f, t));
            }
          }
        }
        calendar.getExceptions().add(exception);
      }
    }
  }

  // ---------------------------------------------------------------- helpers

  private static <T> void putString(com.aspose.tasks.IContainer<T> container, com.aspose.tasks.Key<String, T> key, String value) {
    if (value != null) {
      container.set(key, value);
    }
  }

  private static int taskType(String code) {
    if (code == null) {
      return TaskType.FixedUnits;
    }
    switch (code) {
      case "fixedDuration":
        return TaskType.FixedDuration;
      case "fixedWork":
        return TaskType.FixedWork;
      default:
        return TaskType.FixedUnits;
    }
  }

  private static int resourceType(String code) {
    if (code == null) {
      return ResourceType.Work;
    }
    switch (code) {
      case "material":
        return ResourceType.Material;
      case "cost":
        return ResourceType.Cost;
      default:
        return ResourceType.Work;
    }
  }

  private static int constraintType(String code) {
    if (code == null) {
      return ConstraintType.AsSoonAsPossible;
    }
    switch (code) {
      case "asLateAsPossible":
        return ConstraintType.AsLateAsPossible;
      case "mustStartOn":
        return ConstraintType.MustStartOn;
      case "mustFinishOn":
        return ConstraintType.MustFinishOn;
      case "startNoEarlierThan":
        return ConstraintType.StartNoEarlierThan;
      case "startNoLaterThan":
        return ConstraintType.StartNoLaterThan;
      case "finishNoEarlierThan":
        return ConstraintType.FinishNoEarlierThan;
      case "finishNoLaterThan":
        return ConstraintType.FinishNoLaterThan;
      default:
        return ConstraintType.AsSoonAsPossible;
    }
  }

  private static int linkType(String code) {
    if (code == null) {
      return TaskLinkType.FinishToStart;
    }
    switch (code.toUpperCase(Locale.ROOT)) {
      case "SS":
        return TaskLinkType.StartToStart;
      case "FF":
        return TaskLinkType.FinishToFinish;
      case "SF":
        return TaskLinkType.StartToFinish;
      default:
        return TaskLinkType.FinishToStart;
    }
  }

  private static int timeUnit(String code) {
    if (code == null) {
      return TimeUnitType.Day;
    }
    switch (code) {
      case "m":
        return TimeUnitType.Minute;
      case "h":
        return TimeUnitType.Hour;
      case "w":
        return TimeUnitType.Week;
      case "mo":
        return TimeUnitType.Month;
      case "y":
        return TimeUnitType.Year;
      case "em":
        return TimeUnitType.ElapsedMinute;
      case "eh":
        return TimeUnitType.ElapsedHour;
      case "ed":
        return TimeUnitType.ElapsedDay;
      case "ew":
        return TimeUnitType.ElapsedWeek;
      case "emo":
        return TimeUnitType.ElapsedMonth;
      case "ey":
        return TimeUnitType.ElapsedYear;
      case "%":
        return TimeUnitType.Percent;
      case "e%":
        return TimeUnitType.ElapsedPercent;
      default:
        return TimeUnitType.Day;
    }
  }

  private static String text(JsonNode node, String field) {
    JsonNode v = node == null ? null : node.get(field);
    return v == null || v.isNull() ? null : v.asText();
  }

  private static Integer integer(JsonNode node, String field) {
    JsonNode v = node == null ? null : node.get(field);
    return v == null || v.isNull() || !v.isNumber() ? null : Integer.valueOf(v.asInt());
  }

  /** Wall-clock document date → java.util.Date in the default zone (Aspose uses Date). */
  private static Date date(String s) {
    if (s == null || s.length() < 19) {
      return null;
    }
    try {
      LocalDateTime ldt = LocalDateTime.parse(s.substring(0, 19), DATE_TIME);
      return Date.from(ldt.atZone(ZoneId.systemDefault()).toInstant());
    } catch (RuntimeException ex) {
      return null;
    }
  }
}
