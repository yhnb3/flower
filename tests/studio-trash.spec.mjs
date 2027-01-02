import assert from "node:assert/strict";
import { browserType } from "./e2e-browser.mjs";

const browser = await browserType.launch();
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 680 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const check = (name) => page.getByRole("checkbox", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const search = page.getByRole("searchbox", { name: "도식화 검색" });
  await page.goto(process.env.APP_URL + "?view=studio");
  await button("새 도식화").click();
  await button("빈 도식화").click();
  await page.waitForSelector("#export:enabled");
  await page.click("#back");
  await page.waitForSelector(".studio-preview");

  // Use disposable real IndexedDB records alongside an untouched active project.
  await page.evaluate(async () => {
    const { createStore } = await import("/src/studio/storage.js");
    const { legacyPlannerStorageKey } = await import("/src/planner-storage.js");
    const store = createStore(legacyPlannerStorageKey);
    const [project] = await store.list();
    for (const name of [
      "봄 자켓",
      "봄 코트",
      "여름 셔츠",
      "가을 조끼",
      "겨울 니트",
    ]) {
      const id = crypto.randomUUID();
      await store.save(
        {
          ...project,
          id,
          name,
          doc: { ...project.doc, id, name },
          deleted: true,
        },
        0,
      );
    }
    store.close();
  });
  await page.reload();
  await button("휴지통").click();
  await check("봄 자켓 선택").waitFor();
  assert.equal(await button("선택 삭제").isDisabled(), true);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await check("봄 자켓 선택").check();
  assert.equal(
    await check("전체 선택").evaluate((input) => input.indeterminate),
    true,
  );
  await button("선택 삭제").click();
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /봄 자켓/);
  assert.doesNotMatch(await dialog.innerText(), /가을 조끼/);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await check("봄 자켓 선택").isChecked(), true);
  await check("전체 선택").check();
  assert.equal(await page.locator(".trash-item input:checked").count(), 5);
  await search.fill("봄");
  assert.equal(await page.locator(".trash-item input:checked").count(), 0);
  assert.equal(await button("전체 삭제").count(), 0);
  await check("검색 결과 선택").check();
  await button("선택 삭제").click();
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /2개/);
  assert.match(await dialog.innerText(), /복원할 수 없습니다/);
  await button("영구 삭제").click();
  await page.getByText("도식화 2개를 영구 삭제했습니다.").waitFor();
  await page.getByText("검색 결과가 없어요").waitFor();
  await search.clear();
  assert.equal(await page.locator(".trash-item").count(), 3);

  await page
    .locator(".trash-item")
    .filter({ hasText: "여름 셔츠" })
    .getByRole("button", { name: "복원" })
    .click();
  await check("여름 셔츠 선택").waitFor({ state: "detached" });
  await button("전체 삭제").click();
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /2개/);
  await button("취소").click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await page.locator(".trash-item").count(), 2);

  // Another tab restores one of the confirmed rows before the final click.
  await button("전체 삭제").click();
  await dialog.waitFor();
  await page.evaluate(async () => {
    const { createStore } = await import("/src/studio/storage.js");
    const { legacyPlannerStorageKey } = await import("/src/planner-storage.js");
    const store = createStore(legacyPlannerStorageKey);
    const item = (await store.list()).find((row) => row.name === "가을 조끼");
    await store.save({ ...item, deleted: false }, item.version);
    store.close();
  });
  await button("영구 삭제").click();
  await page.getByRole("alert").filter({ hasText: "가을 조끼" }).waitFor();
  await page.getByText("휴지통이 비어 있어요").waitFor();
  await button("내 작업").click();
  assert.equal(await page.locator(".studio-preview").count(), 3);
  await button("여름 셔츠 더보기").click();
  await page.getByRole("menuitem", { name: "휴지통으로" }).click();
  await button("휴지통").click();
  await check("여름 셔츠 선택").waitFor();
  await button("전체 삭제").click();
  await button("영구 삭제").click();
  await page.getByText("도식화 1개를 영구 삭제했습니다.").waitFor();
  await page.reload();
  await page.getByText("가을 조끼", { exact: true }).waitFor();
  assert.equal(await page.locator(".studio-preview").count(), 2);
  await button("휴지통").click();
  await page.getByText("휴지통이 비어 있어요").waitFor();
  assert.equal(await button("전체 삭제").count(), 0);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
