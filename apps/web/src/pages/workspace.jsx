import { useState } from "react";
import { useLocation, useMatches } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../components/ui/button";
import { apiGet, apiMutation, generateIdempotencyKey } from "../lib/api";
import { useAuth } from "../state/auth-context";

function privateScope(user) {
  return [user?.id ?? "unknown", user?.role ?? "guest", user?.cinemaId ?? "all"];
}

const resources = {
  cinemas: { title: "Cụm rạp", endpoint: "/admin/cinemas", sample: { name: "Cinema Quận 1", address: "12 Nguyễn Huệ", city: "Thành phố Hồ Chí Minh" } },
  genres: { title: "Thể loại", endpoint: "/admin/genres", sample: { name: "Khoa học viễn tưởng" } },
  movies: { title: "Phim", endpoint: "/admin/movies", sample: { title: "Tên phim", slug: "ten-phim", synopsis: "Nội dung phim", durationMinutes: 110, ageRating: "P", posterUrl: "https://example.com/poster.jpg", releaseDate: "2026-12-20", status: "coming_soon", genreIds: [] } },
  rooms: { title: "Phòng chiếu", endpoint: "/admin/rooms", sample: { cinemaId: "UUID cụm rạp", name: "Phòng 1", supportedFormats: ["2D"], isActive: true } },
  pricing: { title: "Bảng giá", endpoint: "/admin/pricing-rules", sample: { cinemaId: "UUID cụm rạp", name: "Vé thường 2D", seatType: "standard", format: "2D", price: 80000, isActive: true } },
  combos: { title: "Combo bắp nước", endpoint: "/admin/combos", sample: { cinemaId: "UUID cụm rạp", name: "Combo đôi", description: "2 bắp, 2 nước", price: 150000, imageUrl: null, isActive: true } },
  users: { title: "Quyền người dùng", endpoint: "/admin/users", sample: { role: "manager", cinemaId: "UUID cụm rạp", isActive: true } },
};
const labels = { draft: "Bản nháp", on_sale: "Đang mở bán", started: "Đang chiếu", completed: "Đã kết thúc", cancelled: "Đã hủy", held: "Đang giữ", pending_payment: "Chờ thanh toán", confirmed: "Đã xác nhận", expired: "Hết hạn" };
const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

function parseEditor(value) {
  try { return { data: JSON.parse(value), error: "" }; }
  catch { return { data: null, error: "Nội dung phải là JSON hợp lệ." }; }
}

function editableRecord(item, pageKey) {
  if (pageKey === "users") return { role: item.role, cinemaId: item.cinemaId, isActive: item.isActive };
  return Object.fromEntries(Object.entries(item).filter(([key]) => key !== "id" && key !== "genres"));
}

function Editor({ initial, label, onSave, saveLabel = "Lưu" }) {
  const [value, setValue] = useState(() => JSON.stringify(initial, null, 2));
  const [error, setError] = useState("");
  const mutation = useMutation({ mutationFn: (body) => onSave(body), onError: (e) => setError(e.message) });
  function submit(event) {
    event.preventDefault();
    const parsed = parseEditor(value);
    if (parsed.error) { setError(parsed.error); return; }
    setError(""); mutation.mutate(parsed.data);
  }
  return <form className="workspace-editor" onSubmit={submit}>
    <label>{label}<textarea rows={9} value={value} onChange={(event) => setValue(event.target.value)} spellCheck="false" /></label>
    {error && <p role="alert" className="form-error">{error}</p>}
    <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? "Đang lưu…" : saveLabel}</Button>
  </form>;
}

function JsonRecords({ pageKey, page, endpoint, canEdit = true, editSuffix = "", allowDelete = true }) {
  const client = useQueryClient();
  const { user } = useAuth();
  const scope = privateScope(user);
  const config = resources[pageKey];
  const [pageNumber, setPageNumber] = useState(1);
  const list = useQuery({ queryKey: ["workspace", ...scope, endpoint, pageNumber], queryFn: ({ signal }) => apiGet(endpoint, { params: { page: pageNumber, pageSize: 20 }, signal, authenticated: true }) });
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState(null);
  const mutation = useMutation({
    mutationFn: ({ id, data, method }) => apiMutation(id ? `${endpoint}/${id}${id && editSuffix && method === "PATCH" ? editSuffix : ""}` : endpoint, { method, body: data }),
    onSuccess: () => { setNotice("Đã lưu thay đổi."); setSelected(null); return client.invalidateQueries({ queryKey: ["workspace", ...scope, endpoint] }); },
    onError: (error) => setNotice(error.message),
  });
  async function remove(id) {
    if (!window.confirm("Xóa mục này? Nếu mục đang được sử dụng, API sẽ từ chối và giữ dữ liệu.")) return;
    try { await apiMutation(`${endpoint}/${id}`, { method: "DELETE" }); setNotice("Đã xóa mục."); await client.invalidateQueries({ queryKey: ["workspace", ...scope, endpoint] }); }
    catch (error) { setNotice(error.message); }
  }
  return <section className="workspace-section">
    {pageKey && config && <div className="page-heading"><p className="eyebrow">CINEMA / QUẢN TRỊ</p><h1>{page.title}</h1><p>{page.feature}</p></div>}
    {!config && <div className="page-heading"><p className="eyebrow">CINEMA / VẬN HÀNH</p><h1>{page.title}</h1><p>{page.feature}</p></div>}
    {notice && <p role="status" className="workspace-notice">{notice}</p>}
    {canEdit && config && <details className="workspace-create"><summary>Thêm {config.title.toLocaleLowerCase("vi-VN")}</summary><Editor key={`${endpoint}-new`} initial={config.sample} label="Dữ liệu theo API" saveLabel="Tạo mới" onSave={(data) => mutation.mutateAsync({ data, method: "POST" })} /></details>}
    {list.isPending && <p role="status">Đang tải dữ liệu…</p>}
    {list.isError && <p role="alert" className="form-alert">{list.error.message}</p>}
    {list.data && <>
      <p className="muted">{list.data.pagination.total} mục · trang {list.data.pagination.page}</p>
      {!list.data.data.length ? <div className="empty-panel"><h2>Chưa có dữ liệu</h2><p>Tạo mục đầu tiên để tiếp tục thiết lập.</p></div> :
        <div className="workspace-records">{list.data.data.map((item) => <article className="workspace-record" key={item.id}>
          <div className="workspace-record-head"><h2>{item.name ?? item.title ?? item.bookingCode ?? item.email ?? item.id}</h2><span className="booking-status">{labels[item.status] ?? item.role ?? ""}</span></div>
          <pre>{JSON.stringify(item, null, 2)}</pre>
          {canEdit && config && <div className="workspace-actions"><Button variant="outline" onClick={() => setSelected(selected === item.id ? null : item.id)}>{selected === item.id ? "Đóng sửa" : "Sửa"}</Button>{allowDelete && <Button variant="outline" onClick={() => remove(item.id)}>Xóa</Button>}</div>}
          {selected === item.id && <Editor key={`${endpoint}-${item.id}`} initial={editableRecord(item, pageKey)} label="Cập nhật các trường cần đổi" onSave={(data) => mutation.mutateAsync({ id: item.id, data, method: "PATCH" })} />}
          {pageKey === "rooms" && selected === item.id && <details><summary>Thay sơ đồ ghế</summary><Editor key={`${endpoint}-${item.id}-seats`} initial={{ roomId: item.id, seats: [] }} label="Danh sách ghế; chỉ thay khi chưa có lịch chiếu" saveLabel="Lưu sơ đồ ghế" onSave={(data) => apiMutation(`/admin/rooms/${item.id}/seats`, { method: "PUT", body: data }).then(() => client.invalidateQueries({ queryKey: ["workspace", endpoint] }))} /></details>}
        </article>)}</div>}
      {list.data.pagination.total > list.data.pagination.pageSize && <nav className="pagination" aria-label="Phân trang dữ liệu"><Button variant="outline" disabled={pageNumber <= 1} onClick={() => setPageNumber((p) => p - 1)}>Trước</Button><span>Trang {pageNumber} / {Math.ceil(list.data.pagination.total / list.data.pagination.pageSize)}</span><Button variant="outline" disabled={pageNumber >= Math.ceil(list.data.pagination.total / list.data.pagination.pageSize)} onClick={() => setPageNumber((p) => p + 1)}>Sau</Button></nav>}
    </>}
  </section>;
}

function Showtimes({ page, role }) {
  const client = useQueryClient();
  const { user } = useAuth();
  const scope = privateScope(user);
  const [pageNumber, setPageNumber] = useState(1);
  const list = useQuery({ queryKey: ["workspace", ...scope, "showtimes", pageNumber], queryFn: ({ signal }) => apiGet("/management/showtimes", { params: { page: pageNumber, pageSize: 20 }, signal, authenticated: true }) });
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState("");
  const mutation = useMutation({ mutationFn: ({ id, data, method }) => apiMutation(id ? `/management/showtimes/${id}${method === "PATCH_STATUS" ? "/status" : ""}` : "/management/showtimes", { method: method === "PATCH_STATUS" ? "PATCH" : method, body: data }),
    onSuccess: () => { setNotice("Đã cập nhật suất chiếu."); void client.invalidateQueries({ queryKey: ["workspace", ...scope, "showtimes"] }); }, onError: (error) => setNotice(error.message) });
  return <section className="workspace-section"><div className="page-heading"><p className="eyebrow">CINEMA / VẬN HÀNH</p><h1>{page.title}</h1><p>{page.feature}</p></div>
    {notice && <p role="status" className="workspace-notice">{notice}</p>}
    {role !== "staff" && <details className="workspace-create"><summary>Lập suất chiếu nháp</summary><Editor label="movieId, cinemaId, roomId, startsAt, format" initial={{ movieId: "UUID phim", cinemaId: "UUID cụm rạp", roomId: "UUID phòng", startsAt: "2026-12-20T12:00:00Z", format: "2D" }} saveLabel="Tạo suất chiếu" onSave={(data) => mutation.mutateAsync({ data, method: "POST" })} /></details>}
    {list.isPending ? <p role="status">Đang tải suất chiếu…</p> : list.isError ? <p role="alert" className="form-alert">{list.error.message}</p> : <><div className="workspace-records">{list.data.data.map((item) => <article className="workspace-record" key={item.id}><div className="workspace-record-head"><h2>{item.roomName} · {new Date(item.startsAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</h2><span className="booking-status">{labels[item.status] ?? item.status}</span></div><p>{item.movieId} · {item.format} · từ {money.format(item.fromPrice)} đ</p><p className="muted">{item.id}</p>
      {item.status === "draft" && <Button disabled={mutation.isPending} onClick={() => mutation.mutate({ id: item.id, method: "PATCH_STATUS", data: { status: "on_sale" } })}>Mở bán</Button>}
      {item.status === "on_sale" && <Button disabled={mutation.isPending} onClick={() => mutation.mutate({ id: item.id, method: "PATCH_STATUS", data: { status: "started" } })}>Bắt đầu chiếu</Button>}
      {item.status === "started" && <Button disabled={mutation.isPending} onClick={() => mutation.mutate({ id: item.id, method: "PATCH_STATUS", data: { status: "completed" } })}>Kết thúc suất chiếu</Button>}
      {(role === "staff" || role === "manager") && <button className="workspace-text-button" type="button" onClick={() => setSelected(item.id)}>Mở danh sách khách</button>}
      {selected === item.id && <Attendees showtimeId={item.id} />}
    </article>)}</div>{list.data.pagination.total > list.data.pagination.pageSize && <nav className="pagination" aria-label="Phân trang suất chiếu"><Button variant="outline" disabled={pageNumber <= 1} onClick={() => setPageNumber((p) => p - 1)}>Trước</Button><span>Trang {pageNumber} / {Math.ceil(list.data.pagination.total / list.data.pagination.pageSize)}</span><Button variant="outline" disabled={pageNumber >= Math.ceil(list.data.pagination.total / list.data.pagination.pageSize)} onClick={() => setPageNumber((p) => p + 1)}>Sau</Button></nav>}</>}
  </section>;
}

function Attendees({ showtimeId }) {
  const { user } = useAuth();
  const scope = privateScope(user);
  const [pageNumber, setPageNumber] = useState(1);
  const result = useQuery({ queryKey: ["workspace", ...scope, "attendees", showtimeId, pageNumber], queryFn: ({ signal }) => apiGet(`/staff/showtimes/${showtimeId}/attendees`, { params: { page: pageNumber, pageSize: 20 }, signal, authenticated: true }) });
  if (result.isPending) return <p role="status">Đang tải danh sách khách…</p>;
  if (result.isError) return <p role="alert" className="form-alert">{result.error.message}</p>;
  return <><div className="attendee-list">{result.data.data.map((guest) => <p key={guest.ticketId}>{guest.customerName ?? "Khách"} · {guest.seat} · {guest.checkedInAt ? "Đã check-in" : "Chưa check-in"}</p>)}</div>{result.data.pagination.total > result.data.pagination.pageSize && <nav className="pagination" aria-label="Phân trang khán giả"><Button variant="outline" disabled={pageNumber <= 1} onClick={() => setPageNumber((p) => p - 1)}>Trước</Button><span>Trang {pageNumber} / {Math.ceil(result.data.pagination.total / result.data.pagination.pageSize)}</span><Button variant="outline" disabled={pageNumber >= Math.ceil(result.data.pagination.total / result.data.pagination.pageSize)} onClick={() => setPageNumber((p) => p + 1)}>Sau</Button></nav>}</>;
}

function Reports({ page }) {
  const { user } = useAuth();
  const scope = privateScope(user);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const [from, setFrom] = useState(today); const [to, setTo] = useState(today);
  const report = useQuery({ queryKey: ["workspace", ...scope, "reports", from, to], queryFn: ({ signal }) => apiGet("/reports/summary", { params: { from, to }, signal, authenticated: true }) });
  return <section className="workspace-section"><div className="page-heading"><p className="eyebrow">CINEMA / BÁO CÁO</p><h1>{page.title}</h1><p>{page.feature}</p></div><div className="workspace-filters"><label>Từ ngày<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label>Đến ngày<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></div>
    {report.isPending ? <p role="status">Đang tổng hợp báo cáo…</p> : report.isError ? <p role="alert" className="form-alert">{report.error.message}</p> : <div className="report-cards"><article><span>Doanh thu</span><strong>{money.format(report.data.revenue)} đ</strong></article><article><span>Vé đã bán</span><strong>{report.data.ticketsSold}</strong></article><article><span>Tỉ lệ lấp đầy</span><strong>{(report.data.occupancyRate * 100).toFixed(1)}%</strong></article></div>}
  </section>;
}

function CheckIn({ page }) {
  const [qrPayload, setQrPayload] = useState(""); const [result, setResult] = useState(null); const [error, setError] = useState("");
  const mutation = useMutation({ mutationFn: () => apiMutation("/staff/tickets/check-in", { body: { qrPayload }, headers: { "Idempotency-Key": generateIdempotencyKey() } }),
    onSuccess: setResult, onError: (e) => setError(e.message) });
  return <section className="container auth-page"><div className="page-heading"><p className="eyebrow">CINEMA / SOÁT VÉ</p><h1>{page.title}</h1><p>{page.feature}</p></div><form className="auth-form" onSubmit={(event) => { event.preventDefault(); setError(""); setResult(null); mutation.mutate(); }}><label htmlFor="ticket-qr">Mã QR vé</label><textarea id="ticket-qr" rows="3" required value={qrPayload} onChange={(e) => setQrPayload(e.target.value)} /><Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? "Đang xác thực…" : "Xác thực và check-in"}</Button>{error && <p role="alert" className="form-error">{error}</p>}{result && <p role="status" className="form-success">Check-in thành công · ghế {result.seat}</p>}</form></section>;
}

export function Component() {
  const page = useMatches().at(-1)?.handle ?? { title: "Vận hành", feature: "" };
  const { pathname } = useLocation();
  const pathKey = pathname.split("/").filter(Boolean).at(-1) ?? "";
  const staff = pathname.startsWith("/staff");
  const manager = pathname.startsWith("/manager");
  const admin = pathname.startsWith("/admin");
  if (staff && pathname === "/staff") return <CheckIn page={page} />;
  if (staff && pathname.includes("attendees")) return <section className="workspace-section"><div className="page-heading"><h1>{page.title}</h1><p>{page.feature}</p></div><AttendeeLookup /></section>;
  if (pathKey === "showtimes" || manager && pathname === "/manager") return <Showtimes page={page} role={staff ? "staff" : manager ? "manager" : "admin"} />;
  if (pathKey === "reports" || admin && !pathKey) return <Reports page={page} />;
  if (pathKey === "bookings") return <JsonRecords pageKey={null} page={page} endpoint="/management/bookings" canEdit={false} />;
  if (pathKey === "users") return <JsonRecords pageKey="users" page={page} endpoint="/admin/users" canEdit={true} editSuffix="/access" allowDelete={false} />;
  if (resources[pathKey]) return <JsonRecords pageKey={pathKey} page={page} endpoint={resources[pathKey].endpoint} />;
  return <JsonRecords pageKey={null} page={page} endpoint="/management/bookings" canEdit={false} />;
}

function AttendeeLookup() {
  const [id, setId] = useState(""); const [activeId, setActiveId] = useState("");
  return <div className="workspace-section"><form className="workspace-filters" onSubmit={(e) => { e.preventDefault(); setActiveId(id.trim()); }}><label>Showtime ID<input required value={id} onChange={(e) => setId(e.target.value)} /></label><Button type="submit">Xem khán giả</Button></form>{activeId && <Attendees showtimeId={activeId} />}</div>;
}
