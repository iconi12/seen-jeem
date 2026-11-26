import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../components';
import { AccountNav } from '../components/AccountNav';
import { Footer, TopBar } from '../components/Shell';
import { useAuth } from '../auth/AuthProvider';
import { getOffersChoice, setOffersChoice, type OffersChoice } from '../lib/offersChoice';
import { saveMyPhone } from '../lib/myPhone';
import './LegalPage.css';
import './CookiesPage.css';

/**
 * /cookies — where a visitor sees, and changes, what they agreed to on the
 * notice at the bottom of the site (CookieNotice.tsx).
 *
 * Two things, and only the second is a choice:
 *   • what the site keeps on the device to work — always on;
 *   • offers and reminders on their WhatsApp number — «تمام» or «فقط المهم».
 *
 * Saving here does what answering the notice does: it is kept on this
 * browser, and an account that is signed in with a number has its stored
 * agreement set to match.
 */
export function CookiesPage() {
  const { session, profile, refreshEntitlement } = useAuth();
  // Read after the page is drawn: the built page (prerender) has no browser.
  const [saved, setSaved] = useState<OffersChoice | null>(null);
  const [picked, setPicked] = useState<OffersChoice>('essential');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const now = getOffersChoice();
    setSaved(now);
    setPicked(now ?? 'essential');
  }, []);

  async function save() {
    setBusy(true);
    setNotice('');
    setOffersChoice(picked);
    setSaved(picked);
    let synced = true;
    const phone = profile?.phone;
    if (phone) {
      try {
        await saveMyPhone(phone, picked === 'all');
        await refreshEntitlement();
      } catch {
        synced = false;
      }
    }
    setBusy(false);
    setNotice(
      !synced
        ? 'حفظنا اختيارك على هذا المتصفح، بس ما قدرنا نحدّث حسابك. حاول مرة ثانية.'
        : picked === 'all'
          ? 'تم. توصلك العروض والتذكيرات على واتساب رقم جوالك.'
          : 'تم. ما راح نرسل لك عروض.',
    );
  }

  return (
    <div className="legal">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="legal__main">
        <header className="legal__head">
          <h1 className="legal__title">ملفات الارتباط واختياراتك</h1>
          <p className="legal__updated">
            هنا تشوف وش وافقت عليه في الإشعار أسفل الموقع، وتغيّره متى ما بغيت.
          </p>
        </header>

        <section className="legal__section">
          <h2>الضروري لتشغيل الموقع</h2>
          <p>
            نحفظ على جهازك اللي يحتاجه الموقع عشان يشتغل: تسجيل دخولك، سلة المشتريات، واللعبة
            الجارية. ما نستخدم إعلانات ولا أدوات تتبّع. هذا الجزء <b>مفعّل دايماً</b> وما يمكن
            إيقافه، لأن الموقع ما يشتغل بدونه. التفاصيل في{' '}
            <Link to="/privacy#device">سياسة الخصوصية</Link>.
          </p>
        </section>

        <section className="legal__section">
          <h2>العروض والتذكيرات على الواتساب</h2>
          <p>
            إذا وافقت، نرسل لك العروض والخصومات والتذكيرات على واتساب رقم الجوال المسجّل في حسابك.
            إذا ما وافقت، ما نرسل لك شي منها.
          </p>

          <div className="ckchoice" role="radiogroup" aria-label="العروض والتذكيرات">
            <label className={`ckchoice__opt${picked === 'all' ? ' is-on' : ''}`}>
              <input
                type="radio"
                name="offers"
                checked={picked === 'all'}
                onChange={() => setPicked('all')}
              />
              <span>
                <b>تمام</b>
                <span className="ckchoice__sub">أوافق على استقبال العروض والتذكيرات.</span>
              </span>
            </label>
            <label className={`ckchoice__opt${picked === 'essential' ? ' is-on' : ''}`}>
              <input
                type="radio"
                name="offers"
                checked={picked === 'essential'}
                onChange={() => setPicked('essential')}
              />
              <span>
                <b>فقط المهم</b>
                <span className="ckchoice__sub">بدون عروض. الضروري لتشغيل الموقع بس.</span>
              </span>
            </label>
          </div>

          <p className="ckchoice__now">
            {saved === 'all'
              ? 'اختيارك الحالي: تمام.'
              : saved === 'essential'
                ? 'اختيارك الحالي: فقط المهم.'
                : 'ما اخترت للحين — وما نرسل عروض لين تختار «تمام».'}
          </p>

          <div className="ckchoice__actions">
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? '…' : 'حفظ الاختيار'}
            </Button>
          </div>

          {notice && (
            <p className="ckchoice__notice" role="status">
              {notice}
            </p>
          )}

          <p>
            الاختيار محفوظ على هذا المتصفح.{' '}
            {session
              ? profile?.phone
                ? 'ولأنك مسجّل دخولك، نحدّث معه حسابك.'
                : 'ما أضفت رقم جوال لحسابك، فما في رقم نرسل عليه.'
              : 'إذا سجّلت دخولك وفي حسابك رقم جوال، يتحدّث حسابك مع اختيارك.'}{' '}
            {session && (
              <>
                تقدر كذلك تغيّر رقمك أو تحذفه من <Link to="/account">صفحة حسابك</Link>.
              </>
            )}
          </p>
        </section>
      </main>

      <Footer />
    </div>
  );
}
