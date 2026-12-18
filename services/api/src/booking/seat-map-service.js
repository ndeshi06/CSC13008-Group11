import { getSeatInventory, getSeatMapTime } from './booking-repository.js';

export function getSeatMap(db, { showtimeId }) {
  return db.transaction(async (trx) => {
    const { at, cinemaId } = await getSeatMapTime(trx, showtimeId);
    const inventory = await getSeatInventory(trx, showtimeId, at);
    return {
      showtimeId,
      cinemaId,
      version: at.getTime(),
      updatedAt: at.toISOString(),
      seats: inventory.map(({ id, row, number, type, pairId, status, price }) => ({
        id, row, number, type, pairId, status, price: price ?? 0,
      })),
    };
  }, { isolationLevel: 'repeatable read', readOnly: true });
}
