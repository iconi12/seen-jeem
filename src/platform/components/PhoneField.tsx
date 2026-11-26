import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  phoneCountry,
  phoneExample,
  searchCountries,
  type PhoneCountryId,
} from '../lib/phone';
import './PhoneField.css';

/**
 * رقم الجوال: a country picker (flag and +code) beside the number.
 *
 * Every country, the Gulf first and the rest by name, with a search box —
 * by Arabic or English name, or by code.
 *
 * The flags are drawn pictures, not emoji: Windows shows a flag emoji as
 * two letters. Each is its own small file, fetched only when its row is
 * about to be seen, so opening the list does not download 250 flags. The
 * picker is therefore its own listbox rather than a <select>, which
 * cannot hold a picture or a search box.
 *
 * Loaded on demand (PhoneFieldLazy.tsx): the country data is too heavy to
 * send to every visitor for one field on two screens.
 *
 * The row is laid out left to right whatever the page direction — a
 * phone number reads +966 then the digits — so the picker sits to the
 * LEFT of the number.
 */

// One URL per flag; nothing is downloaded until an <img> asks for it.
// (vite.config.ts keeps them as separate files rather than inlining them.)
const FLAG_URLS = import.meta.glob<string>(
  '../../../node_modules/country-flag-icons/3x2/*.svg',
  { query: '?url', import: 'default', eager: true },
);
const FLAG_BY_ID = new Map(
  Object.entries(FLAG_URLS).map(([path, url]) => [path.slice(-6, -4), url]),
);

function Flag({ id }: { id: PhoneCountryId }) {
  const src = FLAG_BY_ID.get(id);
  // A country with no drawn flag keeps its place, so the codes stay aligned.
  if (!src) return <span className="phonef__flag phonef__flag--none" aria-hidden="true" />;
  return (
    <img
      className="phonef__flag"
      src={src}
      alt=""
      width={26}
      height={17}
      loading="lazy"
      decoding="async"
    />
  );
}

export interface PhoneValue {
  country: PhoneCountryId;
  /** As typed. */
  national: string;
}

export default function PhoneField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: PhoneValue;
  onChange: (next: PhoneValue) => void;
}) {
  const inputId = useId();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const current = phoneCountry(value.country);
  const results = useMemo(() => searchCountries(query), [query]);

  // Close on a press anywhere else, and on Escape.
  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus({ preventScroll: true });
    // The field is low on the form: bring the whole list onto the screen.
    popRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function toggle() {
    setQuery('');
    setOpen((o) => !o);
  }

  function pick(id: PhoneCountryId) {
    onChange({ ...value, country: id });
    setOpen(false);
    buttonRef.current?.focus();
  }

  return (
    <>
      <label className="plabel" htmlFor={inputId}>
        {label}
      </label>
      <div className="phonef" dir="ltr" ref={boxRef}>
        <button
          type="button"
          ref={buttonRef}
          className="phonef__country"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`مفتاح الدولة: ${current.name} +${current.code}`}
          onClick={toggle}
        >
          <Flag id={current.id} />
          <span className="phonef__code">+{current.code}</span>
          <span className="phonef__caret" aria-hidden="true">
            ▾
          </span>
        </button>
        <input
          id={inputId}
          className="pfield phonef__input"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder={phoneExample(current.id)}
          maxLength={20}
          value={value.national}
          onChange={(e) => onChange({ ...value, national: e.target.value })}
        />
        {open && (
          <div className="phonef__pop" ref={popRef}>
            <input
              ref={searchRef}
              className="pfield phonef__search"
              type="search"
              dir="rtl"
              placeholder="ابحث باسم الدولة أو المفتاح"
              aria-label="ابحث عن دولة"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Enter takes the first match — and must not submit the form.
                if (e.key !== 'Enter') return;
                e.preventDefault();
                if (results[0]) pick(results[0].id);
              }}
            />
            <ul className="phonef__list" id={listId} role="listbox" aria-label="مفتاح الدولة">
              {results.map((c) => (
                <li key={c.id} role="option" aria-selected={c.id === current.id}>
                  <button
                    type="button"
                    className={`phonef__option${c.id === current.id ? ' is-on' : ''}`}
                    onClick={() => pick(c.id)}
                  >
                    <Flag id={c.id} />
                    <span className="phonef__code">+{c.code}</span>
                    <span className="phonef__name" dir="rtl">
                      {c.name}
                    </span>
                  </button>
                </li>
              ))}
              {results.length === 0 && (
                <li className="phonef__none" dir="rtl">
                  ما لقينا دولة بهذا الاسم.
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
    </>
  );
}
