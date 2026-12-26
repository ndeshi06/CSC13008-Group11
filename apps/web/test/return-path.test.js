import assert from "node:assert/strict";
import test from "node:test";
import { searchKey } from "../src/lib/movie-format.js";
import { destinationAfterLogin, loginLimitMessage, loginReturnPath } from "../src/lib/return-path.js";

test("loginReturnPath giữ trang đang xem và bỏ qua trang không mở lại được", () => {
  assert.equal(loginReturnPath({ pathname: "/movies", search: "?q=tau" }), "/movies?q=tau");
  assert.equal(loginReturnPath({ pathname: "/" }), undefined);
  assert.equal(loginReturnPath({ pathname: "/bookings/b1/success" }), undefined);
  assert.equal(loginReturnPath({ pathname: "/booking/s1/checkout" }), "/booking/s1/seats");
  assert.equal(loginReturnPath({ pathname: "/auth/register", state: { from: "/cinemas" } }), "/cinemas");
});

test("destinationAfterLogin chỉ mở trang phù hợp với vai trò", () => {
  assert.equal(destinationAfterLogin("customer", "/movies?q=tau"), "/movies?q=tau");
  assert.equal(destinationAfterLogin("customer", "/admin/users"), "/");
  assert.equal(destinationAfterLogin("customer", "//evil.example"), "/");
  assert.equal(destinationAfterLogin("admin", "/movies"), "/admin");
  assert.equal(destinationAfterLogin("admin", "/admin/genres"), "/admin/genres");
  assert.equal(destinationAfterLogin("admin", "/manager/bookings"), "/admin");
  assert.equal(destinationAfterLogin("admin", "/staff"), "/admin");
  assert.equal(destinationAfterLogin("manager", "/staff"), "/manager");
  assert.equal(destinationAfterLogin("manager", "/manager/showtimes"), "/manager/showtimes");
  assert.equal(destinationAfterLogin("staff", "/admin?tab=1"), "/staff");
  assert.equal(destinationAfterLogin("manager", undefined), "/manager");
});

test("loginLimitMessage báo số phút cần đợi", () => {
  assert.match(loginLimitMessage(601), /khoảng 11 phút/);
  assert.match(loginLimitMessage(undefined), /đợi ít phút/);
});

test("searchKey bỏ dấu tiếng Việt", () => {
  assert.equal(searchKey("Chuyến Tàu ĐÊM"), "chuyen tau dem");
  assert.equal(searchKey(null), "");
});
