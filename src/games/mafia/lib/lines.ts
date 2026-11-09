import type { Phase } from '../types';

/**
 * Everything the narrator says — the BUILT-IN versions.
 *
 * The real lines and recordings are set from the admin panel (الألعاب ←
 * مافيا), and win over these; see assets.ts. These are what plays until
 * something is uploaded.
 *
 * `{name}` is filled in with the player's name.
 */

/** What each line is for, as the admin panel lists them. */
export const LINE_LABELS: Record<string, string> = {
  nightFall: 'بداية الليل',
  mafia: 'المافيا تصحى',
  mafiaSleep: 'المافيا تنام',
  doctor: 'الطبيب يصحى',
  doctorSleep: 'الطبيب ينام',
  detective: 'المحقق يصحى',
  detectiveSleep: 'المحقق ينام',
  dawn: 'الصباح',
  morningKilled: 'الصباح — أحد انقتل',
  morningNone: 'الصباح — ما مات أحد',
  morningSaved: 'الصباح — الطبيب أنقذ أحد',
  discussion: 'وقت النقاش',
  vote: 'وقت التصويت',
  voteOut: 'نتيجة التصويت — أحد طلع',
  voteNone: 'نتيجة التصويت — ما طلع أحد',
  townWins: 'فوز أهل المدينة',
  mafiaWins: 'فوز المافيا',
};
export interface Line {
  text: string;
  audio: string | null;
}

export const LINES = {
  nightFall: { text: 'الجميع يغمض عيونه… الليل جاء', audio: null },
  mafia: { text: 'المافيا تصحى… وتختار ضحيتها', audio: null },
  mafiaSleep: { text: 'المافيا تنام', audio: null },
  doctor: { text: 'الطبيب يصحى… ويختار من ينقذ', audio: null },
  doctorSleep: { text: 'الطبيب ينام', audio: null },
  detective: { text: 'المحقق يصحى… ويختار من يكشف', audio: null },
  detectiveSleep: { text: 'المحقق ينام', audio: null },
  dawn: { text: 'الجميع يفتح عيونه… طلع الصباح', audio: null },
  morningKilled: { text: 'الليلة قُتل {name}', audio: null },
  morningNone: { text: 'ما مات أحد الليلة', audio: null },
  morningSaved: { text: 'المافيا هاجمت {name}… بس الطبيب أنقذه!', audio: null },
  discussion: { text: 'وقت النقاش', audio: null },
  vote: { text: 'وقت التصويت — صوّتوا من جوالاتكم', audio: null },
  voteOut: { text: '{name} طلع من اللعبة', audio: null },
  voteNone: { text: 'ما طلع أحد', audio: null },
  townWins: { text: 'فاز أهل المدينة!', audio: null },
  mafiaWins: { text: 'فازت المافيا!', audio: null },
} satisfies Record<string, Line>;

export type LineId = keyof typeof LINES;

/** The line for what is on screen now, or null for a phase with none. */
export function lineFor(
  phase: Phase,
  extra: {
    killed?: string | null;
    saved?: string | null;
    out?: string | null;
    winner?: 'town' | 'mafia' | null;
  },
): { id: LineId; name: string; text: string } | null {
  let id: LineId | null = null;
  let name = '';
  switch (phase) {
    case 'nightFall':
    case 'mafia':
    case 'mafiaSleep':
    case 'doctor':
    case 'doctorSleep':
    case 'detective':
    case 'detectiveSleep':
    case 'dawn':
    case 'discussion':
    case 'vote':
      id = phase;
      break;
    case 'morning':
      id = extra.killed ? 'morningKilled' : extra.saved ? 'morningSaved' : 'morningNone';
      name = extra.killed ?? extra.saved ?? '';
      break;
    case 'voteResult':
      id = extra.out ? 'voteOut' : 'voteNone';
      name = extra.out ?? '';
      break;
    case 'over':
      id = extra.winner === 'mafia' ? 'mafiaWins' : 'townWins';
      break;
    default:
      return null;
  }
  return { id, name, text: LINES[id].text.replace('{name}', name) };
}
