import { NavLink, Outlet } from "react-router";
import { CheckCircle2, Settings, Ticket, UserRound } from "lucide-react";
import { useAuth } from "../../state/auth-context";

const roleLabels = {
  customer: "Khách hàng",
  staff: "Nhân viên rạp",
  manager: "Quản lý cụm rạp",
  admin: "Quản trị viên",
};

const accountNavItems = [
  { to: "/account/profile", label: "Hồ sơ cá nhân", icon: UserRound },
  { to: "/account/bookings", label: "Lịch sử đặt vé", icon: Ticket },
  { to: "/account/settings", label: "Cài đặt hồ sơ", icon: Settings },
];

export function AccountLayout() {
  const { user } = useAuth();

  return (
    <div className="container account-shell">
      {user && (
        <header className="account-shell-banner" aria-label="Tóm tắt tài khoản">
          <div className="account-shell-identity">
            <span className="account-shell-avatar" aria-hidden="true">
              {String(user.fullName || "KH")
                .trim()
                .slice(0, 1)
                .toUpperCase()}
            </span>
            <div className="account-shell-identity-text">
              <div className="account-shell-title-row">
                <strong>{user.fullName}</strong>
                <span className="account-role-pill">
                  {roleLabels[user.role] ?? "Khách hàng"}
                </span>
                {user.emailVerified && (
                  <span className="account-verified-pill">
                    <CheckCircle2 size={13} aria-hidden="true" /> Đã xác thực
                  </span>
                )}
              </div>
              <span className="account-shell-email">{user.email}</span>
            </div>
          </div>

          <nav className="account-subnav" aria-label="Điều hướng khu vực tài khoản">
            {accountNavItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `account-subnav-link${isActive ? " is-active" : ""}`
                }
              >
                <Icon size={15} aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </header>
      )}

      <div className="account-shell-content">
        <Outlet />
      </div>
    </div>
  );
}
