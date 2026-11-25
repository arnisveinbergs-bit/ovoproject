import * as Dialog from '@radix-ui/react-dialog';
import type { SaveFormat } from '@ovoproject/core';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { saveDocument } from '@/app/save';
import { writers } from '@/app/writers';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const FORMATS: SaveFormat[] = ['ovoproj', 'mspdi', 'mpp'];

/** Format chooser shown by "Save as…"; the native file dialog (desktop) follows. */
export const SaveAsDialog = ({ open, onOpenChange }: Props) => {
  const { t } = useTranslation();
  const [format, setFormat] = useState<SaveFormat>('ovoproj');
  const [avail, setAvail] = useState<
    Record<SaveFormat, { available: boolean; reason: string | null }>
  >({
    ovoproj: { available: true, reason: null },
    mspdi: { available: false, reason: 'BRIDGE_OFF' },
    mpp: { available: false, reason: 'BRIDGE_OFF' },
  });
  const [busy, setBusy] = useState(false);
  const [omitCosts, setOmitCosts] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void Promise.all(
      FORMATS.map(async (f) => [f, await writers.get(f)!.availability()] as const),
    ).then((entries) => {
      if (!cancelled) setAvail(Object.fromEntries(entries) as typeof avail);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const chosenUnavailable = !avail[format].available;

  const confirm = async () => {
    setBusy(true);
    try {
      const ok = await saveDocument(format, null, { omitCosts });
      if (ok) onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[520px] max-w-[95vw] -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-surface p-5 shadow-panel">
          <Dialog.Title className="text-base font-semibold">{t('file.saveAsTitle')}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-fg-muted">
            {t('file.saveAsHint')}
          </Dialog.Description>
          <div
            className="mt-4 flex flex-col gap-2"
            role="radiogroup"
            aria-label={t('file.saveAsTitle')}
          >
            {FORMATS.map((f) => {
              const a = avail[f];
              const selected = f === format;
              return (
                <label
                  key={f}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-md border p-3',
                    selected
                      ? 'border-accent bg-accent-soft/40'
                      : 'border-border hover:bg-surface-2',
                    !a.available && 'opacity-70',
                  )}
                >
                  <input
                    type="radio"
                    name="save-format"
                    className="mt-1"
                    checked={selected}
                    onChange={() => setFormat(f)}
                  />
                  <span className="flex-1">
                    <span className="block text-sm font-medium">{t(`file.format.${f}`)}</span>
                    <span className="block text-xs text-fg-muted">{t(`file.format.${f}Hint`)}</span>
                    {!a.available ? (
                      <span className="mt-1 block text-xs text-warning">
                        {t(`file.reason.${a.reason ?? 'BRIDGE_OFF'}`)}
                      </span>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
          {format === 'mspdi' ? (
            <div className="mt-3 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={omitCosts}
                  onChange={(e) => setOmitCosts(e.target.checked)}
                />
                {t('file.omitCosts')}
              </label>
              <p className="ml-6 text-xs text-fg-muted">{t('file.omitCostsHint')}</p>
            </div>
          ) : null}
          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <Button variant="outline">{t('action.cancel')}</Button>
            </Dialog.Close>
            {chosenUnavailable && format === 'mpp' ? (
              <Button
                variant="secondary"
                disabled={busy || !avail.mspdi.available}
                onClick={() => setFormat('mspdi')}
              >
                {t('file.saveAsXml')}
              </Button>
            ) : null}
            <Button
              variant="primary"
              disabled={busy || chosenUnavailable}
              onClick={() => void confirm()}
            >
              {t('action.save')}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
