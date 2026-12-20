import { demoId, seedBaseCatalog } from '../seeds/001_demo_catalog.js';

const genres = ['Phiêu lưu', 'Tâm lý', 'Hành động', 'Hài', 'Kinh dị', 'Khoa học viễn tưởng', 'Hoạt hình', 'Lãng mạn'];
const genreIds = [demoId(3), demoId(8), ...genres.slice(2).map((_, index) => demoId(100 + index))];
const trailers = [
  'https://peach.blender.org/trailer-page/',
  'https://www.youtube.com/watch?v=HOfdboHvshg',
];

const films = [
  ['Hải đăng mùa bão', 'hai-dang-mua-bao', 'Hai chị em giữ ngọn hải đăng sáng trong đêm bão để dẫn đường cho thuyền đánh cá.', 104, 'T13', [0, 1]],
  ['Bản đồ của Gió', 'ban-do-cua-gio', 'Một người chuyển thư lần theo bản đồ vẽ tay qua những ngôi làng trên mây.', 98, 'P', [0, 6]],
  ['Ngã tư lúc nửa đêm', 'nga-tu-luc-nua-dem', 'Một tài xế phát hiện mọi chuyến xe trong đêm đều dẫn về cùng một ngã tư.', 112, 'T16', [2, 4]],
  ['Chủ nhật ở tiệm sách', 'chu-nhat-o-tiem-sach', 'Hai người xa lạ cùng tìm một cuốn sách đã thất lạc suốt hai mươi năm.', 97, 'P', [1, 7]],
  ['Đường đua Mê Kông', 'duong-dua-me-kong', 'Một đội đua xuồng phải học cách phối hợp để về đích trong mùa nước nổi.', 109, 'T13', [0, 2]],
  ['Sáu lần lỡ hẹn', 'sau-lan-lo-hen', 'Một cặp đôi liên tục lỡ hẹn vì những sự cố khó tin trên đường đến quán quen.', 94, 'P', [3, 7]],
  ['Trạm không gian thứ chín', 'tram-khong-gian-thu-chin', 'Phi hành đoàn thử tìm nguồn phát tín hiệu từ một trạm nghiên cứu đã ngừng hoạt động.', 128, 'T13', [0, 5]],
  ['Căn phòng không cửa sổ', 'can-phong-khong-cua-so', 'Bản ghi âm trong căn phòng bị bỏ quên buộc một nhà báo xem lại ký ức của mình.', 108, 'T18', [1, 4]],
  ['Đội cứu hộ Sao Biển', 'doi-cuu-ho-sao-bien', 'Ba sinh vật biển nhỏ lập đội cứu hộ sau khi rạn san hô bị một cơn sóng lớn tàn phá.', 86, 'P', [0, 6]],
  ['Mùa cam cuối phố', 'mua-cam-cuoi-pho', 'Người chủ vườn tìm lại tình bạn cũ khi chuẩn bị cho vụ cam cuối cùng.', 101, 'P', [1, 7]],
  ['Kẹt thang máy ngày Tết', 'ket-thang-may-ngay-tet', 'Những người hàng xóm lần đầu trò chuyện khi thang máy dừng giữa tầng.', 91, 'K', [1, 3]],
  ['Dấu vết trên tuyết', 'dau-vet-tren-tuyet', 'Một đội kiểm lâm băng qua sườn núi để tìm người leo núi mất liên lạc.', 119, 'T16', [0, 2]],
  ['Tín hiệu từ đáy biển', 'tin-hieu-tu-day-bien', 'Một kỹ sư âm thanh nghe thấy thông điệp lặp lại dưới đáy một vịnh sâu.', 115, 'T13', [1, 5]],
  ['Khách sạn Đom Đóm', 'khach-san-dom-dom', 'Một đàn đom đóm vô tình biến khu vườn thành khách sạn cho côn trùng đi lạc.', 84, 'P', [3, 6]],
  ['Quỹ đạo thứ hai', 'quy-dao-thu-hai', 'Một phi công thử nghiệm được giao tìm cách đưa vệ tinh lạc quỹ đạo về nhà.', 123, 'T13', [2, 5]],
  ['Hẹn nhau ở bến phà', 'hen-nhau-o-ben-pha', 'Hai bạn cũ trở về bến phà trước ngày chuyến cuối cùng rời bờ.', 106, 'P', [1, 7]],
  ['Nhà hát dưới lòng đất', 'nha-hat-duoi-long-dat', 'Một nhóm nhạc công đi tìm bản tổng phổ bị giấu sau sân khấu cũ.', 113, 'T16', [1, 4]],
  ['Tàu giấy vượt mây', 'tau-giay-vuot-may', 'Một cậu bé gấp con tàu giấy đủ lớn để cùng bạn bè vượt qua tầng mây.', 88, 'P', [0, 6]],
  ['Bữa tối của bảy vị khách', 'bua-toi-cua-bay-vi-khach', 'Bảy thực khách vào nhầm phòng tiệc rồi quyết định cùng nấu một bữa tối.', 96, 'K', [1, 3]],
  ['Bóng đèn đỏ', 'bong-den-do', 'Một thợ điện nhận ra bóng đèn đỏ luôn bật lên trước khi căn nhà đổi chỗ.', 102, 'T18', [4, 5]],
  ['Thành phố chạy bộ', 'thanh-pho-chay-bo', 'Một người giao hàng và một vận động viên tìm cách hoàn thành cuộc chạy tiếp sức.', 100, 'T13', [2, 3]],
  ['Những mùa nước cạn', 'nhung-mua-nuoc-can', 'Một gia đình về quê kiểm đếm những bức ảnh còn lại sau một mùa khô dài.', 110, 'T13', [1, 7]],
  ['Đường về đảo Mít', 'duong-ve-dao-mit', 'Các bạn nhỏ sửa chiếc thuyền đồ chơi để cùng tìm hòn đảo trong chuyện kể.', 83, 'P', [0, 6]],
  ['Chuyến bay không số', 'chuyen-bay-khong-so', 'Một đội cơ khí phải hạ chiếc máy bay thử nghiệm trước khi giông kéo đến.', 116, 'T16', [2, 5]],
  ['Tiếng cười ở tầng ba', 'tieng-cuoi-o-tang-ba', 'Một gia đình tập diễn hài cho buổi liên hoan toàn khu nhà.', 90, 'P', [1, 3]],
  ['Con ngõ sau màn mưa', 'con-ngo-sau-man-mua', 'Một nhiếp ảnh gia lần theo những bóng người chỉ xuất hiện trong ảnh chụp lúc mưa.', 105, 'T16', [1, 4]],
  ['Mùa hè gửi lại', 'mua-he-gui-lai', 'Hai người bạn trao nhau những lá thư đã viết từ mùa hè đầu tiên xa nhà.', 99, 'P', [1, 7]],
];

export const extraMovieIds = films.map((_, index) => demoId(200 + index));
export const nowShowingIds = [demoId(4), ...extraMovieIds.slice(0, 14)];

export async function seedMovies(trx, atLocalDay) {
  const baseMovies = [demoId(4), demoId(6), demoId(7)];
  const releaseDate = (offset) => atLocalDay(offset, 12).toISOString().slice(0, 10);
  const existingMovies = new Set(await trx('movies').whereIn('id', extraMovieIds).pluck('id'));
  const movieOverrides = Object.fromEntries(baseMovies.map((id, index) => [
    id, { trailer_url: trailers[index % trailers.length], release_date: releaseDate([-7, 1, -90][index]) },
  ]));
  await seedBaseCatalog(trx, { movieOverrides, preserveGenres: true });
  if (existingMovies.size === 0) {
    for (const [index, id] of baseMovies.entries()) {
      await trx('movies').where({ id }).whereNull('trailer_url').update({ trailer_url: trailers[index % trailers.length] });
    }
  }
  await trx('genres').insert(genres.slice(2).map((name, index) => ({
    id: genreIds[index + 2], name,
  }))).onConflict('id').ignore();
  await trx('movies').insert(films.map(([title, slug, synopsis, duration, rating], index) => ({
    id: extraMovieIds[index],
    title,
    slug,
    synopsis,
    duration_minutes: duration,
    age_rating: rating,
    poster_url: 'https://placehold.co/600x900/png?text=' + encodeURIComponent(title),
    trailer_url: trailers[index % trailers.length],
    release_date: releaseDate(index < 14 ? -2 - index : index < 21 ? 2 + index - 14 : -60 - index),
    status: index < 14 ? 'now_showing' : index < 21 ? 'coming_soon' : 'ended',
  }))).onConflict('id').ignore();
  const links = films.flatMap((film, index) => {
    if (existingMovies.has(extraMovieIds[index])) return [];
    return film[5].map((genre) => ({
      movie_id: extraMovieIds[index], genre_id: genreIds[genre],
    }));
  });
  if (links.length) await trx('movie_genres').insert(links).onConflict(['movie_id', 'genre_id']).ignore();
}
