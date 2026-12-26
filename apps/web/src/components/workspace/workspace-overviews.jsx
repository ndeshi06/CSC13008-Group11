import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Banknote,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  DoorOpen,
  Film,
  MapPin,
  QrCode,
  ReceiptText,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Tag,
  Ticket,
  TrendingUp,
  UsersRound,
  UtensilsCrossed,
} from "lucide-react";
import { Button } from "../ui/button";
import { apiGet, apiMutation, generateIdempotencyKey } from "../../lib/api";
import { useAuth } from "../../state/auth-context";

const money = new Intl.NumberFormat("vi-VN");
const CHECKIN_EARLY_MS = 30 * 60_000;
const CHECKIN_LATE_MS = 15 * 60_000;

const PERIOD_OPTIONS = [
  { key: "today", label: "Hôm nay", days: 1 },
  { key: "7d", label: "7 ngày qua", days: 7 },
  { key: "30d", label: "30 ngày qua", days: 30 },
];

const SHOWTIME_STATUS_LABELS = {
  draft: "Nháp",
  on_sale: "Đang mở bán",
  started: "Đang chiếu",
  completed: "Đã kết thúc",
  cancelled: "Đã hủy",
};

const BOOKING_STATUS_LABELS = {
  held: "Đang giữ chỗ",
  pending_payment: "Chờ thanh toán",
  confirmed: "Đã xác nhận",
  cancelled: "Đã hủy",
  expired: "Hết hạn",
};

const ROLE_META = [
  { key: "admin", label: "Quản trị viên", tone: "indigo" },
  { key: "manager", label: "Quản lý rạp", tone: "blue" },
  { key: "staff", label: "Nhân viên", tone: "emerald" },
  { key: "customer", label: "Khách hàng", tone: "slate" },
];

function privateScope(user) {
  return [user?.id ?? "unknown", user?.role ?? "guest", user?.cinemaId ?? "all"];
}

function getHoChiMinhDateStr(baseMs, offsetDays = 0) {
  const date = new Date(baseMs + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(date);
}

function formatDateRangeLabel(from, to) {
  if (from === to) return formatShortDate(from);
  return `${formatShortDate(from)} – ${formatShortDate(to)}`;
}

function formatShortDate(yyyyMmDd) {
  if (!yyyyMmDd) return "";
  const [y, m, d] = yyyyMmDd.split("-");
  return `${d}/${m}/${y}`;
}

function formatShowtimeTime(iso) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function formatShowtimeDate(iso) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
  }).format(new Date(iso));
}

function isSameHoChiMinhDay(iso, dayStr) {
  if (!iso || !dayStr) return false;
  const isoDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(iso));
  return isoDay === dayStr;
}

function isWithinCheckInWindow(showtime, nowMs) {
  if (!showtime || !["on_sale", "started"].includes(showtime.status)) return false;
  const startsAtMs = new Date(showtime.startsAt).getTime();
  return nowMs >= startsAtMs - CHECKIN_EARLY_MS && nowMs <= startsAtMs + CHECKIN_LATE_MS;
}

function PeriodSwitcher({ value, onChange, from, to }) {
  return (
    <div className="overview-period-wrap">
      <span className="overview-period-range">{formatDateRangeLabel(from, to)}</span>
      <div className="overview-period-pills" role="group" aria-label="Chọn khoảng thời gian thống kê">
        {PERIOD_OPTIONS.map((option) => (
          <button
            key={option.key}
            type="button"
            className={`overview-period-pill${value === option.key ? " is-active" : ""}`}
            aria-pressed={value === option.key}
            onClick={() => onChange(option.key)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ============================================================================
 * 1. ADMIN OVERVIEW (/admin)
 * Executive system overview — intentionally excludes bookings/tickets lists.
 * ========================================================================== */
export function AdminOverview({ page }) {
  const { user } = useAuth();
  const scope = privateScope(user);
  const [period, setPeriod] = useState("30d");
  const [nowMs] = useState(() => Date.now());

  const activePeriod = PERIOD_OPTIONS.find((item) => item.key === period) ?? PERIOD_OPTIONS[2];
  const to = getHoChiMinhDateStr(nowMs, 0);
  const from = getHoChiMinhDateStr(nowMs, -(activePeriod.days - 1));

  const reportQuery = useQuery({
    queryKey: ["workspace", ...scope, "overview-report", from, to],
    queryFn: ({ signal }) =>
      apiGet("/reports/summary", { params: { from, to }, signal, authenticated: true }),
  });

  const cinemasQuery = useQuery({
    queryKey: ["workspace", ...scope, "overview-cinemas"],
    queryFn: ({ signal }) =>
      apiGet("/admin/cinemas", { params: { page: 1, pageSize: 100 }, signal, authenticated: true }),
  });

  const roomsQuery = useQuery({
    queryKey: ["workspace", ...scope, "overview-rooms"],
    queryFn: ({ signal }) =>
      apiGet("/admin/rooms", { params: { page: 1, pageSize: 100 }, signal, authenticated: true }),
  });

  const moviesQuery = useQuery({
    queryKey: ["workspace", ...scope, "overview-movies"],
    queryFn: ({ signal }) =>
      apiGet("/admin/movies", { params: { page: 1, pageSize: 100 }, signal, authenticated: true }),
  });

  const usersQuery = useQuery({
    queryKey: ["workspace", ...scope, "overview-users"],
    queryFn: ({ signal }) =>
      apiGet("/admin/users", { params: { page: 1, pageSize: 100 }, signal, authenticated: true }),
  });

  const showtimesQuery = useQuery({
    queryKey: ["workspace", ...scope, "overview-showtimes"],
    queryFn: ({ signal }) =>
      apiGet("/management/showtimes", {
        params: { page: 1, pageSize: 100 },
        signal,
        authenticated: true,
      }),
  });

  const cinemas = cinemasQuery.data?.data ?? [];
  const totalCinemas = cinemasQuery.data?.pagination?.total ?? cinemas.length;
  const activeCinemas = cinemas.filter((c) => c.isActive !== false).length;

  const rooms = roomsQuery.data?.data ?? [];
  const totalRooms = roomsQuery.data?.pagination?.total ?? rooms.length;
  const activeRooms = rooms.filter((r) => r.isActive !== false).length;

  const movies = moviesQuery.data?.data ?? [];
  const totalMovies = moviesQuery.data?.pagination?.total ?? movies.length;
  const nowShowingCount = movies.filter((m) => m.status === "now_showing").length;
  const comingSoonCount = movies.filter((m) => m.status === "coming_soon").length;

  const users = usersQuery.data?.data ?? [];
  const totalUsers = usersQuery.data?.pagination?.total ?? users.length;
  const roleCounts = { admin: 0, manager: 0, staff: 0, customer: 0 };
  for (const u of users) {
    if (roleCounts[u.role] !== undefined) roleCounts[u.role] += 1;
  }

  const showtimes = showtimesQuery.data?.data ?? [];
  const activeShowtimesCount = showtimes.filter((st) =>
    ["on_sale", "started"].includes(st.status),
  ).length;

  const occupancyPct = Math.round((reportQuery.data?.occupancyRate ?? 0) * 1000) / 10;

  const quickModules = [
    {
      to: "/admin/cinemas",
      title: "Quản lý cụm rạp",
      subtitle: `${activeCinemas}/${totalCinemas} đang hoạt động`,
      icon: Building2,
    },
    {
      to: "/admin/rooms",
      title: "Phòng chiếu & ghế",
      subtitle: `${activeRooms}/${totalRooms} phòng hoạt động`,
      icon: DoorOpen,
    },
    {
      to: "/admin/movies",
      title: "Quản lý phim",
      subtitle: `${nowShowingCount} đang chiếu · ${comingSoonCount} sắp chiếu`,
      icon: Film,
    },
    {
      to: "/admin/showtimes",
      title: "Quản lý suất chiếu",
      subtitle: `${activeShowtimesCount} suất đang mở bán/chiếu`,
      icon: CalendarClock,
    },
    {
      to: "/admin/pricing",
      title: "Bảng giá vé",
      subtitle: "Cấu hình theo loại ghế & định dạng",
      icon: Tag,
    },
    {
      to: "/admin/combos",
      title: "Combo bắp nước",
      subtitle: "Danh mục sản phẩm bán kèm",
      icon: UtensilsCrossed,
    },
    {
      to: "/admin/users",
      title: "Người dùng & phân quyền",
      subtitle: `${totalUsers} tài khoản trong hệ thống`,
      icon: UsersRound,
    },
    {
      to: "/admin/reports",
      title: "Báo cáo chi tiết",
      subtitle: "Tra cứu doanh thu theo kỳ tùy chọn",
      icon: TrendingUp,
    },
  ];

  return (
    <section className="workspace-section overview-page">
      <header className="overview-hero">
        <div className="overview-hero-copy">
          <p className="eyebrow">CINEMA / QUẢN TRỊ HỆ THỐNG</p>
          <h1>{page.title}</h1>
          <p className="overview-subtitle">
            Xin chào, <strong>{user?.fullName ?? "Quản trị viên"}</strong> · Toàn cảnh doanh thu,
            hạ tầng cụm rạp, danh mục phim và phân bổ nhân sự toàn hệ thống.
          </p>
        </div>
        <PeriodSwitcher value={period} onChange={setPeriod} from={from} to={to} />
      </header>

      <div className="overview-kpi-grid" aria-label="Chỉ số tổng quan hệ thống">
        <article className="overview-kpi-card is-primary">
          <div className="overview-kpi-head">
            <span>Doanh thu ({activePeriod.label.toLowerCase()})</span>
            <span className="overview-kpi-icon" aria-hidden="true">
              <Banknote size={18} />
            </span>
          </div>
          <strong>
            {reportQuery.isPending
              ? "Đang tải…"
              : `${money.format(reportQuery.data?.revenue ?? 0)} đ`}
          </strong>
          <p className="overview-kpi-meta">
            Tổng doanh thu đã xác nhận trên toàn hệ thống
          </p>
        </article>

        <article className="overview-kpi-card">
          <div className="overview-kpi-head">
            <span>Tỉ lệ lấp đầy phòng chiếu</span>
            <span className="overview-kpi-icon is-emerald" aria-hidden="true">
              <TrendingUp size={18} />
            </span>
          </div>
          <strong>{reportQuery.isPending ? "…" : `${occupancyPct.toFixed(1)}%`}</strong>
          <div className="overview-progress" aria-hidden="true">
            <span style={{ width: `${Math.min(100, occupancyPct)}%` }} />
          </div>
          <p className="overview-kpi-meta">
            Hiệu suất khai thác ghế trong {activePeriod.label.toLowerCase()}
          </p>
        </article>

        <article className="overview-kpi-card">
          <div className="overview-kpi-head">
            <span>Hệ thống cụm rạp & phòng</span>
            <span className="overview-kpi-icon is-amber" aria-hidden="true">
              <Building2 size={18} />
            </span>
          </div>
          <strong>{cinemasQuery.isPending ? "…" : `${activeCinemas} / ${totalCinemas} rạp`}</strong>
          <p className="overview-kpi-meta">
            {activeRooms} phòng chiếu hoạt động trên tổng {totalRooms} phòng
          </p>
        </article>

        <article className="overview-kpi-card">
          <div className="overview-kpi-head">
            <span>Danh mục phim & suất chiếu</span>
            <span className="overview-kpi-icon is-violet" aria-hidden="true">
              <Film size={18} />
            </span>
          </div>
          <strong>{moviesQuery.isPending ? "…" : `${totalMovies} phim`}</strong>
          <p className="overview-kpi-meta">
            {nowShowingCount} đang chiếu · {comingSoonCount} sắp chiếu · {activeShowtimesCount} suất mở bán
          </p>
        </article>
      </div>

      <div className="overview-two-col">
        <article className="overview-panel">
          <div className="overview-panel-head">
            <div>
              <h2>Hệ thống cụm rạp</h2>
              <p>Tình trạng hoạt động và số lượng phòng chiếu tại từng cụm rạp</p>
            </div>
            <Link to="/admin/cinemas" className="overview-panel-link">
              Quản lý <ArrowRight size={15} />
            </Link>
          </div>

          {cinemasQuery.isPending ? (
            <p className="overview-empty" role="status">Đang tải danh sách cụm rạp…</p>
          ) : cinemas.length === 0 ? (
            <p className="overview-empty">Chưa có cụm rạp nào trong hệ thống.</p>
          ) : (
            <ul className="overview-list">
              {cinemas.slice(0, 6).map((cinema) => (
                <li key={cinema.id} className="overview-list-row">
                  <div className="overview-row-main">
                    <strong>{cinema.name}</strong>
                    <span className="overview-row-sub">
                      <MapPin size={13} aria-hidden="true" /> {cinema.city} · {cinema.address}
                    </span>
                  </div>
                  <div className="overview-row-aside">
                    <span className="overview-chip">{cinema.roomCount ?? 0} phòng</span>
                    <span
                      className={`overview-status-dot ${cinema.isActive === false ? "is-inactive" : "is-active"}`}
                    >
                      {cinema.isActive === false ? "Ngừng" : "Hoạt động"}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="overview-panel">
          <div className="overview-panel-head">
            <div>
              <h2>Nhân sự & tài khoản</h2>
              <p>Phân bổ tài khoản theo vai trò vận hành trên toàn hệ thống</p>
            </div>
            <Link to="/admin/users" className="overview-panel-link">
              Phân quyền <ArrowRight size={15} />
            </Link>
          </div>

          {usersQuery.isPending ? (
            <p className="overview-empty" role="status">Đang tải thống kê tài khoản…</p>
          ) : (
            <div className="overview-role-bars">
              {ROLE_META.map((item) => {
                const count = roleCounts[item.key] ?? 0;
                const pct = users.length > 0 ? Math.round((count / users.length) * 100) : 0;
                return (
                  <div key={item.key} className="overview-role-row">
                    <div className="overview-role-label">
                      <span>{item.label}</span>
                      <strong>{count}</strong>
                    </div>
                    <div className={`overview-role-track is-${item.tone}`}>
                      <span style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
              <p className="overview-role-footnote">
                <ShieldCheck size={15} aria-hidden="true" /> Tổng cộng{" "}
                <strong>{totalUsers}</strong> tài khoản đã đăng ký.
              </p>
            </div>
          )}
        </article>
      </div>

      <section className="overview-shortcuts-section" aria-labelledby="admin-shortcuts-heading">
        <div className="overview-section-head">
          <h2 id="admin-shortcuts-heading">Truy cập nhanh phân hệ quản trị</h2>
        </div>
        <div className="overview-shortcuts-grid">
          {quickModules.map((mod) => {
            const Icon = mod.icon;
            return (
              <Link key={mod.to} to={mod.to} className="overview-shortcut-link">
                <article className="overview-shortcut-card">
                  <span className="overview-shortcut-icon" aria-hidden="true">
                    <Icon size={19} />
                  </span>
                  <div className="overview-shortcut-copy">
                    <h3>{mod.title}</h3>
                    <p>{mod.subtitle}</p>
                  </div>
                  <ArrowRight size={16} className="overview-shortcut-arrow" aria-hidden="true" />
                </article>
              </Link>
            );
          })}
        </div>
      </section>
    </section>
  );
}

/* ============================================================================
 * 2. MANAGER OVERVIEW (/manager)
 * Cinema-scoped dashboard — replaces the duplicate Showtimes screen on /manager.
 * ========================================================================== */
export function ManagerOverview({ page }) {
  const { user } = useAuth();
  const scope = privateScope(user);
  const [period, setPeriod] = useState("7d");
  const [nowMs] = useState(() => Date.now());

  const activePeriod = PERIOD_OPTIONS.find((item) => item.key === period) ?? PERIOD_OPTIONS[1];
  const to = getHoChiMinhDateStr(nowMs, 0);
  const from = getHoChiMinhDateStr(nowMs, -(activePeriod.days - 1));

  const cinemasQuery = useQuery({
    queryKey: ["public", "cinemas"],
    queryFn: ({ signal }) => apiGet("/cinemas", { params: { page: 1, pageSize: 100 }, signal }),
  });

  const moviesQuery = useQuery({
    queryKey: ["public", "movies-overview"],
    queryFn: ({ signal }) => apiGet("/movies", { params: { page: 1, pageSize: 100 }, signal }),
  });

  const reportQuery = useQuery({
    queryKey: ["workspace", ...scope, "manager-overview-report", from, to],
    queryFn: ({ signal }) =>
      apiGet("/reports/summary", { params: { from, to }, signal, authenticated: true }),
  });

  const roomsQuery = useQuery({
    queryKey: ["workspace", ...scope, "manager-overview-rooms"],
    queryFn: ({ signal }) =>
      apiGet("/management/rooms", { params: { page: 1, pageSize: 100 }, signal, authenticated: true }),
  });

  const showtimesQuery = useQuery({
    queryKey: ["workspace", ...scope, "manager-overview-showtimes"],
    queryFn: ({ signal }) =>
      apiGet("/management/showtimes", {
        params: { page: 1, pageSize: 100 },
        signal,
        authenticated: true,
      }),
  });

  const bookingsQuery = useQuery({
    queryKey: ["workspace", ...scope, "manager-overview-bookings"],
    queryFn: ({ signal }) =>
      apiGet("/management/bookings", {
        params: { page: 1, pageSize: 6 },
        signal,
        authenticated: true,
      }),
  });

  const cinemaList = cinemasQuery.data?.data ?? [];
  const assignedCinema = user?.cinemaId
    ? cinemaList.find((c) => c.id?.toLowerCase() === user.cinemaId.toLowerCase()) ?? null
    : null;

  const movieMap = new Map();
  for (const m of moviesQuery.data?.data ?? []) movieMap.set(m.id, m.title);

  const rooms = roomsQuery.data?.data ?? [];
  const activeRooms = rooms.filter((r) => r.isActive !== false);
  const formatSet = new Set();
  for (const r of activeRooms) {
    for (const fmt of r.supportedFormats ?? []) formatSet.add(fmt);
  }
  const supportedFormats = [...formatSet];

  const showtimes = showtimesQuery.data?.data ?? [];
  const activeShowtimes = showtimes.filter((st) => ["on_sale", "started"].includes(st.status));
  const upcomingShowtimes = [...showtimes]
    .filter((st) => st.status !== "cancelled" && new Date(st.endsAt).getTime() >= nowMs - 30 * 60_000)
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
    .slice(0, 6);

  const bookings = bookingsQuery.data?.data ?? [];
  const occupancyPct = Math.round((reportQuery.data?.occupancyRate ?? 0) * 1000) / 10;

  return (
    <section className="workspace-section overview-page">
      <header className="overview-hero">
        <div className="overview-hero-copy">
          <p className="eyebrow">CINEMA / QUẢN LÝ CỤM RẠP</p>
          <h1>{page.title}</h1>
          <p className="overview-subtitle">
            Xin chào, <strong>{user?.fullName ?? "Quản lý rạp"}</strong> · Theo dõi tình hình kinh
            doanh, lịch chiếu và đặt chỗ tại cụm rạp được phân công.
          </p>
          {assignedCinema && (
            <div className="overview-venue-banner">
              <Building2 size={16} aria-hidden="true" />
              <strong>{assignedCinema.name}</strong>
              <span>· {assignedCinema.address}, {assignedCinema.city}</span>
            </div>
          )}
        </div>
        <PeriodSwitcher value={period} onChange={setPeriod} from={from} to={to} />
      </header>

      <div className="overview-kpi-grid" aria-label="Chỉ số vận hành cụm rạp">
        <article className="overview-kpi-card is-primary">
          <div className="overview-kpi-head">
            <span>Doanh thu ({activePeriod.label.toLowerCase()})</span>
            <span className="overview-kpi-icon" aria-hidden="true">
              <Banknote size={18} />
            </span>
          </div>
          <strong>
            {reportQuery.isPending
              ? "Đang tải…"
              : `${money.format(reportQuery.data?.revenue ?? 0)} đ`}
          </strong>
          <p className="overview-kpi-meta">Ghi nhận riêng tại cụm rạp của bạn</p>
        </article>

        <article className="overview-kpi-card">
          <div className="overview-kpi-head">
            <span>Vé đã bán & lấp đầy</span>
            <span className="overview-kpi-icon is-emerald" aria-hidden="true">
              <Ticket size={18} />
            </span>
          </div>
          <strong>
            {reportQuery.isPending ? "…" : `${reportQuery.data?.ticketsSold ?? 0} vé`}
          </strong>
          <div className="overview-progress" aria-hidden="true">
            <span style={{ width: `${Math.min(100, occupancyPct)}%` }} />
          </div>
          <p className="overview-kpi-meta">Tỉ lệ lấp đầy đạt {occupancyPct.toFixed(1)}%</p>
        </article>

        <article className="overview-kpi-card">
          <div className="overview-kpi-head">
            <span>Suất chiếu hoạt động</span>
            <span className="overview-kpi-icon is-amber" aria-hidden="true">
              <CalendarClock size={18} />
            </span>
          </div>
          <strong>{showtimesQuery.isPending ? "…" : `${activeShowtimes.length} suất`}</strong>
          <p className="overview-kpi-meta">
            Trên tổng số {showtimesQuery.data?.pagination?.total ?? showtimes.length} suất chiếu
          </p>
        </article>

        <article className="overview-kpi-card">
          <div className="overview-kpi-head">
            <span>Phòng chiếu sẵn sàng</span>
            <span className="overview-kpi-icon is-violet" aria-hidden="true">
              <DoorOpen size={18} />
            </span>
          </div>
          <strong>{roomsQuery.isPending ? "…" : `${activeRooms.length} / ${rooms.length} phòng`}</strong>
          <p className="overview-kpi-meta">
            {supportedFormats.length > 0
              ? `Hỗ trợ: ${supportedFormats.join(" · ")}`
              : "Chưa cấu hình định dạng phòng"}
          </p>
        </article>
      </div>

      <div className="overview-two-col">
        <article className="overview-panel">
          <div className="overview-panel-head">
            <div>
              <h2>Suất chiếu sắp tới tại rạp</h2>
              <p>Các suất chiếu đang mở bán, đang chiếu hoặc chuẩn bị lên lịch</p>
            </div>
            <Link to="/manager/showtimes" className="overview-panel-link">
              Quản lý suất chiếu <ArrowRight size={15} />
            </Link>
          </div>

          {showtimesQuery.isPending ? (
            <p className="overview-empty" role="status">Đang tải lịch chiếu…</p>
          ) : upcomingShowtimes.length === 0 ? (
            <p className="overview-empty">
              Chưa có suất chiếu sắp tới. Bạn có thể lập suất mới trong mục Quản lý suất chiếu.
            </p>
          ) : (
            <ul className="overview-list">
              {upcomingShowtimes.map((st) => (
                <li key={st.id} className="overview-list-row">
                  <div className="overview-row-main">
                    <strong>{movieMap.get(st.movieId) ?? "Phim chiếu rạp"}</strong>
                    <span className="overview-row-sub">
                      <Clock size={13} aria-hidden="true" />{" "}
                      {formatShowtimeTime(st.startsAt)} · {formatShowtimeDate(st.startsAt)} ·{" "}
                      {st.roomName ?? "Phòng chiếu"}
                    </span>
                  </div>
                  <div className="overview-row-aside">
                    <span className={`showtime-format-badge format-${st.format?.toLowerCase() ?? "2d"}`}>
                      {st.format}
                    </span>
                    <span className={`badge workspace-showtime-status status-${st.status}`}>
                      {SHOWTIME_STATUS_LABELS[st.status] ?? st.status}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="overview-panel">
          <div className="overview-panel-head">
            <div>
              <h2>Đặt chỗ gần đây</h2>
              <p>Các giao dịch đặt vé mới nhất thuộc cụm rạp của bạn</p>
            </div>
            <Link to="/manager/bookings" className="overview-panel-link">
              Xem tất cả <ArrowRight size={15} />
            </Link>
          </div>

          {bookingsQuery.isPending ? (
            <p className="overview-empty" role="status">Đang tải đơn đặt chỗ…</p>
          ) : bookings.length === 0 ? (
            <p className="overview-empty">Chưa có đơn đặt chỗ nào tại cụm rạp.</p>
          ) : (
            <ul className="overview-list">
              {bookings.map((booking) => (
                <li key={booking.id} className="overview-list-row">
                  <div className="overview-row-main">
                    <strong>Mã {booking.bookingCode}</strong>
                    <span className="overview-row-sub">
                      {booking.seatIds?.length ?? 0} ghế · {formatShowtimeDate(booking.createdAt)}{" "}
                      {formatShowtimeTime(booking.createdAt)}
                    </span>
                  </div>
                  <div className="overview-row-aside">
                    <strong className="overview-amount">{money.format(booking.total ?? 0)} đ</strong>
                    <span className={`overview-booking-pill status-${booking.status}`}>
                      {BOOKING_STATUS_LABELS[booking.status] ?? booking.status}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>

      <section className="overview-shortcuts-section" aria-labelledby="manager-shortcuts-heading">
        <div className="overview-section-head">
          <h2 id="manager-shortcuts-heading">Tác vụ vận hành cụm rạp</h2>
        </div>
        <div className="overview-shortcuts-grid is-three">
          <Link to="/manager/showtimes" className="overview-shortcut-link">
            <article className="overview-shortcut-card">
              <span className="overview-shortcut-icon" aria-hidden="true">
                <CalendarClock size={19} />
              </span>
              <div className="overview-shortcut-copy">
                <h3>Quản lý suất chiếu</h3>
                <p>Lập lịch mới, mở bán và theo dõi trạng thái suất chiếu</p>
              </div>
              <ArrowRight size={16} className="overview-shortcut-arrow" aria-hidden="true" />
            </article>
          </Link>
          <Link to="/manager/bookings" className="overview-shortcut-link">
            <article className="overview-shortcut-card">
              <span className="overview-shortcut-icon" aria-hidden="true">
                <ReceiptText size={19} />
              </span>
              <div className="overview-shortcut-copy">
                <h3>Quản lý đặt chỗ</h3>
                <p>Tra cứu giao dịch, chi tiết ghế và hỗ trợ hủy vé theo chính sách</p>
              </div>
              <ArrowRight size={16} className="overview-shortcut-arrow" aria-hidden="true" />
            </article>
          </Link>
          <Link to="/manager/reports" className="overview-shortcut-link">
            <article className="overview-shortcut-card">
              <span className="overview-shortcut-icon" aria-hidden="true">
                <TrendingUp size={19} />
              </span>
              <div className="overview-shortcut-copy">
                <h3>Báo cáo cụm rạp</h3>
                <p>Xem doanh thu, vé bán và tỉ lệ lấp đầy theo khoảng ngày</p>
              </div>
              <ArrowRight size={16} className="overview-shortcut-arrow" aria-hidden="true" />
            </article>
          </Link>
        </div>
      </section>
    </section>
  );
}

/* ============================================================================
 * 3. STAFF OVERVIEW & CHECK-IN (/staff)
 * Combines shift overview + assigned cinema schedule + QR Check-in station.
 * Preserves h1 matching /soát vé/i, #ticket-qr ("Mã QR vé") and submit button.
 * ========================================================================== */
export function StaffOverview({ page }) {
  const { user } = useAuth();
  const scope = privateScope(user);
  const [qrPayload, setQrPayload] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [recentCheckIns, setRecentCheckIns] = useState([]);
  const [nowMs] = useState(() => Date.now());

  const today = getHoChiMinhDateStr(nowMs, 0);

  const cinemasQuery = useQuery({
    queryKey: ["public", "cinemas"],
    queryFn: ({ signal }) => apiGet("/cinemas", { params: { page: 1, pageSize: 100 }, signal }),
  });

  const moviesQuery = useQuery({
    queryKey: ["public", "movies-overview"],
    queryFn: ({ signal }) => apiGet("/movies", { params: { page: 1, pageSize: 100 }, signal }),
  });

  const showtimesQuery = useQuery({
    queryKey: ["workspace", ...scope, "staff-overview-showtimes"],
    queryFn: ({ signal }) =>
      apiGet("/management/showtimes", {
        params: { page: 1, pageSize: 100 },
        signal,
        authenticated: true,
      }),
  });

  const checkInMutation = useMutation({
    mutationFn: () =>
      apiMutation("/staff/tickets/check-in", {
        body: { qrPayload: qrPayload.trim() },
        headers: { "Idempotency-Key": generateIdempotencyKey() },
      }),
    onSuccess: (data) => {
      setResult(data);
      setQrPayload("");
      setRecentCheckIns((current) => [
        {
          id: data.id ?? `${Date.now()}`,
          seat: data.seat,
          checkedInAt: data.checkedInAt ?? new Date().toISOString(),
        },
        ...current.slice(0, 4),
      ]);
    },
    onError: (e) =>
      setError(
        {
          CHECKIN_WINDOW_CLOSED:
            "Chỉ có thể soát vé từ 30 phút trước đến 15 phút sau giờ bắt đầu.",
          SHOWTIME_NOT_ACTIVE: "Suất chiếu đã hủy hoặc kết thúc, không thể soát vé.",
          TICKET_ALREADY_USED: "Vé này đã được check-in trước đó.",
          TICKET_NOT_VALID: "Vé chưa được xác nhận thanh toán.",
          NOT_FOUND: "Không tìm thấy vé. Hãy quét lại hoặc kiểm tra mã.",
        }[e.code] ?? e.message,
      ),
  });

  const cinemaList = cinemasQuery.data?.data ?? [];
  const assignedCinema = user?.cinemaId
    ? cinemaList.find((c) => c.id?.toLowerCase() === user.cinemaId.toLowerCase()) ?? null
    : null;

  const movieMap = new Map();
  for (const m of moviesQuery.data?.data ?? []) movieMap.set(m.id, m.title);

  const showtimes = showtimesQuery.data?.data ?? [];
  const todayShowtimes = showtimes.filter((st) => isSameHoChiMinhDay(st.startsAt, today));
  const openCheckInShowtimes = showtimes.filter((st) => isWithinCheckInWindow(st, nowMs));
  const activeShowtimes = showtimes.filter((st) => ["on_sale", "started"].includes(st.status));

  const highlightedShowtimes = [...showtimes]
    .filter((st) => st.status !== "cancelled")
    .sort((a, b) => {
      const aOpen = isWithinCheckInWindow(a, nowMs) ? 0 : 1;
      const bOpen = isWithinCheckInWindow(b, nowMs) ? 0 : 1;
      if (aOpen !== bOpen) return aOpen - bOpen;
      return new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
    })
    .slice(0, 6);

  return (
    <section className="workspace-section overview-page">
      <header className="overview-hero">
        <div className="overview-hero-copy">
          <p className="eyebrow">CINEMA / NHÂN VIÊN RẠP</p>
          <h1>{page.title}</h1>
          <p className="overview-subtitle">
            Xin chào, <strong>{user?.fullName ?? "Nhân viên"}</strong> · Theo dõi lịch chiếu trong
            ca và quét mã QR check-in cho khán giả vào phòng chiếu.
          </p>
          {assignedCinema && (
            <div className="overview-venue-banner">
              <Building2 size={16} aria-hidden="true" />
              <strong>{assignedCinema.name}</strong>
              <span>· {assignedCinema.address}, {assignedCinema.city}</span>
            </div>
          )}
        </div>
        <div className="overview-hero-actions">
          <Button asChild variant="outline">
            <Link to="/staff/showtimes">
              Danh sách suất chiếu & khán giả <ArrowRight size={15} />
            </Link>
          </Button>
        </div>
      </header>

      <div className="overview-kpi-grid" aria-label="Tổng quan ca làm việc">
        <article className="overview-kpi-card is-primary">
          <div className="overview-kpi-head">
            <span>Đang mở khung soát vé</span>
            <span className="overview-kpi-icon" aria-hidden="true">
              <ScanLine size={18} />
            </span>
          </div>
          <strong>{showtimesQuery.isPending ? "…" : `${openCheckInShowtimes.length} suất`}</strong>
          <p className="overview-kpi-meta">Trong khung -30 phút đến +15 phút giờ chiếu</p>
        </article>

        <article className="overview-kpi-card">
          <div className="overview-kpi-head">
            <span>Suất chiếu hôm nay</span>
            <span className="overview-kpi-icon is-amber" aria-hidden="true">
              <CalendarClock size={18} />
            </span>
          </div>
          <strong>{showtimesQuery.isPending ? "…" : `${todayShowtimes.length} suất`}</strong>
          <p className="overview-kpi-meta">Ngày {formatShortDate(today)} tại cụm rạp được phân công</p>
        </article>

        <article className="overview-kpi-card">
          <div className="overview-kpi-head">
            <span>Suất đang mở bán / chiếu</span>
            <span className="overview-kpi-icon is-violet" aria-hidden="true">
              <Film size={18} />
            </span>
          </div>
          <strong>{showtimesQuery.isPending ? "…" : `${activeShowtimes.length} suất`}</strong>
          <p className="overview-kpi-meta">
            Tổng {showtimesQuery.data?.pagination?.total ?? showtimes.length} suất thuộc cụm rạp
          </p>
        </article>

        <article className="overview-kpi-card">
          <div className="overview-kpi-head">
            <span>Đã check-in trong phiên</span>
            <span className="overview-kpi-icon is-emerald" aria-hidden="true">
              <CheckCircle2 size={18} />
            </span>
          </div>
          <strong>{recentCheckIns.length} vé</strong>
          <p className="overview-kpi-meta">Cập nhật trực tiếp sau mỗi lần xác thực QR</p>
        </article>
      </div>

      <div className="overview-two-col overview-staff-grid">
        <article className="overview-panel overview-checkin-panel">
          <div className="overview-panel-head">
            <div>
              <h2>
                <QrCode size={18} aria-hidden="true" /> Trạm soát vé QR
              </h2>
              <p>Quét hoặc dán chuỗi mã QR trên vé điện tử để xác thực vào phòng</p>
            </div>
          </div>

          <form
            className="overview-checkin-form"
            onSubmit={(event) => {
              event.preventDefault();
              setError("");
              setResult(null);
              checkInMutation.mutate();
            }}
          >
            <label htmlFor="ticket-qr">Mã QR vé</label>
            <textarea
              id="ticket-qr"
              rows="3"
              required
              placeholder="Quét hoặc dán nội dung mã QR của khách hàng tại đây…"
              value={qrPayload}
              onChange={(e) => setQrPayload(e.target.value)}
            />
            <div className="overview-checkin-actions">
              <Button type="submit" disabled={checkInMutation.isPending}>
                {checkInMutation.isPending ? "Đang xác thực…" : "Xác thực và check-in"}
              </Button>
              {qrPayload && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setQrPayload("");
                    setError("");
                  }}
                >
                  Xóa ô nhập
                </Button>
              )}
            </div>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            {result && (
              <p role="status" className="form-success">
                Check-in thành công · ghế {result.seat}
              </p>
            )}
          </form>

          <div className="overview-policy-box">
            <Sparkles size={15} aria-hidden="true" />
            <span>
              Hệ thống chỉ chấp nhận check-in từ <strong>30 phút trước</strong> đến{" "}
              <strong>15 phút sau</strong> giờ bắt đầu suất chiếu.
            </span>
          </div>

          {recentCheckIns.length > 0 && (
            <div className="overview-recent-checkins">
              <h3>Vừa check-in trong phiên</h3>
              <ul>
                {recentCheckIns.map((item) => (
                  <li key={item.id}>
                    <span>
                      <CheckCircle2 size={14} aria-hidden="true" /> Ghế <strong>{item.seat}</strong>
                    </span>
                    <time>{formatShowtimeTime(item.checkedInAt)}</time>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </article>

        <article className="overview-panel">
          <div className="overview-panel-head">
            <div>
              <h2>Suất chiếu tại rạp</h2>
              <p>Ưu tiên hiển thị các suất đang trong khung giờ soát vé</p>
            </div>
            <Link to="/staff/showtimes" className="overview-panel-link">
              Xem khán giả <ArrowRight size={15} />
            </Link>
          </div>

          {showtimesQuery.isPending ? (
            <p className="overview-empty" role="status">Đang tải lịch chiếu tại rạp…</p>
          ) : highlightedShowtimes.length === 0 ? (
            <p className="overview-empty">Chưa có suất chiếu nào được phân công cho rạp này.</p>
          ) : (
            <ul className="overview-list">
              {highlightedShowtimes.map((st) => {
                const openNow = isWithinCheckInWindow(st, nowMs);
                return (
                  <li key={st.id} className="overview-list-row">
                    <div className="overview-row-main">
                      <strong>{movieMap.get(st.movieId) ?? "Phim chiếu rạp"}</strong>
                      <span className="overview-row-sub">
                        <Clock size={13} aria-hidden="true" />{" "}
                        {formatShowtimeTime(st.startsAt)} · {formatShowtimeDate(st.startsAt)} ·{" "}
                        {st.roomName ?? "Phòng chiếu"}
                      </span>
                    </div>
                    <div className="overview-row-aside">
                      {openNow && (
                        <span className="overview-checkin-open-badge">Đang mở soát vé</span>
                      )}
                      <span className={`badge workspace-showtime-status status-${st.status}`}>
                        {SHOWTIME_STATUS_LABELS[st.status] ?? st.status}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </article>
      </div>
    </section>
  );
}
