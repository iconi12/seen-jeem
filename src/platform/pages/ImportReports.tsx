import type { RefObject } from 'react';
import { ar } from '../lib/arabic';
import { humanBytes, type MediaCheck } from '../lib/questionMedia';
import type { ImportSummary } from '../lib/admin';
import type { ParseResult } from '@games/seen-jeem/lib/questionCsv';

/**
 * The pieces of a question-file upload that both the «فئة جديدة» panel and
 * the «حدّث الأسئلة» panel show: the clip folder picker, what that folder
 * holds against what the sheet asks for, the file preview, and the rows the
 * database refused. One copy, so the two uploads can never disagree about
 * what a problem looks like.
 */

/** The same file picked twice: same name, size and date. Not a clash. */
function fileKey(f: File): string {
  return `${f.name}|${f.size}|${f.lastModified}`;
}

/**
 * The clips, chosen separately from the spreadsheet that names them.
 *
 * Each pick ADDS to what is already chosen, so clips spread over several
 * folders can be gathered one folder at a time. Picking the same file again
 * is ignored; «امسح» starts over.
 */
export function MediaPicker({
  id,
  needed,
  files,
  inputRef,
  onChange,
}: {
  id: string;
  needed: number;
  files: File[];
  inputRef: RefObject<HTMLInputElement>;
  onChange: (files: File[]) => void;
}) {
  function add(picked: FileList | null) {
    const have = new Set(files.map(fileKey));
    const fresh = Array.from(picked ?? []).filter((f) => !have.has(fileKey(f)));
    if (fresh.length > 0) onChange([...files, ...fresh]);
    // Cleared so the same folder can be picked again after «امسح».
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <div className="admin__upload">
      <label className="plabel" htmlFor={id}>
        مجلد المقاطع ({ar(needed)} مقطع مطلوب)
      </label>
      <div className="admin__filerow">
        <input
          id={id}
          ref={inputRef}
          type="file"
          multiple
          accept="video/mp4,video/webm,image/jpeg,image/png,image/webp"
          className="admin__fileinput"
          onChange={(e) => add(e.target.files)}
        />
        <label className="admin__filebtn" htmlFor={id}>
          {files.length ? 'أضف ملفات' : 'اختر الملفات'}
        </label>
        <span className={`admin__filename${files.length ? '' : ' is-empty'}`}>
          {files.length ? `${ar(files.length)} ملف` : 'لم تُختر ملفات بعد'}
        </span>
        {files.length > 0 && (
          <button type="button" className="admin__fileclear" onClick={() => onChange([])}>
            امسح
          </button>
        )}
      </div>
      <div className="admin__hint">
        <p>
          حدّد المقاطع كلها مع صور الواجهة. أسماء الملفات تنطابق مع اللي
          مكتوب في الجدول — والترتيب والمجلدات ما تفرق.
        </p>
        <p>
          تقدر تختار على دفعات: كل مرة تضغط «أضف ملفات» تنضاف للي اخترته قبل
          وما تنمسح.
        </p>
      </div>
    </div>
  );
}

/** Refuse when the server would reject a clip, or two files share a name. */
export function isMediaBlocked(check: MediaCheck | null): boolean {
  return (check?.rejected.length ?? 0) > 0 || (check?.duplicates.length ?? 0) > 0;
}

export function MediaReport({ check, needed }: { check: MediaCheck; needed: number }) {
  return (
    <div className="admin__media">
      <p className="admin__mediahead">
        {ar(check.found.length)} من {ar(needed)} مقطع جاهز
        {check.found.length > 0 && ` — ${humanBytes(check.bytes)}`}
        {check.withPoster > 0 && `، و${ar(check.withPoster)} منها له واجهة`}
      </p>

      {/* The one that cannot be fixed afterwards: import now and the
          question ships with no video at all. */}
      {check.missing.length > 0 && (
        <div className="admin__issues" role="alert">
          <p className="admin__issueshead">
            {ar(check.missing.length)} مقطع مذكور في الجدول وما لقيناه:
          </p>
          <ul>
            {check.missing.slice(0, 10).map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          {check.missing.length > 10 && (
            <p className="admin__issuesmore">و{ar(check.missing.length - 10)} غيرها…</p>
          )}
        </div>
      )}

      {check.duplicates.length > 0 && (
        <div className="admin__issues" role="alert">
          <p className="admin__issueshead">
            ملفات لها نفس الاسم — ما نقدر نعرف أيّها المقصود:
          </p>
          <ul>
            {check.duplicates.slice(0, 10).map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <p className="admin__issuesmore">
            إذا كل واحد من الفريق يرقّم من 1، خلّ كل واحد يبدأ اسم ملفاته
            باسمه — مثلاً <code>saud-1.mp4</code> و<code>nora-1.mp4</code>.
          </p>
        </div>
      )}

      {check.rejected.length > 0 && (
        <div className="admin__issues" role="alert">
          <p className="admin__issueshead">
            ملفات أكبر من الحد وما راح تنرفع — شغّلها على سكربت الضغط أول:
          </p>
          <ul>
            {check.rejected.map((f) => (
              <li key={f.name}>
                {f.name} — {humanBytes(f.bytes)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {check.oversized.length > 0 && (
        <p className="admin__hidden" role="status">
          {ar(check.oversized.length)} مقطع أكبر من 3 ميجا. بيشتغل، بس
          مقطع 15 ثانية مضغوط زين يطلع أقل من ميجا — والفرق يبان على نت
          ضعيف في نص اللعبة.
        </p>
      )}
    </div>
  );
}

export function MediaBlockedHint({ check }: { check: MediaCheck | null }) {
  if (!isMediaBlocked(check)) return null;
  return (
    <p className="admin__hint">
      {(check?.duplicates.length ?? 0) > 0
        ? 'في ملفات متكرّرة الاسم. غيّر أسماءها واختر المجلد مرة ثانية.'
        : 'في ملفات أكبر من الحد المسموح. اضغطها أول، وبعدها اختر المجلد مرة ثانية.'}
    </p>
  );
}

/** What the file holds, and the rows that will not be imported. */
export function ParsePreview({
  parsed,
  heading,
  showGames = true,
}: {
  parsed: ParseResult;
  heading: string;
  /** Off when the rows are additions: on their own they say nothing about games. */
  showGames?: boolean;
}) {
  return (
    <div className="admin__preview">
      <p className="admin__previewhead">{heading}</p>
      <div className="admin__counts">
        <span>100: {ar(parsed.counts[100])}</span>
        <span>300: {ar(parsed.counts[300])}</span>
        <span>500: {ar(parsed.counts[500])}</span>
        {showGames && <span className="admin__gamespill">تكفي {ar(parsed.games)} مباراة</span>}
      </div>

      {(parsed.notApproved ?? 0) > 0 && (
        <p className="admin__hint">
          {ar(parsed.notApproved ?? 0)} سؤال حالته مو <code>approved</code> — تخطّيناه.
        </p>
      )}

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
            <p className="admin__issuesmore">و{ar(parsed.issues.length - 12)} أخرى…</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Rows the database refused, after the press. */
export function DbErrors({ summary }: { summary: ImportSummary | null }) {
  if (!summary || summary.errors.length === 0) return null;
  return (
    <div className="admin__issues" role="alert">
      <p className="admin__issueshead">رفضت قاعدة البيانات {ar(summary.errors.length)} صفاً:</p>
      <ul>
        {summary.errors.slice(0, 8).map((e, i) => (
          <li key={i}>
            سطر {ar(e.row_index)}: {e.detail}
          </li>
        ))}
      </ul>
    </div>
  );
}
