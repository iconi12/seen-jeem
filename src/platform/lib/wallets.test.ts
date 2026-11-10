import { describe, expect, it } from 'vitest';
import {
  availableMethods,
  offerWalletPopup,
  canUseApplePay,
  canUseSamsungPay,
  looksLikeSamsungDevice,
} from './wallets';

/** Real user-agent strings, because this is a test about real devices. */
const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  mac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  // The two ways a Samsung phone shows up: their own browser, and Chrome —
  // which is what most people on those phones actually use.
  samsungBrowser:
    'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  samsungChrome:
    'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  pixel:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
};

const SERVICE = 'svc_123';

/** A window with Apple Pay present and answering however the test wants. */
function appleWindow(canMakePayments = true, version = true) {
  return {
    ApplePaySession: {
      canMakePayments: () => canMakePayments,
      supportsVersion: () => version,
    },
  };
}

describe('canUseApplePay', () => {
  it('is true when the device says it can pay', () => {
    expect(canUseApplePay(appleWindow())).toBe(true);
  });

  it('is false where the API does not exist at all', () => {
    // Every Android phone and every desktop browser that is not Safari.
    expect(canUseApplePay({})).toBe(false);
  });

  it('is false when the API exists but the device cannot pay', () => {
    expect(canUseApplePay(appleWindow(false))).toBe(false);
  });

  it('is false on a device too old for the version the form asks for', () => {
    // The sheet would open and then fail on validation, which reads to the
    // customer as the site being broken.
    expect(canUseApplePay(appleWindow(true, false))).toBe(false);
  });

  it('survives a getter that throws, which a sandboxed frame makes it do', () => {
    const hostile = {
      get ApplePaySession() {
        throw new Error('blocked');
      },
    };
    expect(canUseApplePay(hostile)).toBe(false);
  });
});

describe('looksLikeSamsungDevice', () => {
  it('recognises Samsung Internet', () => {
    expect(looksLikeSamsungDevice(UA.samsungBrowser)).toBe(true);
  });

  it('recognises a Samsung model in Chrome — which is most of them', () => {
    // Matching only SamsungBrowser would miss the majority of Samsung
    // owners, who use Chrome.
    expect(looksLikeSamsungDevice(UA.samsungChrome)).toBe(true);
  });

  it('is false on another Android phone', () => {
    expect(looksLikeSamsungDevice(UA.pixel)).toBe(false);
  });

  it('is false on iPhone, Mac and Windows', () => {
    expect(looksLikeSamsungDevice(UA.iphoneSafari)).toBe(false);
    expect(looksLikeSamsungDevice(UA.mac)).toBe(false);
    expect(looksLikeSamsungDevice(UA.windows)).toBe(false);
  });

  it('never says yes to an iPhone, however the UA is dressed up', () => {
    // A rewriting proxy or a bolted-on app identifier can put «Samsung»
    // in an iPhone's UA. That one device certainly cannot run Samsung Pay.
    expect(looksLikeSamsungDevice(`${UA.iphoneSafari} SAMSUNG SM-S918B`)).toBe(false);
  });

  it('is false on an empty string rather than throwing', () => {
    expect(looksLikeSamsungDevice('')).toBe(false);
  });
});

describe('canUseSamsungPay', () => {
  it('needs a service id — without one the sheet would fail on validation', () => {
    expect(canUseSamsungPay(UA.samsungChrome, '')).toBe(false);
    expect(canUseSamsungPay(UA.samsungChrome, '   ')).toBe(false);
    expect(canUseSamsungPay(UA.samsungChrome, SERVICE)).toBe(true);
  });
});

describe('availableMethods', () => {
  it('always offers the card, on every device there is', () => {
    // A checkout that can offer nothing is not a checkout. This is the one
    // assertion that must never be allowed to fail.
    for (const ua of Object.values(UA)) {
      for (const w of [{}, appleWindow()]) {
        expect(availableMethods(ua, w, SERVICE)).toContain('creditcard');
      }
    }
  });

  it('offers Apple Pay on an iPhone, and puts it first', () => {
    // One tap against a card number typed on a phone: the wallet leads.
    expect(availableMethods(UA.iphoneSafari, appleWindow(), SERVICE, false)).toEqual([
      'applepay',
      'creditcard',
    ]);
  });

  it('offers Samsung Pay on a Samsung, and puts it first', () => {
    expect(availableMethods(UA.samsungChrome, {}, SERVICE, false)).toEqual([
      'samsungpay',
      'creditcard',
    ]);
  });

  it('offers NEITHER wallet on a Pixel or a Windows desktop', () => {
    expect(availableMethods(UA.pixel, {}, SERVICE, false)).toEqual(['creditcard']);
    expect(availableMethods(UA.windows, {}, SERVICE, false)).toEqual(['creditcard']);
  });

  it('never offers Samsung Pay on an iPhone', () => {
    // A dead button on the device most likely to be paying.
    expect(availableMethods(UA.iphoneSafari, appleWindow(), SERVICE)).not.toContain(
      'samsungpay',
    );
  });

  it('never offers Apple Pay on a Samsung', () => {
    expect(availableMethods(UA.samsungChrome, {}, SERVICE)).not.toContain('applepay');
  });

  it('falls back to the card alone when Samsung is not set up', () => {
    // Before a service id exists, the Samsung owner still has a checkout.
    expect(availableMethods(UA.samsungChrome, {}, '', false)).toEqual(['creditcard']);
  });
  it('offers the wallet window wherever Apple Pay is not built in', () => {
    expect(offerWalletPopup({})).toBe(true); // Windows, Linux, Android
    expect(offerWalletPopup(appleWindow())).toBe(false); // Safari: the form has it
    expect(offerWalletPopup(appleWindow(false))).toBe(true); // API but cannot pay
  });

  it('offers STC Pay by default, now that Moyasar has enabled it', () => {
    // No fourth argument: the build setting, which is on unless set to false.
    expect(availableMethods(UA.windows, {}, SERVICE)).toEqual(['stcpay', 'creditcard']);
  });

  it('offers STC Pay only when it is switched on', () => {
    expect(availableMethods(UA.windows, {}, SERVICE, false)).not.toContain('stcpay');
    expect(availableMethods(UA.pixel, {}, SERVICE, true)).toEqual(['stcpay', 'creditcard']);
  });

  it('puts STC Pay after Apple Pay and before the card', () => {
    expect(availableMethods(UA.iphoneSafari, appleWindow(), SERVICE, true)).toEqual([
      'applepay',
      'stcpay',
      'creditcard',
    ]);
  });
});
