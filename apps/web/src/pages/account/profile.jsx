import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { ArrowRight, CheckCircle2, Mail, Settings, ShieldCheck, Ticket, UserRound } from "lucide-react";
import { Button } from "../../components/ui/button";
import { ApiError, fetchMe, updateMe } from "../../lib/api";
import { useAuth } from "../../state/auth-context";

const schema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Tên hiển thị cần có ít nhất 2 ký tự.")
    .max(100, "Tên hiển thị tối đa 100 ký tự."),
});

const roleLabels = {
  customer: "Khách hàng",
  staff: "Nhân viên rạp",
  manager: "Quản lý cụm rạp",
  admin: "Quản trị viên",
};

export function Component() {
  const queryClient = useQueryClient();
  const { user, updateCurrentUser, getSessionSnapshot, isSessionCurrent } = useAuth();
  const targetUserId = user?.id ?? "unknown";
  const profileKey = ["account", targetUserId, "me"];
  const [serverError, setServerError] = useState("");
  const [saved, setSaved] = useState(false);

  const profile = useQuery({
    queryKey: profileKey,
    queryFn: ({ signal }) => fetchMe({ signal }),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(schema),
    values: profile.data ? { fullName: profile.data.fullName } : undefined,
  });

  const update = useMutation({
    mutationFn: async ({ fullName }) => {
      const snapshot = getSessionSnapshot?.();
      const updatedUser = await updateMe(fullName);
      return { updatedUser, snapshot };
    },
    onSuccess: ({ updatedUser, snapshot }) => {
      if (isSessionCurrent && !isSessionCurrent(snapshot)) return;
      if (!updatedUser?.id || updatedUser.id !== targetUserId) return;
      queryClient.setQueryData(["account", updatedUser.id, "me"], updatedUser);
      updateCurrentUser(updatedUser);
      reset({ fullName: updatedUser.fullName });
      setSaved(true);
    },
  });

  if (profile.isPending) {
    return (
      <section className="booking-card" role="status">
        Đang tải hồ sơ…
      </section>
    );
  }

  if (profile.isError) {
    return (
      <section className="booking-card form-alert" role="alert">
        <p>Không tải được hồ sơ. Vui lòng thử lại.</p>
        <Button type="button" variant="outline" onClick={() => profile.refetch()}>
          Thử lại
        </Button>
      </section>
    );
  }

  const submit = async (values) => {
    setSaved(false);
    setServerError("");
    try {
      await update.mutateAsync(values);
    } catch (error) {
      setServerError(
        error instanceof ApiError && error.status === 422
          ? "Tên hồ sơ chưa hợp lệ (cần từ 2 đến 100 ký tự)."
          : "Chưa lưu được thay đổi. Vui lòng thử lại.",
      );
    }
  };

  return (
    <section className="account-page">
      <div className="page-heading seat-page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>Hồ sơ cá nhân</h1>
        <p>Xem thông tin tài khoản và cập nhật tên hiển thị dùng khi đặt vé tại hệ thống.</p>
      </div>

      <div className="account-profile-grid">
        <div className="booking-card">
          <div className="booking-card-header">
            <h2>Thông tin định danh</h2>
            <p>Các thông tin được xác thực từ Core API cho tài khoản của bạn.</p>
          </div>

          <div className="account-summary">
            <p>
              <strong>
                <UserRound size={13} aria-hidden="true" className="inline-field-icon" /> Tên hiển thị
              </strong>
              <span>{profile.data.fullName}</span>
            </p>
            <p>
              <strong>
                <Mail size={13} aria-hidden="true" className="inline-field-icon" /> Email
              </strong>
              <span>{profile.data.email}</span>
            </p>
            <p>
              <strong>
                <ShieldCheck size={13} aria-hidden="true" className="inline-field-icon" /> Vai trò
              </strong>
              <span>{roleLabels[profile.data.role] ?? "Khách hàng"}</span>
            </p>
            <p>
              <strong>
                <CheckCircle2 size={13} aria-hidden="true" className="inline-field-icon" /> Xác thực email
              </strong>
              <span>{profile.data.emailVerified ? "Đã xác thực" : "Chưa xác thực"}</span>
            </p>
          </div>

          <div className="account-quick-links">
            <Link to="/account/bookings" className="account-quick-card">
              <div>
                <strong>
                  <Ticket size={16} aria-hidden="true" /> Lịch sử đặt vé
                </strong>
                <span>Xem các đơn đặt vé, mã QR vào rạp và trạng thái vé của bạn.</span>
              </div>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>

            <Link to="/account/settings" className="account-quick-card">
              <div>
                <strong>
                  <Settings size={16} aria-hidden="true" /> Cài đặt hồ sơ
                </strong>
                <span>Đổi mật khẩu đăng nhập và quản lý các phiên đăng nhập đang hoạt động.</span>
              </div>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>

        <form className="booking-card auth-form account-form-card" onSubmit={handleSubmit(submit)} noValidate>
          <div className="booking-card-header">
            <h2>Cập nhật tên hiển thị</h2>
            <p>Tên hiển thị sẽ được đồng bộ ngay trên thanh điều hướng và thông tin liên hệ mặc định khi đặt vé.</p>
          </div>

          {serverError && (
            <p className="form-alert" role="alert">
              {serverError}
            </p>
          )}
          {saved && (
            <p className="form-success" role="status">
              Đã lưu hồ sơ.
            </p>
          )}

          <div className="filter-field">
            <label htmlFor="profile-name">Họ và tên</label>
            <input
              id="profile-name"
              autoComplete="name"
              aria-invalid={Boolean(errors.fullName)}
              aria-describedby={errors.fullName ? "profile-name-error" : "profile-name-hint"}
              {...register("fullName", {
                onChange: () => {
                  if (saved) setSaved(false);
                },
              })}
            />
            <p id="profile-name-hint" className="field-hint">
              Từ 2 đến 100 ký tự. Email đăng nhập được cố định theo tài khoản đã xác thực.
            </p>
            {errors.fullName && (
              <p className="form-error" id="profile-name-error" role="alert">
                {errors.fullName.message}
              </p>
            )}
          </div>

          <div className="account-form-actions">
            <Button type="submit" disabled={isSubmitting || update.isPending || !isDirty}>
              {update.isPending ? "Đang lưu…" : "Lưu hồ sơ"}
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}
