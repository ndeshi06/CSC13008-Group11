import { hashOpaqueToken } from '../../src/auth/security.js';
import { getSeatInventory, saveHold } from '../../src/booking/booking-repository.js';
import { selectSeats } from '../../src/booking/seat-rules.js';
import { createTicketQrPayload } from '../../src/management/ticket-security.js';
import { demoId } from '../seeds/001_demo_catalog.js';
import { extraShowtimeIds } from './showtimes.js';
import { customerEmail } from './users.js';

const scenarios = Array.from({ length: 24 }, (_, index) => ({
  bookingId: demoId(4000 + index),
  paymentId: demoId(5000 + index),
  // Retain four historical sales and demo future confirmed, cancelled and expired bookings.
  showtimeId: extraShowtimeIds[index < 4 ? index : index + 2],
  status: index < 16 ? 'confirmed' : index < 20 ? 'cancelled' : 'expired',
  guest: index === 14 || index === 15,
  checkedIn: index < 4,
  seatCount: index % 3 + 1,
  couple: index % 4 === 0,
  comboQuantity: index % 4,
  index,
}));

function fixtureSeats(inventory, { couple, seatCount }) {
  const available = inventory.filter(({ status }) => status === 'available');
  if (couple) {
    const first = available.find(({ type }) => type === 'couple');
    if (!first) throw new Error('No couple seat pair is available for the demo booking.');
    return selectSeats(inventory, available.filter(({ pairId }) => pairId === first.pairId).map(({ id }) => id));
  }
  const ids = available.filter(({ type }) => type !== 'couple').slice(0, seatCount).map(({ id }) => id);
  if (ids.length !== seatCount) throw new Error('There are too few seats for the demo booking.');
  return selectSeats(inventory, ids);
}

export async function seedBookings(trx, { users, staff, admin, now, qrSecret }) {
  const existing = new Set(await trx('bookings').whereIn('id', scenarios.map(({ bookingId }) => bookingId)).pluck('id'));
  for (const scenario of scenarios) {
    const { bookingId, paymentId, showtimeId, status, guest, checkedIn, comboQuantity, index } = scenario;
    if (existing.has(bookingId)) continue;

    // Match the order used by the booking flow when claiming inventory.
    const showtime = await trx('showtimes as st').join('rooms as r', 'r.id', 'st.room_id')
      .where('st.id', showtimeId).forShare().first('st.starts_at', 'st.status', 'r.cinema_id');
    if (showtime.status === 'cancelled') throw new Error('A demo booking references a cancelled showtime.');
    await trx('showtime_seats').where({ showtime_id: showtimeId }).orderBy('seat_id').forUpdate().select('seat_id');

    const seats = fixtureSeats(await getSeatInventory(trx, showtimeId, now), scenario);
    const combos = comboQuantity ? await trx('combos').where({ cinema_id: showtime.cinema_id, is_active: true })
      .orderBy('id').limit(comboQuantity > 1 ? 2 : 1) : [];
    const createdAt = new Date(Math.min(showtime.starts_at.getTime(), now.getTime()) - 60 * 60_000);
    const expiresAt = new Date(createdAt.getTime() + 10 * 60_000);
    const paymentTime = new Date(createdAt.getTime() + 2 * 60_000);
    const customer = users.get(customerEmail(index % 12));
    const lineItems = combos.map((combo) => ({
      booking_id: bookingId, combo_id: combo.id, quantity: comboQuantity, unit_price: combo.price,
    }));
    const amount = seats.reduce((total, seat) => total + seat.price, 0) +
      lineItems.reduce((total, item) => total + item.quantity * item.unit_price, 0);

    const booking = {
      id: bookingId, booking_code: `CNMDEMO${String(index + 1).padStart(3, '0')}`, showtime_id: showtimeId,
      status, total_amount: amount, currency: 'VND', created_at: createdAt,
      expires_at: status === 'confirmed' ? null : expiresAt,
      user_id: guest ? null : customer.id,
      customer_email: guest ? `guest${index - 13}@example.test` : customer.email,
      customer_name: guest ? `Khách vãng lai ${index - 13}` : customer.full_name,
    };

    if (status === 'confirmed') {
      await saveHold(trx, booking, seats);
      const checkedInBy = staff.cinema_id === showtime.cinema_id ? staff.id : admin.id;
      await trx('tickets').insert(seats.map((seat, seatIndex) => {
        const id = demoId(6000 + index * 10 + seatIndex);
        return {
          id, booking_id: bookingId, seat_id: seat.id,
          qr_payload_hash: hashOpaqueToken(createTicketQrPayload(id, qrSecret)),
          created_at: paymentTime,
          checked_in_at: checkedIn ? new Date(showtime.starts_at.getTime() - 15 * 60_000) : null,
          checked_in_by: checkedIn ? checkedInBy : null,
        };
      }));
    } else {
      await trx('bookings').insert(booking);
      await trx('booking_seats').insert(seats.map(({ id, price }) => ({
        booking_id: bookingId, showtime_id: showtimeId, seat_id: id, unit_price: price,
      })));
    }

    if (lineItems.length) await trx('booking_combos').insert(lineItems);
    if (status !== 'cancelled') {
      await trx('core_payment_sessions').insert({
        id: paymentId, booking_id: bookingId, status: status === 'confirmed' ? 'succeeded' : 'expired',
        amount, currency: 'VND', expires_at: expiresAt, created_at: createdAt,
        updated_at: status === 'confirmed' ? paymentTime : expiresAt,
      });
    }
  }

  return trx('core_payment_sessions').whereIn('id', scenarios.map(({ paymentId }) => paymentId)).orderBy('id');
}
