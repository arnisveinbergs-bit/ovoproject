package eu.ovoproject.filebridge;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.Path;
import org.mpxj.ProjectFile;

/** Locates the optional Aspose-backed {@link MppWriter} without a compile-time dependency. */
public final class MppWriters {

  public static final String ASPOSE_CLASS = "eu.ovoproject.filebridge.aspose.AsposeMppWriter";

  private static volatile MppWriter cached;

  private MppWriters() {}

  /** The Aspose adapter when it is on the class path, otherwise a {@link NoMppWriter}. */
  public static MppWriter load() {
    MppWriter writer = cached;
    if (writer == null) {
      synchronized (MppWriters.class) {
        writer = cached;
        if (writer == null) {
          writer = locate();
          cached = writer;
        }
      }
    }
    return writer;
  }

  private static MppWriter locate() {
    try {
      Class<?> cls = Class.forName(ASPOSE_CLASS);
      Object instance = cls.getDeclaredConstructor().newInstance();
      if (instance instanceof MppWriter) {
        return (MppWriter) instance;
      }
      return new NoMppWriter("ADAPTER_MISSING", ASPOSE_CLASS + " does not implement MppWriter");
    } catch (ClassNotFoundException ex) {
      return new NoMppWriter("ADAPTER_MISSING", "the Aspose .mpp adapter is not part of this build");
    } catch (ReflectiveOperationException | LinkageError ex) {
      // The adapter class exists but the Aspose library does not: treat it like a missing adapter.
      return new NoMppWriter("ADAPTER_MISSING", "the Aspose .mpp adapter could not be loaded: " + ex);
    }
  }

  /** Placeholder returned when no .mpp writer is present. */
  public static final class NoMppWriter implements MppWriter {
    private final String reason;
    private final String message;

    public NoMppWriter(String reason, String message) {
      this.reason = reason;
      this.message = message;
    }

    @Override
    public boolean isAvailable() {
      return false;
    }

    @Override
    public String unavailableReason() {
      return reason;
    }

    public String message() {
      return message;
    }

    @Override
    public void write(ProjectFile file, JsonNode document, Path out, Path sourcePath) throws IOException {
      throw new IOException(message);
    }
  }
}
