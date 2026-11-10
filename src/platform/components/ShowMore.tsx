import { ar } from '../lib/arabic';
import './ShowMore.css';

/** How many rows a list on حسابي shows before «عرض المزيد». */
export const LIST_PREVIEW = 3;

const MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

/** e.g. ١٥ أغسطس ٢٠٢٦ */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${ar(d.getDate())} ${MONTHS[d.getMonth()]} ${ar(d.getFullYear())}`;
}

/** «عرض المزيد» / «عرض أقل» under a list, only when there is more. */
export function ShowMore({
  total,
  open,
  onToggle,
}: {
  total: number;
  open: boolean;
  onToggle: () => void;
}) {
  if (total <= LIST_PREVIEW) return null;
  return (
    <button type="button" className="acct-more" onClick={onToggle} aria-expanded={open}>
      {open ? 'عرض أقل' : `عرض المزيد (${ar(total - LIST_PREVIEW)})`}
      <span className={`acct-more__chev${open ? ' is-open' : ''}`} aria-hidden="true">
        ⌄
      </span>
    </button>
  );
}
