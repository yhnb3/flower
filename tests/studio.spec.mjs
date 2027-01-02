import assert from "node:assert/strict";
import { browserType } from "./e2e-browser.mjs";
import { readFile } from "node:fs/promises";
const b = await browserType.launch();
const ctx = await b.newContext({ viewport: { width: 1200, height: 800 } });
const p = await ctx.newPage();
p.setDefaultTimeout(6000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const click = (text) => p.getByText(text, { exact: true }).first().click();
const url = process.env.APP_URL;
async function choose(label, name) {
  await p.getByRole("combobox", { name: label }).click();
  await p.getByRole("option", { name, exact: true }).click();
  await p.getByRole("listbox").waitFor({ state: "hidden" });
}
async function backup() {
  await p.click("#export");
  return download("#backup");
}
async function download(selector) {
  const [file] = await Promise.all([
    p.waitForEvent("download"),
    p.click(selector),
  ]);
  return readFile(await file.path());
}
try {
  await p.goto(url);
  await p.fill("#task-input", "샘플 제작");
  await p.click(".add-row button");
  await p.click(".studio-task");
  await click("새 도식화");
  await click("후드 가디건 앞뒷면");
  await p.locator("#resize-panel").press("ArrowLeft");
  assert.equal(await p.getAttribute("#resize-panel", "aria-valuenow"), "232");
  assert.equal(await p.locator("#order, #printOrder").count(), 0);
  assert.equal(await p.locator("#save, #fit, #pair").count(), 0);
  await p.click("#more");
  await p.click("#help");
  assert.equal(
    await p.locator("dialog h2").innerText(),
    "도식화 작업실 도움말",
  );
  await click("닫기");
  await p.click("#more");
  await p.click("#layers");
  await p.getByText("숨기기", { exact: true }).first().click();
  await click("닫기");
  assert.equal(JSON.parse(await backup()).layers[0].hidden, true);
  await p.click("#undo");
  await p.click("[data-mode=text]");
  await p.click("canvas");
  await p.fill("textarea", "소매");
  await choose("글자 정렬", "가운데");
  assert.equal(
    await p.locator("#sampleText").evaluate((el) => el.style.textAlign),
    "center",
  );
  await p.click("#ok");
  await p.click("#shape");
  await p.click("[data-kind=measure]");
  await p.click("canvas");
  await p.fill("#length", "50 cm");
  await p.click("#ok");
  await choose("선 굵기", "8 px");
  await p.click("#undo");
  await p.click("#redo");
  for (const kind of ["PNG", "JPG", "PDF"]) {
    await p.click("#export");
    await choose("내보내기 형식", kind);
    const image = await download("#ok");
    assert.ok(image.length > 1000);
    const signature = { PNG: "89504e47", JPG: "ffd8ff", PDF: "25504446" }[kind];
    assert.equal(
      image.subarray(0, signature.length / 2).toString("hex"),
      signature,
    );
  }
  const json = await backup();
  const doc = JSON.parse(json);
  assert.equal(doc.notes[0].text, "소매");
  assert.equal(doc.shapes[0].label, "50 cm");
  assert.equal(doc.layers.length, 2);
  assert.equal(doc.notes[0].align, "center");
  assert.equal(doc.shapes[0].width, 8);
  assert.equal(doc.order, undefined);
  await p.click("#back");
  await p.waitForSelector(".studio-preview img");
  await p.getByRole("button", { name: "기존 플래너", exact: true }).click();
  await p.click(".studio-task");
  await p.click(".studio-preview");
  assert.equal(JSON.parse(await backup()).notes[0].text, "소매");
  const other = await ctx.newPage();
  other.setDefaultTimeout(6000);
  await other.goto(url);
  await other.click(".studio-task");
  await other.click(".studio-preview");
  await other.click("#title");
  await other.fill("dialog input", "새 이름");
  await other.click("#ok");
  await other.click("#back");
  await p.click("#title");
  await p.fill("dialog input", "탭 충돌");
  await p.click("#ok");
  await p.getByText("저장 실패 · JSON으로 백업하세요").waitFor();
  p.once("dialog", (d) => d.accept());
  await p.click("#back");
  await click("새 이름");
  await p.click("#back");
  await p.getByRole("button", { name: "새 이름 더보기" }).click();
  await click("복제");
  await p.locator(".studio-preview").nth(1).waitFor();
  await p.getByRole("button", { name: "새 이름 복사본 더보기" }).click();
  await click("휴지통으로");
  await click("휴지통");
  await click("복원");
  await click("내 작업");
  const legacyOrder = ["", "", "자개 단추", "", ""];
  await p.setInputFiles(".studio-home input[type=file]", {
    name: "old.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...doc, order: legacyOrder })),
  });
  await p.waitForSelector("canvas");
  await p.setViewportSize({ width: 320, height: 640 });
  const imported = JSON.parse(await backup());
  assert.equal(imported.shapes[0].label, "50 cm");
  assert.deepEqual(imported.order, legacyOrder);
  for (const selector of ["#export", "#plus", "#stage", "#picture", "#more"]) {
    const r = await p.locator(selector).boundingBox();
    assert.ok(
      r.x >= 0 && r.x + r.width <= 321,
      selector + " in mobile viewport " + JSON.stringify(r),
    );
  }
  await p.click("#back");
  await p.reload();
  await click("Studio");
  await p.locator(".studio-preview").nth(2).waitFor();
  await click("새 도식화");
  await click("반팔 티셔츠 앞뒷면");
  await p.waitForSelector("#export:enabled");
  const canvas = await p.locator("canvas").boundingBox();
  await p.mouse.click(
    canvas.x + canvas.width / 4,
    canvas.y + canvas.height / 2,
  );
  // Unlocking a template exposes the largest set of editing actions.
  await click("잠금 해제");
  const actions = p.locator("#actions");
  await actions.getByRole("button", { name: "삭제" }).waitFor();
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [844, 390],
    [768, 960],
    [1024, 650],
    [1440, 900],
  ]) {
    await p.setViewportSize({ width, height });
    const clipped = await actions.evaluate((panel) => {
      const area = panel.getBoundingClientRect();
      return [...panel.querySelectorAll("button")]
        .filter((button) => {
          const rect = button.getBoundingClientRect();
          return (
            !rect.width ||
            rect.height < 44 ||
            rect.left < Math.max(area.left, 0) - 1 ||
            rect.top < Math.max(area.top, 0) - 1 ||
            rect.right > Math.min(area.right, innerWidth) + 1 ||
            rect.bottom > Math.min(area.bottom, innerHeight) + 1
          );
        })
        .map((button) => button.textContent);
    });
    assert.deepEqual(clipped, [], `Clipped tool buttons at ${width}×${height}`);
  }
  await p.setViewportSize({ width: 320, height: 640 });
  await click("잠그기");
  await click("원단 색상");
  const swatch = p.getByRole("button", { name: "#9FB4C8" });
  await swatch.click();
  assert.equal(await swatch.getAttribute("aria-pressed"), "true");
  await click("색상 적용");
  assert.equal(JSON.parse(await backup()).colorway.toLowerCase(), "#9fb4c8");
  await click("원단 색상");
  await p.getByLabel("색상 코드").fill("#b5d3ea");
  await click("색상 적용");
  await p.click("#back");
  await p
    .locator(".studio-preview")
    .filter({ hasText: "반팔 티셔츠 앞뒷면" })
    .click();
  assert.equal(JSON.parse(await backup()).colorway.toLowerCase(), "#b5d3ea");
  const image = await p.locator("canvas").screenshot();
  p.once("dialog", (d) => d.accept());
  await p.setInputFiles(
    "#photo",
    ["front.png", "back.png"].map((name) => ({
      name,
      mimeType: "image/png",
      buffer: image,
    })),
  );
  await p.getByText("잠그기", { exact: true }).waitFor();
  const pair = JSON.parse(await backup()).layers;
  assert.equal(pair.length, 2);
  assert.ok(pair.every((l) => l.src.startsWith("data:image/png;base64,")));
  // A single image uses the same picker. Ink erasure must reveal its pixels.
  const solid = await p.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 500;
    c.height = 300;
    const g = c.getContext("2d");
    g.fillStyle = "#0b9863";
    g.fillRect(0, 0, 500, 300);
    return c.toDataURL().split(",")[1];
  });
  p.once("dialog", (d) => d.accept());
  await p.setInputFiles("#photo", {
    name: "green.png",
    mimeType: "image/png",
    buffer: Buffer.from(solid, "base64"),
  });
  await p.waitForFunction(() => {
    const c = document
      .querySelector('[aria-label="도식화 편집기"]')
      .shadowRoot.querySelector("canvas");
    return (
      c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1)
        .data[1] === 152
    );
  });
  await p.setViewportSize({ width: 1200, height: 800 });
  const pixel = () =>
    p
      .locator("canvas")
      .evaluate((c) => [
        ...c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1)
          .data,
      ]);
  await p.click('[data-mode="pen"]');
  await p.getByRole("slider", { name: "굵기" }).press("End");
  const base = await pixel();
  assert.deepEqual(base, [11, 152, 99, 255]);
  await p.click("canvas");
  assert.notDeepEqual(await pixel(), base);
  await p.click('[data-mode="erase"]');
  await p.click("canvas");
  assert.deepEqual(await pixel(), base);
  await p.click("#undo");
  assert.notDeepEqual(await pixel(), base);
  await p.click("#redo");
  assert.deepEqual(await pixel(), base);
  assert.equal(JSON.parse(await backup()).strokes.at(-1).erase, true);
  await p.click("#back");
  await p
    .locator(".studio-preview")
    .filter({ hasText: "반팔 티셔츠 앞뒷면" })
    .click();
  await p.waitForSelector("#export:enabled");
  assert.deepEqual(await pixel(), base);
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
