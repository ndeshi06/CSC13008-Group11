
import { describe, expect, it } from 'vitest';
import { selectSeats } from '../src/booking/seat-rules.js';

function seat(id, number, options = {}) {
  return {
    id,
    row: options.row ?? 'A',
    number,
    type: options.type ?? 'standard',
    status: options.status ?? 'available',
    pairId: options.pairId ?? null,
  };
}

describe('selectSeats', () => {
  it('returns the selected available seats', () => {
    const inventory = [
      seat('s1', 1),
      seat('s2', 2),
      seat('s3', 3),
    ];

    expect(selectSeats(inventory, ['s1'])).toEqual([inventory[0]]);
  });

  it('rejects a seat that does not belong to the showtime', () => {
    const inventory = [seat('s1', 1)];

    expect(() => selectSeats(inventory, ['missing'])).toThrow(
      expect.objectContaining({ code: 'INVALID_SEAT_SELECTION' }),
    );
  });

  it('rejects duplicate seat IDs', () => {
    const inventory = [seat('s1', 1)];

    expect(() => selectSeats(inventory, ['s1', 's1'])).toThrow(
      expect.objectContaining({ code: 'INVALID_SEAT_SELECTION' }),
    );
  });

  it('rejects seats that are not available', () => {
    const inventory = [
      seat('s1', 1),
      seat('s2', 2, { status: 'held' }),
    ];

    expect(() => selectSeats(inventory, ['s2'])).toThrow(
      expect.objectContaining({ code: 'SEAT_UNAVAILABLE' }),
    );
  });

  it('rejects a selection that leaves one empty seat between selected seats', () => {
    const inventory = [
      seat('s1', 1),
      seat('s2', 2),
      seat('s3', 3),
      seat('s4', 4),
      seat('s5', 5),
    ];

    expect(() => selectSeats(inventory, ['s1', 's3'])).toThrow(
      expect.objectContaining({ code: 'INVALID_SEAT_SELECTION' }),
    );
  });

  it('allows existing single seats and treats row or unavailable-seat boundaries separately', () => {
    const inventory = [
      seat('a1', 1),
      seat('a2', 2),
      seat('a3', 3),
      seat('b1', 1, { row: 'B' }),
      seat('b2', 2, { row: 'B' }),
      seat('b3', 3, { row: 'B', status: 'held' }),
      seat('b4', 4, { row: 'B' }),
    ];

    expect(() => selectSeats(inventory, ['a1', 'b1'])).not.toThrow();
  });

  it('requires both seats of a valid adjacent couple pair', () => {
    const inventory = [
      seat('c1', 1, { type: 'couple', pairId: 'pair-1' }),
      seat('c2', 2, { type: 'couple', pairId: 'pair-1' }),
    ];

    expect(() => selectSeats(inventory, ['c1'])).toThrow(
      expect.objectContaining({ code: 'INVALID_SEAT_SELECTION' }),
    );

    expect(selectSeats(inventory, ['c1', 'c2'])).toEqual(inventory);
  });

  it('rejects an invalid couple pair', () => {
    const inventory = [
      seat('c1', 1, { type: 'couple', pairId: 'pair-1' }),
      seat('c2', 3, { type: 'couple', pairId: 'pair-1' }),
    ];

    expect(() => selectSeats(inventory, ['c1', 'c2'])).toThrow(
      expect.objectContaining({ code: 'INVALID_SEAT_SELECTION' }),
    );
  });
});
