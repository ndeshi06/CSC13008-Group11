import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Button } from "../../components/ui/button";
import { ApiError } from "../../lib/api";
import { useAuth } from "../../state/auth-context";

const schema = z.object({
  email: z.string().trim().email("Nhập địa chỉ email hợp lệ.").max(254),
  password: z.string().min(1, "Nhập mật khẩu."),
});

function destinationForRole(role) {
  if (role === "admin") return "/admin";
  if (role === "manager") return "/manager";
  if (role === "staff") return "/staff";
  return "/account/profile";
}

export function Component() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState("");
  const notice = typeof location.state?.notice === "string" ? location.state.notice : "";
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
  });

  const submit = async (values) => {
    setServerError("");
    try {
      const session = await signIn(values);
      const requested = location.state?.from;
      const destination = typeof requested === "string" && requested.startsWith("/") && !requested.startsWith("//")
        ? requested
        : destinationForRole(session.user.role);
      navigate(destination, { replace: true });
    } catch (error) {
      setServerError(error instanceof ApiError && error.status === 403
        ? "Tài khoản chưa xác thực email hoặc chưa được phép đăng nhập."
        : error instanceof ApiError && error.status === 401
          ? "Email hoặc mật khẩu chưa chính xác."
          : "Không thể đăng nhập lúc này. Vui lòng thử lại.");
    }
  };

  return (
    <section className="container auth-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>Đăng nhập</h1>
        <p>Đăng nhập để xem lịch sử đặt vé và không gian vận hành của bạn.</p>
      </div>
      <form className="auth-form" onSubmit={handleSubmit(submit)} noValidate>
        {notice && !serverError && <p className="form-success" role="status">{notice}</p>}
        {serverError && <p className="form-alert" role="alert">{serverError}</p>}
        <div className="filter-field">
          <label htmlFor="login-email">Email</label>
          <input id="login-email" type="email" autoComplete="email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "login-email-error" : undefined} {...register("email")} />
          {errors.email && <p className="form-error" id="login-email-error">{errors.email.message}</p>}
        </div>
        <div className="filter-field">
          <label htmlFor="login-password">Mật khẩu</label>
          <input id="login-password" type="password" autoComplete="current-password" aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? "login-password-error" : undefined} {...register("password")} />
          {errors.password && <p className="form-error" id="login-password-error">{errors.password.message}</p>}
        </div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Đang đăng nhập…" : "Đăng nhập"}
        </Button>
        <div className="auth-links">
          <Link to="/auth/forgot-password">Quên mật khẩu?</Link>
          <Link to="/auth/register">Tạo tài khoản</Link>
        </div>
      </form>
    </section>
  );
}
