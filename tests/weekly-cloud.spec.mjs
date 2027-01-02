import assert from "node:assert/strict";
import { build } from "vite";
import { browserType } from "./e2e-browser.mjs";
import { createWeeklyHandler } from "../api/weekly.js";

// Bundle the real login-mode entry. Only the identity provider and DB are fixtures.
const { output } = await build({
  configFile: false,
  envFile: false,
  logLevel: "error",
  define: {
    "import.meta.env.VITE_USE_LOCAL_PLANNER": JSON.stringify("false"),
    "import.meta.env.VITE_CLERK_PUBLISHABLE_KEY": JSON.stringify("test"),
  },
  plugins: [
    {
      name: "fixture-user",
      enforce: "pre",
      resolveId(name) {
        if (name === "@clerk/react") return "\0fixture-user";
      },
      load(id) {
        if (id !== "\0fixture-user") return;
        return `
        const getToken=async()=>"fixture-user";
        export const useAuth=()=>({isSignedIn:true,isLoaded:true,userId:"fixture-user",getToken});
        export const ClerkProvider=({children})=>children;
        export const UserButton=()=>null;
        export const SignUpButton=UserButton, SignInButton=UserButton, SignOutButton=UserButton;
      `;
      },
    },
  ],
  build: { write: false, rollupOptions: { input: "weekly.html" } },
});
const assets = new Map(
  output.map((f) => ["/" + f.fileName, f.code ?? f.source]),
);
let row = null;
const history = [];
const handler = createWeeklyHandler({
  authenticate: async (request) =>
    request.headers.get("authorization") === "Bearer fixture-user"
      ? "fixture-user"
      : null,
  repository: {
    async history(userId, version) {
      if (userId !== "fixture-user") return null;
      if (version === "list")
        return history.map(({ revision }) => ({
          revision,
          updatedAt: "2027-01-04T09:00:00Z",
        }));
      return JSON.parse(
        history.find((r) => r.revision === Number(version)).payload,
      );
    },
    async get() {
      return row;
    },
    async save(userId, payload, revision) {
      if (userId !== "fixture-user" || revision !== (row?.revision ?? 0))
        return null;
      if (row) history.push(row);
      row = { payload, revision: revision + 1 };
      return { revision: row.revision };
    },
  },
});
const browser = await browserType.launch();
const errors = [];
async function device(width, date = "2027-01-04") {
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    timezoneId: "Asia/Seoul",
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (err) => errors.push(err.message));
  await page.clock.setFixedTime(new Date(date + "T10:00:00+09:00"));
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname !== "weekly.test") return route.abort();
    if (url.pathname === "/api/planner") {
      assert.equal(req.method(), "GET");
      return route.fulfill({
        json: {
          data: {
            folders: [{ id: "today", label: "오늘" }],
            activeFolder: "today",
            tasks: [],
            memos: [],
          },
          revision: 1,
        },
      });
    }
    if (url.pathname === "/api/weekly") {
      const response = await handler(
        new Request(url, {
          method: req.method(),
          headers: req.headers(),
          body: req.postData(),
        }),
      );
      return route.fulfill({
        status: response.status,
        json: await response.json(),
      });
    }
    if (!assets.has(url.pathname))
      return route.fulfill({ status: 404, body: "" });
    const contentType = url.pathname.endsWith(".html")
      ? "text/html"
      : url.pathname.endsWith(".css")
        ? "text/css"
        : "text/javascript";
    return route.fulfill({
      body: assets.get(url.pathname),
      contentType: contentType + ";charset=utf-8",
    });
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      "hwa-weekly-preview:v1:reminders",
      JSON.stringify({
        items: [{ id: "legacy", title: "로그인 전 기록", done: false }],
        draft: "",
      }),
    ),
  );
  await page.goto("https://weekly.test/weekly.html");
  await page.getByText("동기화됨", { exact: true }).waitFor();
  return page;
}

try {
  const first = await device(1366);
  assert.equal(
    await first.getByLabel("잊지 말 것 항목 1", { exact: true }).count(),
    0,
  );
  await first.getByLabel("잊지 말 것 새 항목").fill("견적 확인");
  await first.getByLabel("잊지 말 것 새 항목").press("Enter");
  await first.getByLabel("월요일 새 할 일").fill("자료 전송");
  await first.getByLabel("월요일 새 할 일").press("Enter");
  await first.getByLabel("월요일 할 일 1 완료").check();
  await first.getByLabel("주간 메모").fill("이번 주 메모");
  await first.getByLabel("월요일 메모").fill("당일 메모");
  await first.getByLabel("화요일 새 할 일").fill("초안");
  await first.getByText("동기화됨", { exact: true }).waitFor();
  assert.ok(row?.revision);
  assert.ok(!row.payload.includes("로그인 전 기록"));
  const second = await device(390);
  assert.equal(
    await second.getByLabel("월요일 할 일 1", { exact: true }).inputValue(),
    "자료 전송",
  );
  assert.ok(await second.getByLabel("월요일 할 일 1 완료").isChecked());
  assert.equal(
    await second.getByLabel("월요일 메모").inputValue(),
    "당일 메모",
  );
  assert.equal(await second.getByLabel("화요일 새 할 일").inputValue(), "초안");
  await second.getByRole("button", { name: "주간", exact: true }).click();
  assert.equal(
    await second.getByLabel("잊지 말 것 항목 1", { exact: true }).inputValue(),
    "견적 확인",
  );
  assert.equal(
    await second.getByLabel("주간 메모").inputValue(),
    "이번 주 메모",
  );
  // Protect an active cursor while another device changes that memo.
  const memo = first.getByLabel("주간 메모");
  await memo.focus();
  await second.getByLabel("주간 메모").fill("다른 기기");
  await second.getByText("동기화됨", { exact: true }).waitFor();
  await first.evaluate(() => window.dispatchEvent(new Event("focus")));
  await first.getByText("입력 후 새 변경 반영").waitFor();
  assert.equal(await memo.inputValue(), "이번 주 메모");
  await memo.fill("기기 원본");
  const review = (p) => p.getByRole("button", { name: "변경사항 확인 1건" });
  await review(first).waitFor();
  await first
    .getByText("저장 중", { exact: true })
    .waitFor({ state: "hidden" });
  assert.ok(row.payload.includes("기기 원본"));
  assert.ok(row.payload.includes("다른 기기"));
  await review(first).click();
  const dialog = first.getByRole("dialog");
  await dialog.getByText("이번 주 메모").waitFor();
  await dialog.getByText("기기 원본").waitFor();
  await dialog.getByText("다른 기기", { exact: true }).first().waitFor();
  await dialog.getByText("나중에 확인").click();
  await first.reload();
  await review(first).waitFor();
  await first.getByLabel("화요일 메모").fill("별도 저장");
  await first
    .getByText("저장 중", { exact: true })
    .waitFor({ state: "hidden" });
  assert.ok(row.payload.includes("별도 저장"));
  await second.getByLabel("주간 메모").blur();
  await second.evaluate(() => window.dispatchEvent(new Event("focus")));
  await review(second).click();
  const sheet = second.getByRole("dialog");
  assert.ok(
    await sheet.evaluate(
      (e) =>
        e.scrollWidth <= e.clientWidth &&
        Math.abs(e.getBoundingClientRect().bottom - innerHeight) < 2,
    ),
  );
  await sheet.getByText("직접 합치기").click();
  await sheet.getByLabel("최종 메모").fill("두 메모 합침");
  await sheet.getByText("나중에 확인").click();
  await second.reload();
  await review(second).click();
  assert.equal(
    await sheet.getByLabel("최종 메모").inputValue(),
    "두 메모 합침",
  );
  await sheet.getByText("선택 적용").click();
  await second.getByText("동기화됨", { exact: true }).waitFor();
  await first.evaluate(() => window.dispatchEvent(new Event("focus")));
  await first.getByText("동기화됨", { exact: true }).waitFor();
  assert.equal(await memo.inputValue(), "두 메모 합침");
  await first.getByRole("button", { name: "기록 백업" }).click();
  const backup = first.waitForEvent("download");
  await first.getByRole("button", { name: "현재 기록 다운로드" }).click();
  assert.equal((await backup).suggestedFilename(), "weekly-backup.json");
  const historical = first.waitForEvent("download");
  await first.locator(".history-entry").first().click();
  assert.equal((await historical).suggestedFilename(), "weekly-v1.json");
  await first.keyboard.press("Escape");
  await first.getByRole("dialog").waitFor({ state: "hidden" });
  // Periodic refresh works with both devices open and without focus events.
  await second.getByRole("button", { name: "주간", exact: true }).click();
  await second.getByLabel("주간 메모").fill("자동 갱신");
  await second.getByText("동기화됨", { exact: true }).waitFor();
  await first.waitForFunction(
    () =>
      document.querySelector('[aria-label="주간 메모"]').value === "자동 갱신",
    null,
    { timeout: 8000 },
  );
  await first.getByLabel("주간 메모").fill("전환 직전");
  await first.getByRole("button", { name: "기존 플래너", exact: true }).click();
  await first.locator(".folder-board").waitFor();
  await first.getByRole("button", { name: "주간 플래너", exact: true }).click();
  await first.getByText("동기화됨", { exact: true }).waitFor();
  assert.ok(row.payload.includes("전환 직전"));
  await first.getByLabel("화요일 새 할 일").press("Enter");
  await first.getByRole("button", { name: "화요일 할 일 1 카테고리" }).click();
  await first.getByLabel("새 카테고리 이름").fill("샘플 제작");
  await first.getByRole("radio", { name: "보라" }).check();
  await first.getByRole("button", { name: "추가하고 적용" }).click();
  await first.getByText("동기화됨", { exact: true }).waitFor();
  const nextWeek = await device(1366, "2027-01-09");
  const carried = nextWeek.getByLabel("월요일 할 일 1", { exact: true });
  assert.equal(await carried.inputValue(), "초안");
  assert.equal(await nextWeek.locator(".day").count(), 5);
  assert.equal(
    await nextWeek.locator('.calendar [aria-current="date"]').innerText(),
    "9",
  );
  await nextWeek.getByText("동기화됨", { exact: true }).waitFor();
  const { weeks, categories } = JSON.parse(row.payload);
  assert.equal(categories.length, 1);
  assert.equal(
    weeks["2027-01-11"].lists.월.items[0].categoryId,
    categories[0].id,
  );
  assert.equal(weeks["2027-01-04"].lists.화.items.length, 0);
  assert.equal(weeks["2027-01-04"].lists.월.items[0].done, true);
  assert.equal(weeks["2027-01-11"].lists.월.items.length, 1);
  const revision = row.revision;
  await nextWeek.reload();
  await nextWeek.getByText("동기화됨", { exact: true }).waitFor();
  assert.equal(await carried.inputValue(), "초안");
  assert.equal(
    await nextWeek.getByLabel("월요일 할 일 2", { exact: true }).count(),
    0,
  );
  assert.equal(row.revision, revision);
  const mobile = await device(390, "2027-01-11");
  const mobileTitle = mobile.getByLabel("월요일 할 일 1", { exact: true });
  const mobileCategory = mobile.getByRole("button", {
    name: "월요일 할 일 1 카테고리",
  });
  assert.equal(
    await mobileCategory.getAttribute("aria-description"),
    "샘플 제작",
  );
  assert.equal(await mobileCategory.getAttribute("data-category"), "violet");
  await mobileTitle.focus();
  await carried.fill("확인 전화");
  await nextWeek.getByText("동기화됨", { exact: true }).waitFor();
  await mobileTitle.fill("확인 메일");
  await review(mobile).waitFor();
  await mobile.getByRole("button", { name: "이 항목 변경사항 확인" }).click();
  await mobile.getByText("두 항목 모두 유지").click();
  await mobile.getByText("선택 적용").click();
  await mobile.getByText("동기화됨", { exact: true }).waitFor();
  await mobile.reload();
  await mobile.getByText("동기화됨", { exact: true }).waitFor();
  assert.equal(await mobileTitle.inputValue(), "확인 전화");
  assert.deepEqual(
    await mobile
      .locator(".day:visible .category-heading span")
      .allTextContents(),
    ["샘플 제작"],
  );
  assert.equal(
    await mobile.locator(".day:visible .category-heading small").innerText(),
    "0/2",
  );
  assert.equal(
    await mobileCategory.getAttribute("aria-description"),
    "샘플 제작",
  );
  assert.equal(
    await mobile
      .getByRole("button", { name: "월요일 할 일 2 카테고리" })
      .getAttribute("aria-description"),
    "샘플 제작",
  );
  assert.equal(
    await mobile.getByLabel("월요일 할 일 2", { exact: true }).inputValue(),
    "확인 메일",
  );
  await mobile.getByRole("button", { name: "이전 주" }).click();
  assert.equal(await mobile.getByLabel(/요일 새 할 일/).count(), 0);
  assert.equal(await mobile.getByLabel(/요일 할 일 추가/).count(), 0);
  assert.equal(await mobileTitle.inputValue(), "자료 전송");
  assert.ok(await mobileTitle.isEditable());
  await mobileTitle.press("Enter");
  assert.ok(await mobile.getByLabel("월요일 할 일 1 완료").isChecked());
  await mobile.getByRole("button", { name: "이번 주" }).click();
  assert.ok(await mobile.getByLabel("월요일 새 할 일").isEditable());
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
