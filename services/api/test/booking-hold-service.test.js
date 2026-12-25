import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  parseHoldBody: vi.fn(),
  isUuid: vi.fn(),
  getSeatInventory: vi.fn(),
  lockInventory: vi.fn(),
  readHold: vi.fn(),
  releaseExpired: vi.fn(),
  saveHold: vi.fn(),
  guestCredentials: vi.fn(),
  claimHoldKey: vi.fn(),
  selectSeats: vi.fn(),
}));

vi.mock('../src/hold-validation.js', () => ({
  parseHoldBody: mocks.parseHoldBody,
}));

vi.mock('../src/query-validation.js', () => ({
  isUuid: mocks.isUuid,
}));

vi.mock('../src/booking/booking-repository.js', () => ({
  getSeatInventory: mocks.getSeatInventory,
  lockInventory: mocks.lockInventory,
  readHold: mocks.readHold,
  releaseExpired: mocks.releaseExpired,
  saveHold: mocks.saveHold,
}));

vi.mock('../src/booking/guest-token.js', () => ({
  guestCredentials: mocks.guestCredentials,
}));

vi.mock('../src/booking/idempotency.js', () => ({
  claimHoldKey: mocks.claimHoldKey,
}));

vi.mock('../src/booking/seat-rules.js', () => ({
  selectSeats: mocks.selectSeats,
}));

import { createHold } from '../src/booking/hold-service.js';
import { BookingError } from '../src/booking/booking-error.js';

const SHOWTIME_ID = 'showtime-1';
const SEAT_IDS = ['seat-1', 'seat-2'];
const IDEMPOTENCY_KEY = '123e4567-e89b-42d3-a456-426614174000';
const BOOKING_ID = 'booking-1';

const options = {
  showtimeId: SHOWTIME_ID,
  seatIds: SEAT_IDS,
};

function createDb() {
  const trx = {};

  return {
    trx,
    transaction: vi.fn(async (callback) => callback(trx)),
  };
}

function setupValidRequest() {
  mocks.parseHoldBody.mockReturnValue({
    options,
    details: [],
  });
  mocks.isUuid.mockReturnValue(true);
  mocks.claimHoldKey.mockResolvedValue({
    bookingId: BOOKING_ID,
    replay: false,
  });
  mocks.lockInventory.mockResolvedValue(new Date('2026-12-25T10:00:00.000Z'));
  mocks.getSeatInventory.mockResolvedValue([]);
  mocks.selectSeats.mockReturnValue([
    { id: 'seat-1', price: 50000 },
    { id: 'seat-2', price: 60000 },
  ]);
  mocks.readHold.mockResolvedValue({ id: BOOKING_ID, status: 'held' });
  mocks.guestCredentials.mockReturnValue({
    token: 'guest-token',
    hash: Buffer.from('guest-hash'),
  });
}

describe('createHold', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    setupValidRequest();
  });

  it('rejects invalid hold body before starting transaction', async () => {
    const db = createDb();

    mocks.parseHoldBody.mockReturnValue({
      options: {},
      details: [{ field: 'seatIds', message: 'Invalid seats' }],
    });

    await expect(createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
    })).rejects.toMatchObject({
      code: 'INVALID_SEAT_SELECTION',
    });

    expect(db.transaction).not.toHaveBeenCalled();
    expect(mocks.claimHoldKey).not.toHaveBeenCalled();
  });

  it('rejects invalid idempotency key before starting transaction', async () => {
    const db = createDb();
    mocks.isUuid.mockReturnValue(false);

    await expect(createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: 'invalid-key',
    })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('creates a hold for an authenticated user', async () => {
    const db = createDb();
    const userId = 'user-1';

    const result = await createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
      userId,
      customerName: 'Customer',
      customerEmail: 'customer@example.com',
    });

    expect(db.transaction).toHaveBeenCalledOnce();
    expect(mocks.claimHoldKey).toHaveBeenCalledWith(
      db.trx,
      IDEMPOTENCY_KEY,
      SHOWTIME_ID,
      SEAT_IDS,
      userId,
    );

    expect(mocks.guestCredentials).not.toHaveBeenCalled();
    expect(mocks.lockInventory).toHaveBeenCalledWith(db.trx, SHOWTIME_ID);
    expect(mocks.releaseExpired).toHaveBeenCalledOnce();
    expect(mocks.getSeatInventory).toHaveBeenCalledOnce();
    expect(mocks.selectSeats).toHaveBeenCalledWith([], SEAT_IDS);

    expect(mocks.saveHold).toHaveBeenCalledOnce();

    const [trx, hold, seats] = mocks.saveHold.mock.calls[0];

    expect(trx).toBe(db.trx);
    expect(hold).toMatchObject({
      id: BOOKING_ID,
      showtime_id: SHOWTIME_ID,
      status: 'held',
      total_amount: 110000,
      user_id: userId,
      customer_name: 'Customer',
      customer_email: 'customer@example.com',
      guest_token_hash: null,
    });
    expect(hold.booking_code).toMatch(/^CNM[A-F0-9]{16}$/);
    expect(hold.expires_at.getTime() - hold.created_at.getTime()).toBe(5 * 60_000);
    expect(seats).toHaveLength(2);

    expect(mocks.readHold).toHaveBeenCalledWith(db.trx, BOOKING_ID, null);
    expect(result).toEqual({
      booking: { id: BOOKING_ID, status: 'held' },
    });
  });

  it('creates a guest hold and returns its guest token', async () => {
    const db = createDb();

    const result = await createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
      customerName: 'Guest',
      customerEmail: 'guest@example.com',
    });

    expect(mocks.guestCredentials).toHaveBeenCalledWith(BOOKING_ID);

    const [, hold] = mocks.saveHold.mock.calls[0];

    expect(hold).toMatchObject({
      user_id: null,
      guest_token_hash: Buffer.from('guest-hash'),
      customer_name: 'Guest',
      customer_email: 'guest@example.com',
    });

    expect(mocks.readHold).toHaveBeenCalledWith(
      db.trx,
      BOOKING_ID,
      Buffer.from('guest-hash'),
    );

    expect(result).toEqual({
      booking: { id: BOOKING_ID, status: 'held' },
      guestToken: 'guest-token',
    });
  });

  it('uses null for missing optional customer fields', async () => {
    const db = createDb();

    await createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: 'user-1',
    });

    const [, hold] = mocks.saveHold.mock.calls[0];

    expect(hold.customer_name).toBeNull();
    expect(hold.customer_email).toBeNull();
  });

  it('returns existing hold without recreating it on idempotency replay', async () => {
    const db = createDb();

    mocks.claimHoldKey.mockResolvedValue({
      bookingId: BOOKING_ID,
      replay: true,
    });

    const result = await createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: 'user-1',
    });

    expect(mocks.lockInventory).not.toHaveBeenCalled();
    expect(mocks.releaseExpired).not.toHaveBeenCalled();
    expect(mocks.getSeatInventory).not.toHaveBeenCalled();
    expect(mocks.selectSeats).not.toHaveBeenCalled();
    expect(mocks.saveHold).not.toHaveBeenCalled();

    expect(mocks.readHold).toHaveBeenCalledWith(db.trx, BOOKING_ID, null);
    expect(result).toEqual({
      booking: { id: BOOKING_ID, status: 'held' },
    });
  });

  it('returns guest token when replaying a guest hold', async () => {
    const db = createDb();

    mocks.claimHoldKey.mockResolvedValue({
      bookingId: BOOKING_ID,
      replay: true,
    });

    const result = await createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
    });

    expect(mocks.guestCredentials).toHaveBeenCalledWith(BOOKING_ID);
    expect(mocks.saveHold).not.toHaveBeenCalled();

    expect(result).toEqual({
      booking: { id: BOOKING_ID, status: 'held' },
      guestToken: 'guest-token',
    });
  });

  it('passes null user ID when creating a guest idempotency key', async () => {
    const db = createDb();

    await createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
    });

    expect(mocks.claimHoldKey).toHaveBeenCalledWith(
      db.trx,
      IDEMPOTENCY_KEY,
      SHOWTIME_ID,
      SEAT_IDS,
      null,
    );
  });

  it('propagates errors from inventory locking', async () => {
    const db = createDb();
    const error = new Error('Lock failed');

    mocks.lockInventory.mockRejectedValue(error);

    await expect(createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: 'user-1',
    })).rejects.toBe(error);

    expect(mocks.releaseExpired).not.toHaveBeenCalled();
    expect(mocks.saveHold).not.toHaveBeenCalled();
  });

  it('propagates errors from expired hold cleanup', async () => {
    const db = createDb();
    const error = new Error('Cleanup failed');

    mocks.releaseExpired.mockRejectedValue(error);

    await expect(createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: 'user-1',
    })).rejects.toBe(error);

    expect(mocks.getSeatInventory).not.toHaveBeenCalled();
    expect(mocks.saveHold).not.toHaveBeenCalled();
  });

  it('propagates seat selection errors without saving hold', async () => {
    const db = createDb();
    const error = new BookingError('SEAT_UNAVAILABLE', 'Seat unavailable');

    mocks.selectSeats.mockImplementation(() => {
      throw error;
    });

    await expect(createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: 'user-1',
    })).rejects.toBe(error);

    expect(mocks.saveHold).not.toHaveBeenCalled();
  });

  it('propagates errors from saving the hold', async () => {
    const db = createDb();
    const error = new Error('Save failed');

    mocks.saveHold.mockRejectedValue(error);

    await expect(createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: 'user-1',
    })).rejects.toBe(error);

    expect(mocks.readHold).not.toHaveBeenCalled();
  });

  it('propagates errors from reading the created hold', async () => {
    const db = createDb();
    const error = new Error('Read failed');

    mocks.readHold.mockRejectedValue(error);

    await expect(createHold(db, {
      showtimeId: SHOWTIME_ID,
      seatIds: SEAT_IDS,
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: 'user-1',
    })).rejects.toBe(error);
  });
});
