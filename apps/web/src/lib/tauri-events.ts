/**
 * Events from the desktop shell that are meant for one window. Every web view receives every
 * event, so the shell puts the target window's label in the payload (`emit_window` in lib.rs)
 * and this helper drops the ones addressed elsewhere.
 */
export const listenHere = async <T extends object>(
  event: string,
  handler: (payload: T) => void,
): Promise<() => void> => {
  const [{ listen }, { getCurrentWindow }] = await Promise.all([
    import('@tauri-apps/api/event'),
    import('@tauri-apps/api/window'),
  ]);
  const mine = getCurrentWindow().label;
  return listen<T & { label?: string }>(event, (e) => {
    if (e.payload.label === mine) handler(e.payload);
  });
};
