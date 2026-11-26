import { useState, type FormEvent } from 'react';
import { Button } from '../components';
import { PhoneField, type PhoneValue } from '../components/PhoneFieldLazy';
import { useAuth } from '../auth/AuthProvider';
import { saveMyPhone } from '../lib/myPhone';
import { offersAgreed } from '../lib/offersChoice';

/**
 * رقم الجوال في «حسابي».
 *
 * Not required, and not verified. Kept for reminders and offers later.
 * The agreement to those is first given on the site's notice («تمام» /
 * «فقط المهم»); the tick here is where an account sees it and changes it.
 * Saved through set_my_phone(): the column is read-only to the account.
 */
export function AccountPhone() {
  const { profile, refreshEntitlement } = useAuth();
  const stored = profile?.phone ?? null;

  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState<PhoneValue>({ country: 'SA', national: '' });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function open() {
    // The number rules arrive with the field (see PhoneFieldLazy).
    const { splitPhone } = await import('../lib/phone');
    setPhone(splitPhone(stored) ?? { country: 'SA', national: '' });
    // A number being added starts from their answer to the site's notice.
    setAgree(stored ? !!profile?.phone_marketing_ok : offersAgreed());
    setError('');
    setEditing(true);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const typed = phone.national.trim();
    const cleaned = typed
      ? (await import('../lib/phone')).cleanPhone(typed, phone.country)
      : null;
    if (typed && !cleaned) {
      setError('اكتب رقم جوال صحيح للدولة اللي اخترتها.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await saveMyPhone(cleaned ?? '', agree);
      await refreshEntitlement();
      setEditing(false);
    } catch (err) {
      setError(
        err instanceof Error && err.message.includes('bad_phone')
          ? 'اكتب رقم جوال صحيح للدولة اللي اخترتها.'
          : 'ما قدرنا نحفظ الرقم. حاول مرة ثانية.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <section className="acct-phone">
        <div className="acct-phone__text">
          <span className="acct-phone__label">رقم الجوال</span>
          {stored ? (
            <>
              <bdi className="acct-phone__value" dir="ltr">
                {stored}
              </bdi>
              <span className="acct-phone__note">
                {profile?.phone_marketing_ok
                  ? 'توصلك العروض والتذكيرات على هذا الرقم.'
                  : 'ما راح نرسل لك عروض على هذا الرقم.'}
              </span>
            </>
          ) : (
            <span className="acct-phone__note">
              ما أضفت رقم. أضفه عشان توصلك العروض والخصومات على جوالك.
            </span>
          )}
        </div>
        <Button variant="secondary" size="sm" onClick={() => void open()}>
          {stored ? 'تعديل' : 'أضف رقمك'}
        </Button>
      </section>
    );
  }

  return (
    <section className="acct-phone acct-phone--edit">
      <form className="acct-phone__form" onSubmit={(e) => void save(e)}>
        <div>
          <PhoneField label="رقم الجوال" value={phone} onChange={setPhone} />
        </div>
        <label className="acct-phone__agree">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>أوافق على استقبال العروض والتذكيرات على واتساب هذا الرقم.</span>
        </label>
        <p className="acct-phone__note">اترك الخانة فاضية واحفظ إذا تبي تحذف رقمك.</p>
        {error && (
          <p className="auth__error" role="alert">
            {error}
          </p>
        )}
        <div className="acct-phone__actions">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? '…' : 'حفظ'}
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setEditing(false)}>
            إلغاء
          </Button>
        </div>
      </form>
    </section>
  );
}
