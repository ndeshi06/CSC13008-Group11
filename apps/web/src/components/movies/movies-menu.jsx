import { useEffect, useId, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { CalendarClock, ChevronDown, Clapperboard, Film, Sparkles } from "lucide-react";

const STATUS_LINKS = [
  { to: "/movies", label: "Tất cả phim", status: "", icon: Film },
  { to: "/movies?status=now_showing", label: "Phim đang chiếu", status: "now_showing", icon: Clapperboard },
  { to: "/movies?status=coming_soon", label: "Phim sắp chiếu", status: "coming_soon", icon: CalendarClock },
];

function supportsHover() {
  return typeof window !== "undefined" && window.matchMedia?.("(hover: hover)")?.matches;
}

export function MoviesMenu() {
  const location = useLocation();
  const baseId = useId();
  const triggerId = `${baseId}-movies-trigger`;
  const menuId = `${baseId}-movies-menu`;

  const routeKey = `${location.pathname}${location.search}`;
  const [openRouteKey, setOpenRouteKey] = useState(null);
  const open = openRouteKey === routeKey;

  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const pendingFocusRef = useRef(null);
  const hoverCloseTimerRef = useRef(null);
  const openedByHoverRef = useRef(false);

  const isMoviesPath =
    location.pathname === "/movies" || location.pathname.startsWith("/movies/");
  const currentParams = new URLSearchParams(location.search);
  const currentStatus = isMoviesPath ? (currentParams.get("status") ?? "") : "";
  const currentGenre = isMoviesPath ? (currentParams.get("genre") ?? "") : "";
  const isMoviesRoute =
    (location.pathname === "/movies" && !currentGenre) ||
    location.pathname.startsWith("/movies/");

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
        const target = pendingFocusRef.current === "last" ? items.at(-1) : items[0];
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

  function getMenuItems() {
    if (!menuRef.current) return [];
    return Array.from(menuRef.current.querySelectorAll('[role="menuitem"]:not(:disabled)'));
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
      // Pin the hover-previewed menu open on first pointer click instead of closing it immediately.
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

  return (
    <div
      className="nav-dropdown"
      ref={containerRef}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <NavLink
        to="/movies"
        className={`nav-dropdown-link${isMoviesRoute ? " active" : ""}`}
        onClick={() => setOpen(false)}
      >
        Phim
      </NavLink>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={`nav-dropdown-caret-btn${isMoviesRoute ? " active" : ""}`}
        aria-label="Mở danh mục phim"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
      >
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={`account-menu-chevron${open ? " is-open" : ""}`}
        />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          className="nav-dropdown-panel nav-dropdown-panel-compact"
          role="menu"
          aria-label="Menu Phim"
          onKeyDown={handleMenuKeyDown}
        >
          <div className="nav-dropdown-section" role="presentation">
            <p className="nav-dropdown-label">
              <Sparkles size={12} aria-hidden="true" /> Danh mục phim
            </p>
            <div className="nav-dropdown-list">
              {STATUS_LINKS.map(({ to, label, status, icon: Icon }) => {
                const isActive =
                  location.pathname === "/movies" &&
                  currentStatus === status &&
                  !currentGenre;
                return (
                  <Link
                    key={to}
                    to={to}
                    role="menuitem"
                    tabIndex={-1}
                    className={`account-menu-item${isActive ? " is-active" : ""}`}
                    onClick={() => setOpen(false)}
                  >
                    <Icon size={15} aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
