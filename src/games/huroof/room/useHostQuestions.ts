import { useEffect, useMemo, useRef, useState } from 'react';
import { HuroofError, hostCell, hostMore, hostSeen, type HostQuestion } from '../lib/api';
import { buildBank } from '../lib/bank';
import { isSupabaseConfigured } from '@platform/lib/supabase';
import type { Cell } from '../types';
import { HOST_PAGE_SIZE, clampPage, needsFetch, pageCount, pageSlice } from '../lib/paging';

/**
 * The host phone's questions for whichever hexagon is open.
 *
 * Two sources sit behind one shape. With a project configured it fetches
 * from `huroof_host_cell`, the only call in the app that returns an answer
 * and one that will not answer at all without the room token. With no
 * project it reads the candidates that travelled with the board — fine for a
 * demo on one machine, and never used in production.
 *
 * Note this keys off the project, not off `?transport=local`: that flag only
 * moves the room's messaging onto BroadcastChannel, and must not also swap
 * the bank, or the database path would go untested behind it.
 *
 * Fetching per hexagon rather than up front is deliberate: a phone that is
 * put down mid-game has one hexagon's answers in memory, not twenty-five.
 */
export interface HostQuestions {
  /** The CURRENT PAGE, not everything loaded. Ten at a time. */
  questions: HostQuestion[];
  loading: boolean;
  /** Arabic, ready to show. */
  error: string | null;
  /** Records a question as played. Safe to call more than once. */
  markSeen: (questionId: string) => void;

  /* ── Paging ──────────────────────────────
     «التالي» turns a page rather than growing the list. Appending its ten
     to the ten already there left a host scrolling thirty questions on a
     phone hunting for the one they were half-way through reading. */

  /** 0-based. */
  page: number;
  pageCount: number;
  /** Forward a page, fetching another ten only if that page does not exist. */
  next: () => void;
  /** Back a page. Never fetches — those questions are already here. */
  prev: () => void;
  canPrev: boolean;
  canNext: boolean;
  moreLoading: boolean;
  /**
   * Anything that went wrong in the background: a failed «التالي», or a
   * reveal that could not be recorded.
   *
   * Recording used to be swallowed by a bare `.catch()`. That is how a
   * broken grant or an expired token looked like nothing at all — every
   * reveal went into the void, the same questions came back next game, and
   * there was no way to tell from the room that anything had happened.
   */
  notice: string | null;
  dismissNotice: () => void;
}

export function useHostQuestions(
  hostToken: string,
  hex: number | null,
  cell: Cell | null,
): HostQuestions {
  const [questions, setQuestions] = useState<HostQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moreLoading, setMoreLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  /**
   * The letter has nothing left. Remembered so «التالي» can be disabled on
   * the last page instead of asking the server the same question over and
   * over and telling the host «ما بقي أسئلة» each time.
   */
  const [exhausted, setExhausted] = useState(false);

  // Demo only, and only built when there is no database to ask.
  const demo = useMemo(() => (isSupabaseConfigured ? null : buildBank()), []);

  // Recording is fire-and-forget, so remember what has already been sent
  // rather than asking the server to absorb the same row repeatedly.
  const recorded = useRef(new Set<string>());

  /**
   * The cell's identity is NOT a dependency — its contents are.
   *
   * `cell` is `snapshot.state.cells[hex]`, and every snapshot arrives from
   * the room channel freshly deserialised, so that object is new on every
   * broadcast even when nothing about the hexagon changed. Depending on it
   * refetched the whole shortlist on:
   *
   *   • each `hello` retry during the join handshake — one every 1.5s for
   *     the first fifteen seconds, so about ten fetches before the host has
   *     touched anything;
   *   • every buzz, because a buzz changes the main screen's snapshot;
   *   • every «إعادة الجرس», for the same reason.
   *
   * Each refetch dropped the list, showed «جاري جلب الأسئلة…», and put the
   * host back on question one — mid-round, while somebody was answering.
   * Keying off the ids means the effect runs when the hexagon actually
   * changes and at no other time.
   */
  const idsKey = (cell?.questionIds ?? []).join(',');

  useEffect(() => {
    if (hex === null) {
      setQuestions([]);
      setError(null);
      setLoading(false);
      return;
    }

    if (demo) {
      const ids = idsKey ? idsKey.split(',') : [];
      setQuestions(
        ids.flatMap((id) => {
          const q = demo.byId.get(id);
          return q ? [{ id, textAr: q.textAr, answerAr: q.answerAr, isRepeat: false }] : [];
        }),
      );
      setError(null);
      setLoading(false);
      return;
    }

    // A stale response must never overwrite a fresh one: the host can tap a
    // second hexagon while the first request is still in flight, and the
    // wrong answers on a host phone are worse than none.
    let live = true;
    setLoading(true);
    setError(null);

    hostCell(hostToken, hex)
      .then((rows) => {
        if (!live) return;
        setQuestions(rows);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (!live) return;
        setQuestions([]);
        setError(e instanceof HuroofError ? e.arabic : 'تعذّر جلب الأسئلة.');
        setLoading(false);
      });

    return () => {
      live = false;
    };
  }, [hostToken, hex, idsKey, demo]);

  // A new hexagon is a fresh list: back to the first page, nothing
  // complained about, and the bank is not known to be empty.
  useEffect(() => {
    setNotice(null);
    setPage(0);
    setExhausted(false);
  }, [hex]);

  const markSeen = useMemo(
    () => (questionId: string) => {
      if (demo || recorded.current.has(questionId)) return;
      recorded.current.add(questionId);
      // Not awaited: failing to record history must never stop the game in
      // the room. It IS reported, though — see below.
      void hostSeen(hostToken, questionId).catch((e: unknown) => {
        recorded.current.delete(questionId);
        // This used to be a bare `.catch()` that swallowed everything. A
        // reveal that is not recorded is precisely why the same question
        // comes back next game, and silence made that impossible to notice
        // from the room, let alone diagnose. It still never blocks anyone —
        // it is a line of text the host can dismiss.
        setNotice(
          e instanceof HuroofError
            ? `ما انحفظ إن السؤال انعرض: ${e.arabic}`
            : 'ما انحفظ إن السؤال انعرض — ممكن يتكرر في لعبة جاية.',
        );
      });
    },
    [demo, hostToken],
  );

  /**
   * «التالي» — ten more for this hexagon.
   *
   * The new ones are APPENDED to what is on screen rather than replacing it:
   * the host may have been mid-way through reading one of the originals, and
   * a list that empties itself under them is the same interruption the
   * refetch bug used to cause.
   */
  /**
   * Forward one page.
   *
   * The fetch is an implementation detail of turning the page: a page that
   * is already here is shown at once and costs nothing — no request, and no
   * further ten questions marked as shown, which is what flicking back and
   * forth would otherwise do to the bank.
   */
  const hexRef = useRef(hex);
  hexRef.current = hex;

  const next = useMemo(
    () => () => {
      if (hex === null || moreLoading) return;
      const target = page + 1;

      if (!needsFetch(questions.length, target)) {
        setNotice(null);
        setPage(target);
        return;
      }
      // Demo mode has whatever travelled with the board and no server to
      // ask, so there is no page beyond what is here.
      if (demo || exhausted) return;

      setMoreLoading(true);
      setNotice(null);
      const asked = hex;
      hostMore(hostToken, hex)
        .then((rows) => {
          setMoreLoading(false);
          // A slow answer for a letter that has since closed belongs to
          // nobody — adding it would put another letter's answers in front
          // of the host.
          if (hexRef.current !== asked) return;
          if (!rows.length) {
            setExhausted(true);
            setNotice('ما بقي أسئلة جديدة لهذا الحرف.');
            return;
          }
          // Guard against a double tap landing the same rows twice.
          setQuestions((current) => {
            const have = new Set(current.map((q) => q.id));
            return [...current, ...rows.filter((r) => !have.has(r.id))];
          });
          setPage(target);
        })
        .catch((e: unknown) => {
          setMoreLoading(false);
          setNotice(e instanceof HuroofError ? e.arabic : 'تعذّر جلب أسئلة جديدة.');
        });
    },
    [demo, exhausted, hex, hostToken, moreLoading, page, questions.length],
  );

  const prev = useMemo(
    () => () => {
      setNotice(null);
      setPage((p) => Math.max(0, p - 1));
    },
    [],
  );

  const dismissNotice = useMemo(() => () => setNotice(null), []);

  // A refetch can shrink the list under a page the host is standing on —
  // reopening the same hexagon re-reads the board — so the page is clamped
  // rather than trusted.
  const total = questions.length;
  const pages = pageCount(total, HOST_PAGE_SIZE);
  const safePage = clampPage(page, total, HOST_PAGE_SIZE);

  return {
    questions: pageSlice(questions, safePage, HOST_PAGE_SIZE),
    loading,
    error,
    markSeen,
    page: safePage,
    pageCount: pages,
    next,
    prev,
    canPrev: safePage > 0,
    // There is a next page if one is already loaded, or if the server has
    // not yet told us the letter is empty.
    canNext: safePage + 1 < pages || (!demo && !exhausted),
    moreLoading,
    notice,
    dismissNotice,
  };
}
