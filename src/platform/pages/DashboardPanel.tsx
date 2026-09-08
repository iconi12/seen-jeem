import { useCallback, useEffect, useState } from 'react';
import { Stat, StatRow } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { ar } from '../lib/arabic';
import { dashboard, type Dashboard } from '../lib/admin';
import { LIVE_GAMES } from '../games/registry';
import './DashboardPanel.css';

/**
 * The numbers, and deliberately not a chart.
 *
 * A handful of headline figures is a KPI row — turning "٣ أقسام" into a
 * one-bar bar chart spends a whole plot on a number you could just read.
 * The categories are fifteen-plus nominal classes that all carry meaning,
 * which is a table, not a pie.
 *
 * The one mark on the page is the bar inside each category row, and it is
 * one hue for every row on purpose: the categories have no natural order,
 * so shading them darker-where-bigger would double-encode length as colour
 * and burn a channel on something the bar already says.
 */

/** "٤٠٠" alone cannot say whether it is growing or stopped. */
export function recent(n: number, days: number) {
  return `${ar(n)} في آخر ${ar(days)} ${days === 7 ? 'أيام' : 'يوماً'}`;
}

/**
 * Two facts under one number, on their own lines.
 *
 * Not joined by «·». The Arabic-Indic zero ٠ is drawn as a centred dot, so
 * "…٣٠ يوماً · ١٣ في…" renders as "٣٠ يوماً ١٣٠ في…" — a number nobody typed.
 * This already shipped once on the games picker; the separator is a line
 * break here so it cannot happen again.
 */
function Lines({ children }: { children: (string | false | undefined)[] }) {
  const shown = children.filter((c): c is string => Boolean(c));
  return (
    <>
      {shown.map((line, i) => (
        <span className="dash__line" key={i}>
          {line}
        </span>
      ))}
    </>
  );
}

export function DashboardPanel() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState('');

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
  // The gap between started and finished is the interesting figure, so it is
  // computed and shown rather than left for the reader to subtract.
  const unfinished = matches.started - matches.finished;
  const topGames = Math.max(1, ...data.categories.map((c) => c.games));

  return (
    <div className="dash">
      <h3 className="dash__h">المباريات</h3>
      <StatRow>
        <Stat
          label="إجمالي المباريات"
          value={ar(matches.started)}
          hint={
            <Lines>{[recent(matches.started_30, 30), recent(matches.started_7, 7)]}</Lines>
          }
        />
        <Stat label="اكتملت" value={ar(matches.finished)} />
        <Stat
          label="لم تُكمَل"
          value={ar(unfinished)}
          hint={
            matches.active > 0 ? `منها ${ar(matches.active)} ما زالت مفتوحة` : undefined
          }
        />
        {LIVE_GAMES.map((g) => {
          const s = data.games[g.id];
          return (
            <Stat
              key={g.id}
              label={g.nameAr}
              value={ar(s?.started ?? 0)}
              hint={s ? recent(s.started_30, 30) : 'لم تُلعب بعد'}
            />
          );
        })}
      </StatRow>

      <h3 className="dash__h">المحتوى واللاعبون</h3>
      <StatRow>
        <Stat label="الأقسام" value={ar(content.sections)} />
        <Stat
          label="الفئات"
          value={ar(content.categories)}
          hint={
            content.categories_active < content.categories
              ? `${ar(content.categories - content.categories_active)} معطّلة`
              : undefined
          }
        />
        <Stat
          label="أسئلة السؤال وجوابه"
          value={ar(content.questions)}
          hint={`${ar(content.questions_pictured)} عليها صورة`}
        />
        <Stat label="أسئلة حروف" value={ar(content.questions_huroof)} />
        <Stat
          label="اللاعبون"
          value={ar(players.total)}
          hint={
            <Lines>
              {[
                `${ar(players.played)} بدأوا مباراة`,
                `${ar(players.played_30)} منهم خلال ٣٠ يوماً`,
              ]}
            </Lines>
          }
        />
      </StatRow>

      <h3 className="dash__h">الفئات، الأكثر لعباً أولاً</h3>
      <p className="dash__note">
        العدد هو كم لوحة ظهرت فيها الفئة، لا كم سؤالاً أُجيب منها. الفئة بصفر
        مباريات إمّا جديدة أو ما أحد اختارها.
      </p>
      <div className="dash__tablewrap">
        <table className="dash__table">
          <thead>
            <tr>
              <th scope="col">الفئة</th>
              <th scope="col">القسم</th>
              <th scope="col">المباريات</th>
              <th scope="col">الأسئلة</th>
            </tr>
          </thead>
          <tbody>
            {data.categories.map((c) => (
              <tr key={c.id} className={c.games === 0 ? 'is-cold' : undefined}>
                <th scope="row">
                  {c.name_ar}
                  {!c.is_active && <span className="dash__off">معطّلة</span>}
                </th>
                <td className="dash__sec">{c.section_title ?? '—'}</td>
                <td>
                  <div className="dash__bar">
                    {/* The number sits beside the bar rather than inside it:
                        a short bar cannot hold its own label without the text
                        being clipped, and clipped digits are worse than none. */}
                    <span className="dash__num">{ar(c.games)}</span>
                    <span className="dash__track" aria-hidden="true">
                      <span
                        className="dash__fill"
                        style={{ inlineSize: `${(c.games / topGames) * 100}%` }}
                      />
                    </span>
                  </div>
                </td>
                <td className="dash__num">{ar(c.questions)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
