// Use only the published Vennick listing and a pinned demo. All writes stay local.
import { chromium } from "playwright-core";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import assert from "node:assert/strict";
import { invitationTrial, pilot as id } from "../invitations.mjs";
const listing = (await (await fetch("https://madesofar.com/api")).json()).find(
  (p) => p.id === id,
);
const { source } = listing;
assert.equal(
  source.revision,
  "b4ca5c7e58d51c429e1ce6b4ac802feb53779bccecce8c9ea34e7648ec173886",
);
const zip = Buffer.from(await (await fetch(source.archive)).arrayBuffer());
assert.equal(createHash("sha256").update(zip).digest("hex"), source.revision);
const html = Buffer.from(
  Object.values(
    unzipSync(zip, {
      filter: (f) => f.name.endsWith("web/public/demo/negotiation.html"),
    }),
  )[0],
).toString();
const dir = mkdtempSync(join(tmpdir(), "msf-invite-")),
  base = "http://127.0.0.1:31783",
  url = base + "/p/" + id;
mkdirSync("output/remix", { recursive: true });
Object.assign(process.env, {
  PORT: "31783",
  ADMIN_OWNERS: "member:maker",
  DB: join(dir, "test.sqlite"),
  PUBLIC_ORIGIN: "",
  LEGACY_ORIGIN: "",
  SOURCE_BUCKET: "",
});
const { server } = await import("../server.mjs");
let db, browser;
try {
  if (!server.listening) await once(server, "listening");
  db = new DatabaseSync(process.env.DB);
  const trial = invitationTrial(db),
    errors = [];
  const {
    title,
    category,
    description,
    question,
    demoInfo,
    development,
    cover,
  } = listing;
  db.prepare("insert into projects values(?,?,?)").run(
    id,
    "member:maker",
    JSON.stringify({
      title,
      category,
      description,
      question,
      demoInfo,
      development,
      cover,
      url: listing.url,
      visibility: "public",
      source,
    }),
  );
  db.prepare("insert into boards values(?,?)").run(
    id,
    JSON.stringify({
      enabled: true,
      instantRepository: source.repository,
      tasks: [],
    }),
  );
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
  });
  const tab = async (name, width = 1240) => {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(4500);
    page.on("pageerror", (err) => errors.push(err.message));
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
  };
  const maker = await tab("maker"),
    visitor = await tab();
  const board = async (page) =>
    (await page.request.get(base + "/api?board=" + id)).json();
  const buttons = process.env.MSF_BUTTON_TEST === "1",
    links = {};
  if (buttons) {
    for (const width of [390, 1280]) {
      await maker.setViewportSize({ width, height: 940 });
      await maker.goto(base);
      await maker.waitForSelector(".makerHome");
      await maker.evaluate(() => document.fonts.ready);
      await maker.screenshot({
        path: "output/remix/landing" + width + ".png",
        fullPage: true,
      });
      assert.ok(
        await maker.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await maker.click(".pitchActions button");
      await maker.waitForSelector("#editor [name=url]");
      await maker.click("dialog [data-a=close]");
      await maker.click(".sheetFoot a");
      await maker.waitForSelector("#collaboration:not([hidden])");
    }
    await maker.setViewportSize({ width: 375, height: 820 });
    await maker.click(".creatorQueue a[href$='manage']");
    await maker.click(".deskTools > summary");
    await maker.click("#creatorDesk [data-a=configure]");
    await maker.waitForSelector(".kit");
    assert.ok(
      await maker
        .locator("dialog")
        .evaluate((d) => d.scrollWidth <= d.clientWidth),
    );
    await maker.screenshot({ path: "output/remix/kit.png" });
    await maker
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    for (const kind of ["feedback", "team", "prototype", "remix", "improve"]) {
      await maker.selectOption(".kit [name=invitation]", kind);
      links[kind] = await maker.getAttribute(".kitPreview a", "href");
      assert.equal(links[kind], url + "?button=" + kind);
    }
    for (const style of ["mascot", "badge", "text"])
      for (const theme of ["light", "dark", "transparent"]) {
        await maker.selectOption(".kit [name=style]", style);
        await maker.selectOption(".kit [name=theme]", theme);
        await maker.click("#kitHTML");
        const snippet = await maker.evaluate(() =>
          navigator.clipboard.readText(),
        );
        assert.ok(
          snippet.includes(links.improve) && !snippet.includes("<script"),
        );
        assert.equal(snippet.includes("<svg"), style !== "text");
        await maker.click("#kitAgent");
        assert.ok(
          (await maker.evaluate(() => navigator.clipboard.readText())).includes(
            snippet,
          ),
        );
      }
    await maker.click("dialog [data-a=close]");
    await visitor.goto(links.feedback);
    await visitor.waitForSelector("#feedback textarea:focus");
    await visitor.fill(
      "#feedback textarea:focus",
      "A sample test comment about the offer",
    );
    await visitor.click("#publicEntry button.primary");
    await visitor.waitForSelector("text=A sample test comment about the offer");
  }
  const previews = {
    remix: html
      .replaceAll("Northwind Studio", "Studio One")
      .replaceAll("SUPPORT AGREEMENT", "FREELANCE AGREEMENT")
      .replace("supply support", "supply design services"),
    improve: html.replace("Set your agent’s limit", "Choose a liability cap"),
    prototype:
      "<label>Your limit <input type=number value=150></label><button onclick=\"document.querySelector('output').textContent=Number(document.querySelector('input').value)>=200?'Accept':'Ask first'\">Check €200 offer</button><output></output>",
  };
  const demo = await tab();
  for (const [arm, body] of Object.entries(previews)) {
    const preview = "https://example.org/" + arm;
    await demo.route(preview, (r) =>
      r.fulfill({ contentType: "text/html", body }),
    );
    await demo.goto(preview);
    if (arm === "prototype") {
      await demo.click("button");
      assert.equal(await demo.innerText("output"), "Ask first");
      await demo.fill("input", "250");
      await demo.click("button");
      assert.equal(await demo.innerText("output"), "Accept");
    } else {
      for (let i = 0; i < 3; i++) await demo.click("nav button.primary");
      assert.match(await demo.innerText("h1"), /complete/);
    }
    let name = arm;
    while (trial.arm("member:" + name) !== arm)
      name = arm + randomBytes(3).toString("hex");
    const page = await tab(name, arm === "prototype" ? 390 : 1240);
    const fill = async (form, values) => {
      for (const [k, v] of Object.entries(values))
        await page.fill(form + " [name=" + k + "]", v);
      await page.click(form + " button.primary");
    };
    try {
      if (buttons) {
        await page
          .context()
          .grantPermissions(["clipboard-read", "clipboard-write"]);
        await page.goto(links[arm]);
        if (arm === "improve") await page.click(".advancedBoard");
        if (arm === "remix") {
          await page.click("#copyPlan");
          await page.waitForSelector(".remixDialog [role=status]:not(:empty)");
        }
      } else {
        await page.goto(base + "/explore");
        await page.waitForSelector(".remixCard");
        await page.screenshot({ path: "output/remix/home-" + arm + ".png" });
        await page.click("[data-a=exploreProjects]");
        await page.click(".card [data-a=open]");
        await page.waitForSelector(".invitation");
        assert.equal(await page.locator("[data-invite]").count(), 3);
        assert.equal(
          await page
            .locator(".invitation .primary")
            .getAttribute("data-invite"),
          arm,
        );
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        await page.screenshot({ path: "output/remix/" + arm + ".png" });
        await page.click(".invitation .primary");
      }
      if (arm === "remix") {
        await page.fill("#idea", "Adapt for freelance designers");
        const instructions = await page.inputValue(".remixDialog [readonly]");
        assert.ok(
          instructions.includes(source.archive) &&
            instructions.includes(source.revision) &&
            instructions.includes("freelance designers"),
        );
        await page.click("#launchRemix");
        await page.fill("#editor [name=url]", preview);
        await page.click(".sharePage:visible .flowNext");
        await page.click(".manual");
        await page.fill("#editor [name=title]", "Designer contracts");
        await page.fill(
          "#editor [name=changes]",
          "Added a freelance design agreement",
        );
        await page.click(".flowFooter .flowNext");
        await page.click(".listingChoice [value=public]");
        await page.click(".flowFooter .primary");
        await page.waitForSelector(".publishedNext");
        const remix = (
          await (await page.request.get(base + "/api")).json()
        ).find((p) => p.remix);
        assert.equal(remix.remix.id, id);
        assert.equal(remix.remix.revision, source.revision);
        assert.equal(remix.remix.creator, "maker");
        if (buttons) {
          await page.click(".guestSetup summary");
          await page.click(".publishedNext [data-a=configure]");
          assert.equal(
            await page.getAttribute(".kitPreview a", "href"),
            base + "/p/" + remix.id + "?button=feedback",
          );
        }
      } else {
        const title = arm + " offer",
          summary = "Compare a sample offer",
          criteria = "Try a lower limit";
        if (arm === "improve") {
          if (!buttons) await page.click(".advancedBoard");
          await page.click("[data-op=propose]");
          await fill("#workForm", { title, objective: summary, criteria });
          await page.click("dialog [data-a=close]");
          await page.click("[data-op=submit]");
          await fill("#workForm", { summary, preview });
          await page.waitForSelector("#workForm", { state: "hidden" });
        } else {
          await fill("#prototypeForm", {
            title,
            summary,
            criteria,
            preview: listing.url,
          });
          await page.waitForSelector("#prototypeForm [role=alert]:not(:empty)");
          await fill("#prototypeForm", { title, summary, criteria, preview });
          await page.click("#seePrototype");
        }
        const task = (await board(maker)).tasks.find((t) => t.title === title);
        assert.equal(task.status, "review");
        assert.equal(task.versions[0].preview, preview);
        assert.ok(!(await board(visitor)).tasks.some((t) => t.title === title));
      }
      console.log(arm, "passed");
    } catch (err) {
      console.error(
        (await page.locator("body").innerText()).slice(-660),
        errors,
      );
      throw err;
    }
  }
  if (buttons) {
    await maker.goto(url);
    await maker.click(".creatorQueue a[href$='manage']");
    await maker.click(".deskTools > summary");
    await maker.click(".installNext summary");
    await maker.waitForSelector(".buttonStats dd");
    const totals = await maker.locator(".buttonStats dd").allTextContents();
    console.log("Button results", totals);
    assert.deepEqual(totals, ["4", "1", "1", "1", "1", "1", "0"]);
    assert.ok(trial.report(0).every((r) => !r.shown));
    const other = "abcdef01-2345-4678-90ab-123456789012";
    db.prepare("insert into projects values(?,?,?)").run(
      other,
      "member:maker",
      JSON.stringify({
        title: "Private code",
        url: "https://example.net",
        description: "A prototype trial",
        category,
        visibility: "public",
      }),
    );
    await maker.goto(base + "/p/" + other);
    await maker.click(".creatorQueue a[href$='manage']");
    await maker.click(".deskTools > summary");
    await maker.click("#creatorDesk [data-a=configure]");
    maker.once("dialog", (d) => d.accept());
    await maker.click("#kitEnable");
    await maker.waitForSelector('.kitPreview a[href*="button=prototype"]');
    const direct = await maker.getAttribute(".kitPreview a", "href");
    const tester = await tab("newtester");
    await tester.goto(direct);
    await tester.waitForSelector("#prototypeForm");
    for (const [key, value] of Object.entries({
      title: "Alternate flow",
      criteria: "Change the offer",
      summary: "Check the cap",
      preview: "https://example.org/prototype",
    }))
      await tester.fill("#prototypeForm [name=" + key + "]", value);
    await tester.click("#prototypeForm button");
    await tester.waitForSelector("#seePrototype");
    const submitted = await (
      await maker.request.get(base + "/api?board=" + other)
    ).json();
    assert.equal(submitted.tasks[0].status, "review");
    assert.ok(!submitted.base);
    maker.once("dialog", (d) => d.accept());
    await maker.click("#kitEnable");
    await maker.waitForSelector('.kitPreview a[href*="button=improve"]');
    await tester.goto(direct);
    await tester.waitForSelector(".details");
    assert.equal(await tester.locator("#prototypeForm").count(), 0);
    console.log("Without source, opt-in and withdrawal passed");
  } else
    for (const row of trial.report(0)) {
      assert.equal(row.shown, 1);
      assert.equal(row.clicked, 1);
      assert.equal(row.completed, 1);
      assert.equal(row[row.variant], 1);
    }
  await maker.goto(base + "/admin");
  await maker.waitForSelector(
    "#results section:has-text('Vennick') table tbody tr",
  );
  assert.equal(
    await maker
      .locator("#results section:has-text('Vennick') table tbody tr")
      .count(),
    3,
  );
  assert.equal((await visitor.request.get(base + "/api/admin")).status(), 403);
  await maker.goto(url);
  await maker.waitForSelector(".remixNow");
  assert.equal(await maker.locator("[data-invite]").count(), 1);
  await visitor.goto(url);
  await visitor.waitForSelector(".invitation");
  const first = await visitor
    .locator(".invitation .primary")
    .getAttribute("data-invite");
  await visitor.reload();
  await visitor.waitForSelector(".invitation");
  assert.equal(
    await visitor.locator(".invitation .primary").getAttribute("data-invite"),
    first,
  );
  await visitor.click("[data-invite=prototype]");
  await visitor.waitForSelector("#signPrototype");
  assert.equal(await visitor.locator("#prototypeForm").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Attribution and private reviews passed");
} finally {
  await browser?.close();
  db?.close();
  server.close();
  server.closeAllConnections();
  rmSync(dir, { recursive: true, force: true });
}
