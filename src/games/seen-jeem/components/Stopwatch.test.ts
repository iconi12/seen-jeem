import { describe, expect, it } from 'vitest';
import { formatElapsed } from './Stopwatch';

describe('formatElapsed', () => {
  it('starts at 00:00', () => {
    expect(formatElapsed(0)).toBe('00:00');
  });

  it('zero-pads seconds', () => {
    expect(formatElapsed(7)).toBe('00:07');
  });

  it('rolls into minutes at 60', () => {
    expect(formatElapsed(60)).toBe('01:00');
    expect(formatElapsed(61)).toBe('01:01');
  });

  it('handles long questions past ten minutes', () => {
    expect(formatElapsed(11 * 60 + 5)).toBe('11:05');
  });

  it('does not wrap at an hour — minutes keep counting', () => {
    expect(formatElapsed(3661)).toBe('61:01');
  });

  it('floors fractional seconds', () => {
    expect(formatElapsed(9.9)).toBe('00:09');
  });

  it('clamps negatives to zero rather than rendering a minus', () => {
    expect(formatElapsed(-5)).toBe('00:00');
  });
});
