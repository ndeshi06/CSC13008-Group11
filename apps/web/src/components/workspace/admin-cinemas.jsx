import { useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, DoorOpen, Mail, MapPin, Phone, Power, RotateCcw, Search } from "lucide-react";
import { Button } from "../ui/button";
import { apiGet, apiMutation } from "../../lib/api";
import { useAuth } from "../../state/auth-context";

const PHONE_PATTERN = /^\+?[0-9]{9,15}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function privateScope(user) {
  return [user?.id ?? "unknown", user?.role ?? "guest", user?.cinemaId ?? "all"];
}

function validateCinemaForm(values) {
  const errors = {};
  const name = values.name.trim();
  const address = values.address.trim();
  const city = values.city.trim();
  const phone = values.phone.trim();
  const email = values.email.trim();

  if (!name) errors.name = "Vui lòng nhập tên cụm rạp.";
  else if (name.length > 150) errors.name = "Tên cụm rạp tối đa 150 ký tự.";

  if (!address) errors.address = "Vui lòng nhập địa chỉ cụm rạp.";
  else if (address.length > 300) errors.address = "Địa chỉ tối đa 300 ký tự.";

  if (!city) errors.city = "Vui lòng nhập thành phố.";
  else if (city.length > 100) errors.city = "Thành phố tối đa 100 ký tự.";

  if (phone && !PHONE_PATTERN.test(phone)) {
    errors.phone = "Số điện thoại phải gồm 9–15 chữ số, có thể bắt đầu bằng dấu +.";
  }

  if (email) {
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      errors.email = "Email liên hệ không hợp lệ.";
    }
  }

  return errors;
}

function buildCinemaPayload(values, existingCinema = null) {
  const payload = {
    name: values.name.trim(),
    address: values.address.trim(),
    city: values.city.trim(),
  };

  const phone = values.phone.trim();
  if (phone) {
    payload.phone = phone;
  } else if (existingCinema?.phone) {
    payload.phone = null;
  }

  const email = values.email.trim();
  if (email) {
    payload.email = email;
  } else if (existingCinema?.email) {
    payload.email = null;
  }

  return payload;
}

function mapCinemaError(error) {
  if (!error) return "Đã xảy ra lỗi không xác định.";
  if (error.code === "RESOURCE_IN_USE") {
    return "Không thể vô hiệu hóa rạp vì đang có suất chiếu đang mở bán/đang chiếu, giữ chỗ hoặc thanh toán còn hạn, hay vé xác nhận chưa kết thúc.";
  }
  if (error.code === "NOT_FOUND") {
    return "Không tìm thấy cụm rạp. Vui lòng tải lại danh sách.";
  }
  if (error.code === "VALIDATION_ERROR") {
    return error.message || "Thông tin cụm rạp chưa hợp lệ. Vui lòng kiểm tra lại các trường.";
  }
  return error.message || "Không thể hoàn tất thao tác trên cụm rạp.";
}

function emptyDraft() {
  return { name: "", address: "", city: "", phone: "", email: "" };
}

function draftFromCinema(cinema) {
  return {
    name: cinema.name ?? "",
    address: cinema.address ?? "",
    city: cinema.city ?? "",
    phone: cinema.phone ?? "",
    email: cinema.email ?? "",
  };
}

function CinemaForm({
  initialValues,
  existingCinema = null,
  saveLabel,
  pending,
  serverError,
  onSubmitPayload,
  onCancel,
}) {
  const [values, setValues] = useState(initialValues);
  const [fieldErrors, setFieldErrors] = useState({});

  function updateField(key, value) {
    setValues((current) => ({ ...current, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    const errors = validateCinemaForm(values);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    onSubmitPayload(buildCinemaPayload(values, existingCinema), () => {
      if (!existingCinema) setValues(emptyDraft());
    });
  }

  return (
    <form className="workspace-editor cinema-admin-form" onSubmit={handleSubmit} noValidate>
      <div className="cinema-form-grid">
        <label htmlFor="cinemas-name">
          Tên cụm rạp <span className="required-mark" aria-hidden="true">*</span>
          <input
            id="cinemas-name"
            type="text"
            required
            maxLength={150}
            placeholder="Ví dụ: Cinema Quận 1"
            value={values.name}
            aria-invalid={Boolean(fieldErrors.name)}
            onChange={(event) => updateField("name", event.target.value)}
          />
          {fieldErrors.name && <span className="field-error-text">{fieldErrors.name}</span>}
        </label>

        <label htmlFor="cinemas-city">
          Thành phố <span className="required-mark" aria-hidden="true">*</span>
          <input
            id="cinemas-city"
            type="text"
            required
            maxLength={100}
            placeholder="Ví dụ: TP. Hồ Chí Minh"
            value={values.city}
            aria-invalid={Boolean(fieldErrors.city)}
            onChange={(event) => updateField("city", event.target.value)}
          />
          {fieldErrors.city && <span className="field-error-text">{fieldErrors.city}</span>}
        </label>

        <label htmlFor="cinemas-address" className="cinema-form-span-2">
          Địa chỉ <span className="required-mark" aria-hidden="true">*</span>
          <input
            id="cinemas-address"
            type="text"
            required
            maxLength={300}
            placeholder="Số nhà, đường, quận/huyện…"
            value={values.address}
            aria-invalid={Boolean(fieldErrors.address)}
            onChange={(event) => updateField("address", event.target.value)}
          />
          {fieldErrors.address && <span className="field-error-text">{fieldErrors.address}</span>}
        </label>

        <label htmlFor="cinemas-phone">
          Số điện thoại liên hệ
          <input
            id="cinemas-phone"
            type="tel"
            maxLength={16}
            placeholder="Ví dụ: 02838221234 hoặc +842838221234"
            value={values.phone}
            aria-invalid={Boolean(fieldErrors.phone)}
            onChange={(event) => updateField("phone", event.target.value)}
          />
          <span className="form-hint">9–15 chữ số, có thể bắt đầu bằng dấu +. Để trống để xóa.</span>
          {fieldErrors.phone && <span className="field-error-text">{fieldErrors.phone}</span>}
        </label>

        <label htmlFor="cinemas-email">
          Email liên hệ
          <input
            id="cinemas-email"
            type="email"
            maxLength={254}
            placeholder="Ví dụ: q1@cinema.vn"
            value={values.email}
            aria-invalid={Boolean(fieldErrors.email)}
            onChange={(event) => updateField("email", event.target.value)}
          />
          <span className="form-hint">Không bắt buộc. Để trống để xóa email hiện tại.</span>
          {fieldErrors.email && <span className="field-error-text">{fieldErrors.email}</span>}
        </label>
      </div>

      {serverError && (
        <p role="alert" className="form-error">
          {serverError}
        </p>
      )}

      <div className="cinema-form-actions">
        <Button type="submit" disabled={pending}>
          {pending ? "Đang lưu…" : saveLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
            Hủy
          </Button>
        )}
      </div>
    </form>
  );
}

export function AdminCinemas({ page }) {
  const client = useQueryClient();
  const { user } = useAuth();
  const scope = privateScope(user);
  const createDetailsRef = useRef(null);

  const [pageNumber, setPageNumber] = useState(1);
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(null);
  const [feedback, setFeedback] = useState(null); // { type: "success" | "error", message: string }
  const [createError, setCreateError] = useState("");
  const [editError, setEditError] = useState("");

  const listQuery = useQuery({
    queryKey: ["workspace", ...scope, "/admin/cinemas", pageNumber],
    queryFn: ({ signal }) =>
      apiGet("/admin/cinemas", {
        params: { page: pageNumber, pageSize: 20 },
        signal,
        authenticated: true,
      }),
  });

  async function invalidateCinemaQueries() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["workspace", ...scope, "/admin/cinemas"] }),
      client.invalidateQueries({ queryKey: ["workspace", ...scope, "choice-cinemas"] }),
      client.invalidateQueries({ queryKey: ["cinemas"] }),
    ]);
  }

  const createMutation = useMutation({
    mutationFn: (payload) =>
      apiMutation("/admin/cinemas", { method: "POST", body: payload }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }) =>
      apiMutation(`/admin/cinemas/${id}`, { method: "PATCH", body: payload }),
  });

  const deactivateMutation = useMutation({
    mutationFn: (id) => apiMutation(`/admin/cinemas/${id}`, { method: "DELETE" }),
  });

  const reactivateMutation = useMutation({
    mutationFn: (id) =>
      apiMutation(`/admin/cinemas/${id}`, {
        method: "PATCH",
        body: { isActive: true },
      }),
  });

  const cinemas = useMemo(() => listQuery.data?.data ?? [], [listQuery.data]);
  const pagination = listQuery.data?.pagination ?? { page: 1, pageSize: 20, total: 0 };

  const stats = useMemo(() => {
    let active = 0;
    let inactive = 0;
    for (const cinema of cinemas) {
      if (cinema.isActive === false) inactive += 1;
      else active += 1;
    }
    return { total: pagination.total, active, inactive };
  }, [cinemas, pagination.total]);

  const filteredCinemas = useMemo(() => {
    const query = searchText.trim().toLocaleLowerCase("vi");
    return cinemas.filter((cinema) => {
      const isActive = cinema.isActive !== false;
      if (statusFilter === "active" && !isActive) return false;
      if (statusFilter === "inactive" && isActive) return false;
      if (!query) return true;
      const haystack = [cinema.name, cinema.address, cinema.city, cinema.phone, cinema.email]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("vi");
      return haystack.includes(query);
    });
  }, [cinemas, searchText, statusFilter]);

  async function handleCreate(payload, resetForm) {
    setCreateError("");
    setFeedback(null);
    try {
      const created = await createMutation.mutateAsync(payload);
      resetForm();
      if (createDetailsRef.current) {
        createDetailsRef.current.open = false;
      }
      setFeedback({
        type: "success",
        message: `Đã thêm cụm rạp "${created?.name ?? payload.name}".`,
      });
      await invalidateCinemaQueries();
    } catch (error) {
      setCreateError(mapCinemaError(error));
    }
  }

  async function handleUpdate(cinemaId, payload) {
    setEditError("");
    setFeedback(null);
    try {
      const updated = await updateMutation.mutateAsync({ id: cinemaId, payload });
      setSelectedId(null);
      setFeedback({
        type: "success",
        message: `Đã lưu thông tin cụm rạp "${updated?.name ?? payload.name}".`,
      });
      await invalidateCinemaQueries();
    } catch (error) {
      setEditError(mapCinemaError(error));
    }
  }

  async function handleDeactivate(cinema) {
    const confirmed = window.confirm(
      `Vô hiệu hóa cụm rạp "${cinema.name}"? Rạp sẽ bị ẩn khỏi danh mục công khai và không thể lập suất hay đặt vé mới; các phòng chiếu và lịch sử vé cũ vẫn được giữ nguyên.`,
    );
    if (!confirmed) return;
    setFeedback(null);
    try {
      await deactivateMutation.mutateAsync(cinema.id);
      if (selectedId === cinema.id) setSelectedId(null);
      setFeedback({
        type: "success",
        message: `Đã vô hiệu hóa cụm rạp "${cinema.name}".`,
      });
      await invalidateCinemaQueries();
    } catch (error) {
      setFeedback({
        type: "error",
        message: mapCinemaError(error),
      });
    }
  }

  async function handleReactivate(cinema) {
    setFeedback(null);
    try {
      await reactivateMutation.mutateAsync(cinema.id);
      setFeedback({
        type: "success",
        message: `Đã kích hoạt lại cụm rạp "${cinema.name}".`,
      });
      await invalidateCinemaQueries();
    } catch (error) {
      setFeedback({
        type: "error",
        message: mapCinemaError(error),
      });
    }
  }

  const totalPages = Math.max(1, Math.ceil(pagination.total / (pagination.pageSize || 20)));
  const isActionBusy =
    deactivateMutation.isPending || reactivateMutation.isPending || updateMutation.isPending;

  return (
    <section className="workspace-section">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / QUẢN TRỊ</p>
        <h1>{page.title}</h1>
        <p>{page.feature}</p>
      </div>

      {listQuery.data && (
        <div className="cinema-admin-summary" aria-label="Tổng quan hệ thống rạp">
          <div className="cinema-stat-card">
            <span>Tổng số rạp</span>
            <strong>{stats.total}</strong>
          </div>
          <div className="cinema-stat-card is-active">
            <span>Đang hoạt động (trang này)</span>
            <strong>{stats.active}</strong>
          </div>
          <div className="cinema-stat-card is-inactive">
            <span>Ngừng hoạt động (trang này)</span>
            <strong>{stats.inactive}</strong>
          </div>
        </div>
      )}

      {feedback && (
        <p
          role={feedback.type === "error" ? "alert" : "status"}
          className={feedback.type === "error" ? "form-alert" : "workspace-notice"}
        >
          {feedback.message}
        </p>
      )}

      <details ref={createDetailsRef} className="workspace-create">
        <summary>Thêm cụm rạp</summary>
        <CinemaForm
          initialValues={emptyDraft()}
          saveLabel="Tạo mới"
          pending={createMutation.isPending}
          serverError={createError}
          onSubmitPayload={handleCreate}
        />
      </details>

      <div className="cinema-admin-toolbar">
        <label className="cinema-search-field" htmlFor="admin-cinemas-search">
          <Search size={16} aria-hidden="true" />
          <input
            id="admin-cinemas-search"
            type="search"
            placeholder="Tìm theo tên rạp, địa chỉ, thành phố, SĐT hoặc email…"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
        </label>

        <div className="cinema-status-filter" role="group" aria-label="Lọc theo trạng thái rạp">
          {[
            ["all", "Tất cả"],
            ["active", "Đang hoạt động"],
            ["inactive", "Ngừng hoạt động"],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`cinema-filter-pill${statusFilter === value ? " is-selected" : ""}`}
              aria-pressed={statusFilter === value}
              onClick={() => setStatusFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {listQuery.isPending && <p role="status">Đang tải danh sách cụm rạp…</p>}
      {listQuery.isError && (
        <p role="alert" className="form-alert">
          {listQuery.error.message}
        </p>
      )}

      {listQuery.data && (
        <>
          <p className="muted">
            Hiển thị {filteredCinemas.length} / {pagination.total} cụm rạp · trang {pagination.page}
          </p>

          {filteredCinemas.length === 0 ? (
            <div className="empty-panel">
              <h2>
                {cinemas.length === 0 ? "Chưa có cụm rạp nào" : "Không tìm thấy cụm rạp phù hợp"}
              </h2>
              <p>
                {cinemas.length === 0
                  ? "Mở mục \"Thêm cụm rạp\" ở trên để tạo cụm rạp đầu tiên."
                  : "Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái."}
              </p>
            </div>
          ) : (
            <div className="workspace-records">
              {filteredCinemas.map((cinema) => {
                const isActive = cinema.isActive !== false;
                const isEditing = selectedId === cinema.id;
                const roomCountLabel =
                  typeof cinema.roomCount === "number"
                    ? `${cinema.roomCount} phòng chiếu`
                    : "Chưa có dữ liệu";

                return (
                  <article
                    className={`workspace-record${isActive ? "" : " is-inactive"}`}
                    key={cinema.id}
                  >
                    <div className="workspace-record-head">
                      <h2>{cinema.name}</h2>
                      <span
                        className={`booking-status cinema-status-badge ${
                          isActive ? "is-active" : "is-inactive"
                        }`}
                      >
                        {isActive ? "Đang hoạt động" : "Ngừng hoạt động"}
                      </span>
                    </div>

                    <dl className="workspace-record-details">
                      <div>
                        <dt>
                          <MapPin size={14} aria-hidden="true" /> Địa chỉ
                        </dt>
                        <dd>{cinema.address}</dd>
                      </div>
                      <div>
                        <dt>Thành phố</dt>
                        <dd>{cinema.city}</dd>
                      </div>
                      <div>
                        <dt>
                          <Phone size={14} aria-hidden="true" /> Số điện thoại
                        </dt>
                        <dd>{cinema.phone || "Chưa cập nhật"}</dd>
                      </div>
                      <div>
                        <dt>
                          <Mail size={14} aria-hidden="true" /> Email liên hệ
                        </dt>
                        <dd>{cinema.email || "Chưa cập nhật"}</dd>
                      </div>
                      <div>
                        <dt>
                          <Building2 size={14} aria-hidden="true" /> Phòng chiếu
                        </dt>
                        <dd>{roomCountLabel}</dd>
                      </div>
                    </dl>

                    <div className="workspace-actions">
                      <Button asChild variant="outline">
                        <Link to={`/admin/rooms?cinemaId=${encodeURIComponent(cinema.id)}`}>
                          <DoorOpen size={15} aria-hidden="true" />
                          <span>Xem phòng chiếu</span>
                        </Link>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        disabled={isActionBusy}
                        onClick={() => {
                          setEditError("");
                          setSelectedId(isEditing ? null : cinema.id);
                        }}
                      >
                        {isEditing ? "Đóng sửa" : "Sửa"}
                      </Button>

                      {isActive ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="cinema-deactivate-btn"
                          disabled={isActionBusy}
                          onClick={() => handleDeactivate(cinema)}
                        >
                          <Power size={15} aria-hidden="true" />
                          <span>Vô hiệu hóa</span>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          className="cinema-reactivate-btn"
                          disabled={isActionBusy}
                          onClick={() => handleReactivate(cinema)}
                        >
                          <RotateCcw size={15} aria-hidden="true" />
                          <span>Kích hoạt lại</span>
                        </Button>
                      )}
                    </div>

                    {isEditing && (
                      <CinemaForm
                        key={`${cinema.id}-${cinema.name}-${cinema.phone ?? ""}-${cinema.email ?? ""}-${String(isActive)}`}
                        initialValues={draftFromCinema(cinema)}
                        existingCinema={cinema}
                        saveLabel="Lưu"
                        pending={updateMutation.isPending}
                        serverError={editError}
                        onSubmitPayload={(payload) => handleUpdate(cinema.id, payload)}
                        onCancel={() => {
                          setEditError("");
                          setSelectedId(null);
                        }}
                      />
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {pagination.total > pagination.pageSize && (
            <nav className="pagination" aria-label="Phân trang cụm rạp">
              <Button
                variant="outline"
                disabled={pageNumber <= 1}
                onClick={() => setPageNumber((p) => p - 1)}
              >
                Trước
              </Button>
              <span>
                Trang {pageNumber} / {totalPages}
              </span>
              <Button
                variant="outline"
                disabled={pageNumber >= totalPages}
                onClick={() => setPageNumber((p) => p + 1)}
              >
                Sau
              </Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
