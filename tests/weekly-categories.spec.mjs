import assert from "node:assert/strict";
import { browserType } from "./e2e-browser.mjs";

const browser = await browserType.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1100, height: 900 },
    timezoneId: "Asia/Seoul",
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.clock.install({ time: new Date("2027-01-01T10:00:00+09:00") });
  await page.goto(
    new URL("weekly.html", process.env.APP_URL ?? "http://127.0.0.1:5173/")
      .href,
  );
  const button = (name) => page.getByRole("button", { name, exact: true });
  const input = (name) => page.getByLabel(name, { exact: true });
  const panel = page.getByRole("dialog");
  const create = input("새 카테고리 이름");
  const tag = button("금요일 할 일 1 카테고리");
  const friday = page.locator(".day").last();
  const headings = friday.locator(".category-heading span");
  const visibleTasks = () =>
    friday
      .locator("li textarea")
      .evaluateAll((nodes) => nodes.map((el) => el.value));
  const draftTag = button("금요일 입력 중 카테고리");
  const draft = input("금요일 새 할 일");
  const noOverflow = async () =>
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  await button("카테고리").click();
  await create.fill("  발주  ");
  await input("분홍").check();
  await button("카테고리 추가").click();
  await panel.waitFor({ state: "hidden" });
  await page.reload();
  await draft.fill("원단 확인");
  await draft.press("Enter");
  assert.equal(await headings.count(), 0);
  await tag.click();
  await button("발주").click();
  assert.equal(await tag.getAttribute("aria-description"), "발주");
  assert.equal(await tag.getAttribute("data-category"), "rose");
  assert.deepEqual(await headings.allTextContents(), ["발주"]);
  assert.equal(
    await friday.locator(".category-heading").getAttribute("data-category"),
    "rose",
  );
  assert.equal(await tag.innerText(), "");
  // A failed category write must not leave an unresolvable tag on a task.
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "hwa-weekly-preview:v1:categories") {
        Storage.prototype.setItem = write;
        throw new DOMException("Full", "QuotaExceededError");
      }
      return write.call(this, key, value);
    };
  });
  await tag.click();
  await create.fill("임시");
  await button("추가하고 적용").click();
  await panel.getByRole("alert").waitFor();
  await button("닫기").click();
  assert.equal(await tag.getAttribute("aria-description"), "발주");
  await page.reload();
  assert.equal(await tag.getAttribute("aria-description"), "발주");
  await tag.click();
  assert.equal(await button("임시").count(), 0);
  await create.fill("발주");
  assert.ok(await button("추가하고 적용").isDisabled());
  await create.fill("샘플");
  await create.press("Enter");
  assert.equal(await tag.getAttribute("aria-description"), "샘플");
  assert.equal(await input("금요일 할 일 1").inputValue(), "원단 확인");
  await tag.click();
  await button("카테고리 없음").click();
  assert.equal(await tag.getAttribute("data-category"), null);
  await tag.click();
  await button("발주").click();
  await draft.fill("수정본 확인");
  await draftTag.click();
  await button("샘플").click();
  await page.reload();
  assert.equal(await draftTag.innerText(), "샘플");
  assert.equal(await draft.inputValue(), "수정본 확인");
  await draft.press("Enter");
  assert.equal(
    await button("금요일 할 일 2 카테고리").getAttribute("aria-description"),
    "샘플",
  );
  assert.equal(await draftTag.getAttribute("data-category"), null);
  assert.equal(await input("금요일 할 일 3").count(), 0);
  await input("금요일 할 일 2 완료").check();
  assert.equal(await page.locator(".reminders .task-category").count(), 0);

  // Add tasks out of category order. Reordering only affects presentation.
  await draft.fill("통화");
  await draft.press("Enter");
  await draft.fill("원단 주문");
  await draftTag.click();
  await button("발주").click();
  await draft.press("Enter");
  assert.deepEqual(await headings.allTextContents(), [
    "발주",
    "샘플",
    "미분류",
  ]);
  assert.deepEqual(await visibleTasks(), [
    "원단 확인",
    "원단 주문",
    "수정본 확인",
    "통화",
  ]);
  assert.deepEqual(
    await friday.locator(".category-heading small").allTextContents(),
    ["0/2", "1/1", "0/1"],
  );
  const swatches = await friday
    .locator(".category-heading")
    .evaluateAll((nodes) =>
      nodes.map((el) => getComputedStyle(el, "::before").backgroundColor),
    );
  assert.equal(new Set(swatches).size, 3);
  await input("금요일 할 일 2 완료").check();
  await input("금요일 할 일 2").fill("원단 주문 완료");
  assert.equal(
    await friday.locator(".category-heading small").first().innerText(),
    "1/2",
  );
  await page.reload();
  await input("금요일 할 일 4").waitFor();
  assert.deepEqual(await visibleTasks(), [
    "원단 확인",
    "원단 주문 완료",
    "수정본 확인",
    "통화",
  ]);
  assert.deepEqual(
    await page.evaluate(() =>
      JSON.parse(
        localStorage.getItem("hwa-weekly-preview:v1:2026-12-28"),
      ).lists.금.items.map((task) => task.title),
    ),
    ["원단 확인", "수정본 확인", "통화", "원단 주문 완료"],
  );
  await button("금요일 할 일 2 카테고리").click();
  await button("샘플").click();
  assert.deepEqual(await visibleTasks(), [
    "원단 확인",
    "수정본 확인",
    "원단 주문 완료",
    "통화",
  ]);
  assert.deepEqual(
    await friday.locator(".category-heading small").allTextContents(),
    ["0/1", "2/2", "0/1"],
  );
  await button("금요일 할 일 4 삭제").click();
  await button("금요일 할 일 3 삭제").click();
  assert.deepEqual(await headings.allTextContents(), ["발주", "샘플"]);
  await noOverflow();
  await page.setViewportSize({ width: 320, height: 680 });
  assert.deepEqual(
    await page.locator(".day:visible .category-heading span").allTextContents(),
    ["발주", "샘플"],
  );
  await page.clock.fastForward(24 * 60 * 60 * 1000);
  const mondayTag = button("월요일 할 일 1 카테고리");
  assert.equal(await mondayTag.getAttribute("aria-description"), "발주");
  assert.equal(await input("월요일 할 일 1").inputValue(), "원단 확인");
  await mondayTag.click();
  assert.ok(await button("샘플").isVisible());
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  assert.equal(await mondayTag.getAttribute("aria-description"), "발주");
  const longName = "가".repeat(32);
  await mondayTag.click();
  await create.fill(longName);
  await button("추가하고 적용").click();
  assert.equal(await mondayTag.getAttribute("aria-description"), longName);
  assert.equal(
    await page.locator(".day:visible .category-heading span").innerText(),
    longName,
  );
  await noOverflow();
  await mondayTag.click();
  await noOverflow();
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await button("닫기").click();
  await button("이전 주").click();
  await page.locator(".picker button").last().click();
  assert.ok(await input("금요일 할 일 1 완료").isChecked());
  assert.equal(await tag.getAttribute("aria-description"), "샘플");
  assert.equal(await draftTag.count(), 0);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
