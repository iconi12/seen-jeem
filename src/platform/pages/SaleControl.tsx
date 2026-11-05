import { useCallback, useEffect, useState } from 'react';
import { Button, TextField } from '../components';
import { ar } from '../lib/arabic';
import { salePercent, setSalePercent, type AdminPackage } from '../lib/admin';
import './SaleControl.css';

/**
 * One percentage, over every package.
 *
 * It sits at the top of the packages screen because it changes every price
 * below it — reading the list without knowing a sale is on would mean
 * reading the wrong numbers.
 *
 * ── The rounding, and why it is shown ──
 *
 * The DISCOUNT rounds up to a whole riyal, not the price: ٣٤ at ٢٠٪ is ٦٫٨,
 * charged as ٧ off. On a cheap package that makes the real discount bigger
 * than the number typed here — ٣ ريال at ٢٠٪ is ٠٫٦, rounded to ١, which is
 * ٣٣٪. That is the rule as asked for, and the preview below spells out what
 * each package actually becomes, so it is never a surprise discovered on a
 * customer's receipt.
 */
export function SaleControl({
  packages,
  onSaved,
}: {
  packages: readonly AdminPackage[];
  onSaved: (msg: string) => void | Promise<void>;
}) {
  const [pct, setPct] = useState('');
  const [saved, setSavedPct] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const n = await salePercent();
      setSavedPct(n);
      setPct(String(n));
    } catch {
      // A sale control that will not load must not take the prices with it.
      setPct('0');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const typed = Number(pct);
  const valid = pct.trim() !== '' && Number.isFinite(typed) && typed >= 0 && typed <= 100;
  const dirty = valid && Math.round(typed) !== saved;

  /** The same arithmetic the database does, so the preview cannot lie. */
  function cut(base: number, percent: number): number {
    if (percent <= 0 || base <= 0) return 0;
    return Math.min(Math.ceil((base * percent) / 100), base);
  }

  async function save() {
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    try {
      const n = await setSalePercent(Math.round(typed));
      setSavedPct(n);
      setPct(String(n));
      await onSaved(
        n > 0
          ? `الخصم صار ${ar(n)}% على كل الباقات.`
          : 'أُلغي الخصم. الأسعار رجعت زي ما هي.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر حفظ الخصم.');
    } finally {
      setBusy(false);
    }
  }

  const preview = valid ? Math.round(typed) : saved;

  return (
    <section className="sale" aria-labelledby="sale-h">
      <div className="sale__head">
        <h3 className="sale__title" id="sale-h">
          خصم على كل الباقات
        </h3>
        {saved > 0 && <span className="sale__live">شغّال الآن: {ar(saved)}%</span>}
      </div>

      <p className="sale__note">
        ينطبق على السعر المعروض وعلى الدفع. وينحسب لأعلى ريال كامل: 34 مع 20% يطلع
        6.8، فينخصم 7 ويصير 27.
      </p>

      <div className="sale__row">
        <div className="sale__field">
          <TextField
            label="النسبة %"
            id="sale-pct"
            type="number"
            min={0}
            max={100}
            step={1}
            value={pct}
            onChange={(e) => setPct(e.target.value)}
          />
        </div>
        <Button size="sm" onClick={() => void save()} disabled={!dirty || busy}>
          {busy ? 'جارٍ الحفظ…' : 'احفظ الخصم'}
        </Button>
        {saved > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setPct('0');
            }}
            disabled={busy}
          >
            إلغاء الخصم
          </Button>
        )}
      </div>

      {!valid && pct.trim() !== '' && (
        <p className="auth__error" role="alert">
          النسبة لازم تكون بين 0 و100.
        </p>
      )}
      {error && (
        <p className="auth__error" role="alert">
          {error}
        </p>
      )}

      {/* What each package BECOMES. The percentage on its own does not
          answer the only question worth asking here. */}
      {/* Only while there is something to show: at ٠٪ every line read
          «بلا خصم», eleven times, above the list it was repeating. */}
      {packages.length > 0 && preview > 0 && (
        <ul className="sale__preview">
          {packages.map((p) => {
            const off = cut(p.price, preview);
            return (
              <li
                key={p.id}
                className={p.is_published ? '' : 'sale__hidden'}
                title={p.is_published ? undefined : 'باقة مخفية'}
              >
                <span className="sale__games">
                  {ar(p.games)}{' '}
                  {p.games === 1 ? 'لعبة' : p.games === 2 ? 'لعبتان' : 'ألعاب'}
                </span>
                {off > 0 ? (
                  <span className="sale__nums">
                    <span className="sale__was">{ar(p.price)}</span> ←{' '}
                    <strong>{ar(p.price - off)}</strong>
                    <span className="sale__off">ناقص {ar(off)}</span>
                  </span>
                ) : (
                  <span className="sale__nums">
                    <strong>{ar(p.price)}</strong>
                    <span className="sale__off sale__off--none">بلا خصم</span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
