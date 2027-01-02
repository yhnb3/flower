import assert from "node:assert/strict";
import { browserType } from "./e2e-browser.mjs";

const browser = await browserType.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(process.env.APP_URL);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("새 폴더");
  await page.fill(".folder-name-input", "테스트");
  await page.keyboard.press("Enter");
  await click("테스트 폴더 삭제");
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await click("테스트 폴더 삭제");
  await click("폴더 삭제");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(
    await page.getByRole("button", { name: "테스트 폴더 삭제" }).count(),
    0,
  );
  await page.fill("#task-input", "도식화 검토");
  await page.click(".add-row button");
  assert.equal(await page.getByText("폴더 도식화").count(), 0);
  await page.click(".studio-task");
  await page
    .getByRole("heading", { name: "도식화 작업실", exact: true })
    .waitFor();
  assert.doesNotMatch(
    await page.locator(".studio-heading").innerText(),
    /TheTamna/i,
  );
  await click("새 도식화");
  await click("후드 가디건 앞뒷면");
  await page.waitForSelector("#export:enabled");
  await page.click("#back");
  await page.getByText("도식화 검토", { exact: true }).waitFor();
  await click("후드 가디건 앞뒷면 더보기");
  await page.getByRole("menuitem", { name: "이름 변경" }).click();
  const name = dialog.getByRole("textbox");
  assert.ok(await name.inputValue());
  await name.fill("겨울 샘플");
  await name.press("Enter");
  await dialog.waitFor({ state: "hidden" });
  await page.getByText("겨울 샘플", { exact: true }).waitFor();
  const choose = async (label, option) => {
    const trigger = page.getByRole("combobox", { name: label });
    await trigger.click();
    await page.getByRole("option", { name: option, exact: true }).click();
    await page.getByRole("listbox").waitFor({ state: "hidden" });
  };
  await choose("정렬", "이름순");
  await click("내 작업");
  await click("겨울 샘플 더보기");
  await page.getByRole("menuitem", { name: "할 일 연결" }).click();
  assert.equal(
    await dialog.getByRole("combobox", { name: "연결 폴더" }).count(),
    0,
  );
  await choose("연결할 할 일", "연결 해제");
  await click("적용");
  await dialog.waitFor({ state: "hidden" });
  await page.locator(".studio-preview").waitFor();
  await click("연결된 할 일");
  await page.getByText("이 할 일에 연결된 도식화가 없어요").waitFor();
  // Older projects can refer to folders that have since been removed.
  const folder = await page.evaluate(async () => {
    const { createStore } = await import("/src/studio/storage.js");
    const { legacyPlannerStorageKey } = await import("/src/planner-storage.js");
    const store = createStore(legacyPlannerStorageKey);
    const [current] = await store.list();
    const id = crypto.randomUUID(),
      name = "예전 샘플";
    await store.save(
      {
        ...current,
        id,
        name,
        folder: "removed-folder",
        doc: { ...current.doc, id, name },
      },
      0,
    );
    store.close();
    return current.folder;
  });
  assert.equal(folder, null);
  await page.reload();
  await click("Studio");
  await page.getByText("겨울 샘플", { exact: true }).waitFor();
  await page.getByText("예전 샘플", { exact: true }).waitFor();
  assert.deepEqual(
    await page.locator(".studio-views button").allTextContents(),
    ["내 작업", "휴지통"],
  );
  assert.equal(await page.locator(".studio-link-label").count(), 0);
  await page.getByRole("searchbox", { name: "도식화 검색" }).fill("예전");
  assert.equal(
    await page.locator(".studio-preview strong").innerText(),
    "예전 샘플",
  );
  await click("예전 샘플 더보기");
  await page.getByRole("menuitem", { name: "이름 변경" }).click();
  await name.fill("예전 샘플 수정");
  await name.press("Enter");
  await page.getByText("예전 샘플 수정", { exact: true }).waitFor();
  const saved = await page.evaluate(async () => {
    const { createStore } = await import("/src/studio/storage.js");
    const { legacyPlannerStorageKey } = await import("/src/planner-storage.js");
    const store = createStore(legacyPlannerStorageKey);
    const rows = await store.list();
    store.close();
    return rows.find((row) => row.name === "예전 샘플 수정").folder;
  });
  assert.equal(saved, "removed-folder");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
