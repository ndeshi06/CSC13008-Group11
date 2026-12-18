import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Button } from "../../components/ui/button";
import { ApiError, fetchMe, updateMe } from "../../lib/api";
import { useAuth } from "../../state/auth-context";

const schema = z.object({ fullName: z.string().trim().min(2, "Tên cần có ít nhất 2 ký tự.").max(100) });
const roleLabels = { customer: "Khách hàng", staff: "Nhân viên", manager: "Quản lý rạp", admin: "Quản trị viên" };

export function Component() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const profileKey = ["account", user?.id ?? "unknown", "me"];
  const [serverError, setServerError] = useState("");
  const [saved, setSaved] = useState(false);
  const profile = useQuery({ queryKey: profileKey, queryFn: ({ signal }) => fetchMe({ signal }) });
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) });
  const update = useMutation({
    mutationFn: ({ fullName }) => updateMe(fullName),
    onSuccess: (user) => {
      queryClient.setQueryData(profileKey, user);
      reset({ fullName: user.fullName });
      setSaved(true);
    },
  });

  if (profile.isPending) return <section className="container" role="status">Đang tải hồ sơ…</section>;
  if (profile.isError) return <section className="container form-alert" role="alert">Không tải được hồ sơ. Vui lòng thử lại.</section>;

  const submit = async (values) => {
    setSaved(false);
    setServerError("");
    try {
      await update.mutateAsync(values);
    } catch (error) {
      setServerError(error instanceof ApiError && error.status === 422
        ? "Tên hồ sơ chưa hợp lệ."
        : "Chưa lưu được thay đổi. Vui lòng thử lại.");
    }
  };

  return (
    <section className="container auth-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>Hồ sơ cá nhân</h1>
        <p>Thông tin tài khoản đã được xác thực bởi Core API.</p>
      </div>
      <div className="account-summary">
        <p><strong>Email</strong><span>{profile.data.email}</span></p>
        <p><strong>Vai trò</strong><span>{roleLabels[profile.data.role] ?? "Khách hàng"}</span></p>
        <p><strong>Xác thực email</strong><span>{profile.data.emailVerified ? "Đã xác thực" : "Chưa xác thực"}</span></p>
      </div>
      <form className="auth-form" onSubmit={handleSubmit(submit)} noValidate>
        <h2>Cập nhật tên hiển thị</h2>
        {serverError && <p className="form-alert" role="alert">{serverError}</p>}
        {saved && <p className="form-success" role="status">Đã lưu hồ sơ.</p>}
        <div className="filter-field">
          <label htmlFor="profile-name">Họ và tên</label>
          <input id="profile-name" defaultValue={profile.data.fullName} autoComplete="name" aria-invalid={Boolean(errors.fullName)} aria-describedby={errors.fullName ? "profile-name-error" : undefined} {...register("fullName")} />
          {errors.fullName && <p className="form-error" id="profile-name-error">{errors.fullName.message}</p>}
        </div>
        <Button type="submit" disabled={isSubmitting || update.isPending}>Lưu hồ sơ</Button>
      </form>
    </section>
  );
}
