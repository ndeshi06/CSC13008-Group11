import assert from 'node:assert/strict';
import test from 'node:test';
import { selectSeats } from '../src/booking/seat-rules.js';

function seats(...numbers) {
  return numbers.map((number) => ({
    id: number, row: 'A', number, type: 'standard', pairId: null, status: 'available',
  }));
}

const invalid = { code: 'INVALID_SEAT_SELECTION' };

test('checks singles between seats and at both ends across VIP and standard seats', () => {
  const row = seats(1, 2, 3, 4, 5);
  row[1].type = 'vip';
  for (const ids of [[2], [4], [1, 3]]) assert.throws(() => selectSeats(row, ids), invalid);
  assert.deepEqual(selectSeats(row, [3]), [row[2]]);
});

test('allows existing singles and selecting one of two, with gaps, row ends and held seats as boundaries', () => {
  const row = seats(1, 3, 4, 5, 6, 7, 8, 9);
  row[3].status = 'held';
  row[6].row = row[7].row = 'B';
  assert.equal(selectSeats(row, [3, 7, 8]).length, 3);
  assert.throws(() => selectSeats(row, [5]), { code: 'SEAT_UNAVAILABLE' });
});

test('requires an adjacent couple pair and treats it as a segment boundary', () => {
  const row = seats(1, 2, 3, 4, 5);
  for (const seat of row.slice(2, 4)) Object.assign(seat, { type: 'couple', pairId: 'pair' });
  assert.throws(() => selectSeats(row, [3]), invalid);
  assert.equal(selectSeats(row, [1, 3, 4]).length, 3);
  row[3].number = 6;
  assert.throws(() => selectSeats(row, [3, 4]), invalid);
});
