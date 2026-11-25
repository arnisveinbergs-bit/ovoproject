import type { DisplayRow, ViewKind } from '@ovoproject/core';
import { LOCALE_TAGS } from '@ovoproject/shared';
import { useTranslation } from 'react-i18next';
import { selectOnly, setUi, useSession, useUi } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import type { ZoomLevel } from '../gantt';
import { ResourceUsageView, TaskUsageView } from './usage';

export interface OtherViewsProps {
  view: ViewKind;
  rows: DisplayRow[];
  zoom: ZoomLevel;
  originMs: number;
  endMs: number;
  scrollTop: number;
  onScrollTop: (top: number) => void;
  onOpenTask: (uid: number) => void;
  todayMs: number;
  projectStartMs: number | null;
  projectFinishMs: number | null;
  weekStartsOn: 0 | 1;
  isNonWorkingDay: (dayStartMs: number) => boolean;
}

/** Host for the usage, network, calendar and timeline views. */
export const OtherViews = (p: OtherViewsProps) => {
  const { t } = useTranslation();
  const { doc, version } = useSession();
  const ui = useUi();
  const localeTag = LOCALE_TAGS[currentLocale()];
  const common = {
    doc,
    zoom: p.zoom,
    originMs: p.originMs,
    endMs: p.endMs,
    scrollTop: p.scrollTop,
    onScrollTop: p.onScrollTop,
    tableWidth: ui.tableWidth,
    onTableWidth: (width: number) => setUi({ tableWidth: width }),
    localeTag,
    weekStartsOn: p.weekStartsOn,
    version,
  };
  switch (p.view) {
    case 'taskUsage':
      return <TaskUsageView {...common} selectedUid={ui.selectedUid} onSelectTask={selectOnly} onOpenTask={p.onOpenTask} />;
    case 'resourceUsage':
      return <ResourceUsageView {...common} selectedResourceUid={ui.selectedResourceUid} onSelectResource={(uid) => setUi({ selectedResourceUid: uid })} onSelectTask={selectOnly} onOpenTask={p.onOpenTask} />;
    default:
      return <div className="flex h-full items-center justify-center text-sm text-fg-muted">{t(`tableui:view.${p.view}`)}</div>;
  }
};
