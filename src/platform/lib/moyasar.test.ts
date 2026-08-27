import { describe, expect, it } from 'vitest';
import { PAYMENT_ERRORS_AR, keyKind, paymentMessage } from './moyasar';

describe('keyKind', () => {
  it('names a publishable key', () => {
    expect(keyKind('pk_test_abc123')).toBe('publishable');
    expect(keyKind('pk_live_abc123')).toBe('publishable');
  });

  // The one that matters. A secret key in a VITE_ variable is shipped to
  // every visitor, so it must never be silently treated as "configured".
  it('catches a secret key pasted into the browser variable', () => {
    expect(keyKind('sk_test_abc123')).toBe('secret');
    expect(keyKind('sk_live_abc123')).toBe('secret');
    expect(keyKind('sk_test_abc123')).not.toBe('publishable');
  });

  it('treats blank and whitespace as missing', () => {
    expect(keyKind('')).toBe('missing');
    expect(keyKind('   ')).toBe('missing');
  });

  it('does not guess about anything else', () => {
    expect(keyKind('abc123')).toBe('unrecognised');
    expect(keyKind('PK_TEST_ABC')).toBe('unrecognised');
  });

  it('ignores whitespace around a real key', () => {
    expect(keyKind('  pk_test_abc  ')).toBe('publishable');
    expect(keyKind('  sk_test_abc  ')).toBe('secret');
  });
});

describe('paymentMessage', () => {
  it('finds the reason inside a wrapped error string', () => {
    expect(paymentMessage('Error: moyasar_secret_missing')).toBe(
      PAYMENT_ERRORS_AR.moyasar_secret_missing,
    );
    expect(paymentMessage('already_paid')).toBe(PAYMENT_ERRORS_AR.already_paid);
  });

  it('falls back rather than showing an English code to a customer', () => {
    const msg = paymentMessage('something nobody planned for');
    expect(msg).toBe('ما قدرنا نفتح صفحة الدفع.');
    expect(msg).not.toMatch(/[a-z]{4}/);
  });

  it('says something in Arabic for every reason the server can name', () => {
    for (const [code, text] of Object.entries(PAYMENT_ERRORS_AR)) {
      expect(text.length).toBeGreaterThan(4);
      expect(paymentMessage(code)).toBe(text);
    }
  });
});

describe('the not-deployed case', () => {
  // The failure the first live attempt actually hits. supabase-js reports
  // every HTTP failure as the same sentence, so without reading the status
  // "the functions were never deployed" and "Moyasar rejected the card"
  // reach the customer as identical text.
  it('has Arabic that names the command to run', () => {
    const msg = PAYMENT_ERRORS_AR.function_not_deployed!;
    expect(msg).toContain('supabase functions deploy');
    expect(msg).toContain('moyasar-create');
  });

  it('matches the thrown code even with the function name appended', () => {
    expect(paymentMessage('function_not_deployed:moyasar-create')).toBe(
      PAYMENT_ERRORS_AR.function_not_deployed,
    );
    expect(paymentMessage('Error: function_not_deployed:moyasar-verify')).toBe(
      PAYMENT_ERRORS_AR.function_not_deployed,
    );
  });

  it('is not what an ordinary failure says', () => {
    expect(paymentMessage('something else entirely')).not.toBe(
      PAYMENT_ERRORS_AR.function_not_deployed,
    );
  });
});
