import { useState } from "react";
import { Link, useLocation } from "react-router";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Button } from "../../components/ui/button";
import { ApiError, requestPasswordReset } from "../../lib/api";

const schema = z.object({ email: z.string().trim().email("Nhập địa chỉ email hợp lệ.").max(254) });

export function Component() {
  const location = useLocation();
  const [message, setMessage] = useState("");
  const [serverError, setServerError] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) });
  const submit = async ({ email }) => {
    setMessage("");
    setServerError("");
    try {
      const result = await requestPasswordReset(email);
      setMessage(result.message);
    } catch (error) {
      setServerError(error instanceof ApiError && error.status === 429
        ? "Bạn đã yêu cầu quá nhiều lần. Hãy thử lại sau."
        : "Chưa gửi được yêu cầu. Vui lòng thử lại sau.");
    }
  };
  return (
    <section className="container auth-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>Quên mật khẩu</h1>
        <p>Nhập email đã đăng ký để nhận hướng dẫn đặt lại mật khẩu.</p>
      </div>
      <form className="auth-form" onSubmit={handleSubmit(submit)} noValidate>
        {message && <p className="form-success" role="status">{message}</p>}
        {serverError && <p className="form-alert" role="alert">{serverError}</p>}
        <div className="filter-field">
          <label htmlFor="forgot-email">Email</label>
          <input id="forgot-email" type="email" autoComplete="email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "forgot-email-error" : undefined} {...register("email")} />
          {errors.email && <p className="form-error" id="forgot-email-error">{errors.email.message}</p>}
        </div>
        <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Đang gửi…" : "Gửi hướng dẫn"}</Button>
        <p className="auth-links"><Link to="/auth/login" state={{ from: location.state?.from }}>Quay lại đăng nhập</Link></p>
      </form>
    </section>
  );
}
