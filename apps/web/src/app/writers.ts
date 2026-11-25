import { serializeNative, WriterRegistry, type ProjectFileWriter, type SaveFormat, type WriteRequest } from '@ovoproject/core';
import { projectBridge } from '@/bridge';
import { desktop } from '@/bridge/tauri';
import { isTauri } from '@/lib/platform';

/** Native `.ovoproj`: JSON written by the shell (desktop) or handed back for download (browser). */
class OvoprojWriter implements ProjectFileWriter {
  readonly format: SaveFormat = 'ovoproj';
  async availability() {
    return { available: true, reason: null };
  }
  async write({ document, path }: WriteRequest) {
    const content = serializeNative(document, path);
    if (path && isTauri()) {
      const backup = await desktop.writeTextFile(path, content);
      return { path, bytes: content.length, backup };
    }
    return { path: null, bytes: content.length, backup: null, content };
  }
}

/** Project XML through the bridge (MPXJ). */
class MspdiWriter implements ProjectFileWriter {
  readonly format: SaveFormat = 'mspdi';
  async availability() {
    const ok = await projectBridge().available();
    return { available: ok, reason: ok ? null : 'BRIDGE_OFF' };
  }
  async write({ document, path, sourcePath }: WriteRequest) {
    if (path && isTauri()) {
      const r = await projectBridge().writePath('mspdi', path, document, sourcePath);
      return { path, bytes: r.bytes, backup: r.backup };
    }
    const content = await projectBridge().exportContent('mspdi', document);
    return { path: null, bytes: content.byteLength, backup: null, content };
  }
}

/** `.mpp` through the bridge's Aspose adapter, when it is built and licensed. */
class MppWriter implements ProjectFileWriter {
  readonly format: SaveFormat = 'mpp';
  async availability() {
    const bridge = projectBridge();
    if (!(await bridge.available())) return { available: false, reason: 'BRIDGE_OFF' };
    try {
      const caps = await bridge.capabilities();
      return { available: caps.write.mpp, reason: caps.write.mpp ? null : (caps.write.mppReason ?? 'ADAPTER_MISSING') };
    } catch {
      return { available: false, reason: 'BRIDGE_OFF' };
    }
  }
  async write({ document, path, sourcePath }: WriteRequest) {
    if (path && isTauri()) {
      const r = await projectBridge().writePath('mpp', path, document, sourcePath);
      return { path, bytes: r.bytes, backup: r.backup };
    }
    const content = await projectBridge().exportContent('mpp', document);
    return { path: null, bytes: content.byteLength, backup: null, content };
  }
}

export const writers = new WriterRegistry().register(new OvoprojWriter()).register(new MspdiWriter()).register(new MppWriter());
