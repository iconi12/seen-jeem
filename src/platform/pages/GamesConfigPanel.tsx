import { useCallback, useEffect, useState } from 'react';
import { Button, TextField, Toggle } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { ar } from '../lib/arabic';
import { listGamesConfig, saveGameConfig, type AdminGame } from '../lib/admin';
import './GamesConfigPanel.css';

/**
 * The games page, editable.
 *
 * Name, description, three fact lines, order, and shown-or-hidden. There is
 * no «لعبة جديدة» button and no delete, and that is the honest shape of it:
 * a game is a board, rules and screens — code — and a row here without one
 * behind it would put a card on the games page that opens nothing. Adding a
 * third game starts in the code and seeds its own row.
 *
 * Hiding is the part that earns its keep without a deploy: it takes a game
 * off the landing page and the picker in one click, which is what you want
 * when its question bank has run dry mid-evening.
 */

const FACT_SLOTS = 3;

function GameRow({ game, onSaved }: { game: AdminGame; onSaved: (m: string) => void }) {
  const [name, setName] = useState(game.name_ar);
  const [desc, setDesc] = useState(game.description_ar);
  const [order, setOrder] = useState(String(game.sort_order));
  const [published, setPublished] = useState(game.is_published);
  const [soon, setSoon] = useState(game.coming_soon);
  const [free, setFree] = useState(game.is_free ?? false);
  const [facts, setFacts] = useState<string[]>(() =>
    Array.from({ length: FACT_SLOTS }, (_, i) => game.facts_ar[i] ?? ''),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  const blank = name.trim() === '';

  async function save() {
    if (busy || blank) return;
    setBusy(true);
    setError('');
    try {
      await saveGameConfig({
        id: game.id,
        name: name.trim(),
        description: desc.trim(),
        facts: facts.map((f) => f.trim()).filter(Boolean),
        sortOrder: Number(order) || 0,
        isPublished: published,
        comingSoon: soon,
        isFree: free,
      });
      onSaved(`حُفظت «${name.trim()}».`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحفظ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      className={`gcfg${published ? '' : ' gcfg--off is-off'}${
        soon ? ' gcfg--soon is-soon' : ''
      }${open ? ' is-open' : ''}`}
    >
      <div className="gcfg__head arow">
        <div className="arow__facts">
          <span className="gcfg__name">{name.trim() || '—'}</span>
          <span className="gcfg__id" dir="ltr">
            {game.id}
          </span>
          {!published && <span className="achip achip--warn">مخفية</span>}
          {published && soon && <span className="achip">قريباً</span>}
          {free && <span className="achip achip--free">مجانًا</span>}
        </div>
        <Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>
          {open ? 'إغلاق' : 'عدّل'}
        </Button>
      </div>

      {open && (
        <div className="gcfg__body">
          <div className="gcfg__grid">
            <div className="gcfg__field">
              <TextField
                label="اسم اللعبة"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="gcfg__field">
              <TextField
                label="الترتيب"
                value={order}
                inputMode="numeric"
                dir="ltr"
                onChange={(e) => setOrder(e.target.value)}
              />
            </div>
          </div>

          {blank && <p className="gcfg__bad">الاسم مطلوب.</p>}

          <div className="gcfg__field">
            <TextField
              label="الوصف"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />
          </div>

          <div className="gcfg__facts">
            <span className="plabel">أسطر البطاقة</span>
            {facts.map((f, i) => (
              <div className="gcfg__field" key={i}>
                <TextField
                  label={`السطر ${ar(i + 1)}`}
                  value={f}
                  onChange={(e) =>
                    setFacts((prev) => prev.map((x, j) => (j === i ? e.target.value : x)))
                  }
                />
              </div>
            ))}
          </div>

          <div className="gcfg__row">
            <div>
              <span className="gcfg__rowlabel">ظاهرة للاعبين</span>
              <p className="gcfg__hint">
                إخفاؤها يشيلها من الصفحة الرئيسية ومن صفحة الألعاب فوراً، ويبقى
                محتواها كما هو.
              </p>
            </div>
            <Toggle
              ariaLabel="ظاهرة للاعبين"
              on={published}
              onLabel="ظاهرة"
              offLabel="مخفية"
              onChange={setPublished}
            />
          </div>

          {/* Different from hiding, and the hint says how: the card stays,
              which is the whole point — it announces a game nobody can
              open yet. */}
          <div className="gcfg__row">
            <div>
              <span className="gcfg__rowlabel">قريباً</span>
              <p className="gcfg__hint">
                البطاقة تظل ظاهرة وعليها «قريباً»، وما أحد يقدر يفتح اللعبة —
                لا من الزر ولا بكتابة الرابط. المنع في قاعدة البيانات مو في
                الشاشة.
              </p>
            </div>
            <Toggle
              ariaLabel="قريباً"
              on={soon}
              onLabel="قريباً"
              offLabel="مفتوحة"
              onChange={setSoon}
            />
          </div>

          {/* Enforced in the database: a free game starts with no balance
              and takes nothing off it. */}
          <div className="gcfg__row">
            <div>
              <span className="gcfg__rowlabel">مجانًا</span>
              <p className="gcfg__hint">
                أي أحد مسجّل يقدر يلعبها بدون ما يدفع، وما تنقص من رصيده. على
                بطاقتها يطلع شريط أخضر «مجانًا».
              </p>
            </div>
            <Toggle
              ariaLabel="مجانًا"
              on={free}
              onLabel="مجانًا"
              offLabel="مدفوعة"
              onChange={setFree}
            />
          </div>

          {error && (
            <p className="gcfg__bad" role="alert">
              {error}
            </p>
          )}

          <Button size="sm" disabled={busy || blank} onClick={() => void save()}>
            {busy ? 'جارٍ الحفظ…' : 'احفظ'}
          </Button>
        </div>
      )}
    </li>
  );
}

export function GamesConfigPanel({ onNotice }: { onNotice: (msg: string) => void }) {
  const [rows, setRows] = useState<AdminGame[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setRows(await listGamesConfig());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل الألعاب.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!rows) return <Spinner label="جارٍ تحميل الألعاب…" />;

  return (
    <div className="gcfgs">
      <p className="gcfgs__note abar__text">
        غيّر اسم اللعبة أو وصفها أو أسطر بطاقتها، ورتّبها، أو أخفِها. لا يوجد زر
        «لعبة جديدة»: اللعبة كود — لوحة وقواعد وشاشات — وصفٌّ هنا بلا لعبة خلفه
        معناه بطاقة لا تفتح شيئاً.
      </p>
      <ul className="gcfgs__list alist">
        {rows.map((g) => (
          <GameRow
            key={g.id}
            game={g}
            onSaved={async (msg) => {
              onNotice(msg);
              await load();
            }}
          />
        ))}
      </ul>
    </div>
  );
}
