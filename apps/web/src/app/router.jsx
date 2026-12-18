import { createBrowserRouter } from "react-router";
import {
  PublicLayout,
  WorkspaceLayout,
  RouteError,
  RouteLoading,
} from "../layouts/layouts";
import { customerPages, adminPages, managerPages, staffPages } from "./routes";
import { AccountGuard } from "../components/account-guard";
const lazyPlaceholder = () => import("../pages/placeholder");
const customerRouteModules = {
  movies: () => import("../pages/movies"),
  "movies/:movieId": () => import("../pages/movie-detail"),
  "booking/:showtimeId/seats": () => import("../pages/booking-seats"),
  "booking/:showtimeId/combos": () => import("../pages/booking-flow").then(({ CombosPage }) => ({ Component: CombosPage })),
  "booking/:showtimeId/checkout": () => import("../pages/booking-flow").then(({ CheckoutPage }) => ({ Component: CheckoutPage })),
  "booking/:showtimeId/payment": () => import("../pages/booking-flow").then(({ PaymentPage }) => ({ Component: PaymentPage })),
  "bookings/:bookingId/success": () => import("../pages/booking-flow").then(({ BookingSuccessPage }) => ({ Component: BookingSuccessPage })),
  "auth/login": () => import("../pages/auth/login"),
  "auth/register": () => import("../pages/auth/register"),
  "auth/verify-email": () => import("../pages/auth/verify-email"),
  "auth/forgot-password": () => import("../pages/auth/forgot-password"),
  "auth/reset-password": () => import("../pages/auth/reset-password"),
};
const workspaceModules = Object.fromEntries([
  "", "cinemas", "rooms", "movies", "genres", "showtimes", "pricing", "combos", "bookings", "users", "reports",
  "showtimes/:showtimeId/attendees",
].map((path) => [path, () => import("../pages/workspace")]));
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
      ...pageRoutes(customerPages.filter(({ path }) => !path.startsWith("account/")), customerRouteModules),
      {
        path: "account",
        element: <AccountGuard />,
        children: [
          { path: "profile", handle: customerPages.find(({ path }) => path === "account/profile"), lazy: () => import("../pages/account/profile") },
          { path: "bookings", handle: customerPages.find(({ path }) => path === "account/bookings"), lazy: () => import("../pages/account/bookings") },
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
