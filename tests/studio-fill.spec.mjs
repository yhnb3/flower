import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { browserType } from "./e2e-browser.mjs";

const browser = await browserType.launch();
try {
  const p = await browser.newPage({ viewport: { width: 1200, height: 820 } });
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  async function choose(name, hex) {
    await click(name);
    await click(hex);
    await click("색상 적용");
  }
  async function download(button) {
    await p.click("#export");
    const [file] = await Promise.all([
      p.waitForEvent("download"),
      p.click(button),
    ]);
    return readFile(await file.path());
  }
  const backup = async () => JSON.parse(await download("#backup"));
  async function point(x, y) {
    const b = await p.locator("canvas").boundingBox();
    return [b.x + x * b.width, b.y + y * b.height];
  }
  async function shape(kind, x) {
    await p.click("#shape");
    await p.click('[data-kind="' + kind + '"]');
    await p.mouse.move(...(await point(x - 0.1, 0.16)));
    await p.mouse.down();
    await p.mouse.move(...(await point(x + 0.1, 0.46)), { steps: 5 });
    await p.mouse.up();
  }
  const pixel = (x, y) =>
    p
      .locator("canvas")
      .evaluate(
        (canvas, [x, y]) => [
          ...canvas
            .getContext("2d")
            .getImageData(x * canvas.width, y * canvas.height, 1, 1).data,
        ],
        [x, y],
      );

  await p.goto(process.env.APP_URL + "?view=studio");
  await click("새 도식화");
  await click("빈 도식화");
  await p.waitForSelector("#export:enabled");
  await shape("rect", 0.2);
  const paper = await pixel(0.2, 0.31);
  await choose("채우기", "#9FB4C8");
  const blue = [159, 180, 200, 255];
  assert.deepEqual(await pixel(0.2, 0.31), blue);
  await click("채우기");
  await click("채우기 없음");
  assert.deepEqual(await pixel(0.2, 0.31), paper);
  await p.click("#undo");
  assert.deepEqual(await pixel(0.2, 0.31), blue);
  await shape("oval", 0.5);
  await choose("채우기", "#E7A19D");
  assert.deepEqual(await pixel(0.5, 0.31), [231, 161, 157, 255]);
  assert.deepEqual(await pixel(0.41, 0.17), paper);
  await shape("button", 0.8);
  await choose("채우기", "#B6C1A3");
  assert.deepEqual(await pixel(0.8, 0.23), [182, 193, 163, 255]);
  await click("복사");
  await click("붙여넣기");
  await p.click("[data-mode=text]");
  await p.mouse.click(...(await point(0.3, 0.68)));
  await p.fill("textarea", "포켓 위치\n앞판");
  assert.equal(await p.isChecked("#use-fill"), false);
  await p.locator("#text-fill").evaluate((el) => {
    el.value = "#ffe071";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  assert.equal(await p.isChecked("#use-fill"), true);
  assert.equal(
    await p.locator("#sampleText").evaluate((el) => el.style.backgroundColor),
    "rgb(255, 224, 113)",
  );
  await p.click("#ok");
  await click("글자 편집");
  await p.uncheck("#use-fill");
  await p.click("#cancel");
  assert.equal((await backup()).notes[0].fill, "#ffe071");
  await click("배경색");
  await click("채우기 없음");
  assert.equal((await backup()).notes[0].fill, undefined);
  await p.click("#undo");
  const data = await backup();
  assert.equal(data.notes[0].fill, "#ffe071");
  assert.deepEqual(
    data.shapes.map((n) => n.fill.toUpperCase()),
    ["#9FB4C8", "#E7A19D", "#B6C1A3", "#B6C1A3"],
  );
  assert.ok(data.shapes.every((n) => n.line === "#ea721b"));
  const png = await download("#ok");
  const pixels = await p.evaluate(
    async ({ base64, x, y }) => {
      const image = new Image();
      image.src = "data:image/png;base64," + base64;
      await image.decode();
      const c = document.createElement("canvas");
      c.width = image.width;
      c.height = image.height;
      const g = c.getContext("2d");
      g.drawImage(image, 0, 0);
      const read = (u, v) => [...g.getImageData(2 * u, 2 * v, 1, 1).data];
      return [read(320, 300), read(x - 3, y + 4)];
    },
    { base64: png.toString("base64"), x: data.notes[0].x, y: data.notes[0].y },
  );
  assert.deepEqual(pixels, [blue, [255, 224, 113, 255]]);
  await p.click("#back");
  await p.locator(".studio-preview").click();
  await p.waitForSelector("#export:enabled");
  const saved = await backup();
  assert.deepEqual(saved.shapes, data.shapes);
  assert.deepEqual(saved.notes, data.notes);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
