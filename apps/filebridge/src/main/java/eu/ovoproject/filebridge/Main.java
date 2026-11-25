package eu.ovoproject.filebridge;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.PrintStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * Entry point of the OvoProject file bridge.
 *
 * <pre>
 *   filebridge read &lt;path&gt;                                      print the document JSON for one file
 *   filebridge write &lt;format&gt; &lt;out-path&gt; &lt;document.json&gt; [sourcePath]  write a document (mspdi | mpp)
 *   filebridge capabilities                                     print what this build can read and write
 *   filebridge stdio                                            JSON-lines request/response protocol on stdin/stdout
 *   filebridge serve [port]                                     HTTP server on 127.0.0.1 (default port 4711)
 * </pre>
 *
 * Stdout is reserved for protocol output; all logging goes to stderr.
 */
public final class Main {

  public static final int DEFAULT_PORT = 4711;

  private static final Pattern LOCAL_ORIGIN =
      Pattern.compile("^https?://(localhost|127\\.0\\.0\\.1|\\[::1\\])(:\\d+)?$", Pattern.CASE_INSENSITIVE);

  private static final PrintStream OUT = new PrintStream(System.out, false, StandardCharsets.UTF_8);
  private static final PrintStream ERR = new PrintStream(System.err, true, StandardCharsets.UTF_8);

  private Main() {}

  public static void main(String[] args) {
    Bridge.quietLogging();
    if (args.length == 0) {
      usage();
      System.exit(2);
    }
    try {
      switch (args[0]) {
        case "read":
          if (args.length < 2) {
            usage();
            System.exit(2);
          }
          System.exit(read(args[1]));
          break;
        case "write":
          if (args.length < 4) {
            usage();
            System.exit(2);
          }
          System.exit(write(args[1], args[2], args[3], args.length > 4 ? args[4] : null));
          break;
        case "capabilities":
          writeLine(Bridge.capabilities());
          break;
        case "stdio":
          stdio();
          break;
        case "serve":
          serve(args.length > 1 ? Integer.parseInt(args[1]) : DEFAULT_PORT);
          break;
        case "--version":
        case "version":
          OUT.println("filebridge (MPXJ " + Bridge.mpxjVersion() + ")");
          OUT.flush();
          break;
        default:
          usage();
          System.exit(2);
      }
    } catch (Exception ex) {
      ERR.println("filebridge: " + ex);
      System.exit(1);
    }
  }

  private static void usage() {
    ERR.println(
        "usage: filebridge read <path> | write <mspdi|mpp> <out-path> <document.json> [sourcePath]"
            + " | capabilities | stdio | serve [port]");
  }

  // ---------------------------------------------------------------- read

  private static int read(String path) throws IOException {
    try {
      ObjectNode doc = Bridge.readDocument(Paths.get(path));
      writeLine(doc);
      return 0;
    } catch (Bridge.BridgeException ex) {
      ObjectNode envelope = Json.object();
      envelope.set("error", ex.toJson());
      writeLine(envelope);
      return 1;
    }
  }

  private static int write(String format, String outPath, String documentPath, String sourcePath) throws IOException {
    JsonNode document;
    try {
      document = Json.MAPPER.readTree(Paths.get(documentPath).toFile());
    } catch (IOException ex) {
      ObjectNode envelope = Json.object();
      envelope.set("error", Json.error("INVALID_DOCUMENT", "cannot read document JSON: " + ex.getMessage()));
      writeLine(envelope);
      return 1;
    }
    try {
      ObjectNode result =
          Bridge.writeDocument(format, Paths.get(outPath), document, sourcePath == null ? null : Paths.get(sourcePath));
      ObjectNode response = Json.object();
      response.put("ok", true);
      response.setAll(result);
      writeLine(response);
      return 0;
    } catch (Bridge.BridgeException ex) {
      ObjectNode envelope = Json.object();
      envelope.set("error", ex.toJson());
      writeLine(envelope);
      return 1;
    }
  }

  private static void writeLine(JsonNode node) throws IOException {
    OUT.write(Json.MAPPER.writeValueAsBytes(node));
    OUT.write('\n');
    OUT.flush();
  }

  // ---------------------------------------------------------------- stdio

  private static void stdio() throws IOException {
    BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
    String line;
    while ((line = in.readLine()) != null) {
      if (line.isBlank()) {
        continue;
      }
      writeLine(handleRequest(line));
    }
  }

  /** Handles one JSON-lines request and returns the response object. */
  static ObjectNode handleRequest(String line) {
    JsonNode request;
    try {
      request = Json.MAPPER.readTree(line);
    } catch (IOException ex) {
      return failure(null, "INVALID_REQUEST", "request is not valid JSON: " + ex.getMessage());
    }
    JsonNode id = request.get("id");
    if (!request.isObject()) {
      return failure(id, "INVALID_REQUEST", "request must be a JSON object");
    }
    String op = request.path("op").asText("");
    switch (op) {
      case "ping": {
        ObjectNode response = success(id);
        response.put("pong", true);
        return response;
      }
      case "read": {
        JsonNode pathNode = request.get("path");
        if (pathNode == null || !pathNode.isTextual() || pathNode.asText().isBlank()) {
          return failure(id, "INVALID_REQUEST", "\"path\" is required for op \"read\"");
        }
        try {
          ObjectNode doc = Bridge.readDocument(Paths.get(pathNode.asText()));
          ObjectNode response = success(id);
          response.set("document", doc);
          return response;
        } catch (Bridge.BridgeException ex) {
          ObjectNode response = failure(id, ex.getCode(), ex.getMessage());
          return response;
        } catch (RuntimeException ex) {
          return failure(id, "INTERNAL_ERROR", String.valueOf(ex));
        }
      }
      case "capabilities": {
        ObjectNode response = success(id);
        response.setAll(Bridge.capabilities());
        response.set("id", id == null ? Json.MAPPER.nullNode() : id);
        return response;
      }
      case "write": {
        JsonNode pathNode = request.get("path");
        if (pathNode == null || !pathNode.isTextual() || pathNode.asText().isBlank()) {
          return failure(id, "INVALID_REQUEST", "\"path\" is required for op \"write\"");
        }
        JsonNode document = request.get("document");
        if (document == null || !document.isObject()) {
          return failure(id, "INVALID_DOCUMENT", "\"document\" (object) is required for op \"write\"");
        }
        JsonNode sourceNode = request.get("sourcePath");
        Path sourcePath =
            sourceNode != null && sourceNode.isTextual() && !sourceNode.asText().isBlank()
                ? Paths.get(sourceNode.asText())
                : null;
        try {
          ObjectNode result =
              Bridge.writeDocument(request.path("format").asText("mspdi"), Paths.get(pathNode.asText()), document, sourcePath);
          ObjectNode response = success(id);
          response.setAll(result);
          return response;
        } catch (Bridge.BridgeException ex) {
          return failure(id, ex.getCode(), ex.getMessage());
        } catch (RuntimeException ex) {
          return failure(id, "INTERNAL_ERROR", String.valueOf(ex));
        }
      }
      case "export": {
        JsonNode document = request.get("document");
        if (document == null || !document.isObject()) {
          return failure(id, "INVALID_DOCUMENT", "\"document\" (object) is required for op \"export\"");
        }
        String format = Bridge.normalizeWriteFormat(request.path("format").asText("mspdi"));
        if (!"mspdi".equals(format)) {
          return failure(id, "UNSUPPORTED_FORMAT", "op \"export\" supports only format \"mspdi\"");
        }
        try {
          byte[] xml = Bridge.exportMspdi(document);
          ObjectNode response = success(id);
          response.put("content", new String(xml, StandardCharsets.UTF_8));
          return response;
        } catch (Bridge.BridgeException ex) {
          return failure(id, ex.getCode(), ex.getMessage());
        } catch (RuntimeException ex) {
          return failure(id, "INTERNAL_ERROR", String.valueOf(ex));
        }
      }
      default:
        return failure(id, "UNKNOWN_OP", "unknown op: \"" + op + "\"");
    }
  }

  private static ObjectNode success(JsonNode id) {
    ObjectNode response = Json.object();
    response.set("id", id == null ? Json.MAPPER.nullNode() : id);
    response.put("ok", true);
    return response;
  }

  private static ObjectNode failure(JsonNode id, String code, String message) {
    ObjectNode response = Json.object();
    response.set("id", id == null ? Json.MAPPER.nullNode() : id);
    response.put("ok", false);
    response.set("error", Json.error(code, message));
    return response;
  }

  // ---------------------------------------------------------------- serve

  private static void serve(int port) throws IOException {
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
    server.createContext("/health", Main::handleHealth);
    server.createContext("/read", Main::handleRead);
    server.createContext("/read-bytes", Main::handleReadBytes);
    server.createContext("/capabilities", Main::handleCapabilities);
    server.createContext("/write", Main::handleWrite);
    server.createContext("/export", Main::handleExport);
    server.createContext("/", exchange -> sendError(exchange, 404, "NOT_FOUND", "no such endpoint"));
    server.setExecutor(Executors.newFixedThreadPool(4));
    server.start();
    ERR.println("listening on http://127.0.0.1:" + server.getAddress().getPort());
    Runtime.getRuntime().addShutdownHook(new Thread(() -> server.stop(0)));
  }

  private static void handleHealth(HttpExchange exchange) throws IOException {
    if (preflight(exchange)) {
      return;
    }
    if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
      sendError(exchange, 405, "METHOD_NOT_ALLOWED", "use GET");
      return;
    }
    ObjectNode body = Json.object();
    body.put("ok", true);
    body.put("version", Bridge.mpxjVersion());
    sendJson(exchange, 200, body);
  }

  private static void handleRead(HttpExchange exchange) throws IOException {
    if (preflight(exchange)) {
      return;
    }
    if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
      sendError(exchange, 405, "METHOD_NOT_ALLOWED", "use POST");
      return;
    }
    byte[] bytes = readBody(exchange);
    JsonNode request;
    try {
      request = Json.MAPPER.readTree(bytes);
    } catch (IOException ex) {
      sendError(exchange, 400, "INVALID_REQUEST", "body is not valid JSON: " + ex.getMessage());
      return;
    }
    JsonNode pathNode = request == null ? null : request.get("path");
    if (pathNode == null || !pathNode.isTextual() || pathNode.asText().isBlank()) {
      sendError(exchange, 400, "INVALID_REQUEST", "\"path\" is required");
      return;
    }
    try {
      Path path = Paths.get(pathNode.asText());
      sendJson(exchange, 200, Bridge.readDocument(path));
    } catch (Bridge.BridgeException ex) {
      sendError(exchange, statusFor(ex.getCode()), ex.getCode(), ex.getMessage());
    } catch (RuntimeException ex) {
      sendError(exchange, 500, "INTERNAL_ERROR", String.valueOf(ex));
    }
  }

  private static void handleReadBytes(HttpExchange exchange) throws IOException {
    if (preflight(exchange)) {
      return;
    }
    if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
      sendError(exchange, 405, "METHOD_NOT_ALLOWED", "use POST");
      return;
    }
    String name = queryParams(exchange.getRequestURI()).get("name");
    if (name == null || name.isBlank()) {
      sendError(exchange, 400, "INVALID_REQUEST", "query parameter \"name\" (file name with extension) is required");
      return;
    }
    byte[] bytes = readBody(exchange);
    try {
      sendJson(exchange, 200, Bridge.readDocument(bytes, name));
    } catch (Bridge.BridgeException ex) {
      sendError(exchange, statusFor(ex.getCode()), ex.getCode(), ex.getMessage());
    } catch (RuntimeException ex) {
      sendError(exchange, 500, "INTERNAL_ERROR", String.valueOf(ex));
    }
  }

  private static void handleCapabilities(HttpExchange exchange) throws IOException {
    if (preflight(exchange)) {
      return;
    }
    if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
      sendError(exchange, 405, "METHOD_NOT_ALLOWED", "use GET");
      return;
    }
    sendJson(exchange, 200, Bridge.capabilities());
  }

  /** POST /write with the same JSON body as the stdio "write" op (format, path, document, sourcePath). */
  private static void handleWrite(HttpExchange exchange) throws IOException {
    if (preflight(exchange)) {
      return;
    }
    if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
      sendError(exchange, 405, "METHOD_NOT_ALLOWED", "use POST");
      return;
    }
    byte[] bytes = readBody(exchange);
    JsonNode request;
    try {
      request = Json.MAPPER.readTree(bytes);
    } catch (IOException ex) {
      sendError(exchange, 400, "INVALID_REQUEST", "body is not valid JSON: " + ex.getMessage());
      return;
    }
    if (request == null || !request.isObject()) {
      sendError(exchange, 400, "INVALID_REQUEST", "body must be a JSON object");
      return;
    }
    JsonNode pathNode = request.get("path");
    if (pathNode == null || !pathNode.isTextual() || pathNode.asText().isBlank()) {
      sendError(exchange, 400, "INVALID_REQUEST", "\"path\" is required");
      return;
    }
    JsonNode document = request.get("document");
    if (document == null || !document.isObject()) {
      sendError(exchange, 422, "INVALID_DOCUMENT", "\"document\" (object) is required");
      return;
    }
    JsonNode sourceNode = request.get("sourcePath");
    Path sourcePath =
        sourceNode != null && sourceNode.isTextual() && !sourceNode.asText().isBlank()
            ? Paths.get(sourceNode.asText())
            : null;
    try {
      ObjectNode result =
          Bridge.writeDocument(request.path("format").asText("mspdi"), Paths.get(pathNode.asText()), document, sourcePath);
      ObjectNode body = Json.object();
      body.put("ok", true);
      body.setAll(result);
      sendJson(exchange, 200, body);
    } catch (Bridge.BridgeException ex) {
      sendError(exchange, statusFor(ex.getCode()), ex.getCode(), ex.getMessage());
    } catch (RuntimeException ex) {
      sendError(exchange, 500, "INTERNAL_ERROR", String.valueOf(ex));
    }
  }

  /** POST /export?format=mspdi with the document as body; answers the XML bytes directly. */
  private static void handleExport(HttpExchange exchange) throws IOException {
    if (preflight(exchange)) {
      return;
    }
    if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
      sendError(exchange, 405, "METHOD_NOT_ALLOWED", "use POST");
      return;
    }
    String format = Bridge.normalizeWriteFormat(queryParams(exchange.getRequestURI()).getOrDefault("format", "mspdi"));
    if (!"mspdi".equals(format)) {
      sendError(exchange, 422, "UNSUPPORTED_FORMAT", "/export supports only format=mspdi");
      return;
    }
    byte[] bytes = readBody(exchange);
    JsonNode document;
    try {
      document = Json.MAPPER.readTree(bytes);
    } catch (IOException ex) {
      sendError(exchange, 400, "INVALID_REQUEST", "body is not valid JSON: " + ex.getMessage());
      return;
    }
    if (document == null || !document.isObject()) {
      sendError(exchange, 422, "INVALID_DOCUMENT", "body must be the document JSON object");
      return;
    }
    try {
      byte[] xml = Bridge.exportMspdi(document);
      String name = exportFileName(document);
      exchange.getResponseHeaders().set("Content-Type", "application/xml; charset=utf-8");
      exchange.getResponseHeaders().set("Content-Disposition", "attachment; filename=\"" + name + "\"");
      exchange.sendResponseHeaders(200, xml.length);
      try (OutputStream out = exchange.getResponseBody()) {
        out.write(xml);
      }
    } catch (Bridge.BridgeException ex) {
      sendError(exchange, statusFor(ex.getCode()), ex.getCode(), ex.getMessage());
    } catch (RuntimeException ex) {
      sendError(exchange, 500, "INTERNAL_ERROR", String.valueOf(ex));
    }
  }

  /** A safe ASCII download name derived from the document's title/name, default "project.xml". */
  private static String exportFileName(JsonNode document) {
    JsonNode project = document.path("project");
    String base = null;
    for (String field : new String[] {"title", "name"}) {
      JsonNode v = project.get(field);
      if (v != null && v.isTextual() && !v.asText().isBlank()) {
        base = v.asText();
        break;
      }
    }
    if (base == null) {
      JsonNode path = document.path("source").get("path");
      if (path != null && path.isTextual() && !path.asText().isBlank()) {
        String p = path.asText().replace('\\', '/');
        base = p.substring(p.lastIndexOf('/') + 1);
        int dot = base.lastIndexOf('.');
        if (dot > 0) {
          base = base.substring(0, dot);
        }
      }
    }
    if (base == null || base.isBlank()) {
      base = "project";
    }
    String safe = base.replaceAll("[^A-Za-z0-9._-]+", "_");
    if (safe.length() > 80) {
      safe = safe.substring(0, 80);
    }
    return safe + ".xml";
  }

  private static int statusFor(String code) {
    switch (code) {
      case "INVALID_REQUEST":
        return 400;
      case "FILE_NOT_FOUND":
        return 404;
      case "FILE_NOT_READABLE":
      case "UNSUPPORTED_FORMAT":
      case "READ_ERROR":
      case "INVALID_DOCUMENT":
      case "MAPPING_ERROR":
        return 422;
      case "LICENSE_MISSING":
      case "ADAPTER_MISSING":
        return 501;
      default:
        return 500;
    }
  }

  /** Adds CORS headers for local origins and answers OPTIONS; returns true when the request is done. */
  private static boolean preflight(HttpExchange exchange) throws IOException {
    Headers headers = exchange.getResponseHeaders();
    String origin = exchange.getRequestHeaders().getFirst("Origin");
    if (origin != null && LOCAL_ORIGIN.matcher(origin).matches()) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Vary", "Origin");
      headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      headers.set("Access-Control-Allow-Headers", "Content-Type, X-Requested-With");
      headers.set("Access-Control-Max-Age", "600");
    }
    if ("OPTIONS".equalsIgnoreCase(exchange.getRequestMethod())) {
      exchange.sendResponseHeaders(204, -1);
      exchange.close();
      return true;
    }
    return false;
  }

  private static byte[] readBody(HttpExchange exchange) throws IOException {
    try (InputStream in = exchange.getRequestBody()) {
      return in.readAllBytes();
    }
  }

  private static Map<String, String> queryParams(URI uri) {
    Map<String, String> result = new HashMap<>();
    String query = uri.getRawQuery();
    if (query == null) {
      return result;
    }
    for (String pair : query.split("&")) {
      if (pair.isEmpty()) {
        continue;
      }
      int eq = pair.indexOf('=');
      String key = eq < 0 ? pair : pair.substring(0, eq);
      String value = eq < 0 ? "" : pair.substring(eq + 1);
      result.put(
          URLDecoder.decode(key, StandardCharsets.UTF_8), URLDecoder.decode(value, StandardCharsets.UTF_8));
    }
    return result;
  }

  private static void sendError(HttpExchange exchange, int status, String code, String message)
      throws IOException {
    ObjectNode body = Json.object();
    body.set("error", Json.error(code, message));
    sendJson(exchange, status, body);
  }

  private static void sendJson(HttpExchange exchange, int status, JsonNode body) throws IOException {
    byte[] bytes = Json.MAPPER.writeValueAsBytes(body);
    exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
    exchange.sendResponseHeaders(status, bytes.length);
    try (OutputStream out = exchange.getResponseBody()) {
      out.write(bytes);
    }
  }
}
