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
  const formats = ['2D', '3D', 'IMAX'];
  const seatTypes = ['standard', 'vip', 'couple'];
  const durationMinutes = 105;
  const tomorrow = new Date();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  tomorrow.setUTCHours(12, 0, 0, 0);

  await db.transaction(async (trx) => {
    await trx('cinemas').insert({
      id: cinemaId, name: 'Cinema Demo', address: '12 Nguyễn Văn Cừ', city: 'TP. Hồ Chí Minh',
    }).onConflict('id').ignore();
    await trx('rooms').insert({
      id: roomId, cinema_id: cinemaId, name: 'Phòng 1', supported_formats: formats,
    }).onConflict('id').ignore();
    await trx('seats').insert([
      { id: demoId(10), room_id: roomId, row_label: 'A', seat_number: 1, seat_type: 'standard' },
      { id: demoId(11), room_id: roomId, row_label: 'A', seat_number: 2, seat_type: 'vip' },
      { id: demoId(12), room_id: roomId, row_label: 'B', seat_number: 1, seat_type: 'couple', pair_id: pairId },
      { id: demoId(13), room_id: roomId, row_label: 'B', seat_number: 2, seat_type: 'couple', pair_id: pairId },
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

    await trx('showtimes').insert(formats.map((format, index) => {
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
    })).onConflict('id').ignore();

    const pricingRules = formats.flatMap((format, formatIndex) => seatTypes.map((seatType, seatIndex) => ({
      id: demoId(30 + formatIndex * seatTypes.length + seatIndex),
      cinema_id: cinemaId,
      name: format + ' ' + seatType,
      seat_type: seatType,
      format,
      price: 80_000 + formatIndex * 20_000 + seatIndex * 15_000,
    })));
    await trx('pricing_rules').insert(pricingRules).onConflict('id').ignore();
    await trx('combos').insert({
      id: demoId(50), cinema_id: cinemaId, name: 'Combo bắp nước',
      description: 'Một phần bắp rang và hai ly nước.', price: 95_000,
    }).onConflict('id').ignore();
  });
}
