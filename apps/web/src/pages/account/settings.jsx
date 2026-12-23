import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { KeyRound, LogOut, ShieldAlert } from "lucide-react";
import { Button } from "../../components/ui/button";
import { ApiError, changeMyPassword, revokeMySessions } from "../../lib/api";
import { useAuth } from "../../state/auth-context";

function utf8ByteLength(value) {
  return new TextEncoder().encode(value).length;
}

const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, "Nhập mật khẩu hiện tại."),
    newPassword: z
      .string()
      .min(1, "Nhập mật khẩu mới.")
      .refine((val) => utf8ByteLength(val) >= 12, {
        message: "Mật khẩu mới cần có ít nhất 12 ký tự (UTF-8 bytes).",
      })
      .refine((val) => utf8ByteLength(val) <= 72, {
        message: "Mật khẩu mới không vượt quá 72 UTF-8 bytes.",
      }),
    confirmPassword: z.string().min(1, "Nhập lại mật khẩu mới để xác nhận."),
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ["newPassword"],
    message: "Mật khẩu mới phải khác với mật khẩu hiện tại.",
  })
  .refine((data) => data.confirmPassword === data.newPassword, {
    path: ["confirmPassword"],
    message: "Mật khẩu xác nhận chưa khớp.",
  });

export function Component() {
  const navigate = useNavigate();
  const { user, signOut, getSessionSnapshot, isSessionCurrent, isLogoutCurrent } = useAuth();
  const [passwordError, setPasswordError] = useState("");
  const [sessionError, setSessionError] = useState("");
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false);
  const [signingOutCurrent, setSigningOutCurrent] = useState(false);
  const [revokingAll, setRevokingAll] = useState(false);
  const revokeTriggerRef = useRef(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(passwordChangeSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  async function onSubmitPassword(values) {
    setPasswordError("");
    const snapshot = getSessionSnapshot?.();
    try {
      await changeMyPassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
    } catch (error) {
      if (isSessionCurrent && !isSessionCurrent(snapshot)) return;
      if (error instanceof ApiError && error.code === "INVALID_CREDENTIALS") {
        setPasswordError("Mật khẩu hiện tại chưa chính xác.");
      } else if (error instanceof ApiError && error.status === 422) {
        setPasswordError(
          error.details?.[0]?.message ||
            "Mật khẩu mới chưa đáp ứng yêu cầu bảo mật (12–72 UTF-8 bytes và khác mật khẩu cũ).",
        );
      } else if (error instanceof ApiError && error.status === 429) {
        setPasswordError("Bạn thao tác quá nhiều lần. Vui lòng thử lại sau ít phút.");
      } else {
        setPasswordError("Không thể cập nhật mật khẩu lúc này. Vui lòng thử lại.");
      }
      return;
    }

    if (isSessionCurrent && !isSessionCurrent(snapshot)) return;
    try {
      await signOut();
    } catch {
      // Local auth state is cleared synchronously by logout() even if HTTP cookie cleanup fails.
    }
    if (!isLogoutCurrent || isLogoutCurrent(snapshot)) {
      navigate("/auth/login", {
        replace: true,
        state: {
          notice: "Đã đổi mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.",
        },
      });
    }
  }

  async function handleSignOutCurrent() {
    if (signingOutCurrent || revokingAll) return;
    setSessionError("");
    setSigningOutCurrent(true);
    const snapshot = getSessionSnapshot?.();
    if (isSessionCurrent && !isSessionCurrent(snapshot)) {
      setSigningOutCurrent(false);
      return;
    }
    try {
      await signOut();
    } catch {
      // Local session is already cleared in memory; proceed to login screen.
    } finally {
      setSigningOutCurrent(false);
    }
    if (!isLogoutCurrent || isLogoutCurrent(snapshot)) {
      navigate("/auth/login", { replace: true });
    }
  }

  async function handleRevokeAllSessions() {
    if (revokingAll || signingOutCurrent) return;
    setSessionError("");
    setRevokingAll(true);
    const snapshot = getSessionSnapshot?.();
    try {
      await revokeMySessions();
    } catch {
      if (isSessionCurrent && !isSessionCurrent(snapshot)) return;
      setSessionError("Không thể thu hồi các phiên đăng nhập. Vui lòng thử lại.");
      setRevokingAll(false);
      return;
    }

    if (isSessionCurrent && !isSessionCurrent(snapshot)) return;
    try {
      await signOut();
    } catch {
      // Local session is cleared synchronously by logout() even if HTTP cookie cleanup fails.
    }
    if (!isLogoutCurrent || isLogoutCurrent(snapshot)) {
      navigate("/auth/login", {
        replace: true,
        state: {
          notice: "Đã đăng xuất và thu hồi toàn bộ phiên refresh của tài khoản.",
        },
      });
    }
  }

  return (
    <section className="account-page">
      <div className="page-heading seat-page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>Cài đặt hồ sơ</h1>
        <p>Quản lý mật khẩu đăng nhập và kiểm soát các phiên truy cập của tài khoản.</p>
      </div>

      <div className="account-settings-grid">
        <form
          className="booking-card auth-form account-form-card"
          onSubmit={handleSubmit(onSubmitPassword)}
          noValidate
        >
          <div className="booking-card-header">
            <h2>
              <KeyRound size={18} aria-hidden="true" className="inline-field-icon" /> Đổi mật khẩu
            </h2>
            <p>
              Sau khi đổi mật khẩu thành công, toàn bộ phiên đăng nhập hiện có sẽ được thu hồi để
              bảo vệ tài khoản {user?.email ? `(${user.email})` : ""}.
            </p>
          </div>

          {passwordError && (
            <p className="form-alert" role="alert">
              {passwordError}
            </p>
          )}

          <div className="filter-field">
            <label htmlFor="settings-current-password">Mật khẩu hiện tại</label>
            <input
              id="settings-current-password"
              type="password"
              autoComplete="current-password"
              aria-invalid={Boolean(errors.currentPassword)}
              aria-describedby={
                errors.currentPassword ? "settings-current-password-error" : undefined
              }
              {...register("currentPassword")}
            />
            {errors.currentPassword && (
              <p className="form-error" id="settings-current-password-error" role="alert">
                {errors.currentPassword.message}
              </p>
            )}
          </div>

          <div className="filter-field">
            <label htmlFor="settings-new-password">Mật khẩu mới</label>
            <input
              id="settings-new-password"
              type="password"
              autoComplete="new-password"
              aria-invalid={Boolean(errors.newPassword)}
              aria-describedby={
                errors.newPassword ? "settings-new-password-error" : "settings-new-password-hint"
              }
              {...register("newPassword")}
            />
            <p id="settings-new-password-hint" className="field-hint">
              Sử dụng tối thiểu 12 ký tự (tối đa 72 UTF-8 bytes) và khác mật khẩu đang dùng.
            </p>
            {errors.newPassword && (
              <p className="form-error" id="settings-new-password-error" role="alert">
                {errors.newPassword.message}
              </p>
            )}
          </div>

          <div className="filter-field">
            <label htmlFor="settings-confirm-password">Xác nhận mật khẩu mới</label>
            <input
              id="settings-confirm-password"
              type="password"
              autoComplete="new-password"
              aria-invalid={Boolean(errors.confirmPassword)}
              aria-describedby={
                errors.confirmPassword ? "settings-confirm-password-error" : undefined
              }
              {...register("confirmPassword")}
            />
            {errors.confirmPassword && (
              <p className="form-error" id="settings-confirm-password-error" role="alert">
                {errors.confirmPassword.message}
              </p>
            )}
          </div>

          <div className="account-form-actions">
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Đang cập nhật mật khẩu…" : "Cập nhật mật khẩu"}
            </Button>
          </div>
        </form>

        <section className="booking-card account-sessions-card" aria-label="Phiên đăng nhập và bảo mật">
          <div className="booking-card-header">
            <h2>
              <ShieldAlert size={18} aria-hidden="true" className="inline-field-icon" /> Phiên đăng
              nhập
            </h2>
            <p>
              Đăng xuất khỏi trình duyệt hiện tại hoặc thu hồi toàn bộ phiên refresh đang mở trên
              các thiết bị khác.
            </p>
          </div>

          {sessionError && (
            <p className="form-alert" role="alert">
              {sessionError}
            </p>
          )}

          <div className="account-session-item">
            <div>
              <strong>Phiên trên trình duyệt này</strong>
              <p>Xóa access token trong bộ nhớ và kết thúc phiên làm việc hiện tại.</p>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={signingOutCurrent || revokingAll}
              onClick={handleSignOutCurrent}
            >
              <LogOut size={15} aria-hidden="true" />
              {signingOutCurrent ? "Đang đăng xuất…" : "Đăng xuất"}
            </Button>
          </div>

          <div className="account-session-item">
            <div>
              <strong>Tất cả phiên đăng nhập</strong>
              <p>
                Thu hồi mọi refresh token của tài khoản (các access token ngắn hạn đang mở sẽ tự
                động hết hiệu lực tối đa sau 15 phút).
              </p>
            </div>
            {!confirmRevokeAll && (
              <Button
                ref={revokeTriggerRef}
                type="button"
                variant="danger-outline"
                disabled={signingOutCurrent || revokingAll}
                onClick={() => setConfirmRevokeAll(true)}
              >
                Đăng xuất mọi thiết bị
              </Button>
            )}
          </div>

          {confirmRevokeAll && (
            <div
              className="cancel-confirm-box"
              role="alertdialog"
              aria-label="Xác nhận đăng xuất khỏi mọi thiết bị"
            >
              <p>
                Bạn có chắc muốn thu hồi toàn bộ phiên refresh của{" "}
                <strong>{user?.email ?? "tài khoản này"}</strong>? Bạn sẽ cần đăng nhập lại sau
                thao tác này.
              </p>
              <div className="cancel-confirm-actions">
                <Button
                  type="button"
                  variant="outline"
                  autoFocus
                  disabled={revokingAll}
                  onClick={() => {
                    setConfirmRevokeAll(false);
                    queueMicrotask(() => revokeTriggerRef.current?.focus());
                  }}
                >
                  Hủy
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  disabled={revokingAll}
                  onClick={handleRevokeAllSessions}
                >
                  {revokingAll ? "Đang thu hồi…" : "Xác nhận thu hồi"}
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
