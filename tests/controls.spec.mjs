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
  await page.click(".studio-task");
  await click("후드 가디건 예시로 시작");
  await page.waitForSelector("#save:enabled");
  await page.click("#back");
  await click("이름 변경");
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
  await page.click(".studio-association button");
  await choose("연결할 할 일", "폴더만 연결");
  await page
    .getByRole("combobox", { name: "연결할 할 일" })
    .getByText("폴더만 연결")
    .waitFor();
  await choose("연결 폴더", "연결 해제");
  await click("플래너 연결");
  await page.reload();
  await click("Studio");
  await page.getByText("겨울 샘플", { exact: true }).waitFor();
  await page.getByRole("button", { name: "플래너 연결" }).waitFor();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
