import { describe, expect, it, vi } from 'vitest';

/**
 * A fake of the one supabase-js behaviour that matters here: asking for a
 * topic the client still holds returns THAT channel, even while it is
 * leaving, and it only lets go once the leave completes.
 */
const fake = vi.hoisted(() => {
  interface FakeChannel {
    topic: string;
    subscribed: number;
    on: () => FakeChannel;
    subscribe: (cb: (s: string) => void) => FakeChannel;
    send: () => Promise<void>;
  }
  const channels: FakeChannel[] = [];
  let release: (() => void) | null = null;
  const client = {
    channel(topic: string) {
      const found = channels.find((c) => c.topic === topic);
      if (found) return found;
      const ch: FakeChannel = {
        topic,
        subscribed: 0,
        on: () => ch,
        subscribe: (cb) => {
          ch.subscribed++;
          cb('SUBSCRIBED');
          return ch;
        },
        send: async () => {},
      };
      channels.push(ch);
      return ch;
    },
    removeChannel(ch: FakeChannel) {
      return new Promise<string>((resolve) => {
        release = () => {
          channels.splice(channels.indexOf(ch), 1);
          resolve('ok');
        };
      });
    },
  };
  return { channels, client, finishLeaving: () => release?.() };
});

vi.mock('@platform/lib/supabase', () => ({ getSupabase: () => fake.client }));
vi.mock('./transport', () => ({ resolveTransport: () => 'supabase' }));

import { openRoomChannel } from './supabaseChannel';

describe('reopening a room channel', () => {
  it('waits for the old channel to leave instead of reusing it', async () => {
    const opts = { roomCode: 'ABCD', onMessage: () => {} };
    const setup = openRoomChannel(opts);
    const first = fake.channels[0]!;
    expect(first.subscribed).toBe(1);

    // The setup screen hands over to the board.
    setup.close();
    const statuses: string[] = [];
    openRoomChannel({ ...opts, onStatus: (s) => statuses.push(s) });

    // Still leaving: the board must not have subscribed the dying channel.
    expect(first.subscribed).toBe(1);
    expect(statuses).toEqual(['connecting']);

    fake.finishLeaving();
    await new Promise((r) => setTimeout(r, 0));

    expect(fake.channels).toHaveLength(1);
    expect(fake.channels[0]).not.toBe(first);
    expect(fake.channels[0]!.subscribed).toBe(1);
    expect(statuses).toEqual(['connecting', 'live']);
  });
});
