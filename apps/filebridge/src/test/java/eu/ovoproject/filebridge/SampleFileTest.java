package eu.ovoproject.filebridge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mpxj.ProjectFile;
import org.mpxj.writer.FileFormat;
import org.mpxj.writer.UniversalProjectWriter;

/** Maps the sample .mpp and checks the counts and a few known values. */
class SampleFileTest {

  private static final Path SAMPLE = Paths.get("..", "..", "samples", "ProjectGrindu2026_10_ver1.mpp").normalize();

  private static ObjectNode doc;

  @BeforeAll
  static void readSample() throws Exception {
    assertTrue(Files.isRegularFile(SAMPLE), "sample file missing: " + SAMPLE.toAbsolutePath());
    doc = Bridge.readDocument(SAMPLE);
    assertNotNull(doc);
  }

  @Test
  void documentHeader() {
    assertEquals(1, doc.get("formatVersion").asInt());
    assertEquals("mpp", doc.get("source").get("format").asText());
    assertEquals(480, doc.get("project").get("minutesPerDay").asInt());
  }

  @Test
  void taskRows() {
    JsonNode tasks = doc.get("tasks");
    assertEquals(517, tasks.size(), "task rows");
    int named = 0;
    int blank = 0;
    int withBaseline0Start = 0;
    JsonNode summary = null;
    for (JsonNode t : tasks) {
      if (t.get("uid").asInt() == 0) {
        summary = t;
      }
      if (t.get("blank").asBoolean()) {
        blank++;
      } else if (!t.get("name").asText().isEmpty() && t.get("outlineLevel").asInt() >= 1) {
        named++;
      }
      JsonNode b0 = t.get("baselines").get("0");
      if (b0 != null && b0.hasNonNull("start")) {
        withBaseline0Start++;
      }
    }
    assertEquals(507, named, "named rows with outlineLevel >= 1");
    assertEquals(9, blank, "blank rows");
    assertNotNull(summary, "project summary task (uid 0)");
    assertEquals(0, summary.get("outlineLevel").asInt(), "summary task outline level");
    assertTrue(withBaseline0Start >= 350, "tasks with baseline 0 start: " + withBaseline0Start);
  }

  @Test
  void relations() {
    JsonNode relations = doc.get("relations");
    assertEquals(383, relations.size(), "relations");
    Map<String, Integer> byType = new HashMap<>();
    for (JsonNode r : relations) {
      byType.merge(r.get("type").asText(), 1, Integer::sum);
    }
    assertEquals(307, byType.getOrDefault("FS", 0), "FS");
    assertEquals(60, byType.getOrDefault("SS", 0), "SS");
    assertEquals(13, byType.getOrDefault("FF", 0), "FF");
    assertEquals(3, byType.getOrDefault("SF", 0), "SF");
  }

  @Test
  void resourcesAssignmentsCalendars() {
    assertEquals(13, doc.get("resources").size(), "resources");
    assertEquals(107, doc.get("assignments").size(), "assignments");
    assertEquals(16, doc.get("calendars").size(), "calendars");
  }

  @Test
  void standardCalendarHours() {
    JsonNode standard = null;
    for (JsonNode c : doc.get("calendars")) {
      if ("Standard".equals(c.get("name").asText())) {
        standard = c;
        break;
      }
    }
    assertNotNull(standard, "Standard calendar");
    JsonNode days = standard.get("days");
    assertEquals(7, days.size());
    JsonNode monday = days.get(0);
    assertEquals("working", monday.get("type").asText());
    assertEquals(2, monday.get("hours").size(), "Monday ranges");
    assertEquals("08:00", monday.get("hours").get(0).get("from").asText());
    assertEquals("12:00", monday.get("hours").get(0).get("to").asText());
    assertEquals("13:00", monday.get("hours").get(1).get("from").asText());
    assertEquals("17:00", monday.get("hours").get(1).get("to").asText());
    assertEquals("nonWorking", days.get(5).get("type").asText(), "Saturday");
    assertEquals("nonWorking", days.get(6).get("type").asText(), "Sunday");
  }

  @Test
  void jsonRoundTripIsLossless() throws IOException {
    byte[] bytes = Json.MAPPER.writeValueAsBytes(doc);
    JsonNode again = Json.MAPPER.readTree(bytes);
    assertEquals(doc, again, "serialised then re-read tree differs");
  }

  @Test
  void mspdiExportYieldsSameCounts() throws Exception {
    ProjectFile project = Bridge.readProject(SAMPLE);
    Path xml = Files.createTempFile("filebridge-sample-", ".xml");
    try {
      new UniversalProjectWriter(FileFormat.MSPDI).write(project, xml.toFile());
      ObjectNode fromXml = Bridge.readDocument(xml);
      assertEquals("mspdi", fromXml.get("source").get("format").asText());
      assertEquals(doc.get("tasks").size(), fromXml.get("tasks").size(), "task rows from MSPDI");
      assertEquals(doc.get("relations").size(), fromXml.get("relations").size(), "relations from MSPDI");
    } finally {
      Files.deleteIfExists(xml);
    }
  }
}
