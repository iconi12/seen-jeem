import type { InputHTMLAttributes, ReactNode } from 'react';
import { useEffect, useId, useRef } from 'react';
import { Button } from './Button';
import './ui.css';

export { Button } from './Button';
export type { ButtonVariant, ButtonSize } from './Button';
export { Stat, StatRow } from './Stat';

/* ── Card ────────────────────────────────── */
export function Card({
  children,
  pad = 'lg',
  flat = false,
  className = '',
}: {
  children: ReactNode;
  pad?: 'lg' | 'sm' | 'none';
  flat?: boolean;
  className?: string;
}) {
  const classes = [
    'pcard',
    flat ? 'pcard--flat' : '',
    pad === 'lg' ? 'pcard--pad' : pad === 'sm' ? 'pcard--pad-sm' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return <div className={classes}>{children}</div>;
}

/* ── Text field ──────────────────────────── */
interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
}

export function TextField({ label, id, ...rest }: TextFieldProps) {
  const generated = useId();
  const inputId = id ?? generated;
  return (
    <>
      {label && (
        <label className="plabel" htmlFor={inputId}>
          {label}
        </label>
      )}
      <input id={inputId} className="pfield" {...rest} />
    </>
  );
}

/* ── Toggle ──────────────────────────────── */
export function Toggle({
  on,
  onChange,
  onLabel,
  offLabel,
  ariaLabel,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  onLabel: string;
  offLabel: string;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      className="ptoggle"
      data-on={on}
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel}
      onClick={() => onChange(!on)}
    >
      <span className="ptoggle__label">{on ? onLabel : offLabel}</span>
      <span className="ptoggle__track">
        <span className="ptoggle__knob" />
      </span>
    </button>
  );
}

/* ── Segmented control ───────────────────── */
export function SegmentedControl<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="pseg" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          className="pseg__opt"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ── Pill ────────────────────────────────── */
export function Pill({
  children,
  solid = false,
  glow = false,
}: {
  children: ReactNode;
  solid?: boolean;
  glow?: boolean;
}) {
  const classes = ['ppill', solid ? 'ppill--solid' : '', glow ? 'ppill--glow' : '']
    .filter(Boolean)
    .join(' ');
  return <span className={classes}>{children}</span>;
}

/* ── Modal ───────────────────────────────── */
export function Modal({
  title,
  body,
  confirmLabel,
  cancelLabel = 'إلغاء',
  confirmVariant = 'danger',
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  confirmVariant?: 'primary' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="pmodal__backdrop" onClick={onCancel}>
      <div
        className="pmodal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={ref}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="pmodal__title">{title}</h2>
        <p className="pmodal__body">{body}</p>
        <div className="pmodal__actions">
          <Button variant={confirmVariant} size="sm" onClick={onConfirm}>
            {confirmLabel}
          </Button>
          <Button variant="ghost" size="sm" onClick={onCancel}>
            {cancelLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ── Toast ───────────────────────────────── */
export function Toast({ message }: { message: string }) {
  return (
    <div className="ptoast" role="status" aria-live="polite">
      <span className="ptoast__dot" aria-hidden="true">
        ✓
      </span>
      <span className="ptoast__text">{message}</span>
    </div>
  );
}
