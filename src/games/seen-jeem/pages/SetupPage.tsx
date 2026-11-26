import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CategoryImage } from '../components/QuestionImage';
import { useNavigate } from 'react-router-dom';
import { Button, Card, SegmentedControl, TextField, Toggle } from '@platform/components';
import { ErrorState, Spinner } from '@platform/components/Feedback';
import { Footer, TopBar } from '@platform/components/Shell';
import { GameAbout } from '@platform/components/GameAbout';
import { ScrollJump } from '@platform/components/ScrollJump';
import { AccountNav } from '@platform/components/AccountNav';
import { ar } from '@platform/lib/arabic';
import { useAuth } from '@platform/auth/AuthProvider';
import { signInFirst, stashDraft, takeDraft } from '@platform/auth/signInFirst';
import { getPickerData, peekPickerData } from '../data/categoryCache';
import {
  ApiError,
  ERROR_MESSAGES_AR,
  createGame,
  type CategoryBrief,
  type CategoryOption,
} from '../data/api';
import { TryCategory } from '../components/TryCategory';
import { useGame } from '../state/GameContext';
import {
  CATEGORIES_PER_GAME,
  DEFAULT_TEAM_NAMES,
  STEAL_SECONDS,
  TIMER_CHOICES,
  TIMER_UNLIMITED,
  type TeamIndex,
} from '../types';
import { fillRandom } from '../lib/randomFill';
import '../components/game.css';
import { ROUTE } from '../route';

/**
 * The empty picture box on a category card.
 *
 * Deliberately reads as a picture that did not load, rather than as a
 * neutral tile: the category needs a picture, and the card is the only
 * place the host will notice that it has none.
 */
function NoPicture() {
  return (
    <span className="sj-catcard__blank" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
        <circle cx="8.5" cy="10" r="1.6" />
        <path d="M4 17l4.5-4.5 3.5 3.5 3-2.5L20 17" strokeLinecap="round" />
        <path d="M4 20L20 4" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function SetupPage() {
  const { state, dispatch } = useGame();
  const navigate = useNavigate();
  const { refreshEntitlement, session, loading: authLoading, freeGames } = useAuth();
  const who = session?.user.id ?? 'anon';
  /**
   * The free first game: this account has nothing to play with and has not
   * used it. The picker then offers only the categories that carry sample
   * questions, and the board is dealt from those samples.
   */
  const free = freeGames.qa;
  /** The start button's row — where the ↓ arrow takes you. */
  const actionsRef = useRef<HTMLDivElement>(null);

  // Back from signing in: put the categories and teams they had chosen back.
  useEffect(() => {
    const draft = takeDraft<typeof state>('qa');
    if (draft && draft.phase === 'setup') dispatch({ type: 'hydrate', state: draft });
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Usually already fetched in the background (SiteWarmup), so the picker
  // draws straight away instead of showing a spinner.
  const [categories, setCategories] = useState<CategoryOption[] | null>(
    () => peekPickerData(who, free)?.categories ?? null,
  );
  const [loadError, setLoadError] = useState('');
  const [startError, setStartError] = useState('');
  const [starting, setStarting] = useState(false);
  const [search, setSearch] = useState('');
  // The «i» on each card: its brief, and whether «تجربة الفئة» has a question.
  const [briefs, setBriefs] = useState<Map<string, CategoryBrief>>(
    () => peekPickerData(who, free)?.briefs ?? new Map(),
  );
  const [infoOpen, setInfoOpen] = useState<string | null>(null);
  const [trying, setTrying] = useState<{ id: string; name: string } | null>(null);
  const closeTry = useCallback(() => setTrying(null), []);

  useEffect(() => {
    if (!infoOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInfoOpen(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [infoOpen]);

  const load = useCallback(async () => {
    setLoadError('');
    // With a copy in hand it stays on screen while a fresh one is fetched
    // (the «unseen» counts move after every game); without one, the spinner.
    const have = peekPickerData(who, free);
    if (have) {
      setCategories(have.categories);
      setBriefs(have.briefs);
    } else {
      setCategories(null);
    }
    try {
      const data = await getPickerData(who, !!have, free);
      setBriefs(data.briefs);
      setCategories(data.categories);
    } catch (err) {
      if (have) return; // keep showing the copy we have
      setLoadError(
        err instanceof ApiError ? ERROR_MESSAGES_AR[err.code] : ERROR_MESSAGES_AR.unknown,
      );
    }
  }, [who, free]);

  useEffect(() => {
    // Wait to know who is asking: the counts are per account.
    if (authLoading) return;
    void load();
  }, [load, authLoading]);

  const selected = state.selectedCategoryIds;

  // A choice remembered from last time can name a category that has since
  // been hidden or run short. It used to sit in the rail as an empty slot
  // with no ✕, count toward the six, and make «ابدأ» fail on the server.
  useEffect(() => {
    if (!categories) return;
    const playable = new Set(categories.filter((c) => c.isPlayable).map((c) => c.id));
    const kept = selected.filter((id) => playable.has(id));
    if (kept.length !== selected.length) dispatch({ type: 'setCategories', ids: kept });
  }, [categories, selected, dispatch]);

  const atLimit = selected.length >= CATEGORIES_PER_GAME;
  const ready = selected.length === CATEGORIES_PER_GAME;

  /**
   * The six slots beside the picker, in the order they were chosen.
   *
   * Padded to six rather than sized to the selection, so the rail does not
   * grow and shrink under the cursor while you are picking — and so the
   * remaining slots say how many are still owed.
   */
  const slots = useMemo(() => {
    const byId = new Map((categories ?? []).map((c) => [c.id, c]));
    return Array.from({ length: CATEGORIES_PER_GAME }, (_, i) => {
      const id = selected[i];
      return id ? (byId.get(id) ?? null) : null;
    });
  }, [categories, selected]);

  const groups = useMemo(() => {
    if (!categories) return [];
    const q = search.trim();
    const playable = categories.filter((c) => c.isPlayable && (!q || c.name.includes(q)));
    const bySection = new Map<
      string,
      { title: string; hidden: boolean; cards: CategoryOption[] }
    >();
    for (const c of playable) {
      const key = c.sectionId ?? 'other';
      if (!bySection.has(key)) {
        bySection.set(key, {
          title: c.sectionTitle ?? 'أخرى',
          hidden: c.sectionHidden,
          cards: [],
        });
      }
      bySection.get(key)!.cards.push(c);
    }
    return [...bySection.entries()].map(([id, v]) => ({ id, ...v }));
  }, [categories, search]);

  // Fills the empty places only — what the players chose stays (lib/randomFill).
  function pickRandom() {
    if (!categories) return;
    const playable = categories.filter((c) => c.isPlayable).map((c) => c.id);
    dispatch({
      type: 'setCategories',
      ids: fillRandom(selected, playable, CATEGORIES_PER_GAME),
    });
  }

  async function start() {
    if (!ready || starting) return;
    if (!session) {
      stashDraft('qa', state);
      signInFirst(navigate, `${ROUTE}/setup`);
      return;
    }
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
        free,
      );
      dispatch({ type: 'startGame', cells, gameId });
      // A game has just been spent. The counter beside the name is the
      // one place a player watches their balance, and leaving it on the
      // old number means it only ever corrects itself on a reload.
      void refreshEntitlement();
      navigate(`${ROUTE}/play`);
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
        {/* Six slots, filled in the order they were picked. It exists because
            the picker scrolls: by the time you are choosing the sixth, the
            first three are off the top of the screen and the only way to
            check what you already have is to scroll back up. */}
        <aside className="sj-chosen" aria-label="الفئات المختارة">
          <div className="sj-chosen__head">
            <h2 className="sj-chosen__title">المختارة</h2>
            {/* Left to right, like a fraction: in the page's right-to-left
                flow «0 / 6» was drawn as «6 / 0». */}
            <bdi className="sj-chosen__count" dir="ltr">
              {ar(selected.length)} / {ar(CATEGORIES_PER_GAME)}
            </bdi>
          </div>
          <ul className="sj-chosen__list">
            {slots.map((cat, i) =>
              cat ? (
                <li key={cat.id} className="sj-chosen__slot">
                  <button
                    type="button"
                    className="sj-chosen__btn"
                    title={`أزل ${cat.name}`}
                    onClick={() => dispatch({ type: 'toggleCategory', id: cat.id })}
                  >
                    <span className="sj-chosen__pic">
                      <CategoryImage
                        src={cat.imageUrl}
                        className="sj-chosen__img"
                        fallback={<NoPicture />}
                      />
                    </span>
                    <span className="sj-chosen__name">{cat.name}</span>
                    <span className="sj-chosen__x" aria-hidden="true">
                      ×
                    </span>
                  </button>
                </li>
              ) : (
                <li key={`slot-${i}`} className="sj-chosen__slot sj-chosen__slot--empty">
                  <span className="sj-chosen__pic" />
                  <span className="sj-chosen__name">فئة {ar(i + 1)}</span>
                </li>
              ),
            )}
          </ul>
        </aside>

        <Card>
          <div className="sj-setup__head">
            <div>
              <h1 className="sj-setup__title">اختر الفئات</h1>
              {/* The count used to live in a pill here; the rail says it now,
                  beside the pictures it refers to. */}
              <p className="sj-setup__sub">ستّ فئات، ستّة أسئلة لكل فئة</p>
            </div>
          </div>

          {free && (
            <p className="sj-freegame" role="note">
              <strong>لعبتك الأولى مجانية.</strong> هذي فئات وأسئلة تجريبية تجرّب فيها
              اللعبة. باقي الفئات وكل الأسئلة تنفتح مع أي باقة.
            </p>
          )}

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
                    {/* Only an admin is ever sent a hidden section, and must
                        be able to tell it from what the players see. */}
                    {group.hidden && (
                      <span className="sj-catsection__hidden">غير منشور — تشوفه انت بس</span>
                    )}
                    <span className="sj-catsection__line" />
                  </div>
                  <div className="sj-catgrid">
                    {group.cards.map((cat) => {
                      const on = selected.includes(cat.id);
                      const dim = !on && atLimit;
                      const brief = briefs.get(cat.id);
                      const hasInfo = !!brief && (!!brief.description || brief.hasPreview);
                      const open = infoOpen === cat.id;
                      return (
                        // The «i» sits beside the card, not inside it: the
                        // card is itself a button, and a button cannot hold
                        // another one.
                        <div className="sj-catcell" key={cat.id}>
                          {hasInfo && (
                            <button
                              type="button"
                              className={`sj-catinfo${open ? ' is-open' : ''}`}
                              aria-label={`عن فئة ${cat.name}`}
                              aria-expanded={open}
                              onClick={() => setInfoOpen(open ? null : cat.id)}
                            >
                              i
                            </button>
                          )}
                          {open && brief && (
                            <div className="sj-catabout" role="dialog" aria-label={`عن فئة ${cat.name}`}>
                              {brief.description && (
                                <p className="sj-catabout__text">{brief.description}</p>
                              )}
                              {brief.hasPreview && (
                                <button
                                  type="button"
                                  className="sj-catabout__try"
                                  onClick={() => {
                                    setInfoOpen(null);
                                    setTrying({ id: cat.id, name: cat.name });
                                  }}
                                >
                                  تجربة الفئة
                                </button>
                              )}
                            </div>
                          )}
                          <button
                            type="button"
                            className={`sj-catcard${dim ? ' sj-catcard--dim' : ''}`}
                            aria-pressed={on}
                            onClick={() => {
                              setInfoOpen(null);
                              dispatch({ type: 'toggleCategory', id: cat.id });
                            }}
                          >
                            {on && (
                              <span className="sj-catcard__check" aria-hidden="true">
                                ✓
                              </span>
                            )}
                            {/* The card IS the picture. The box is always the
                                same size, so a category with no picture — or
                                one whose link died — leaves a visible gap to
                                fill rather than silently shrinking the card
                                and shifting every other one in the row. */}
                            <span className="sj-catcard__pic">
                              <CategoryImage
                                src={cat.imageUrl}
                                className="sj-catcard__img"
                                fallback={<NoPicture />}
                              />
                            </span>
                            <span className="sj-catcard__name">{cat.name}</span>
                          </button>
                        </div>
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
              // A finished game writes the default name into the team, so
              // coming back here showed «الفريق الأول» as real text that had
              // to be deleted first. The default is the placeholder's job.
              const typed = team.name === ordinal ? '' : team.name;
              return (
                <div className="sj-team" key={index}>
                  {/* No label and no pre-filled value: the name shows as
                      placeholder text inside the box and clears the moment
                      they type. Left blank, it falls back to this default
                      when the game starts. */}
                  <TextField
                    value={typed}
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
                <div className="sj-setting__name">وقت السؤال</div>
                {/* The consequence, not just the number: the second half of
                    this rule is the part a host has to explain out loud
                    before the first question, so the screen says it. */}
                <div className="sj-setting__note">
                  {state.settings.timerSeconds === TIMER_UNLIMITED
                    ? 'الساعة تعدّ للأعلى بدون حد'
                    : `إذا خلص الوقت راح السؤال للفريق الثاني ${ar(STEAL_SECONDS)} ثانية`}
                </div>
              </div>
              <SegmentedControl
                ariaLabel="وقت السؤال"
                value={state.settings.timerSeconds}
                options={TIMER_CHOICES}
                onChange={(seconds) => dispatch({ type: 'setTimer', seconds })}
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

        {startError && (
          <p className="auth__error" role="alert">
            {startError}
          </p>
        )}

        <div className="sj-setup__actions" ref={actionsRef}>
          <Button size="lg" disabled={!ready || starting} onClick={() => void start()}>
            {starting
              ? 'جارٍ التحضير…'
              : !session
                ? 'سجّل دخولك وابدأ'
                : free
                  ? 'ابدأ لعبتك المجانية'
                  : 'ابدأ اللعب'}
          </Button>
          {!ready && <span className="sj-setup__hint">اختر 6 فئات للبدء</span>}
          <span className="sj-setup__spacer" />
          <Button variant="ghost" size="lg" onClick={() => navigate('/')}>
            رجوع
          </Button>
        </div>
      </main>

      <GameAbout
        need={[
          'شاشة وحدة يشوفها الكل، تلفزيون أو لابتوب. ما تحتاجون جوالات ولا تطبيق.',
          'فريقين، وواحد منكم يدير اللعبة من الشاشة: يكشف الجواب ويعطي النقاط للفريق اللي جاوب صح.',
          'حساب في فطنة لما تبدأون.',
        ]}
        steps={[
          'اختاروا ست فئات من القائمة، وسمّوا الفريقين.',
          'تطلع لوحة فيها 36 سؤالاً، لكل فئة ستة أسئلة بنقاط 100 و300 و500.',
          'الفريقين يتناوبون: كل فريق يختار سؤال من اللوحة ويجاوب عليه.',
          'إذا خلص وقت السؤال، ينتقل للفريق الثاني ياخذ فرصته.',
          'لكل فريق ثلاث وسائل مساعدة، كل وحدة مرة وحدة: «دبل» يضاعف نقاط السؤال، و«جاوب جوابين» يعطيكم محاولتين، و«وقت إضافي» يزيد الوقت.',
          'لما تخلص الأسئلة كلها، الفريق اللي نقاطه أعلى يفوز.',
        ]}
      />

      <Footer />

      {/* ↑ to the top, ↓ to the start button: the category list is long. */}
      <ScrollJump target={actionsRef} />

      {trying && (
        <TryCategory categoryId={trying.id} categoryName={trying.name} onClose={closeTry} />
      )}
    </div>
  );
}
