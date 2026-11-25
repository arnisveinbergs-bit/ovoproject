package eu.ovoproject.filebridge;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/** The "write" op: backup and atomic replace; the "capabilities" op shape. */
class WriteOpTest {

  private static ObjectNode document(String title) throws Exception {
    return (ObjectNode)
        Json.MAPPER.readTree(
            "{\"project\":{\"title\":\"" + title + "\",\"startDate\":\"2026-01-05T08:00:00\"},"
                + "\"tasks\":[{\"uid\":1,\"id\":1,\"name\":\"" + title + " task\",\"outlineLevel\":1,"
                + "\"duration\":{\"minutes\":480,\"unit\":\"d\"},\"start\":\"2026-01-05T08:00:00\",\"finish\":\"2026-01-05T17:00:00\"}]}");
  }

  @Test
  void secondWriteKeepsBackupOfFirstContent() throws Exception {
    Path dir = Files.createTempDirectory("filebridge-writeop-");
    Path target = dir.resolve("plan.xml");
    try {
      ObjectNode first = Main.handleRequest(
          Json.MAPPER.writeValueAsString(
              Json.object().put("id", 1).put("op", "write").put("format", "mspdi").put("path", target.toString())
                  .set("document", document("First"))));
      assertTrue(first.get("ok").asBoolean(), first.toString());
      assertTrue(first.get("backup").isNull(), "no backup on first write");
      assertEquals(Files.size(target), first.get("bytes").asLong());
      byte[] firstBytes = Files.readAllBytes(target);
      assertTrue(new String(firstBytes).contains("First task"));

      ObjectNode second = Main.handleRequest(
          Json.MAPPER.writeValueAsString(
              Json.object().put("id", 2).put("op", "write").put("format", "mspdi").put("path", target.toString())
                  .set("document", document("Second"))));
      assertTrue(second.get("ok").asBoolean(), second.toString());
      Path backup = dir.resolve("plan.xml.bak");
      assertEquals(backup.toString(), second.get("backup").asText());
      assertTrue(Files.isRegularFile(backup), ".bak created on second write");
      assertArrayEquals(firstBytes, Files.readAllBytes(backup), ".bak holds the first content");
      assertTrue(new String(Files.readAllBytes(target)).contains("Second task"));
      assertNotEquals(firstBytes.length, 0);
      assertFalse(Files.exists(dir.resolve("plan.xml" + Bridge.TEMP_SUFFIX)), "temp file removed");
      try (Stream<Path> files = Files.list(dir)) {
        assertEquals(2, files.count(), "only target and .bak remain");
      }
    } finally {
      try (Stream<Path> files = Files.list(dir)) {
        files.forEach(p -> p.toFile().delete());
      }
      Files.deleteIfExists(dir);
    }
  }

  @Test
  void writeErrors() throws Exception {
    Path dir = Files.createTempDirectory("filebridge-writeop-");
    try {
      ObjectNode unsupported = Main.handleRequest(
          Json.MAPPER.writeValueAsString(
              Json.object().put("id", 3).put("op", "write").put("format", "pdf").put("path", dir.resolve("x.pdf").toString())
                  .set("document", document("X"))));
      assertFalse(unsupported.get("ok").asBoolean());
      assertEquals("UNSUPPORTED_FORMAT", unsupported.get("error").get("code").asText());

      ObjectNode invalid = Main.handleRequest(
          "{\"id\":4,\"op\":\"write\",\"format\":\"mspdi\",\"path\":\"" + dir.resolve("y.xml") + "\",\"document\":{\"tasks\":5}}");
      assertFalse(invalid.get("ok").asBoolean());
      assertEquals("INVALID_DOCUMENT", invalid.get("error").get("code").asText());

      ObjectNode mpp = Main.handleRequest(
          Json.MAPPER.writeValueAsString(
              Json.object().put("id", 5).put("op", "write").put("format", "mpp").put("path", dir.resolve("z.mpp").toString())
                  .set("document", document("Z"))));
      assertFalse(mpp.get("ok").asBoolean());
      String code = mpp.get("error").get("code").asText();
      assertTrue(code.equals("ADAPTER_MISSING") || code.equals("LICENSE_MISSING"), code);
      assertFalse(Files.exists(dir.resolve("z.mpp")));
    } finally {
      try (Stream<Path> files = Files.list(dir)) {
        files.forEach(p -> p.toFile().delete());
      }
      Files.deleteIfExists(dir);
    }
  }

  @Test
  void exportOpReturnsXml() throws Exception {
    ObjectNode response = Main.handleRequest(
        Json.MAPPER.writeValueAsString(
            Json.object().put("id", "e").put("op", "export").put("format", "mspdi").set("document", document("Exported"))));
    assertTrue(response.get("ok").asBoolean(), response.toString());
    String content = response.get("content").asText();
    assertTrue(content.startsWith("<?xml"), content.substring(0, Math.min(40, content.length())));
    assertTrue(content.contains("<Name>Exported task</Name>"));
    assertTrue(content.contains("<SaveVersion>14</SaveVersion>"), "Project 2016 save version");
  }

  @Test
  void capabilitiesShape() throws Exception {
    ObjectNode response = Main.handleRequest("{\"id\":9,\"op\":\"capabilities\"}");
    assertTrue(response.get("ok").asBoolean());
    assertEquals(9, response.get("id").asInt());
    JsonNode read = response.get("read");
    assertEquals(4, read.size());
    assertEquals("mpp", read.get(0).asText());
    JsonNode write = response.get("write");
    assertTrue(write.get("mspdi").asBoolean());
    assertFalse(write.get("mpp").asBoolean(), "no Aspose adapter in the default build");
    String reason = write.get("mppReason").asText();
    assertTrue(reason.equals("ADAPTER_MISSING") || reason.equals("LICENSE_MISSING"), reason);
    assertEquals(Bridge.mpxjVersion(), response.get("mpxj").asText());
  }
}
