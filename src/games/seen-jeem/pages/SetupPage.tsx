import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Pill, SegmentedControl, TextField, Toggle } from '@platform/components';
import { Footer, TopBar } from '@platform/components/Shell';
import { ar } from '@platform/lib/arabic';
import { CATEGORIES, SECTIONS } from '../data/categories';
import { isCategoryPlayable, pickRandomCategories } from '../lib/board';
import { useGame } from '../state/GameContext';
import { TEAM_COLORS, TEAM_EMOJIS } from '../state/gameReducer';
import { CATEGORIES_PER_GAME, type TeamIndex, type TimerSeconds } from '../types';
import '../components/game.css';

const TIME_OPTIONS: ReadonlyArray<{ value: TimerSeconds; label: string }> = [
  { value: 30, label: ar(30) },
  { value: 60, label: ar(60) },
  { value: 90, label: ar(90) },
  { value: 0, label: 'بدون' },
];

const PLAYABLE = CATEGORIES.filter(isCategoryPlayable);

export function SetupPage() {
  const { state, dispatch } = useGame();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');

  const selected = state.selectedCategoryIds;
  const atLimit = selected.length >= CATEGORIES_PER_GAME;
  const ready = selected.length === CATEGORIES_PER_GAME;

  const groups = useMemo(() => {
    const q = search.trim();
    return SECTIONS.map((section) => ({
      ...section,
      cards: PLAYABLE.filter(
        (c) => c.sectionId === section.id && (!q || c.name.includes(q)),
      ),
    })).filter((g) => g.cards.length > 0);
  }, [search]);

  function start() {
    if (!ready) return;
    dispatch({ type: 'startGame' });
    navigate('/seen-jeem/play');
  }

  return (
    <div className="sj-screen sj-screen--alt">
      <TopBar />

      <main className="sj-setup">
        {/* ── Categories ── */}
        <Card>
          <div className="sj-setup__head">
            <div>
              <h1 className="sj-setup__title">اختر الفئات</h1>
              <p className="sj-setup__sub">ستّ فئات، ستّة أسئلة لكل فئة</p>
            </div>
            <Pill>{`${ar(selected.length)} / ${ar(CATEGORIES_PER_GAME)} مختارة`}</Pill>
          </div>

          <div className="sj-setup__search">
            <TextField
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث عن فئة"
              aria-label="ابحث عن فئة"
            />
            <Button
              variant="secondary"
              onClick={() =>
                dispatch({
                  type: 'setCategories',
                  ids: pickRandomCategories(
                    PLAYABLE.map((c) => c.id),
                    CATEGORIES_PER_GAME,
                  ),
                })
              }
            >
              اختيار عشوائي
            </Button>
          </div>

          {groups.map((group) => (
            <section className="sj-catsection" key={group.id}>
              <div className="sj-catsection__head">
                <h2 className="sj-catsection__title">{group.title}</h2>
                <span className="sj-catsection__line" />
              </div>
              <div className="sj-catgrid">
                {group.cards.map((cat) => {
                  const on = selected.includes(cat.id);
                  const dim = !on && atLimit;
                  return (
                    <button
                      type="button"
                      key={cat.id}
                      className={`sj-catcard${dim ? ' sj-catcard--dim' : ''}`}
                      aria-pressed={on}
                      onClick={() => dispatch({ type: 'toggleCategory', id: cat.id })}
                    >
                      {on && (
                        <span className="sj-catcard__check" aria-hidden="true">
                          ✓
                        </span>
                      )}
                      <span className="sj-catcard__mono" aria-hidden="true">
                        {cat.letter}
                      </span>
                      <span className="sj-catcard__name">{cat.name}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </Card>

        {/* ── Teams + settings ── */}
        <Card>
          <h2 className="sj-setup__title">الفرق</h2>
          <p className="sj-setup__sub">سمّوا الفريقين واختاروا رمزاً ولوناً لكل فريق</p>

          <div className="sj-teams">
            {state.teams.map((team, i) => {
              const index = i as TeamIndex;
              const ordinal = index === 0 ? 'الفريق الأول' : 'الفريق الثاني';
              return (
                <div className="sj-team" key={index}>
                  <TextField
                    label={ordinal}
                    value={team.name}
                    maxLength={20}
                    placeholder={ordinal}
                    onChange={(e) =>
                      dispatch({ type: 'setTeamName', team: index, name: e.target.value })
                    }
                  />

                  <p className="plabel" style={{ marginTop: 18 }}>
                    الرمز
                  </p>
                  <div className="sj-swatches" role="group" aria-label={`رمز ${ordinal}`}>
                    {TEAM_EMOJIS.map((emoji) => (
                      <button
                        type="button"
                        key={emoji}
                        className="sj-emoji"
                        aria-pressed={team.emoji === emoji}
                        aria-label={emoji}
                        onClick={() => dispatch({ type: 'setTeamEmoji', team: index, emoji })}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>

                  <p className="plabel" style={{ marginTop: 18 }}>
                    اللون
                  </p>
                  <div className="sj-colors" role="group" aria-label={`لون ${ordinal}`}>
                    {TEAM_COLORS.map((color) => (
                      <button
                        type="button"
                        key={color}
                        className="sj-color"
                        style={{ background: color, color }}
                        aria-pressed={team.color === color}
                        aria-label={color}
                        onClick={() => dispatch({ type: 'setTeamColor', team: index, color })}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <hr className="sj-rule" />

          <h2 className="sj-subtitle">الإعدادات</h2>
          <div className="sj-settings">
            <div className="sj-setting">
              <div>
                <div className="sj-setting__name">وقت السؤال</div>
                <div className="sj-setting__note">بالثواني</div>
              </div>
              <SegmentedControl
                ariaLabel="وقت السؤال"
                value={state.settings.timerSeconds}
                options={TIME_OPTIONS}
                onChange={(seconds) => dispatch({ type: 'setTimer', seconds })}
              />
            </div>

            <div className="sj-setting">
              <div>
                <div className="sj-setting__name">السرقة</div>
                <div className="sj-setting__note">يجيب الفريق الآخر إذا أخطأ صاحب الدور</div>
              </div>
              <Toggle
                ariaLabel="السرقة"
                on={state.settings.stealEnabled}
                onLabel="مفعّلة"
                offLabel="معطّلة"
                onChange={(value) => dispatch({ type: 'setSetting', key: 'stealEnabled', value })}
              />
            </div>

            <div className="sj-setting">
              <div>
                <div className="sj-setting__name">وسائل المساعدة</div>
                <div className="sj-setting__note">دبل · جاوب جوابين · وقت إضافي</div>
              </div>
              <Toggle
                ariaLabel="وسائل المساعدة"
                on={state.settings.lifelinesEnabled}
                onLabel="مفعّلة"
                offLabel="معطّلة"
                onChange={(value) =>
                  dispatch({ type: 'setSetting', key: 'lifelinesEnabled', value })
                }
              />
            </div>
          </div>
        </Card>

        <div className="sj-setup__actions">
          <Button size="lg" disabled={!ready} onClick={start}>
            ابدأ اللعب
          </Button>
          {!ready && <span className="sj-setup__hint">اختر ٦ فئات للبدء</span>}
          <span className="sj-setup__spacer" />
          <Button variant="ghost" size="lg" onClick={() => navigate('/')}>
            رجوع
          </Button>
        </div>
      </main>

      <Footer />
    </div>
  );
}
