import { createBrowserRouter } from "react-router";
import {
  PublicLayout,
  WorkspaceLayout,
  RouteError,
  RouteLoading,
} from "../layouts/layouts";
import { customerPages, adminPages, managerPages, staffPages } from "./routes";
import { AccountGuard } from "../components/account-guard";
const customerRouteModules = {
  movies: () => import("../pages/movies"),
  "movies/:movieId": () => import("../pages/movie-detail"),
  showtimes: () => import("../pages/showtimes"),
  "booking/:showtimeId/seats": () => import("../pages/booking-seats"),
  "booking/:showtimeId/combos": () => import("../pages/booking-combos"),
  "booking/:showtimeId/checkout": () => import("../pages/booking-checkout"),
  "booking/:showtimeId/payment": () => import("../pages/booking-payment"),
  "bookings/:bookingId/success": () => import("../pages/booking-result"),
  "booking-lookup": () => import("../pages/booking-lookup"),
  "account/bookings": () => import("../pages/account-bookings"),
  "auth/login": () => import("../pages/auth/login"),
  "auth/register": () => import("../pages/auth/register"),
  "auth/verify-email": () => import("../pages/auth/verify-email"),
  "auth/forgot-password": () => import("../pages/auth/forgot-password"),
  "auth/reset-password": () => import("../pages/auth/reset-password"),
};
const lazyPlaceholder = () => import("../pages/placeholder");
const workspaceModules = Object.fromEntries(
  [
    "", "cinemas", "rooms", "movies", "genres", "showtimes", "pricing",
    "combos", "bookings", "users", "reports", "showtimes/:showtimeId/attendees",
  ].map((path) => [path, () => import("../pages/workspace")]),
);
const pageRoutes = (pages, modules = {}) =>
  pages.map(({ path, ...page }) => ({
    ...(path ? { path } : { index: true }),
    handle: page,
    lazy: modules[path] ?? lazyPlaceholder,
  }));
export const router = createBrowserRouter([
  {
    path: "/",
    Component: PublicLayout,
    ErrorBoundary: RouteError,
    HydrateFallback: RouteLoading,
    children: [
      { index: true, lazy: () => import("../pages/home") },
      ...pageRoutes(
        customerPages.filter(({ path }) => path !== "account/profile"),
        customerRouteModules,
      ),
      {
        path: "account",
        element: <AccountGuard />,
        children: [
          {
            path: "profile",
            handle: customerPages.find(({ path }) => path === "account/profile"),
            lazy: () => import("../pages/account/profile"),
          },
        ],
      },
      { path: "*", lazy: () => import("../pages/not-found") },
    ],
  },
  ...[
    ["admin", "Quản trị", adminPages],
    ["manager", "Quản lý rạp", managerPages],
    ["staff", "Nhân viên", staffPages],
  ].map(([path, label, pages]) => ({
    path: `/${path}`,
    element: <WorkspaceLayout base={path} label={label} pages={pages} />,
    ErrorBoundary: RouteError,
    HydrateFallback: RouteLoading,
    children: [
      ...pageRoutes(pages, workspaceModules),
      { path: "*", lazy: () => import("../pages/not-found") },
    ],
  })),
]);
