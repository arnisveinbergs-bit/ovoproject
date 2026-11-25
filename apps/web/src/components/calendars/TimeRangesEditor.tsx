import type { TimeRange } from '@ovoproject/core';
import { Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { controlClass } from '../task-info/fields';
import { nextRange } from './dates';

export const MAX_RANGES = 3;

interface TimeRangesEditorProps {
  /** Name of the day or exception the ranges belong to (used in accessible labels). */
  subject: string;
  ranges: readonly TimeRange[];
  onChange: (ranges: TimeRange[]) => void;
  /** Called when a time input loses focus or Enter is pressed (the parent commits then). */
  onCommit?: () => void;
  disabled?: boolean;
  error?: string | null;
  className?: string;
}

const timeInput = cn(controlClass, 'h-7 w-[6.5rem] tabular-nums');

/** Up to three from–to working-time ranges of one day. Fully controlled. */
export const TimeRangesEditor = ({ subject, ranges, onChange, onCommit, disabled, error, className }: TimeRangesEditorProps) => {
  const { t } = useTranslation('calendars');
  const set = (i: number, patch: Partial<TimeRange>) => onChange(ranges.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {ranges.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <input
            type="time"
            className={timeInput}
            aria-label={t('workingTime.fromFor', { n: i + 1, subject })}
            aria-invalid={error ? true : undefined}
            value={r.from}
            disabled={disabled}
            onChange={(e) => set(i, { from: e.target.value })}
            onBlur={onCommit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onCommit?.();
            }}
          />
          <span className="text-fg-muted">{'–'}</span>
          <input
            type="time"
            className={timeInput}
            aria-label={t('workingTime.toFor', { n: i + 1, subject })}
            aria-invalid={error ? true : undefined}
            value={r.to}
            disabled={disabled}
            onChange={(e) => set(i, { to: e.target.value })}
            onBlur={onCommit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onCommit?.();
            }}
          />
          <Button
            size="sm"
            className="h-7 w-7 px-0 text-fg-muted hover:text-danger"
            aria-label={t('workingTime.removeRange', { n: i + 1, subject })}
            title={t('workingTime.removeRange', { n: i + 1, subject })}
            disabled={disabled}
            onClick={() => onChange(ranges.filter((_, j) => j !== i))}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      {ranges.length < MAX_RANGES ? (
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          disabled={disabled}
          aria-label={t('workingTime.addRangeFor', { subject })}
          title={t('workingTime.addRangeFor', { subject })}
          onClick={() => onChange([...ranges, nextRange(ranges)])}
        >
          <Plus className="h-3.5 w-3.5" />
          {t('workingTime.addRange')}
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
};
