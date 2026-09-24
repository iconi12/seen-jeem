import { useCallback, useEffect, useState } from 'react';
import type React from 'react';
import { Button, TextField, Toggle } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { ar } from '../lib/arabic';
import {
  deletePackage,
  listPackages,
  savePackage,
  type AdminPackage,
} from '../lib/admin';
import { FreePlaySwitch } from './FreePlaySwitch';
import { SaleControl } from './SaleControl';
import './PackagesPanel.css';

/**
 * The pricing cards, editable.
 *
 * Two rules this screen exists to enforce, both of them about not lying to
 * a customer:
 *
 *   • The perk lines are edited beside the price, in the same form. The
 *     savings line on a card literally reads «وفّر ٥ ريالات» — changing the
 *     price without it leaves a false statement on the site, so the form
 *     makes them one action rather than two.
 *   • A package that has been live is unpublished, never deleted. It leaves
 *     the site instantly and can come back without being retyped. The
 *     database decides which is which; this screen only shows the button
 *     when the server says it is safe.
 */

const PERK_SLOTS = 3;

/**
 * TextField renders a label and an input as siblings, not wrapped. Dropping
 * four of them straight into a grid would therefore lay out eight cells, not
 * four fields — so each one gets its own box.
 */
function Field(props: React.ComponentProps<typeof TextField>) {
  return (
    <div className="pkg__field">
      <TextField {...props} />
    </div>
  );
}

/** The card as the visitor will see it, drawn from the unsaved form. */
function Preview({
  games,
  price,
  currency,
  perks,
  badge,
}: {
  games: string;
  price: string;
  currency: string;
  perks: string[];
  badge: string;
}) {
  const n = Number(games);
  const shown = perks.map((p) => p.trim()).filter(Boolean);
  return (
    <div className={`pkgcard${badge.trim() ? ' pkgcard--badged' : ''}`}>
      {badge.trim() && <span className="pkgcard__badge">{badge.trim()}</span>}
      <p className="pkgcard__games">
        {Number.isFinite(n) && n > 0 ? ar(n) : '—'}{' '}
        {n === 1 ? 'لعبة' : n === 2 ? 'لعبتان' : 'ألعاب'}
      </p>
      <p className="pkgcard__price">
        {price.trim() === '' ? '—' : ar(price.trim())}{' '}
        <span className="pkgcard__cur">{currency}</span>
      </p>
      <ul className="pkgcard__perks">
        {shown.length === 0 ? (
          <li className="pkgcard__empty">بلا أسطر مزايا</li>
        ) : (
          shown.map((p, i) => <li key={i}>{p}</li>)
        )}
      </ul>
    </div>
  );
}

function PackageRow({
  pkg,
  onSaved,
  onCancel,
}: {
  /** null is a package being created. */
  pkg: AdminPackage | null;
  onSaved: (msg: string) => void;
  onCancel?: () => void;
}) {
  const [games, setGames] = useState(pkg ? String(pkg.games) : '');
  const [price, setPrice] = useState(pkg ? String(pkg.price) : '');
  const [currency, setCurrency] = useState(pkg?.currency ?? 'ر.س');
  const [badge, setBadge] = useState(pkg?.badge ?? '');
  const [order, setOrder] = useState(pkg ? String(pkg.sort_order) : '0');
  const [published, setPublished] = useState(pkg?.is_published ?? true);
  const [perks, setPerks] = useState<string[]>(() => {
    const p = pkg?.perks ?? [];
    return Array.from({ length: PERK_SLOTS }, (_, i) => p[i] ?? '');
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  // Closed by default. Eight packages with four number fields, three perk
  // lines and a preview each is a page you scroll past rather than read;
  // the summary line carries what you came to check — the price.
  const [open, setOpen] = useState(pkg === null);

  const gamesNum = Number(games);
  const priceNum = Number(price);
  const badGames = games.trim() === '' || !Number.isInteger(gamesNum) || gamesNum < 1;
  const badPrice = price.trim() === '' || !Number.isFinite(priceNum) || priceNum < 0;

  function setPerk(i: number, v: string) {
    setPerks((prev) => prev.map((p, j) => (j === i ? v : p)));
  }

  async function save() {
    if (busy || badGames || badPrice) return;
    setBusy(true);
    setError('');
    try {
      await savePackage({
        id: pkg?.id ?? null,
        games: gamesNum,
        price: priceNum,
        perks: perks.map((p) => p.trim()).filter(Boolean),
        badge: badge.trim() === '' ? null : badge.trim(),
        sortOrder: Number(order) || 0,
        isPublished: published,
        currency: currency.trim() || 'ر.س',
      });
      onSaved(pkg ? `حُفظت باقة ${ar(gamesNum)}.` : `أُضيفت باقة ${ar(gamesNum)}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحفظ.');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!pkg || busy) return;
    setBusy(true);
    setError('');
    try {
      await deletePackage(pkg.id);
      onSaved(`حُذفت باقة ${ar(pkg.games)}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحذف.');
      setBusy(false);
    }
  }

  const priceLabel = price.trim() === '' ? '—' : ar(price.trim());
  const gamesLabel = Number.isFinite(gamesNum) && gamesNum > 0 ? ar(gamesNum) : '—';

  return (
    <li
      className={`pkg${published ? '' : ' pkg--off is-off'}${open ? ' is-open' : ''}`}
    >
      <div className="pkg__head arow">
        <div className="arow__facts">
          <span className="pkg__title">
            {gamesLabel} {gamesNum === 1 ? 'لعبة' : gamesNum === 2 ? 'لعبتان' : 'ألعاب'}
          </span>
          <span className="pkg__cost">
            {priceLabel} <span className="pkg__cur">{currency}</span>
          </span>
          {/* What the customer actually pays while a sale is on — the list
              is otherwise showing a number nobody is being charged. */}
          {pkg && !open && pkg.sale_price < pkg.price && (
            <span className="pkg__sale">
              بعد الخصم {ar(pkg.sale_price)} {currency}
            </span>
          )}
          {badge.trim() && <span className="achip">{badge.trim()}</span>}
          {!published && <span className="achip achip--warn">مخفية</span>}
        </div>
        {pkg && (
          <Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>
            {open ? 'إغلاق' : 'عدّل'}
          </Button>
        )}
      </div>

      {open && (
      <div className="pkg__body">
      <div className="pkg__form">
        <div className="pkg__grid">
          <Field
            label="عدد الألعاب"
            value={games}
            inputMode="numeric"
            dir="ltr"
            onChange={(e) => setGames(e.target.value)}
          />
          <Field
            label="السعر"
            value={price}
            inputMode="decimal"
            dir="ltr"
            onChange={(e) => setPrice(e.target.value)}
          />
          <Field
            label="العملة"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          />
          <Field
            label="الترتيب"
            value={order}
            inputMode="numeric"
            dir="ltr"
            onChange={(e) => setOrder(e.target.value)}
          />
        </div>

        {(badGames || badPrice) && (
          <p className="pkg__bad">
            {badGames
              ? 'عدد الألعاب لازم يكون رقماً صحيحاً، واحد فأكثر.'
              : 'السعر لازم يكون رقماً، صفر فأكثر.'}
          </p>
        )}

        <Field
          label="الشارة (اتركها فارغة لبلا شارة)"
          value={badge}
          placeholder="الأكثر طلباً"
          onChange={(e) => setBadge(e.target.value)}
        />

        <div className="pkg__perks">
          <span className="plabel">أسطر المزايا</span>
          {perks.map((p, i) => (
            <Field
              key={i}
              label={`السطر ${ar(i + 1)}`}
              value={p}
              onChange={(e) => setPerk(i, e.target.value)}
            />
          ))}
          {/* The reason the perk lines live next to the price. */}
          <p className="pkg__hint">
            لو غيّرت السعر، راجع سطر التوفير هنا — يظهر للعميل تحت السعر مباشرة.
          </p>
        </div>

        <div className="pkg__row">
          <span className="pkg__rowlabel">منشورة للعملاء</span>
          <Toggle
            ariaLabel="منشورة للعملاء"
            on={published}
            onLabel="منشورة"
            offLabel="مخفية"
            onChange={setPublished}
          />
        </div>

        {error && (
          <p className="pkg__bad" role="alert">
            {error}
          </p>
        )}

        <div className="pkg__actions">
          <Button size="sm" disabled={busy || badGames || badPrice} onClick={() => void save()}>
            {busy ? 'جارٍ الحفظ…' : pkg ? 'احفظ' : 'أضف الباقة'}
          </Button>
          {onCancel && (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              إلغاء
            </Button>
          )}
          {pkg && pkg.can_delete && !confirming && (
            <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
              احذف
            </Button>
          )}
          {pkg && pkg.can_delete && confirming && (
            <>
              <Button variant="danger" size="sm" onClick={() => void remove()}>
                تأكيد الحذف
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                تراجع
              </Button>
            </>
          )}
          {pkg && !pkg.can_delete && (
            <span className="pkg__note">
              نُشرت من قبل — أخفِها بدل حذفها.
            </span>
          )}
        </div>
      </div>

      <Preview
        games={games}
        price={price}
        currency={currency}
        perks={perks}
        badge={badge}
      />
      </div>
      )}
    </li>
  );
}

export function PackagesPanel({ onNotice }: { onNotice: (msg: string) => void }) {
  const [rows, setRows] = useState<AdminPackage[] | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setRows(await listPackages());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل الباقات.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!rows) return <Spinner label="جارٍ تحميل الباقات…" />;

  async function saved(msg: string) {
    onNotice(msg);
    setAdding(false);
    await load();
  }

  const live = rows.filter((r) => r.is_published).length;

  return (
    <div className="pkgs">
      {/* Above the prices, because they decide what the prices mean: one
          whether anybody has to pay at all, the other how much. Side by
          side, since they are two settings of the same kind. */}
      <div className="pkgs__settings">
        <FreePlaySwitch onNotice={onNotice} />
        <SaleControl packages={rows} onSaved={saved} />
      </div>

      <div className="pkgs__bar abar">
        <p className="pkgs__summary abar__text">
          {ar(rows.length)} باقة، منها {ar(live)} ظاهرة للعملاء الآن. التغيير يظهر في
          الصفحة الرئيسية فوراً بلا نشر جديد.
        </p>
        {!adding && (
          <Button size="sm" onClick={() => setAdding(true)}>
            باقة جديدة
          </Button>
        )}
      </div>

      <ul className="pkgs__list alist">
        {adding && (
          <PackageRow pkg={null} onSaved={saved} onCancel={() => setAdding(false)} />
        )}
        {rows.map((p) => (
          <PackageRow key={p.id} pkg={p} onSaved={saved} />
        ))}
      </ul>
    </div>
  );
}
