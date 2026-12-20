import { assertDemoSeedAllowed } from '../../../../packages/shared/demo/config.js';

const paymentFields = [
  'id',
  'booking_id',
  'status',
  'amount',
  'currency',
  'expires_at',
  'created_at',
  'updated_at',
];

const comparedFields = paymentFields.filter((field) => field !== 'id');

function fieldsMatch(expected, stored) {
  return comparedFields.every((field) => {
    const value = stored[field];
    return expected[field] instanceof Date || value instanceof Date
      ? new Date(expected[field]).getTime() === new Date(value).getTime()
      : String(expected[field]) === String(value);
  });
}

export async function seedDemoPayments(db, payments, env = process.env) {
  assertDemoSeedAllowed(env);
  if (!Array.isArray(payments) || !payments.length || payments.some(({ status }) => !['succeeded', 'expired'].includes(status))) {
    throw new Error('Expected terminal payment sessions in the demo manifest.');
  }

  const paymentRows = payments.map((payment) =>
    Object.fromEntries(paymentFields.map((field) => [field, payment[field]]))
  );

  await db.transaction(async (trx) => {
    await trx('payment_sessions').insert(paymentRows).onConflict('id').ignore();
    const stored = await trx('payment_sessions').whereIn('id', paymentRows.map(({ id }) => id));
    const byId = new Map(stored.map((payment) => [payment.id, payment]));

    if (
      stored.length !== paymentRows.length ||
      paymentRows.some((payment) => !fieldsMatch(payment, byId.get(payment.id)))
    ) {
      throw new Error('An existing payment session conflicts with the demo manifest.');
    }
  });
}
