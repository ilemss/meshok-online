import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const TEST_DSN = "postgresql://meshok_user:meshok_password@localhost:5433/meshok_test_db";

test.beforeEach(() => {
  execSync(
    `py -c "import psycopg; conn=psycopg.connect('${TEST_DSN}', autocommit=True); conn.execute('TRUNCATE TABLE movies, rounds, room_members, rooms, users RESTART IDENTITY CASCADE'); conn.close()"`,
    { stdio: "inherit" },
  );
});

test("Security E2E: <script>/<img> XSS payload renders as literal text and WS URL contains no token", async ({
  browser,
}) => {
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  const page1 = await ctx1.newPage();
  const page2 = await ctx2.newPage();

  const dialogs: string[] = [];
  const wsUrls: string[] = [];

  for (const page of [page1, page2]) {
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    page.on("websocket", (ws) => {
      if (ws.url().includes("/ws/rooms/")) {
        wsUrls.push(ws.url());
      }
    });
  }

  const xssPayload =
    "<script>window.__xss=1;alert('xss')</script><img src=x onerror=\"window.__xss=2;alert('img')\">";

  try {
    await page1.goto("/");
    await page1.getByTestId("dev-login-partner1").click();
    await page1.getByTestId("create-room-btn").click();
    const inviteCode = (await page1.getByTestId("invite-code").textContent())?.trim() ?? "";

    await page2.goto(`/?startapp=${inviteCode}`);
    await page2.getByTestId("dev-login-partner2").click();
    await expect(page2.getByTestId("invite-code")).toHaveText(inviteCode);

    // Wait for WS status to become online and ensure no token is leaked in WS URL
    await expect(page1.getByTestId("ws-status")).toContainText("Онлайн");
    await expect(page2.getByTestId("ws-status")).toContainText("Онлайн");
    expect(wsUrls.length).toBeGreaterThanOrEqual(2);
    for (const url of wsUrls) {
      expect(url).not.toContain("token=");
    }

    // Both partners submit the XSS payload so the drawn title is guaranteed to contain it
    await page1.getByTestId("movie-title-input").fill(xssPayload);
    await page1.getByTestId("add-movie-btn").click();
    await expect(page1.getByTestId("my-added-confirmation")).toBeVisible();

    await page2.getByTestId("movie-title-input").fill(xssPayload);
    await page2.getByTestId("add-movie-btn").click();
    await expect(page1.getByTestId("draw-movie-btn")).toBeEnabled();

    await page1.getByTestId("draw-movie-btn").click();
    await expect(page1.getByTestId("last-draw-title")).toHaveText(xssPayload);
    await expect(page2.getByTestId("last-draw-title")).toHaveText(xssPayload);

    // Zero alert dialogs, zero injected script/img tags inside draw card, zero JS execution
    expect(dialogs).toEqual([]);
    await expect(page1.locator('[data-testid="last-draw-card"] script')).toHaveCount(0);
    await expect(page1.locator('[data-testid="last-draw-card"] img')).toHaveCount(0);
    await expect(page2.locator('[data-testid="last-draw-card"] script')).toHaveCount(0);
    await expect(page2.locator('[data-testid="last-draw-card"] img')).toHaveCount(0);

    const xssFlag1 = await page1.evaluate(() => (window as unknown as { __xss?: number }).__xss);
    const xssFlag2 = await page2.evaluate(() => (window as unknown as { __xss?: number }).__xss);
    expect(xssFlag1).toBeUndefined();
    expect(xssFlag2).toBeUndefined();
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});
