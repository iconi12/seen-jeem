import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { Button, Card, Stat, StatRow, TextField, Toggle } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { AccountNav } from '../components/AccountNav';
import { Footer, TopBar } from '../components/Shell';
import { useAuth } from '../auth/AuthProvider';
import { ar } from '../lib/arabic';
import {
  createCategory,
  createSection,
  deleteCategory,
  deleteSection,
  renameSection,
  CATEGORY_NAME_MAX,
  importQuestions,
  listContent,
  moveCategory,
  newContactCount,
  openReportCount,
  setSectionPublished,
  type AdminCategory,
  type AdminSection,
  type ImportSummary,
} from '../lib/admin';
import { LIVE_GAMES } from '../games/registry';
import { parseQuestionCsv, type ParseResult } from '@games/seen-jeem/lib/questionCsv';
import { AdminHuroofPanel } from '@games/huroof/components/AdminHuroofPanel';
import { AdminMafiaPanel } from '@games/mafia/components/AdminMafiaPanel';
import { DashboardPanel } from './DashboardPanel';
import { ActiveUsersPanel } from './ActiveUsersPanel';
import { BasketsPanel } from './BasketsPanel';
import { PackagesPanel } from './PackagesPanel';
import { ReportsPanel } from './ReportsPanel';
import { QuestionReportsPanel } from './QuestionReportsPanel';
import { ContactMessagesPanel } from './ContactMessagesPanel';
import {
  checkMedia,
  uploadQuestionMedia,
  type MediaCheck,
  type UploadProgress,
} from '../lib/questionMedia';
import {
  DbErrors,
  isMediaBlocked,
  MediaBlockedHint,
  MediaPicker,
  MediaReport,
  ParsePreview,
} from './ImportReports';
import { GamesConfigPanel } from './GamesConfigPanel';
import { CouponsPanel } from './CouponsPanel';
import { CategoryQuestions } from '@games/seen-jeem/components/CategoryQuestions';
import {
  CategoryBriefsPanel,
  CategoryImagesPanel,
  DeleteConfirm,
  MoveCategoryDialog,
  UpdateQuestionsPanel,
} from './ContentActions';
import { BulkCategoriesPanel } from './BulkCategoriesPanel';
import './AdminPage.css';
import { mediaUrl } from '../lib/images';

type Panel = 'none' | 'class' | 'category' | 'bulk' | 'images' | 'briefs';

/**
 * The tabs: «الألعاب» first, then the things that are not a game.
 *
 * «الألعاب» holds every game, picked from a small row of chips under it —
 * straight from the registry, so a new game shows up there by itself. Each
 * game keeps its own panel, because their content has different shapes:
 * سؤال و جواب nests questions under categories under sections, حروف has a
 * single bank indexed by a derived letter, and مافيا has no bank at all.
 *
 * The tab (and the game) live in the URL, which means a reload keeps you
 * where you were and a link can point at any one of them.
 */
const GAMES_TAB = { id: 'games', nameAr: 'الألعاب' } as const;

/** The games that have something to manage in this panel. */
const GAME_PANELS: Record<string, true> = { 'seen-jeem': true, huroof: true, mafia: true };

const EXTRA_TABS = [
  { id: 'dashboard', nameAr: 'لوحة المعلومات' },
  { id: 'qreports', nameAr: 'البلاغات' },
  { id: 'messages', nameAr: 'الرسائل' },
  { id: 'packages', nameAr: 'الباقات' },
  { id: 'gamespage', nameAr: 'صفحة الألعاب' },
  { id: 'coupons', nameAr: 'الأكواد' },
] as const;

/**
 * «لوحة المعلومات» holds the screens of numbers, picked from chips
 * under it the way «الألعاب» picks a game: the dashboard itself, the sales
 * reports (which used to be a tab of their own), and who is on the site.
 */
const DASH_VIEWS = [
  { id: 'numbers', nameAr: 'الأرقام' },
  { id: 'reports', nameAr: 'التقارير' },
  { id: 'active', nameAr: 'المستخدمون النشطون' },
  { id: 'baskets', nameAr: 'السلال' },
] as const;
const DASH_VIEW_IDS = new Set<string>(DASH_VIEWS.map((v) => v.id));

const TAB_IDS = new Set<string>([GAMES_TAB.id, ...EXTRA_TABS.map((t) => t.id)]);
const GAME_IDS = new Set<string>(LIVE_GAMES.map((g) => g.id));
const DEFAULT_GAME = LIVE_GAMES[0]?.id ?? 'seen-jeem';

/**
 * The admin screen.
 */
export function AdminPage() {
  const { profile, loading } = useAuth();
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState('');
  // Questions with open player reports, shown on the «البلاغات» tab.
  const [reportCount, setReportCount] = useState(0);
  // New messages from the contact page, shown on the «الرسائل» tab.
  const [messageCount, setMessageCount] = useState(0);

  useEffect(() => {
    if (!profile?.is_admin) return;
    let live = true;
    void openReportCount().then((n) => live && setReportCount(n));
    void newContactCount().then((n) => live && setMessageCount(n));
    return () => {
      live = false;
    };
  }, [profile?.is_admin]);

  // Anything unrecognised falls back rather than rendering a blank panel —
  // a stale bookmark to a tab that no longer exists should still work.
  // An old ?tab=huroof link (from when each game was its own tab) opens
  // that game under «الألعاب».
  const asked = params.get('tab') ?? '';
  // An old ?tab=reports link (from when the reports were their own tab)
  // opens them under «لوحة المعلومات».
  const tab = asked === 'reports' ? 'dashboard' : TAB_IDS.has(asked) ? asked : GAMES_TAB.id;
  const askedView = asked === 'reports' ? 'reports' : (params.get('view') ?? '');
  const dashView = DASH_VIEW_IDS.has(askedView) ? askedView : 'numbers';
  const askedGame = GAME_IDS.has(asked) ? asked : (params.get('game') ?? '');
  const game = GAME_IDS.has(askedGame) ? askedGame : DEFAULT_GAME;

  function selectTab(id: string) {
    setNotice('');
    setParams(id === GAMES_TAB.id ? {} : { tab: id }, { replace: true });
  }

  function selectDashView(id: string) {
    setNotice('');
    setParams(id === 'numbers' ? { tab: 'dashboard' } : { tab: 'dashboard', view: id }, {
      replace: true,
    });
  }

  function selectGame(id: string) {
    setNotice('');
    setParams(id === DEFAULT_GAME ? {} : { game: id }, { replace: true });
  }

  if (loading) return <Spinner label="جارٍ التحقّق…" />;
  // The RPCs enforce this too; this only avoids showing a page that would
  // fail on every call.
  if (!profile?.is_admin) return <Navigate to="/" replace />;

  return (
    <div className="admin">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="admin__main">
        <header className="admin__head">
          <h1 className="admin__title">لوحة التحكّم</h1>
          <p className="admin__sub">
            بنك الأسئلة لكل لعبة، والباقات، والأرقام — كل شيء من هنا.
          </p>
        </header>

        <div className="admin__tabbar">
        <div className="admin__tabs" role="tablist" aria-label="أقسام لوحة التحكّم">
          {[GAMES_TAB, ...EXTRA_TABS].map((t, i) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`admintab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`adminpanel-${t.id}`}
              className={
                `admin__tab${tab === t.id ? ' is-on' : ''}` +
                (i === 1 ? ' admin__tab--first-extra' : '')
              }
              onClick={() => selectTab(t.id)}
            >
              {t.nameAr}
              {t.id === 'qreports' && reportCount > 0 && (
                <span className="admin__tabcount" aria-label={`${reportCount} مفتوحة`}>
                  {ar(reportCount)}
                </span>
              )}
              {t.id === 'messages' && messageCount > 0 && (
                <span className="admin__tabcount" aria-label={`${messageCount} جديدة`}>
                  {ar(messageCount)}
                </span>
              )}
            </button>
          ))}
        </div>
        </div>

        {notice && (
          <p className="admin__notice" role="status">
            {notice}
          </p>
        )}

        <div
          role="tabpanel"
          id={`adminpanel-${tab}`}
          aria-labelledby={`admintab-${tab}`}
          className="admin__panelwrap"
        >
          {tab === GAMES_TAB.id && (
            <>
              {/* The games come straight from the registry, so a new game
                  is one entry there and appears here by itself. */}
              <div className="admin__games" role="group" aria-label="اختر اللعبة">
                {LIVE_GAMES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`admin__game${game === g.id ? ' is-on' : ''}`}
                    aria-pressed={game === g.id}
                    onClick={() => selectGame(g.id)}
                  >
                    {g.nameAr}
                  </button>
                ))}
              </div>
              {game === 'seen-jeem' && <SeenJeemAdmin onNotice={setNotice} />}
              {game === 'huroof' && <AdminHuroofPanel onNotice={setNotice} />}
              {game === 'mafia' && <AdminMafiaPanel onNotice={setNotice} />}
              {!GAME_PANELS[game] && (
                <p className="admin__nocontent">
                  هذي اللعبة ما لها أسئلة أو محتوى تديره من هنا. اسمها ووصفها في
                  «صفحة الألعاب».
                </p>
              )}
            </>
          )}
          {tab === 'dashboard' && (
            <>
              <div className="admin__games" role="group" aria-label="اختر الصفحة">
                {DASH_VIEWS.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className={`admin__game${dashView === v.id ? ' is-on' : ''}`}
                    aria-pressed={dashView === v.id}
                    onClick={() => selectDashView(v.id)}
                  >
                    {v.nameAr}
                  </button>
                ))}
              </div>
              {dashView === 'numbers' && <DashboardPanel />}
              {dashView === 'reports' && <ReportsPanel />}
              {dashView === 'active' && <ActiveUsersPanel />}
              {dashView === 'baskets' && <BasketsPanel />}
            </>
          )}
          {tab === 'qreports' && (
            <QuestionReportsPanel onNotice={setNotice} onCountChange={setReportCount} />
          )}
          {tab === 'messages' && (
            <ContactMessagesPanel onNotice={setNotice} onCountChange={setMessageCount} />
          )}
          {tab === 'packages' && <PackagesPanel onNotice={setNotice} />}
          {tab === 'gamespage' && <GamesConfigPanel onNotice={setNotice} />}
          {tab === 'coupons' && <CouponsPanel onNotice={setNotice} />}
        </div>
      </main>

      <Footer />
    </div>
  );
}

/* ── السؤال وجوابه ───────────────────────── */

function SeenJeemAdmin({ onNotice }: { onNotice: (msg: string) => void }) {
  const [sections, setSections] = useState<AdminSection[] | null>(null);
  // Categories made with «بدون قسم»: listed in a group of their own at the
  // end, so they can be found, edited and moved into a section.
  const [loose, setLoose] = useState<AdminCategory[]>([]);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState<Panel>('none');
  // One open at a time: the editor fetches a category's questions, and
  // leaving several expanded turns the page into a wall of URL fields.
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  // What the open category's header is showing below it: nothing, the
  // re-upload panel, or the delete confirmation.
  const [catAction, setCatAction] = useState<'none' | 'update' | 'delete'>('none');
  // Remounts the question editor after an update, so it lists the new rows.
  const [editorKey, setEditorKey] = useState(0);
  const [deletingSection, setDeletingSection] = useState<string | null>(null);
  // The section whose name is being edited in place, and the text so far.
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  // The «انقل لقسم آخر» popup for the open category.
  const [moving, setMoving] = useState(false);

  // The editor renders below the whole section table, so on a section with
  // several categories the panel you just opened can land off-screen and
  // the click looks like it did nothing.
  const editorRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    setCatAction('none');
    setMoving(false);
    if (!openCategory) return;
    editorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [openCategory]);

  const load = useCallback(async () => {
    setError('');
    try {
      const content = await listContent();
      setSections(content.sections);
      setLoose(content.loose);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل المحتوى.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function togglePublished(section: AdminSection) {
    await setSectionPublished(section.id, !section.is_published);
    await load();
  }

  async function saveSectionName(section: AdminSection) {
    const tidy = renameText.replace(/\s+/g, ' ').trim();
    if (!tidy || renameBusy) return;
    if (tidy === section.title_ar) {
      setRenaming(null);
      return;
    }
    setRenameBusy(true);
    try {
      await renameSection(section.id, tidy);
      setRenaming(null);
      onNotice(`تغيّر اسم القسم من «${section.title_ar}» إلى «${tidy}».`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ما قدرنا نغيّر اسم القسم.');
    } finally {
      setRenameBusy(false);
    }
  }

  async function removeSection(section: AdminSection) {
    const r = await deleteSection(section.id);
    setDeletingSection(null);
    if (section.categories.some((c) => c.id === openCategory)) setOpenCategory(null);
    onNotice(
      r.categories > 0
        ? `انحذف القسم «${r.name_ar}» مع ${ar(r.categories)} فئة و${ar(r.questions)} سؤال.`
        : `انحذف القسم «${r.name_ar}».`,
    );
    await load();
  }

  async function removeCategory(id: string) {
    const r = await deleteCategory(id);
    setOpenCategory(null);
    onNotice(`انحذفت الفئة «${r.name_ar}» مع ${ar(r.questions)} سؤال.`);
    await load();
  }

  // Errors are left to the popup, which stays open to show them.
  async function move(cat: AdminCategory, sectionId: string | null) {
    await moveCategory(cat.id, sectionId);
    const to = sections?.find((s) => s.id === sectionId);
    setMoving(false);
    onNotice(
      to
        ? `انتقلت الفئة «${cat.name_ar}» إلى قسم «${to.title_ar}».`
        : `صارت الفئة «${cat.name_ar}» بدون قسم.`,
    );
    await load();
    // The editor now sits under a different section card.
    setTimeout(() => editorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 0);
  }

  /* ── Drag a category onto another section ─────────────────
     The ≡ on each row is the handle; every other section card is a drop
     target while a category is being dragged. Desktop only (browsers do
     not drag on touch screens) — «انقل لقسم آخر» still works everywhere. */
  const [dragCat, setDragCat] = useState<AdminCategory | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);

  // A browser does not scroll the page with the wheel while something is
  // being dragged, so a section further down was out of reach. Holding the
  // dragged row near the top or bottom edge scrolls the page instead —
  // faster the closer to the edge. The wheel is honoured too where the
  // browser does deliver it mid-drag.
  useEffect(() => {
    if (!dragCat) return;
    const EDGE = 110;
    let y = -1;
    let frame = 0;
    const onOver = (e: DragEvent) => {
      y = e.clientY;
    };
    // Taken over rather than added to: some browsers do scroll mid-drag,
    // and doing both would scroll twice as far.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      window.scrollBy(0, e.deltaY);
    };
    const tick = () => {
      const h = window.innerHeight;
      if (y >= 0 && y < EDGE) window.scrollBy(0, -Math.ceil(((EDGE - y) / EDGE) * 24));
      else if (y > h - EDGE) window.scrollBy(0, Math.ceil(((y - (h - EDGE)) / EDGE) * 24));
      frame = requestAnimationFrame(tick);
    };
    document.addEventListener('dragover', onOver);
    document.addEventListener('wheel', onWheel, { passive: false });
    frame = requestAnimationFrame(tick);
    return () => {
      document.removeEventListener('dragover', onOver);
      document.removeEventListener('wheel', onWheel);
      cancelAnimationFrame(frame);
    };
  }, [dragCat]);

  /** The group a category is listed under: a section id, or '__loose'. */
  function groupOf(cat: AdminCategory): string {
    return sections?.find((s) => s.categories.some((c) => c.id === cat.id))?.id ?? '__loose';
  }

  function dropHandlers(groupId: string) {
    const allowed = dragCat !== null && groupOf(dragCat) !== groupId;
    return {
      onDragOver: (e: React.DragEvent) => {
        if (!allowed) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dropOn !== groupId) setDropOn(groupId);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDropOn((d) => (d === groupId ? null : d));
        }
      },
      onDrop: (e: React.DragEvent) => {
        if (!allowed || !dragCat) return;
        e.preventDefault();
        const cat = dragCat;
        setDragCat(null);
        setDropOn(null);
        move(cat, groupId === '__loose' ? null : groupId).catch((err: unknown) =>
          onNotice(err instanceof Error ? err.message : 'تعذّر نقل الفئة.'),
        );
      },
      className: `admin__drop${allowed ? ' is-target' : ''}${dropOn === groupId ? ' is-over' : ''}`,
    };
  }

  // The real sections, then the categories with no section as a group of
  // their own. That group has no switch and no delete: it is not a row in
  // the database, just the place those categories are listed.
  const groups = useMemo(() => {
    const list: (AdminSection & { loose?: boolean })[] = [...(sections ?? [])];
    if (loose.length > 0) {
      list.push({
        id: '__loose',
        title_ar: 'بدون قسم',
        is_published: true,
        sort_order: 0,
        categories: loose,
        loose: true,
      });
    }
    return list;
  }, [sections, loose]);

  const openCat = useMemo(
    () => groups.flatMap((s) => s.categories).find((c) => c.id === openCategory) ?? null,
    [groups, openCategory],
  );
  const openCatSection =
    (sections ?? []).find((s) => openCat && s.categories.includes(openCat))?.id ?? null;

  // The binding number is the weakest category, not the total: a game needs
  // six categories that can each fill all three levels, so one thin category
  // is what actually stops a match from being dealt.
  const totals = useMemo(() => {
    const cats = groups.flatMap((s) => s.categories);
    return {
      sections: (sections ?? []).length,
      categories: cats.length,
      questions: cats.reduce((n, c) => n + c.total, 0),
      pictured: cats.reduce((n, c) => n + c.pictured, 0),
      thin: cats.filter((c) => c.games === 0).length,
    };
  }, [sections, groups]);

  return (
    <>
      {sections && (
        <StatRow>
          <Stat label="الأقسام" value={ar(totals.sections)} />
          <Stat label="الفئات" value={ar(totals.categories)} />
          <Stat
            label="الأسئلة"
            value={ar(totals.questions)}
            hint={`${ar(totals.pictured)} عليها صورة`}
          />
          <Stat
            label="فئات ناقصة"
            value={ar(totals.thin)}
            tone={totals.thin > 0 ? 'bad' : 'good'}
            hint={
              totals.thin > 0
                ? 'لا تكفي لمباراة كاملة بعد'
                : 'كل فئة تكفي مباراة على الأقل'
            }
          />
        </StatRow>
      )}

      <div className="admin__bar">
        <h2 className="admin__barTitle">الأقسام والفئات</h2>
        <div className="admin__actions">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPanel(panel === 'briefs' ? 'none' : 'briefs')}
          >
            {panel === 'briefs' ? 'إلغاء' : 'نبذة الفئات (CSV)'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPanel(panel === 'images' ? 'none' : 'images')}
          >
            {panel === 'images' ? 'إلغاء' : 'صور الفئات (CSV)'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPanel(panel === 'class' ? 'none' : 'class')}
          >
            {panel === 'class' ? 'إلغاء' : 'قسم جديد'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPanel(panel === 'bulk' ? 'none' : 'bulk')}
          >
            {panel === 'bulk' ? 'إلغاء' : 'عدة فئات'}
          </Button>
          <Button
            size="sm"
            onClick={() => setPanel(panel === 'category' ? 'none' : 'category')}
          >
            {panel === 'category' ? 'إلغاء' : 'فئة جديدة'}
          </Button>
        </div>
      </div>

      {panel === 'class' && (
        <NewClassPanel
          onDone={async (msg) => {
            setPanel('none');
            onNotice(msg);
            await load();
          }}
        />
      )}

      {panel === 'bulk' && (
        <BulkCategoriesPanel
          sections={sections ?? []}
          existing={groups.flatMap((g) => g.categories)}
          onDone={async (msg) => {
            setPanel('none');
            onNotice(msg);
            await load();
          }}
          onNotice={async (msg) => {
            onNotice(msg);
            await load();
          }}
        />
      )}

      {panel === 'briefs' && (
        <CategoryBriefsPanel
          categories={groups.flatMap((g) => g.categories)}
          onDone={async (msg) => {
            setPanel('none');
            onNotice(msg);
            await load();
          }}
        />
      )}

      {panel === 'images' && (
        <CategoryImagesPanel
          categories={groups.flatMap((g) => g.categories)}
          onDone={async (msg) => {
            setPanel('none');
            onNotice(msg);
            await load();
          }}
        />
      )}

      {panel === 'category' && (
        <NewCategoryPanel
          sections={sections ?? []}
          onDone={async (msg) => {
            setPanel('none');
            onNotice(msg);
            await load();
          }}
        />
      )}

      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {!error && !sections && <Spinner label="جارٍ تحميل المحتوى…" />}

      {sections && groups.length === 0 && (
        <Card>
          <p className="admin__empty">لا توجد أقسام بعد. ابدأ بإضافة قسم جديد.</p>
        </Card>
      )}

      {sections && groups.map((section) => (
        <div key={section.id} {...dropHandlers(section.id)}>
        <Card
          pad="none"
          className={`admin__section${section.categories.length === 0 ? ' is-empty' : ''}`}
        >
          <div className="admin__sectionhead">
            <div className="admin__sectionid">
              {renaming === section.id ? (
                <form
                  className="admin__rename"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveSectionName(section);
                  }}
                >
                  <input
                    className="pfield admin__renameinput"
                    aria-label="اسم القسم"
                    value={renameText}
                    maxLength={80}
                    autoFocus
                    onChange={(e) => setRenameText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                  />
                  <Button type="submit" size="sm" disabled={renameBusy || !renameText.trim()}>
                    {renameBusy ? '…' : 'احفظ'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={renameBusy}
                    onClick={() => setRenaming(null)}
                  >
                    إلغاء
                  </Button>
                </form>
              ) : (
                <>
                  <h3 className="admin__sectiontitle">{section.title_ar}</h3>
                  <span className="admin__count">{ar(section.categories.length)} فئة</span>
                </>
              )}
            </div>
            {!section.loose && (
              <div className="admin__sectionctl">
                {renaming !== section.id && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRenameText(section.title_ar);
                      setRenaming(section.id);
                    }}
                  >
                    غيّر الاسم
                  </Button>
                )}
                <Toggle
                  ariaLabel={`نشر ${section.title_ar}`}
                  on={section.is_published}
                  onLabel="منشور"
                  offLabel="غير منشور"
                  onChange={() => void togglePublished(section)}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="admin__delbtn"
                  aria-expanded={deletingSection === section.id}
                  onClick={() =>
                    setDeletingSection(deletingSection === section.id ? null : section.id)
                  }
                >
                  احذف القسم
                </Button>
              </div>
            )}
          </div>

          {section.loose && (
            <p className="admin__hint admin__loosehint">
              فئات انضافت بدون قسم. اللاعبين يشوفونها تحت «أخرى». افتح أي فئة
              واضغط «انقل لقسم آخر».
            </p>
          )}

          {deletingSection === section.id && (
            <DeleteConfirm
              warning={
                section.categories.length > 0
                  ? `بيُحذف قسم «${section.title_ar}» مع كل فئاته (${ar(
                      section.categories.length,
                    )} فئة) وكل أسئلتها (${ar(
                      section.categories.reduce((n, c) => n + c.total, 0),
                    )} سؤال). ما تقدر ترجعها بعدين.`
                  : `بيُحذف قسم «${section.title_ar}». ما فيه فئات.`
              }
              onConfirm={() => removeSection(section)}
              onCancel={() => setDeletingSection(null)}
            />
          )}

          {/* The CONSEQUENCE, not just the state. «غير منشور» on a switch
              reads as a draft flag; it is actually a wall. `list_categories`
              drops every category in an unpublished class, so a category
              uploaded here — questions and all, with no error anywhere —
              never reaches a single player. That is a thing to be told, not
              to work out from a toggle. */}
          {!section.is_published && section.categories.length > 0 && (
            <p className="admin__hidden" role="status">
              هذا القسم غير منشور، فاللاعبين ما يشوفون ولا فئة منه —
              {' '}
              {ar(section.categories.length)} فئة مخفية. انشره عشان تظهر.
            </p>
          )}

          {section.categories.length === 0 ? (
            <p className="admin__empty">لا توجد فئات في هذا القسم.</p>
          ) : (
            <div className="admin__tablewrap">
              <table className="admin__table">
                <thead>
                  <tr>
                    <th scope="col">الفئة</th>
                    <th scope="col">100</th>
                    <th scope="col">300</th>
                    <th scope="col">500</th>
                    <th scope="col">
                      {/* The long word does not fit a phone's column, and
                          overlapped «ألعاب» beside it. */}
                      <span className="admin__wide">المجموع</span>
                      <span className="admin__narrow">الكل</span>
                    </th>
                    <th scope="col" className="admin__col--pics">صور</th>
                    <th scope="col">ألعاب</th>
                  </tr>
                </thead>
                <tbody>
                  {section.categories.map((cat) => (
                    <tr
                      key={cat.id}
                      className={`${openCategory === cat.id ? 'is-open' : ''}${
                        dragCat?.id === cat.id ? ' is-dragging' : ''
                      }`}
                    >
                      <td>
                        <div className="admin__namecell">
                        <span
                          className="admin__drag"
                          draggable
                          title="اسحب وأفلت على قسم ثاني"
                          aria-hidden="true"
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', cat.name_ar);
                            const row = e.currentTarget.closest('tr');
                            if (row) e.dataTransfer.setDragImage(row, 24, 24);
                            setDragCat(cat);
                          }}
                          onDragEnd={() => {
                            setDragCat(null);
                            setDropOn(null);
                          }}
                        >
                          <svg viewBox="0 0 16 16" width="16" height="16">
                            <path
                              d="M3 4.5h10M3 8h10M3 11.5h10"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                            />
                          </svg>
                        </span>
                        <button
                          type="button"
                          className="admin__catname admin__catbtn"
                          aria-expanded={openCategory === cat.id}
                          onClick={() =>
                            setOpenCategory(openCategory === cat.id ? null : cat.id)
                          }
                        >
                          <span className="admin__caret" aria-hidden="true">
                            <svg viewBox="0 0 16 16" width="14" height="14">
                              <path
                                d="M4 6l4 4 4-4"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </span>
                          {/* The category's own cover, at the size it is
                              actually recognisable — a URL in a field says
                              nothing about whether it is the right picture.
                              Without one, its letter, so the row still has
                              a face and nothing looks like a checkbox. */}
                          {cat.image_url ? (
                            <img
                              className="admin__catpic"
                              src={mediaUrl(cat.image_url)}
                              alt=""
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <span className="admin__cattile" aria-hidden="true">
                              {((cat.letter_ar ?? '').trim() || cat.name_ar.trim()).charAt(0) || '؟'}
                            </span>
                          )}
                          <span className="admin__catlabel">{cat.name_ar}</span>
                        </button>
                        </div>
                      </td>
                      <td>{ar(cat.level_1)}</td>
                      <td>{ar(cat.level_2)}</td>
                      <td>{ar(cat.level_3)}</td>
                      <td>{ar(cat.total)}</td>
                      <td className="admin__col--pics">
                        {/* Pictured out of total, as a fraction rather than
                            a percentage: the admin's next action is "add
                            pictures to the remaining N", and N is the number
                            a percentage hides. */}
                        <span
                          className={`admin__pics${
                            cat.total > 0 && cat.pictured === cat.total ? ' is-done' : ''
                          }`}
                        >
                          {ar(cat.pictured)}
                          <span className="admin__picsof"> من {ar(cat.total)}</span>
                        </span>
                      </td>
                      <td>
                        <span
                          className={`admin__games${cat.games === 0 ? ' is-zero' : ''}`}
                        >
                          {ar(cat.games)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Below the table rather than inside it: a full-width panel in a
              six-column tbody needs a colSpan row and fights the table's own
              horizontal scroll on a phone. */}
          {openCat && section.categories.includes(openCat) && (
            <div className="admin__editor" ref={editorRef}>
              {/* Just the name. The panel below titles its own two parts —
                  the cover and the questions — and repeating "صور فئة" here
                  said the same thing a third time. */}
              <div className="admin__editorhead">
                <h4 className="admin__editortitle">
                  فئة «{openCat.name_ar}»
                </h4>
                <div className="admin__actions">
                  <Button variant="secondary" size="sm" onClick={() => setMoving(true)}>
                    انقل لقسم آخر
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-expanded={catAction === 'update'}
                    onClick={() => setCatAction(catAction === 'update' ? 'none' : 'update')}
                  >
                    {catAction === 'update' ? 'إلغاء التحديث' : 'حدّث الأسئلة'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="admin__delbtn"
                    aria-expanded={catAction === 'delete'}
                    onClick={() => setCatAction(catAction === 'delete' ? 'none' : 'delete')}
                  >
                    احذف الفئة
                  </Button>
                </div>
              </div>

              {moving && (
                <MoveCategoryDialog
                  categoryName={openCat.name_ar}
                  currentSectionId={openCatSection}
                  sections={sections ?? []}
                  onMove={(sectionId) => move(openCat, sectionId)}
                  onClose={() => setMoving(false)}
                />
              )}

              {catAction === 'delete' && (
                <DeleteConfirm
                  warning={`بتنحذف فئة «${openCat.name_ar}» مع كل أسئلتها (${ar(
                    openCat.total,
                  )} سؤال) وصورها ومقاطعها المرفوعة. ما تقدر ترجعها بعدين.`}
                  onConfirm={() => removeCategory(openCat.id)}
                  onCancel={() => setCatAction('none')}
                />
              )}

              {catAction === 'update' && (
                <UpdateQuestionsPanel
                  key={openCat.id}
                  category={openCat}
                  onDone={async (msg) => {
                    setCatAction('none');
                    setEditorKey((k) => k + 1);
                    onNotice(msg);
                    await load();
                  }}
                />
              )}

              <CategoryQuestions
                key={`${openCat.id}-${editorKey}`}
                categoryId={openCat.id}
                categoryName={openCat.name_ar}
                categoryImage={openCat.image_url}
                onNotice={async (msg) => {
                  onNotice(msg);
                  // The category picture lives in the section listing above,
                  // so that has to be refetched or the panel keeps showing
                  // the old one until the tab is reopened.
                  await load();
                }}
              />
            </div>
          )}
        </Card>
        </div>
      ))}

      {/* While dragging out of a section, somewhere to drop it that means
          «بدون قسم» — the group itself only exists once it has members. */}
      {dragCat && !loose.length && (
        <div {...dropHandlers('__loose')}>
          <Card className="admin__loosedrop">اسحب هنا عشان تصير الفئة بدون قسم</Card>
        </div>
      )}

      <p className="admin__foot">
        «ألعاب» = عدد المباريات التي تكفيها الفئة قبل تكرار الأسئلة. كل مباراة تأخذ سؤالين
        من كل قيمة، فالقيمة الأقل هي التي تحدّد العدد.
      </p>
    </>
  );
}

/* ── New class ───────────────────────────── */

function NewClassPanel({ onDone }: { onDone: (msg: string) => void | Promise<void> }) {
  const [title, setTitle] = useState('');
  const [published, setPublished] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (!title.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const created = await createSection(title.trim(), published);
      await onDone(`أُضيف القسم «${created.title_ar}».`);
      setTitle('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر إضافة القسم.');
      setBusy(false);
    }
  }

  return (
    <Card className="admin__panel">
      <h3 className="admin__paneltitle">قسم جديد</h3>
      <div className="admin__form">
        <TextField
          label="اسم القسم"
          value={title}
          maxLength={40}
          placeholder="مثال: معلومات عامة"
          onChange={(e) => setTitle(e.target.value)}
        />
        <div className="admin__row">
          <span className="admin__rowlabel">منشور للاعبين</span>
          <Toggle
            ariaLabel="منشور"
            on={published}
            onLabel="نعم"
            offLabel="لا"
            onChange={setPublished}
          />
        </div>
        {error && (
          <p className="auth__error" role="alert">
            {error}
          </p>
        )}
        <Button disabled={!title.trim() || busy} onClick={() => void submit()}>
          {busy ? 'جارٍ الحفظ…' : 'أضف القسم'}
        </Button>
      </div>
    </Card>
  );
}

/* ── New category + CSV ──────────────────── */

function NewCategoryPanel({
  sections,
  onDone,
}: {
  sections: AdminSection[];
  onDone: (msg: string) => void | Promise<void>;
}) {
  const [name, setName] = useState('');
  const [letter, setLetter] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // The clips, chosen separately from the spreadsheet that names them.
  const [media, setMedia] = useState<File[]>([]);
  const [uploading, setUploading] = useState<UploadProgress | null>(null);
  const mediaRef = useRef<HTMLInputElement>(null);

  async function onFile(file: File | undefined) {
    setSummary(null);
    setError('');
    if (!file) {
      setParsed(null);
      setFileName('');
      return;
    }
    setFileName(file.name);
    // The file is usually named after the category («سيارات.csv»), and an
    // empty name was the one thing that kept «أضف» greyed out with no
    // explanation. Filled only when the field is still empty.
    const stem = file.name.replace(/\.[^.]+$/, '').trim().slice(0, CATEGORY_NAME_MAX);
    if (stem) setName((current) => (current.trim() ? current : stem));
    setParsed(parseQuestionCsv(await file.text()));
  }

  /**
   * What the sheet asks for versus what the folder holds — recomputed on
   * every change to either, because the answer is only useful while both
   * can still be swapped.
   */
  const mediaCheck: MediaCheck | null =
    parsed && parsed.mediaFiles.length > 0 ? checkMedia(parsed, media) : null;

  // A clip the server would refuse is not a warning, it is a wall: pressing
  // would upload most of the set and then fail, leaving half a category.
  // Two reasons to refuse, both of them things that cannot be undone after
  // the press: a file the server would reject (half a category imported),
  // and two files with one name (the WRONG clip on a question, silently).
  const mediaBlocked = isMediaBlocked(mediaCheck);

  const blocked = parsed !== null && parsed.rows.length === 0;

  /**
   * The two ways an upload succeeds completely and still never reaches a
   * player. Neither used to say anything at all.
   *
   *   • Its class is unpublished. `list_categories` drops every category in
   *     one, so the category exists, holds all its questions, and is
   *     invisible.
   *   • It cannot fill a board. سين جيم needs two questions at EACH of
   *     ١٠٠/٣٠٠/٥٠٠ and the picker hides anything short of that, so a file
   *     that is all one value imports perfectly and is never offered.
   */
  const chosenSection = sections.find((s) => s.id === sectionId) ?? null;
  const hiddenByClass = chosenSection !== null && !chosenSection.is_published;
  const cannotFillABoard = parsed !== null && parsed.rows.length > 0 && parsed.games === 0;

  /**
   * A third way to be invisible — this time from the FREE tier.
   *
   * The demo takes two questions per level. A category holding exactly the
   * board minimum would have nothing left for the paid game afterwards, so
   * `admin_seal_samples` refuses to touch it and it never appears in the
   * free version. Four at every level is the floor: two leave, two stay.
   *
   * Worth saying out loud, because «تكفي ١ مباراة» reads like enough and is
   * not — and the consequence only shows up in a part of the product this
   * screen is not looking at.
   */
  const noSample =
    parsed !== null &&
    parsed.rows.length > 0 &&
    ([100, 300, 500] as const).some((v) => parsed.counts[v] < 4);

  async function submit() {
    if (!name.trim() || busy || blocked || mediaBlocked) return;
    setBusy(true);
    setError('');
    try {
      const category = await createCategory(name.trim(), sectionId || null, letter);

      if (parsed && parsed.rows.length > 0) {
        // Clips first, questions second. The rows that reach the importer
        // carry URLs or nothing — never a filename, which the server has no
        // column for and no way to resolve. An upload that fails here fails
        // BEFORE any question is written, so the category is empty rather
        // than half-populated with videoless rows that look fine.
        let rows = parsed.rows;
        if (parsed.mediaFiles.length > 0) {
          rows = await uploadQuestionMedia(
            parsed.rows,
            media,
            category.slug,
            setUploading,
          );
          setUploading(null);
        }

        const result = await importQuestions(category.id, rows);
        setSummary(result);
        // The warning travels with the good news. A toast that says only
        // «أُضيفت الفئة» is exactly what made this look like it worked.
        const caveat = hiddenByClass
          ? ` — لكنها مخفية: قسم «${chosenSection?.title_ar ?? ''}» غير منشور.`
          : parsed.games === 0
            ? ' — لكنها ما تكفي مباراة بعد، فما راح تظهر للاعبين.'
            : '';
        // Reported from what the database actually marked, not from what the
        // file looked like: the seal is the authority, and a category that
        // already had a sample correctly gets none added.
        const sample =
          result.sampled && result.sampled > 0
            ? ` وفيها عيّنة مجانية من ${ar(result.sampled)} أسئلة.`
            : caveat === ''
              ? ' بس بلا عيّنة مجانية — تحتاج 4 أسئلة في كل مستوى.'
              : '';
        await onDone(
          `أُضيفت الفئة «${category.name_ar}» مع ${ar(result.inserted)} سؤالاً.${caveat}${sample}`,
        );
      } else {
        await onDone(
          `أُضيفت الفئة «${category.name_ar}». ارفع ملف الأسئلة لاحقاً.` +
            (hiddenByClass ? ' وقسمها غير منشور، فهي مخفية عن اللاعبين.' : ''),
        );
      }

      setName('');
      setLetter('');
      setParsed(null);
      setMedia([]);
      setUploading(null);
      if (mediaRef.current) mediaRef.current.value = '';
      setFileName('');
      if (fileRef.current) fileRef.current.value = '';
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر إضافة الفئة.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="admin__panel">
      <h3 className="admin__paneltitle">فئة جديدة</h3>
      <div className="admin__form">
        {/* Each field in its own box: TextField renders its label and
            input as siblings, so dropped straight into a three-column grid
            they laid out as five cells — the name's label in one column and
            its box in the next. */}
        <div className="admin__grid">
          <div className="admin__cell">
            <TextField
              label="اسم الفئة"
              value={name}
              maxLength={CATEGORY_NAME_MAX}
              placeholder="مثال: تاريخ"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="admin__cell">
            <TextField
              label="الحرف (اختياري)"
              value={letter}
              maxLength={2}
              placeholder="ت"
              onChange={(e) => setLetter(e.target.value)}
            />
          </div>
          <div className="admin__cell">
            <label className="plabel" htmlFor="admin-section">
              القسم
            </label>
            <select
              id="admin-section"
              className="pfield"
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value)}
            >
              <option value="">بدون قسم</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title_ar}
                  {s.is_published ? '' : ' (غير منشور)'}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="admin__upload">
          <label className="plabel" htmlFor="admin-csv">
            ملف الأسئلة (CSV)
          </label>
          <div className="admin__filerow">
            <input
              id="admin-csv"
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="admin__fileinput"
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            <label className="admin__filebtn" htmlFor="admin-csv">
              اختر ملفاً
            </label>
            <span className={`admin__filename${fileName ? '' : ' is-empty'}`}>
              {fileName || 'لم يُختر ملف بعد'}
            </span>
          </div>
          <div className="admin__hint">
            <p>
              الأعمدة المطلوبة: <code>question</code>، <code>answer</code>،{' '}
              <code>points</code>. النقاط 100 أو 300 أو 500.
            </p>
            {/* Both of these were added after the first version of this
                screen, and neither is discoverable from the form itself. */}
            <p>
              وأعمدة اختيارية للصور: <code>image</code> و<code>answer_image</code> —
              روابط تبدأ بـ https.
            </p>
            <p>
              وأعمدة اختيارية للمقاطع: <code>video</code> و<code>answer_video</code> —
              اكتب <b>اسم الملف</b> زي <code>q-101.mp4</code> واختر مجلد المقاطع تحت،
              ولا تحتاج تكتب رابط. صورة بنفس الاسم (<code>q-101.jpg</code>) تنستخدم
              تلقائياً كواجهة للمقطع.
            </p>
            <p>
              تقدر تكرّر نفس السؤال بإجابات وصور مختلفة؛ يُحسب كل صف سؤالاً
              مستقلاً ما دامت الإجابة مختلفة.
            </p>
          </div>
        </div>

        {/* Only once the sheet has asked for clips. A folder picker on a
            text-only category is a control that can do nothing. */}
        {parsed && parsed.mediaFiles.length > 0 && (
          <MediaPicker
            id="admin-media"
            needed={parsed.mediaFiles.length}
            files={media}
            inputRef={mediaRef}
            onChange={setMedia}
          />
        )}

        {mediaCheck && <MediaReport check={mediaCheck} needed={parsed?.mediaFiles.length ?? 0} />}

        {parsed && (
          <ParsePreview
            parsed={parsed}
            heading={`${fileName} — ${ar(parsed.rows.length)} سؤالاً صالحاً`}
          />
        )}

        <DbErrors summary={summary} />

        {/* Before the press, while it can still be changed. Not an error —
            both of these are legitimate things to do on purpose. */}
        {hiddenByClass && (
          <p className="admin__hidden" role="status">
            قسم «{chosenSection?.title_ar}» غير منشور. الفئة راح تنحفظ كاملة،
            بس ما يشوفها أي لاعب لين تنشر القسم.
          </p>
        )}
        {cannotFillABoard && (
          <p className="admin__hidden" role="status">
            هذا الملف ما يكفي مباراة: كل مباراة تحتاج سؤالين على الأقل في كل
            من 100 و300 و500. الفئة راح تنحفظ، بس ما تظهر في اختيار الفئات
            لين تكتمل.
          </p>
        )}
        {noSample && !cannotFillABoard && (
          <p className="admin__hidden" role="status">
            ما راح تاخذ عيّنة مجانية: العيّنة تسحب سؤالين من كل مستوى، فالفئة
            تحتاج 4 أسئلة على الأقل في كل من 100 و300 و500 عشان يبقى للنسخة
            المدفوعة نصيبها. الفئة راح تنحفظ وتشتغل مدفوعة عادي، بس ما تظهر
            في النسخة المجانية.
          </p>
        )}

        {error && (
          <p className="auth__error" role="alert">
            {error}
          </p>
        )}

        <Button
          disabled={!name.trim() || busy || blocked || mediaBlocked}
          onClick={() => void submit()}
        >
          {/* Naming the file being uploaded, not a spinner: a folder of
              clips takes long enough that silence reads as a hang. */}
          {uploading
            ? `جارٍ رفع المقاطع ${ar(uploading.done)}/${ar(uploading.total)}…`
            : busy
              ? 'جارٍ الحفظ…'
              : parsed?.rows.length
                ? 'أضف الفئة واستورد الأسئلة'
                : 'أضف الفئة'}
        </Button>
        {/* Say why the button is grey. A disabled button with no reason
            reads as a broken page. */}
        {!name.trim() && (
          <p className="admin__hint">اكتب اسم الفئة فوق عشان تقدر تضيفها.</p>
        )}
        {blocked && (
          <p className="admin__hint">
            الملف لا يحتوي على صفوف صالحة. صحّح المشاكل أعلاه أو أزل الملف.
          </p>
        )}
        <MediaBlockedHint check={mediaCheck} />
      </div>
    </Card>
  );
}
