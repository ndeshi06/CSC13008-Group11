import { BookingError } from '../booking-service.js';

function invalid(message) {
  throw new BookingError('INVALID_SEAT_SELECTION', message);
}

// Inventory is ordered by row and seat number. Neighbours in the same open
// segment are adjacent standard/VIP seats, irrespective of price.
function checkGaps(inventory, selected) {
  const open = inventory.filter((seat) => seat.status === 'available' && seat.type !== 'couple');
  let start = 0;
  for (let end = 1; end <= open.length; end++) {
    const prev = open[end - 1];
    const next = open[end];
    if (next && prev.row === next.row && prev.number + 1 === next.number) continue;

    // Ignore pre-existing singles and the two-seat exception in the contract.
    if (end - start > 2) {
      for (let i = start; i < end; i++) {
        if (selected.has(open[i].id)) continue;
        const leftBlocked = i === start || selected.has(open[i - 1].id);
        const rightBlocked = i === end - 1 || selected.has(open[i + 1].id);
        if (leftBlocked && rightBlocked) invalid('Selection would leave a single empty seat.');
      }
    }
    start = end;
  }
}

export function selectSeats(inventory, seatIds) {
  const selected = new Set(seatIds);
  const seats = inventory.filter((seat) => selected.has(seat.id));
  if (seats.length !== seatIds.length) invalid('Seat does not belong to this showtime.');
  if (seats.some((seat) => seat.status !== 'available')) {
    throw new BookingError('SEAT_UNAVAILABLE', 'One or more seats are unavailable.');
  }
  for (const seat of seats) {
    if (seat.type !== 'couple') continue;
    const pair = inventory.filter((other) => other.pairId === seat.pairId);
    if (pair.length !== 2 || pair[0].row !== pair[1].row || pair[1].number !== pair[0].number + 1 ||
        !pair.every((other) => selected.has(other.id))) {
      invalid('Select both seats of a valid couple pair.');
    }
  }
  checkGaps(inventory, selected);
  return seats;
}
