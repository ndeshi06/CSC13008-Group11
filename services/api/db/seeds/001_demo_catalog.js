import bcrypt from 'bcrypt';

const demoId = (number) => '5db5b71b-e7bd-4708-a970-' + String(number).padStart(12, '0');

export async function seed(db) {
  const cinemaId = demoId(1);
  const roomId = demoId(2);
  const genreId = demoId(3);
  const movieId = demoId(4);
  const pairId = demoId(5);
  const comingSoonId = demoId(6);
  const endedId = demoId(7);
  const dramaGenreId = demoId(8);
  const secondCinemaId = demoId(60);
  const secondRoomId = demoId(61);
  const formats = ['2D', '3D', 'IMAX'];
  const seatTypes = ['standard', 'vip', 'couple'];
  const durationMinutes = 105;
  const tomorrow = new Date();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  tomorrow.setUTCHours(12, 0, 0, 0);

  await db.transaction(async (trx) => {
    await trx('cinemas').insert([
      { id: cinemaId, name: 'Cinema Demo', address: '12 Nguyễn Văn Cừ', city: 'TP. Hồ Chí Minh' },
      { id: secondCinemaId, name: 'Cinema Demo Đà Nẵng', address: '45 Bạch Đằng', city: 'Đà Nẵng' },
    ]).onConflict('id').ignore();
    await trx('rooms').insert([
      { id: roomId, cinema_id: cinemaId, name: 'Phòng 1', supported_formats: formats },
      { id: secondRoomId, cinema_id: secondCinemaId, name: 'Phòng 1', supported_formats: ['3D'] },
    ]).onConflict('id').ignore();
    await trx('seats').insert([
      { id: demoId(10), room_id: roomId, row_label: 'A', seat_number: 1, seat_type: 'standard' },
      { id: demoId(11), room_id: roomId, row_label: 'A', seat_number: 2, seat_type: 'vip' },
      { id: demoId(12), room_id: roomId, row_label: 'B', seat_number: 1, seat_type: 'couple', pair_id: pairId },
      { id: demoId(13), room_id: roomId, row_label: 'B', seat_number: 2, seat_type: 'couple', pair_id: pairId },
      ...Array.from({ length: 8 }, (_, index) => ({ id: demoId(70 + index), room_id: roomId, row_label: 'C', seat_number: index + 1, seat_type: 'standard' })),
      { id: demoId(62), room_id: secondRoomId, row_label: 'A', seat_number: 1, seat_type: 'standard' },
    ]).onConflict('id').ignore();
    await trx('genres').insert([
      { id: genreId, name: 'Phiêu lưu' },
      { id: dramaGenreId, name: 'Tâm lý' },
    ]).onConflict('id').ignore();
    await trx('movies').insert([
      {
        id: movieId,
        title: 'Chuyến tàu đêm',
        slug: 'chuyen-tau-dem',
        synopsis: 'Một chuyến đi bất ngờ qua những ga tàu ven biển.',
        duration_minutes: durationMinutes,
        age_rating: 'P',
        poster_url: 'https://placehold.co/600x900/png?text=Chuyen+tau+dem',
        release_date: '2026-12-01',
        status: 'now_showing',
      },
      {
        id: comingSoonId,
        title: 'Ga cuối mùa đông',
        slug: 'ga-cuoi-mua-dong',
        synopsis: 'Hai người bạn gặp lại nhau tại một ga tàu miền núi.',
        duration_minutes: 112,
        age_rating: 'T13',
        poster_url: 'https://placehold.co/600x900/png?text=Ga+cuoi+mua+dong',
        release_date: '2026-12-20',
        status: 'coming_soon',
      },
      {
        id: endedId,
        title: 'Trạm ký ức',
        slug: 'tram-ky-uc',
        synopsis: 'Một nhiếp ảnh gia trở về quê nhà để tìm lại những bức ảnh cũ.',
        duration_minutes: 96,
        age_rating: 'P',
        poster_url: 'https://placehold.co/600x900/png?text=Tram+ky+uc',
        release_date: '2026-11-15',
        status: 'ended',
      },
    ]).onConflict('id').ignore();
    await trx('movie_genres').insert([
      { movie_id: movieId, genre_id: genreId },
      { movie_id: comingSoonId, genre_id: genreId },
      { movie_id: comingSoonId, genre_id: dramaGenreId },
    ]).onConflict(['movie_id', 'genre_id']).ignore();

    const showtimes = formats.map((format, index) => {
      const startsAt = new Date(tomorrow);
      startsAt.setUTCDate(startsAt.getUTCDate() + index);
      return {
        id: demoId(20 + index),
        room_id: roomId,
        movie_id: movieId,
        starts_at: startsAt,
        ends_at: new Date(startsAt.getTime() + durationMinutes * 60_000),
        format,
        status: 'on_sale',
      };
    });
    const afternoon = new Date(tomorrow);
    afternoon.setUTCHours(8, 30, 0, 0);
    showtimes.push({
      id: demoId(23),
      room_id: secondRoomId,
      movie_id: comingSoonId,
      starts_at: afternoon,
      ends_at: new Date(afternoon.getTime() + 112 * 60_000),
      format: '3D',
      status: 'on_sale',
    });
    // Keep future schedules and refresh expired occurrences of these seeded identities.
    await trx('showtimes').insert(showtimes).onConflict('id').merge(['starts_at', 'ends_at'])
      .where('showtimes.status', 'on_sale')
      .whereColumn('showtimes.movie_id', 'excluded.movie_id')
      .whereColumn('showtimes.room_id', 'excluded.room_id')
      .whereColumn('showtimes.format', 'excluded.format')
      .where('showtimes.starts_at', '<=', trx.fn.now());

    const pricingRules = formats.flatMap((format, formatIndex) => seatTypes.map((seatType, seatIndex) => ({
      id: demoId(30 + formatIndex * seatTypes.length + seatIndex),
      cinema_id: cinemaId,
      name: format + ' ' + seatType,
      seat_type: seatType,
      format,
      price: 80_000 + formatIndex * 20_000 + seatIndex * 15_000,
    })));
    pricingRules.push({
      id: demoId(39), cinema_id: secondCinemaId, name: '3D standard',
      seat_type: 'standard', format: '3D', price: 105_000,
    });
    await trx('pricing_rules').insert(pricingRules).onConflict('id').ignore();
    await trx('combos').insert({
      id: demoId(50), cinema_id: cinemaId, name: 'Combo bắp nước',
      description: 'Một phần bắp rang và hai ly nước.', price: 95_000,
    }).onConflict('id').ignore();
  });

  const demoCinemaId = demoId(1);
  const demoAccounts = [
    ['DEMO_ADMIN_EMAIL', 'DEMO_ADMIN_PASSWORD', 'admin', null, 'Quản trị demo'],
    ['DEMO_MANAGER_EMAIL', 'DEMO_MANAGER_PASSWORD', 'manager', demoCinemaId, 'Quản lý demo'],
    ['DEMO_STAFF_EMAIL', 'DEMO_STAFF_PASSWORD', 'staff', demoCinemaId, 'Nhân viên demo'],
  ];
  for (const [emailKey, passwordKey, role, cinemaId, fullName] of demoAccounts) {
    const email = process.env[emailKey]?.trim().toLowerCase();
    const password = process.env[passwordKey];
    if (!email && !password) continue;
    if (!email || !password || Buffer.byteLength(password, 'utf8') < 12 || Buffer.byteLength(password, 'utf8') > 72) {
      throw new Error(`${emailKey}/${passwordKey} must be set together; password must contain 12–72 UTF-8 bytes.`);
    }
    const existing = await db('users').where({ email }).first('id');
    if (existing) continue;
    await db('users').insert({
      full_name: fullName, email, password_hash: await bcrypt.hash(password, 12), role,
      cinema_id: cinemaId, email_verified_at: db.fn.now(), is_active: true,
    });
  }
}
