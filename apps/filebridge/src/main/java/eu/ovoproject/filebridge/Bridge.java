package eu.ovoproject.filebridge;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Locale;
import org.mpxj.MPXJ;
import org.mpxj.MPXJException;
import org.mpxj.ProjectFile;
import org.mpxj.mspdi.MSPDIWriter;
import org.mpxj.mspdi.SaveVersion;
import org.mpxj.reader.UniversalProjectReader;

/**
 * Reads a project file with MPXJ and maps it to the document tree, and writes documents back
 * (MSPDI with MPXJ, .mpp through the optional Aspose adapter); shared by all modes.
 */
public final class Bridge {

  /** Suffix of the temporary file written next to the target before the atomic replace. */
  public static final String TEMP_SUFFIX = ".tmp-ovoproject";
  /** Suffix of the backup copy made of an existing target before it is replaced. */
  public static final String BACKUP_SUFFIX = ".bak";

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

  // ---------------------------------------------------------------- writing

  /** Normalises a requested write format: "mspdi"/"xml" → "mspdi", "mpp" → "mpp", else null. */
  public static String normalizeWriteFormat(String format) {
    if (format == null) {
      return null;
    }
    switch (format.trim().toLowerCase(Locale.ROOT)) {
      case "mspdi":
      case "xml":
        return "mspdi";
      case "mpp":
        return "mpp";
      default:
        return null;
    }
  }

  /** {@code {"ok":true,"read":[...],"write":{...},"mpxj":"..."}} as answered by op "capabilities". */
  public static ObjectNode capabilities() {
    ObjectNode node = Json.object();
    node.put("ok", true);
    ArrayNode read = node.putArray("read");
    for (String ext : new String[] {"mpp", "mpt", "xml", "mpx"}) {
      read.add(ext);
    }
    ObjectNode write = node.putObject("write");
    write.put("mspdi", true);
    MppWriter mpp = MppWriters.load();
    write.put("mpp", mpp.isAvailable());
    if (!mpp.isAvailable()) {
      write.put("mppReason", mpp.unavailableReason() == null ? "ADAPTER_MISSING" : mpp.unavailableReason());
    }
    node.put("mpxj", mpxjVersion());
    return node;
  }

  /** Builds the MPXJ project from a document; structural problems become INVALID_DOCUMENT. */
  public static ProjectFile importDocument(JsonNode document) throws BridgeException {
    try {
      return Importer.toProjectFile(document);
    } catch (Importer.InvalidDocumentException ex) {
      throw new BridgeException("INVALID_DOCUMENT", ex.getMessage(), ex);
    } catch (RuntimeException ex) {
      throw new BridgeException("MAPPING_ERROR", describe(ex), ex);
    }
  }

  /**
   * The MSPDI writer configured for Microsoft Project 2016/365 and Project Plan 365: MS Project
   * compatible output (not strictly schema-compliant), Project 2016 save version, no timephased
   * data (MS Project regenerates it from the assignments; writing it bloats the file and the
   * bridge does not export it yet).
   */
  static MSPDIWriter mspdiWriter() {
    MSPDIWriter writer = new MSPDIWriter();
    writer.setMicrosoftProjectCompatibleOutput(true);
    writer.setWriteTimephasedData(false);
    writer.setGenerateMissingTimephasedData(false);
    writer.setSaveVersion(SaveVersion.Project2016);
    return writer;
  }

  /** Serialises a document as MSPDI XML bytes (op "export"). */
  public static byte[] exportMspdi(JsonNode document) throws BridgeException {
    ProjectFile project = importDocument(document);
    ByteArrayOutputStream buffer = new ByteArrayOutputStream(1 << 16);
    try {
      mspdiWriter().write(project, buffer);
    } catch (IOException | RuntimeException ex) {
      throw new BridgeException("WRITE_ERROR", describe(ex), ex);
    }
    return buffer.toByteArray();
  }

  /**
   * Writes a document to {@code path} in the given format (op "write"). An existing target is
   * first copied to {@code <path>.bak} (replacing an older backup), the new content goes to
   * {@code <path>.tmp-ovoproject} in the same directory and is then moved over the target.
   *
   * @return {@code {"bytes":N,"backup":"<path>.bak"|null}}
   */
  public static ObjectNode writeDocument(String format, Path path, JsonNode document, Path sourcePath)
      throws BridgeException {
    String normalized = normalizeWriteFormat(format);
    if (normalized == null) {
      throw new BridgeException(
          "UNSUPPORTED_FORMAT", "unsupported write format: \"" + format + "\" (use \"mspdi\" or \"mpp\")", null);
    }
    if (path == null) {
      throw new BridgeException("INVALID_REQUEST", "missing output path", null);
    }
    Path target = path.toAbsolutePath().normalize();
    MppWriter mppWriter = null;
    if ("mpp".equals(normalized)) {
      mppWriter = MppWriters.load();
      if (!mppWriter.isAvailable()) {
        String reason = mppWriter.unavailableReason() == null ? "ADAPTER_MISSING" : mppWriter.unavailableReason();
        String message =
            mppWriter instanceof MppWriters.NoMppWriter
                ? ((MppWriters.NoMppWriter) mppWriter).message()
                : "writing .mpp files is not available (" + reason + ")";
        throw new BridgeException(reason, message, null);
      }
    }
    ProjectFile project = importDocument(document);

    Path directory = target.getParent();
    Path temp = target.resolveSibling(target.getFileName() + TEMP_SUFFIX);
    Path backup = target.resolveSibling(target.getFileName() + BACKUP_SUFFIX);
    boolean hadTarget;
    try {
      if (directory != null) {
        Files.createDirectories(directory);
      }
      hadTarget = Files.isRegularFile(target);
      Files.deleteIfExists(temp);
      if (mppWriter != null) {
        mppWriter.write(project, document, temp, sourcePath);
      } else {
        try (OutputStream out = Files.newOutputStream(temp)) {
          mspdiWriter().write(project, out);
        }
      }
      if (!Files.isRegularFile(temp) || Files.size(temp) == 0) {
        throw new IOException("the writer produced no output");
      }
      if (hadTarget) {
        Files.copy(target, backup, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.COPY_ATTRIBUTES);
      }
      try {
        Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
      } catch (AtomicMoveNotSupportedException ex) {
        Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
      }
      ObjectNode result = Json.object();
      result.put("bytes", Files.size(target));
      if (hadTarget) {
        result.put("backup", backup.toString());
      } else {
        result.putNull("backup");
      }
      return result;
    } catch (IOException | RuntimeException ex) {
      try {
        Files.deleteIfExists(temp);
      } catch (IOException ignored) {
        // Leave the temp file; the next write replaces it.
      }
      throw new BridgeException("WRITE_ERROR", describe(ex), ex);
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
