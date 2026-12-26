
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getSeatMapTime,
  lockInventory,
  releaseExpired,
  getSeatInventory,
  saveHold,
  readHold,
  readShowtimeSummary,
} from '../src/booking/booking-repository.js';

function makeBuilder(results = {}) {
  const builder = {};

  for (const method of [
    'join', 'where', 'whereNot', 'whereRaw', 'forShare',
    'orderBy', 'forUpdate', 'select', 'whereIn', 'whereNull',
  ]) {
    builder[method] = vi.fn(() => builder);
  }

  builder.first = vi.fn(async () => results.first);
  builder.update = vi.fn(async () => results.update ?? 0);
  builder.insert = vi.fn(async () => results.insert);
  builder.pluck = vi.fn(async () => results.pluck ?? []);

  return builder;
}

function makeDb(builder, rawResults = []) {
  const db = vi.fn(() => builder);
  db.raw = vi.fn()
    .mockImplementation(async () => rawResults.shift());

  return db;
}

describe('booking repository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getSeatMapTime', () => {
    it('returns the cinema and database timestamp for a sellable showtime', async () => {
      const at = new Date('2026-12-25T10:00:00.000Z');
      const builder = makeBuilder({
        first: { cinema_id: 'cinema-1', at },
      });
      const db = makeDb(builder);

      await expect(getSeatMapTime(db, 'showtime-1')).resolves.toEqual({
        at,
        cinemaId: 'cinema-1',
      });

      expect(db).toHaveBeenCalledWith('showtimes as st');
      expect(builder.join).toHaveBeenCalledTimes(3);
      expect(builder.where).toHaveBeenCalledWith({
        'st.id': 'showtime-1',
        'st.status': 'on_sale',
        'r.is_active': true,
        'c.is_active': true,
      });
      expect(builder.where).toHaveBeenCalledWith(
      'st.starts_at',
      '>',
      expect.anything(),
      );
      expect(builder.whereNot).toHaveBeenCalledWith('m.status', 'ended');
      expect(builder.whereRaw).toHaveBeenCalled();
      expect(builder.first).toHaveBeenCalled();
    });

    it('throws NOT_FOUND when the showtime is not sellable or has started', async () => {
      const builder = makeBuilder({ first: undefined });
      const db = makeDb(builder);

      await expect(getSeatMapTime(db, 'missing-showtime'))
        .rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('lockInventory', () => {
    it('initializes and locks inventory, then returns the database clock', async () => {
      const at = new Date('2026-12-25T10:00:00.000Z');
      const showtimeBuilder = makeBuilder({
        first: {
          room_id: 'room-1',
          starts_at: new Date('2026-12-25T12:00:00.000Z'),
        },
      });
      const seatsBuilder = makeBuilder();
      const trx = vi.fn((table) => {
        if (table === 'showtimes as st') return showtimeBuilder;
        if (table === 'showtime_seats') return seatsBuilder;
        throw new Error(`Unexpected table: ${table}`);
      });
      trx.raw = vi.fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ at }] });

      await expect(lockInventory(trx, 'showtime-1')).resolves.toBe(at);

      expect(showtimeBuilder.forShare).toHaveBeenCalled();
      expect(trx.raw).toHaveBeenCalledTimes(2);
      expect(seatsBuilder.orderBy).toHaveBeenCalledWith('seat_id');
      expect(seatsBuilder.forUpdate).toHaveBeenCalled();
      expect(seatsBuilder.select).toHaveBeenCalledWith('seat_id');
    });

    it('throws NOT_FOUND when the showtime is not sellable', async () => {
      const showtimeBuilder = makeBuilder({ first: undefined });
      const trx = makeDb(showtimeBuilder);

      await expect(lockInventory(trx, 'missing-showtime'))
        .rejects.toMatchObject({ code: 'NOT_FOUND' });

      expect(trx.raw).not.toHaveBeenCalled();
    });

    it('throws NOT_FOUND when the showtime has already started', async () => {
      const at = new Date('2026-12-25T12:00:00.000Z');
      const showtimeBuilder = makeBuilder({
        first: { room_id: 'room-1', starts_at: at },
      });
      const seatsBuilder = makeBuilder();
      const trx = vi.fn((table) => (
        table === 'showtimes as st' ? showtimeBuilder : seatsBuilder
      ));
      trx.raw = vi.fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ at }] });

      await expect(lockInventory(trx, 'showtime-1'))
        .rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('releaseExpired', () => {
    it('expires eligible bookings and releases their seats', async () => {
      const expired = [{ id: 'booking-1' }, { id: 'booking-2' }];
      const bookingsBuilder = makeBuilder({ update: expired });
      const seatsBuilder = makeBuilder();
      const trx = vi.fn((table) => (
        table === 'bookings' ? bookingsBuilder : seatsBuilder
      ));

      await releaseExpired(trx, 'showtime-1', new Date());

      expect(bookingsBuilder.where).toHaveBeenCalledWith({
        showtime_id: 'showtime-1',
      });
      expect(bookingsBuilder.whereIn).toHaveBeenCalledWith(
        'status',
        ['held', 'pending_payment'],
      );
      expect(bookingsBuilder.update).toHaveBeenCalledWith(
        { status: 'expired' },
        ['id'],
      );
      expect(seatsBuilder.whereIn).toHaveBeenCalledWith(
        'booking_id',
        ['booking-1', 'booking-2'],
      );
      expect(seatsBuilder.update).toHaveBeenCalledWith({ booking_id: null });
    });

    it('does not update seat inventory when no booking has expired', async () => {
      const bookingsBuilder = makeBuilder({ update: [] });
      const trx = vi.fn(() => bookingsBuilder);

      await releaseExpired(trx, 'showtime-1', new Date());

      expect(trx).toHaveBeenCalledTimes(1);
    });
  });

  describe('getSeatInventory', () => {
    it('returns rows from the inventory query', async () => {
      const rows = [
        { id: 'seat-1', row: 'A', number: 1, status: 'available' },
        { id: 'seat-2', row: 'A', number: 2, status: 'held' },
      ];
      const db = vi.fn();
      db.raw = vi.fn().mockResolvedValue({ rows });

      await expect(getSeatInventory(db, 'showtime-1', new Date()))
        .resolves.toEqual(rows);

      expect(db.raw).toHaveBeenCalledTimes(1);
      expect(db.raw.mock.calls[0][1][1]).toBe('showtime-1');
    });

    it('uses the database timestamp expression when no timestamp is supplied', async () => {
      const db = vi.fn();
      db.raw = vi.fn()
        .mockReturnValueOnce('statement-timestamp-expression')
        .mockResolvedValueOnce({ rows: [] });

      await expect(getSeatInventory(db, 'showtime-1')).resolves.toEqual([]);

      expect(db.raw).toHaveBeenCalledTimes(2);
      expect(db.raw).toHaveBeenNthCalledWith(1, 'statement_timestamp()');
      expect(db.raw.mock.calls[1][1]).toEqual([
        'statement-timestamp-expression',
        'showtime-1',
      ]);
    });
  });

  describe('saveHold', () => {
    const booking = {
      id: 'booking-1',
      showtime_id: 'showtime-1',
      status: 'held',
    };
    const seats = [
      { id: 'seat-1', price: 50000 },
      { id: 'seat-2', price: 60000 },
    ];

    it('saves the booking, claims seats and inserts booking-seat records', async () => {
      const bookingsBuilder = makeBuilder();
      const showtimeSeatsBuilder = makeBuilder({ update: 2 });
      const bookingSeatsBuilder = makeBuilder();
      const trx = vi.fn((table) => {
        if (table === 'bookings') return bookingsBuilder;
        if (table === 'showtime_seats') return showtimeSeatsBuilder;
        if (table === 'booking_seats') return bookingSeatsBuilder;
        throw new Error(`Unexpected table: ${table}`);
      });

      await expect(saveHold(trx, booking, seats)).resolves.toBeUndefined();

      expect(bookingsBuilder.insert).toHaveBeenCalledWith(booking);
      expect(showtimeSeatsBuilder.where).toHaveBeenCalledWith({
        showtime_id: 'showtime-1',
      });
      expect(showtimeSeatsBuilder.whereNull).toHaveBeenCalledWith('booking_id');
      expect(showtimeSeatsBuilder.whereIn).toHaveBeenCalledWith(
        'seat_id',
        ['seat-1', 'seat-2'],
      );
      expect(showtimeSeatsBuilder.update).toHaveBeenCalledWith({
        booking_id: 'booking-1',
      });
      expect(bookingSeatsBuilder.insert).toHaveBeenCalledWith([
        {
          booking_id: 'booking-1',
          showtime_id: 'showtime-1',
          seat_id: 'seat-1',
          unit_price: 50000,
        },
        {
          booking_id: 'booking-1',
          showtime_id: 'showtime-1',
          seat_id: 'seat-2',
          unit_price: 60000,
        },
      ]);
    });

    it('throws SEAT_UNAVAILABLE when not all seats can be claimed', async () => {
      const bookingsBuilder = makeBuilder();
      const showtimeSeatsBuilder = makeBuilder({ update: 1 });
      const bookingSeatsBuilder = makeBuilder();
      const trx = vi.fn((table) => {
        if (table === 'bookings') return bookingsBuilder;
        if (table === 'showtime_seats') return showtimeSeatsBuilder;
        return bookingSeatsBuilder;
      });

      await expect(saveHold(trx, booking, seats))
        .rejects.toMatchObject({ code: 'SEAT_UNAVAILABLE' });

      expect(bookingSeatsBuilder.insert).not.toHaveBeenCalled();
    });
  });

  describe('readShowtimeSummary', () => {
    it('returns the movie, cinema, room and time of a screening', async () => {
      const db = makeDb(makeBuilder({ first: {
        id: 'showtime-1', starts_at: new Date('2026-12-25T12:00:00.000Z'), ends_at: new Date('2026-12-25T14:00:00.000Z'),
        format: '2D', movie_id: 'movie-1', movie_title: 'Chuyến tàu đêm', poster_url: null, age_rating: 'T13',
        cinema_id: 'cinema-1', cinema_name: 'CINEMA Quận 1', city: 'TP.HCM', room_id: 'room-1', room_name: 'Phòng 1',
      } }));

      await expect(readShowtimeSummary(db, 'showtime-1')).resolves.toEqual({
        id: 'showtime-1', movieId: 'movie-1', movieTitle: 'Chuyến tàu đêm', posterUrl: null, ageRating: 'T13',
        cinemaId: 'cinema-1', cinemaName: 'CINEMA Quận 1', city: 'TP.HCM', roomId: 'room-1', roomName: 'Phòng 1',
        startsAt: '2026-12-25T12:00:00.000Z', endsAt: '2026-12-25T14:00:00.000Z', format: '2D',
      });
    });

    it('returns null for an unknown screening', async () => {
      await expect(readShowtimeSummary(makeDb(makeBuilder()), 'missing')).resolves.toBeNull();
    });
  });

  describe('readHold', () => {
    const booking = {
      id: 'booking-1',
      booking_code: 'CNM123',
      showtime_id: 'showtime-1',
      status: 'held',
      user_id: 'user-1',
      total_amount: '110000',
      currency: 'VND',
      expires_at: new Date('2026-12-25T11:00:00.000Z'),
      created_at: new Date('2026-12-25T10:00:00.000Z'),
      expired: false,
    };

    it('returns the booking with ordered seat IDs and normalized total', async () => {
      const bookingBuilder = makeBuilder({ first: booking });
      const seatsBuilder = makeBuilder({ pluck: ['seat-1', 'seat-2'] });
      const trx = vi.fn((table) => (
        table === 'bookings' ? bookingBuilder : seatsBuilder
      ));
      trx.raw = vi.fn(() => 'expired-expression');

      await expect(readHold(trx, 'booking-1')).resolves.toEqual({
        id: 'booking-1',
        bookingCode: 'CNM123',
        showtimeId: 'showtime-1',
        status: 'held',
        seatIds: ['seat-1', 'seat-2'],
        combos: [],
        total: 110000,
        currency: 'VND',
        expiresAt: '2026-12-25T11:00:00.000Z',
        canCancel: true,
        createdAt: '2026-12-25T10:00:00.000Z',
      });

      expect(seatsBuilder.orderBy).toHaveBeenCalledWith('seat_id');
      expect(seatsBuilder.pluck).toHaveBeenCalledWith('seat_id');
    });

    it('throws HOLD_EXPIRED when the database reports expiration', async () => {
      const bookingBuilder = makeBuilder({
        first: { ...booking, expired: true },
      });
      const trx = vi.fn(() => bookingBuilder);
      trx.raw = vi.fn(() => 'expired-expression');

      await expect(readHold(trx, 'booking-1'))
        .rejects.toMatchObject({ code: 'HOLD_EXPIRED' });
    });

    it('throws HOLD_EXPIRED when booking status is expired', async () => {
      const bookingBuilder = makeBuilder({
        first: { ...booking, status: 'expired' },
      });
      const trx = vi.fn(() => bookingBuilder);
      trx.raw = vi.fn(() => 'expired-expression');

      await expect(readHold(trx, 'booking-1'))
        .rejects.toMatchObject({ code: 'HOLD_EXPIRED' });
    });

    it('throws SERVICE_UNAVAILABLE when guest token is missing', async () => {
      const bookingBuilder = makeBuilder({
        first: { ...booking, user_id: null, guest_token_hash: Buffer.from('hash') },
      });
      const trx = vi.fn(() => bookingBuilder);
      trx.raw = vi.fn(() => 'expired-expression');

      await expect(readHold(trx, 'booking-1'))
        .rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    });

    it('throws SERVICE_UNAVAILABLE when guest token does not match', async () => {
      const bookingBuilder = makeBuilder({
        first: { ...booking, user_id: null, guest_token_hash: Buffer.from('expected') },
      });
      const trx = vi.fn(() => bookingBuilder);
      trx.raw = vi.fn(() => 'expired-expression');

      await expect(readHold(trx, 'booking-1', Buffer.from('wrong')))
        .rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    });

    it('accepts a matching guest token hash', async () => {
      const tokenHash = Buffer.from('same-hash');
      const bookingBuilder = makeBuilder({
        first: {
          ...booking,
          user_id: null,
          guest_token_hash: tokenHash,
        },
      });
      const seatsBuilder = makeBuilder({ pluck: ['seat-1'] });
      const trx = vi.fn((table) => (
        table === 'bookings' ? bookingBuilder : seatsBuilder
      ));
      trx.raw = vi.fn(() => 'expired-expression');

      await expect(readHold(trx, 'booking-1', Buffer.from('same-hash')))
        .resolves.toMatchObject({ seatIds: ['seat-1'] });
    });
  });
});
