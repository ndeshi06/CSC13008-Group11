import { demoId } from '../seeds/001_demo_catalog.js';

export const cinemaIds = [demoId(1), demoId(60)];
const extraRooms = [
  { id: demoId(300), cinema_id: cinemaIds[0], name: 'Phòng 2', supported_formats: ['2D', '3D'] },
  { id: demoId(301), cinema_id: cinemaIds[0], name: 'Phòng 3', supported_formats: ['IMAX'] },
  { id: demoId(302), cinema_id: cinemaIds[1], name: 'Phòng 2', supported_formats: ['2D'] },
  { id: demoId(303), cinema_id: cinemaIds[1], name: 'Phòng 3', supported_formats: ['2D', '3D'] },
];
export const roomIds = [demoId(2), demoId(61), ...extraRooms.map(({ id }) => id)];

const comboNames = [
  ['Bắp rang bơ', 'Bắp rang bơ cỡ vừa.', 49_000],
  ['Combo đôi', 'Bắp lớn và hai ly nước ngọt.', 119_000],
  ['Bắp vị phô mai', 'Bắp phô mai và một ly trà chanh.', 89_000],
  ['Combo gia đình', 'Hai phần bắp lớn và bốn ly nước.', 199_000],
  ['Nước suối', 'Một chai nước suối 500 ml.', 20_000],
];

export async function seedVenues(trx) {
  // Keep this venue outside the scheduling and booking fixtures for the admin demo.
  await trx('cinemas').insert({
    id: demoId(63), name: 'Cinema Demo Thủ Đức', address: '123 Võ Văn Ngân', city: 'TP. Hồ Chí Minh',
    phone: '02812345679', email: 'thuduc@cinema.example',
  }).onConflict('id').ignore();
  await trx('rooms').insert(extraRooms).onConflict('id').ignore();
  const seats = roomIds.flatMap((roomId, roomIndex) => Array.from({ length: 96 }, (_, index) => {
    const row = Math.floor(index / 12);
    return {
      id: demoId(1000 + roomIndex * 100 + index),
      room_id: roomId,
      row_label: 'ABCDEFGH'[row],
      seat_number: index % 12 + 1,
      seat_type: row === 7 ? 'couple' : row >= 5 ? 'vip' : 'standard',
      pair_id: row === 7 ? demoId(2000 + roomIndex * 6 + Math.floor(index % 12 / 2)) : null,
      is_active: !(roomIndex >= 2 && index === 59),
    };
  }));
  await trx('seats').insert(seats).onConflict(['room_id', 'row_label', 'seat_number']).ignore();

  // The first cinema and Đà Nẵng's standard 3D price are covered by the base catalog.
  const prices = [
    ['2D', 'standard', 85_000], ['2D', 'vip', 100_000], ['2D', 'couple', 115_000],
    ['3D', 'vip', 120_000], ['3D', 'couple', 135_000],
  ];
  await trx('pricing_rules').insert(prices.map(([format, seatType, price], index) => ({
    id: demoId(400 + index),
    cinema_id: cinemaIds[1],
    name: format + ' ' + seatType,
    format,
    seat_type: seatType,
    price,
  }))).onConflict().ignore();

  await trx('combos').insert(cinemaIds.flatMap((cinemaId, cinemaIndex) =>
    comboNames.slice(cinemaIndex === 0 ? 1 : 0).map(([name, description, price], index) => ({
      id: demoId(500 + cinemaIndex * 10 + index),
      cinema_id: cinemaId,
      name,
      description,
      price,
      is_active: name !== 'Combo gia đình',
    })))).onConflict('id').ignore();
}
