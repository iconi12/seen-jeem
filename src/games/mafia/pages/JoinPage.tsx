import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { Button, TextField } from '@platform/components';
import { ar } from '@platform/lib/arabic';
import { RoomStatusBar } from '@games/huroof/components/RoomStatusBar';
import { useMafiaPlayer } from '../state/useMafiaPlayer';
import { NAME_MAX } from '../state/hostReducer';
import {
  NIGHT_PHASES,
  ROLE_AR,
  ROLE_BLURB,
  SKIP,
  type PrivateView,
  type PublicView,
  type Role,
} from '../types';
import '../mafia.css';

/**
 * A player's phone: a name, a secret role, and — when it is this phone's
 * turn — a list of names to pick from. Players never sign in.
 */
export function JoinPage() {
  const { code = '' } = useParams();
  const p = useMafiaPlayer(code.toUpperCase());
  const night = p.pub ? NIGHT_PHASES.includes(p.pub.phase) : false;

  return (
    <div className={`mf-phone${night ? ' is-night' : ''}`}>
      <RoomStatusBar status={p.status} />
      <div className="mf-phone__body">
        <Body p={p} />
      </div>
    </div>
  );
}

type Player = ReturnType<typeof useMafiaPlayer>;

function Body({ p }: { p: Player }) {
  if (p.join.kind === 'form') return <NameForm onEnter={p.enter} initial={p.name ?? ''} />;
  if (p.join.kind === 'refused') return <Refused reason={p.join.reason} onBack={p.backToForm} />;
  if (p.join.kind === 'joining' || !p.pub || !p.priv) {
    return <Wait title="جاري الدخول…" />;
  }
  return <Game pub={p.pub} priv={p.priv} name={p.name ?? ''} act={p.act} />;
}

function NameForm({ onEnter, initial }: { onEnter: (n: string) => void; initial: string }) {
  const [name, setName] = useState(initial);
  const ok = name.trim().length > 0 && name.trim().length <= NAME_MAX;
  return (
    <form
      className="mf-pcard"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onEnter(name);
      }}
    >
      <h1 className="mf-h1">مافيا</h1>
      <p className="mf-sub">اكتب اسمك عشان يعرفك الباقين.</p>
      <TextField
        label="اسمك"
        value={name}
        maxLength={NAME_MAX}
        autoFocus
        onChange={(e) => setName(e.target.value)}
      />
      <Button type="submit" size="lg" block disabled={!ok}>
        ادخل
      </Button>
    </form>
  );
}

const REFUSED: Record<string, string> = {
  taken: 'هذا الاسم مأخوذ. اختر اسم ثاني.',
  started: 'اللعبة بدأت. انتظر الجولة الجاية.',
  full: 'الغرفة مليانة.',
  badName: 'اكتب اسم صحيح.',
  removed: 'طلّعك المضيف من الغرفة. تقدر تدخل من جديد.',
  timeout: 'ما ردّت الشاشة الرئيسية. تأكد إنها مفتوحة وجرّب مرة ثانية.',
};

function Refused({ reason, onBack }: { reason: string; onBack: () => void }) {
  return (
    <div className="mf-pcard">
      <h1 className="mf-h2">ما قدرت تدخل</h1>
      <p className="mf-sub">{REFUSED[reason] ?? REFUSED.taken}</p>
      <Button size="lg" block onClick={onBack}>
        رجوع
      </Button>
    </div>
  );
}

function Wait({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mf-pcard mf-pcard--center">
      <span className="mf-spin" aria-hidden="true" />
      <h1 className="mf-h2">{title}</h1>
      {children}
    </div>
  );
}

/* ── In the room ─────────────────────────── */

function Game({
  pub,
  priv,
  name,
  act,
}: {
  pub: PublicView;
  priv: PrivateView;
  name: string;
  act: Player['act'];
}) {
  const phase = pub.phase;

  if (phase === 'lobby') {
    return (
      <Wait title={`أهلاً ${name}`}>
        <p className="mf-sub">
          دخلت. ننتظر المضيف يوزّع الأدوار — في الغرفة {ar(pub.players.length)} لاعبين.
        </p>
      </Wait>
    );
  }

  if (phase === 'roles') {
    return (
      <div className="mf-pcard">
        <RoleCard
          role={priv.role}
          teammates={priv.teammates}
          image={priv.cardImage}
          back={priv.cardBack}
          startHidden
        />
        {priv.ready ? (
          <p className="mf-sub mf-center">✓ جاهز — ننتظر الباقين</p>
        ) : (
          <Button size="lg" block onClick={() => void act({ t: 'ready' })}>
            جاهز
          </Button>
        )}
      </div>
    );
  }

  if (phase === 'over') return <Over pub={pub} priv={priv} />;

  if (!priv.alive) {
    return (
      <div className="mf-pcard mf-pcard--center">
        <span className="mf-big" aria-hidden="true">
          ☠
        </span>
        <h1 className="mf-h2">خرجت من اللعبة</h1>
        <p className="mf-sub">لا تتكلم ولا تلمّح. تابع بصمت لين تخلص اللعبة.</p>
      </div>
    );
  }

  if (NIGHT_PHASES.includes(phase)) {
    if (priv.task) return <Task priv={priv} act={act} />;
    return (
      <div className="mf-pcard mf-pcard--center mf-sleep">
        <span className="mf-big" aria-hidden="true">
          ☾
        </span>
        <h1 className="mf-h2">الليل… غمّض عيونك</h1>
        <p className="mf-sub">جوالك بيصحّيك إذا جا دورك.</p>
      </div>
    );
  }

  if (phase === 'vote') {
    return priv.task ? <Task priv={priv} act={act} /> : <Wait title="التصويت" />;
  }

  return (
    <div className="mf-pcard mf-pcard--center">
      {phase === 'dawn' && <h1 className="mf-h2">طلع الصباح — افتح عيونك</h1>}
      {phase === 'morning' && (
        <h1 className="mf-h2">
          {pub.lastKilledName
            ? `الليلة قُتل ${pub.lastKilledName}`
            : pub.lastSavedName
              ? `المافيا هاجمت ${pub.lastSavedName}… بس الطبيب أنقذه!`
              : 'ما مات أحد الليلة'}
        </h1>
      )}
      {phase === 'discussion' && (
        <>
          <h1 className="mf-h2">وقت النقاش</h1>
          <p className="mf-pclock" dir="ltr">
            {Math.floor(pub.left / 60)}:{String(pub.left % 60).padStart(2, '0')}
          </p>
          <SkipDiscussion pub={pub} priv={priv} act={act} />
        </>
      )}
      {phase === 'voteResult' && (
        <h1 className="mf-h2">
          {pub.voteOut?.name ? `${pub.voteOut.name} طلع من اللعبة` : 'ما طلع أحد'}
        </h1>
      )}
      <RolePeek priv={priv} />
    </div>
  );
}

/**
 * «تخطَّ النقاش». The discussion ends early only when everyone still in the
 * game has pressed it; pressing again takes it back.
 */
function SkipDiscussion({
  pub,
  priv,
  act,
}: {
  pub: PublicView;
  priv: PrivateView;
  act: Player['act'];
}) {
  const alive = pub.players.filter((x) => x.alive);
  const pressed = alive.filter((x) => x.skipped).length;
  return (
    <div className="mf-skipbox">
      <Button
        size="lg"
        block
        variant={priv.skipped ? 'secondary' : 'primary'}
        onClick={() => void act({ t: 'skip' })}
      >
        {priv.skipped ? 'تراجع — أبي نكمّل النقاش' : 'تخطَّ النقاش'}
      </Button>
      <p className="mf-muted">
        ضغطوا {ar(pressed)} من {ar(alive.length)} — يتخطّى إذا ضغط الكل
      </p>
    </div>
  );
}

const TASK_TITLE = {
  mafia: 'من تبون تقتلون؟',
  doctor: 'من تبي تنقذ؟',
  detective: 'من تبي تكشف؟',
  vote: 'صوّت: من تشك فيه؟',
} as const;

function Task({ priv, act }: { priv: PrivateView; act: Player['act'] }) {
  const task = priv.task;
  if (!task) return null;

  // The detective's answer, once they have picked.
  if (task.kind === 'detective' && task.picked) {
    const r = priv.detectiveLog?.[0];
    return (
      <div className="mf-pcard mf-pcard--center">
        <p className="mf-sub">النتيجة</p>
        <h1 className={`mf-verdict${r?.isMafia ? ' is-mafia' : ''}`}>
          <bdi>{r?.name}</bdi> {r?.isMafia ? 'مافيا!' : 'مو مافيا'}
        </h1>
        <Button size="lg" block onClick={() => void act({ t: 'done' })}>
          تمام
        </Button>
      </div>
    );
  }

  const pick = (target: string) =>
    void act(task.kind === 'vote' ? { t: 'vote', target } : { t: 'pick', target });

  return (
    <div className="mf-pcard">
      <h1 className="mf-h2">{TASK_TITLE[task.kind]}</h1>

      {task.kind === 'mafia' && task.teamPicks && task.teamPicks.length > 0 && (
        <ul className="mf-team">
          {task.teamPicks.map((t) => (
            <li key={t.name}>
              <bdi>{t.name}</bdi>: {t.target ? <bdi>{t.target}</bdi> : 'ما اختار'}
            </li>
          ))}
          <li className="mf-muted">لازم كلكم تختارون نفس الشخص.</li>
        </ul>
      )}
      {task.kind === 'doctor' && (
        <p className="mf-muted">تقدر تنقذ نفسك {ar(priv.doctorSelfLeft ?? 0)} مرة بعد.</p>
      )}

      <div className="mf-picks">
        {task.options.map((o) => (
          <button
            key={o.id}
            type="button"
            className={`mf-pick${task.picked === o.id ? ' is-on' : ''}`}
            onClick={() => pick(o.id)}
          >
            <bdi>{o.name}</bdi>
          </button>
        ))}
        {task.allowSkip && (
          <button
            type="button"
            className={`mf-pick mf-pick--skip${task.picked === SKIP ? ' is-on' : ''}`}
            onClick={() => pick(SKIP)}
          >
            تخطّي — ما أصوّت على أحد
          </button>
        )}
      </div>

      {task.picked && task.kind === 'vote' && (
        <p className="mf-muted mf-center">تقدر تغيّر صوتك لين يقفل التصويت.</p>
      )}
    </div>
  );
}

/**
 * The role card. With pictures uploaded in the admin panel, the face is the
 * role's card and the hidden side is the card back; without them, a plain
 * card with the role's name.
 */
function RoleCard({
  role,
  teammates,
  image,
  back,
  startHidden = false,
}: {
  role: Role | null;
  teammates: string[];
  image?: string | null;
  back?: string | null;
  startHidden?: boolean;
}) {
  const [shown, setShown] = useState(!startHidden);
  if (!role) return null;
  const art = shown ? image : back;
  return (
    <div className="mf-rolewrap">
      {/* Above the card, not on it, so the picture gets the whole card. */}
      <p className="mf-role__hint">
        {shown
          ? 'اضغط على البطاقة عشان تخفيها'
          : 'اضغط على البطاقة عشان تشوف دورك — لا تخلّي أحد يشوف'}
      </p>

      {/* One colour for every role, face up or down: a red or green glow
          on a face would tell the people beside you what you are. */}
      <button
        type="button"
        className={`mf-role${shown ? ' is-shown' : ''}${art ? ' has-art' : ''}`}
        aria-label={shown ? `دورك: ${ROLE_AR[role]}` : 'بطاقة دورك، مقلوبة'}
        onClick={() => setShown((v) => !v)}
      >
        {art ? (
          <img className="mf-role__art" src={art} alt="" key={art} />
        ) : shown ? (
          <>
            <span className="mf-role__label">دورك</span>
            <span className="mf-role__name">{ROLE_AR[role]}</span>
            <span className="mf-role__blurb">{ROLE_BLURB[role]}</span>
          </>
        ) : (
          <span className="mf-role__name">؟</span>
        )}
      </button>

      {shown && teammates.length > 0 && (
        <p className="mf-role__team">
          فريقك: {teammates.map((t, i) => <bdi key={i}>{(i ? '، ' : '') + t}</bdi>)}
        </p>
      )}
    </div>
  );
}

/** A small «دوري» button for the day, in case someone forgets. */
function RolePeek({ priv }: { priv: PrivateView }) {
  const [open, setOpen] = useState(false);
  if (!priv.role) return null;
  return open ? (
    <div className="mf-peek">
      <RoleCard
        role={priv.role}
        teammates={priv.teammates}
        image={priv.cardImage}
        back={priv.cardBack}
      />
      <button type="button" className="mf-linkbtn" onClick={() => setOpen(false)}>
        سكّر
      </button>
    </div>
  ) : (
    <button type="button" className="mf-linkbtn" onClick={() => setOpen(true)}>
      نسيت دوري؟
    </button>
  );
}

function Over({ pub, priv }: { pub: PublicView; priv: PrivateView }) {
  const won =
    priv.role && pub.winner
      ? (priv.role === 'mafia') === (pub.winner === 'mafia')
      : false;
  return (
    <div className="mf-pcard">
      <h1 className="mf-h1 mf-center">{pub.winner === 'mafia' ? 'فازت المافيا!' : 'فاز أهل المدينة!'}</h1>
      <p className={`mf-sub mf-center mf-result${won ? ' is-won' : ''}`}>
        {won ? 'فزت 🎉' : 'خسرت'} — كنت {priv.role ? ROLE_AR[priv.role] : ''}
      </p>
      <ul className="mf-reveal mf-reveal--phone">
        {(pub.reveal ?? []).map((r) => (
          <li key={r.name} className={`mf-reveal__item is-${r.role}${r.alive ? '' : ' is-dead'}`}>
            <bdi className="mf-reveal__name">{r.name}</bdi>
            <span className="mf-reveal__role">{ROLE_AR[r.role]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
