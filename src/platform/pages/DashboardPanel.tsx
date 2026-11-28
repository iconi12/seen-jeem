import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { ar } from '../lib/arabic';
import { dashboard, type Dashboard, type DashboardCategory } from '../lib/admin';
import { LIVE_GAMES } from '../games/registry';
import './DashboardPanel.css';

/**
 * لوحة المعلومات — one screen, not a report.
 *
 *   1. Four headline numbers: matches, players, how many matches get
 *      finished, and the question bank.
 *   2. Matches per game (one bar each, one hue — the games have no order
 *      that colour should add to) beside the content counts.
 *   3. The eight most-played categories beside the ones nobody has played.
 *
 * The full category table used to fill the page; it is behind «كل الفئات»
 * now, for when it is actually wanted.
 *
 * Separators between numbers are words or line breaks, never «·»: the
 * Arabic-Indic zero is drawn as a dot, so «٣٠ · ١٣» reads as «٣٠١٣».
 */

const TOP = 8;

export function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="dsh-kpi">
      <span className="dsh-kpi__label">{label}</span>
      <span className="dsh-kpi__value">{value}</span>
      {sub && <span className="dsh-kpi__sub">{sub}</span>}
    </div>
  );
}

/** A labelled bar per row, longest first; the number sits beside the bar. */
export function Bars({
  rows,
  empty,
}: {
  rows: { key: string; label: string; value: number; note?: string; title?: string }[];
  empty: string;
}) {
  if (rows.length === 0) return <p className="dsh-empty">{empty}</p>;
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="dsh-bars">
      {rows.map((r) => (
        <li key={r.key} className="dsh-bar" title={r.title}>
          <span className="dsh-bar__label">
            <bdi>{r.label}</bdi>
            {r.note && <span className="dsh-bar__note">{r.note}</span>}
          </span>
          <span className="dsh-bar__track" aria-hidden="true">
            <span className="dsh-bar__fill" style={{ inlineSize: `${(r.value / top) * 100}%` }} />
          </span>
          <span className="dsh-bar__num">{ar(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

export function Card({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`dsh-card${wide ? ' dsh-card--wide' : ''}`}>
      <h3 className="dsh-card__title">{title}</h3>
      {children}
    </section>
  );
}

export function DashboardPanel() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState('');
  const [allOpen, setAllOpen] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await dashboard());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل الأرقام.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!data) return <Spinner label="جارٍ تحميل الأرقام…" />;

  const { matches, content, players } = data;
  const free = matches.free;
  const freeByGame = free
    ? LIVE_GAMES.filter((g) => (free.by_game[g.id] ?? 0) > 0)
        .map((g) => `${ar(free.by_game[g.id] ?? 0)} ${g.nameAr}`)
        .join('، و')
    : '';
  const finishedPct =
    matches.started > 0 ? Math.round((matches.finished / matches.started) * 100) : 0;

  const perGame = LIVE_GAMES.map((g) => {
    const s = data.games[g.id];
    return {
      key: g.id,
      label: g.nameAr,
      value: s?.started ?? 0,
      note: s ? `${ar(s.started_30)} في آخر 30 يوماً` : 'لم تُلعب بعد',
    };
  }).sort((a, b) => b.value - a.value);

  const played = data.categories.filter((c) => c.games > 0);
  const cold = data.categories.filter((c) => c.games === 0 && c.is_active);
  const topRows = played.slice(0, TOP).map((c) => ({
    key: c.id,
    label: c.name_ar,
    value: c.games,
    // One line per category; the section and size are in the hover text.
    title: `${c.name_ar} (${c.section_title ?? 'بدون قسم'}): ظهرت في ${c.games} لوحة، وفيها ${c.questions} سؤالاً`,
  }));

  const inactive = content.categories - content.categories_active;

  return (
    <div className="dsh">
      <div className="dsh-head">
        <p className="dsh-head__note">
          أرقام المباريات للحسابات المدفوعة فقط، بدون حسابات الإدارة والحسابات المجانية. من
          أول ما بدأ الموقع، وتحت كل رقم آخر الأيام.
          {free && (
            <>
              {' '}
              «الألعاب المجانية» محسوبة لحالها: هي اللعبة الأولى المجانية لكل حساب جديد
              {free.started > 0 && freeByGame ? ` (${freeByGame})` : ''}، ولعبها{' '}
              {ar(free.players)} حساب.
            </>
          )}
        </p>
        <Button variant="ghost" size="sm" onClick={() => void load()}>
          تحديث
        </Button>
      </div>

      <div className="dsh-kpis">
        <Kpi
          label="المباريات"
          value={ar(matches.started)}
          sub={`${ar(matches.started_7)} في آخر 7 أيام`}
        />
        <Kpi
          label="اللاعبون"
          value={ar(players.total)}
          sub={
            players.paying === undefined
              ? `${ar(players.played_30)} لعبوا في آخر 30 يوماً`
              : `${ar(players.paying)} دفعوا، و${ar(players.played_30)} منهم لعبوا في آخر 30 يوماً`
          }
        />
        <Kpi
          label="تكتمل للنهاية"
          value={`${ar(finishedPct)}%`}
          sub={
            matches.active > 0
              ? `${ar(matches.active)} مفتوحة الحين`
              : `${ar(matches.finished)} مباراة اكتملت`
          }
        />
        {free && (
          <Kpi
            label="الألعاب المجانية"
            value={ar(free.started)}
            sub={`${ar(free.started_7)} في آخر 7 أيام، و${ar(free.started_30)} في آخر 30 يوماً`}
          />
        )}
        <Kpi
          label="الأسئلة"
          value={ar(content.questions + content.questions_huroof)}
          sub={`${ar(content.questions)} سؤال و جواب، و${ar(content.questions_huroof)} حروف`}
        />
      </div>

      <div className="dsh-grid">
        <Card title="المباريات حسب اللعبة">
          <Bars rows={perGame} empty="ما فيه مباريات للحين." />
        </Card>

        <Card title="المحتوى">
          <dl className="dsh-facts">
            <div>
              <dt>الأقسام</dt>
              <dd>{ar(content.sections)}</dd>
            </div>
            <div>
              <dt>الفئات</dt>
              <dd>
                {ar(content.categories)}
                {inactive > 0 && <span className="dsh-facts__note">{ar(inactive)} معطّلة</span>}
              </dd>
            </div>
            <div>
              <dt>أسئلة عليها صورة</dt>
              <dd>
                {ar(content.questions_pictured)}
                <span className="dsh-facts__note">
                  من {ar(content.questions)}
                </span>
              </dd>
            </div>
            <div>
              <dt>لاعبون بدأوا مباراة</dt>
              <dd>
                {ar(players.played)}
                <span className="dsh-facts__note">من {ar(players.total)}</span>
              </dd>
            </div>
          </dl>
        </Card>

        <Card title={`الفئات الأكثر لعباً`}>
          <Bars rows={topRows} empty="ما لُعبت أي فئة للحين." />
        </Card>

        <Card title={`فئات ما لعبها أحد (${ar(cold.length)})`}>
          {cold.length === 0 ? (
            <p className="dsh-empty">كل الفئات لُعبت مرة على الأقل.</p>
          ) : (
            <>
              <ul className="dsh-cold">
                {cold.slice(0, TOP).map((c) => (
                  <li key={c.id}>
                    <bdi className="dsh-cold__name">{c.name_ar}</bdi>
                    <span className="dsh-cold__meta">
                      {c.section_title ?? 'بدون قسم'}، {ar(c.questions)} سؤالاً
                    </span>
                  </li>
                ))}
              </ul>
              {cold.length > TOP && (
                <p className="dsh-more">و{ar(cold.length - TOP)} غيرها — في «كل الفئات».</p>
              )}
            </>
          )}
        </Card>
      </div>

      <div className="dsh-all">
        <Button variant="secondary" size="sm" onClick={() => setAllOpen((v) => !v)}>
          {allOpen ? 'إخفاء كل الفئات' : `كل الفئات (${ar(data.categories.length)})`}
        </Button>
        {allOpen && <AllCategories rows={data.categories} />}
      </div>
    </div>
  );
}

/** Every category, for when the summary above is not enough. */
function AllCategories({ rows }: { rows: DashboardCategory[] }) {
  return (
    <div className="dsh-tablewrap">
      <p className="dsh-head__note">
        «المباريات» هي كم لوحة ظهرت فيها الفئة، لا كم سؤالاً أُجيب منها.
      </p>
      <table className="dsh-table">
        <thead>
          <tr>
            <th scope="col">الفئة</th>
            <th scope="col">القسم</th>
            <th scope="col">المباريات</th>
            <th scope="col">الأسئلة</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id} className={c.games === 0 ? 'is-cold' : undefined}>
              <th scope="row">
                <bdi>{c.name_ar}</bdi>
                {!c.is_active && <span className="dsh-off">معطّلة</span>}
              </th>
              <td className="dsh-table__sec">{c.section_title ?? '—'}</td>
              <td className="dsh-table__num">{ar(c.games)}</td>
              <td className="dsh-table__num">{ar(c.questions)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
