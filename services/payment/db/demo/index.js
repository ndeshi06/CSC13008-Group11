import { assertDemoSeedAllowed } from '../../../../packages/shared/demo/config.js';

const comparedFields = ['booking_id', 'status', 'amount', 'currency', 'created_at', 'updated_at', 'expires_at'];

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
  await db.transaction(async (trx) => {
    await trx('payment_sessions').insert(payments).onConflict('id').ignore();
    const stored = await trx('payment_sessions').whereIn('id', payments.map(({ id }) => id));
    const byId = new Map(stored.map((payment) => [payment.id, payment]));
    if (stored.length !== payments.length || payments.some((payment) => !fieldsMatch(payment, byId.get(payment.id)))) {
      throw new Error('An existing payment session conflicts with the demo manifest.');
    }
  });
}
