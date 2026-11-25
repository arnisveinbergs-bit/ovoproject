import { Columns3, EyeOff, Settings2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

export interface HeaderMenuState {
  field: string;
  index: number;
  x: number;
  y: number;
}

interface Props {
  menu: HeaderMenuState;
  onClose: () => void;
  onInsert: () => void;
  onHide: () => void;
  onSettings: () => void;
  canSettings: boolean;
}

/** Right-click menu of a table column header. */
export const HeaderMenu = ({ menu, onClose, onInsert, onHide, onSettings, canSettings }: Props) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [onClose]);
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const item = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-surface-2 disabled:opacity-40';
  return (
    <div ref={ref} role="menu" className="fixed z-50 min-w-52 rounded-md border bg-surface p-1 shadow-panel" style={{ left: menu.x, top: menu.y }}>
      <button type="button" role="menuitem" className={item} onClick={run(onInsert)}>
        <Columns3 className="h-4 w-4 text-fg-muted" />
        {t('tableui:column.insert')}
      </button>
      <button type="button" role="menuitem" className={item} onClick={run(onHide)}>
        <EyeOff className="h-4 w-4 text-fg-muted" />
        {t('tableui:column.hide')}
      </button>
      <button type="button" role="menuitem" className={item} disabled={!canSettings} onClick={run(onSettings)}>
        <Settings2 className="h-4 w-4 text-fg-muted" />
        {t('tableui:column.rename')}
      </button>
    </div>
  );
};
