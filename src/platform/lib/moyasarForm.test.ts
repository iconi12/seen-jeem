import { beforeEach, describe, expect, it, vi } from 'vitest';
import { failureText, mountMoyasarForm, WALLET_LABEL } from './moyasarForm';

/**
 * What the form is actually asked to draw.
 *
 * Moyasar's script cannot be loaded here and a wallet sheet cannot be
 * opened by a test, so what is checked is the CONFIG handed over — which
 * is the whole of this module's job, and the part a mistake would be
 * invisible in.
 *
 * The assertion that matters most is the one about the amount: a wallet
 * must change how somebody pays and nothing whatsoever about what they are
 * charged.
 */

let captured: Record<string, unknown> | null = null;

beforeEach(() => {
  captured = null;
  vi.stubGlobal('window', {
    Moyasar: {
      init: (config: Record<string, unknown>) => {
        captured = config;
      },
    },
  });
});

const BASE = {
  selector: '.mysr-form',
  amountHalalas: 4000,
  description: 'فطنة — ٥ ألعاب',
  callbackUrl: 'https://fitnah.test/checkout/return?order=o-1',
  orderId: 'o-1',
};

describe('the config handed to Moyasar', () => {
  it('sends the amount in halalas, untouched by the method', async () => {
    // THE ONE THAT MATTERS. Four thousand halalas is forty riyals whether
    // it is paid by card, by Apple Pay or by Samsung Pay.
    for (const methods of [
      ['creditcard'],
      ['applepay', 'creditcard'],
      ['samsungpay', 'creditcard'],
    ] as const) {
      await mountMoyasarForm({ ...BASE, methods: [...methods] });
      expect(captured!.amount).toBe(4000);
      expect(captured!.currency).toBe('SAR');
    }
  });

  it('passes STC Pay through with no extra block — the form asks for the number itself', async () => {
    await mountMoyasarForm({ ...BASE, methods: ['stcpay', 'creditcard'] });
    expect(captured!.methods).toEqual(['stcpay', 'creditcard']);
    expect(captured!.amount).toBe(4000);
    expect(captured).not.toHaveProperty('apple_pay');
  });

  it('carries the order id in the metadata, whatever the method', async () => {
    // How the webhook and the return screen find the order again. Losing
    // it on one path would settle a payment against nothing.
    for (const methods of [['creditcard'], ['applepay', 'creditcard']] as const) {
      await mountMoyasarForm({ ...BASE, methods: [...methods] });
      expect(captured!.metadata).toEqual({ order_id: 'o-1' });
    }
  });

  it('offers mada, which is the card most people here actually hold', async () => {
    await mountMoyasarForm({ ...BASE, methods: ['creditcard'] });
    expect(captured!.supported_networks).toContain('mada');
  });
});

describe('Apple Pay', () => {
  it('is configured only when it is offered', async () => {
    await mountMoyasarForm({ ...BASE, methods: ['creditcard'] });
    expect(captured!.apple_pay).toBeUndefined();

    await mountMoyasarForm({ ...BASE, methods: ['applepay', 'creditcard'] });
    expect(captured!.apple_pay).toBeTruthy();
  });

  it('validates the merchant at Moyasar, not at us', async () => {
    // Apple requires validation from a server holding the merchant
    // certificate. That is precisely the thing we do not want to run.
    await mountMoyasarForm({ ...BASE, methods: ['applepay', 'creditcard'] });
    const cfg = captured!.apple_pay as Record<string, unknown>;
    expect(cfg.validate_merchant_url).toBe('https://api.moyasar.com/v1/applepay/initiate');
    expect(cfg.country).toBe('SA');
    expect(cfg.label).toBeTruthy();
  });
});

describe('Samsung Pay', () => {
  it('is configured only when it is offered', async () => {
    await mountMoyasarForm({ ...BASE, methods: ['creditcard'] });
    expect(captured!.samsung_pay).toBeUndefined();

    await mountMoyasarForm({ ...BASE, methods: ['samsungpay', 'creditcard'] });
    expect(captured!.samsung_pay).toBeTruthy();
  });

  it('numbers the order with the SAME id the metadata carries', async () => {
    // Two different identifiers for one payment is how a settled payment
    // ends up pointing at no order at all.
    await mountMoyasarForm({ ...BASE, methods: ['samsungpay', 'creditcard'] });
    const cfg = captured!.samsung_pay as Record<string, unknown>;
    expect(cfg.order_number).toBe('o-1');
    expect((captured!.metadata as { order_id: string }).order_id).toBe('o-1');
  });

  it('names an environment, because STAGE and PRODUCTION are different merchants', async () => {
    await mountMoyasarForm({ ...BASE, methods: ['samsungpay', 'creditcard'] });
    const cfg = captured!.samsung_pay as Record<string, unknown>;
    expect(['PRODUCTION', 'STAGE']).toContain(cfg.environment);
    expect(cfg.country).toBe('SA');
  });
});

describe('why a payment did not go through', () => {
  it('hands the page the reason the form reports', async () => {
    const seen: string[] = [];
    await mountMoyasarForm({ ...BASE, methods: ['applepay'], onFailure: (r) => seen.push(r) });
    const onFailure = captured!.on_failure as (err: unknown) => void;
    onFailure('Payment failed. Error: DECLINED');
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual(['Payment failed. Error: DECLINED']);
  });

  it('says nothing when the customer just closed the sheet', async () => {
    const seen: string[] = [];
    await mountMoyasarForm({ ...BASE, onFailure: (r) => seen.push(r) });
    (captured!.on_failure as (err: unknown) => void)(null);
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([]);
  });

  it('sets no callback when the page did not ask for one', async () => {
    await mountMoyasarForm(BASE);
    expect(captured!.on_failure).toBeUndefined();
  });

  it('reads every shape the form can hand over', async () => {
    expect(await failureText(new Error('boom'))).toBe('boom');
    expect(await failureText({ status: 'failed', source: { message: 'EXPIRED CARD' } })).toBe(
      'EXPIRED CARD',
    );
    expect(await failureText(new Response('{"message":"no"}', { status: 400 }))).toBe(
      'HTTP 400 {"message":"no"}',
    );
    expect(await failureText('')).toBe('');
  });
});

describe('the name on the wallet sheet', () => {
  it('is plain ASCII — Moyasar refuses merchant validation otherwise', async () => {
    expect(WALLET_LABEL).toMatch(/^[ -~]+$/);
    await mountMoyasarForm({ ...BASE, methods: ['applepay'] });
    expect((captured!.apple_pay as { label: string }).label).toBe(WALLET_LABEL);
  });
});
