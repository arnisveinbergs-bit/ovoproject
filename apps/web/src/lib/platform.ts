/** True inside the Tauri desktop shell; false in a plain browser (development). */
export const isTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const isMac = (): boolean => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? navigator.userAgent);

export const fileExtension = (name: string): string => {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
};

export const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? path;

/** `File.text()` with a FileReader fallback (jsdom and older WebViews lack `Blob.text`). */
export const readFileText = (file: Blob): Promise<string> =>
  typeof file.text === 'function'
    ? file.text()
    : new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsText(file);
      });

export const readFileBytes = async (file: Blob): Promise<Uint8Array> =>
  typeof file.arrayBuffer === 'function'
    ? new Uint8Array(await file.arrayBuffer())
    : new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
        r.onerror = () => reject(r.error);
        r.readAsArrayBuffer(file);
      });
