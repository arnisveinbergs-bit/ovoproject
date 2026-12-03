import * as Dialog from '@radix-ui/react-dialog';
import { useTranslation } from 'react-i18next';
import { useUi } from '@/app/store';
import { Button } from '@/ui/button';

/** "Save changes to …?" with Save / Don't save / Cancel; driven by `ui.unsavedPrompt`. */
export const UnsavedDialog = () => {
  const { t } = useTranslation();
  const ui = useUi();
  const prompt = ui.unsavedPrompt;
  if (!prompt) return null;
  const name = ui.fileName ?? t('app.untitled');
  return (
    <Dialog.Root open onOpenChange={(open) => !open && prompt.resolve('cancel')}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-50 w-[440px] max-w-[95vw] -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-surface p-5 shadow-panel"
          onEscapeKeyDown={() => prompt.resolve('cancel')}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            document.getElementById('unsaved-save')?.focus();
          }}
        >
          <Dialog.Title className="text-base font-semibold">
            {t('file.unsavedTitle', { name })}
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-fg-muted">
            {t('file.unsavedBody')}
          </Dialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            <Button onClick={() => prompt.resolve('discard')}>{t('action.dontSave')}</Button>
            <Button onClick={() => prompt.resolve('cancel')}>{t('action.cancel')}</Button>
            <Button id="unsaved-save" variant="primary" onClick={() => prompt.resolve('save')}>
              {t('action.save')}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
