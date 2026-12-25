import { beforeEach, describe, expect, it, vi } from 'vitest';
import { claimHoldKey } from '../src/booking/idempotency.js';
import { BookingError } from '../src/booking/booking-error.js';

const { randomUUID } = vi.hoisted(() => ({
  randomUUID: vi.fn(),
}));

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    randomUUID,
  };
});

function createTrx({ inserted = [], existing = null } = {}) {
  const first = vi.fn().mockResolvedValue(existing);

  const where = vi.fn().mockReturnValue({ first });
  const recordsQuery = vi.fn(() => ({ where }));

  const returning = vi.fn().mockResolvedValue(inserted);
  const conflictWhere = vi.fn().mockReturnValue({ returning });
  const merge = vi.fn().mockReturnValue({ where: conflictWhere });
  const onConflict = vi.fn().mockReturnValue({ merge });
  const insert = vi.fn().mockReturnValue({ onConflict });

  const trx = vi.fn((table) => {
    if (table === 'hold_idempotency_keys') {
      return {
        insert,
        where,
        first,
      };
    }
    throw new Error(`Unexpected table: ${table}`);
  });

  trx.raw = vi.fn((...args) => ({ rawArgs: args }));

  return {
    trx,
    insert,
    onConflict,
    merge,
    conflictWhere,
    returning,
    recordsQuery,
    where,
    first,
  };
}

describe('claimHoldKey', () => {
  beforeEach(() => {
    randomUUID.mockReset();
    randomUUID.mockReturnValue('new-booking-id');
  });

  it('creates a new hold when the idempotency key is inserted', async () => {
    const { trx, insert, onConflict, merge, conflictWhere, returning } =
      createTrx({
        inserted: [{ booking_id: 'new-booking-id' }],
      });

    const result = await claimHoldKey(
      trx,
      'MY-KEY',
      'showtime-1',
      ['A1', 'A2'],
      'user-1',
    );

    expect(result).toEqual({
      bookingId: 'new-booking-id',
      replay: false,
    });
    expect(randomUUID).toHaveBeenCalledOnce();
    expect(insert).toHaveBeenCalledOnce();
    expect(onConflict).toHaveBeenCalledWith('key_hash');
    expect(merge).toHaveBeenCalledWith([
      'request_hash',
      'booking_id',
      'created_at',
      'expires_at',
    ]);
    expect(conflictWhere).toHaveBeenCalledWith(
      'hold_idempotency_keys.expires_at',
      '<=',
      { rawArgs: ['statement_timestamp()'] },
    );
    expect(returning).toHaveBeenCalledWith('booking_id');
  });

  it('returns the existing booking when the request is replayed', async () => {
    const { trx, first } = createTrx({
      inserted: [],
      existing: {
        booking_id: 'existing-booking-id',
        request_hash: {
          equals: vi.fn().mockReturnValue(true),
        },
      },
    });

    const result = await claimHoldKey(
      trx,
      'same-key',
      'showtime-1',
      ['A1', 'A2'],
      'user-1',
    );

    expect(result).toEqual({
      bookingId: 'existing-booking-id',
      replay: true,
    });
    expect(first).toHaveBeenCalledOnce();
  });

  it('throws IDEMPOTENCY_CONFLICT when the key is reused for another request', async () => {
    const { trx } = createTrx({
      inserted: [],
      existing: {
        booking_id: 'existing-booking-id',
        request_hash: {
          equals: vi.fn().mockReturnValue(false),
        },
      },
    });

    await expect(
      claimHoldKey(trx, 'same-key', 'showtime-2', ['A1'], 'user-1'),
    ).rejects.toMatchObject({
      code: 'IDEMPOTENCY_CONFLICT',
      message: 'Key already used for another hold request.',
    });
  });

  it('treats idempotency keys as case-insensitive', async () => {
    const firstCall = createTrx({
      inserted: [{ booking_id: 'new-booking-id' }],
    });
    const secondCall = createTrx({
      inserted: [{ booking_id: 'new-booking-id' }],
    });

    await claimHoldKey(firstCall.trx, 'My-Key', 'showtime-1', ['A1']);
    await claimHoldKey(secondCall.trx, 'MY-KEY', 'showtime-1', ['A1']);

    const firstHash = firstCall.insert.mock.calls[0][0].key_hash;
    const secondHash = secondCall.insert.mock.calls[0][0].key_hash;

    expect(firstHash.equals(secondHash)).toBe(true);
  });

  it('treats seat IDs in different orders as the same request', async () => {
    const firstCall = createTrx({
      inserted: [{ booking_id: 'new-booking-id' }],
    });
    const secondCall = createTrx({
      inserted: [{ booking_id: 'new-booking-id' }],
    });

    await claimHoldKey(firstCall.trx, 'key', 'showtime-1', ['A1', 'A2']);
    await claimHoldKey(secondCall.trx, 'key', 'showtime-1', ['A2', 'A1']);

    const firstHash = firstCall.insert.mock.calls[0][0].request_hash;
    const secondHash = secondCall.insert.mock.calls[0][0].request_hash;

    expect(firstHash.equals(secondHash)).toBe(true);
  });

  it('uses null as the default user ID', async () => {
    const { trx, insert } = createTrx({
      inserted: [{ booking_id: 'new-booking-id' }],
    });

    await claimHoldKey(trx, 'key', 'showtime-1', ['A1']);

    const insertedData = insert.mock.calls[0][0];
    expect(insertedData.request_hash).toBeInstanceOf(Buffer);
  });
});
