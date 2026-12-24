import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import {
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Settings,
  Ticket,
  UserRound,
} from "lucide-react";
import { useAuth } from "../../state/auth-context";

const roleWorkspaceLink = {
  admin: { to: "/admin", label: "Không gian quản trị" },
  manager: { to: "/manager", label: "Quản lý cụm rạp" },
  staff: { to: "/staff", label: "Không gian soát vé" },
};

function getInitials(fullName) {
  const parts = String(fullName || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "KH";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts.at(-1)[0]}`.toUpperCase();
}

function supportsHover() {
  return typeof window !== "undefined" && window.matchMedia?.("(hover: hover)")?.matches;
}

export function AccountMenu() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const baseId = useId();
  const triggerId = `${baseId}-account-trigger`;
  const menuId = `${baseId}-account-menu`;

  const routeKey = `${location.pathname}${location.search}`;
  const [openRouteKey, setOpenRouteKey] = useState(null);
  const open = openRouteKey === routeKey;
  const [signingOut, setSigningOut] = useState(false);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const pendingFocusRef = useRef(null);
  const hoverCloseTimerRef = useRef(null);
  const openedByHoverRef = useRef(false);

  function clearHoverTimer() {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }

  function setOpen(next, { byHover = false } = {}) {
    clearHoverTimer();
    const shouldOpen = typeof next === "function" ? next(open) : Boolean(next);
    openedByHoverRef.current = shouldOpen ? byHover : false;
    setOpenRouteKey(shouldOpen ? routeKey : null);
  }

  useEffect(() => () => clearHoverTimer(), []);

  useEffect(() => {
    if (!open) return undefined;

    if (pendingFocusRef.current) {
      const items = getMenuItems();
      if (items.length > 0) {
        const target =
          pendingFocusRef.current === "last" ? items.at(-1) : items[0];
        target?.focus({ preventScroll: true });
      }
      pendingFocusRef.current = null;
    }

    function handlePointerDown(event) {
      if (!containerRef.current?.contains(event.target)) {
        setOpenRouteKey(null);
        openedByHoverRef.current = false;
      }
    }

    function handleFocusIn(event) {
      if (!containerRef.current?.contains(event.target)) {
        setOpenRouteKey(null);
        openedByHoverRef.current = false;
      }
    }

    function handleKeyDown(event) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setOpenRouteKey(null);
        openedByHoverRef.current = false;
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!user) return null;

  function getMenuItems() {
    if (!menuRef.current) return [];
    return Array.from(
      menuRef.current.querySelectorAll('[role="menuitem"]:not(:disabled)'),
    );
  }

  function closeAndRestoreFocus() {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function handlePointerEnter(event) {
    if (event.pointerType === "touch" || !supportsHover()) return;
    clearHoverTimer();
    if (!open) {
      setOpen(true, { byHover: true });
    }
  }

  function handlePointerLeave(event) {
    if (event.pointerType === "touch" || !supportsHover()) return;
    clearHoverTimer();
    hoverCloseTimerRef.current = setTimeout(() => {
      if (openedByHoverRef.current) {
        setOpenRouteKey(null);
        openedByHoverRef.current = false;
      }
    }, 120);
  }

  function handleTriggerClick(event) {
    if (open && openedByHoverRef.current && event.detail > 0) {
      openedByHoverRef.current = false;
      return;
    }
    if (!open && event.detail === 0) {
      pendingFocusRef.current = "first";
    }
    setOpen((current) => !current, { byHover: false });
  }

  function handleTriggerKeyDown(event) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (open) {
        setOpen(false);
      } else {
        pendingFocusRef.current = "first";
        setOpen(true);
      }
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      if (open) {
        getMenuItems()[0]?.focus({ preventScroll: true });
      } else {
        pendingFocusRef.current = "first";
        setOpen(true);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (open) {
        getMenuItems().at(-1)?.focus({ preventScroll: true });
      } else {
        pendingFocusRef.current = "last";
        setOpen(true);
      }
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  }

  function handleMenuKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndRestoreFocus();
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      return;
    }
    const items = getMenuItems();
    if (items.length === 0) return;
    event.preventDefault();
    const currentIndex = items.indexOf(document.activeElement);
    let nextIndex = 0;
    if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = items.length - 1;
    } else if (currentIndex < 0) {
      nextIndex = event.key === "ArrowUp" ? items.length - 1 : 0;
    } else {
      const delta = event.key === "ArrowUp" ? -1 : 1;
      nextIndex = (currentIndex + delta + items.length) % items.length;
    }
    items[nextIndex]?.focus({ preventScroll: true });
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      // Local session is cleared synchronously by logout() even if network cleanup fails.
    } finally {
      setOpen(false);
      setSigningOut(false);
    }
  }

  const workspace = roleWorkspaceLink[user.role] ?? null;

  return (
    <div
      className="account-menu"
      ref={containerRef}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className="account-menu-trigger"
        aria-label={user.fullName}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="account-menu-avatar" aria-hidden="true">
          {getInitials(user.fullName)}
        </span>
        <span className="account-menu-name">{user.fullName}</span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className={`account-menu-chevron${open ? " is-open" : ""}`}
        />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          className="account-menu-dropdown"
          role="menu"
          aria-label={`Menu tài khoản ${user.fullName}`}
          onKeyDown={handleMenuKeyDown}
        >
          <div className="account-menu-header" role="presentation">
            <strong className="account-menu-header-name">{user.fullName}</strong>
            <span className="account-menu-header-email">{user.email}</span>
          </div>

          <hr className="account-menu-divider" aria-hidden="true" />

          <Link
            to="/account/profile"
            role="menuitem"
            tabIndex={-1}
            className={`account-menu-item${location.pathname === "/account/profile" ? " is-active" : ""}`}
            onClick={() => setOpen(false)}
          >
            <UserRound size={16} aria-hidden="true" />
            <span>Hồ sơ cá nhân</span>
          </Link>

          <Link
            to="/account/bookings"
            role="menuitem"
            tabIndex={-1}
            className={`account-menu-item${location.pathname === "/account/bookings" ? " is-active" : ""}`}
            onClick={() => setOpen(false)}
          >
            <Ticket size={16} aria-hidden="true" />
            <span>Lịch sử đặt vé</span>
          </Link>

          <Link
            to="/account/settings"
            role="menuitem"
            tabIndex={-1}
            className={`account-menu-item${location.pathname === "/account/settings" ? " is-active" : ""}`}
            onClick={() => setOpen(false)}
          >
            <Settings size={16} aria-hidden="true" />
            <span>Cài đặt tài khoản</span>
          </Link>

          {workspace && (
            <>
              <hr className="account-menu-divider" aria-hidden="true" />
              <Link
                to={workspace.to}
                role="menuitem"
                tabIndex={-1}
                className="account-menu-item"
                onClick={() => setOpen(false)}
              >
                <LayoutDashboard size={16} aria-hidden="true" />
                <span>{workspace.label}</span>
              </Link>
            </>
          )}

          <hr className="account-menu-divider" aria-hidden="true" />

          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="account-menu-item account-menu-item-danger"
            disabled={signingOut}
            onClick={handleSignOut}
          >
            <LogOut size={16} aria-hidden="true" />
            <span>{signingOut ? "Đang đăng xuất…" : "Đăng xuất"}</span>
          </button>
        </div>
      )}
    </div>
  );
}
