import { Link, NavLink, Outlet, useRouteError } from "react-router";
import { Clapperboard, ArrowUpRight, ArrowLeft, LogOut, Ticket } from "lucide-react";
import { Button } from "../components/ui/button";
import { useAuth } from "../state/auth-context";
const nav = [
  ["/movies", "Phim"],
  ["/showtimes", "Lịch chiếu"],
  ["/cinemas", "Rạp chiếu"],
  ["/booking-lookup", "Tra cứu vé"],
];
function Brand() {
  return (
    <Link to="/" className="brand" aria-label="Cinema · Trang chủ">
      <Clapperboard size={25} />
      <span>
        CINEMA<span className="brand-dot">.</span>
      </span>
    </Link>
  );
}
export function PublicLayout() {
  const { user, signOut } = useAuth();

  return (
    <>
      <a href="#main" className="skip-link">
        Đến nội dung chính
      </a>
      <header className="site-header">
        <div className="header-inner">
          <Brand />
          <nav aria-label="Điều hướng chính">
            {nav.map(([to, label]) => (
              <NavLink key={to} to={to}>
                {label}
              </NavLink>
            ))}
            {user && (
              <NavLink to="/account/bookings">Lịch sử đặt vé</NavLink>
            )}
          </nav>
          {user ? (
            <div className="header-account-actions">
              <Link to="/account/bookings" className="header-user-pill">
                <Ticket size={14} aria-hidden="true" />
                <span>{user.fullName}</span>
              </Link>
              <Button
                type="button"
                variant="outline"
                onClick={() => void signOut()}
              >
                <LogOut size={15} aria-hidden="true" /> Đăng xuất
              </Button>
            </div>
          ) : (
            <Button asChild variant="outline">
              <Link to="/auth/login">
                Đăng nhập <ArrowUpRight size={16} />
              </Link>
            </Button>
          )}
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer>
        <div className="footer-inner">
          <Brand />
          <p>Điện ảnh kết nối những khoảnh khắc.</p>
          <span>Đồ án CSC13008 · Nhóm 11</span>
        </div>
        <nav className="workspace-links" aria-label="Không gian làm việc">
          <Link to="/admin">Quản trị</Link>
          <Link to="/manager">Quản lý rạp</Link>
          <Link to="/staff">Nhân viên</Link>
        </nav>
      </footer>
    </>
  );
}
export function WorkspaceLayout({ base, label, pages }) {
  return (
    <>
      <a href="#main" className="skip-link">
        Đến nội dung chính
      </a>
      <header className="site-header">
        <div className="header-inner">
          <Brand />
          <span className="workspace-label">{label}</span>
          <Link to="/" className="back-link">
            <ArrowLeft size={16} /> Về trang khách hàng
          </Link>
        </div>
      </header>
      <div className="workspace">
        <aside>
          <p className="eyebrow">KHÔNG GIAN LÀM VIỆC</p>
          <nav aria-label={label}>
            {pages.map((p) => (
              <NavLink
                key={p.path}
                to={`/${base}${p.path ? "/" + p.path.replace(":showtimeId", "demo-showtime") : ""}`}
                end
              >
                {p.title}
              </NavLink>
            ))}
          </nav>
          <p className="aside-note">
            Bản khung giao diện. Phân quyền sẽ được tích hợp cùng API; các trang
            hiện dùng để xem trước bố cục.
          </p>
        </aside>
        <main id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </>
  );
}
export function RouteError() {
  const error = useRouteError();
  return (
    <main className="container error-page">
      <p className="eyebrow">CINEMA</p>
      <h1>Không thể hiển thị trang</h1>
      <p>
        {error?.status === 404
          ? "Đường dẫn không tồn tại."
          : "Có lỗi khi tải trang. Vui lòng thử tải lại."}
      </p>
      <Button asChild>
        <Link to="/">Về trang chủ</Link>
      </Button>
    </main>
  );
}

export function RouteLoading() {
  return (
    <div className="container error-page" role="status">
      Đang tải trang…
    </div>
  );
}
