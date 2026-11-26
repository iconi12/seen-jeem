import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getOffersChoice, offersAgreed, setOffersChoice } from './offersChoice';

describe('the answer to the notice', () => {
  // No browser here: a plain object stands in for the storage.
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    });
  });

  it('is nothing until the visitor answers — and nothing is not agreement', () => {
    expect(getOffersChoice()).toBeNull();
    expect(offersAgreed()).toBe(false);
  });

  it('«تمام» is agreement', () => {
    setOffersChoice('all');
    expect(getOffersChoice()).toBe('all');
    expect(offersAgreed()).toBe(true);
  });

  it('«فقط المهم» is not', () => {
    setOffersChoice('essential');
    expect(getOffersChoice()).toBe('essential');
    expect(offersAgreed()).toBe(false);
  });

  it('the old dismissal, from before there was anything to agree to, is not an answer', () => {
    window.localStorage.setItem('ftnah:cookie-notice', '1');
    expect(getOffersChoice()).toBeNull();
    expect(offersAgreed()).toBe(false);
  });
});
