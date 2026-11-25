package eu.ovoproject.filebridge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mpxj.ProjectFile;

/**
 * Sample .mpp → Mapper → Importer → MSPDI → UniversalProjectReader → Mapper: the two documents
 * must agree on everything the web app edits.
 */
class RoundTripTest {

  private static final Path SAMPLE = Paths.get("..", "..", "samples", "ProjectGrindu2026_10_ver1.mpp").normalize();

  private static ObjectNode original;
  private static ObjectNode again;
  private static final List<String> DIFFS = new ArrayList<>();

  @BeforeAll
  static void roundTrip() throws Exception {
    assertTrue(Files.isRegularFile(SAMPLE), "sample file missing: " + SAMPLE.toAbsolutePath());
    original = Bridge.readDocument(SAMPLE);
    ProjectFile imported = Importer.toProjectFile(original);
    Path xml = Files.createTempFile("filebridge-roundtrip-", ".xml");
    try {
      Bridge.writeDocument("mspdi", xml, original, null);
      assertTrue(Files.size(xml) > 0, "written MSPDI is empty");
      again = Bridge.readDocument(xml);
    } finally {
      Files.deleteIfExists(xml);
    }
    assertEquals(517, imported.getTasks().size(), "imported tasks");
  }

  private static void diff(String what, Object expected, Object actual) {
    if (!Objects.equals(expected, actual)) {
      DIFFS.add(what + ": expected " + expected + " but was " + actual);
    }
  }

  private static void report(String context) {
    if (!DIFFS.isEmpty()) {
      StringBuilder sb = new StringBuilder(context + ": " + DIFFS.size() + " difference(s)\n");
      int shown = 0;
      for (String d : DIFFS) {
        if (shown++ >= 60) {
          sb.append("  ...\n");
          break;
        }
        sb.append("  ").append(d).append('\n');
      }
      DIFFS.clear();
      throw new AssertionError(sb.toString());
    }
  }

  private static Map<Integer, JsonNode> byUid(JsonNode array) {
    Map<Integer, JsonNode> map = new LinkedHashMap<>();
    for (JsonNode n : array) {
      map.put(n.get("uid").asInt(), n);
    }
    return map;
  }

  private static String str(JsonNode node, String field) {
    JsonNode v = node.get(field);
    return v == null || v.isNull() ? null : v.asText();
  }

  private static Double minutes(JsonNode node, String field) {
    JsonNode v = node.get(field);
    return v == null || v.isNull() ? null : Double.valueOf(v.get("minutes").asDouble());
  }

  private static boolean close(Double a, Double b) {
    if (a == null || b == null) {
      return Objects.equals(a, b);
    }
    return Math.abs(a - b) <= 0.01;
  }

  @Test
  void counts() {
    assertEquals(517, original.get("tasks").size(), "original tasks");
    diff("tasks", original.get("tasks").size(), again.get("tasks").size());
    diff("relations", original.get("relations").size(), again.get("relations").size());
    diff("resources", original.get("resources").size(), again.get("resources").size());
    diff("assignments", original.get("assignments").size(), again.get("assignments").size());
    diff("calendars", original.get("calendars").size(), again.get("calendars").size());
    assertEquals(383, original.get("relations").size());
    assertEquals(13, original.get("resources").size());
    assertEquals(107, original.get("assignments").size());
    assertEquals(16, original.get("calendars").size());
    report("counts");
  }

  @Test
  void tasks() {
    Map<Integer, JsonNode> a = byUid(original.get("tasks"));
    Map<Integer, JsonNode> b = byUid(again.get("tasks"));
    int i = 0;
    for (Map.Entry<Integer, JsonNode> e : a.entrySet()) {
      JsonNode t1 = e.getValue();
      JsonNode t2 = b.get(e.getKey());
      String ctx = "task uid " + e.getKey() + " (" + str(t1, "name") + ")";
      if (t2 == null) {
        DIFFS.add(ctx + ": missing after round trip");
        continue;
      }
      // Row order must match too.
      JsonNode byIndex = again.get("tasks").get(i++);
      diff(ctx + " row order", t1.get("uid").asInt(), byIndex.get("uid").asInt());
      diff(ctx + " name", str(t1, "name"), str(t2, "name"));
      diff(ctx + " blank", t1.get("blank").asBoolean(), t2.get("blank").asBoolean());
      diff(ctx + " outlineLevel", t1.get("outlineLevel").asInt(), t2.get("outlineLevel").asInt());
      diff(ctx + " parentUid", str(t1, "parentUid"), str(t2, "parentUid"));
      diff(ctx + " start", str(t1, "start"), str(t2, "start"));
      diff(ctx + " finish", str(t1, "finish"), str(t2, "finish"));
      if (!close(minutes(t1, "duration"), minutes(t2, "duration"))) {
        DIFFS.add(ctx + " duration minutes: " + minutes(t1, "duration") + " vs " + minutes(t2, "duration"));
      }
      diff(ctx + " constraintType", str(t1, "constraintType"), str(t2, "constraintType"));
      diff(ctx + " constraintDate", str(t1, "constraintDate"), str(t2, "constraintDate"));
      diff(ctx + " deadline", str(t1, "deadline"), str(t2, "deadline"));
      diff(ctx + " percentComplete", t1.get("percentComplete").asDouble(), t2.get("percentComplete").asDouble());
      diff(ctx + " milestone", t1.get("milestone").asBoolean(), t2.get("milestone").asBoolean());
      diff(ctx + " active", t1.get("active").asBoolean(), t2.get("active").asBoolean());
      diff(ctx + " mode", str(t1, "mode"), str(t2, "mode"));
      diff(ctx + " notes", str(t1, "notes"), str(t2, "notes"));
      diff(ctx + " priority", t1.get("priority").asInt(), t2.get("priority").asInt());
      JsonNode b1 = t1.get("baselines").get("0");
      JsonNode b2 = t2.get("baselines").get("0");
      diff(ctx + " baseline0 start", b1 == null ? null : str(b1, "start"), b2 == null ? null : str(b2, "start"));
      diff(ctx + " baseline0 finish", b1 == null ? null : str(b1, "finish"), b2 == null ? null : str(b2, "finish"));
    }
    for (Integer uid : b.keySet()) {
      if (!a.containsKey(uid)) {
        DIFFS.add("task uid " + uid + ": appeared after round trip");
      }
    }
    report("tasks");
  }

  @Test
  void relations() {
    Map<String, Integer> a = new HashMap<>();
    Map<String, Integer> b = new HashMap<>();
    for (JsonNode r : original.get("relations")) {
      a.merge(relationKey(r), 1, Integer::sum);
    }
    for (JsonNode r : again.get("relations")) {
      b.merge(relationKey(r), 1, Integer::sum);
    }
    for (Map.Entry<String, Integer> e : a.entrySet()) {
      diff("relation " + e.getKey(), e.getValue(), b.getOrDefault(e.getKey(), 0));
    }
    for (Map.Entry<String, Integer> e : b.entrySet()) {
      if (!a.containsKey(e.getKey())) {
        DIFFS.add("relation " + e.getKey() + ": appeared after round trip");
      }
    }
    report("relations");
  }

  private static String relationKey(JsonNode r) {
    double lag = r.get("lag").get("minutes").asDouble();
    return r.get("predecessorUid").asInt()
        + "->"
        + r.get("successorUid").asInt()
        + " "
        + r.get("type").asText()
        + " lag="
        + Math.round(lag * 100) / 100.0;
  }

  @Test
  void resources() {
    Map<Integer, JsonNode> a = byUid(original.get("resources"));
    Map<Integer, JsonNode> b = byUid(again.get("resources"));
    for (Map.Entry<Integer, JsonNode> e : a.entrySet()) {
      JsonNode r1 = e.getValue();
      JsonNode r2 = b.get(e.getKey());
      String ctx = "resource uid " + e.getKey();
      if (r2 == null) {
        DIFFS.add(ctx + ": missing after round trip");
        continue;
      }
      diff(ctx + " name", str(r1, "name"), str(r2, "name"));
      diff(ctx + " type", str(r1, "type"), str(r2, "type"));
      diff(ctx + " email", str(r1, "email"), str(r2, "email"));
    }
    report("resources");
  }

  @Test
  void assignments() {
    Map<String, Integer> a = new HashMap<>();
    Map<String, Integer> b = new HashMap<>();
    for (JsonNode n : original.get("assignments")) {
      a.merge(n.get("taskUid").asInt() + "/" + n.get("resourceUid").asInt(), 1, Integer::sum);
    }
    for (JsonNode n : again.get("assignments")) {
      b.merge(n.get("taskUid").asInt() + "/" + n.get("resourceUid").asInt(), 1, Integer::sum);
    }
    for (Map.Entry<String, Integer> e : a.entrySet()) {
      diff("assignment " + e.getKey(), e.getValue(), b.getOrDefault(e.getKey(), 0));
    }
    report("assignments");
  }

  @Test
  void calendars() {
    Map<Integer, JsonNode> a = byUid(original.get("calendars"));
    Map<Integer, JsonNode> b = byUid(again.get("calendars"));
    for (Map.Entry<Integer, JsonNode> e : a.entrySet()) {
      JsonNode c1 = e.getValue();
      JsonNode c2 = b.get(e.getKey());
      String ctx = "calendar uid " + e.getKey() + " (" + str(c1, "name") + ")";
      if (c2 == null) {
        DIFFS.add(ctx + ": missing after round trip");
        continue;
      }
      diff(ctx + " name", str(c1, "name"), str(c2, "name"));
      // A derived calendar that no resource uses (MPXJ's "Unnamed Resource" placeholder) cannot be
      // expressed in MSPDI; MPXJ writes it flattened as a base calendar. Everything else must keep
      // its base calendar.
      boolean orphanDerived = c1.hasNonNull("baseUid") && !c1.hasNonNull("resourceUid");
      if (!orphanDerived || c2.hasNonNull("baseUid")) {
        diff(ctx + " baseUid", str(c1, "baseUid"), str(c2, "baseUid"));
      }
      for (int d = 0; d < 7; d++) {
        JsonNode d1 = c1.get("days").get(d);
        JsonNode d2 = c2.get("days").get(d);
        diff(ctx + " day " + d + " type", str(d1, "type"), str(d2, "type"));
        diff(ctx + " day " + d + " hours", d1.get("hours").toString(), d2.get("hours").toString());
      }
      diff(ctx + " exceptions", c1.get("exceptions").size(), c2.get("exceptions").size());
    }
    report("calendars");
  }

  @Test
  void projectProperties() {
    JsonNode p1 = original.get("project");
    JsonNode p2 = again.get("project");
    diff("project startDate", str(p1, "startDate"), str(p2, "startDate"));
    diff("project finishDate", str(p1, "finishDate"), str(p2, "finishDate"));
    diff("project currencySymbol", str(p1, "currencySymbol"), str(p2, "currencySymbol"));
    diff("project currencyCode", str(p1, "currencyCode"), str(p2, "currencyCode"));
    diff("project currencyDigits", p1.get("currencyDigits").asInt(), p2.get("currencyDigits").asInt());
    diff("project currencySymbolPosition", p1.get("currencySymbolPosition").asInt(), p2.get("currencySymbolPosition").asInt());
    diff("project minutesPerDay", p1.get("minutesPerDay").asInt(), p2.get("minutesPerDay").asInt());
    diff("project minutesPerWeek", p1.get("minutesPerWeek").asInt(), p2.get("minutesPerWeek").asInt());
    diff("project defaultCalendarUid", str(p1, "defaultCalendarUid"), str(p2, "defaultCalendarUid"));
    diff("project title", str(p1, "title"), str(p2, "title"));
    diff("project guid", str(p1, "guid"), str(p2, "guid"));
    diff("project weekStartDay", str(p1, "weekStartDay"), str(p2, "weekStartDay"));
    diff("project defaultTaskType", str(p1, "defaultTaskType"), str(p2, "defaultTaskType"));
    diff("source format", "mspdi", str(again.get("source"), "format"));
    report("project");
  }
}
