import { describe, expect, it } from 'vitest';
import { formatElapsed } from './Stopwatch';

describe('formatElapsed', () => {
  it('starts at ٠٠:٠٠', () => {
    expect(formatElapsed(0)).toBe('٠٠:٠٠');
  });

  it('zero-pads seconds', () => {
    expect(formatElapsed(7)).toBe('٠٠:٠٧');
  });

  it('rolls into minutes at 60', () => {
    expect(formatElapsed(60)).toBe('٠١:٠٠');
    expect(formatElapsed(61)).toBe('٠١:٠١');
  });

  it('handles long questions past ten minutes', () => {
    expect(formatElapsed(11 * 60 + 5)).toBe('١١:٠٥');
  });

  it('does not wrap at an hour — minutes keep counting', () => {
    expect(formatElapsed(3661)).toBe('٦١:٠١');
  });

  it('floors fractional seconds', () => {
    expect(formatElapsed(9.9)).toBe('٠٠:٠٩');
  });

  it('clamps negatives to zero rather than rendering a minus', () => {
    expect(formatElapsed(-5)).toBe('٠٠:٠٠');
  });
});
