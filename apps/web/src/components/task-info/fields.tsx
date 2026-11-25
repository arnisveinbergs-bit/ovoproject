import { type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes, useState } from 'react';
import { cn } from '@/lib/cn';

export const controlClass =
  'h-8 w-full rounded-md border border-border bg-surface px-2 text-sm text-fg disabled:cursor-not-allowed disabled:opacity-50 read-only:bg-surface-2 read-only:text-fg-muted';
const labelClass = 'text-xs font-medium text-fg-muted';
const errorClass = 'text-xs text-danger';

/**
 * A field commits when it loses focus or (single-line) on Enter. The handler returns an
 * error message to keep the typed text and show it; otherwise the text is dropped and the
 * field shows the (updated) document value again.
 */
export type CommitHandler = (text: string) => string | null | undefined | void;

export const useCommit = (value: string, onCommit: CommitHandler, multiline = false) => {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    if (draft === value) {
      setDraft(null);
      setError(null);
      return;
    }
    const err = onCommit(draft) ?? null;
    setError(err);
    if (!err) setDraft(null);
  };
  return {
    text: draft ?? value,
    error,
    onChange: (e: { target: { value: string } }) => {
      setDraft(e.target.value);
      if (error) setError(null);
    },
    onBlur: commit,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (multiline || e.key !== 'Enter') return;
      e.preventDefault();
      commit();
    },
  };
};

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur' | 'onKeyDown' | 'id'> {
  id: string;
  label: string;
  value: string;
  onCommit: CommitHandler;
  /** Rendered after the input (e.g. a clear button or a checkbox). */
  trailing?: ReactNode;
  hint?: string;
}

export const TextField = ({ id, label, value, onCommit, trailing, hint, className, readOnly, ...rest }: TextFieldProps) => {
  const c = useCommit(value, readOnly ? () => null : onCommit);
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          className={controlClass}
          value={c.text}
          onChange={c.onChange}
          onBlur={c.onBlur}
          onKeyDown={c.onKeyDown}
          readOnly={readOnly}
          aria-invalid={c.error ? true : undefined}
          {...rest}
        />
        {trailing}
      </div>
      {c.error ? (
        <p role="alert" className={errorClass}>
          {c.error}
        </p>
      ) : hint ? (
        <p className="text-xs text-fg-subtle">{hint}</p>
      ) : null}
    </div>
  );
};

interface TextAreaFieldProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'onBlur' | 'id'> {
  id: string;
  label: string;
  value: string;
  onCommit: CommitHandler;
}

export const TextAreaField = ({ id, label, value, onCommit, className, ...rest }: TextAreaFieldProps) => {
  const c = useCommit(value, onCommit, true);
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-1', className)}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <textarea
        id={id}
        className={cn(controlClass, 'h-auto min-h-48 flex-1 resize-y py-1.5 font-sans leading-relaxed')}
        value={c.text}
        onChange={c.onChange}
        onBlur={c.onBlur}
        {...rest}
      />
    </div>
  );
};

export interface SelectOption<V extends string> {
  value: V;
  label: string;
}

interface SelectFieldProps<V extends string> {
  id: string;
  label: string;
  value: V;
  options: readonly SelectOption<V>[];
  onChange: (value: V) => void;
  disabled?: boolean;
  className?: string;
}

export const SelectField = <V extends string>({ id, label, value, options, onChange, disabled, className }: SelectFieldProps<V>) => (
  <div className={cn('flex flex-col gap-1', className)}>
    <label htmlFor={id} className={labelClass}>
      {label}
    </label>
    <select id={id} className={controlClass} value={value} onChange={(e) => onChange(e.target.value as V)} disabled={disabled}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  </div>
);

interface CheckboxFieldProps {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

export const CheckboxField = ({ id, label, checked, onChange, disabled, className }: CheckboxFieldProps) => (
  <div className={cn('flex h-8 items-center gap-2', className)}>
    <input
      id={id}
      type="checkbox"
      className="h-4 w-4 shrink-0 accent-accent disabled:opacity-50"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      disabled={disabled}
    />
    <label htmlFor={id} className={cn('text-sm select-none', disabled && 'text-fg-muted')}>
      {label}
    </label>
  </div>
);

/** A read-only value shown like a field (WBS, computed dates). */
export const ReadOnlyField = ({ label, value, className }: { label: string; value: string; className?: string }) => (
  <div className={cn('flex flex-col gap-1', className)}>
    <span className={labelClass}>{label}</span>
    <span className={cn(controlClass, 'flex items-center bg-surface-2 text-fg-muted')}>{value || '—'}</span>
  </div>
);
