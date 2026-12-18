import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "../components/ui/button";
import { createBookingPayment, fetchBooking, fetchBookingPayment, fetchBookingTickets, fetchCombos, fetchSeatMap, getPaymentIdempotencyKey, getPaymentSucceededAt, simulateBookingPayment, storePaymentSucceededAt, updateBooking } from "../lib/api";
import { getPaymentPollingPlan, isUnrecoverableBookingAccessError } from "../lib/payment-flow";
import { useAuth } from "../state/auth-context";
import { useBooking } from "../state/booking-store";

const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const time = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const contactSchema = z.object({
  fullName: z.string().trim().min(2, "Nhập họ tên từ 2 ký tự.").max(100),
  email: z.string().trim().email("Email chưa đúng định dạng.").max(254),
  phone: z.string().regex(/^\+?[0-9]{9,15}$/, "Nhập số điện thoại từ 9 đến 15 chữ số."),
});

function activeBooking(state, showtimeId) {
  const hold = state.activeHold;
  return hold?.booking?.showtimeId?.toLowerCase() === showtimeId?.toLowerCase() ? hold : null;
}

function observePaymentResult(result, previous, bookingId, ownerId) {
  if (result.status !== "succeeded") return result;
  const succeededAt = previous?.clientSucceededAt ??
    getPaymentSucceededAt(bookingId, ownerId) ?? Date.now();
  storePaymentSucceededAt(bookingId, ownerId, succeededAt);
  return { ...result, clientSucceededAt: succeededAt };
}

function HoldRequired() {
  return <section className="container auth-page"><div className="empty-panel"><h1>Phiên giữ ghế không còn trong trình duyệt</h1><p>Quay lại chọn suất chiếu và tạo lại lượt giữ ghế.</p><Button asChild><a href="/movies">Xem phim</a></Button></div></section>;
}

export function CombosPage() {
  const { showtimeId = "" } = useParams();
  const navigate = useNavigate();
  const { state } = useBooking();
  const { user } = useAuth();
  const hold = activeBooking(state, showtimeId);
  const [quantities, setQuantities] = useState({});
  const showtime = useQuery({ queryKey: ["seat-map", showtimeId], enabled: Boolean(hold), queryFn: ({ signal }) => fetchSeatMap(showtimeId, { signal }) });
  const cinemaId = showtime.data?.cinemaId;
  const ownerKey = user?.id ?? "guest";
  const combos = useQuery({ queryKey: ["booking", ownerKey, "combos", cinemaId], enabled: Boolean(cinemaId), queryFn: ({ signal }) => fetchCombos({ cinemaId, signal }) });
  if (!hold) return <HoldRequired />;
  return <section className="container auth-page"><div className="page-heading"><p className="eyebrow">CINEMA / ĐẶT VÉ · BƯỚC 2 / 4</p><h1>Chọn bắp nước</h1><p>Combo được định giá lại bởi Core API khi bạn xác nhận thông tin.</p></div>
    {showtime.isPending ? <p role="status">Đang xác định cụm rạp…</p> : showtime.isError ? <p role="alert" className="form-alert">{showtime.error.message}</p> : combos.isPending ? <p role="status">Đang tải combo…</p> : combos.isError ? <p role="alert" className="form-alert">{combos.error.message}</p> : <div className="workspace-records">{combos.data.data.map((combo) => <article className="workspace-record combo-select" key={combo.id}><div><h2>{combo.name}</h2><p>{combo.description}</p><strong>{money.format(combo.price)} đ</strong></div><label>Số lượng<input type="number" min="0" max="20" value={quantities[combo.id] ?? 0} onChange={(event) => setQuantities((current) => ({ ...current, [combo.id]: Math.max(0, Math.min(20, Number(event.target.value) || 0)) }))} /></label></article>)}</div>}
    <div className="workspace-actions flow-actions"><Button variant="outline" onClick={() => navigate(`/booking/${showtimeId}/seats`)}>Quay lại ghế</Button><Button disabled={showtime.isPending || showtime.isError || combos.isPending || combos.isError || !cinemaId} onClick={() => navigate(`/booking/${showtimeId}/checkout`, { state: { guestToken: hold.guestToken, combos: Object.entries(quantities).filter(([, quantity]) => quantity > 0).map(([comboId, quantity]) => ({ comboId, quantity })) } })}>Tiếp tục nhập thông tin</Button></div>
  </section>;
}

export function CheckoutPage() {
  const { showtimeId = "" } = useParams();
  const location = useLocation(); const navigate = useNavigate();
  const { state } = useBooking(); const { user } = useAuth();
  const hold = activeBooking(state, showtimeId);
  const guestToken = location.state?.guestToken ?? hold?.guestToken;
  const form = useForm({ resolver: zodResolver(contactSchema), defaultValues: {
    fullName: user?.fullName ?? "", email: user?.email ?? "", phone: "",
  } });
  const update = useMutation({ mutationFn: (contact) => updateBooking(hold.booking.id, {
    combos: location.state?.combos ?? [], contact,
  }, guestToken), onSuccess: (booking) => navigate(`/booking/${showtimeId}/payment`, { state: { booking, guestToken } }) });
  if (!hold) return <HoldRequired />;
  return <section className="container auth-page"><div className="page-heading"><p className="eyebrow">CINEMA / ĐẶT VÉ · BƯỚC 3 / 4</p><h1>Thông tin đặt vé</h1><p>Booking {hold.booking.bookingCode} · {hold.booking.seatIds.length} ghế · {money.format(hold.booking.total)} đ.</p></div>
    <form className="auth-form" onSubmit={form.handleSubmit((values) => update.mutate(values))}>
      <label htmlFor="checkout-name">Họ và tên</label><input id="checkout-name" autoComplete="name" {...form.register("fullName")} />{form.formState.errors.fullName && <p className="form-error">{form.formState.errors.fullName.message}</p>}
      <label htmlFor="checkout-email">Email nhận vé</label><input id="checkout-email" type="email" autoComplete="email" {...form.register("email")} />{form.formState.errors.email && <p className="form-error">{form.formState.errors.email.message}</p>}
      <label htmlFor="checkout-phone">Số điện thoại</label><input id="checkout-phone" type="tel" autoComplete="tel" {...form.register("phone")} />{form.formState.errors.phone && <p className="form-error">{form.formState.errors.phone.message}</p>}
      {update.isError && <p role="alert" className="form-alert">{update.error.message}</p>}
      <div className="workspace-actions"><Button type="button" variant="outline" onClick={() => navigate(`/booking/${showtimeId}/combos`, { state: { guestToken } })}>Quay lại combo</Button><Button type="submit" disabled={update.isPending}>{update.isPending ? "Đang kiểm tra…" : "Tiếp tục thanh toán"}</Button></div>
    </form>
  </section>;
}

export function PaymentPage() {
  const { showtimeId = "" } = useParams(); const location = useLocation(); const navigate = useNavigate();
  const { state } = useBooking(); const hold = activeBooking(state, showtimeId);
  const { user, status: authStatus } = useAuth();
  const queryClient = useQueryClient();
  const booking = location.state?.booking ?? hold?.booking; const guestToken = location.state?.guestToken ?? hold?.guestToken;
  const [payment, setPayment] = useState(null); const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const ownerKey = user?.id ?? "guest";
  const paymentQueryKey = ["booking", ownerKey, "payment", booking?.id, payment?.id];
  const bookingQueryKey = ["booking", ownerKey, "state", booking?.id];
  const cachedPaymentQuery = queryClient.getQueryState(paymentQueryKey);
  const cachedBookingQuery = queryClient.getQueryState(bookingQueryKey);
  function recordPaymentResult(result) {
    const key = ["booking", ownerKey, "payment", booking.id, result.id];
    const previous = queryClient.getQueryData(key);
    const next = observePaymentResult(result, previous, booking.id, ownerKey);
    setPayment(next);
    queryClient.setQueryData(key, next);
    return next;
  }
  const create = useMutation({ mutationFn: (key) => createBookingPayment(booking.id, guestToken, key), onSuccess: (result) => { recordPaymentResult(result); setError(""); }, onError: (e) => setError(e.message) });
  function startPayment({ rotate = false } = {}) {
    const fingerprint = `${booking.total}:${booking.currency}`;
    const key = getPaymentIdempotencyKey(booking.id, ownerKey, booking.expiresAt, { rotate, fingerprint });
    setError("");
    create.mutate(key);
  }
  const simulate = useMutation({
    mutationFn: (outcome) => simulateBookingPayment(booking.id, payment.id, outcome, guestToken),
    onSuccess: recordPaymentResult,
    onError: (e) => setError(e.message),
  });
  const initialPlan = getPaymentPollingPlan({
    booking: cachedBookingQuery?.data ?? booking,
    payment: cachedPaymentQuery?.data ?? payment,
    bookingError: cachedBookingQuery?.error,
    paymentError: cachedPaymentQuery?.error,
    nowMs,
    confirmationStartedAtMs: cachedPaymentQuery?.data?.clientSucceededAt ?? null,
  });
  const paymentQuery = useQuery({ queryKey: paymentQueryKey, enabled: Boolean(booking && payment && initialPlan.canContinuePayment && ["pending", "succeeded"].includes(payment.status)),
    retry: (failureCount, queryError) => failureCount < 3 && !isUnrecoverableBookingAccessError(queryError),
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const result = await fetchBookingPayment(booking.id, payment.id, guestToken, { signal });
      const previous = queryClient.getQueryData(paymentQueryKey);
      return observePaymentResult(result, previous, booking.id, ownerKey);
    },
    refetchInterval: (query) => {
      const latestBookingQuery = queryClient.getQueryState(bookingQueryKey);
      return getPaymentPollingPlan({
        booking: latestBookingQuery?.data ?? booking,
        payment: query.state.data ?? payment,
        bookingError: latestBookingQuery?.error,
        paymentError: query.state.error,
        nowMs,
        confirmationStartedAtMs: query.state.data?.clientSucceededAt ?? payment?.clientSucceededAt ?? null,
      }).paymentIntervalMs;
    } });
  const currentPayment = paymentQuery.data ?? payment;
  const confirmationStartedAtMs = currentPayment?.status === "succeeded"
    ? currentPayment.clientSucceededAt ?? null
    : null;
  const bookingPlan = getPaymentPollingPlan({
    booking: cachedBookingQuery?.data ?? booking,
    payment: currentPayment,
    bookingError: cachedBookingQuery?.error,
    paymentError: paymentQuery.error,
    nowMs,
    confirmationStartedAtMs,
  });
  const bookingQuery = useQuery({ queryKey: bookingQueryKey, enabled: Boolean(booking && currentPayment && bookingPlan.canContinuePayment && ["pending", "succeeded"].includes(currentPayment.status)),
    retry: (failureCount, queryError) => failureCount < 3 && !isUnrecoverableBookingAccessError(queryError),
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: ({ signal }) => fetchBooking(booking.id, guestToken, { signal }),
    refetchInterval: (query) => {
      const latestPaymentQuery = queryClient.getQueryState(paymentQueryKey);
      const latestPayment = latestPaymentQuery?.data ?? currentPayment;
      return getPaymentPollingPlan({
        booking: query.state.data ?? booking,
        payment: latestPayment,
        bookingError: query.state.error,
        paymentError: latestPaymentQuery?.error,
        nowMs,
        confirmationStartedAtMs: latestPayment?.clientSucceededAt ?? null,
      }).bookingIntervalMs;
    } });
  const currentBooking = bookingQuery.data ?? booking;
  const pollPlan = getPaymentPollingPlan({
    booking: currentBooking,
    payment: currentPayment,
    bookingError: bookingQuery.error,
    paymentError: paymentQuery.error,
    nowMs,
    confirmationStartedAtMs,
  });
  const expiryMs = Date.parse(currentBooking?.expiresAt ?? "");
  const clockNeeded = (Number.isFinite(expiryMs) && expiryMs > nowMs) ||
    (currentPayment?.status === "succeeded" && !pollPlan.confirmationTimedOut && !pollPlan.bookingExpired);
  useEffect(() => {
    if (!clockNeeded) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [clockNeeded]);
  useEffect(() => {
    if (currentBooking?.status === "confirmed") navigate(`/bookings/${booking.id}/success`, { replace: true, state: { guestToken } });
  }, [booking?.id, currentBooking?.status, guestToken, navigate]);
  if (!booking) return <HoldRequired />;
  const canStartPayment = Boolean(guestToken || (authStatus === "authenticated" && user)) &&
    !pollPlan.bookingExpired && !pollPlan.terminalBooking && !pollPlan.accessLost;
  async function lookupStatusAgain() {
    await Promise.all([paymentQuery.refetch(), bookingQuery.refetch()]);
  }
  return <section className="container auth-page"><div className="page-heading"><p className="eyebrow">CINEMA / ĐẶT VÉ · BƯỚC 4 / 4</p><h1>Thanh toán mô phỏng</h1><p>{booking.bookingCode} · {money.format(booking.total)} đ · phiên giữ ghế hết hạn {booking.expiresAt ? time.format(new Date(booking.expiresAt)) : ""}.</p></div>
    {pollPlan.bookingExpired && <p role="alert" className="form-alert">Phiên giữ ghế đã hết hạn. Hãy chọn ghế và tạo lượt đặt mới.</p>}
    {pollPlan.accessLost && <p role="alert" className="form-alert">Không còn quyền truy cập booking hoặc phiên thanh toán này. Hãy đăng nhập lại hoặc tra cứu booking bằng mã đặt chỗ.</p>}
    {!currentPayment ? <><Button disabled={create.isPending || !canStartPayment} onClick={() => startPayment()}>{create.isPending ? "Đang tạo phiên…" : create.isError ? "Thử tạo phiên lại" : "Tạo phiên thanh toán"}</Button>{authStatus === "checking" && !guestToken && <p role="status">Đang khôi phục phiên đăng nhập…</p>}{!guestToken && authStatus === "anonymous" && <p role="alert" className="form-alert">Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để tiếp tục thanh toán.</p>}{create.isError && <p role="alert" className="form-alert">{error || create.error.message}</p>}</> : <div className="auth-form"><p>Trạng thái thanh toán: <strong>{currentPayment.status}</strong></p><p>Trạng thái booking: <strong>{currentBooking?.status ?? booking.status}</strong></p>
      {currentPayment.status === "pending" && pollPlan.canContinuePayment && <div className="workspace-actions"><Button disabled={simulate.isPending} onClick={() => simulate.mutate("succeeded")}>Mô phỏng thanh toán thành công</Button><Button variant="outline" disabled={simulate.isPending} onClick={() => simulate.mutate("failed")}>Mô phỏng thất bại</Button></div>}
      {currentPayment.status === "succeeded" && currentBooking?.status !== "confirmed" && !pollPlan.confirmationTimedOut && <p role="status">Đang chờ Core API xác minh webhook và tạo vé…</p>}
      {pollPlan.confirmationTimedOut && <><p role="status">Thanh toán đã được ghi nhận và đang chờ Core API xác minh. Bạn có thể tra cứu lại trạng thái.</p><Button disabled={bookingQuery.isFetching || paymentQuery.isFetching} onClick={lookupStatusAgain}>Tra cứu lại trạng thái</Button></>}
      {currentPayment.status === "failed" && !pollPlan.bookingExpired && !pollPlan.terminalBooking && !pollPlan.accessLost && <Button disabled={create.isPending} onClick={() => { setPayment(null); startPayment({ rotate: true }); }}>{create.isPending ? "Đang tạo phiên…" : "Thử thanh toán lại"}</Button>}
    </div>}
    {(error || paymentQuery.isError || bookingQuery.isError) && <p role="alert" className="form-alert">{error || paymentQuery.error?.message || bookingQuery.error?.message}</p>}
  </section>;
}

export function BookingSuccessPage() {
  const { bookingId = "" } = useParams(); const location = useLocation();
  const { user } = useAuth();
  const tickets = useQuery({ queryKey: ["booking", user?.id ?? "guest", "tickets", bookingId], queryFn: ({ signal }) => fetchBookingTickets(bookingId, location.state?.guestToken, { signal }) });
  return <section className="container auth-page"><div className="page-heading"><p className="eyebrow">CINEMA / ĐẶT VÉ</p><h1>Đặt vé đã xác nhận</h1><p>Vé được tạo sau khi Core API xác minh sự kiện thanh toán.</p></div>
    {tickets.isPending ? <p role="status">Đang tải vé…</p> : tickets.isError ? <p role="alert" className="form-alert">{tickets.error.message}</p> : <div className="workspace-records">{tickets.data.data.map((ticket) => <article className="workspace-record" key={ticket.id}><h2>Ghế {ticket.seat}</h2><p>Mã vé QR</p><code className="ticket-code">{ticket.qrPayload}</code></article>)}</div>}
  </section>;
}
