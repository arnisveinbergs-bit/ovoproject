package eu.ovoproject.filebridge;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.Path;
import org.mpxj.ProjectFile;

/**
 * Writes a binary {@code .mpp} file. MPXJ cannot do this; the only implementation lives in the
 * optional {@code aspose} Maven profile ({@code eu.ovoproject.filebridge.aspose.AsposeMppWriter})
 * and is looked up by reflection in {@link MppWriters}.
 */
public interface MppWriter {

  /** True when this writer can produce .mpp files right now (library present and licensed). */
  boolean isAvailable();

  /**
   * Machine-readable reason when {@link #isAvailable()} is false: {@code ADAPTER_MISSING} (no
   * implementation on the class path) or {@code LICENSE_MISSING} (implementation present, licence
   * file not found or rejected). Null when available.
   */
  String unavailableReason();

  /**
   * Writes the document as .mpp.
   *
   * @param file the MPXJ project built from the document (same content as {@code document})
   * @param document the OvoProject document JSON
   * @param out destination; the caller handles backup and atomic replacement
   * @param sourcePath the original .mpp the document was read from, or null for a new file
   */
  void write(ProjectFile file, JsonNode document, Path out, Path sourcePath) throws IOException;
}
