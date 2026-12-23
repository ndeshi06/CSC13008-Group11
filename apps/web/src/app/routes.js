// One route catalog for the shell, navigation and future feature modules.
export const customerPages = [
  {
    path: "movies",
    title: "Khám phá phim",
    description: "Tìm bộ phim cho buổi hẹn tiếp theo.",
    feature: "Danh sách phim, autocomplete, bộ lọc và phân trang.",
  },
  {
    path: "movies/:movieId",
    title: "Chi tiết phim",
    description: "Thông tin phim và những suất chiếu phù hợp.",
    feature: "Poster, trailer, phân loại độ tuổi và lịch chiếu theo phim.",
  },
  {
    path: "showtimes",
    title: "Lịch chiếu",
    description: "Chọn rạp, ngày và khung giờ của bạn.",
    feature: "Lọc theo rạp, ngày, định dạng 2D / 3D / IMAX và giờ chiếu.",
  },
  {
    path: "cinemas",
    title: "Hệ thống rạp",
    description: "Một điểm hẹn điện ảnh gần bạn.",
    feature: "Danh sách cụm rạp, địa chỉ và các phòng chiếu.",
  },
  {
    path: "booking/:showtimeId/seats",
    title: "Chọn ghế",
    description: "Bước 1 / 4 · Chọn vị trí yêu thích.",
    feature:
      "SeatMap, ghế thường / VIP / đôi, polling và giữ ghế do server xác nhận.",
  },
  {
    path: "booking/:showtimeId/combos",
    title: "Chọn bắp nước",
    description: "Bước 2 / 4 · Thêm hương vị cho buổi xem phim.",
    feature: "Danh sách combo, số lượng và tổng tiền tạm tính.",
  },
  {
    path: "booking/:showtimeId/checkout",
    title: "Thông tin đặt vé",
    description: "Bước 3 / 4 · Kiểm tra thông tin trước khi thanh toán.",
    feature:
      "Guest checkout hoặc thông tin tài khoản, xác nhận báo giá từ backend.",
  },
  {
    path: "booking/:showtimeId/payment",
    title: "Thanh toán",
    description: "Bước 4 / 4 · Thanh toán qua dịch vụ giả lập.",
    feature: "Tạo payment session; kết quả và vé chỉ xác nhận từ API.",
  },
  {
    path: "bookings/:bookingId/success",
    title: "Kết quả đặt vé",
    description: "Theo dõi kết quả xử lý đặt vé.",
    feature: "Hiển thị trạng thái thật từ API, vé QR và trạng thái gửi email.",
  },
  {
    path: "booking-lookup",
    title: "Tra cứu vé",
    description: "Tìm lại vé bằng mã đặt chỗ và email.",
    feature: "Tra cứu và hủy vé theo chính sách, che thông tin cá nhân.",
  },
  {
    path: "auth/login",
    title: "Đăng nhập",
    description: "Chào mừng bạn trở lại Cinema.",
    feature: "Đăng nhập, access token trong bộ nhớ và refresh cookie HttpOnly.",
  },
  {
    path: "auth/register",
    title: "Đăng ký",
    description: "Tạo tài khoản để lưu những lần đi xem phim.",
    feature: "Biểu mẫu đăng ký và xác thực email.",
  },
  {
    path: "auth/verify-email",
    title: "Xác thực email",
    description: "Hoàn tất đăng ký tài khoản.",
    feature: "Xác thực token trong liên kết email.",
  },
  {
    path: "auth/forgot-password",
    title: "Quên mật khẩu",
    description: "Lấy lại quyền truy cập tài khoản.",
    feature: "Gửi email đặt lại mật khẩu với phản hồi không tiết lộ tài khoản.",
  },
  {
    path: "auth/reset-password",
    title: "Đặt lại mật khẩu",
    description: "Tạo mật khẩu mới cho tài khoản.",
    feature: "Đổi mật khẩu bằng token có thời hạn và thu hồi phiên cũ.",
  },
  {
    path: "account/profile",
    title: "Hồ sơ cá nhân",
    description: "Xem và cập nhật thông tin tài khoản của bạn.",
    feature: "Thông tin định danh, trạng thái xác thực email và cập nhật tên hiển thị.",
  },
  {
    path: "account/bookings",
    title: "Lịch sử đặt vé",
    description: "Những buổi chiếu đã đặt của bạn.",
    feature: "Danh sách đặt vé cá nhân, phân nhóm trạng thái và chi tiết vé điện tử.",
  },
  {
    path: "account/settings",
    title: "Cài đặt hồ sơ",
    description: "Bảo mật tài khoản và quản lý phiên đăng nhập.",
    feature: "Đổi mật khẩu và quản lý phiên đăng nhập đang hoạt động.",
  },
];
export const adminPages = [
  ["", "Tổng quan", "Doanh thu, vé bán và tỉ lệ lấp đầy."],
  ["cinemas", "Quản lý cụm rạp", "Cụm rạp, địa chỉ và thông tin vận hành."],
  ["rooms", "Quản lý phòng chiếu", "Phòng chiếu, sơ đồ ghế và loại ghế."],
  ["movies", "Quản lý phim", "Phim, thể loại và phân loại độ tuổi."],
  ["genres", "Quản lý thể loại", "Danh mục thể loại phim."],
  ["showtimes", "Quản lý suất chiếu", "Lập lịch và vòng đời suất chiếu."],
  ["pricing", "Bảng giá", "Giá vé theo loại ghế, định dạng và khung giờ."],
  ["combos", "Quản lý combo", "Danh mục và giá bắp nước."],
  ["bookings", "Quản lý đặt chỗ", "Đặt chỗ, thanh toán và chính sách hủy."],
  ["users", "Quản lý người dùng", "Tài khoản, vai trò và phân công cụm rạp."],
  ["reports", "Báo cáo", "Thống kê theo phim, rạp và thời gian."],
].map(([path, title, feature]) => ({
  path,
  title,
  feature,
  description: "Không gian quản trị hệ thống.",
}));
export const managerPages = [
  {
    path: "",
    title: "Vận hành cụm rạp",
    description: "Không gian dành cho quản lý rạp.",
    feature: "Chỉ truy cập dữ liệu của cụm rạp được phân công.",
  },
  ...adminPages.filter((p) =>
    ["showtimes", "bookings", "reports"].includes(p.path),
  ),
];
export const staffPages = [
  {
    path: "",
    title: "Soát vé",
    description: "Không gian dành cho nhân viên rạp.",
    feature: "Quét QR hoặc nhập mã vé để check-in; xử lý vé đã sử dụng.",
  },
  {
    path: "showtimes",
    title: "Suất chiếu",
    description: "Lịch chiếu tại cụm rạp được phân công.",
    feature: "Xem danh sách khách và trạng thái check-in theo từng suất chiếu.",
  },
  {
    path: "showtimes/:showtimeId/attendees",
    title: "Danh sách khán giả",
    description: "Khán giả của suất chiếu.",
    feature:
      "Danh sách vé và trạng thái check-in thuộc cụm rạp được phân công.",
  },
];
