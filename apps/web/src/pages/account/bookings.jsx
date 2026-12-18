import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../components/ui/button";
import { apiMutation, fetchMyBookings, generateIdempotencyKey } from "../../lib/api";
import { useAuth } from "../../state/auth-context";

const PAGE_SIZE = 10;
const statusLabels = {
  held: "Đang giữ ghế",
  pending_payment: "Chờ thanh toán",
  confirmed: "Đã xác nhận",
  cancelled: "Đã hủy",
  expired: "Đã hết hạn",
};
const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

export function Component() {
  const [page, setPage] = useState(1);
  const client = useQueryClient();
  const { user } = useAuth();
  const bookings = useQuery({
    queryKey: ["account", user?.id ?? "unknown", "bookings", page],
    queryFn: ({ signal }) => fetchMyBookings({ page, pageSize: PAGE_SIZE, signal }),
  });
  const cancelBooking = useMutation({
    mutationFn: (bookingId) => apiMutation(`/bookings/${bookingId}/cancel`, {
      headers: { "Idempotency-Key": generateIdempotencyKey() },
    }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["account", user?.id ?? "unknown", "bookings"] }),
  });
  if (bookings.isPending) return <section className="container" role="status">Đang tải lịch sử đặt vé…</section>;
  if (bookings.isError) return <section className="container form-alert" role="alert">Không tải được lịch sử đặt vé. Vui lòng thử lại.</section>;

  const { data, pagination } = bookings.data;
  const pages = Math.max(1, Math.ceil(pagination.total / pagination.pageSize));
  return (
    <section className="container auth-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>Lịch sử đặt vé</h1>
        <p>Các booking được Core API xác nhận thuộc tài khoản của bạn.</p>
      </div>
      {!data.length ? (
        <div className="auth-form empty-panel">
          <h2>Chưa có booking</h2>
          <p>Các lần đặt vé đã đăng nhập sẽ hiển thị tại đây.</p>
          <Button asChild variant="outline"><Link to="/movies">Khám phá phim</Link></Button>
        </div>
      ) : (
        <div className="booking-history" aria-live="polite">
          {data.map((booking) => (
            <article className="booking-history-card" key={booking.id}>
              <div className="booking-history-heading">
                <div><p className="eyebrow">MÃ ĐẶT CHỖ</p><h2>{booking.bookingCode}</h2></div>
                <span className={`booking-status status-${booking.status}`}>{statusLabels[booking.status] ?? booking.status}</span>
              </div>
              <p>{booking.seatIds.length ? `Ghế ${booking.seatIds.length} vị trí` : "Chưa có ghế"}</p>
              <p>{money.format(booking.total)} đ · {dateTime.format(new Date(booking.createdAt))}</p>
              {booking.combos?.length > 0 && (
                <p>Bắp nước: {booking.combos.map((combo) => `${combo.name} × ${combo.quantity}`).join(", ")}</p>
              )}
              {booking.status === "confirmed" && <Link to={`/bookings/${booking.id}/success`}>Xem vé điện tử</Link>}
              {booking.canCancel && <Button type="button" variant="outline" disabled={cancelBooking.isPending} onClick={() => {
                if (window.confirm("Bạn có chắc muốn hủy booking này?")) cancelBooking.mutate(booking.id);
              }}>{cancelBooking.isPending ? "Đang hủy…" : "Hủy booking"}</Button>}
            </article>
          ))}
        </div>
      )}
      {cancelBooking.isError && <p className="form-alert" role="alert">Không thể hủy booking. Vui lòng tải lại và thử lại.</p>}
      {pages > 1 && (
        <nav className="pagination" aria-label="Phân trang lịch sử đặt vé">
          <Button variant="outline" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Trước</Button>
          <span>Trang {page} / {pages}</span>
          <Button variant="outline" disabled={page >= pages} onClick={() => setPage((current) => current + 1)}>Sau</Button>
        </nav>
      )}
    </section>
  );
}
