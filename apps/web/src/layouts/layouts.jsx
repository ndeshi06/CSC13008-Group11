import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Outlet, ScrollRestoration, useLocation, useMatches, useRouteError } from "react-router";
import { Clapperboard, ArrowUpRight, ArrowLeft, Building2, ShieldCheck, TicketCheck } from "lucide-react";
import { AccountMenu } from "../components/account/account-menu";
import { GenresMenu } from "../components/movies/genres-menu";
import { MoviesMenu } from "../components/movies/movies-menu";
import { Button } from "../components/ui/button";
import { destinationAfterLogin, loginReturnPath } from "../lib/return-path";
import { useAuth } from "../state/auth-context";
const baseNav = [
  ["/showtimes", "Lịch chiếu"],
  ["/cinemas", "Rạp chiếu"],
];
const roleLabels = { admin: "Quản trị viên", manager: "Quản lý rạp", staff: "Nhân viên", customer: "Khách hàng" };
const workspaceHeaders = {
  admin: { title: "Trang quản trị viên", Icon: ShieldCheck },
  manager: { title: "Trang quản lý rạp", Icon: Building2 },
  staff: { title: "Trang nhân viên", Icon: TicketCheck },
};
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
  const location = useLocation();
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
  if (operationalRole) {
    // Khung này chuyển hướng ngay khi có phiên, trước cả trang đăng nhập, nên phải giữ trang đang mở dở.
    return <Navigate to={destinationAfterLogin(user.role, location.state?.from)} replace />;
  }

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
          <span>
            Đồ án CSC13008 · Nhóm 11 · <Link to="/api-docs">Tài liệu API</Link>
          </span>
        </div>
      </footer>
    </>
  );
}

function AuthHeaderAction() {
  const location = useLocation();
  const { user, status } = useAuth();
  if (status === "checking") return <span className="workspace-label">Đang kiểm tra phiên…</span>;
  if (!user) {
    return (
      <Button asChild variant="outline">
        <Link to="/auth/login" state={{ from: loginReturnPath(location) }}>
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
  const [signingOut, setSigningOut] = useState(false);
  if (status === "checking") return <div className="container error-page" role="status">Đang kiểm tra quyền truy cập…</div>;
  if (!user) {
    return (
      <Navigate
        to="/auth/login"
        replace
        state={signingOut ? undefined : { from: `${location.pathname}${location.search}` }}
      />
    );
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
  const { title: headerTitle, Icon: HeaderIcon } = workspaceHeaders[base];
  return (
    <>
      <ScrollRestoration />
      <a href="#main" className="skip-link">
        Đến nội dung chính
      </a>
      <header className="site-header workspace-header">
        <div className="header-inner">
          <Brand />
          <div className="workspace-header-area">
            <span className="workspace-header-icon"><HeaderIcon size={20} aria-hidden="true" /></span>
            <strong>{headerTitle}</strong>
          </div>
          <div className="workspace-header-user">
            <span className="workspace-header-name">{user.fullName}</span>
            <span className="workspace-header-role">{roleLabels[user.role]}</span>
          </div>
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
          <Button
            variant="outline"
            disabled={signingOut}
            onClick={() => {
              setSigningOut(true);
              void signOut();
            }}
          >
            {signingOut ? "Đang đăng xuất…" : "Đăng xuất"}
          </Button>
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
