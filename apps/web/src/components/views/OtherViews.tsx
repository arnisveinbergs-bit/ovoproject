import type { DisplayRow, ViewKind } from '@ovoproject/core';
import { useTranslation } from 'react-i18next';
import type { ZoomLevel } from '../gantt';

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

/** Host for the usage, network, calendar and timeline views (wired up as they land). */
export const OtherViews = ({ view }: OtherViewsProps) => {
  const { t } = useTranslation();
  return <div className="flex h-full items-center justify-center text-sm text-fg-muted">{t(`tableui:view.${view}`)}</div>;
};
