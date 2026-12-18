import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Button } from "../../components/ui/button";
import { ApiError, resetPassword } from "../../lib/api";

const schema = z.object({
  password: z.string().min(12, "Mật khẩu cần có ít nhất 12 ký tự.").max(72)
    .refine((value) => new TextEncoder().encode(value).length <= 72, "Mật khẩu tối đa 72 byte UTF-8."),
  confirmPassword: z.string(),
}).refine((values) => values.password === values.confirmPassword, {
  path: ["confirmPassword"],
  message: "Mật khẩu nhập lại chưa khớp.",
});

export function Component() {
  const [params] = useSearchParams();
  const [serverError, setServerError] = useState("");
  const navigate = useNavigate();
  const token = params.get("token") ?? "";
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) });
  const submit = async ({ password }) => {
    setServerError("");
    if (!token) {
      setServerError("Liên kết thiếu mã đặt lại mật khẩu.");
      return;
    }
    try {
      await resetPassword(token, password);
      navigate("/auth/login", { replace: true, state: { message: "Mật khẩu đã được cập nhật." } });
    } catch (error) {
      setServerError(error instanceof ApiError && error.status === 429
        ? "Bạn đã thử quá nhiều lần. Hãy thử lại sau."
        : "Liên kết không hợp lệ hoặc đã hết hạn.");
    }
  };
  return (
    <section className="container auth-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>Đặt lại mật khẩu</h1>
        <p>Tạo mật khẩu mới để tiếp tục sử dụng tài khoản.</p>
      </div>
      <form className="auth-form" onSubmit={handleSubmit(submit)} noValidate>
        {serverError && <p className="form-alert" role="alert">{serverError}</p>}
        <div className="filter-field">
          <label htmlFor="reset-password">Mật khẩu mới</label>
          <input id="reset-password" type="password" autoComplete="new-password" aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? "reset-password-error" : undefined} {...register("password")} />
          {errors.password && <p className="form-error" id="reset-password-error">{errors.password.message}</p>}
        </div>
        <div className="filter-field">
          <label htmlFor="reset-password-confirm">Nhập lại mật khẩu</label>
          <input id="reset-password-confirm" type="password" autoComplete="new-password" aria-invalid={Boolean(errors.confirmPassword)} aria-describedby={errors.confirmPassword ? "reset-confirm-error" : undefined} {...register("confirmPassword")} />
          {errors.confirmPassword && <p className="form-error" id="reset-confirm-error">{errors.confirmPassword.message}</p>}
        </div>
        <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Đang cập nhật…" : "Cập nhật mật khẩu"}</Button>
        <p className="auth-links"><Link to="/auth/login">Quay lại đăng nhập</Link></p>
      </form>
    </section>
  );
}
