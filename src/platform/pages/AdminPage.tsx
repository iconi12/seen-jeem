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
  importQuestions,
  listContent,
  setSectionPublished,
  type AdminSection,
  type ImportSummary,
} from '../lib/admin';
import { LIVE_GAMES } from '../games/registry';
import { parseQuestionCsv, type ParseResult } from '@games/seen-jeem/lib/questionCsv';
import { AdminHuroofPanel } from '@games/huroof/components/AdminHuroofPanel';
import { DashboardPanel } from './DashboardPanel';
import { PackagesPanel } from './PackagesPanel';
import { ReportsPanel } from './ReportsPanel';
import {
  checkMedia,
  humanBytes,
  uploadQuestionMedia,
  type MediaCheck,
  type UploadProgress,
} from '../lib/questionMedia';
import { GamesConfigPanel } from './GamesConfigPanel';
import { CouponsPanel } from './CouponsPanel';
import { CategoryQuestions } from '@games/seen-jeem/components/CategoryQuestions';
import './AdminPage.css';

type Panel = 'none' | 'class' | 'category';

/**
 * The tabs: one per game, then the things that are not a game.
 *
 * The two games have genuinely different content shapes — سين جيم nests
 * questions under categories under sections, حروف has a single bank indexed
 * by a derived letter — so they get their own tabs rather than being forced
 * into one list. Packages and the dashboard are platform-wide and sit after
 * them, separated by a rule so the list does not read as "four games".
 *
 * The tab lives in the URL, which means a reload keeps you where you were
 * and a link can point at any one of them.
 */
const EXTRA_TABS = [
  { id: 'dashboard', nameAr: 'لوحة المعلومات' },
  { id: 'reports', nameAr: 'التقارير' },
  { id: 'packages', nameAr: 'الباقات' },
  { id: 'gamespage', nameAr: 'صفحة الألعاب' },
  { id: 'coupons', nameAr: 'الأكواد' },
] as const;

const TAB_IDS = new Set<string>([
  ...LIVE_GAMES.map((g) => g.id),
  ...EXTRA_TABS.map((t) => t.id),
]);

/**
 * The admin screen.
 */
export function AdminPage() {
  const { profile, loading } = useAuth();
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState('');

  // Anything unrecognised falls back rather than rendering a blank panel —
  // a stale bookmark to a tab that no longer exists should still work.
  const asked = params.get('tab') ?? '';
  const tab = TAB_IDS.has(asked) ? asked : 'seen-jeem';

  function selectTab(id: string) {
    setNotice('');
    setParams(id === 'seen-jeem' ? {} : { tab: id }, { replace: true });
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

        {/* The games come straight from the registry, so a third game is
            one entry there and nothing here. */}
        <div className="admin__tabbar">
        <div className="admin__tabs" role="tablist" aria-label="أقسام لوحة التحكّم">
          {[...LIVE_GAMES, ...EXTRA_TABS].map((t, i) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`admintab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`adminpanel-${t.id}`}
              className={
                `admin__tab${tab === t.id ? ' is-on' : ''}` +
                (i === LIVE_GAMES.length ? ' admin__tab--first-extra' : '')
              }
              onClick={() => selectTab(t.id)}
            >
              {t.nameAr}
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
          {tab === 'huroof' && <AdminHuroofPanel onNotice={setNotice} />}
          {tab === 'dashboard' && <DashboardPanel />}
          {tab === 'reports' && <ReportsPanel />}
          {tab === 'packages' && <PackagesPanel onNotice={setNotice} />}
          {tab === 'gamespage' && <GamesConfigPanel onNotice={setNotice} />}
          {tab === 'coupons' && <CouponsPanel onNotice={setNotice} />}
          {tab === 'seen-jeem' && <SeenJeemAdmin onNotice={setNotice} />}
        </div>
      </main>

      <Footer />
    </div>
  );
}

/* ── السؤال وجوابه ───────────────────────── */

function SeenJeemAdmin({ onNotice }: { onNotice: (msg: string) => void }) {
  const [sections, setSections] = useState<AdminSection[] | null>(null);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState<Panel>('none');
  // One open at a time: the editor fetches a category's questions, and
  // leaving several expanded turns the page into a wall of URL fields.
  const [openCategory, setOpenCategory] = useState<string | null>(null);

  // The editor renders below the whole section table, so on a section with
  // several categories the panel you just opened can land off-screen and
  // the click looks like it did nothing.
  const editorRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!openCategory) return;
    editorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [openCategory]);

  const load = useCallback(async () => {
    setError('');
    try {
      setSections(await listContent());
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

  // The binding number is the weakest category, not the total: a game needs
  // six categories that can each fill all three levels, so one thin category
  // is what actually stops a match from being dealt.
  const totals = useMemo(() => {
    const cats = (sections ?? []).flatMap((s) => s.categories);
    return {
      sections: (sections ?? []).length,
      categories: cats.length,
      questions: cats.reduce((n, c) => n + c.total, 0),
      pictured: cats.reduce((n, c) => n + c.pictured, 0),
      thin: cats.filter((c) => c.games === 0).length,
    };
  }, [sections]);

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
            onClick={() => setPanel(panel === 'class' ? 'none' : 'class')}
          >
            {panel === 'class' ? 'إلغاء' : 'قسم جديد'}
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

      {sections?.length === 0 && (
        <Card>
          <p className="admin__empty">لا توجد أقسام بعد. ابدأ بإضافة قسم جديد.</p>
        </Card>
      )}

      {sections?.map((section) => (
        <Card
          key={section.id}
          pad="none"
          className={`admin__section${section.categories.length === 0 ? ' is-empty' : ''}`}
        >
          <div className="admin__sectionhead">
            <div className="admin__sectionid">
              <h3 className="admin__sectiontitle">{section.title_ar}</h3>
              <span className="admin__count">{ar(section.categories.length)} فئة</span>
            </div>
            <Toggle
              ariaLabel={`نشر ${section.title_ar}`}
              on={section.is_published}
              onLabel="منشور"
              offLabel="غير منشور"
              onChange={() => void togglePublished(section)}
            />
          </div>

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
                    <tr key={cat.id} className={openCategory === cat.id ? 'is-open' : ''}>
                      <td>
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
                              src={cat.image_url}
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
          {openCategory && section.categories.some((c) => c.id === openCategory) && (
            <div className="admin__editor" ref={editorRef}>
              {/* Just the name. The panel below titles its own two parts —
                  the cover and the questions — and repeating "صور فئة" here
                  said the same thing a third time. */}
              <h4 className="admin__editortitle">
                فئة «{section.categories.find((c) => c.id === openCategory)?.name_ar}»
              </h4>
              <CategoryQuestions
                categoryId={openCategory}
                categoryName={
                  section.categories.find((c) => c.id === openCategory)?.name_ar ?? ''
                }
                categoryImage={
                  section.categories.find((c) => c.id === openCategory)?.image_url ?? null
                }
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
      ))}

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
    const stem = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 30);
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
  const mediaBlocked =
    (mediaCheck?.rejected.length ?? 0) > 0 || (mediaCheck?.duplicates.length ?? 0) > 0;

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
              maxLength={30}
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
          <div className="admin__upload">
            <label className="plabel" htmlFor="admin-media">
              مجلد المقاطع ({ar(parsed.mediaFiles.length)} مقطع مطلوب)
            </label>
            <div className="admin__filerow">
              <input
                id="admin-media"
                ref={mediaRef}
                type="file"
                multiple
                accept="video/mp4,video/webm,image/jpeg,image/png,image/webp"
                className="admin__fileinput"
                onChange={(e) => setMedia(Array.from(e.target.files ?? []))}
              />
              <label className="admin__filebtn" htmlFor="admin-media">
                اختر الملفات
              </label>
              <span className={`admin__filename${media.length ? '' : ' is-empty'}`}>
                {media.length ? `${ar(media.length)} ملف` : 'لم تُختر ملفات بعد'}
              </span>
            </div>
            <div className="admin__hint">
              <p>
                حدّد المقاطع كلها مع صور الواجهة. أسماء الملفات تنطابق مع اللي
                مكتوب في الجدول — والترتيب والمجلدات ما تفرق.
              </p>
            </div>
          </div>
        )}

        {mediaCheck && (
          <div className="admin__media">
            <p className="admin__mediahead">
              {ar(mediaCheck.found.length)} من {ar(parsed?.mediaFiles.length ?? 0)} مقطع
              جاهز
              {mediaCheck.found.length > 0 && ` — ${humanBytes(mediaCheck.bytes)}`}
              {mediaCheck.withPoster > 0 &&
                `، و${ar(mediaCheck.withPoster)} منها له واجهة`}
            </p>

            {/* The one that cannot be fixed afterwards: import now and the
                question ships with no video at all. */}
            {mediaCheck.missing.length > 0 && (
              <div className="admin__issues" role="alert">
                <p className="admin__issueshead">
                  {ar(mediaCheck.missing.length)} مقطع مذكور في الجدول وما لقيناه:
                </p>
                <ul>
                  {mediaCheck.missing.slice(0, 10).map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
                {mediaCheck.missing.length > 10 && (
                  <p className="admin__issuesmore">
                    و{ar(mediaCheck.missing.length - 10)} غيرها…
                  </p>
                )}
              </div>
            )}

            {mediaCheck.duplicates.length > 0 && (
              <div className="admin__issues" role="alert">
                <p className="admin__issueshead">
                  ملفات لها نفس الاسم — ما نقدر نعرف أيّها المقصود:
                </p>
                <ul>
                  {mediaCheck.duplicates.slice(0, 10).map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
                <p className="admin__issuesmore">
                  إذا كل واحد من الفريق يرقّم من 1، خلّ كل واحد يبدأ اسم ملفاته
                  باسمه — مثلاً <code>saud-1.mp4</code> و<code>nora-1.mp4</code>.
                </p>
              </div>
            )}

            {mediaCheck.rejected.length > 0 && (
              <div className="admin__issues" role="alert">
                <p className="admin__issueshead">
                  ملفات أكبر من الحد وما راح تنرفع — شغّلها على سكربت الضغط أول:
                </p>
                <ul>
                  {mediaCheck.rejected.map((f) => (
                    <li key={f.name}>
                      {f.name} — {humanBytes(f.bytes)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {mediaCheck.oversized.length > 0 && (
              <p className="admin__hidden" role="status">
                {ar(mediaCheck.oversized.length)} مقطع أكبر من 3 ميجا. بيشتغل، بس
                مقطع 15 ثانية مضغوط زين يطلع أقل من ميجا — والفرق يبان على نت
                ضعيف في نص اللعبة.
              </p>
            )}
          </div>
        )}

        {parsed && (
          <div className="admin__preview">
            <p className="admin__previewhead">
              {fileName} — {ar(parsed.rows.length)} سؤالاً صالحاً
            </p>
            <div className="admin__counts">
              <span>100: {ar(parsed.counts[100])}</span>
              <span>300: {ar(parsed.counts[300])}</span>
              <span>500: {ar(parsed.counts[500])}</span>
              <span className="admin__gamespill">تكفي {ar(parsed.games)} مباراة</span>
            </div>

            {parsed.issues.length > 0 && (
              <div className="admin__issues" role="alert">
                <p className="admin__issueshead">
                  {ar(parsed.issues.length)} مشكلة — هذه الصفوف لن تُستورد:
                </p>
                <ul>
                  {parsed.issues.slice(0, 12).map((issue, i) => (
                    <li key={i}>
                      {issue.line > 0 ? `سطر ${ar(issue.line)}: ` : ''}
                      {issue.message}
                    </li>
                  ))}
                </ul>
                {parsed.issues.length > 12 && (
                  <p className="admin__issuesmore">
                    و{ar(parsed.issues.length - 12)} أخرى…
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {summary && summary.errors.length > 0 && (
          <div className="admin__issues" role="alert">
            <p className="admin__issueshead">
              رفضت قاعدة البيانات {ar(summary.errors.length)} صفاً:
            </p>
            <ul>
              {summary.errors.slice(0, 8).map((e, i) => (
                <li key={i}>
                  سطر {ar(e.row_index)}: {e.detail}
                </li>
              ))}
            </ul>
          </div>
        )}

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
        {mediaBlocked && (
          <p className="admin__hint">
            {(mediaCheck?.duplicates.length ?? 0) > 0
              ? 'في ملفات متكرّرة الاسم. غيّر أسماءها واختر المجلد مرة ثانية.'
              : 'في ملفات أكبر من الحد المسموح. اضغطها أول، وبعدها اختر المجلد مرة ثانية.'}
          </p>
        )}
      </div>
    </Card>
  );
}
