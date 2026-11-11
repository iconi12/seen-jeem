import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Card, TextField } from '../components';
import { Footer, TopBar } from '../components/Shell';
import { PasswordField } from '../components/PasswordField';
import { Spinner, SetupNotice } from '../components/Feedback';
import { isSupabaseConfigured } from '../lib/supabase';
import { useAuth } from './AuthProvider';
import './AuthPage.css';

/**
 * «نسيت كلمة المرور» — two screens.
 *
 *   /forgot-password  — type the email, get a link. The answer is the same
 *                       whether or not the email has an account, so the page
 *                       cannot be used to find out who is registered.
 *   /reset-password   — where the link lands. Supabase reads the link and
 *                       signs the person in for this purpose (the site uses
 *                       the «implicit» link type, so it works on any device,
 *                       not only the one that asked); this page then sets the
 *                       new password.
 *
 * The emails go out through Resend (Supabase → Authentication → SMTP); the
 * Arabic wording is in Supabase's «Reset Password» email template.
 */

/**
 * An expired or used link comes back with an error in the address instead
 * of a sign-in. Read once, when this code first loads — before Supabase reads
 * the address and tidies it away.
 */
const LINK_ERROR = (() => {
  try {
    const h = new URLSearchParams(window.location.hash.slice(1));
    const q = new URLSearchParams(window.location.search);
    return h.get('error_code') || h.get('error') || q.get('error_code') || q.get('error') || '';
  } catch {
    return ''; // no window: the page is being built ahead of time
  }
})();

function resetErrorAr(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes('rate limit') || m.includes('security purposes') || m.includes('too many')) {
    return 'طلبت رابط قبل شوي. انتظر دقيقة وجرّب مرة ثانية.';
  }
  if (m.includes('unable to validate email') || m.includes('invalid email')) {
    return 'صيغة البريد الإلكتروني غير صحيحة.';
  }
  if (m.includes('password should be at least')) return 'كلمة المرور قصيرة (6 أحرف على الأقل).';
  if (m.includes('different from the old password') || m.includes('same_password')) {
    return 'اختر كلمة مرور مختلفة عن القديمة.';
  }
  if (m.includes('session') || m.includes('not authenticated') || m.includes('jwt')) {
    return 'الرابط انتهى. اطلب رابط جديد.';
  }
  return 'تعذّر إتمام العملية. حاول مرة أخرى.';
}

export function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  if (!isSupabaseConfigured) return <SetupNotice />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await requestPasswordReset(email.trim());
      setSent(true);
    } catch (err) {
      setError(resetErrorAr(err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <TopBar />
      <main className="auth__main">
        <Card>
          <h1 className="auth__title">نسيت كلمة المرور؟</h1>
          {sent ? (
            <>
              <p className="auth__notice" role="status">
                إذا البريد <bdi dir="ltr">{email.trim()}</bdi> مسجّل عندنا، بيوصلك رابط خلال دقائق
                تختار منه كلمة مرور جديدة. ما وصل؟ شيّك على مجلد الرسائل غير المرغوب فيها.
              </p>
              <p className="auth__switch">
                <button type="button" className="auth__link" onClick={() => setSent(false)}>
                  أرسل مرة ثانية
                </button>
                {' · '}
                <Link className="auth__link" to="/signin">
                  رجوع لتسجيل الدخول
                </Link>
              </p>
            </>
          ) : (
            <>
              <p className="auth__sub">اكتب بريدك، ونرسل لك رابط تختار منه كلمة مرور جديدة.</p>
              <form className="auth__form" onSubmit={onSubmit}>
                <div>
                  <TextField
                    label="البريد الإلكتروني"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    dir="ltr"
                    required
                  />
                </div>
                {error && (
                  <p className="auth__error" role="alert">
                    {error}
                  </p>
                )}
                <Button type="submit" size="lg" block disabled={busy}>
                  {busy ? '…' : 'أرسل الرابط'}
                </Button>
              </form>
              <p className="auth__switch">
                تذكّرتها؟{' '}
                <Link className="auth__link" to="/signin">
                  سجّل الدخول
                </Link>
              </p>
            </>
          )}
        </Card>
      </main>
      <Footer />
    </div>
  );
}

export function ResetPasswordPage() {
  const { session, loading, setNewPassword } = useAuth();
  const navigate = useNavigate();
  const linkError = LINK_ERROR;
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  if (!isSupabaseConfigured) return <SetupNotice />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('كلمتا المرور مو متطابقتين.');
      return;
    }
    setBusy(true);
    try {
      await setNewPassword(password);
      setDone(true);
    } catch (err) {
      setError(resetErrorAr(err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false);
    }
  }

  const shell = (body: ReactNode) => (
    <div className="auth">
      <TopBar />
      <main className="auth__main">
        <Card>{body}</Card>
      </main>
      <Footer />
    </div>
  );

  if (done) {
    return shell(
      <>
        <h1 className="auth__title">تم تغيير كلمة المرور</h1>
        <p className="auth__sub">أنت مسجّل دخولك الحين بكلمة المرور الجديدة.</p>
        <Button size="lg" block onClick={() => navigate('/games', { replace: true })}>
          إلى الألعاب
        </Button>
      </>,
    );
  }

  // Supabase is still reading the link.
  if (loading) return shell(<Spinner label="لحظة…" />);

  if (!session) {
    return shell(
      <>
        <h1 className="auth__title">الرابط انتهى أو مو صالح</h1>
        <p className="auth__sub">
          {linkError
            ? 'روابط تغيير كلمة المرور تشتغل مرة وحدة ولفترة محدودة.'
            : 'افتح الرابط من آخر رسالة وصلتك، أو اطلب رابط جديد.'}
        </p>
        <Button size="lg" block onClick={() => navigate('/forgot-password', { replace: true })}>
          اطلب رابط جديد
        </Button>
      </>,
    );
  }

  return shell(
    <>
      <h1 className="auth__title">كلمة مرور جديدة</h1>
      <p className="auth__sub">
        اختر كلمة مرور جديدة لحساب <bdi dir="ltr">{session.user.email}</bdi>.
      </p>
      <form className="auth__form" onSubmit={onSubmit}>
        <div>
          <PasswordField
            label="كلمة المرور الجديدة"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            minLength={6}
            dir="ltr"
            required
          />
        </div>
        <div>
          <PasswordField
            label="أكّد كلمة المرور"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            minLength={6}
            dir="ltr"
            required
          />
        </div>
        {error && (
          <p className="auth__error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" block disabled={busy}>
          {busy ? '…' : 'احفظ كلمة المرور'}
        </Button>
      </form>
    </>,
  );
}
