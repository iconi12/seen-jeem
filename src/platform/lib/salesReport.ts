/**
 * The sales report, shaped for the screen and for Excel.
 *
 * Everything here is pure — no fetching, no DOM — so the arithmetic the
 * admin will make decisions on is tested, not trusted.
 */

import { ar } from './arabic';
import type { SalesPackage, SalesReport } from './admin';
import type { CellInput, Sheet } from './xlsx';

export const MONTHS_AR = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
] as const;

/** YYYY-MM-01 for the month holding `d`, in Riyadh. */
export function monthOf(d: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${y}-${m}-01`;
}

/** «2026-09-01» → «2026-10-01» (or back, with −1). */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + by;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return `${ny}-${String(nm).padStart(2, '0')}-01`;
}

/** «سبتمبر ٢٠٢٦» on screen, «سبتمبر 2026» in a spreadsheet. */
export function monthLabel(month: string, digits: 'ar' | 'latin' = 'ar'): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const name = MONTHS_AR[m - 1] ?? '';
  return `${name} ${digits === 'ar' ? ar(y) : y}`;
}

export function gamesWord(n: number): string {
  return n === 1 ? 'لعبة' : n === 2 ? 'لعبتان' : 'ألعاب';
}

/** «٥ ألعاب — الأكثر طلباً». */
export function packageLabel(p: Pick<SalesPackage, 'games' | 'badge'>, digits: 'ar' | 'latin' = 'ar'): string {
  const n = digits === 'ar' ? ar(p.games) : String(p.games);
  return `${n} ${gamesWord(p.games)}${p.badge ? ` — ${p.badge}` : ''}`;
}

/**
 * Change against last month, as a fraction (0.25 = +25%). Null when last
 * month was zero: «+∞٪» is not a number anybody can use, and «جديد» is
 * what it actually means.
 */
export function change(now: number, before: number): number | null {
  if (!before) return null;
  return (now - before) / before;
}

/** The best seller by packages sold, revenue breaking a tie. */
export function bestSeller(report: SalesReport): SalesPackage | null {
  if (report.packages.length === 0) return null;
  return [...report.packages].sort(
    (a, b) => b.units - a.units || b.revenue - a.revenue || a.games - b.games,
  )[0]!;
}

/** Share of the month's revenue, 0..1. */
export function share(part: number, whole: number): number {
  return whole > 0 ? part / whole : 0;
}

/** «2026-09-14 13:22», Riyadh wall clock, for the spreadsheet. */
export function riyadhDateTime(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}

export const PROVIDER_AR: Record<string, string> = {
  moyasar: 'بطاقة / Apple Pay / Samsung Pay',
  coupon: 'كود 100% (بلا دفع)',
  '—': 'غير محدّد',
};

/** The card scheme, as Moyasar names it, in the words on the card. */
export const SCHEME_AR: Record<string, string> = {
  mada: 'مدى',
  visa: 'Visa',
  master: 'Mastercard',
  amex: 'American Express',
  unionpay: 'UnionPay',
  stcpay: 'STC Pay',
  creditcard: 'بطاقة',
  applepay: 'Apple Pay',
  samsungpay: 'Samsung Pay',
  '—': 'غير معروفة بعد',
};

/** «مدى», or the name as it came when it is one we have no word for. */
export function schemeLabel(scheme: string | null | undefined): string {
  if (!scheme) return SCHEME_AR['—']!;
  return SCHEME_AR[scheme] ?? scheme;
}

/**
 * Whether the report carries the payment company's fees at all. It does
 * once payment-fees-apply.sql has been run; before that the net is not
 * shown anywhere, rather than shown equal to the income.
 */
export function hasFees(r: SalesReport): boolean {
  return typeof r.summary.net === 'number' && typeof r.summary.fees === 'number';
}

export function reportFileName(month: string): string {
  return `تقرير-المبيعات-${month.slice(0, 7)}.xlsx`;
}

/* ── The workbook ─────────────────────────────────────────── */

const H = (v: string): CellInput => ({ v, s: 'head' });
const MONEY = (v: number): CellInput => ({ v, s: 'money' });
const INT = (v: number): CellInput => ({ v, s: 'int' });
const PCT = (v: number | null): CellInput => (v === null ? { v: 'جديد' } : { v, s: 'pct' });
const B = (v: string): CellInput => ({ v, s: 'bold' });

export function reportSheets(r: SalesReport): Sheet[] {
  const s = r.summary;
  const p = r.previous;
  const cur = r.currency;
  const best = bestSeller(r);
  const month = monthLabel(r.month, 'latin');
  const prevMonth = monthLabel(p.month, 'latin');

  /* الملخص */
  const summary: CellInput[][] = [
    [{ v: `تقرير المبيعات — ${month}`, s: 'title' }],
    [
      {
        v: `من 1 ${month} إلى 1 ${monthLabel(shiftMonth(r.month, 1), 'latin')}، بتوقيت الرياض. المبالغ بـ${cur}، والدخل هو المدفوع فعلاً.`,
        s: 'note',
      },
    ],
    [],
    [H('البند'), H(month), H(prevMonth), H('التغيّر')],
    [B('الدخل'), { v: s.revenue, s: 'boldMoney' }, MONEY(p.revenue), PCT(change(s.revenue, p.revenue))],
    ['الطلبات المدفوعة', INT(s.orders), INT(p.orders), PCT(change(s.orders, p.orders))],
    ['الباقات المباعة', INT(s.units), INT(p.units), PCT(change(s.units, p.units))],
    ['الألعاب المباعة', INT(s.games), INT(p.games), PCT(change(s.games, p.games))],
    ['المشترون', INT(s.buyers), INT(p.buyers), PCT(change(s.buyers, p.buyers))],
    ['منهم أول مرة يشترون', INT(s.new_buyers)],
    ['متوسط الطلب', MONEY(s.avg_order)],
    [],
    [H('الخصومات'), H('المبلغ')],
    ['قبل أي خصم', MONEY(s.gross)],
    ['خصم العروض', MONEY(s.sale_discount)],
    ['خصم الأكواد', MONEY(s.coupon_discount)],
    [B('بعد الخصومات = الدخل'), { v: s.revenue, s: 'boldMoney' }],
    ...(hasFees(r)
      ? ([
          ['رسوم ميسر (شاملة الضريبة)', MONEY(s.fees ?? 0)],
          [B('الصافي = الدخل − رسوم ميسر'), { v: s.net ?? 0, s: 'boldMoney' }],
          ...((s.fee_missing ?? 0) > 0
            ? ([
                [
                  {
                    v: `${s.fee_missing} طلب مدفوع ما انعرفت رسومه بعد، فالصافي الحقيقي أقل من هذا الرقم.`,
                    s: 'note',
                  },
                ],
              ] as CellInput[][])
            : []),
        ] as CellInput[][])
      : []),
    ['طلبات استخدمت كود', INT(s.coupon_orders)],
    ['طلبات مجانية بالكامل (كود 100%)', INT(s.free_orders)],
    [],
    [H('السلال اللي انفتحت هذا الشهر'), H('العدد')],
    ['وصلت لصفحة الدفع', INT(s.opened)],
    ['انْدفعت', INT(s.opened_paid)],
    ['ما انْدفعت بعد', INT(s.pending)],
    ['قيمة اللي ما انْدفع', MONEY(s.pending_value)],
    ['فشلت أو انلغت', INT(s.failed)],
    ['نسبة إتمام الدفع', s.opened > 0 ? { v: s.opened_paid / s.opened, s: 'pct' } : '—'],
    [],
    [H('الأكثر مبيعاً'), H('الباقات'), H('الدخل')],
    best
      ? [B(packageLabel(best, 'latin')), INT(best.units), MONEY(best.revenue)]
      : ['ما فيه مبيعات هذا الشهر'],
  ];

  if (r.providers.length > 0) {
    summary.push([], [H('طريقة الدفع'), H('الطلبات'), H('الدخل')]);
    for (const pr of r.providers) {
      summary.push([PROVIDER_AR[pr.provider] ?? pr.provider, INT(pr.orders), MONEY(pr.revenue)]);
    }
  }

  if (hasFees(r) && (r.schemes?.length ?? 0) > 0) {
    summary.push([], [H('البطاقة'), H('الطلبات'), H('الدخل'), H('رسوم ميسر')]);
    for (const sc of r.schemes ?? []) {
      summary.push([schemeLabel(sc.scheme), INT(sc.orders), MONEY(sc.revenue), MONEY(sc.fees)]);
    }
  }

  /* الباقات */
  const pkgRows: CellInput[][] = [
    [
      H('الباقة'),
      H('سعرها الحالي'),
      H('عدد المبيع'),
      H('عدد الطلبات'),
      H('الألعاب'),
      H('قبل الكوبون'),
      H('الدخل'),
      H('من الدخل'),
    ],
  ];
  for (const k of r.packages) {
    pkgRows.push([
      packageLabel(k, 'latin'),
      k.price_now === null ? '—' : MONEY(k.price_now),
      INT(k.units),
      INT(k.orders),
      INT(k.games_sold),
      MONEY(k.gross),
      MONEY(k.revenue),
      { v: share(k.revenue, s.revenue), s: 'pct' },
    ]);
  }
  pkgRows.push([
    B('المجموع'),
    '',
    { v: sum(r.packages, 'units'), s: 'boldInt' },
    '',
    { v: sum(r.packages, 'games_sold'), s: 'boldInt' },
    { v: sum(r.packages, 'gross'), s: 'boldMoney' },
    { v: sum(r.packages, 'revenue'), s: 'boldMoney' },
    '',
  ]);
  pkgRows.push([], [
    {
      v: 'الدخل = سعر الباقة بعد خصم الكوبون. الكوبون ينحسب على الطلب كامل، فينوزّع على باقاته بنسبة سعر كل وحدة.',
      s: 'note',
    },
  ]);

  /* الأيام */
  const dayRows: CellInput[][] = [[H('التاريخ'), H('الطلبات'), H('الألعاب'), H('الدخل')]];
  for (const d of r.daily) dayRows.push([d.day, INT(d.orders), INT(d.games), MONEY(d.revenue)]);
  dayRows.push([
    B('المجموع'),
    { v: sum(r.daily, 'orders'), s: 'boldInt' },
    { v: sum(r.daily, 'games'), s: 'boldInt' },
    { v: sum(r.daily, 'revenue'), s: 'boldMoney' },
  ]);

  /* الأكواد */
  const couponRows: CellInput[][] = [[H('الكود'), H('مرات الاستخدام'), H('الخصم'), H('الدخل')]];
  if (r.coupons.length === 0) {
    couponRows.push([{ v: 'ما استُخدم أي كود هذا الشهر.', s: 'note' }]);
  } else {
    for (const c of r.coupons) couponRows.push([c.code, INT(c.uses), MONEY(c.discount), MONEY(c.revenue)]);
    couponRows.push([
      B('المجموع'),
      { v: sum(r.coupons, 'uses'), s: 'boldInt' },
      { v: sum(r.coupons, 'discount'), s: 'boldMoney' },
      { v: sum(r.coupons, 'revenue'), s: 'boldMoney' },
    ]);
  }

  /* الطلبات */
  const withFees = hasFees(r);
  const orderRows: CellInput[][] = [
    [
      H('التاريخ والوقت'),
      H('العميل'),
      H('الباقات'),
      H('الألعاب'),
      H('قبل الخصم'),
      H('خصم العروض'),
      H('خصم الكود'),
      H('المدفوع'),
      H('الكود'),
      H('طريقة الدفع'),
      H('رقم العملية'),
      ...(withFees ? [H('البطاقة'), H('رسوم ميسر'), H('الصافي')] : []),
    ],
  ];
  for (const o of r.orders) {
    orderRows.push([
      riyadhDateTime(o.at),
      o.email ?? '—',
      o.items ?? '—',
      INT(o.games),
      MONEY(o.subtotal + o.sale),
      MONEY(o.sale),
      MONEY(o.discount),
      MONEY(o.total),
      o.coupon ?? '',
      o.provider ? (PROVIDER_AR[o.provider] ?? o.provider) : '',
      o.payment_ref ?? '',
      ...(withFees
        ? [
            o.total > 0 ? schemeLabel(o.scheme ?? o.method) : '',
            typeof o.fee === 'number' ? MONEY(o.fee) : o.total > 0 ? 'غير معروفة بعد' : MONEY(0),
            MONEY(Math.round((o.total - (o.fee ?? 0)) * 100) / 100),
          ]
        : []),
    ]);
  }
  orderRows.push([
    B(`المجموع — عدد الطلبات ${r.orders.length}`),
    '',
    '',
    { v: sum(r.orders, 'games'), s: 'boldInt' },
    { v: r.orders.reduce((n, o) => n + o.subtotal + o.sale, 0), s: 'boldMoney' },
    { v: sum(r.orders, 'sale'), s: 'boldMoney' },
    { v: sum(r.orders, 'discount'), s: 'boldMoney' },
    { v: sum(r.orders, 'total'), s: 'boldMoney' },
    ...(withFees
      ? ([
          '',
          '',
          '',
          '',
          { v: s.fees ?? 0, s: 'boldMoney' },
          { v: s.net ?? 0, s: 'boldMoney' },
        ] as CellInput[])
      : []),
  ]);

  return [
    { name: 'الملخص', rows: summary, widths: [34, 18, 18, 12] },
    { name: 'الباقات', rows: pkgRows, widths: [28, 14, 12, 12, 10, 14, 14, 11], freezeRows: 1 },
    { name: 'الأيام', rows: dayRows, widths: [14, 10, 10, 14], freezeRows: 1 },
    { name: 'الأكواد', rows: couponRows, widths: [18, 16, 14, 14], freezeRows: 1 },
    {
      name: 'الطلبات',
      rows: orderRows,
      widths: [18, 28, 20, 9, 12, 12, 12, 12, 12, 28, 26, ...(withFees ? [16, 12, 12] : [])],
      freezeRows: 1,
    },
  ];
}

/** Sum of a numeric field, rounded to halalas so 0.1 + 0.2 stays 0.3. */
function sum<T>(rows: readonly T[], key: keyof T): number {
  const total = rows.reduce((n, row) => n + Number(row[key] ?? 0), 0);
  return Math.round(total * 100) / 100;
}
