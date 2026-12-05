import { test, expect } from "@playwright/test";
import {
  customerPages,
  adminPages,
  managerPages,
  staffPages,
} from "../apps/web/src/app/routes.js";
const routes = [
  ...customerPages.map((p) => ["/" + p.path, p.title]),
  ...[
    ["admin", adminPages],
    ["manager", managerPages],
    ["staff", staffPages],
  ].flatMap(([base, pages]) =>
    pages.map((p) => [`/${base}${p.path ? "/" + p.path : ""}`, p.title]),
  ),
];
for (const [path, title] of routes) {
  test(`direct route and reload: ${path}`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.goto(
      path
        .replace(":movieId", "demo-movie")
        .replace(":showtimeId", "demo-showtime")
        .replace(":bookingId", "demo-booking"),
    );
    await expect(
      page.getByRole("heading", { level: 1, name: title, exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: title, exact: true }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });
}
test("home navigation and unknown route", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Hẹn nhau",
  );
  await page
    .getByRole("navigation", { name: "Điều hướng chính" })
    .getByRole("link", { name: "Phim", exact: true })
    .click();
  await expect(page).toHaveURL(/\/movies$/);
  await page.goto("/does-not-exist");
  await expect(
    page.getByRole("heading", { name: "Không tìm thấy trang" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Về trang chủ" }).click();
  await expect(page).toHaveURL("/");
});
for (const width of [360, 768, 1280]) {
  test(`layout and navigation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page
      .getByRole("navigation", { name: "Điều hướng chính" })
      .getByRole("link", { name: "Lịch chiếu", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Lịch chiếu" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}
