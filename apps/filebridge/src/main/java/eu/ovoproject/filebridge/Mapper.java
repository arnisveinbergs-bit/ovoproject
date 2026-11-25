package eu.ovoproject.filebridge;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.IntFunction;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.mpxj.AccrueType;
import org.mpxj.ConstraintType;
import org.mpxj.CostRateTable;
import org.mpxj.CostRateTableEntry;
import org.mpxj.CurrencySymbolPosition;
import org.mpxj.CustomField;
import org.mpxj.CustomFieldLookupTable;
import org.mpxj.DayType;
import org.mpxj.Duration;
import org.mpxj.FieldType;
import org.mpxj.FieldTypeClass;
import org.mpxj.LocalDateRange;
import org.mpxj.LocalTimeRange;
import org.mpxj.Priority;
import org.mpxj.ProjectCalendar;
import org.mpxj.ProjectCalendarDays;
import org.mpxj.ProjectCalendarException;
import org.mpxj.ProjectCalendarHours;
import org.mpxj.ProjectCalendarWeek;
import org.mpxj.ProjectFile;
import org.mpxj.ProjectProperties;
import org.mpxj.Rate;
import org.mpxj.RecurringData;
import org.mpxj.Relation;
import org.mpxj.RelationType;
import org.mpxj.Resource;
import org.mpxj.ResourceAssignment;
import org.mpxj.ResourceType;
import org.mpxj.ScheduleFrom;
import org.mpxj.Task;
import org.mpxj.TaskMode;
import org.mpxj.TaskType;
import org.mpxj.TimeUnit;
import org.mpxj.WorkContour;
import org.mpxj.common.LocalDateTimeHelper;
import org.mpxj.mpp.CustomFieldValueItem;

/**
 * Converts an MPXJ {@link ProjectFile} into a Jackson tree that matches the OvoProject
 * {@code ProjectDocumentSchema} (see packages/core/src/model/*.ts).
 */
public final class Mapper {

  public static final int FORMAT_VERSION = 1;

  private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss");
  private static final DateTimeFormatter DATE = DateTimeFormatter.ISO_LOCAL_DATE;
  private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm");

  private static final Pattern CUSTOM_FIELD_NAME =
      Pattern.compile("^(TEXT|NUMBER|DATE|FLAG|COST|DURATION|START|FINISH|OUTLINE_CODE)(\\d+)$");

  private final ProjectFile file;
  private final ProjectProperties props;
  /** Names of the custom fields (TEXT1, NUMBER3, ...) that carry a non-default value somewhere. */
  private final Set<String> populatedTaskFields;
  private final Set<String> populatedResourceFields;
  private final Set<String> populatedAssignmentFields;

  private Mapper(ProjectFile file) {
    this.file = file;
    this.props = file.getProjectProperties();
    this.populatedTaskFields = fieldNames(file.getTasks().getPopulatedFields());
    this.populatedResourceFields = fieldNames(file.getResources().getPopulatedFields());
    this.populatedAssignmentFields = fieldNames(file.getResourceAssignments().getPopulatedFields());
  }

  private static Set<String> fieldNames(Set<FieldType> fields) {
    Set<String> names = new HashSet<>();
    if (fields != null) {
      for (FieldType f : fields) {
        names.add(f.name());
      }
    }
    return names;
  }

  /**
   * Maps a project file to the document tree.
   *
   * @param file the project read by MPXJ
   * @param format source format code ("mpp", "mpt", "mspdi", "mpx")
   * @param path source path reported in {@code source.path} (may be null)
   */
  public static ObjectNode toDocument(ProjectFile file, String format, String path) {
    return new Mapper(file).document(format, path);
  }

  /** Derives the schema's source format code from a file name (extension) and MPXJ's file type. */
  public static String sourceFormat(String fileName, ProjectFile file) {
    String ext = extension(fileName);
    switch (ext) {
      case "mpp":
        return "mpp";
      case "mpt":
        return "mpt";
      case "mpx":
        return "mpx";
      case "xml":
        return "mspdi";
      default:
        break;
    }
    String type = file == null ? null : file.getProjectProperties().getFileType();
    if (type != null) {
      String t = type.toUpperCase(Locale.ROOT);
      if (t.contains("MSPDI") || t.contains("XML")) {
        return "mspdi";
      }
      if (t.contains("MPX")) {
        return "mpx";
      }
      if (t.contains("MPT")) {
        return "mpt";
      }
    }
    return "mpp";
  }

  /** Lower-case file extension without the dot, or "" when there is none. */
  public static String extension(String fileName) {
    if (fileName == null) {
      return "";
    }
    String name = fileName.replace('\\', '/');
    int slash = name.lastIndexOf('/');
    if (slash >= 0) {
      name = name.substring(slash + 1);
    }
    int dot = name.lastIndexOf('.');
    return dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
  }

  // ---------------------------------------------------------------- document

  private ObjectNode document(String format, String path) {
    ObjectNode doc = Json.object();
    doc.put("formatVersion", FORMAT_VERSION);
    ObjectNode source = doc.putObject("source");
    source.put("format", format);
    Json.putString(source, "path", path);
    doc.set("project", project());

    List<Task> tasks = orderedTasks();
    ArrayNode taskArray = doc.putArray("tasks");
    for (Task t : tasks) {
      taskArray.add(task(t));
    }
    doc.set("relations", relations(tasks));

    List<Resource> resources = orderedResources();
    ArrayNode resourceArray = doc.putArray("resources");
    for (Resource r : resources) {
      resourceArray.add(resource(r));
    }
    doc.set("assignments", assignments());
    doc.set("calendars", calendars(resources));
    doc.set("customFields", customFields());
    return doc;
  }

  // ---------------------------------------------------------------- project

  private ObjectNode project() {
    ObjectNode p = Json.object();
    Json.putString(p, "name", props.getName());
    Json.putString(p, "title", props.getProjectTitle());
    Json.putString(p, "subject", props.getSubject());
    Json.putString(p, "author", props.getAuthor());
    Json.putString(p, "company", props.getCompany());
    Json.putString(p, "manager", props.getManager());
    Json.putString(p, "comments", props.getComments());
    Json.putString(p, "guid", uuid(props.getGUID()));

    Json.putString(p, "startDate", dateTime(props.getStartDate()));
    Json.putString(p, "finishDate", dateTime(props.getFinishDate()));
    Json.putString(p, "statusDate", dateTime(props.getStatusDate()));
    // MPXJ substitutes LocalDateTime.now() when the file carries no current date; that is not file content.
    p.putNull("currentDate");
    p.put("scheduleFrom", props.getScheduleFrom() == ScheduleFrom.FINISH ? "finish" : "start");

    Integer defaultCalendarUid = null;
    ProjectCalendar defaultCalendar = props.getDefaultCalendar();
    if (defaultCalendar != null) {
      defaultCalendarUid = defaultCalendar.getUniqueID();
    }
    if (defaultCalendarUid == null) {
      defaultCalendarUid = props.getDefaultCalendarUniqueID();
    }
    Json.putInteger(p, "defaultCalendarUid", defaultCalendarUid);

    // Currency: omit missing values so the schema defaults (EUR) apply only when the file has none.
    if (props.getCurrencySymbol() != null && !props.getCurrencySymbol().isEmpty()) {
      p.put("currencySymbol", props.getCurrencySymbol());
    }
    if (props.getCurrencyCode() != null && !props.getCurrencyCode().isEmpty()) {
      p.put("currencyCode", props.getCurrencyCode());
    }
    if (props.getCurrencyDigits() != null) {
      p.put("currencyDigits", props.getCurrencyDigits().intValue());
    }
    p.put("currencySymbolPosition", symbolPosition(props.getSymbolPosition()));

    p.put("weekStartDay", weekDay(props.getWeekStartDay() == null ? DayOfWeek.MONDAY : props.getWeekStartDay()));
    int fiscal = props.getFiscalYearStartMonth() == null ? 1 : props.getFiscalYearStartMonth().intValue();
    p.put("fiscalYearStartMonth", Math.max(1, Math.min(12, fiscal)));
    p.put("minutesPerDay", props.getMinutesPerDay() == null ? 480 : props.getMinutesPerDay().intValue());
    p.put("minutesPerWeek", props.getMinutesPerWeek() == null ? 2400 : props.getMinutesPerWeek().intValue());
    p.put("daysPerMonth", props.getDaysPerMonth() == null ? 20 : props.getDaysPerMonth().intValue());
    p.put("defaultStartTime", props.getDefaultStartTime() == null ? "08:00" : time(props.getDefaultStartTime(), false));
    p.put("defaultFinishTime", props.getDefaultEndTime() == null ? "17:00" : time(props.getDefaultEndTime(), true));

    p.put("defaultTaskType", taskType(props.getDefaultTaskType()));
    p.put("defaultDurationUnit", unitCode(props.getDefaultDurationUnits(), "d"));
    p.put("defaultWorkUnit", unitCode(props.getDefaultWorkUnits(), "h"));
    p.put("newTasksEffortDriven", props.getNewTasksEffortDriven());
    p.put("newTasksAreManual", props.getNewTasksAreManual());
    p.put("newTasksEstimated", props.getNewTasksEstimated());
    p.put("honorConstraints", props.getHonorConstraints());
    Duration slackLimit = props.getCriticalSlackLimit();
    double slackDays = 0;
    if (slackLimit != null) {
      if (slackLimit.getUnits() == TimeUnit.DAYS) {
        slackDays = slackLimit.getDuration();
      } else {
        slackDays = minutes(slackLimit) / Math.max(1, p.get("minutesPerDay").asDouble());
      }
    }
    p.put("criticalSlackLimitDays", Json.finite(slackDays, 0));
    p.put("multipleCriticalPaths", props.getMultipleCriticalPaths());
    p.put("splitsInProgress", props.getSplitInProgressTasks());
    p.put("autoLink", props.getAutolink());

    p.put("defaultStandardRate", rateAmount(props.getDefaultStandardRate()));
    p.put("defaultOvertimeRate", rateAmount(props.getDefaultOvertimeRate()));

    ObjectNode baselineDates = p.putObject("baselineDates");
    if (props.getBaselineDate() != null) {
      baselineDates.put("0", dateTime(props.getBaselineDate()));
    }
    for (int i = 1; i <= 10; i++) {
      LocalDateTime d = props.getBaselineDate(i);
      if (d != null) {
        baselineDates.put(String.valueOf(i), dateTime(d));
      }
    }

    Json.putString(p, "createdAt", dateTime(props.getCreationDate()));
    Json.putString(p, "lastSavedAt", dateTime(props.getLastSaved()));
    Json.putString(p, "sourceApplication", sourceApplication());
    p.set("custom", emptyCustom());
    return p;
  }

  private String sourceApplication() {
    String name = props.getFullApplicationName();
    Integer version = props.getApplicationVersion();
    if (name == null || name.isBlank()) {
      name = props.getShortApplicationName();
    }
    if (name == null || name.isBlank()) {
      name = props.getFileApplication();
    }
    if (name == null || name.isBlank()) {
      return null;
    }
    name = name.trim();
    if (version != null && !name.contains(String.valueOf(version))) {
      return name + " " + version;
    }
    return name;
  }

  private static int symbolPosition(CurrencySymbolPosition position) {
    // Schema uses the MSPDI values: 0 = before, 1 = after, 2 = before with space, 3 = after with space.
    if (position == null) {
      return 1;
    }
    switch (position) {
      case BEFORE:
        return 0;
      case AFTER:
        return 1;
      case BEFORE_WITH_SPACE:
        return 2;
      case AFTER_WITH_SPACE:
        return 3;
      default:
        return 1;
    }
  }

  // ---------------------------------------------------------------- tasks

  private List<Task> orderedTasks() {
    List<Task> tasks = new ArrayList<>();
    for (Task t : file.getTasks()) {
      if (t.getUniqueID() != null) {
        tasks.add(t);
      }
    }
    tasks.sort(Comparator.comparing(Task::getID, Comparator.nullsLast(Comparator.naturalOrder())));
    return tasks;
  }

  private ObjectNode task(Task t) {
    ObjectNode n = Json.object();
    int uid = t.getUniqueID().intValue();
    n.put("uid", uid);
    n.put("id", t.getID() == null ? uid : t.getID().intValue());
    Json.putString(n, "guid", uuid(t.getGUID()));
    boolean blank = t.getName() == null;
    n.put("name", blank ? "" : t.getName());
    n.put("blank", blank);

    Integer level = t.getOutlineLevel();
    int outlineLevel;
    if (level == null) {
      outlineLevel = uid == 0 ? 0 : 1;
    } else {
      outlineLevel = Math.max(uid == 0 ? 0 : (blank ? 1 : 0), level.intValue());
    }
    n.put("outlineLevel", outlineLevel);
    Json.putString(n, "outlineNumber", t.getOutlineNumber());
    Json.putString(n, "wbs", t.getWBS());
    Task parent = t.getParentTask();
    Json.putInteger(n, "parentUid", parent == null ? null : parent.getUniqueID());
    n.put("summary", t.getSummary());
    n.put("expanded", t.getExpanded());

    n.put("milestone", t.getMilestone());
    n.put("active", t.getActive());
    n.put("mode", t.getTaskMode() == TaskMode.MANUALLY_SCHEDULED ? "manual" : "auto");
    n.put("type", taskType(t.getType()));
    n.put("effortDriven", t.getEffortDriven());
    n.put("estimated", t.getEstimated());
    n.put("recurring", t.getRecurring());

    n.set("duration", duration(t.getDuration()));
    Json.putString(n, "start", dateTime(t.getStart()));
    Json.putString(n, "finish", dateTime(t.getFinish()));
    Json.putString(n, "earlyStart", dateTime(t.getEarlyStart()));
    Json.putString(n, "earlyFinish", dateTime(t.getEarlyFinish()));
    Json.putString(n, "lateStart", dateTime(t.getLateStart()));
    Json.putString(n, "lateFinish", dateTime(t.getLateFinish()));
    n.set("startSlack", duration(t.getStartSlack()));
    n.set("finishSlack", duration(t.getFinishSlack()));
    n.set("totalSlack", duration(t.getTotalSlack()));
    n.set("freeSlack", duration(t.getFreeSlack()));
    n.put("critical", t.getCritical());

    n.put("constraintType", constraintType(t.getConstraintType()));
    Json.putString(n, "constraintDate", dateTime(t.getConstraintDate()));
    Json.putString(n, "deadline", dateTime(t.getDeadline()));
    ProjectCalendar calendar = t.getCalendar();
    Json.putInteger(n, "calendarUid", calendar == null ? null : calendar.getUniqueID());

    n.put("percentComplete", percent(t.getPercentageComplete()));
    n.put("percentWorkComplete", percent(t.getPercentageWorkComplete()));
    Json.putString(n, "actualStart", dateTime(t.getActualStart()));
    Json.putString(n, "actualFinish", dateTime(t.getActualFinish()));
    n.set("actualDuration", duration(t.getActualDuration()));
    n.set("remainingDuration", duration(t.getRemainingDuration()));
    Json.putString(n, "stop", dateTime(t.getStop()));
    Json.putString(n, "resume", dateTime(t.getResume()));

    n.set("work", duration(t.getWork()));
    n.set("actualWork", duration(t.getActualWork()));
    n.set("remainingWork", duration(t.getRemainingWork()));
    Json.putNumber(n, "cost", t.getCost());
    Json.putNumber(n, "actualCost", t.getActualCost());
    Json.putNumber(n, "remainingCost", t.getRemainingCost());
    Json.putNumber(n, "fixedCost", t.getFixedCost());
    n.put("fixedCostAccrual", accrue(t.getFixedCostAccrual()));

    n.put("priority", priority(t.getPriority()));
    Json.putString(n, "notes", emptyToNull(t.getNotes()));
    n.set("hyperlink", hyperlink(t.getHyperlink(), t.getHyperlinkAddress(), t.getHyperlinkSubAddress()));
    Json.putString(n, "createdAt", dateTime(t.getCreateDate()));

    n.set("baselines", taskBaselines(t));
    n.set(
        "custom",
        custom(
            populatedTaskFields,
            t::getText,
            t::getNumber,
            t::getDate,
            t::getFlag,
            t::getCost,
            t::getDuration,
            t::getStart,
            t::getFinish,
            t::getOutlineCode));
    return n;
  }

  private ObjectNode taskBaselines(Task t) {
    ObjectNode baselines = Json.object();
    addTaskBaseline(
        baselines,
        "0",
        t.getBaselineStart(),
        t.getBaselineFinish(),
        t.getBaselineDuration(),
        t.getBaselineWork(),
        t.getBaselineCost(),
        t.getBaselineFixedCost());
    for (int i = 1; i <= 10; i++) {
      addTaskBaseline(
          baselines,
          String.valueOf(i),
          t.getBaselineStart(i),
          t.getBaselineFinish(i),
          t.getBaselineDuration(i),
          t.getBaselineWork(i),
          t.getBaselineCost(i),
          t.getBaselineFixedCost(i));
    }
    return baselines;
  }

  private void addTaskBaseline(
      ObjectNode target,
      String key,
      LocalDateTime start,
      LocalDateTime finish,
      Duration duration,
      Duration work,
      Number cost,
      Number fixedCost) {
    if (start == null && finish == null && !isSet(duration) && !isSet(work) && !isSet(cost) && !isSet(fixedCost)) {
      return;
    }
    ObjectNode b = Json.object();
    Json.putString(b, "start", dateTime(start));
    Json.putString(b, "finish", dateTime(finish));
    b.set("duration", duration(duration));
    b.set("work", duration(work));
    Json.putNumber(b, "cost", cost);
    Json.putNumber(b, "fixedCost", fixedCost);
    target.set(key, b);
  }

  private static ObjectNode hyperlink(String text, String address, String subAddress) {
    text = emptyToNull(text);
    address = emptyToNull(address);
    subAddress = emptyToNull(subAddress);
    if (text == null && address == null && subAddress == null) {
      return null;
    }
    ObjectNode h = Json.object();
    Json.putString(h, "text", text);
    Json.putString(h, "address", address);
    Json.putString(h, "subAddress", subAddress);
    return h;
  }

  // ---------------------------------------------------------------- relations

  private ArrayNode relations(List<Task> tasks) {
    ArrayNode array = Json.array();
    for (Task t : tasks) {
      for (Relation r : t.getPredecessors()) {
        Task pred = r.getPredecessorTask();
        Task succ = r.getSuccessorTask();
        if (pred == null || succ == null || pred.getUniqueID() == null || succ.getUniqueID() == null) {
          continue;
        }
        ObjectNode n = Json.object();
        n.put("predecessorUid", pred.getUniqueID().intValue());
        n.put("successorUid", succ.getUniqueID().intValue());
        n.put("type", relationType(r.getType()));
        ObjectNode lag = duration(r.getLag());
        if (lag == null) {
          lag = Json.object();
          lag.put("minutes", 0.0);
          lag.put("unit", "d");
        }
        n.set("lag", lag);
        array.add(n);
      }
    }
    return array;
  }

  // ---------------------------------------------------------------- resources

  private List<Resource> orderedResources() {
    List<Resource> resources = new ArrayList<>();
    for (Resource r : file.getResources()) {
      if (r.getUniqueID() != null && r.getName() != null) {
        resources.add(r);
      }
    }
    resources.sort(Comparator.comparing(Resource::getID, Comparator.nullsLast(Comparator.naturalOrder())));
    return resources;
  }

  private ObjectNode resource(Resource r) {
    ObjectNode n = Json.object();
    int uid = r.getUniqueID().intValue();
    n.put("uid", uid);
    n.put("id", r.getID() == null ? uid : r.getID().intValue());
    Json.putString(n, "guid", uuid(r.getGUID()));
    n.put("name", r.getName());
    n.put("type", resourceType(r.getType()));
    Json.putString(n, "initials", emptyToNull(r.getInitials()));
    Json.putString(n, "email", emptyToNull(r.getEmailAddress()));
    Json.putString(n, "group", emptyToNull(r.getGroup()));
    Json.putString(n, "code", emptyToNull(r.getCode()));
    Json.putString(n, "materialLabel", emptyToNull(r.getMaterialLabel()));
    Json.putNumber(n, "maxUnits", r.getMaxUnits() == null ? Double.valueOf(100) : r.getMaxUnits());
    n.set("costRateTables", costRateTables(r));
    n.put("accrueAt", accrue(r.getAccrueAt()));
    Integer calendarUid = r.getCalendarUniqueID();
    if (calendarUid == null && r.getCalendar() != null) {
      calendarUid = r.getCalendar().getUniqueID();
    }
    Json.putInteger(n, "calendarUid", calendarUid);
    n.put("active", r.getActive());
    n.put("generic", r.getGeneric());
    Json.putString(n, "notes", emptyToNull(r.getNotes()));
    n.set("work", duration(r.getWork()));
    n.set("actualWork", duration(r.getActualWork()));
    n.set("remainingWork", duration(r.getRemainingWork()));
    Json.putNumber(n, "cost", r.getCost());
    n.put("overallocated", r.getOverAllocated());

    ObjectNode baselines = n.putObject("baselines");
    addWorkCostBaseline(baselines, "0", r.getBaselineWork(), r.getBaselineCost());
    for (int i = 1; i <= 10; i++) {
      addWorkCostBaseline(baselines, String.valueOf(i), r.getBaselineWork(i), r.getBaselineCost(i));
    }
    n.set(
        "custom",
        custom(
            populatedResourceFields,
            r::getText,
            r::getNumber,
            r::getDate,
            r::getFlag,
            r::getCost,
            r::getDuration,
            r::getStart,
            r::getFinish,
            r::getOutlineCode));
    return n;
  }

  private void addWorkCostBaseline(ObjectNode target, String key, Duration work, Number cost) {
    if (!isSet(work) && !isSet(cost)) {
      return;
    }
    ObjectNode b = Json.object();
    b.set("work", duration(work));
    Json.putNumber(b, "cost", cost);
    target.set(key, b);
  }

  /**
   * Cost rate tables A..E. Tables whose only entry is the MPXJ default (zero rates, open-ended
   * dates) are emitted as empty arrays; when all five are default the result is {@code []}.
   */
  private ArrayNode costRateTables(Resource r) {
    ArrayNode result = Json.array();
    boolean anyContent = false;
    for (int i = 0; i < 5; i++) {
      ArrayNode table = Json.array();
      CostRateTable crt = r.getCostRateTable(i);
      if (crt != null && !isDefaultTable(crt)) {
        for (CostRateTableEntry e : crt) {
          ObjectNode n = Json.object();
          LocalDateTime from = e.getStartDate();
          LocalDateTime to = e.getEndDate();
          Json.putString(n, "from", isStartOfTime(from) ? null : dateTime(from));
          Json.putString(n, "to", isEndOfTime(to) ? null : dateTime(to));
          n.put("standardRate", rateAmount(e.getStandardRate()));
          n.put("standardRateUnit", rateUnit(e.getStandardRate()));
          n.put("overtimeRate", rateAmount(e.getOvertimeRate()));
          n.put("overtimeRateUnit", rateUnit(e.getOvertimeRate()));
          n.put("costPerUse", Json.finite(e.getCostPerUse(), 0));
          table.add(n);
        }
        anyContent = true;
      }
      result.add(table);
    }
    return anyContent ? result : Json.array();
  }

  private static boolean isDefaultTable(CostRateTable table) {
    if (table.isEmpty()) {
      return true;
    }
    for (CostRateTableEntry e : table) {
      if (rateAmount(e.getStandardRate()) != 0
          || rateAmount(e.getOvertimeRate()) != 0
          || Json.finite(e.getCostPerUse(), 0) != 0
          || !isStartOfTime(e.getStartDate())
          || !isEndOfTime(e.getEndDate())) {
        return false;
      }
    }
    return true;
  }

  private static boolean isStartOfTime(LocalDateTime d) {
    return d == null || !d.isAfter(LocalDateTimeHelper.START_DATE_NA);
  }

  private static boolean isEndOfTime(LocalDateTime d) {
    return d == null || !d.isBefore(LocalDateTimeHelper.END_DATE_NA);
  }

  private static double rateAmount(Rate rate) {
    return rate == null ? 0 : Json.finite(rate.getAmount(), 0);
  }

  private static String rateUnit(Rate rate) {
    if (rate == null || rate.getUnits() == null) {
      return "h";
    }
    switch (rate.getUnits()) {
      case MINUTES:
      case ELAPSED_MINUTES:
        return "m";
      case HOURS:
      case ELAPSED_HOURS:
        return "h";
      case DAYS:
      case ELAPSED_DAYS:
        return "d";
      case WEEKS:
      case ELAPSED_WEEKS:
        return "w";
      case MONTHS:
      case ELAPSED_MONTHS:
        return "mo";
      case YEARS:
      case ELAPSED_YEARS:
        return "y";
      default:
        return "h";
    }
  }

  // ---------------------------------------------------------------- assignments

  private ArrayNode assignments() {
    List<ResourceAssignment> list = new ArrayList<>();
    for (ResourceAssignment a : file.getResourceAssignments()) {
      if (a.getTask() == null
          || a.getResource() == null
          || a.getTask().getUniqueID() == null
          || a.getResource().getUniqueID() == null
          || a.getResource().getName() == null) {
        continue;
      }
      list.add(a);
    }
    list.sort(
        Comparator.comparing(
            (ResourceAssignment a) -> a.getTask().getID(), Comparator.nullsLast(Comparator.naturalOrder()))
            .thenComparing(ResourceAssignment::getUniqueID, Comparator.nullsLast(Comparator.naturalOrder())));
    ArrayNode array = Json.array();
    int syntheticUid = -1;
    for (ResourceAssignment a : list) {
      ObjectNode n = Json.object();
      // MPXJ normally supplies a unique id; fall back to negative synthetic ids if a reader did not.
      n.put("uid", a.getUniqueID() == null ? syntheticUid-- : a.getUniqueID().intValue());
      Json.putString(n, "guid", uuid(a.getGUID()));
      n.put("taskUid", a.getTask().getUniqueID().intValue());
      n.put("resourceUid", a.getResource().getUniqueID().intValue());
      n.put("units", Json.finite(a.getUnits(), 100));
      n.set("work", duration(a.getWork()));
      n.set("actualWork", duration(a.getActualWork()));
      n.set("remainingWork", duration(a.getRemainingWork()));
      n.set("overtimeWork", duration(a.getOvertimeWork()));
      Json.putString(n, "start", dateTime(a.getStart()));
      Json.putString(n, "finish", dateTime(a.getFinish()));
      Json.putString(n, "actualStart", dateTime(a.getActualStart()));
      Json.putString(n, "actualFinish", dateTime(a.getActualFinish()));
      n.set("delay", duration(a.getDelay()));
      n.put("workContour", workContour(a.getWorkContour()));
      Json.putNumber(n, "cost", a.getCost());
      Json.putNumber(n, "actualCost", a.getActualCost());
      Json.putNumber(n, "remainingCost", a.getRemainingCost());
      n.put("costRateTable", Math.max(0, Math.min(4, a.getCostRateTableIndex())));
      Json.putString(n, "notes", emptyToNull(a.getNotes()));

      ObjectNode baselines = n.putObject("baselines");
      addAssignmentBaseline(
          baselines, "0", a.getBaselineStart(), a.getBaselineFinish(), a.getBaselineWork(), a.getBaselineCost());
      for (int i = 1; i <= 10; i++) {
        addAssignmentBaseline(
            baselines,
            String.valueOf(i),
            a.getBaselineStart(i),
            a.getBaselineFinish(i),
            a.getBaselineWork(i),
            a.getBaselineCost(i));
      }
      n.set(
          "custom",
          custom(
              populatedAssignmentFields,
              a::getText,
              a::getNumber,
              a::getDate,
              a::getFlag,
              a::getCost,
              a::getDuration,
              a::getStart,
              a::getFinish,
              null));
      array.add(n);
    }
    return array;
  }

  private void addAssignmentBaseline(
      ObjectNode target, String key, LocalDateTime start, LocalDateTime finish, Duration work, Number cost) {
    if (start == null && finish == null && !isSet(work) && !isSet(cost)) {
      return;
    }
    ObjectNode b = Json.object();
    Json.putString(b, "start", dateTime(start));
    Json.putString(b, "finish", dateTime(finish));
    b.set("work", duration(work));
    Json.putNumber(b, "cost", cost);
    target.set(key, b);
  }

  private static String workContour(WorkContour contour) {
    if (contour == null || contour.getName() == null) {
      return "flat";
    }
    switch (contour.getName().toUpperCase(Locale.ROOT)) {
      case "FLAT":
        return "flat";
      case "BACK_LOADED":
        return "backLoaded";
      case "FRONT_LOADED":
        return "frontLoaded";
      case "DOUBLE_PEAK":
        return "doublePeak";
      case "EARLY_PEAK":
        return "earlyPeak";
      case "LATE_PEAK":
        return "latePeak";
      case "BELL":
        return "bell";
      case "TURTLE":
        return "turtle";
      default:
        return "contoured";
    }
  }

  // ---------------------------------------------------------------- calendars

  private ArrayNode calendars(List<Resource> resources) {
    ArrayNode array = Json.array();
    for (ProjectCalendar c : file.getCalendars()) {
      if (c.getUniqueID() == null) {
        continue;
      }
      ObjectNode n = Json.object();
      n.put("uid", c.getUniqueID().intValue());
      Json.putString(n, "guid", uuid(c.getGUID()));
      n.put("name", c.getName() == null ? "" : c.getName());
      ProjectCalendar parent = c.getParent();
      Integer baseUid = parent == null ? c.getParentUniqueID() : parent.getUniqueID();
      Json.putInteger(n, "baseUid", baseUid);
      Json.putInteger(n, "resourceUid", owningResource(c, resources));
      n.set("days", days(c));

      ArrayNode exceptions = n.putArray("exceptions");
      for (ProjectCalendarException e : c.getCalendarExceptions()) {
        ObjectNode ex = exception(e);
        if (ex != null) {
          exceptions.add(ex);
        }
      }

      ArrayNode weeks = n.putArray("workWeeks");
      for (ProjectCalendarWeek w : c.getWorkWeeks()) {
        LocalDateRange range = w.getDateRange();
        if (range == null || range.getStart() == null) {
          continue;
        }
        ObjectNode wk = Json.object();
        Json.putString(wk, "name", emptyToNull(w.getName()));
        wk.put("from", date(range.getStart()));
        wk.put("to", date(range.getEnd() == null ? range.getStart() : range.getEnd()));
        wk.set("days", days(w));
        weeks.add(wk);
      }
      array.add(n);
    }
    return array;
  }

  private Integer owningResource(ProjectCalendar c, List<Resource> resources) {
    for (Resource r : c.getResources()) {
      if (r.getUniqueID() != null && r.getName() != null) {
        return r.getUniqueID();
      }
    }
    for (Resource r : resources) {
      if (Objects.equals(r.getCalendarUniqueID(), c.getUniqueID())) {
        return r.getUniqueID();
      }
      ProjectCalendar rc = r.getCalendar();
      if (rc != null && Objects.equals(rc.getUniqueID(), c.getUniqueID())) {
        return r.getUniqueID();
      }
    }
    return null;
  }

  private ArrayNode days(ProjectCalendarDays source) {
    ArrayNode days = Json.array();
    for (DayOfWeek day : DayOfWeek.values()) {
      ObjectNode d = Json.object();
      DayType type = source.getCalendarDayType(day);
      String code = dayType(type);
      d.put("type", code);
      ArrayNode hours = d.putArray("hours");
      if (!"default".equals(code)) {
        addHours(hours, source.getCalendarHours(day));
      }
      days.add(d);
    }
    return days;
  }

  private ObjectNode exception(ProjectCalendarException e) {
    LocalDate from = e.getFromDate();
    LocalDate to = e.getToDate();
    if (from == null && to == null) {
      return null;
    }
    if (from == null) {
      from = to;
    }
    if (to == null) {
      to = from;
    }
    ObjectNode n = Json.object();
    Json.putString(n, "name", emptyToNull(e.getName()));
    n.put("from", date(from));
    n.put("to", date(to));
    n.put("working", e.getWorking());
    addHours(n.putArray("hours"), e);
    n.set("recurrence", recurrence(e.getRecurring()));
    return n;
  }

  private static ObjectNode recurrence(RecurringData rd) {
    if (rd == null || rd.getRecurrenceType() == null) {
      return null;
    }
    ObjectNode n = Json.object();
    switch (rd.getRecurrenceType()) {
      case DAILY:
        n.put("type", "daily");
        break;
      case WEEKLY:
        n.put("type", "weekly");
        break;
      case MONTHLY:
        n.put("type", "monthly");
        break;
      case YEARLY:
        n.put("type", "yearly");
        break;
      default:
        return null;
    }
    int frequency = rd.getFrequency() == null ? 1 : rd.getFrequency().intValue();
    n.put("frequency", Math.max(1, frequency));
    if (rd.getRecurrenceType() == org.mpxj.RecurrenceType.WEEKLY) {
      ArrayNode weekDays = n.putArray("weekDays");
      for (DayOfWeek day : DayOfWeek.values()) {
        weekDays.add(rd.getWeeklyDay(day));
      }
    }
    if (rd.getRecurrenceType() == org.mpxj.RecurrenceType.MONTHLY
        || rd.getRecurrenceType() == org.mpxj.RecurrenceType.YEARLY) {
      if (rd.getRelative()) {
        // MPXJ stores the ordinal ("second", "last" = 5) in dayNumber and the weekday in dayOfWeek.
        if (rd.getDayNumber() != null) {
          n.put("ordinal", rd.getDayNumber().intValue());
        }
        if (rd.getDayOfWeek() != null) {
          n.put("weekDay", rd.getDayOfWeek().getValue() - 1);
        }
      } else if (rd.getDayNumber() != null) {
        n.put("dayNumber", rd.getDayNumber().intValue());
      }
      if (rd.getRecurrenceType() == org.mpxj.RecurrenceType.YEARLY && rd.getMonthNumber() != null) {
        n.put("monthNumber", rd.getMonthNumber().intValue());
      }
    }
    if (rd.getOccurrences() != null) {
      n.put("occurrences", rd.getOccurrences().intValue());
    }
    return n;
  }

  private static void addHours(ArrayNode target, ProjectCalendarHours hours) {
    if (hours == null) {
      return;
    }
    for (LocalTimeRange range : hours) {
      if (range == null || range.getStart() == null || range.getEnd() == null) {
        continue;
      }
      ObjectNode r = Json.object();
      r.put("from", time(range.getStart(), false));
      r.put("to", time(range.getEnd(), true));
      target.add(r);
    }
  }

  private static String dayType(DayType type) {
    if (type == null) {
      return "default";
    }
    switch (type) {
      case WORKING:
        return "working";
      case NON_WORKING:
        return "nonWorking";
      default:
        return "default";
    }
  }

  // ---------------------------------------------------------------- custom fields

  private ArrayNode customFields() {
    ArrayNode array = Json.array();
    for (CustomField cf : file.getCustomFields()) {
      FieldType type = cf.getFieldType();
      if (type == null) {
        continue;
      }
      String entity = entity(type.getFieldTypeClass());
      if (entity == null) {
        continue;
      }
      Matcher m = CUSTOM_FIELD_NAME.matcher(type.name());
      if (!m.matches()) {
        continue;
      }
      String alias = emptyToNull(cf.getAlias());
      CustomFieldLookupTable lookup = cf.getLookupTable();
      boolean hasLookup = lookup != null && !lookup.isEmpty();
      if (alias == null && !hasLookup) {
        continue;
      }
      ObjectNode n = Json.object();
      n.put("entity", entity);
      n.put("kind", customKind(m.group(1)));
      n.put("index", Integer.parseInt(m.group(2)));
      Json.putString(n, "alias", alias);
      ArrayNode items = n.putArray("lookup");
      if (hasLookup) {
        for (CustomFieldValueItem item : lookup) {
          if (item == null || item.getValue() == null) {
            continue;
          }
          ObjectNode it = Json.object();
          it.put("value", lookupValue(item.getValue()));
          Json.putString(it, "description", emptyToNull(item.getDescription()));
          items.add(it);
        }
      }
      array.add(n);
    }
    return array;
  }

  private static String lookupValue(Object value) {
    if (value instanceof LocalDateTime) {
      return dateTime((LocalDateTime) value);
    }
    if (value instanceof Duration) {
      Duration d = (Duration) value;
      return d.getDuration() + " " + unitCode(d.getUnits(), "d");
    }
    return String.valueOf(value);
  }

  private static String entity(FieldTypeClass cls) {
    if (cls == null) {
      return null;
    }
    switch (cls) {
      case TASK:
        return "task";
      case RESOURCE:
        return "resource";
      case ASSIGNMENT:
        return "assignment";
      default:
        return null;
    }
  }

  private static String customKind(String prefix) {
    switch (prefix) {
      case "TEXT":
        return "text";
      case "NUMBER":
        return "number";
      case "DATE":
        return "date";
      case "FLAG":
        return "flag";
      case "COST":
        return "cost";
      case "DURATION":
        return "duration";
      case "START":
        return "start";
      case "FINISH":
        return "finish";
      default:
        return "outlineCode";
    }
  }

  /** Functional view of the indexed custom-value getters shared by Task, Resource and ResourceAssignment. */
  @FunctionalInterface
  private interface FlagGetter {
    boolean get(int index);
  }

  private ObjectNode custom(
      Set<String> populated,
      IntFunction<String> text,
      IntFunction<Number> number,
      IntFunction<LocalDateTime> date,
      FlagGetter flag,
      IntFunction<Number> cost,
      IntFunction<Duration> duration,
      IntFunction<LocalDateTime> start,
      IntFunction<LocalDateTime> finish,
      IntFunction<String> outlineCode) {
    ObjectNode c = Json.object();
    ObjectNode texts = c.putObject("text");
    for (int i = 1; i <= 30; i++) {
      if (!populated.contains("TEXT" + i)) {
        continue;
      }
      String v = safe(text, i);
      if (v != null && !v.isEmpty()) {
        texts.put(String.valueOf(i), v);
      }
    }
    ObjectNode numbers = c.putObject("number");
    for (int i = 1; i <= 20; i++) {
      if (!populated.contains("NUMBER" + i)) {
        continue;
      }
      Number v = safe(number, i);
      if (v != null && !Double.isNaN(v.doubleValue()) && !Double.isInfinite(v.doubleValue())) {
        numbers.put(String.valueOf(i), v.doubleValue());
      }
    }
    ObjectNode dates = c.putObject("date");
    for (int i = 1; i <= 10; i++) {
      if (!populated.contains("DATE" + i)) {
        continue;
      }
      LocalDateTime v = safe(date, i);
      if (v != null) {
        dates.put(String.valueOf(i), dateTime(v));
      }
    }
    ObjectNode flags = c.putObject("flag");
    for (int i = 1; i <= 20; i++) {
      if (!populated.contains("FLAG" + i)) {
        continue;
      }
      boolean v;
      try {
        v = flag.get(i);
      } catch (RuntimeException ex) {
        v = false;
      }
      if (v) {
        flags.put(String.valueOf(i), true);
      }
    }
    ObjectNode costs = c.putObject("cost");
    for (int i = 1; i <= 10; i++) {
      if (!populated.contains("COST" + i)) {
        continue;
      }
      Number v = safe(cost, i);
      if (v != null && !Double.isNaN(v.doubleValue()) && !Double.isInfinite(v.doubleValue())) {
        costs.put(String.valueOf(i), v.doubleValue());
      }
    }
    ObjectNode durations = c.putObject("duration");
    for (int i = 1; i <= 10; i++) {
      if (!populated.contains("DURATION" + i)) {
        continue;
      }
      Duration v = safe(duration, i);
      ObjectNode d = duration(v);
      if (d != null) {
        durations.set(String.valueOf(i), d);
      }
    }
    ObjectNode starts = c.putObject("start");
    for (int i = 1; i <= 10; i++) {
      if (!populated.contains("START" + i)) {
        continue;
      }
      LocalDateTime v = safe(start, i);
      if (v != null) {
        starts.put(String.valueOf(i), dateTime(v));
      }
    }
    ObjectNode finishes = c.putObject("finish");
    for (int i = 1; i <= 10; i++) {
      if (!populated.contains("FINISH" + i)) {
        continue;
      }
      LocalDateTime v = safe(finish, i);
      if (v != null) {
        finishes.put(String.valueOf(i), dateTime(v));
      }
    }
    ObjectNode codes = c.putObject("outlineCode");
    if (outlineCode != null) {
      for (int i = 1; i <= 10; i++) {
        if (!populated.contains("OUTLINE_CODE" + i)) {
          continue;
        }
        String v = safe(outlineCode, i);
        if (v != null && !v.isEmpty()) {
          codes.put(String.valueOf(i), v);
        }
      }
    }
    return c;
  }

  private static <T> T safe(IntFunction<T> getter, int index) {
    try {
      return getter.apply(index);
    } catch (RuntimeException ex) {
      return null;
    }
  }

  private static ObjectNode emptyCustom() {
    ObjectNode c = Json.object();
    for (String key :
        new String[] {"text", "number", "date", "flag", "cost", "duration", "start", "finish", "outlineCode"}) {
      c.putObject(key);
    }
    return c;
  }

  // ---------------------------------------------------------------- primitives

  /** Duration → {"minutes": double, "unit": code}, or null. */
  private ObjectNode duration(Duration d) {
    if (d == null) {
      return null;
    }
    double raw = d.getDuration();
    if (Double.isNaN(raw) || Double.isInfinite(raw)) {
      return null;
    }
    ObjectNode n = Json.object();
    n.put("minutes", minutes(d));
    n.put("unit", unitCode(d.getUnits(), "d"));
    return n;
  }

  /** Working minutes for ordinary units (project defaults), calendar minutes for elapsed units. */
  private double minutes(Duration d) {
    double value = d.getDuration();
    TimeUnit unit = d.getUnits();
    if (unit == null) {
      return value;
    }
    switch (unit) {
      case MINUTES:
        return value;
      case ELAPSED_MINUTES:
        return value;
      case ELAPSED_HOURS:
        return value * 60;
      case ELAPSED_DAYS:
        return value * 1440;
      case ELAPSED_WEEKS:
        return value * 10080;
      case ELAPSED_MONTHS:
        return value * 43200;
      case ELAPSED_YEARS:
        return value * 525600;
      case PERCENT:
      case ELAPSED_PERCENT:
        return value;
      default:
        try {
          return Json.finite(d.convertUnits(TimeUnit.MINUTES, props).getDuration(), 0);
        } catch (RuntimeException ex) {
          return 0;
        }
    }
  }

  static String unitCode(TimeUnit unit, String fallback) {
    if (unit == null) {
      return fallback;
    }
    switch (unit) {
      case MINUTES:
        return "m";
      case HOURS:
        return "h";
      case DAYS:
        return "d";
      case WEEKS:
        return "w";
      case MONTHS:
        return "mo";
      case YEARS:
        return "y";
      case ELAPSED_MINUTES:
        return "em";
      case ELAPSED_HOURS:
        return "eh";
      case ELAPSED_DAYS:
        return "ed";
      case ELAPSED_WEEKS:
        return "ew";
      case ELAPSED_MONTHS:
        return "emo";
      case ELAPSED_YEARS:
        return "ey";
      case PERCENT:
        return "%";
      case ELAPSED_PERCENT:
        return "e%";
      default:
        return fallback;
    }
  }

  static String dateTime(LocalDateTime d) {
    return d == null ? null : DATE_TIME.format(d);
  }

  static String date(LocalDate d) {
    return d == null ? null : DATE.format(d);
  }

  /** "HH:mm"; midnight at the end of a range is written as "24:00". */
  static String time(LocalTime t, boolean rangeEnd) {
    if (t == null) {
      return null;
    }
    if (rangeEnd && t.equals(LocalTime.MIDNIGHT)) {
      return "24:00";
    }
    // A range ending at 23:59:59 (some writers avoid midnight) also means the end of day.
    if (rangeEnd && t.getHour() == 23 && t.getMinute() == 59 && t.getSecond() >= 59) {
      return "24:00";
    }
    return TIME.format(t);
  }

  static String weekDay(DayOfWeek day) {
    switch (day) {
      case MONDAY:
        return "mon";
      case TUESDAY:
        return "tue";
      case WEDNESDAY:
        return "wed";
      case THURSDAY:
        return "thu";
      case FRIDAY:
        return "fri";
      case SATURDAY:
        return "sat";
      default:
        return "sun";
    }
  }

  static String constraintType(ConstraintType type) {
    if (type == null) {
      return "asSoonAsPossible";
    }
    switch (type) {
      case AS_LATE_AS_POSSIBLE:
        return "asLateAsPossible";
      case MUST_START_ON:
      case START_ON:
        return "mustStartOn";
      case MUST_FINISH_ON:
      case FINISH_ON:
        return "mustFinishOn";
      case START_NO_EARLIER_THAN:
        return "startNoEarlierThan";
      case START_NO_LATER_THAN:
        return "startNoLaterThan";
      case FINISH_NO_EARLIER_THAN:
        return "finishNoEarlierThan";
      case FINISH_NO_LATER_THAN:
        return "finishNoLaterThan";
      default:
        return "asSoonAsPossible";
    }
  }

  static String taskType(TaskType type) {
    if (type == null) {
      return "fixedUnits";
    }
    switch (type) {
      case FIXED_DURATION:
        return "fixedDuration";
      case FIXED_WORK:
        return "fixedWork";
      default:
        return "fixedUnits";
    }
  }

  static String relationType(RelationType type) {
    if (type == null) {
      return "FS";
    }
    switch (type) {
      case START_START:
        return "SS";
      case FINISH_FINISH:
        return "FF";
      case START_FINISH:
        return "SF";
      default:
        return "FS";
    }
  }

  static String resourceType(ResourceType type) {
    if (type == null) {
      return "work";
    }
    switch (type) {
      case MATERIAL:
        return "material";
      case COST:
        return "cost";
      default:
        return "work";
    }
  }

  static String accrue(AccrueType type) {
    if (type == null) {
      return "prorated";
    }
    switch (type) {
      case START:
        return "start";
      case END:
        return "end";
      default:
        return "prorated";
    }
  }

  static int priority(Priority p) {
    int value = p == null ? 500 : p.getValue();
    return Math.max(0, Math.min(1000, value));
  }

  /** MPXJ reports unset numeric fields as 0; treat zero as "not set" when deciding presence. */
  static boolean isSet(Number n) {
    return n != null && Json.finite(n, 0) != 0;
  }

  static boolean isSet(Duration d) {
    return d != null && !Double.isNaN(d.getDuration()) && d.getDuration() != 0;
  }

  static double percent(Number n) {
    double v = Json.finite(n, 0);
    return Math.max(0, Math.min(100, v));
  }

  static String uuid(UUID id) {
    return id == null ? null : id.toString();
  }

  static String emptyToNull(String s) {
    return s == null || s.isEmpty() ? null : s;
  }
}
