import { useState } from "react";
import { Link, useLocation } from "react-router";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Button } from "../../components/ui/button";
import { ApiError, registerAccount } from "../../lib/api";

const schema = z.object({
  email: z.string().trim().email("Nhập địa chỉ email hợp lệ.").max(254),
});

export function Component() {
  const location = useLocation();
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
        <p>Xác thực email trước, sau đó bạn sẽ tự thiết lập mật khẩu.</p>
      </div>
      {submitted ? (
        <div className="auth-form form-success" role="status">
          <h2>Kiểm tra hộp thư</h2>
          <p>Nếu địa chỉ có thể đăng ký, email xác thực sẽ được gửi đến bạn.</p>
          <Link to="/auth/login" state={{ from: location.state?.from }}>Quay lại đăng nhập</Link>
        </div>
      ) : (
        <form className="auth-form" onSubmit={handleSubmit(submit)} noValidate>
          {serverError && <p className="form-alert" role="alert">{serverError}</p>}
          <div className="filter-field">
            <label htmlFor="register-email">Email</label>
            <input id="register-email" type="email" autoComplete="email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "register-email-error" : undefined} {...register("email")} />
            {errors.email && <p className="form-error" id="register-email-error">{errors.email.message}</p>}
          </div>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Đang gửi…" : "Gửi email xác thực"}
          </Button>
          <p className="auth-links">Đã có tài khoản? <Link to="/auth/login" state={{ from: location.state?.from }}>Đăng nhập</Link></p>
        </form>
      )}
    </section>
  );
}
