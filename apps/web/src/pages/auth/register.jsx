import { useState } from "react";
import { Link } from "react-router";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Button } from "../../components/ui/button";
import { ApiError, registerAccount } from "../../lib/api";

const schema = z.object({
  fullName: z.string().trim().min(2, "Tên cần có ít nhất 2 ký tự.").max(100),
  email: z.string().trim().email("Nhập địa chỉ email hợp lệ.").max(254),
  password: z.string().min(12, "Mật khẩu cần có ít nhất 12 ký tự.").max(72)
    .refine((value) => new TextEncoder().encode(value).length <= 72, "Mật khẩu tối đa 72 byte UTF-8."),
});

export function Component() {
  const [serverError, setServerError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) });
  const submit = async (values) => {
    setServerError("");
    try {
      await registerAccount(values);
      setSubmitted(true);
    } catch (error) {
      setServerError(error instanceof ApiError && error.status === 429
        ? "Bạn đã yêu cầu quá nhiều lần. Hãy thử lại sau."
        : "Chưa gửi được email xác thực. Vui lòng thử lại sau.");
    }
  };

  return (
    <section className="container auth-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>Tạo tài khoản</h1>
        <p>Hoàn tất xác thực email trước khi đăng nhập.</p>
      </div>
      {submitted ? (
        <div className="auth-form form-success" role="status">
          <h2>Kiểm tra hộp thư</h2>
          <p>Nếu địa chỉ có thể đăng ký, email xác thực sẽ được gửi đến bạn.</p>
          <Link to="/auth/login">Quay lại đăng nhập</Link>
        </div>
      ) : (
        <form className="auth-form" onSubmit={handleSubmit(submit)} noValidate>
          {serverError && <p className="form-alert" role="alert">{serverError}</p>}
          <div className="filter-field">
            <label htmlFor="register-name">Họ và tên</label>
            <input id="register-name" autoComplete="name" aria-invalid={Boolean(errors.fullName)} aria-describedby={errors.fullName ? "register-name-error" : undefined} {...register("fullName")} />
            {errors.fullName && <p className="form-error" id="register-name-error">{errors.fullName.message}</p>}
          </div>
          <div className="filter-field">
            <label htmlFor="register-email">Email</label>
            <input id="register-email" type="email" autoComplete="email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "register-email-error" : undefined} {...register("email")} />
            {errors.email && <p className="form-error" id="register-email-error">{errors.email.message}</p>}
          </div>
          <div className="filter-field">
            <label htmlFor="register-password">Mật khẩu</label>
            <input id="register-password" type="password" autoComplete="new-password" aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? "register-password-help register-password-error" : "register-password-help"} {...register("password")} />
            <p className="form-hint" id="register-password-help">Ít nhất 12 ký tự, tối đa 72 byte UTF-8.</p>
            {errors.password && <p className="form-error" id="register-password-error">{errors.password.message}</p>}
          </div>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Đang gửi…" : "Gửi email xác thực"}
          </Button>
          <p className="auth-links">Đã có tài khoản? <Link to="/auth/login">Đăng nhập</Link></p>
        </form>
      )}
    </section>
  );
}
