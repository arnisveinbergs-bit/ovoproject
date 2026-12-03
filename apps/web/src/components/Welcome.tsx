import { FolderOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { openWithDialog } from '@/app/files';
import { useUi } from '@/app/store';
import { projectBridge } from '@/bridge';
import { Button } from '@/ui/button';

export const Welcome = () => {
  const { t } = useTranslation();
  const ui = useUi();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-xl font-semibold">{t('file.openTitle')}</h1>
      <p className="max-w-md text-sm text-fg-muted">{t('file.supported')}</p>
      <p className="text-sm text-fg-muted">{t('file.dropHint')}</p>
      <Button variant="primary" onClick={() => void openWithDialog()}>
        <FolderOpen className="h-4 w-4" />
        {t('action.open')}
      </Button>
      {ui.bridgeAvailable === false ? (
        <p className="max-w-md rounded-md border border-warning/40 bg-surface-2 p-3 text-xs text-fg-muted">
          {t('file.bridgeUnavailable')}{' '}
          {projectBridge().kind === 'http' ? (
            <code className="font-mono">{t('file.bridgeDevHint')}</code>
          ) : ui.bridgeError ? (
            <span className="mt-1 block break-words font-mono">
              {t('file.bridgeReason', { message: ui.bridgeError })}
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
};
