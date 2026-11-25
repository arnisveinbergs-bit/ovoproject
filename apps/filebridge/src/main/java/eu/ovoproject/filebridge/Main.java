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
 *   filebridge read &lt;path&gt;      print the document JSON for one file
 *   filebridge stdio             JSON-lines request/response protocol on stdin/stdout
 *   filebridge serve [port]      HTTP server on 127.0.0.1 (default port 4711)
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
    ERR.println("usage: filebridge read <path> | stdio | serve [port]");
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

  private static int statusFor(String code) {
    switch (code) {
      case "INVALID_REQUEST":
        return 400;
      case "FILE_NOT_FOUND":
        return 404;
      case "FILE_NOT_READABLE":
      case "UNSUPPORTED_FORMAT":
      case "READ_ERROR":
        return 422;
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
