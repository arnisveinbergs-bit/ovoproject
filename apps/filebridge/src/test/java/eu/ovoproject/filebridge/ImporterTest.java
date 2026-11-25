package eu.ovoproject.filebridge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mpxj.ProjectFile;
import org.mpxj.Task;
import org.mpxj.TaskField;

/** A small hand-written document → Importer → MSPDI → read back: every value must survive. */
class ImporterTest {

  private static final String DOCUMENT =
      """
      {
        "formatVersion": 1,
        "source": {"format": "new", "path": null},
        "project": {
          "name": "Importer test", "title": "Importer test", "guid": "11111111-2222-3333-4444-555555555555",
          "startDate": "2026-03-02T08:00:00", "finishDate": "2026-03-13T17:00:00",
          "scheduleFrom": "start", "defaultCalendarUid": 1,
          "currencySymbol": "EUR", "currencyCode": "EUR", "currencyDigits": 2, "currencySymbolPosition": 3,
          "weekStartDay": "mon", "minutesPerDay": 480, "minutesPerWeek": 2400, "daysPerMonth": 20,
          "defaultStartTime": "08:00", "defaultFinishTime": "17:00", "defaultTaskType": "fixedUnits",
          "defaultDurationUnit": "d", "defaultWorkUnit": "h", "baselineDates": {"0": "2026-03-01T09:00:00"}
        },
        "tasks": [
          {"uid": 0, "id": 0, "name": "Importer test", "outlineLevel": 0, "parentUid": null, "summary": true,
           "duration": {"minutes": 4800, "unit": "d"}, "start": "2026-03-02T08:00:00", "finish": "2026-03-13T17:00:00"},
          {"uid": 1, "id": 1, "guid": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", "name": "Phase A", "outlineLevel": 1,
           "parentUid": 0, "summary": true, "wbs": "1", "outlineNumber": "1",
           "duration": {"minutes": 4800, "unit": "d"}, "start": "2026-03-02T08:00:00", "finish": "2026-03-13T17:00:00",
           "notes": "Summary notes", "baselines": {"0": {"start": "2026-03-02T08:00:00", "finish": "2026-03-13T17:00:00",
           "duration": {"minutes": 4800, "unit": "d"}, "work": {"minutes": 2400, "unit": "h"}, "cost": 1200.5}}},
          {"uid": 2, "id": 2, "name": "Build", "outlineLevel": 2, "parentUid": 1, "wbs": "1.1", "outlineNumber": "1.1",
           "duration": {"minutes": 2400, "unit": "d"}, "start": "2026-03-02T08:00:00", "finish": "2026-03-06T17:00:00",
           "constraintType": "startNoEarlierThan", "constraintDate": "2026-03-02T08:00:00", "deadline": "2026-03-20T17:00:00",
           "percentComplete": 25, "priority": 700, "type": "fixedWork", "effortDriven": true, "estimated": true,
           "work": {"minutes": 2400, "unit": "h"}, "cost": 800, "notes": "Build it",
           "hyperlink": {"text": "Spec", "address": "https://example.test/spec", "subAddress": null},
           "custom": {"text": {"30": "abc", "1": "T1"}, "number": {"1": 42.5}, "flag": {"3": true}, "date": {"1": "2026-04-01T09:00:00"},
                      "cost": {"1": 12.25}, "duration": {"1": {"minutes": 960, "unit": "d"}}, "start": {}, "finish": {}, "outlineCode": {}},
           "baselines": {"0": {"start": "2026-03-02T08:00:00", "finish": "2026-03-06T17:00:00",
           "duration": {"minutes": 2400, "unit": "d"}, "work": {"minutes": 2400, "unit": "h"}, "cost": 800, "fixedCost": 0}}},
          {"uid": 3, "id": 3, "name": "Done", "outlineLevel": 2, "parentUid": 1, "wbs": "1.2", "outlineNumber": "1.2",
           "milestone": true, "duration": {"minutes": 0, "unit": "d"}, "start": "2026-03-13T17:00:00", "finish": "2026-03-13T17:00:00",
           "mode": "manual"},
          {"uid": 4, "id": 4, "name": "", "blank": true, "outlineLevel": 1}
        ],
        "relations": [
          {"predecessorUid": 2, "successorUid": 3, "type": "SS", "lag": {"minutes": 960, "unit": "d"}},
          {"predecessorUid": 1, "successorUid": 3, "type": "FS", "lag": {"minutes": 0, "unit": "d"}}
        ],
        "resources": [
          {"uid": 1, "id": 1, "guid": "99999999-8888-7777-6666-555555555555", "name": "Anna Example", "type": "work",
           "initials": "AE", "email": "anna@example.test", "group": "Dev", "maxUnits": 50, "calendarUid": 2,
           "costRateTables": [[{"from": null, "to": null, "standardRate": 80, "standardRateUnit": "h",
                                "overtimeRate": 120, "overtimeRateUnit": "h", "costPerUse": 5}], [], [], [], []],
           "custom": {"text": {"1": "res text"}, "number": {}, "date": {}, "flag": {}, "cost": {}, "duration": {}, "start": {}, "finish": {}, "outlineCode": {}}}
        ],
        "assignments": [
          {"uid": 1, "taskUid": 2, "resourceUid": 1, "units": 50, "work": {"minutes": 2400, "unit": "h"},
           "start": "2026-03-02T08:00:00", "finish": "2026-03-06T17:00:00", "workContour": "backLoaded", "cost": 800,
           "notes": "half time", "baselines": {"0": {"start": "2026-03-02T08:00:00", "finish": "2026-03-06T17:00:00",
           "work": {"minutes": 2400, "unit": "h"}, "cost": 800}}}
        ],
        "calendars": [
          {"uid": 1, "name": "Standard", "baseUid": null,
           "days": [
             {"type": "working", "hours": [{"from": "08:00", "to": "12:00"}, {"from": "13:00", "to": "17:00"}]},
             {"type": "working", "hours": [{"from": "08:00", "to": "12:00"}, {"from": "13:00", "to": "17:00"}]},
             {"type": "working", "hours": [{"from": "08:00", "to": "12:00"}, {"from": "13:00", "to": "17:00"}]},
             {"type": "working", "hours": [{"from": "08:00", "to": "12:00"}, {"from": "13:00", "to": "17:00"}]},
             {"type": "working", "hours": [{"from": "08:00", "to": "12:00"}, {"from": "13:00", "to": "17:00"}]},
             {"type": "nonWorking", "hours": []},
             {"type": "nonWorking", "hours": []}],
           "exceptions": [
             {"name": "Spring holiday", "from": "2026-04-06", "to": "2026-04-06", "working": false, "hours": []},
             {"name": "Half day", "from": "2026-04-30", "to": "2026-04-30", "working": true, "hours": [{"from": "08:00", "to": "12:00"}]}
           ],
           "workWeeks": []},
          {"uid": 2, "name": "Anna Example", "baseUid": 1, "resourceUid": 1,
           "days": [
             {"type": "default", "hours": []}, {"type": "default", "hours": []}, {"type": "default", "hours": []},
             {"type": "default", "hours": []}, {"type": "nonWorking", "hours": []},
             {"type": "default", "hours": []}, {"type": "default", "hours": []}],
           "exceptions": [], "workWeeks": []}
        ],
        "customFields": [
          {"entity": "task", "kind": "text", "index": 30, "alias": "OvoTaskID", "lookup": []},
          {"entity": "resource", "kind": "text", "index": 1, "alias": "Badge", "lookup": []}
        ]
      }
      """;

  private static JsonNode document;
  private static ProjectFile imported;
  private static ObjectNode again;
  private static Map<Integer, JsonNode> tasks;

  @BeforeAll
  static void importAndRoundTrip() throws Exception {
    document = Json.MAPPER.readTree(DOCUMENT);
    imported = Importer.toProjectFile(document);
    Path xml = Files.createTempFile("filebridge-importer-", ".xml");
    try {
      Bridge.writeDocument("mspdi", xml, document, null);
      String content = Files.readString(xml);
      assertTrue(content.contains("<OutlineLevel>0</OutlineLevel>"), "project summary task outline level 0");
      assertTrue(content.contains("<Alias>OvoTaskID</Alias>"), "Text30 alias in ExtendedAttributes");
      again = Bridge.readDocument(xml);
    } finally {
      Files.deleteIfExists(xml);
    }
    tasks = new HashMap<>();
    for (JsonNode t : again.get("tasks")) {
      tasks.put(t.get("uid").asInt(), t);
    }
  }

  @Test
  void importedProjectStructure() {
    assertEquals(5, imported.getTasks().size());
    Task build = imported.getTaskByUniqueID(2);
    assertNotNull(build);
    assertEquals("Phase A", build.getParentTask().getName());
    assertEquals(0, imported.getTaskByUniqueID(0).getOutlineLevel().intValue());
    assertEquals("abc", build.getText(30));
    assertEquals("OvoTaskID", imported.getCustomFields().get(TaskField.TEXT30).getAlias());
    assertTrue(imported.getTaskByUniqueID(4).getNull(), "blank row is a null task");
    assertEquals(2, imported.getRelations().size());
    assertEquals(1, imported.getResources().size());
    assertEquals(1, imported.getResourceAssignments().size());
    assertEquals(2, imported.getCalendars().size());
    assertEquals("OvoProject", imported.getProjectProperties().getFileApplication());
  }

  @Test
  void tasksSurvive() {
    assertEquals(5, again.get("tasks").size());
    JsonNode summary = tasks.get(0);
    assertEquals(0, summary.get("outlineLevel").asInt());
    assertEquals("Importer test", summary.get("name").asText());

    JsonNode phase = tasks.get(1);
    assertEquals(1, phase.get("outlineLevel").asInt());
    assertEquals(0, phase.get("parentUid").asInt());
    assertTrue(phase.get("summary").asBoolean());
    assertEquals("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", phase.get("guid").asText());
    assertEquals("Summary notes", phase.get("notes").asText());
    assertEquals("2026-03-02T08:00:00", phase.get("baselines").get("0").get("start").asText());
    assertEquals("2026-03-13T17:00:00", phase.get("baselines").get("0").get("finish").asText());

    JsonNode build = tasks.get(2);
    assertEquals(2, build.get("outlineLevel").asInt());
    assertEquals(1, build.get("parentUid").asInt());
    assertEquals("Build", build.get("name").asText());
    assertEquals(2400, build.get("duration").get("minutes").asDouble(), 0.01);
    assertEquals("d", build.get("duration").get("unit").asText());
    assertEquals("2026-03-02T08:00:00", build.get("start").asText());
    assertEquals("2026-03-06T17:00:00", build.get("finish").asText());
    assertEquals("startNoEarlierThan", build.get("constraintType").asText());
    assertEquals("2026-03-02T08:00:00", build.get("constraintDate").asText());
    assertEquals("2026-03-20T17:00:00", build.get("deadline").asText());
    assertEquals(25, build.get("percentComplete").asDouble(), 0.001);
    assertEquals(700, build.get("priority").asInt());
    assertEquals("fixedWork", build.get("type").asText());
    assertTrue(build.get("effortDriven").asBoolean());
    assertTrue(build.get("estimated").asBoolean());
    assertEquals(2400, build.get("work").get("minutes").asDouble(), 0.01);
    assertEquals(800, build.get("cost").asDouble(), 0.001);
    assertEquals("Build it", build.get("notes").asText());
    assertEquals("https://example.test/spec", build.get("hyperlink").get("address").asText());
    assertEquals("Spec", build.get("hyperlink").get("text").asText());
    assertEquals(2400, build.get("baselines").get("0").get("duration").get("minutes").asDouble(), 0.01);
    assertEquals(800, build.get("baselines").get("0").get("cost").asDouble(), 0.001);

    JsonNode custom = build.get("custom");
    assertEquals("abc", custom.get("text").get("30").asText(), "Text30 value");
    assertEquals("T1", custom.get("text").get("1").asText());
    assertEquals(42.5, custom.get("number").get("1").asDouble(), 0.0001);
    assertTrue(custom.get("flag").get("3").asBoolean());
    assertEquals("2026-04-01T09:00:00", custom.get("date").get("1").asText());
    assertEquals(12.25, custom.get("cost").get("1").asDouble(), 0.0001);
    assertEquals(960, custom.get("duration").get("1").get("minutes").asDouble(), 0.01);

    JsonNode done = tasks.get(3);
    assertTrue(done.get("milestone").asBoolean());
    assertEquals("manual", done.get("mode").asText());
    assertEquals(0, done.get("duration").get("minutes").asDouble(), 0.001);

    JsonNode blank = tasks.get(4);
    assertTrue(blank.get("blank").asBoolean());
    assertEquals("", blank.get("name").asText());
  }

  @Test
  void relationsSurvive() {
    assertEquals(2, again.get("relations").size());
    boolean ss = false;
    boolean fs = false;
    for (JsonNode r : again.get("relations")) {
      if (r.get("predecessorUid").asInt() == 2 && r.get("successorUid").asInt() == 3) {
        ss = true;
        assertEquals("SS", r.get("type").asText());
        assertEquals(960, r.get("lag").get("minutes").asDouble(), 0.01);
        assertEquals("d", r.get("lag").get("unit").asText());
      }
      if (r.get("predecessorUid").asInt() == 1 && r.get("successorUid").asInt() == 3) {
        fs = true;
        assertEquals("FS", r.get("type").asText());
        assertEquals(0, r.get("lag").get("minutes").asDouble(), 0.001);
      }
    }
    assertTrue(ss && fs, "both relations present");
  }

  @Test
  void resourcesAssignmentsCalendarsSurvive() {
    JsonNode resource = again.get("resources").get(0);
    assertEquals(1, resource.get("uid").asInt());
    assertEquals("Anna Example", resource.get("name").asText());
    assertEquals("anna@example.test", resource.get("email").asText());
    assertEquals("AE", resource.get("initials").asText());
    assertEquals("Dev", resource.get("group").asText());
    assertEquals(50, resource.get("maxUnits").asDouble(), 0.001);
    assertEquals(2, resource.get("calendarUid").asInt());
    assertEquals("res text", resource.get("custom").get("text").get("1").asText());
    JsonNode tableA = resource.get("costRateTables").get(0);
    assertEquals(1, tableA.size());
    assertEquals(80, tableA.get(0).get("standardRate").asDouble(), 0.001);
    assertEquals(120, tableA.get(0).get("overtimeRate").asDouble(), 0.001);
    assertEquals(5, tableA.get(0).get("costPerUse").asDouble(), 0.001);

    JsonNode assignment = again.get("assignments").get(0);
    assertEquals(2, assignment.get("taskUid").asInt());
    assertEquals(1, assignment.get("resourceUid").asInt());
    assertEquals(50, assignment.get("units").asDouble(), 0.001);
    assertEquals(2400, assignment.get("work").get("minutes").asDouble(), 0.01);
    assertEquals("backLoaded", assignment.get("workContour").asText());
    assertEquals("half time", assignment.get("notes").asText());
    assertEquals("2026-03-02T08:00:00", assignment.get("baselines").get("0").get("start").asText());

    assertEquals(2, again.get("calendars").size());
    JsonNode standard = null;
    JsonNode anna = null;
    for (JsonNode c : again.get("calendars")) {
      if (c.get("uid").asInt() == 1) {
        standard = c;
      }
      if (c.get("uid").asInt() == 2) {
        anna = c;
      }
    }
    assertNotNull(standard);
    assertNotNull(anna);
    assertEquals("Standard", standard.get("name").asText());
    assertEquals(2, standard.get("exceptions").size());
    JsonNode holiday = standard.get("exceptions").get(0);
    assertEquals("Spring holiday", holiday.get("name").asText());
    assertEquals("2026-04-06", holiday.get("from").asText());
    assertEquals(false, holiday.get("working").asBoolean());
    JsonNode halfDay = standard.get("exceptions").get(1);
    assertTrue(halfDay.get("working").asBoolean());
    assertEquals("12:00", halfDay.get("hours").get(0).get("to").asText());
    assertEquals(1, anna.get("baseUid").asInt());
    assertEquals(1, anna.get("resourceUid").asInt());
    assertEquals("nonWorking", anna.get("days").get(4).get("type").asText(), "Friday off");
    assertEquals("default", anna.get("days").get(0).get("type").asText(), "Monday as base");
  }

  @Test
  void customFieldAliasSurvives() {
    boolean text30 = false;
    boolean badge = false;
    for (JsonNode f : again.get("customFields")) {
      if ("task".equals(f.get("entity").asText()) && "text".equals(f.get("kind").asText()) && f.get("index").asInt() == 30) {
        text30 = true;
        assertEquals("OvoTaskID", f.get("alias").asText());
      }
      if ("resource".equals(f.get("entity").asText()) && f.get("index").asInt() == 1) {
        badge = true;
        assertEquals("Badge", f.get("alias").asText());
      }
    }
    assertTrue(text30, "Text30 alias present");
    assertTrue(badge, "resource Text1 alias present");
  }

  @Test
  void projectPropertiesSurvive() {
    JsonNode p = again.get("project");
    assertEquals("Importer test", p.get("title").asText());
    assertEquals("11111111-2222-3333-4444-555555555555", p.get("guid").asText());
    assertEquals("2026-03-02T08:00:00", p.get("startDate").asText());
    assertEquals("EUR", p.get("currencyCode").asText());
    assertEquals(3, p.get("currencySymbolPosition").asInt());
    assertEquals(1, p.get("defaultCalendarUid").asInt());
    // MSPDI has no project-level baseline date element; baselineDates cannot survive this format.
    assertEquals("mspdi", again.get("source").get("format").asText());
  }

  @Test
  void invalidDocumentsAreRejected() throws Exception {
    assertThrows(Importer.InvalidDocumentException.class, () -> Importer.validate(Json.MAPPER.readTree("{\"project\":{}}")));
    assertThrows(Importer.InvalidDocumentException.class, () -> Importer.validate(Json.MAPPER.readTree("[1,2]")));
    assertThrows(Importer.InvalidDocumentException.class, () -> Importer.validate(Json.MAPPER.readTree("{\"tasks\":{}}")));
    Bridge.BridgeException ex =
        assertThrows(
            Bridge.BridgeException.class,
            () -> Bridge.exportMspdi(Json.MAPPER.readTree("{\"tasks\":\"no\"}")));
    assertEquals("INVALID_DOCUMENT", ex.getCode());
  }

  @Test
  void unknownEnumsFallBack() throws Exception {
    JsonNode doc =
        Json.MAPPER.readTree(
            "{\"tasks\":[{\"uid\":7,\"id\":1,\"name\":\"X\",\"outlineLevel\":1,\"constraintType\":\"weird\","
                + "\"type\":\"nope\",\"mode\":\"sideways\",\"duration\":{\"minutes\":480,\"unit\":\"parsecs\"},"
                + "\"fixedCostAccrual\":\"later\",\"priority\":5000}],"
                + "\"relations\":[{\"predecessorUid\":7,\"successorUid\":7,\"type\":\"XX\"}],"
                + "\"resources\":[{\"uid\":1,\"id\":1,\"name\":\"R\",\"type\":\"alien\",\"accrueAt\":\"never\"}],"
                + "\"assignments\":[{\"uid\":1,\"taskUid\":7,\"resourceUid\":1,\"workContour\":\"zigzag\"}],"
                + "\"calendars\":[{\"uid\":1,\"name\":\"C\",\"days\":[{\"type\":\"maybe\"}]}]}");
    ProjectFile file = Importer.toProjectFile(doc);
    Task t = file.getTaskByUniqueID(7);
    assertEquals(org.mpxj.ConstraintType.AS_SOON_AS_POSSIBLE, t.getConstraintType());
    assertEquals(org.mpxj.TaskType.FIXED_UNITS, t.getType());
    assertEquals(org.mpxj.TaskMode.AUTO_SCHEDULED, t.getTaskMode());
    assertEquals(org.mpxj.TimeUnit.DAYS, t.getDuration().getUnits());
    assertEquals(1000, t.getPriority().getValue());
    assertEquals(0, file.getRelations().size(), "self-relation dropped");
    byte[] xml = Bridge.exportMspdi(doc);
    assertTrue(xml.length > 0);
  }
}
