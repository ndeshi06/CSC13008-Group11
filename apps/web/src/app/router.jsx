import { Navigate, createBrowserRouter } from "react-router";
import {
  PublicLayout,
  WorkspaceLayout,
  RouteError,
  RouteLoading,
} from "../layouts/layouts";
import { customerPages, adminPages, managerPages, staffPages } from "./routes";
import { AccountGuard } from "../components/account-guard";
import { AccountLayout } from "../components/account/account-layout";
import { CustomerExperienceGuard } from "../components/customer-experience-guard";
const customerRouteModules = {
  movies: () => import("../pages/movies"),
  "movies/:movieId": () => import("../pages/movie-detail"),
  showtimes: () => import("../pages/showtimes"),
  cinemas: () => import("../pages/cinemas"),
  "booking/:showtimeId/seats": () => import("../pages/booking-seats"),
  "booking/:showtimeId/combos": () => import("../pages/booking-combos"),
  "booking/:showtimeId/checkout": () => import("../pages/booking-checkout"),
  "booking/:showtimeId/payment": () => import("../pages/booking-payment"),
  "bookings/:bookingId/success": () => import("../pages/booking-result"),
  "booking-lookup": () => import("../pages/booking-lookup"),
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
    "combos", "bookings", "users", "reports",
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
        customerPages.filter(({ path }) => path.startsWith("auth/")),
        customerRouteModules,
      ),
      {
        element: <CustomerExperienceGuard />,
        children: pageRoutes(
          customerPages.filter(({ path }) => !path.startsWith("account/") && !path.startsWith("auth/")),
          customerRouteModules,
        ),
      },
      {
        path: "account",
        element: <AccountGuard />,
        children: [
          {
            Component: AccountLayout,
            children: [
              { index: true, element: <Navigate to="/account/profile" replace /> },
              {
                path: "profile",
                handle: customerPages.find(({ path }) => path === "account/profile"),
                lazy: () => import("../pages/account/profile"),
              },
              {
                path: "bookings",
                handle: customerPages.find(({ path }) => path === "account/bookings"),
                lazy: () => import("../pages/account/bookings"),
              },
              {
                path: "settings",
                handle: customerPages.find(({ path }) => path === "account/settings"),
                lazy: () => import("../pages/account/settings"),
              },
            ],
          },
        ],
      },
      { path: "*", lazy: () => import("../pages/not-found") },
    ],
  },
  {
    path: "/api-docs",
    ErrorBoundary: RouteError,
    HydrateFallback: RouteLoading,
    lazy: () => import("../pages/api-docs"),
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
