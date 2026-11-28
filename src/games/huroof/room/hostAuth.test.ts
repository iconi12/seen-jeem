import { describe, expect, it } from 'vitest';
import { nextCounter, signHostCommand, verifyHostCommand } from './hostAuth';

const TOKEN = 'ABCDEFGHJKLMNPQRSTUVWX';
const CODE = 'ROOM42';

describe('host command signatures', () => {
  it('accepts a command signed with the room token', async () => {
    const body = { kind: 'award' as const, id: 'phone-1', team: 'A' as const };
    const proof = await signHostCommand(TOKEN, CODE, body);
    expect(await verifyHostCommand(TOKEN, CODE, body, proof)).toBe(true);
  });

  it('never carries the token', async () => {
    const proof = await signHostCommand(TOKEN, CODE, { kind: 'startBell', id: 'phone-1' });
    expect(JSON.stringify(proof)).not.toContain(TOKEN);
  });

  it('refuses a signature made with another token', async () => {
    const body = { kind: 'startBell' as const, id: 'phone-1' };
    const proof = await signHostCommand('ZZZZZZZZZZZZZZZZZZZZZZ', CODE, body);
    expect(await verifyHostCommand(TOKEN, CODE, body, proof)).toBe(false);
  });

  it('refuses a signature moved onto a different command', async () => {
    const proof = await signHostCommand(TOKEN, CODE, { kind: 'award', id: 'phone-1', team: 'A' });
    // The other team, another kind, another phone, another room, another n.
    expect(
      await verifyHostCommand(TOKEN, CODE, { kind: 'award', id: 'phone-1', team: 'B' }, proof),
    ).toBe(false);
    expect(await verifyHostCommand(TOKEN, CODE, { kind: 'clearBuzz', id: 'phone-1' }, proof)).toBe(
      false,
    );
    expect(
      await verifyHostCommand(TOKEN, CODE, { kind: 'award', id: 'phone-2', team: 'A' }, proof),
    ).toBe(false);
    expect(
      await verifyHostCommand(TOKEN, 'OTHER1', { kind: 'award', id: 'phone-1', team: 'A' }, proof),
    ).toBe(false);
    expect(
      await verifyHostCommand(
        TOKEN,
        CODE,
        { kind: 'award', id: 'phone-1', team: 'A' },
        { ...proof, n: proof.n + 1 },
      ),
    ).toBe(false);
  });

  it('refuses a message with no proof, and the old token-bearing shape', async () => {
    const body = { kind: 'startBell' as const, id: 'phone-1' };
    expect(await verifyHostCommand(TOKEN, CODE, body, {})).toBe(false);
    expect(await verifyHostCommand(TOKEN, CODE, body, { n: 5 })).toBe(false);
    expect(await verifyHostCommand(null, CODE, body, { n: 5, sig: 'x' })).toBe(false);
  });

  it('counts upwards even when the clock stands still or goes back', () => {
    const a = nextCounter(1_000_000_000_000_000);
    const b = nextCounter(1_000_000_000_000_000);
    const c = nextCounter(5);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });
});
