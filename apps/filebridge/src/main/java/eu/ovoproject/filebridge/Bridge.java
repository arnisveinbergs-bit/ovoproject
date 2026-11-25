package eu.ovoproject.filebridge;

import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.mpxj.MPXJ;
import org.mpxj.MPXJException;
import org.mpxj.ProjectFile;
import org.mpxj.reader.UniversalProjectReader;

/** Reads a project file with MPXJ and maps it to the document tree; shared by all modes. */
public final class Bridge {

  static {
    quietLogging();
  }

  private Bridge() {}

  /** Error raised while reading a file, with a stable machine-readable code. */
  public static final class BridgeException extends Exception {
    private final String code;

    public BridgeException(String code, String message, Throwable cause) {
      super(message, cause);
      this.code = code;
    }

    public String getCode() {
      return code;
    }

    public ObjectNode toJson() {
      return Json.error(code, getMessage());
    }
  }

  /**
   * Keeps log4j-api quiet when no logging provider is on the classpath (MPXJ's dependencies use
   * it): route it to the simple logger on stderr and silence the status logger.
   */
  public static void quietLogging() {
    System.setProperty(
        "log4j2.loggerContextFactory", "org.apache.logging.log4j.simple.SimpleLoggerContextFactory");
    System.setProperty("log4j2.statusLoggerLevel", "OFF");
    System.setProperty("log4j2.StatusLogger.level", "OFF");
    System.setProperty("org.apache.logging.log4j.simplelog.StatusLogger.level", "OFF");
    System.setProperty("log4j2.simplelogLevel", "ERROR");
    System.setProperty("org.apache.logging.log4j.simplelog.level", "ERROR");
    System.setProperty("log4j2.simplelogLogFile", "system.err");
    System.setProperty("org.apache.logging.log4j.simplelog.logFile", "system.err");
  }

  /** MPXJ library version, reported by /health. */
  public static String mpxjVersion() {
    return MPXJ.VERSION;
  }

  /** Reads a project file from disk with MPXJ. */
  public static ProjectFile readProject(Path path) throws BridgeException {
    if (path == null) {
      throw new BridgeException("INVALID_REQUEST", "missing file path", null);
    }
    File file = path.toFile();
    if (!file.exists()) {
      throw new BridgeException("FILE_NOT_FOUND", "file not found: " + path, null);
    }
    if (!file.isFile() || !file.canRead()) {
      throw new BridgeException("FILE_NOT_READABLE", "not a readable file: " + path, null);
    }
    ProjectFile project;
    try {
      project = new UniversalProjectReader().read(file);
    } catch (MPXJException ex) {
      throw new BridgeException("READ_ERROR", describe(ex), ex);
    } catch (RuntimeException | OutOfMemoryError ex) {
      throw new BridgeException("READ_ERROR", describe(ex), ex);
    }
    if (project == null) {
      throw new BridgeException(
          "UNSUPPORTED_FORMAT", "unsupported or unrecognised project file format: " + path, null);
    }
    return project;
  }

  /** Reads and maps a file; {@code source.path} is the given path. */
  public static ObjectNode readDocument(Path path) throws BridgeException {
    return readDocument(path, path.toString());
  }

  /** Reads and maps a file; {@code source.path} and the format are derived from {@code displayName}. */
  public static ObjectNode readDocument(Path path, String displayName) throws BridgeException {
    ProjectFile project = readProject(path);
    try {
      String format = Mapper.sourceFormat(displayName == null ? path.toString() : displayName, project);
      return Mapper.toDocument(project, format, displayName);
    } catch (RuntimeException ex) {
      throw new BridgeException("MAPPING_ERROR", describe(ex), ex);
    }
  }

  /**
   * Reads a project from raw bytes: writes them to a temporary file carrying the original
   * extension (MPXJ sniffs content, the extension decides the reported source format), reads
   * it and deletes the temporary file.
   */
  public static ObjectNode readDocument(byte[] bytes, String name) throws BridgeException {
    if (bytes == null || bytes.length == 0) {
      throw new BridgeException("INVALID_REQUEST", "empty request body", null);
    }
    String ext = Mapper.extension(name);
    Path temp;
    try {
      temp = Files.createTempFile("filebridge-", ext.isEmpty() ? ".bin" : "." + ext);
      Files.write(temp, bytes);
    } catch (IOException ex) {
      throw new BridgeException("IO_ERROR", "could not write temporary file: " + ex.getMessage(), ex);
    }
    try {
      return readDocument(temp, name == null || name.isBlank() ? temp.getFileName().toString() : name);
    } finally {
      try {
        Files.deleteIfExists(temp);
      } catch (IOException ignored) {
        // Best effort: the temp directory is cleaned by the OS eventually.
      }
    }
  }

  private static String describe(Throwable ex) {
    Throwable root = ex;
    while (root.getCause() != null && root.getCause() != root) {
      root = root.getCause();
    }
    String message = ex.getMessage();
    if (message == null || message.isBlank()) {
      message = ex.getClass().getSimpleName();
    }
    if (root != ex && root.getMessage() != null && !root.getMessage().isBlank()) {
      message = message + " (" + root.getClass().getSimpleName() + ": " + root.getMessage() + ")";
    }
    return message;
  }
}
