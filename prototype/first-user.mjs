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
  await visit("/explore");
  assert.equal(await el(".poster").first().getAttribute("data-id"), "guest");
  assert.equal(
    await el("[data-id=account] .accessTag").innerText(),
    "Account needed",
  );
  assert.equal(await el("[data-id=guest] .accessTag").innerText(), "No signup");
  for (const id of ids) {
    await visit("/explore");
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
  await visit("/explore");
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
    assert.equal(
      await el("#creatorDesk,.feedbackPanel,.projectShare:visible").count(),
      0,
    );
    await click(".launchPage [data-a=shareProject]");
    assert.equal(await el(".projectShare [data-channel]").count(), 4);
    assert.equal(await el(".projectShare select").inputValue(), "X");
    assert.ok(
      (await el(".projectShare textarea").inputValue()).includes(page.url()),
    );
    assert.equal(
      await el(".projectShare .shareWarning").count(),
      visibility === "public" ? 0 : 1,
    );
    assert.equal(
      await el(".projectShare .shareCardView b").innerText(),
      visibility === "public" ? "Guest example public" : "Made So Far",
    );
    if (visibility === "unlisted")
      assert.doesNotMatch(
        await el(".projectShare textarea").inputValue(),
        /Guest example/,
      );
    await click("dialog [data-a=close]");
    await click("[data-a=dismissNext]");
    assert.equal(await el(".projectShare:visible").count(), 0);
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
  await select(".workbench .task").filter({ hasText: "Report sent" }).waitFor();
  assert.equal(await select(".comment").count(), 1);
  assert.ok(
    !(await select(".comment").innerText()).includes("Private observations"),
  );
  assert.equal(
    await tester.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await tester.close();
  await visit("/p/" + id + "/manage");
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
  // Only the owner sees project analytics and controls.
  const call = async (ctx, action, params = {}) =>
    ctx.request.post(base + "/api", {
      headers: { origin: base },
      data: { action, id, ...params },
    });
  const guest = await browser.newPage({
    viewport: { width: 375, height: 790 },
  });
  guest.setDefaultTimeout(4500);
  guest.on("pageerror", (err) => errors.push(err.message));
  for (const action of ["dashboard", "projectUpdate", "feedbackState"])
    assert.equal((await call(guest, action, { message: "No" })).status(), 403);
  const desk = await (await call(page, "dashboard")).json();
  assert.equal(desk.stats.visits, 1);
  assert.equal(desk.stats.opens, 1);
  assert.equal(desk.stats.total, 2);
  assert.equal(desk.stats.addressed, 0);
  assert.ok(desk.comments[0].reference);
  assert.equal(
    (
      await call(page, "feedbackState", {
        reference: desk.reports[0].reference,
        kind: "report",
        thank: true,
      })
    ).status(),
    400,
  );
  const other = await save({
    title: "Another project",
    visibility: "unlisted",
  });
  assert.equal(
    (
      await call(page, "feedbackState", {
        id: other,
        reference: desk.comments[0].reference,
        kind: "comment",
        addressed: true,
      })
    ).status(),
    404,
  );
  await visit("/p/" + id + "/manage");
  // Capture the browser handoff without visiting social sites or contacting anyone.
  const intercept = async (tab) =>
    tab.evaluate(() => {
      window.opened = [];
      window.open = (url, where, flags) =>
        window.opened.push({ url, where, flags });
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text) => {
            window.copied = text;
          },
        },
      });
    });
  await intercept(page);
  await click("#creatorDesk [data-a=shareProject]");
  const invitation = el(".projectShare textarea");
  assert.ok((await invitation.inputValue()).includes(base + "/p/" + id));
  assert.match(await invitation.inputValue(), /I'm building Mobile demo/);
  const draft = "I made this & I’d love feedback #build + 50%";
  await invitation.fill(draft);
  await click('[data-channel="X"]');
  const opened = await page.evaluate(() => window.opened);
  assert.equal(opened.length, 1);
  assert.equal(opened[0].flags, "noopener,noreferrer");
  assert.equal(
    new URL(opened[0].url).searchParams.get("text"),
    draft + "\n" + base + "/p/" + id,
  );
  await el(".projectShare select").selectOption("Personal");
  await invitation.fill("Edited personal invitation");
  await click('[data-channel="WhatsApp"]');
  await click('[data-channel="LinkedIn"]');
  await click(".projectShare .copyDraft");
  assert.match(
    await page.evaluate(() => window.copied),
    /I'm building Mobile demo/,
  );
  await click(".projectShare .linkCopy");
  assert.equal(await page.evaluate(() => window.copied), base + "/p/" + id);
  const links = await page.evaluate(() => window.opened.map((x) => x.url));
  assert.equal(
    new URL(links[1]).searchParams.get("text"),
    "Edited personal invitation\n" + base + "/p/" + id,
  );
  assert.equal(new URL(links[2]).searchParams.get("url"), base + "/p/" + id);
  await el(".projectShare select").selectOption("X");
  assert.equal(await invitation.inputValue(), draft);
  const close = () => click('dialog [data-a="close"]');
  await close();
  await guest.goto(base + "/explore");
  await intercept(guest);
  await guest.locator('[data-id="' + id + '"] [data-a="shareProject"]').click();
  assert.match(
    await guest.locator(".projectShare textarea").inputValue(),
    /I found Mobile demo/,
  );
  await guest.locator('.projectShare [data-channel="X"]').click();
  const visitorText = new URL(
    await guest.evaluate(() => window.opened[0].url),
  ).searchParams.get("text");
  assert.ok(visitorText.includes(base + "/p/" + id));
  assert.doesNotMatch(visitorText, /I'm building|Private observations/);
  assert.equal(guest.url(), base + "/explore");
  await guest.goto(base + "/p/" + other);
  await guest.locator('.back [data-a="shareProject"]').click();
  await guest.locator(".projectShare .shareWarning").waitFor();
  assert.doesNotMatch(
    await guest.locator(".projectShare textarea").inputValue(),
    /Another project/,
  );
  assert.equal(
    await guest.locator(".projectShare .shareCardView b").innerText(),
    "Made So Far",
  );
  await guest.locator('dialog [data-a="close"]').click();
  await click(".toAgent");
  await click(".prepareBrief");
  const brief = el("textarea[aria-label='Agent brief']");
  assert.match(await brief.inputValue(), /Easy/);
  assert.doesNotMatch(await brief.inputValue(), /Private observations/);
  await click(".reselect");
  await click(".deskItem input:not(:checked)");
  await click(".prepareBrief");
  assert.match(await brief.inputValue(), /Private observations/);
  assert.doesNotMatch(await brief.inputValue(), /Anonymous|Guest|data:image/);
  await close();
  await click(".reviewDesk");
  await click(".deskItem:first-child .resolve");
  await el(".deskItem:first-child .resolve")
    .filter({ hasText: "Reopen" })
    .waitFor();
  await click(".thanks");
  await el(".comment .thanked").waitFor();
  await click(".deskItem:last-child .resolve");
  await el(".deskItem:last-child .resolve")
    .filter({ hasText: "Reopen" })
    .waitFor();
  await close();
  await click(".addUpdate");
  await el(".studioForm textarea").fill("Fixed <b>calendar</b> & navigation");
  await click(".publishUpdate");
  await el(".changeNote").first().waitFor();
  await guest.goto(base + "/p/" + id);
  await guest.locator(".changeNote").waitFor();
  assert.equal(
    await guest.locator(".changeNote p").innerText(),
    "Fixed <b>calendar</b> & navigation",
  );
  assert.equal(await guest.locator(".comment .resolved").count(), 1);
  assert.equal(await guest.locator(".comment .thanked").count(), 1);
  assert.equal(
    await guest.locator("#creatorDesk,.editEntry,.reports").count(),
    0,
  );
  assert.doesNotMatch(
    await guest.locator("body").innerText(),
    /Private observations/,
  );
  assert.equal(
    (await (await call(page, "dashboard")).json()).stats.addressed,
    2,
  );
  await click(".editEntry");
  await el(".studioForm textarea").fill("Updated timeline entry");
  await click(".publishUpdate");
  await el(".changeNote")
    .filter({ hasText: "Updated timeline entry" })
    .waitFor();
  await click(".editEntry");
  page.once("dialog", (d) => d.accept());
  await click(".removeUpdate");
  await el(".changeNote").waitFor({ state: "detached" });
  await click(".reviewDesk");
  await click(".deskItem:first-child .resolve");
  await el(".deskItem:first-child .resolve")
    .filter({ hasText: "Mark addressed" })
    .waitFor();
  await close();
  await guest.close();
  await visit("/explore");
  await click("[data-a=exploreProjects]");
  assert.equal(await el("#creations:focus").count(), 1);
  await click(".welcome [data-a=publish]");
  await el("#editor [name=url]").waitFor();
  await close();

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
    "Passed all six sample routes, access, feedback, sharing, visibility, saved and agent goals, mobile launch, private and public submissions, follow-up metrics, Exchange, collaboration, creator dashboard, sharing, brief privacy, resolution, recognition and updates.",
  );
} finally {
  await browser?.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
