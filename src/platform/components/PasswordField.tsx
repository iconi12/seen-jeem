import { useId, useState, type InputHTMLAttributes } from 'react';
import './PasswordField.css';

/**
 * A password box with an eye to show what was typed — so a password typed on
 * a phone can be checked before pressing «دخول», instead of failing and being
 * typed again blind.
 *
 * Same look as TextField (label above, `.pfield` box). The eye sits at the
 * left edge, which is the end of the box in this right-to-left page; the
 * password itself is left-to-right, so the box keeps room for the eye on
 * that side.
 */
export function PasswordField({
  label,
  id,
  ...rest
}: { label: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const generated = useId();
  const inputId = id ?? generated;
  const [shown, setShown] = useState(false);
  return (
    <>
      <label className="plabel" htmlFor={inputId}>
        {label}
      </label>
      <div className="ppass">
        <input id={inputId} className="pfield ppass__input" type={shown ? 'text' : 'password'} {...rest} />
        <button
          type="button"
          className="ppass__eye"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
          aria-pressed={shown}
          aria-controls={inputId}
          title={shown ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
        >
          {shown ? (
            // Eye with a line through it: tap to hide again.
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 3l18 18" />
              <path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17.8 17.8 0 0 1-3.2 4.2" />
              <path d="M6.6 6.6C3.9 8.3 2 12 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6" />
              <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>
      </div>
    </>
  );
}
