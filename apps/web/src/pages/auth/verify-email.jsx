import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Button } from "../../components/ui/button";
import { ApiError, verifyEmail } from "../../lib/api";

export function Component() {
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState("ready");
  const token = searchParams.get("token") ?? "";
  const confirm = async () => {
    setStatus("loading");
    try {
      await verifyEmail(token);
      setStatus("success");
    } catch (error) {
      setStatus(error instanceof ApiError && error.status === 429 ? "limited" : "invalid");
    }
  };
  return (
    <section className="container auth-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>Xác thực email</h1>
        <p>Liên kết xác thực chỉ sử dụng được một lần và có thời hạn.</p>
      </div>
      <div className="auth-form" aria-live="polite">
        {status === "ready" && token && <Button onClick={confirm}>Xác thực email</Button>}
        {status === "ready" && !token && <p className="form-alert">Liên kết thiếu mã xác thực.</p>}
        {status === "loading" && <p role="status">Đang xác thực…</p>}
        {status === "success" && <div className="form-success"><p>Email đã được xác thực.</p><Link to="/auth/login">Đăng nhập</Link></div>}
        {status === "invalid" && <p className="form-alert" role="alert">Liên kết không hợp lệ hoặc đã hết hạn.</p>}
        {status === "limited" && <p className="form-alert" role="alert">Bạn đã thử quá nhiều lần. Hãy thử lại sau.</p>}
      </div>
    </section>
  );
}
