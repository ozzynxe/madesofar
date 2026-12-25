// Run against a temporary local site. No existing browser profile or live data.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { seedSamples } from "./samples.mjs";

const dir = mkdtempSync(join(tmpdir(), "msf-browser-"));
const base = "http://127.0.0.1:31778";
Object.assign(process.env, {
  DB: join(dir, "test.sqlite"),
  PORT: "31778",
  PUBLIC_ORIGIN: "",
  LEGACY_ORIGIN: "",
});
const { server } = await import("../server.mjs");
let browser;
try {
  if (!server.listening) await once(server, "listening");
  const db = new DatabaseSync(process.env.DB);
  seedSamples(db);
  const ids = db
    .prepare("select id from projects where owner='seed'")
    .all()
    .map((row) => row.id);
  assert.equal(ids.length, 6);
  for (const [access, likes] of [
    ["account", 100],
    ["guest", 1],
    ["unknown", 2],
  ]) {
    const p = {
      title: access,
      likes,
      category: "Other",
      url: "https://example.org",
      visibility: "public",
      demoInfo: { access, mode: "external" },
    };
    db.prepare("insert into projects values(?,?,?)").run(
      access,
      "test",
      JSON.stringify(p),
    );
  }
  db.close();
  browser = await chromium.launch({
    channel:
      process.env.CHROME_CHANNEL ||
      (existsSync(chromium.executablePath()) ? "chromium" : "chrome"),
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const el = (s) => page.locator(s);
  const click = (s) => el(s).click();
  const visit = async (path) => {
    await page.goto(base + path);
    await el("nav .brand").waitFor();
  };
  await visit("/");
  assert.equal(await el(".poster").first().getAttribute("data-id"), "guest");
  assert.equal(
    await el("[data-id=account] .accessTag").innerText(),
    "Account needed",
  );
  assert.equal(await el("[data-id=guest] .accessTag").innerText(), "No signup");
  for (const id of ids) {
    await visit("/");
    await click('[data-id="' + id + '"] .preview');
    await el(".details .art." + id).waitFor();
    await visit("/p/" + id);
    await el(".details .art." + id).waitFor();
  }
  for (const s of [
    ".links [data-a=feedback]",
    ".creationHeading [data-a=feedback]",
  ]) {
    await visit("/p/account");
    await click(s);
    await el("#feedback textarea:focus").waitFor();
    assert.equal(page.url(), base + "/p/account");
  }
  await visit("/");
  await click("[data-id=guest] [data-a=feedback]");
  await el("#feedback textarea:focus").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  const start = async () => {
    await visit("/share");
    await el("#editor [name=url]").fill("https://example.org/");
    await click(".sharePage:visible .flowNext");
    assert.deepEqual(
      await el(".goalList input:checked").evaluateAll((els) =>
        els.map((c) => c.value),
      ),
      ["feedback"],
    );
  };
  for (const visibility of ["unlisted", "public"]) {
    await start();
    await click(".manual");
    await el("[name=title]").fill("Guest example " + visibility);
    await el("textarea[name=question]").waitFor();
    await click(".flowFooter .flowNext");
    await el(".listingChoice").waitFor();
    assert.equal(
      await el(".listingChoice input:checked").getAttribute("value"),
      "unlisted",
    );
    if (visibility === "public") {
      await click(".listingChoice [value=public]");
      await click(".backStep");
      await click(".flowFooter .flowNext");
      assert.equal(
        await el(".listingChoice input:checked").getAttribute("value"),
        "public",
      );
    }
    await click(".flowFooter .primary");
    await el(".publishedNext").waitFor();
    const shared = await (
      await page.request.get(base + "/api?id=" + page.url().split("/").pop())
    ).json();
    assert.equal(
      shared.find((p) => p.title === "Guest example " + visibility).visibility,
      visibility,
    );
  }
  await start();
  await el(".goalList input[value=showcase]").check();
  await el(".goalList input[value=feedback]").uncheck();
  await click(".manual");
  await el(".draftSummary").waitFor();
  await visit("/share");
  await click(".savedDrafts button:first-child");
  await click(".backStep");
  assert.deepEqual(
    await el(".goalList input:checked").evaluateAll((els) =>
      els.map((c) => c.value),
    ),
    ["showcase"],
  );
  await visit(
    "/share#share?url=https%3A%2F%2Fexample.org&title=Agent&goals=showcase",
  );
  await el(".draftSummary").waitFor();
  await click(".backStep");
  assert.deepEqual(
    await el(".goalList input:checked").evaluateAll((els) =>
      els.map((c) => c.value),
    ),
    ["showcase"],
  );
  // A second browser tests the creator's project. Keep the external launch offline.
  const project = {
    action: "publish",
    title: "Mobile demo",
    url: "https://example.org/",
    category: "Other",
    visibility: "public",
    demoInfo: { mode: "external" },
    question: "Can you find the next step?",
  };
  const save = async (data) => {
    const response = await page.request.post(base + "/api", {
      headers: { origin: base },
      data: { ...project, ...data },
    });
    assert.equal(response.status(), 200);
    return (await response.json()).id;
  };
  const id = await save({});
  const tester = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  tester.setDefaultTimeout(4500);
  tester.on("pageerror", (err) => errors.push(err.message));
  await tester
    .context()
    .route("https://example.org/**", (r) => r.fulfill({ body: "Example" }));
  const select = (s) => tester.locator(s);
  await tester.goto(base + "/p/" + id);
  const external = select(".links a.primary");
  await external.waitFor();
  assert.ok((await external.boundingBox()).y < 780);
  const [popup] = await Promise.all([
    tester.waitForEvent("popup"),
    external.click(),
  ]);
  await popup.waitForURL("https://example.org/");
  await popup.close();
  assert.equal(tester.url(), base + "/p/" + id);
  await select(".links [data-a=feedback]").click();
  await select("#feedback textarea").fill("Easy");
  await select(".startTest").click();
  await select(".testForm textarea").fill("Private observations");
  await select(".feedbackModes button:first-child").click();
  assert.equal(await select("#feedback textarea").inputValue(), "Easy");
  await select("#feedback button").click();
  await select(".comment").first().waitFor();
  await select(".startTest").click();
  assert.equal(
    await select(".testForm textarea").inputValue(),
    "Private observations",
  );
  await select(".testForm [name=outcome]").selectOption("Completed");
  await select(".submitTest").click();
  await select(".workbench .task").waitFor();
  assert.equal(await select(".comment").count(), 1);
  assert.ok(
    !(await select(".comment").innerText()).includes("Private observations"),
  );
  assert.equal(
    await tester.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await tester.close();
  await visit("/p/" + id);
  await el(".reports .report").waitFor();
  await el(".reports .report summary").click();
  assert.match(
    await el(".reports .report").innerText(),
    /Private observations/,
  );
  const metrics = new DatabaseSync(process.env.DB, { readOnly: true });
  const follow = () =>
    metrics
      .prepare("select seen,edited,build from followups where project=?")
      .get(id);
  await el(".reports .report").scrollIntoViewIfNeeded();
  for (let n = 0; n < 40 && !follow()?.seen; n++)
    await new Promise((r) => setTimeout(r, 50));
  assert.equal(follow().seen, 1);
  await save({ id, title: "New title" });
  assert.deepEqual({ ...follow() }, { seen: 1, edited: 1, build: 0 });
  await save({ id, url: "https://example.org/v2" });
  assert.equal(follow().build, 1);
  for (const name of ["appLaunch", "shortComments", "reports", "testStarted"])
    assert.equal(
      metrics.prepare("select sum(n) n from activity where event=?").get(name)
        .n,
      1,
      name,
    );
  metrics.close();
  await visit("/exchange");
  await el(".mast .runner").waitFor();
  await click(".exchangeAccount [data-a=tour]");
  await el(".guideSteps").waitFor();
  await visit("/?feed=collaborate");
  await click("[data-a=inviteTeam]");
  await el("#editor [name=url]").fill("https://example.org/");
  await click(".sharePage:visible .flowNext");
  assert.ok(await el(".goalList input[value=collaborate]").isChecked());
  assert.deepEqual(errors, []);
  console.log(
    "Passed all six sample routes, access, feedback, sharing, visibility, saved and agent goals, mobile launch, private and public submissions, follow-up metrics, Exchange and collaboration.",
  );
} finally {
  await browser?.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
