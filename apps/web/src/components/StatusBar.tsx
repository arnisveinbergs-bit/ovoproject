import { useTranslation } from 'react-i18next';
import { useSession, useUi } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import { fmtDate } from '@ovoproject/shared';

export const StatusBar = () => {
  const { t } = useTranslation();
  const { doc } = useSession();
  const ui = useUi();
  const locale = currentLocale();
  const count = doc.tasks.filter((x) => !x.blank && x.outlineLevel > 0).length;
  const selected = ui.selectedUid === null ? null : doc.tasks.find((x) => x.uid === ui.selectedUid);
  return (
    <footer className="flex h-7 items-center gap-4 border-t bg-surface px-3 text-xs text-fg-muted">
      {ui.busy ? <span className="text-fg">{ui.busy}</span> : null}
      {ui.hasProject ? <span>{t('status.tasks', { count })}</span> : null}
      {ui.hasProject && doc.project.startDate ? (
        <span>
          {t('project.start')}: {fmtDate(doc.project.startDate, locale)}
        </span>
      ) : null}
      {ui.hasProject && doc.project.finishDate ? (
        <span>
          {t('project.finish')}: {fmtDate(doc.project.finishDate, locale)}
        </span>
      ) : null}
      {selected ? <span>{t('status.selected', { row: selected.id })}</span> : null}
      <span className="ml-auto">
        {t('status.bridge', { state: ui.bridgeAvailable ? t('status.bridgeOn') : t('status.bridgeOff') })}
      </span>
    </footer>
  );
};
