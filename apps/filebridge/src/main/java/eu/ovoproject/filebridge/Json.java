package eu.ovoproject.filebridge;

import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.core.json.JsonWriteFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

/** Shared Jackson configuration and small helpers for building the document tree. */
public final class Json {

  private Json() {}

  /** Compact UTF-8 output; NaN/Infinity are never written (the mapper filters them). */
  public static final ObjectMapper MAPPER =
      new ObjectMapper()
          .disable(SerializationFeature.INDENT_OUTPUT)
          .disable(SerializationFeature.FAIL_ON_EMPTY_BEANS)
          .enable(JsonWriteFeature.WRITE_NAN_AS_STRINGS.mappedFeature())
          .enable(JsonGenerator.Feature.AUTO_CLOSE_TARGET);

  public static ObjectNode object() {
    return MAPPER.createObjectNode();
  }

  public static ArrayNode array() {
    return MAPPER.createArrayNode();
  }

  /** Error envelope used by every mode: {"code":..., "message":...}. */
  public static ObjectNode error(String code, String message) {
    ObjectNode node = object();
    node.put("code", code);
    node.put("message", message == null ? "" : message);
    return node;
  }

  /** Adds a string field, or JSON null when the value is null. */
  public static void putString(ObjectNode node, String field, String value) {
    if (value == null) {
      node.putNull(field);
    } else {
      node.put(field, value);
    }
  }

  /** Adds a numeric field; null, NaN and infinities become JSON null. */
  public static void putNumber(ObjectNode node, String field, Number value) {
    if (value == null) {
      node.putNull(field);
      return;
    }
    double d = value.doubleValue();
    if (Double.isNaN(d) || Double.isInfinite(d)) {
      node.putNull(field);
    } else {
      node.put(field, d);
    }
  }

  /** Adds an integer field or JSON null. */
  public static void putInteger(ObjectNode node, String field, Integer value) {
    if (value == null) {
      node.putNull(field);
    } else {
      node.put(field, value.intValue());
    }
  }

  /** Converts a Number to a finite double, with a fallback for null/NaN/infinite values. */
  public static double finite(Number value, double fallback) {
    if (value == null) {
      return fallback;
    }
    double d = value.doubleValue();
    return Double.isNaN(d) || Double.isInfinite(d) ? fallback : d;
  }
}
