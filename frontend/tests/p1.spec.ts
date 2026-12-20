import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const TEST_DSN = "postgresql://meshok_user:meshok_password@localhost:5433/meshok_test_db";

test.beforeAll(() => {
  execSync(
    `py -c "import psycopg; conn=psycopg.connect('${TEST_DSN}', autocommit=True); conn.execute('TRUNCATE TABLE movies, rounds, room_members, rooms, users RESTART IDENTITY CASCADE'); conn.close()"`,
    { stdio: "inherit" },
  );
});

test("P1 end-to-end: onboarding, 2 partners + 3rd blocked, hidden bag, WS draw, reload persistence", async ({
  browser,
}) => {
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  const ctx3 = await browser.newContext();

  const page1 = await ctx1.newPage();
  const page2 = await ctx2.newPage();
  const page3 = await ctx3.newPage();

  try {
    // 1. Partner 1 logs in and sees first-visit onboarding choice -> creates room
    await page1.goto("/");
    await page1.getByTestId("dev-login-partner1").click();
    await expect(page1.getByTestId("create-room-btn")).toBeVisible();
    await expect(page1.getByTestId("join-code-input")).toBeVisible();
    await page1.getByTestId("create-room-btn").click();

    await expect(page1.getByTestId("invite-code")).toBeVisible();
    const inviteCode = (await page1.getByTestId("invite-code").textContent())?.trim() ?? "";
    expect(inviteCode.length).toBeGreaterThanOrEqual(6);
    await expect(page1.getByTestId("bag-count")).toHaveText("0");
    await expect(page1.getByTestId("draw-movie-btn")).toBeDisabled();

    // 2. Partner 2 joins via invite link
    await page2.goto(`/?startapp=${inviteCode}`);
    await page2.getByTestId("dev-login-partner2").click();
    await expect(page2.getByTestId("invite-code")).toHaveText(inviteCode);
    await expect(page1.getByTestId("member-status-partner")).toBeVisible();

    // 3. Guest 3 is rejected with "room full" screen and CTA to create own bag
    await page3.goto(`/?startapp=${inviteCode}`);
    await page3.getByTestId("dev-login-guest3").click();
    await expect(page3.getByTestId("room-full-screen")).toContainText("В комнате уже два участника");
    await expect(page3.getByTestId("create-own-after-full-btn")).toBeVisible();

    // 4. Empty submission error preserves state; Partner 1 adds secret movie 1
    await page1.getByTestId("add-movie-btn").click();
    await expect(page1.getByTestId("room-error")).toContainText("Введите название фильма");

    // Preserve user input on error (FR-006): whitespace-only title keeps input value
    await page1.getByTestId("movie-title-input").fill("   ");
    await page1.getByTestId("add-movie-btn").click();
    await expect(page1.getByTestId("room-error")).toContainText("Введите название фильма");
    await expect(page1.getByTestId("movie-title-input")).toHaveValue("   ");

    const secretMovie1 = "Секретный Фильм Один";
    await page1.getByTestId("movie-title-input").fill(secretMovie1);
    await page1.getByTestId("add-movie-btn").click();
    await expect(page1.getByTestId("my-added-confirmation")).toBeVisible();
    await expect(page1.getByTestId("bag-count")).toHaveText("1");
    await expect(page1.getByTestId("draw-movie-btn")).toBeDisabled();

    // Privacy check on Partner 2: sees updated bag count via WS, never sees Partner 1's title
    await expect(page2.getByTestId("bag-count")).toHaveText("1");
    await expect(page2.getByTestId("member-status-partner")).toContainText("Фильм добавлен");
    expect(await page2.content()).not.toContain(secretMovie1);

    // 5. Partner 2 adds secret movie 2 -> both clients get draw button enabled via WS
    const secretMovie2 = "Тайный Фильм Два";
    await page2.getByTestId("movie-title-input").fill(secretMovie2);
    await page2.getByTestId("add-movie-btn").click();
    await expect(page2.getByTestId("bag-count")).toHaveText("2");
    await expect(page1.getByTestId("bag-count")).toHaveText("2");
    await expect(page1.getByTestId("draw-movie-btn")).toBeEnabled();
    await expect(page2.getByTestId("draw-movie-btn")).toBeEnabled();

    // 6. Partner 1 triggers draw -> both screens show winner in real time, bag drops to 1, draw locks again
    await page1.getByTestId("draw-movie-btn").click();
    await expect(page1.getByTestId("last-draw-card")).toBeVisible();
    await expect(page2.getByTestId("last-draw-card")).toBeVisible();

    const drawnTitle1 = (await page1.getByTestId("last-draw-title").textContent())?.trim();
    const drawnTitle2 = (await page2.getByTestId("last-draw-title").textContent())?.trim();
    expect(drawnTitle1).toBe(drawnTitle2);
    expect([secretMovie1, secretMovie2]).toContain(drawnTitle1);

    await expect(page1.getByTestId("bag-count")).toHaveText("1");
    await expect(page2.getByTestId("bag-count")).toHaveText("1");
    await expect(page1.getByTestId("draw-movie-btn")).toBeDisabled();
    await expect(page2.getByTestId("draw-movie-btn")).toBeDisabled();

    // 7. Reloading on next visit opens saved room directly with remaining film count = 1
    await page1.reload();
    await expect(page1.getByTestId("invite-code")).toHaveText(inviteCode);
    await expect(page1.getByTestId("bag-count")).toHaveText("1");
    await expect(page1.getByTestId("last-draw-title")).toHaveText(drawnTitle1!);
  } finally {
    await ctx1.close();
    await ctx2.close();
    await ctx3.close();
  }
});
