import { describe, expect, it } from 'vitest';
import type { SalesReport } from './admin';
import {
  bestSeller,
  change,
  hasFees,
  monthLabel,
  monthOf,
  packageLabel,
  reportFileName,
  reportSheets,
  riyadhDateTime,
  schemeLabel,
  share,
  shiftMonth,
} from './salesReport';

function report(over: Partial<SalesReport> = {}): SalesReport {
  return {
    month: '2026-09-01',
    from: '2026-08-31T21:00:00+00:00',
    to: '2026-09-30T21:00:00+00:00',
    timezone: 'Asia/Riyadh',
    currency: 'ر.س',
    first_month: '2026-08-01',
    summary: {
      revenue: 100,
      orders: 4,
      units: 6,
      games: 14,
      gross: 120,
      sale_discount: 0,
      coupon_discount: 20,
      avg_order: 25,
      buyers: 2,
      new_buyers: 1,
      free_orders: 1,
      coupon_orders: 2,
      opened: 5,
      opened_paid: 4,
      pending: 1,
      pending_value: 30,
      failed: 0,
    },
    previous: { month: '2026-08-01', revenue: 80, orders: 2, units: 2, games: 5, buyers: 1 },
    packages: [
      { package_id: 'a', games: 1, badge: null, price_now: 10, published: true,
        units: 4, orders: 3, games_sold: 4, gross: 40, revenue: 30 },
      { package_id: 'b', games: 5, badge: 'الأكثر طلباً', price_now: 40, published: true,
        units: 2, orders: 2, games_sold: 10, gross: 80, revenue: 70 },
    ],
    daily: [
      { day: '2026-09-01', revenue: 20, orders: 1, games: 2 },
      { day: '2026-09-02', revenue: 80, orders: 3, games: 12 },
    ],
    coupons: [{ code: 'EID10', uses: 2, discount: 20, revenue: 30 }],
    providers: [{ provider: 'moyasar', orders: 3, revenue: 100 }],
    orders: [
      { id: '1', at: '2026-08-31T21:05:00Z', email: 'a@x', items: '1 لعبة × 2', games: 2,
        subtotal: 20, sale: 0, discount: 0, total: 20, coupon: null, provider: 'moyasar',
        payment_ref: 'pay_1' },
      { id: '2', at: '2026-09-02T09:00:00Z', email: 'b@x', items: '5 ألعاب + 1 لعبة', games: 6,
        subtotal: 50, sale: 5.5, discount: 10, total: 40, coupon: 'EID10', provider: 'moyasar',
        payment_ref: null },
    ],
    ...over,
  };
}

describe('months', () => {
  it('shifts across a year boundary', () => {
    expect(shiftMonth('2026-12-01', 1)).toBe('2027-01-01');
    expect(shiftMonth('2026-01-01', -1)).toBe('2025-12-01');
    expect(shiftMonth('2026-09-01', -13)).toBe('2025-08-01');
  });

  it('decides the month by the clock in Riyadh', () => {
    // 21:30 UTC on 30 September is 00:30 on 1 October in Riyadh.
    expect(monthOf(new Date('2026-09-30T21:30:00Z'))).toBe('2026-10-01');
    expect(monthOf(new Date('2026-09-30T20:30:00Z'))).toBe('2026-09-01');
  });

  it('names the month in Arabic', () => {
    expect(monthLabel('2026-09-01')).toBe('سبتمبر 2026');
    expect(monthLabel('2026-01-01', 'latin')).toBe('يناير 2026');
  });

  it('gives the spreadsheet a timestamp on the Riyadh clock', () => {
    expect(riyadhDateTime('2026-08-31T21:05:00Z')).toBe('2026-09-01 00:05');
  });

  it('names the file by its month', () => {
    expect(reportFileName('2026-09-01')).toBe('تقرير-المبيعات-2026-09.xlsx');
  });
});

describe('figures', () => {
  it('reports change against last month, and «new» rather than infinity', () => {
    expect(change(100, 80)).toBeCloseTo(0.25);
    expect(change(60, 80)).toBeCloseTo(-0.25);
    expect(change(10, 0)).toBeNull();
  });

  it('picks the best seller by packages sold, revenue breaking a tie', () => {
    expect(bestSeller(report())?.package_id).toBe('a');
    const tie = report({
      packages: [
        { ...report().packages[0]!, units: 2, revenue: 20 },
        { ...report().packages[1]!, units: 2, revenue: 70 },
      ],
    });
    expect(bestSeller(tie)?.package_id).toBe('b');
    expect(bestSeller(report({ packages: [] }))).toBeNull();
  });

  it('never divides by a zero month', () => {
    expect(share(10, 0)).toBe(0);
    expect(share(30, 100)).toBeCloseTo(0.3);
  });

  it('labels a package by its games and badge', () => {
    expect(packageLabel({ games: 1, badge: null })).toBe('1 لعبة');
    expect(packageLabel({ games: 2, badge: null })).toBe('2 لعبتان');
    expect(packageLabel({ games: 5, badge: 'الأكثر طلباً' }, 'latin')).toBe('5 ألعاب — الأكثر طلباً');
  });
});

describe('the workbook', () => {
  const sheets = reportSheets(report());
  const byName = new Map(sheets.map((s) => [s.name, s]));
  const value = (c: unknown) =>
    c !== null && typeof c === 'object' ? (c as { v: unknown }).v : c;

  it('has the five sheets, summary first', () => {
    expect(sheets.map((s) => s.name)).toEqual(['الملخص', 'الباقات', 'الأيام', 'الأكواد', 'الطلبات']);
  });

  it('puts the month and the previous month side by side in the summary', () => {
    const rows = byName.get('الملخص')!.rows;
    const revenue = rows.find((r) => value(r[0]) === 'الدخل')!;
    expect(value(revenue[1])).toBe(100);
    expect(value(revenue[2])).toBe(80);
    expect(value(revenue[3])).toBeCloseTo(0.25);
  });

  it('names the best seller in the summary', () => {
    const rows = byName.get('الملخص')!.rows;
    const i = rows.findIndex((r) => value(r[0]) === 'الأكثر مبيعاً');
    expect(value(rows[i + 1]![0])).toBe('1 لعبة');
    expect(value(rows[i + 1]![1])).toBe(4);
  });

  it('totals the packages to the month', () => {
    const rows = byName.get('الباقات')!.rows;
    const total = rows.find((r) => value(r[0]) === 'المجموع')!;
    expect(value(total[2])).toBe(6); // packages sold
    expect(value(total[6])).toBe(100); // revenue
  });

  it('totals the orders, with the sale added back for «before discount»', () => {
    const rows = byName.get('الطلبات')!.rows;
    expect(rows).toHaveLength(1 + 2 + 1);
    const total = rows[rows.length - 1]!;
    expect(value(total[4])).toBe(20 + 50 + 5.5);
    expect(value(total[7])).toBe(60);
    expect(value(rows[1]![0])).toBe('2026-09-01 00:05');
  });

  it('says so when no code was used, instead of an empty sheet', () => {
    const rows = reportSheets(report({ coupons: [] })).find((s) => s.name === 'الأكواد')!.rows;
    expect(String(value(rows[1]![0]))).toContain('ما استُخدم');
  });

  it('writes «جديد» rather than a percentage when last month was zero', () => {
    const r = report({ previous: { month: '2026-08-01', revenue: 0, orders: 0, units: 0, games: 0, buyers: 0 } });
    const rows = reportSheets(r)[0]!.rows;
    const revenue = rows.find((row) => value(row[0]) === 'الدخل')!;
    expect(value(revenue[3])).toBe('جديد');
  });
});

describe('the payment company’s fees', () => {
  const value = (c: unknown) =>
    c !== null && typeof c === 'object' ? (c as { v: unknown }).v : c;

  const base = report();
  const withFees = report({
    summary: { ...base.summary, fees: 3.66, net: 96.34, fee_missing: 1 },
    schemes: [
      { scheme: 'visa', orders: 1, revenue: 60, fees: 3.2 },
      { scheme: 'mada', orders: 1, revenue: 40, fees: 0.46 },
    ],
    orders: [
      { ...base.orders[0]!, fee: 3.2, method: 'creditcard', scheme: 'visa' },
      { ...base.orders[1]!, fee: null, method: null, scheme: null },
    ],
  });

  it('is absent from a report made before fees were kept', () => {
    expect(hasFees(base)).toBe(false);
    const rows = reportSheets(base)[0]!.rows;
    expect(rows.some((r) => String(value(r[0])).includes('الصافي'))).toBe(false);
    // And the orders sheet keeps its eleven columns.
    expect(reportSheets(base).find((s) => s.name === 'الطلبات')!.rows[0]!.length).toBe(11);
  });

  it('puts the fees and the net under the income', () => {
    expect(hasFees(withFees)).toBe(true);
    const rows = reportSheets(withFees)[0]!.rows;
    const i = rows.findIndex((r) => value(r[0]) === 'بعد الخصومات = الدخل');
    expect(value(rows[i]![1])).toBe(100);
    expect(value(rows[i + 1]![1])).toBe(3.66);
    expect(String(value(rows[i + 2]![0]))).toContain('الصافي');
    expect(value(rows[i + 2]![1])).toBe(96.34);
    // One order's fee is not known: said, not hidden.
    expect(String(value(rows[i + 3]![0]))).toContain('ما انعرفت رسومه');
  });

  it('gives each order its fee, and says when it is not known', () => {
    const rows = reportSheets(withFees).find((s) => s.name === 'الطلبات')!.rows;
    expect(rows[0]!.length).toBe(14);
    expect(value(rows[1]![11])).toBe('Visa');
    expect(value(rows[1]![12])).toBe(3.2);
    expect(value(rows[1]![13])).toBe(16.8);
    expect(value(rows[2]![12])).toBe('غير معروفة بعد');
    // The totals line ends on the month's fees and net.
    const last = rows[rows.length - 1]!;
    expect(value(last[12])).toBe(3.66);
    expect(value(last[13])).toBe(96.34);
  });

  it('names the schemes in the words on the card', () => {
    expect(schemeLabel('mada')).toBe('مدى');
    expect(schemeLabel('master')).toBe('Mastercard');
    expect(schemeLabel('something-new')).toBe('something-new');
    expect(schemeLabel(null)).toBe('غير معروفة بعد');
  });
});
