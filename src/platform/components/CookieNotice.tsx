import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { getOffersChoice, setOffersChoice, type OffersChoice } from '../lib/offersChoice';
import { saveMyPhone } from '../lib/myPhone';
import './CookieNotice.css';

/**
 * The note at the bottom of the site, asked once per browser.
 *
 * It says what the site keeps on the visitor's device — only what it needs
 * to work: staying signed in, the basket, the game in progress; no
 * advertising and no tracking (details on /privacy, «ما يُحفظ على جهازك»;
 * keep the two saying the same thing) — and it asks one thing:
 *
 *   «تمام»       they agree to offers and reminders on their WhatsApp number
 *   «فقط المهم»  no offers
 *
 * The answer is what a sign-up on this browser records as the account's
 * agreement, and an account that is signed in with a number has its stored
 * agreement set to match right away (lib/offersChoice.ts).
 *
 * Never on a game screen — it would sit over the board on the television or
 * over a player's buzzer. It waits for the next ordinary page instead.
 */

const IN_GAME =
  /^\/(qa\/(play|question|reveal|result|replay)|huroof\/(play|host|join)|mafia(\/(play|join).*)?$)/;

export function CookieNotice() {
  const { pathname } = useLocation();
  const { profile, refreshEntitlement } = useAuth();
  // Decided after the page is drawn, never while it is built ahead of time
  // (scripts/prerender.mjs): the built pages must not carry it.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(getOffersChoice() === null);
  }, []);

  if (!open || IN_GAME.test(pathname)) return null;

  const answer = (choice: OffersChoice) => {
    setOffersChoice(choice);
    setOpen(false);
    // Signed in with a number already: the account follows the answer now,
    // not at some later save. A failure leaves the account as it was — the
    // tick in «حسابي» still shows the truth.
    const phone = profile?.phone;
    if (phone) {
      void saveMyPhone(phone, choice === 'all')
        .then(() => refreshEntitlement())
        .catch(() => undefined);
    }
  };

  return (
    <div className="cnotice" role="region" aria-label="ملفات تعريف الارتباط والعروض">
      <p className="cnotice__text">
        نحفظ على جهازك الضروري بس لتشغيل الموقع: تسجيل دخولك، السلة، واللعبة الجارية. ما نستخدم
        إعلانات ولا أدوات تتبّع. بضغطك «تمام» توافق إننا نرسل لك العروض والتذكيرات على واتساب
        رقم جوالك، و«فقط المهم» يعني بدون عروض. تقدر تغيّر اختيارك متى ما بغيت من{' '}
        <Link to="/cookies" className="cnotice__link">
          صفحة ملفات الارتباط
        </Link>
        .
      </p>
      <div className="cnotice__actions">
        <button
          type="button"
          className="pbtn pbtn--primary pbtn--sm cnotice__ok"
          onClick={() => answer('all')}
        >
          تمام
        </button>
        <button
          type="button"
          className="pbtn pbtn--secondary pbtn--sm cnotice__ok"
          onClick={() => answer('essential')}
        >
          فقط المهم
        </button>
      </div>
    </div>
  );
}
