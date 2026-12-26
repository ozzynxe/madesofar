// Exercise the creator inbox with fictional submissions. All changes and mail stay local.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SESv2Client } from "@aws-sdk/client-sesv2";
import { chromium } from "playwright-core";
import { once } from "node:events";
import { randomUUID, randomBytes } from "node:crypto";
import { realpathSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const dir = mkdtempSync(join(realpathSync(tmpdir()), "msf-review-")),
  base = "http://127.0.0.1:31796",
  id = randomUUID(),
  revision = "a".repeat(40);
const p = { url: "https://example.org" },
  source = {
    repository: "https://github.com/example/sample",
    openSource: true,
    revision,
    license: "MIT",
  },
  title = "Fictional app",
  description = "Sample",
  category = "Other";
const patch = `diff --git a/app.js b/app.js
--- a/app.js
+++ b/app.js
@@ -1 +1 @@
-old
+new
`;
const fixture = {
  task: randomUUID(),
  title: "Compare drafts",
  role: "Contributor",
  objective: "Improve readability",
  criteria: "Check on phones",
  status: "working",
  base: source,
  versions: [],
};
const mails = [];
SESv2Client.prototype.send = async (command) =>
  mails.push(command.input.Content.Simple.Body.Text.Data);
const network = globalThis.fetch;
globalThis.fetch = async (url, ...args) =>
  String(url).startsWith("https://api.openai.com")
    ? Response.json({
        usage: { input_tokens: 4, output_tokens: 5 },
        output: [
          {
            content: [
              {
                type: "output_text",
                text: "Change – Mobile comparison. Risk – narrow layouts. Next check – compare drafts.",
              },
            ],
          },
        ],
      })
    : network(url, ...args);
process.env.OPENAI_API_KEY = "fixture";
Object.assign(process.env, {
  PORT: "31796",
  DB: join(dir, "test.sqlite"),
  PUBLIC_ORIGIN: "",
  LEGACY_ORIGIN: "",
  SOURCE_BUCKET: "",
  SIGNIN_FROM: "test@example.org",
  AWS_REGION: "eu-north-1",
  GOOGLE_CLIENT_ID: "",
});
const { server } = await import("../server.mjs");
let browser, db;
try {
  if (!server.listening) await once(server, "listening");
  db = new DatabaseSync(process.env.DB);
  const maker = "member:maker",
    token = randomBytes(32).toString("hex");
  db.prepare("insert into creators(owner,handle) values(?,?)").run(
    maker,
    "maker",
  );
  db.prepare("insert into sessions values(?,?,?,?)").run(
    token,
    maker,
    "maker",
    Date.now() + 600000,
  );
  db.prepare("insert into projects values(?,?,?)").run(
    id,
    maker,
    JSON.stringify({
      title,
      description,
      source,

      category,
      url: p.url,
      visibility: "public",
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
  const errors = [];
  const tab = async (width) => {
    const page = await (
      await browser.newContext({ viewport: { width, height: 890 } })
    ).newPage();
    page.setDefaultTimeout(6500);
    page.on("pageerror", (err) => errors.push(err.message));
    return page;
  };
  const other = "member:visitor";
  db.prepare("insert into creators(owner,handle) values(?,?)").run(
    other,
    "visiting",
  );
  let data = JSON.stringify({
    enabled: true,
    instantRepository: source.repository,
    tasks: [
      {
        ...fixture,
        assignee: other,
        applications: [{ owner: other, state: "approved" }],
      },
    ],
  });
  const reset = () =>
    db.prepare("update boards set data=? where id=?").run(data, id);
  reset();

  const page = await tab(375);
  const auth = () =>
    page.context().addCookies([{ url: base, name: "vr", value: token }]);
  await auth();
  await page.goto(base + "/reviews");
  page.on("pageerror", (err) => console.error(err.message));
  await page.fill(".reviewDesk input[type=email]", "creator@example.org");
  await page.click(".verify");
  await page.fill(".reviewDesk input[type=text]", mails[0].match(/\d{8}/)[0]);
  await page.check(".reviewDesk input[type=checkbox]");
  await page.click(".save");
  await page.getByText("Preferences saved.").waitFor();
  const visitor = await tab(800),
    otherToken = randomBytes(32).toString("hex");
  db.prepare("insert into sessions values(?,?,?,?)").run(
    otherToken,
    other,
    "visiting",
    Date.now() + 600000,
  );
  await visitor
    .context()
    .addCookies([{ url: base, name: "vr", value: otherToken }]);
  const sub = await visitor.request.post(base + "/api", {
    headers: { origin: base },
    data: {
      action: "collaboration",
      op: "submit",
      id,
      task: fixture.task,
      patch,
      revision,
      summary: "Updated mobile comparison",
      tests: "Checked a phone",
    },
  });
  assert.equal(sub.status(), 200);
  const { version } = await sub.json();
  data = db.prepare("select data from boards where id=?").get(id).data;
  const post = async (data) =>
    await page.request.post(base + "/api", { headers: { origin: base }, data });
  const { connect } = await import("../public/connect.mjs");
  const cli = (cmd, arg, body) =>
    connect([cmd, "maker", arg], {
      home: dir,
      request: (url, opts) => {
        assert.equal(new URL(url).origin, "https://madesofar.com");
        assert.equal(opts.redirect, "error");
        return fetch(base + new URL(url).pathname + new URL(url).search, opts);
      },
      input: [JSON.stringify(body)],
    });
  await page.goto(base + "/p/" + id + "#collaboration");
  await page.waitForSelector(".reviewItem");
  assert.equal(await page.locator("[data-op=settings]").isVisible(), false);
  assert.equal(await page.locator(".reviewItem").count(), 1);
  await page.click("[data-op=connect]");
  await page.waitForSelector("dialog .copyConnect");
  assert.match(await page.locator("dialog details p").textContent(), /@maker/);
  await page.click("dialog [data-a=close]");
  if (process.env.PAIR_SCREEN)
    await page
      .locator("#collaboration")
      .screenshot({ path: "output/pair/board.png" });
  assert.equal(
    await page.locator(".creatorQueue .primary").getAttribute("href"),
    "/p/" + id + "/reviews/" + version,
  );
  const cancelled = await cli("start", "Cancelled agent");
  await page.context().clearCookies();
  await page.goto(cancelled.url);
  await page.getByText("Sign in to connect").click();
  await auth();
  await page.goto(base + "/");
  await page.waitForURL(cancelled.url);
  await page.click("#cancelAgent");
  await page.getByText("Connection cancelled").waitFor();
  await assert.rejects(cli("finish"), /expired/);
  for (const mode of ["read", "manage"]) {
    const start = await cli("start", "Test agent");
    assert.deepEqual(Object.keys(start), ["url", "code", "expiresInMinutes"]);
    const requestId = new URL(start.url).searchParams.get("connect");
    assert.equal(
      (
        await visitor.request.post(base + "/api", {
          headers: { origin: base },
          data: {
            action: "authorizeAgent",
            mode,
            id: requestId,
            code: start.code,
          },
        })
      ).status(),
      403,
    );
    await assert.rejects(cli("finish"), /Waiting/);
    await page.goto(start.url);
    await page.waitForSelector("#approveAgent");
    assert.equal(
      await page.locator("input[name=mode]:checked").inputValue(),
      "read",
    );
    if (mode === "manage") await page.check("input[value=manage]");
    await page.fill(".pairCard input[type=text]", "00000000");
    await page.click("#approveAgent");
    await page.getByText("Check the eight digits", { exact: false }).waitFor();
    await page.fill(".pairCard input[type=text]", start.code);
    if (process.env.PAIR_SCREEN)
      await page.screenshot({
        path: "output/pair/approve.png",
        fullPage: true,
      });
    await page.click("#approveAgent");
    await page.getByText("Approved for", { exact: false }).waitFor();
    assert.equal(
      (
        await post({
          action: "finishAgent",
          id: requestId,
          ticket: "unrelated",
        })
      ).status(),
      404,
    );
    assert.equal(
      (await cli(mode === "read" ? "wait" : "finish")).connected,
      true,
    );
    await assert.rejects(cli("finish"));
    await page.goto(base + "/p/" + id + "#collaboration");
    await page.getByText("Ask my agent", { exact: true }).waitFor();
    const inbox = await cli("inbox");
    assert.equal(inbox.projects[0].attention[0].version, version);
    assert.equal((await cli("reviews")).reviews[0].version, version);
    assert.equal((await cli("change", id, { version })).patch, patch);
    const decide = () =>
      cli("manage", id, {
        op: "review",
        task: fixture.task,
        version,
        decision: "changes",
        note: "Try a narrow phone",
      });
    if (mode === "read")
      await assert.rejects(decide(), /Requires collaboration:manage/);
    else {
      await decide();
      assert.equal((await cli("board", id)).tasks[0].status, "changes");
      reset();
    }
    await page.goto(base + "/agents");
    page.once("dialog", (d) => d.accept());
    await page.click("[data-key]");
    await page.getByText("No agents connected").waitFor();
    await assert.rejects(cli("inbox"), /expired/);
  }
  console.log(
    "Agent connection, private review, read-only enforcement, decision and revocation passed",
  );
  const { secret } = await (
    await post({
      action: "createKey",
      label: "review",
      permissions: ["collaboration:read"],
    })
  ).json();
  const { check } = await import("../watch-reviews.mjs");
  const emitted = [];
  const run = () =>
    check({
      token: secret,
      state: join(dir, "cursor"),
      request: (url, opts) => fetch(base + url.pathname, opts),
      emit: (s) => emitted.push(JSON.parse(s)),
    });
  await run();
  await run();
  assert.equal(emitted.length, 1);
  const [v] = emitted[0].untrustedSubmissions;
  assert.equal(v.version, version);
  assert(!JSON.stringify(v).includes("creator@example.org"));
  const headers = { authorization: "Bearer " + secret };
  const link = base + "/api/v1/projects/" + id + "/collaboration";
  const change = await (
    await fetch(link + "?version=" + version, { headers })
  ).json();
  assert.equal(change.patch === patch, true);
  assert.equal(change.base.revision, revision);
  assert.equal(
    (
      await fetch(link, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          op: "review",
          task: v.task,
          version,
          decision: "accepted",
        }),
      })
    ).status,
    403,
  );
  console.log(
    "Agent polling, duplicate prevention, pinned source, actual patch and read-only access passed",
  );
  for (let i = 0; i < 30 && mails.length < 2; i++)
    await page.waitForTimeout(500);
  assert(mails[1]?.includes(v.url));
  await page.goto(base + "/p/" + id + "#collaboration");
  assert.equal(
    await page
      .locator("#collaboration")
      .getByText("Review contribution →")
      .getAttribute("href"),
    new URL(v.url).pathname,
  );
  await page.click(".bell");
  await page
    .locator("dialog .notice")
    .getByText("Open private review →")
    .click();
  await page.waitForURL(v.url);
  await page.waitForSelector("#decision");
  console.log(
    "Creator notification and board link open the same private review as email",
  );
  await page.context().clearCookies();
  await page.goto(v.url);
  await page.getByText("Sign in to review").click();
  await auth();
  await page.goto(base + "/");
  await page.waitForURL(v.url);
  await page.getByText("AI summary").waitFor();
  assert((await page.locator(".assessment").innerText()).includes("Mobile"));

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#package"),
  ]);
  assert.equal(
    JSON.parse(readFileSync(await download.path())).change.patch === patch,
    true,
  );
  console.log(
    "Verified email, summary, return after login and package download passed",
  );
  for (const decision of ["changes", "declined", "accepted"]) {
    reset();
    await page.goto(v.url);
    await page.fill("#decision textarea", "Review test in isolated copy");
    await page.click("[data-choice=" + decision + "]");
    await page.getByText("Decision recorded").waitFor();
    assert.equal(
      JSON.parse(db.prepare("select data from boards where id=?").get(id).data)
        .tasks[0].status,
      decision,
    );
    assert.equal(
      (
        await post({
          action: "collaboration",
          id,
          op: "review",
          task: v.task,
          version,
          decision: "accepted",
        })
      ).status(),
      409,
    );
    console.log(decision, "passed");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  db?.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
