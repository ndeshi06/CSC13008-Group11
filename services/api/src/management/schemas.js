import { z } from 'zod';

const uuid = z.string().uuid();
const formats = z.enum(['2D', '3D', 'IMAX']);
const seatTypes = z.enum(['standard', 'vip', 'couple']);
const roles = z.enum(['customer', 'staff', 'manager', 'admin']);
const cityText = (max) => z.string().trim().min(1).max(max);

function patch(schema) {
  return schema.partial().strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.');
}

export const cinemaInput = z.object({
  name: cityText(150),
  address: cityText(300),
  city: cityText(100),
  phone: z.string().trim().regex(/^\+?[0-9]{9,15}$/).nullable().optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  isActive: z.boolean().optional(),
}).strict();
export const cinemaUpdate = patch(cinemaInput);

const movieFields = {
  title: cityText(200),
  slug: z.string().trim().min(1).max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  synopsis: z.string().max(10_000),
  durationMinutes: z.number().int().min(1).max(600),
  ageRating: z.enum(['P', 'K', 'T13', 'T16', 'T18', 'C']),
  posterUrl: z.string().url().max(2048),
  trailerUrl: z.url({ protocol: /^https?$/ }).max(2048).nullable().optional(),
  releaseDate: z.iso.date(),
  status: z.enum(['coming_soon', 'now_showing', 'ended']),
  genreIds: z.array(uuid).min(1).max(50).refine((ids) => new Set(ids).size === ids.length),
};
export const movieInput = z.object(movieFields).strict();
export const movieUpdate = patch(movieInput);

const genreInput = z.object({ name: cityText(80) }).strict();
export { genreInput };
export const genreUpdate = patch(genreInput);

const roomFields = {
  cinemaId: uuid,
  name: cityText(100),
  supportedFormats: z.array(formats).min(1).max(3).refine((items) => new Set(items).size === items.length),
  isActive: z.boolean(),
};
export const roomInput = z.object(roomFields).strict();
export const roomUpdate = patch(roomInput);

const pricingRuleFields = {
  cinemaId: uuid,
  name: cityText(100),
  seatType: seatTypes,
  format: formats,
  price: z.number().int().min(0).max(100_000_000),
  isActive: z.boolean(),
};
export const pricingRuleInput = z.object(pricingRuleFields).strict();
export const pricingRuleUpdate = patch(pricingRuleInput);

const comboFields = {
  name: cityText(150),
  description: z.string().trim().max(1000),
  price: z.number().int().min(0).max(100_000_000),
  imageUrl: z.union([z.string().url().max(2048), z.null()]),
  cinemaId: uuid,
  isActive: z.boolean(),
};
export const comboInput = z.object(comboFields).strict();
export const comboUpdate = patch(comboInput);

const seatDefinition = z.object({
  id: uuid,
  row: z.string().trim().min(1).max(5),
  number: z.number().int().min(1).max(1000),
  type: seatTypes,
  pairId: z.union([uuid, z.null()]),
  isActive: z.boolean(),
}).strict().refine((seat) => (seat.type === 'couple') === Boolean(seat.pairId), {
  path: ['pairId'],
  message: 'Couple seats require a pairId; other seats must not have one.',
});

export const roomSeatLayout = z.object({
  roomId: uuid,
  seats: z.array(seatDefinition).min(1).max(1000),
}).strict().superRefine(({ seats }, context) => {
  const positions = new Set();
  const ids = new Set();
  const pairs = new Map();
  for (const seat of seats) {
    const position = `${seat.row.toUpperCase()}:${seat.number}`;
    if (positions.has(position)) {
      context.addIssue({ code: 'custom', path: ['seats'], message: 'Seat positions must be unique.' });
    }
    positions.add(position);
    if (ids.has(seat.id)) {
      context.addIssue({ code: 'custom', path: ['seats'], message: 'Seat IDs must be unique.' });
    }
    ids.add(seat.id);
    if (seat.pairId) {
      const pair = pairs.get(seat.pairId) ?? [];
      pair.push(seat);
      pairs.set(seat.pairId, pair);
    }
  }
  for (const pair of pairs.values()) {
    if (pair.length !== 2 || pair[0].row !== pair[1].row || Math.abs(pair[0].number - pair[1].number) !== 1) {
      context.addIssue({ code: 'custom', path: ['seats'], message: 'Couple seats must form an adjacent pair in one row.' });
    }
  }
});

export const showtimeInput = z.object({
  movieId: uuid,
  cinemaId: uuid,
  roomId: uuid,
  startsAt: z.iso.datetime({ offset: true }),
  format: formats,
}).strict();
export const showtimeUpdate = showtimeInput.omit({ cinemaId: true }).partial().strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required.');
export const showtimeStatusInput = z.object({
  status: z.enum(['on_sale', 'started', 'completed', 'cancelled']),
}).strict();

export const userAccessInput = z.object({
  role: roles,
  cinemaId: z.union([uuid, z.null()]),
  isActive: z.boolean(),
}).strict().refine(({ role, cinemaId }) => ['staff', 'manager'].includes(role) === Boolean(cinemaId), {
  path: ['cinemaId'],
  message: 'staff/manager require a cinema assignment; customer/admin require null.',
});

export const checkInInput = z.object({ qrPayload: z.string().trim().min(1).max(4096) }).strict();

export function parsePageQuery(query) {
  const schema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  }).strict();
  return schema.safeParse(query);
}

export function parseUuid(value) {
  return uuid.safeParse(value);
}

export function zodDetails(error) {
  return error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message }));
}
