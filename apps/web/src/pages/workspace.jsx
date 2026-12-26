import { useState } from "react";
import { useLocation, useMatches, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, ChevronDown, Ticket, TrendingUp, UsersRound } from "lucide-react";
import { Button } from "../components/ui/button";
import { AdminCinemas } from "../components/workspace/admin-cinemas";
import {
  AdminOverview,
  ManagerOverview,
  PeriodSwitcher,
  StaffOverview,
} from "../components/workspace/workspace-overviews";
import { apiGet, apiMutation, generateIdempotencyKey } from "../lib/api";
import { PERIOD_OPTIONS, getHoChiMinhDateStr } from "../lib/workspace-period";
import { useAuth } from "../state/auth-context";

function privateScope(user) {
  return [user?.id ?? "unknown", user?.role ?? "guest", user?.cinemaId ?? "all"];
}

const resources = {
  cinemas: { title: "Cụm rạp", endpoint: "/admin/cinemas", sample: { name: "Cinema Quận 1", address: "12 Nguyễn Huệ", city: "Thành phố Hồ Chí Minh" } },
  genres: { title: "Thể loại", endpoint: "/admin/genres", sample: { name: "Khoa học viễn tưởng" } },
  movies: { title: "Phim", endpoint: "/admin/movies", sample: { title: "Tên phim", slug: "ten-phim", synopsis: "Nội dung phim", durationMinutes: 110, ageRating: "P", posterUrl: "https://example.com/poster.jpg", releaseDate: "2026-12-20", status: "coming_soon", genreIds: [] } },
  rooms: { title: "Phòng chiếu", endpoint: "/admin/rooms", sample: { cinemaId: "", name: "Phòng 1", supportedFormats: ["2D"], isActive: true } },
  pricing: { title: "Bảng giá", endpoint: "/admin/pricing-rules", sample: { cinemaId: "", name: "Vé thường 2D", seatType: "standard", format: "2D", price: 80000, isActive: true } },
  combos: { title: "Combo bắp nước", endpoint: "/admin/combos", sample: { cinemaId: "", name: "Combo đôi", description: "2 bắp, 2 nước", price: 150000, imageUrl: "", isActive: true } },
  users: { title: "Quyền người dùng", endpoint: "/admin/users", sample: { role: "manager", cinemaId: "", isActive: true } },
};
const resourceFields = {
  cinemas: [
    { key: "name", label: "Tên cụm rạp", required: true },
    { key: "address", label: "Địa chỉ", required: true },
    { key: "city", label: "Thành phố", required: true },
  ],
  genres: [{ key: "name", label: "Tên thể loại", required: true }],
  movies: [
    { key: "title", label: "Tên phim", required: true },
    { key: "slug", label: "Slug", required: true },
    { key: "synopsis", label: "Nội dung", type: "textarea", required: true },
    { key: "durationMinutes", label: "Thời lượng (phút)", type: "number", required: true },
    { key: "ageRating", label: "Phân loại độ tuổi", type: "select", options: ["P", "K", "T13", "T16", "T18"] },
    { key: "posterUrl", label: "URL poster", type: "url", nullable: true },
    { key: "releaseDate", label: "Ngày phát hành", type: "date", required: true },
    { key: "status", label: "Trạng thái", type: "select", options: ["coming_soon", "now_showing", "ended"] },
    { key: "genreIds", label: "Thể loại", type: "multiselect", choices: "genres" },
  ],
  rooms: [
    { key: "cinemaId", label: "Cụm rạp", type: "select", choices: "cinemas", required: true },
    { key: "name", label: "Tên phòng", required: true },
    { key: "supportedFormats", label: "Định dạng hỗ trợ", type: "multiselect", options: ["2D", "3D", "IMAX"], required: true },
    { key: "isActive", label: "Đang hoạt động", type: "checkbox" },
  ],
  pricing: [
    { key: "cinemaId", label: "Cụm rạp", type: "select", choices: "cinemas", required: true },
    { key: "name", label: "Tên bảng giá", required: true },
    { key: "seatType", label: "Loại ghế", type: "select", options: ["standard", "vip", "couple"] },
    { key: "format", label: "Định dạng", type: "select", options: ["2D", "3D", "IMAX"] },
    { key: "price", label: "Giá vé (đ)", type: "number", required: true },
    { key: "isActive", label: "Đang áp dụng", type: "checkbox" },
  ],
  combos: [
    { key: "cinemaId", label: "Cụm rạp", type: "select", choices: "cinemas", required: true },
    { key: "name", label: "Tên combo", required: true },
    { key: "description", label: "Mô tả", type: "textarea", required: true },
    { key: "price", label: "Giá (đ)", type: "number", required: true },
    { key: "imageUrl", label: "URL hình ảnh", type: "url", nullable: true },
    { key: "isActive", label: "Đang bán", type: "checkbox" },
  ],
  users: [
    { key: "role", label: "Vai trò", type: "select", options: ["customer", "staff", "manager", "admin"] },
    { key: "cinemaId", label: "Cụm rạp được gán", type: "select", choices: "cinemas", nullable: true },
    { key: "isActive", label: "Tài khoản đang hoạt động", type: "checkbox" },
  ],
  showtimes: [
    { key: "movieId", label: "Phim", type: "select", choices: "movies", required: true },
    { key: "cinemaId", label: "Cụm rạp", type: "select", choices: "cinemas", required: true },
    { key: "roomId", label: "Phòng chiếu", type: "select", choices: "rooms", required: true },
    { key: "startsAt", label: "Giờ bắt đầu", type: "datetime-local", required: true },
    { key: "format", label: "Định dạng", type: "select", options: ["2D", "3D", "IMAX"] },
  ],
};
const labels = { draft: "Bản nháp", on_sale: "Đang mở bán", started: "Đang chiếu", completed: "Đã kết thúc", cancelled: "Đã hủy", held: "Đang giữ", pending_payment: "Chờ thanh toán", confirmed: "Đã xác nhận", expired: "Hết hạn" };
const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

function editableRecord(item, pageKey) {
  if (pageKey === "users") return { role: item.role, cinemaId: item.cinemaId, isActive: item.isActive };
  return Object.fromEntries(Object.entries(item).filter(([key]) => key !== "id" && key !== "genres" && key !== "roomCount"));
}

function RecordDetails({ item, pageKey, choices }) {
  const cinemaLabel = choices.cinemas?.find((cinema) => cinema.value === item.cinemaId)?.label ?? (choices.cinemas ? "Không rõ cụm rạp" : "Đang tải…");
  const rows = {
    cinemas: [["Địa chỉ", item.address], ["Thành phố", item.city]],
    genres: [],
    movies: [
      ["Thể loại", item.genres?.join(", ") || "Chưa phân loại"],
      ["Thời lượng", `${item.durationMinutes} phút`],
      ["Độ tuổi", item.ageRating],
      ["Ngày phát hành", item.releaseDate],
      ["Tóm tắt", item.synopsis],
    ],
    rooms: [["Cụm rạp", cinemaLabel], ["Định dạng", item.supportedFormats?.join(", ")], ["Hoạt động", item.isActive ? "Có" : "Không"]],
    pricing: [["Cụm rạp", cinemaLabel], ["Loại ghế", item.seatType], ["Định dạng", item.format], ["Giá vé", `${money.format(item.price)} đ`], ["Đang áp dụng", item.isActive ? "Có" : "Không"]],
    combos: [["Cụm rạp", cinemaLabel], ["Mô tả", item.description], ["Giá", `${money.format(item.price)} đ`], ["Đang bán", item.isActive ? "Có" : "Không"]],
    users: [["Email", item.email], ["Cụm rạp được gán", item.cinemaId ? cinemaLabel : "Không gán"], ["Tài khoản", item.isActive ? "Đang hoạt động" : "Đã khóa"]],
  }[pageKey] ?? [];
  const visibleRows = rows.filter(([, value]) => value !== undefined && value !== null && value !== "");
  if (!visibleRows.length) return null;
  return <dl className="workspace-record-details">{visibleRows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function ResourceEditor({ pageKey, initial, choices, onSave, onValueChange, fixedCinemaId, saveLabel = "Lưu" }) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState("");
  const mutation = useMutation({ mutationFn: onSave, onError: (e) => setError(e.message) });
  function setValue(key, value) {
    setValues((current) => ({ ...current, [key]: value, ...(pageKey === "showtimes" && key === "cinemaId" ? { roomId: "" } : {}) }));
    onValueChange?.(key, value);
  }
  function submit(event) {
    event.preventDefault();
    setError("");
    const data = {};
    for (const field of resourceFields[pageKey]) {
      const value = values[field.key];
      if (field.type === "number") data[field.key] = Number(value);
      else if (field.type === "datetime-local") data[field.key] = new Date(value).toISOString();
      else if (field.nullable && value === "") data[field.key] = null;
      else data[field.key] = value;
    }
    mutation.mutate(data);
  }

  return <form className="workspace-editor" onSubmit={submit}>
    {resourceFields[pageKey].map((field) => {
      const id = `${pageKey}-${field.key}`;
      const choiceItems = field.choices ? choices[field.choices] ?? [] : field.options?.map((value) => ({ value, label: value })) ?? [];
      const loadingChoices = field.choices && !choices[field.choices];
      if (pageKey === "showtimes" && field.key === "cinemaId" && fixedCinemaId) {
        const cinema = choiceItems.find((option) => option.value.toLowerCase() === fixedCinemaId.toLowerCase());
        return <div className="workspace-fixed-value" key={field.key}><span>{field.label} được phân công</span><strong>{cinema?.label ?? "Cụm rạp được phân công"}</strong></div>;
      }
      if (field.type === "checkbox") return <label key={field.key} htmlFor={id}>
        <input id={id} type="checkbox" checked={Boolean(values[field.key])} onChange={(event) => setValue(field.key, event.target.checked)} /> {field.label}
      </label>;
      if (field.type === "multiselect") return <label key={field.key} htmlFor={id}>{field.label}
        <select id={id} multiple required={field.required} disabled={loadingChoices} value={values[field.key] ?? []} onChange={(event) => setValue(field.key, Array.from(event.target.selectedOptions, (option) => option.value))}>
          {choiceItems.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        {loadingChoices && <span className="form-hint">Đang tải lựa chọn…</span>}
      </label>;
      if (field.type === "select") return <label key={field.key} htmlFor={id}>{field.label}
        <select id={id} required={field.required} disabled={loadingChoices} value={values[field.key] ?? ""} onChange={(event) => setValue(field.key, event.target.value)}>
          <option value="">{field.nullable ? "Không gán cụm rạp" : "Chọn…"}</option>
          {choiceItems.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        {loadingChoices && <span className="form-hint">Đang tải lựa chọn…</span>}
      </label>;
      if (field.type === "textarea") return <label key={field.key} htmlFor={id}>{field.label}
        <textarea id={id} required={field.required} rows={4} value={values[field.key] ?? ""} onChange={(event) => setValue(field.key, event.target.value)} />
      </label>;
      return <label key={field.key} htmlFor={id}>{field.label}
        <input id={id} type={field.type ?? "text"} required={field.required} value={values[field.key] ?? ""} onChange={(event) => setValue(field.key, event.target.value)} />
      </label>;
    })}
    {error && <p role="alert" className="form-error">{error}</p>}
    <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? "Đang lưu…" : saveLabel}</Button>
  </form>;
}

function groupSeatSegments(seats) {
  const segments = [];
  for (const seat of [...seats].sort((a, b) => a.row.localeCompare(b.row) || a.number - b.number)) {
    const previous = segments.at(-1);
    if (previous && previous.row === seat.row && previous.type === seat.type
      && previous.isActive === Boolean(seat.isActive) && previous.startSeat + previous.count === seat.number) {
      previous.count += 1;
    } else {
      segments.push({ row: seat.row, startSeat: seat.number, count: 1, type: seat.type, isActive: Boolean(seat.isActive) });
    }
  }
  return segments;
}

function SeatLayoutEditor({ roomId, scope, endpoint, client }) {
  const [segmentsDraft, setSegmentsDraft] = useState(null);
  const [error, setError] = useState("");
  const layout = useQuery({
    queryKey: ["workspace", ...scope, "room-seats", roomId],
    queryFn: ({ signal }) => apiGet(`${endpoint}/${roomId}/seats`, { signal, authenticated: true }),
  });
  const segments = segmentsDraft ?? (layout.data ? groupSeatSegments(layout.data.seats) : null);
  const save = useMutation({
    mutationFn: () => {
      if (!segments?.length) throw new Error("Thêm ít nhất một dãy ghế.");
      const seats = [];
      for (const segment of segments) {
        const row = segment.row.trim().toUpperCase();
        const startSeat = Number(segment.startSeat);
        const count = Number(segment.count);
        if (segment.type === "couple" && count % 2 !== 0) throw new Error("Số ghế đôi trong mỗi dãy phải là số chẵn.");
        const pairIds = Array.from({ length: Math.ceil(count / 2) }, () => crypto.randomUUID());
        for (let offset = 0; offset < count; offset += 1) {
          seats.push({
            id: crypto.randomUUID(),
            row,
            number: startSeat + offset,
            type: segment.type,
            pairId: segment.type === "couple" ? pairIds[Math.floor(offset / 2)] : null,
            isActive: segment.isActive ?? true,
          });
        }
      }
      if (seats.length > 1000) throw new Error("Sơ đồ ghế không được vượt quá 1.000 ghế.");
      return apiMutation(`${endpoint}/${roomId}/seats`, { method: "PUT", body: { roomId, seats } });
    },
    onSuccess: async () => {
      setError("");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["workspace", ...scope, "room-seats", roomId] }),
        client.invalidateQueries({ queryKey: ["workspace", ...scope, endpoint] }),
      ]);
    },
    onError: (e) => setError(e.message),
  });
  if (layout.isPending) return <p role="status">Đang tải sơ đồ ghế…</p>;
  if (layout.isError) return <p role="alert" className="form-alert">{layout.error.message}</p>;
  if (!segments) return <p role="status">Đang chuẩn bị sơ đồ ghế…</p>;

  return <form className="workspace-editor" onSubmit={(event) => { event.preventDefault(); setError(""); save.mutate(); }}>
    <p className="form-hint">Mỗi dãy là một đoạn ghế cùng loại. Ghế đôi được ghép theo cặp liền kề.</p>
    {!segments.length && <p>Phòng chưa có ghế. Thêm dãy đầu tiên để tạo sơ đồ.</p>}
    {segments.map((segment, index) => <fieldset className="seat-segment" key={index}>
      <legend>Dãy ghế {index + 1}</legend>
      <label htmlFor={`seat-row-${roomId}-${index}`}>Hàng dãy {index + 1}
        <input id={`seat-row-${roomId}-${index}`} required maxLength={5} value={segment.row} onChange={(event) => setSegmentsDraft((current) => (current ?? segments).map((item, itemIndex) => itemIndex === index ? { ...item, row: event.target.value } : item))} />
      </label>
      <label htmlFor={`seat-start-${roomId}-${index}`}>Số ghế đầu tiên dãy {index + 1}
        <input id={`seat-start-${roomId}-${index}`} type="number" min="1" max="1000" required value={segment.startSeat} onChange={(event) => setSegmentsDraft((current) => (current ?? segments).map((item, itemIndex) => itemIndex === index ? { ...item, startSeat: event.target.value } : item))} />
      </label>
      <label htmlFor={`seat-count-${roomId}-${index}`}>Số ghế dãy {index + 1}
        <input id={`seat-count-${roomId}-${index}`} type="number" min="1" max="1000" required value={segment.count} onChange={(event) => setSegmentsDraft((current) => (current ?? segments).map((item, itemIndex) => itemIndex === index ? { ...item, count: event.target.value } : item))} />
      </label>
      <label htmlFor={`seat-type-${roomId}-${index}`}>Loại ghế dãy {index + 1}
        <select id={`seat-type-${roomId}-${index}`} value={segment.type} onChange={(event) => setSegmentsDraft((current) => (current ?? segments).map((item, itemIndex) => itemIndex === index ? { ...item, type: event.target.value } : item))}>
          <option value="standard">Thường</option><option value="vip">VIP</option><option value="couple">Đôi</option>
        </select>
      </label>
      <label htmlFor={`seat-active-${roomId}-${index}`}>
        <input id={`seat-active-${roomId}-${index}`} type="checkbox" checked={segment.isActive ?? true} onChange={(event) => setSegmentsDraft((current) => (current ?? segments).map((item, itemIndex) => itemIndex === index ? { ...item, isActive: event.target.checked } : item))} /> Ghế đang hoạt động
      </label>
      <Button type="button" variant="outline" onClick={() => setSegmentsDraft((current) => (current ?? segments).filter((_, itemIndex) => itemIndex !== index))}>Xóa dãy</Button>
    </fieldset>)}
    <Button type="button" variant="outline" onClick={() => setSegmentsDraft((current) => [...(current ?? segments), { row: "", startSeat: 1, count: 10, type: "standard", isActive: true }])}>Thêm dãy ghế</Button>
    {error && <p role="alert" className="form-error">{error}</p>}
    <Button type="submit" disabled={save.isPending}>{save.isPending ? "Đang lưu…" : "Lưu sơ đồ ghế"}</Button>
  </form>;
}

function JsonRecords({ pageKey, page, endpoint, canEdit = true, editSuffix = "", allowDelete = true, allowCreate = true }) {
  const client = useQueryClient();
  const { user } = useAuth();
  const scope = privateScope(user);
  const config = resources[pageKey];
  const [searchParams, setSearchParams] = useSearchParams();
  const cinemaFilterId = pageKey === "rooms" ? (searchParams.get("cinemaId") ?? "") : "";
  const cinemaOptionsQuery = useQuery({
    queryKey: ["workspace", ...scope, "choice-cinemas"],
    queryFn: ({ signal }) => apiGet("/admin/cinemas", { params: { page: 1, pageSize: 100 }, signal, authenticated: true }),
    enabled: ["rooms", "pricing", "combos", "users"].includes(pageKey),
  });
  const genreOptionsQuery = useQuery({
    queryKey: ["workspace", ...scope, "choice-genres"],
    queryFn: ({ signal }) => apiGet("/admin/genres", { params: { page: 1, pageSize: 100 }, signal, authenticated: true }),
    enabled: pageKey === "movies",
  });
  const choices = {
    cinemas: cinemaOptionsQuery.data?.data.map((item) => ({ value: item.id, label: item.name })),
    genres: genreOptionsQuery.data?.data.map((item) => ({ value: item.id, label: item.name })),
  };
  const [pageNumber, setPageNumber] = useState(1);
  const list = useQuery({
    queryKey: ["workspace", ...scope, endpoint, pageNumber, cinemaFilterId ? "filtered" : "paged"],
    queryFn: ({ signal }) => apiGet(endpoint, {
      params: { page: cinemaFilterId ? 1 : pageNumber, pageSize: cinemaFilterId ? 100 : 20 },
      signal,
      authenticated: true,
    }),
  });
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState(null);
  const visibleItems = list.data?.data
    ? (cinemaFilterId
      ? list.data.data.filter((item) => item.cinemaId?.toLowerCase() === cinemaFilterId.toLowerCase())
      : list.data.data)
    : [];
  const createInitial = pageKey === "rooms" && cinemaFilterId
    ? { ...config.sample, cinemaId: cinemaFilterId }
    : config?.sample;
  function updateCinemaFilter(nextCinemaId) {
    setPageNumber(1);
    setSelected(null);
    if (nextCinemaId) setSearchParams({ cinemaId: nextCinemaId });
    else setSearchParams({});
  }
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
  function editorInitial(item) {
    const initial = item ? editableRecord(item, pageKey) : config.sample;
    if (pageKey === "movies" && item) {
      initial.genreIds = (item.genres ?? []).flatMap((name) =>
        (choices.genres ?? []).filter((genre) => genre.label === name).map((genre) => genre.value));
    }
    return initial;
  }
  return <section className="workspace-section">
    {pageKey && config && <div className="page-heading"><p className="eyebrow">CINEMA / QUẢN TRỊ</p><h1>{page.title}</h1><p>{page.feature}</p></div>}
    {!config && <div className="page-heading"><p className="eyebrow">CINEMA / VẬN HÀNH</p><h1>{page.title}</h1><p>{page.feature}</p></div>}
    {notice && <p role="status" className="workspace-notice">{notice}</p>}
    {canEdit && config && allowCreate && <details className="workspace-create"><summary>Thêm {config.title.toLocaleLowerCase("vi-VN")}</summary><ResourceEditor key={`${endpoint}-new-${cinemaFilterId || "all"}`} pageKey={pageKey} initial={createInitial} choices={choices} saveLabel="Tạo mới" onSave={(data) => mutation.mutateAsync({ data, method: "POST" })} /></details>}
    {pageKey === "rooms" && <div className="workspace-filters room-cinema-filter">
      <label htmlFor="rooms-filter-cinema">Lọc theo cụm rạp
        <select id="rooms-filter-cinema" value={cinemaFilterId} onChange={(event) => updateCinemaFilter(event.target.value)}>
          <option value="">Tất cả cụm rạp</option>
          {(choices.cinemas ?? []).map((cinema) => <option key={cinema.value} value={cinema.value}>{cinema.label}</option>)}
        </select>
      </label>
      {cinemaFilterId && <Button type="button" variant="outline" onClick={() => updateCinemaFilter("")}>Xem tất cả rạp</Button>}
    </div>}
    {list.isPending && <p role="status">Đang tải dữ liệu…</p>}
    {list.isError && <p role="alert" className="form-alert">{list.error.message}</p>}
    {list.data && <>
      <p className="muted">{cinemaFilterId ? `${visibleItems.length} phòng thuộc cụm rạp đang chọn` : `${list.data.pagination.total} mục · trang ${list.data.pagination.page}`}</p>
      {!visibleItems.length ? <div className="empty-panel"><h2>{cinemaFilterId ? "Cụm rạp này chưa có phòng chiếu" : "Chưa có dữ liệu"}</h2><p>{cinemaFilterId ? "Mở \"Thêm phòng chiếu\" để tạo phòng cho cụm rạp này hoặc chọn cụm rạp khác." : "Tạo mục đầu tiên để tiếp tục thiết lập."}</p></div> :
        <div className="workspace-records">{visibleItems.map((item) => <article className="workspace-record" key={item.id}>
          <div className="workspace-record-head"><h2>{item.name ?? item.title ?? item.bookingCode ?? item.email ?? item.id}</h2><span className="booking-status">{labels[item.status] ?? item.role ?? ""}</span></div>
          <RecordDetails item={item} pageKey={pageKey} choices={choices} />
          {canEdit && config && <div className="workspace-actions"><Button variant="outline" onClick={() => setSelected(selected === item.id ? null : item.id)}>{selected === item.id ? "Đóng sửa" : "Sửa"}</Button>{allowDelete && <Button variant="outline" onClick={() => remove(item.id)}>Xóa</Button>}</div>}
          {selected === item.id && <ResourceEditor key={`${endpoint}-${item.id}`} pageKey={pageKey} initial={editorInitial(item)} choices={choices} onSave={(data) => mutation.mutateAsync({ id: item.id, data, method: "PATCH" })} />}
          {pageKey === "rooms" && selected === item.id && <details><summary>Thay sơ đồ ghế</summary><SeatLayoutEditor roomId={item.id} scope={scope} endpoint={endpoint} client={client} /></details>}
        </article>)}</div>}
      {!cinemaFilterId && list.data.pagination.total > list.data.pagination.pageSize && <nav className="pagination" aria-label="Phân trang dữ liệu"><Button variant="outline" disabled={pageNumber <= 1} onClick={() => setPageNumber((p) => p - 1)}>Trước</Button><span>Trang {pageNumber} / {Math.ceil(list.data.pagination.total / list.data.pagination.pageSize)}</span><Button variant="outline" disabled={pageNumber >= Math.ceil(list.data.pagination.total / list.data.pagination.pageSize)} onClick={() => setPageNumber((p) => p + 1)}>Sau</Button></nav>}
    </>}
  </section>;
}

function Showtimes({ page, role }) {
  const client = useQueryClient();
  const { user } = useAuth();
  const scope = privateScope(user);
  const [pageNumber, setPageNumber] = useState(1);
  const [draftCinemaId, setDraftCinemaId] = useState(user?.cinemaId ?? "");
  const list = useQuery({ queryKey: ["workspace", ...scope, "showtimes", pageNumber], queryFn: ({ signal }) => apiGet("/management/showtimes", { params: { page: pageNumber, pageSize: 20 }, signal, authenticated: true }) });
  const movies = useQuery({
    queryKey: ["workspace", ...scope, "showtime-movies"],
    queryFn: ({ signal }) => apiGet("/movies", { params: { page: 1, pageSize: 100 }, signal }),
    enabled: role !== "staff",
  });
  const cinemas = useQuery({
    queryKey: ["workspace", ...scope, "showtime-cinemas"],
    queryFn: ({ signal }) => apiGet("/cinemas", { params: { page: 1, pageSize: 100 }, signal }),
    enabled: role !== "staff",
  });
  const rooms = useQuery({
    queryKey: ["workspace", ...scope, "showtime-rooms"],
    queryFn: ({ signal }) => apiGet("/management/rooms", { params: { page: 1, pageSize: 100 }, signal, authenticated: true }),
    enabled: role !== "staff",
  });
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState("");
  const mutation = useMutation({ mutationFn: ({ id, data, method }) => apiMutation(id ? `/management/showtimes/${id}${method === "PATCH_STATUS" ? "/status" : ""}` : "/management/showtimes", { method: method === "PATCH_STATUS" ? "PATCH" : method, body: data }),
    onSuccess: () => { setNotice("Đã cập nhật suất chiếu."); void client.invalidateQueries({ queryKey: ["workspace", ...scope, "showtimes"] }); }, onError: (error) => setNotice(error.code === "CINEMA_INACTIVE" ? "Cụm rạp này đang ngừng hoạt động, không thể lập lịch hoặc mở bán suất chiếu." : error.message) });
  const assignedCinema = cinemas.data?.data.find((cinema) => cinema.id.toLowerCase() === user?.cinemaId?.toLowerCase());
  const choices = {
    movies: movies.data?.data.filter((movie) => movie.status !== "ended").map((movie) => ({ value: movie.id, label: movie.title })),
    cinemas: cinemas.data ? role === "manager"
      ? user?.cinemaId ? [{ value: assignedCinema?.id ?? user.cinemaId, label: assignedCinema?.name ?? "Cụm rạp được phân công" }] : []
      : cinemas.data.data.map((cinema) => ({ value: cinema.id, label: cinema.name })) : undefined,
    rooms: rooms.data?.data.filter((room) => room.isActive && (role === "manager"
      ? room.cinemaId.toLowerCase() === user?.cinemaId?.toLowerCase()
      : room.cinemaId.toLowerCase() === draftCinemaId.toLowerCase())).map((room) => ({ value: room.id, label: room.name })),
  };
  return <section className="workspace-section"><div className="page-heading"><p className="eyebrow">CINEMA / VẬN HÀNH</p><h1>{page.title}</h1><p>{page.feature}</p>{role !== "staff" && <p className="muted">Suất chiếu tự chuyển sang đang chiếu theo giờ bắt đầu và kết thúc theo lịch.</p>}</div>
    {notice && <p role="status" className="workspace-notice">{notice}</p>}
    {role !== "staff" && <details className="workspace-create"><summary>Lập suất chiếu nháp</summary>
      {movies.isError || cinemas.isError || rooms.isError ? <p role="alert" className="form-alert">Không tải được lựa chọn cho suất chiếu.</p> : <ResourceEditor
        pageKey="showtimes"
        initial={{ movieId: "", cinemaId: user?.cinemaId ?? "", roomId: "", startsAt: "", format: "2D" }}
        choices={choices}
        fixedCinemaId={role === "manager" ? user?.cinemaId : undefined}
        saveLabel="Tạo suất chiếu"
        onValueChange={(key, value) => { if (key === "cinemaId") setDraftCinemaId(value); }}
        onSave={(data) => mutation.mutateAsync({ data, method: "POST" })}
      />}
    </details>}
    {list.isPending ? <p role="status">Đang tải suất chiếu…</p> : list.isError ? <p role="alert" className="form-alert">{list.error.message}</p> : <><div className="workspace-records">{list.data.data.map((item) => { const attendeesOpen = selected === item.id; return <article className="workspace-record" key={item.id} data-showtime-id={item.id}><div className="workspace-record-head"><h2>{item.movieTitle ?? "Suất chiếu"}</h2><span className={`booking-status workspace-showtime-status status-${item.status}`}>{labels[item.status] ?? item.status}</span></div><p>{dateTime.format(new Date(item.startsAt))} · {item.roomName}{item.cinemaName ? ` · ${item.cinemaName}` : ""}</p><p className="muted">{item.format} · từ {money.format(item.fromPrice)} đ</p>
      {role !== "staff" && item.status === "draft" && <Button disabled={mutation.isPending} onClick={() => mutation.mutate({ id: item.id, method: "PATCH_STATUS", data: { status: "on_sale" } })}>Mở bán</Button>}
      {(role === "staff" || role === "manager") && <Button className={`attendees-toggle${attendeesOpen ? " is-open" : ""}`} variant="outline" type="button" aria-expanded={attendeesOpen} aria-controls={`attendees-${item.id}`} onClick={() => setSelected((current) => current === item.id ? "" : item.id)}><UsersRound size={17} aria-hidden="true" /><span>{attendeesOpen ? "Ẩn danh sách khách" : "Danh sách khán giả"}</span><ChevronDown className="attendees-chevron" size={16} aria-hidden="true" /></Button>}
      {attendeesOpen && <div className="attendees-panel" id={`attendees-${item.id}`}><Attendees showtimeId={item.id} /></div>}
    </article>; })}</div>{list.data.pagination.total > list.data.pagination.pageSize && <nav className="pagination" aria-label="Phân trang suất chiếu"><Button variant="outline" disabled={pageNumber <= 1} onClick={() => setPageNumber((p) => p - 1)}>Trước</Button><span>Trang {pageNumber} / {Math.ceil(list.data.pagination.total / list.data.pagination.pageSize)}</span><Button variant="outline" disabled={pageNumber >= Math.ceil(list.data.pagination.total / list.data.pagination.pageSize)} onClick={() => setPageNumber((p) => p + 1)}>Sau</Button></nav>}</>}
  </section>;
}

function BookingRecords({ page }) {
  const client = useQueryClient();
  const { user } = useAuth();
  const scope = privateScope(user);
  const [pageNumber, setPageNumber] = useState(1);
  const [selectedId, setSelectedId] = useState(null);
  const [actionError, setActionError] = useState("");
  const list = useQuery({
    queryKey: ["workspace", ...scope, "bookings", pageNumber],
    queryFn: ({ signal }) => apiGet("/management/bookings", {
      params: { page: pageNumber, pageSize: 20 }, signal, authenticated: true,
    }),
  });
  const detail = useQuery({
    queryKey: ["workspace", ...scope, "booking", selectedId],
    queryFn: ({ signal }) => apiGet(`/management/bookings/${selectedId}`, { signal, authenticated: true }),
    enabled: Boolean(selectedId),
  });
  const cancelBooking = useMutation({
    mutationFn: (bookingId) => apiMutation(`/management/bookings/${bookingId}/cancel`, {
      headers: { "Idempotency-Key": generateIdempotencyKey() },
    }),
    onSuccess: async () => {
      setActionError("");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["workspace", ...scope, "bookings"] }),
        client.invalidateQueries({ queryKey: ["workspace", ...scope, "booking", selectedId] }),
      ]);
    },
    onError: (error) => setActionError(error.message),
  });

  return <section className="workspace-section">
    <div className="page-heading"><p className="eyebrow">CINEMA / VẬN HÀNH</p><h1>{page.title}</h1><p>{page.feature}</p></div>
    {list.isPending && <p role="status">Đang tải đặt chỗ…</p>}
    {list.isError && <p role="alert" className="form-alert">{list.error.message}</p>}
    {actionError && <p role="alert" className="form-alert">{actionError}</p>}
    {list.data && <>
      <p className="muted">{list.data.pagination.total} booking · trang {list.data.pagination.page}</p>
      {!list.data.data.length ? <div className="empty-panel"><h2>Chưa có booking</h2><p>Booking trong phạm vi rạp sẽ hiển thị tại đây.</p></div> :
        <div className="workspace-records">{list.data.data.map((booking) => <article className="workspace-record" key={booking.id}>
          <div className="workspace-record-head"><h2>{booking.bookingCode}</h2><span className="booking-status">{labels[booking.status] ?? booking.status}</span></div>
          {booking.showtime && <p>{booking.showtime.movieTitle} · {dateTime.format(new Date(booking.showtime.startsAt))} · {booking.showtime.roomName} · {booking.showtime.cinemaName}</p>}
          <p>{booking.seatIds.length} ghế · {money.format(booking.total)} đ</p>
          <p className="muted">Đặt lúc {dateTime.format(new Date(booking.createdAt))}</p>
          <Button variant="outline" aria-expanded={selectedId === booking.id} onClick={() => setSelectedId(selectedId === booking.id ? null : booking.id)}>
            {selectedId === booking.id ? "Đóng chi tiết" : "Xem chi tiết"}
          </Button>
          {selectedId === booking.id && <div className="booking-detail" aria-live="polite">
            {detail.isPending && <p role="status">Đang tải chi tiết booking…</p>}
            {detail.isError && <p role="alert" className="form-alert">{detail.error.message}</p>}
            {detail.data && <>
              <h3>{detail.data.showtime.movieTitle}</h3>
              <p>{detail.data.showtime.roomName} · {detail.data.showtime.format} · {dateTime.format(new Date(detail.data.showtime.startsAt))}</p>
              <p>Trạng thái suất chiếu: {labels[detail.data.showtime.status] ?? detail.data.showtime.status}</p>
              <h4>Ghế và check-in</h4>
              <ul>{detail.data.seats.map((seat) => <li key={seat.id}>{seat.label} · {seat.type}{seat.checkedInAt ? ` · đã check-in ${dateTime.format(new Date(seat.checkedInAt))}` : " · chưa check-in"}</li>)}</ul>
              <h4>Combo</h4>
              {!detail.data.booking.combos.length ? <p>Không có combo.</p> : <ul>{detail.data.booking.combos.map((combo) => <li key={combo.comboId}>{combo.name} × {combo.quantity} · {money.format(combo.unitPrice)} đ</li>)}</ul>}
              <p>Tạo lúc: {dateTime.format(new Date(detail.data.booking.createdAt))}</p>
              {detail.data.booking.canCancel && <div>
                <p>Chỉ hủy được khi hold còn hạn, hoặc vé xác nhận còn ít nhất 60 phút trước giờ chiếu và chưa check-in.</p>
                <Button variant="outline" disabled={cancelBooking.isPending} onClick={() => {
                  if (window.confirm("Hủy booking này theo chính sách hiện tại?")) {
                    setActionError("");
                    cancelBooking.mutate(detail.data.booking.id);
                  }
                }}>{cancelBooking.isPending ? "Đang hủy…" : "Hủy booking"}</Button>
              </div>}
            </>}
          </div>}
        </article>)}</div>}
      {list.data.pagination.total > list.data.pagination.pageSize && <nav className="pagination" aria-label="Phân trang booking"><Button variant="outline" disabled={pageNumber <= 1} onClick={() => setPageNumber((current) => current - 1)}>Trước</Button><span>Trang {pageNumber} / {Math.ceil(list.data.pagination.total / list.data.pagination.pageSize)}</span><Button variant="outline" disabled={pageNumber >= Math.ceil(list.data.pagination.total / list.data.pagination.pageSize)} onClick={() => setPageNumber((current) => current + 1)}>Sau</Button></nav>}
    </>}
  </section>;
}

function Attendees({ showtimeId }) {
  const { user } = useAuth();
  const scope = privateScope(user);
  const [pageNumber, setPageNumber] = useState(1);
  const result = useQuery({ queryKey: ["workspace", ...scope, "attendees", showtimeId, pageNumber], queryFn: ({ signal }) => apiGet(`/staff/showtimes/${showtimeId}/attendees`, { params: { page: pageNumber, pageSize: 20 }, signal, authenticated: true }) });
  if (result.isPending) return <p role="status">Đang tải danh sách khách…</p>;
  if (result.isError) return <p role="alert" className="form-alert">{result.error.message}</p>;
  return <>{result.data.data.length ? <div className="attendee-list">{result.data.data.map((guest) => <p key={guest.ticketId}>{guest.customerName ?? "Khách"} · {guest.seat} · {guest.checkedInAt ? "Đã check-in" : "Chưa check-in"}</p>)}</div> : <p className="attendee-empty">Chưa có vé xác nhận cho suất chiếu này.</p>}{result.data.pagination.total > result.data.pagination.pageSize && <nav className="pagination" aria-label="Phân trang khán giả"><Button variant="outline" disabled={pageNumber <= 1} onClick={() => setPageNumber((p) => p - 1)}>Trước</Button><span>Trang {pageNumber} / {Math.ceil(result.data.pagination.total / result.data.pagination.pageSize)}</span><Button variant="outline" disabled={pageNumber >= Math.ceil(result.data.pagination.total / result.data.pagination.pageSize)} onClick={() => setPageNumber((p) => p + 1)}>Sau</Button></nav>}</>;
}

function Reports({ page }) {
  const { user } = useAuth();
  const scope = privateScope(user);
  const isAdmin = user?.role === "admin";
  const [nowMs] = useState(() => Date.now());
  const today = getHoChiMinhDateStr(nowMs, 0);
  const [from, setFrom] = useState(() => getHoChiMinhDateStr(nowMs, -6));
  const [to, setTo] = useState(today);
  const [cinemaId, setCinemaId] = useState("");
  const [movieId, setMovieId] = useState("");

  const activePreset =
    PERIOD_OPTIONS.find(
      (opt) => to === today && from === getHoChiMinhDateStr(nowMs, -(opt.days - 1)),
    )?.key ?? "";

  function applyPreset(presetKey) {
    const opt = PERIOD_OPTIONS.find((item) => item.key === presetKey);
    if (!opt) return;
    setFrom(getHoChiMinhDateStr(nowMs, -(opt.days - 1)));
    setTo(today);
  }

  const cinemasQuery = useQuery({
    queryKey: ["workspace", ...scope, "report-cinemas"],
    queryFn: ({ signal }) =>
      apiGet("/admin/cinemas", { params: { page: 1, pageSize: 100 }, signal, authenticated: true }),
    enabled: isAdmin,
  });

  const moviesQuery = useQuery({
    queryKey: ["public", "report-movies"],
    queryFn: ({ signal }) => apiGet("/movies", { params: { page: 1, pageSize: 100 }, signal }),
  });

  const reportParams = {
    from,
    to,
    ...(isAdmin && cinemaId ? { cinemaId } : {}),
    ...(movieId ? { movieId } : {}),
  };

  const report = useQuery({
    queryKey: ["workspace", ...scope, "reports", from, to, isAdmin ? cinemaId : "", movieId],
    queryFn: ({ signal }) =>
      apiGet("/reports/summary", { params: reportParams, signal, authenticated: true }),
  });

  const occupancyPct = Math.round((report.data?.occupancyRate ?? 0) * 1000) / 10;
  const activePresetLabel =
    PERIOD_OPTIONS.find((opt) => opt.key === activePreset)?.label.toLowerCase() ??
    "khoảng ngày đã chọn";

  return (
    <section className="workspace-section overview-page">
      <header className="overview-hero">
        <div className="overview-hero-copy">
          <p className="eyebrow">CINEMA / BÁO CÁO</p>
          <h1>{page.title}</h1>
          <p className="overview-subtitle">{page.feature}</p>
        </div>
        <PeriodSwitcher value={activePreset} onChange={applyPreset} from={from} to={to} />
      </header>

      <div className="workspace-filters">
        <label htmlFor="report-from">
          Từ ngày
          <input
            id="report-from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label htmlFor="report-to">
          Đến ngày
          <input
            id="report-to"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        {isAdmin && (
          <label htmlFor="report-cinema">
            Cụm rạp
            <select
              id="report-cinema"
              value={cinemaId}
              onChange={(e) => setCinemaId(e.target.value)}
            >
              <option value="">Tất cả cụm rạp</option>
              {(cinemasQuery.data?.data ?? []).map((cinema) => (
                <option key={cinema.id} value={cinema.id}>
                  {cinema.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label htmlFor="report-movie">
          Phim
          <select
            id="report-movie"
            value={movieId}
            onChange={(e) => setMovieId(e.target.value)}
          >
            <option value="">Tất cả phim</option>
            {(moviesQuery.data?.data ?? []).map((movie) => (
              <option key={movie.id} value={movie.id}>
                {movie.title}
              </option>
            ))}
          </select>
        </label>
        {(cinemaId || movieId || activePreset !== "7d") && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setCinemaId("");
              setMovieId("");
              applyPreset("7d");
            }}
          >
            Đặt lại
          </Button>
        )}
      </div>

      {report.isPending ? (
        <p role="status">Đang tổng hợp báo cáo…</p>
      ) : report.isError ? (
        <p role="alert" className="form-alert">
          {report.error.message}
        </p>
      ) : (
        <div className="overview-kpi-grid" aria-label="Chỉ số báo cáo doanh thu">
          <article className="overview-kpi-card is-primary">
            <div className="overview-kpi-head">
              <span>Doanh thu ({activePresetLabel})</span>
              <span className="overview-kpi-icon" aria-hidden="true">
                <Banknote size={18} />
              </span>
            </div>
            <strong>{money.format(report.data.revenue)} đ</strong>
            <p className="overview-kpi-meta">Tổng doanh thu vé & combo đã xác nhận thanh toán</p>
          </article>

          <article className="overview-kpi-card">
            <div className="overview-kpi-head">
              <span>Vé đã bán</span>
              <span className="overview-kpi-icon is-amber" aria-hidden="true">
                <Ticket size={18} />
              </span>
            </div>
            <strong>{report.data.ticketsSold} vé</strong>
            <p className="overview-kpi-meta">Số ghế thuộc các đơn đặt vé đã xác nhận</p>
          </article>

          <article className="overview-kpi-card">
            <div className="overview-kpi-head">
              <span>Tỉ lệ lấp đầy</span>
              <span className="overview-kpi-icon is-emerald" aria-hidden="true">
                <TrendingUp size={18} />
              </span>
            </div>
            <strong>{occupancyPct.toFixed(1)}%</strong>
            <div className="overview-progress" aria-hidden="true">
              <span style={{ width: `${Math.min(100, occupancyPct)}%` }} />
            </div>
            <p className="overview-kpi-meta">Tỉ lệ ghế bán ra trên tổng sức chứa suất chiếu</p>
          </article>
        </div>
      )}
    </section>
  );
}

export function Component() {
  const page = useMatches().at(-1)?.handle ?? { title: "Vận hành", feature: "" };
  const { pathname } = useLocation();
  const segments = pathname.split("/").filter(Boolean);
  const roleBase = segments[0] ?? "";
  const sectionKey = segments[1] ?? "";
  const staff = roleBase === "staff";
  const manager = roleBase === "manager";
  const admin = roleBase === "admin";

  if (admin && !sectionKey) return <AdminOverview page={page} />;
  if (manager && !sectionKey) return <ManagerOverview page={page} />;
  if (staff && !sectionKey) return <StaffOverview page={page} />;
  if (sectionKey === "showtimes") return <Showtimes page={page} role={staff ? "staff" : manager ? "manager" : "admin"} />;
  if (sectionKey === "reports") return <Reports page={page} />;
  if (sectionKey === "bookings") return <BookingRecords page={page} />;
  if (sectionKey === "cinemas") return <AdminCinemas page={page} />;
  if (sectionKey === "users") return <JsonRecords pageKey="users" page={page} endpoint="/admin/users" canEdit={true} editSuffix="/access" allowDelete={false} allowCreate={false} />;
  if (resources[sectionKey]) return <JsonRecords pageKey={sectionKey} page={page} endpoint={resources[sectionKey].endpoint} />;
  return <AdminOverview page={page} />;
}
