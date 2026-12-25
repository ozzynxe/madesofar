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
  assert.deepEqual(errors, []);
  console.log(
    "Passed all six sample routes, access, feedback, sharing, visibility, saved and agent goals.",
  );
} finally {
  await browser?.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
