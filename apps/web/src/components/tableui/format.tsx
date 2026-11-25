import * as Dialog from '@radix-ui/react-dialog';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { BAR_KINDS, DEFAULT_BAR_STYLES, FORMAT_COLORS, type BarKind, type BarMarkerShape, type BarStyle, type TaskBarOverride, type TaskFormat } from '@ovoproject/core';
import { Brush, ChevronDown, Paintbrush, Palette, Type } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { selectedUids } from '@/app/actions';
import { getUi, setUi, useSession, useUi } from '@/app/store';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';

/** Formatting: row font/colour, per-task bar format and bar styles per category. */

type Dlg = 'font' | 'bar' | 'barStyles' | null;
let openDialog: (d: Dlg) => void = () => undefined;
/** Open one of the formatting dialogs from anywhere (toolbar, context menu). */
export const openFormatDialog = (d: Exclude<Dlg, null>) => openDialog(d);

const Shell = ({ open, onOpenChange, title, hint, children, footer, width = 560 }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; hint?: string; children: ReactNode; footer: ReactNode; width?: number }) => (
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] max-w-[95vw] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-lg border bg-surface p-5 shadow-panel" style={{ width }}>
        <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
        <Dialog.Description className={cn('mt-1 text-sm text-fg-muted', !hint && 'sr-only')}>{hint ?? title}</Dialog.Description>
        <div className="mt-4">{children}</div>
        <div className="mt-5 flex justify-end gap-2">{footer}</div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
);

const select = 'h-8 w-full rounded-md border border-border bg-surface px-2 text-sm';

/** A row of colour swatches plus a free colour input; `null` = none / inherit. */
const ColorPicker = ({ value, onChange, allowNone, label }: { value: string | null; onChange: (v: string | null) => void; allowNone?: boolean; label: string }) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={label}>
      {allowNone ? (
        <button type="button" className={cn('h-6 rounded border px-1.5 text-xs', value === null ? 'ring-2 ring-accent' : '')} onClick={() => onChange(null)}>
          {t('tableui:format.none')}
        </button>
      ) : null}
      {FORMAT_COLORS.map((c) => (
        <button key={c} type="button" aria-label={c} title={c} className={cn('h-6 w-6 rounded border border-border', value === c && 'ring-2 ring-accent')} style={{ backgroundColor: c }} onClick={() => onChange(c)} />
      ))}
      <input type="color" aria-label={label} className="h-6 w-8 cursor-pointer rounded border border-border bg-transparent p-0" value={value ?? '#000000'} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
};

// ---- Font / colour ----------------------------------------------------------------------

const FontDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) => {
  const { t } = useTranslation();
  const { doc } = useSession();
  const ui = useUi();
  const uids = selectedUids(doc);
  const first = uids[0];
  const [draft, setDraft] = useState<TaskFormat>({ background: null, color: null, bold: false, italic: false, underline: false, strike: false });
  useEffect(() => {
    if (open) setDraft(ui.taskFormats[String(first)] ?? { background: null, color: null, bold: false, italic: false, underline: false, strike: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const apply = (f: TaskFormat | null) => {
    const next = { ...getUi().taskFormats };
    for (const uid of uids) {
      if (f && (f.background || f.color || f.bold || f.italic || f.underline || f.strike)) next[String(uid)] = f;
      else delete next[String(uid)];
    }
    setUi({ taskFormats: next });
    toast.success(t('tableui:format.applied'));
    onOpenChange(false);
  };
  const Check = ({ k, label }: { k: 'bold' | 'italic' | 'underline' | 'strike'; label: string }) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.checked })} />
      {label}
    </label>
  );
  return (
    <Shell open={open} onOpenChange={onOpenChange} title={t('tableui:format.fontTitle')} hint={t('tableui:format.fontHint')} footer={<><Button variant="ghost" onClick={() => apply(null)}>{t('tableui:format.reset')}</Button><Dialog.Close asChild><Button variant="outline">{t('action.cancel')}</Button></Dialog.Close><Button variant="primary" onClick={() => apply(draft)}>{t('action.ok')}</Button></>}>
      <div className="flex flex-col gap-4 text-sm">
        <div><div className="mb-1 text-fg-muted">{t('tableui:format.background')}</div><ColorPicker value={draft.background} onChange={(v) => setDraft({ ...draft, background: v })} allowNone label={t('tableui:format.background')} /></div>
        <div><div className="mb-1 text-fg-muted">{t('tableui:format.textColor')}</div><ColorPicker value={draft.color} onChange={(v) => setDraft({ ...draft, color: v })} allowNone label={t('tableui:format.textColor')} /></div>
        <div className="flex flex-wrap gap-4">
          <Check k="bold" label={t('tableui:format.bold')} />
          <Check k="italic" label={t('tableui:format.italic')} />
          <Check k="underline" label={t('tableui:format.underline')} />
          <Check k="strike" label={t('tableui:format.strike')} />
        </div>
        <div className="rounded-md border p-3" style={{ backgroundColor: draft.background ?? undefined, color: draft.color ?? undefined }}>
          <span className={cn(draft.bold && 'font-semibold', draft.italic && 'italic', draft.underline && 'underline', draft.strike && 'line-through')}>{t('tableui:format.sample')}</span>
        </div>
      </div>
    </Shell>
  );
};

// ---- Bar style editor (shared by Format Bar and Bar Styles) -------------------------------

const MARKERS: BarMarkerShape[] = ['none', 'arrowUp', 'arrowDown', 'diamond', 'circle', 'square', 'triangleUp', 'triangleDown', 'line'];
const TEXT_FIELDS = ['none', 'name', 'resources', 'percentComplete', 'start', 'finish', 'duration', 'id', 'wbs', 'work', 'cost'];

const BarPreview = ({ style }: { style: BarStyle }) => {
  const w = 220;
  const h = 40;
  const bh = Math.max(2, Math.round(h * style.height));
  const y = (h - bh) / 2;
  const marker = (m: BarStyle['start'], cx: number) => {
    if (m.shape === 'none') return null;
    const s = Math.max(6, bh);
    const half = s / 2;
    const cy = h / 2;
    const fill = m.framed ? 'none' : m.color;
    switch (m.shape) {
      case 'diamond':
        return <polygon points={`${cx},${cy - half} ${cx + half},${cy} ${cx},${cy + half} ${cx - half},${cy}`} fill={fill} stroke={m.color} />;
      case 'circle':
        return <circle cx={cx} cy={cy} r={half} fill={fill} stroke={m.color} />;
      case 'square':
        return <rect x={cx - half} y={cy - half} width={s} height={s} fill={fill} stroke={m.color} />;
      case 'triangleUp':
      case 'arrowUp':
        return <polygon points={`${cx},${cy - half} ${cx + half},${cy + half} ${cx - half},${cy + half}`} fill={fill} stroke={m.color} />;
      case 'triangleDown':
      case 'arrowDown':
        return <polygon points={`${cx - half},${cy - half} ${cx + half},${cy - half} ${cx},${cy + half}`} fill={fill} stroke={m.color} />;
      default:
        return <line x1={cx} y1={cy - half} x2={cx} y2={cy + half} stroke={m.color} strokeWidth={2} />;
    }
  };
  const bw = w - 60;
  const x = 30;
  const thin = style.shape === 'thin' ? Math.max(2, Math.round(bh * 0.45)) : bh;
  return (
    <svg width={w} height={h} className="rounded border bg-surface" aria-hidden>
      <defs>
        <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke={style.border} strokeWidth="1" />
        </pattern>
      </defs>
      {style.shape === 'line' ? <line x1={x} y1={h / 2} x2={x + bw} y2={h / 2} stroke={style.border} strokeWidth={2} /> : null}
      {style.shape === 'bar' || style.shape === 'thin' ? <rect x={x} y={h / 2 - thin / 2} width={bw} height={thin} rx={3} fill={style.pattern === 'solid' ? style.fill : style.pattern === 'hatched' ? 'url(#hatch)' : 'transparent'} stroke={style.border} /> : null}
      {marker(style.start, x)}
      {marker(style.end, x + bw)}
      <text x={x + bw + 8} y={h / 2 + 4} fontSize="11" fill="#64748b">{style.textRight === 'none' ? '' : style.textRight}</text>
      <text x={x - 8} y={y - 2} fontSize="11" fill="#64748b" textAnchor="end">{style.textLeft === 'none' ? '' : style.textLeft}</text>
    </svg>
  );
};

const BarStyleEditor = ({ value, onChange, textFieldLabel }: { value: BarStyle; onChange: (v: BarStyle) => void; textFieldLabel: (f: string) => string }) => {
  const { t } = useTranslation();
  const MarkerEditor = ({ which }: { which: 'start' | 'end' }) => {
    const m = value[which];
    const set = (patch: Partial<typeof m>) => onChange({ ...value, [which]: { ...m, ...patch } });
    return (
      <div className="flex flex-col gap-2">
        <div className="text-xs font-semibold text-fg-muted">{t(`tableui:format.${which}`)}</div>
        <label className="text-xs"><span className="block text-fg-muted">{t('tableui:format.shape')}</span>
          <select className={select} value={m.shape} onChange={(e) => set({ shape: e.target.value as BarMarkerShape })}>
            {MARKERS.map((s) => <option key={s} value={s}>{t(`tableui:format.shapes.${s}`)}</option>)}
          </select>
        </label>
        <label className="text-xs"><span className="block text-fg-muted">{t('tableui:format.type')}</span>
          <select className={select} value={m.framed ? 'framed' : 'solid'} onChange={(e) => set({ framed: e.target.value === 'framed' })}>
            <option value="solid">{t('tableui:format.solid')}</option>
            <option value="framed">{t('tableui:format.framed')}</option>
          </select>
        </label>
        <div className="text-xs"><span className="block text-fg-muted">{t('tableui:format.color')}</span><ColorPicker value={m.color} onChange={(v) => set({ color: v ?? '#0f172a' })} label={t('tableui:format.color')} /></div>
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="grid grid-cols-3 gap-4">
        <MarkerEditor which="start" />
        <div className="flex flex-col gap-2">
          <div className="text-xs font-semibold text-fg-muted">{t('tableui:format.middle')}</div>
          <label className="text-xs"><span className="block text-fg-muted">{t('tableui:format.shape')}</span>
            <select className={select} value={value.shape} onChange={(e) => onChange({ ...value, shape: e.target.value as BarStyle['shape'] })}>
              {(['bar', 'thin', 'line', 'none'] as const).map((s) => <option key={s} value={s}>{t(`tableui:format.shapes.${s}`)}</option>)}
            </select>
          </label>
          <label className="text-xs"><span className="block text-fg-muted">{t('tableui:format.pattern')}</span>
            <select className={select} value={value.pattern} onChange={(e) => onChange({ ...value, pattern: e.target.value as BarStyle['pattern'] })}>
              <option value="solid">{t('tableui:format.solid')}</option>
              <option value="hatched">{t('tableui:format.hatched')}</option>
              <option value="none">{t('tableui:format.none')}</option>
            </select>
          </label>
          <label className="text-xs"><span className="block text-fg-muted">{t('tableui:format.height')}</span>
            <input type="range" min={0.1} max={0.9} step={0.05} value={value.height} onChange={(e) => onChange({ ...value, height: Number(e.target.value) })} className="w-full" />
          </label>
          <div className="text-xs"><span className="block text-fg-muted">{t('tableui:format.color')}</span><ColorPicker value={value.fill} onChange={(v) => onChange({ ...value, fill: v ?? value.fill, border: v ?? value.border })} label={t('tableui:format.color')} /></div>
        </div>
        <MarkerEditor which="end" />
      </div>
      <div>
        <div className="mb-1 text-xs font-semibold text-fg-muted">{t('tableui:format.barText')}</div>
        <div className="grid grid-cols-5 gap-2">
          {(['textLeft', 'textRight', 'textTop', 'textBottom', 'textInside'] as const).map((k, i) => (
            <label key={k} className="text-xs"><span className="block text-fg-muted">{t(`tableui:format.${['left', 'right', 'top', 'bottom', 'inside'][i]}`)}</span>
              <select className={select} value={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.value })}>
                {TEXT_FIELDS.map((f) => <option key={f} value={f}>{textFieldLabel(f)}</option>)}
              </select>
            </label>
          ))}
        </div>
      </div>
      <div><div className="mb-1 text-xs text-fg-muted">{t('tableui:format.sample')}</div><BarPreview style={value} /></div>
    </div>
  );
};

// ---- Format Bar (selected task) ---------------------------------------------------------

const FormatBarDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) => {
  const { t } = useTranslation();
  const { doc } = useSession();
  const ui = useUi();
  const uids = selectedUids(doc);
  const first = doc.tasks.find((x) => x.uid === uids[0]);
  const kind: BarKind = !first ? 'task' : !first.active ? 'inactive' : first.summary ? 'summary' : first.milestone ? 'milestone' : first.mode === 'manual' ? 'manual' : ui.showCritical && first.critical ? 'critical' : 'task';
  const base = ui.barStyles[kind] ?? DEFAULT_BAR_STYLES[kind];
  const [draft, setDraft] = useState<BarStyle>(base);
  useEffect(() => {
    if (open) setDraft({ ...base, ...(ui.taskBars[String(uids[0])] ?? {}) } as BarStyle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const apply = (reset: boolean) => {
    const next = { ...getUi().taskBars };
    for (const uid of uids) {
      if (reset) delete next[String(uid)];
      else {
        // Store only what differs from the category style so later style changes still apply.
        const o: TaskBarOverride = {};
        for (const k of Object.keys(draft) as (keyof BarStyle)[]) if (JSON.stringify(draft[k]) !== JSON.stringify(base[k])) (o as Record<string, unknown>)[k] = draft[k];
        if (Object.keys(o).length) next[String(uid)] = o;
        else delete next[String(uid)];
      }
    }
    setUi({ taskBars: next });
    toast.success(t('tableui:format.applied'));
    onOpenChange(false);
  };
  return (
    <Shell open={open} onOpenChange={onOpenChange} title={t('tableui:format.barTitle')} hint={t('tableui:format.barHint')} width={760} footer={<><Button variant="ghost" onClick={() => apply(true)}>{t('tableui:format.reset')}</Button><Dialog.Close asChild><Button variant="outline">{t('action.cancel')}</Button></Dialog.Close><Button variant="primary" onClick={() => apply(false)}>{t('action.ok')}</Button></>}>
      <BarStyleEditor value={draft} onChange={setDraft} textFieldLabel={(f) => t(`tableui:format.textField.${f}`)} />
    </Shell>
  );
};

// ---- Bar Styles (categories) ------------------------------------------------------------

const BarStylesDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) => {
  const { t } = useTranslation();
  const ui = useUi();
  const [kind, setKind] = useState<BarKind>('task');
  const [draft, setDraft] = useState<Partial<Record<BarKind, BarStyle>>>({});
  useEffect(() => {
    if (open) setDraft({ ...ui.barStyles });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const current = draft[kind] ?? DEFAULT_BAR_STYLES[kind];
  return (
    <Shell open={open} onOpenChange={onOpenChange} title={t('tableui:format.barStylesTitle')} hint={t('tableui:format.barStylesHint')} width={860} footer={<><Button variant="ghost" onClick={() => setDraft({})}>{t('tableui:format.reset')}</Button><Dialog.Close asChild><Button variant="outline">{t('action.cancel')}</Button></Dialog.Close><Button variant="primary" onClick={() => { setUi({ barStyles: draft }); toast.success(t('tableui:format.applied')); onOpenChange(false); }}>{t('action.ok')}</Button></>}>
      <div className="grid grid-cols-[180px_1fr] gap-4">
        <ul className="flex flex-col gap-0.5 text-sm" role="listbox" aria-label={t('tableui:format.barStylesTitle')}>
          {BAR_KINDS.map((k) => (
            <li key={k}>
              <button type="button" role="option" aria-selected={k === kind} className={cn('flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-surface-2', k === kind && 'bg-accent-soft/60')} onClick={() => setKind(k)}>
                <span className="inline-block h-3 w-6 rounded-sm border" style={{ backgroundColor: (draft[k] ?? DEFAULT_BAR_STYLES[k]).fill }} />
                {t(`tableui:format.kind.${k}`)}
              </button>
            </li>
          ))}
        </ul>
        <BarStyleEditor value={current} onChange={(v) => setDraft({ ...draft, [kind]: v })} textFieldLabel={(f) => t(`tableui:format.textField.${f}`)} />
      </div>
    </Shell>
  );
};

/** Mount once: hosts the three dialogs and registers the global opener. */
export const FormatDialogs = () => {
  const [dlg, setDlg] = useState<Dlg>(null);
  useEffect(() => {
    openDialog = setDlg;
    return () => {
      openDialog = () => undefined;
    };
  }, []);
  return (
    <>
      <FontDialog open={dlg === 'font'} onOpenChange={(o) => !o && setDlg(null)} />
      <FormatBarDialog open={dlg === 'bar'} onOpenChange={(o) => !o && setDlg(null)} />
      <BarStylesDialog open={dlg === 'barStyles'} onOpenChange={(o) => !o && setDlg(null)} />
    </>
  );
};

/** "Format" dropdown for the view bar. */
export const FormatMenu = () => {
  const { t } = useTranslation();
  const ui = useUi();
  const item = 'flex items-center gap-2 rounded px-2 py-1.5 text-sm outline-none cursor-default select-none data-[highlighted]:bg-surface-2';
  return (
    <Dropdown.Root>
      <Dropdown.Trigger asChild>
        <Button size="sm" variant="ghost" aria-label={t('tableui:format.menu')} disabled={!ui.hasProject}>
          <Palette className="h-3.5 w-3.5" />
          {t('tableui:format.menu')}
          <ChevronDown className="h-3 w-3" />
        </Button>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="start" sideOffset={4} className="z-50 min-w-52 rounded-md border bg-surface p-1 shadow-panel">
          <Dropdown.Item className={item} onSelect={() => openFormatDialog('font')} disabled={ui.selectedUid === null}><Type className="h-4 w-4 text-fg-muted" />{t('tableui:format.font')}</Dropdown.Item>
          <Dropdown.Item className={item} onSelect={() => openFormatDialog('bar')} disabled={ui.selectedUid === null}><Brush className="h-4 w-4 text-fg-muted" />{t('tableui:format.bar')}</Dropdown.Item>
          <Dropdown.Item className={item} onSelect={() => openFormatDialog('barStyles')}><Paintbrush className="h-4 w-4 text-fg-muted" />{t('tableui:format.barStyles')}</Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
};
