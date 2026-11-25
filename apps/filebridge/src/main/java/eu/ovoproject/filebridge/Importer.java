package eu.ovoproject.filebridge;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.BiConsumer;
import org.mpxj.AccrueType;
import org.mpxj.AssignmentField;
import org.mpxj.Availability;
import org.mpxj.ConstraintType;
import org.mpxj.CostRateTable;
import org.mpxj.CostRateTableEntry;
import org.mpxj.CurrencySymbolPosition;
import org.mpxj.DayType;
import org.mpxj.Duration;
import org.mpxj.FieldType;
import org.mpxj.LocalDateRange;
import org.mpxj.LocalTimeRange;
import org.mpxj.Priority;
import org.mpxj.ProjectCalendar;
import org.mpxj.ProjectCalendarDays;
import org.mpxj.ProjectCalendarException;
import org.mpxj.ProjectCalendarHours;
import org.mpxj.ProjectCalendarWeek;
import org.mpxj.ProjectConfig;
import org.mpxj.ProjectFile;
import org.mpxj.ProjectProperties;
import org.mpxj.Rate;
import org.mpxj.RecurrenceType;
import org.mpxj.RecurringData;
import org.mpxj.Relation;
import org.mpxj.RelationType;
import org.mpxj.Resource;
import org.mpxj.ResourceAssignment;
import org.mpxj.ResourceField;
import org.mpxj.ResourceType;
import org.mpxj.ScheduleFrom;
import org.mpxj.Task;
import org.mpxj.TaskField;
import org.mpxj.TaskMode;
import org.mpxj.TaskType;
import org.mpxj.TimeUnit;
import org.mpxj.WorkContour;
import org.mpxj.common.LocalDateTimeHelper;

/**
 * Builds an MPXJ {@link ProjectFile} from the OvoProject document JSON. This is the inverse of
 * {@link Mapper}: the document shape is {@code ProjectDocumentSchema} (packages/core/src/model),
 * possibly edited by the web app (new tasks with fresh uids, deleted rows, new relations, blank
 * rows). Unknown enum strings fall back to defaults; nothing here throws for a value problem,
 * only for a structurally invalid document.
 */
public final class Importer {

  /** Raised when the JSON is not a project document at all (no {@code tasks} array etc.). */
  public static final class InvalidDocumentException extends RuntimeException {
    public InvalidDocumentException(String message) {
      super(message);
    }
  }

  private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss");

  private final ProjectFile file;
  private final ProjectProperties props;
  private final Map<Integer, Task> tasksByUid = new HashMap<>();
  private final Map<Integer, Resource> resourcesByUid = new HashMap<>();
  private final Map<Integer, ProjectCalendar> calendarsByUid = new HashMap<>();

  private Importer() {
    this.file = new ProjectFile();
    this.props = file.getProjectProperties();
    ProjectConfig config = file.getProjectConfig();
    // The document carries every id and outline attribute; MPXJ must not invent its own.
    config.setAutoTaskUniqueID(false);
    config.setAutoTaskID(false);
    config.setAutoWBS(false);
    config.setAutoOutlineLevel(false);
    config.setAutoOutlineNumber(false);
    config.setAutoCalendarUniqueID(false);
    config.setAutoAssignmentUniqueID(false);
    config.setAutoResourceUniqueID(false);
    config.setAutoResourceID(false);
  }

  /** Validates the document shape and builds the project. */
  public static ProjectFile toProjectFile(JsonNode document) {
    // Export option carried in the document ("export": {"omitCosts": true}): leave every cost,
    // rate and baseline cost out. Project Plan 365 for Mac fails to import any cost value when
    // the system region uses a decimal comma (it formats the number and parses it back with
    // the regional format), so users can still exchange dates, links and resources with it.
    omitCosts = document.path("export").path("omitCosts").asBoolean(false);
    validate(document);
    Importer importer = new Importer();
    importer.importProject(document.path("project"));
    importer.importCalendars(document.path("calendars"));
    importer.importResources(document.path("resources"));
    importer.importTasks(document.path("tasks"));
    importer.importRelations(document.path("relations"));
    importer.importAssignments(document.path("assignments"));
    importer.importCustomFields(document.path("customFields"));
    importer.finish(document.path("project"));
    return importer.file;
  }

  /** Throws {@link InvalidDocumentException} when the JSON cannot be a project document. */
  public static void validate(JsonNode document) {
    if (document == null || !document.isObject()) {
      throw new InvalidDocumentException("document must be a JSON object");
    }
    JsonNode tasks = document.get("tasks");
    if (tasks == null || !tasks.isArray()) {
      throw new InvalidDocumentException("document.tasks must be an array");
    }
    for (String field : new String[] {"relations", "resources", "assignments", "calendars", "customFields"}) {
      JsonNode node = document.get(field);
      if (node != null && !node.isNull() && !node.isArray()) {
        throw new InvalidDocumentException("document." + field + " must be an array");
      }
    }
    JsonNode project = document.get("project");
    if (project != null && !project.isNull() && !project.isObject()) {
      throw new InvalidDocumentException("document.project must be an object");
    }
    int row = 0;
    for (JsonNode t : tasks) {
      if (!t.isObject()) {
        throw new InvalidDocumentException("document.tasks[" + row + "] must be an object");
      }
      row++;
    }
  }

  // ---------------------------------------------------------------- project

  private void importProject(JsonNode p) {
    props.setFileApplication("OvoProject");
    props.setName(text(p, "name"));
    props.setProjectTitle(text(p, "title"));
    props.setSubject(text(p, "subject"));
    props.setAuthor(text(p, "author"));
    props.setCompany(text(p, "company"));
    props.setManager(text(p, "manager"));
    props.setComments(text(p, "comments"));
    UUID guid = uuid(text(p, "guid"));
    if (guid != null) {
      props.setGUID(guid);
    }

    props.setStartDate(dateTime(p, "startDate"));
    props.setFinishDate(dateTime(p, "finishDate"));
    props.setStatusDate(dateTime(p, "statusDate"));
    LocalDateTime current = dateTime(p, "currentDate");
    if (current != null) {
      props.setCurrentDate(current);
    }
    props.setScheduleFrom("finish".equals(text(p, "scheduleFrom")) ? ScheduleFrom.FINISH : ScheduleFrom.START);

    props.setCurrencySymbol(p.hasNonNull("currencySymbol") ? p.get("currencySymbol").asText() : "€");
    props.setCurrencyCode(p.hasNonNull("currencyCode") ? p.get("currencyCode").asText() : "EUR");
    props.setCurrencyDigits(Integer.valueOf(intValue(p, "currencyDigits", 2)));
    props.setSymbolPosition(symbolPosition(intValue(p, "currencySymbolPosition", 1)));

    props.setWeekStartDay(weekDay(text(p, "weekStartDay")));
    props.setFiscalYearStartMonth(Integer.valueOf(Math.max(1, Math.min(12, intValue(p, "fiscalYearStartMonth", 1)))));
    int minutesPerDay = Math.max(1, intValue(p, "minutesPerDay", 480));
    int minutesPerWeek = Math.max(1, intValue(p, "minutesPerWeek", 2400));
    int daysPerMonth = Math.max(1, intValue(p, "daysPerMonth", 20));
    props.setMinutesPerDay(Integer.valueOf(minutesPerDay));
    props.setMinutesPerWeek(Integer.valueOf(minutesPerWeek));
    props.setDaysPerMonth(Integer.valueOf(daysPerMonth));
    props.setMinutesPerMonth(Integer.valueOf(minutesPerDay * daysPerMonth));
    props.setMinutesPerYear(Integer.valueOf(minutesPerDay * daysPerMonth * 12));
    props.setDefaultStartTime(time(text(p, "defaultStartTime"), LocalTime.of(8, 0)));
    props.setDefaultEndTime(time(text(p, "defaultFinishTime"), LocalTime.of(17, 0)));

    props.setDefaultTaskType(taskType(text(p, "defaultTaskType")));
    props.setDefaultDurationUnits(unit(text(p, "defaultDurationUnit"), TimeUnit.DAYS));
    props.setDefaultWorkUnits(unit(text(p, "defaultWorkUnit"), TimeUnit.HOURS));
    props.setNewTasksEffortDriven(bool(p, "newTasksEffortDriven", false));
    props.setNewTasksAreManual(bool(p, "newTasksAreManual", false));
    props.setNewTasksEstimated(bool(p, "newTasksEstimated", true));
    props.setHonorConstraints(bool(p, "honorConstraints", true));
    props.setCriticalSlackLimit(Duration.getInstance(number(p, "criticalSlackLimitDays", 0), TimeUnit.DAYS));
    props.setMultipleCriticalPaths(bool(p, "multipleCriticalPaths", false));
    props.setSplitInProgressTasks(bool(p, "splitsInProgress", true));
    props.setAutolink(bool(p, "autoLink", true));

    props.setDefaultStandardRate(new Rate(number(p, "defaultStandardRate", 0), TimeUnit.HOURS));
    props.setDefaultOvertimeRate(new Rate(number(p, "defaultOvertimeRate", 0), TimeUnit.HOURS));

    JsonNode baselineDates = p.path("baselineDates");
    if (baselineDates.isObject()) {
      for (int i = 0; i <= 10; i++) {
        LocalDateTime d = dateTime(baselineDates, String.valueOf(i));
        if (d == null) {
          continue;
        }
        if (i == 0) {
          props.setBaselineDate(d);
        } else {
          props.setBaselineDate(i, d);
        }
      }
    }

    LocalDateTime created = dateTime(p, "createdAt");
    if (created != null) {
      props.setCreationDate(created);
    }
    LocalDateTime saved = dateTime(p, "lastSavedAt");
    if (saved != null) {
      props.setLastSaved(saved);
    }
  }

  /** Links that need every calendar to exist: the default calendar. */
  private void finish(JsonNode p) {
    ProjectCalendar defaultCalendar = null;
    Integer defaultUid = integer(p, "defaultCalendarUid");
    if (defaultUid != null) {
      defaultCalendar = calendarsByUid.get(defaultUid);
    }
    if (defaultCalendar == null) {
      for (ProjectCalendar c : file.getCalendars()) {
        if (c.getParent() == null) {
          defaultCalendar = c;
          break;
        }
      }
    }
    if (defaultCalendar == null && file.getCalendars().isEmpty()) {
      defaultCalendar = file.addDefaultBaseCalendar();
    }
    if (defaultCalendar != null) {
      file.setDefaultCalendar(defaultCalendar);
    }
  }

  // ---------------------------------------------------------------- calendars

  private void importCalendars(JsonNode calendars) {
    if (!calendars.isArray()) {
      return;
    }
    int nextUid = 1;
    for (JsonNode c : calendars) {
      Integer uid = integer(c, "uid");
      if (uid != null) {
        nextUid = Math.max(nextUid, uid + 1);
      }
    }
    // First pass: create every calendar with its days, so that base calendars can be linked later.
    List<JsonNode> nodes = new ArrayList<>();
    List<ProjectCalendar> created = new ArrayList<>();
    for (JsonNode c : calendars) {
      if (!c.isObject()) {
        continue;
      }
      Integer uid = integer(c, "uid");
      if (uid == null || calendarsByUid.containsKey(uid)) {
        uid = nextUid++;
      }
      ProjectCalendar calendar = file.addCalendar();
      calendar.setUniqueID(uid);
      calendar.setName(c.hasNonNull("name") ? c.get("name").asText() : "");
      UUID guid = uuid(text(c, "guid"));
      if (guid != null) {
        calendar.setGUID(guid);
      }
      days(calendar, c.path("days"));
      calendarsByUid.put(uid, calendar);
      nodes.add(c);
      created.add(calendar);
    }
    // Second pass: base calendars, exceptions and work weeks.
    for (int i = 0; i < nodes.size(); i++) {
      JsonNode c = nodes.get(i);
      ProjectCalendar calendar = created.get(i);
      Integer baseUid = integer(c, "baseUid");
      if (baseUid != null) {
        ProjectCalendar base = calendarsByUid.get(baseUid);
        if (base != null && base != calendar) {
          calendar.setParent(base);
        }
      }
      for (JsonNode e : c.path("exceptions")) {
        exception(calendar, e);
      }
      for (JsonNode w : c.path("workWeeks")) {
        workWeek(calendar, w);
      }
    }
  }

  private void days(ProjectCalendarDays target, JsonNode days) {
    DayOfWeek[] order = DayOfWeek.values(); // Monday..Sunday, as in the document
    for (int i = 0; i < order.length; i++) {
      DayOfWeek day = order[i];
      JsonNode d = days.isArray() && i < days.size() ? days.get(i) : null;
      String type = d == null ? "default" : text(d, "type");
      if (type == null) {
        type = "default";
      }
      switch (type) {
        case "working": {
          target.setCalendarDayType(day, DayType.WORKING);
          ProjectCalendarHours hours = target.addCalendarHours(day);
          addRanges(hours, d.path("hours"));
          break;
        }
        case "nonWorking":
          target.setCalendarDayType(day, DayType.NON_WORKING);
          target.addCalendarHours(day);
          break;
        default:
          target.setCalendarDayType(day, DayType.DEFAULT);
          break;
      }
    }
  }

  private static void addRanges(List<LocalTimeRange> target, JsonNode ranges) {
    if (!ranges.isArray()) {
      return;
    }
    for (JsonNode r : ranges) {
      LocalTime from = time(text(r, "from"), null);
      LocalTime to = time(text(r, "to"), null);
      if (from == null || to == null) {
        continue;
      }
      target.add(new LocalTimeRange(from, to));
    }
  }

  private void exception(ProjectCalendar calendar, JsonNode e) {
    LocalDate from = date(text(e, "from"));
    LocalDate to = date(text(e, "to"));
    if (from == null && to == null) {
      return;
    }
    if (from == null) {
      from = to;
    }
    if (to == null) {
      to = from;
    }
    if (to.isBefore(from)) {
      LocalDate swap = from;
      from = to;
      to = swap;
    }
    ProjectCalendarException exception = null;
    RecurringData recurring = recurrence(e.path("recurrence"), from, to);
    if (recurring != null) {
      try {
        if (recurring.isValid()) {
          exception = calendar.addCalendarException(recurring);
        }
      } catch (RuntimeException ex) {
        exception = null;
      }
    }
    if (exception == null) {
      exception = calendar.addCalendarException(from, to);
    }
    exception.setName(text(e, "name"));
    if (bool(e, "working", false)) {
      addRanges(exception, e.path("hours"));
      if (exception.isEmpty()) {
        // "working" without hours: use the project's default day so the flag survives.
        exception.add(ProjectCalendarDays.DEFAULT_WORKING_MORNING);
        exception.add(ProjectCalendarDays.DEFAULT_WORKING_AFTERNOON);
      }
    }
  }

  private static RecurringData recurrence(JsonNode r, LocalDate from, LocalDate to) {
    if (!r.isObject()) {
      return null;
    }
    RecurrenceType type;
    switch (String.valueOf(text(r, "type"))) {
      case "daily":
        type = RecurrenceType.DAILY;
        break;
      case "weekly":
        type = RecurrenceType.WEEKLY;
        break;
      case "monthly":
        type = RecurrenceType.MONTHLY;
        break;
      case "yearly":
        type = RecurrenceType.YEARLY;
        break;
      default:
        return null;
    }
    RecurringData rd = new RecurringData();
    rd.setRecurrenceType(type);
    rd.setStartDate(from);
    rd.setFinishDate(to);
    rd.setFrequency(Integer.valueOf(Math.max(1, intValue(r, "frequency", 1))));
    Integer occurrences = integer(r, "occurrences");
    if (occurrences != null && occurrences > 0) {
      rd.setOccurrences(occurrences);
      rd.setUseEndDate(false);
    } else {
      rd.setUseEndDate(true);
    }
    if (type == RecurrenceType.WEEKLY) {
      JsonNode weekDays = r.path("weekDays");
      DayOfWeek[] order = DayOfWeek.values();
      boolean any = false;
      for (int i = 0; i < order.length; i++) {
        boolean on = weekDays.isArray() && i < weekDays.size() && weekDays.get(i).asBoolean(false);
        rd.setWeeklyDay(order[i], on);
        any |= on;
      }
      if (!any) {
        rd.setWeeklyDay(from.getDayOfWeek(), true);
      }
    }
    if (type == RecurrenceType.MONTHLY || type == RecurrenceType.YEARLY) {
      Integer ordinal = integer(r, "ordinal");
      Integer weekDay = integer(r, "weekDay");
      if (ordinal != null && weekDay != null) {
        rd.setRelative(true);
        rd.setDayNumber(Integer.valueOf(Math.max(1, Math.min(5, ordinal))));
        rd.setDayOfWeek(DayOfWeek.of(Math.max(0, Math.min(6, weekDay)) + 1));
      } else {
        rd.setRelative(false);
        Integer dayNumber = integer(r, "dayNumber");
        rd.setDayNumber(Integer.valueOf(dayNumber == null ? from.getDayOfMonth() : Math.max(1, Math.min(31, dayNumber))));
      }
      if (type == RecurrenceType.YEARLY) {
        Integer month = integer(r, "monthNumber");
        rd.setMonthNumber(Integer.valueOf(month == null ? from.getMonthValue() : Math.max(1, Math.min(12, month))));
      }
    }
    return rd;
  }

  private void workWeek(ProjectCalendar calendar, JsonNode w) {
    LocalDate from = date(text(w, "from"));
    LocalDate to = date(text(w, "to"));
    if (from == null) {
      return;
    }
    if (to == null) {
      to = from;
    }
    ProjectCalendarWeek week = calendar.addWorkWeek();
    week.setName(text(w, "name"));
    week.setDateRange(new LocalDateRange(from, to));
    days(week, w.path("days"));
  }

  // ---------------------------------------------------------------- resources

  private void importResources(JsonNode resources) {
    if (!resources.isArray()) {
      return;
    }
    int nextUid = 1;
    for (JsonNode r : resources) {
      Integer uid = integer(r, "uid");
      if (uid != null) {
        nextUid = Math.max(nextUid, uid + 1);
      }
    }
    int nextId = 1;
    for (JsonNode r : resources) {
      if (!r.isObject()) {
        continue;
      }
      Integer uid = integer(r, "uid");
      if (uid == null || resourcesByUid.containsKey(uid)) {
        uid = nextUid++;
      }
      Resource resource = file.addResource();
      resource.setUniqueID(uid);
      Integer id = integer(r, "id");
      resource.setID(Integer.valueOf(id == null ? nextId : id));
      nextId = Math.max(nextId, resource.getID() + 1);
      UUID guid = uuid(text(r, "guid"));
      if (guid != null) {
        resource.setGUID(guid);
      }
      String name = text(r, "name");
      resource.setName(name == null ? "" : name);
      resource.setType(resourceType(text(r, "type")));
      resource.setInitials(text(r, "initials"));
      resource.setEmailAddress(text(r, "email"));
      resource.setGroup(text(r, "group"));
      resource.setCode(text(r, "code"));
      String materialLabel = text(r, "materialLabel");
      if (materialLabel != null && !materialLabel.isEmpty()) {
        resource.setUnitOfMeasure(file.getUnitsOfMeasure().getOrCreateByAbbreviation(materialLabel));
      }
      // Max units live in the availability table; one open-ended row is what MS Project writes.
      double maxUnits = r.hasNonNull("maxUnits") ? number(r, "maxUnits", 100) : 100;
      resource.getAvailability().add(
          new Availability(LocalDateTimeHelper.START_DATE_NA, LocalDateTimeHelper.END_DATE_NA, Double.valueOf(maxUnits)));
      if (!omitCosts) {
        costRateTables(resource, r.path("costRateTables"));
      }
      resource.setAccrueAt(accrue(text(r, "accrueAt")));
      Integer calendarUid = integer(r, "calendarUid");
      if (calendarUid != null && calendarsByUid.containsKey(calendarUid)) {
        resource.setCalendar(calendarsByUid.get(calendarUid));
      }
      resource.setActive(bool(r, "active", true));
      resource.setGeneric(bool(r, "generic", false));
      resource.setNotes(text(r, "notes"));
      resource.setWork(duration(r.get("work")));
      resource.setActualWork(duration(r.get("actualWork")));
      resource.setRemainingWork(duration(r.get("remainingWork")));
      resource.setCost(currency(r, "cost"));
      resource.setOverAllocated(bool(r, "overallocated", false));

      JsonNode baselines = r.path("baselines");
      if (baselines.isObject()) {
        for (int i = 0; i <= 10; i++) {
          JsonNode b = baselines.get(String.valueOf(i));
          if (b == null || !b.isObject()) {
            continue;
          }
          Duration work = duration(b.get("work"));
          Double cost = currency(b, "cost");
          if (i == 0) {
            resource.setBaselineWork(work);
            resource.setBaselineCost(cost);
          } else {
            resource.setBaselineWork(i, work);
            resource.setBaselineCost(i, cost);
          }
        }
      }
      custom(
          r.path("custom"),
          resource::setText,
          resource::setNumber,
          resource::setDate,
          resource::setFlag,
          resource::setCost,
          resource::setDuration,
          resource::setStart,
          resource::setFinish,
          resource::setOutlineCode);
      resourcesByUid.put(uid, resource);
    }
  }

  private void costRateTables(Resource resource, JsonNode tables) {
    if (!tables.isArray() || tables.isEmpty()) {
      return;
    }
    for (int i = 0; i < 5 && i < tables.size(); i++) {
      JsonNode table = tables.get(i);
      if (!table.isArray() || table.isEmpty()) {
        continue;
      }
      CostRateTable crt = new CostRateTable();
      for (JsonNode e : table) {
        LocalDateTime from = dateTime(e, "from");
        LocalDateTime to = dateTime(e, "to");
        Rate standard = new Rate(number(e, "standardRate", 0), rateUnit(text(e, "standardRateUnit")));
        Rate overtime = new Rate(number(e, "overtimeRate", 0), rateUnit(text(e, "overtimeRateUnit")));
        crt.add(
            new CostRateTableEntry(
                from == null ? LocalDateTimeHelper.START_DATE_NA : from,
                to == null ? LocalDateTimeHelper.END_DATE_NA : to,
                Double.valueOf(number(e, "costPerUse", 0)),
                standard,
                overtime));
      }
      if (!crt.isEmpty()) {
        resource.setCostRateTable(i, crt);
      }
    }
  }

  // ---------------------------------------------------------------- tasks

  private void importTasks(JsonNode tasks) {
    int nextUid = 1;
    int nextId = 0;
    for (JsonNode t : tasks) {
      Integer uid = integer(t, "uid");
      if (uid != null) {
        nextUid = Math.max(nextUid, uid + 1);
      }
    }
    Set<Integer> usedIds = new HashSet<>();
    for (JsonNode t : tasks) {
      Integer uid = integer(t, "uid");
      if (uid == null || tasksByUid.containsKey(uid)) {
        uid = nextUid++;
      }
      Integer parentUid = integer(t, "parentUid");
      Task parent = parentUid == null || parentUid.equals(uid) ? null : tasksByUid.get(parentUid);
      boolean blank = bool(t, "blank", false);
      Task task = parent == null || blank ? file.addTask() : parent.addTask();
      task.setUniqueID(uid);
      Integer id = integer(t, "id");
      int rowId = id == null || usedIds.contains(id) ? nextId : id;
      while (usedIds.contains(rowId)) {
        rowId++;
      }
      usedIds.add(rowId);
      nextId = Math.max(nextId, rowId + 1);
      task.setID(Integer.valueOf(rowId));
      tasksByUid.put(uid, task);

      int outlineLevel = Math.max(0, intValue(t, "outlineLevel", parent == null ? (uid == 0 ? 0 : 1) : parent.getOutlineLevel() + 1));
      if (blank) {
        task.setNull(true);
        task.setOutlineLevel(Integer.valueOf(Math.max(1, outlineLevel)));
        continue;
      }
      UUID guid = uuid(text(t, "guid"));
      if (guid != null) {
        task.setGUID(guid);
      }
      task.setName(t.hasNonNull("name") ? t.get("name").asText() : "");
      task.setOutlineLevel(Integer.valueOf(outlineLevel));
      task.setOutlineNumber(text(t, "outlineNumber"));
      task.setWBS(text(t, "wbs"));
      if (bool(t, "summary", false)) {
        task.setSummary(true);
      }
      task.setExpanded(bool(t, "expanded", true));

      task.setMilestone(bool(t, "milestone", false));
      task.setActive(bool(t, "active", true));
      task.setTaskMode("manual".equals(text(t, "mode")) ? TaskMode.MANUALLY_SCHEDULED : TaskMode.AUTO_SCHEDULED);
      task.setType(taskType(text(t, "type")));
      task.setEffortDriven(bool(t, "effortDriven", false));
      task.setEstimated(bool(t, "estimated", false));
      task.setRecurring(bool(t, "recurring", false));

      Duration duration = duration(t.get("duration"));
      task.setDuration(duration);
      if (task.getTaskMode() == TaskMode.MANUALLY_SCHEDULED) {
        task.setManualDuration(duration);
      }
      task.setStart(dateTime(t, "start"));
      task.setFinish(dateTime(t, "finish"));
      task.setEarlyStart(dateTime(t, "earlyStart"));
      task.setEarlyFinish(dateTime(t, "earlyFinish"));
      task.setLateStart(dateTime(t, "lateStart"));
      task.setLateFinish(dateTime(t, "lateFinish"));
      task.setStartSlack(duration(t.get("startSlack")));
      task.setFinishSlack(duration(t.get("finishSlack")));
      task.setTotalSlack(duration(t.get("totalSlack")));
      task.setFreeSlack(duration(t.get("freeSlack")));
      task.setCritical(bool(t, "critical", false));

      task.setConstraintType(constraintType(text(t, "constraintType")));
      task.setConstraintDate(dateTime(t, "constraintDate"));
      task.setDeadline(dateTime(t, "deadline"));
      Integer calendarUid = integer(t, "calendarUid");
      if (calendarUid != null && calendarsByUid.containsKey(calendarUid)) {
        task.setCalendar(calendarsByUid.get(calendarUid));
      }

      task.setPercentageComplete(Double.valueOf(percent(number(t, "percentComplete", 0))));
      task.setPercentageWorkComplete(Double.valueOf(percent(number(t, "percentWorkComplete", 0))));
      task.setActualStart(dateTime(t, "actualStart"));
      task.setActualFinish(dateTime(t, "actualFinish"));
      task.setActualDuration(duration(t.get("actualDuration")));
      task.setRemainingDuration(duration(t.get("remainingDuration")));
      task.setStop(dateTime(t, "stop"));
      task.setResume(dateTime(t, "resume"));

      task.setWork(duration(t.get("work")));
      task.setActualWork(duration(t.get("actualWork")));
      task.setRemainingWork(duration(t.get("remainingWork")));
      // Summary rows: cost, actual and remaining cost are roll-ups that every reader recomputes;
      // writing them only risks the 32-bit overflow in Project Plan 365 (see currency()).
      if (!bool(t, "summary", false)) {
        task.setCost(currency(t, "cost"));
        task.setActualCost(currency(t, "actualCost"));
        task.setRemainingCost(currency(t, "remainingCost"));
      }
      task.setFixedCost(currency(t, "fixedCost"));
      task.setFixedCostAccrual(accrue(text(t, "fixedCostAccrual")));

      task.setPriority(Priority.getInstance(Math.max(0, Math.min(1000, intValue(t, "priority", 500)))));
      task.setNotes(text(t, "notes"));
      JsonNode hyperlink = t.get("hyperlink");
      if (hyperlink != null && hyperlink.isObject()) {
        task.setHyperlink(text(hyperlink, "text"));
        task.setHyperlinkAddress(text(hyperlink, "address"));
        task.setHyperlinkSubAddress(text(hyperlink, "subAddress"));
      }
      LocalDateTime created = dateTime(t, "createdAt");
      if (created != null) {
        task.setCreateDate(created);
      }

      taskBaselines(task, t.path("baselines"));
      custom(
          t.path("custom"),
          task::setText,
          task::setNumber,
          task::setDate,
          task::setFlag,
          task::setCost,
          task::setDuration,
          task::setStart,
          task::setFinish,
          task::setOutlineCode);
    }
  }

  private void taskBaselines(Task task, JsonNode baselines) {
    if (!baselines.isObject()) {
      return;
    }
    for (int i = 0; i <= 10; i++) {
      JsonNode b = baselines.get(String.valueOf(i));
      if (b == null || !b.isObject()) {
        continue;
      }
      LocalDateTime start = dateTime(b, "start");
      LocalDateTime finish = dateTime(b, "finish");
      Duration duration = duration(b.get("duration"));
      Duration work = duration(b.get("work"));
      Double cost = currency(b, "cost");
      Double fixedCost = currency(b, "fixedCost");
      if (i == 0) {
        task.setBaselineStart(start);
        task.setBaselineFinish(finish);
        task.setBaselineDuration(duration);
        task.setBaselineWork(work);
        task.setBaselineCost(cost);
        task.setBaselineFixedCost(fixedCost);
      } else {
        task.setBaselineStart(i, start);
        task.setBaselineFinish(i, finish);
        task.setBaselineDuration(i, duration);
        task.setBaselineWork(i, work);
        task.setBaselineCost(i, cost);
        task.setBaselineFixedCost(i, fixedCost);
      }
    }
  }

  // ---------------------------------------------------------------- relations

  private void importRelations(JsonNode relations) {
    if (!relations.isArray()) {
      return;
    }
    Set<String> seen = new HashSet<>();
    for (JsonNode r : relations) {
      Integer predUid = integer(r, "predecessorUid");
      Integer succUid = integer(r, "successorUid");
      if (predUid == null || succUid == null || predUid.equals(succUid)) {
        continue;
      }
      Task pred = tasksByUid.get(predUid);
      Task succ = tasksByUid.get(succUid);
      if (pred == null || succ == null || pred.getNull() || succ.getNull()) {
        continue;
      }
      RelationType type = relationType(text(r, "type"));
      Duration lag = duration(r.get("lag"));
      if (lag == null) {
        lag = Duration.getInstance(0, TimeUnit.DAYS);
      }
      String key = predUid + ">" + succUid + ":" + type + ":" + lag;
      if (!seen.add(key)) {
        continue;
      }
      succ.addPredecessor(new Relation.Builder().predecessorTask(pred).type(type).lag(lag));
    }
  }

  // ---------------------------------------------------------------- assignments

  private void importAssignments(JsonNode assignments) {
    if (!assignments.isArray()) {
      return;
    }
    int nextUid = 1;
    for (JsonNode a : assignments) {
      Integer uid = integer(a, "uid");
      if (uid != null && uid > 0) {
        nextUid = Math.max(nextUid, uid + 1);
      }
    }
    Set<Integer> used = new HashSet<>();
    for (JsonNode a : assignments) {
      Task task = tasksByUid.get(integerOr(a, "taskUid", Integer.MIN_VALUE));
      Resource resource = resourcesByUid.get(integerOr(a, "resourceUid", Integer.MIN_VALUE));
      if (task == null || resource == null || task.getNull()) {
        continue;
      }
      ResourceAssignment assignment = task.addResourceAssignment(resource);
      Integer uid = integer(a, "uid");
      if (uid == null || uid <= 0 || used.contains(uid)) {
        uid = nextUid++;
      }
      used.add(uid);
      assignment.setUniqueID(uid);
      UUID guid = uuid(text(a, "guid"));
      if (guid != null) {
        assignment.setGUID(guid);
      }
      assignment.setUnits(Double.valueOf(number(a, "units", 100)));
      assignment.setWork(duration(a.get("work")));
      assignment.setActualWork(duration(a.get("actualWork")));
      assignment.setRemainingWork(duration(a.get("remainingWork")));
      assignment.setOvertimeWork(duration(a.get("overtimeWork")));
      assignment.setStart(dateTime(a, "start"));
      assignment.setFinish(dateTime(a, "finish"));
      assignment.setActualStart(dateTime(a, "actualStart"));
      assignment.setActualFinish(dateTime(a, "actualFinish"));
      assignment.setDelay(duration(a.get("delay")));
      assignment.setWorkContour(workContour(text(a, "workContour")));
      assignment.setCost(currency(a, "cost"));
      assignment.setActualCost(currency(a, "actualCost"));
      assignment.setRemainingCost(currency(a, "remainingCost"));
      assignment.setCostRateTableIndex(Math.max(0, Math.min(4, intValue(a, "costRateTable", 0))));
      assignment.setNotes(text(a, "notes"));

      JsonNode baselines = a.path("baselines");
      if (baselines.isObject()) {
        for (int i = 0; i <= 10; i++) {
          JsonNode b = baselines.get(String.valueOf(i));
          if (b == null || !b.isObject()) {
            continue;
          }
          LocalDateTime start = dateTime(b, "start");
          LocalDateTime finish = dateTime(b, "finish");
          Duration work = duration(b.get("work"));
          Double cost = currency(b, "cost");
          if (i == 0) {
            assignment.setBaselineStart(start);
            assignment.setBaselineFinish(finish);
            assignment.setBaselineWork(work);
            assignment.setBaselineCost(cost);
          } else {
            assignment.setBaselineStart(i, start);
            assignment.setBaselineFinish(i, finish);
            assignment.setBaselineWork(i, work);
            assignment.setBaselineCost(i, cost);
          }
        }
      }
      custom(
          a.path("custom"),
          assignment::setText,
          assignment::setNumber,
          assignment::setDate,
          assignment::setFlag,
          assignment::setCost,
          assignment::setDuration,
          assignment::setStart,
          assignment::setFinish,
          null);
    }
  }

  // ---------------------------------------------------------------- custom fields

  private void importCustomFields(JsonNode definitions) {
    if (!definitions.isArray()) {
      return;
    }
    for (JsonNode d : definitions) {
      FieldType type = fieldType(text(d, "entity"), text(d, "kind"), integerOr(d, "index", 0));
      if (type == null) {
        continue;
      }
      String alias = text(d, "alias");
      if (alias == null || alias.isEmpty()) {
        continue;
      }
      try {
        file.getCustomFields().getOrCreate(type).setAlias(alias);
      } catch (RuntimeException ex) {
        // An alias MPXJ cannot store is not worth failing the export.
      }
    }
  }

  private static FieldType fieldType(String entity, String kind, int index) {
    if (entity == null || kind == null || index < 1) {
      return null;
    }
    String prefix;
    switch (kind) {
      case "text":
        prefix = "TEXT";
        break;
      case "number":
        prefix = "NUMBER";
        break;
      case "date":
        prefix = "DATE";
        break;
      case "flag":
        prefix = "FLAG";
        break;
      case "cost":
        prefix = "COST";
        break;
      case "duration":
        prefix = "DURATION";
        break;
      case "start":
        prefix = "START";
        break;
      case "finish":
        prefix = "FINISH";
        break;
      case "outlineCode":
        prefix = "OUTLINE_CODE";
        break;
      default:
        return null;
    }
    String name = prefix + index;
    try {
      switch (entity) {
        case "task":
          return TaskField.valueOf(name);
        case "resource":
          return ResourceField.valueOf(name);
        case "assignment":
          return AssignmentField.valueOf(name);
        default:
          return null;
      }
    } catch (IllegalArgumentException ex) {
      return null;
    }
  }

  @FunctionalInterface
  private interface FlagSetter {
    void set(int index, boolean value);
  }

  private void custom(
      JsonNode c,
      BiConsumer<Integer, String> text,
      BiConsumer<Integer, Number> number,
      BiConsumer<Integer, LocalDateTime> date,
      FlagSetter flag,
      BiConsumer<Integer, Number> cost,
      BiConsumer<Integer, Duration> duration,
      BiConsumer<Integer, LocalDateTime> start,
      BiConsumer<Integer, LocalDateTime> finish,
      BiConsumer<Integer, String> outlineCode) {
    if (!c.isObject()) {
      return;
    }
    forEachIndexed(c.path("text"), 30, (i, v) -> {
      if (v.isTextual() && !v.asText().isEmpty()) {
        text.accept(i, v.asText());
      }
    });
    forEachIndexed(c.path("number"), 20, (i, v) -> {
      if (v.isNumber()) {
        number.accept(i, Double.valueOf(v.asDouble()));
      }
    });
    forEachIndexed(c.path("date"), 10, (i, v) -> {
      LocalDateTime d = dateTime(v.asText(null));
      if (d != null) {
        date.accept(i, d);
      }
    });
    forEachIndexed(c.path("flag"), 20, (i, v) -> {
      if (v.asBoolean(false)) {
        flag.set(i, true);
      }
    });
    forEachIndexed(c.path("cost"), 10, (i, v) -> {
      if (v.isNumber()) {
        cost.accept(i, Double.valueOf(v.asDouble()));
      }
    });
    forEachIndexed(c.path("duration"), 10, (i, v) -> {
      Duration d = duration(v);
      if (d != null) {
        duration.accept(i, d);
      }
    });
    forEachIndexed(c.path("start"), 10, (i, v) -> {
      LocalDateTime d = dateTime(v.asText(null));
      if (d != null) {
        start.accept(i, d);
      }
    });
    forEachIndexed(c.path("finish"), 10, (i, v) -> {
      LocalDateTime d = dateTime(v.asText(null));
      if (d != null) {
        finish.accept(i, d);
      }
    });
    if (outlineCode != null) {
      forEachIndexed(c.path("outlineCode"), 10, (i, v) -> {
        if (v.isTextual() && !v.asText().isEmpty()) {
          outlineCode.accept(i, v.asText());
        }
      });
    }
  }

  private static void forEachIndexed(JsonNode node, int max, BiConsumer<Integer, JsonNode> consumer) {
    if (!node.isObject()) {
      return;
    }
    Iterator<Map.Entry<String, JsonNode>> it = node.fields();
    while (it.hasNext()) {
      Map.Entry<String, JsonNode> entry = it.next();
      int index;
      try {
        index = Integer.parseInt(entry.getKey().trim());
      } catch (NumberFormatException ex) {
        continue;
      }
      if (index < 1 || index > max || entry.getValue() == null || entry.getValue().isNull()) {
        continue;
      }
      try {
        consumer.accept(index, entry.getValue());
      } catch (RuntimeException ex) {
        // Unsupported index for this entity: skip the value.
      }
    }
  }

  // ---------------------------------------------------------------- primitives

  /** {"minutes", "unit"} → MPXJ duration in the display unit (inverse of Mapper.minutes). */
  Duration duration(JsonNode node) {
    if (node == null || !node.isObject()) {
      return null;
    }
    JsonNode minutesNode = node.get("minutes");
    if (minutesNode == null || !minutesNode.isNumber()) {
      return null;
    }
    double minutes = minutesNode.asDouble();
    if (Double.isNaN(minutes) || Double.isInfinite(minutes)) {
      return null;
    }
    TimeUnit unit = unit(text(node, "unit"), TimeUnit.DAYS);
    double value;
    switch (unit) {
      case MINUTES:
      case ELAPSED_MINUTES:
      case PERCENT:
      case ELAPSED_PERCENT:
        value = minutes;
        break;
      case ELAPSED_HOURS:
        value = minutes / 60;
        break;
      case ELAPSED_DAYS:
        value = minutes / 1440;
        break;
      case ELAPSED_WEEKS:
        value = minutes / 10080;
        break;
      case ELAPSED_MONTHS:
        value = minutes / 43200;
        break;
      case ELAPSED_YEARS:
        value = minutes / 525600;
        break;
      default:
        try {
          value = Duration.convertUnits(minutes, TimeUnit.MINUTES, unit, props).getDuration();
        } catch (RuntimeException ex) {
          value = minutes / 60;
          unit = TimeUnit.HOURS;
        }
        break;
    }
    if (Double.isNaN(value) || Double.isInfinite(value)) {
      return null;
    }
    return Duration.getInstance(value, unit);
  }

  static TimeUnit unit(String code, TimeUnit fallback) {
    if (code == null) {
      return fallback;
    }
    switch (code) {
      case "m":
        return TimeUnit.MINUTES;
      case "h":
        return TimeUnit.HOURS;
      case "d":
        return TimeUnit.DAYS;
      case "w":
        return TimeUnit.WEEKS;
      case "mo":
        return TimeUnit.MONTHS;
      case "y":
        return TimeUnit.YEARS;
      case "em":
        return TimeUnit.ELAPSED_MINUTES;
      case "eh":
        return TimeUnit.ELAPSED_HOURS;
      case "ed":
        return TimeUnit.ELAPSED_DAYS;
      case "ew":
        return TimeUnit.ELAPSED_WEEKS;
      case "emo":
        return TimeUnit.ELAPSED_MONTHS;
      case "ey":
        return TimeUnit.ELAPSED_YEARS;
      case "%":
        return TimeUnit.PERCENT;
      case "e%":
        return TimeUnit.ELAPSED_PERCENT;
      default:
        return fallback;
    }
  }

  static TimeUnit rateUnit(String code) {
    TimeUnit unit = unit(code, TimeUnit.HOURS);
    switch (unit) {
      case MINUTES:
      case HOURS:
      case DAYS:
      case WEEKS:
      case MONTHS:
      case YEARS:
        return unit;
      default:
        return TimeUnit.HOURS;
    }
  }

  static CurrencySymbolPosition symbolPosition(int value) {
    switch (value) {
      case 0:
        return CurrencySymbolPosition.BEFORE;
      case 2:
        return CurrencySymbolPosition.BEFORE_WITH_SPACE;
      case 3:
        return CurrencySymbolPosition.AFTER_WITH_SPACE;
      default:
        return CurrencySymbolPosition.AFTER;
    }
  }

  static DayOfWeek weekDay(String code) {
    if (code == null) {
      return DayOfWeek.MONDAY;
    }
    switch (code) {
      case "tue":
        return DayOfWeek.TUESDAY;
      case "wed":
        return DayOfWeek.WEDNESDAY;
      case "thu":
        return DayOfWeek.THURSDAY;
      case "fri":
        return DayOfWeek.FRIDAY;
      case "sat":
        return DayOfWeek.SATURDAY;
      case "sun":
        return DayOfWeek.SUNDAY;
      default:
        return DayOfWeek.MONDAY;
    }
  }

  static TaskType taskType(String code) {
    if (code == null) {
      return TaskType.FIXED_UNITS;
    }
    switch (code) {
      case "fixedDuration":
        return TaskType.FIXED_DURATION;
      case "fixedWork":
        return TaskType.FIXED_WORK;
      default:
        return TaskType.FIXED_UNITS;
    }
  }

  static ConstraintType constraintType(String code) {
    if (code == null) {
      return ConstraintType.AS_SOON_AS_POSSIBLE;
    }
    switch (code) {
      case "asLateAsPossible":
        return ConstraintType.AS_LATE_AS_POSSIBLE;
      case "mustStartOn":
        return ConstraintType.MUST_START_ON;
      case "mustFinishOn":
        return ConstraintType.MUST_FINISH_ON;
      case "startNoEarlierThan":
        return ConstraintType.START_NO_EARLIER_THAN;
      case "startNoLaterThan":
        return ConstraintType.START_NO_LATER_THAN;
      case "finishNoEarlierThan":
        return ConstraintType.FINISH_NO_EARLIER_THAN;
      case "finishNoLaterThan":
        return ConstraintType.FINISH_NO_LATER_THAN;
      default:
        return ConstraintType.AS_SOON_AS_POSSIBLE;
    }
  }

  static RelationType relationType(String code) {
    if (code == null) {
      return RelationType.FINISH_START;
    }
    switch (code.toUpperCase(Locale.ROOT)) {
      case "SS":
        return RelationType.START_START;
      case "FF":
        return RelationType.FINISH_FINISH;
      case "SF":
        return RelationType.START_FINISH;
      default:
        return RelationType.FINISH_START;
    }
  }

  static ResourceType resourceType(String code) {
    if (code == null) {
      return ResourceType.WORK;
    }
    switch (code) {
      case "material":
        return ResourceType.MATERIAL;
      case "cost":
        return ResourceType.COST;
      default:
        return ResourceType.WORK;
    }
  }

  static AccrueType accrue(String code) {
    if (code == null) {
      return AccrueType.PRORATED;
    }
    switch (code) {
      case "start":
        return AccrueType.START;
      case "end":
        return AccrueType.END;
      default:
        return AccrueType.PRORATED;
    }
  }

  static WorkContour workContour(String code) {
    if (code == null) {
      return WorkContour.FLAT;
    }
    switch (code) {
      case "backLoaded":
        return WorkContour.BACK_LOADED;
      case "frontLoaded":
        return WorkContour.FRONT_LOADED;
      case "doublePeak":
        return WorkContour.DOUBLE_PEAK;
      case "earlyPeak":
        return WorkContour.EARLY_PEAK;
      case "latePeak":
        return WorkContour.LATE_PEAK;
      case "bell":
        return WorkContour.BELL;
      case "turtle":
        return WorkContour.TURTLE;
      case "contoured":
        return WorkContour.CONTOURED;
      default:
        return WorkContour.FLAT;
    }
  }

  static double percent(double v) {
    return Math.max(0, Math.min(100, v));
  }

  static UUID uuid(String s) {
    if (s == null || s.isBlank()) {
      return null;
    }
    try {
      return UUID.fromString(s.trim());
    } catch (IllegalArgumentException ex) {
      return null;
    }
  }

  static LocalDateTime dateTime(String s) {
    if (s == null || s.isBlank()) {
      return null;
    }
    String v = s.trim();
    try {
      return LocalDateTime.parse(v, DATE_TIME);
    } catch (DateTimeParseException ex) {
      // Tolerate ISO variants (fractions, "Z", date only) that a client might produce.
    }
    try {
      if (v.endsWith("Z")) {
        v = v.substring(0, v.length() - 1);
      }
      int dot = v.indexOf('.');
      if (dot > 0) {
        v = v.substring(0, dot);
      }
      if (v.length() == 10) {
        return LocalDate.parse(v).atStartOfDay();
      }
      if (v.length() == 16) {
        v = v + ":00";
      }
      return LocalDateTime.parse(v);
    } catch (DateTimeParseException ex) {
      return null;
    }
  }

  static LocalDateTime dateTime(JsonNode node, String field) {
    return node == null ? null : dateTime(text(node, field));
  }

  static LocalDate date(String s) {
    if (s == null || s.isBlank()) {
      return null;
    }
    try {
      return LocalDate.parse(s.trim().substring(0, Math.min(10, s.trim().length())));
    } catch (DateTimeParseException ex) {
      return null;
    }
  }

  /** "HH:mm" (or "24:00" = midnight at the end of a range). */
  static LocalTime time(String s, LocalTime fallback) {
    if (s == null || s.isBlank()) {
      return fallback;
    }
    String v = s.trim();
    if (v.startsWith("24:")) {
      return LocalTime.MIDNIGHT;
    }
    try {
      return LocalTime.parse(v.length() == 5 ? v : v.substring(0, Math.min(8, v.length())));
    } catch (DateTimeParseException ex) {
      return fallback;
    }
  }

  static String text(JsonNode node, String field) {
    if (node == null) {
      return null;
    }
    JsonNode v = node.get(field);
    if (v == null || v.isNull()) {
      return null;
    }
    return v.isTextual() ? v.asText() : v.asText();
  }

  static Integer integer(JsonNode node, String field) {
    if (node == null) {
      return null;
    }
    JsonNode v = node.get(field);
    if (v == null || v.isNull()) {
      return null;
    }
    if (v.isNumber()) {
      return Integer.valueOf(v.asInt());
    }
    if (v.isTextual()) {
      try {
        return Integer.valueOf(Integer.parseInt(v.asText().trim()));
      } catch (NumberFormatException ex) {
        return null;
      }
    }
    return null;
  }

  static int integerOr(JsonNode node, String field, int fallback) {
    Integer v = integer(node, field);
    return v == null ? fallback : v.intValue();
  }

  static int intValue(JsonNode node, String field, int fallback) {
    JsonNode v = node == null ? null : node.get(field);
    if (v == null || v.isNull() || !v.isNumber()) {
      return fallback;
    }
    double d = v.asDouble();
    if (Double.isNaN(d) || Double.isInfinite(d)) {
      return fallback;
    }
    return (int) Math.round(d);
  }

  static double number(JsonNode node, String field, double fallback) {
    JsonNode v = node == null ? null : node.get(field);
    if (v == null || v.isNull() || !v.isNumber()) {
      return fallback;
    }
    double d = v.asDouble();
    return Double.isNaN(d) || Double.isInfinite(d) ? fallback : d;
  }

  /**
   * Currency value for MSPDI: rounded to hundredths (MSPDI stores costs x100, and a raw double
   * prints as "5027749999.9999"), and dropped when the x100 value exceeds a signed 32-bit int:
   * Project Plan 365 parses costs through a 32-bit path and refuses the whole file above
   * 21,474,836.47. Such values only occur as roll-ups, which readers recompute anyway.
   */
  /** Set per import from the document's export options; see toProjectFile. */
  private static boolean omitCosts;

  static Double currency(JsonNode node, String field) {
    Double v = omitCosts ? null : number(node, field);
    if (v == null) {
      return null;
    }
    double hundredths = Math.rint(v.doubleValue() * 100.0);
    if (Math.abs(hundredths) > Integer.MAX_VALUE) {
      return null;
    }
    return Double.valueOf(hundredths / 100.0);
  }

  /** Nullable number: JSON null or missing stays null. */
  static Double number(JsonNode node, String field) {
    JsonNode v = node == null ? null : node.get(field);
    if (v == null || v.isNull() || !v.isNumber()) {
      return null;
    }
    double d = v.asDouble();
    return Double.isNaN(d) || Double.isInfinite(d) ? null : Double.valueOf(d);
  }

  static boolean bool(JsonNode node, String field, boolean fallback) {
    JsonNode v = node == null ? null : node.get(field);
    if (v == null || v.isNull()) {
      return fallback;
    }
    if (v.isBoolean()) {
      return v.asBoolean();
    }
    if (v.isNumber()) {
      return v.asDouble() != 0;
    }
    if (v.isTextual()) {
      return "true".equalsIgnoreCase(v.asText()) || "1".equals(v.asText());
    }
    return fallback;
  }
}
