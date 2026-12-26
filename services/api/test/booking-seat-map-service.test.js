
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSeatInventory, getSeatMapTime, readShowtimeSummary } from '../src/booking/booking-repository.js';
import { getSeatMap } from '../src/booking/seat-map-service.js';

vi.mock('../src/booking/booking-repository.js', () => ({
  getSeatInventory: vi.fn(),
  getSeatMapTime: vi.fn(),
  readShowtimeSummary: vi.fn(),
}));

describe('getSeatMap', () => {
  const showtimeId = '5db5b71b-e7bd-4708-a970-000000000020';
  const at = new Date('2026-12-25T10:00:00.000Z');
  const cinemaId = 'cinema-001';
  const showtime = { id: showtimeId, movieTitle: 'Chuyến tàu đêm', startsAt: '2026-12-26T12:00:00.000Z' };

  let db;
  let trx;

  beforeEach(() => {
    vi.clearAllMocks();

    trx = { transactionId: 'trx-001' };

    db = {
      transaction: vi.fn(async (callback) => callback(trx)),
    };

    getSeatMapTime.mockResolvedValue({ at, cinemaId });
    getSeatInventory.mockResolvedValue([]);
    readShowtimeSummary.mockResolvedValue(showtime);
  });

  it('returns an empty seat map with showtime metadata', async () => {
    const result = await getSeatMap(db, { showtimeId });

    expect(result).toEqual({
      showtimeId,
      cinemaId,
      showtime,
      version: at.getTime(),
      updatedAt: at.toISOString(),
      seats: [],
    });

    expect(getSeatMapTime).toHaveBeenCalledWith(trx, showtimeId);
    expect(getSeatInventory).toHaveBeenCalledWith(trx, showtimeId, at);
    expect(readShowtimeSummary).toHaveBeenCalledWith(trx, showtimeId);
  });

  it('maps inventory fields into the seat map response', async () => {
    getSeatInventory.mockResolvedValue([
      {
        id: 'seat-001',
        row: 'A',
        number: 1,
        type: 'standard',
        pairId: null,
        status: 'available',
        price: 75000,
        internalField: 'should-not-be-returned',
      },
      {
        id: 'seat-002',
        row: 'A',
        number: 2,
        type: 'vip',
        pairId: null,
        status: 'held',
        price: null,
      },
    ]);

    const result = await getSeatMap(db, { showtimeId });

    expect(result.seats).toEqual([
      {
        id: 'seat-001',
        row: 'A',
        number: 1,
        type: 'standard',
        pairId: null,
        status: 'available',
        price: 75000,
      },
      {
        id: 'seat-002',
        row: 'A',
        number: 2,
        type: 'vip',
        pairId: null,
        status: 'held',
        price: 0,
      },
    ]);
  });

  it('uses a read-only repeatable-read transaction', async () => {
    await getSeatMap(db, { showtimeId });

    expect(db.transaction).toHaveBeenCalledOnce();

    const [callback, options] = db.transaction.mock.calls[0];

    expect(callback).toEqual(expect.any(Function));
    expect(options).toEqual({
      isolationLevel: 'repeatable read',
      readOnly: true,
    });
  });

  it('propagates errors from getSeatMapTime', async () => {
    const error = new Error('Showtime not found');
    getSeatMapTime.mockRejectedValue(error);

    await expect(getSeatMap(db, { showtimeId })).rejects.toBe(error);

    expect(getSeatInventory).not.toHaveBeenCalled();
  });

  it('propagates errors from getSeatInventory', async () => {
    const error = new Error('Unable to load seat inventory');
    getSeatInventory.mockRejectedValue(error);

    await expect(getSeatMap(db, { showtimeId })).rejects.toBe(error);
  });
});
