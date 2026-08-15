import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Pill, TextField, Toggle } from '@platform/components';
import { ErrorState, Spinner } from '@platform/components/Feedback';
import { Footer, TopBar } from '@platform/components/Shell';
import { AccountNav } from '@platform/components/AccountNav';
import { ar } from '@platform/lib/arabic';
import {
  ApiError,
  ERROR_MESSAGES_AR,
  createGame,
  listCategories,
  type CategoryOption,
} from '../data/api';
import { useGame } from '../state/GameContext';
import { CATEGORIES_PER_GAME, DEFAULT_TEAM_NAMES, type TeamIndex } from '../types';
import '../components/game.css';

export function SetupPage() {
  const { state, dispatch } = useGame();
  const navigate = useNavigate();

  const [categories, setCategories] = useState<CategoryOption[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [startError, setStartError] = useState('');
  const [starting, setStarting] = useState(false);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoadError('');
    setCategories(null);
    try {
      setCategories(await listCategories());
    } catch (err) {
      setLoadError(
        err instanceof ApiError ? ERROR_MESSAGES_AR[err.code] : ERROR_MESSAGES_AR.unknown,
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = state.selectedCategoryIds;
  const atLimit = selected.length >= CATEGORIES_PER_GAME;
  const ready = selected.length === CATEGORIES_PER_GAME;

  const groups = useMemo(() => {
    if (!categories) return [];
    const q = search.trim();
    const playable = categories.filter((c) => c.isPlayable && (!q || c.name.includes(q)));
    const bySection = new Map<string, { title: string; cards: CategoryOption[] }>();
    for (const c of playable) {
      const key = c.sectionId ?? 'other';
      if (!bySection.has(key)) {
        bySection.set(key, { title: c.sectionTitle ?? 'أخرى', cards: [] });
      }
      bySection.get(key)!.cards.push(c);
    }
    return [...bySection.entries()].map(([id, v]) => ({ id, ...v }));
  }, [categories, search]);

  function pickRandom() {
    if (!categories) return;
    const pool = categories.filter((c) => c.isPlayable).map((c) => c.id);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j] as string, pool[i] as string];
    }
    dispatch({ type: 'setCategories', ids: pool.slice(0, CATEGORIES_PER_GAME) });
  }

  async function start() {
    if (!ready || starting) return;
    setStarting(true);
    setStartError('');
    try {
      // One call: the server picks the questions from this player's
      // history and records the board, so the two can never disagree.
      const { cells, gameId } = await createGame(
        selected,
        state.teams[0].name,
        state.teams[1].name,
        state.settings,
      );
      dispatch({ type: 'startGame', cells, gameId });
      navigate('/seen-jeem/play');
    } catch (err) {
      setStartError(
        err instanceof ApiError ? ERROR_MESSAGES_AR[err.code] : ERROR_MESSAGES_AR.unknown,
      );
      setStarting(false);
    }
  }

  return (
    <div className="sj-screen sj-screen--alt">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="sj-setup">
        <Card>
          <div className="sj-setup__head">
            <div>
              <h1 className="sj-setup__title">اختر الفئات</h1>
              <p className="sj-setup__sub">ستّ فئات، ستّة أسئلة لكل فئة</p>
            </div>
            <Pill>{`${ar(selected.length)} / ${ar(CATEGORIES_PER_GAME)} مختارة`}</Pill>
          </div>

          {loadError && <ErrorState message={loadError} onRetry={() => void load()} />}
          {!loadError && !categories && <Spinner label="جارٍ تحميل الفئات…" />}

          {categories && (
            <>
              <div className="sj-setup__search">
                <TextField
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ابحث عن فئة"
                  aria-label="ابحث عن فئة"
                />
                <Button variant="secondary" onClick={pickRandom}>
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
            </>
          )}
        </Card>

        <Card>
          <h2 className="sj-setup__title">الفرق</h2>
          <p className="sj-setup__sub">سمّوا الفريقين قبل البدء</p>

          <div className="sj-teams">
            {state.teams.map((team, i) => {
              const index = i as TeamIndex;
              const ordinal = DEFAULT_TEAM_NAMES[index] ?? `الفريق ${index + 1}`;
              return (
                <div className="sj-team" key={index}>
                  {/* No label and no pre-filled value: the name shows as
                      placeholder text inside the box and clears the moment
                      they type. Left blank, it falls back to this default
                      when the game starts. */}
                  <TextField
                    value={team.name}
                    maxLength={20}
                    placeholder={ordinal}
                    aria-label={ordinal}
                    onChange={(e) =>
                      dispatch({ type: 'setTeamName', team: index, name: e.target.value })
                    }
                  />
                </div>
              );
            })}
          </div>

          <hr className="sj-rule" />

          <h2 className="sj-subtitle">الإعدادات</h2>
          <div className="sj-settings">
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

        {startError && (
          <p className="auth__error" role="alert">
            {startError}
          </p>
        )}

        <div className="sj-setup__actions">
          <Button size="lg" disabled={!ready || starting} onClick={() => void start()}>
            {starting ? 'جارٍ التحضير…' : 'ابدأ اللعب'}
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
