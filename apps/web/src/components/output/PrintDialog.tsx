import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { desktop } from '@/bridge/tauri';
import { isTauri } from '@/lib/platform';
import { Button } from '@/ui/button';
import { localToMs } from '@ovoproject/core';
import { monthsBetween } from '../views/calendar';
import { PAPERS, pageArea, printSpan, type PrintKind, type PrintSettings } from './print';

const input = 'h-8 w-full rounded-md border border-border bg-surface px-2 text-sm';

export interface PrintDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initial: PrintSettings;
  /** Page layout of the current view; decides which options apply. */
  kind: PrintKind;
  rowCount: number;
  /** Extent of the printed tasks (local epoch ms); the calendar's page estimate. */
  dataRange: { min: number; max: number };
  /** Mounts the print layout; resolves once every page is rendered. */
  prepare: (
    settings: PrintSettings,
    onProgress: (done: number, total: number) => void,
  ) => Promise<void>;
  cleanup: () => void;
}

/** Page setup (content, paper, orientation, fit, timescale, title) and the print trigger. */
export const PrintDialog = ({
  open,
  onOpenChange,
  initial,
  kind,
  rowCount,
  dataRange,
  prepare,
  cleanup,
}: PrintDialogProps) => {
  const { t } = useTranslation('output');
  const [s, setS] = useState<PrintSettings>(initial);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  useEffect(() => {
    if (open) setS(initial);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const area = pageArea(s);
  const rowsPerPage = Math.max(1, Math.floor((area.height - 58) / 28 - 1));
  const set = (patch: Partial<PrintSettings>) => setS((x) => ({ ...x, ...patch }));
  const hasContent = kind === 'gantt' || kind === 'usage';
  const hasDates = hasContent || kind === 'calendar';
  const hasFit = kind !== 'calendar' && kind !== 'timeline';
  const span = printSpan(dataRange.min, dataRange.max, s, localToMs);
  const monthPages = kind === 'calendar' ? monthsBetween(span.min, span.max).length : 0;
  const hint =
    kind === 'usage'
      ? t('print.usageHint')
      : kind === 'network'
        ? t('print.networkHint')
        : kind === 'calendar'
          ? t('print.calendarHint')
          : kind === 'timeline'
            ? t('print.timelineHint')
            : t('print.hint');

  const print = async () => {
    setProgress({ done: 0, total: 1 });
    try {
      await prepare(s, (done, total) => setProgress({ done, total }));
      document.body.classList.add('printing');
      onOpenChange(false);
      await new Promise((r) => setTimeout(r, 50));
      if (isTauri()) {
        try {
          await desktop.print();
        } catch {
          window.print();
        }
      } else window.print();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      // Chrome blocks until the dialog closes; WebKit returns at once, so keep the layout a moment.
      // Development aid: `window.__ovoPrintHold = true` keeps the print layout mounted for inspection.
      const hold =
        import.meta.env.DEV && (window as unknown as { __ovoPrintHold?: boolean }).__ovoPrintHold;
      if (!hold)
        setTimeout(() => {
          document.body.classList.remove('printing');
          cleanup();
        }, 1500);
      setProgress(null);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[520px] max-w-[95vw] -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-surface p-5 shadow-panel">
          <Dialog.Title className="text-base font-semibold">{t('print.title')}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-fg-muted">
            {hint}
          </Dialog.Description>
          <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <label className="col-span-2 flex flex-col gap-1">
              <span className="text-fg-muted">{t('print.header')}</span>
              <input
                className={input}
                value={s.title}
                onChange={(e) => set({ title: e.target.value })}
                placeholder={t('print.headerHint')}
              />
            </label>
            {hasContent ? (
              <label className="flex flex-col gap-1">
                <span className="text-fg-muted">{t('print.content')}</span>
                <select
                  className={input}
                  value={s.content}
                  onChange={(e) => set({ content: e.target.value as PrintSettings['content'] })}
                >
                  <option value="both">
                    {kind === 'usage' ? t('print.contentTableUsage') : t('print.contentTableGantt')}
                  </option>
                  <option value="table">{t('print.contentTable')}</option>
                  <option value="gantt">
                    {kind === 'usage' ? t('print.contentUsage') : t('print.contentGantt')}
                  </option>
                </select>
              </label>
            ) : null}
            <label className="flex flex-col gap-1">
              <span className="text-fg-muted">{t('print.paper')}</span>
              <select
                className={input}
                value={s.paper}
                onChange={(e) => set({ paper: e.target.value as PrintSettings['paper'] })}
              >
                {PAPERS.map((p) => (
                  <option key={p} value={p}>
                    {p.toUpperCase()}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="flex flex-col gap-1">
              <legend className="text-fg-muted">{t('print.orientation')}</legend>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="print-orientation"
                  checked={s.landscape}
                  onChange={() => set({ landscape: true })}
                />
                {t('print.landscape')}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="print-orientation"
                  checked={!s.landscape}
                  onChange={() => set({ landscape: false })}
                />
                {t('print.portrait')}
              </label>
            </fieldset>
            <fieldset className={hasDates ? 'flex flex-col gap-1' : 'hidden'}>
              <legend className="text-fg-muted">{t('print.dates')}</legend>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="print-dates"
                  checked={s.dates === 'all'}
                  onChange={() => set({ dates: 'all' })}
                />
                {t('print.datesAll')}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="print-dates"
                  checked={s.dates === 'range'}
                  onChange={() => set({ dates: 'range' })}
                />
                {t('print.datesRange')}
              </label>
              {s.dates === 'range' ? (
                <div className="flex gap-2">
                  <input
                    type="date"
                    className={input}
                    value={s.from}
                    onChange={(e) => set({ from: e.target.value })}
                  />
                  <input
                    type="date"
                    className={input}
                    value={s.to}
                    onChange={(e) => set({ to: e.target.value })}
                  />
                </div>
              ) : null}
            </fieldset>
            {hasFit ? (
              <label className="col-span-2 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={s.fitWidth}
                  onChange={(e) => set({ fitWidth: e.target.checked })}
                />
                {t('print.fitWidth')}
              </label>
            ) : null}
            {kind === 'calendar' ? (
              <div className="col-span-2 text-xs text-fg-muted">{t('print.calendarPages', { count: monthPages })}</div>
            ) : null}
            {hasContent ? (
              <div className="col-span-2 text-xs text-fg-muted">
                {t('print.rowsPerPage', { rows: rowsPerPage })} ·{' '}
                {t('print.pageOf', {
                  page: 1,
                  pages: Math.max(1, Math.ceil(rowCount / rowsPerPage)),
                })}
              </div>
            ) : null}
          </div>
          {progress ? (
            <p className="mt-3 text-sm text-fg-muted">{t('print.preparing', progress)}</p>
          ) : null}
          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <Button variant="outline">{t('common:action.cancel')}</Button>
            </Dialog.Close>
            <Button variant="primary" disabled={!!progress} onClick={() => void print()}>
              {t('print.printButton')}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
