import { describe, expect, it, vi } from 'vitest';
import { createNameClips, isNameLine, type Ask } from './voice';

const ok = (url: string | null, reason?: string) =>
  Promise.resolve({ data: { url, reason }, error: null });

describe('the narrator saying a name', () => {
  it('knows which lines carry a name', () => {
    expect(isNameLine('morningKilled')).toBe(true);
    expect(isNameLine('morningSaved')).toBe(true);
    expect(isNameLine('voteOut')).toBe(true);
    expect(isNameLine('nightFall')).toBe(false);
  });

  it('asks once for the same name in the same line', async () => {
    const ask = vi.fn<Ask>(() => ok('https://x/clip.mp3'));
    const clip = createNameClips(ask);
    const [a, b] = await Promise.all([clip('voteOut', 'فهد'), clip('voteOut', ' فهد ')]);
    expect(a).toBe('https://x/clip.mp3');
    expect(b).toBe('https://x/clip.mp3');
    expect(ask).toHaveBeenCalledTimes(1);
    // A different line is a different sentence.
    await clip('morningKilled', 'فهد');
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks again after a miss', async () => {
    const ask = vi
      .fn<Ask>()
      .mockImplementationOnce(() => ok(null, 'tts_failed'))
      .mockImplementationOnce(() => ok('https://x/2.mp3'));
    const clip = createNameClips(ask);
    expect(await clip('voteOut', 'نورة')).toBeNull();
    expect(await clip('voteOut', 'نورة')).toBe('https://x/2.mp3');
  });

  it('stops asking once the server says the voice is not set up', async () => {
    const ask = vi.fn<Ask>(() => ok(null, 'voice_off'));
    const clip = createNameClips(ask);
    expect(await clip('voteOut', 'سارة')).toBeNull();
    expect(await clip('voteOut', 'خالد')).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('stops asking when the function is not deployed', async () => {
    const ask = vi.fn<Ask>(() =>
      Promise.resolve({ data: null, error: { context: { status: 404 } } }),
    );
    const clip = createNameClips(ask);
    expect(await clip('voteOut', 'سارة')).toBeNull();
    expect(await clip('voteOut', 'خالد')).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('gives up on a slow answer rather than holding the room', async () => {
    const ask = vi.fn<Ask>(() => new Promise(() => {}));
    const clip = createNameClips(ask, 20);
    expect(await clip('morningSaved', 'ريم')).toBeNull();
  });

  it('never asks for an empty name, and survives a thrown request', async () => {
    const ask = vi.fn<Ask>(() => Promise.reject(new Error('offline')));
    const clip = createNameClips(ask);
    expect(await clip('voteOut', '   ')).toBeNull();
    expect(ask).not.toHaveBeenCalled();
    expect(await clip('voteOut', 'ريم')).toBeNull();
  });
});
