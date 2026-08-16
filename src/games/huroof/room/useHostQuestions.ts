import { useEffect, useMemo, useRef, useState } from 'react';
import { HuroofError, hostCell, hostSeen, type HostQuestion } from '../lib/api';
import { buildBank } from '../lib/bank';
import { isSupabaseConfigured } from '@platform/lib/supabase';
import type { Cell } from '../types';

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
  questions: HostQuestion[];
  loading: boolean;
  /** Arabic, ready to show. */
  error: string | null;
  /** Records a question as played. Safe to call more than once. */
  markSeen: (questionId: string) => void;
}

export function useHostQuestions(
  hostToken: string,
  hex: number | null,
  cell: Cell | null,
): HostQuestions {
  const [questions, setQuestions] = useState<HostQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Demo only, and only built when there is no database to ask.
  const demo = useMemo(() => (isSupabaseConfigured ? null : buildBank()), []);

  // Recording is fire-and-forget, so remember what has already been sent
  // rather than asking the server to absorb the same row repeatedly.
  const recorded = useRef(new Set<string>());

  useEffect(() => {
    if (hex === null) {
      setQuestions([]);
      setError(null);
      setLoading(false);
      return;
    }

    if (demo) {
      setQuestions(
        (cell?.questionIds ?? []).flatMap((id) => {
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
  }, [hostToken, hex, cell, demo]);

  const markSeen = useMemo(
    () => (questionId: string) => {
      if (demo || recorded.current.has(questionId)) return;
      recorded.current.add(questionId);
      // Deliberately not awaited and deliberately not surfaced: failing to
      // record history must never stop the game in the room.
      void hostSeen(hostToken, questionId).catch(() => {
        recorded.current.delete(questionId);
      });
    },
    [demo, hostToken],
  );

  return { questions, loading, error, markSeen };
}
