import './Feedback.css';

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="pstate" role="status" aria-live="polite">
      <span className="pspinner" aria-hidden="true" />
      {label && <p className="pstate__text">{label}</p>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="pstate" role="alert">
      <p className="pstate__title">تعذّر إتمام العملية</p>
      <p className="pstate__text">{message}</p>
      {onRetry && (
        <button type="button" className="pbtn pbtn--primary pbtn--sm" onClick={onRetry}>
          حاول مجدداً
        </button>
      )}
    </div>
  );
}

/**
 * Shown when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are missing, so a
 * fresh clone explains itself instead of rendering a blank page.
 */
export function SetupNotice() {
  return (
    <div className="pstate" role="alert">
      <p className="pstate__title">الإعداد غير مكتمل</p>
      <p className="pstate__text">
        لم يتم ضبط الاتصال بقاعدة البيانات. انسخ ملف <code>.env.example</code> إلى{' '}
        <code>.env</code> وأضف <code>VITE_SUPABASE_URL</code> و{' '}
        <code>VITE_SUPABASE_ANON_KEY</code>، ثم أعد تشغيل الخادم.
      </p>
    </div>
  );
}
