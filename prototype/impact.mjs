// Public metadata only. Every write and test account stays in a disposable local site.
import { chromium } from "playwright-core";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const skarp = "8721b5c9-54be-48e6-bc2b-5361ec8cd023",
  vennick = "5f7cebaa-a472-48fe-ae51-a6ab4faf63b6";
const projects = await (
  await fetch("https://madesofar.com/api?id=" + skarp)
).json();
const dir = mkdtempSync(join(tmpdir(), "impact-test-"));
const base = "http://127.0.0.1:31798";
Object.assign(process.env, {
  PORT: "31798",
  DB: join(dir, "test.db"),
  PUBLIC_ORIGIN: "",
  LEGACY_ORIGIN: "",
  OPENAI_API_KEY: "",
  SOURCE_BUCKET: "",
  SIGNIN_FROM: "",
  RENDER_SOCKET: "",
});
const { server } = await import("../server.mjs");
let browser, db;
try {
  if (!server.listening) await once(server, "listening");
  db = new DatabaseSync(process.env.DB);
  browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  async function actor(name, width) {
    const page = await (
      await browser.newContext({ viewport: { width, height: 860 } })
    ).newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", (err) => {
      errors.push(err.message);
      console.error(err.message);
    });
    await page.route("**/*", (route) =>
      route
        .request()
        .url()
        .startsWith(base + "/")
        ? route.continue()
        : route.abort(),
    );
    if (name) {
      const token = randomBytes(32).toString("hex");
      db.prepare("insert into creators(owner,handle) values(?,?)").run(
        "member:" + name,
        name,
      );
      db.prepare("insert into sessions values(?,?,?,?)").run(
        token,
        "member:" + name,
        name,
        Date.now() + 600000,
      );
      await page
        .context()
        .addCookies([{ url: base, name: "vr", value: token }]);
    }
    return page;
  }
  const creator = await actor("maker", 1200),
    tester = await actor("tester", 390),
    other = await actor("outsider", 390),
    guest = await actor(null, 390);
  const api = (page, action, data = {}) =>
    page.request.post(base + "/api", {
      headers: { origin: base },
      data: { action, ...data },
    });
  async function call(page, action, data) {
    const r = await api(page, action, data);
    assert.equal(r.status(), 200);
    return r.json();
  }

  const goto = async (p, path) => {
    await p.goto(base + path);
    await p.waitForSelector("nav .brand");
  };
  const review = async (path) => {
    await goto(creator, path + "/manage");
    await creator.click(".reviewDesk");
  };
  for (const id of [skarp, vennick]) {
    const app = projects.find((p) => p.id === id);
    assert(app);
    const build = id === vennick,
      path = "/p/" + id;
    const { url, source, development, category } = app;
    const title = build ? "Vennick" : "Skarp";
    const question = build
      ? "How would you start a negotiation?"
      : "Can you find an exam?";
    db.prepare("insert into projects values(?,?,?)").run(
      id,
      "member:maker",
      JSON.stringify({
        title,
        url,
        category,
        source,
        development,
        visibility: "public",
        question,
        demoInfo: { mode: "external" },
      }),
    );
    if (build)
      await call(creator, "collaboration", {
        id,
        op: "settings",
        enabled: true,
        instant: true,
      });
    await goto(creator, path + "/manage");
    await creator.click(".missionEdit");
    await creator.fill(
      ".studioForm textarea",
      build
        ? "Find the demo\nExplain who approves the contract"
        : "Find an exam\nTry a practice question",
    );
    await creator.fill(".offerText", "Early access pass");
    await Promise.all([
      creator.waitForEvent("load"),
      creator.click(".saveMission"),
    ]);
    await creator.getByText("Edit test mission").waitFor();
    await goto(creator, "/exchange");
    await creator.click(`[data-project="${id}"] [data-a=fund]`);
    await creator.waitForSelector(
      `[data-project="${id}"] [data-a=refund], [data-project="${id}"] [data-a=cancelFund], [data-project="${id}"] [data-a=cancel]`,
    );
    await goto(tester, "/exchange");
    await tester.click(`.offer a[href="${path}"]`);
    await tester.waitForSelector(".beginMission");
    if (build) await tester.screenshot({ path: "output/impact-mission.png" });
    assert(
      await tester.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "mission fits mobile",
    );
    await tester.click(".beginMission");
    await tester.check("[name=benefit]");
    assert(await tester.isChecked("[name=exchange]"));
    await tester.fill(
      ".testForm textarea",
      "Private observation about " + title,
    );
    await tester.selectOption(".testForm [name=outcome]", "Got stuck");
    await tester.click(".submitTest");
    await tester.click(".followImpact");
    await tester.getByText("Requested · awaiting delivery").first().waitFor();
    const item = (await call(tester, "myImpact")).find((r) => r.id === id);
    assert(!item.tester);
    const reference = item.ref;
    assert.equal(
      (
        await api(other, "deliverBenefit", { id, reference, delivery: "wrong" })
      ).status(),
      403,
    );
    assert.equal((await call(other, "myImpact")).length, 0);
    await goto(creator, path + "/manage");
    await creator.click(".report summary");
    await creator.click("[data-rating=helpful]");
    await creator.waitForSelector("[data-rating=helpful]", {
      state: "detached",
    });
    await creator.click(".reviewDesk");
    await creator.click(".fulfill");
    await creator.fill("[name=delivery]", "Private pass for " + title);
    await creator.click(".submitFollow");
    await creator
      .getByText("Sent · awaiting confirmation", { exact: false })
      .waitFor();
    if (build) {
      await creator.click(".inviteFix");
      await creator.fill("dialog [name=title]", "Clarify demo approval");
      await creator.fill(
        "dialog [name=objective]",
        "Explain the final review step",
      );
      await creator.fill(
        "dialog [name=criteria]",
        "Approval is visible before starting",
      );
      await creator.click(".submitFollow");
      await creator.getByText("View opportunity →").waitFor();
    }
    await creator.fill(".changeText", "Try the new first step");
    await creator.click(".resolve");
    await creator.getByText("Retest requested").waitFor();
    await tester.click(".bell");
    await tester
      .locator(".notice")
      .filter({ hasText: "Try the update to " + title })
      .first()
      .click();
    await tester.waitForSelector(".received");
    if (build) await tester.screenshot({ path: "output/impact-mobile.png" });
    await tester.click(".received");
    await tester
      .getByText("Receipt confirmed", { exact: false })
      .first()
      .waitFor();
    assert.equal(
      await tester.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    if (!build) {
      await tester.click('[data-result="blocked"]');
      await tester.getByText("Reopened", { exact: false }).waitFor();
      await review(path);
      await creator.getByText("Still stuck", { exact: false }).waitFor();
      await creator.fill(".changeText", "Try the revised exam list");
      await creator.click(".resolve");
      await creator.getByText("Retest requested").waitFor();
      await tester.reload();
    }
    const retryLink = await tester
      .locator(".impactCard")
      .first()
      .locator("a.primary")
      .getAttribute("href");
    assert.equal(retryLink, path);
    const retry = await tester.context().newPage();
    await retry.goto(base + retryLink);
    await retry.waitForSelector(".beginMission");
    await retry.close();
    await tester.click('[data-result="fixed"]');
    await tester
      .getByText("You confirmed this fix", { exact: false })
      .first()
      .waitFor();
    await tester.locator(".shareImpact").first().click();
    await tester
      .getByText("Remove recognition", { exact: false })
      .first()
      .waitFor();
    await goto(other, "/@tester");
    await other
      .locator(".activity")
      .filter({ hasText: title })
      .first()
      .waitFor();
    assert(
      !/Private pass|Private observation/.test(await other.innerText("body")),
    );
    await review(path);
    await creator.getByText("Tester confirmed", { exact: false }).waitFor();
    if (build) {
      await tester.click(".taskInvite");
      await tester.click(".invitedTask [data-op=start]");
      const instructions = await tester.inputValue(".buildGuide textarea");
      assert(
        instructions.includes("Clarify demo approval") &&
          !instructions.includes("Private observation") &&
          !instructions.includes("Private pass"),
      );
      await tester.click("dialog [data-a=close]");
      await tester.click("[data-op=submit]");
      await tester.locator("#patchFile").setInputFiles({
        name: "contribution.patch",
        mimeType: "text/plain",
        buffer: Buffer.from(
          "diff --git a/approval-example.txt b/approval-example.txt\nnew file mode 100644\n--- /dev/null\n+++ b/approval-example.txt\n@@ -0,0 +1 @@\n+You review the agreement before approval.\n",
        ),
      });
      await tester.fill(
        "#workForm [name=summary]",
        "Test fixture for the approval step",
      );
      await tester.fill("#workForm [name=tests]", "Checked example text");
      await tester.click("#workForm button.primary");
      await tester.waitForSelector("#workForm", { state: "hidden" });
      await goto(creator, path + "#collaboration");
      await creator.click(".submissionDetails > summary");
      await creator.click("[data-op=accepted]");
      await creator.click("#workForm button.primary");
      await creator.waitForSelector("#workForm", { state: "hidden" });
      const board = await (
        await other.request.get(base + "/api?board=" + id)
      ).json();
      assert.equal(board.tasks[0].contributor, "tester");
      assert(!JSON.stringify(board).includes("Private observation"));
    }
    console.log(
      title,
      "mission, Exchange, benefit, retest, recognition and creator status passed",
    );
  }
  assert.equal(
    (await (await tester.request.get(base + "/api?community=")).json()).credits,
    5,
  );
  await goto(guest, "/p/" + skarp);
  await guest.fill("#feedback textarea", "Guest comment about exams");
  await guest.click("#feedback button");
  await guest.waitForSelector(".followImpact");
  await review("/p/" + skarp);
  await creator
    .locator(".deskItem")
    .filter({ hasText: "Guest comment" })
    .locator(".resolve")
    .click();
  await creator.getByText("Retest requested").waitFor();
  await goto(guest, "/impact");
  await guest.waitForSelector('[data-result="fixed"]');
  assert.equal(await guest.locator(".shareImpact").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Guest follow-up, cross-account privacy, credits and agent brief passed",
  );
} finally {
  await browser?.close();
  db?.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
