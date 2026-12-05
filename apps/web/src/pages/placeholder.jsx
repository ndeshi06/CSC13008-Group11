import { Link, useMatches, useParams, useLocation } from "react-router";
import { ArrowLeft, Construction, ArrowUpRight } from "lucide-react";
import { Button } from "../components/ui/button";
export function Component() {
  const matches = useMatches();
  const page = matches.at(-1).handle;
  const params = useParams();
  const { pathname } = useLocation();
  const booking = pathname.startsWith("/booking/");
  const back = pathname.startsWith("/admin")
    ? "/admin"
    : pathname.startsWith("/manager")
      ? "/manager"
      : pathname.startsWith("/staff")
        ? "/staff"
        : "/";
  return (
    <div className="container placeholder">
      <Link className="back-link" to={back}>
        <ArrowLeft size={16} /> Về trang tổng quan
      </Link>
      <div className="page-heading">
        <p className="eyebrow">
          CINEMA / {pathname.split("/")[1].toUpperCase()}
        </p>
        <h1>{page.title}</h1>
        <p>{page.description}</p>
      </div>
      {booking && (
        <nav className="booking-steps" aria-label="Các bước đặt vé">
          {[
            ["seats", "1. Chọn ghế"],
            ["combos", "2. Bắp nước"],
            ["checkout", "3. Thông tin"],
            ["payment", "4. Thanh toán"],
          ].map(([step, label]) => (
            <Link
              key={step}
              to={`/booking/${params.showtimeId}/${step}`}
              aria-current={pathname.endsWith(step) ? "step" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
      <section className="empty-panel">
        <span className="empty-icon">
          <Construction size={30} />
        </span>
        <span className="badge">TRANG TẠM</span>
        <h2>Không gian đã sẵn sàng</h2>
        <p>{page.feature}</p>
        <p className="muted">
          Chức năng nghiệp vụ và dữ liệu sẽ được bổ sung ở các task tiếp theo.
        </p>
        <Button asChild variant="outline">
          <Link to="/movies">
            Khám phá giao diện <ArrowUpRight size={16} />
          </Link>
        </Button>
      </section>
    </div>
  );
}
