# Phân tích đề bài và phạm vi frontend shell

## Nguồn

11 ảnh chụp người dùng cung cấp từ `web-project-short.pdf`, bao phủ các phần của 6 trang. Bản ảnh lưu ngoài repo tại `/Users/khoahoang/ChatGPT/Ticket bôking system/context`. Các ảnh là tài liệu yêu cầu, không phải bằng chứng chức năng đã triển khai. Không đưa ảnh chứa thanh tab cá nhân vào Git.

## Tổng thể đồ án

Xây dựng Cinema Ticket Booking System cho chuỗi rạp tại Việt Nam: một React SPA client-rendered, ba Express service (core API, payment giả lập, notification), PostgreSQL, giao tiếp REST JSON/OpenAPI. Nhóm 4–5 sinh viên, 160 giờ cho cả nhóm.

| Vai trò | Khả năng cần có khi hoàn thiện |
| --- | --- |
| Guest | Tìm phim/lịch chiếu, chọn ghế, combo, guest checkout, tra cứu/hủy theo mã và chính sách |
| Customer | Các quyền guest, đăng ký/xác thực email, hồ sơ và lịch sử đặt vé |
| Staff | Soát vé, danh sách khán giả tại cụm rạp được phân công |
| Manager | Quyền staff, quản lý suất chiếu, đặt chỗ và báo cáo cụm rạp của mình |
| Admin | Quản lý toàn hệ thống: rạp, phòng/ghế, phim/thể loại, giá, combo, lịch chiếu, đặt chỗ, user, báo cáo |

5 luồng nghiệp vụ: thiết lập hệ thống; đăng ký/xác thực/đăng nhập; đặt vé customer; guest checkout/tra cứu; vận hành suất chiếu/check-in.

## Task được giao

Khởi tạo Vite React, định tuyến, bố cục và trang tạm. Bổ sung API contract để FE/BE làm song song.

| Tiêu chí | Cách đáp ứng / xác minh |
| --- | --- |
| Frontend khởi động được | npm workspace tại `apps/web`, `npm ci`, `npm run dev`, truy cập trang chủ |
| Các đường dẫn hiển thị | Data Router, route lồng nhau, lazy page, error boundary/404; Playwright truy cập trực tiếp và reload từng route |
| Lệnh README hoạt động | Lệnh chạy từ root, có lockfile, lint/build/contract lint/E2E và preview |
| Phối hợp backend | OpenAPI draft, payload/error/auth/pagination, bảng màn hình → endpoint, các quyết định chưa chốt |

## Ràng buộc từ đề bài

- React 19, Vite, React Router 8 Data Router; không dùng full-stack framework cho giao diện chính. SSR chỉ cho trang chia sẻ, triển khai sau.
- Tailwind 4, component theo shadcn/ui; JavaScript ES2023/JSX. TypeScript chỉ khi nhóm thống nhất, nên shell chọn JavaScript.
- Các task dữ liệu sau dùng TanStack Query 5, Context + useReducer theo Flux cho booking, react-hook-form + zod cho biểu mẫu.
- Backend Node 22 LTS+, Express 5, PostgreSQL 17, Knex 3; zod/OpenAPI dùng chung theo quy ước nhóm. Không triển khai backend trong task shell.
- UI tiếng Việt có dấu, mã/endpoint/JSON tiếng Anh; thời gian Asia/Ho_Chi_Minh, tiền VND qua Intl.
- Responsive 360/768/1280, label/alt/keyboard/focus/contrast; shell có semantic navigation và skip link, trang placeholder không chứa form giả.
- Bảo mật cuối cùng: JWT 15 phút trong bộ nhớ, refresh token hash/rotation/HttpOnly, authorization và scopeToCinema tại server, kiểm chứng input, CORS/Origin, rate limit, DTO, không lộ secret, S2S API key/HMAC/service JWT.
- Kiểm thử cuối đồ án: unit ít nhất 8 case/module, API integration, ít nhất 2 component, E2E luồng chính, security checklist; core API coverage ≥60%. Task này mới kiểm tra shell, không khẳng định đáp ứng kiểm thử toàn hệ thống.
- Hiệu năng cuối đồ án: initial bundle gzip ≤250 KB, route lazy, API list <200ms, seats <100ms, Lighthouse desktop ≥80; mục tiêu backend/Lighthouse chưa được chứng minh bởi shell.

## Ranh giới của bản khởi tạo

Trang chủ có nội dung giới thiệu; mọi trang tính năng hiển thị rõ “Trang tạm”. Chưa có truy vấn API, auth guard, payment, giữ ghế, form, database hoặc dữ liệu phim thật. Các link admin/manager/staff là điều hướng xem trước để nhóm kiểm tra layout. Backend luôn phải tự enforce quyền khi triển khai; ẩn nút frontend không đủ.

## Những việc cần nhóm chốt

1. Review prefix `/api/v1`, UUID, envelope, status/error codes trong contract.
2. TTL hold 5 phút, giới hạn 8 ghế, quy tắc ghế lẻ/ghế đôi đã chốt trong service-contracts.md; chính sách hủy trước 60 phút là **đề xuất**, không phải số liệu bắt buộc từ ảnh đề bài.
3. Cách deploy cùng site cho refresh SameSite=Strict khi SPA/API ở khác origin; local 127.0.0.1/localhost phải thống nhất khi tích hợp cookie.
4. Endpoints quản trị CRUD và DTO phòng chiếu/bảng giá/user đã đề xuất trong OpenAPI; quyền staff/manager và chính sách sửa/xóa cần người phụ trách backend review, chưa coi đây là contract đã thống nhất.
5. Mỗi người nhận một feature module; chốt contract qua PR trước khi FE/BE implement payload lệch nhau.
