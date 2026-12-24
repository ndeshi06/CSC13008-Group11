import { describe, expect, it, vi } from 'vitest';
import { advanceShowtimeStatuses } from '../src/management/showtime-status-worker.js';

function makeDb(updateResults) {
  const queries = [];
  const db = vi.fn(() => {
    const query = {
      where: vi.fn(() => query),
      update: vi.fn().mockResolvedValue(updateResults[queries.length]),
    };
    queries.push(query);
    return query;
  });
  return { db, queries };
}

describe('advanceShowtimeStatuses', () => {
  it('starts on-sale showtimes at their scheduled start and completes ended showtimes', async () => {
    const now = new Date('2026-12-24T10:00:00.000Z');
    const { db, queries } = makeDb([2, 1]);

    await expect(advanceShowtimeStatuses(db, now)).resolves.toEqual({ started: 2, completed: 1 });

    expect(db).toHaveBeenCalledTimes(2);
    expect(queries[0].where).toHaveBeenNthCalledWith(1, { status: 'on_sale' });
    expect(queries[0].where).toHaveBeenNthCalledWith(2, 'starts_at', '<=', now);
    expect(queries[0].update).toHaveBeenCalledWith({ status: 'started' });
    expect(queries[1].where).toHaveBeenNthCalledWith(1, { status: 'started' });
    expect(queries[1].where).toHaveBeenNthCalledWith(2, 'ends_at', '<=', now);
    expect(queries[1].update).toHaveBeenCalledWith({ status: 'completed' });
  });

  it('does nothing when no showtime has reached its scheduled transition', async () => {
    const { db } = makeDb([0, 0]);

    await expect(advanceShowtimeStatuses(db, new Date('2026-12-24T10:00:00.000Z')))
      .resolves.toEqual({ started: 0, completed: 0 });
  });
});
