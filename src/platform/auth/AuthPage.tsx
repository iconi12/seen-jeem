import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Button, Card, TextField } from '../components';
import { Footer, TopBar } from '../components/Shell';
import { PasswordField } from '../components/PasswordField';
import { SetupNotice } from '../components/Feedback';
import { isSupabaseConfigured } from '../lib/supabase';
import { PhoneField, type PhoneValue } from '../components/PhoneFieldLazy';
import { offersAgreed } from '../lib/offersChoice';
import { useAuth } from './AuthProvider';
import './AuthPage.css';

type Mode = 'signin' | 'signup';

/** Supabase auth errors are English; map the common ones to Arabic. */
function messageAr(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes('invalid login credentials')) return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  if (m.includes('already registered')) return 'هذا البريد مسجّل مسبقاً. سجّل الدخول بدلاً من ذلك.';
  if (m.includes('password should be at least')) return 'كلمة المرور قصيرة جداً (6 أحرف على الأقل).';
  if (m.includes('unable to validate email')) return 'صيغة البريد الإلكتروني غير صحيحة.';
  if (m.includes('email not confirmed')) return 'لم يتم تأكيد البريد بعد. راجع بريدك الإلكتروني.';
  return 'تعذّر إتمام العملية. حاول مرة أخرى.';
}

export function AuthPage({ mode }: { mode: Mode }) {
  const { session, signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  // Not required, and not verified: kept for offers and reminders later.
  // Whether they agreed to those is their answer to the notice at the
  // bottom of the site («تمام» / «فقط المهم»), read when the account is made.
  const [phone, setPhone] = useState<PhoneValue>({ country: 'SA', national: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  if (!isSupabaseConfigured) return <SetupNotice />;

  if (session) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from ?? '/'} replace />;
  }

  const isSignUp = mode === 'signup';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    // Said here rather than dropped silently: a typo in a number they
    // meant to give is worth one more look before the account exists.
    const typedPhone = phone.national.trim();
    // The number rules arrive with the field (see PhoneFieldLazy).
    const cleaned =
      isSignUp && typedPhone
        ? (await import('../lib/phone')).cleanPhone(typedPhone, phone.country)
        : null;
    if (isSignUp && typedPhone && !cleaned) {
      setError('اكتب رقم جوال صحيح للدولة اللي اخترتها — أو اترك الخانة فاضية.');
      return;
    }
    setBusy(true);
    try {
      if (isSignUp) {
        await signUp(
          email.trim(),
          password,
          displayName.trim(),
          cleaned ? { phone: cleaned, marketing: offersAgreed() } : undefined,
        );
        setNotice('أنشئ حسابك. إذا طُلب تأكيد البريد، راجع صندوق الوارد ثم سجّل الدخول.');
      } else {
        await signIn(email.trim(), password);
        const from = (location.state as { from?: string } | null)?.from;
        navigate(from ?? '/', { replace: true });
      }
    } catch (err) {
      setError(messageAr(err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <TopBar />
      <main className="auth__main">
        <Card>
          <h1 className="auth__title">{isSignUp ? 'إنشاء حساب' : 'تسجيل الدخول'}</h1>
          <p className="auth__sub">
            {isSignUp
              ? 'أنشئ حساباً لتحفظ تقدّمك ولا تتكرّر عليك الأسئلة.'
              : 'سجّل دخولك لمتابعة اللعب.'}
          </p>

          <form className="auth__form" onSubmit={onSubmit}>
            {isSignUp && (
              <div>
                <TextField
                  label="الاسم"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  autoComplete="name"
                  maxLength={40}
                  required
                />
              </div>
            )}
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
            <div>
              <PasswordField
                label="كلمة المرور"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
                minLength={6}
                dir="ltr"
                required
              />
            </div>

            {isSignUp && (
              <div>
                <PhoneField label="رقم الجوال" value={phone} onChange={setPhone} />
              </div>
            )}

            {!isSignUp && (
              <p className="auth__forgot">
                <Link className="auth__link" to="/forgot-password">
                  نسيت كلمة المرور؟
                </Link>
              </p>
            )}

            {error && (
              <p className="auth__error" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <p className="auth__notice" role="status">
                {notice}
              </p>
            )}

            <Button type="submit" size="lg" block disabled={busy}>
              {busy ? '…' : isSignUp ? 'إنشاء الحساب' : 'دخول'}
            </Button>
          </form>

          <p className="auth__switch">
            {isSignUp ? 'لديك حساب بالفعل؟ ' : 'ليس لديك حساب؟ '}
            <button
              type="button"
              className="auth__link"
              // Keeps where they came from, so a player sent here by
              // «ابدأ» lands back on their game after making an account.
              onClick={() =>
                navigate(isSignUp ? '/signin' : '/signup', { state: location.state })
              }
            >
              {isSignUp ? 'سجّل الدخول' : 'أنشئ حساباً'}
            </button>
          </p>
        </Card>
      </main>
      <Footer />
    </div>
  );
}
