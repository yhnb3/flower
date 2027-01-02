import assert from "node:assert/strict";
import { browserType } from "./e2e-browser.mjs";

const browser = await browserType.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 900 },
    timezoneId: "Asia/Seoul",
  });
  await page.clock.install({ time: new Date("2026-12-31T23:50:00+09:00") });
  page.setDefaultTimeout(4000);
  await page.goto(
    new URL("weekly.html", process.env.APP_URL ?? "http://127.0.0.1:5173/")
      .href,
    { waitUntil: "load" },
  );
  const field = (name) => page.getByLabel(name, { exact: true });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const expectBorderlessFocus = async (name) => {
    const state = await field(name).evaluate((el) => {
      const style = getComputedStyle(el);
      return [
        el === document.activeElement,
        style.outlineStyle,
        style.borderWidth,
      ];
    });
    assert.deepEqual(state, [true, "none", "0px"]);
  };
  const fits = async () =>
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  const expectFullHeight = async () => {
    const bottomGaps = await page
      .locator(".sheet .notes:visible")
      .evaluateAll((notes) =>
        notes.map(
          (note) => innerHeight - note.getBoundingClientRect().bottom - scrollY,
        ),
      );
    assert.ok(
      bottomGaps.length && bottomGaps.every((gap) => gap >= 0 && gap <= 44),
      `Expected notes near the bottom of the viewport, gaps: ${bottomGaps}`,
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollHeight <= innerHeight + 1,
      ),
    );
  };
  const today = page.locator('.calendar [aria-current="date"]');
  const selectedWeek = page.locator('.calendar [aria-pressed="true"]');
  assert.equal(await today.innerText(), "31");
  assert.equal(
    await page.locator(".heading h2").innerText(),
    "2026년 12월 28일 – 1월 1일",
  );
  assert.deepEqual(
    await page.locator(".calendar > div span").allTextContents(),
    [..."일월화수목금토"],
  );
  assert.deepEqual(await selectedWeek.locator("span").allTextContents(), [
    "27",
    "28",
    "29",
    "30",
    "31",
    "1",
    "2",
  ]);
  assert.equal(await page.locator(".day").count(), 5);
  assert.ok((await page.locator(".day").first().boundingBox()).width > 170);
  assert.equal(await page.locator(".picker button").count(), 6);
  assert.equal(await page.getByLabel(/[토일]요일 (새 할 일|메모)/).count(), 0);
  assert.equal(await page.locator(".weekend-records").count(), 0);
  await expectFullHeight();
  await button("이전 주").click();
  assert.equal(await page.getByLabel(/요일 새 할 일/).count(), 0);
  assert.equal(
    await page.getByRole("button", { name: /요일 할 일 추가/ }).count(),
    0,
  );
  assert.ok(await field("잊지 말 것 새 항목").isEditable());
  assert.equal(await today.innerText(), "31");
  assert.equal(
    await page
      .locator('.calendar [aria-pressed="true"] [aria-current="date"]')
      .count(),
    0,
  );
  await button("이번 주").click();
  assert.equal(await field("수요일 새 할 일").count(), 0);
  assert.equal(await button("수요일 할 일 추가").count(), 0);
  assert.ok(await field("목요일 새 할 일").isEditable());
  assert.ok(await field("금요일 새 할 일").isEditable());
  await field("목요일 새 할 일").fill("견적 요청");
  await field("목요일 새 할 일").press("Enter");
  await field("목요일 새 할 일").fill("주문 확인");
  await field("목요일 새 할 일").press("Enter");
  await field("목요일 할 일 2 완료").check();
  await field("목요일 새 할 일").fill("작성 중");
  await field("주간 메모").fill("자료 정리");
  await page.clock.fastForward(11 * 60 * 1000);
  await page.getByRole("button", { name: /오늘 1월 1일/ }).waitFor();
  assert.equal(await today.innerText(), "1");
  assert.equal(await field("금요일 할 일 1").inputValue(), "견적 요청");
  assert.equal(await field("목요일 할 일 1").inputValue(), "주문 확인");
  assert.ok(await field("목요일 할 일 1 완료").isChecked());
  assert.equal(await field("목요일 새 할 일").count(), 0);
  assert.equal(await button("목요일 할 일 추가").count(), 0);
  const pastDraft = field("목요일 할 일 초안");
  assert.equal(await pastDraft.inputValue(), "작성 중");
  assert.ok(!(await pastDraft.isEditable()));
  await pastDraft.press("Enter");
  assert.equal(await field("목요일 할 일 2").count(), 0);
  assert.equal(await pastDraft.inputValue(), "작성 중");
  await field("목요일 할 일 1").fill("주문 확인 완료");
  assert.equal(await field("목요일 할 일 1").inputValue(), "주문 확인 완료");
  assert.ok(await field("금요일 새 할 일").isEditable());
  assert.equal(await field("주간 메모").inputValue(), "자료 정리");
  await field("주간 메모").focus();
  await page.keyboard.press("Tab");
  await expectBorderlessFocus("월요일 메모");
  // Seed the original hourly and weekly fields in this isolated browser.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) =>
      k.startsWith("hwa-weekly-preview:"),
    );
    const data = JSON.parse(localStorage.getItem(key));
    delete data.lists;
    localStorage.setItem(
      key,
      JSON.stringify({
        ...data,
        화22: "독서",
        화6: "아침 운동",
        토8: "주말 보관",
        토8done: true,
        일memo: "주말 메모",
        task5: "장보기",
        task5done: true,
        priority0: "서류 제출",
        월p0: "발표 준비",
        habit1: "독서",
        "1월": true,
      }),
    );
  });
  await page.reload({ waitUntil: "load" });
  assert.equal(await field("화요일 할 일 1").count(), 0);
  assert.equal(await field("금요일 할 일 1").inputValue(), "아침 운동");
  assert.equal(await field("금요일 할 일 2").inputValue(), "독서");
  assert.equal(await page.locator("aside > section").count(), 3);
  assert.equal(await page.locator(".day > header + .checklist").count(), 5);
  assert.equal(await page.getByText(/우선순위|이번 주 할 일|습관/).count(), 0);
  assert.equal(await page.getByLabel(/우선순위|주간 새 할 일|습관/).count(), 0);
  assert.equal(await page.getByText(/^\d\d:00$/).count(), 0);

  const reminder = field("잊지 말 것 새 항목");
  assert.ok(await page.locator(".calendar + .reminders").isVisible());
  await reminder.fill("견적 확인");
  await reminder.press("Enter");
  await expectBorderlessFocus("잊지 말 것 새 항목");
  await reminder.fill("발송 전 수량 확인");
  await button("잊지 말 것 항목 추가").click();
  await field("잊지 말 것 항목 1").fill("최종 견적 확인");
  await field("잊지 말 것 항목 1 완료").check();

  const fridayDraft = field("금요일 새 할 일");
  await fridayDraft.click();
  await expectBorderlessFocus("금요일 새 할 일");
  await fridayDraft.fill("   ");
  await fridayDraft.press("Enter");
  assert.equal(await field("금요일 할 일 3").count(), 0);
  await fridayDraft.fill("회의");
  await fridayDraft.press("Enter");
  await expectBorderlessFocus("금요일 새 할 일");
  await field("금요일 할 일 3").fill("팀 회의");
  await expectBorderlessFocus("금요일 할 일 3");
  await field("금요일 할 일 3 완료").check();
  await fridayDraft.fill("긴할일".repeat(15));
  await button("금요일 할 일 추가").click();
  assert.ok(
    await field("금요일 할 일 4").evaluate(
      (el) => el.scrollHeight <= el.clientHeight + 1,
    ),
  );
  await fits();
  assert.equal(await page.locator(".day:visible").count(), 5);
  await button("다음 주").click();
  assert.equal(await page.getByLabel(/요일 새 할 일/).count(), 5);
  assert.equal(await page.getByLabel(/[토일]요일 새 할 일/).count(), 0);
  assert.equal(await field("잊지 말 것 항목 1").inputValue(), "최종 견적 확인");
  assert.ok(await field("잊지 말 것 항목 1 완료").isChecked());
  await button("잊지 말 것 항목 1 삭제").click();
  assert.equal(await field("월요일 할 일 1").count(), 0);
  assert.equal(await field("주간 메모").inputValue(), "");
  const mondayDraft = field("월요일 새 할 일");
  await mondayDraft.fill("다음 주 일정");
  await mondayDraft.press("Enter");
  await button("이전 주").click();
  assert.equal(await field("금요일 할 일 3").inputValue(), "팀 회의");
  assert.equal(await field("금요일 할 일 2").inputValue(), "독서");
  await button("금요일 할 일 1 삭제").click();
  await page.reload({ waitUntil: "load" });
  assert.equal(await field("금요일 할 일 1").inputValue(), "독서");
  assert.equal(await field("금요일 할 일 3").inputValue(), "긴할일".repeat(15));
  assert.equal(await field("금요일 할 일 4").count(), 0);
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("hwa-weekly-preview:v1:2026-12-28")),
  );
  assert.equal(stored.priority0, "서류 제출");
  assert.equal(stored.월p0, "발표 준비");
  assert.equal(stored.habit1, "독서");
  assert.equal(stored["1월"], true);
  assert.equal(stored.lists.week.items[0].title, "장보기");
  assert.equal(stored.lists.week.items[0].done, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectFullHeight();
  assert.equal(
    await page.locator('.picker [aria-current="date"]').innerText(),
    "1",
  );
  await button("주간").click();
  await expectFullHeight();
  assert.equal(
    await field("잊지 말 것 항목 1").inputValue(),
    "발송 전 수량 확인",
  );
  assert.equal(await field("잊지 말 것 항목 2").count(), 0);
  assert.equal(await field("주간 메모").inputValue(), "자료 정리");
  await reminder.fill("긴항목".repeat(30));
  await button("잊지 말 것 항목 추가").click();
  assert.equal(await today.innerText(), "1");
  await fits();
  await page.locator(".picker button").nth(1).click();
  assert.equal(await page.locator(".day:visible").count(), 1);
  assert.equal(await mondayDraft.count(), 0);
  assert.equal(await button("월요일 할 일 추가").count(), 0);
  await page.locator(".picker button").nth(5).click();
  assert.equal(await field("금요일 할 일 2").inputValue(), "팀 회의");
  assert.ok(await field("금요일 할 일 2 완료").isChecked());
  await button("금요일 할 일 3 삭제").click();
  await fridayDraft.fill("산책");
  await button("금요일 할 일 추가").click();
  assert.equal(await field("금요일 할 일 3").inputValue(), "산책");
  await page.locator(".picker button").nth(1).click();
  await field("월요일 메모").fill("긴메모".repeat(100));
  await expectBorderlessFocus("월요일 메모");
  await fits();
  await page.setViewportSize({ width: 390, height: 500 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollHeight > innerHeight,
    ),
  );
  await field("월요일 메모").scrollIntoViewIfNeeded();
  assert.ok(
    await field("월요일 메모").evaluate(
      (el) => el.getBoundingClientRect().bottom <= innerHeight + 1,
    ),
  );
  // Friday ends. Saturday and Sunday open next Monday without marking it as today.
  await button("이번 주").click();
  const oneDay = 24 * 60 * 60 * 1000;
  await page.clock.fastForward(oneDay);
  await field("월요일 할 일 3").waitFor();
  const activeDate = page.locator('.picker [aria-pressed="true"] strong');
  assert.equal(await activeDate.innerText(), "4");
  assert.equal(await page.locator('.picker [aria-current="date"]').count(), 0);
  assert.equal(await today.textContent(), "2");
  assert.equal(await field("월요일 할 일 1").inputValue(), "다음 주 일정");
  assert.equal(await field("월요일 할 일 2").inputValue(), "독서");
  assert.equal(await field("월요일 할 일 3").inputValue(), "산책");
  await page.reload({ waitUntil: "load" });
  assert.equal(await activeDate.innerText(), "4");
  await button("이전 주").click();
  assert.equal(await field("금요일 할 일 1").inputValue(), "팀 회의");
  assert.equal(await field("금요일 할 일 2").count(), 0);
  assert.equal(await field("금요일 새 할 일").count(), 0);
  assert.equal(await field("월요일 메모").inputValue(), "긴메모".repeat(100));
  await button("주간").click();
  await page.getByText("주말 기록", { exact: true }).click();
  assert.ok(await page.getByText("완료 · 주말 보관").isVisible());
  assert.ok(await page.getByText("메모 · 주말 메모").isVisible());
  await page.locator(".picker button").nth(5).click();
  await button("금요일 할 일 1 삭제").click();
  assert.equal(await field("금요일 할 일 1").count(), 0);
  await button("이번 주").click();
  assert.equal(await activeDate.innerText(), "4");
  await page.clock.fastForward(oneDay);
  await page
    .getByRole("button", { name: /오늘 1월 3일/, includeHidden: true })
    .waitFor({ state: "attached" });
  assert.equal(await today.textContent(), "3");
  assert.equal(
    await selectedWeek.locator("span").first().getAttribute("aria-current"),
    "date",
  );
  assert.equal(await activeDate.innerText(), "4");
  await page.clock.fastForward(oneDay);
  assert.equal(
    await page.locator('.picker [aria-current="date"]').innerText(),
    "4",
  );
  assert.equal(await field("월요일 할 일 3").inputValue(), "산책");
  assert.equal(await field("월요일 할 일 4").count(), 0);
  // The browser can resume before the scheduled midnight refresh fires.
  await button("이번 주").click();
  await mondayDraft.fill("자정 직전 초안");
  await page.clock.setSystemTime(new Date("2027-01-05T00:01:00+09:00"));
  await mondayDraft.press("Enter");
  assert.equal(await field("월요일 할 일 4").count(), 0);
  assert.equal(await mondayDraft.inputValue(), "자정 직전 초안");
  assert.deepEqual(
    await page.evaluate(() =>
      Object.keys(localStorage).filter(
        (k) => !k.startsWith("hwa-weekly-preview:"),
      ),
    ),
    [],
  );
  // A Monday on the first of the month must not hide the actual weekend.
  await page.clock.setSystemTime(new Date("2027-01-30T09:00:00+09:00"));
  await page.reload({ waitUntil: "load" });
  assert.equal(await activeDate.innerText(), "1");
  await button("주간").click();
  assert.equal(await today.innerText(), "30");
  assert.deepEqual(await selectedWeek.locator("span").allTextContents(), [
    "31",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
  ]);
  await today.click();
  assert.equal(
    await page.locator(".heading h2").innerText(),
    "2027년 1월 25일 – 1월 29일",
  );
  assert.equal(
    await selectedWeek.locator("span").last().getAttribute("aria-current"),
    "date",
  );
  await page.locator(".calendar button").last().locator("span").first().click();
  assert.equal(
    await page.locator(".heading h2").innerText(),
    "2027년 2월 1일 – 2월 5일",
  );
  await page.getByText("기존 플래너").click();
  await field("새 할 일").waitFor();
} finally {
  await browser.close();
}
