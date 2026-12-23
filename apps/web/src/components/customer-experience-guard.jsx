import { Navigate, Outlet } from "react-router";
import { useAuth } from "../state/auth-context";

// Public pages remain available to guests and customers. Operational roles
// are sent to their own workspace if they enter a customer route directly.
export function CustomerExperienceGuard() {
  const { user, status } = useAuth();
  if (status === "checking") return <div className="container" role="status">Đang kiểm tra phiên…</div>;
  if (user && ["staff", "manager", "admin"].includes(user.role)) {
    return <Navigate to={`/${user.role}`} replace />;
  }
  return <Outlet />;
}
