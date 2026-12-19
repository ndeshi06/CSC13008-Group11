import { Link } from "react-router";
import {
  ArrowUpRight,
  Ticket,
  CalendarDays,
  MapPin,
  Search,
  Sparkles,
} from "lucide-react";
import { Button } from "../components/ui/button";
const steps = [
  [
    "01",
    "Chọn phim & suất chiếu",
    "Tìm câu chuyện bạn muốn xem, vào thời gian phù hợp.",
  ],
  [
    "02",
    "Chọn chỗ ngồi yêu thích",
    "Ghế thường, VIP hay ghế đôi cho một buổi hẹn.",
  ],
  ["03", "Nhận vé điện tử", "Hoàn tất thanh toán và mang mã QR đến rạp."],
];
export function Component() {
  return (
    <div className="container home">
      <div className="release-note">
        <span className="status-dot" /> Đặt vé trực tuyến{" "}
        <span>· Lịch chiếu &amp; sơ đồ ghế cập nhật theo thời gian thực</span>
      </div>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">MỘT BỘ PHIM. NHIỀU CẢM XÚC.</p>
          <h1>
            Hẹn nhau
            <br />ở <em>rạp phim.</em>
          </h1>
          <p className="hero-description">
            Tạm gác nhịp sống thường ngày. Chọn một bộ phim, tìm một chỗ ngồi và
            tận hưởng khoảnh khắc của bạn.
          </p>
          <div className="hero-actions">
            <Button asChild>
              <Link to="/movies">
                Khám phá phim <ArrowUpRight size={18} />
              </Link>
            </Button>
            <Link className="text-link" to="/showtimes">
              Xem lịch chiếu <CalendarDays size={16} />
            </Link>
          </div>
          <div className="hero-caption">
            <span className="caption-line" /> Trải nghiệm điện ảnh, từ những
            điều đơn giản.
          </div>
        </div>
        <div className="cinema-art" aria-hidden="true">
          <span className="art-top">CINEMA PRESENTS</span>
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="art-glow" />
          <div className="art-title">
            THE
            <br />
            <em>NEXT</em>
            <br />
            STORY
          </div>
          <div className="art-bottom">
            <span>A MOMENT TO REMEMBER</span>
            <Sparkles size={20} />
          </div>
          <div className="art-ticket">
            <Ticket size={23} />
            <div>
              Ghế đẹp đang chờ<span>Hành trình bắt đầu từ đây</span>
            </div>
            <ArrowUpRight size={20} />
          </div>
        </div>
      </section>
      <section className="quick-links" aria-label="Truy cập nhanh">
        {[
          [Search, "/movies", "Tìm phim", "Khám phá thế giới điện ảnh"],
          [
            CalendarDays,
            "/showtimes",
            "Chọn suất chiếu",
            "Một khung giờ dành cho bạn",
          ],
          [MapPin, "/cinemas", "Tìm rạp gần bạn", "Gặp nhau tại điểm hẹn quen"],
        ].map(([Icon, to, title, desc]) => (
          <Link key={to} to={to}>
            <span className="quick-icon">
              <Icon size={22} />
            </span>
            <div>
              <h2>{title}</h2>
              <p>{desc}</p>
            </div>
            <ArrowUpRight size={20} />
          </Link>
        ))}
      </section>
      <section className="how-it-works">
        <div className="section-title">
          <div>
            <p className="eyebrow">ĐƠN GIẢN TỪNG BƯỚC</p>
            <h2>Buổi xem phim của bạn</h2>
          </div>
          <span>Chọn. Đặt. Tận hưởng.</span>
        </div>
        <div className="step-grid">
          {steps.map(([number, title, description]) => (
            <article key={number}>
              <span className="step-number">{number}</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
