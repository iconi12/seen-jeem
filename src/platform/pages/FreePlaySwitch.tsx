import { useCallback, useEffect, useState } from 'react';
import { Toggle } from '../components';
import { getFreePlay, setFreePlay } from '../lib/admin';
import './FreePlaySwitch.css';

/**
 * The gate between "anyone can play" and "you have to buy a game".
 *
 * It sits above the prices because it is the thing that decides whether
 * the prices mean anything. While it is on, every account on the free
 * plan plays without paying — which is what makes the site shareable
 * before launch, and what makes the packages decorative after it.
 *
 * The wording avoids "enabled/disabled" and says out loud what each state
 * does to a customer, because getting this backwards is either giving the
 * product away or locking out everybody who has not paid.
 */
export function FreePlaySwitch({ onNotice }: { onNotice?: (m: string) => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setOn(await getFreePlay());
    } catch {
      setError('ما قدرنا نقرأ حالة اللعب المجاني.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function flip(next: boolean) {
    setBusy(true);
    setError('');
    // Optimistic, then corrected by the server's own answer — a switch
    // that lags a round trip gets clicked twice.
    setOn(next);
    try {
      setOn(await setFreePlay(next));
      onNotice?.(next ? 'اللعب المجاني شغّال.' : 'اللعب المجاني موقوف — لازم يشترون.');
    } catch {
      setOn(!next);
      setError('ما قدرنا نغيّر الحالة.');
    } finally {
      setBusy(false);
    }
  }

  if (on === null && !error) return null;

  return (
    <div className={`freeplay${on ? ' is-on' : ''}`}>
      <div className="freeplay__text">
        <h3 className="freeplay__head">
          {on ? 'اللعب مجاني للكل الحين' : 'لازم يشترون عشان يلعبون'}
        </h3>
        <p className="freeplay__sub">
          {on
            ? 'أي حساب يقدر يفتح لعبة بدون ما يدفع. الباقات معروضة بس محد مضطر يشتريها.'
            : 'ما أحد يفتح لعبة إلا برصيد مدفوع. كل لعبة تنفتح تنقص وحدة من رصيده.'}
        </p>
        {error && (
          <p className="freeplay__bad" role="alert">
            {error}
          </p>
        )}
      </div>

      <Toggle
        on={!!on}
        onChange={(next) => {
          if (!busy) void flip(next);
        }}
        onLabel="مجاني"
        offLabel="مدفوع"
        ariaLabel="اللعب المجاني"
      />
    </div>
  );
}
