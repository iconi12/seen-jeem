import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@platform/components';
import { ApiError, ERROR_MESSAGES_AR, reportQuestion, type ReportKind } from '../data/api';
import './report.css';

interface KindOption {
  kind: ReportKind;
  label: string;
  hint: string;
  placeholder: string;
}

const KINDS: readonly KindOption[] = [
  {
    kind: 'wrong',
    label: 'السؤال أو الجواب غلط',
    hint: 'معلومة خاطئة، أو الجواب ما يطابق السؤال',
    placeholder: 'مثلاً: الجواب الصحيح هو…',
  },
  {
    kind: 'category',
    label: 'السؤال مو من هذي الفئة',
    hint: 'مكانه في فئة ثانية',
    placeholder: 'مثلاً: مكانه في فئة…',
  },
  {
    kind: 'media',
    label: 'الصورة أو الفيديو ما يشتغل',
    hint: 'ما يظهر، أو يظهر شي غير المقصود',
    placeholder: 'مثلاً: الفيديو يوقف عند البداية',
  },
  {
    kind: 'other',
    label: 'شي ثاني',
    hint: 'اكتب لنا وش المشكلة',
    placeholder: 'اكتب المشكلة هنا',
  },
];

const NOTE_MAX = 500;

function FlagIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 22V4" />
      <path d="M4 4h12l-2 4 2 4H4" />
    </svg>
  );
}

/**
 * «بلّغ عن السؤال» — a quiet button under the question that opens a
 * popup for flagging a problem with it. Reports go to the admin panel's
 * «البلاغات» tab.
 *
 * `hasMedia` hides the picture/video option on a question that has
 * neither. `onOpenChange` lets the question screen hold its clock while
 * the popup is up.
 */
export function ReportButton({
  questionId,
  gameId,
  hasMedia,
  onOpenChange,
}: {
  questionId: string;
  gameId: string | null;
  hasMedia: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);

  function toggle(next: boolean) {
    setOpen(next);
    onOpenChange?.(next);
  }

  // Never leave the clock held if the screen goes away with the popup up.
  useEffect(() => () => onOpenChange?.(false), [onOpenChange]);

  return (
    <>
      <button
        type="button"
        className={`sj-reportbtn${sent ? ' is-sent' : ''}`}
        onClick={() => toggle(true)}
      >
        <FlagIcon />
        {sent ? 'تم الإبلاغ — شكراً' : 'بلّغ عن مشكلة في السؤال'}
      </button>

      {open && (
        <ReportDialog
          questionId={questionId}
          gameId={gameId}
          hasMedia={hasMedia}
          pausesClock={!!onOpenChange}
          onSent={() => setSent(true)}
          onClose={() => toggle(false)}
        />
      )}
    </>
  );
}

function ReportDialog({
  questionId,
  gameId,
  hasMedia,
  pausesClock,
  onSent,
  onClose,
}: {
  questionId: string;
  gameId: string | null;
  hasMedia: boolean;
  pausesClock: boolean;
  onSent: () => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<ReportKind | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const noteId = useId();

  const options = KINDS.filter((k) => hasMedia || k.kind !== 'media');
  const chosen = KINDS.find((k) => k.kind === kind);
  const noteNeeded = kind === 'other';
  const canSend = kind !== null && !busy && (!noteNeeded || note.trim() !== '');

  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  // The thank-you closes itself.
  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(onClose, 1800);
    return () => window.clearTimeout(id);
  }, [done, onClose]);

  async function send() {
    if (!kind || !canSend) return;
    setBusy(true);
    setError('');
    try {
      await reportQuestion(questionId, kind, note, gameId);
      setDone(true);
      onSent();
    } catch (e) {
      setError(
        e instanceof ApiError
          ? ERROR_MESSAGES_AR[e.code]
          : 'تعذّر إرسال البلاغ. حاول مرة ثانية.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pmodal__backdrop" onClick={() => !busy && onClose()}>
      <div
        className="pmodal sj-report"
        role="dialog"
        aria-modal="true"
        aria-label="بلّغ عن مشكلة في السؤال"
        tabIndex={-1}
        ref={ref}
        onClick={(e) => e.stopPropagation()}
      >
        {done ? (
          <div className="sj-report__done" role="status">
            <span className="sj-report__tick" aria-hidden="true">
              ✓
            </span>
            <h2 className="pmodal__title">وصلنا بلاغك</h2>
            <p className="pmodal__body">شكراً لك — بنراجع السؤال ونصلّحه.</p>
          </div>
        ) : (
          <>
            <h2 className="pmodal__title">وش المشكلة؟</h2>
            <p className="pmodal__body">
              اختر نوع المشكلة{pausesClock ? '، والوقت واقف لين تخلص' : ''}.
            </p>

            <div className="sj-report__kinds" role="radiogroup" aria-label="نوع المشكلة">
              {options.map((o) => (
                <button
                  key={o.kind}
                  type="button"
                  role="radio"
                  aria-checked={kind === o.kind}
                  className={`sj-report__kind${kind === o.kind ? ' is-on' : ''}`}
                  onClick={() => setKind(o.kind)}
                >
                  <span className="sj-report__dot" aria-hidden="true" />
                  <span className="sj-report__kindtext">
                    <span className="sj-report__label">{o.label}</span>
                    <span className="sj-report__hint">{o.hint}</span>
                  </span>
                </button>
              ))}
            </div>

            {kind && (
              <div className="sj-report__notewrap">
                <label className="sj-report__notelabel" htmlFor={noteId}>
                  {noteNeeded ? 'وش المشكلة؟' : 'ملاحظة (اختياري)'}
                </label>
                <textarea
                  id={noteId}
                  className="sj-report__note"
                  rows={3}
                  maxLength={NOTE_MAX}
                  placeholder={chosen?.placeholder}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            )}

            {error && (
              <p className="sj-report__error" role="alert">
                {error}
              </p>
            )}

            <div className="pmodal__actions">
              <Button size="sm" disabled={!canSend} onClick={() => void send()}>
                {busy ? 'جارٍ الإرسال…' : 'أرسل البلاغ'}
              </Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
                إلغاء
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
