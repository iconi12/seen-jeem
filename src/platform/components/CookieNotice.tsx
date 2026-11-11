import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import './CookieNotice.css';

/**
 * A one-time note on what the site keeps on the visitor's device: only what
 * it needs to work — staying signed in, the basket, the game in progress. No
 * advertising and no tracking. The details are on /privacy («ما يُحفظ على
 * جهازك»); keep the two saying the same thing.
 *
 * There is nothing to accept or refuse: nothing optional is stored, so this
 * informs rather than asks. «تمام» hides it for good on this browser.
 *
 * Never on a game screen — it would sit over the board on the television or
 * over a player's buzzer. It waits for the next ordinary page instead.
 */

const KEY = 'ftnah:cookie-notice';

const IN_GAME =
  /^\/(qa\/(play|question|reveal|result|replay)|huroof\/(play|host|join)|mafia(\/(play|join).*)?$)/;

function dismissed(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function CookieNotice() {
  const { pathname } = useLocation();
  // Decided after the page is drawn, never while it is built ahead of time
  // (scripts/prerender.mjs): the built pages must not carry it.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(!dismissed());
  }, []);

  if (!open || IN_GAME.test(pathname)) return null;

  const close = () => {
    try {
      window.localStorage.setItem(KEY, '1');
    } catch {
      /* private mode: it shows again next visit, nothing worse */
    }
    setOpen(false);
  };

  return (
    <div className="cnotice" role="region" aria-label="ملفات تعريف الارتباط">
      <p className="cnotice__text">
        نحفظ على جهازك الضروري بس لتشغيل الموقع: تسجيل دخولك، السلة، واللعبة الجارية. ما نستخدم
        إعلانات ولا أدوات تتبّع.{' '}
        <Link to="/privacy#device" className="cnotice__link">
          سياسة الخصوصية
        </Link>
      </p>
      <button type="button" className="pbtn pbtn--primary pbtn--sm cnotice__ok" onClick={close}>
        تمام
      </button>
    </div>
  );
}
