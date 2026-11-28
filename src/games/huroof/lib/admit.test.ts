import { describe, expect, it } from 'vitest';
import { admit, ROSTER_MAX, type Player } from './players';

const seated: Player[] = [
  { id: 'p1', name: 'سعود', team: 'A' },
  { id: 'p2', name: 'نورة', team: 'B' },
];

describe('admit — what the main screen does with a join', () => {
  it('seats a new player', () => {
    const r = admit(seated, { id: 'p3', name: '  فهد  ', team: 'A' });
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') {
      expect(r.players).toHaveLength(3);
      expect(r.players[2]).toEqual({ id: 'p3', name: 'فهد', team: 'A' });
    }
  });

  it('refuses a name somebody else has', () => {
    expect(admit(seated, { id: 'p3', name: 'سعود', team: 'B' })).toEqual({ kind: 'taken', id: 'p3' });
  });

  it('lets a phone back into the seat it already has', () => {
    const r = admit(seated, { id: 'p1', name: 'سعود', team: 'A' });
    expect(r).toEqual({ kind: 'ok', id: 'p1', players: seated });
  });

  it('does not let a second join move or rename a seated player', () => {
    // Somebody else sending p1's id: the seat stays exactly as it was.
    const r = admit(seated, { id: 'p1', name: 'غير', team: 'B' });
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') expect(r.players).toBe(seated);
  });

  it('ignores a join that is not shaped like one', () => {
    expect(admit(seated, { id: 'p3', name: 'فهد', team: 'C' }).kind).toBe('ignore');
    expect(admit(seated, { id: '', name: 'فهد', team: 'A' }).kind).toBe('ignore');
    expect(admit(seated, { id: 'p3', name: 42, team: 'A' }).kind).toBe('ignore');
    expect(admit(seated, { id: 'p3', name: '   ', team: 'A' }).kind).toBe('ignore');
    expect(admit(seated, { id: 'p3', name: 'ط'.repeat(21), team: 'A' }).kind).toBe('ignore');
    expect(admit(seated, { id: 'x'.repeat(81), name: 'فهد', team: 'A' }).kind).toBe('ignore');
    expect(admit(seated, null).kind).toBe('ignore');
  });

  it('shuts the door when the room is full', () => {
    const full: Player[] = Array.from({ length: ROSTER_MAX }, (_, i) => ({
      id: `p${i}`,
      name: `لاعب ${i}`,
      team: 'A' as const,
    }));
    expect(admit(full, { id: 'late', name: 'متأخر', team: 'B' }).kind).toBe('ignore');
    // Someone already inside is still let back in.
    expect(admit(full, { id: 'p5', name: 'لاعب 5', team: 'A' }).kind).toBe('ok');
  });
});
