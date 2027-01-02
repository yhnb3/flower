import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { browserType } from "./e2e-browser.mjs";

const browser = await browserType.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const action = (name) =>
    page.locator("#actions").getByRole("button", { name, exact: true });
  const press = (key) => page.keyboard.press(key);
  async function create() {
    await page
      .locator(".studio-heading")
      .getByRole("button", { name: "새 도식화", exact: true })
      .click();
    await page.getByRole("button", { name: "빈 도식화" }).click();
    await page.waitForSelector("#export:enabled");
  }
  async function documentData() {
    await page.click("#export");
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#backup"),
    ]);
    return JSON.parse(await readFile(await file.path(), "utf8"));
  }
  async function drag(x, y, u, v) {
    const b = await page.locator("canvas").boundingBox();
    await page.mouse.move(b.x + x * b.width, b.y + y * b.height);
    await page.mouse.down();
    await page.mouse.move(b.x + u * b.width, b.y + v * b.height, { steps: 6 });
    await page.mouse.up();
  }
  await page.goto(process.env.APP_URL + "?view=studio");
  await create();
  assert.equal(await action("붙여넣기").count(), 0);
  await page.click("#shape");
  await page.click("[data-kind=measure]");
  await drag(0.7, 0.9, 0.99, 0.99);
  await page.fill("#length", "57 cm");
  await page.click("#ok");
  assert.equal(await action("채우기").count(), 0);
  await press("Control+c");
  await action("붙여넣기").waitFor();
  await action("실측 입력").click();
  await page.fill("#length", "62 cm");
  await page.click("#ok");
  await press("Escape");
  await press("Control+v");
  await press("Control+v");
  const { shapes } = await documentData();
  assert.deepEqual(
    shapes.map((s) => s.label),
    ["62 cm", "57 cm", "57 cm"],
  );
  assert.notEqual(shapes[1].x, shapes[2].x);
  for (const n of shapes.slice(1)) {
    assert.ok(n.x >= 0 && n.u <= 1600 && n.y >= 0 && n.v <= 960);
    assert.ok(Math.abs(n.u - n.x - (shapes[0].u - shapes[0].x)) < 0.0001);
    assert.ok(Math.abs(n.v - n.y - (shapes[0].v - shapes[0].y)) < 0.0001);
    assert.equal(n.line, shapes[0].line);
    assert.equal(n.width, shapes[0].width);
  }
  await press("Control+z");
  assert.equal((await documentData()).shapes.length, 2);
  await press("Control+Shift+z");
  assert.equal((await documentData()).shapes.length, 3);

  await page.click("[data-mode=arrow]");
  await drag(0.15, 0.35, 0.65, 0.35);
  await page.fill("textarea", "안쪽 봉제");
  await page.click("#bold");
  await page.click("#ok");
  await press("Escape");
  const box = await page.locator("canvas").boundingBox();
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.35);
  await action("글자 편집").waitFor();
  await action("배경색").click();
  await page.getByRole("button", { name: "#B6C1A3" }).click();
  await page.getByRole("button", { name: "색상 적용" }).click();
  const beforeMove = (await documentData()).notes[0];
  await drag(0.4, 0.35, 0.5, 0.45);
  const moved = (await documentData()).notes[0];
  assert.ok(moved.x > beforeMove.x && moved.y > beforeMove.y);
  assert.ok(
    Math.abs(moved.x - beforeMove.x - (moved.ax - beforeMove.ax)) < 0.0001,
  );
  assert.ok(
    Math.abs(moved.y - beforeMove.y - (moved.ay - beforeMove.ay)) < 0.0001,
  );
  await press("Meta+c");
  await press("Delete");
  await press("Meta+v");
  await action("복사").click();
  await action("붙여넣기").click();
  const { notes } = await documentData();
  assert.equal(notes.length, 2);
  const [a, b] = notes;
  assert.equal(a.text, "안쪽 봉제");
  assert.equal(a.fill.toUpperCase(), "#B6C1A3");
  assert.equal(b.fill, a.fill);
  assert.equal(b.bold, true);
  assert.equal(a.bold, b.bold);
  assert.ok(Math.abs(b.x - a.x - (b.ax - a.ax)) < 0.0001);
  assert.ok(Math.abs(b.y - a.y - (b.ay - a.ay)) < 0.0001);

  // Keyboard shortcuts inside an input must not touch the drawing.
  await action("글자 편집").click();
  await page.locator("textarea").focus();
  await press("Control+c");
  await press("Control+v");
  await page.click("#cancel");
  assert.equal((await documentData()).notes.length, 2);
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [551, 660],
    [844, 390],
    [1024, 650],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    const clipped = await page.locator("#actions").evaluate((panel) => {
      const bounds = panel.getBoundingClientRect();
      return [...panel.querySelectorAll("button")]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.left < bounds.left - 1 ||
            r.top < bounds.top - 1 ||
            r.right > bounds.right + 1 ||
            r.bottom > bounds.bottom + 1 ||
            r.height < 44 ||
            el.scrollWidth > el.clientWidth + 1
          );
        })
        .map((el) => el.textContent);
    });
    assert.deepEqual(clipped, [], `clipping at ${width}×${height}`);
  }

  await page.click("#back");
  await page.locator(".studio-preview").waitFor();
  await create();
  await action("붙여넣기").click();
  const next = await documentData();
  assert.equal(next.shapes.length, 0);
  assert.equal(next.notes[0].text, a.text);
  assert.equal(next.notes[0].fill, a.fill);
  assert.equal(next.notes.length, 1);
  await page.click("[data-mode=text]");
  await page.click("canvas");
  await page.fill("textarea", "앞판");
  await page.click("#ok");
  await action("복사").click();
  await action("붙여넣기").click();
  await press("Control+d");
  await page.click("#back");
  await page.locator(".studio-preview").nth(1).waitFor();
  await page.reload();
  await page.locator(".studio-preview").first().click();
  await page.waitForSelector("#export:enabled");
  assert.equal(await action("붙여넣기").count(), 0);
  assert.deepEqual(
    (await documentData()).notes.map((n) => n.text),
    ["안쪽 봉제", "앞판", "앞판", "앞판"],
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
