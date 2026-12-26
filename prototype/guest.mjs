// End-to-end guest test with the real public Skarp URL. Local storage and mail only.
import { chromium } from "playwright-core";
import { SESv2Client } from "@aws-sdk/client-sesv2";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
const tmp = mkdtempSync(join(tmpdir(), "msf-guest-"));
const base = "http://127.0.0.1:31797";
let code, browser;
SESv2Client.prototype.send = async (command) => {
  code = command.input.Content.Simple.Body.Text.Data.match(
    /original tab: (\d{8})/,
  )[1];
};
Object.assign(process.env, {
  PORT: "31797",
  DB: join(tmp, "local.sqlite"),
  SIGNIN_FROM: "test@example.org",
  AWS_REGION: "eu-north-1",
  PUBLIC_ORIGIN: "",
  LEGACY_ORIGIN: "",
  SOURCE_BUCKET: "",
  GOOGLE_CLIENT_ID: "",
  OPENAI_API_KEY: "",
  RENDER_SOCKET: "",
});
const { server } = await import("../server.mjs");
try {
  if (!server.listening) await once(server, "listening");
  browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const page = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  page.on("pageerror", (err) => errors.push(err.message));
  page.setDefaultTimeout(7500);
  await page.addInitScript(() => {
    window.open = (url) => {
      window.opened = url;
    };
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    });
  });
  await page.goto(base + "/share");
  await page.fill("#editor [name=url]", "https://www.skarp.app");
  await page.click(".sharePage:visible .flowNext");
  await page.click(".sharePage:visible .flowNext");
  await page.waitForFunction(
    () => document.querySelector("#editor [name=title]")?.value === "Skarp",
    null,
    { timeout: 30000 },
  );
  assert.equal(
    await page.inputValue("#editor [name=question]"),
    "What did you try first? Was anything confusing?",
  );
  await page.click(".flowFooter .flowNext");
  await page.click(".listingChoice [value=public]");
  await page.click(".flowFooter .primary");
  await page.waitForSelector(".launchPage");
  const link = page.url();
  assert(link.startsWith(base + "/p/"));
  assert.equal(
    await page.locator("#creatorDesk,.feedbackPanel,.projectShare").count(),
    0,
  );
  const shot = async (name) => {
    mkdirSync("output/guest", { recursive: true });
    await page.evaluate(() => document.fonts.ready);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({
      path: "output/guest/" + name + ".png",
      fullPage: true,
    });
  };
  await shot("mobile");
  await page.setViewportSize({ width: 1280, height: 940 });
  await shot("desktop");
  await page.click(".copyLink");
  assert.equal(await page.evaluate(() => window.copied), link);
  await page.click(".postX");
  const text = new URL(
    await page.evaluate(() => window.opened),
  ).searchParams.get("text");
  assert.match(text, /I'm building Skarp\. Can you try it\?/);
  assert(text.includes(link));
  await page.click(".guestSetup summary");
  await page.click(".setupCopy");
  assert(
    (await page.evaluate(() => window.copied)).includes(
      link + "?button=feedback",
    ),
  );
  await page.click("[data-a=configure]");
  assert.equal(
    await page.getAttribute(".kitPreview a", "href"),
    link + "?button=feedback",
  );
  await page.click("dialog [data-a=close]");
  const desk = await page.context().newPage();
  await desk.goto(link + "/manage");
  await desk.waitForSelector(".deskStats[hidden]", {
    state: "attached",
    timeout: 6000,
  });
  assert.equal(
    await desk.locator(".reviewDesk:visible,.toAgent:visible").count(),
    0,
  );
  await desk.close();
  const visitor = await browser.newPage();
  await visitor.goto(link);
  await visitor.waitForSelector("#feedback");
  assert.equal(
    await visitor
      .locator(".launchPage,.creatorQueue,#creatorDesk,.reports")
      .count(),
    0,
  );
  await visitor.goto(link + "/manage");
  await visitor.getByText("Creator access required").waitFor();
  await page.click(".claimProject");
  await page.fill("#address", "maker@example.org");
  await page.click("#request button");
  await page.waitForSelector("#code");
  await page.fill("#code", code);
  await page.click("#verify button");
  await page.waitForURL(link + "/manage");
  await page.waitForSelector("#creatorDesk");
  assert.equal(await page.locator(".keepProject").count(), 0);
  await page.waitForSelector(".deskStats dd:visible");
  assert.deepEqual(
    await page.locator(".deskStats dd:visible").allTextContents(),
    ["1"],
  );
  await shot("dashboard");
  await page.click(".manageProject a[href='/my-projects']");
  await page.getByText("View dashboard").first().click();
  await page.waitForSelector("#creatorDesk");
  await visitor.goto(link);
  await visitor.fill(
    "#feedback textarea",
    "I found the exam preparation option quickly.",
  );
  await visitor.click("#feedback button");
  await visitor.waitForSelector(".comment");
  await page.reload();
  await page.waitForSelector(".reviewDesk:visible");
  await page.click(".reviewDesk");
  await page
    .getByText("I found the exam preparation option quickly.", { exact: false })
    .last()
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Skarp guest publication, link, X draft, agent prompt, visitor view, dashboard protection, email claim, My projects and feedback passed",
  );
} finally {
  await browser?.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
