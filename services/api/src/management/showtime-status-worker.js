export async function advanceShowtimeStatuses(db, now = new Date()) {
  const started = await db('showtimes')
    .where({ status: 'on_sale' })
    .where('starts_at', '<=', now)
    .update({ status: 'started' });
  const completed = await db('showtimes')
    .where({ status: 'started' })
    .where('ends_at', '<=', now)
    .update({ status: 'completed' });

  return { started, completed };
}
