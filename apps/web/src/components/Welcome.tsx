import { Clock, FolderOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { openPath, openWithDialog } from '@/app/files';
import { clearRecent } from '@/app/recent';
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
      {ui.recent.length > 0 ? (
        <div className="mt-2 w-full max-w-md text-left text-sm">
          <div className="mb-1 flex items-center justify-between text-xs text-fg-muted">
            <span className="flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {t('file.recentTitle')}
            </span>
            <button type="button" className="hover:underline" onClick={clearRecent}>
              {t('menu.clearRecent')}
            </button>
          </div>
          <ul className="divide-y divide-border rounded-md border border-border bg-surface">
            {ui.recent.slice(0, 8).map((x) => (
              <li key={x.path}>
                <button
                  type="button"
                  className="flex w-full flex-col items-start px-3 py-1.5 hover:bg-surface-2"
                  onClick={() => void openPath(x.path)}
                  title={x.path}
                >
                  <span className="truncate font-medium">{x.name}</span>
                  <span className="max-w-full truncate text-xs text-fg-muted">{x.path}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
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
