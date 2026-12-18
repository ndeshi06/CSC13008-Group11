import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Button } from "../../components/ui/button";
import { ApiError, setAccountPassword, verifyEmail } from "../../lib/api";

const schema = z.object({
  fullName: z.string().trim().min(2, "Tên cần có ít nhất 2 ký tự.").max(100),
  password: z.string().min(12, "Mật khẩu cần có ít nhất 12 ký tự.").max(72)
    .refine((value) => new TextEncoder().encode(value).length <= 72, "Mật khẩu tối đa 72 byte UTF-8."),
  confirmPassword: z.string(),
}).refine((values) => values.password === values.confirmPassword, {
  path: ["confirmPassword"],
  message: "Mật khẩu xác nhận chưa khớp.",
});

export function Component() {
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState("ready");
  const [setupToken, setSetupToken] = useState("");
  const [serverError, setServerError] = useState("");
  const token = searchParams.get("token") ?? "";
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) });
  const confirm = async () => {
    setStatus("loading");
    try {
      const result = await verifyEmail(token);
      setSetupToken(result.setupToken);
      setStatus("setup");
    } catch (error) {
      setStatus(error instanceof ApiError && error.status === 429 ? "limited" : "invalid");
    }
  };
  const submitPassword = async ({ fullName, password }) => {
    setServerError("");
    try {
      await setAccountPassword(setupToken, { fullName, password });
      setSetupToken("");
      setStatus("done");
    } catch (error) {
      setServerError(error instanceof ApiError && error.status === 429
        ? "Bạn đã thử quá nhiều lần. Hãy thử lại sau."
        : "Không thể thiết lập mật khẩu. Liên kết có thể đã hết hạn; hãy dùng chức năng Quên mật khẩu để nhận liên kết mới.");
    }
  };

  return (
    <section className="container auth-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>{status === "setup" ? "Thiết lập mật khẩu" : "Xác thực email"}</h1>
        <p>Liên kết xác thực chỉ sử dụng được một lần và có thời hạn.</p>
      </div>
      <div className="auth-form" aria-live="polite">
        {status === "ready" && token && <Button onClick={confirm}>Xác thực email</Button>}
        {status === "ready" && !token && (
          <div className="form-alert" role="alert">
            <p>Liên kết thiếu mã xác thực. Nếu bạn đã xác thực email nhưng chưa thiết lập mật khẩu, hãy nhận liên kết qua <Link to="/auth/forgot-password">Quên mật khẩu</Link>.</p>
          </div>
        )}
        {status === "loading" && <p role="status">Đang xác thực…</p>}
        {status === "setup" && (
          <form onSubmit={handleSubmit(submitPassword)} noValidate>
            <p>Email đã được xác thực. Hãy hoàn tất ngay trên trang này. Nếu tải lại trang trước khi lưu mật khẩu, hãy dùng <Link to="/auth/forgot-password">Quên mật khẩu</Link> để tiếp tục.</p>
            {serverError && <p className="form-alert" role="alert">{serverError}</p>}
            <div className="filter-field">
              <label htmlFor="setup-name">Họ và tên</label>
              <input id="setup-name" autoComplete="name" aria-invalid={Boolean(errors.fullName)} aria-describedby={errors.fullName ? "setup-name-error" : undefined} {...register("fullName")} />
              {errors.fullName && <p className="form-error" id="setup-name-error">{errors.fullName.message}</p>}
            </div>
            <div className="filter-field">
              <label htmlFor="setup-password">Mật khẩu</label>
              <input id="setup-password" type="password" autoComplete="new-password" aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? "setup-password-help setup-password-error" : "setup-password-help"} {...register("password")} />
              <p className="form-hint" id="setup-password-help">Ít nhất 12 ký tự, tối đa 72 byte UTF-8.</p>
              {errors.password && <p className="form-error" id="setup-password-error">{errors.password.message}</p>}
            </div>
            <div className="filter-field">
              <label htmlFor="setup-confirm-password">Nhập lại mật khẩu</label>
              <input id="setup-confirm-password" type="password" autoComplete="new-password" aria-invalid={Boolean(errors.confirmPassword)} aria-describedby={errors.confirmPassword ? "setup-confirm-error" : undefined} {...register("confirmPassword")} />
              {errors.confirmPassword && <p className="form-error" id="setup-confirm-error">{errors.confirmPassword.message}</p>}
            </div>
            <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Đang lưu…" : "Hoàn tất tạo tài khoản"}</Button>
          </form>
        )}
        {status === "done" && <div className="form-success"><p>Tài khoản đã sẵn sàng.</p><Link to="/auth/login">Đăng nhập</Link></div>}
        {status === "invalid" && (
          <div className="form-alert" role="alert">
            <p>Liên kết không hợp lệ, đã hết hạn hoặc đã được sử dụng.</p>
            <p>Nếu bạn đã xác thực email nhưng chưa thiết lập mật khẩu, hãy nhận liên kết mới qua <Link to="/auth/forgot-password">Quên mật khẩu</Link>.</p>
          </div>
        )}
        {status === "limited" && <p className="form-alert" role="alert">Bạn đã thử quá nhiều lần. Hãy thử lại sau.</p>}
      </div>
    </section>
  );
}
