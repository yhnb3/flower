import assert from "node:assert/strict";
import { browserType } from "./e2e-browser.mjs";

const base = process.env.APP_URL ?? "http://127.0.0.1:5173/";
const browser = await browserType.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const nav = page.getByRole("navigation", { name: "작업 공간" });
  const button = (name) => nav.getByRole("button", { name, exact: true });
  const shell = page.locator(".app-shell");
  const themeButton = page.getByRole("button", { name: /^테마 선택, 현재/ });
  async function chooseTheme(name) {
    await themeButton.click();
    await page.getByRole("radio", { name }).click();
    await page.getByRole("radiogroup").waitFor({ state: "hidden" });
  }
  const planner = "기존 플래너",
    studio = "Studio",
    weekly = "주간 플래너";
  async function check(active) {
    await page
      .locator(
        {
          [planner]: ".folder-board",
          [studio]: ".studio-home",
          [weekly]: ".weekly .sheet",
        }[active],
      )
      .waitFor();
    assert.equal(await nav.getByRole("button").count(), 3);
    assert.equal(await button(active).getAttribute("aria-pressed"), "true");
    assert.equal(await nav.locator('[aria-pressed="true"]').count(), 1);
    assert.ok(
      await nav.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          el.getBoundingClientRect().right <= innerWidth + 1,
      ),
    );
  }
  await page.goto(base);
  await check(planner);
  await chooseTheme(/^네이비 데스크/);
  await page.fill("#task-input", "작성 중인 할 일");
  await button(weekly).click();
  await check(weekly);
  assert.equal(new URL(page.url()).pathname, "/weekly.html");
  assert.equal(await shell.getAttribute("data-theme"), "navy");
  assert.equal(
    await shell.evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(12, 18, 24)",
  );
  await page.getByLabel("주간 메모").fill("주간 기록");
  await chooseTheme(/^모브 잉크/);
  assert.equal(await shell.getAttribute("data-theme"), "mauve");
  assert.equal(
    await page
      .locator(".weekly article")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(33, 26, 34)",
  );
  assert.equal(await page.getByLabel("주간 메모").inputValue(), "주간 기록");
  await button(studio).click();
  await check(studio);
  assert.equal(await shell.getAttribute("data-theme"), "mauve");
  await page.getByRole("button", { name: "새 도식화", exact: true }).click();
  await page.getByRole("button", { name: "빈 도식화", exact: true }).click();
  await page.waitForSelector("#export:enabled");
  await page.goBack();
  await check(studio);
  await page.locator(".studio-preview").first().waitFor();
  await button(planner).click();
  await check(planner);
  assert.equal(await page.inputValue("#task-input"), "작성 중인 할 일");
  await page.goBack();
  await check(studio);
  await page.goForward();
  await check(planner);
  await button(studio).click();
  await check(studio);
  await page.reload();
  await check(studio);
  await button(weekly).click();
  await check(weekly);
  assert.equal(await page.getByLabel("주간 메모").inputValue(), "주간 기록");
  await page.setViewportSize({ width: 320, height: 680 });
  await page.reload();
  await check(weekly);
  assert.equal(await shell.getAttribute("data-theme"), "mauve");
  await chooseTheme(/^기존 라이트/);
  assert.equal(await shell.getAttribute("data-theme"), "light");
  assert.equal(
    await shell.evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(243, 241, 236)",
  );
  await button(studio).press("Enter");
  await check(studio);
  assert.equal(await shell.getAttribute("data-theme"), "light");
  await button(planner).click();
  await check(planner);
  await button(weekly).click();
  await check(weekly);
  await button(planner).click();
  await check(planner);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
