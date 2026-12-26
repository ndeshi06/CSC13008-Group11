import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Outlet, ScrollRestoration, useLocation, useMatches, useRouteError } from "react-router";
import { Clapperboard, ArrowUpRight, ArrowLeft } from "lucide-react";
import { AccountMenu } from "../components/account/account-menu";
import { GenresMenu } from "../components/movies/genres-menu";
import { MoviesMenu } from "../components/movies/movies-menu";
import { Button } from "../components/ui/button";
import { useAuth } from "../state/auth-context";
const baseNav = [
  ["/showtimes", "Lịch chiếu"],
  ["/cinemas", "Rạp chiếu"],
];
const roleLabels = { admin: "Quản trị viên", manager: "Quản lý rạp", staff: "Nhân viên", customer: "Khách hàng" };
function roleBookingNav(user) {
  if (!user) return ["/booking-lookup", "Tra cứu vé"];
  if (user.role === "admin") return ["/admin/bookings", "Quản lý đặt chỗ"];
  if (user.role === "manager") return ["/manager/bookings", "Quản lý đặt chỗ"];
  if (user.role === "staff") return ["/staff", "Soát vé"];
  return ["/account/bookings", "Lịch sử đặt vé"];
}
const defaultTitle = "CINEMA · Đặt vé xem phim";
function usePageTitle() {
  const title = useMatches().findLast(({ handle }) => handle?.title)?.handle.title;
  useEffect(() => {
    document.title = title ? `${title} · CINEMA` : defaultTitle;
  }, [title]);
}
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
  usePageTitle();
  const { user, status } = useAuth();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const secondaryNav = status === "checking" ? null : roleBookingNav(user);
  const operationalRole = user && ["staff", "manager", "admin"].includes(user.role);
  if (operationalRole) return <Navigate to={`/${user.role}`} replace />;

  return (
    <>
      <ScrollRestoration />
      <a href="#main" className="skip-link">
        Đến nội dung chính
      </a>
      <header className={`site-header${scrolled ? " is-scrolled" : ""}`}>
        <div className="header-inner">
          <Brand />
          <nav aria-label="Điều hướng chính">
            <MoviesMenu />
            <GenresMenu />
            {baseNav.map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}
            {secondaryNav && <NavLink to={secondaryNav[0]}>{secondaryNav[1]}</NavLink>}
          </nav>
          <AuthHeaderAction />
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
      </footer>
    </>
  );
}

function AuthHeaderAction() {
  const { user, status } = useAuth();
  if (status === "checking") return <span className="workspace-label">Đang kiểm tra phiên…</span>;
  if (!user) {
    return (
      <Button asChild variant="outline">
        <Link to="/auth/login">
          Đăng nhập <ArrowUpRight size={16} />
        </Link>
      </Button>
    );
  }
  return <AccountMenu />;
}

export function WorkspaceLayout({ base, label, pages }) {
  usePageTitle();
  const { user, status, signOut } = useAuth();
  const location = useLocation();
  if (status === "checking") return <div className="container error-page" role="status">Đang kiểm tra quyền truy cập…</div>;
  if (!user) {
    return <Navigate to="/auth/login" replace state={{ from: location.pathname }} />;
  }
  const roleAllowed = base === "admin"
    ? user.role === "admin"
    : base === "manager"
      ? ["admin", "manager"].includes(user.role)
      : ["admin", "manager", "staff"].includes(user.role);
  if (!roleAllowed) {
    return (
      <main className="container error-page">
        <p className="eyebrow">CINEMA / {label.toUpperCase()}</p>
        <h1>Bạn không có quyền truy cập</h1>
        <p>Tài khoản của bạn chưa được cấp quyền dùng khu vực này.</p>
        <Button asChild variant="outline"><Link to="/">Về trang chủ</Link></Button>
      </main>
    );
  }
  return (
    <>
      <ScrollRestoration />
      <a href="#main" className="skip-link">
        Đến nội dung chính
      </a>
      <header className="site-header">
        <div className="header-inner">
          <Brand />
          <span className="workspace-label">{label}</span>
          <span className="workspace-label">{roleLabels[user.role]}</span>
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
          <p className="aside-note">{user.fullName} · {roleLabels[user.role] ?? "Khách hàng"}</p>
          <Button variant="outline" onClick={() => signOut()}>Đăng xuất</Button>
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
