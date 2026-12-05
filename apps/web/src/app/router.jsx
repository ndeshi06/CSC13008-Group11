import { createBrowserRouter } from "react-router";
import {
  PublicLayout,
  WorkspaceLayout,
  RouteError,
  RouteLoading,
} from "../layouts/layouts";
import { customerPages, adminPages, managerPages, staffPages } from "./routes";
const lazyPlaceholder = () => import("../pages/placeholder");
const pageRoutes = (pages) =>
  pages.map(({ path, ...page }) => ({
    ...(path ? { path } : { index: true }),
    handle: page,
    lazy: lazyPlaceholder,
  }));
export const router = createBrowserRouter([
  {
    path: "/",
    Component: PublicLayout,
    ErrorBoundary: RouteError,
    HydrateFallback: RouteLoading,
    children: [
      { index: true, lazy: () => import("../pages/home") },
      ...pageRoutes(customerPages),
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
      ...pageRoutes(pages),
      { path: "*", lazy: () => import("../pages/not-found") },
    ],
  })),
]);
