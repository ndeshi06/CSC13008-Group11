# @cinema/web

React 19 SPA, Vite, React Router 8 Data Router, Tailwind 4. Xem README ở gốc repo để cài dependencies và chạy lệnh.

- `src/app/routes.js`: danh mục màn hình; `router.jsx`: route objects/lazy modules.
- `src/layouts`: PublicLayout, WorkspaceLayout, RouteError.
- `src/pages`: trang chủ và các module tạm; thay bằng feature module theo task.
- `src/components/ui`: component theo mẫu shadcn/ui, source-owned.

Dữ liệu và auth chưa tích hợp. Trang tài khoản/quản trị hiện là preview công khai.
Endpoint dự kiến: `../../docs/api/openapi.json`. Smoke test route: `../../e2e/routes.spec.js`.
