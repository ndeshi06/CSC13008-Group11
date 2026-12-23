import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "../state/auth-context";

export function AccountGuard() {
  const { user, status } = useAuth();
  const location = useLocation();
  if (status === "checking") return <div className="container" role="status">Đang kiểm tra phiên…</div>;
  if (!user) {
    return (
      <Navigate
        to="/auth/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }
  if (user.role !== "customer") return <Navigate to={`/${user.role}`} replace />;
  return <Outlet />;
}
