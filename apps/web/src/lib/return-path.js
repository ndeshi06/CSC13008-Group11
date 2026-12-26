const WORKSPACES = ["admin", "manager", "staff"];
const ALLOWED_WORKSPACES = {
  admin: ["admin", "manager", "staff"],
  manager: ["manager", "staff"],
  staff: ["staff"],
};

function isLocalPath(path) {
  return typeof path === "string" && path.startsWith("/") && !path.startsWith("//");
}

// Trang nên mở lại sau khi đăng nhập, tính từ trang người dùng đang đứng.
export function loginReturnPath({ pathname, search = "", state } = {}) {
  if (!pathname || pathname === "/") return undefined;
  if (pathname.startsWith("/auth/")) return isLocalPath(state?.from) ? state.from : undefined;
  // Trang kết quả đơn của khách cần mã truy cập riêng, tài khoản vừa đăng nhập không mở lại được.
  if (pathname.startsWith("/bookings/")) return undefined;
  // Đăng nhập xóa lượt giữ ghế của khách, nên quay về bước chọn ghế thay vì bước đã mất dữ liệu.
  const step = pathname.match(/^\/booking\/([^/]+)\/(?:combos|checkout|payment)\/?$/);
  if (step) return `/booking/${step[1]}/seats`;
  return `${pathname}${search}`;
}

export function destinationAfterLogin(role, from) {
  const allowed = ALLOWED_WORKSPACES[role];
  const home = allowed ? `/${role}` : "/";
  if (!isLocalPath(from)) return home;
  const area = from.split(/[/?#]/)[1];
  const isWorkspace = WORKSPACES.includes(area);
  if (allowed) return allowed.includes(area) ? from : home;
  return isWorkspace ? home : from;
}

export function loginLimitMessage(retryAfterSeconds) {
  const wait = retryAfterSeconds > 0
    ? `đợi khoảng ${Math.ceil(retryAfterSeconds / 60)} phút`
    : "đợi ít phút";
  return `Bạn đã thử đăng nhập quá nhiều lần. Vui lòng ${wait} rồi thử lại.`;
}
